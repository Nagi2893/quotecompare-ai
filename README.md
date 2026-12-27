# QuoteCompare AI

> *"Transform Multiple Supplier Quotations into One Intelligent Comparison."*

[![Live Demo](https://img.shields.io/badge/Live%20App-Cloud%20Run-2563EB?style=flat-square)](https://quotecompare-ai-1059412327540.asia-southeast1.run.app)
[![Backend](https://img.shields.io/badge/Local%20API-FastAPI%20%2B%20OCR-0F172A?style=flat-square)](backend/)
[![Database](https://img.shields.io/badge/Database-Firestore%20%2F%20Supabase-10B981?style=flat-square)](supabase/schema.sql)

An end-to-end B2B SaaS platform for supplier quotation ingestion, OCR, deterministic landed-cost comparison (with GST ITC handling), technical deviation detection, weighted supplier ranking, historical price intelligence, approval workflows, and live-formula Excel & PDF reporting.

---

## Live Application

- **Web App:** https://quotecompare-ai-1059412327540.asia-southeast1.run.app
- **SEO Guides:**
  - [How to Calculate Landed Cost with GST & ITC in India](https://quotecompare-ai-1059412327540.asia-southeast1.run.app/guides/landed-cost-with-gst-india)
  - [Supplier Quotation Comparison Excel Template Guide](https://quotecompare-ai-1059412327540.asia-southeast1.run.app/guides/supplier-quotation-comparison-template)
  - [Manufacturing RFQ Evaluation Checklist](https://quotecompare-ai-1059412327540.asia-southeast1.run.app/guides/manufacturing-rfq-checklist)

---

## Repository Structure

```text
quotecompare-ai/
├── cloud-app/     # Production Node.js + Express + React + Firebase Auth/Firestore (Cloud Run)
├── backend/       # Full Python FastAPI + SQLAlchemy/SQLite + Tesseract OCR backend + pytest suite
├── frontend/      # React 18 + TypeScript + Vite + Tailwind + Recharts SPA (for FastAPI backend)
├── supabase/      # Production PostgreSQL schema & RLS policies (21+ tables)
├── docs/          # Architecture decisions & executed QA test report
└── .env.example   # Environment variable template (zero secrets committed)
```

---

## Key Capabilities

- **Multi-Format Quotation Ingestion:** PDF, Excel (`.xlsx` / `.xls`), CSV, Word (`.docx`), pasted email text, and scanned PDF/image OCR (Tesseract in `backend/`).
- **Deterministic Landed-Cost Engine:** Handles recoverable GST (ITC) vs non-recoverable tax, tax-inclusive ex-tax normalization (no double-counting), multi-currency FX tracking, and UoM conversion.
- **Spec-Safe Matching & Deviation Detector:** Flags EN8/EN9 grade mismatches, tolerance gaps, surface treatment changes, missing warranty/validity, exclusions, and hidden tooling charges.
- **Weighted Ranking & Human Approval:** Configurable scoring weights, transparent sub-scores, pros/cons/risks, and human-in-the-loop approval tracking.
- **Live-Formula Excel & PDF Reports:** Branded PDF comparison reports and styled `.xlsx` workbooks with live `=SUM`, `=MIN`, `=MAX`, and `=IF` formulas.
- **Historical Price Intelligence & 8 Industry Templates:** Automotive/Mechanical Manufacturing (default), Electrical & Electronics, Construction, Pharmaceuticals, Logistics, IT Services, Retail, and General Procurement.

---

## SEO & Social Reach Features Built In

- Full Open Graph (`en_IN`) & Twitter Card metadata with a `1200×630` social preview image (`public/og-image.png`).
- Valid Schema.org JSON-LD (`Organization`, `SoftwareApplication` with INR pricing offers, `HowTo`, `FAQPage`, and dynamic `BreadcrumbList`).
- **Server-side meta injection** on `/guides/:slug` routes so crawlers & messaging previews (Google, LinkedIn, WhatsApp, X) receive guide-specific `<title>`, `<meta name="description">`, canonical, and Open Graph tags immediately.
- `robots.txt`, `sitemap.xml`, `manifest.webmanifest`, SVG favicon, canonical tags, and 1-click LinkedIn/WhatsApp share links.
- Security & SEO HTTP response headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options`).

---

## Quick Start (Local Full-Stack with OCR)

### 1. Backend (FastAPI + SQLite + Tesseract OCR)
```bash
cd backend
python3 -m pip install -r requirements.txt
# Optional for scanned PDF/image OCR:
# sudo apt-get install -y tesseract-ocr poppler-utils
python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 2. Frontend (React + Vite)
```bash
cd frontend
npm install
npm run dev
```

### 3. Automated QA Suite (16 Tests)
```bash
cd backend
pytest -v tests/test_quotecompare.py
```

---

## Demo Accounts (Local Python Edition)

| Account | Email | Password | Role |
|---------|-------|----------|------|
| Arjun Mehta | `demo@quotecompare.ai` | `DemoPass@2026` | Admin |
| Priya Nair | `priya.nair@meridian-demo.test` | `EngPass@2026` | Purchasing Engineer |
| Vikram Rao | `vikram.rao@meridian-demo.test` | `AppPass@2026` | Approver |
| Rohan Desai | `beta@othercorp.test` | `BetaPass@2026` | Admin (Isolated Org) |

---

## Production Database (Supabase PostgreSQL)
1. Copy `.env.example` to `.env` and fill in credentials.
2. Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor.
3. Point `DATABASE_URL` to your Supabase PostgreSQL instance.

## Documentation
- [Architecture & Technical Decisions](docs/ARCHITECTURE.md)
- [Executed QA & Trial Run Test Report](docs/TEST_REPORT.md)
