export type UserRole = 'ADMIN' | 'PLANNER' | 'RESOURCE'
export type BookingType = 'SOFT' | 'HARD'
export type WorkLocation = 'OFFICE' | 'SITE'
export type MachineCategory = 'UNITLOAD' | 'MINILOAD'
export type EquipmentStatus = 'OK' | 'IN_USE' | 'DEFECT' | 'IN_INSPECTION' | 'RETIRED'
export type ProjectStatus = 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED'
export type VisaStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'PENDING'
export type SkillCategory = 'MACHINE_TYPE' | 'SAFETY' | 'LANGUAGE' | 'CERTIFICATION' | 'OTHER'
export type GermanState = 'BW' | 'BY' | 'BE' | 'BB' | 'HB' | 'HH' | 'HE' | 'MV' | 'NI' | 'NW' | 'RP' | 'SL' | 'SN' | 'ST' | 'SH' | 'TH'
export type EmployeeCountry = 'DE' | 'ES' | 'LT'

export interface Department { id: number; name: string; code: number; name_en?: string; name_es?: string; name_lt?: string; hourly_rate?: number }
export interface Location { id: number; name: string; country_code?: string; name_en?: string; name_es?: string; name_lt?: string }

export interface Skill {
  id: number
  name: string
  category: SkillCategory
  description?: string
  requires_annual_training: boolean
  name_en?: string
  name_es?: string
  name_lt?: string
}

export interface EmployeeSkill {
  id: number
  skill_id: number
  skill: Skill
  valid_until?: string
  notes?: string
}

export interface Visa {
  id: number
  employee_id: number
  country: string
  visa_type?: string
  valid_from?: string
  valid_until?: string
  status: VisaStatus
  notes?: string
}

export interface Employee {
  id: number
  first_name: string
  last_name: string
  email: string
  role: UserRole
  work_hours_per_week: number
  hours_per_day: number
  reduced_day_off?: number | null
  annual_vacation_days: number
  country_code: EmployeeCountry
  german_state?: GermanState | null
  is_active: boolean
  department?: Department
  location?: Location
  skills: EmployeeSkill[]
  visas: Visa[]
  created_at: string
}

export interface EmployeeList {
  id: number
  first_name: string
  last_name: string
  email: string
  role: UserRole
  work_hours_per_week: number
  hours_per_day: number
  reduced_day_off?: number | null
  annual_vacation_days: number
  country_code: EmployeeCountry
  german_state?: GermanState | null
  is_active: boolean
  department?: Department
  location?: Location
}

export interface MachineType {
  id: number
  name: string
  model_code: string
  category: MachineCategory
  description?: string
}

export interface LoadHandlingDevice {
  id: number
  name: string
  code?: string
  description?: string
  name_en?: string
  name_es?: string
  name_lt?: string
}

export interface Equipment {
  id: number
  name: string
  equipment_type?: string
  serial_number?: string
  last_inspection_date?: string
  next_inspection_date?: string
  inspection_interval_days: number
  status: EquipmentStatus
  notes?: string
  assigned_to_employee_id?: number
  assigned_project_id?: number | null
  assigned_project?: ProjectList
}

export interface PSPElement {
  id: number
  project_id: number
  code: string
  description?: string
  trade_id?: string
  budget_hours?: number
}

export type ChangeRequestType = 'VR' | 'CR'

export interface ChangeRequest {
  id: number
  project_id: number
  psp_element_id: number
  department_id?: number
  type: ChangeRequestType
  number: string
  vr_number?: string
  description: string
  hours: number
  persons: number
  hourly_rate: number
  comment?: string
  is_approved: boolean
  is_rejected: boolean
  total_hours: number
  total_cost: number
  created_at: string
}

export interface PSPTemplate {
  id: number
  machine_category?: MachineCategory | null
  code_template: string
  description?: string
  trade_id?: string
  sort_order: number
}

export type BackupFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY'

export interface BackupSettings {
  enabled: boolean
  folder_path: string | null
  frequency: BackupFrequency
  time_of_day: string
  weekday: number
  day_of_month: number
  last_run_at: string | null
  last_run_status: string | null
  last_run_message: string | null
}

export interface BackupFileInfo {
  filename: string
  size_bytes: number
  created_at: string
}

export interface ProjectList {
  id: number
  project_number: string
  name: string
  client_name?: string
  country?: string
  start_date?: string
  end_date?: string
  status: ProjectStatus
  machine_type?: MachineType
  has_assigned_employee: boolean
  is_archived: boolean
}

export interface Project extends ProjectList {
  client_contact?: string
  address?: string
  machine_count: number
  load_handling_device_id?: number | null
  load_handling_device?: LoadHandlingDevice
  weekend_work_allowed: boolean
  notes?: string
  created_at: string
  psp_elements: PSPElement[]
}

export interface Booking {
  id: number
  project_id: number
  psp_element_id?: number
  employee_id?: number
  booking_type: BookingType
  placeholder_name?: string
  start_date: string
  end_date: string
  travel_out: boolean
  travel_back: boolean
  work_location: WorkLocation
  overtime_planned: boolean
  hours_per_day: number
  total_hours?: number
  notes?: string
  completed: boolean
  created_at: string
  employee?: EmployeeList
}

export interface OnlineUser {
  id: number
  first_name: string
  last_name: string
  role: UserRole
  last_seen_at: string
}

export type BookingHistoryAction = 'CREATED' | 'UPDATED' | 'DELETED'

export interface BookingHistoryChange {
  field: string
  old: unknown
  new: unknown
}

export interface BookingHistoryEntry {
  id: number
  booking_id?: number | null
  project_id: number
  action: BookingHistoryAction
  changed_at: string
  booking_label: string
  changed_by?: EmployeeList
  changes: BookingHistoryChange[]
}

export type AbsenceType = 'VACATION' | 'SICK' | 'OTHER'

export interface Absence {
  id: number
  employee_id: number
  absence_type: AbsenceType
  start_date: string
  end_date: string
  notes?: string
}

export interface PublicHoliday {
  id: number
  date: string
  name: string
  country_code: string
  state_code?: string
}

export interface SchoolHoliday {
  id: number
  country_code: EmployeeCountry
  state_code: string  // '' = landesweit; nur bei country_code='DE' ein Bundesland
  name: string
  start_date: string
  end_date: string
}

export interface CapacityInfo {
  available_hours: number
  booked_hours: number
  utilization_pct: number
  productive_hours: number
}

export interface PlanningSettings {
  office_productivity_pct: number
  site_productivity_pct: number
  site_overtime_quota_pct: number
  max_daily_hours_overtime: number
}

export type ClashType =
  | 'DAILY_HOURS_EXCEEDED'
  | 'MISSING_SKILL'
  | 'EXPIRED_SKILL'
  | 'MISSING_VISA'
  | 'EXPIRED_VISA'
  | 'ABSENCE_CONFLICT'
  | 'OUTSIDE_PROJECT_DATES'

export interface ClashDetail {
  clash_type: ClashType
  message: string
  severity: 'ERROR' | 'WARNING'
}

export interface ValidateResponse {
  clashes: ClashDetail[]
  is_blocking: boolean
}

export interface GanttBooking extends Booking {
  project_number: string
  project_name: string
  has_conflict: boolean
  conflict_booking_ids: number[]
  clash_reasons: ClashDetail[]
}

export interface GanttRow {
  employee: EmployeeList
  bookings: GanttBooking[]
  absences: Absence[]
  capacity: CapacityInfo
}

export interface GanttData {
  rows: GanttRow[]
  holidays: PublicHoliday[]
}

export type SkillStatus = 'NONE' | 'EXPIRED' | 'EXPIRING' | 'VALID'

export interface AvailableEmployee {
  employee: EmployeeList
  skill_status: SkillStatus
  skill_valid_until: string | null
  absence_days_in_range: number
  capacity: CapacityInfo
}

export interface DashboardStats {
  total_employees: number
  active_projects: number
  equipment_warnings: Array<{
    equipment_id: number
    name: string
    next_inspection_date: string
    days_until_due: number
  }>
  visa_warnings: Array<{
    visa_id: number
    employee_id: number
    country: string
    valid_until: string
    days_until_expiry: number
  }>
}

export interface MyProjectRead {
  id: number
  project_number: string
  name: string
  status: ProjectStatus
  client_name?: string
  country?: string
  my_start_date: string
  my_end_date: string
  my_total_hours: number
}

export interface MyQualificationWarning {
  skill_id: number
  skill_name: string
  valid_until: string
  days_left: number
}

export interface VacationSummary {
  year: number
  entitlement: number
  used_days: number
  remaining_days: number
}

export interface MyDashboardData {
  projects: MyProjectRead[]
  qualification_warnings: MyQualificationWarning[]
  vacation: VacationSummary
}

export interface AuditLogEntry {
  id: number
  created_at: string  // naive UTC vom Backend
  actor_name: string
  action: string
  target: string | null
  details: string | null
}
