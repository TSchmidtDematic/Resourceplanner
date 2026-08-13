import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { format, addMonths, startOfMonth, endOfMonth, parseISO } from 'date-fns'
import { dashboardApi, ganttApi } from '../api/endpoints'
import { useAuth } from '../contexts/AuthContext'
import { ProjectStatusBadge } from '../components/shared/StatusBadge'
import GanttChart from '../components/gantt/GanttChart'
import BookingViewModal from '../components/gantt/BookingViewModal'
import type { GanttBooking } from '../types'

const VIEW_MONTHS = 3

export default function MyDashboard() {
  const { t } = useTranslation()
  const { user } = useAuth()

  const { data, isLoading } = useQuery({
    queryKey: ['my-dashboard'],
    queryFn: dashboardApi.getMy,
  })

  const [centerDate, setCenterDate] = useState(new Date())
  const [viewBooking, setViewBooking] = useState<GanttBooking | null>(null)
  const [viewModalOpen, setViewModalOpen] = useState(false)
  const viewStart = startOfMonth(centerDate)
  const viewEnd = endOfMonth(addMonths(centerDate, VIEW_MONTHS - 1))

  const ganttParams = useMemo(() => ({
    start: format(viewStart, 'yyyy-MM-dd'),
    end: format(viewEnd, 'yyyy-MM-dd'),
    employee_id: user?.id,
  }), [viewStart, viewEnd, user?.id])

  const { data: ganttData, isLoading: ganttLoading } = useQuery({
    queryKey: ['my-gantt', ganttParams],
    queryFn: () => ganttApi.getData(ganttParams as any),
    enabled: !!user?.id,
  })

  if (isLoading) return <div className="p-8 text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>

  const warnings = data?.qualification_warnings ?? []
  const projects = data?.projects ?? []
  const vacation = data?.vacation

  return (
    <div className="p-8">
      <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white mb-6">
        {t('myDashboard.title', { name: user?.first_name })}
      </h2>

      {vacation && (
        <div className="card mb-6 flex items-center gap-6 flex-wrap">
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 uppercase tracking-wide">{t('vacationPlanner.entitlement')}</p>
            <p className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{vacation.entitlement} {t('vacationPlanner.days')}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 uppercase tracking-wide">{t('vacationPlanner.used')}</p>
            <p className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{vacation.used_days} {t('vacationPlanner.days')}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 uppercase tracking-wide">{t('myDashboard.vacationRemaining')}</p>
            <p className={`text-lg font-semibold ${vacation.remaining_days < 0 ? 'text-red-600 dark:text-red-400 hc:text-red-400' : 'text-green-700 dark:text-green-400 hc:text-green-400'}`}>
              {vacation.remaining_days} {t('vacationPlanner.days')}
            </p>
          </div>
          <Link to="/vacation-planner" className="ml-auto text-sm text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline">
            {t('myDashboard.toVacationPlanner')} →
          </Link>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="card mb-6 border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/30 hc:bg-black hc:border-2 hc:border-amber-400">
          <h3 className="text-base font-semibold text-amber-800 dark:text-amber-300 hc:text-amber-300 mb-3">
            ⏰ {t('myDashboard.qualificationWarningsTitle')}
          </h3>
          <div className="space-y-2">
            {warnings.map(w => (
              <div key={w.skill_id} className="flex justify-between items-center py-2 border-b border-amber-200/60 dark:border-amber-800/60 last:border-0">
                <span className="text-sm text-gray-800 dark:text-gray-200 hc:text-white">{w.skill_name}</span>
                <span className="text-xs text-right">
                  <span className="text-gray-500 dark:text-gray-400 hc:text-gray-300 mr-2">
                    {t('myDashboard.validUntil', { date: format(parseISO(w.valid_until), 'dd.MM.yyyy') })}
                  </span>
                  <span className={`font-medium ${w.days_left <= 0 ? 'text-red-600 dark:text-red-400 hc:text-red-400' : 'text-yellow-700 dark:text-yellow-400 hc:text-yellow-300'}`}>
                    {w.days_left <= 0 ? t('myDashboard.expired') : t('myDashboard.daysLeft', { count: w.days_left })}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card mb-6">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('myDashboard.myProjectsTitle')}</h3>
        {projects.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('myDashboard.noProjects')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('projects.projectNumber')}</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('projects.name')}</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('projects.status')}</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{`${t('common.from')} / ${t('common.to')}`}</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('bookingModal.totalHours')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {projects.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                    <td className="px-3 py-2 font-mono text-gray-800 dark:text-gray-200 hc:text-white">{p.project_number}</td>
                    <td className="px-3 py-2 font-medium text-gray-900 dark:text-gray-100 hc:text-white">
                      <Link to={`/projects/${p.id}`} className="hover:text-blue-600 dark:hover:text-blue-400 hc:hover:text-blue-300">{p.name}</Link>
                    </td>
                    <td className="px-3 py-2"><ProjectStatusBadge status={p.status} /></td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200 text-xs">
                      {format(parseISO(p.my_start_date), 'dd.MM.yyyy')} – {format(parseISO(p.my_end_date), 'dd.MM.yyyy')}
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">{p.my_total_hours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{t('myDashboard.myGanttTitle')}</h3>
          <div className="flex items-center gap-2">
            <button className="btn-secondary text-xs py-1" onClick={() => setCenterDate(d => addMonths(d, -1))}>◀</button>
            <button className="btn-secondary text-xs py-1" onClick={() => setCenterDate(new Date())}>{t('disposition.today')}</button>
            <button className="btn-secondary text-xs py-1" onClick={() => setCenterDate(d => addMonths(d, 1))}>▶</button>
          </div>
        </div>
        {ganttLoading ? (
          <div className="text-gray-500 dark:text-gray-400 hc:text-gray-200 text-sm">{t('common.loading')}</div>
        ) : (
          <GanttChart
            rows={ganttData?.rows ?? []}
            viewStart={viewStart}
            viewEnd={viewEnd}
            dayWidth={14}
            holidays={ganttData?.holidays ?? []}
            onEditBooking={booking => { setViewBooking(booking); setViewModalOpen(true) }}
            onManageAbsences={() => {}}
            canManage={() => false}
          />
        )}
      </div>

      <BookingViewModal
        isOpen={viewModalOpen}
        onClose={() => setViewModalOpen(false)}
        booking={viewBooking}
        currentUserId={user?.id}
      />
    </div>
  )
}
