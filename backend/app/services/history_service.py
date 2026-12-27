"""Historical supplier pricing intelligence service (strictly real DB records)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session

from app.db.models import SupplierHistory


def get_price_trends(
    db: Session,
    org_id: str,
    item_key: Optional[str] = None,
    supplier_name: Optional[str] = None,
) -> Dict[str, Any]:
    q = db.query(SupplierHistory).filter(SupplierHistory.organisation_id == org_id)
    if item_key:
        q = q.filter(SupplierHistory.item_key == item_key)
    if supplier_name:
        q = q.filter(SupplierHistory.supplier_name.ilike(f"%{supplier_name}%"))

    rows = q.order_by(SupplierHistory.recorded_date.asc()).all()
    records = [
        {
            "id": r.id,
            "supplier_id": r.supplier_id,
            "supplier_name": r.supplier_name,
            "item_key": r.item_key,
            "item_description": r.item_description,
            "record_type": r.record_type,
            "unit_price": r.unit_price,
            "quantity": r.quantity,
            "currency": r.currency,
            "recorded_date": r.recorded_date.isoformat() if r.recorded_date else None,
            "source_ref": r.source_ref,
            "is_test_data": r.is_test_data,
        }
        for r in rows
    ]

    # Compute exact variance insights per (supplier_name, item_key) using real records only
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for rec in records:
        key = f"{rec['supplier_name']}||{rec['item_key']}"
        grouped.setdefault(key, []).append(rec)

    insights: List[Dict[str, Any]] = []
    for key, pts in grouped.items():
        if len(pts) >= 2:
            first, latest = pts[0], pts[-1]
            if first["unit_price"] > 0:
                diff = latest["unit_price"] - first["unit_price"]
                pct = (diff / first["unit_price"]) * 100.0
                direction = "increased" if diff > 0 else ("decreased" if diff < 0 else "remained unchanged")
                insights.append(
                    {
                        "supplier_name": latest["supplier_name"],
                        "item_key": latest["item_key"],
                        "item_description": latest["item_description"],
                        "currency": latest["currency"],
                        "earliest_date": first["recorded_date"],
                        "earliest_price": first["unit_price"],
                        "latest_date": latest["recorded_date"],
                        "latest_price": latest["unit_price"],
                        "variance_amount": round(diff, 2),
                        "variance_pct": round(pct, 2),
                        "narrative": (
                            f"{latest['supplier_name']} quoted '{latest['item_description']}' at "
                            f"{first['currency']} {first['unit_price']:,.2f} on {first['recorded_date']} "
                            f"and {latest['currency']} {latest['unit_price']:,.2f} on {latest['recorded_date']}. "
                            f"Price {direction} by {abs(pct):.2f}%."
                        ),
                    }
                )

    distinct_items = sorted({r["item_key"] for r in records})
    distinct_suppliers = sorted({r["supplier_name"] for r in records})
    return {
        "records": records,
        "insights": insights,
        "distinct_items": distinct_items,
        "distinct_suppliers": distinct_suppliers,
    }
