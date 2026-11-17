import { useState, Fragment } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { projectApi, masterApi, bookingApi, dashboardApi } from '../api/endpoints'
import { ProjectStatusBadge, BookingTypeBadge } from '../components/shared/StatusBadge'
import AssignmentWarningModal from '../components/shared/AssignmentWarningModal'
import BookingModal from '../components/gantt/BookingModal'
import { useAuth } from '../contexts/AuthContext'
import { localizedName } from '../utils/localizedName'
import type { Booking, ProjectList, ProjectStatus } from '../types'
import { format, differenceInCalendarDays, parseISO } from 'date-fns'
import { notify } from '../components/shared/feedbackStore'
import { ArchiveBoxIcon } from '@heroicons/react/24/outline'

const STATUS_KEYS = ['', 'PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const
const ASSIGNMENT_WARNING_STATUSES: ProjectStatus[] = ['PLANNING', 'ACTIVE', 'ON_HOLD']
const ASSIGNMENT_WARNING_DAYS = 28 // 4 Wochen

function needsAssignmentWarning(p: ProjectList): boolean {
  if (p.has_assigned_employee || !p.end_date) return false
  if (!ASSIGNMENT_WARNING_STATUSES.includes(p.status)) return false
  const daysUntilEnd = differenceInCalendarDays(parseISO(p.end_date), new Date())
  return daysUntilEnd >= 0 && daysUntilEnd <= ASSIGNMENT_WARNING_DAYS
}

export default function Projects() {
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const canEdit = user?.role !== 'RESOURCE'
  const [showForm, setShowForm] = useState(false)
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | ''>('')
  const [search, setSearch] = useState('')

  // "filter=over_budget"/"over_schedule" kommt vom Dashboard-Kachel-Link —
  // Budget-/Terminüberschreitung sind nur über die KPI-Abfrage bekannt
  // (nicht Teil der normalen Projektliste), daher nur bei Bedarf nachladen.
  const [searchParams, setSearchParams] = useSearchParams()
  const [kpiFilter, setKpiFilter] = useState<'' | 'over_budget' | 'over_schedule'>(() => {
    const f = searchParams.get('filter')
    return f === 'over_budget' || f === 'over_schedule' ? f : ''
  })
  const { data: kpisForFilter = [] } = useQuery({
    queryKey: ['dashboard-project-kpis'],
    queryFn: dashboardApi.getProjectKpis,
    enabled: kpiFilter !== '',
  })
  const kpiFilteredIds = kpiFilter
    ? new Set(
        kpisForFilter
          .filter(k => (kpiFilter === 'over_budget' ? k.is_over_budget : k.is_over_schedule))
          .map(k => k.id)
      )
    : null

  function clearKpiFilter() {
    setKpiFilter('')
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete('filter')
      return next
    }, { replace: true })
  }
  const [warningModalOpen, setWarningModalOpen] = useState(false)
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set())
  const [editBooking, setEditBooking] = useState<Booking | undefined>()
  const [bookingModalOpen, setBookingModalOpen] = useState(false)

  function handleEditBooking(booking: Booking) {
    setEditBooking(booking)
    setBookingModalOpen(true)
  }

  function toggleExpand(id: number) {
    setExpandedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // include_archived: true holt immer alles — Archiv-/Aktiv-Umschaltung passiert
  // client-seitig (viewMode), damit kein Refetch beim Umschalten nötig ist.
  const { data: projects = [], isLoading } = useQuery({
    queryKey: ['projects', statusFilter, 'all'],
    queryFn: () => projectApi.list({ ...(statusFilter ? { status: statusFilter } : {}), include_archived: true }),
  })

  const [viewMode, setViewMode] = useState<'active' | 'archive'>('active')
  const archiveMutation = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) => projectApi.update(id, { is_archived: archived }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  type SortKey = 'number' | 'name' | 'client' | 'machineType' | 'start' | 'status'
  const [sortKey, setSortKey] = useState<SortKey>('number')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('asc') }
  }

  function sortIndicator(key: SortKey) {
    if (sortKey !== key) return null
    return <span className="ml-1">{sortDir === 'asc' ? '▲' : '▼'}</span>
  }

  const searchTerm = search.trim().toLowerCase()
  const filteredProjects = projects
    .filter(p => (viewMode === 'archive' ? p.is_archived : !p.is_archived))
    .filter(p =>
      !searchTerm || p.name.toLowerCase().includes(searchTerm) || p.project_number.toLowerCase().includes(searchTerm)
    )
    .filter(p => !kpiFilteredIds || kpiFilteredIds.has(p.id))
    .sort((a, b) => {
      let cmp = 0
      switch (sortKey) {
        case 'number':
          cmp = a.project_number.localeCompare(b.project_number)
          break
        case 'name':
          cmp = a.name.localeCompare(b.name)
          break
        case 'client':
          cmp = (a.client_name ?? '').localeCompare(b.client_name ?? '')
          break
        case 'machineType':
          cmp = (a.machine_type?.model_code ?? '').localeCompare(b.machine_type?.model_code ?? '')
          break
        case 'start':
          cmp = (a.start_date ?? '').localeCompare(b.start_date ?? '')
          break
        case 'status':
          cmp = t(`enums.projectStatus.${a.status}`).localeCompare(t(`enums.projectStatus.${b.status}`))
          break
      }
      return sortDir === 'asc' ? cmp : -cmp
    })
  const warningProjects = projects.filter(p => !p.is_archived && needsAssignmentWarning(p))
  const warningCount = warningProjects.length
  const { data: machineTypes = [] } = useQuery({
    queryKey: ['machine-types'],
    queryFn: masterApi.getMachineTypes,
  })
  const { data: lhds = [] } = useQuery({
    queryKey: ['lhds'],
    queryFn: masterApi.getLHDs,
  })

  const createMutation = useMutation({
    mutationFn: projectApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['projects'] }); setShowForm(false) },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      project_number: fd.get('project_number') as string,
      name: fd.get('name') as string,
      client_name: fd.get('client_name') as string || undefined,
      address: fd.get('address') as string || undefined,
      country: fd.get('country') as string || undefined,
      machine_type_id: fd.get('machine_type_id') ? Number(fd.get('machine_type_id')) : undefined,
      machine_count: Number(fd.get('machine_count')) || 1,
      load_handling_device_id: fd.get('load_handling_device_id') ? Number(fd.get('load_handling_device_id')) : undefined,
      start_date: fd.get('start_date') as string || undefined,
      end_date: fd.get('end_date') as string || undefined,
      status: 'PLANNING',
      weekend_work_allowed: false,
    } as any)
  }

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{t('projects.title')}</h2>
        <div className="flex flex-col items-end gap-2">
          {canEdit && (
            <button className="btn-primary" onClick={() => setShowForm(s => !s)}>
              {t('projects.new')}
            </button>
          )}
          {warningCount > 0 && (
            <button
              type="button"
              onClick={() => setWarningModalOpen(true)}
              className="badge-red text-xs hover:bg-red-200 dark:hover:bg-red-900/60 hc:hover:bg-gray-900 transition-colors cursor-pointer"
              title={t('projects.assignmentWarningHint')}
            >
              ⚠ {t('projects.assignmentWarningCount', { count: warningCount })}
            </button>
          )}
        </div>
      </div>

      {canEdit && showForm && (
        <div className="card mb-6">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('projects.formTitle')}</h3>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="label">{t('projects.projectNumber')} * (XXXX)</label>
              <input name="project_number" required placeholder="z.B. 1234" className="input" />
            </div>
            <div>
              <label className="label">{t('projects.name')} *</label>
              <input name="name" required className="input" />
            </div>
            <div>
              <label className="label">{t('projects.machineType')}</label>
              <select name="machine_type_id" className="input">
                <option value="">– {t('common.none')} –</option>
                {machineTypes.map(mt => (
                  <option key={mt.id} value={mt.id}>{mt.model_code} ({mt.category})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">{t('projects.lamType')}</label>
              <select name="load_handling_device_id" className="input">
                <option value="">– {t('common.none')} –</option>
                {lhds.map(l => (
                  <option key={l.id} value={l.id}>{localizedName(l, i18n.language)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">{t('projects.client')}</label>
              <input name="client_name" className="input" />
            </div>
            <div>
              <label className="label">{t('projects.country')}</label>
              <input name="country" className="input" />
            </div>
            <div className="lg:col-span-2">
              <label className="label">{t('projects.address')}</label>
              <input name="address" className="input" />
            </div>
            <div>
              <label className="label">{t('projects.machineCount')}</label>
              <input name="machine_count" type="number" defaultValue={1} min={1} className="input" />
            </div>
            <div>
              <label className="label">{t('projects.start')}</label>
              <input name="start_date" type="date" className="input" />
            </div>
            <div>
              <label className="label">{t('projects.end')}</label>
              <input name="end_date" type="date" className="input" />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? t('common.saving') : t('common.save')}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>
                {t('common.cancel')}
              </button>
            </div>
          </form>
          {createMutation.isError && (
            <p className="mt-2 text-sm text-red-600 dark:text-red-400 hc:text-red-400">{t('common.errorSave')}</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('projects.searchPlaceholder')}
          className="input max-w-xs"
        />
        <div className="flex gap-2">
          {STATUS_KEYS.map(s => (
            <button
              key={s}
              onClick={() => setStatusFilter(s as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                statusFilter === s
                  ? 'bg-blue-600 text-white hc:bg-blue-300 hc:text-black hc:border-2 hc:border-white'
                  : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700 hc:bg-black hc:border-2 hc:border-white hc:text-white hc:hover:bg-gray-800'
              }`}
            >
              {s === '' ? t('projects.allStatus') : t(`enums.projectStatus.${s}`)}
            </button>
          ))}
        </div>
        <div className="flex rounded-lg border border-gray-300 dark:border-gray-600 hc:border-2 hc:border-white overflow-hidden">
          {(['active', 'archive'] as const).map(m => (
            <button
              key={m}
              onClick={() => setViewMode(m)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === m
                  ? 'bg-blue-600 text-white hc:bg-blue-300 hc:text-black'
                  : 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 hc:bg-black hc:text-white hc:hover:bg-gray-800'
              }`}
            >
              {m === 'active' ? t('projects.viewActive') : <><ArchiveBoxIcon className="inline w-4 h-4 mr-1 align-[-3px]" aria-hidden="true" />{t('projects.viewArchive')}</>}
            </button>
          ))}
        </div>
        {kpiFilter && (
          <button
            type="button"
            onClick={clearKpiFilter}
            className="badge-red text-xs hover:bg-red-200 dark:hover:bg-red-900/60 hc:hover:bg-gray-900 transition-colors cursor-pointer"
            title={t('projects.clearKpiFilterHint')}
          >
            {kpiFilter === 'over_budget' ? t('dashboard.projectsOverBudget') : t('dashboard.projectsOverSchedule')} ×
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('number')}>{t('projects.projectNumber')}{sortIndicator('number')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('name')}>{t('projects.name')}{sortIndicator('name')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('client')}>{t('projects.client')}{sortIndicator('client')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('machineType')}>{t('projects.machineType')}{sortIndicator('machineType')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('start')}>{t('common.from')} / {t('common.to')}{sortIndicator('start')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white cursor-pointer select-none" onClick={() => toggleSort('status')}>{t('projects.status')}{sortIndicator('status')}</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {filteredProjects.map(p => (
                <Fragment key={p.id}>
                  <tr className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                    <td className="px-4 py-3 font-mono text-gray-800 dark:text-gray-200 hc:text-white">
                      <button
                        type="button"
                        onClick={() => toggleExpand(p.id)}
                        className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-blue-400 hc:hover:text-blue-300"
                        title={t('projects.toggleBookings')}
                      >
                        <span className={`inline-block transition-transform text-gray-400 dark:text-gray-500 hc:text-gray-300 ${expandedIds.has(p.id) ? 'rotate-90' : ''}`}>▸</span>
                        {p.project_number}
                      </button>
                    </td>
                    <td className="px-4 py-3 font-medium text-gray-900 dark:text-gray-100 hc:text-white">
                      <Link to={`/projects/${p.id}`} className="hover:text-blue-600 dark:hover:text-blue-400 hc:hover:text-blue-300">{p.name}</Link>
                    </td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{p.client_name ?? '–'}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{p.machine_type?.model_code ?? '–'}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200 text-xs">
                      {p.start_date ? format(parseISO(p.start_date), 'dd.MM.yy') : '–'}
                      {' – '}
                      {p.end_date ? format(parseISO(p.end_date), 'dd.MM.yy') : '–'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <ProjectStatusBadge status={p.status} />
                        {p.is_archived && <span className="badge-gray text-xs"><ArchiveBoxIcon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" />{t('projects.archived')}</span>}
                        {needsAssignmentWarning(p) && (
                          <span
                            className="text-amber-500 dark:text-amber-400 hc:text-amber-300 cursor-help"
                            title={t('projects.assignmentWarningRow')}
                          >⚠</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <Link to={`/projects/${p.id}`} className="text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline">
                        {t('common.details')}
                      </Link>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => archiveMutation.mutate({ id: p.id, archived: !p.is_archived })}
                          className="text-gray-500 dark:text-gray-400 hc:text-gray-300 hover:underline ml-4"
                        >
                          {p.is_archived ? t('projects.unarchive') : t('projects.archive')}
                        </button>
                      )}
                    </td>
                  </tr>
                  {expandedIds.has(p.id) && (
                    <ProjectBookingsExpandedRow
                      projectId={p.id}
                      colSpan={7}
                      canEdit={canEdit}
                      onEditBooking={handleEditBooking}
                    />
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {filteredProjects.length === 0 && (
            <div className="px-4 py-8 text-center text-gray-500 dark:text-gray-400 hc:text-gray-200">
              {projects.length === 0 ? t('projects.noProjects') : t('projects.noSearchResults')}
            </div>
          )}
        </div>
      )}

      <AssignmentWarningModal
        isOpen={warningModalOpen}
        onClose={() => setWarningModalOpen(false)}
        projects={warningProjects}
      />

      <BookingModal
        isOpen={bookingModalOpen}
        onClose={() => setBookingModalOpen(false)}
        editBooking={editBooking}
      />
    </div>
  )
}

function ProjectBookingsExpandedRow({
  projectId, colSpan, canEdit, onEditBooking,
}: {
  projectId: number; colSpan: number; canEdit: boolean; onEditBooking: (booking: Booking) => void
}) {
  const { t } = useTranslation()
  const { data: bookings = [], isLoading } = useQuery({
    queryKey: ['bookings', { project_id: projectId }],
    queryFn: () => bookingApi.list({ project_id: projectId }),
  })
  const { data: pspElements = [] } = useQuery({
    queryKey: ['psp', projectId],
    queryFn: () => projectApi.getPSP(projectId),
  })
  const pspById = new Map(pspElements.map(p => [p.id, p]))
  const sorted = [...bookings].sort((a, b) => a.start_date.localeCompare(b.start_date))

  return (
    <tr className="bg-gray-50 dark:bg-gray-800/60 hc:bg-gray-900">
      <td colSpan={colSpan} className="px-4 py-3">
        {isLoading ? (
          <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300">{t('common.loading')}</p>
        ) : sorted.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300">{t('projects.bookingsEmpty')}</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-gray-500 dark:text-gray-400 hc:text-gray-300">
                <th className="text-left font-medium pb-1.5 pr-3">{t('bookingModal.employee')}</th>
                <th className="text-left font-medium pb-1.5 pr-3">{t('bookingModal.bookingType')}</th>
                <th className="text-left font-medium pb-1.5 pr-3">{`${t('common.from')} / ${t('common.to')}`}</th>
                <th className="text-left font-medium pb-1.5 pr-3">{t('bookingModal.hoursPerDay')}</th>
                <th className="text-left font-medium pb-1.5 pr-3">{t('bookingModal.totalHours')}</th>
                <th className="text-left font-medium pb-1.5 pr-3">{t('projects.pspCode')}</th>
                <th className="text-left font-medium pb-1.5 pr-3">{t('common.notes')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {sorted.map(b => (
                <tr
                  key={b.id}
                  className={canEdit ? 'cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-700 hc:hover:bg-gray-800' : ''}
                  onClick={canEdit ? () => onEditBooking(b) : undefined}
                >
                  <td className="py-1.5 pr-3 text-gray-800 dark:text-gray-200 hc:text-white font-medium">
                    {b.employee ? `${b.employee.last_name}, ${b.employee.first_name}` : (b.placeholder_name ?? '–')}
                  </td>
                  <td className="py-1.5 pr-3"><BookingTypeBadge type={b.booking_type} /></td>
                  <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">
                    {format(parseISO(b.start_date), 'dd.MM.yyyy')} – {format(parseISO(b.end_date), 'dd.MM.yyyy')}
                  </td>
                  <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{b.hours_per_day}h</td>
                  <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{b.total_hours ?? '–'}</td>
                  <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">
                    {b.psp_element_id ? (pspById.get(b.psp_element_id)?.code ?? '–') : '–'}
                  </td>
                  <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-400 hc:text-gray-200 max-w-[16rem] truncate" title={b.notes ?? ''}>
                    {b.notes || '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-2">
          <Link to={`/projects/${projectId}`} className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline">
            {t('common.details')} →
          </Link>
        </div>
      </td>
    </tr>
  )
}
