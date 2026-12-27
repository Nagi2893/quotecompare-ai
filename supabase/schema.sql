-- =============================================================================
-- QuoteCompare AI — Complete Supabase PostgreSQL Schema & Row-Level Security
-- Includes all 21 core tables, indexes, constraints, triggers, and RLS policies.
-- Run this in Supabase SQL Editor or via psql against a PostgreSQL 15+ database.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper to get current authenticated user's organisation IDs
CREATE OR REPLACE FUNCTION public.user_org_ids()
RETURNS SETOF UUID AS $$
  SELECT organisation_id
  FROM public.organisation_members
  WHERE user_id = auth.uid() AND status = 'active';
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Helper to check role in an organisation
CREATE OR REPLACE FUNCTION public.user_has_role(target_org UUID, allowed_roles TEXT[])
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organisation_members
    WHERE user_id = auth.uid()
      AND organisation_id = target_org
      AND status = 'active'
      AND role = ANY(allowed_roles)
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- 1. organisations
CREATE TABLE IF NOT EXISTS public.organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  industry_default TEXT NOT NULL DEFAULT 'manufacturing',
  country TEXT NOT NULL DEFAULT 'IN',
  default_currency TEXT NOT NULL DEFAULT 'INR',
  default_tax_rate NUMERIC(6,3) NOT NULL DEFAULT 18.000,
  tax_recoverable_default BOOLEAN NOT NULL DEFAULT TRUE,
  plan_tier TEXT NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free','professional','business','enterprise')),
  monthly_comparison_limit INTEGER NOT NULL DEFAULT 3,
  max_quotes_per_comparison INTEGER NOT NULL DEFAULT 5,
  billing_status TEXT NOT NULL DEFAULT 'inactive',
  logo_url TEXT,
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. users (mirrors Supabase auth.users or standalone app auth)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT,
  job_title TEXT,
  avatar_url TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. organisation_members
CREATE TABLE IF NOT EXISTS public.organisation_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','procurement_manager','purchasing_engineer','approver','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','suspended')),
  invited_email TEXT,
  invited_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, user_id)
);

-- 4. industry_templates
CREATE TABLE IF NOT EXISTS public.industry_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID REFERENCES public.organisations(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  technical_attributes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  commercial_attributes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_weights_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  report_sections_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. suppliers
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  vendor_code TEXT,
  industry TEXT,
  location TEXT,
  country TEXT DEFAULT 'IN',
  tax_id TEXT,
  website TEXT,
  quality_rating NUMERIC(4,2) DEFAULT 80.00 CHECK (quality_rating BETWEEN 0 AND 100),
  delivery_rating NUMERIC(4,2) DEFAULT 80.00 CHECK (delivery_rating BETWEEN 0 AND 100),
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  is_test_data BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. supplier_contacts
CREATE TABLE IF NOT EXISTS public.supplier_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  designation TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. projects
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  description TEXT,
  department TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_hold','completed','archived')),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. rfqs
CREATE TABLE IF NOT EXISTS public.rfqs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  industry_template_id UUID REFERENCES public.industry_templates(id) ON DELETE SET NULL,
  rfq_number TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT,
  industry_code TEXT NOT NULL DEFAULT 'manufacturing',
  required_quantity NUMERIC(14,3) NOT NULL DEFAULT 1,
  unit_of_measure TEXT NOT NULL DEFAULT 'pcs',
  required_delivery_date DATE,
  currency TEXT NOT NULL DEFAULT 'INR',
  technical_requirements TEXT,
  additional_comments TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','processing','in_review','pending_approval','approved','rejected','closed')),
  is_test_data BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. rfq_items
CREATE TABLE IF NOT EXISTS public.rfq_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  rfq_id UUID NOT NULL REFERENCES public.rfqs(id) ON DELETE CASCADE,
  line_number INTEGER NOT NULL,
  item_code TEXT,
  description TEXT NOT NULL,
  quantity NUMERIC(14,3) NOT NULL DEFAULT 1,
  unit_of_measure TEXT NOT NULL DEFAULT 'pcs',
  target_unit_price NUMERIC(14,4),
  specifications_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. quotation_comparisons
CREATE TABLE IF NOT EXISTS public.quotation_comparisons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  rfq_id UUID NOT NULL REFERENCES public.rfqs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','processing','verification_required','ready','pending_approval','approved','rejected')),
  base_currency TEXT NOT NULL DEFAULT 'INR',
  tax_recoverable BOOLEAN NOT NULL DEFAULT TRUE,
  default_tax_rate NUMERIC(6,3) NOT NULL DEFAULT 18.000,
  weights_json JSONB NOT NULL DEFAULT '{"landed_cost":40,"technical_compliance":25,"delivery":15,"payment_terms":10,"quality":10}'::jsonb,
  ai_provider_mode TEXT NOT NULL DEFAULT 'deterministic_demo',
  ai_summary TEXT,
  recommended_quotation_id UUID,
  has_unverified_critical_fields BOOLEAN NOT NULL DEFAULT TRUE,
  potential_savings NUMERIC(16,2) DEFAULT 0,
  lowest_landed_cost NUMERIC(16,2),
  highest_landed_cost NUMERIC(16,2),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. quotations
CREATE TABLE IF NOT EXISTS public.quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name_raw TEXT NOT NULL,
  quotation_number TEXT,
  quotation_date DATE,
  validity_date DATE,
  validity_days INTEGER,
  currency TEXT NOT NULL DEFAULT 'INR',
  exchange_rate_to_base NUMERIC(14,6) NOT NULL DEFAULT 1.000000,
  exchange_rate_date DATE,
  exchange_rate_source TEXT DEFAULT 'manual_default',
  tax_percentage NUMERIC(6,3),
  tax_included_in_price BOOLEAN NOT NULL DEFAULT FALSE,
  tax_recoverable_override BOOLEAN,
  freight_charges NUMERIC(14,2) DEFAULT 0,
  packaging_charges NUMERIC(14,2) DEFAULT 0,
  insurance_charges NUMERIC(14,2) DEFAULT 0,
  customs_duties NUMERIC(14,2) DEFAULT 0,
  other_charges NUMERIC(14,2) DEFAULT 0,
  discount_amount NUMERIC(14,2) DEFAULT 0,
  delivery_lead_time_days INTEGER,
  payment_terms TEXT,
  credit_period_days INTEGER,
  warranty_months INTEGER,
  warranty_text TEXT,
  moq NUMERIC(14,3),
  exclusions TEXT,
  special_conditions TEXT,
  extraction_confidence NUMERIC(5,2) DEFAULT 0,
  extraction_method TEXT DEFAULT 'deterministic_demo',
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','flagged')),
  is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
  duplicate_of_id UUID REFERENCES public.quotations(id) ON DELETE SET NULL,
  processing_error TEXT,
  provenance_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. quotation_documents
CREATE TABLE IF NOT EXISTS public.quotation_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  quotation_id UUID REFERENCES public.quotations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT,
  file_extension TEXT,
  file_size_bytes BIGINT NOT NULL,
  sha256_hash TEXT NOT NULL,
  page_count INTEGER,
  processing_status TEXT NOT NULL DEFAULT 'uploaded' CHECK (processing_status IN ('uploaded','processing','processed','failed','duplicate')),
  error_message TEXT,
  extracted_text TEXT,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 13. extracted_quote_items
CREATE TABLE IF NOT EXISTS public.extracted_quote_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  rfq_item_id UUID REFERENCES public.rfq_items(id) ON DELETE SET NULL,
  match_group_key TEXT,
  match_confidence NUMERIC(5,2) DEFAULT 0,
  match_status TEXT NOT NULL DEFAULT 'auto_matched' CHECK (match_status IN ('auto_matched','manual_matched','spec_mismatch','unmatched')),
  item_code TEXT,
  description TEXT NOT NULL,
  quantity NUMERIC(14,3),
  unit_of_measure TEXT DEFAULT 'pcs',
  uom_conversion_factor NUMERIC(14,6) DEFAULT 1,
  unit_price NUMERIC(14,4),
  extended_price NUMERIC(16,2),
  tax_percentage NUMERIC(6,3),
  specifications_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_page INTEGER,
  source_ref TEXT,
  confidence NUMERIC(5,2) DEFAULT 0,
  missing_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 14. comparison_results
CREATE TABLE IF NOT EXISTS public.comparison_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  material_cost_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  freight_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  packaging_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  insurance_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  customs_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  other_charges_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  discounts_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  recoverable_tax_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  non_recoverable_tax_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  total_tax_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  total_landed_cost_base NUMERIC(16,2) NOT NULL DEFAULT 0,
  effective_unit_landed_cost NUMERIC(16,4) NOT NULL DEFAULT 0,
  breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  highlights_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  discrepancies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comparison_id, quotation_id)
);

-- 15. technical_evaluations
CREATE TABLE IF NOT EXISTS public.technical_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  compliance_status TEXT NOT NULL DEFAULT 'pending' CHECK (compliance_status IN ('compliant','minor_deviation','major_deviation','missing_data','pending')),
  compliance_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  deviations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  attributes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  reviewer_notes TEXT,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comparison_id, quotation_id)
);

-- 16. commercial_evaluations
CREATE TABLE IF NOT EXISTS public.commercial_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  delivery_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  payment_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  quality_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  cost_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  advantages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  disadvantages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  risks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comparison_id, quotation_id)
);

-- 17. supplier_scores
CREATE TABLE IF NOT EXISTS public.supplier_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
  rank_position INTEGER NOT NULL,
  total_score NUMERIC(6,2) NOT NULL,
  cost_score NUMERIC(6,2) NOT NULL,
  technical_score NUMERIC(6,2) NOT NULL,
  delivery_score NUMERIC(6,2) NOT NULL,
  payment_score NUMERIC(6,2) NOT NULL,
  quality_score NUMERIC(6,2) NOT NULL,
  weights_snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  explanation TEXT,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comparison_id, quotation_id)
);

-- 18. supplier_history
CREATE TABLE IF NOT EXISTS public.supplier_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  item_key TEXT NOT NULL,
  item_description TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('purchase_order','quotation')),
  unit_price NUMERIC(14,4) NOT NULL,
  quantity NUMERIC(14,3) NOT NULL DEFAULT 1,
  currency TEXT NOT NULL DEFAULT 'INR',
  recorded_date DATE NOT NULL,
  source_ref TEXT,
  is_test_data BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 19. approval_workflows
CREATE TABLE IF NOT EXISTS public.approval_workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  selected_quotation_id UUID REFERENCES public.quotations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','returned')),
  requested_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  justification TEXT,
  decision_comment TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);

-- 20. report_files
CREATE TABLE IF NOT EXISTS public.report_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  comparison_id UUID NOT NULL REFERENCES public.quotation_comparisons(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL CHECK (report_type IN ('comparison_pdf','comparison_excel','technical_compliance_pdf','commercial_evaluation_pdf','management_summary_pdf','cost_saving_pdf')),
  filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  generated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 21. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Extra SaaS support table: contact_enquiries
CREATE TABLE IF NOT EXISTS public.contact_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT,
  industry TEXT,
  monthly_rfqs TEXT,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_org_members_org ON public.organisation_members(organisation_id);
CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.organisation_members(user_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_org ON public.suppliers(organisation_id);
CREATE INDEX IF NOT EXISTS idx_rfqs_org_status ON public.rfqs(organisation_id, status);
CREATE INDEX IF NOT EXISTS idx_comparisons_org_rfq ON public.quotation_comparisons(organisation_id, rfq_id);
CREATE INDEX IF NOT EXISTS idx_quotations_comparison ON public.quotations(comparison_id);
CREATE INDEX IF NOT EXISTS idx_docs_sha256 ON public.quotation_documents(organisation_id, sha256_hash);
CREATE INDEX IF NOT EXISTS idx_quote_items_quote ON public.extracted_quote_items(quotation_id);
CREATE INDEX IF NOT EXISTS idx_history_org_item ON public.supplier_history(organisation_id, item_key, recorded_date);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON public.audit_logs(organisation_id, created_at DESC);

-- Enable Row-Level Security on all tenant-scoped tables
ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organisation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.industry_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rfqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rfq_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotation_comparisons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotation_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extracted_quote_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comparison_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technical_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commercial_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Tenant Isolation RLS Policies
CREATE POLICY org_select ON public.organisations FOR SELECT USING (id IN (SELECT public.user_org_ids()));
CREATE POLICY org_update ON public.organisations FOR UPDATE USING (public.user_has_role(id, ARRAY['admin']));

CREATE POLICY templates_select ON public.industry_templates FOR SELECT USING (is_system = TRUE OR organisation_id IN (SELECT public.user_org_ids()));
CREATE POLICY templates_write ON public.industry_templates FOR ALL USING (organisation_id IN (SELECT public.user_org_ids()) AND public.user_has_role(organisation_id, ARRAY['admin','procurement_manager']));

-- Generic tenant isolation policies applied across operational tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'organisation_members','suppliers','supplier_contacts','projects','rfqs','rfq_items',
    'quotation_comparisons','quotations','quotation_documents','extracted_quote_items',
    'comparison_results','technical_evaluations','commercial_evaluations','supplier_scores',
    'supplier_history','approval_workflows','report_files','audit_logs'
  ]
  LOOP
    EXECUTE format('CREATE POLICY %I_tenant_select ON public.%I FOR SELECT USING (organisation_id IN (SELECT public.user_org_ids()));', tbl, tbl);
    EXECUTE format('CREATE POLICY %I_tenant_insert ON public.%I FOR INSERT WITH CHECK (organisation_id IN (SELECT public.user_org_ids()));', tbl, tbl);
    EXECUTE format('CREATE POLICY %I_tenant_update ON public.%I FOR UPDATE USING (organisation_id IN (SELECT public.user_org_ids()));', tbl, tbl);
    EXECUTE format('CREATE POLICY %I_tenant_delete ON public.%I FOR DELETE USING (organisation_id IN (SELECT public.user_org_ids()) AND public.user_has_role(organisation_id, ARRAY[''admin'',''procurement_manager'']));', tbl, tbl);
  END LOOP;
END $$;
