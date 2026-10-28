from typing import Optional

from sqlalchemy.orm import Session

from app.models.models import AuditLog, Employee


def audit(db: Session, actor: Employee, action: str, target: Optional[str] = None,
          details: Optional[str] = None) -> None:
    """Hängt einen Protokolleintrag an die laufende Transaktion an — er wird
    mit der eigentlichen Änderung zusammen committet (oder verworfen)."""
    db.add(AuditLog(
        actor_id=actor.id,
        actor_name=f"{actor.first_name} {actor.last_name}",
        action=action,
        target=target,
        details=details,
    ))


def employee_label(emp: Employee) -> str:
    return f"{emp.first_name} {emp.last_name} ({emp.email})"
