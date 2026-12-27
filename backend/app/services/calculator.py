"""Deterministic landed-cost, tax, currency, and UoM calculation engine.

Uses pure Python Decimal arithmetic. AI never computes numbers here.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple


# Default reference exchange rates relative to INR (for demo/offline traceability).
# Users may override rate, date, and source per quotation.
DEFAULT_FX_TO_INR: Dict[str, Decimal] = {
    "INR": Decimal("1.0"),
    "USD": Decimal("84.50"),
    "EUR": Decimal("91.80"),
    "GBP": Decimal("107.20"),
    "JPY": Decimal("0.56"),
    "CNY": Decimal("11.75"),
    "AED": Decimal("23.01"),
    "SGD": Decimal("63.40"),
}

# UoM conversion table normalized to base unit within same dimension family
UOM_GROUPS: Dict[str, Tuple[str, Decimal]] = {
    # Count
    "pcs": ("count", Decimal("1")),
    "pc": ("count", Decimal("1")),
    "nos": ("count", Decimal("1")),
    "no": ("count", Decimal("1")),
    "ea": ("count", Decimal("1")),
    "each": ("count", Decimal("1")),
    "unit": ("count", Decimal("1")),
    "units": ("count", Decimal("1")),
    "dozen": ("count", Decimal("12")),
    "box_10": ("count", Decimal("10")),
    "box_100": ("count", Decimal("100")),
    "hundred": ("count", Decimal("100")),
    "k": ("count", Decimal("1000")),
    # Weight (base: kg)
    "kg": ("mass", Decimal("1")),
    "kgs": ("mass", Decimal("1")),
    "g": ("mass", Decimal("0.001")),
    "gm": ("mass", Decimal("0.001")),
    "gram": ("mass", Decimal("0.001")),
    "mt": ("mass", Decimal("1000")),
    "ton": ("mass", Decimal("1000")),
    "tonne": ("mass", Decimal("1000")),
    "lb": ("mass", Decimal("0.45359237")),
    "lbs": ("mass", Decimal("0.45359237")),
    # Length (base: m)
    "m": ("length", Decimal("1")),
    "meter": ("length", Decimal("1")),
    "cm": ("length", Decimal("0.01")),
    "mm": ("length", Decimal("0.001")),
    "ft": ("length", Decimal("0.3048")),
    "in": ("length", Decimal("0.0254")),
    "inch": ("length", Decimal("0.0254")),
    # Volume (base: l)
    "l": ("volume", Decimal("1")),
    "ltr": ("volume", Decimal("1")),
    "liter": ("volume", Decimal("1")),
    "ml": ("volume", Decimal("0.001")),
    # Packages / Services
    "set": ("set", Decimal("1")),
    "lot": ("lot", Decimal("1")),
    "job": ("lot", Decimal("1")),
    "hr": ("time", Decimal("1")),
    "hour": ("time", Decimal("1")),
    "day": ("time", Decimal("8")),
}


def d(value: Any, default: str = "0") -> Decimal:
    if value is None or value == "":
        return Decimal(default)
    try:
        return Decimal(str(value))
    except Exception:
        return Decimal(default)


def money(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def price4(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def get_fx_rate(from_currency: str, to_currency: str, manual_rate: Optional[float] = None) -> Tuple[Decimal, str]:
    fc = (from_currency or "INR").upper().strip()
    tc = (to_currency or "INR").upper().strip()
    if fc == tc:
        return Decimal("1.0"), "identity"
    if manual_rate is not None and manual_rate > 0:
        return d(manual_rate), "manual_or_stored_rate"
    if fc in DEFAULT_FX_TO_INR and tc in DEFAULT_FX_TO_INR:
        rate = DEFAULT_FX_TO_INR[fc] / DEFAULT_FX_TO_INR[tc]
        return rate.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP), "reference_fx_table_offline"
    return Decimal("1.0"), "fallback_unverified_1_to_1"


def get_uom_conversion(from_uom: str, to_uom: str) -> Tuple[Decimal, bool]:
    """Returns (factor_to_multiply_from_qty_to_get_to_qty, is_compatible)."""
    fu = (from_uom or "pcs").lower().strip()
    tu = (to_uom or "pcs").lower().strip()
    if fu == tu:
        return Decimal("1"), True
    fg = UOM_GROUPS.get(fu)
    tg = UOM_GROUPS.get(tu)
    if fg and tg and fg[0] == tg[0]:
        factor = fg[1] / tg[1]
        return factor.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP), True
    return Decimal("1"), False


def calculate_quotation_landed_cost(
    *,
    items: List[Dict[str, Any]],
    currency: str,
    base_currency: str,
    exchange_rate_to_base: Optional[float],
    exchange_rate_date: Optional[date],
    exchange_rate_source: Optional[str],
    quotation_tax_rate: Optional[float],
    default_tax_rate: float,
    tax_included_in_price: bool,
    tax_recoverable: bool,
    freight_charges: float = 0.0,
    packaging_charges: float = 0.0,
    insurance_charges: float = 0.0,
    customs_duties: float = 0.0,
    other_charges: float = 0.0,
    discount_amount: float = 0.0,
    required_quantity: Optional[float] = None,
    target_uom: str = "pcs",
) -> Dict[str, Any]:
    """Calculate exact landed cost without double-counting taxes.

    Formulas:
      - If unit_price is tax-inclusive:
            ex_tax_line = line_total / (1 + tax_rate/100)
            tax_line = line_total - ex_tax_line
      - If unit_price is tax-exclusive:
            ex_tax_line = line_total
            tax_line = (ex_tax_line + freight + packaging + insurance + other - discount) * (tax_rate/100)
      - Landed Cost:
            Material (ex-tax)
            + Freight + Packaging + Insurance + Customs/Duties + Other Charges
            - Discounts
            + Non-Recoverable Tax (0 if recoverable ITC applies; full tax if non-recoverable)
    """
    fx, inferred_source = get_fx_rate(currency, base_currency, exchange_rate_to_base)
    fx_source = exchange_rate_source if (exchange_rate_to_base and exchange_rate_source) else inferred_source
    fx_date = exchange_rate_date.isoformat() if exchange_rate_date else date.today().isoformat()

    q_tax_pct = d(quotation_tax_rate) if quotation_tax_rate is not None else d(default_tax_rate)
    assumptions: List[str] = []
    if quotation_tax_rate is None:
        assumptions.append(f"Tax rate not stated on quote; defaulted to comparison rule ({q_tax_pct}%).")

    ex_tax_material = Decimal("0")
    gross_quoted_material = Decimal("0")
    item_tax_total = Decimal("0")
    total_qty_normalized = Decimal("0")
    line_breakdowns: List[Dict[str, Any]] = []
    has_missing_price = False

    for item in items:
        qty = d(item.get("quantity"), "0")
        unit_price = d(item.get("unit_price"), "0") if item.get("unit_price") is not None else None
        if unit_price is None:
            has_missing_price = True
            line_breakdowns.append(
                {
                    "id": item.get("id"),
                    "description": item.get("description"),
                    "quantity": float(qty),
                    "unit_price": None,
                    "extended_price_ex_tax": 0.0,
                    "tax_amount": 0.0,
                    "missing_price": True,
                }
            )
            continue

        uom_factor, uom_ok = get_uom_conversion(item.get("unit_of_measure") or target_uom, target_uom)
        if not uom_ok:
            assumptions.append(
                f"UoM '{item.get('unit_of_measure')}' could not be auto-converted to '{target_uom}' for '{item.get('description')[:40]}'."
            )
        line_qty_norm = qty * uom_factor
        total_qty_normalized += line_qty_norm

        line_tax_pct = d(item.get("tax_percentage")) if item.get("tax_percentage") is not None else q_tax_pct
        line_gross = money(qty * unit_price)
        gross_quoted_material += line_gross

        if tax_included_in_price and line_tax_pct > 0:
            divisor = Decimal("1") + (line_tax_pct / Decimal("100"))
            line_ex_tax = money(line_gross / divisor)
            line_tax = line_gross - line_ex_tax
        else:
            line_ex_tax = line_gross
            line_tax = money(line_ex_tax * (line_tax_pct / Decimal("100")))

        ex_tax_material += line_ex_tax
        item_tax_total += line_tax
        line_breakdowns.append(
            {
                "id": item.get("id"),
                "description": item.get("description"),
                "quantity": float(qty),
                "unit_of_measure": item.get("unit_of_measure") or target_uom,
                "uom_conversion_factor": float(uom_factor),
                "unit_price_quoted": float(price4(unit_price)),
                "unit_price_base_ex_tax": float(price4((line_ex_tax / line_qty_norm * fx) if line_qty_norm > 0 else Decimal("0"))),
                "extended_price_ex_tax": float(line_ex_tax),
                "tax_percentage": float(line_tax_pct),
                "tax_amount": float(line_tax),
                "tax_included": tax_included_in_price,
                "missing_price": False,
            }
        )

    freight = money(d(freight_charges))
    packaging = money(d(packaging_charges))
    insurance = money(d(insurance_charges))
    customs = money(d(customs_duties))
    other = money(d(other_charges))
    discount = money(d(discount_amount))

    # Tax on ancillary charges (freight/packaging/other/discount) applies once — never double-counted
    ancillary_taxable = freight + packaging + insurance + other - discount
    if ancillary_taxable < 0:
        ancillary_taxable = Decimal("0")
    ancillary_tax = money(ancillary_taxable * (q_tax_pct / Decimal("100"))) if not tax_included_in_price else Decimal("0")
    if tax_included_in_price:
        assumptions.append(
            "Quoted unit prices marked tax-inclusive: extracted base ex-tax value without double-counting GST/tax."
        )

    total_tax = money(item_tax_total + ancillary_tax)
    if tax_recoverable:
        recoverable_tax = total_tax
        non_recoverable_tax = Decimal("0")
    else:
        recoverable_tax = Decimal("0")
        non_recoverable_tax = total_tax

    # Subtotal in quote currency before FX conversion
    subtotal_ex_tax = money(ex_tax_material + freight + packaging + insurance + customs + other - discount)
    total_landed_quote_ccy = money(subtotal_ex_tax + non_recoverable_tax)
    total_payable_cash_outlay_quote_ccy = money(subtotal_ex_tax + total_tax)

    # Convert to base currency
    material_base = money(ex_tax_material * fx)
    freight_base = money(freight * fx)
    packaging_base = money(packaging * fx)
    insurance_base = money(insurance * fx)
    customs_base = money(customs * fx)
    other_base = money(other * fx)
    discount_base = money(discount * fx)
    rec_tax_base = money(recoverable_tax * fx)
    non_rec_tax_base = money(non_recoverable_tax * fx)
    total_tax_base = money(total_tax * fx)
    landed_base = money(material_base + freight_base + packaging_base + insurance_base + customs_base + other_base - discount_base + non_rec_tax_base)
    cash_outlay_base = money(landed_base + rec_tax_base)

    denom_qty = total_qty_normalized if total_qty_normalized > 0 else d(required_quantity or 1, "1")
    effective_unit_landed = price4(landed_base / denom_qty) if denom_qty > 0 else Decimal("0")
    effective_unit_material_ex_tax = price4(material_base / denom_qty) if denom_qty > 0 else Decimal("0")

    return {
        "currency": (currency or "INR").upper(),
        "base_currency": (base_currency or "INR").upper(),
        "exchange_rate_to_base": float(fx),
        "exchange_rate_date": fx_date,
        "exchange_rate_source": fx_source,
        "tax_percentage": float(q_tax_pct),
        "tax_included_in_price": bool(tax_included_in_price),
        "tax_recoverable": bool(tax_recoverable),
        "has_missing_price": has_missing_price,
        "material_cost_base": float(material_base),
        "freight_base": float(freight_base),
        "packaging_base": float(packaging_base),
        "insurance_base": float(insurance_base),
        "customs_base": float(customs_base),
        "other_charges_base": float(other_base),
        "discounts_base": float(discount_base),
        "recoverable_tax_base": float(rec_tax_base),
        "non_recoverable_tax_base": float(non_rec_tax_base),
        "total_tax_base": float(total_tax_base),
        "total_landed_cost_base": float(landed_base),
        "total_payable_with_tax_base": float(cash_outlay_base),
        "total_landed_quote_ccy": float(total_landed_quote_ccy),
        "total_payable_quote_ccy": float(total_payable_cash_outlay_quote_ccy),
        "gross_quoted_material_quote_ccy": float(gross_quoted_material),
        "effective_unit_material_ex_tax": float(effective_unit_material_ex_tax),
        "effective_unit_landed_cost": float(effective_unit_landed),
        "total_quantity_normalized": float(denom_qty),
        "line_breakdowns": line_breakdowns,
        "assumptions": assumptions,
    }
