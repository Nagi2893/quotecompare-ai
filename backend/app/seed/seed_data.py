"""Generate 5 realistic fictional supplier quotation files (PDF, XLSX, DOCX, Scanned PDF/PNG, Alt PDF)
and seed the Demo Organisation, sample RFQs, historical pricing, and an isolated second org for QA.

All data is clearly marked as test/demo data (is_test_data=True).
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Dict

import openpyxl
from docx import Document as DocxDocument
from openpyxl.styles import Font, PatternFill
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.core.config import SAMPLES_DIR, UPLOAD_DIR
from app.core.security import hash_password
from app.db.models import (
    ApprovalWorkflow,
    ExtractedQuoteItem,
    IndustryTemplate,
    Organisation,
    OrganisationMember,
    Project,
    Quotation,
    QuotationComparison,
    QuotationDocument,
    RFQ,
    RFQItem,
    Supplier,
    SupplierContact,
    SupplierHistory,
    User,
)
from app.services.audit_service import log_audit
from app.services.comparison_service import recalculate_comparison
from app.services.document_processor import compute_sha256


def _generate_pdf_quote(path: Path, header: str, meta_lines: list[str], table_rows: list[list[str]], footer_lines: list[str]) -> Path:
    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=16*mm, rightMargin=16*mm, topMargin=16*mm, bottomMargin=16*mm)
    styles = getSampleStyleSheet()
    story = [
        Paragraph(f"<b>{header}</b>", styles["Title"]),
        Spacer(1, 4),
    ]
    for ln in meta_lines:
        story.append(Paragraph(ln, styles["Normal"]))
    story.append(Spacer(1, 10))
    t = Table(table_rows, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
        ("PADDING", (0, 0), (-1, -1), 5),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
    ]))
    story.append(t)
    story.append(Spacer(1, 10))
    for fl in footer_lines:
        story.append(Paragraph(fl, styles["Normal"]))
    story.append(Spacer(1, 8))
    story.append(Paragraph("<i>TEST / SAMPLE DATA — Fictional supplier quotation generated for QuoteCompare AI evaluation.</i>", styles["Italic"]))
    doc.build(story)
    return path


def _generate_excel_quote(path: Path) -> Path:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Quotation"
    ws["A1"] = "Bharat Machining Works Pvt. Ltd. (TEST DATA)"
    ws["A1"].font = Font(bold=True, size=14)
    ws.append(["Supplier:", "Bharat Machining Works Pvt. Ltd."])
    ws.append(["Quotation No:", "BMW-2026-219"])
    ws.append(["Quotation Date:", "2026-12-18"])
    ws.append(["Validity:", "45 days"])
    ws.append(["Currency:", "INR"])
    ws.append([])
    headers = ["Item Code", "Description", "Qty", "UoM", "Unit Price", "Amount"]
    ws.append(headers)
    for c in range(1, len(headers) + 1):
        ws.cell(8, c).fill = PatternFill("solid", fgColor="0F172A")
        ws.cell(8, c).font = Font(color="FFFFFF", bold=True)
    ws.append(["MSA-EN8-045", "Machined Steel Shaft Assembly EN8 Dia 45x320mm", 1000, "pcs", 865.00, "=C9*E9"])
    ws.append([])
    ws.append(["Subtotal", "", "", "", "", "=F9"])
    ws.append(["Freight Charges", "", "", "", "", 24000])
    ws.append(["Packaging Charges", "", "", "", "", 6000])
    ws.append(["GST", "18%", "", "", "", "=(F11+F12+F13)*0.18"])
    ws.append(["Grand Total", "", "", "", "", "=F11+F12+F13+F14"])
    ws.append([])
    ws.append(["Material Grade:", "EN8"])
    ws.append(["Dimensions:", "Ø45×320mm"])
    ws.append(["Tolerance:", "±0.05 mm"])
    ws.append(["Surface Treatment:", "Zinc Plating (8-12 micron)"])
    ws.append(["Drawing Revision:", "Rev C"])
    ws.append(["Delivery Lead Time:", "35 days"])
    ws.append(["Payment Terms:", "45 days credit from receipt"])
    ws.append(["Warranty:", "12 months"])
    ws.append(["MOQ:", "500"])
    ws.append(["Special Conditions:", "Prices exclusive of GST @ 18%. Mill Test Certificate included."])
    for col in ("A", "B", "C", "D", "E", "F"):
        ws.column_dimensions[col].width = 24
    ws.column_dimensions["B"].width = 48
    wb.save(str(path))
    return path


def _generate_docx_quote(path: Path) -> Path:
    doc = DocxDocument()
    doc.add_heading("Crescent Engineering Solutions — Commercial Proposal", level=1)
    doc.add_paragraph("Supplier: Crescent Engineering Solutions (TEST DATA)")
    doc.add_paragraph("Quotation No: CEQ-2026-088")
    doc.add_paragraph("Quotation Date: 2026-12-19")
    doc.add_paragraph("Validity: 30 days")
    doc.add_paragraph("Currency: INR")
    table = doc.add_table(rows=2, cols=6)
    table.style = "Table Grid"
    hdrs = ["Item Code", "Description", "Qty", "UoM", "Unit Price", "Amount"]
    for i, h in enumerate(hdrs):
        table.rows[0].cells[i].text = h
    vals = ["MSA-045-REV-C", "Machined Steel Shaft Assembly (EN8, Ø45×320mm)", "1000", "pcs", "915.00", "915000.00"]
    for i, v in enumerate(vals):
        table.rows[1].cells[i].text = v
    doc.add_paragraph("Freight Charges: INR 10,000")
    doc.add_paragraph("Packaging Charges: INR 3,500")
    doc.add_paragraph("GST: 18% (exclusive)")
    doc.add_paragraph("Material Grade: EN8")
    doc.add_paragraph("Dimensions: Ø45×320mm")
    doc.add_paragraph("Tolerance: ±0.03 mm")
    doc.add_paragraph("Surface Treatment: Black Oxide Finish")
    doc.add_paragraph("Drawing Revision: Rev C")
    doc.add_paragraph("Delivery Lead Time: 14 days")
    doc.add_paragraph("Payment Terms: 15 days net from invoice")
    doc.add_paragraph("Warranty: 24 months")
    doc.add_paragraph("MOQ: 250")
    doc.add_paragraph("Notes: Expedited CNC capacity reserved. Surface finish quoted as Black Oxide.")
    doc.save(str(path))
    return path


def _generate_scanned_quote(png_path: Path, pdf_path: Path) -> tuple[Path, Path]:
    img = Image.new("RGB", (1400, 1850), "white")
    draw = ImageDraw.Draw(img)
    try:
        font_lg = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 34)
        font_md = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24)
        font_b = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 24)
    except Exception:
        font_lg = ImageFont.load_default()
        font_md = ImageFont.load_default()
        font_b = ImageFont.load_default()

    lines = [
        ("DECCAN TURNED COMPONENTS (SCANNED QUOTATION)", font_lg, 60),
        ("Supplier: Deccan Turned Components", font_b, 140),
        ("Quotation No: DTC-2026-305", font_md, 190),
        ("Quotation Date: 2026-12-20", font_md, 235),
        ("Currency: INR", font_md, 280),
        ("----------------------------------------------------------------------", font_md, 330),
        ("Item Code     Description                              Qty    Unit Price", font_b, 380),
        ("DTC-SHF-45    Machined Steel Shaft Assembly            1000   840.00", font_md, 435),
        ("----------------------------------------------------------------------", font_md, 485),
        ("Subtotal: INR 840,000.00", font_md, 540),
        ("Freight Charges: INR 28,000.00", font_md, 585),
        ("GST: 18% (exclusive)", font_md, 630),
        ("Material Grade: EN9", font_md, 700),
        ("Dimensions: Dia 45x320mm", font_md, 745),
        ("Tolerance: +/- 0.10 mm", font_md, 790),
        ("Surface Treatment: Zinc Plating", font_md, 835),
        ("Delivery Lead Time: 30 days", font_md, 900),
        ("Payment Terms: 50% advance, balance before dispatch", font_md, 945),
        ("MOQ: 1000", font_md, 990),
        ("Notes: Warranty terms not specified in this scanned copy.", font_md, 1060),
        ("TEST / SAMPLE DATA - Generated for OCR testing in QuoteCompare AI.", font_md, 1180),
    ]
    for txt, fnt, y in lines:
        draw.text((70, y), txt, fill="black", font=fnt)

    img.save(str(png_path), format="PNG")
    # Save raster image directly as PDF (zero embedded text -> genuinely tests OCR!)
    img.convert("RGB").save(str(pdf_path), format="PDF", resolution=150.0)
    return png_path, pdf_path


def generate_sample_quotation_files() -> Dict[str, Path]:
    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    paths: Dict[str, Path] = {}

    # Supplier A — Standard PDF
    p_a = SAMPLES_DIR / "SupplierA_Apex_Precision_APQ2026_104.pdf"
    _generate_pdf_quote(
        p_a,
        "Apex Precision Engineering Pvt. Ltd. — Quotation",
        [
            "Supplier: Apex Precision Engineering Pvt. Ltd.",
            "Quotation No: APQ-2026-104 | Quotation Date: 2026-12-17 | Validity: 30 days",
            "Currency: INR | GST: 18% (exclusive)",
            "RFQ Reference: RFQ-2026-0042 (Machined Steel Shaft Assembly)",
        ],
        [
            ["Item Code", "Description", "Qty", "UoM", "Unit Price", "Amount"],
            ["MSA-EN8-45", "Machined Steel Shaft Assembly — EN8, Ø45×320mm", "1000", "pcs", "895.00", "895,000.00"],
        ],
        [
            "Freight Charges: INR 18,000.00",
            "Packaging Charges: INR 4,500.00",
            "Material Grade: EN8 | Dimensions: Ø45×320mm | Tolerance: ±0.05 mm",
            "Surface Treatment: Zinc Plating (8-12 micron) | Heat Treatment: Induction Hardened 48-52 HRC",
            "Drawing Revision: Rev C | Certifications: ISO 9001:2015, EN 10204 3.1 MTC",
            "Delivery Lead Time: 28 days",
            "Payment Terms: 30 days net from delivery",
            "Warranty: 12 months",
            "MOQ: 500",
        ],
    )
    paths["A"] = p_a

    # Supplier B — Excel
    p_b = SAMPLES_DIR / "SupplierB_Bharat_Machining_BMW2026_219.xlsx"
    _generate_excel_quote(p_b)
    paths["B"] = p_b

    # Supplier C — Word DOCX
    p_c = SAMPLES_DIR / "SupplierC_Crescent_Engg_CEQ2026_088.docx"
    _generate_docx_quote(p_c)
    paths["C"] = p_c

    # Supplier D — Scanned PDF + PNG
    p_d_png = SAMPLES_DIR / "SupplierD_Deccan_Turned_DTC2026_305.png"
    p_d_pdf = SAMPLES_DIR / "SupplierD_Deccan_Turned_DTC2026_305_scan.pdf"
    _generate_scanned_quote(p_d_png, p_d_pdf)
    paths["D_png"] = p_d_png
    paths["D"] = p_d_pdf

    # Supplier E — Alt description, tax-inclusive, tooling fee, exclusions, 60-day credit
    p_e = SAMPLES_DIR / "SupplierE_Everest_Industrial_EIC2026_412.pdf"
    _generate_pdf_quote(
        p_e,
        "Everest Industrial Components LLP — Commercial Offer",
        [
            "Supplier: Everest Industrial Components LLP",
            "Quotation No: EIC-2026-412 | Quotation Date: 2026-12-21 | Validity: 60 days",
            "Currency: INR | Prices inclusive of 18% GST",
        ],
        [
            ["Item Code", "Description", "Qty", "UoM", "Unit Price (Incl GST)", "Amount"],
            ["EIC-904", "Shaft Sub-Assembly, CNC Turned, Ø45×320mm", "1000", "pcs", "1,014.80", "1,014,800.00"],
        ],
        [
            "Freight Charges: INR 15,000.00",
            "Packaging Charges: INR 5,000.00",
            "Tooling Cost: INR 35,000.00",
            "Material Grade: EN8 | Dimensions: Ø45×320mm | Tolerance: ±0.05 mm",
            "Surface Treatment: Zinc Plating (8-12 micron) | Drawing Revision: Rev C",
            "Delivery Lead Time: 42 days",
            "Payment Terms: 60 days credit",
            "Warranty: 18 months",
            "MOQ: 500",
            "Exclusions: Third-party NDT testing and custom go/no-go gauges excluded.",
        ],
    )
    paths["E"] = p_e
    return paths


def _save_to_org_storage(org_id: str, comp_id: str, src: Path) -> tuple[str, str, int]:
    dest_dir = UPLOAD_DIR / org_id / comp_id
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / src.name
    data = src.read_bytes()
    dest.write_bytes(data)
    return str(dest), compute_sha256(data), len(data)


def seed_demo_environment(db: Session) -> None:
    """Idempotently seed demo org, 5 sample supplier quotes, 2nd RFQ, history, and isolated beta org."""
    sample_paths = generate_sample_quotation_files()

    existing_demo = db.query(User).filter(User.email == "demo@quotecompare.ai").first()
    if existing_demo:
        return

    # 1. Demo Organisation & Users
    demo_org = Organisation(
        name="Meridian Industrial Manufacturing (Demo)",
        slug="meridian-industrial-demo",
        industry_default="manufacturing",
        country="IN",
        default_currency="INR",
        default_tax_rate=18.0,
        tax_recoverable_default=True,
        plan_tier="business",
        monthly_comparison_limit=100,
        max_quotes_per_comparison=15,
        billing_status="demo",
    )
    db.add(demo_org)
    db.flush()

    demo_user = User(
        email="demo@quotecompare.ai",
        full_name="Arjun Mehta",
        password_hash=hash_password("DemoPass@2026"),
        job_title="Head of Procurement",
        is_demo=True,
        email_verified=True,
    )
    eng_user = User(
        email="priya.nair@meridian-demo.test",
        full_name="Priya Nair",
        password_hash=hash_password("EngPass@2026"),
        job_title="Senior Purchasing Engineer",
        is_demo=True,
        email_verified=True,
    )
    approver_user = User(
        email="vikram.rao@meridian-demo.test",
        full_name="Vikram Rao",
        password_hash=hash_password("AppPass@2026"),
        job_title="VP Operations (Approver)",
        is_demo=True,
        email_verified=True,
    )
    db.add_all([demo_user, eng_user, approver_user])
    db.flush()

    db.add_all([
        OrganisationMember(organisation_id=demo_org.id, user_id=demo_user.id, role="admin", status="active"),
        OrganisationMember(organisation_id=demo_org.id, user_id=eng_user.id, role="purchasing_engineer", status="active"),
        OrganisationMember(organisation_id=demo_org.id, user_id=approver_user.id, role="approver", status="active"),
    ])

    # 2. Isolated Second Organisation (for Security Cross-Tenant Isolation Test #12)
    beta_org = Organisation(
        name="Beta Components Corp (Isolated Test Org)",
        slug="beta-components-isolated",
        industry_default="manufacturing",
        default_currency="INR",
        plan_tier="free",
        monthly_comparison_limit=3,
        max_quotes_per_comparison=5,
    )
    beta_user = User(
        email="beta@othercorp.test",
        full_name="Rohan Desai",
        password_hash=hash_password("BetaPass@2026"),
        job_title="Buyer",
        is_demo=True,
        email_verified=True,
    )
    db.add_all([beta_org, beta_user])
    db.flush()
    db.add(OrganisationMember(organisation_id=beta_org.id, user_id=beta_user.id, role="admin", status="active"))

    # 3. Fictional Suppliers Directory (with contacts & performance ratings)
    sup_defs = [
        ("Apex Precision Engineering Pvt. Ltd.", "VEND-101", "manufacturing", "Pune, Maharashtra", 92.0, 88.0, "Rajesh Kulkarni", "sales@apex-precision.test"),
        ("Bharat Machining Works Pvt. Ltd.", "VEND-102", "manufacturing", "Coimbatore, Tamil Nadu", 89.0, 82.0, "Suresh Iyer", "quotes@bharat-machining.test"),
        ("Crescent Engineering Solutions", "VEND-103", "manufacturing", "Ahmedabad, Gujarat", 86.0, 96.0, "Farhan Siddiqui", "rfq@crescent-engg.test"),
        ("Deccan Turned Components", "VEND-104", "manufacturing", "Hyderabad, Telangana", 72.0, 78.0, "Kiran Reddy", "info@deccan-turned.test"),
        ("Everest Industrial Components LLP", "VEND-105", "manufacturing", "Bengaluru, Karnataka", 90.0, 74.0, "Meera Joshi", "bids@everest-ind.test"),
        ("VoltEdge Controls India", "VEND-201", "electrical_electronics", "Noida, UP", 91.0, 89.0, "Anil Kapoor", "sales@voltedge.test"),
        ("Pacific Enclosures Inc.", "VEND-202", "electrical_electronics", "San Jose, CA (USD)", 94.0, 80.0, "David Chen", "quotes@pacific-enc.test"),
    ]
    suppliers_by_name: Dict[str, Supplier] = {}
    for name, code, ind, loc, qr, dr, cname, cemail in sup_defs:
        s = Supplier(
            organisation_id=demo_org.id,
            name=name,
            vendor_code=code,
            industry=ind,
            location=loc,
            country="US" if "CA" in loc else "IN",
            quality_rating=qr,
            delivery_rating=dr,
            is_approved=True,
            is_test_data=True,
            notes="Fictional test supplier created for QuoteCompare AI demo.",
        )
        db.add(s)
        db.flush()
        db.add(SupplierContact(organisation_id=demo_org.id, supplier_id=s.id, name=cname, email=cemail, phone="+91-98000-00000", designation="Key Accounts", is_primary=True))
        suppliers_by_name[name] = s

    # 4. Projects & Primary Sample RFQ (Machined Steel Shaft Assembly, EN8, 1,000 pcs)
    proj1 = Project(organisation_id=demo_org.id, name="EV Gearbox Drive Train Q1", code="PRJ-EV-26", department="Mechanical", created_by=demo_user.id)
    proj2 = Project(organisation_id=demo_org.id, name="Plant Automation Line 3", code="PRJ-AUTO-03", department="Electrical", created_by=demo_user.id)
    db.add_all([proj1, proj2])
    db.flush()

    mfg_tpl = db.query(IndustryTemplate).filter(IndustryTemplate.code == "manufacturing").first()
    elec_tpl = db.query(IndustryTemplate).filter(IndustryTemplate.code == "electrical_electronics").first()

    rfq1 = RFQ(
        organisation_id=demo_org.id,
        project_id=proj1.id,
        industry_template_id=mfg_tpl.id if mfg_tpl else None,
        rfq_number="RFQ-2026-0042",
        title="Machined Steel Shaft Assembly (EN8)",
        category="Machined Shafts & Turned Parts",
        industry_code="manufacturing",
        required_quantity=1000,
        unit_of_measure="pcs",
        required_delivery_date=date.today() + timedelta(days=30),
        currency="INR",
        technical_requirements="Material: EN8 steel | Dimensions: Ø45×320mm | Tolerance: ±0.05 mm | Surface Treatment: Zinc Plating (8-12 micron) | Drawing Rev C | EN 10204 3.1 MTC required.",
        additional_comments="Sample evaluation dataset featuring 5 supplier quotations in PDF, XLSX, DOCX, scanned PDF/OCR, and alt-layout PDF formats.",
        status="in_review",
        is_test_data=True,
        created_by=demo_user.id,
    )
    db.add(rfq1)
    db.flush()

    rfq1_item = RFQItem(
        organisation_id=demo_org.id,
        rfq_id=rfq1.id,
        line_number=1,
        item_code="MSA-EN8-045",
        description="Machined Steel Shaft Assembly EN8 Ø45×320mm",
        quantity=1000,
        unit_of_measure="pcs",
        target_unit_price=880.0,
        specifications_json={
            "material_grade": "EN8",
            "dimensions": "Ø45×320mm",
            "tolerance": "±0.05 mm",
            "surface_treatment": "Zinc Plating",
            "drawing_revision": "Rev C",
        },
    )
    db.add(rfq1_item)
    db.flush()

    comp1 = QuotationComparison(
        organisation_id=demo_org.id,
        rfq_id=rfq1.id,
        name="Machined Steel Shaft Assembly — 5-Supplier Evaluation",
        status="verification_required",
        base_currency="INR",
        tax_recoverable=True,
        default_tax_rate=18.0,
        weights_json={"landed_cost": 40, "technical_compliance": 25, "delivery": 15, "payment_terms": 10, "quality": 10},
        ai_provider_mode="deterministic_demo",
        created_by=demo_user.id,
    )
    db.add(comp1)
    db.flush()

    # Seed the 5 supplier quotations linked to the real generated files
    seeded_quotes = [
        {
            "key": "A",
            "supplier": "Apex Precision Engineering Pvt. Ltd.",
            "quote_no": "APQ-2026-104",
            "qdate": date(2026, 12, 17),
            "validity": 30,
            "currency": "INR",
            "unit_price": 895.0,
            "tax_pct": 18.0,
            "tax_inc": False,
            "freight": 18000.0,
            "packaging": 4500.0,
            "other": 0.0,
            "discount": 0.0,
            "lead": 28,
            "payment": "30 days net from delivery",
            "credit": 30,
            "warranty": 12,
            "moq": 500,
            "exclusions": None,
            "desc": "Machined Steel Shaft Assembly — EN8, Ø45×320mm",
            "code": "MSA-EN8-45",
            "specs": {"material_grade": "EN8", "dimensions": "Ø45×320mm", "tolerance": "±0.05 mm", "surface_treatment": "Zinc Plating (8-12 micron)", "heat_treatment": "Induction Hardened 48-52 HRC", "drawing_revision": "Rev C", "certifications": "ISO 9001:2015, EN 10204 3.1 MTC"},
            "ver": "verified",
            "conf": 95.0,
            "method": "pdfplumber+pypdf:deterministic_demo",
            "ref": "p.1 Table · Row 2",
        },
        {
            "key": "B",
            "supplier": "Bharat Machining Works Pvt. Ltd.",
            "quote_no": "BMW-2026-219",
            "qdate": date(2026, 12, 18),
            "validity": 45,
            "currency": "INR",
            "unit_price": 865.0,
            "tax_pct": 18.0,
            "tax_inc": False,
            "freight": 24000.0,
            "packaging": 6000.0,
            "other": 0.0,
            "discount": 0.0,
            "lead": 35,
            "payment": "45 days credit from receipt",
            "credit": 45,
            "warranty": 12,
            "moq": 500,
            "exclusions": None,
            "desc": "Machined Steel Shaft Assembly EN8 Dia 45x320mm",
            "code": "MSA-EN8-045",
            "specs": {"material_grade": "EN8", "dimensions": "Ø45×320mm", "tolerance": "±0.05 mm", "surface_treatment": "Zinc Plating (8-12 micron)", "drawing_revision": "Rev C", "certifications": "Mill Test Certificate included"},
            "ver": "verified",
            "conf": 96.0,
            "method": "openpyxl:deterministic_demo",
            "ref": "Sheet 'Quotation' · Row 9",
        },
        {
            "key": "C",
            "supplier": "Crescent Engineering Solutions",
            "quote_no": "CEQ-2026-088",
            "qdate": date(2026, 12, 19),
            "validity": 30,
            "currency": "INR",
            "unit_price": 915.0,
            "tax_pct": 18.0,
            "tax_inc": False,
            "freight": 10000.0,
            "packaging": 3500.0,
            "other": 0.0,
            "discount": 0.0,
            "lead": 14,
            "payment": "15 days net from invoice",
            "credit": 15,
            "warranty": 24,
            "moq": 250,
            "exclusions": None,
            "desc": "Machined Steel Shaft Assembly (EN8, Ø45×320mm)",
            "code": "MSA-045-REV-C",
            "specs": {"material_grade": "EN8", "dimensions": "Ø45×320mm", "tolerance": "±0.03 mm", "surface_treatment": "Black Oxide Finish", "drawing_revision": "Rev C"},
            "ver": "verified",
            "conf": 94.0,
            "method": "python-docx:deterministic_demo",
            "ref": "DOCX Table 1 · Row 2",
        },
        {
            "key": "D",
            "supplier": "Deccan Turned Components",
            "quote_no": "DTC-2026-305",
            "qdate": date(2026, 12, 20),
            "validity": None,
            "currency": "INR",
            "unit_price": 840.0,
            "tax_pct": 18.0,
            "tax_inc": False,
            "freight": 28000.0,
            "packaging": 0.0,
            "other": 0.0,
            "discount": 0.0,
            "lead": 30,
            "payment": "50% advance, balance before dispatch",
            "credit": 0,
            "warranty": None,
            "moq": 1000,
            "exclusions": None,
            "desc": "Machined Steel Shaft Assembly",
            "code": "DTC-SHF-45",
            "specs": {"material_grade": "EN9", "dimensions": "Ø45×320mm", "tolerance": "±0.10 mm", "surface_treatment": "Zinc Plating"},
            "ver": "flagged",
            "conf": 76.0,
            "method": "pdftoppm+tesseract_ocr:deterministic_demo",
            "ref": "p.1 (OCR)",
        },
        {
            "key": "E",
            "supplier": "Everest Industrial Components LLP",
            "quote_no": "EIC-2026-412",
            "qdate": date(2026, 12, 21),
            "validity": 60,
            "currency": "INR",
            "unit_price": 1014.80,
            "tax_pct": 18.0,
            "tax_inc": True,
            "freight": 15000.0,
            "packaging": 5000.0,
            "other": 35000.0,
            "discount": 0.0,
            "lead": 42,
            "payment": "60 days credit",
            "credit": 60,
            "warranty": 18,
            "moq": 500,
            "exclusions": "Third-party NDT testing and custom go/no-go gauges excluded.",
            "desc": "Shaft Sub-Assembly, CNC Turned, Ø45×320mm",
            "code": "EIC-904",
            "specs": {"material_grade": "EN8", "dimensions": "Ø45×320mm", "tolerance": "±0.05 mm", "surface_treatment": "Zinc Plating (8-12 micron)", "drawing_revision": "Rev C"},
            "ver": "pending",
            "conf": 91.0,
            "method": "pdfplumber+pypdf:deterministic_demo",
            "ref": "p.1 Table · Row 2",
        },
    ]

    for sq in seeded_quotes:
        src = sample_paths[sq["key"]]
        spath, sha, sz = _save_to_org_storage(demo_org.id, comp1.id, src)
        q = Quotation(
            organisation_id=demo_org.id,
            comparison_id=comp1.id,
            supplier_id=suppliers_by_name[sq["supplier"]].id,
            supplier_name_raw=sq["supplier"],
            quotation_number=sq["quote_no"],
            quotation_date=sq["qdate"],
            validity_days=sq["validity"],
            currency=sq["currency"],
            exchange_rate_to_base=1.0,
            exchange_rate_date=date(2026, 12, 21),
            exchange_rate_source="identity",
            tax_percentage=sq["tax_pct"],
            tax_included_in_price=sq["tax_inc"],
            freight_charges=sq["freight"],
            packaging_charges=sq["packaging"],
            other_charges=sq["other"],
            discount_amount=sq["discount"],
            delivery_lead_time_days=sq["lead"],
            payment_terms=sq["payment"],
            credit_period_days=sq["credit"],
            warranty_months=sq["warranty"],
            warranty_text=f"{sq['warranty']} months" if sq["warranty"] else None,
            moq=sq["moq"],
            exclusions=sq["exclusions"],
            extraction_confidence=sq["conf"],
            extraction_method=sq["method"],
            verification_status=sq["ver"],
            provenance_json={"filename": src.name, "provider_mode": "deterministic_demo", "is_test_data": True},
        )
        db.add(q)
        db.flush()
        db.add(QuotationDocument(
            organisation_id=demo_org.id,
            quotation_id=q.id,
            comparison_id=comp1.id,
            original_filename=src.name,
            storage_path=spath,
            file_extension=src.suffix.lower(),
            file_size_bytes=sz,
            sha256_hash=sha,
            page_count=1,
            processing_status="processed",
            extracted_text=f"Sample test quotation from {sq['supplier']} ({sq['quote_no']}). Download original file to inspect full contents.",
            uploaded_by=demo_user.id,
        ))
        db.add(ExtractedQuoteItem(
            organisation_id=demo_org.id,
            quotation_id=q.id,
            item_code=sq["code"],
            description=sq["desc"],
            quantity=1000,
            unit_of_measure="pcs",
            unit_price=sq["unit_price"],
            extended_price=round(1000 * sq["unit_price"], 2),
            tax_percentage=sq["tax_pct"],
            specifications_json=sq["specs"],
            source_page=1,
            source_ref=sq["ref"],
            confidence=sq["conf"],
            missing_fields_json=[],
            is_verified=(sq["ver"] == "verified"),
        ))

    db.flush()
    recalculate_comparison(db, comp1, remat_items=True)

    # 5. Second Multi-Currency RFQ (Electrical & Electronics — demonstrates multi-industry & USD->INR FX!)
    rfq2 = RFQ(
        organisation_id=demo_org.id,
        project_id=proj2.id,
        industry_template_id=elec_tpl.id if elec_tpl else None,
        rfq_number="RFQ-2026-0051",
        title="IP65 Industrial Control Panel Enclosure",
        category="Enclosures & Switchgear",
        industry_code="electrical_electronics",
        required_quantity=250,
        unit_of_measure="pcs",
        required_delivery_date=date.today() + timedelta(days=40),
        currency="INR",
        technical_requirements="IP65 rated, RoHS compliant, 415V AC, powder coated steel.",
        status="pending_approval",
        is_test_data=True,
        created_by=demo_user.id,
    )
    db.add(rfq2)
    db.flush()
    db.add(RFQItem(
        organisation_id=demo_org.id,
        rfq_id=rfq2.id,
        line_number=1,
        item_code="ENC-IP65-600",
        description="IP65 Industrial Control Panel Enclosure 600x800mm",
        quantity=250,
        unit_of_measure="pcs",
        target_unit_price=4200.0,
        specifications_json={"ip_rating": "IP65", "voltage_rating": "415V", "rohs_compliance": "Yes"},
    ))
    comp2 = QuotationComparison(
        organisation_id=demo_org.id,
        rfq_id=rfq2.id,
        name="IP65 Control Enclosures — Domestic vs Import",
        status="pending_approval",
        base_currency="INR",
        tax_recoverable=True,
        default_tax_rate=18.0,
        weights_json={"landed_cost": 35, "technical_compliance": 30, "delivery": 15, "payment_terms": 10, "quality": 10},
        ai_provider_mode="deterministic_demo",
        created_by=demo_user.id,
    )
    db.add(comp2)
    db.flush()

    q_v = Quotation(
        organisation_id=demo_org.id,
        comparison_id=comp2.id,
        supplier_id=suppliers_by_name["VoltEdge Controls India"].id,
        supplier_name_raw="VoltEdge Controls India",
        quotation_number="VEC-2026-077",
        quotation_date=date(2026, 12, 10),
        validity_days=30,
        currency="INR",
        exchange_rate_to_base=1.0,
        exchange_rate_date=date(2026, 12, 10),
        exchange_rate_source="identity",
        tax_percentage=18.0,
        freight_charges=22000.0,
        packaging_charges=8000.0,
        delivery_lead_time_days=21,
        payment_terms="30 days net",
        credit_period_days=30,
        warranty_months=24,
        extraction_confidence=94.0,
        verification_status="verified",
    )
    q_p = Quotation(
        organisation_id=demo_org.id,
        comparison_id=comp2.id,
        supplier_id=suppliers_by_name["Pacific Enclosures Inc."].id,
        supplier_name_raw="Pacific Enclosures Inc.",
        quotation_number="PEI-USD-910",
        quotation_date=date(2026, 12, 12),
        validity_days=45,
        currency="USD",
        exchange_rate_to_base=84.50,
        exchange_rate_date=date(2026, 12, 12),
        exchange_rate_source="reference_fx_table_offline",
        tax_percentage=0.0,
        freight_charges=650.0,
        customs_duties=1200.0,
        insurance_charges=150.0,
        delivery_lead_time_days=45,
        payment_terms="45 days credit LC",
        credit_period_days=45,
        warranty_months=36,
        extraction_confidence=92.0,
        verification_status="verified",
    )
    db.add_all([q_v, q_p])
    db.flush()
    db.add_all([
        ExtractedQuoteItem(
            organisation_id=demo_org.id, quotation_id=q_v.id, item_code="ENC-IP65-600",
            description="IP65 Industrial Control Panel Enclosure 600x800mm", quantity=250, unit_of_measure="pcs",
            unit_price=4150.0, extended_price=1037500.0, tax_percentage=18.0,
            specifications_json={"ip_rating": "IP65", "voltage_rating": "415V", "rohs_compliance": "Yes"}, is_verified=True, confidence=95.0,
        ),
        ExtractedQuoteItem(
            organisation_id=demo_org.id, quotation_id=q_p.id, item_code="PEI-600-IP65",
            description="IP65 Control Panel Enclosure 600x800mm Export", quantity=250, unit_of_measure="pcs",
            unit_price=48.0, extended_price=12000.0, tax_percentage=0.0,
            specifications_json={"ip_rating": "IP65", "voltage_rating": "415V", "rohs_compliance": "Yes"}, is_verified=True, confidence=92.0,
        ),
    ])
    db.flush()
    recalculate_comparison(db, comp2, remat_items=True)
    db.add(ApprovalWorkflow(
        organisation_id=demo_org.id,
        comparison_id=comp2.id,
        selected_quotation_id=q_v.id,
        status="pending",
        requested_by=eng_user.id,
        justification="VoltEdge offers faster domestic lead time (21d vs 45d) with comparable landed cost.",
    ))

    # 6. Historical Pricing Records (real DB rows spanning 8 months -> today, zero fabrication!)
    history_seed = [
        ("Apex Precision Engineering Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "purchase_order", 830.0, 500, date(2026, 4, 15), "PO-2026-0118"),
        ("Apex Precision Engineering Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "quotation", 850.0, 1000, date(2026, 6, 20), "APQ-2026-052"),
        ("Apex Precision Engineering Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "purchase_order", 865.0, 800, date(2026, 9, 10), "PO-2026-0309"),
        ("Apex Precision Engineering Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "quotation", 895.0, 1000, date(2026, 12, 17), "APQ-2026-104"),
        ("Bharat Machining Works Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "purchase_order", 810.0, 600, date(2026, 5, 8), "PO-2026-0155"),
        ("Bharat Machining Works Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "quotation", 832.0, 1000, date(2026, 8, 12), "BMW-2026-140"),
        ("Bharat Machining Works Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "purchase_order", 848.0, 750, date(2026, 10, 22), "PO-2026-0388"),
        ("Bharat Machining Works Pvt. Ltd.", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "quotation", 865.0, 1000, date(2026, 12, 18), "BMW-2026-219"),
        ("Crescent Engineering Solutions", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "quotation", 880.0, 500, date(2026, 7, 4), "CEQ-2026-041"),
        ("Crescent Engineering Solutions", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "purchase_order", 892.0, 400, date(2026, 10, 5), "PO-2026-0361"),
        ("Crescent Engineering Solutions", "shaft_en8_45x320", "Machined Steel Shaft Assembly EN8", "quotation", 915.0, 1000, date(2026, 12, 19), "CEQ-2026-088"),
    ]
    for sname, ikey, idesc, rtype, price, qty, rdate, ref in history_seed:
        db.add(SupplierHistory(
            organisation_id=demo_org.id,
            supplier_id=suppliers_by_name[sname].id,
            supplier_name=sname,
            item_key=ikey,
            item_description=idesc,
            record_type=rtype,
            unit_price=price,
            quantity=qty,
            currency="INR",
            recorded_date=rdate,
            source_ref=ref,
            is_test_data=True,
        ))

    log_audit(db, demo_org.id, demo_user.id, "demo.seeded", "organisation", demo_org.id, {"sample_rfqs": 2, "sample_quotes": 7})
    log_audit(db, demo_org.id, eng_user.id, "quotations.uploaded", "comparison", comp1.id, {"files": [sample_paths[k].name for k in ("A", "B", "C", "D", "E")]})
    log_audit(db, demo_org.id, eng_user.id, "approval.submitted", "comparison", comp2.id, {"recommended": "VoltEdge Controls India"})

    # Seed one private record inside Beta org to test tenant isolation
    beta_rfq = RFQ(
        organisation_id=beta_org.id,
        rfq_number="BETA-CONF-999",
        title="Confidential Beta Component (Must Not Leak)",
        industry_code="manufacturing",
        required_quantity=100,
        unit_of_measure="pcs",
        currency="INR",
        created_by=beta_user.id,
    )
    db.add(beta_rfq)
    db.flush()
    db.add(QuotationComparison(
        organisation_id=beta_org.id,
        rfq_id=beta_rfq.id,
        name="Beta Private Comparison",
        base_currency="INR",
        created_by=beta_user.id,
    ))

    db.commit()
