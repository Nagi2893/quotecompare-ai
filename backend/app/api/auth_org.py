"""Authentication, organisation profile, team members, RBAC, and audit log routes."""
from __future__ import annotations

import re
import secrets
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    AuthContext,
    create_access_token,
    get_client_ip,
    get_current_context,
    hash_password,
    require_roles,
    verify_password,
)
from app.db.database import get_db
from app.db.models import AuditLog, Organisation, OrganisationMember, QuotationComparison, User
from app.services.ai_provider import get_ai_status
from app.services.audit_service import log_audit

router = APIRouter(tags=["auth"])


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "org"
    return f"{base}-{secrets.token_hex(3)}"


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    organisation_name: str = Field(min_length=2, max_length=160)
    industry_default: str = "manufacturing"
    currency: str = "INR"


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1)


class ResetPasswordRequest(BaseModel):
    email: EmailStr


class OrgUpdateRequest(BaseModel):
    name: Optional[str] = None
    industry_default: Optional[str] = None
    country: Optional[str] = None
    default_currency: Optional[str] = None
    default_tax_rate: Optional[float] = Field(default=None, ge=0, le=100)
    tax_recoverable_default: Optional[bool] = None


class InviteMemberRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    role: str = Field(pattern="^(admin|procurement_manager|purchasing_engineer|approver|viewer)$")
    job_title: Optional[str] = None


class UpdateMemberRoleRequest(BaseModel):
    role: str = Field(pattern="^(admin|procurement_manager|purchasing_engineer|approver|viewer)$")
    status: Optional[str] = Field(default=None, pattern="^(active|invited|suspended)$")


def _session_payload(user: User, org: Organisation, role: str, db: Session):
    token = create_access_token(user.id, org.id, role, user.email)
    month_start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    comparisons_this_month = (
        db.query(QuotationComparison)
        .filter(
            QuotationComparison.organisation_id == org.id,
            QuotationComparison.created_at >= month_start,
        )
        .count()
    )
    plan_info = settings.PLAN_LIMITS.get(org.plan_tier, settings.PLAN_LIMITS["free"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "job_title": user.job_title,
            "is_demo": user.is_demo,
            "role": role,
        },
        "organisation": {
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "industry_default": org.industry_default,
            "country": org.country,
            "default_currency": org.default_currency,
            "default_tax_rate": org.default_tax_rate,
            "tax_recoverable_default": org.tax_recoverable_default,
            "plan_tier": org.plan_tier,
            "plan_name": plan_info["name"],
            "monthly_comparison_limit": org.monthly_comparison_limit,
            "max_quotes_per_comparison": org.max_quotes_per_comparison,
            "comparisons_this_month": comparisons_this_month,
            "billing_status": org.billing_status,
            "billing_enabled": settings.BILLING_ENABLED,
        },
        "ai_status": get_ai_status(),
    }


@router.post("/auth/register", status_code=201)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        job_title="Procurement Admin",
        is_demo=False,
        email_verified=False,
    )
    org = Organisation(
        name=payload.organisation_name.strip(),
        slug=_slugify(payload.organisation_name),
        industry_default=payload.industry_default,
        default_currency=payload.currency.upper(),
        plan_tier="free",
        monthly_comparison_limit=settings.PLAN_LIMITS["free"]["monthly_comparisons"],
        max_quotes_per_comparison=settings.PLAN_LIMITS["free"]["max_quotes"],
        billing_status="inactive",
    )
    db.add(user)
    db.add(org)
    db.flush()

    db.add(OrganisationMember(organisation_id=org.id, user_id=user.id, role="admin", status="active"))
    log_audit(db, org.id, user.id, "organisation.registered", "organisation", org.id, {"email": email}, get_client_ip(request))
    db.commit()
    return _session_payload(user, org, "admin", db)


@router.post("/auth/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email, User.is_active == True).first()
    if not user or not verify_password(payload.password, user.password_hash or ""):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    member = db.query(OrganisationMember).filter(OrganisationMember.user_id == user.id, OrganisationMember.status == "active").first()
    if not member:
        raise HTTPException(status_code=403, detail="No active organisation membership found.")
    org = db.query(Organisation).filter(Organisation.id == member.organisation_id).first()
    log_audit(db, org.id, user.id, "user.login", "user", user.id, {}, get_client_ip(request))
    db.commit()
    return _session_payload(user, org, member.role, db)


@router.post("/auth/demo")
def demo_login(request: Request, db: Session = Depends(get_db)):
    if not settings.DEMO_MODE:
        raise HTTPException(status_code=403, detail="Demo mode is disabled.")
    user = db.query(User).filter(User.email == "demo@quotecompare.ai").first()
    if not user:
        raise HTTPException(status_code=404, detail="Demo account has not been seeded yet.")
    member = db.query(OrganisationMember).filter(OrganisationMember.user_id == user.id, OrganisationMember.status == "active").first()
    org = db.query(Organisation).filter(Organisation.id == member.organisation_id).first()
    log_audit(db, org.id, user.id, "user.demo_login", "user", user.id, {}, get_client_ip(request))
    db.commit()
    return _session_payload(user, org, member.role, db)


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordRequest):
    # Honest non-SMTP response in local/demo mode without leaking account existence
    return {
        "status": "accepted",
        "message": "If an account exists for that email, a password reset link would be dispatched once email/Supabase Auth SMTP is configured.",
        "email_delivery_configured": False,
    }


@router.get("/auth/me")
def get_me(ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    return _session_payload(ctx.user, ctx.organisation, ctx.role, db)


@router.get("/org")
def get_org(ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    return {
        "organisation": _session_payload(ctx.user, ctx.organisation, ctx.role, db)["organisation"],
        "plans": settings.PLAN_LIMITS,
        "ai_status": get_ai_status(),
    }


@router.patch("/org")
def update_org(
    payload: OrgUpdateRequest,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin", "procurement_manager"])),
    db: Session = Depends(get_db),
):
    org = ctx.organisation
    changes = payload.model_dump(exclude_none=True)
    for k, v in changes.items():
        setattr(org, k, v)
    log_audit(db, org.id, ctx.user_id, "organisation.updated", "organisation", org.id, changes, get_client_ip(request))
    db.commit()
    return _session_payload(ctx.user, org, ctx.role, db)["organisation"]


@router.get("/org/members")
def list_members(ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    rows = (
        db.query(OrganisationMember, User)
        .join(User, OrganisationMember.user_id == User.id)
        .filter(OrganisationMember.organisation_id == ctx.org_id)
        .order_by(OrganisationMember.created_at.asc())
        .all()
    )
    return [
        {
            "id": m.id,
            "user_id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "job_title": u.job_title,
            "role": m.role,
            "status": m.status,
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }
        for m, u in rows
    ]


@router.post("/org/members", status_code=201)
def invite_member(
    payload: InviteMemberRequest,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin"])),
    db: Session = Depends(get_db),
):
    email = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if not user:
        temp_pw = secrets.token_urlsafe(12)
        user = User(
            email=email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(temp_pw),
            job_title=payload.job_title or payload.role.replace("_", " ").title(),
        )
        db.add(user)
        db.flush()

    existing = (
        db.query(OrganisationMember)
        .filter(OrganisationMember.organisation_id == ctx.org_id, OrganisationMember.user_id == user.id)
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="User is already a member of this organisation.")

    member = OrganisationMember(
        organisation_id=ctx.org_id,
        user_id=user.id,
        role=payload.role,
        status="active",
        invited_email=email,
        invited_by=ctx.user_id,
    )
    db.add(member)
    log_audit(db, ctx.org_id, ctx.user_id, "member.invited", "organisation_member", user.id, {"email": email, "role": payload.role}, get_client_ip(request))
    db.commit()
    return {"id": member.id, "user_id": user.id, "email": email, "full_name": user.full_name, "role": member.role, "status": member.status}


@router.patch("/org/members/{member_id}")
def update_member_role(
    member_id: str,
    payload: UpdateMemberRoleRequest,
    request: Request,
    ctx: AuthContext = Depends(require_roles(["admin"])),
    db: Session = Depends(get_db),
):
    member = (
        db.query(OrganisationMember)
        .filter(OrganisationMember.id == member_id, OrganisationMember.organisation_id == ctx.org_id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")
    member.role = payload.role
    if payload.status:
        member.status = payload.status
    log_audit(db, ctx.org_id, ctx.user_id, "member.updated", "organisation_member", member.id, payload.model_dump(exclude_none=True), get_client_ip(request))
    db.commit()
    return {"id": member.id, "role": member.role, "status": member.status}


@router.get("/audit-logs")
def get_audit_logs(limit: int = 80, ctx: AuthContext = Depends(get_current_context), db: Session = Depends(get_db)):
    rows = (
        db.query(AuditLog, User.full_name)
        .outerjoin(User, AuditLog.user_id == User.id)
        .filter(AuditLog.organisation_id == ctx.org_id)
        .order_by(AuditLog.created_at.desc())
        .limit(min(250, max(1, limit)))
        .all()
    )
    return [
        {
            "id": a.id,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "details": a.details_json or {},
            "user_name": uname or "System",
            "ip_address": a.ip_address,
            "created_at": a.created_at.isoformat() if a.created_at else None,
        }
        for a, uname in rows
    ]
