import enum
from datetime import date
from sqlalchemy import (
    Boolean, Column, Date, DateTime, Enum, Float, ForeignKey,
    Integer, String, Text, Table
)
from sqlalchemy.orm import relationship
from app.core.clock import utc_now
from app.db.database import Base


class UserRole(str, enum.Enum):
    ADMIN = "ADMIN"
    PLANNER = "PLANNER"
    RESOURCE = "RESOURCE"


class GermanState(str, enum.Enum):
    """Bundesland — steuert, welche zusätzlichen (nicht-bundesweiten) Feiertage
    für den Mitarbeiter gelten (siehe app.core.german_holidays)."""
    BW = "BW"  # Baden-Württemberg
    BY = "BY"  # Bayern
    BE = "BE"  # Berlin
    BB = "BB"  # Brandenburg
    HB = "HB"  # Bremen
    HH = "HH"  # Hamburg
    HE = "HE"  # Hessen
    MV = "MV"  # Mecklenburg-Vorpommern
    NI = "NI"  # Niedersachsen
    NW = "NW"  # Nordrhein-Westfalen
    RP = "RP"  # Rheinland-Pfalz
    SL = "SL"  # Saarland
    SN = "SN"  # Sachsen
    ST = "ST"  # Sachsen-Anhalt
    SH = "SH"  # Schleswig-Holstein
    TH = "TH"  # Thüringen


class EmployeeCountry(str, enum.Enum):
    """Land des Mitarbeiters — bestimmt, welche gesetzlichen Feiertage/Schulferien
    im Urlaubsplaner gelten. GermanState (Bundesland) ist nur bei DE relevant."""
    DE = "DE"
    ES = "ES"
    LT = "LT"


class BookingType(str, enum.Enum):
    SOFT = "SOFT"
    HARD = "HARD"


class WorkLocation(str, enum.Enum):
    OFFICE = "OFFICE"
    SITE = "SITE"


class MachineCategory(str, enum.Enum):
    UNITLOAD = "UNITLOAD"
    MINILOAD = "MINILOAD"


class EquipmentStatus(str, enum.Enum):
    OK = "OK"
    IN_USE = "IN_USE"
    DEFECT = "DEFECT"
    IN_INSPECTION = "IN_INSPECTION"
    RETIRED = "RETIRED"


class ProjectStatus(str, enum.Enum):
    PLANNING = "PLANNING"
    ACTIVE = "ACTIVE"
    ON_HOLD = "ON_HOLD"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class VisaStatus(str, enum.Enum):
    VALID = "VALID"
    EXPIRING_SOON = "EXPIRING_SOON"
    EXPIRED = "EXPIRED"
    PENDING = "PENDING"


class SkillCategory(str, enum.Enum):
    MACHINE_TYPE = "MACHINE_TYPE"
    SAFETY = "SAFETY"
    LANGUAGE = "LANGUAGE"
    CERTIFICATION = "CERTIFICATION"
    OTHER = "OTHER"


class BackupFrequency(str, enum.Enum):
    DAILY = "DAILY"
    WEEKLY = "WEEKLY"
    MONTHLY = "MONTHLY"


# ─── Organisationsstruktur ────────────────────────────────────────────────────

class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True)
    code = Column(Integer, nullable=False, unique=True)  # 1-5
    # Manuelle Übersetzungen; name (Deutsch) bleibt Basis-/Fallback-Wert
    name_en = Column(String(100), nullable=True)
    name_es = Column(String(100), nullable=True)
    name_lt = Column(String(100), nullable=True)
    hourly_rate = Column(Float, nullable=True)  # z.B. für VR/CR-Kalkulation (ChangeRequest)

    employees = relationship("Employee", back_populates="department")


class Location(Base):
    __tablename__ = "locations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True)
    country_code = Column(String(5))
    name_en = Column(String(100), nullable=True)
    name_es = Column(String(100), nullable=True)
    name_lt = Column(String(100), nullable=True)

    employees = relationship("Employee", back_populates="location")


# ─── Qualifikationen & Visa ──────────────────────────────────────────────────

class Skill(Base):
    __tablename__ = "skills"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False, unique=True)
    category = Column(Enum(SkillCategory), nullable=False)
    description = Column(Text)
    requires_annual_training = Column(Boolean, default=False, nullable=False)
    name_en = Column(String(150), nullable=True)
    name_es = Column(String(150), nullable=True)
    name_lt = Column(String(150), nullable=True)

    employee_skills = relationship("EmployeeSkill", back_populates="skill")


class EmployeeSkill(Base):
    __tablename__ = "employee_skills"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False)
    skill_id = Column(Integer, ForeignKey("skills.id", ondelete="CASCADE"), nullable=False)
    valid_until = Column(Date, nullable=True)
    notes = Column(Text)

    employee = relationship("Employee", back_populates="skills")
    skill = relationship("Skill", back_populates="employee_skills")


class Visa(Base):
    __tablename__ = "visas"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False)
    country = Column(String(100), nullable=False)
    visa_type = Column(String(100))
    valid_from = Column(Date)
    valid_until = Column(Date)
    status = Column(Enum(VisaStatus), default=VisaStatus.VALID)
    notes = Column(Text)

    employee = relationship("Employee", back_populates="visas")


# ─── Mitarbeiter ─────────────────────────────────────────────────────────────

class Employee(Base):
    __tablename__ = "employees"

    id = Column(Integer, primary_key=True, index=True)
    first_name = Column(String(100), nullable=False)
    last_name = Column(String(100), nullable=False)
    email = Column(String(200), nullable=False, unique=True)

    department_id = Column(Integer, ForeignKey("departments.id"))
    location_id = Column(Integer, ForeignKey("locations.id"))

    password_hash = Column(String(200), nullable=True)
    # Steht im Login-Token ("ver"). Hochzählen macht alle bisher ausgestellten
    # Tokens dieses Kontos ungültig — bei Logout und Passwortwechsel.
    token_version = Column(Integer, nullable=False, default=0, server_default="0")
    role = Column(Enum(UserRole), default=UserRole.RESOURCE, nullable=False)
    work_hours_per_week = Column(Float, default=40.0)
    hours_per_day = Column(Float, default=10.0)
    # Wochentag (0=Montag..4=Freitag) an dem der Mitarbeiter vertraglich frei hat
    # (reduzierte Vollzeit). None = Standard-5-Tage-Woche.
    reduced_day_off = Column(Integer, nullable=True)
    # Jährlicher Urlaubsanspruch in Arbeitstagen (für den Urlaubsplanner/Resturlaub).
    annual_vacation_days = Column(Float, default=30.0, nullable=False)
    # Land — bestimmt, welche Feiertage/Schulferien im Urlaubsplaner gelten.
    country_code = Column(Enum(EmployeeCountry), default=EmployeeCountry.DE, nullable=False)
    # Bundesland (nur bei country_code=DE relevant) — bestimmt zusätzliche
    # landesspezifische Feiertage im Urlaubsplaner und in der Kapazitätsberechnung.
    german_state = Column(Enum(GermanState), nullable=True)

    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utc_now)
    last_seen_at = Column(DateTime, nullable=True)

    department = relationship("Department", back_populates="employees")
    location = relationship("Location", back_populates="employees")
    skills = relationship("EmployeeSkill", back_populates="employee", cascade="all, delete-orphan")
    visas = relationship("Visa", back_populates="employee", cascade="all, delete-orphan")
    absences = relationship("Absence", back_populates="employee", cascade="all, delete-orphan")
    bookings = relationship("Booking", back_populates="employee")


# ─── Maschinentypen ──────────────────────────────────────────────────────────

class MachineType(Base):
    __tablename__ = "machine_types"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    model_code = Column(String(50), nullable=False, unique=True)
    category = Column(Enum(MachineCategory), nullable=False)
    description = Column(Text)

    required_skills = relationship("MachineTypeSkill", back_populates="machine_type")
    projects = relationship("Project", back_populates="machine_type")


class MachineTypeSkill(Base):
    """Welche Skills sind für einen Maschinentyp erforderlich."""
    __tablename__ = "machine_type_skills"

    id = Column(Integer, primary_key=True, index=True)
    machine_type_id = Column(Integer, ForeignKey("machine_types.id", ondelete="CASCADE"))
    skill_id = Column(Integer, ForeignKey("skills.id", ondelete="CASCADE"))

    machine_type = relationship("MachineType", back_populates="required_skills")
    skill = relationship("Skill")


# ─── Lastaufnahmemittel (LAM) ────────────────────────────────────────────────

class LoadHandlingDevice(Base):
    __tablename__ = "load_handling_devices"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    code = Column(String(50), unique=True)
    description = Column(Text)
    name_en = Column(String(100), nullable=True)
    name_es = Column(String(100), nullable=True)
    name_lt = Column(String(100), nullable=True)


# ─── Arbeitsausrüstung ───────────────────────────────────────────────────────

class Equipment(Base):
    __tablename__ = "equipment"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    equipment_type = Column(String(100))
    serial_number = Column(String(100), unique=True, nullable=True)
    last_inspection_date = Column(Date, nullable=True)
    next_inspection_date = Column(Date, nullable=True)
    inspection_interval_days = Column(Integer, default=365)
    status = Column(Enum(EquipmentStatus), default=EquipmentStatus.OK)
    notes = Column(Text)
    assigned_to_employee_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    assigned_project_id = Column(Integer, ForeignKey("projects.id"), nullable=True)

    assigned_to = relationship("Employee")
    assigned_project = relationship("Project")


# ─── Projekte & PSP ──────────────────────────────────────────────────────────

class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    project_number = Column(String(20), nullable=False, unique=True)
    name = Column(String(200), nullable=False)
    client_name = Column(String(200))
    client_contact = Column(String(200))
    address = Column(Text)
    country = Column(String(100))

    machine_type_id = Column(Integer, ForeignKey("machine_types.id"), nullable=True)
    machine_count = Column(Integer, default=1)
    load_handling_device_id = Column(Integer, ForeignKey("load_handling_devices.id"), nullable=True)

    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    status = Column(Enum(ProjectStatus), default=ProjectStatus.PLANNING)

    weekend_work_allowed = Column(Boolean, default=False)
    notes = Column(Text)
    created_at = Column(DateTime, default=utc_now)
    created_by_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    # Unabhängig vom Status manuell setzbar — blendet das Projekt aus Listen/
    # Dropdowns aus (Disposition, Buchungsauswahl, Ausrüstungszuordnung), ohne
    # es zu löschen. Historie (Buchungen, PSP-Elemente, VR/CR) bleibt erhalten.
    is_archived = Column(Boolean, nullable=False, default=False)

    machine_type = relationship("MachineType", back_populates="projects")
    load_handling_device = relationship("LoadHandlingDevice")
    created_by = relationship("Employee")
    psp_elements = relationship("PSPElement", back_populates="project", cascade="all, delete-orphan")
    bookings = relationship("Booking", back_populates="project", cascade="all, delete-orphan")
    change_requests = relationship("ChangeRequest", back_populates="project", cascade="all, delete-orphan")


class PSPElement(Base):
    __tablename__ = "psp_elements"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    code = Column(String(100), nullable=False)
    description = Column(String(200))
    trade_id = Column(String(50))  # Gewerk-ID
    budget_hours = Column(Float, nullable=True)

    project = relationship("Project", back_populates="psp_elements")
    bookings = relationship("Booking", back_populates="psp_element")


class ChangeRequestType(str, enum.Enum):
    VR = "VR"
    CR = "CR"


class ChangeRequest(Base):
    """Variance Request (VR) / Change Request (CR) — Zusatzaufwand, der während der
    Inbetriebnahme entsteht (fehlerhafte Vorbedingungen auf der Baustelle) oder vom
    Kunden gewünscht wird. Number/vr_number referenzieren ein unternehmensweites
    Dokument außerhalb des Tools und sind daher manuelle Freitextfelder, keine
    Autonummerierung. Genehmigte Stunden fließen dynamisch in die Budget-Berechnung
    ein (dashboard.py/reports.py) statt budget_hours direkt zu verändern."""
    __tablename__ = "change_requests"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    psp_element_id = Column(Integer, ForeignKey("psp_elements.id"), nullable=False)
    # Optional — steuert nur die Vorbelegung von hourly_rate aus dem in Stammdaten
    # gepflegten Abteilungs-Stundensatz; hourly_rate bleibt danach frei editierbar,
    # da im Einzelfall abweichende Sätze vereinbart werden können.
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True)
    type = Column(Enum(ChangeRequestType), nullable=False, default=ChangeRequestType.VR)
    number = Column(String(50), nullable=False)
    vr_number = Column(String(50), nullable=True)
    description = Column(Text, nullable=False)
    hours = Column(Float, nullable=False, default=0)  # Stunden pro Person; kann negativ sein (Budget-Verschiebung)
    persons = Column(Integer, nullable=False, default=1)
    hourly_rate = Column(Float, nullable=False, default=0)
    comment = Column(Text, nullable=True)
    is_approved = Column(Boolean, nullable=False, default=False)
    is_rejected = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=utc_now)

    project = relationship("Project", back_populates="change_requests")
    psp_element = relationship("PSPElement")
    department = relationship("Department")

    @property
    def total_hours(self) -> float:
        return (self.hours or 0) * (self.persons or 1)

    @property
    def total_cost(self) -> float:
        return self.total_hours * (self.hourly_rate or 0)


class PSPTemplate(Base):
    """Vorlage für die automatische PSP-Generierung, in Stammdaten pflegbar."""
    __tablename__ = "psp_templates"

    id = Column(Integer, primary_key=True, index=True)
    # None = wird für jedes Projekt generiert (z.B. Projektmanagement-Element)
    machine_category = Column(Enum(MachineCategory), nullable=True)
    code_template = Column(String(150), nullable=False)  # z.B. "{num}-20-350-440-100"
    description = Column(String(200))
    trade_id = Column(String(50))
    sort_order = Column(Integer, default=0)


# ─── Buchungen ───────────────────────────────────────────────────────────────

class AbsenceType(str, enum.Enum):
    VACATION = "VACATION"
    SICK = "SICK"
    OTHER = "OTHER"


class Absence(Base):
    __tablename__ = "absences"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    absence_type = Column(Enum(AbsenceType), nullable=False, default=AbsenceType.VACATION)
    start_date = Column(Date, nullable=False, index=True)
    end_date = Column(Date, nullable=False, index=True)
    notes = Column(Text)

    employee = relationship("Employee", back_populates="absences")


class PublicHoliday(Base):
    __tablename__ = "public_holidays"

    id = Column(Integer, primary_key=True, index=True)
    date = Column(Date, nullable=False)
    name = Column(String(150), nullable=False)
    country_code = Column(String(5), nullable=False, default="DE")
    state_code = Column(String(10), nullable=True)


class SchoolHoliday(Base):
    """Schulferien je Land (und bei Deutschland zusätzlich je Bundesland) — im
    Gegensatz zu PublicHoliday kein arbeitsfreier Tag, wird im Urlaubsplaner nur
    zur Orientierung andersfarbig markiert. Termine werden von den zuständigen
    Bildungsministerien jährlich einzeln festgelegt und daher (anders als
    gesetzliche Feiertage in Deutschland) nicht berechnet, sondern manuell/per
    ICS-Import gepflegt."""
    __tablename__ = "school_holidays"

    id = Column(Integer, primary_key=True, index=True)
    country_code = Column(Enum(EmployeeCountry), default=EmployeeCountry.DE, nullable=False)
    # Nur bei country_code=DE gesetzt (Bundesland); sonst "" (landesweit, kein Bundesland-
    # Konzept). Leerstring statt NULL, da die Spalte historisch NOT NULL ist (GermanState-
    # Pflichtfeld) und SQLite eine bestehende NOT-NULL-Spalte nicht per ALTER lockern kann.
    state_code = Column(String(10), nullable=False, default="")
    name = Column(String(100), nullable=False)  # z.B. "Sommerferien", "Osterferien"
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)


# ─── Buchungen ───────────────────────────────────────────────────────────────

class Booking(Base):
    __tablename__ = "bookings"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    psp_element_id = Column(Integer, ForeignKey("psp_elements.id"), nullable=True)

    # Soft-Booking: employee_id=None, placeholder_name gesetzt
    # Hard-Booking: employee_id gesetzt
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=True, index=True)
    booking_type = Column(Enum(BookingType), default=BookingType.SOFT, nullable=False)
    placeholder_name = Column(String(150), nullable=True)

    start_date = Column(Date, nullable=False, index=True)
    end_date = Column(Date, nullable=False, index=True)

    # Reisetage — Hin-/Rückreise finden am ersten/letzten Tag der Buchung statt
    travel_out = Column(Boolean, default=False, nullable=False)
    travel_back = Column(Boolean, default=False, nullable=False)

    # Steuert, welche Produktivität greift und ob die Baustellen-Überstundenquote
    # bei der Tagesstunden-Prüfung berücksichtigt wird (siehe PlanningSettings).
    work_location = Column(Enum(WorkLocation), default=WorkLocation.OFFICE, nullable=False)

    # Explizit vom Planer gesetztes Überstunden-Flag — hebt das Tageslimit für
    # die betroffenen Tage zusätzlich auf PlanningSettings.max_daily_hours_overtime
    # an (unabhängig von der Baustellen-Überstundenquote, siehe _detect_daily_overload).
    overtime_planned = Column(Boolean, default=False, nullable=False)

    hours_per_day = Column(Float, default=10.0)
    total_hours = Column(Float, nullable=True)

    notes = Column(Text)
    created_at = Column(DateTime, default=utc_now)

    # Vom zugewiesenen Mitarbeiter selbst meldbar (Self-Service, siehe
    # POST /bookings/{id}/complete) — rein informativ für Planer, steuert
    # keine Berechtigungen oder Auslastungsberechnung.
    completed = Column(Boolean, default=False, nullable=False)

    project = relationship("Project", back_populates="bookings")
    employee = relationship("Employee", back_populates="bookings")
    psp_element = relationship("PSPElement", back_populates="bookings")


# ─── Buchungshistorie ────────────────────────────────────────────────────────

class BookingHistoryAction(str, enum.Enum):
    CREATED = "CREATED"
    UPDATED = "UPDATED"
    DELETED = "DELETED"


class BookingHistory(Base):
    """Audit-Log für Buchungen. booking_id bleibt bewusst ohne DB-Cascade, damit
    Einträge auch nach dem Löschen der Buchung selbst erhalten bleiben (für die
    Projekt-Historie); booking_label/changes_json sind Textschnappschüsse, damit
    die Anzeige nicht von noch existierenden Fremdschlüsseln abhängt."""
    __tablename__ = "booking_history"

    id = Column(Integer, primary_key=True, index=True)
    booking_id = Column(Integer, nullable=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    action = Column(Enum(BookingHistoryAction), nullable=False)
    changed_by_id = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    changed_at = Column(DateTime, default=utc_now, nullable=False)
    booking_label = Column(String(300), nullable=False)
    changes_json = Column(Text, nullable=True)

    project = relationship("Project")
    changed_by = relationship("Employee")


# ─── Planungseinstellungen ────────────────────────────────────────────────────

class PlanningSettings(Base):
    """Singleton-Zeile (id=1) mit zentralen Einstellungen für die Kapazitätsplanung:
    Produktivität getrennt für Büro-/Baustellentätigkeit sowie die Überstundenquote,
    die nur für Baustellentätigkeit bei der Tagesstunden-Prüfung zählt."""
    __tablename__ = "planning_settings"

    id = Column(Integer, primary_key=True, default=1)
    office_productivity_pct = Column(Float, default=85.0, nullable=False)
    site_productivity_pct = Column(Float, default=85.0, nullable=False)
    site_overtime_quota_pct = Column(Float, default=20.0, nullable=False)
    # Fester Deckel für Tage, an denen bei einer Buchung explizit "Überstunden
    # geplant" angehakt wurde (siehe Booking.overtime_planned).
    max_daily_hours_overtime = Column(Float, default=10.0, nullable=False)


# ─── Backup-Einstellungen ─────────────────────────────────────────────────────

class BackupSettings(Base):
    """Singleton-Zeile (id=1) mit den Einstellungen für automatische DB-Backups."""
    __tablename__ = "backup_settings"

    id = Column(Integer, primary_key=True, default=1)
    enabled = Column(Boolean, default=False, nullable=False)
    folder_path = Column(String(500), nullable=True)
    frequency = Column(Enum(BackupFrequency), default=BackupFrequency.DAILY, nullable=False)
    time_of_day = Column(String(5), default="02:00", nullable=False)  # "HH:MM"
    weekday = Column(Integer, default=0, nullable=False)      # 0=Montag..6=Sonntag, für WEEKLY
    day_of_month = Column(Integer, default=1, nullable=False)  # 1-28, für MONTHLY

    last_run_at = Column(DateTime, nullable=True)
    last_run_status = Column(String(20), nullable=True)   # "OK" / "ERROR"
    last_run_message = Column(String(500), nullable=True)


class AuditLog(Base):
    """Nachvollziehbarkeit sicherheitsrelevanter Admin-Aktionen (Rollen,
    Passwort-Resets, Konten, Wiederherstellungen). Name des Handelnden wird
    mitgespeichert, damit der Eintrag auch nach Löschen des Kontos lesbar bleibt."""
    __tablename__ = "audit_log"

    id = Column(Integer, primary_key=True)
    created_at = Column(DateTime, default=utc_now, nullable=False, index=True)
    actor_id = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    actor_name = Column(String(200), nullable=False)
    action = Column(String(50), nullable=False)
    target = Column(String(200), nullable=True)
    details = Column(String(500), nullable=True)
