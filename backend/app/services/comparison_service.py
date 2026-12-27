"""Comparison orchestrator: runs deterministic calculation, matching, diff detection, and ranking."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import (
    ApprovalWorkflow,
    CommercialEvaluation,
    ComparisonResult,
    ExtractedQuoteItem,
    Organisation,
    Project,
    Quotation,
    QuotationComparison,
    QuotationDocument,
    RFQ,
    RFQItem,
    Supplier,
    SupplierScore,
    TechnicalEvaluation,
    User,
)
from app.services.ai_provider import generate_comparison_insights
from app.services.calculator import calculate_quotation_landed_cost
from app.services.matching_engine import detect_quotation_differences, match_item_to_rfq
from app.services.ranking_engine import evaluate_and_rank


def recalculate_comparison(db: Session, comparison: QuotationComparison, remat_items: bool = True) -> Dict[str, Any]:
    """Recompute every landed cost, technical evaluation, difference, and ranking deterministically."""
    rfq = db.query(RFQ).filter(RFQ.id == comparison.rfq_id).first()
    if not rfq:
        return {}
    rfq_items = db.query(RFQItem).filter(RFQItem.rfq_id == rfq.id).order_by(RFQItem.line_number.asc()).all()
    rfq_items_dicts = [
        {
            "id": ri.id,
            "line_number": ri.line_number,
            "item_code": ri.item_code,
            "description": ri.description,
            "quantity": ri.quantity,
            "unit_of_measure": ri.unit_of_measure,
            "specifications_json": ri.specifications_json or {},
        }
        for ri in rfq_items
    ]
    primary_specs = rfq_items[0].specifications_json if (rfq_items and rfq_items[0].specifications_json) else {}

    quotes = db.query(Quotation).filter(Quotation.comparison_id == comparison.id).order_by(Quotation.created_at.asc()).all()

    # Clear old computed snapshots
    db.query(ComparisonResult).filter(ComparisonResult.comparison_id == comparison.id).delete()
    db.query(TechnicalEvaluation).filter(TechnicalEvaluation.comparison_id == comparison.id).delete()
    db.query(CommercialEvaluation).filter(CommercialEvaluation.comparison_id == comparison.id).delete()
    db.query(SupplierScore).filter(SupplierScore.comparison_id == comparison.id).delete()
    db.flush()

    quotations_payload: List[Dict[str, Any]] = []
    has_unverified_critical = False

    for q in quotes:
        items = db.query(ExtractedQuoteItem).filter(ExtractedQuoteItem.quotation_id == q.id).all()
        docs = db.query(QuotationDocument).filter(QuotationDocument.quotation_id == q.id).all()
        primary_doc = docs[0].original_filename if docs else "Email / Manual Entry"

        if q.verification_status != "verified" and not q.is_duplicate:
            has_unverified_critical = True

        # Optional re-matching of line items
        item_dicts = []
        for it in items:
            if remat_items and it.match_status != "manual_matched":
                rfq_id, grp, conf, mstatus, _conflicts = match_item_to_rfq(
                    it.description, it.item_code, it.specifications_json or {}, rfq_items_dicts
                )
                it.rfq_item_id = rfq_id
                it.match_group_key = grp
                it.match_confidence = conf
                it.match_status = mstatus
            item_dicts.append(
                {
                    "id": it.id,
                    "rfq_item_id": it.rfq_item_id,
                    "item_code": it.item_code,
                    "description": it.description,
                    "quantity": it.quantity,
                    "unit_of_measure": it.unit_of_measure,
                    "unit_price": it.unit_price,
                    "tax_percentage": it.tax_percentage,
                    "specifications_json": it.specifications_json or {},
                    "match_status": it.match_status,
                    "source_page": it.source_page,
                    "source_ref": it.source_ref,
                    "confidence": it.confidence,
                }
            )

        tax_rec = comparison.tax_recoverable if q.tax_recoverable_override is None else bool(q.tax_recoverable_override)
        calc = calculate_quotation_landed_cost(
            items=item_dicts,
            currency=q.currency,
            base_currency=comparison.base_currency,
            exchange_rate_to_base=q.exchange_rate_to_base,
            exchange_rate_date=q.exchange_rate_date,
            exchange_rate_source=q.exchange_rate_source,
            quotation_tax_rate=q.tax_percentage,
            default_tax_rate=comparison.default_tax_rate,
            tax_included_in_price=q.tax_included_in_price,
            tax_recoverable=tax_rec,
            freight_charges=q.freight_charges or 0.0,
            packaging_charges=q.packaging_charges or 0.0,
            insurance_charges=q.insurance_charges or 0.0,
            customs_duties=q.customs_duties or 0.0,
            other_charges=q.other_charges or 0.0,
            discount_amount=q.discount_amount or 0.0,
            required_quantity=rfq.required_quantity,
            target_uom=rfq.unit_of_measure,
        )

        # Fetch linked supplier quality rating if available
        supp_quality = 75.0
        if q.supplier_id:
            s = db.query(Supplier).filter(Supplier.id == q.supplier_id).first()
            if s and s.quality_rating is not None:
                supp_quality = float(s.quality_rating)

        quotations_payload.append(
            {
                "id": q.id,
                "supplier_name_raw": q.supplier_name_raw,
                "primary_filename": primary_doc,
                "quotation_number": q.quotation_number,
                "quotation_date": q.quotation_date.isoformat() if q.quotation_date else None,
                "validity_days": q.validity_days,
                "currency": q.currency,
                "tax_percentage": q.tax_percentage,
                "tax_included_in_price": q.tax_included_in_price,
                "other_charges": q.other_charges,
                "delivery_lead_time_days": q.delivery_lead_time_days,
                "payment_terms": q.payment_terms,
                "credit_period_days": q.credit_period_days,
                "warranty_months": q.warranty_months,
                "moq": q.moq,
                "exclusions": q.exclusions,
                "is_duplicate": q.is_duplicate,
                "verification_status": q.verification_status,
                "supplier_quality_rating": supp_quality,
                "items": item_dicts,
                "result": calc,
            }
        )

    differences, per_quote_discs = detect_quotation_differences(
        rfq_required_qty=rfq.required_quantity,
        rfq_required_specs=primary_specs,
        quotations_data=quotations_payload,
    )

    ranking = evaluate_and_rank(
        quotations_with_results=quotations_payload,
        per_quote_discrepancies=per_quote_discs,
        weights=comparison.weights_json,
        has_unverified_critical=has_unverified_critical,
    )

    ranked_by_qid = {r["quotation_id"]: r for r in ranking["ranked"]}

    # Persist all results
    valid_lcs = []
    for qp in quotations_payload:
        qid = qp["id"]
        res = qp["result"]
        rk = ranked_by_qid.get(qid)
        if not qp["is_duplicate"] and res["total_landed_cost_base"] > 0 and not res["has_missing_price"]:
            valid_lcs.append(res["total_landed_cost_base"])

        db.add(
            ComparisonResult(
                organisation_id=comparison.organisation_id,
                comparison_id=comparison.id,
                quotation_id=qid,
                material_cost_base=res["material_cost_base"],
                freight_base=res["freight_base"],
                packaging_base=res["packaging_base"],
                insurance_base=res["insurance_base"],
                customs_base=res["customs_base"],
                other_charges_base=res["other_charges_base"],
                discounts_base=res["discounts_base"],
                recoverable_tax_base=res["recoverable_tax_base"],
                non_recoverable_tax_base=res["non_recoverable_tax_base"],
                total_tax_base=res["total_tax_base"],
                total_landed_cost_base=res["total_landed_cost_base"],
                effective_unit_landed_cost=res["effective_unit_landed_cost"],
                breakdown_json=res,
                highlights_json=rk["highlights"] if rk else [],
                discrepancies_json=per_quote_discs.get(qid, []),
            )
        )
        if rk:
            db.add(
                TechnicalEvaluation(
                    organisation_id=comparison.organisation_id,
                    comparison_id=comparison.id,
                    quotation_id=qid,
                    compliance_status=rk["compliance_status"],
                    compliance_score=rk["technical_score"],
                    deviations_json=rk["deviations"],
                    attributes_json=(qp["items"][0]["specifications_json"] if qp["items"] else {}),
                )
            )
            db.add(
                CommercialEvaluation(
                    organisation_id=comparison.organisation_id,
                    comparison_id=comparison.id,
                    quotation_id=qid,
                    delivery_score=rk["delivery_score"],
                    payment_score=rk["payment_score"],
                    quality_score=rk["quality_score"],
                    cost_score=rk["cost_score"],
                    advantages_json=rk["advantages"],
                    disadvantages_json=rk["disadvantages"],
                    risks_json=rk["risks"],
                )
            )
            db.add(
                SupplierScore(
                    organisation_id=comparison.organisation_id,
                    comparison_id=comparison.id,
                    quotation_id=qid,
                    rank_position=rk["rank_position"],
                    total_score=rk["total_score"],
                    cost_score=rk["cost_score"],
                    technical_score=rk["technical_score"],
                    delivery_score=rk["delivery_score"],
                    payment_score=rk["payment_score"],
                    quality_score=rk["quality_score"],
                    weights_snapshot_json=ranking["weights"],
                    explanation=rk["explanation"],
                )
            )

    insights = generate_comparison_insights(
        rfq_title=rfq.title,
        ranked_summary=ranking["summary"],
        ranked_list=ranking["ranked"],
        differences=differences,
        currency=comparison.base_currency,
        has_unverified=has_unverified_critical,
    )

    comparison.ai_provider_mode = insights["provider_mode"]
    comparison.ai_summary = insights["summary"]
    comparison.weights_json = ranking["weights"]
    comparison.has_unverified_critical_fields = has_unverified_critical
    comparison.recommended_quotation_id = ranking.get("recommended_quotation_id")
    if valid_lcs:
        comparison.lowest_landed_cost = round(min(valid_lcs), 2)
        comparison.highest_landed_cost = round(max(valid_lcs), 2)
        comparison.potential_savings = round(max(valid_lcs) - min(valid_lcs), 2)
    else:
        comparison.lowest_landed_cost = None
        comparison.highest_landed_cost = None
        comparison.potential_savings = 0.0
    comparison.updated_at = datetime.now(timezone.utc)

    db.commit()
    return {"ranking": ranking, "differences": differences, "insights": insights}


def build_comparison_detail(db: Session, comparison: QuotationComparison) -> Dict[str, Any]:
    """Assemble full structured payload for UI workspace and PDF/Excel report generation."""
    org = db.query(Organisation).filter(Organisation.id == comparison.organisation_id).first()
    rfq = db.query(RFQ).filter(RFQ.id == comparison.rfq_id).first()
    project = db.query(Project).filter(Project.id == rfq.project_id).first() if (rfq and rfq.project_id) else None
    rfq_items = db.query(RFQItem).filter(RFQItem.rfq_id == rfq.id).order_by(RFQItem.line_number.asc()).all() if rfq else []

    quotes = db.query(Quotation).filter(Quotation.comparison_id == comparison.id).order_by(Quotation.created_at.asc()).all()
    results_map = {r.quotation_id: r for r in db.query(ComparisonResult).filter(ComparisonResult.comparison_id == comparison.id).all()}
    tech_map = {t.quotation_id: t for t in db.query(TechnicalEvaluation).filter(TechnicalEvaluation.comparison_id == comparison.id).all()}
    comm_map = {c.quotation_id: c for c in db.query(CommercialEvaluation).filter(CommercialEvaluation.comparison_id == comparison.id).all()}
    score_map = {s.quotation_id: s for s in db.query(SupplierScore).filter(SupplierScore.comparison_id == comparison.id).all()}

    q_list = []
    all_diffs = []
    for q in quotes:
        items = db.query(ExtractedQuoteItem).filter(ExtractedQuoteItem.quotation_id == q.id).order_by(ExtractedQuoteItem.created_at.asc()).all()
        docs = db.query(QuotationDocument).filter(QuotationDocument.quotation_id == q.id).all()
        res = results_map.get(q.id)
        tech = tech_map.get(q.id)
        comm = comm_map.get(q.id)
        sc = score_map.get(q.id)
        discs = (res.discrepancies_json if res else []) or []
        all_diffs.extend(discs)

        q_list.append(
            {
                "id": q.id,
                "supplier_id": q.supplier_id,
                "supplier_name_raw": q.supplier_name_raw,
                "quotation_number": q.quotation_number,
                "quotation_date": q.quotation_date.isoformat() if q.quotation_date else None,
                "validity_date": q.validity_date.isoformat() if q.validity_date else None,
                "validity_days": q.validity_days,
                "currency": q.currency,
                "exchange_rate_to_base": q.exchange_rate_to_base,
                "exchange_rate_date": q.exchange_rate_date.isoformat() if q.exchange_rate_date else None,
                "exchange_rate_source": q.exchange_rate_source,
                "tax_percentage": q.tax_percentage,
                "tax_included_in_price": q.tax_included_in_price,
                "tax_recoverable_override": q.tax_recoverable_override,
                "freight_charges": q.freight_charges,
                "packaging_charges": q.packaging_charges,
                "insurance_charges": q.insurance_charges,
                "customs_duties": q.customs_duties,
                "other_charges": q.other_charges,
                "discount_amount": q.discount_amount,
                "delivery_lead_time_days": q.delivery_lead_time_days,
                "payment_terms": q.payment_terms,
                "credit_period_days": q.credit_period_days,
                "warranty_months": q.warranty_months,
                "warranty_text": q.warranty_text,
                "moq": q.moq,
                "exclusions": q.exclusions,
                "special_conditions": q.special_conditions,
                "extraction_confidence": q.extraction_confidence,
                "extraction_method": q.extraction_method,
                "verification_status": q.verification_status,
                "is_duplicate": q.is_duplicate,
                "duplicate_of_id": q.duplicate_of_id,
                "processing_error": q.processing_error,
                "provenance_json": q.provenance_json or {},
                "items": [
                    {
                        "id": it.id,
                        "rfq_item_id": it.rfq_item_id,
                        "match_group_key": it.match_group_key,
                        "match_confidence": it.match_confidence,
                        "match_status": it.match_status,
                        "item_code": it.item_code,
                        "description": it.description,
                        "quantity": it.quantity,
                        "unit_of_measure": it.unit_of_measure,
                        "unit_price": it.unit_price,
                        "extended_price": it.extended_price,
                        "tax_percentage": it.tax_percentage,
                        "specifications_json": it.specifications_json or {},
                        "source_page": it.source_page,
                        "source_ref": it.source_ref,
                        "confidence": it.confidence,
                        "missing_fields_json": it.missing_fields_json or [],
                        "is_verified": it.is_verified,
                    }
                    for it in items
                ],
                "documents": [
                    {
                        "id": d.id,
                        "original_filename": d.original_filename,
                        "mime_type": d.mime_type,
                        "file_extension": d.file_extension,
                        "file_size_bytes": d.file_size_bytes,
                        "sha256_hash": d.sha256_hash,
                        "page_count": d.page_count,
                        "processing_status": d.processing_status,
                        "error_message": d.error_message,
                        "extracted_text": (d.extracted_text or "")[:6000],
                    }
                    for d in docs
                ],
                "result": (
                    {
                        "material_cost_base": res.material_cost_base,
                        "freight_base": res.freight_base,
                        "packaging_base": res.packaging_base,
                        "insurance_base": res.insurance_base,
                        "customs_base": res.customs_base,
                        "other_charges_base": res.other_charges_base,
                        "discounts_base": res.discounts_base,
                        "recoverable_tax_base": res.recoverable_tax_base,
                        "non_recoverable_tax_base": res.non_recoverable_tax_base,
                        "total_tax_base": res.total_tax_base,
                        "total_landed_cost_base": res.total_landed_cost_base,
                        "effective_unit_landed_cost": res.effective_unit_landed_cost,
                        "effective_unit_material_ex_tax": (res.breakdown_json or {}).get("effective_unit_material_ex_tax"),
                        "total_payable_with_tax_base": (res.breakdown_json or {}).get("total_payable_with_tax_base"),
                        "breakdown": res.breakdown_json or {},
                        "highlights": res.highlights_json or [],
                        "discrepancies": discs,
                    }
                    if res
                    else None
                ),
                "technical_evaluation": (
                    {
                        "compliance_status": tech.compliance_status,
                        "compliance_score": tech.compliance_score,
                        "deviations": tech.deviations_json or [],
                        "attributes": tech.attributes_json or {},
                        "reviewer_notes": tech.reviewer_notes,
                    }
                    if tech
                    else None
                ),
                "commercial_evaluation": (
                    {
                        "delivery_score": comm.delivery_score,
                        "payment_score": comm.payment_score,
                        "quality_score": comm.quality_score,
                        "cost_score": comm.cost_score,
                        "advantages": comm.advantages_json or [],
                        "disadvantages": comm.disadvantages_json or [],
                        "risks": comm.risks_json or [],
                    }
                    if comm
                    else None
                ),
                "score": (
                    {
                        "rank_position": sc.rank_position,
                        "total_score": sc.total_score,
                        "cost_score": sc.cost_score,
                        "technical_score": sc.technical_score,
                        "delivery_score": sc.delivery_score,
                        "payment_score": sc.payment_score,
                        "quality_score": sc.quality_score,
                        "weights_snapshot": sc.weights_snapshot_json or {},
                        "explanation": sc.explanation,
                    }
                    if sc
                    else None
                ),
            }
        )

    approval_row = (
        db.query(ApprovalWorkflow)
        .filter(ApprovalWorkflow.comparison_id == comparison.id)
        .order_by(ApprovalWorkflow.requested_at.desc())
        .first()
    )
    approval = None
    if approval_row:
        req_u = db.query(User).filter(User.id == approval_row.requested_by).first() if approval_row.requested_by else None
        dec_u = db.query(User).filter(User.id == approval_row.decided_by).first() if approval_row.decided_by else None
        approval = {
            "id": approval_row.id,
            "status": approval_row.status,
            "selected_quotation_id": approval_row.selected_quotation_id,
            "justification": approval_row.justification,
            "decision_comment": approval_row.decision_comment,
            "requested_by_name": req_u.full_name if req_u else None,
            "decided_by_name": dec_u.full_name if dec_u else None,
            "requested_at": approval_row.requested_at.isoformat() if approval_row.requested_at else None,
            "decided_at": approval_row.decided_at.isoformat() if approval_row.decided_at else None,
        }

    # Include failed uploads (documents without quotation_id)
    failed_docs = (
        db.query(QuotationDocument)
        .filter(
            QuotationDocument.comparison_id == comparison.id,
            QuotationDocument.quotation_id == None,
        )
        .all()
    )

    return {
        "organisation": {"id": org.id, "name": org.name} if org else {},
        "comparison": {
            "id": comparison.id,
            "rfq_id": comparison.rfq_id,
            "name": comparison.name,
            "status": comparison.status,
            "base_currency": comparison.base_currency,
            "tax_recoverable": comparison.tax_recoverable,
            "default_tax_rate": comparison.default_tax_rate,
            "weights_json": comparison.weights_json or {},
            "ai_provider_mode": comparison.ai_provider_mode,
            "ai_summary": comparison.ai_summary,
            "recommended_quotation_id": comparison.recommended_quotation_id,
            "has_unverified_critical_fields": comparison.has_unverified_critical_fields,
            "potential_savings": comparison.potential_savings,
            "lowest_landed_cost": comparison.lowest_landed_cost,
            "highest_landed_cost": comparison.highest_landed_cost,
            "created_at": comparison.created_at.isoformat() if comparison.created_at else None,
            "updated_at": comparison.updated_at.isoformat() if comparison.updated_at else None,
        },
        "rfq": (
            {
                "id": rfq.id,
                "rfq_number": rfq.rfq_number,
                "title": rfq.title,
                "project_id": rfq.project_id,
                "project_name": project.name if project else None,
                "category": rfq.category,
                "industry_code": rfq.industry_code,
                "required_quantity": rfq.required_quantity,
                "unit_of_measure": rfq.unit_of_measure,
                "required_delivery_date": rfq.required_delivery_date.isoformat() if rfq.required_delivery_date else None,
                "currency": rfq.currency,
                "technical_requirements": rfq.technical_requirements,
                "additional_comments": rfq.additional_comments,
                "status": rfq.status,
                "is_test_data": rfq.is_test_data,
                "items": [
                    {
                        "id": ri.id,
                        "line_number": ri.line_number,
                        "item_code": ri.item_code,
                        "description": ri.description,
                        "quantity": ri.quantity,
                        "unit_of_measure": ri.unit_of_measure,
                        "target_unit_price": ri.target_unit_price,
                        "specifications_json": ri.specifications_json or {},
                    }
                    for ri in rfq_items
                ],
            }
            if rfq
            else {}
        ),
        "quotations": q_list,
        "failed_documents": [
            {
                "id": fd.id,
                "original_filename": fd.original_filename,
                "processing_status": fd.processing_status,
                "error_message": fd.error_message,
                "created_at": fd.created_at.isoformat() if fd.created_at else None,
            }
            for fd in failed_docs
        ],
        "differences": all_diffs,
        "approval": approval,
        "provider_disclosure": (
            "Live LLM provider active."
            if settings.active_ai_mode == "live_llm"
            else "Deterministic Demo Mode: extraction, OCR, matching, landed-cost calculations, and rankings execute locally with full transparency."
        ),
    }
