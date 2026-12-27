"""Audit trail helper recording uploads, edits, comparisons, approvals, and reports."""
from __future__ import annotations

from typing import Any, Dict, Optional
from sqlalchemy.orm import Session

from app.db.models import AuditLog


def log_audit(
    db: Session,
    organisation_id: str,
    user_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    details: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
) -> AuditLog:
    entry = AuditLog(
        organisation_id=organisation_id,
        user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        details_json=details or {},
        ip_address=ip_address,
    )
    db.add(entry)
    return entry
