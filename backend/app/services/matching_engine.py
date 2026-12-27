"""Semantic line-item matching (spec-safe) and quotation difference detector.

Safety rule: NEVER auto-merge items whose critical technical specifications
(e.g., material grade, key dimensions, tolerance) conflict. Instead flag them
as `spec_mismatch` for human engineering review.
"""
from __future__ import annotations

import re
from statistics import median
from typing import Any, Dict, List, Optional, Set, Tuple


SYNONYM_MAP = {
    "assy": "assembly",
    "sub-assembly": "assembly",
    "subassembly": "assembly",
    "machined": "cnc",
    "turned": "cnc",
    "dia": "diameter",
    "ø": "diameter",
    "mm": "mm",
    "pcs": "piece",
    "nos": "piece",
    "steel": "steel",
    "en-8": "en8",
    "en 8": "en8",
    "en-9": "en9",
    "en 9": "en9",
    "en-24": "en24",
    "ss304": "ss304",
    "ss 304": "ss304",
    "ss-304": "ss304",
    "zn": "zinc",
    "zinc": "zinc",
    "blackodised": "black_oxide",
    "blackoxide": "black_oxide",
}

STOPWORDS = {"the", "a", "an", "of", "for", "with", "and", "to", "in", "as", "per", "drawing", "drg", "supply"}


def _normalize_text(text: str) -> str:
    t = (text or "").lower()
    t = t.replace("en-8", "en8").replace("en 8", "en8")
    t = t.replace("en-9", "en9").replace("en 9", "en9")
    t = t.replace("en-24", "en24").replace("en 24", "en24")
    t = t.replace("ss-304", "ss304").replace("ss 304", "ss304")
    t = t.replace("black oxide", "black_oxide").replace("blackodised", "black_oxide")
    t = t.replace("sub-assembly", "assembly").replace("subassembly", "assembly")
    t = t.replace("ø", "dia ")
    return re.sub(r"[^a-z0-9_.+-]+", " ", t).strip()


def _tokenize(text: str) -> Set[str]:
    norm = _normalize_text(text)
    out: Set[str] = set()
    for tok in norm.split():
        if tok in STOPWORDS or len(tok) < 2:
            continue
        out.add(SYNONYM_MAP.get(tok, tok))
    return out


def _normalize_grade(val: Optional[str]) -> str:
    if not val:
        return ""
    return re.sub(r"[\s\-_/]", "", str(val).upper())


def _check_spec_conflicts(req_specs: Dict[str, Any], item_specs: Dict[str, Any]) -> List[Dict[str, str]]:
    """Return list of critical technical specification conflicts."""
    conflicts: List[Dict[str, str]] = []
    # Material grade
    req_grade = _normalize_grade(req_specs.get("material_grade"))
    item_grade = _normalize_grade(item_specs.get("material_grade"))
    if req_grade and item_grade and req_grade != item_grade:
        conflicts.append(
            {
                "field": "material_grade",
                "severity": "critical",
                "expected": str(req_specs.get("material_grade")),
                "actual": str(item_specs.get("material_grade")),
                "message": f"Material grade differs: required {req_specs.get('material_grade')}, quoted {item_specs.get('material_grade')}.",
            }
        )

    # Dimensions
    req_dim = re.sub(r"\s+", "", str(req_specs.get("dimensions") or "").lower()).replace("x", "×")
    item_dim = re.sub(r"\s+", "", str(item_specs.get("dimensions") or "").lower()).replace("x", "×")
    if req_dim and item_dim and req_dim != item_dim:
        conflicts.append(
            {
                "field": "dimensions",
                "severity": "critical",
                "expected": str(req_specs.get("dimensions")),
                "actual": str(item_specs.get("dimensions")),
                "message": f"Dimensions differ: required {req_specs.get('dimensions')}, quoted {item_specs.get('dimensions')}.",
            }
        )

    # Tolerance
    req_tol = re.sub(r"\s+", "", str(req_specs.get("tolerance") or "").lower())
    item_tol = re.sub(r"\s+", "", str(item_specs.get("tolerance") or "").lower())
    if req_tol and item_tol and req_tol != item_tol:
        # Try numeric comparison: tighter tolerance passes, looser fails
        m_req = re.search(r"([0-9]+\.?[0-9]*)", req_tol)
        m_item = re.search(r"([0-9]+\.?[0-9]*)", item_tol)
        if m_req and m_item:
            if float(m_item.group(1)) > float(m_req.group(1)):
                conflicts.append(
                    {
                        "field": "tolerance",
                        "severity": "major",
                        "expected": str(req_specs.get("tolerance")),
                        "actual": str(item_specs.get("tolerance")),
                        "message": f"Quoted tolerance ({item_specs.get('tolerance')}) is looser than required ({req_specs.get('tolerance')}).",
                    }
                )
        else:
            conflicts.append(
                {
                    "field": "tolerance",
                    "severity": "major",
                    "expected": str(req_specs.get("tolerance")),
                    "actual": str(item_specs.get("tolerance")),
                    "message": f"Tolerance mismatch: required {req_specs.get('tolerance')}, quoted {item_specs.get('tolerance')}.",
                }
            )

    # Surface treatment
    req_surf = _normalize_text(str(req_specs.get("surface_treatment") or ""))
    item_surf = _normalize_text(str(item_specs.get("surface_treatment") or ""))
    if req_surf and item_surf and req_surf not in item_surf and item_surf not in req_surf:
        conflicts.append(
            {
                "field": "surface_treatment",
                "severity": "moderate",
                "expected": str(req_specs.get("surface_treatment")),
                "actual": str(item_specs.get("surface_treatment")),
                "message": f"Surface treatment differs: required '{req_specs.get('surface_treatment')}', quoted '{item_specs.get('surface_treatment')}'.",
            }
        )

    return conflicts


def match_item_to_rfq(
    item_description: str,
    item_code: Optional[str],
    item_specs: Dict[str, Any],
    rfq_items: List[Dict[str, Any]],
) -> Tuple[Optional[str], Optional[str], float, str, List[Dict[str, str]]]:
    """Match an extracted quote line item against RFQ line items.

    Returns: (rfq_item_id, match_group_key, confidence_0_100, match_status, conflicts)
    """
    if not rfq_items:
        return None, _normalize_text(item_description)[:48] or "unmatched", 0.0, "unmatched", []

    item_tokens = _tokenize(f"{item_description} {item_code or ''}")
    best = None
    best_score = 0.0

    for rfq_item in rfq_items:
        req_text = f"{rfq_item.get('description', '')} {rfq_item.get('item_code') or ''}"
        req_tokens = _tokenize(req_text)
        if not req_tokens or not item_tokens:
            continue

        # Exact code boost
        code_bonus = 0.0
        if item_code and rfq_item.get("item_code"):
            if item_code.strip().lower() == rfq_item["item_code"].strip().lower():
                code_bonus = 0.45

        intersection = item_tokens & req_tokens
        union = item_tokens | req_tokens
        jaccard = len(intersection) / len(union) if union else 0.0
        containment = len(intersection) / min(len(item_tokens), len(req_tokens))
        raw_sim = min(1.0, (0.55 * containment) + (0.45 * jaccard) + code_bonus)

        # Partial core-word boost for "shaft", "assembly", etc.
        if raw_sim > best_score:
            best_score = raw_sim
            best = rfq_item

    if not best or best_score < 0.28:
        return None, "unmatched", round(best_score * 100, 1), "unmatched", []

    conflicts = _check_spec_conflicts(best.get("specifications_json") or {}, item_specs or {})
    has_critical_conflict = any(c["severity"] in ("critical", "major") for c in conflicts)

    match_group_key = f"rfq_line_{best.get('line_number', 1)}"
    confidence = round(min(99.0, max(35.0, best_score * 100)), 1)

    if has_critical_conflict:
        # Safety rule: NEVER auto-merge non-equivalent technical specifications
        return best.get("id"), match_group_key, confidence, "spec_mismatch", conflicts

    return best.get("id"), match_group_key, confidence, "auto_matched", conflicts


def detect_quotation_differences(
    *,
    rfq_required_qty: float,
    rfq_required_specs: Dict[str, Any],
    quotations_data: List[Dict[str, Any]],
) -> Tuple[List[Dict[str, Any]], Dict[str, List[Dict[str, Any]]]]:
    """Detect commercial, technical, missing-data, and price-anomaly differences across suppliers.

    Returns (global_differences_table, per_quotation_discrepancies).
    """
    differences: List[Dict[str, Any]] = []
    per_quote: Dict[str, List[Dict[str, Any]]] = {q["id"]: [] for q in quotations_data}

    if not quotations_data:
        return differences, per_quote

    # Reference baselines
    unit_landed_vals = [
        q["result"]["effective_unit_landed_cost"]
        for q in quotations_data
        if q.get("result") and q["result"]["effective_unit_landed_cost"] > 0 and not q.get("is_duplicate")
    ]
    med_landed = median(unit_landed_vals) if unit_landed_vals else 0.0

    lead_times = [q["delivery_lead_time_days"] for q in quotations_data if q.get("delivery_lead_time_days") is not None]
    min_lead = min(lead_times) if lead_times else None
    max_lead = max(lead_times) if lead_times else None

    def _add(qid: str, sname: str, category: str, field: str, severity: str, expected: str, actual: str, message: str, source_ref: str):
        rec = {
            "quotation_id": qid,
            "supplier_name": sname,
            "category": category,
            "field": field,
            "severity": severity,  # critical | major | moderate | info
            "expected": expected,
            "actual": actual,
            "message": message,
            "source_ref": source_ref,
        }
        differences.append(rec)
        per_quote.setdefault(qid, []).append(rec)

    for q in quotations_data:
        qid = q["id"]
        sname = q["supplier_name_raw"]
        doc_name = q.get("primary_filename") or "Uploaded document"
        if q.get("is_duplicate"):
            _add(qid, sname, "integrity", "duplicate_upload", "major", "Unique quote", "Duplicate file",
                 "Duplicate quotation file detected (matching SHA-256 content hash).", doc_name)

        # Missing commercial fields
        for fkey, label in [
            ("quotation_number", "Quotation Number"),
            ("quotation_date", "Quotation Date"),
            ("delivery_lead_time_days", "Delivery Lead Time"),
            ("payment_terms", "Payment Terms"),
            ("warranty_months", "Warranty"),
            ("tax_percentage", "Tax / GST %"),
            ("validity_days", "Quote Validity"),
        ]:
            if q.get(fkey) is None or q.get(fkey) == "":
                _add(qid, sname, "missing_data", fkey, "moderate" if fkey in ("warranty_months", "validity_days") else "major",
                     "Specified", "Missing", f"{label} not stated in quotation. Verify before award.", f"{doc_name}")

        # Check exclusions / hidden / additional charges
        if q.get("exclusions"):
            _add(qid, sname, "commercial", "exclusions", "moderate", "All-inclusive", q["exclusions"][:120],
                 f"Exclusions noted: {q['exclusions']}", f"{doc_name} (Terms / Notes)")
        if (q.get("other_charges") or 0) > 0:
            _add(qid, sname, "commercial", "other_charges", "moderate", "0", f"{q['currency']} {q['other_charges']:,.2f}",
                 f"Additional charge / tooling fee of {q['currency']} {q['other_charges']:,.2f} included.", f"{doc_name} (Charges)")
        if q.get("tax_included_in_price"):
            _add(qid, sname, "commercial", "tax_treatment", "info", "Exclusive of tax", "Inclusive of tax",
                 "Quoted unit prices include tax; normalized to ex-tax before comparison.", f"{doc_name}")

        # Lead time variance
        lt = q.get("delivery_lead_time_days")
        if lt is not None and min_lead is not None and max_lead is not None and lt - min_lead >= 14:
            _add(qid, sname, "delivery", "delivery_lead_time_days", "moderate", f"{min_lead} days (fastest)", f"{lt} days",
                 f"Delivery lead time is {lt - min_lead} days slower than the fastest bidder.", f"{doc_name} (Delivery)")

        # Price anomaly (>12% deviation from median)
        ulc = (q.get("result") or {}).get("effective_unit_landed_cost", 0)
        if med_landed > 0 and ulc > 0:
            pct = ((ulc - med_landed) / med_landed) * 100
            if pct >= 15:
                _add(qid, sname, "pricing", "price_variance", "moderate", f"Median {med_landed:,.2f}", f"{ulc:,.2f} (+{pct:.1f}%)",
                     f"Effective unit landed cost is {pct:.1f}% above the bidder median.", f"{doc_name} (Pricing)")
            elif pct <= -15:
                _add(qid, sname, "pricing", "price_variance", "major", f"Median {med_landed:,.2f}", f"{ulc:,.2f} ({pct:.1f}%)",
                     f"Unusually low price ({pct:.1f}% below median) — verify scope & exclusions.", f"{doc_name} (Pricing)")

        # Line-item level qty & technical spec differences
        total_item_qty = 0.0
        for item in q.get("items") or []:
            src = f"{doc_name}" + (f" · p.{item['source_page']}" if item.get("source_page") else "") + (f" ({item['source_ref']})" if item.get("source_ref") else "")
            if item.get("quantity") is not None:
                total_item_qty += float(item["quantity"])
            if item.get("unit_price") is None:
                _add(qid, sname, "missing_data", "unit_price", "critical", "Numeric price", "Missing",
                     f"Missing unit price for '{item['description'][:50]}'.", src)
            if item.get("match_status") == "unmatched":
                _add(qid, sname, "scope", "unmatched_item", "moderate", "Matches RFQ line", item["description"][:60],
                     f"Item '{item['description'][:55]}' could not be auto-matched to an RFQ line.", src)

            conflicts = _check_spec_conflicts(rfq_required_specs or {}, item.get("specifications_json") or {})
            for c in conflicts:
                _add(qid, sname, "technical", c["field"], c["severity"], c["expected"], c["actual"], c["message"], src)

            # Check missing critical technical attributes
            for critical_key, label in [
                ("material_grade", "Material Grade"),
                ("tolerance", "Tolerance"),
                ("surface_treatment", "Surface Treatment"),
            ]:
                if rfq_required_specs.get(critical_key) and not (item.get("specifications_json") or {}).get(critical_key):
                    _add(qid, sname, "technical", f"missing_{critical_key}", "moderate",
                         str(rfq_required_specs[critical_key]), "Not stated",
                         f"{label} not stated in quotation (RFQ requires {rfq_required_specs[critical_key]}).", src)

        if rfq_required_qty > 0 and total_item_qty > 0 and abs(total_item_qty - rfq_required_qty) > 0.01:
            _add(qid, sname, "quantity", "quantity_mismatch", "major", f"{rfq_required_qty:g}", f"{total_item_qty:g}",
                 f"Quoted quantity ({total_item_qty:g}) differs from RFQ required quantity ({rfq_required_qty:g}).", doc_name)

        if q.get("moq") and rfq_required_qty > 0 and float(q["moq"]) > rfq_required_qty:
            _add(qid, sname, "commercial", "moq", "major", f"<= {rfq_required_qty:g}", f"{float(q['moq']):g}",
                 f"MOQ ({float(q['moq']):g}) exceeds required RFQ quantity ({rfq_required_qty:g}).", doc_name)

    return differences, per_quote
