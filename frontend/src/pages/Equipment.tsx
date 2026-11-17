import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { equipmentApi, projectApi } from '../api/endpoints'
import { EquipmentStatusBadge } from '../components/shared/StatusBadge'
import { useAuth } from '../contexts/AuthContext'
import type { Equipment as EquipmentT, EquipmentStatus, ProjectList as ProjectListT } from '../types'
import { format, differenceInDays, parseISO } from 'date-fns'
import { notify } from '../components/shared/feedbackStore'

const STATUS_OPTIONS: EquipmentStatus[] = ['OK', 'IN_USE', 'DEFECT', 'IN_INSPECTION', 'RETIRED']

interface EditForm {
  name: string
  equipment_type: string
  serial_number: string
  next_inspection_date: string
  inspection_interval_days: number
  status: EquipmentStatus
  notes: string
}

export default function Equipment() {
  const qc = useQueryClient()
  const { t } = useTranslation()
  const { user } = useAuth()
  const canEdit = user?.role !== 'RESOURCE'
  const [showForm, setShowForm] = useState(false)

  const { data: equipment = [], isLoading } = useQuery({
    queryKey: ['equipment'],
    queryFn: () => equipmentApi.list(),
  })

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => projectApi.list(),
  })

  const createMutation = useMutation({
    mutationFn: equipmentApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['equipment'] }); setShowForm(false) },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<EditForm | null>(null)

  const updateMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: EditForm }) => equipmentApi.update(id, {
      name: d.name,
      equipment_type: d.equipment_type || undefined,
      serial_number: d.serial_number || undefined,
      next_inspection_date: d.next_inspection_date || undefined,
      inspection_interval_days: d.inspection_interval_days,
      status: d.status,
      notes: d.notes || undefined,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['equipment'] }); setEditingId(null) },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  // Projektzuordnung ist immer direkt änderbar, unabhängig vom Bearbeiten-Modus
  const assignProjectMutation = useMutation({
    mutationFn: ({ id, assigned_project_id }: { id: number; assigned_project_id: number | null }) =>
      equipmentApi.update(id, { assigned_project_id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['equipment'] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  function startEdit(eq: EquipmentT) {
    setEditingId(eq.id)
    setEditForm({
      name: eq.name,
      equipment_type: eq.equipment_type ?? '',
      serial_number: eq.serial_number ?? '',
      next_inspection_date: eq.next_inspection_date ?? '',
      inspection_interval_days: eq.inspection_interval_days,
      status: eq.status,
      notes: eq.notes ?? '',
    })
  }

  function saveEdit(id: number) {
    if (editForm) updateMutation.mutate({ id, d: editForm })
  }

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      name: fd.get('name') as string,
      equipment_type: fd.get('equipment_type') as string || undefined,
      serial_number: fd.get('serial_number') as string || undefined,
      next_inspection_date: fd.get('next_inspection_date') as string || undefined,
      inspection_interval_days: Number(fd.get('inspection_interval_days')) || 365,
      status: 'OK' as EquipmentStatus,
      notes: fd.get('notes') as string || undefined,
    } as any)
  }

  const today = new Date()
  const WARNING_DAYS = 30

  // "warning=1" kommt vom Dashboard-Kachel-Link ("Ausrüstungs-Warnungen") —
  // filtert direkt auf fällige/überfällige Prüfungen vor.
  const [searchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<EquipmentStatus | ''>('')
  const [projectFilter, setProjectFilter] = useState<'' | 'UNASSIGNED' | number>('')
  const [warningOnly, setWarningOnly] = useState(searchParams.get('warning') === '1')

  const typeOptions = Array.from(
    new Set(equipment.map(eq => eq.equipment_type).filter((v): v is string => !!v))
  ).sort()

  const hasActiveFilter = search !== '' || typeFilter !== '' || statusFilter !== '' || projectFilter !== '' || warningOnly

  function resetFilters() {
    setSearch('')
    setTypeFilter('')
    setStatusFilter('')
    setProjectFilter('')
    setWarningOnly(false)
  }

  const searchTerm = search.trim().toLowerCase()

  function isDueForInspection(eq: EquipmentT): boolean {
    if (!eq.next_inspection_date) return false
    return differenceInDays(parseISO(eq.next_inspection_date), today) <= WARNING_DAYS
  }

  const filteredEquipment = equipment.filter(eq => {
    if (searchTerm && !eq.name.toLowerCase().includes(searchTerm) && !(eq.serial_number ?? '').toLowerCase().includes(searchTerm)) return false
    if (typeFilter && eq.equipment_type !== typeFilter) return false
    if (statusFilter && eq.status !== statusFilter) return false
    if (projectFilter === 'UNASSIGNED' && eq.assigned_project_id) return false
    if (typeof projectFilter === 'number' && eq.assigned_project_id !== projectFilter) return false
    if (warningOnly && !isDueForInspection(eq)) return false
    return true
  })

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{t('equipment.title')}</h2>
        {canEdit && (
          <button className="btn-primary" onClick={() => setShowForm(s => !s)}>
            {t('equipment.new')}
          </button>
        )}
      </div>

      {canEdit && showForm && (
        <div className="card mb-6">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('equipment.formTitle')}</h3>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="label">{t('equipment.nameLabel')}</label>
              <input name="name" required className="input" />
            </div>
            <div>
              <label className="label">{t('equipment.typeLabel')}</label>
              <input name="equipment_type" placeholder={t('equipment.typePlaceholder')} className="input" />
            </div>
            <div>
              <label className="label">{t('equipment.serial')}</label>
              <input name="serial_number" className="input" />
            </div>
            <div>
              <label className="label">{t('equipment.nextInspection')}</label>
              <input name="next_inspection_date" type="date" className="input" />
            </div>
            <div>
              <label className="label">{t('equipment.interval')}</label>
              <input name="inspection_interval_days" type="number" defaultValue={365} className="input" />
            </div>
            <div>
              <label className="label">{t('common.notes')}</label>
              <input name="notes" className="input" />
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
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div>
          <label className="label">{t('equipment.searchLabel')}</label>
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('equipment.searchPlaceholder')}
            className="input max-w-xs"
          />
        </div>
        <div>
          <label className="label">{t('equipment.filterType')}</label>
          <select className="input" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            <option value="">{t('equipment.filterAll')}</option>
            {typeOptions.map(type => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">{t('equipment.filterStatus')}</label>
          <select
            className="input"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as EquipmentStatus | '')}
          >
            <option value="">{t('equipment.filterAll')}</option>
            {STATUS_OPTIONS.map(s => (
              <option key={s} value={s}>{t(`enums.equipmentStatus.${s}`)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">{t('equipment.filterProject')}</label>
          <select
            className="input"
            value={projectFilter}
            onChange={e => setProjectFilter(e.target.value === '' ? '' : e.target.value === 'UNASSIGNED' ? 'UNASSIGNED' : Number(e.target.value))}
          >
            <option value="">{t('equipment.filterAll')}</option>
            <option value="UNASSIGNED">{t('equipment.noProjectAssigned')}</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.project_number} — {p.name}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 hc:text-white pb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={warningOnly}
            onChange={e => setWarningOnly(e.target.checked)}
            className="accent-blue-600"
          />
          {t('equipment.filterWarningOnly')}
        </label>
        {hasActiveFilter && (
          <button className="btn-secondary" onClick={resetFilters}>
            {t('equipment.resetFilters')}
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
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.nameHeader')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.typeHeader')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.serialHeader')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.inspectionHeader')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.statusHeader')}</th>
                <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('equipment.projectHeader')}</th>
                <th className="px-4 py-3"></th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {filteredEquipment.map(eq => {
                const daysLeft = eq.next_inspection_date
                  ? differenceInDays(parseISO(eq.next_inspection_date), today)
                  : null
                const isWarning = daysLeft !== null && daysLeft <= WARNING_DAYS
                const isEditing = canEdit && editingId === eq.id

                if (isEditing && editForm) {
                  return (
                    <tr key={eq.id} className="bg-blue-50 dark:bg-blue-950/30 hc:bg-blue-950/60 hc:border-2 hc:border-blue-400">
                      <td className="px-4 py-2">
                        <input
                          className="input text-sm"
                          value={editForm.name}
                          onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                        />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          className="input text-sm"
                          value={editForm.equipment_type}
                          onChange={e => setEditForm({ ...editForm, equipment_type: e.target.value })}
                        />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          className="input text-sm font-mono"
                          value={editForm.serial_number}
                          onChange={e => setEditForm({ ...editForm, serial_number: e.target.value })}
                        />
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex gap-1 items-center">
                          <input
                            type="date"
                            className="input text-sm"
                            value={editForm.next_inspection_date}
                            onChange={e => setEditForm({ ...editForm, next_inspection_date: e.target.value })}
                          />
                          <input
                            type="number"
                            title={t('equipment.interval')}
                            className="input text-sm w-16"
                            value={editForm.inspection_interval_days}
                            onChange={e => setEditForm({ ...editForm, inspection_interval_days: Number(e.target.value) })}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <select
                          className="input text-sm"
                          value={editForm.status}
                          onChange={e => setEditForm({ ...editForm, status: e.target.value as EquipmentStatus })}
                        >
                          {STATUS_OPTIONS.map(s => (
                            <option key={s} value={s}>{t(`enums.equipmentStatus.${s}`)}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2">
                        <ProjectAssignSelect eq={eq} projects={projects} onAssign={assignProjectMutation.mutate} />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          className="input text-sm"
                          placeholder={t('common.notes')}
                          value={editForm.notes}
                          onChange={e => setEditForm({ ...editForm, notes: e.target.value })}
                        />
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        <button
                          className="btn-primary text-xs py-1 mr-2"
                          onClick={() => saveEdit(eq.id)}
                          disabled={updateMutation.isPending}
                        >
                          {t('common.save')}
                        </button>
                        <button className="btn-secondary text-xs py-1" onClick={() => setEditingId(null)}>
                          {t('common.cancel')}
                        </button>
                      </td>
                    </tr>
                  )
                }

                return (
                  <tr key={eq.id} className={`hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800 ${isWarning ? 'bg-yellow-50 dark:bg-yellow-950/30 hc:bg-yellow-950/60 hc:border-2 hc:border-yellow-400' : eq.status === 'IN_USE' ? 'bg-blue-50 dark:bg-blue-950/30 hc:bg-blue-950/60 hc:border-2 hc:border-blue-400' : ''}`}>
                    <td className="px-4 py-3 font-medium text-gray-900 dark:text-gray-100 hc:text-white">{eq.name}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400 hc:text-gray-200">{eq.equipment_type ?? '–'}</td>
                    <td className="px-4 py-3 text-gray-500 dark:text-gray-400 hc:text-gray-200 font-mono">{eq.serial_number ?? '–'}</td>
                    <td className="px-4 py-3">
                      {eq.next_inspection_date ? (
                        <span className={daysLeft !== null && daysLeft <= 0 ? 'text-red-600 dark:text-red-400 hc:text-red-400 font-medium' : isWarning ? 'text-yellow-700 dark:text-yellow-400 hc:text-yellow-300' : 'text-gray-600 dark:text-gray-400 hc:text-gray-200'}>
                          {format(parseISO(eq.next_inspection_date), 'dd.MM.yyyy')}
                          {daysLeft !== null && (
                            <span className="ml-1 text-xs">
                              ({daysLeft <= 0 ? t('equipment.overdue') : `${daysLeft}d`})
                            </span>
                          )}
                        </span>
                      ) : '–'}
                    </td>
                    <td className="px-4 py-3"><EquipmentStatusBadge status={eq.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {canEdit ? (
                          <ProjectAssignSelect eq={eq} projects={projects} onAssign={assignProjectMutation.mutate} />
                        ) : (
                          <span className="text-gray-600 dark:text-gray-400 hc:text-gray-200">
                            {eq.assigned_project ? `${eq.assigned_project.project_number} — ${eq.assigned_project.name}` : t('equipment.noProjectAssigned')}
                          </span>
                        )}
                        {eq.assigned_project && (
                          <Link
                            to={`/projects/${eq.assigned_project.id}`}
                            className="text-blue-600 hover:text-blue-800 hover:bg-blue-50 dark:text-blue-400 dark:hover:text-blue-300 dark:hover:bg-blue-950/40 hc:text-blue-300 hc:hover:text-blue-200 hc:hover:bg-blue-950 rounded p-1 text-lg leading-none shrink-0"
                            title={eq.assigned_project.name}
                          >
                            ↗
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3"></td>
                    <td className="px-4 py-3 text-right">
                      {canEdit && (
                        <button className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline" onClick={() => startEdit(eq)}>
                          {t('common.edit')}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filteredEquipment.length === 0 && (
            <div className="px-4 py-8 text-center text-gray-500 dark:text-gray-400 hc:text-gray-200">
              {equipment.length === 0 ? t('equipment.noData') : t('equipment.noFilterResults')}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ProjectAssignSelect({
  eq, projects, onAssign,
}: {
  eq: EquipmentT
  projects: ProjectListT[]
  onAssign: (v: { id: number; assigned_project_id: number | null }) => void
}) {
  const { t } = useTranslation()
  return (
    <select
      className="input text-sm"
      value={eq.assigned_project_id ?? ''}
      onChange={e => onAssign({ id: eq.id, assigned_project_id: e.target.value ? Number(e.target.value) : null })}
    >
      <option value="">{t('equipment.noProjectAssigned')}</option>
      {projects.map(p => (
        <option key={p.id} value={p.id}>{p.project_number} — {p.name}</option>
      ))}
    </select>
  )
}
