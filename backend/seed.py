"""Initiale Stammdaten aus dem Lastenheft einspielen."""
import os
import secrets

from app.db.database import SessionLocal
from app.core.migrations import run_migrations
from app.models.models import (
    Department, Employee, Location, Skill, MachineType, LoadHandlingDevice,
    SkillCategory, MachineCategory, UserRole,
)
from app.core.security import hash_password

# Über Alembic statt Base.metadata.create_all, damit ein fabrikneuer Server
# unabhängig davon funktioniert, ob seed.py oder der Backend-Start zuerst
# ausgeführt wird (main.py führt dieselbe Migration erneut aus — idempotent).
run_migrations()


def seed():
    db = SessionLocal()
    try:
        if db.query(Department).count() > 0:
            print("Datenbank bereits befüllt, überspringe Seed.")
            return

        # Abteilungen
        departments = [
            Department(code=1, name="Mechanisches Engineering"),
            Department(code=2, name="Elektrisches Engineering"),
            Department(code=3, name="Software-Engineering"),
            Department(code=4, name="Inbetriebnahme"),
            Department(code=5, name="Projektmanagement"),
        ]
        db.add_all(departments)

        # Standorte
        locations = [
            Location(name="Deutschland", country_code="DE"),
            Location(name="Litauen", country_code="LT"),
            Location(name="Spanien", country_code="ES"),
        ]
        db.add_all(locations)

        # Maschinentypen
        machine_types = [
            MachineType(name="SRU1500", model_code="SRU1500", category=MachineCategory.UNITLOAD),
            MachineType(name="SRU1200", model_code="SRU1200", category=MachineCategory.UNITLOAD),
            MachineType(name="UL1200", model_code="UL1200", category=MachineCategory.UNITLOAD),
            MachineType(name="ML10", model_code="ML10", category=MachineCategory.MINILOAD),
            MachineType(name="ML14", model_code="ML14", category=MachineCategory.MINILOAD),
            MachineType(name="ML20", model_code="ML20", category=MachineCategory.MINILOAD),
        ]
        db.add_all(machine_types)

        # LAM
        lams = [
            LoadHandlingDevice(name="Einfachspiel LAM", code="LAM-ES"),
            LoadHandlingDevice(name="Doppelspiel LAM", code="LAM-DS"),
            LoadHandlingDevice(name="Teleskopgabel einfach", code="LAM-TG1"),
            LoadHandlingDevice(name="Teleskopgabel doppelt", code="LAM-TG2"),
        ]
        db.add_all(lams)

        # Skills
        skills = [
            # Maschinentyp-Zertifikate
            Skill(name="SRU1500 Zertifikat", category=SkillCategory.MACHINE_TYPE),
            Skill(name="SRU1200 Zertifikat", category=SkillCategory.MACHINE_TYPE),
            Skill(name="ML10/ML14 Zertifikat", category=SkillCategory.MACHINE_TYPE),
            Skill(name="ML20 Zertifikat", category=SkillCategory.MACHINE_TYPE),
            # Sicherheit
            Skill(name="Höhenrettung", category=SkillCategory.SAFETY),
            Skill(name="Ersthelfer", category=SkillCategory.SAFETY),
            Skill(name="Gabelstapler-Schein", category=SkillCategory.SAFETY),
            # Sprachen
            Skill(name="Englisch", category=SkillCategory.LANGUAGE),
            Skill(name="Spanisch", category=SkillCategory.LANGUAGE),
            Skill(name="Litauisch", category=SkillCategory.LANGUAGE),
            Skill(name="Polnisch", category=SkillCategory.LANGUAGE),
            # Zertifikate
            Skill(name="SPS-Programmierung (Siemens TIA)", category=SkillCategory.CERTIFICATION),
            Skill(name="Antriebstechnik SEW", category=SkillCategory.CERTIFICATION),
            Skill(name="Lichtgitter-Zertifikat (Sick)", category=SkillCategory.CERTIFICATION),
        ]
        db.add_all(skills)

        db.commit()
        print("Seed erfolgreich: Abteilungen, Standorte, Maschinentypen, LAM und Skills angelegt.")
    finally:
        db.close()


def seed_admin():
    """Standard-Admin anlegen falls noch kein Admin existiert."""
    db = SessionLocal()
    try:
        existing = db.query(Employee).filter(Employee.email == "admin@resource-planner.de").first()
        if existing:
            print("Admin-User bereits vorhanden.")
            return
        # Zufällig statt fest im Code: Ein bekanntes Standardpasswort wäre auf
        # jeder Installation dasselbe, bis es jemand ändert. SEED_ADMIN_PASSWORD
        # nur für automatisierte Umgebungen (CI-Smoke-Test).
        password = os.environ.get("SEED_ADMIN_PASSWORD") or secrets.token_urlsafe(12)
        admin = Employee(
            first_name="Admin",
            last_name="System",
            email="admin@resource-planner.de",
            password_hash=hash_password(password),
            role=UserRole.ADMIN,
            work_hours_per_week=40.0,
            hours_per_day=10.0,
            is_active=True,
        )
        db.add(admin)
        db.commit()
        print(f"Admin-User angelegt: admin@resource-planner.de / {password}")
        print("Passwort wird nur jetzt angezeigt — notieren und nach dem ersten Login ändern.")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
    seed_admin()
