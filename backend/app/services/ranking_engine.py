"""Deterministic weighted supplier ranking, evaluation, and human-friendly rationale generator."""
from __future__ import annotations

from typing import Any, Dict, List


DEFAULT_WEIGHTS = {
    "landed_cost": 40,
    "technical_compliance": 25,
    "delivery": 15,
    "payment_terms": 10,
    "quality": 10,
}


def normalize_weights(weights: Dict[str, Any] | None) -> Dict[str, float]:
    w = {k: float((weights or {}).get(k, DEFAULT_WEIGHTS[k])) for k in DEFAULT_WEIGHTS}
    total = sum(v for v in w.values() if v >= 0)
    if total <= 0:
        return dict(DEFAULT_WEIGHTS)
    return {k: round((max(0.0, v) / total) * 100.0, 2) for k, v in w.items()}


def _score_payment_terms(credit_days: int | None, payment_terms: str | None) -> float:
    if credit_days is not None:
        if credit_days >= 60:
            return 100.0
        if credit_days >= 45:
            return 88.0
        if credit_days >= 30:
            return 75.0
        if credit_days >= 15:
            return 55.0
        if credit_days > 0:
            return 45.0
        return 30.0
    text = (payment_terms or "").lower()
    if "60" in text:
        return 98.0
    if "45" in text:
        return 86.0
    if "30" in text:
        return 74.0
    if "advance" in text:
        return 30.0
    return 50.0  # missing / unclear


def evaluate_and_rank(
    *,
    quotations_with_results: List[Dict[str, Any]],
    per_quote_discrepancies: Dict[str, List[Dict[str, Any]]],
    weights: Dict[str, Any] | None,
    has_unverified_critical: bool,
) -> Dict[str, Any]:
    """Compute transparent deterministic scores, rankings, pros/cons/risks, and summary."""
    w = normalize_weights(weights)
    active = [q for q in quotations_with_results if not q.get("is_duplicate")]
    if not active:
        return {"weights": w, "ranked": [], "summary": "No valid non-duplicate quotations available to rank."}

    landed_costs = [
        q["result"]["total_landed_cost_base"]
        for q in active
        if q.get("result") and q["result"]["total_landed_cost_base"] > 0 and not q["result"].get("has_missing_price")
    ]
    min_landed = min(landed_costs) if landed_costs else 0.0

    unit_material_vals = [
        q["result"]["effective_unit_material_ex_tax"]
        for q in active
        if q.get("result") and q["result"]["effective_unit_material_ex_tax"] > 0
    ]
    min_unit_mat = min(unit_material_vals) if unit_material_vals else 0.0

    lead_times = [q["delivery_lead_time_days"] for q in active if q.get("delivery_lead_time_days") is not None]
    min_lead = min(lead_times) if lead_times else 0

    ranked = []
    for q in active:
        qid = q["id"]
        res = q.get("result") or {}
        discs = per_quote_discrepancies.get(qid, [])
        tech_discs = [d for d in discs if d["category"] == "technical"]
        missing_discs = [d for d in discs if d["category"] == "missing_data"]

        # Cost score: 100 for lowest landed cost, linear/proportional ratio otherwise
        lc = res.get("total_landed_cost_base", 0.0)
        if lc > 0 and min_landed > 0 and not res.get("has_missing_price"):
            cost_score = min(100.0, round((min_landed / lc) * 100.0, 2))
        else:
            cost_score = 0.0

        # Technical compliance score
        tech_score = 100.0
        for d in tech_discs:
            if d["severity"] == "critical":
                tech_score -= 35.0
            elif d["severity"] == "major":
                tech_score -= 20.0
            elif d["severity"] == "moderate":
                tech_score -= 10.0
        tech_score = max(10.0, round(tech_score, 2))

        if any(d["severity"] == "critical" for d in tech_discs):
            compliance_status = "major_deviation"
        elif any(d["severity"] in ("major", "moderate") for d in tech_discs if not d["field"].startswith("missing_")):
            compliance_status = "minor_deviation"
        elif any(d["field"].startswith("missing_") for d in tech_discs):
            compliance_status = "missing_data"
        else:
            compliance_status = "compliant"

        # Delivery score
        lt = q.get("delivery_lead_time_days")
        if lt is not None and min_lead > 0 and lt > 0:
            delivery_score = min(100.0, round((min_lead / lt) * 100.0, 2))
        elif lt is not None and lt == 0:
            delivery_score = 100.0
        else:
            delivery_score = 40.0

        # Payment terms score
        payment_score = _score_payment_terms(q.get("credit_period_days"), q.get("payment_terms"))

        # Supplier historical quality rating (0-100; default 75 if unrated new supplier)
        quality_score = float(q.get("supplier_quality_rating") if q.get("supplier_quality_rating") is not None else 75.0)

        total_score = round(
            (cost_score * w["landed_cost"] / 100.0)
            + (tech_score * w["technical_compliance"] / 100.0)
            + (delivery_score * w["delivery"] / 100.0)
            + (payment_score * w["payment_terms"] / 100.0)
            + (quality_score * w["quality"] / 100.0),
            2,
        )

        # Pros, Cons, Risks
        pros: List[str] = []
        cons: List[str] = []
        risks: List[str] = []
        highlights: List[str] = []

        if lc > 0 and min_landed > 0 and abs(lc - min_landed) < 0.01:
            pros.append("Lowest total landed cost among evaluated quotations.")
            highlights.append("lowest_landed_cost")
        umat = res.get("effective_unit_material_ex_tax", 0.0)
        if umat > 0 and min_unit_mat > 0 and abs(umat - min_unit_mat) < 0.01:
            highlights.append("lowest_unit_price")
            if "lowest_landed_cost" not in highlights:
                pros.append("Lowest quoted unit material price (before freight/ancillary charges).")
        if lt is not None and min_lead and lt == min_lead:
            pros.append(f"Fastest delivery lead time ({lt} days).")
            highlights.append("fastest_delivery")
        if payment_score >= 85:
            pros.append(f"Favourable payment terms ({q.get('payment_terms')}).")
            highlights.append("best_payment_terms")
        if compliance_status == "compliant":
            pros.append("Fully compliant with specified technical requirements.")
        if quality_score >= 88:
            pros.append(f"Strong supplier quality rating ({quality_score:.0f}/100).")

        if lc > min_landed and min_landed > 0:
            diff_pct = ((lc - min_landed) / min_landed) * 100
            if diff_pct >= 5:
                cons.append(f"Landed cost is {diff_pct:.1f}% higher than lowest bidder.")
        if lt is not None and min_lead and lt - min_lead >= 10:
            cons.append(f"Delivery is {lt - min_lead} days slower than fastest option.")
        if payment_score <= 45:
            cons.append(f"Less favourable payment terms ({q.get('payment_terms') or 'not specified'}).")
        if (q.get("other_charges") or 0) > 0:
            cons.append(f"Includes additional charges/tooling fees ({q.get('currency')} {q.get('other_charges'):,.2f}).")

        for d in tech_discs:
            if d["severity"] in ("critical", "major"):
                risks.append(d["message"])
        for d in missing_discs:
            risks.append(d["message"])
        if q.get("exclusions"):
            risks.append(f"Commercial exclusions: {q['exclusions']}")
        if q.get("verification_status") != "verified":
            risks.append("Extracted data has not yet been fully verified by a purchasing engineer.")

        if compliance_status in ("major_deviation", "minor_deviation"):
            highlights.append("technical_deviation")
        if missing_discs:
            highlights.append("missing_info")

        explanation_parts = [f"Overall weighted score {total_score:.1f}/100 (Cost {cost_score:.0f}, Tech {tech_score:.0f}, Delivery {delivery_score:.0f}, Payment {payment_score:.0f}, Quality {quality_score:.0f})."]
        if compliance_status == "major_deviation":
            explanation_parts.append("Has unresolved major technical deviation(s); do not award without engineering sign-off.")
        elif compliance_status == "minor_deviation":
            explanation_parts.append("Minor technical deviation flagged for review.")
        elif "lowest_landed_cost" in highlights:
            explanation_parts.append("Best commercial landed-cost option.")

        ranked.append(
            {
                "quotation_id": qid,
                "supplier_name": q["supplier_name_raw"],
                "total_score": total_score,
                "cost_score": cost_score,
                "technical_score": tech_score,
                "delivery_score": delivery_score,
                "payment_score": payment_score,
                "quality_score": quality_score,
                "compliance_status": compliance_status,
                "deviations": tech_discs,
                "advantages": pros,
                "disadvantages": cons,
                "risks": risks,
                "highlights": highlights,
                "explanation": " ".join(explanation_parts),
                "total_landed_cost_base": lc,
                "effective_unit_landed_cost": res.get("effective_unit_landed_cost", 0.0),
                "delivery_lead_time_days": lt,
            }
        )

    ranked.sort(key=lambda r: (-r["total_score"], r["total_landed_cost_base"] or 9e18))
    for idx, r in enumerate(ranked, start=1):
        r["rank_position"] = idx

    # Compose deterministic human-readable executive summary
    top = ranked[0]
    lowest_lc = min((r for r in ranked if r["total_landed_cost_base"] > 0), key=lambda x: x["total_landed_cost_base"], default=None)
    fastest = min((r for r in ranked if r["delivery_lead_time_days"] is not None), key=lambda x: x["delivery_lead_time_days"], default=None)
    deviated = [r["supplier_name"] for r in ranked if r["compliance_status"] == "major_deviation"]

    lines = [
        f"Top-ranked option under current weights is {top['supplier_name']} (score {top['total_score']:.1f}/100)."
    ]
    if lowest_lc and lowest_lc["quotation_id"] != top["quotation_id"]:
        lines.append(
            f"{lowest_lc['supplier_name']} offers the lowest total landed cost ({lowest_lc['total_landed_cost_base']:,.2f})."
        )
    elif lowest_lc:
        lines.append(f"{lowest_lc['supplier_name']} also delivers the lowest total landed cost ({lowest_lc['total_landed_cost_base']:,.2f}).")

    if fastest:
        lines.append(f"{fastest['supplier_name']} provides the fastest delivery ({fastest['delivery_lead_time_days']} days).")
    if deviated:
        lines.append(f"Unresolved major technical deviation(s) detected for: {', '.join(deviated)}.")
    if has_unverified_critical:
        lines.append("Note: One or more quotations contain unverified extracted fields — verify critical data before issuing a PO.")
    lines.append("Final supplier selection remains with the authorised human approver.")

    return {
        "weights": w,
        "ranked": ranked,
        "recommended_quotation_id": top["quotation_id"],
        "summary": " ".join(lines),
    }
