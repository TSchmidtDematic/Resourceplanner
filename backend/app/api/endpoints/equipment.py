from datetime import date, timedelta
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload

from app.db.database import get_db
from app.models.models import Equipment, EquipmentStatus, Employee
from app.schemas.schemas import EquipmentCreate, EquipmentRead, EquipmentUpdate
from app.core.deps import require_planner

router = APIRouter()

WARNING_DAYS = 30


@router.get("/", response_model=List[EquipmentRead])
def list_equipment(
    status: Optional[EquipmentStatus] = None,
    expiring_soon: bool = False,
    project_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    q = db.query(Equipment).options(joinedload(Equipment.assigned_project))
    if status:
        q = q.filter(Equipment.status == status)
    if project_id:
        q = q.filter(Equipment.assigned_project_id == project_id)
    if expiring_soon:
        cutoff = date.today() + timedelta(days=WARNING_DAYS)
        q = q.filter(
            Equipment.next_inspection_date != None,
            Equipment.next_inspection_date <= cutoff,
        )
    return q.order_by(Equipment.name).all()


@router.post("/", response_model=EquipmentRead, status_code=201)
def create_equipment(
    data: EquipmentCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    eq = Equipment(**data.model_dump())
    db.add(eq)
    db.commit()
    db.refresh(eq)
    return eq


@router.get("/{eq_id}", response_model=EquipmentRead)
def get_equipment(eq_id: int, db: Session = Depends(get_db)):
    eq = (
        db.query(Equipment)
        .options(joinedload(Equipment.assigned_project))
        .filter(Equipment.id == eq_id)
        .first()
    )
    if not eq:
        raise HTTPException(404, "Ausrüstung nicht gefunden")
    return eq


@router.put("/{eq_id}", response_model=EquipmentRead)
def update_equipment(
    eq_id: int, data: EquipmentUpdate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    eq = db.get(Equipment, eq_id)
    if not eq:
        raise HTTPException(404, "Ausrüstung nicht gefunden")
    # exclude_unset (not exclude_none) so assigned_project_id can be explicitly cleared
    updates = data.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(eq, k, v)
    # Projektzuordnung steuert automatisch den Status, außer er wurde in
    # derselben Anfrage explizit mitgesetzt
    if "assigned_project_id" in updates and "status" not in updates:
        eq.status = EquipmentStatus.IN_USE if updates["assigned_project_id"] else EquipmentStatus.OK
    db.commit()
    db.refresh(eq)
    return eq


@router.delete("/{eq_id}", status_code=204)
def delete_equipment(
    eq_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    eq = db.get(Equipment, eq_id)
    if not eq:
        raise HTTPException(404, "Ausrüstung nicht gefunden")
    db.delete(eq)
    db.commit()
