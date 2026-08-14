from datetime import date, datetime
from typing import Optional, List
from pydantic import BaseModel, EmailStr
from app.models.models import (
    UserRole, BookingType, WorkLocation, MachineCategory, EquipmentStatus,
    ProjectStatus, VisaStatus, SkillCategory, AbsenceType, BackupFrequency,
    BookingHistoryAction, GermanState, EmployeeCountry, ChangeRequestType,
)


# ─── Department ───────────────────────────────────────────────────────────────

class DepartmentBase(BaseModel):
    name: str
    code: int
    name_en: Optional[str] = None
    name_es: Optional[str] = None
    name_lt: Optional[str] = None
    hourly_rate: Optional[float] = None

class DepartmentCreate(DepartmentBase):
    pass

class DepartmentRead(DepartmentBase):
    id: int
    model_config = {"from_attributes": True}


# ─── Location ─────────────────────────────────────────────────────────────────

class LocationBase(BaseModel):
    name: str
    country_code: Optional[str] = None
    name_en: Optional[str] = None
    name_es: Optional[str] = None
    name_lt: Optional[str] = None

class LocationCreate(LocationBase):
    pass

class LocationRead(LocationBase):
    id: int
    model_config = {"from_attributes": True}


# ─── Skill ───────────────────────────────────────────────────────────────────

class SkillBase(BaseModel):
    name: str
    category: SkillCategory
    description: Optional[str] = None
    requires_annual_training: bool = False
    name_en: Optional[str] = None
    name_es: Optional[str] = None
    name_lt: Optional[str] = None

class SkillCreate(SkillBase):
    pass

class SkillRead(SkillBase):
    id: int
    model_config = {"from_attributes": True}


# ─── EmployeeSkill ────────────────────────────────────────────────────────────

class EmployeeSkillBase(BaseModel):
    skill_id: int
    valid_until: Optional[date] = None
    notes: Optional[str] = None

class EmployeeSkillCreate(EmployeeSkillBase):
    pass

class EmployeeSkillRead(EmployeeSkillBase):
    id: int
    skill: SkillRead
    model_config = {"from_attributes": True}


# ─── Visa ────────────────────────────────────────────────────────────────────

class VisaBase(BaseModel):
    country: str
    visa_type: Optional[str] = None
    valid_from: Optional[date] = None
    valid_until: Optional[date] = None
    status: VisaStatus = VisaStatus.VALID
    notes: Optional[str] = None

class VisaCreate(VisaBase):
    pass

class VisaRead(VisaBase):
    id: int
    employee_id: int
    model_config = {"from_attributes": True}


# ─── Employee ─────────────────────────────────────────────────────────────────

class EmployeeBase(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    department_id: Optional[int] = None
    location_id: Optional[int] = None
    role: UserRole = UserRole.RESOURCE
    work_hours_per_week: float = 40.0
    hours_per_day: float = 10.0
    reduced_day_off: Optional[int] = None
    annual_vacation_days: float = 30.0
    country_code: EmployeeCountry = EmployeeCountry.DE
    german_state: Optional[GermanState] = None
    is_active: bool = True

class EmployeeCreate(EmployeeBase):
    pass

class EmployeeUpdate(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    email: Optional[EmailStr] = None
    department_id: Optional[int] = None
    location_id: Optional[int] = None
    role: Optional[UserRole] = None
    work_hours_per_week: Optional[float] = None
    hours_per_day: Optional[float] = None
    reduced_day_off: Optional[int] = None
    annual_vacation_days: Optional[float] = None
    country_code: Optional[EmployeeCountry] = None
    german_state: Optional[GermanState] = None
    is_active: Optional[bool] = None

class EmployeeRead(EmployeeBase):
    id: int
    created_at: datetime
    department: Optional[DepartmentRead] = None
    location: Optional[LocationRead] = None
    skills: List[EmployeeSkillRead] = []
    visas: List[VisaRead] = []
    model_config = {"from_attributes": True}

class EmployeeListRead(BaseModel):
    id: int
    first_name: str
    last_name: str
    email: str
    role: UserRole
    work_hours_per_week: float
    hours_per_day: float
    reduced_day_off: Optional[int] = None
    annual_vacation_days: float
    country_code: EmployeeCountry = EmployeeCountry.DE
    german_state: Optional[GermanState] = None
    is_active: bool
    department: Optional[DepartmentRead] = None
    location: Optional[LocationRead] = None
    model_config = {"from_attributes": True}


class VacationSummary(BaseModel):
    year: int
    entitlement: float
    used_days: float
    remaining_days: float


# ─── MachineType ─────────────────────────────────────────────────────────────

class MachineTypeBase(BaseModel):
    model_config = {"protected_namespaces": ()}
    name: str
    model_code: str
    category: MachineCategory
    description: Optional[str] = None

class MachineTypeCreate(MachineTypeBase):
    pass

class MachineTypeRead(MachineTypeBase):
    id: int
    model_config = {"from_attributes": True}


# ─── LoadHandlingDevice ───────────────────────────────────────────────────────

class LoadHandlingDeviceBase(BaseModel):
    name: str
    code: Optional[str] = None
    description: Optional[str] = None
    name_en: Optional[str] = None
    name_es: Optional[str] = None
    name_lt: Optional[str] = None

class LoadHandlingDeviceCreate(LoadHandlingDeviceBase):
    pass

class LoadHandlingDeviceRead(LoadHandlingDeviceBase):
    id: int
    model_config = {"from_attributes": True}


# ─── Equipment ───────────────────────────────────────────────────────────────

class EquipmentBase(BaseModel):
    name: str
    equipment_type: Optional[str] = None
    serial_number: Optional[str] = None
    last_inspection_date: Optional[date] = None
    next_inspection_date: Optional[date] = None
    inspection_interval_days: int = 365
    status: EquipmentStatus = EquipmentStatus.OK
    notes: Optional[str] = None
    assigned_to_employee_id: Optional[int] = None
    assigned_project_id: Optional[int] = None

class EquipmentCreate(EquipmentBase):
    pass

class EquipmentUpdate(BaseModel):
    name: Optional[str] = None
    equipment_type: Optional[str] = None
    serial_number: Optional[str] = None
    last_inspection_date: Optional[date] = None
    next_inspection_date: Optional[date] = None
    inspection_interval_days: Optional[int] = None
    status: Optional[EquipmentStatus] = None
    notes: Optional[str] = None
    assigned_to_employee_id: Optional[int] = None
    assigned_project_id: Optional[int] = None

class EquipmentRead(EquipmentBase):
    id: int
    assigned_project: Optional["ProjectListRead"] = None
    model_config = {"from_attributes": True}


# ─── PSPElement ──────────────────────────────────────────────────────────────

class PSPElementBase(BaseModel):
    code: str
    description: Optional[str] = None
    trade_id: Optional[str] = None
    budget_hours: Optional[float] = None

class PSPElementCreate(PSPElementBase):
    pass

class PSPElementRead(PSPElementBase):
    id: int
    project_id: int
    model_config = {"from_attributes": True}


# ─── ChangeRequest (VR/CR) ─────────────────────────────────────────────────────

class ChangeRequestBase(BaseModel):
    psp_element_id: int
    department_id: Optional[int] = None
    type: ChangeRequestType = ChangeRequestType.VR
    number: str
    vr_number: Optional[str] = None
    description: str
    hours: float = 0
    persons: int = 1
    hourly_rate: float = 0
    comment: Optional[str] = None
    is_approved: bool = False
    is_rejected: bool = False

class ChangeRequestCreate(ChangeRequestBase):
    pass

class ChangeRequestRead(ChangeRequestBase):
    id: int
    project_id: int
    created_at: datetime
    total_hours: float
    total_cost: float
    model_config = {"from_attributes": True}


class PSPTemplateBase(BaseModel):
    machine_category: Optional[MachineCategory] = None
    code_template: str
    description: Optional[str] = None
    trade_id: Optional[str] = None
    sort_order: int = 0

class PSPTemplateCreate(PSPTemplateBase):
    pass

class PSPTemplateUpdate(BaseModel):
    machine_category: Optional[MachineCategory] = None
    code_template: Optional[str] = None
    description: Optional[str] = None
    trade_id: Optional[str] = None
    sort_order: Optional[int] = None

class PSPTemplateRead(PSPTemplateBase):
    id: int
    model_config = {"from_attributes": True}


# ─── Project ─────────────────────────────────────────────────────────────────

class ProjectBase(BaseModel):
    project_number: str
    name: str
    client_name: Optional[str] = None
    client_contact: Optional[str] = None
    address: Optional[str] = None
    country: Optional[str] = None
    machine_type_id: Optional[int] = None
    machine_count: int = 1
    load_handling_device_id: Optional[int] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    status: ProjectStatus = ProjectStatus.PLANNING
    weekend_work_allowed: bool = False
    notes: Optional[str] = None
    is_archived: bool = False

class ProjectCreate(ProjectBase):
    pass

class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    client_name: Optional[str] = None
    client_contact: Optional[str] = None
    address: Optional[str] = None
    country: Optional[str] = None
    machine_type_id: Optional[int] = None
    machine_count: Optional[int] = None
    load_handling_device_id: Optional[int] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    status: Optional[ProjectStatus] = None
    weekend_work_allowed: Optional[bool] = None
    notes: Optional[str] = None
    is_archived: Optional[bool] = None

class ProjectRead(ProjectBase):
    id: int
    created_at: datetime
    machine_type: Optional[MachineTypeRead] = None
    load_handling_device: Optional[LoadHandlingDeviceRead] = None
    psp_elements: List[PSPElementRead] = []
    model_config = {"from_attributes": True}

class ProjectListRead(BaseModel):
    id: int
    project_number: str
    name: str
    client_name: Optional[str]
    country: Optional[str]
    start_date: Optional[date]
    end_date: Optional[date]
    status: ProjectStatus
    machine_type: Optional[MachineTypeRead] = None
    has_assigned_employee: bool = False
    is_archived: bool = False
    model_config = {"from_attributes": True}


# ─── Booking ─────────────────────────────────────────────────────────────────

class BookingBase(BaseModel):
    project_id: int
    psp_element_id: Optional[int] = None
    employee_id: Optional[int] = None
    booking_type: BookingType = BookingType.SOFT
    placeholder_name: Optional[str] = None
    start_date: date
    end_date: date
    travel_out: bool = False
    travel_back: bool = False
    work_location: WorkLocation = WorkLocation.OFFICE
    overtime_planned: bool = False
    hours_per_day: float = 10.0
    total_hours: Optional[float] = None
    notes: Optional[str] = None

class BookingCreate(BookingBase):
    pass

class BookingUpdate(BaseModel):
    employee_id: Optional[int] = None
    booking_type: Optional[BookingType] = None
    placeholder_name: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    travel_out: Optional[bool] = None
    travel_back: Optional[bool] = None
    work_location: Optional[WorkLocation] = None
    overtime_planned: Optional[bool] = None
    hours_per_day: Optional[float] = None
    total_hours: Optional[float] = None
    notes: Optional[str] = None
    completed: Optional[bool] = None

class BookingRead(BookingBase):
    id: int
    created_at: datetime
    completed: bool = False
    employee: Optional[EmployeeListRead] = None
    model_config = {"from_attributes": True}


# ─── BookingHistory ────────────────────────────────────────────────────────────

class BookingHistoryChange(BaseModel):
    field: str
    old: Optional[object] = None
    new: Optional[object] = None

class BookingHistoryRead(BaseModel):
    id: int
    booking_id: Optional[int] = None
    project_id: int
    action: BookingHistoryAction
    changed_at: datetime
    booking_label: str
    changed_by: Optional[EmployeeListRead] = None
    changes: List[BookingHistoryChange] = []
    model_config = {"from_attributes": True}


# ─── Absence ─────────────────────────────────────────────────────────────────

class AbsenceBase(BaseModel):
    absence_type: AbsenceType = AbsenceType.VACATION
    start_date: date
    end_date: date
    notes: Optional[str] = None

class AbsenceCreate(AbsenceBase):
    pass

class AbsenceUpdate(BaseModel):
    employee_id: Optional[int] = None
    absence_type: Optional[AbsenceType] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    notes: Optional[str] = None

class AbsenceRead(AbsenceBase):
    id: int
    employee_id: int
    model_config = {"from_attributes": True}


# ─── PublicHoliday ────────────────────────────────────────────────────────────

class PublicHolidayBase(BaseModel):
    date: date
    name: str
    country_code: str = "DE"
    state_code: Optional[str] = None

class PublicHolidayCreate(PublicHolidayBase):
    pass

class PublicHolidayRead(PublicHolidayBase):
    id: int
    model_config = {"from_attributes": True}


class SchoolHolidayBase(BaseModel):
    country_code: EmployeeCountry = EmployeeCountry.DE
    state_code: Optional[str] = None  # nur bei country_code=DE (Bundesland); sonst landesweit
    name: str
    start_date: date
    end_date: date

class SchoolHolidayCreate(SchoolHolidayBase):
    pass

class SchoolHolidayUpdate(BaseModel):
    country_code: Optional[EmployeeCountry] = None
    state_code: Optional[str] = None
    name: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None

class SchoolHolidayRead(SchoolHolidayBase):
    id: int
    model_config = {"from_attributes": True}


# ─── Dashboard ───────────────────────────────────────────────────────────────

class EquipmentWarning(BaseModel):
    equipment_id: int
    name: str
    next_inspection_date: date
    days_until_due: int

class DashboardStats(BaseModel):
    total_employees: int
    active_projects: int
    equipment_warnings: List[EquipmentWarning]
    visa_warnings: List[dict]


# ─── Backup ───────────────────────────────────────────────────────────────────

class PlanningSettingsUpdate(BaseModel):
    office_productivity_pct: float = 85.0
    site_productivity_pct: float = 85.0
    site_overtime_quota_pct: float = 20.0
    max_daily_hours_overtime: float = 10.0

class PlanningSettingsRead(PlanningSettingsUpdate):
    model_config = {"from_attributes": True}


class BackupSettingsUpdate(BaseModel):
    enabled: bool
    folder_path: Optional[str] = None
    frequency: BackupFrequency = BackupFrequency.DAILY
    time_of_day: str = "02:00"
    weekday: int = 0
    day_of_month: int = 1

class BackupSettingsRead(BackupSettingsUpdate):
    last_run_at: Optional[datetime] = None
    last_run_status: Optional[str] = None
    last_run_message: Optional[str] = None
    model_config = {"from_attributes": True}

class BackupFileInfo(BaseModel):
    filename: str
    size_bytes: int
    created_at: datetime

class BackupFolderCheck(BaseModel):
    folder_path: str

class BackupRestoreExisting(BaseModel):
    filename: str


# ─── Persönliches Dashboard (RESOURCE) ────────────────────────────────────────

class MyProjectRead(BaseModel):
    id: int
    project_number: str
    name: str
    status: ProjectStatus
    client_name: Optional[str] = None
    country: Optional[str] = None
    my_start_date: date
    my_end_date: date
    my_total_hours: float

class MyQualificationWarning(BaseModel):
    skill_id: int
    skill_name: str
    valid_until: date
    days_left: int  # negativ = bereits abgelaufen

class MyDashboardData(BaseModel):
    projects: List[MyProjectRead]
    qualification_warnings: List[MyQualificationWarning]
    vacation: VacationSummary
