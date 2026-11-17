from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.deps import require_admin
from app.db.database import get_db
from app.models.models import AuditLog, Employee

router = APIRouter()


class AuditLogRead(BaseModel):
    id: int
    created_at: datetime
    actor_name: str
    action: str
    target: Optional[str] = None
    details: Optional[str] = None
    model_config = {"from_attributes": True}


@router.get("/", response_model=List[AuditLogRead])
def list_audit_log(
    limit: int = Query(200, ge=1, le=1000),
    _: Employee = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return db.query(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit).all()
