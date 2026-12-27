"""Dashboard analytics, suppliers, historical intelligence, templates, files, samples & public endpoints."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.core.config import SAMPLES_DIR, settings
from app.core.security import AuthContext, get_current_context, require_roles, verify_signed_file_token
from app.db.database import get_db
from app.db.models import (
    AuditLog,
    ComparisonResult,
    ContactEnquiry,
    IndustryTemplate,
    Project,
    Quotation,
    QuotationComparison,
    QuotationDocument,
    ReportFile,
    RFQ,
    Supplier,
    SupplierContact,
    SupplierHistory,
    User,
)
from app.services.ai_provider import get_ai_status
from app.services.history_service import get_price_trends

router = APIRouter(tags=["resources"])


class SupplierCreate(BaseModel):
    name: str = Field(min_length=2, max_length=220)
    vendor_code: Optional[str] = None
    industry: Optional[str] = "manufacturing"
    location: Optional[str] = None
    country: Optional[str] = "IN"
    tax_id: Optional[str] = None
    website: Optional[str] = None
    quality_rating: float = Field(default=80.0, ge=0, le=100)
    delivery_rating: float = Field(default=80.0, ge=0, le=100)
    notes: Optional[str] = None
    contact_name: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None


class HistoryEntryCreate(BaseModel):
    supplier_name: str = Field(min_length=2)
    item_key: str = Field(min_length=2)
    item_description: str = Field(min_length=2)
    record_type: str = Field(pattern="^(purchase_order|quotation)$")
    unit_price: float = Field(gt=0)
    quantity: float = Field(gt=0, default=1)
    currency: str = "INR"
    recorded_date: str
    source_ref: Optional[str] = None


class TemplateCreate(BaseModel):
    code: str = Field(min_length=2, max_length=60)
    name: str = Field(min_length=2, max_length=160)
    description: Optional[str] = None
    technical_attributes_json: List[Dict[str, Any]] = []
    commercial_attributes_json: List[Dict[str, Any]] = []
    default_weights_json: Dict[str, float] = {
        "landed_cost": 40,
        "technical_compliance": 25,
        "delivery": 15,
        "payment_terms": 10,
        "quality": 10,
    }


class ContactRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    company: Optional[str] = None
    industry: Optional[str] = None
    monthly_rfqs: Optional[str] = None
    message: Optional[str] = None


@router.get("/dashboard/summary")
def dashboard_summary(
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    industry: Optional[str] = None,
    supplier: Optional[str] = None,
    category: Optional[str] = None,
    project: Optional[str] = None,
    status: Optional[str] = None,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    q = (
        db.query(QuotationComparison, RFQ, Project.name)
        .join(RFQ, QuotationComparison.rfq_id == RFQ.id)
        .outerjoin(Project, RFQ.project_id == Project.id)
        .filter(QuotationComparison.organisation_id == ctx.org_id)
    )
    if industry:
        q = q.filter(RFQ.industry_code == industry)
    if category:
        q = q.filter(RFQ.category == category)
    if project:
        q = q.filter(Project.name == project)
    if status:
        q = q.filter(QuotationComparison.status == status)
    if date_from:
        try:
            q = q.filter(QuotationComparison.created_at >= datetime.fromisoformat(date_from))
        except Exception:
            pass
    if date_to:
        try:
            q = q.filter(QuotationComparison.created_at <= datetime.fromisoformat(date_to + "T23:59:59"))
        except Exception:
            pass

    rows = q.order_by(QuotationComparison.updated_at.desc()).all()
    if supplier:
        filtered = []
        for comp, rfq, pname in rows:
            has_sup = (
                db.query(Quotation)
                .filter(Quotation.comparison_id == comp.id, Quotation.supplier_name_raw.ilike(f"%{supplier}%"))
                .first()
            )
            if has_sup:
                filtered.append((comp, rfq, pname))
        rows = filtered

    total_comparisons = len(rows)
    active_rfqs = sum(1 for c, r, _ in rows if c.status not in ("approved", "rejected"))
    pending_approvals = sum(1 for c, r, _ in rows if c.status == "pending_approval")
    total_savings = sum(float(c.potential_savings or 0) for c, _, _ in rows)

    comp_ids = [c.id for c, _, _ in rows]
    total_quoted_value = 0.0
    evaluated_suppliers = set()
    monthly_map: Dict[str, Dict[str, float]] = defaultdict(lambda: {"quoted_value": 0.0, "savings": 0.0, "count": 0})

    for comp, rfq, pname in rows:
        mkey = (comp.created_at or datetime.now(timezone.utc)).strftime("%b %Y")
        monthly_map[mkey]["savings"] += float(comp.potential_savings or 0)
        monthly_map[mkey]["count"] += 1
        if comp.lowest_landed_cost:
            monthly_map[mkey]["quoted_value"] += float(comp.lowest_landed_cost)

    if comp_ids:
        res_rows = (
            db.query(ComparisonResult, Quotation.supplier_name_raw)
            .join(Quotation, ComparisonResult.quotation_id == Quotation.id)
            .filter(ComparisonResult.comparison_id.in_(comp_ids), Quotation.is_duplicate == False)
            .all()
        )
        for res, sname in res_rows:
            total_quoted_value += float(res.total_landed_cost_base or 0)
            evaluated_suppliers.add(sname)

    # Supplier performance overview from real suppliers table
    suppliers = db.query(Supplier).filter(Supplier.organisation_id == ctx.org_id).order_by(Supplier.quality_rating.desc()).limit(8).all()
    supplier_perf = [
        {
            "name": s.name,
            "quality_rating": float(s.quality_rating or 0),
            "delivery_rating": float(s.delivery_rating or 0),
            "location": s.location or "—",
        }
        for s in suppliers
    ]

    # Incorporate real historical PO totals into monthly trend if comparisons are few
    hist_rows = (
        db.query(SupplierHistory)
        .filter(SupplierHistory.organisation_id == ctx.org_id)
        .order_by(SupplierHistory.recorded_date.asc())
        .all()
    )
    trend_buckets: Dict[str, Dict[str, Any]] = {}
    for h in hist_rows:
        mk = h.recorded_date.strftime("%b %Y")
        sort_k = h.recorded_date.strftime("%Y-%m")
        if mk not in trend_buckets:
            trend_buckets[mk] = {"month": mk, "sort_key": sort_k, "quoted_value": 0.0, "po_spend": 0.0, "avg_unit_price": [], "savings": 0.0}
        val = float(h.unit_price) * float(h.quantity)
        if h.record_type == "purchase_order":
            trend_buckets[mk]["po_spend"] += val
        else:
            trend_buckets[mk]["quoted_value"] += val
        trend_buckets[mk]["avg_unit_price"].append(float(h.unit_price))

    for comp, _, _ in rows:
        mk = (comp.created_at or datetime.now(timezone.utc)).strftime("%b %Y")
        sort_k = (comp.created_at or datetime.now(timezone.utc)).strftime("%Y-%m")
        if mk not in trend_buckets:
            trend_buckets[mk] = {"month": mk, "sort_key": sort_k, "quoted_value": 0.0, "po_spend": 0.0, "avg_unit_price": [], "savings": 0.0}
        trend_buckets[mk]["savings"] += float(comp.potential_savings or 0)
        if comp.lowest_landed_cost:
            trend_buckets[mk]["quoted_value"] += float(comp.lowest_landed_cost)

    monthly_trends = [
        {
            "month": v["month"],
            "quoted_value": round(v["quoted_value"], 2),
            "po_spend": round(v["po_spend"], 2),
            "savings": round(v["savings"], 2),
        }
        for _, v in sorted(trend_buckets.items(), key=lambda kv: kv[1]["sort_key"])
    ][-9:]

    # Filter dropdown options derived from real org records
    all_rfqs = db.query(RFQ).filter(RFQ.organisation_id == ctx.org_id).all()
    all_projects = db.query(Project).filter(Project.organisation_id == ctx.org_id).all()
    all_supp_names = sorted({s.name for s in db.query(Supplier).filter(Supplier.organisation_id == ctx.org_id).all()})

    # Recent activity from AuditLog
    audit_rows = (
        db.query(AuditLog, User.full_name)
        .outerjoin(User, AuditLog.user_id == User.id)
        .filter(AuditLog.organisation_id == ctx.org_id)
        .order_by(AuditLog.created_at.desc())
        .limit(8)
        .all()
    )
    recent_activity = [
        {
            "id": a.id,
            "action": a.action,
            "entity_type": a.entity_type,
            "user_name": uname or "System",
            "details": a.details_json or {},
            "created_at": a.created_at.isoformat() if a.created_at else None,
        }
        for a, uname in audit_rows
    ]

    return {
        "kpis": {
            "total_comparisons": total_comparisons,
            "active_rfqs": active_rfqs,
            "suppliers_evaluated": len(evaluated_suppliers),
            "total_quoted_value": round(total_quoted_value, 2),
            "potential_savings": round(total_savings, 2),
            "pending_approvals": pending_approvals,
            "currency": ctx.organisation.default_currency,
        },
        "recent_comparisons": [
            {
                "id": c.id,
                "name": c.name,
                "rfq_number": r.rfq_number,
                "project_name": p,
                "industry_code": r.industry_code,
                "status": c.status,
                "lowest_landed_cost": c.lowest_landed_cost,
                "potential_savings": c.potential_savings,
                "base_currency": c.base_currency,
                "has_unverified_critical_fields": c.has_unverified_critical_fields,
                "updated_at": c.updated_at.isoformat() if c.updated_at else None,
            }
            for c, r, p in rows[:6]
        ],
        "supplier_performance": supplier_perf,
        "monthly_trends": monthly_trends,
        "recent_activity": recent_activity,
        "filter_options": {
            "industries": sorted({r.industry_code for r in all_rfqs if r.industry_code}),
            "categories": sorted({r.category for r in all_rfqs if r.category}),
            "projects": sorted({p.name for p in all_projects if p.name}),
            "suppliers": all_supp_names,
            "statuses": ["draft", "verification_required", "ready", "pending_approval", "approved", "rejected"],
        },
    }


@router.get("/suppliers")
def list_suppliers(search: Optional[str] = None, ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    q = db.query(Supplier).filter(Supplier.organisation_id == ctx.org_id)
    if search:
        q = q.filter(Supplier.name.ilike(f"%{search}%"))
    rows = q.order_by(Supplier.name.asc()).all()
    return [
        {
            "id": s.id,
            "name": s.name,
            "vendor_code": s.vendor_code,
            "industry": s.industry,
            "location": s.location,
            "country": s.country,
            "tax_id": s.tax_id,
            "website": s.website,
            "quality_rating": s.quality_rating,
            "delivery_rating": s.delivery_rating,
            "is_approved": s.is_approved,
            "is_test_data": s.is_test_data,
            "notes": s.notes,
            "contacts": [
                {"id": c.id, "name": c.name, "email": c.email, "phone": c.phone, "designation": c.designation}
                for c in s.contacts
            ],
        }
        for s in rows
    ]


@router.post("/suppliers", status_code=201)
def create_supplier(
    payload: SupplierCreate,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    s = Supplier(
        organisation_id=ctx.org_id,
        name=payload.name.strip(),
        vendor_code=payload.vendor_code,
        industry=payload.industry,
        location=payload.location,
        country=payload.country,
        tax_id=payload.tax_id,
        website=payload.website,
        quality_rating=payload.quality_rating,
        delivery_rating=payload.delivery_rating,
        notes=payload.notes,
    )
    db.add(s)
    db.flush()
    if payload.contact_name:
        db.add(
            SupplierContact(
                organisation_id=ctx.org_id,
                supplier_id=s.id,
                name=payload.contact_name,
                email=payload.contact_email,
                phone=payload.contact_phone,
                is_primary=True,
            )
        )
    db.commit()
    return {"id": s.id, "name": s.name}


@router.delete("/suppliers/{supplier_id}")
def delete_supplier(
    supplier_id: str,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager"])),
    db: Session = Depends(get_db),
):
    s = db.query(Supplier).filter(Supplier.id == supplier_id, Supplier.organisation_id == ctx.org_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Supplier not found.")
    db.delete(s)
    db.commit()
    return {"deleted": True}


@router.get("/intelligence/trends")
def intelligence_trends(
    item_key: Optional[str] = None,
    supplier_name: Optional[str] = None,
    ctx: AuthContext = Depends(get_current_context),
    db: Session = Depends(get_db),
):
    return get_price_trends(db, ctx.org_id, item_key=item_key, supplier_name=supplier_name)


@router.post("/intelligence/history", status_code=201)
def add_history_entry(
    payload: HistoryEntryCreate,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager", "purchasing_engineer"])),
    db: Session = Depends(get_db),
):
    rec = SupplierHistory(
        organisation_id=ctx.org_id,
        supplier_name=payload.supplier_name.strip(),
        item_key=payload.item_key.strip().lower(),
        item_description=payload.item_description.strip(),
        record_type=payload.record_type,
        unit_price=payload.unit_price,
        quantity=payload.quantity,
        currency=payload.currency.upper(),
        recorded_date=date.fromisoformat(payload.recorded_date[:10]),
        source_ref=payload.source_ref,
    )
    db.add(rec)
    db.commit()
    return {"id": rec.id}


@router.get("/templates")
def list_templates(ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    rows = (
        db.query(IndustryTemplate)
        .filter((IndustryTemplate.is_system == True) | (IndustryTemplate.organisation_id == ctx.org_id))
        .order_by(IndustryTemplate.is_system.desc(), IndustryTemplate.name.asc())
        .all()
    )
    return [
        {
            "id": t.id,
            "code": t.code,
            "name": t.name,
            "description": t.description,
            "is_system": t.is_system,
            "technical_attributes": t.technical_attributes_json or [],
            "commercial_attributes": t.commercial_attributes_json or [],
            "default_weights": t.default_weights_json or {},
            "report_sections": t.report_sections_json or [],
        }
        for t in rows
    ]


@router.post("/templates", status_code=201)
def create_template(
    payload: TemplateCreate,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager"])),
    db: Session = Depends(get_db),
):
    t = IndustryTemplate(
        organisation_id=ctx.org_id,
        code=payload.code.strip().lower().replace(" ", "_"),
        name=payload.name.strip(),
        description=payload.description,
        is_system=False,
        technical_attributes_json=payload.technical_attributes_json,
        commercial_attributes_json=payload.commercial_attributes_json,
        default_weights_json=payload.default_weights_json,
    )
    db.add(t)
    db.commit()
    return {"id": t.id, "code": t.code, "name": t.name}


@router.get("/projects")
def list_projects(ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    rows = db.query(Project).filter(Project.organisation_id == ctx.org_id).order_by(Project.created_at.desc()).all()
    return [{"id": p.id, "name": p.name, "code": p.code, "status": p.status} for p in rows]


@router.get("/files/download")
def download_signed_file(token: str = Query(...), db: Session = Depends(get_db)):
    claims = verify_signed_file_token(token)
    if claims["file_kind"] == "report":
        rec = (
            db.query(ReportFile)
            .filter(ReportFile.id == claims["file_id"], ReportFile.organisation_id == claims["org_id"])
            .first()
        )
        if not rec or not Path(rec.storage_path).exists():
            raise HTTPException(status_code=404, detail="Report file not found.")
        return FileResponse(path=rec.storage_path, filename=rec.filename, media_type=rec.mime_type)
    elif claims["file_kind"] == "document":
        doc = (
            db.query(QuotationDocument)
            .filter(QuotationDocument.id == claims["file_id"], QuotationDocument.organisation_id == claims["org_id"])
            .first()
        )
        if not doc or not Path(doc.storage_path).exists():
            raise HTTPException(status_code=404, detail="Document file not found.")
        return FileResponse(path=doc.storage_path, filename=doc.original_filename, media_type=doc.mime_type or "application/octet-stream")
    raise HTTPException(status_code=400, detail="Unsupported file type.")


@router.get("/samples/files")
def list_sample_files():
    files = []
    if SAMPLES_DIR.exists():
        for p in sorted(SAMPLES_DIR.iterdir()):
            if p.is_file():
                files.append({"filename": p.name, "size_bytes": p.stat().st_size, "download_url": f"/api/v1/samples/files/{p.name}"})
    return files


@router.get("/samples/files/{filename}")
def download_sample_file(filename: str):
    safe = Path(filename).name
    target = SAMPLES_DIR / safe
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Sample file not found.")
    return FileResponse(path=str(target), filename=safe)


@router.get("/integrations/status")
def integrations_status(ctx: AuthContext = Depends(get_current_context)):
    return {
        "ai": get_ai_status(),
        "supabase_configured": bool(settings.SUPABASE_URL),
        "n8n_configured": bool(settings.N8N_WEBHOOK_URL),
        "billing": {
            "enabled": settings.BILLING_ENABLED,
            "razorpay_configured": bool(settings.RAZORPAY_KEY_ID),
            "stripe_configured": bool(settings.STRIPE_SECRET_KEY),
            "message": "Live billing is disabled until Razorpay or Stripe credentials are configured." if not settings.BILLING_ENABLED else "Billing enabled.",
        },
        "n8n_sample_workflow": {
            "name": "QuoteCompare AI — Email Quotation Ingestion",
            "description": "Watch procurement inbox -> filter PDF/XLSX/DOCX attachments -> POST to /api/v1/comparisons/{id}/upload",
            "target_endpoint": "/api/v1/comparisons/{comparison_id}/upload",
            "auth_header": "Authorization: Bearer <YOUR_JWT_TOKEN>",
        },
    }


@router.post("/public/contact", status_code=201)
def submit_contact(payload: ContactRequest, db: Session = Depends(get_db)):
    row = ContactEnquiry(
        full_name=payload.full_name.strip(),
        email=payload.email.lower().strip(),
        company=payload.company,
        industry=payload.industry,
        monthly_rfqs=payload.monthly_rfqs,
        message=payload.message,
    )
    db.add(row)
    db.commit()
    return {"id": row.id, "status": "received", "message": "Thank you! Your enquiry has been saved."}


@router.get("/public/plans")
def get_public_plans():
    return settings.PLAN_LIMITS
