from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.models import (
    Department, Employee, Location, Skill, MachineType, LoadHandlingDevice, PSPTemplate,
    PlanningSettings,
)
from app.core.deps import require_admin
from app.core.referential import ensure_deletable
from app.core.planning_settings import get_or_create_planning_settings
from app.schemas.schemas import (
    DepartmentCreate, DepartmentRead,
    LocationCreate, LocationRead,
    SkillCreate, SkillRead,
    MachineTypeCreate, MachineTypeRead,
    LoadHandlingDeviceCreate, LoadHandlingDeviceRead,
    PSPTemplateCreate, PSPTemplateUpdate, PSPTemplateRead,
    PlanningSettingsRead, PlanningSettingsUpdate,
)

router = APIRouter()

_admin = Depends(require_admin)


# ─── Departments ──────────────────────────────────────────────────────────────

@router.get("/departments", response_model=List[DepartmentRead])
def list_departments(db: Session = Depends(get_db)):
    return db.query(Department).order_by(Department.code).all()

@router.post("/departments", response_model=DepartmentRead, status_code=201)
def create_department(data: DepartmentCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    dept = Department(**data.model_dump())
    db.add(dept); db.commit(); db.refresh(dept)
    return dept

@router.put("/departments/{dept_id}", response_model=DepartmentRead)
def update_department(dept_id: int, data: DepartmentCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    dept = db.get(Department, dept_id)
    if not dept:
        raise HTTPException(404, "Abteilung nicht gefunden")
    for k, v in data.model_dump().items():
        setattr(dept, k, v)
    db.commit(); db.refresh(dept)
    return dept

@router.delete("/departments/{dept_id}", status_code=204)
def delete_department(dept_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    dept = db.get(Department, dept_id)
    if not dept:
        raise HTTPException(404, "Abteilung nicht gefunden")
    ensure_deletable(db, dept, f"Abteilung '{dept.name}'")
    db.delete(dept); db.commit()


# ─── Locations ────────────────────────────────────────────────────────────────

@router.get("/locations", response_model=List[LocationRead])
def list_locations(db: Session = Depends(get_db)):
    return db.query(Location).all()

@router.post("/locations", response_model=LocationRead, status_code=201)
def create_location(data: LocationCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    loc = Location(**data.model_dump())
    db.add(loc); db.commit(); db.refresh(loc)
    return loc

@router.put("/locations/{loc_id}", response_model=LocationRead)
def update_location(loc_id: int, data: LocationCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    loc = db.get(Location, loc_id)
    if not loc:
        raise HTTPException(404, "Standort nicht gefunden")
    for k, v in data.model_dump().items():
        setattr(loc, k, v)
    db.commit(); db.refresh(loc)
    return loc

@router.delete("/locations/{loc_id}", status_code=204)
def delete_location(loc_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    loc = db.get(Location, loc_id)
    if not loc:
        raise HTTPException(404, "Standort nicht gefunden")
    ensure_deletable(db, loc, f"Standort '{loc.name}'")
    db.delete(loc); db.commit()


# ─── Skills ───────────────────────────────────────────────────────────────────

@router.get("/skills", response_model=List[SkillRead])
def list_skills(db: Session = Depends(get_db)):
    return db.query(Skill).order_by(Skill.category, Skill.name).all()

@router.post("/skills", response_model=SkillRead, status_code=201)
def create_skill(data: SkillCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    skill = Skill(**data.model_dump())
    db.add(skill); db.commit(); db.refresh(skill)
    return skill

@router.put("/skills/{skill_id}", response_model=SkillRead)
def update_skill(skill_id: int, data: SkillCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    skill = db.get(Skill, skill_id)
    if not skill:
        raise HTTPException(404, "Qualifikation nicht gefunden")
    for k, v in data.model_dump().items():
        setattr(skill, k, v)
    db.commit(); db.refresh(skill)
    return skill

@router.delete("/skills/{skill_id}", status_code=204)
def delete_skill(skill_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    skill = db.get(Skill, skill_id)
    if not skill:
        raise HTTPException(404, "Qualifikation nicht gefunden")
    ensure_deletable(db, skill, f"Qualifikation '{skill.name}'")
    db.delete(skill); db.commit()


# ─── Machine Types ────────────────────────────────────────────────────────────

@router.get("/machine-types", response_model=List[MachineTypeRead])
def list_machine_types(db: Session = Depends(get_db)):
    return db.query(MachineType).order_by(MachineType.category, MachineType.name).all()

@router.post("/machine-types", response_model=MachineTypeRead, status_code=201)
def create_machine_type(data: MachineTypeCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    mt = MachineType(**data.model_dump())
    db.add(mt); db.commit(); db.refresh(mt)
    return mt

@router.put("/machine-types/{mt_id}", response_model=MachineTypeRead)
def update_machine_type(mt_id: int, data: MachineTypeCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    mt = db.get(MachineType, mt_id)
    if not mt:
        raise HTTPException(404, "Maschinentyp nicht gefunden")
    for k, v in data.model_dump().items():
        setattr(mt, k, v)
    db.commit(); db.refresh(mt)
    return mt

@router.delete("/machine-types/{mt_id}", status_code=204)
def delete_machine_type(mt_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    mt = db.get(MachineType, mt_id)
    if not mt:
        raise HTTPException(404, "Maschinentyp nicht gefunden")
    ensure_deletable(db, mt, f"Maschinentyp '{mt.name}'")
    db.delete(mt); db.commit()


# ─── Load Handling Devices (LAM) ─────────────────────────────────────────────

@router.get("/load-handling-devices", response_model=List[LoadHandlingDeviceRead])
def list_lhd(db: Session = Depends(get_db)):
    return db.query(LoadHandlingDevice).all()

@router.post("/load-handling-devices", response_model=LoadHandlingDeviceRead, status_code=201)
def create_lhd(data: LoadHandlingDeviceCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    lhd = LoadHandlingDevice(**data.model_dump())
    db.add(lhd); db.commit(); db.refresh(lhd)
    return lhd

@router.put("/load-handling-devices/{lhd_id}", response_model=LoadHandlingDeviceRead)
def update_lhd(lhd_id: int, data: LoadHandlingDeviceCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    lhd = db.get(LoadHandlingDevice, lhd_id)
    if not lhd:
        raise HTTPException(404, "LAM nicht gefunden")
    for k, v in data.model_dump().items():
        setattr(lhd, k, v)
    db.commit(); db.refresh(lhd)
    return lhd

@router.delete("/load-handling-devices/{lhd_id}", status_code=204)
def delete_lhd(lhd_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    lhd = db.get(LoadHandlingDevice, lhd_id)
    if not lhd:
        raise HTTPException(404, "LAM nicht gefunden")
    ensure_deletable(db, lhd, f"Lastaufnahmemittel '{lhd.name}'")
    db.delete(lhd); db.commit()


# ─── PSP-Nummernschema ────────────────────────────────────────────────────────

@router.get("/psp-templates", response_model=List[PSPTemplateRead])
def list_psp_templates(db: Session = Depends(get_db)):
    return db.query(PSPTemplate).order_by(PSPTemplate.machine_category, PSPTemplate.sort_order).all()

@router.post("/psp-templates", response_model=PSPTemplateRead, status_code=201)
def create_psp_template(data: PSPTemplateCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    tpl = PSPTemplate(**data.model_dump())
    db.add(tpl); db.commit(); db.refresh(tpl)
    return tpl

@router.put("/psp-templates/{template_id}", response_model=PSPTemplateRead)
def update_psp_template(template_id: int, data: PSPTemplateUpdate, _: Employee = _admin, db: Session = Depends(get_db)):
    tpl = db.get(PSPTemplate, template_id)
    if not tpl:
        raise HTTPException(404, "Vorlage nicht gefunden")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(tpl, k, v)
    db.commit(); db.refresh(tpl)
    return tpl

@router.delete("/psp-templates/{template_id}", status_code=204)
def delete_psp_template(template_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    tpl = db.get(PSPTemplate, template_id)
    if not tpl:
        raise HTTPException(404, "Vorlage nicht gefunden")
    ensure_deletable(db, tpl, "Die PSP-Vorlage")
    db.delete(tpl); db.commit()


# ─── Planungseinstellungen ─────────────────────────────────────────────────────

@router.get("/planning-settings", response_model=PlanningSettingsRead)
def get_planning_settings(db: Session = Depends(get_db)):
    return get_or_create_planning_settings(db)

@router.put("/planning-settings", response_model=PlanningSettingsRead)
def update_planning_settings(data: PlanningSettingsUpdate, _: Employee = _admin, db: Session = Depends(get_db)):
    row = get_or_create_planning_settings(db)
    for k, v in data.model_dump().items():
        setattr(row, k, v)
    db.commit(); db.refresh(row)
    return row
