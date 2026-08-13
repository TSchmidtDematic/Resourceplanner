from datetime import date

from sqlalchemy.orm import Session

from app.models.models import Project, ProjectStatus


def sync_completed_projects(db: Session) -> None:
    """Automatically mark past-dated projects as COMPLETED.

    Projects are never deleted by this — only their status changes — so completed
    engagements remain in the database as project history.
    """
    today = date.today()
    db.query(Project).filter(
        Project.end_date < today,
        Project.status.notin_([ProjectStatus.COMPLETED, ProjectStatus.CANCELLED]),
    ).update({Project.status: ProjectStatus.COMPLETED}, synchronize_session=False)
    db.commit()
