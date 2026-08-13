from sqlalchemy.orm import Session

from app.models.models import PlanningSettings


def get_or_create_planning_settings(db: Session) -> PlanningSettings:
    row = db.get(PlanningSettings, 1)
    if not row:
        row = PlanningSettings(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row
