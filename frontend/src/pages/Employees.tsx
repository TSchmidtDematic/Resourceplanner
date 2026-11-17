import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { employeeApi, masterApi } from '../api/endpoints'
import { useAuth } from '../contexts/AuthContext'
import { WEEKDAYS } from '../utils/weekdays'
import { GERMAN_STATES } from '../utils/germanStates'
import { EMPLOYEE_COUNTRIES } from '../utils/countries'
import { localizedName } from '../utils/localizedName'
import type { EmployeeList, UserRole } from '../types'
import { askConfirm, notify } from '../components/shared/feedbackStore'

function workDaysPerWeek(dayOff: number | '') {
  return dayOff === '' ? 5 : 4
}

export default function Employees() {
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const { user: currentUser } = useAuth()
  const isAdmin = currentUser?.role === 'ADMIN'
  const [showForm, setShowForm] = useState(false)
  const [weeklyHours, setWeeklyHours] = useState(40)
  const [dailyHours, setDailyHours] = useState(8)
  const [reducedDayOff, setReducedDayOff] = useState<number | ''>('')

  function resetHoursForm() {
    setWeeklyHours(40)
    setDailyHours(8)
    setReducedDayOff('')
  }

  function handleWeeklyChange(v: number) {
    setWeeklyHours(v)
    setDailyHours(Math.round((v / workDaysPerWeek(reducedDayOff)) * 100) / 100)
  }
  function handleDailyChange(v: number) {
    setDailyHours(v)
    setWeeklyHours(Math.round(v * workDaysPerWeek(reducedDayOff) * 100) / 100)
  }
  function handleReducedDayOffChange(v: number | '') {
    setReducedDayOff(v)
    setWeeklyHours(Math.round(dailyHours * workDaysPerWeek(v) * 100) / 100)
  }

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ['employees'],
    queryFn: () => employeeApi.list({ active_only: false }),
  })
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: masterApi.getDepartments })
  const { data: locations = [] } = useQuery({ queryKey: ['locations'], queryFn: masterApi.getLocations })

  const [search, setSearch] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState<number | ''>('')
  const [locationFilter, setLocationFilter] = useState<number | ''>('')
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('')
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive'>('')
  type SortKey = 'name' | 'department' | 'location' | 'role' | 'hours' | 'status'
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const hasActiveFilter = search !== '' || departmentFilter !== '' || locationFilter !== '' || roleFilter !== '' || statusFilter !== ''

  function resetFilters() {
    setSearch('')
    setDepartmentFilter('')
    setLocationFilter('')
    setRoleFilter('')
    setStatusFilter('')
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('asc') }
  }

  function sortIndicator(key: SortKey) {
    if (sortKey !== key) return null
    return <span className="ml-1">{sortDir === 'asc' ? '▲' : '▼'}</span>
  }

  const searchTerm = search.trim().toLowerCase()

  const filteredEmployees = employees
    .filter((emp: EmployeeList) => {
      if (searchTerm && !`${emp.last_name} ${emp.first_name} ${emp.email}`.toLowerCase().includes(searchTerm)) return false
      if (departmentFilter && emp.department?.id !== departmentFilter) return false
      if (locationFilter && emp.location?.id !== locationFilter) return false
      if (roleFilter && emp.role !== roleFilter) return false
      if (statusFilter === 'active' && !emp.is_active) return false
      if (statusFilter === 'inactive' && emp.is_active) return false
      return true
    })
    .sort((a: EmployeeList, b: EmployeeList) => {
      let cmp = 0
      switch (sortKey) {
        case 'name':
          cmp = `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`)
          break
        case 'department':
          cmp = (a.department ? localizedName(a.department, i18n.language) : '').localeCompare(b.department ? localizedName(b.department, i18n.language) : '')
          break
        case 'location':
          cmp = (a.location ? localizedName(a.location, i18n.language) : '').localeCompare(b.location ? localizedName(b.location, i18n.language) : '')
          break
        case 'role':
          cmp = t(`enums.role.${a.role}`).localeCompare(t(`enums.role.${b.role}`))
          break
        case 'hours':
          cmp = a.work_hours_per_week - b.work_hours_per_week
          break
        case 'status':
          cmp = a.is_active === b.is_active ? 0 : a.is_active ? -1 : 1
          break
      }
      return sortDir === 'asc' ? cmp : -cmp
    })

  const createMutation = useMutation({
    mutationFn: employeeApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] })
      setShowForm(false)
      resetHoursForm()
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const deactivateMutation = useMutation({
    mutationFn: employeeApi.deactivate,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['employees'] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const reactivateMutation = useMutation({
    mutationFn: employeeApi.reactivate,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['employees'] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const deletePermanentlyMutation = useMutation({
    mutationFn: employeeApi.deletePermanently,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['employees'] }),
    onError: (err: any) => {
      notify(err?.response?.data?.detail || t('employees.deleteError'))
    },
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      first_name: fd.get('first_name') as string,
      last_name: fd.get('last_name') as string,
      email: fd.get('email') as string,
      department_id: fd.get('department_id') ? Number(fd.get('department_id')) : undefined,
      location_id: fd.get('location_id') ? Number(fd.get('location_id')) : undefined,
      role: (fd.get('role') as UserRole) || 'RESOURCE',
      work_hours_per_week: weeklyHours,
      hours_per_day: dailyHours,
      reduced_day_off: reducedDayOff === '' ? undefined : reducedDayOff,
      annual_vacation_days: Number(fd.get('annual_vacation_days')) || 30,
      country_code: (fd.get('country_code') as string) || 'DE',
      german_state: fd.get('german_state') || undefined,
      is_active: true,
    } as any)
  }

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{t('employees.title')}</h2>
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>
          {t('employees.new')}
        </button>
      </div>

      {showForm && (
        <div className="card mb-6">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('employees.formTitle')}</h3>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="label">{t('employees.firstName')}</label>
              <input name="first_name" required className="input" />
            </div>
            <div>
              <label className="label">{t('employees.lastName')}</label>
              <input name="last_name" required className="input" />
            </div>
            <div>
              <label className="label">{t('employees.email')}</label>
              <input name="email" type="email" required className="input" />
            </div>
            <div>
              <label className="label">{t('employees.department')}</label>
              <select name="department_id" className="input">
                <option value="">– {t('common.none')} –</option>
                {departments.map(d => <option key={d.id} value={d.id}>{localizedName(d, i18n.language)}</option>)}
              </select>
            </div>
            <div>
              <label className="label">{t('employees.location')}</label>
              <select name="location_id" className="input">
                <option value="">– {t('common.none')} –</option>
                {locations.map(l => <option key={l.id} value={l.id}>{localizedName(l, i18n.language)}</option>)}
              </select>
            </div>
            <div>
              <label className="label">{t('employees.role')}</label>
              {/* Rollen vergeben nur Admins (serverseitig in employees.py erzwungen) */}
              <select name="role" className="input" disabled={!isAdmin}>
                <option value="RESOURCE">{t('enums.role.RESOURCE')}</option>
                <option value="PLANNER">{t('enums.role.PLANNER')}</option>
                <option value="ADMIN">{t('enums.role.ADMIN')}</option>
              </select>
            </div>
            <div>
              <label className="label">{t('employees.workHours')}</label>
              <input
                type="number"
                value={weeklyHours}
                onChange={e => handleWeeklyChange(Number(e.target.value))}
                step={0.5}
                className="input"
              />
            </div>
            <div>
              <label className="label">{t('employees.hoursPerDay')}</label>
              <input
                type="number"
                value={dailyHours}
                onChange={e => handleDailyChange(Number(e.target.value))}
                step={0.1}
                className="input"
              />
            </div>
            <div>
              <label className="label flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reducedDayOff !== ''}
                  onChange={e => handleReducedDayOffChange(e.target.checked ? 0 : '')}
                  className="accent-blue-600"
                />
                {t('employees.reducedDayOff')}
              </label>
              {reducedDayOff !== '' && (
                <select
                  value={reducedDayOff}
                  onChange={e => handleReducedDayOffChange(Number(e.target.value))}
                  className="input mt-1"
                >
                  {WEEKDAYS.map(w => (
                    <option key={w.value} value={w.value}>{t(`employees.${w.key}`)}</option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="label">{t('employees.annualVacationDays')}</label>
              <input name="annual_vacation_days" type="number" defaultValue={30} step={0.5} min={0} className="input" />
            </div>
            <div>
              <label className="label">{t('employees.country')}</label>
              <select name="country_code" defaultValue="DE" className="input">
                {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">{t('employees.germanState')}</label>
              <select name="german_state" className="input">
                <option value="">– {t('common.none')} –</option>
                {GERMAN_STATES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 mt-1">{t('employees.germanStateHint')}</p>
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? t('common.saving') : t('common.save')}
              </button>
              <button type="button" className="btn-secondary" onClick={() => { setShowForm(false); resetHoursForm() }}>
                {t('common.cancel')}
              </button>
            </div>
          </form>
          {createMutation.isError && (
            <p className="mt-2 text-sm text-red-600 dark:text-red-400 hc:text-red-400">{t('common.errorSave')}</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div>
          <label className="label">{t('employees.searchLabel')}</label>
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('employees.searchPlaceholder')}
            className="input max-w-xs"
          />
        </div>
        <div>
          <label className="label">{t('employees.department')}</label>
          <select className="input" value={departmentFilter} onChange={e => setDepartmentFilter(e.target.value ? Number(e.target.value) : '')}>
            <option value="">{t('employees.filterAll')}</option>
            {departments.map(d => <option key={d.id} value={d.id}>{localizedName(d, i18n.language)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('employees.location')}</label>
          <select className="input" value={locationFilter} onChange={e => setLocationFilter(e.target.value ? Number(e.target.value) : '')}>
            <option value="">{t('employees.filterAll')}</option>
            {locations.map(l => <option key={l.id} value={l.id}>{localizedName(l, i18n.language)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('employees.role')}</label>
          <select className="input" value={roleFilter} onChange={e => setRoleFilter(e.target.value as UserRole | '')}>
            <option value="">{t('employees.filterAll')}</option>
            <option value="ADMIN">{t('enums.role.ADMIN')}</option>
            <option value="PLANNER">{t('enums.role.PLANNER')}</option>
            <option value="RESOURCE">{t('enums.role.RESOURCE')}</option>
          </select>
        </div>
        <div>
          <label className="label">{t('projects.status')}</label>
          <div className="flex rounded-lg border border-gray-300 dark:border-gray-600 hc:border-2 hc:border-white overflow-hidden">
            {(['', 'active', 'inactive'] as const).map(s => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === s
                    ? 'bg-blue-600 text-white hc:bg-blue-300 hc:text-black'
                    : 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 hc:bg-black hc:text-white hc:hover:bg-gray-800'
                }`}
              >
                {s === '' ? t('employees.filterAll') : s === 'active' ? t('employees.filterActive') : t('employees.filterInactive')}
              </button>
            ))}
          </div>
        </div>
        {hasActiveFilter && (
          <button className="btn-secondary" onClick={resetFilters}>{t('employees.resetFilters')}</button>
        )}
      </div>

      {isLoading ? (
        <div className="text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('name')}>{t('common.name')}{sortIndicator('name')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('department')}>{t('employees.department')}{sortIndicator('department')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('location')}>{t('employees.location')}{sortIndicator('location')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('role')}>{t('employees.role')}{sortIndicator('role')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('hours')}>h/{t('common.from').slice(0,1)}{sortIndicator('hours')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('status')}>{t('projects.status')}{sortIndicator('status')}</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {filteredEmployees.map((emp: EmployeeList) => (
                <tr key={emp.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                  <td className="px-4 py-3 font-medium text-gray-900 dark:text-gray-100 hc:text-white">
                    <Link to={`/employees/${emp.id}`} className="hover:text-blue-600 dark:hover:text-blue-400 hc:hover:text-blue-300">
                      {emp.last_name}, {emp.first_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{emp.department ? localizedName(emp.department, i18n.language) : '–'}</td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{emp.location ? localizedName(emp.location, i18n.language) : '–'}</td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{t(`enums.role.${emp.role}`)}</td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{emp.work_hours_per_week}h</td>
                  <td className="px-4 py-3">
                    <span className={emp.is_active ? 'badge-green' : 'badge-gray'}>
                      {emp.is_active ? t('common.active') : t('common.inactive')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link to={`/employees/${emp.id}`} className="text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline mr-4">
                      {t('common.details')}
                    </Link>
                    {emp.is_active ? (
                      <button
                        onClick={async () => {
                          if (await askConfirm(t('employees.deactivateConfirm', { name: emp.last_name })))
                            deactivateMutation.mutate(emp.id)
                        }}
                        className="text-red-500 dark:text-red-400 hc:text-red-400 hover:underline"
                      >
                        {t('employees.deactivate')}
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={async () => {
                            if (await askConfirm(t('employees.reactivateConfirm', { name: emp.last_name })))
                              reactivateMutation.mutate(emp.id)
                          }}
                          className="text-green-600 dark:text-green-400 hc:text-green-400 hover:underline mr-4"
                        >
                          {t('employees.reactivate')}
                        </button>
                        {isAdmin && (
                          <button
                            onClick={async () => {
                              if (await askConfirm(t('employees.deletePermanentlyConfirm', { name: emp.last_name })))
                                deletePermanentlyMutation.mutate(emp.id)
                            }}
                            className="text-red-700 dark:text-red-400 hc:text-red-400 hover:underline"
                          >
                            {t('employees.deletePermanently')}
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filteredEmployees.length === 0 && (
            <div className="px-4 py-8 text-center text-gray-500 dark:text-gray-400 hc:text-gray-200">
              {employees.length === 0 ? t('employees.noResults') : t('employees.noFilterResults')}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
