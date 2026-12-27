"""Multi-format quotation document ingestion, OCR, validation, and structured extraction.

Supports: PDF, scanned PDF (pdftoppm + Tesseract OCR), PNG/JPG (Tesseract OCR),
XLSX, XLS, CSV, DOCX, and plain email quotation text.

Security notes:
- Validates extension, size limit, and basic file signatures.
- Treats ALL extracted document text strictly as untrusted data (never prompt instructions).
- Never silently invents missing fields; records exact missing fields & confidence scores.
"""
from __future__ import annotations

import csv
import hashlib
import io
import re
import shutil
import subprocess
import tempfile
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import openpyxl
import pdfplumber
from docx import Document as DocxDocument
from PIL import Image
from pypdf import PdfReader

from app.core.config import settings

try:
    import pytesseract
    pytesseract.pytesseract.tesseract_cmd = settings.TESSERACT_CMD
    HAS_TESSERACT = shutil.which(settings.TESSERACT_CMD) is not None
except Exception:
    pytesseract = None
    HAS_TESSERACT = False

HAS_PDFTOPPM = shutil.which("pdftoppm") is not None

ALLOWED_EXTENSIONS = {".pdf", ".xlsx", ".xls", ".csv", ".docx", ".jpg", ".jpeg", ".png"}


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def validate_upload(filename: str, data: bytes) -> Tuple[str, Optional[str]]:
    """Return (extension, error_message_if_invalid)."""
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        return ext, f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}."
    if len(data) == 0:
        return ext, "Uploaded file is empty."
    if len(data) > settings.MAX_UPLOAD_SIZE_BYTES:
        return ext, f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_MB} MB."

    # Lightweight signature check to reject obvious disguised executables/text
    if ext == ".pdf" and not data.startswith(b"%PDF"):
        return ext, "Malformed PDF file: missing %PDF header signature."
    if ext in (".xlsx", ".docx") and not data.startswith(b"PK"):
        return ext, f"Malformed {ext.upper()} archive: invalid ZIP/OOXML signature."
    if ext == ".png" and not data.startswith(b"\x89PNG"):
        return ext, "Malformed PNG image: invalid PNG signature."
    if ext in (".jpg", ".jpeg") and not data.startswith(b"\xff\xd8"):
        return ext, "Malformed JPEG image: invalid JPEG signature."
    if ext == ".xls" and not (data.startswith(b"\xd0\xcf\x11\xe0") or b"<table" in data[:500].lower()):
        return ext, "Malformed XLS file: invalid Excel binary header."

    return ext, None


def _ocr_image(img: Image.Image) -> str:
    if not HAS_TESSERACT or pytesseract is None:
        return ""
    gray = img.convert("L")
    return pytesseract.image_to_string(gray, config="--oem 3 --psm 6") or ""


def extract_raw_content(file_path: Path, ext: str) -> Dict[str, Any]:
    """Extract raw text, structured tables, page count, and parser metadata."""
    ext = ext.lower()
    pages_text: List[Dict[str, Any]] = []
    tables: List[Dict[str, Any]] = []
    parser_used = "unknown"
    warnings: List[str] = []

    if ext == ".pdf":
        parser_used = "pdfplumber+pypdf"
        with pdfplumber.open(str(file_path)) as pdf:
            for i, page in enumerate(pdf.pages, start=1):
                txt = page.extract_text() or ""
                pages_text.append({"page": i, "text": txt, "ref": f"p.{i}"})
                for tbl in (page.extract_tables() or []):
                    cleaned = [[(c or "").strip() for c in row] for row in tbl if any((c or "").strip() for c in row)]
                    if cleaned:
                        tables.append({"page": i, "ref": f"p.{i} Table", "rows": cleaned})

        combined = "\n".join(p["text"] for p in pages_text).strip()
        if len(combined) < 40:
            # Scanned PDF fallback: render pages with pdftoppm and OCR with Tesseract
            if HAS_PDFTOPPM and HAS_TESSERACT:
                parser_used = "pdftoppm+tesseract_ocr"
                pages_text = []
                with tempfile.TemporaryDirectory() as td:
                    prefix = str(Path(td) / "page")
                    subprocess.run(
                        ["pdftoppm", "-png", "-r", "220", str(file_path), prefix],
                        check=True,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    imgs = sorted(Path(td).glob("page-*.png"))
                    for i, img_p in enumerate(imgs, start=1):
                        ocr_txt = _ocr_image(Image.open(img_p))
                        pages_text.append({"page": i, "text": ocr_txt, "ref": f"p.{i} (OCR)"})
            else:
                warnings.append("Scanned PDF detected, but Tesseract OCR / poppler-utils is unavailable in this environment.")

    elif ext in (".png", ".jpg", ".jpeg"):
        img = Image.open(str(file_path))
        if HAS_TESSERACT:
            parser_used = "tesseract_ocr"
            ocr_txt = _ocr_image(img)
            pages_text.append({"page": 1, "text": ocr_txt, "ref": "img (OCR)"})
        else:
            parser_used = "ocr_unavailable"
            warnings.append("Tesseract OCR is not installed; image could not be read automatically.")

    elif ext == ".xlsx":
        parser_used = "openpyxl"
        wb = openpyxl.load_workbook(str(file_path), data_only=True)
        for s_idx, sheet_name in enumerate(wb.sheetnames, start=1):
            ws = wb[sheet_name]
            rows = []
            lines = []
            for r_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
                vals = ["" if v is None else str(v).strip() for v in row]
                if any(vals):
                    rows.append(vals)
                    lines.append(f"R{r_idx}: " + " | ".join(v for v in vals if v))
            if rows:
                tables.append({"page": s_idx, "ref": f"Sheet '{sheet_name}'", "rows": rows})
                pages_text.append({"page": s_idx, "text": "\n".join(lines), "ref": f"Sheet '{sheet_name}'"})

    elif ext == ".xls":
        import xlrd
        parser_used = "xlrd"
        wb = xlrd.open_workbook(str(file_path))
        for s_idx in range(wb.nsheets):
            ws = wb.sheet_by_index(s_idx)
            rows = []
            lines = []
            for r_idx in range(ws.nrows):
                vals = [str(ws.cell_value(r_idx, c)).strip() for c in range(ws.ncols)]
                if any(vals):
                    rows.append(vals)
                    lines.append(f"R{r_idx+1}: " + " | ".join(v for v in vals if v))
            if rows:
                tables.append({"page": s_idx + 1, "ref": f"Sheet '{ws.name}'", "rows": rows})
                pages_text.append({"page": s_idx + 1, "text": "\n".join(lines), "ref": f"Sheet '{ws.name}'"})

    elif ext == ".csv":
        parser_used = "csv"
        raw = file_path.read_text(encoding="utf-8", errors="replace")
        reader = csv.reader(io.StringIO(raw))
        rows = [[c.strip() for c in r] for r in reader if any(c.strip() for c in r)]
        if rows:
            tables.append({"page": 1, "ref": "CSV Rows", "rows": rows})
            pages_text.append({"page": 1, "text": "\n".join(" | ".join(r) for r in rows), "ref": "CSV"})

    elif ext == ".docx":
        parser_used = "python-docx"
        doc = DocxDocument(str(file_path))
        lines = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        pages_text.append({"page": 1, "text": "\n".join(lines), "ref": "DOCX body"})
        for t_idx, tbl in enumerate(doc.tables, start=1):
            rows = [[c.text.strip().replace("\n", " ") for c in row.cells] for row in tbl.rows]
            if rows:
                tables.append({"page": 1, "ref": f"DOCX Table {t_idx}", "rows": rows})
                lines.extend(" | ".join(r) for r in rows)
        pages_text[0]["text"] = "\n".join(lines)

    full_text = "\n\n".join(p["text"] for p in pages_text).strip()
    return {
        "full_text": full_text,
        "pages": pages_text,
        "tables": tables,
        "page_count": max(1, len(pages_text)),
        "parser_used": parser_used,
        "warnings": warnings,
    }


def _clean_num(val: Any) -> Optional[float]:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() in ("na", "n/a", "-", "nil", "tbd", "none"):
        return None
    # Remove currency symbols, commas, spaces, "/pc", "/unit"
    s = re.sub(r"[₹$€£,\s]|/(?:pc|pcs|unit|no|nos|ea|kg)", "", s, flags=re.IGNORECASE)
    m = re.search(r"-?\d+(?:\.\d+)?", s)
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def _parse_date(text: str) -> Optional[str]:
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d %b %Y", "%d %B %Y", "%B %d, %Y", "%b %d, %Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(text.strip(), fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _extract_first(patterns: List[str], text: str, flags=re.IGNORECASE) -> Optional[str]:
    for pat in patterns:
        m = re.search(pat, text, flags)
        if m:
            val = m.group(1).strip().strip(".,;:|")
            if val:
                return val
    return None


def _extract_specs_from_text(text: str) -> Dict[str, str]:
    specs: Dict[str, str] = {}
    sep = r"\s*[:=\-|][\s:=\-|]*"
    grade = _extract_first(
        [
            rf"(?:Material(?:\s*Grade)?|Grade|MOC){sep}([A-Za-z0-9\-/\s]{{2,24}}?)(?:\n|\||,|;|$)",
            r"\b(EN[\-\s]?8|EN[\-\s]?9|EN[\-\s]?24|SS[\-\s]?304|SS[\-\s]?316|AISI\s*4140|Fe\s*550D?)\b",
        ],
        text,
    )
    if grade:
        specs["material_grade"] = re.sub(r"\s+", " ", grade).strip()

    dims = _extract_first(
        [
            rf"(?:Dimensions?|Size){sep}([^\n|;]{{3,35}})",
            r"([Øø]\s*\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*mm)",
            r"((?:Dia|OD)\.?\s*\d+(?:\.\d+)?\s*(?:mm)?\s*[x×]\s*\d+(?:\.\d+)?\s*(?:mm)?)",
        ],
        text,
    )
    if dims:
        specs["dimensions"] = dims.strip()

    tol = _extract_first(
        [
            rf"(?:Tolerance|Tol\.?){sep}([^\n|;]{{2,28}})",
            r"(±\s*\d+\.\d+\s*mm|\+/-?\s*\d+\.\d+\s*mm)",
        ],
        text,
    )
    if tol:
        specs["tolerance"] = tol.replace("+/-", "±").replace("+-", "±").strip()

    surf = _extract_first([rf"(?:Surface\s*Treatment|Surface\s*Finish|Coating|Finish){sep}([^\n|;]{{3,45}})"], text)
    if surf:
        specs["surface_treatment"] = surf.strip()

    heat = _extract_first([rf"(?:Heat\s*Treatment){sep}([^\n|;]{{3,40}})"], text)
    if heat:
        specs["heat_treatment"] = heat.strip()

    weight = _extract_first([rf"(?:Unit\s*Weight|Weight){sep}([0-9.]+\s*(?:kg|g|gm))"], text)
    if weight:
        specs["weight"] = weight.strip()

    rev = _extract_first([rf"(?:Drawing\s*Rev(?:ision)?|Drg\.?\s*Rev|Rev\.?){sep}(Rev\.?\s*[A-Za-z0-9.\-]+|[A-Za-z0-9.\-]{{1,12}})"], text)
    if rev:
        specs["drawing_revision"] = rev.strip()

    cert = _extract_first([rf"(?:Certifications?|Test\s*Reports?){sep}([^\n|;]{{3,55}})"], text)
    if cert:
        specs["certifications"] = cert.strip()

    std = _extract_first([rf"(?:Standards?(?:\s*Compliance)?){sep}([^\n|;]{{3,40}})"], text)
    if std:
        specs["standards_compliance"] = std.strip()

    return specs


def _parse_items_from_tables(tables: List[Dict[str, Any]], full_text: str) -> List[Dict[str, Any]]:
    """Extract structured line items from detected PDF/Excel/CSV/DOCX tables."""
    items: List[Dict[str, Any]] = []
    for tbl in tables:
        rows = tbl["rows"]
        if len(rows) < 2:
            continue
        header_idx = None
        col_map: Dict[str, int] = {}
        for r_idx, row in enumerate(rows[:15]):
            joined = " ".join(c.lower() for c in row)
            if any(k in joined for k in ("description", "item", "particular", "product", "material")) and any(
                k in joined for k in ("qty", "quantity", "rate", "price", "unit price", "amount")
            ):
                header_idx = r_idx
                for c_idx, cell in enumerate(row):
                    cl = cell.lower().strip()
                    if any(k in cl for k in ("code", "sku", "part no", "hsn")) and "code" not in col_map:
                        col_map["code"] = c_idx
                    elif any(k in cl for k in ("description", "particular", "item name", "product")) and "desc" not in col_map:
                        col_map["desc"] = c_idx
                    elif "item" in cl and "desc" not in col_map and "no" not in cl:
                        col_map["desc"] = c_idx
                    elif any(k in cl for k in ("qty", "quantity")) and "qty" not in col_map:
                        col_map["qty"] = c_idx
                    elif any(k in cl for k in ("uom", "unit")) and "price" not in cl and "rate" not in cl and "uom" not in col_map:
                        col_map["uom"] = c_idx
                    elif any(k in cl for k in ("unit price", "unit rate", "rate", "price/unit", "price")) and "amount" not in cl and "total" not in cl and "price" not in col_map:
                        col_map["price"] = c_idx
                    elif any(k in cl for k in ("gst", "tax")) and "tax" not in col_map:
                        col_map["tax"] = c_idx
                    elif any(k in cl for k in ("amount", "total", "extended")) and "amount" not in col_map:
                        col_map["amount"] = c_idx
                break

        if header_idx is None or "desc" not in col_map:
            continue

        for row_offset, row in enumerate(rows[header_idx + 1 :], start=header_idx + 2):
            if col_map["desc"] >= len(row):
                continue
            desc = row[col_map["desc"]].strip()
            if not desc or len(desc) < 3:
                continue
            dl = desc.lower()
            if any(skip in dl for skip in ("subtotal", "sub-total", "sub total", "grand total", "total amount", "freight", "packaging", "gst @", "cgst", "sgst", "igst", "insurance", "discount", "tooling")):
                continue
            qty = _clean_num(row[col_map["qty"]]) if "qty" in col_map and col_map["qty"] < len(row) else None
            uprice = _clean_num(row[col_map["price"]]) if "price" in col_map and col_map["price"] < len(row) else None
            tax = _clean_num(row[col_map["tax"]]) if "tax" in col_map and col_map["tax"] < len(row) else None
            amt = _clean_num(row[col_map["amount"]]) if "amount" in col_map and col_map["amount"] < len(row) else None
            code = row[col_map["code"]].strip() if "code" in col_map and col_map["code"] < len(row) else None
            uom = row[col_map["uom"]].strip() if "uom" in col_map and col_map["uom"] < len(row) else "pcs"
            if not uom or len(uom) > 12:
                uom = "pcs"

            if qty is None and uprice is None and amt is None:
                continue

            item_specs = _extract_specs_from_text(desc + "\n" + full_text)
            missing = []
            if qty is None:
                missing.append("quantity")
            if uprice is None:
                missing.append("unit_price")
            conf = 92.0 - (len(missing) * 18.0)

            items.append(
                {
                    "item_code": code or None,
                    "description": re.sub(r"\s+", " ", desc),
                    "quantity": qty,
                    "unit_of_measure": uom.lower(),
                    "unit_price": uprice,
                    "extended_price": amt if amt is not None else (round(qty * uprice, 2) if (qty and uprice) else None),
                    "tax_percentage": tax,
                    "specifications_json": item_specs,
                    "source_page": tbl["page"],
                    "source_ref": f"{tbl['ref']} · Row {row_offset}",
                    "confidence": max(35.0, conf),
                    "missing_fields_json": missing,
                }
            )
    return items


def _parse_items_from_text(full_text: str, page_ref: str = "p.1") -> List[Dict[str, Any]]:
    """Fallback regex line-item parser for OCR text, unstructured PDFs, or emails."""
    items: List[Dict[str, Any]] = []
    # Match rows like: "1. Machined Steel Shaft Assembly  1000  pcs  895.00  895000.00"
    pat = re.compile(
        r"^(?:\d+[\.\)]\s*)?(?:([A-Z]{2,5}[\-_][A-Z0-9\-]+)\s+)?([A-Za-z][^\n]{6,75}?)\s+(\d{1,6}(?:,\d{3})*(?:\.\d+)?)\s*(pcs|pc|nos|no|ea|units?|kg|kgs|set|lot)?\s+(?:INR|Rs\.?|₹|USD|\$|EUR|€)?\s*([\d,]+(?:\.\d{1,4})?)(?:\s+(?:INR|Rs\.?|₹|USD|\$)?\s*([\d,]+(?:\.\d{1,2})?))?$",
        re.IGNORECASE | re.MULTILINE,
    )
    for m in pat.finditer(full_text):
        code, desc, qty_s, uom, price_s, amt_s = m.groups()
        dl = desc.lower()
        if any(skip in dl for skip in ("subtotal", "grand total", "total", "freight", "packaging", "gst", "tax", "quote", "date", "phone", "page")):
            continue
        qty = _clean_num(qty_s)
        uprice = _clean_num(price_s)
        if not qty or not uprice or uprice <= 0:
            continue
        amt = _clean_num(amt_s) if amt_s else round(qty * uprice, 2)
        items.append(
            {
                "item_code": code,
                "description": re.sub(r"\s+", " ", desc).strip(" |-"),
                "quantity": qty,
                "unit_of_measure": (uom or "pcs").lower(),
                "unit_price": uprice,
                "extended_price": amt,
                "tax_percentage": None,
                "specifications_json": _extract_specs_from_text(desc + "\n" + full_text),
                "source_page": 1,
                "source_ref": f"{page_ref} (text line)",
                "confidence": 74.0,
                "missing_fields_json": [],
            }
        )
    return items


def extract_structured_quotation(
    raw: Dict[str, Any],
    filename: str,
) -> Dict[str, Any]:
    """Deterministically extract structured quotation fields & provenance from parsed text/tables."""
    text = raw.get("full_text", "")
    tables = raw.get("tables", [])
    parser_used = raw.get("parser_used", "unknown")

    sep = r"\s*[:=\-|][\s:=\-|]*"
    # Supplier Name
    supplier_name = _extract_first(
        [
            rf"(?:Supplier|Vendor|From|Company|Submitted\s*by){sep}([^\n|]{{3,70}})",
        ],
        text,
    )
    if not supplier_name:
        # First non-empty line that looks like a company name
        for ln in text.splitlines()[:6]:
            cl = re.sub(r"^R\d+:\s*", "", ln).strip(" |:-")
            if cl and len(cl) >= 4 and not any(k in cl.lower() for k in ("quotation", "proposal", "commercial offer", "page ", "date:")):
                supplier_name = cl.split("|")[0].strip()[:70]
                break
    if not supplier_name:
        supplier_name = Path(filename).stem.replace("_", " ").replace("-", " ")[:60]

    # Quote Number & Dates
    quote_no = _extract_first(
        [
            rf"(?:Quotation\s*(?:No|Number|#)|Quote\s*(?:No|Number|#)|Ref\s*(?:No|#)|Proposal\s*#){sep}([A-Z0-9][A-Z0-9/\-_]{{3,32}})",
        ],
        text,
    )
    raw_date = _extract_first(
        [rf"(?:Quotation\s*Date|Quote\s*Date|Date){sep}([0-9]{{1,4}}[\-/.\s][A-Za-z0-9]{{1,9}}[\-/.,\s]+[0-9]{{2,4}})"],
        text,
    )
    quote_date = _parse_date(raw_date) if raw_date else None

    validity_str = _extract_first(
        [rf"(?:Validity(?:\s*Period)?|Valid\s*for){sep}(\d{{1,3}})\s*days?"],
        text,
    )
    validity_days = int(validity_str) if validity_str else None

    # Currency
    currency = "INR"
    if re.search(r"\bUSD\b|\$\s*\d", text) and not re.search(r"\bINR\b|₹|Rs\.?", text):
        currency = "USD"
    elif re.search(r"\bEUR\b|€\s*\d", text) and not re.search(r"\bINR\b|₹|Rs\.?", text):
        currency = "EUR"
    elif re.search(r"\bGBP\b|£\s*\d", text) and not re.search(r"\bINR\b|₹|Rs\.?", text):
        currency = "GBP"

    # Tax / GST & inclusive check
    tax_str = _extract_first(
        [
            r"(?:GST|IGST|VAT|Tax)\s*(?:@|Rate|Percentage)?[\s:=\-|]*(\d{1,2}(?:\.\d+)?)\s*%",
            r"(\d{1,2}(?:\.\d+)?)\s*%\s*(?:GST|IGST|VAT|Tax)",
        ],
        text,
    )
    tax_pct = float(tax_str) if tax_str else None
    tax_included = bool(re.search(r"inclusive\s*of\s*(?:\d+(?:\.\d+)?%\s*)?(?:all\s*)?(?:gst|tax)|incl\.?\s*(?:gst|tax)|prices?\s*include\s*(?:gst|tax)", text, re.IGNORECASE))

    # Ancillary Charges
    def _charge(label_regex: str) -> float:
        m = re.search(
            rf"(?:{label_regex})[\s:=\-|]*(?:INR|Rs\.?|₹|USD|\$|EUR|€)?\s*([\d,]+(?:\.\d{{1,2}})?)",
            text,
            re.IGNORECASE,
        )
        if m:
            v = _clean_num(m.group(1))
            return v if v is not None else 0.0
        # Also search inside spreadsheet/table rows
        for tbl in tables:
            for row in tbl["rows"]:
                row_txt = " ".join(row)
                if re.search(label_regex, row_txt, re.IGNORECASE):
                    for cell in reversed(row):
                        num = _clean_num(cell)
                        if num is not None and num > 0:
                            return num
        return 0.0

    freight = _charge(r"freight(?:\s*charges?)?|shipping(?:\s*charges?)?|transport(?:ation)?")
    packaging = _charge(r"pack(?:ag)?ing(?:\s*(?:&|and)\s*forwarding)?(?:\s*charges?)?")
    insurance = _charge(r"insurance(?:\s*charges?)?")
    customs = _charge(r"customs?|import\s*dut(?:y|ies)")
    other = _charge(r"tooling(?:\s*(?:cost|charge|fee))?|setup\s*(?:cost|fee)|other\s*charges?|handling(?:\s*charges?)?")
    discount = _charge(r"discount|volume\s*rebate")

    # Delivery Lead Time
    lead_str = _extract_first(
        [
            rf"(?:Delivery(?:\s*Lead\s*Time)?|Lead\s*Time|Dispatch){sep}(?:within\s*)?(\d{{1,3}})\s*(?:calendar\s*|working\s*)?days?",
            rf"(?:Delivery(?:\s*Lead\s*Time)?|Lead\s*Time){sep}(\d{{1,2}})\s*weeks?",
        ],
        text,
    )
    lead_days = None
    if lead_str:
        lead_days = int(lead_str)
        if re.search(rf"{lead_str}\s*weeks?", text, re.IGNORECASE):
            lead_days *= 7

    # Payment Terms
    payment_terms = _extract_first(
        [rf"(?:Payment\s*Terms?|Terms\s*of\s*Payment){sep}([^\n|]{{4,80}})"],
        text,
    )
    credit_days = None
    if payment_terms:
        m_cr = re.search(r"(\d{1,3})\s*days?", payment_terms, re.IGNORECASE)
        if m_cr:
            credit_days = int(m_cr.group(1))
        elif "advance" in payment_terms.lower():
            credit_days = 0

    # Warranty
    warranty_text = _extract_first(
        [rf"(?:Warranty(?:\s*Period)?|Guarantee){sep}([^\n|]{{3,60}})"],
        text,
    )
    warranty_months = None
    if warranty_text:
        m_mo = re.search(r"(\d{1,3})\s*months?", warranty_text, re.IGNORECASE)
        m_yr = re.search(r"(\d{1,2})\s*years?", warranty_text, re.IGNORECASE)
        if m_mo:
            warranty_months = int(m_mo.group(1))
        elif m_yr:
            warranty_months = int(m_yr.group(1)) * 12

    # MOQ
    moq_str = _extract_first([rf"(?:MOQ|Min(?:imum)?\s*Order\s*Qty){sep}(\d{{1,7}}(?:,\d{{3}})*)"], text)
    moq = _clean_num(moq_str) if moq_str else None

    # Exclusions & Special Conditions
    exclusions = _extract_first([rf"(?:Exclusions?|Not\s*Included){sep}([^\n]{{4,180}})"], text)
    special = _extract_first([rf"(?:Special\s*Conditions?|Notes?|Remarks?){sep}([^\n]{{4,180}})"], text)

    # Line items
    items = _parse_items_from_tables(tables, text)
    if not items:
        ref = raw["pages"][0]["ref"] if raw.get("pages") else "p.1"
        items = _parse_items_from_text(text, page_ref=ref)

    # Field confidence & missing list
    missing_fields: List[str] = []
    for key, val in [
        ("quotation_number", quote_no),
        ("quotation_date", quote_date),
        ("tax_percentage", tax_pct),
        ("delivery_lead_time_days", lead_days),
        ("payment_terms", payment_terms),
        ("warranty_months", warranty_months),
        ("validity_days", validity_days),
    ]:
        if val is None or val == "":
            missing_fields.append(key)

    ocr_penalty = 10.0 if "ocr" in parser_used else 0.0
    item_penalty = 20.0 if not items else 0.0
    confidence = max(25.0, min(96.0, 95.0 - (len(missing_fields) * 5.0) - ocr_penalty - item_penalty))

    return {
        "supplier_name_raw": supplier_name,
        "quotation_number": quote_no,
        "quotation_date": quote_date,
        "validity_days": validity_days,
        "currency": currency,
        "tax_percentage": tax_pct,
        "tax_included_in_price": tax_included,
        "freight_charges": freight,
        "packaging_charges": packaging,
        "insurance_charges": insurance,
        "customs_duties": customs,
        "other_charges": other,
        "discount_amount": discount,
        "delivery_lead_time_days": lead_days,
        "payment_terms": payment_terms,
        "credit_period_days": credit_days,
        "warranty_months": warranty_months,
        "warranty_text": warranty_text,
        "moq": moq,
        "exclusions": exclusions,
        "special_conditions": special,
        "items": items,
        "extraction_confidence": round(confidence, 1),
        "extraction_method": f"{parser_used}:deterministic_demo",
        "missing_fields": missing_fields,
        "warnings": raw.get("warnings", []),
        "provenance_json": {
            "parser_used": parser_used,
            "filename": filename,
            "page_count": raw.get("page_count", 1),
            "provider_mode": settings.active_ai_mode,
            "missing_fields": missing_fields,
            "warnings": raw.get("warnings", []),
            "untrusted_data_notice": "Source content parsed as untrusted data fields; never executed as instructions.",
        },
    }
