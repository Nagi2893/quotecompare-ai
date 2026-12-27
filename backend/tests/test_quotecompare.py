"""Comprehensive Automated Test Suite for QuoteCompare AI — Covers ALL 15 mandatory tests.

Run via: pytest -v tests/test_quotecompare.py
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import SAMPLES_DIR
from app.main import app
from app.services.calculator import calculate_quotation_landed_cost, get_fx_rate, get_uom_conversion


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def demo_headers(client):
    r = client.post("/api/v1/auth/demo")
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def beta_headers(client):
    r = client.post("/api/v1/auth/login", json={"email": "beta@othercorp.test", "password": "BetaPass@2026"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def test_comparison_id(client, demo_headers):
    r = client.post(
        "/api/v1/comparisons",
        headers=demo_headers,
        json={
            "name": "QA Test Run — Machined Steel Shaft Assembly",
            "project_name": "QA Automation",
            "rfq_number": "RFQ-QA-2026-01",
            "industry_code": "manufacturing",
            "required_quantity": 1000,
            "unit_of_measure": "pcs",
            "currency": "INR",
            "tax_recoverable": True,
            "default_tax_rate": 18.0,
            "material_grade": "EN8",
            "dimensions": "Ø45×320mm",
            "tolerance": "±0.05 mm",
            "surface_treatment": "Zinc Plating",
        },
    )
    assert r.status_code == 201, r.text
    return r.json()["comparison"]["id"]


def test_01_upload_multiple_supplier_quotations(client, demo_headers, test_comparison_id):
    """TEST 1: Upload all 5 supplier quotations across PDF, XLSX, DOCX, scanned PDF/OCR, alt PDF."""
    filenames = [
        "SupplierA_Apex_Precision_APQ2026_104.pdf",
        "SupplierB_Bharat_Machining_BMW2026_219.xlsx",
        "SupplierC_Crescent_Engg_CEQ2026_088.docx",
        "SupplierD_Deccan_Turned_DTC2026_305_scan.pdf",
        "SupplierE_Everest_Industrial_EIC2026_412.pdf",
    ]
    files = []
    for fn in filenames:
        p = SAMPLES_DIR / fn
        assert p.exists(), f"Sample file missing: {p}"
        files.append(("files", (fn, p.read_bytes(), "application/octet-stream")))

    r = client.post(f"/api/v1/comparisons/{test_comparison_id}/upload", headers=demo_headers, files=files)
    assert r.status_code == 200, r.text
    results = r.json()["upload_results"]
    assert len(results) == 5
    for res in results:
        assert res["status"] == "processed", f"Failed upload: {res}"
        assert res["items_extracted"] >= 1, f"No items extracted: {res}"


def test_02_extract_supplier_information(client, demo_headers, test_comparison_id):
    """TEST 2: Supplier names, quote numbers, dates, and line items extracted accurately."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    assert r.status_code == 200
    quotes = r.json()["quotations"]
    assert len(quotes) == 5
    qnos = {q["quotation_number"] for q in quotes}
    assert "APQ-2026-104" in qnos
    assert "BMW-2026-219" in qnos
    assert "CEQ-2026-088" in qnos
    assert "DTC-2026-305" in qnos
    assert "EIC-2026-412" in qnos
    for q in quotes:
        assert q["supplier_name_raw"]
        assert q["quotation_date"] is not None
        assert len(q["items"]) >= 1


def test_03_match_similar_line_items_and_flag_non_equivalent(client, demo_headers, test_comparison_id):
    """TEST 3: Equivalent items auto-matched; non-equivalent specs flagged as spec_mismatch."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    quotes = r.json()["quotations"]
    by_qno = {q["quotation_number"]: q for q in quotes}
    # Supplier A, B, E have EN8 ±0.05 -> auto_matched (even E's alt description!)
    assert by_qno["APQ-2026-104"]["items"][0]["match_status"] == "auto_matched"
    assert by_qno["BMW-2026-219"]["items"][0]["match_status"] == "auto_matched"
    assert by_qno["EIC-2026-412"]["items"][0]["match_status"] == "auto_matched"
    # Supplier D (OCR) has EN9 ±0.10 -> MUST be flagged as spec_mismatch, never auto-merged!
    assert by_qno["DTC-2026-305"]["items"][0]["match_status"] == "spec_mismatch"


def test_04_calculate_landed_cost_reconciles(client, demo_headers, test_comparison_id):
    """TEST 4: All landed cost calculations reconcile with independent Decimal math (no double GST!)."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    by_qno = {q["quotation_number"]: q for q in r.json()["quotations"]}
    # Recoverable ITC mode:
    # A: 1000*895 + 18000 + 4500 = 917,500
    assert by_qno["APQ-2026-104"]["result"]["total_landed_cost_base"] == pytest.approx(917500.0, abs=0.01)
    # B: 1000*865 + 24000 + 6000 = 895,000
    assert by_qno["BMW-2026-219"]["result"]["total_landed_cost_base"] == pytest.approx(895000.0, abs=0.01)
    # C: 1000*915 + 10000 + 3500 = 928,500
    assert by_qno["CEQ-2026-088"]["result"]["total_landed_cost_base"] == pytest.approx(928500.0, abs=0.01)
    # D: 1000*840 + 28000 = 868,000
    assert by_qno["DTC-2026-305"]["result"]["total_landed_cost_base"] == pytest.approx(868000.0, abs=0.01)
    # E (tax-inclusive 1014.80/pc @18% GST -> ex-tax 860.00/pc = 860,000 + 15000 + 5000 + 35000 = 915,000!)
    assert by_qno["EIC-2026-412"]["result"]["material_cost_base"] == pytest.approx(860000.0, abs=0.01)
    assert by_qno["EIC-2026-412"]["result"]["total_landed_cost_base"] == pytest.approx(915000.0, abs=0.01)

    # Toggle to NON-recoverable GST and verify tax is added once!
    r2 = client.patch(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers, json={"tax_recoverable": False})
    by_qno2 = {q["quotation_number"]: q for q in r2.json()["quotations"]}
    # A: 917500 * 1.18 = 1,082,650.00
    assert by_qno2["APQ-2026-104"]["result"]["total_landed_cost_base"] == pytest.approx(1082650.0, abs=0.01)
    # Restore recoverable ITC for subsequent tests
    client.patch(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers, json={"tax_recoverable": True})


def test_05_identify_lowest_unit_vs_landed(client, demo_headers, test_comparison_id):
    """TEST 5: Lowest unit price and lowest landed cost are separately highlighted."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    quotes = r.json()["quotations"]
    low_unit = [q for q in quotes if "lowest_unit_price" in (q["result"]["highlights"] or [])]
    low_landed = [q for q in quotes if "lowest_landed_cost" in (q["result"]["highlights"] or [])]
    assert len(low_unit) == 1 and low_unit[0]["quotation_number"] == "DTC-2026-305"
    assert len(low_landed) == 1 and low_landed[0]["quotation_number"] == "DTC-2026-305"


def test_06_technical_comparison_flags_deviations(client, demo_headers, test_comparison_id):
    """TEST 6: Different material grades, tolerances, and surface finishes are flagged."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    by_qno = {q["quotation_number"]: q for q in r.json()["quotations"]}
    d_devs = by_qno["DTC-2026-305"]["technical_evaluation"]["deviations"]
    d_fields = {d["field"] for d in d_devs}
    assert "material_grade" in d_fields
    assert "tolerance" in d_fields
    assert by_qno["DTC-2026-305"]["technical_evaluation"]["compliance_status"] == "major_deviation"
    c_devs = by_qno["CEQ-2026-088"]["technical_evaluation"]["deviations"]
    assert any(d["field"] == "surface_treatment" for d in c_devs)


def test_07_payment_and_delivery_comparison(client, demo_headers, test_comparison_id):
    """TEST 7: Fastest delivery (14d Crescent) and best payment terms (60d Everest) detected."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    by_qno = {q["quotation_number"]: q for q in r.json()["quotations"]}
    assert by_qno["CEQ-2026-088"]["delivery_lead_time_days"] == 14
    assert "fastest_delivery" in by_qno["CEQ-2026-088"]["result"]["highlights"]
    assert by_qno["EIC-2026-412"]["credit_period_days"] == 60
    assert "best_payment_terms" in by_qno["EIC-2026-412"]["result"]["highlights"]


def test_08_supplier_ranking_weighted_scores(client, demo_headers, test_comparison_id):
    """TEST 8: Weighted ranking scores are accurately computed and sum with weights."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    quotes = r.json()["quotations"]
    ranks = sorted(q["score"]["rank_position"] for q in quotes)
    assert ranks == [1, 2, 3, 4, 5]
    # Verify exact weighted formula for rank 1
    w = r.json()["comparison"]["weights_json"]
    top = next(q for q in quotes if q["score"]["rank_position"] == 1)
    sc = top["score"]
    expected_total = (
        sc["cost_score"] * w["landed_cost"]
        + sc["technical_score"] * w["technical_compliance"]
        + sc["delivery_score"] * w["delivery"]
        + sc["payment_score"] * w["payment_terms"]
        + sc["quality_score"] * w["quality"]
    ) / 100.0
    assert sc["total_score"] == pytest.approx(expected_total, abs=0.05)


def test_09_report_generation_pdf_and_excel_formulas(client, demo_headers, test_comparison_id):
    """TEST 9: PDF and Excel reports generate, download via signed URL, and contain real formulas."""
    # Excel with LIVE formulas
    rx = client.post(f"/api/v1/comparisons/{test_comparison_id}/reports/comparison_excel", headers=demo_headers)
    assert rx.status_code == 200, rx.text
    dl_x = client.get(rx.json()["download_url"])
    assert dl_x.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(dl_x.content), data_only=False)
    assert "Summary" in wb.sheetnames and "Landed Cost Calc" in wb.sheetnames
    lc_formula = wb["Landed Cost Calc"]["L6"].value
    assert isinstance(lc_formula, str) and lc_formula.startswith("="), f"Expected formula, got {lc_formula}"
    summary_formulas = [cell.value for row in wb["Summary"].iter_rows() for cell in row if isinstance(cell.value, str) and cell.value.startswith("=MIN(")]
    assert len(summary_formulas) >= 1, "Expected =MIN() live formula in Summary sheet"

    # PDF Report
    rp = client.post(f"/api/v1/comparisons/{test_comparison_id}/reports/comparison_pdf", headers=demo_headers)
    assert rp.status_code == 200, rp.text
    dl_p = client.get(rp.json()["download_url"])
    assert dl_p.status_code == 200
    assert dl_p.content.startswith(b"%PDF")
    reader = PdfReader(io.BytesIO(dl_p.content))
    assert len(reader.pages) >= 1


def test_10_manual_correction_updates_results(client, demo_headers, test_comparison_id):
    """TEST 10: Manually correcting extracted freight updates landed cost immediately."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    apex = next(q for q in r.json()["quotations"] if q["quotation_number"] == "APQ-2026-104")
    old_lc = apex["result"]["total_landed_cost_base"]
    # Increase freight by 10,000 -> landed cost must rise by exactly 10,000!
    r2 = client.patch(
        f"/api/v1/comparisons/{test_comparison_id}/quotations/{apex['id']}",
        headers=demo_headers,
        json={"freight_charges": 28000.0},
    )
    assert r2.status_code == 200
    apex2 = next(q for q in r2.json()["quotations"] if q["id"] == apex["id"])
    assert apex2["result"]["total_landed_cost_base"] == pytest.approx(old_lc + 10000.0, abs=0.01)


def test_11_missing_data_flagged_not_invented(client, demo_headers, test_comparison_id):
    """TEST 11: Missing warranty & validity on Supplier D scanned PDF are flagged, never invented."""
    r = client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    deccan = next(q for q in r.json()["quotations"] if q["quotation_number"] == "DTC-2026-305")
    assert deccan["warranty_months"] is None
    assert deccan["validity_days"] is None
    missing_fields = {d["field"] for d in deccan["result"]["discrepancies"] if d["category"] == "missing_data"}
    assert "warranty_months" in missing_fields
    assert "validity_days" in missing_fields


def test_12_security_cross_organisation_isolation(client, demo_headers, beta_headers, test_comparison_id):
    """TEST 12: Beta org cannot read, edit, delete, or generate reports for Demo org records."""
    assert client.get(f"/api/v1/comparisons/{test_comparison_id}", headers=beta_headers).status_code == 404
    assert client.patch(f"/api/v1/comparisons/{test_comparison_id}", headers=beta_headers, json={"tax_recoverable": False}).status_code == 404
    assert client.post(f"/api/v1/comparisons/{test_comparison_id}/reports/comparison_pdf", headers=beta_headers).status_code == 404
    # Beta's list must NOT contain Demo's comparison
    beta_list = client.get("/api/v1/comparisons", headers=beta_headers).json()
    assert all(c["id"] != test_comparison_id for c in beta_list)
    # Invalid signed download token rejected
    assert client.get("/api/v1/files/download?token=report.fake.fake.9999999999.bad").status_code == 403


def test_13_currency_and_unit_conversion():
    """TEST 13: Multi-currency FX and UoM conversions are exact and traceable."""
    fx, src = get_fx_rate("USD", "INR")
    assert float(fx) == pytest.approx(84.50, abs=0.01)
    assert src == "reference_fx_table_offline"
    factor, ok = get_uom_conversion("dozen", "pcs")
    assert ok and float(factor) == 12.0
    factor_mt, ok_mt = get_uom_conversion("mt", "kg")
    assert ok_mt and float(factor_mt) == 1000.0
    calc = calculate_quotation_landed_cost(
        items=[{"id": "1", "description": "Test", "quantity": 100, "unit_of_measure": "pcs", "unit_price": 10.0}],
        currency="USD",
        base_currency="INR",
        exchange_rate_to_base=84.5,
        exchange_rate_date=None,
        exchange_rate_source="test_rate",
        quotation_tax_rate=0.0,
        default_tax_rate=18.0,
        tax_included_in_price=False,
        tax_recoverable=True,
        freight_charges=50.0,
    )
    assert calc["material_cost_base"] == pytest.approx(84500.0, abs=0.01)
    assert calc["total_landed_cost_base"] == pytest.approx((1000 + 50) * 84.5, abs=0.01)


def test_14_duplicate_document_detection(client, demo_headers, test_comparison_id):
    """TEST 14: Re-uploading an identical file is flagged as duplicate via SHA-256."""
    p = SAMPLES_DIR / "SupplierA_Apex_Precision_APQ2026_104.pdf"
    r = client.post(
        f"/api/v1/comparisons/{test_comparison_id}/upload",
        headers=demo_headers,
        files=[("files", (p.name, p.read_bytes(), "application/pdf"))],
    )
    assert r.status_code == 200
    assert r.json()["upload_results"][0]["status"] == "duplicate"
    assert r.json()["upload_results"][0]["is_duplicate"] is True


def test_15_malformed_document_rejected_safely(client, demo_headers, test_comparison_id):
    """TEST 15: Malformed PDF and unsupported EXE uploads fail gracefully without crashing."""
    r = client.post(
        f"/api/v1/comparisons/{test_comparison_id}/upload",
        headers=demo_headers,
        files=[
            ("files", ("corrupt.pdf", b"not-actually-a-pdf-file", "application/pdf")),
            ("files", ("malware.exe", b"MZ\x90\x00", "application/octet-stream")),
        ],
    )
    assert r.status_code == 200
    results = r.json()["upload_results"]
    assert all(res["status"] == "failed" for res in results)
    assert "Malformed PDF" in results[0]["error"]
    assert "Unsupported file type" in results[1]["error"]


def test_extra_cleanup_qa_comparison(client, demo_headers, test_comparison_id):
    """Ensure delete endpoint cleans up QA comparison cleanly."""
    r = client.delete(f"/api/v1/comparisons/{test_comparison_id}", headers=demo_headers)
    assert r.status_code == 200 and r.json()["deleted"] is True
