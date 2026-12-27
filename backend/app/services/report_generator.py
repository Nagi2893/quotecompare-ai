"""Enterprise PDF (ReportLab) and Excel (OpenPyXL with live formulas) report generator."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.graphics.shapes import Drawing, Polygon, Rect
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.core.config import REPORTS_DIR


NAVY = colors.HexColor("#0F172A")
BLUE = colors.HexColor("#2563EB")
SLATE = colors.HexColor("#475569")
LIGHT_BG = colors.HexColor("#F8FAFC")
BORDER = colors.HexColor("#CBD5E1")
GREEN_BG = colors.HexColor("#ECFDF5")
AMBER_BG = colors.HexColor("#FFFBEB")
RED_BG = colors.HexColor("#FEF2F2")

REPORT_LABELS = {
    "comparison_pdf": "Supplier Quotation Comparison Report",
    "comparison_excel": "Detailed Quotation Comparison Workbook",
    "technical_compliance_pdf": "Supplier Technical Compliance Report",
    "commercial_evaluation_pdf": "Commercial Evaluation Report",
    "management_summary_pdf": "Management Approval Summary",
    "cost_saving_pdf": "Cost-Saving Opportunity Report",
}


def _logo_drawing(size: float = 22) -> Drawing:
    d = Drawing(size, size)
    d.add(Rect(0, 0, size, size, rx=4, ry=4, fillColor=NAVY, strokeColor=None))
    d.add(Rect(size * 0.22, size * 0.24, size * 0.22, size * 0.52, fillColor=colors.white, strokeColor=None))
    d.add(Polygon([size * 0.52, size * 0.24, size * 0.80, size * 0.24, size * 0.80, size * 0.76, size * 0.52, size * 0.56],
                  fillColor=BLUE, strokeColor=None))
    return d


def _safe_str(v: Any, fallback: str = "—") -> str:
    if v is None or v == "":
        return fallback
    return str(v)


def _fmt_num(v: Any, ccy: str = "") -> str:
    if v is None:
        return "—"
    try:
        n = float(v)
        prefix = f"{ccy} " if ccy else ""
        return f"{prefix}{n:,.2f}"
    except Exception:
        return str(v)


def generate_pdf_report(
    *,
    report_type: str,
    context: Dict[str, Any],
    output_filename: str,
    prepared_by: str,
) -> Path:
    out_path = REPORTS_DIR / output_filename
    title = REPORT_LABELS.get(report_type, "Procurement Report")
    comp = context["comparison"]
    rfq = context["rfq"]
    org = context["organisation"]
    quotes = context["quotations"]
    diffs = context["differences"]
    ccy = comp["base_currency"]

    doc = SimpleDocTemplate(
        str(out_path),
        pagesize=landscape(A4),
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"{title} — {comp['name']}",
    )

    styles = getSampleStyleSheet()
    s_h1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=16, textColor=NAVY, spaceAfter=2, fontName="Helvetica-Bold")
    s_sub = ParagraphStyle("Sub", parent=styles["Normal"], fontSize=9, textColor=SLATE, spaceAfter=6)
    s_sec = ParagraphStyle("Sec", parent=styles["Heading2"], fontSize=11, textColor=NAVY, spaceBefore=10, spaceAfter=4, fontName="Helvetica-Bold")
    s_body = ParagraphStyle("Body", parent=styles["Normal"], fontSize=8.5, textColor=colors.HexColor("#1E293B"), leading=12)
    s_cell = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=7.5, textColor=colors.HexColor("#1E293B"), leading=10)
    s_small = ParagraphStyle("Small", parent=styles["Normal"], fontSize=7, textColor=SLATE, leading=9)

    story: List[Any] = []

    # Header bar with logo
    hdr = Table(
        [
            [
                _logo_drawing(28),
                Paragraph(f"<b>QuoteCompare AI</b><br/><font size=8 color='#475569'>{org['name']} · {title}</font>", s_body),
                Paragraph(
                    f"<b>RFQ:</b> {_safe_str(rfq['rfq_number'])}<br/>"
                    f"<b>Generated:</b> {datetime.now(timezone.utc).strftime('%d %b %Y %H:%M UTC')}<br/>"
                    f"<b>Mode:</b> {comp.get('ai_provider_mode', 'deterministic_demo')}",
                    ParagraphStyle("HR", parent=s_small, alignment=2),
                ),
            ]
        ],
        colWidths=[12 * mm, 165 * mm, 90 * mm],
    )
    hdr.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LINEBELOW", (0, 0), (-1, 0), 1.5, NAVY),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
            ]
        )
    )
    story.append(hdr)
    story.append(Spacer(1, 6))

    story.append(Paragraph(comp["name"], s_h1))
    story.append(
        Paragraph(
            f"Project: {_safe_str(rfq.get('project_name'))} | Industry: {_safe_str(rfq.get('industry_code'))} | "
            f"Required Qty: {rfq['required_quantity']:g} {rfq['unit_of_measure']} | Currency: {ccy} | "
            f"Tax Treatment: {'Recoverable (ITC)' if comp['tax_recoverable'] else 'Non-Recoverable'}",
            s_sub,
        )
    )

    if comp.get("has_unverified_critical_fields"):
        warn = Table(
            [[Paragraph("<b>Verification Notice:</b> One or more quotations contain unverified extracted fields. Confirm critical figures and specs before issuing a Purchase Order.", s_body)]],
            colWidths=[267 * mm],
        )
        warn.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), AMBER_BG), ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#F59E0B")), ("PADDING", (0, 0), (-1, -1), 6)]))
        story.append(warn)
        story.append(Spacer(1, 6))

    # Executive Summary / AI Observations
    story.append(Paragraph("Executive Summary & Observations", s_sec))
    story.append(Paragraph(_safe_str(comp.get("ai_summary"), "No summary available."), s_body))
    story.append(Spacer(1, 4))

    # Main Side-by-Side Comparison & Landed Cost Table
    if report_type in ("comparison_pdf", "commercial_evaluation_pdf", "management_summary_pdf", "cost_saving_pdf"):
        story.append(Paragraph("Supplier Landed-Cost & Commercial Comparison", s_sec))
        cols = ["Supplier", "Quote #", "Currency", "Material (Ex-Tax)", "Freight", "Pkg / Other", "Disc.", "Non-Rec. Tax", "Total Landed Cost", "Unit Landed", "Lead Time", "Payment Terms", "Rank / Score"]
        rows = [cols]
        valid_lc = [q["result"]["total_landed_cost_base"] for q in quotes if not q.get("is_duplicate") and q.get("result") and q["result"]["total_landed_cost_base"] > 0]
        min_lc = min(valid_lc) if valid_lc else None
        style_cmds = [
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 6.8),
            ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("PADDING", (0, 0), (-1, -1), 4),
            ("ALIGN", (3, 1), (9, -1), "RIGHT"),
        ]
        for r_idx, q in enumerate(quotes, start=1):
            res = q.get("result") or {}
            sc = q.get("score") or {}
            pkg_other = (res.get("packaging_base", 0) or 0) + (res.get("insurance_base", 0) or 0) + (res.get("customs_base", 0) or 0) + (res.get("other_charges_base", 0) or 0)
            rows.append([
                Paragraph(f"<b>{q['supplier_name_raw']}</b>" + (" <i>(DUP)</i>" if q.get("is_duplicate") else ""), s_cell),
                _safe_str(q.get("quotation_number")),
                q.get("currency", ccy),
                _fmt_num(res.get("material_cost_base")),
                _fmt_num(res.get("freight_base")),
                _fmt_num(pkg_other),
                _fmt_num(res.get("discounts_base")),
                _fmt_num(res.get("non_recoverable_tax_base")),
                _fmt_num(res.get("total_landed_cost_base")),
                _fmt_num(res.get("effective_unit_landed_cost")),
                f"{q['delivery_lead_time_days']} d" if q.get("delivery_lead_time_days") is not None else "Missing",
                Paragraph(_safe_str(q.get("payment_terms"), "Missing"), s_cell),
                f"#{sc['rank_position']} ({sc['total_score']:.1f})" if sc else "—",
            ])
            if min_lc and abs((res.get("total_landed_cost_base") or 0) - min_lc) < 0.01 and not q.get("is_duplicate"):
                style_cmds.append(("BACKGROUND", (8, r_idx), (9, r_idx), GREEN_BG))
            elif r_idx % 2 == 0:
                style_cmds.append(("BACKGROUND", (0, r_idx), (-1, r_idx), LIGHT_BG))

        t = Table(rows, colWidths=[39*mm, 21*mm, 12*mm, 22*mm, 17*mm, 18*mm, 14*mm, 18*mm, 23*mm, 19*mm, 15*mm, 29*mm, 20*mm], repeatRows=1)
        t.setStyle(TableStyle(style_cmds))
        story.append(t)

    # Cost-saving opportunity callout
    if report_type in ("comparison_pdf", "cost_saving_pdf", "management_summary_pdf"):
        story.append(Spacer(1, 5))
        sav = comp.get("potential_savings") or 0.0
        lo = comp.get("lowest_landed_cost")
        hi = comp.get("highest_landed_cost")
        if lo is not None and hi is not None:
            story.append(
                Paragraph(
                    f"<b>Savings Spread:</b> Lowest Landed Cost = <b>{_fmt_num(lo, ccy)}</b> | Highest Landed Cost = <b>{_fmt_num(hi, ccy)}</b> | "
                    f"Potential Avoidance vs Highest Bid = <b>{_fmt_num(sav, ccy)}</b>",
                    s_body,
                )
            )

    # Technical Compliance & Deviations
    if report_type in ("comparison_pdf", "technical_compliance_pdf", "management_summary_pdf"):
        story.append(Paragraph("Technical Compliance & Key Discrepancies", s_sec))
        shown_diffs = [d for d in diffs if (report_type != "technical_compliance_pdf" or d["category"] == "technical")][:22]
        if shown_diffs:
            drows = [["Supplier", "Category", "Field", "Severity", "Expected / RFQ", "Quoted / Actual", "Source Ref"]]
            dstyle = [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E293B")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7),
                ("GRID", (0, 0), (-1, -1), 0.35, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("PADDING", (0, 0), (-1, -1), 3.5),
            ]
            for i, d in enumerate(shown_diffs, start=1):
                drows.append([
                    Paragraph(d["supplier_name"], s_cell),
                    d["category"],
                    d["field"],
                    d["severity"].upper(),
                    Paragraph(_safe_str(d.get("expected")), s_cell),
                    Paragraph(_safe_str(d.get("actual")), s_cell),
                    Paragraph(_safe_str(d.get("source_ref")), s_cell),
                ])
                if d["severity"] == "critical":
                    dstyle.append(("BACKGROUND", (3, i), (3, i), RED_BG))
                elif d["severity"] == "major":
                    dstyle.append(("BACKGROUND", (3, i), (3, i), AMBER_BG))
            dt = Table(drows, colWidths=[45*mm, 24*mm, 31*mm, 19*mm, 42*mm, 54*mm, 52*mm], repeatRows=1)
            dt.setStyle(TableStyle(dstyle))
            story.append(dt)
        else:
            story.append(Paragraph("No technical or commercial discrepancies flagged.", s_body))

    # Sign-off Footer Block
    story.append(Spacer(1, 14))
    approval = context.get("approval")
    approved_by = approval["decided_by_name"] if (approval and approval.get("status") == "approved") else "Pending Approval"
    approval_status = approval["status"].upper() if approval else "NOT SUBMITTED"
    sig = Table(
        [
            [
                Paragraph(f"<b>Prepared By:</b><br/>{prepared_by}", s_body),
                Paragraph(f"<b>Approval Status:</b><br/>{approval_status}", s_body),
                Paragraph(f"<b>Approved By:</b><br/>{approved_by}", s_body),
                Paragraph(f"<b>Date:</b><br/>{datetime.now(timezone.utc).strftime('%d %b %Y')}", s_body),
            ]
        ],
        colWidths=[70*mm, 60*mm, 75*mm, 62*mm],
    )
    sig.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), LIGHT_BG),
                ("BOX", (0, 0), (-1, -1), 0.6, BORDER),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER),
                ("PADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(sig)
    story.append(Spacer(1, 4))
    story.append(
        Paragraph(
            "Disclaimer: All calculations use QuoteCompare AI's deterministic Decimal engine. AI/extraction notes explain observations and do not auto-award business. "
            "Final supplier award decisions must be made by an authorised human approver.",
            s_small,
        )
    )

    doc.build(story)
    return out_path


def generate_excel_report(
    *,
    context: Dict[str, Any],
    output_filename: str,
    prepared_by: str,
) -> Path:
    """Generate a 7-sheet formatted Excel workbook preserving LIVE Excel formulas."""
    out_path = REPORTS_DIR / output_filename
    wb = openpyxl.Workbook()

    comp = context["comparison"]
    rfq = context["rfq"]
    org = context["organisation"]
    quotes = [q for q in context["quotations"] if not q.get("is_duplicate")]
    diffs = context["differences"]
    ccy = comp["base_currency"]

    navy_fill = PatternFill("solid", fgColor="0F172A")
    blue_fill = PatternFill("solid", fgColor="2563EB")
    sub_fill = PatternFill("solid", fgColor="F1F5F9")
    green_fill = PatternFill("solid", fgColor="ECFDF5")
    amber_fill = PatternFill("solid", fgColor="FFFBEB")
    red_fill = PatternFill("solid", fgColor="FEF2F2")
    hdr_font = Font(color="FFFFFF", bold=True, size=10)
    bold_font = Font(bold=True, size=10)
    title_font = Font(bold=True, size=14, color="0F172A")
    thin = Side(style="thin", color="CBD5E1")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    def _style_header(ws, row_idx: int, ncols: int, fill=navy_fill):
        for c in range(1, ncols + 1):
            cell = ws.cell(row=row_idx, column=c)
            cell.fill = fill
            cell.font = hdr_font
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = border

    def _autofit(ws, min_w=12, max_w=42):
        for col in ws.columns:
            col_letter = get_column_letter(col[0].column)
            length = max((len(str(c.value)) for c in col if c.value is not None and not str(c.value).startswith("=")), default=min_w)
            ws.column_dimensions[col_letter].width = min(max_w, max(min_w, length + 3))

    # --- Sheet 1: Summary ---
    ws = wb.active
    ws.title = "Summary"
    ws["A1"] = "QuoteCompare AI — Procurement Comparison Workbook"
    ws["A1"].font = title_font
    ws.append([])
    meta = [
        ("Organisation", org["name"]),
        ("Comparison Name", comp["name"]),
        ("RFQ Number", rfq["rfq_number"]),
        ("Project", rfq.get("project_name") or "—"),
        ("Industry", rfq.get("industry_code")),
        ("Required Quantity", rfq["required_quantity"]),
        ("Unit of Measure", rfq["unit_of_measure"]),
        ("Base Currency", ccy),
        ("Tax Treatment", "Recoverable (ITC)" if comp["tax_recoverable"] else "Non-Recoverable"),
        ("Prepared By", prepared_by),
        ("Extraction / AI Mode", comp.get("ai_provider_mode", "deterministic_demo")),
        ("Executive Summary", comp.get("ai_summary") or "—"),
    ]
    for k, v in meta:
        ws.append([k, v])
        r = ws.max_row
        ws.cell(r, 1).font = bold_font
        ws.cell(r, 1).fill = sub_fill
        ws.cell(r, 1).border = border
        ws.cell(r, 2).border = border
    ws.append([])
    ws.append(["Key Metrics (Live Formulas)"])
    ws.cell(ws.max_row, 1).font = bold_font
    last_lc_row = 5 + len(quotes)
    ws.append(["Lowest Landed Cost", f"=MIN('Landed Cost Calc'!L6:L{last_lc_row})" if quotes else 0])
    ws.append(["Highest Landed Cost", f"=MAX('Landed Cost Calc'!L6:L{last_lc_row})" if quotes else 0])
    ws.append(["Potential Cost Avoidance", f"=B{ws.max_row}-B{ws.max_row-1}"])
    for r in range(ws.max_row - 2, ws.max_row + 1):
        ws.cell(r, 1).font = bold_font
        ws.cell(r, 2).number_format = '#,##0.00'
    _autofit(ws, 18, 60)

    # --- Sheet 2: Landed Cost Calc (LIVE FORMULAS) ---
    ws_lc = wb.create_sheet("Landed Cost Calc")
    ws_lc["A1"] = f"Landed Cost Calculation Engine ({ccy}) — Editable Inputs & Live Formulas"
    ws_lc["A1"].font = title_font
    ws_lc["A2"] = "Formula: Landed Cost = Material (Ex-Tax) + Freight + Packaging + Insurance + Customs + Other - Discount + Non-Recoverable Tax"
    ws_lc.append([])
    ws_lc.append([])
    lc_headers = [
        "Supplier", "Currency", "FX Rate", "Material (Ex-Tax)", "Freight", "Packaging",
        "Insurance", "Customs", "Other Charges", "Discount", "Non-Rec. Tax", "Total Landed Cost",
        "Recoverable Tax (ITC)", "Total Cash Outlay", "Qty", "Effective Unit Landed",
    ]
    ws_lc.append(lc_headers)
    _style_header(ws_lc, 5, len(lc_headers), navy_fill)
    for idx, q in enumerate(quotes, start=6):
        res = q.get("result") or {}
        ws_lc.append([
            q["supplier_name_raw"],
            q.get("currency", ccy),
            res.get("exchange_rate_to_base", 1.0),
            res.get("material_cost_base", 0.0),
            res.get("freight_base", 0.0),
            res.get("packaging_base", 0.0),
            res.get("insurance_base", 0.0),
            res.get("customs_base", 0.0),
            res.get("other_charges_base", 0.0),
            res.get("discounts_base", 0.0),
            res.get("non_recoverable_tax_base", 0.0),
            f"=D{idx}+E{idx}+F{idx}+G{idx}+H{idx}+I{idx}-J{idx}+K{idx}",
            res.get("recoverable_tax_base", 0.0),
            f"=L{idx}+M{idx}",
            res.get("total_quantity_normalized", rfq["required_quantity"]),
            f"=IF(O{idx}>0,L{idx}/O{idx},0)",
        ])
        for c in range(1, len(lc_headers) + 1):
            cell = ws_lc.cell(idx, c)
            cell.border = border
            if c in (4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16):
                cell.number_format = '#,##0.00'
    _autofit(ws_lc)

    # --- Sheet 3: Line Item Comparison (LIVE FORMULAS) ---
    ws_li = wb.create_sheet("Line Item Comparison")
    ws_li["A1"] = "Detailed Line-Item Comparison"
    ws_li["A1"].font = title_font
    ws_li.append([])
    li_headers = ["Supplier", "Item Code", "Description", "Match Status", "Qty", "UoM", "Unit Price (Quoted)", "Extended (Formula)", "Tax %", "Source Ref", "Confidence %"]
    ws_li.append(li_headers)
    _style_header(ws_li, 3, len(li_headers), blue_fill)
    row_i = 4
    for q in quotes:
        for item in q.get("items") or []:
            ws_li.append([
                q["supplier_name_raw"],
                item.get("item_code") or "—",
                item["description"],
                item.get("match_status", "unmatched"),
                item.get("quantity") if item.get("quantity") is not None else 0,
                item.get("unit_of_measure") or "pcs",
                item.get("unit_price") if item.get("unit_price") is not None else 0,
                f"=E{row_i}*G{row_i}",
                item.get("tax_percentage") if item.get("tax_percentage") is not None else (q.get("tax_percentage") or 0),
                item.get("source_ref") or "—",
                item.get("confidence", 0),
            ])
            ws_li.cell(row_i, 7).number_format = '#,##0.00'
            ws_li.cell(row_i, 8).number_format = '#,##0.00'
            for c in range(1, len(li_headers) + 1):
                ws_li.cell(row_i, c).border = border
            if item.get("match_status") == "spec_mismatch":
                ws_li.cell(row_i, 4).fill = red_fill
            row_i += 1
    _autofit(ws_li)

    # --- Sheet 4: Supplier Quotations ---
    ws_q = wb.create_sheet("Supplier Quotations")
    q_headers = ["Supplier", "Quote #", "Quote Date", "Validity (Days)", "Currency", "Tax %", "Tax Included?", "Lead Time (Days)", "Payment Terms", "Credit Days", "Warranty (Mo)", "MOQ", "Verification", "Confidence %"]
    ws_q.append(q_headers)
    _style_header(ws_q, 1, len(q_headers), navy_fill)
    for r_i, q in enumerate(quotes, start=2):
        ws_q.append([
            q["supplier_name_raw"], q.get("quotation_number"), q.get("quotation_date"), q.get("validity_days"),
            q.get("currency"), q.get("tax_percentage"), "Yes" if q.get("tax_included_in_price") else "No",
            q.get("delivery_lead_time_days"), q.get("payment_terms"), q.get("credit_period_days"),
            q.get("warranty_months"), q.get("moq"), q.get("verification_status"), q.get("extraction_confidence"),
        ])
        for c in range(1, len(q_headers) + 1):
            ws_q.cell(r_i, c).border = border
    _autofit(ws_q)

    # --- Sheet 5: Technical Comparison ---
    ws_t = wb.create_sheet("Technical Comparison")
    t_headers = ["Supplier", "Compliance Status", "Compliance Score", "Material Grade", "Dimensions", "Tolerance", "Surface Treatment", "Heat Treatment", "Drawing Rev", "Deviations"]
    ws_t.append(t_headers)
    _style_header(ws_t, 1, len(t_headers), navy_fill)
    for r_i, q in enumerate(quotes, start=2):
        tech = q.get("technical_evaluation") or {}
        specs = ((q.get("items") or [{}])[0].get("specifications_json")) if q.get("items") else {}
        devs = "; ".join(d["message"] for d in (tech.get("deviations") or [])) or "None"
        ws_t.append([
            q["supplier_name_raw"], tech.get("compliance_status", "pending"), tech.get("compliance_score", 0),
            specs.get("material_grade", "Missing"), specs.get("dimensions", "Missing"), specs.get("tolerance", "Missing"),
            specs.get("surface_treatment", "Missing"), specs.get("heat_treatment", "—"), specs.get("drawing_revision", "—"), devs,
        ])
        if tech.get("compliance_status") == "major_deviation":
            ws_t.cell(r_i, 2).fill = red_fill
        elif tech.get("compliance_status") == "compliant":
            ws_t.cell(r_i, 2).fill = green_fill
        for c in range(1, len(t_headers) + 1):
            ws_t.cell(r_i, c).border = border
    _autofit(ws_t)

    # --- Sheet 6: Ranking (LIVE WEIGHTED FORMULA) ---
    ws_r = wb.create_sheet("Supplier Ranking")
    w = comp.get("weights_json") or {"landed_cost": 40, "technical_compliance": 25, "delivery": 15, "payment_terms": 10, "quality": 10}
    ws_r["A1"] = "Weighted Evaluation Weights (%)"
    ws_r["A1"].font = bold_font
    ws_r.append(["Landed Cost", "Technical", "Delivery", "Payment", "Quality", "Total %"])
    ws_r.append([w["landed_cost"], w["technical_compliance"], w["delivery"], w["payment_terms"], w["quality"], "=SUM(A3:E3)"])
    ws_r.append([])
    r_headers = ["Rank", "Supplier", "Cost Score", "Tech Score", "Delivery Score", "Payment Score", "Quality Score", "Weighted Total (Formula)", "Explanation"]
    ws_r.append(r_headers)
    _style_header(ws_r, 5, len(r_headers), blue_fill)
    for idx, q in enumerate(quotes, start=6):
        sc = q.get("score") or {}
        ws_r.append([
            sc.get("rank_position", idx - 5),
            q["supplier_name_raw"],
            sc.get("cost_score", 0),
            sc.get("technical_score", 0),
            sc.get("delivery_score", 0),
            sc.get("payment_score", 0),
            sc.get("quality_score", 0),
            f"=(C{idx}*$A$3+D{idx}*$B$3+E{idx}*$C$3+F{idx}*$D$3+G{idx}*$E$3)/$F$3",
            sc.get("explanation", ""),
        ])
        ws_r.cell(idx, 8).number_format = "0.00"
        for c in range(1, len(r_headers) + 1):
            ws_r.cell(idx, c).border = border
    _autofit(ws_r)

    # --- Sheet 7: Assumptions & Exclusions ---
    ws_a = wb.create_sheet("Assumptions & Exclusions")
    a_headers = ["Supplier", "Category", "Field", "Severity", "Expected / RFQ", "Quoted / Actual", "Source Ref", "Message"]
    ws_a.append(a_headers)
    _style_header(ws_a, 1, len(a_headers), navy_fill)
    for r_i, d in enumerate(diffs, start=2):
        ws_a.append([
            d["supplier_name"], d["category"], d["field"], d["severity"].upper(),
            d.get("expected"), d.get("actual"), d.get("source_ref"), d["message"],
        ])
        if d["severity"] == "critical":
            ws_a.cell(r_i, 4).fill = red_fill
        elif d["severity"] == "major":
            ws_a.cell(r_i, 4).fill = amber_fill
        for c in range(1, len(a_headers) + 1):
            ws_a.cell(r_i, c).border = border
    _autofit(ws_a)

    wb.save(str(out_path))
    return out_path
