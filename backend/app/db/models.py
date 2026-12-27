"""Relational SQLAlchemy ORM models matching supabase/schema.sql (21+ tables)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.db.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Organisation(Base):
    __tablename__ = "organisations"

    id = Column(String(36), primary_key=True, default=_uuid)
    name = Column(String(200), nullable=False)
    slug = Column(String(200), nullable=False, unique=True, index=True)
    industry_default = Column(String(80), nullable=False, default="manufacturing")
    country = Column(String(10), nullable=False, default="IN")
    default_currency = Column(String(10), nullable=False, default="INR")
    default_tax_rate = Column(Float, nullable=False, default=18.0)
    tax_recoverable_default = Column(Boolean, nullable=False, default=True)
    plan_tier = Column(String(40), nullable=False, default="business")
    monthly_comparison_limit = Column(Integer, nullable=False, default=100)
    max_quotes_per_comparison = Column(Integer, nullable=False, default=15)
    billing_status = Column(String(40), nullable=False, default="inactive")
    logo_url = Column(Text, nullable=True)
    settings_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=_uuid)
    email = Column(String(255), nullable=False, unique=True, index=True)
    full_name = Column(String(200), nullable=False)
    password_hash = Column(String(255), nullable=True)
    job_title = Column(String(120), nullable=True)
    avatar_url = Column(Text, nullable=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True)
    email_verified = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class OrganisationMember(Base):
    __tablename__ = "organisation_members"
    __table_args__ = (UniqueConstraint("organisation_id", "user_id", name="uq_org_user"),)

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(40), nullable=False, default="purchasing_engineer")
    status = Column(String(30), nullable=False, default="active")
    invited_email = Column(String(255), nullable=True)
    invited_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)


class IndustryTemplate(Base):
    __tablename__ = "industry_templates"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=True, index=True)
    code = Column(String(80), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    is_system = Column(Boolean, nullable=False, default=False)
    technical_attributes_json = Column(JSON, nullable=False, default=list)
    commercial_attributes_json = Column(JSON, nullable=False, default=list)
    default_weights_json = Column(JSON, nullable=False, default=dict)
    report_sections_json = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), default=_now)


class Supplier(Base):
    __tablename__ = "suppliers"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(250), nullable=False, index=True)
    vendor_code = Column(String(80), nullable=True)
    industry = Column(String(80), nullable=True)
    location = Column(String(200), nullable=True)
    country = Column(String(10), nullable=True, default="IN")
    tax_id = Column(String(80), nullable=True)
    website = Column(String(255), nullable=True)
    quality_rating = Column(Float, default=80.0)
    delivery_rating = Column(Float, default=80.0)
    is_approved = Column(Boolean, nullable=False, default=True)
    is_test_data = Column(Boolean, nullable=False, default=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)

    contacts = relationship("SupplierContact", back_populates="supplier", cascade="all, delete-orphan")


class SupplierContact(Base):
    __tablename__ = "supplier_contacts"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    supplier_id = Column(String(36), ForeignKey("suppliers.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    email = Column(String(255), nullable=True)
    phone = Column(String(50), nullable=True)
    designation = Column(String(120), nullable=True)
    is_primary = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)

    supplier = relationship("Supplier", back_populates="contacts")


class Project(Base):
    __tablename__ = "projects"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    code = Column(String(80), nullable=True)
    description = Column(Text, nullable=True)
    department = Column(String(120), nullable=True)
    status = Column(String(30), nullable=False, default="active")
    created_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)


class RFQ(Base):
    __tablename__ = "rfqs"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    industry_template_id = Column(String(36), ForeignKey("industry_templates.id", ondelete="SET NULL"), nullable=True)
    rfq_number = Column(String(100), nullable=False, index=True)
    title = Column(String(250), nullable=False)
    category = Column(String(120), nullable=True)
    industry_code = Column(String(80), nullable=False, default="manufacturing")
    required_quantity = Column(Float, nullable=False, default=1.0)
    unit_of_measure = Column(String(40), nullable=False, default="pcs")
    required_delivery_date = Column(Date, nullable=True)
    currency = Column(String(10), nullable=False, default="INR")
    technical_requirements = Column(Text, nullable=True)
    additional_comments = Column(Text, nullable=True)
    status = Column(String(40), nullable=False, default="draft", index=True)
    is_test_data = Column(Boolean, nullable=False, default=False)
    created_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)

    items = relationship("RFQItem", back_populates="rfq", cascade="all, delete-orphan")


class RFQItem(Base):
    __tablename__ = "rfq_items"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    rfq_id = Column(String(36), ForeignKey("rfqs.id", ondelete="CASCADE"), nullable=False, index=True)
    line_number = Column(Integer, nullable=False, default=1)
    item_code = Column(String(100), nullable=True)
    description = Column(Text, nullable=False)
    quantity = Column(Float, nullable=False, default=1.0)
    unit_of_measure = Column(String(40), nullable=False, default="pcs")
    target_unit_price = Column(Float, nullable=True)
    specifications_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=_now)

    rfq = relationship("RFQ", back_populates="items")


class QuotationComparison(Base):
    __tablename__ = "quotation_comparisons"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    rfq_id = Column(String(36), ForeignKey("rfqs.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(250), nullable=False)
    status = Column(String(40), nullable=False, default="draft", index=True)
    base_currency = Column(String(10), nullable=False, default="INR")
    tax_recoverable = Column(Boolean, nullable=False, default=True)
    default_tax_rate = Column(Float, nullable=False, default=18.0)
    weights_json = Column(
        JSON,
        nullable=False,
        default=lambda: {
            "landed_cost": 40,
            "technical_compliance": 25,
            "delivery": 15,
            "payment_terms": 10,
            "quality": 10,
        },
    )
    ai_provider_mode = Column(String(60), nullable=False, default="deterministic_demo")
    ai_summary = Column(Text, nullable=True)
    recommended_quotation_id = Column(String(36), nullable=True)
    has_unverified_critical_fields = Column(Boolean, nullable=False, default=True)
    potential_savings = Column(Float, default=0.0)
    lowest_landed_cost = Column(Float, nullable=True)
    highest_landed_cost = Column(Float, nullable=True)
    created_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class Quotation(Base):
    __tablename__ = "quotations"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    supplier_id = Column(String(36), ForeignKey("suppliers.id", ondelete="SET NULL"), nullable=True)
    supplier_name_raw = Column(String(250), nullable=False)
    quotation_number = Column(String(120), nullable=True)
    quotation_date = Column(Date, nullable=True)
    validity_date = Column(Date, nullable=True)
    validity_days = Column(Integer, nullable=True)
    currency = Column(String(10), nullable=False, default="INR")
    exchange_rate_to_base = Column(Float, nullable=False, default=1.0)
    exchange_rate_date = Column(Date, nullable=True)
    exchange_rate_source = Column(String(120), default="manual_default")
    tax_percentage = Column(Float, nullable=True)
    tax_included_in_price = Column(Boolean, nullable=False, default=False)
    tax_recoverable_override = Column(Boolean, nullable=True)
    freight_charges = Column(Float, default=0.0)
    packaging_charges = Column(Float, default=0.0)
    insurance_charges = Column(Float, default=0.0)
    customs_duties = Column(Float, default=0.0)
    other_charges = Column(Float, default=0.0)
    discount_amount = Column(Float, default=0.0)
    delivery_lead_time_days = Column(Integer, nullable=True)
    payment_terms = Column(String(255), nullable=True)
    credit_period_days = Column(Integer, nullable=True)
    warranty_months = Column(Integer, nullable=True)
    warranty_text = Column(String(255), nullable=True)
    moq = Column(Float, nullable=True)
    exclusions = Column(Text, nullable=True)
    special_conditions = Column(Text, nullable=True)
    extraction_confidence = Column(Float, default=0.0)
    extraction_method = Column(String(80), default="deterministic_demo")
    verification_status = Column(String(30), nullable=False, default="pending")
    is_duplicate = Column(Boolean, nullable=False, default=False)
    duplicate_of_id = Column(String(36), ForeignKey("quotations.id", ondelete="SET NULL"), nullable=True)
    processing_error = Column(Text, nullable=True)
    provenance_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)

    items = relationship("ExtractedQuoteItem", back_populates="quotation", cascade="all, delete-orphan")
    documents = relationship("QuotationDocument", back_populates="quotation", cascade="all, delete-orphan")


class QuotationDocument(Base):
    __tablename__ = "quotation_documents"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    quotation_id = Column(String(36), ForeignKey("quotations.id", ondelete="CASCADE"), nullable=True, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = Column(String(300), nullable=False)
    storage_path = Column(Text, nullable=False)
    mime_type = Column(String(120), nullable=True)
    file_extension = Column(String(20), nullable=True)
    file_size_bytes = Column(Integer, nullable=False)
    sha256_hash = Column(String(64), nullable=False, index=True)
    page_count = Column(Integer, nullable=True)
    processing_status = Column(String(30), nullable=False, default="uploaded")
    error_message = Column(Text, nullable=True)
    extracted_text = Column(Text, nullable=True)
    uploaded_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)

    quotation = relationship("Quotation", back_populates="documents")


class ExtractedQuoteItem(Base):
    __tablename__ = "extracted_quote_items"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    quotation_id = Column(String(36), ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True)
    rfq_item_id = Column(String(36), ForeignKey("rfq_items.id", ondelete="SET NULL"), nullable=True)
    match_group_key = Column(String(120), nullable=True)
    match_confidence = Column(Float, default=0.0)
    match_status = Column(String(30), nullable=False, default="unmatched")
    item_code = Column(String(100), nullable=True)
    description = Column(Text, nullable=False)
    quantity = Column(Float, nullable=True)
    unit_of_measure = Column(String(40), default="pcs")
    uom_conversion_factor = Column(Float, default=1.0)
    unit_price = Column(Float, nullable=True)
    extended_price = Column(Float, nullable=True)
    tax_percentage = Column(Float, nullable=True)
    specifications_json = Column(JSON, nullable=False, default=dict)
    source_page = Column(Integer, nullable=True)
    source_ref = Column(String(160), nullable=True)
    confidence = Column(Float, default=0.0)
    missing_fields_json = Column(JSON, nullable=False, default=list)
    is_verified = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)

    quotation = relationship("Quotation", back_populates="items")


class ComparisonResult(Base):
    __tablename__ = "comparison_results"
    __table_args__ = (UniqueConstraint("comparison_id", "quotation_id", name="uq_comp_res"),)

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    quotation_id = Column(String(36), ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True)
    material_cost_base = Column(Float, nullable=False, default=0.0)
    freight_base = Column(Float, nullable=False, default=0.0)
    packaging_base = Column(Float, nullable=False, default=0.0)
    insurance_base = Column(Float, nullable=False, default=0.0)
    customs_base = Column(Float, nullable=False, default=0.0)
    other_charges_base = Column(Float, nullable=False, default=0.0)
    discounts_base = Column(Float, nullable=False, default=0.0)
    recoverable_tax_base = Column(Float, nullable=False, default=0.0)
    non_recoverable_tax_base = Column(Float, nullable=False, default=0.0)
    total_tax_base = Column(Float, nullable=False, default=0.0)
    total_landed_cost_base = Column(Float, nullable=False, default=0.0)
    effective_unit_landed_cost = Column(Float, nullable=False, default=0.0)
    breakdown_json = Column(JSON, nullable=False, default=dict)
    highlights_json = Column(JSON, nullable=False, default=list)
    discrepancies_json = Column(JSON, nullable=False, default=list)
    calculated_at = Column(DateTime(timezone=True), default=_now)


class TechnicalEvaluation(Base):
    __tablename__ = "technical_evaluations"
    __table_args__ = (UniqueConstraint("comparison_id", "quotation_id", name="uq_tech_eval"),)

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    quotation_id = Column(String(36), ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True)
    compliance_status = Column(String(40), nullable=False, default="pending")
    compliance_score = Column(Float, nullable=False, default=0.0)
    deviations_json = Column(JSON, nullable=False, default=list)
    attributes_json = Column(JSON, nullable=False, default=dict)
    reviewer_notes = Column(Text, nullable=True)
    reviewed_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class CommercialEvaluation(Base):
    __tablename__ = "commercial_evaluations"
    __table_args__ = (UniqueConstraint("comparison_id", "quotation_id", name="uq_comm_eval"),)

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    quotation_id = Column(String(36), ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True)
    delivery_score = Column(Float, nullable=False, default=0.0)
    payment_score = Column(Float, nullable=False, default=0.0)
    quality_score = Column(Float, nullable=False, default=0.0)
    cost_score = Column(Float, nullable=False, default=0.0)
    advantages_json = Column(JSON, nullable=False, default=list)
    disadvantages_json = Column(JSON, nullable=False, default=list)
    risks_json = Column(JSON, nullable=False, default=list)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class SupplierScore(Base):
    __tablename__ = "supplier_scores"
    __table_args__ = (UniqueConstraint("comparison_id", "quotation_id", name="uq_supp_score"),)

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    quotation_id = Column(String(36), ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True)
    rank_position = Column(Integer, nullable=False)
    total_score = Column(Float, nullable=False)
    cost_score = Column(Float, nullable=False)
    technical_score = Column(Float, nullable=False)
    delivery_score = Column(Float, nullable=False)
    payment_score = Column(Float, nullable=False)
    quality_score = Column(Float, nullable=False)
    weights_snapshot_json = Column(JSON, nullable=False, default=dict)
    explanation = Column(Text, nullable=True)
    calculated_at = Column(DateTime(timezone=True), default=_now)


class SupplierHistory(Base):
    __tablename__ = "supplier_history"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    supplier_id = Column(String(36), ForeignKey("suppliers.id", ondelete="SET NULL"), nullable=True)
    supplier_name = Column(String(250), nullable=False, index=True)
    item_key = Column(String(180), nullable=False, index=True)
    item_description = Column(Text, nullable=False)
    record_type = Column(String(30), nullable=False)  # purchase_order | quotation
    unit_price = Column(Float, nullable=False)
    quantity = Column(Float, nullable=False, default=1.0)
    currency = Column(String(10), nullable=False, default="INR")
    recorded_date = Column(Date, nullable=False, index=True)
    source_ref = Column(String(160), nullable=True)
    is_test_data = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)


class ApprovalWorkflow(Base):
    __tablename__ = "approval_workflows"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    selected_quotation_id = Column(String(36), ForeignKey("quotations.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(30), nullable=False, default="pending")
    requested_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    justification = Column(Text, nullable=True)
    decision_comment = Column(Text, nullable=True)
    requested_at = Column(DateTime(timezone=True), default=_now)
    decided_at = Column(DateTime(timezone=True), nullable=True)


class ReportFile(Base):
    __tablename__ = "report_files"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    comparison_id = Column(String(36), ForeignKey("quotation_comparisons.id", ondelete="CASCADE"), nullable=False, index=True)
    report_type = Column(String(60), nullable=False)
    filename = Column(String(255), nullable=False)
    storage_path = Column(Text, nullable=False)
    mime_type = Column(String(120), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    generated_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(36), primary_key=True, default=_uuid)
    organisation_id = Column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action = Column(String(120), nullable=False, index=True)
    entity_type = Column(String(80), nullable=False)
    entity_id = Column(String(100), nullable=True)
    details_json = Column(JSON, nullable=False, default=dict)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now, index=True)


class ContactEnquiry(Base):
    __tablename__ = "contact_enquiries"

    id = Column(String(36), primary_key=True, default=_uuid)
    full_name = Column(String(200), nullable=False)
    email = Column(String(255), nullable=False)
    company = Column(String(200), nullable=True)
    industry = Column(String(100), nullable=True)
    monthly_rfqs = Column(String(60), nullable=True)
    message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)
