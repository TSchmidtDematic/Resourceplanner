import { useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { projectApi, bookingApi, masterApi, equipmentApi, changeRequestApi } from '../api/endpoints'
import { ProjectStatusBadge, BookingTypeBadge, EquipmentStatusBadge } from '../components/shared/StatusBadge'
import BookingModal from '../components/gantt/BookingModal'
import BookingHistoryList from '../components/gantt/BookingHistoryList'
import NotifyProjectModal, { type EmployeeBookingGroup } from '../components/gantt/NotifyProjectModal'
import { useAuth } from '../contexts/AuthContext'
import { localizedName } from '../utils/localizedName'
import { format, parseISO, addDays } from 'date-fns'
import type { Booking, Project, PSPElement, Equipment, ChangeRequest, ChangeRequestType } from '../types'
import { askConfirm, notify } from '../components/shared/feedbackStore'
import { ArchiveBoxIcon, ArrowUpTrayIcon, CalendarIcon, EnvelopeIcon } from '@heroicons/react/24/outline'

const STATUS_OPTIONS = ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const

interface EditForm {
  name: string
  client_name: string
  client_contact: string
  address: string
  country: string
  machine_type_id: number | ''
  machine_count: number
  load_handling_device_id: number | ''
  start_date: string
  end_date: string
  weekend_work_allowed: boolean
  notes: string
}

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>()
  const projectId = Number(id)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const canEdit = user?.role !== 'RESOURCE'

  const { data: project, isLoading } = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => projectApi.get(projectId),
  })

  const { data: bookings = [] } = useQuery({
    queryKey: ['bookings', { project_id: projectId }],
    queryFn: () => bookingApi.list({ project_id: projectId }),
    enabled: !!project,
  })

  const { data: machineTypes = [] } = useQuery({
    queryKey: ['machine-types'],
    queryFn: masterApi.getMachineTypes,
  })

  const { data: lhds = [] } = useQuery({
    queryKey: ['lhds'],
    queryFn: masterApi.getLHDs,
  })

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: masterApi.getDepartments,
  })

  const { data: equipment = [] } = useQuery({
    queryKey: ['equipment', { project_id: projectId }],
    queryFn: () => equipmentApi.list({ project_id: projectId }),
    enabled: !!project,
  })

  const { data: changeRequests = [] } = useQuery({
    queryKey: ['change-requests', projectId],
    queryFn: () => changeRequestApi.list(projectId),
    enabled: !!project,
  })

  const unassignEquipmentMutation = useMutation({
    mutationFn: (id: number) => equipmentApi.update(id, { assigned_project_id: null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['equipment'] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const [notifyModalOpen, setNotifyModalOpen] = useState(false)
  const [editForm, setEditForm] = useState<EditForm | null>(null)
  const [editBooking, setEditBooking] = useState<Booking | undefined>()
  const [bookingModalOpen, setBookingModalOpen] = useState(false)

  function handleEditBooking(booking: Booking) {
    setEditBooking(booking)
    setBookingModalOpen(true)
  }

  function handleNewBooking() {
    setEditBooking(undefined)
    setBookingModalOpen(true)
  }

  function handleCloseBookingModal() {
    setBookingModalOpen(false)
    qc.invalidateQueries({ queryKey: ['bookings', { project_id: projectId }] })
  }

  const notifyGroups: EmployeeBookingGroup[] = Object.values(
    bookings
      .filter(b => b.booking_type === 'HARD' && b.employee_id && b.employee)
      .reduce<Record<number, EmployeeBookingGroup>>((acc, b) => {
        const emp = b.employee!
        if (!acc[emp.id]) {
          acc[emp.id] = { employeeId: emp.id, employeeName: `${emp.first_name} ${emp.last_name}`, email: emp.email, countryCode: emp.location?.country_code, bookings: [] }
        }
        acc[emp.id].bookings.push({ startDate: b.start_date, endDate: b.end_date, bookingType: b.booking_type, hoursPerDay: b.hours_per_day })
        return acc
      }, {})
  )

  // Verbuchte Stunden je PSP-Element — nur Buchungen mit zugeteiltem Mitarbeiter zählen,
  // berechnet aus Stunden/Tag × Werktage (Mo–Fr, ohne Feiertage), analog zur Anzeige im Gantt-Chart.
  const bookedHoursByPsp = new Map<number, number>()
  for (const b of bookings) {
    if (!b.psp_element_id || !b.employee_id) continue
    let workDays = 0
    let cur = parseISO(b.start_date)
    const endDt = parseISO(b.end_date)
    while (cur <= endDt) {
      if (cur.getDay() !== 0 && cur.getDay() !== 6) workDays++
      cur = addDays(cur, 1)
    }
    bookedHoursByPsp.set(b.psp_element_id, (bookedHoursByPsp.get(b.psp_element_id) ?? 0) + b.hours_per_day * workDays)
  }

  // Genehmigte VR/CR-Stunden je PSP-Element — fließen dynamisch als Zuschlag ins
  // Budget ein (siehe dashboard.py/reports.py), ohne psp.budget_hours zu verändern.
  const approvedHoursByPsp = new Map<number, number>()
  for (const cr of changeRequests) {
    if (!cr.is_approved) continue
    approvedHoursByPsp.set(cr.psp_element_id, (approvedHoursByPsp.get(cr.psp_element_id) ?? 0) + cr.total_hours)
  }

  const regeneratePSP = useMutation({
    mutationFn: () => projectApi.regeneratePSP(projectId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project', projectId] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const [showAddPsp, setShowAddPsp] = useState(false)
  const [pspEditingId, setPspEditingId] = useState<number | null>(null)
  const [pspEditForm, setPspEditForm] = useState<{ code: string; description: string } | null>(null)

  const addPspMutation = useMutation({
    mutationFn: (d: { code: string; description?: string; trade_id?: string; budget_hours?: number }) => projectApi.addPSP(projectId, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['project', projectId] }); setShowAddPsp(false) },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })
  // Für "Bearbeiten" (Code/Name) — schließt den Bearbeitungsmodus nach dem Speichern
  const updatePspMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: { code: string; description?: string; trade_id?: string; budget_hours?: number } }) =>
      projectApi.updatePSP(projectId, id, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['project', projectId] }); setPspEditingId(null) },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })
  // Für das direkte Budget-Feld — unabhängig vom Bearbeitungsmodus, kein Schließen einer offenen Zeile
  const updateBudgetMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: { code: string; description?: string; trade_id?: string; budget_hours?: number } }) =>
      projectApi.updatePSP(projectId, id, d),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project', projectId] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })
  const deletePspMutation = useMutation({
    mutationFn: (id: number) => projectApi.deletePSP(projectId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project', projectId] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('projects.pspDeleteError')),
  })

  function startPspEdit(psp: PSPElement) {
    setPspEditingId(psp.id)
    setPspEditForm({ code: psp.code, description: psp.description ?? '' })
  }
  function savePspEdit(psp: PSPElement) {
    if (!pspEditForm) return
    updatePspMutation.mutate({
      id: psp.id,
      d: {
        code: pspEditForm.code,
        description: pspEditForm.description || undefined,
        trade_id: psp.trade_id,
        budget_hours: psp.budget_hours,
      },
    })
  }
  function handleSaveBudget(psp: PSPElement, value: string) {
    const budget = value === '' ? undefined : Number(value)
    if ((budget ?? null) === (psp.budget_hours ?? null)) return
    updateBudgetMutation.mutate({
      id: psp.id,
      d: { code: psp.code, description: psp.description, trade_id: psp.trade_id, budget_hours: budget },
    })
  }
  function handleAddPsp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    addPspMutation.mutate({
      code: fd.get('code') as string,
      description: fd.get('description') as string || undefined,
      trade_id: fd.get('trade_id') as string || undefined,
      budget_hours: fd.get('budget_hours') ? Number(fd.get('budget_hours')) : undefined,
    })
  }

  // ─── VR/CR (Variance Request / Change Request) ───────────────────────────
  interface CrForm {
    psp_element_id: number | ''
    department_id: number | ''
    type: ChangeRequestType
    number: string
    vr_number: string
    description: string
    hours: number | ''
    persons: number
    hourly_rate: number | ''
    comment: string
    is_approved: boolean
    is_rejected: boolean
  }
  const emptyCrForm: CrForm = {
    psp_element_id: '', department_id: '', type: 'VR', number: '', vr_number: '', description: '',
    hours: '', persons: 1, hourly_rate: '', comment: '', is_approved: false, is_rejected: false,
  }
  const [showCrForm, setShowCrForm] = useState(false)
  const [crEditingId, setCrEditingId] = useState<number | null>(null)
  const [crForm, setCrForm] = useState<CrForm>(emptyCrForm)

  type CrPayload = Omit<ChangeRequest, 'id' | 'project_id' | 'created_at' | 'total_hours' | 'total_cost'>

  const addCrMutation = useMutation({
    mutationFn: (d: CrPayload) => changeRequestApi.create(projectId, d),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['change-requests', projectId] })
      setShowCrForm(false)
      setCrForm(emptyCrForm)
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })
  const updateCrMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: CrPayload }) => changeRequestApi.update(projectId, id, d),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['change-requests', projectId] })
      setShowCrForm(false)
      setCrEditingId(null)
      setCrForm(emptyCrForm)
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })
  const deleteCrMutation = useMutation({
    mutationFn: (id: number) => changeRequestApi.delete(projectId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['change-requests', projectId] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  function startCrEdit(cr: ChangeRequest) {
    setCrEditingId(cr.id)
    setCrForm({
      psp_element_id: cr.psp_element_id,
      department_id: cr.department_id ?? '',
      type: cr.type,
      number: cr.number,
      vr_number: cr.vr_number ?? '',
      description: cr.description,
      hours: cr.hours,
      persons: cr.persons,
      hourly_rate: cr.hourly_rate,
      comment: cr.comment ?? '',
      is_approved: cr.is_approved,
      is_rejected: cr.is_rejected,
    })
    setShowCrForm(true)
  }

  // Stundensatz aus dem in Stammdaten gepflegten Abteilungs-Satz vorbelegen —
  // bleibt danach frei editierbar, falls im Einzelfall ein anderer Satz gilt.
  function handleCrDepartmentChange(value: string) {
    const departmentId = value ? Number(value) : ''
    const dept = departments.find(d => d.id === departmentId)
    setCrForm({
      ...crForm,
      department_id: departmentId,
      hourly_rate: dept?.hourly_rate ?? crForm.hourly_rate,
    })
  }

  function cancelCrForm() {
    setShowCrForm(false)
    setCrEditingId(null)
    setCrForm(emptyCrForm)
  }

  function handleCrSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (crForm.psp_element_id === '' || crForm.hours === '' || crForm.hourly_rate === '') return
    const payload: CrPayload = {
      psp_element_id: Number(crForm.psp_element_id),
      department_id: crForm.department_id === '' ? undefined : Number(crForm.department_id),
      type: crForm.type,
      number: crForm.number,
      vr_number: crForm.vr_number || undefined,
      description: crForm.description,
      hours: Number(crForm.hours),
      persons: crForm.persons,
      hourly_rate: Number(crForm.hourly_rate),
      comment: crForm.comment || undefined,
      is_approved: crForm.is_approved,
      is_rejected: crForm.is_rejected,
    }
    if (crEditingId != null) updateCrMutation.mutate({ id: crEditingId, d: payload })
    else addCrMutation.mutate(payload)
  }

  // Schnelles Umschalten von Genehmigt/Abgelehnt direkt in der Tabelle, ohne das
  // Formular zu öffnen — die beiden Flags schließen sich gegenseitig aus.
  function toggleCrFlag(cr: ChangeRequest, flag: 'is_approved' | 'is_rejected') {
    const turningOn = !cr[flag]
    const { id: _id, project_id: _projectId, created_at: _createdAt, total_hours: _totalHours, total_cost: _totalCost, ...rest } = cr
    updateCrMutation.mutate({
      id: cr.id,
      d: {
        ...rest,
        is_approved: flag === 'is_approved' ? turningOn : (turningOn ? false : cr.is_approved),
        is_rejected: flag === 'is_rejected' ? turningOn : (turningOn ? false : cr.is_rejected),
      },
    })
  }

  const updateStatus = useMutation({
    mutationFn: (status: string) => projectApi.update(projectId, { status } as any),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project', projectId] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const archiveMutation = useMutation({
    mutationFn: (archived: boolean) => projectApi.update(projectId, { is_archived: archived }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project', projectId] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const updateMutation = useMutation({
    mutationFn: (d: EditForm) => projectApi.update(projectId, {
      ...d,
      client_name: d.client_name || undefined,
      client_contact: d.client_contact || undefined,
      address: d.address || undefined,
      country: d.country || undefined,
      machine_type_id: d.machine_type_id === '' ? undefined : d.machine_type_id,
      load_handling_device_id: d.load_handling_device_id === '' ? undefined : d.load_handling_device_id,
      start_date: d.start_date || undefined,
      end_date: d.end_date || undefined,
      notes: d.notes || undefined,
    } as any),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project', projectId] })
      qc.invalidateQueries({ queryKey: ['projects'] })
      setEditForm(null)
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const deleteMutation = useMutation({
    mutationFn: () => projectApi.delete(projectId),
    onSuccess: () => navigate('/projects'),
    onError: (err: any) => {
      notify(err?.response?.data?.detail || t('projects.deleteError'))
    },
  })

  function startEdit() {
    if (!project) return
    setEditForm({
      name: project.name,
      client_name: project.client_name ?? '',
      client_contact: project.client_contact ?? '',
      address: project.address ?? '',
      country: project.country ?? '',
      machine_type_id: project.machine_type?.id ?? '',
      machine_count: project.machine_count,
      load_handling_device_id: project.load_handling_device?.id ?? '',
      start_date: project.start_date ?? '',
      end_date: project.end_date ?? '',
      weekend_work_allowed: project.weekend_work_allowed,
      notes: project.notes ?? '',
    })
  }

  function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (editForm) updateMutation.mutate(editForm)
  }

  if (isLoading) return <div className="p-8 text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>
  if (!project) return <div className="p-8 text-red-500 dark:text-red-400 hc:text-red-400">{t('projects.notFound')}</div>

  return (
    <div className="p-8">
      <div className="flex items-center gap-4 mb-6 flex-wrap">
        <Link to="/projects" className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white">{t('common.back')}</Link>
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{project.name}</h2>
        <span className="font-mono text-gray-500 dark:text-gray-400 hc:text-gray-300 text-sm">{project.project_number}</span>
        <ProjectStatusBadge status={project.status} />
        {project.is_archived && <span className="badge-gray text-xs"><ArchiveBoxIcon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" />{t('projects.archived')}</span>}
        {canEdit && (
          <div className="ml-auto flex items-center gap-3">
            <button
              className="btn-secondary"
              onClick={() => archiveMutation.mutate(!project.is_archived)}
              disabled={archiveMutation.isPending}
            >
              {project.is_archived
                ? <><ArrowUpTrayIcon className="w-4 h-4" aria-hidden="true" />{t('projects.unarchive')}</>
                : <><ArchiveBoxIcon className="w-4 h-4" aria-hidden="true" />{t('projects.archive')}</>}
            </button>
            <button
              className="btn-secondary"
              onClick={() => setNotifyModalOpen(true)}
              title={t('projects.notifyAll')}
            >
              <EnvelopeIcon className="w-4 h-4" aria-hidden="true" />{t('projects.notifyAll')}
            </button>
            <button
              className="text-red-600 hover:underline text-sm dark:text-red-400 hc:text-red-400"
              onClick={async () => {
                if (await askConfirm(t('projects.deleteConfirm', { name: project.name })))
                  deleteMutation.mutate()
              }}
              disabled={deleteMutation.isPending}
            >
              {t('projects.delete')}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{t('projects.name')}</h3>
            {canEdit && !editForm && (
              <button className="text-xs btn-secondary py-1" onClick={startEdit}>
                {t('common.edit')}
              </button>
            )}
          </div>

          {editForm ? (
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="label">{t('projects.name')}</label>
                <input
                  required
                  value={editForm.name}
                  onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('projects.client')}</label>
                <input
                  value={editForm.client_name}
                  onChange={e => setEditForm({ ...editForm, client_name: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('projects.clientContact')}</label>
                <input
                  value={editForm.client_contact}
                  onChange={e => setEditForm({ ...editForm, client_contact: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('projects.address')}</label>
                <input
                  value={editForm.address}
                  onChange={e => setEditForm({ ...editForm, address: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('projects.country')}</label>
                <input
                  value={editForm.country}
                  onChange={e => setEditForm({ ...editForm, country: e.target.value })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('projects.machineType')}</label>
                <select
                  value={editForm.machine_type_id}
                  onChange={e => setEditForm({ ...editForm, machine_type_id: Number(e.target.value) || '' })}
                  className="input text-sm"
                >
                  <option value="">– {t('common.none')} –</option>
                  {machineTypes.map(mt => (
                    <option key={mt.id} value={mt.id}>{mt.model_code} ({mt.category})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">{t('projects.machineCount')}</label>
                <input
                  type="number"
                  min={1}
                  value={editForm.machine_count}
                  onChange={e => setEditForm({ ...editForm, machine_count: Number(e.target.value) })}
                  className="input text-sm"
                />
              </div>
              <div>
                <label className="label">{t('projects.lamType')}</label>
                <select
                  value={editForm.load_handling_device_id}
                  onChange={e => setEditForm({ ...editForm, load_handling_device_id: Number(e.target.value) || '' })}
                  className="input text-sm"
                >
                  <option value="">– {t('common.none')} –</option>
                  {lhds.map(l => (
                    <option key={l.id} value={l.id}>{localizedName(l, i18n.language)}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">{t('projects.start')}</label>
                  <input
                    type="date"
                    value={editForm.start_date}
                    onChange={e => setEditForm({ ...editForm, start_date: e.target.value })}
                    className="input text-sm"
                  />
                </div>
                <div>
                  <label className="label">{t('projects.end')}</label>
                  <input
                    type="date"
                    value={editForm.end_date}
                    min={editForm.start_date || undefined}
                    onChange={e => setEditForm({ ...editForm, end_date: e.target.value })}
                    className="input text-sm"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.weekend_work_allowed}
                  onChange={e => setEditForm({ ...editForm, weekend_work_allowed: e.target.checked })}
                  className="accent-blue-600"
                />
                {t('projects.weekendWork')}
              </label>
              <div>
                <label className="label">{t('common.notes')}</label>
                <textarea
                  value={editForm.notes}
                  onChange={e => setEditForm({ ...editForm, notes: e.target.value })}
                  rows={2}
                  className="input text-sm resize-none"
                />
              </div>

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
              <Row label={t('projects.client')} value={project.client_name ?? '–'} />
              <Row label={t('projects.clientContact')} value={project.client_contact ?? '–'} />
              <Row label={t('projects.address')} value={project.address ?? '–'} />
              <Row label={t('projects.country')} value={project.country ?? '–'} />
              <Row label={t('projects.machineType')} value={project.machine_type?.model_code ?? '–'} />
              <Row label={t('projects.machineCount')} value={String(project.machine_count)} />
              <Row label={t('projects.lamType')} value={project.load_handling_device ? localizedName(project.load_handling_device, i18n.language) : '–'} />
              <Row
                label={`${t('common.from')} / ${t('common.to')}`}
                value={`${project.start_date ? format(parseISO(project.start_date), 'dd.MM.yyyy') : '?'} – ${project.end_date ? format(parseISO(project.end_date), 'dd.MM.yyyy') : '?'}`}
              />
              <Row label={t('projects.weekendWork')} value={project.weekend_work_allowed ? t('common.yes') : t('common.no')} />
            </dl>
          )}

          <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800">
            <label className="label">{t('projects.changeStatus')}</label>
            {canEdit ? (
              <select
                className="input"
                value={project.status}
                onChange={e => updateStatus.mutate(e.target.value)}
              >
                {STATUS_OPTIONS.map(s => (
                  <option key={s} value={s}>{t(`enums.projectStatus.${s}`)}</option>
                ))}
              </select>
            ) : (
              <ProjectStatusBadge status={project.status} />
            )}
          </div>
        </div>

        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{t('projects.pspElements')}</h3>
            {canEdit && (
              <div className="flex gap-2">
                <button
                  className="btn-secondary text-xs py-1"
                  onClick={() => setShowAddPsp(s => !s)}
                >
                  + {t('common.add')}
                </button>
                <button
                  className="btn-secondary text-xs py-1"
                  onClick={async () => {
                    if (await askConfirm(t('projects.regeneratePSPConfirm')))
                      regeneratePSP.mutate()
                  }}
                  disabled={regeneratePSP.isPending}
                >
                  {t('projects.regeneratePSP')}
                </button>
              </div>
            )}
          </div>

          {canEdit && showAddPsp && (
            <form onSubmit={handleAddPsp} className="mb-4 space-y-2 p-3 bg-gray-50 dark:bg-gray-800 hc:bg-black hc:border hc:border-white rounded-lg">
              <input name="code" required placeholder={t('projects.pspCode')} className="input text-xs font-mono" />
              <input name="description" placeholder={t('common.description')} className="input text-xs" />
              <input name="trade_id" placeholder={t('projects.pspTrade')} className="input text-xs" />
              <input name="budget_hours" type="number" step={0.5} placeholder={t('projects.pspBudget')} className="input text-xs" />
              <div className="flex gap-2">
                <button type="submit" className="btn-primary py-1 text-xs" disabled={addPspMutation.isPending}>
                  {t('common.save')}
                </button>
                <button type="button" className="btn-secondary py-1 text-xs" onClick={() => setShowAddPsp(false)}>
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          )}

          {project.psp_elements.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('projects.noPSP')}</p>
          ) : (
            <table className="w-full text-xs border-collapse">
              <tbody>
                {project.psp_elements.map(psp => {
                  const isEditing = canEdit && pspEditingId === psp.id
                  const booked = bookedHoursByPsp.get(psp.id) ?? 0
                  const approvedCrHours = approvedHoursByPsp.get(psp.id) ?? 0
                  const effectiveBudget = psp.budget_hours != null || approvedCrHours !== 0
                    ? (psp.budget_hours ?? 0) + approvedCrHours
                    : null
                  const overBudget = effectiveBudget != null && booked > effectiveBudget
                  return (
                    <tr key={psp.id} className="border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
                      <td className="py-1.5 pr-2 align-middle whitespace-nowrap">
                        {isEditing ? (
                          <input
                            className="input text-xs font-mono"
                            value={pspEditForm!.code}
                            onChange={e => setPspEditForm({ ...pspEditForm!, code: e.target.value })}
                          />
                        ) : (
                          <code className="text-xs text-gray-700 bg-gray-100 dark:bg-gray-800 dark:text-gray-300 hc:bg-black hc:text-white hc:border hc:border-white px-2 py-0.5 rounded">{psp.code}</code>
                        )}
                      </td>
                      <td className="py-1.5 pr-2 align-middle w-full">
                        {isEditing ? (
                          <input
                            className="input text-xs w-full"
                            value={pspEditForm!.description}
                            onChange={e => setPspEditForm({ ...pspEditForm!, description: e.target.value })}
                          />
                        ) : (
                          <span className="block text-sm text-gray-600 dark:text-gray-400 hc:text-gray-200 max-w-xs truncate">{psp.description}</span>
                        )}
                      </td>
                      <td className="py-1.5 pr-2 align-middle whitespace-nowrap">
                        {canEdit ? (
                          // Budget ist immer direkt editierbar, unabhängig vom Bearbeiten-Modus
                          <input
                            key={`budget-${psp.id}-${psp.budget_hours ?? ''}`}
                            className="input text-xs w-20"
                            type="number"
                            step={0.5}
                            placeholder={t('projects.pspBudget')}
                            defaultValue={psp.budget_hours ?? ''}
                            onBlur={e => handleSaveBudget(psp, e.target.value)}
                          />
                        ) : (
                          <span className="text-xs text-gray-600 dark:text-gray-400 hc:text-gray-200">{psp.budget_hours ?? '–'}</span>
                        )}
                      </td>
                      <td className="py-1.5 pr-2 align-middle whitespace-nowrap">
                        <span
                          className={`block text-xs ${overBudget ? 'text-red-600 dark:text-red-400 hc:text-red-400 font-medium' : 'text-gray-500 dark:text-gray-400 hc:text-gray-300'}`}
                          title={t('projects.pspBookedHint')}
                        >
                          {effectiveBudget != null
                            ? t('projects.pspBookedOfBudget', { booked: Math.round(booked * 10) / 10, budget: Math.round(effectiveBudget * 10) / 10 })
                            : t('projects.pspBookedHours', { booked: Math.round(booked * 10) / 10 })}
                        </span>
                        {approvedCrHours !== 0 && (
                          <span className="block text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300">
                            {t('projects.pspBudgetSurcharge', { hours: approvedCrHours })}
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 align-middle whitespace-nowrap text-right">
                        {isEditing ? (
                          <>
                            <button
                              className="btn-primary text-xs py-1"
                              onClick={() => savePspEdit(psp)}
                              disabled={updatePspMutation.isPending}
                            >
                              {t('common.save')}
                            </button>
                            <button className="btn-secondary text-xs py-1 ml-2" onClick={() => setPspEditingId(null)}>
                              {t('common.cancel')}
                            </button>
                          </>
                        ) : canEdit ? (
                          <>
                            <button
                              className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline"
                              onClick={() => startPspEdit(psp)}
                            >
                              {t('common.edit')}
                            </button>
                            <button
                              className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs ml-2"
                              onClick={async () => {
                                if (await askConfirm(t('projects.pspDeleteConfirm', { code: psp.code })))
                                  deletePspMutation.mutate(psp.id)
                              }}
                            >
                              {t('common.delete')}
                            </button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {canEdit && (
        <div className="card mb-6">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('changeRequests.title')} ({changeRequests.length})
            </h3>
            <button
              className="btn-secondary text-xs py-1"
              onClick={() => { setCrEditingId(null); setCrForm(emptyCrForm); setShowCrForm(s => !s) }}
            >
              {t('changeRequests.addButton')}
            </button>
          </div>

          {showCrForm && (
            <form onSubmit={handleCrSubmit} className="mb-4 grid grid-cols-2 md:grid-cols-4 gap-2 p-3 bg-gray-50 dark:bg-gray-800 hc:bg-black hc:border hc:border-white rounded-lg">
              <div>
                <label className="label">{t('changeRequests.number')}</label>
                <input
                  required
                  value={crForm.number}
                  onChange={e => setCrForm({ ...crForm, number: e.target.value })}
                  placeholder={t('changeRequests.numberHint')}
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="label">{t('changeRequests.vrNumber')}</label>
                <input
                  value={crForm.vr_number}
                  onChange={e => setCrForm({ ...crForm, vr_number: e.target.value })}
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="label">{t('changeRequests.type')}</label>
                <select
                  value={crForm.type}
                  onChange={e => setCrForm({ ...crForm, type: e.target.value as ChangeRequestType })}
                  className="input text-xs"
                >
                  <option value="VR">{t('changeRequests.typeVR')}</option>
                  <option value="CR">{t('changeRequests.typeCR')}</option>
                </select>
              </div>
              <div>
                <label className="label">{t('changeRequests.pspElement')}</label>
                <select
                  required
                  value={crForm.psp_element_id}
                  onChange={e => setCrForm({ ...crForm, psp_element_id: e.target.value ? Number(e.target.value) : '' })}
                  className="input text-xs"
                >
                  <option value="">–</option>
                  {project.psp_elements.map(psp => (
                    <option key={psp.id} value={psp.id}>{psp.code}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">{t('changeRequests.department')}</label>
                <select
                  value={crForm.department_id}
                  onChange={e => handleCrDepartmentChange(e.target.value)}
                  className="input text-xs"
                >
                  <option value="">–</option>
                  {departments.map(dep => (
                    <option key={dep.id} value={dep.id}>{localizedName(dep, i18n.language)}</option>
                  ))}
                </select>
              </div>
              <div className="col-span-2 md:col-span-4">
                <label className="label">{t('changeRequests.description')}</label>
                <textarea
                  required
                  rows={2}
                  value={crForm.description}
                  onChange={e => setCrForm({ ...crForm, description: e.target.value })}
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="label">{t('changeRequests.hours')}</label>
                <input
                  required
                  type="number"
                  step={0.5}
                  value={crForm.hours}
                  onChange={e => setCrForm({ ...crForm, hours: e.target.value === '' ? '' : Number(e.target.value) })}
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="label">{t('changeRequests.persons')}</label>
                <input
                  type="number"
                  min={1}
                  value={crForm.persons}
                  onChange={e => setCrForm({ ...crForm, persons: Number(e.target.value) || 1 })}
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="label">{t('changeRequests.hourlyRate')}</label>
                <input
                  required
                  type="number"
                  step={0.5}
                  value={crForm.hourly_rate}
                  onChange={e => setCrForm({ ...crForm, hourly_rate: e.target.value === '' ? '' : Number(e.target.value) })}
                  className="input text-xs"
                />
              </div>
              <div className="flex items-end text-xs text-gray-500 dark:text-gray-400 hc:text-gray-200">
                {crForm.hours !== '' && crForm.hourly_rate !== '' &&
                  t('changeRequests.calcSummary', { hours: crForm.hours, persons: crForm.persons, rate: crForm.hourly_rate })}
              </div>
              <div className="col-span-2 md:col-span-4">
                <label className="label">{t('changeRequests.comment')}</label>
                <textarea
                  rows={2}
                  value={crForm.comment}
                  onChange={e => setCrForm({ ...crForm, comment: e.target.value })}
                  className="input text-xs"
                />
              </div>
              <div className="flex items-center gap-4 col-span-2">
                <label className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={crForm.is_approved}
                    onChange={e => setCrForm({ ...crForm, is_approved: e.target.checked, is_rejected: e.target.checked ? false : crForm.is_rejected })}
                    className="accent-green-600"
                  />
                  {t('changeRequests.approved')}
                </label>
                <label className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={crForm.is_rejected}
                    onChange={e => setCrForm({ ...crForm, is_rejected: e.target.checked, is_approved: e.target.checked ? false : crForm.is_approved })}
                    className="accent-red-600"
                  />
                  {t('changeRequests.rejected')}
                </label>
              </div>
              <div className="col-span-2 md:col-span-4 flex gap-2">
                <button type="submit" className="btn-primary py-1 text-xs" disabled={addCrMutation.isPending || updateCrMutation.isPending}>
                  {t('common.save')}
                </button>
                <button type="button" className="btn-secondary py-1 text-xs" onClick={cancelCrForm}>
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          )}

          {changeRequests.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('changeRequests.empty')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
                  <tr>
                    <th className="text-left px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.number')}</th>
                    <th className="text-left px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.type')}</th>
                    <th className="text-left px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.description')}</th>
                    <th className="text-left px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('projects.pspElements')}</th>
                    <th className="text-right px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.totalHours')}</th>
                    <th className="text-right px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.totalCost')}</th>
                    <th className="text-left px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.vrNumber')}</th>
                    <th className="text-center px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.approved')}</th>
                    <th className="text-center px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.rejected')}</th>
                    <th className="text-left px-2 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('changeRequests.comment')}</th>
                    <th className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {changeRequests.map(cr => {
                    const psp = project.psp_elements.find(p => p.id === cr.psp_element_id)
                    const struck = cr.is_rejected
                      ? 'line-through text-gray-400 dark:text-gray-500 hc:text-gray-400'
                      : 'text-gray-700 dark:text-gray-300 hc:text-white'
                    return (
                      <tr key={cr.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                        <td className={`px-2 py-1.5 whitespace-nowrap font-mono ${struck}`}>{cr.number}</td>
                        <td className="px-2 py-1.5">
                          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                            cr.type === 'VR'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 hc:bg-black hc:border hc:border-amber-400 hc:text-amber-300'
                              : 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300 hc:bg-black hc:border hc:border-blue-400 hc:text-blue-300'
                          }`}>
                            {cr.type}
                          </span>
                        </td>
                        <td className={`px-2 py-1.5 max-w-xs truncate ${struck}`} title={cr.description}>{cr.description}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          {psp ? <code className="text-xs bg-gray-100 dark:bg-gray-800 dark:text-gray-300 hc:bg-black hc:text-white hc:border hc:border-white px-1.5 py-0.5 rounded">{psp.code}</code> : '–'}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-gray-600 dark:text-gray-400 hc:text-gray-200">{cr.total_hours}h</td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-gray-600 dark:text-gray-400 hc:text-gray-200">
                          {cr.total_cost.toLocaleString(i18n.language)}€
                        </td>
                        <td className={`px-2 py-1.5 whitespace-nowrap ${struck}`}>{cr.vr_number ?? '–'}</td>
                        <td className="px-2 py-1.5 text-center">
                          <input type="checkbox" checked={cr.is_approved} onChange={() => toggleCrFlag(cr, 'is_approved')} className="accent-green-600" />
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <input type="checkbox" checked={cr.is_rejected} onChange={() => toggleCrFlag(cr, 'is_rejected')} className="accent-red-600" />
                        </td>
                        <td className={`px-2 py-1.5 max-w-xs truncate ${struck}`} title={cr.comment}>{cr.comment ?? ''}</td>
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          <button className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline" onClick={() => startCrEdit(cr)}>
                            {t('common.edit')}
                          </button>
                          <button
                            className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs ml-2"
                            onClick={async () => {
                              if (await askConfirm(t('changeRequests.deleteConfirm', { number: cr.number })))
                                deleteCrMutation.mutate(cr.id)
                            }}
                          >
                            {t('common.delete')}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {project.notes && (
        <div className="card">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-2">{t('common.notes')}</h3>
          <p className="text-sm text-gray-700 dark:text-gray-300 hc:text-gray-200 whitespace-pre-wrap">{project.notes}</p>
        </div>
      )}

      <BookingsListCard bookings={bookings} project={project} onEdit={handleEditBooking} onAdd={handleNewBooking} canEdit={canEdit} />

      <BookingHistoryCard projectId={project.id} />

      <EquipmentListCard equipment={equipment} onUnassign={id => unassignEquipmentMutation.mutate(id)} canEdit={canEdit} />

      <BookingWarningsPanel
        bookings={bookings}
        projectStartDate={project.start_date ?? null}
        projectEndDate={project.end_date ?? null}
      />

      <BookingModal
        isOpen={bookingModalOpen}
        onClose={handleCloseBookingModal}
        editBooking={editBooking}
        defaultProjectId={project.id}
      />
      <NotifyProjectModal
        isOpen={notifyModalOpen}
        onClose={() => setNotifyModalOpen(false)}
        project={project}
        groups={notifyGroups}
      />
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-gray-500 dark:text-gray-400 hc:text-gray-300 w-36 shrink-0">{label}</dt>
      <dd className="text-gray-900 dark:text-gray-100 hc:text-white font-medium">{value}</dd>
    </div>
  )
}

function BookingsListCard({
  bookings, project, onEdit, onAdd, canEdit,
}: {
  bookings: Booking[]; project: Project; onEdit: (booking: Booking) => void; onAdd: () => void; canEdit: boolean
}) {
  const { t } = useTranslation()
  const sorted = [...bookings].sort((a, b) => a.start_date.localeCompare(b.start_date))

  return (
    <div className="card mb-6">
      <div className="flex justify-between items-center mb-4">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
          {t('projects.bookingsTitle')} ({bookings.length})
        </h3>
        {canEdit && (
          <button className="btn-primary text-xs py-1" onClick={onAdd}>
            {t('disposition.newBooking')}
          </button>
        )}
      </div>
      {sorted.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('projects.bookingsEmpty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
              <tr>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('bookingModal.employee')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('bookingModal.bookingType')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('bookingModal.pspElement')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{`${t('common.from')} / ${t('common.to')}`}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('bookingModal.hoursPerDay')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('bookingModal.totalHours')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('common.notes')}</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {sorted.map(b => {
                const psp = project.psp_elements.find(p => p.id === b.psp_element_id)
                return (
                  <tr
                    key={b.id}
                    className={`hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800 ${canEdit ? 'cursor-pointer' : ''}`}
                    onClick={canEdit ? () => onEdit(b) : undefined}
                  >
                    <td className="px-3 py-2 text-gray-800 dark:text-gray-200 hc:text-white font-medium">
                      {b.employee
                        ? `${b.employee.last_name}, ${b.employee.first_name}`
                        : b.placeholder_name ?? '–'}
                    </td>
                    <td className="px-3 py-2"><BookingTypeBadge type={b.booking_type} /></td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">
                      {psp ? <code className="text-xs bg-gray-100 dark:bg-gray-800 dark:text-gray-300 hc:bg-black hc:text-white hc:border hc:border-white px-1.5 py-0.5 rounded">{psp.code}</code> : '–'}
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200 text-xs">
                      {format(parseISO(b.start_date), 'dd.MM.yyyy')} – {format(parseISO(b.end_date), 'dd.MM.yyyy')}
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">{b.hours_per_day}h</td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">{b.total_hours ?? '–'}</td>
                    <td className="px-3 py-2 text-gray-500 dark:text-gray-400 hc:text-gray-300 text-xs max-w-xs truncate">{b.notes ?? ''}</td>
                    <td className="px-3 py-2 text-right">
                      {canEdit && (
                        <button
                          onClick={e => { e.stopPropagation(); onEdit(b) }}
                          className="text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline text-xs"
                        >
                          {t('common.edit')}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function BookingHistoryCard({ projectId }: { projectId: number }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const { data: entries = [], isLoading } = useQuery({
    queryKey: ['booking-history', 'project', projectId],
    queryFn: () => bookingApi.projectHistory(projectId),
    enabled: open,
  })

  return (
    <div className="card mb-6">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 font-semibold text-gray-900 dark:text-gray-100 hc:text-white"
      >
        <span className={`inline-block transition-transform text-sm ${open ? 'rotate-90' : ''}`}>▸</span>
        {t('bookingHistory.title')}
      </button>
      {open && (
        <div className="mt-4">
          <BookingHistoryList entries={entries} loading={isLoading} showBookingLabel />
        </div>
      )}
    </div>
  )
}

function EquipmentListCard({
  equipment, onUnassign, canEdit,
}: {
  equipment: Equipment[]; onUnassign: (id: number) => void; canEdit: boolean
}) {
  const { t } = useTranslation()
  const sorted = [...equipment].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="card mb-6">
      <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">
        {t('projects.equipmentTitle')} ({equipment.length})
      </h3>
      {sorted.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('projects.equipmentEmpty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
              <tr>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.nameHeader')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.typeHeader')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.serialHeader')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.statusHeader')}</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {sorted.map(eq => (
                <tr key={eq.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                  <td className="px-3 py-2 text-gray-800 dark:text-gray-200 hc:text-white font-medium">{eq.name}</td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">{eq.equipment_type ?? '–'}</td>
                  <td className="px-3 py-2 text-gray-500 dark:text-gray-400 hc:text-gray-200 font-mono text-xs">{eq.serial_number ?? '–'}</td>
                  <td className="px-3 py-2"><EquipmentStatusBadge status={eq.status} /></td>
                  <td className="px-3 py-2 text-right">
                    {canEdit && (
                      <button
                        className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs"
                        onClick={() => onUnassign(eq.id)}
                      >
                        {t('projects.equipmentUnassign')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function BookingWarningsPanel({
  bookings, projectStartDate, projectEndDate,
}: {
  bookings: Booking[]
  projectStartDate: string | null
  projectEndDate: string | null
}) {
  const { t } = useTranslation()

  const projStart = projectStartDate ? parseISO(projectStartDate) : null
  const projEnd   = projectEndDate   ? parseISO(projectEndDate)   : null

  // Only check Hard-Bookings with an employee assigned
  const warnings = bookings
    .filter(b => b.employee_id != null)
    .flatMap(b => {
      const issues: string[] = []
      if (projStart && parseISO(b.start_date as unknown as string) < projStart)
        issues.push(t('projects.bookingBefore'))
      if (projEnd && parseISO(b.end_date as unknown as string) > projEnd)
        issues.push(t('projects.bookingAfter'))
      return issues.length > 0 ? [{ booking: b, issues }] : []
    })

  if (!projStart && !projEnd) return null

  const startLabel = projStart ? format(projStart, 'dd.MM.yyyy') : '?'
  const endLabel   = projEnd   ? format(projEnd,   'dd.MM.yyyy') : '?'

  return (
    <div className={`card mt-6 ${warnings.length > 0 ? 'border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/30 hc:bg-black hc:border-2 hc:border-amber-400' : ''}`}>
      <h3 className={`font-semibold mb-3 ${warnings.length > 0 ? 'text-amber-800 dark:text-amber-300 hc:text-amber-300' : 'text-gray-900 dark:text-gray-100 hc:text-white'}`}>
        <CalendarIcon className="inline w-4 h-4 mr-1 align-[-3px]" aria-hidden="true" />{t('projects.bookingWarningsTitle')}
      </h3>

      {warnings.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('projects.bookingWarningsEmpty')}</p>
      ) : (
        <>
          <p className="text-sm text-amber-700 dark:text-amber-400 hc:text-amber-300 mb-3">
            {t('projects.bookingWarningsHint', { count: warnings.length, start: startLabel, end: endLabel })}
          </p>
          <div className="space-y-2">
            {warnings.map(({ booking, issues }) => (
              <div
                key={booking.id}
                className="flex items-start gap-3 py-2 px-3 bg-white dark:bg-gray-900 rounded-lg border border-amber-200 dark:border-amber-800 hc:bg-black hc:border-2 hc:border-amber-400 text-sm"
              >
                <span className="text-amber-500 dark:text-amber-400 hc:text-amber-300 shrink-0 mt-0.5">⚠</span>
                <div className="flex-1">
                  <span className="font-medium text-gray-800 dark:text-gray-200 hc:text-white">
                    {booking.employee_id
                      ? t('projects.bookingEmployee', { id: booking.employee_id })
                      : booking.placeholder_name ?? '–'}
                  </span>
                  <span className="text-gray-500 dark:text-gray-400 hc:text-gray-300 ml-2 text-xs">
                    {booking.start_date as unknown as string} → {booking.end_date as unknown as string}
                  </span>
                  <ul className="mt-0.5 space-y-0.5">
                    {issues.map((issue, i) => (
                      <li key={i} className="text-amber-700 dark:text-amber-400 hc:text-amber-300 text-xs">{issue}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
