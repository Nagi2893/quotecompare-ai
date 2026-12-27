# QuoteCompare AI — Executed QA & Trial Run Test Report

- **Date:** 2026-12-26
- **Environment:** Linux VM (Python 3.12.16, FastAPI, SQLAlchemy/SQLite, Tesseract OCR 5.3.4, poppler-utils `pdftoppm`, Node 22, React 18, Vite, Playwright Chromium)
- **Test Dataset:** RFQ *Machined Steel Shaft Assembly (EN8, 1,000 pcs)* with **5 real generated fictional quotation files**:
  - Supplier A: `SupplierA_Apex_Precision_APQ2026_104.pdf` (Standard PDF)
  - Supplier B: `SupplierB_Bharat_Machining_BMW2026_219.xlsx` (Excel workbook with formulas)
  - Supplier C: `SupplierC_Crescent_Engg_CEQ2026_088.docx` (Word document)
  - Supplier D: `SupplierD_Deccan_Turned_DTC2026_305_scan.pdf` & `.png` (Rasterized image/scanned PDF — zero embedded text; parsed via `pdftoppm` + Tesseract OCR)
  - Supplier E: `SupplierE_Everest_Industrial_EIC2026_412.pdf` (Alternate description, tax-inclusive 18% GST, ₹35,000 tooling charge, exclusions, 60-day credit)

## Automated Backend Suite (`backend/tests/test_quotecompare.py`)

| Test | Test Case | Expected Result | Actual Result | Status | Defect Found & Fix Applied | Retest |
|------|-----------|----------------|---------------|--------|----------------------------|--------|
| TEST 1 | Upload multiple supplier quotations | All 5 files upload & extract ≥1 item | 5/5 processed across PDF, XLSX, DOCX, scanned PDF/OCR, alt PDF | PASS | None | PASS |
| TEST 2 | Extract supplier information | Names, quote numbers, dates, items extracted | APQ-2026-104, BMW-2026-219, CEQ-2026-088, DTC-2026-305, EIC-2026-412 extracted | PASS | Excel cell delimiter (`: | `) & `18% GST` regex missed fields on dry run; fixed in `document_processor.py` (Supplier B confidence rose 65% → 95%) | PASS |
| TEST 3 | Match similar line items | Equivalent items auto-matched; non-equivalent flagged | A, B, E `auto_matched`; D (`EN9 ±0.10mm`) flagged `spec_mismatch` | PASS | None | PASS |
| TEST 4 | Calculate landed cost | Reconciles with Decimal math; no double GST | A=₹9,17,500, B=₹8,95,000, C=₹9,28,500, D=₹8,68,000, E=₹9,15,000 (ex-tax ₹8,60,000); non-recoverable toggle A=₹10,82,650 | PASS | None | PASS |
| TEST 5 | Identify lowest price | Lowest unit price & lowest landed cost separately flagged | Both flagged on `DTC-2026-305` (₹840/pc, ₹8,68,000 landed) | PASS | None | PASS |
| TEST 6 | Technical comparison | Material grade, tolerance & finish deviations flagged | D flagged `major_deviation` (`material_grade`, `tolerance`); C flagged `surface_treatment` | PASS | None | PASS |
| TEST 7 | Payment & delivery comparison | Fastest delivery & best payment terms highlighted | Crescent 14 days (`fastest_delivery`); Everest 60d credit (`best_payment_terms`) | PASS | None | PASS |
| TEST 8 | Supplier ranking | Weighted scores accurately computed & ranked 1–5 | Exact weighted formula reconciled within ±0.05; ranks 1..5 assigned | PASS | None | PASS |
| TEST 9 | Report generation | Excel has live formulas; PDF valid & downloads via signed URL | `.xlsx` contains 7 sheets with live `=D6+...` & `=MIN(...)` formulas; `.pdf` starts with `%PDF` | PASS | Test initially asserted `Summary!B16` instead of scanning `Summary` for `=MIN(` (row 17); assertion updated | PASS |
| TEST 10 | Manual corrections | Editing freight updates landed cost immediately | Increasing Apex freight by ₹10,000 increased landed cost by exact ₹10,000.00 | PASS | None | PASS |
| TEST 11 | Missing data | Missing fields flagged, never invented | Deccan `warranty_months=None`, `validity_days=None`, both flagged in `missing_data` | PASS | None | PASS |
| TEST 12 | Security / tenant isolation | Beta org cannot read/edit/export Demo org data; invalid signed URL blocked | 404 on cross-org read/patch/report; 403 on bad HMAC download token | PASS | `LoginRequest.email` used strict `EmailStr` which rejected `.test` domain; changed to `str` for login compatibility | PASS |
| TEST 13 | Currency & unit conversion | FX & UoM conversions exact and traceable | USD→INR `84.50` (`reference_fx_table_offline`); `dozen→pcs = 12`, `mt→kg = 1000` | PASS | None | PASS |
| TEST 14 | Duplicate documents | Identical SHA-256 re-upload flagged | Re-uploading Supplier A PDF returned `status="duplicate"`, `is_duplicate=True` | PASS | None | PASS |
| TEST 15 | Malformed documents | Corrupt PDF & `.exe` rejected without crash | Both returned `status="failed"` with clear signature/extension error messages | PASS | None | PASS |
| Cleanup | Delete comparison | QA comparison deleted cleanly | 200 OK `{"deleted": true}` | PASS | None | PASS |

**Final pytest result:** `16 passed, 1 warning` (executed in 6.50s — Starlette `httpx` deprecation warning only).

## Playwright End-to-End Browser Verification (Chromium)

- **Landing Page (`/`):** Verified headline, interactive tax preview, CTA navigation — 0 console errors, 0 HTTP ≥400 errors.
- **One-Click Demo Login → Dashboard (`/app/dashboard`):** Verified real DB KPIs (`2` comparisons, `2` active RFQs, `7` evaluated suppliers, `₹67.75 L` quoted value, `₹1.76 L` savings spread, `1` pending approval), 6-filter bar, Recharts trend & supplier performance charts.
- **Comparison Workspace (`/app/comparisons/:id`):** Walked all 8 tabs (`Overview & Insights`, `Side-by-Side Matrix`, `Landed Cost Calc`, `Discrepancies (12)`, `Ranking & Approval`, `Verify & Edit`, `Documents`, `Reports & Exports`). Verified all 5 suppliers visible in the matrix.
- **Remaining Pages:** Verified `Suppliers`, `Price Intelligence` (`+7.83%`, `+6.79%`, `+3.98%` variance narratives from real DB records), `Industry Templates` (8 industries), `Team & Settings`, `Integrations & n8n`.
- **Responsive Viewport (`390×844`):** Verified mobile layout renders cleanly with hamburger drawer and stacked cards.
- **Defects Caught via Screenshot Inspection & Fixed:**
  1. `effective_unit_material_ex_tax` was nested in `breakdown_json` instead of top-level `result` → caused `—` in Overview card & Matrix row. **Fixed** in `comparison_service.py` and re-verified (`₹840.00` rendered & highlighted).
  2. Header action buttons (`Verify All`, `Export Excel`, `Export PDF`) wrapped onto two lines at 1440px → **Fixed** with `shrink-0 lg:flex-nowrap whitespace-nowrap`.
  3. Recharts trend lines appeared mid-animation on initial capture → **Fixed** with `isAnimationActive={false}` for crisp immediate rendering.
