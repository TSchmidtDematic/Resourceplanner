import { useState } from 'react'
import { format } from 'date-fns'
import { useTranslation } from 'react-i18next'
import api from '../api/client'
import { useQuery } from '@tanstack/react-query'
import { masterApi, projectApi } from '../api/endpoints'
import { localizedName } from '../utils/localizedName'
import { BuildingOffice2Icon, ChartBarIcon, ClipboardDocumentListIcon } from '@heroicons/react/24/outline'

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

async function downloadReport(path: string, params: Record<string, string | number | undefined>, filename: string) {
  const filteredParams: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') filteredParams[k] = v
  }
  const res = await api.get(path, { params: filteredParams, responseType: 'blob' })
  downloadBlob(res.data, filename)
}

function BookingsReport() {
  const { t } = useTranslation()
  const today = format(new Date(), 'yyyy-MM-dd')
  const threeMonthsAgo = format(new Date(Date.now() - 90 * 86400000), 'yyyy-MM-dd')

  const [start, setStart] = useState(threeMonthsAgo)
  const [end, setEnd] = useState('')
  const [projectId, setProjectId] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const { data: projects = [] } = useQuery({ queryKey: ['projects-list'], queryFn: () => projectApi.list() })

  async function handleDownload() {
    setError(''); setLoading(true)
    try {
      await downloadReport('/reports/bookings', {
        start: start || undefined,
        end: end || undefined,
        project_id: projectId ? Number(projectId) : undefined,
      }, `Buchungsliste_${today}.xlsx`)
    } catch {
      setError(t('reports.downloadError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white flex items-center gap-2">
            <ClipboardDocumentListIcon className="w-5 h-5" aria-hidden="true" /> {t('reports.bookingsTitle')}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200 mt-0.5">{t('reports.bookingsDesc')}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div>
          <label className="label">{t('reports.from')}</label>
          <input type="date" className="input" value={start} onChange={e => setStart(e.target.value)} />
        </div>
        <div>
          <label className="label">{t('reports.to')}</label>
          <input type="date" className="input" value={end} onChange={e => setEnd(e.target.value)} />
        </div>
        <div>
          <label className="label">{t('reports.project')}</label>
          <select className="input" value={projectId} onChange={e => setProjectId(e.target.value)}>
            <option value="">{t('reports.allProjects')}</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.project_number} – {p.name}</option>)}
          </select>
        </div>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400 mb-3">{error}</p>}
      <button onClick={handleDownload} disabled={loading} className="btn-primary flex items-center gap-2">
        <span>⬇</span> {loading ? t('reports.downloading') : t('reports.download')}
      </button>
    </div>
  )
}

function CapacityReport() {
  const { t, i18n } = useTranslation()
  const now = new Date()
  const defaultStart = format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd')
  const defaultEnd = format(new Date(now.getFullYear(), now.getMonth() + 3, 0), 'yyyy-MM-dd')

  const [start, setStart] = useState(defaultStart)
  const [end, setEnd] = useState(defaultEnd)
  const [departmentId, setDepartmentId] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => masterApi.getDepartments() })

  async function handleDownload() {
    if (!start || !end) { setError(t('reports.dateRequired')); return }
    setError(''); setLoading(true)
    try {
      await downloadReport('/reports/capacity', {
        start, end,
        department_id: departmentId ? Number(departmentId) : undefined,
      }, `Kapazitaet_${start}_${end}.xlsx`)
    } catch {
      setError(t('reports.downloadError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white flex items-center gap-2">
            <ChartBarIcon className="w-5 h-5" aria-hidden="true" /> {t('reports.capacityTitle')}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200 mt-0.5">{t('reports.capacityDesc')}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div>
          <label className="label">{t('reports.fromRequired')}</label>
          <input type="date" className="input" value={start} onChange={e => setStart(e.target.value)} required />
        </div>
        <div>
          <label className="label">{t('reports.toRequired')}</label>
          <input type="date" className="input" value={end} onChange={e => setEnd(e.target.value)} required />
        </div>
        <div>
          <label className="label">{t('reports.department')}</label>
          <select className="input" value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
            <option value="">{t('reports.allDepartments')}</option>
            {departments.map(d => <option key={d.id} value={d.id}>{localizedName(d, i18n.language)}</option>)}
          </select>
        </div>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400 mb-3">{error}</p>}
      <button onClick={handleDownload} disabled={loading} className="btn-primary flex items-center gap-2">
        <span>⬇</span> {loading ? t('reports.downloading') : t('reports.download')}
      </button>
    </div>
  )
}

function ProjectStatusReport() {
  const { t } = useTranslation()
  const today = format(new Date(), 'yyyy-MM-dd')
  const [status, setStatus] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleDownload() {
    setError(''); setLoading(true)
    try {
      await downloadReport('/reports/projects', { status: status || undefined }, `Projektstatus_${today}.xlsx`)
    } catch {
      setError(t('reports.downloadError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white flex items-center gap-2">
            <BuildingOffice2Icon className="w-5 h-5" aria-hidden="true" /> {t('reports.projectsTitle')}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200 mt-0.5">{t('reports.projectsDesc')}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div>
          <label className="label">{t('reports.status')}</label>
          <select className="input" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">{t('reports.allStatus')}</option>
            {(['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const).map(s => (
              <option key={s} value={s}>{t(`enums.projectStatus.${s}`)}</option>
            ))}
          </select>
        </div>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400 mb-3">{error}</p>}
      <button onClick={handleDownload} disabled={loading} className="btn-primary flex items-center gap-2">
        <span>⬇</span> {loading ? t('reports.downloading') : t('reports.download')}
      </button>
    </div>
  )
}

export default function Reports() {
  const { t } = useTranslation()

  return (
    <div className="p-8">
      <div className="mb-8">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{t('reports.title')}</h2>
        <p className="text-gray-500 dark:text-gray-400 hc:text-gray-200 mt-1">{t('reports.subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <BookingsReport />
        <CapacityReport />
        <ProjectStatusReport />
      </div>

      <div className="mt-8 p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 hc:bg-black hc:border-2 hc:border-blue-400 rounded-lg text-sm text-blue-800 dark:text-blue-300 hc:text-blue-300">
        <strong>{t('reports.hint')}</strong> {t('reports.hintText')}
      </div>
    </div>
  )
}
