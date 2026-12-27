"""Comparisons, multi-file upload, email text parsing, human verification, approval & reports API."""
from __future__ import annotations

import mimetypes
import re
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import UPLOAD_DIR, settings
from app.core.security import AuthContext, create_signed_file_token, get_client_ip, get_current_context, require_roles
from app.db.database import get_db
from app.db.models import (
    ApprovalWorkflow,
    ExtractedQuoteItem,
    IndustryTemplate,
    Project,
    Quotation,
    QuotationComparison,
    QuotationDocument,
    ReportFile,
    RFQ,
    RFQItem,
    Supplier,
)
from app.services.audit_service import log_audit
from app.services.calculator import get_fx_rate
from app.services.comparison_service import build_comparison_detail, recalculate_comparison
from app.services.document_processor import (
    compute_sha256,
    extract_raw_content,
    extract_structured_quotation,
    validate_upload,
)
from app.services.report_generator import REPORT_LABELS, generate_excel_report, generate_pdf_report

router = APIRouter(tags=["comparisons"])


class CreateComparisonRequest(BaseModel):
    name: str = Field(min_length=2, max_length=220)
    project_name: Optional[str] = None
    rfq_number: str = Field(min_length=2, max_length=100)
    industry_code: str = "manufacturing"
    category: Optional[str] = "Machined Components"
    required_quantity: float = Field(gt=0, default=1000)
    unit_of_measure: str = "pcs"
    required_delivery_date: Optional[str] = None
    currency: str = "INR"
    tax_recoverable: bool = True
    default_tax_rate: float = Field(default=18.0, ge=0, le=100)
    technical_requirements: Optional[str] = None
    additional_comments: Optional[str] = None
    material_grade: Optional[str] = None
    dimensions: Optional[str] = None
    tolerance: Optional[str] = None
    surface_treatment: Optional[str] = None
    drawing_revision: Optional[str] = None


class UpdateComparisonSettingsRequest(BaseModel):
    name: Optional[str] = None
    base_currency: Optional[str] = None
    tax_recoverable: Optional[bool] = None
    default_tax_rate: Optional[float] = Field(default=None, ge=0, le=100)
    weights_json: Optional[Dict[str, float]] = None


class UpdateQuotationRequest(BaseModel):
    supplier_name_raw: Optional[str] = None
    quotation_number: Optional[str] = None
    quotation_date: Optional[str] = None
    validity_days: Optional[int] = None
    currency: Optional[str] = None
    exchange_rate_to_base: Optional[float] = Field(default=None, gt=0)
    exchange_rate_date: Optional[str] = None
    tax_percentage: Optional[float] = Field(default=None, ge=0, le=100)
    tax_included_in_price: Optional[bool] = None
    tax_recoverable_override: Optional[bool] = None
    freight_charges: Optional[float] = Field(default=None, ge=0)
    packaging_charges: Optional[float] = Field(default=None, ge=0)
    insurance_charges: Optional[float] = Field(default=None, ge=0)
    customs_duties: Optional[float] = Field(default=None, ge=0)
    other_charges: Optional[float] = Field(default=None, ge=0)
    discount_amount: Optional[float] = Field(default=None, ge=0)
    delivery_lead_time_days: Optional[int] = Field(default=None, ge=0)
    payment_terms: Optional[str] = None
    credit_period_days: Optional[int] = Field(default=None, ge=0)
    warranty_months: Optional[int] = Field(default=None, ge=0)
    warranty_text: Optional[str] = None
    moq: Optional[float] = Field(default=None, ge=0)
    exclusions: Optional[str] = None
    special_conditions: Optional[str] = None
    verification_status: Optional[str] = Field(default=None, pattern="^(pending|verified|flagged)$")


class QuoteItemPayload(BaseModel):
    item_code: Optional[str] = None
    description: str = Field(min_length=1)
    quantity: Optional[float] = Field(default=None, ge=0)
    unit_of_measure: Optional[str] = "pcs"
    unit_price: Optional[float] = Field(default=None, ge=0)
    tax_percentage: Optional[float] = Field(default=None, ge=0, le=100)
    specifications_json: Optional[Dict[str, Any]] = None
    rfq_item_id: Optional[str] = None
    match_status: Optional[str] = Field(default=None, pattern="^(auto_matched|manual_matched|spec_mismatch|unmatched)$")
    is_verified: Optional[bool] = None


class EmailPasteRequest(BaseModel):
    supplier_name: Optional[str] = None
    email_text: str = Field(min_length=10, max_length=30000)


class ApprovalRequest(BaseModel):
    action: str = Field(pattern="^(submit|approve|reject|return)$")
    selected_quotation_id: Optional[str] = None
    justification: Optional[str] = None
    decision_comment: Optional[str] = None


def _get_org_comparison(db: Session, comp_id: str, org_id: str) -> QuotationComparison:
    comp = (
        db.query(QuotationComparison)
        .filter(QuotationComparison.id == comp_id, QuotationComparison.organisation_id == org_id)
        .first()
    )
    if not comp:
        raise HTTPException(status_code=404, detail="Comparison not found.")
    return comp


def _parse_iso_date(s: Optional[str]) -> Optional[date]:
    if not s:
        return None
    try:
        return date.fromisoformat(s[:10])
    except Exception:
        return None


def _find_or_link_supplier(db: Session, org_id: str, name: str) -> Optional[str]:
    clean = (name or "").strip()
    if not clean:
        return None
    existing = (
        db.query(Supplier)
        .filter(Supplier.organisation_id == org_id, Supplier.name.ilike(f"%{clean[:25]}%"))
        .first()
    )
    return existing.id if existing else None


@router.get("/comparisons")
def list_comparisons(
    status: Optional[str] = None,
    industry: Optional[str] = None,
    search: Optional[str] = None,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    q = (
        db.query(QuotationComparison, RFQ, Project.name)
        .join(RFQ, QuotationComparison.rfq_id == RFQ.id)
        .outerjoin(Project, RFQ.project_id == Project.id)
        .filter(QuotationComparison.organisation_id == ctx.org_id)
    )
    if status:
        q = q.filter(QuotationComparison.status == status)
    if industry:
        q = q.filter(RFQ.industry_code == industry)
    if search:
        like = f"%{search}%"
        q = q.filter((QuotationComparison.name.ilike(like)) | (RFQ.rfq_number.ilike(like)))

    rows = q.order_by(QuotationComparison.updated_at.desc()).all()
    out = []
    for comp, rfq, proj_name in rows:
        quote_count = db.query(Quotation).filter(Quotation.comparison_id == comp.id, Quotation.is_duplicate == False).count()
        out.append(
            {
                "id": comp.id,
                "name": comp.name,
                "rfq_id": rfq.id,
                "rfq_number": rfq.rfq_number,
                "rfq_title": rfq.title,
                "project_name": proj_name,
                "industry_code": rfq.industry_code,
                "category": rfq.category,
                "required_quantity": rfq.required_quantity,
                "unit_of_measure": rfq.unit_of_measure,
                "status": comp.status,
                "base_currency": comp.base_currency,
                "supplier_count": quote_count,
                "lowest_landed_cost": comp.lowest_landed_cost,
                "highest_landed_cost": comp.highest_landed_cost,
                "potential_savings": comp.potential_savings,
                "has_unverified_critical_fields": comp.has_unverified_critical_fields,
                "is_test_data": rfq.is_test_data,
                "updated_at": comp.updated_at.isoformat() if comp.updated_at else None,
                "created_at": comp.created_at.isoformat() if comp.created_at else None,
            }
        )
    return out


@router.post("/comparisons", status_code=201)
def create_comparison(
    payload: CreateComparisonRequest,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    # Enforce configurable monthly quota
    month_start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    used = (
        db.query(QuotationComparison)
        .filter(QuotationComparison.organisation_id == ctx.org_id, QuotationComparison.created_at >= month_start)
        .count()
    )
    if used >= ctx.organisation.monthly_comparison_limit:
        raise HTTPException(
            status_code=402,
            detail=f"Monthly comparison limit ({ctx.organisation.monthly_comparison_limit}) reached for your {ctx.organisation.plan_tier} plan.",
        )

    project = None
    if payload.project_name and payload.project_name.strip():
        project = (
            db.query(Project)
            .filter(Project.organisation_id == ctx.org_id, Project.name == payload.project_name.strip())
            .first()
        )
        if not project:
            project = Project(
                organisation_id=ctx.org_id,
                name=payload.project_name.strip(),
                code=f"PRJ-{uuid.uuid4().hex[:5].upper()}",
                created_by=ctx.user_id,
            )
            db.add(project)
            db.flush()

    tpl = db.query(IndustryTemplate).filter(IndustryTemplate.code == payload.industry_code).first()
    weights = (tpl.default_weights_json if tpl and tpl.default_weights_json else None) or {
        "landed_cost": 40,
        "technical_compliance": 25,
        "delivery": 15,
        "payment_terms": 10,
        "quality": 10,
    }

    rfq = RFQ(
        organisation_id=ctx.org_id,
        project_id=project.id if project else None,
        industry_template_id=tpl.id if tpl else None,
        rfq_number=payload.rfq_number.strip(),
        title=payload.name.strip(),
        category=payload.category,
        industry_code=payload.industry_code,
        required_quantity=payload.required_quantity,
        unit_of_measure=payload.unit_of_measure,
        required_delivery_date=_parse_iso_date(payload.required_delivery_date),
        currency=payload.currency.upper(),
        technical_requirements=payload.technical_requirements,
        additional_comments=payload.additional_comments,
        status="draft",
        created_by=ctx.user_id,
    )
    db.add(rfq)
    db.flush()

    specs = {}
    for k in ("material_grade", "dimensions", "tolerance", "surface_treatment", "drawing_revision"):
        v = getattr(payload, k, None)
        if v:
            specs[k] = v

    db.add(
        RFQItem(
            organisation_id=ctx.org_id,
            rfq_id=rfq.id,
            line_number=1,
            item_code=payload.rfq_number.strip(),
            description=payload.name.strip(),
            quantity=payload.required_quantity,
            unit_of_measure=payload.unit_of_measure,
            specifications_json=specs,
        )
    )

    comp = QuotationComparison(
        organisation_id=ctx.org_id,
        rfq_id=rfq.id,
        name=payload.name.strip(),
        status="draft",
        base_currency=payload.currency.upper(),
        tax_recoverable=payload.tax_recoverable,
        default_tax_rate=payload.default_tax_rate,
        weights_json=weights,
        ai_provider_mode=settings.active_ai_mode,
        has_unverified_critical_fields=False,
        created_by=ctx.user_id,
    )
    db.add(comp)
    db.flush()
    log_audit(db, ctx.org_id, ctx.user_id, "comparison.created", "comparison", comp.id, {"name": comp.name, "rfq": rfq.rfq_number}, get_client_ip(request))
    db.commit()
    return build_comparison_detail(db, comp)


@router.get("/comparisons/{comp_id}")
def get_comparison(comp_id: str, ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    return build_comparison_detail(db, comp)


@router.patch("/comparisons/{comp_id}")
def update_comparison(
    comp_id: str,
    payload: UpdateComparisonSettingsRequest,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    changes = payload.model_dump(exclude_none=True)
    for k, v in changes.items():
        setattr(comp, k, v)
    log_audit(db, ctx.org_id, ctx.user_id, "comparison.settings_updated", "comparison", comp.id, changes, get_client_ip(request))
    recalculate_comparison(db, comp, remat_items=False)
    return build_comparison_detail(db, comp)


@router.delete("/comparisons/{comp_id}")
def delete_comparison(
    comp_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    rfq_id = comp.rfq_id
    # Delete stored uploaded files cleanly
    docs = db.query(QuotationDocument).filter(QuotationDocument.comparison_id == comp.id).all()
    for d in docs:
        try:
            Path(d.storage_path).unlink(missing_ok=True)
        except Exception:
            pass
    db.delete(comp)
    rfq = db.query(RFQ).filter(RFQ.id == rfq_id, RFQ.organisation_id == ctx.org_id).first()
    if rfq:
        db.delete(rfq)
    log_audit(db, ctx.org_id, ctx.user_id, "comparison.deleted", "comparison", comp_id, {}, get_client_ip(request))
    db.commit()
    return {"deleted": True, "id": comp_id}


@router.post("/comparisons/{comp_id}/upload")
async def upload_quotations(
    comp_id: str,
    request: Request,
    files: List[UploadFile] = File(...),
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    if len(files) > settings.MAX_FILES_PER_COMPARISON:
        raise HTTPException(status_code=400, detail=f"Maximum {settings.MAX_FILES_PER_COMPARISON} files per upload batch.")

    org_dir = UPLOAD_DIR / ctx.org_id / comp.id
    org_dir.mkdir(parents=True, exist_ok=True)

    processed_results = []
    for up in files:
        orig_name = Path(up.filename or "document").name
        data = await up.read()
        ext, validation_err = validate_upload(orig_name, data)
        sha = compute_sha256(data)

        if validation_err:
            doc = QuotationDocument(
                organisation_id=ctx.org_id,
                quotation_id=None,
                comparison_id=comp.id,
                original_filename=orig_name,
                storage_path="",
                mime_type=up.content_type or mimetypes.guess_type(orig_name)[0],
                file_extension=ext,
                file_size_bytes=len(data),
                sha256_hash=sha,
                processing_status="failed",
                error_message=validation_err,
                uploaded_by=ctx.user_id,
            )
            db.add(doc)
            processed_results.append({"filename": orig_name, "status": "failed", "error": validation_err})
            continue

        # Duplicate check inside this comparison
        dup_doc = (
            db.query(QuotationDocument)
            .filter(
                QuotationDocument.comparison_id == comp.id,
                QuotationDocument.sha256_hash == sha,
                QuotationDocument.quotation_id != None,
            )
            .first()
        )

        safe_name = f"{uuid.uuid4().hex[:10]}_{re.sub(r'[^A-Za-z0-9._-]', '_', orig_name)}"
        save_path = org_dir / safe_name
        save_path.write_bytes(data)

        try:
            raw = extract_raw_content(save_path, ext)
            extracted = extract_structured_quotation(raw, orig_name)
        except Exception as exc:
            err_msg = f"Failed to parse document safely: {type(exc).__name__}: {str(exc)[:180]}"
            doc = QuotationDocument(
                organisation_id=ctx.org_id,
                quotation_id=None,
                comparison_id=comp.id,
                original_filename=orig_name,
                storage_path=str(save_path),
                mime_type=up.content_type or mimetypes.guess_type(orig_name)[0],
                file_extension=ext,
                file_size_bytes=len(data),
                sha256_hash=sha,
                processing_status="failed",
                error_message=err_msg,
                uploaded_by=ctx.user_id,
            )
            db.add(doc)
            processed_results.append({"filename": orig_name, "status": "failed", "error": err_msg})
            continue

        fx_rate, fx_src = get_fx_rate(extracted["currency"], comp.base_currency)
        q = Quotation(
            organisation_id=ctx.org_id,
            comparison_id=comp.id,
            supplier_id=_find_or_link_supplier(db, ctx.org_id, extracted["supplier_name_raw"]),
            supplier_name_raw=extracted["supplier_name_raw"],
            quotation_number=extracted["quotation_number"],
            quotation_date=_parse_iso_date(extracted["quotation_date"]),
            validity_days=extracted["validity_days"],
            currency=extracted["currency"],
            exchange_rate_to_base=float(fx_rate),
            exchange_rate_date=date.today(),
            exchange_rate_source=fx_src,
            tax_percentage=extracted["tax_percentage"],
            tax_included_in_price=extracted["tax_included_in_price"],
            freight_charges=extracted["freight_charges"],
            packaging_charges=extracted["packaging_charges"],
            insurance_charges=extracted["insurance_charges"],
            customs_duties=extracted["customs_duties"],
            other_charges=extracted["other_charges"],
            discount_amount=extracted["discount_amount"],
            delivery_lead_time_days=extracted["delivery_lead_time_days"],
            payment_terms=extracted["payment_terms"],
            credit_period_days=extracted["credit_period_days"],
            warranty_months=extracted["warranty_months"],
            warranty_text=extracted["warranty_text"],
            moq=extracted["moq"],
            exclusions=extracted["exclusions"],
            special_conditions=extracted["special_conditions"],
            extraction_confidence=extracted["extraction_confidence"],
            extraction_method=extracted["extraction_method"],
            verification_status="flagged" if extracted["missing_fields"] or dup_doc else "pending",
            is_duplicate=bool(dup_doc),
            duplicate_of_id=dup_doc.quotation_id if dup_doc else None,
            provenance_json=extracted["provenance_json"],
        )
        db.add(q)
        db.flush()

        doc = QuotationDocument(
            organisation_id=ctx.org_id,
            quotation_id=q.id,
            comparison_id=comp.id,
            original_filename=orig_name,
            storage_path=str(save_path),
            mime_type=up.content_type or mimetypes.guess_type(orig_name)[0],
            file_extension=ext,
            file_size_bytes=len(data),
            sha256_hash=sha,
            page_count=raw.get("page_count", 1),
            processing_status="duplicate" if dup_doc else "processed",
            error_message="Duplicate file matching an existing quotation in this comparison (SHA-256 match)." if dup_doc else None,
            extracted_text=raw.get("full_text", "")[:20000],
            uploaded_by=ctx.user_id,
        )
        db.add(doc)

        for it in extracted["items"]:
            db.add(
                ExtractedQuoteItem(
                    organisation_id=ctx.org_id,
                    quotation_id=q.id,
                    item_code=it.get("item_code"),
                    description=it["description"],
                    quantity=it.get("quantity"),
                    unit_of_measure=it.get("unit_of_measure") or "pcs",
                    unit_price=it.get("unit_price"),
                    extended_price=it.get("extended_price"),
                    tax_percentage=it.get("tax_percentage"),
                    specifications_json=it.get("specifications_json") or {},
                    source_page=it.get("source_page"),
                    source_ref=it.get("source_ref"),
                    confidence=it.get("confidence", 0.0),
                    missing_fields_json=it.get("missing_fields_json") or [],
                    is_verified=False,
                )
            )

        processed_results.append(
            {
                "filename": orig_name,
                "quotation_id": q.id,
                "supplier_name": q.supplier_name_raw,
                "status": "duplicate" if dup_doc else "processed",
                "is_duplicate": bool(dup_doc),
                "parser_used": raw.get("parser_used"),
                "confidence": q.extraction_confidence,
                "items_extracted": len(extracted["items"]),
                "missing_fields": extracted["missing_fields"],
            }
        )

    comp.status = "verification_required"
    rfq = db.query(RFQ).filter(RFQ.id == comp.rfq_id).first()
    if rfq:
        rfq.status = "in_review"
    log_audit(db, ctx.org_id, ctx.user_id, "quotations.uploaded", "comparison", comp.id, {"files": [r["filename"] for r in processed_results]}, get_client_ip(request))
    db.commit()
    recalculate_comparison(db, comp, remat_items=True)
    return {"upload_results": processed_results, "detail": build_comparison_detail(db, comp)}


@router.post("/comparisons/{comp_id}/paste-email")
def paste_email_quotation(
    comp_id: str,
    payload: EmailPasteRequest,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    raw = {
        "full_text": payload.email_text,
        "pages": [{"page": 1, "text": payload.email_text, "ref": "email"}],
        "tables": [],
        "page_count": 1,
        "parser_used": "email_text_parser",
        "warnings": [],
    }
    extracted = extract_structured_quotation(raw, "email_quotation.txt")
    if payload.supplier_name and payload.supplier_name.strip():
        extracted["supplier_name_raw"] = payload.supplier_name.strip()

    fx_rate, fx_src = get_fx_rate(extracted["currency"], comp.base_currency)
    q = Quotation(
        organisation_id=ctx.org_id,
        comparison_id=comp.id,
        supplier_id=_find_or_link_supplier(db, ctx.org_id, extracted["supplier_name_raw"]),
        supplier_name_raw=extracted["supplier_name_raw"],
        quotation_number=extracted["quotation_number"],
        quotation_date=_parse_iso_date(extracted["quotation_date"]),
        validity_days=extracted["validity_days"],
        currency=extracted["currency"],
        exchange_rate_to_base=float(fx_rate),
        exchange_rate_date=date.today(),
        exchange_rate_source=fx_src,
        tax_percentage=extracted["tax_percentage"],
        tax_included_in_price=extracted["tax_included_in_price"],
        freight_charges=extracted["freight_charges"],
        packaging_charges=extracted["packaging_charges"],
        insurance_charges=extracted["insurance_charges"],
        customs_duties=extracted["customs_duties"],
        other_charges=extracted["other_charges"],
        discount_amount=extracted["discount_amount"],
        delivery_lead_time_days=extracted["delivery_lead_time_days"],
        payment_terms=extracted["payment_terms"],
        credit_period_days=extracted["credit_period_days"],
        warranty_months=extracted["warranty_months"],
        warranty_text=extracted["warranty_text"],
        moq=extracted["moq"],
        exclusions=extracted["exclusions"],
        special_conditions=extracted["special_conditions"],
        extraction_confidence=extracted["extraction_confidence"],
        extraction_method=extracted["extraction_method"],
        verification_status="pending",
        provenance_json=extracted["provenance_json"],
    )
    db.add(q)
    db.flush()

    for it in extracted["items"]:
        db.add(
            ExtractedQuoteItem(
                organisation_id=ctx.org_id,
                quotation_id=q.id,
                item_code=it.get("item_code"),
                description=it["description"],
                quantity=it.get("quantity"),
                unit_of_measure=it.get("unit_of_measure") or "pcs",
                unit_price=it.get("unit_price"),
                extended_price=it.get("extended_price"),
                specifications_json=it.get("specifications_json") or {},
                source_page=1,
                source_ref="email body",
                confidence=it.get("confidence", 70.0),
                missing_fields_json=it.get("missing_fields_json") or [],
            )
        )
    log_audit(db, ctx.org_id, ctx.user_id, "quotation.email_parsed", "quotation", q.id, {"supplier": q.supplier_name_raw}, get_client_ip(request))
    db.commit()
    recalculate_comparison(db, comp, remat_items=True)
    return build_comparison_detail(db, comp)


@router.patch("/comparisons/{comp_id}/quotations/{quotation_id}")
def update_quotation(
    comp_id: str,
    quotation_id: str,
    payload: UpdateQuotationRequest,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    q = (
        db.query(Quotation)
        .filter(Quotation.id == quotation_id, Quotation.comparison_id == comp.id, Quotation.organisation_id == ctx.org_id)
        .first()
    )
    if not q:
        raise HTTPException(status_code=404, detail="Quotation not found.")
    changes = payload.model_dump(exclude_unset=True)
    if "quotation_date" in changes:
        changes["quotation_date"] = _parse_iso_date(changes["quotation_date"])
    if "exchange_rate_date" in changes:
        changes["exchange_rate_date"] = _parse_iso_date(changes["exchange_rate_date"])
    if "currency" in changes and changes["currency"]:
        changes["currency"] = changes["currency"].upper()
        if "exchange_rate_to_base" not in changes:
            fx, src = get_fx_rate(changes["currency"], comp.base_currency)
            changes["exchange_rate_to_base"] = float(fx)
            changes["exchange_rate_source"] = src
            changes["exchange_rate_date"] = date.today()
    for k, v in changes.items():
        setattr(q, k, v)
    log_audit(
        db, ctx.org_id, ctx.user_id, "quotation.manually_corrected", "quotation", q.id,
        {k: str(v) for k, v in changes.items()}, get_client_ip(request),
    )
    db.commit()
    recalculate_comparison(db, comp, remat_items=False)
    return build_comparison_detail(db, comp)


@router.delete("/comparisons/{comp_id}/quotations/{quotation_id}")
def delete_quotation(
    comp_id: str,
    quotation_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    q = (
        db.query(Quotation)
        .filter(Quotation.id == quotation_id, Quotation.comparison_id == comp.id, Quotation.organisation_id == ctx.org_id)
        .first()
    )
    if not q:
        raise HTTPException(status_code=404, detail="Quotation not found.")
    sname = q.supplier_name_raw
    db.delete(q)
    log_audit(db, ctx.org_id, ctx.user_id, "quotation.deleted", "quotation", quotation_id, {"supplier": sname}, get_client_ip(request))
    db.commit()
    recalculate_comparison(db, comp, remat_items=False)
    return build_comparison_detail(db, comp)


@router.post("/comparisons/{comp_id}/quotations/{quotation_id}/items")
def add_quote_item(
    comp_id: str,
    quotation_id: str,
    payload: QuoteItemPayload,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    q = db.query(Quotation).filter(Quotation.id == quotation_id, Quotation.comparison_id == comp.id).first()
    if not q:
        raise HTTPException(status_code=404, detail="Quotation not found.")
    ext_price = (payload.quantity * payload.unit_price) if (payload.quantity is not None and payload.unit_price is not None) else None
    item = ExtractedQuoteItem(
        organisation_id=ctx.org_id,
        quotation_id=q.id,
        item_code=payload.item_code,
        description=payload.description,
        quantity=payload.quantity,
        unit_of_measure=payload.unit_of_measure or "pcs",
        unit_price=payload.unit_price,
        extended_price=ext_price,
        tax_percentage=payload.tax_percentage,
        specifications_json=payload.specifications_json or {},
        source_ref="Manual Entry",
        confidence=100.0,
        is_verified=True,
    )
    db.add(item)
    log_audit(db, ctx.org_id, ctx.user_id, "quote_item.added", "extracted_quote_item", q.id, {"description": payload.description}, get_client_ip(request))
    db.commit()
    recalculate_comparison(db, comp, remat_items=True)
    return build_comparison_detail(db, comp)


@router.patch("/comparisons/{comp_id}/items/{item_id}")
def update_quote_item(
    comp_id: str,
    item_id: str,
    payload: QuoteItemPayload,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    it = db.query(ExtractedQuoteItem).filter(ExtractedQuoteItem.id == item_id, ExtractedQuoteItem.organisation_id == ctx.org_id).first()
    if not it:
        raise HTTPException(status_code=404, detail="Line item not found.")
    changes = payload.model_dump(exclude_unset=True)
    for k, v in changes.items():
        setattr(it, k, v)
    if it.quantity is not None and it.unit_price is not None:
        it.extended_price = round(it.quantity * it.unit_price, 2)
    if "is_verified" not in changes:
        it.is_verified = True
    it.missing_fields_json = [k for k in ("quantity", "unit_price") if getattr(it, k) is None]
    log_audit(db, ctx.org_id, ctx.user_id, "quote_item.corrected", "extracted_quote_item", it.id, {"description": it.description, "unit_price": it.unit_price}, get_client_ip(request))
    db.commit()
    recalculate_comparison(db, comp, remat_items=(payload.match_status is None))
    return build_comparison_detail(db, comp)


@router.delete("/comparisons/{comp_id}/items/{item_id}")
def delete_quote_item(
    comp_id: str,
    item_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    it = db.query(ExtractedQuoteItem).filter(ExtractedQuoteItem.id == item_id, ExtractedQuoteItem.organisation_id == ctx.org_id).first()
    if not it:
        raise HTTPException(status_code=404, detail="Line item not found.")
    db.delete(it)
    log_audit(db, ctx.org_id, ctx.user_id, "quote_item.deleted", "extracted_quote_item", item_id, {}, get_client_ip(request))
    db.commit()
    recalculate_comparison(db, comp, remat_items=False)
    return build_comparison_detail(db, comp)


@router.post("/comparisons/{comp_id}/verify-all")
def verify_all_quotations(
    comp_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    quotes = db.query(Quotation).filter(Quotation.comparison_id == comp.id, Quotation.is_duplicate == False).all()
    for q in quotes:
        q.verification_status = "verified"
        for it in db.query(ExtractedQuoteItem).filter(ExtractedQuoteItem.quotation_id == q.id).all():
            it.is_verified = True
    comp.status = "ready"
    comp.has_unverified_critical_fields = False
    log_audit(db, ctx.org_id, ctx.user_id, "comparison.verified_all", "comparison", comp.id, {"count": len(quotes)}, get_client_ip(request))
    db.commit()
    recalculate_comparison(db, comp, remat_items=False)
    return build_comparison_detail(db, comp)


@router.post("/comparisons/{comp_id}/recalculate")
def trigger_recalculate(comp_id: str, ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    recalculate_comparison(db, comp, remat_items=True)
    return build_comparison_detail(db, comp)


@router.post("/comparisons/{comp_id}/approval")
def manage_approval(
    comp_id: str,
    payload: ApprovalRequest,
    request: Request,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    rfq = db.query(RFQ).filter(RFQ.id == comp.rfq_id).first()

    if payload.action == "submit":
        if ctx.role not in ("admin", "procurement_manager", "purchasing_engineer"):
            raise HTTPException(status_code=403, detail="Only purchasing engineers, managers, or admins can submit for approval.")
        wf = ApprovalWorkflow(
            organisation_id=ctx.org_id,
            comparison_id=comp.id,
            selected_quotation_id=payload.selected_quotation_id or comp.recommended_quotation_id,
            status="pending",
            requested_by=ctx.user_id,
            justification=payload.justification,
        )
        db.add(wf)
        comp.status = "pending_approval"
        if rfq:
            rfq.status = "pending_approval"
        log_audit(db, ctx.org_id, ctx.user_id, "approval.submitted", "comparison", comp.id, {"selected_quotation_id": wf.selected_quotation_id}, get_client_ip(request))
    else:
        if ctx.role not in ("admin", "procurement_manager", "approver"):
            raise HTTPException(status_code=403, detail="Only an Approver, Procurement Manager, or Admin may approve or reject comparisons.")
        wf = (
            db.query(ApprovalWorkflow)
            .filter(ApprovalWorkflow.comparison_id == comp.id)
            .order_by(ApprovalWorkflow.requested_at.desc())
            .first()
        )
        if not wf:
            wf = ApprovalWorkflow(
                organisation_id=ctx.org_id,
                comparison_id=comp.id,
                selected_quotation_id=payload.selected_quotation_id or comp.recommended_quotation_id,
                requested_by=ctx.user_id,
            )
            db.add(wf)
        status_map = {"approve": "approved", "reject": "rejected", "return": "returned"}
        wf.status = status_map[payload.action]
        wf.decided_by = ctx.user_id
        wf.decided_at = datetime.now(timezone.utc)
        wf.decision_comment = payload.decision_comment
        if payload.selected_quotation_id:
            wf.selected_quotation_id = payload.selected_quotation_id
        comp.status = "approved" if wf.status == "approved" else ("rejected" if wf.status == "rejected" else "ready")
        if rfq:
            rfq.status = comp.status
        log_audit(db, ctx.org_id, ctx.user_id, f"approval.{wf.status}", "comparison", comp.id, {"comment": payload.decision_comment, "selected_quotation_id": wf.selected_quotation_id}, get_client_ip(request))

    db.commit()
    return build_comparison_detail(db, comp)


@router.get("/comparisons/{comp_id}/reports")
def list_reports(comp_id: str, ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    rows = (
        db.query(ReportFile)
        .filter(ReportFile.comparison_id == comp.id, ReportFile.organisation_id == ctx.org_id)
        .order_by(ReportFile.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "report_type": r.report_type,
            "label": REPORT_LABELS.get(r.report_type, r.report_type),
            "filename": r.filename,
            "mime_type": r.mime_type,
            "file_size_bytes": r.file_size_bytes,
            "download_url": f"/api/v1/files/download?token={create_signed_file_token('report', r.id, ctx.org_id)}",
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.post("/comparisons/{comp_id}/reports/{report_type}")
def create_report(
    comp_id: str,
    report_type: str,
    request: Request,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    if report_type not in REPORT_LABELS:
        raise HTTPException(status_code=400, detail=f"Invalid report type. Supported: {', '.join(REPORT_LABELS.keys())}")
    comp = _get_org_comparison(db, comp_id, ctx.org_id)
    detail = build_comparison_detail(db, comp)
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", comp.name).strip("_")[:40]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    if report_type == "comparison_excel":
        filename = f"QuoteCompare_{slug}_{stamp}.xlsx"
        out_path = generate_excel_report(context=detail, output_filename=filename, prepared_by=ctx.user.full_name)
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        filename = f"QuoteCompare_{report_type}_{slug}_{stamp}.pdf"
        out_path = generate_pdf_report(report_type=report_type, context=detail, output_filename=filename, prepared_by=ctx.user.full_name)
        mime = "application/pdf"

    rec = ReportFile(
        organisation_id=ctx.org_id,
        comparison_id=comp.id,
        report_type=report_type,
        filename=filename,
        storage_path=str(out_path),
        mime_type=mime,
        file_size_bytes=out_path.stat().st_size,
        generated_by=ctx.user_id,
    )
    db.add(rec)
    log_audit(db, ctx.org_id, ctx.user_id, "report.generated", "report_file", rec.id, {"report_type": report_type, "filename": filename}, get_client_ip(request))
    db.commit()
    token = create_signed_file_token("report", rec.id, ctx.org_id)
    return {
        "id": rec.id,
        "report_type": rec.report_type,
        "label": REPORT_LABELS[report_type],
        "filename": rec.filename,
        "mime_type": rec.mime_type,
        "file_size_bytes": rec.file_size_bytes,
        "download_url": f"/api/v1/files/download?token={token}",
        "created_at": rec.created_at.isoformat() if rec.created_at else None,
    }


@router.get("/comparisons/{comp_id}/documents/{doc_id}/signed-url")
def get_document_signed_url(
    comp_id: str,
    doc_id: str,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    doc = (
        db.query(QuotationDocument)
        .filter(
            QuotationDocument.id == doc_id,
            QuotationDocument.comparison_id == comp_id,
            QuotationDocument.organisation_id == ctx.org_id,
        )
        .first()
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    token = create_signed_file_token("document", doc.id, ctx.org_id)
    return {"download_url": f"/api/v1/files/download?token={token}", "filename": doc.original_filename}
