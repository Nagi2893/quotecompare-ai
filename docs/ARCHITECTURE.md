# QuoteCompare AI — Architecture & Technical Decisions

> Tagline: *"Transform Multiple Supplier Quotations into One Intelligent Comparison."*

## 1. High-Level Architecture

QuoteCompare AI is structured as a modular monorepo:

```text
quotecompare-ai/
├── backend/                 # Python 3.12 + FastAPI modular REST API
│   ├── app/
│   │   ├── main.py          # App factory, CORS, rate limiter, error handlers
│   │   ├── core/            # Config, security (JWT/bcrypt/signed URLs), RBAC
│   │   ├── db/              # SQLAlchemy models (21 tables) & session factory
│   │   ├── schemas/         # Pydantic v2 request/response contracts
│   │   ├── services/        # Deterministic engines & modular adapters
│   │   │   ├── ai_provider.py        # OpenAI / Gemini / Anthropic / Deterministic Demo
│   │   │   ├── document_processor.py # PDF, XLSX, XLS, CSV, DOCX, Image/OCR + SHA-256
│   │   │   ├── calculator.py         # Decimal landed-cost, tax, currency & UoM engine
│   │   │   ├── matching_engine.py    # Semantic + spec-safe item matching & diff detector
│   │   │   ├── ranking_engine.py     # Weighted scoring & human-decision explanations
│   │   │   ├── history_service.py    # Historical price intelligence (zero fabrication)
│   │   │   ├── report_generator.py   # ReportLab PDFs & OpenPyXL formula workbooks
│   │   │   ├── industry_templates.py # 8 extensible industry configs
│   │   │   └── audit_service.py      # Immutable audit trail helper
│   │   ├── api/             # REST routers (/auth, /dashboard, /comparisons, /suppliers, ...)
│   │   └── seed/            # Sample 5-supplier quotation file generator & DB seeder
│   ├── tests/               # pytest unit, integration & security isolation tests
│   └── storage/             # Uploaded documents & generated reports (gitignored)
├── frontend/                # React 18 + TypeScript + Vite + Tailwind CSS + Recharts
│   └── src/
│       ├── components/      # Brand logo, AppShell, KPI cards, charts, modals, badges
│       ├── pages/           # Landing, Auth, Dashboard, Wizard, ComparisonWorkspace, etc.
│       ├── lib/             # API client, formatters, types
│       └── context/         # AuthContext (JWT + Demo 1-click session)
├── supabase/
│   └── schema.sql           # Production PostgreSQL DDL with RLS policies for all 21 tables
└── docs/
    ├── ARCHITECTURE.md      # This document
    └── TEST_REPORT.md       # Actual executed QA results (Tests 1–15 + Playwright E2E)
```

## 2. Key Architectural Decisions

1. **Deterministic Math, Modular AI**:
   - All financial, landed-cost, currency, UoM, variance, and weighted ranking calculations use Python `Decimal` deterministic engines (`calculator.py`, `ranking_engine.py`).
   - AI/extraction adapters extract text/attributes, match descriptions semantically, flag technical differences, and compose plain-English rationale. They **never invent numbers** or overwrite missing fields.
   - When `AI_PROVIDER=deterministic` (default demo/local mode), every response explicitly declares `provider_mode: "deterministic_demo"` with a disclosure banner so simulated/rule-based outputs are never misrepresented as live LLM calls.

2. **Database Dual-Mode (SQLite local + Supabase PostgreSQL prod)**:
   - Local development and CI/demo run zero-config on SQLite (`./data/quotecompare.db`) via SQLAlchemy 2.0 ORM.
   - Switching `DATABASE_URL` to Supabase PostgreSQL activates full Postgres persistence. `supabase/schema.sql` provisions all 21 tables, indexes, constraints, and Row-Level Security policies matching the ORM schema.
   - Application-level tenant isolation (`organisation_id` filter enforced on every query via authenticated JWT context) protects both SQLite and PostgreSQL deployments.

3. **Prompt-Injection & Upload Safety**:
   - Uploaded documents are validated by extension, MIME type, magic bytes, and size limit (`MAX_UPLOAD_SIZE_MB`).
   - Content hashes (`SHA-256`) detect duplicate uploads within an organisation.
   - Extracted raw text is sanitized and treated strictly as untrusted data fields; never interpolated into LLM system prompts.
   - Original files and generated reports are downloadable only via short-lived HMAC-signed URLs scoped to the owning organisation.

4. **Non-Equivalence Safety Gate**:
   - Semantic line-item matching compares descriptions using token overlap, synonym dictionaries, and engineering attributes.
   - If material grade, critical dimensions, or tolerances conflict, the matcher assigns `match_status = "spec_mismatch"` rather than silently merging items.

5. **Human-in-the-Loop Governance**:
   - Critical unverified extracted fields trigger a visible warning banner in comparisons and reports.
   - Weighted rankings recommend options subject to technical approval; awarding business always requires an authorised human (`approver`, `procurement_manager`, or `admin`) via the approval workflow.

6. **Billing & External Service Honesty**:
   - Plan limits (`free`, `professional`, `business`, `enterprise`) and usage tracking are active and enforced.
   - Razorpay/Stripe checkout hooks remain cleanly disabled (`BILLING_ENABLED=false`) until live API keys are provided.
   - n8n integration exposes a documented webhook payload spec and downloadable workflow template JSON.

## 3. REST API Overview (`/api/v1`)

| Domain | Key Endpoints |
|--------|---------------|
| Auth & Org | `POST /auth/register`, `POST /auth/login`, `POST /auth/demo`, `POST /auth/reset-password`, `GET /auth/me`, `GET/PATCH /org`, `GET/POST /org/members`, `GET /audit-logs` |
| Dashboard | `GET /dashboard/summary` (filterable by date, industry, supplier, category, project, status) |
| Comparisons | `GET/POST /comparisons`, `GET/PATCH/DELETE /comparisons/:id`, `POST /comparisons/:id/upload`, `POST /comparisons/:id/paste-email`, `POST /comparisons/:id/recalculate`, `GET /comparisons/:id/matching`, `PATCH /comparisons/:id/items/:itemId`, `PATCH /comparisons/:id/quotations/:qId`, `POST /comparisons/:id/verify-all`, `POST /comparisons/:id/approval`, `GET /comparisons/:id/approval` |
| Reports | `POST /comparisons/:id/reports/:reportType`, `GET /comparisons/:id/reports`, `GET /files/download?token=...` |
| Suppliers & History | `GET/POST /suppliers`, `GET/PATCH/DELETE /suppliers/:id`, `GET /intelligence/trends`, `GET/POST /intelligence/history` |
| Templates & Projects | `GET/POST/PATCH /templates`, `GET/POST /projects` |
| Sample Files & Public | `GET /samples/files`, `GET /samples/files/:filename`, `POST /public/contact`, `GET /health` |
