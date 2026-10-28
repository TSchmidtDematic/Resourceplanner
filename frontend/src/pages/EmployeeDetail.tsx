import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { employeeApi, masterApi, authApi } from '../api/endpoints'
import { useAuth } from '../contexts/AuthContext'
import { format, parseISO } from 'date-fns'
import { WEEKDAYS } from '../utils/weekdays'
import { GERMAN_STATES } from '../utils/germanStates'
import { EMPLOYEE_COUNTRIES } from '../utils/countries'
import { localizedName } from '../utils/localizedName'
import type { UserRole, GermanState, EmployeeCountry } from '../types'
import { notify } from '../components/shared/feedbackStore'

interface EditForm {
  first_name: string
  last_name: string
  email: string
  department_id: number | ''
  location_id: number | ''
  role: UserRole
  work_hours_per_week: number
  hours_per_day: number
  reduced_day_off: number | ''
  annual_vacation_days: number
  country_code: EmployeeCountry
  german_state: GermanState | ''
  is_active: boolean
}

function workDaysPerWeek(dayOff: number | '') {
  return dayOff === '' ? 5 : 4
}

export default function EmployeeDetail() {
  const { id } = useParams<{ id: string }>()
  const empId = Number(id)
  const qc = useQueryClient()
  const { user: currentUser } = useAuth()
  const isAdmin = currentUser?.role === 'ADMIN'
  const { t, i18n } = useTranslation()

  const { data: emp, isLoading } = useQuery({
    queryKey: ['employee', empId],
    queryFn: () => employeeApi.get(empId),
  })
  const { data: allSkills = [] } = useQuery({ queryKey: ['skills'], queryFn: masterApi.getSkills })
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: masterApi.getDepartments })
  const { data: locations = [] } = useQuery({ queryKey: ['locations'], queryFn: masterApi.getLocations })

  const [showSkillForm, setShowSkillForm] = useState(false)
  const [showPwForm, setShowPwForm] = useState(false)
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwError, setPwError] = useState('')
  const [pwSuccess, setPwSuccess] = useState(false)
  const [editForm, setEditForm] = useState<EditForm | null>(null)

  const updateMutation = useMutation({
    mutationFn: (d: EditForm) => employeeApi.update(empId, {
      ...d,
      department_id: d.department_id || undefined,
      location_id: d.location_id || undefined,
      reduced_day_off: d.reduced_day_off === '' ? null : d.reduced_day_off,
      german_state: d.german_state || null,
    } as any),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', empId] })
      qc.invalidateQueries({ queryKey: ['employees'] })
      qc.invalidateQueries({ queryKey: ['gantt'] })
      setEditForm(null)
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const setPasswordMutation = useMutation({
    mutationFn: (pw: string) => authApi.setPassword(empId, pw),
    onSuccess: () => { setPwSuccess(true); setNewPw(''); setConfirmPw(''); setPwError('') },
    onError: () => setPwError(t('common.errorSave')),
  })

  const addSkillMutation = useMutation({
    mutationFn: (d: any) => employeeApi.addSkill(empId, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employee', empId] }); setShowSkillForm(false) },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })
  const removeSkillMutation = useMutation({
    mutationFn: (sid: number) => employeeApi.removeSkill(empId, sid),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['employee', empId] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  if (isLoading) return <div className="p-8 text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>
  if (!emp) return <div className="p-8 text-red-500 dark:text-red-400 hc:text-red-400">{t('employees.notFound')}</div>

  function startEdit() {
    if (!emp) return
    setEditForm({
      first_name: emp.first_name,
      last_name: emp.last_name,
      email: emp.email,
      department_id: emp.department?.id ?? '',
      location_id: emp.location?.id ?? '',
      role: emp.role,
      work_hours_per_week: emp.work_hours_per_week,
      hours_per_day: emp.hours_per_day,
      reduced_day_off: emp.reduced_day_off ?? '',
      annual_vacation_days: emp.annual_vacation_days,
      country_code: emp.country_code,
      german_state: emp.german_state ?? '',
      is_active: emp.is_active,
    })
  }

  function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (editForm) updateMutation.mutate(editForm)
  }

  function handleWeeklyChange(v: number) {
    if (!editForm) return
    const days = workDaysPerWeek(editForm.reduced_day_off)
    setEditForm({ ...editForm, work_hours_per_week: v, hours_per_day: Math.round((v / days) * 100) / 100 })
  }
  function handleDailyChange(v: number) {
    if (!editForm) return
    const days = workDaysPerWeek(editForm.reduced_day_off)
    setEditForm({ ...editForm, hours_per_day: v, work_hours_per_week: Math.round(v * days * 100) / 100 })
  }
  function handleReducedDayOffChange(v: number | '') {
    if (!editForm) return
    const days = workDaysPerWeek(v)
    setEditForm({ ...editForm, reduced_day_off: v, work_hours_per_week: Math.round(editForm.hours_per_day * days * 100) / 100 })
  }

  const handleAddSkill = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    addSkillMutation.mutate({
      skill_id: Number(fd.get('skill_id')),
      valid_until: fd.get('valid_until') || undefined,
      notes: fd.get('notes') || undefined,
    })
  }

  function handleSetPassword(e: React.FormEvent) {
    e.preventDefault()
    setPwError(''); setPwSuccess(false)
    if (newPw.length < 8 || !/[a-zA-Z]/.test(newPw) || !/[0-9]/.test(newPw)) {
      setPwError(t('auth.passwordMinHint')); return
    }
    if (newPw !== confirmPw) { setPwError(t('auth.passwordMismatch')); return }
    setPasswordMutation.mutate(newPw)
  }

  const assignedSkillIds = new Set(emp.skills.map(s => s.skill_id))
  const availableSkills = allSkills.filter(s => !assignedSkillIds.has(s.id))

  return (
    <div className="p-8">
      <div className="flex items-center gap-4 mb-6">
        <Link to="/employees" className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white">{t('common.back')}</Link>
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">
          {emp.last_name}, {emp.first_name}
        </h2>
        <span className={emp.is_active ? 'badge-green' : 'badge-gray'}>
          {emp.is_active ? t('common.active') : t('common.inactive')}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Master data */}
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{t('employees.masterData')}</h3>
            {!editForm && (
              <button className="text-xs btn-secondary py-1" onClick={startEdit}>
                {t('common.edit')}
              </button>
            )}
          </div>

          {editForm ? (
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="label">{t('employees.firstName')}</label>
                <input
                  required
                  value={editForm.first_name}
                  onChange={e => setEditForm({ ...editForm, first_name: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('employees.lastName')}</label>
                <input
                  required
                  value={editForm.last_name}
                  onChange={e => setEditForm({ ...editForm, last_name: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('employees.email')}</label>
                <input
                  type="email"
                  required
                  value={editForm.email}
                  onChange={e => setEditForm({ ...editForm, email: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('employees.department')}</label>
                <select
                  value={editForm.department_id}
                  onChange={e => setEditForm({ ...editForm, department_id: Number(e.target.value) || '' })}
                  className="input text-sm"
                >
                  <option value="">– {t('common.none')} –</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{localizedName(d, i18n.language)}</option>)}
                </select>
              </div>
              <div>
                <label className="label">{t('employees.location')}</label>
                <select
                  value={editForm.location_id}
                  onChange={e => setEditForm({ ...editForm, location_id: Number(e.target.value) || '' })}
                  className="input text-sm"
                >
                  <option value="">– {t('common.none')} –</option>
                  {locations.map(l => <option key={l.id} value={l.id}>{localizedName(l, i18n.language)}</option>)}
                </select>
              </div>
              <div>
                <label className="label">{t('employees.role')}</label>
                <select
                  value={editForm.role}
                  onChange={e => setEditForm({ ...editForm, role: e.target.value as UserRole })}
                  disabled={!isAdmin}
                  className="input text-sm"
                >
                  <option value="RESOURCE">{t('enums.role.RESOURCE')}</option>
                  <option value="PLANNER">{t('enums.role.PLANNER')}</option>
                  <option value="ADMIN">{t('enums.role.ADMIN')}</option>
                </select>
              </div>
              <div>
                <label className="label">{t('employees.workHours')}</label>
                <input
                  type="number"
                  step={0.5}
                  value={editForm.work_hours_per_week}
                  onChange={e => handleWeeklyChange(Number(e.target.value))}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('employees.hoursPerDay')}</label>
                <input
                  type="number"
                  step={0.1}
                  value={editForm.hours_per_day}
                  onChange={e => handleDailyChange(Number(e.target.value))}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.reduced_day_off !== ''}
                    onChange={e => handleReducedDayOffChange(e.target.checked ? 0 : '')}
                    className="accent-blue-600"
                  />
                  {t('employees.reducedDayOff')}
                </label>
                {editForm.reduced_day_off !== '' && (
                  <select
                    value={editForm.reduced_day_off}
                    onChange={e => handleReducedDayOffChange(Number(e.target.value))}
                    className="input text-sm mt-1"
                  >
                    {WEEKDAYS.map(w => (
                      <option key={w.value} value={w.value}>{t(`employees.${w.key}`)}</option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="label">{t('employees.annualVacationDays')}</label>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  value={editForm.annual_vacation_days}
                  onChange={e => setEditForm({ ...editForm, annual_vacation_days: Number(e.target.value) })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('employees.country')}</label>
                <select
                  value={editForm.country_code}
                  onChange={e => setEditForm({ ...editForm, country_code: e.target.value as EmployeeCountry })}
                  className="input text-sm"
                >
                  {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="label">{t('employees.germanState')}</label>
                <select
                  value={editForm.german_state}
                  onChange={e => setEditForm({ ...editForm, german_state: e.target.value as GermanState | '' })}
                  className="input text-sm"
                >
                  <option value="">– {t('common.none')} –</option>
                  {GERMAN_STATES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
                <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 mt-1">{t('employees.germanStateHint')}</p>
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.is_active}
                  onChange={e => setEditForm({ ...editForm, is_active: e.target.checked })}
                  className="accent-blue-600"
                />
                {t('common.active')}
              </label>

              {updateMutation.isError && (
                <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400">{t('common.errorSave')}</p>
              )}

              <div className="flex gap-2 pt-1">
                <button type="submit" className="btn-primary py-1 text-xs" disabled={updateMutation.isPending}>
                  {updateMutation.isPending ? t('common.saving') : t('common.save')}
                </button>
                <button type="button" className="btn-secondary py-1 text-xs" onClick={() => setEditForm(null)}>
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          ) : (
            <dl className="space-y-3 text-sm">
              <Row label={t('employees.firstName')} value={emp.first_name} />
              <Row label={t('employees.lastName')} value={emp.last_name} />
              <Row label={t('employees.emailLabel')} value={emp.email} />
              <Row label={t('employees.department')} value={emp.department ? localizedName(emp.department, i18n.language) : '–'} />
              <Row label={t('employees.location')} value={emp.location ? localizedName(emp.location, i18n.language) : '–'} />
              <Row label={t('employees.roleLabel')} value={t(`enums.role.${emp.role}`)} />
              <Row label={t('employees.workHoursLabel')} value={t('employees.workHoursValue', { hours: emp.work_hours_per_week })} />
              <Row label={t('employees.hoursPerDayLabel')} value={t('employees.hoursPerDayValue', { hours: emp.hours_per_day })} />
              {emp.reduced_day_off != null && (
                <Row
                  label={t('employees.reducedDayOffLabel')}
                  value={t('employees.reducedDayOffValue', {
                    day: t(`employees.${WEEKDAYS.find(w => w.value === emp.reduced_day_off)?.key}`),
                  })}
                />
              )}
              <Row label={t('employees.country')} value={EMPLOYEE_COUNTRIES.find(c => c.value === emp.country_code)?.label ?? emp.country_code} />
              {emp.german_state && (
                <Row label={t('employees.germanState')} value={GERMAN_STATES.find(s => s.value === emp.german_state)?.label ?? emp.german_state} />
              )}
            </dl>
          )}
        </div>

        {/* Qualifications */}
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{t('employees.qualifications')}</h3>
            <button className="text-xs btn-secondary py-1" onClick={() => setShowSkillForm(s => !s)}>
              + {t('common.add')}
            </button>
          </div>
          {showSkillForm && (
            <form onSubmit={handleAddSkill} className="mb-4 space-y-2 p-3 bg-gray-50 dark:bg-gray-800 hc:bg-black hc:border hc:border-white rounded-lg">
              <select name="skill_id" required className="input text-xs">
                <option value="">{t('employees.selectSkill')}</option>
                {availableSkills.map(s => (
                  <option key={s.id} value={s.id}>
                    [{t(`enums.skillCategory.${s.category}`)}] {localizedName(s, i18n.language)}{s.requires_annual_training ? ` — ${t('masterData.annualBadge')}` : ''}
                  </option>
                ))}
              </select>
              <input name="valid_until" type="date" placeholder={t('employees.validUntilDate')} className="input text-xs" />
              <input name="notes" placeholder={t('common.notes')} className="input text-xs" />
              <div className="flex gap-2">
                <button type="submit" className="btn-primary py-1 text-xs">{t('common.save')}</button>
                <button type="button" className="btn-secondary py-1 text-xs" onClick={() => setShowSkillForm(false)}>{t('common.cancel')}</button>
              </div>
            </form>
          )}
          <div className="space-y-2">
            {emp.skills.length === 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('employees.noSkills')}</p>
            )}
            {emp.skills.map(es => (
              <div key={es.id} className="flex justify-between items-start text-sm">
                <div>
                  <span className="font-medium text-gray-800 dark:text-gray-200 hc:text-white">{localizedName(es.skill, i18n.language)}</span>
                  {es.skill.requires_annual_training && (
                    <span className="badge-blue ml-2 text-xs">{t('masterData.annualBadge')}</span>
                  )}
                  {es.valid_until && (
                    <span className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 ml-2">
                      {t('employees.validUntil', { date: format(parseISO(es.valid_until), 'dd.MM.yyyy') })}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => removeSkillMutation.mutate(es.id)}
                  className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs ml-2"
                >✕</button>
              </div>
            ))}
          </div>
        </div>

      </div>

      {/* Credentials — admin only */}
      {isAdmin && (
        <div className="mt-6 card max-w-sm">
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{t('auth.setPasswordTitle')}</h3>
            <button
              className="text-xs btn-secondary py-1"
              onClick={() => { setShowPwForm(s => !s); setPwError(''); setPwSuccess(false) }}
            >
              {showPwForm ? t('common.cancel') : t('auth.setPassword')}
            </button>
          </div>

          {!showPwForm && (
            <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">
              {t('auth.setPasswordHint')}
            </p>
          )}

          {showPwForm && (
            <form onSubmit={handleSetPassword} className="space-y-3">
              <div>
                <label className="label">{t('auth.newPassword')}</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPw}
                  onChange={e => setNewPw(e.target.value)}
                  placeholder={t('auth.newPasswordPlaceholder')}
                  className="input"
                  autoComplete="new-password"
                />
              </div>
              <div>
                <label className="label">{t('auth.confirmPassword')}</label>
                <input
                  type="password"
                  required
                  value={confirmPw}
                  onChange={e => setConfirmPw(e.target.value)}
                  placeholder={t('auth.confirmPasswordPlaceholder')}
                  className="input"
                  autoComplete="new-password"
                />
              </div>
              {pwError && (
                <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400">{pwError}</p>
              )}
              {pwSuccess && (
                <p className="text-sm text-green-600 dark:text-green-400 hc:text-green-400">{t('auth.setPasswordSuccess')}</p>
              )}
              <button
                type="submit"
                className="btn-primary w-full justify-center"
                disabled={setPasswordMutation.isPending}
              >
                {setPasswordMutation.isPending ? t('auth.settingPassword') : t('auth.setPasswordButton')}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-gray-500 dark:text-gray-400 hc:text-gray-300 w-28 shrink-0">{label}</dt>
      <dd className="text-gray-900 dark:text-gray-100 hc:text-white font-medium">{value}</dd>
    </div>
  )
}
