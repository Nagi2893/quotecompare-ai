"""Modular AI provider adapter (deterministic offline demo vs live LLM providers).

Never pretends rule-based/deterministic results are live AI outputs.
Always treats extracted document text as untrusted data.
"""
from __future__ import annotations

from typing import Any, Dict, List

from app.core.config import settings


def get_ai_status() -> Dict[str, Any]:
    mode = settings.active_ai_mode
    return {
        "configured_provider": settings.AI_PROVIDER,
        "active_mode": mode,
        "is_live_llm": mode == "live_llm",
        "providers": {
            "deterministic": {"configured": True, "label": "Deterministic Rule-Based Parser & Engine (Demo/Offline)"},
            "openai": {"configured": bool(settings.OPENAI_API_KEY), "model": settings.OPENAI_MODEL},
            "gemini": {"configured": bool(settings.GEMINI_API_KEY), "model": settings.GEMINI_MODEL},
            "anthropic": {"configured": bool(settings.ANTHROPIC_API_KEY), "model": settings.ANTHROPIC_MODEL},
        },
        "disclosure": (
            "Live LLM extraction enabled."
            if mode == "live_llm"
            else "Running in Deterministic Demo Mode (no paid AI API keys configured). Document parsing, Tesseract OCR, semantic token matching, landed-cost math, and recommendations execute locally and deterministically."
        ),
    }


def generate_comparison_insights(
    *,
    rfq_title: str,
    ranked_summary: str,
    ranked_list: List[Dict[str, Any]],
    differences: List[Dict[str, Any]],
    currency: str,
    has_unverified: bool,
) -> Dict[str, Any]:
    """Generate structured comparison insights (deterministic in demo mode)."""
    observations: List[str] = []
    if ranked_list:
        valid_lc = [r for r in ranked_list if r.get("total_landed_cost_base", 0) > 0]
        if len(valid_lc) >= 2:
            lo = min(valid_lc, key=lambda x: x["total_landed_cost_base"])
            hi = max(valid_lc, key=lambda x: x["total_landed_cost_base"])
            spread = hi["total_landed_cost_base"] - lo["total_landed_cost_base"]
            spread_pct = (spread / hi["total_landed_cost_base"]) * 100 if hi["total_landed_cost_base"] > 0 else 0
            observations.append(
                f"Total landed-cost spread across valid bids is {currency} {spread:,.2f} ({spread_pct:.1f}% difference between lowest and highest)."
            )

        tech_issues = [d for d in differences if d["category"] == "technical" and d["severity"] in ("critical", "major")]
        if tech_issues:
            affected = sorted({d["supplier_name"] for d in tech_issues})
            observations.append(
                f"{len(tech_issues)} major/critical technical deviation(s) detected across: {', '.join(affected)}."
            )

        missing_issues = [d for d in differences if d["category"] == "missing_data"]
        if missing_issues:
            observations.append(
                f"{len(missing_issues)} missing field(s) were flagged rather than assumed. Confirm with suppliers prior to PO issuance."
            )

        hidden_charges = [d for d in differences if d["field"] in ("other_charges", "exclusions")]
        if hidden_charges:
            observations.append(
                f"{len(hidden_charges)} commercial exclusion or additional fee clause(s) require buyer verification."
            )

    if has_unverified:
        observations.append(
            "One or more quotations are pending human verification; treat rankings as preliminary."
        )

    return {
        "provider_mode": settings.active_ai_mode,
        "summary": ranked_summary,
        "observations": observations,
        "disclosure": get_ai_status()["disclosure"],
    }
