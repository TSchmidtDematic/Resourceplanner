import api from './client'
import type {
  Department, Location, Skill, MachineType, LoadHandlingDevice,
  Employee, EmployeeList, EmployeeSkill, Visa,
  Equipment, Project, ProjectList, PSPElement, PSPTemplate, ChangeRequest,
  Booking, GanttData, AvailableEmployee, ValidateResponse, BookingHistoryEntry, OnlineUser, ProjectStatus,
  Absence, PublicHoliday,
  DashboardStats, MyDashboardData, VacationSummary, SchoolHoliday,
  BackupSettings, BackupFileInfo, PlanningSettings, WorkLocation,
  AuditLogEntry,
} from '../types'

// ─── Master Data ──────────────────────────────────────────────────────────────

export const masterApi = {
  getDepartments: () => api.get<Department[]>('/master/departments').then(r => r.data),
  createDepartment: (d: Omit<Department, 'id'>) => api.post<Department>('/master/departments', d).then(r => r.data),
  updateDepartment: (id: number, d: Omit<Department, 'id'>) => api.put<Department>(`/master/departments/${id}`, d).then(r => r.data),
  deleteDepartment: (id: number) => api.delete(`/master/departments/${id}`),

  getLocations: () => api.get<Location[]>('/master/locations').then(r => r.data),
  createLocation: (d: Omit<Location, 'id'>) => api.post<Location>('/master/locations', d).then(r => r.data),
  updateLocation: (id: number, d: Omit<Location, 'id'>) => api.put<Location>(`/master/locations/${id}`, d).then(r => r.data),
  deleteLocation: (id: number) => api.delete(`/master/locations/${id}`),

  getSkills: () => api.get<Skill[]>('/master/skills').then(r => r.data),
  createSkill: (d: Omit<Skill, 'id'>) => api.post<Skill>('/master/skills', d).then(r => r.data),
  updateSkill: (id: number, d: Omit<Skill, 'id'>) => api.put<Skill>(`/master/skills/${id}`, d).then(r => r.data),
  deleteSkill: (id: number) => api.delete(`/master/skills/${id}`),

  getMachineTypes: () => api.get<MachineType[]>('/master/machine-types').then(r => r.data),
  createMachineType: (d: Omit<MachineType, 'id'>) => api.post<MachineType>('/master/machine-types', d).then(r => r.data),
  updateMachineType: (id: number, d: Omit<MachineType, 'id'>) => api.put<MachineType>(`/master/machine-types/${id}`, d).then(r => r.data),
  deleteMachineType: (id: number) => api.delete(`/master/machine-types/${id}`),

  getLHDs: () => api.get<LoadHandlingDevice[]>('/master/load-handling-devices').then(r => r.data),
  createLHD: (d: Omit<LoadHandlingDevice, 'id'>) => api.post<LoadHandlingDevice>('/master/load-handling-devices', d).then(r => r.data),
  updateLHD: (id: number, d: Omit<LoadHandlingDevice, 'id'>) => api.put<LoadHandlingDevice>(`/master/load-handling-devices/${id}`, d).then(r => r.data),
  deleteLHD: (id: number) => api.delete(`/master/load-handling-devices/${id}`),

  getPSPTemplates: () => api.get<PSPTemplate[]>('/master/psp-templates').then(r => r.data),
  createPSPTemplate: (d: Omit<PSPTemplate, 'id'>) => api.post<PSPTemplate>('/master/psp-templates', d).then(r => r.data),
  updatePSPTemplate: (id: number, d: Partial<Omit<PSPTemplate, 'id'>>) =>
    api.put<PSPTemplate>(`/master/psp-templates/${id}`, d).then(r => r.data),
  deletePSPTemplate: (id: number) => api.delete(`/master/psp-templates/${id}`),

  getPlanningSettings: () => api.get<PlanningSettings>('/master/planning-settings').then(r => r.data),
  updatePlanningSettings: (d: PlanningSettings) =>
    api.put<PlanningSettings>('/master/planning-settings', d).then(r => r.data),
}

// ─── Backup ───────────────────────────────────────────────────────────────────

export const backupApi = {
  getSettings: () => api.get<BackupSettings>('/backup/settings').then(r => r.data),
  updateSettings: (d: BackupSettings) => api.put<BackupSettings>('/backup/settings', d).then(r => r.data),
  testFolder: (folder_path: string) => api.post('/backup/test-folder', { folder_path }).then(r => r.data),
  runNow: () => api.post<BackupSettings>('/backup/run-now').then(r => r.data),
  list: () => api.get<BackupFileInfo[]>('/backup/list').then(r => r.data),
  restoreExisting: (filename: string) => api.post('/backup/restore-existing', { filename }).then(r => r.data),
  restoreUpload: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post('/backup/restore-upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
  },
}

export const auditApi = {
  list: () => api.get<AuditLogEntry[]>('/audit-log/').then(r => r.data),
}

// ─── Employees ───────────────────────────────────────────────────────────────

export const employeeApi = {
  list: (params?: { active_only?: boolean; department_id?: number; location_id?: number }) =>
    api.get<EmployeeList[]>('/employees/', { params }).then(r => r.data),
  get: (id: number) => api.get<Employee>(`/employees/${id}`).then(r => r.data),
  create: (d: Omit<Employee, 'id' | 'created_at' | 'skills' | 'visas' | 'department' | 'location'>) =>
    api.post<Employee>('/employees/', d).then(r => r.data),
  update: (id: number, d: Partial<Employee>) => api.put<Employee>(`/employees/${id}`, d).then(r => r.data),
  deactivate: (id: number) => api.delete(`/employees/${id}`),
  reactivate: (id: number) => api.put<Employee>(`/employees/${id}`, { is_active: true }).then(r => r.data),
  deletePermanently: (id: number) => api.delete(`/employees/${id}/permanent`),

  getSkills: (id: number) => api.get<EmployeeSkill[]>(`/employees/${id}/skills`).then(r => r.data),
  addSkill: (id: number, d: { skill_id: number; valid_until?: string; notes?: string }) =>
    api.post<EmployeeSkill>(`/employees/${id}/skills`, d).then(r => r.data),
  removeSkill: (empId: number, skillAssignId: number) =>
    api.delete(`/employees/${empId}/skills/${skillAssignId}`),

  getVisas: (id: number) => api.get<Visa[]>(`/employees/${id}/visas`).then(r => r.data),
  addVisa: (id: number, d: Omit<Visa, 'id' | 'employee_id'>) =>
    api.post<Visa>(`/employees/${id}/visas`, d).then(r => r.data),
  updateVisa: (empId: number, visaId: number, d: Omit<Visa, 'id' | 'employee_id'>) =>
    api.put<Visa>(`/employees/${empId}/visas/${visaId}`, d).then(r => r.data),
  deleteVisa: (empId: number, visaId: number) =>
    api.delete(`/employees/${empId}/visas/${visaId}`),

  getVacationSummary: (id: number, year: number) =>
    api.get<VacationSummary>(`/employees/${id}/vacation-summary`, { params: { year } }).then(r => r.data),
}

// ─── Equipment ───────────────────────────────────────────────────────────────

export const equipmentApi = {
  list: (params?: { status?: string; expiring_soon?: boolean; project_id?: number }) =>
    api.get<Equipment[]>('/equipment/', { params }).then(r => r.data),
  get: (id: number) => api.get<Equipment>(`/equipment/${id}`).then(r => r.data),
  create: (d: Omit<Equipment, 'id'>) => api.post<Equipment>('/equipment/', d).then(r => r.data),
  update: (id: number, d: Partial<Equipment>) => api.put<Equipment>(`/equipment/${id}`, d).then(r => r.data),
  delete: (id: number) => api.delete(`/equipment/${id}`),
}

// ─── Projects ────────────────────────────────────────────────────────────────

export const projectApi = {
  list: (params?: { status?: string; include_archived?: boolean }) =>
    api.get<ProjectList[]>('/projects/', { params }).then(r => r.data),
  get: (id: number) => api.get<Project>(`/projects/${id}`).then(r => r.data),
  create: (d: Omit<Project, 'id' | 'created_at' | 'psp_elements' | 'machine_type'>) =>
    api.post<Project>('/projects/', d).then(r => r.data),
  update: (id: number, d: Partial<Project>) => api.put<Project>(`/projects/${id}`, d).then(r => r.data),
  delete: (id: number) => api.delete(`/projects/${id}`),

  getPSP: (id: number) => api.get<PSPElement[]>(`/projects/${id}/psp`).then(r => r.data),
  addPSP: (id: number, d: Omit<PSPElement, 'id' | 'project_id'>) =>
    api.post<PSPElement>(`/projects/${id}/psp`, d).then(r => r.data),
  updatePSP: (projId: number, pspId: number, d: Omit<PSPElement, 'id' | 'project_id'>) =>
    api.put<PSPElement>(`/projects/${projId}/psp/${pspId}`, d).then(r => r.data),
  deletePSP: (projId: number, pspId: number) =>
    api.delete(`/projects/${projId}/psp/${pspId}`),
  regeneratePSP: (id: number) =>
    api.post<PSPElement[]>(`/projects/${id}/regenerate-psp`).then(r => r.data),
}

export const changeRequestApi = {
  list: (projectId: number) =>
    api.get<ChangeRequest[]>(`/projects/${projectId}/change-requests`).then(r => r.data),
  create: (projectId: number, d: Omit<ChangeRequest, 'id' | 'project_id' | 'created_at' | 'total_hours' | 'total_cost'>) =>
    api.post<ChangeRequest>(`/projects/${projectId}/change-requests`, d).then(r => r.data),
  update: (projectId: number, id: number, d: Omit<ChangeRequest, 'id' | 'project_id' | 'created_at' | 'total_hours' | 'total_cost'>) =>
    api.put<ChangeRequest>(`/projects/${projectId}/change-requests/${id}`, d).then(r => r.data),
  delete: (projectId: number, id: number) =>
    api.delete(`/projects/${projectId}/change-requests/${id}`),
}

// ─── Bookings ────────────────────────────────────────────────────────────────

export const bookingApi = {
  list: (params?: { project_id?: number; employee_id?: number; start?: string; end?: string }) =>
    api.get<Booking[]>('/bookings/', { params }).then(r => r.data),
  get: (id: number) => api.get<Booking>(`/bookings/${id}`).then(r => r.data),
  create: (d: Omit<Booking, 'id' | 'created_at' | 'employee' | 'completed'>) =>
    api.post<Booking>('/bookings/', d).then(r => r.data),
  update: (id: number, d: Partial<Omit<Booking, 'id' | 'created_at' | 'employee'>>) =>
    api.put<Booking>(`/bookings/${id}`, d).then(r => r.data),
  setCompleted: (id: number, completed: boolean) =>
    api.post<Booking>(`/bookings/${id}/complete`, { completed }).then(r => r.data),
  delete: (id: number) => api.delete(`/bookings/${id}`),
  validateClashes: (params: {
    employee_id: number
    project_id: number
    start_date: string
    end_date: string
    hours_per_day?: number
    work_location?: WorkLocation
    overtime_planned?: boolean
    booking_id?: number
  }) =>
    api.get<ValidateResponse>('/bookings/validate', { params }).then(r => r.data),
  history: (bookingId: number) =>
    api.get<BookingHistoryEntry[]>(`/bookings/${bookingId}/history`).then(r => r.data),
  projectHistory: (projectId: number) =>
    api.get<BookingHistoryEntry[]>(`/bookings/history/project/${projectId}`).then(r => r.data),
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export const authApi = {
  setPassword: (employee_id: number, new_password: string) =>
    api.post('/auth/set-password', { employee_id, new_password }),
  changePassword: (current_password: string, new_password: string) =>
    api.post('/auth/change-password', { current_password, new_password }),
  getOnlineUsers: () => api.get<OnlineUser[]>('/auth/online-users').then(r => r.data),
}

// ─── Absences ────────────────────────────────────────────────────────────────

export const absenceApi = {
  list: (params?: { employee_id?: number; start?: string; end?: string }) =>
    api.get<Absence[]>('/absences/', { params }).then(r => r.data),
  create: (employee_id: number, d: Omit<Absence, 'id' | 'employee_id'>) =>
    api.post<Absence>('/absences/', d, { params: { employee_id } }).then(r => r.data),
  update: (absence_id: number, d: Partial<Omit<Absence, 'id'>>) =>
    api.put<Absence>(`/absences/${absence_id}`, d).then(r => r.data),
  delete: (absence_id: number) => api.delete(`/absences/${absence_id}`),
}

// ─── Holidays ────────────────────────────────────────────────────────────────

export const holidayApi = {
  list: (params?: { start?: string; end?: string; country_code?: string; state_code?: string }) =>
    api.get<PublicHoliday[]>('/holidays/', { params }).then(r => r.data),
  create: (d: Omit<PublicHoliday, 'id'>) =>
    api.post<PublicHoliday>('/holidays/', d).then(r => r.data),
  delete: (id: number) => api.delete(`/holidays/${id}`),
  seedGermany: () => api.post('/holidays/seed-germany').then(r => r.data),
  importIcs: (country_code: string, state_code: string | undefined, file: File) => {
    const fd = new FormData()
    fd.append('country_code', country_code)
    if (state_code) fd.append('state_code', state_code)
    fd.append('file', file)
    return api.post<{ added: number; total: number }>('/holidays/import-ics', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data)
  },
}

export const schoolHolidayApi = {
  list: (params?: { start?: string; end?: string; country_code?: string; state_code?: string }) =>
    api.get<SchoolHoliday[]>('/school-holidays/', { params }).then(r => r.data),
  create: (d: Omit<SchoolHoliday, 'id'>) =>
    api.post<SchoolHoliday>('/school-holidays/', d).then(r => r.data),
  update: (id: number, d: Partial<Omit<SchoolHoliday, 'id'>>) =>
    api.put<SchoolHoliday>(`/school-holidays/${id}`, d).then(r => r.data),
  delete: (id: number) => api.delete(`/school-holidays/${id}`),
  importIcs: (country_code: string, state_code: string | undefined, file: File) => {
    const fd = new FormData()
    fd.append('country_code', country_code)
    if (state_code) fd.append('state_code', state_code)
    fd.append('file', file)
    return api.post<{ added: number; total: number }>('/school-holidays/import-ics', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data)
  },
}

// ─── Gantt ───────────────────────────────────────────────────────────────────

export const ganttApi = {
  getData: (params: { start: string; end: string; department_ids?: string; project_id?: number; employee_id?: number }) =>
    api.get<GanttData>('/gantt/', { params }).then(r => r.data),
  searchAvailability: (params: { start: string; end: string; skill_id?: number; department_ids?: string }) =>
    api.get<AvailableEmployee[]>('/gantt/availability', { params }).then(r => r.data),
}

// ─── Dashboard ───────────────────────────────────────────────────────────────

export interface DeptUtilization {
  name: string
  available_hours: number
  booked_hours: number
  utilization_pct: number
  employee_count: number
  overtime_hours: number
  absence_rate_pct: number
  over_utilized_count: number
  under_utilized_count: number
}
export interface UtilizationMonth {
  month: string
  label: string
  departments: DeptUtilization[]
}

export interface ProjectKpi {
  id: number
  project_number: string
  name: string
  status: ProjectStatus
  budget_hours: number
  booked_hours: number
  budget_utilization_pct: number
  is_over_budget: boolean
  is_over_schedule: boolean
  hard_pct: number
  remaining_weeks: number | null
}

export const dashboardApi = {
  getStats: () => api.get<DashboardStats>('/dashboard/stats').then(r => r.data),
  getUtilization: (months = 3) =>
    api.get<UtilizationMonth[]>('/dashboard/utilization', { params: { months } }).then(r => r.data),
  getProjectKpis: () => api.get<ProjectKpi[]>('/dashboard/project-kpis').then(r => r.data),
  getMy: () => api.get<MyDashboardData>('/dashboard/my').then(r => r.data),
}
