import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ComposedChart, Bar, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ReferenceLine, ResponsiveContainer,
} from 'recharts'
import { dashboardApi, type UtilizationMonth, type ProjectKpi } from '../api/endpoints'
import { useTheme } from '../contexts/ThemeContext'
import { ArrowTrendingUpIcon, ExclamationTriangleIcon, BanknotesIcon, BuildingOffice2Icon, CalendarDaysIcon, ClockIcon, UsersIcon } from '@heroicons/react/24/outline'

// Dematic-Farbschema: Bildfarben zuerst, dann die Themenfarben (Sample Slides 69/70)
const DEPT_COLORS = ['#0093D0', '#8EA604', '#FFB517', '#6C1C79', '#143E51', '#A50104', '#999999']
const FORECAST_MONTHS = 12

// Auslastungs-Farbschwellen — an einer Stelle definiert, damit Chart, Tabelle
// und Stat-Cards exakt dieselben Grenzen verwenden (siehe auch GanttChart.tsx
// linkes Panel, das dieselben 100%/80%-Schwellen nutzt).
function utilizationTextColor(pct: number): string {
  return pct > 100
    ? 'text-red-700 dark:text-red-400 hc:text-red-400'
    : pct > 80
      ? 'text-yellow-700 dark:text-yellow-400 hc:text-yellow-300'
      : 'text-green-700 dark:text-green-400 hc:text-green-400'
}

export default function Dashboard() {
  const { t } = useTranslation()
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: dashboardApi.getStats,
  })
  const { data: utilization = [], isLoading: utilizationLoading } = useQuery({
    queryKey: ['dashboard-utilization', FORECAST_MONTHS],
    queryFn: () => dashboardApi.getUtilization(FORECAST_MONTHS),
  })
  const { data: projectKpis = [] } = useQuery({
    queryKey: ['dashboard-project-kpis'],
    queryFn: dashboardApi.getProjectKpis,
  })

  // Kapazitätsengpass-Frühwarnung: Abteilungen, die in einem der *künftigen*
  // Monate (alles außer dem aktuellen, erstem Eintrag) über 100% liegen —
  // reine Ableitung aus den ohnehin schon geladenen Prognose-Daten, kein
  // eigener Endpoint nötig, da get_utilization die Monate ab heute nach
  // vorne aufbaut.
  const futureOverloadedDepts = new Set(
    utilization.slice(1).flatMap(m => m.departments.filter(d => d.utilization_pct > 100).map(d => d.name))
  )
  const overBudgetCount = projectKpis.filter(p => p.is_over_budget).length
  const overScheduleCount = projectKpis.filter(p => p.is_over_schedule).length

  if (isLoading) return <div className="p-8 text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>

  return (
    <div className="p-8">
      <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white mb-6">{t('dashboard.title')}</h2>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
        <StatCard label={t('dashboard.activeEmployees')} value={data?.total_employees ?? 0} icon={UsersIcon} color="blue" to="/employees" />
        <StatCard label={t('dashboard.activeProjects')} value={data?.active_projects ?? 0} icon={BuildingOffice2Icon} color="green" to="/projects" />
        <StatCard
          label={t('dashboard.equipmentWarnings')}
          value={data?.equipment_warnings.length ?? 0}
          icon={ExclamationTriangleIcon}
          color={data?.equipment_warnings.length ? 'red' : 'gray'}
          to="/equipment?warning=1"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        <StatCard
          label={t('dashboard.projectsOverBudget')}
          value={overBudgetCount}
          icon={BanknotesIcon}
          color={overBudgetCount ? 'red' : 'gray'}
          to="/projects?filter=over_budget"
        />
        <StatCard
          label={t('dashboard.projectsOverSchedule')}
          value={overScheduleCount}
          icon={CalendarDaysIcon}
          color={overScheduleCount ? 'yellow' : 'gray'}
          to="/projects?filter=over_schedule"
        />
        <StatCard
          label={t('dashboard.capacityWarning')}
          value={futureOverloadedDepts.size}
          icon={ArrowTrendingUpIcon}
          color={futureOverloadedDepts.size ? 'yellow' : 'gray'}
          to="/disposition"
        />
      </div>

      {/* Angebot vs. Bedarf: verfügbare vs. gebuchte Stunden gesamt */}
      <div className="mb-6">
        <CapacityDemandChart data={utilization} isLoading={utilizationLoading} />
      </div>

      {/* Utilization chart */}
      <div className="mb-6">
        <UtilizationChart data={utilization} isLoading={utilizationLoading} />
      </div>

      {/* Abteilungs-Kennzahlen (Kostenstellen-Controlling) */}
      <div className="card mb-6">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-1">{t('dashboard.deptKpiTitle')}</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300 mb-4">{t('dashboard.deptKpiHint')}</p>
        {utilizationLoading ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</p>
        ) : (
          <DeptKpiTable month={utilization[0]} />
        )}
      </div>

      {/* Projekt-Kennzahlen (Projekt-Controlling) */}
      <div className="card mb-6">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-1">{t('dashboard.projectKpiTitle')}</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300 mb-4">{t('dashboard.projectKpiHint')}</p>
        <ProjectKpiTable projects={projectKpis} />
      </div>

      <div className="card">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('dashboard.inspectionDeadlines')}</h3>
        {data?.equipment_warnings.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('dashboard.noEquipmentWarnings')}</p>
        ) : (
          <div className="space-y-2">
            {data?.equipment_warnings.map(w => (
              <div key={w.equipment_id} className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-800 last:border-0">
                <span className="text-sm text-gray-800 dark:text-gray-200 hc:text-white">{w.name}</span>
                <span className={`text-xs font-medium ${w.days_until_due <= 7 ? 'text-red-600 dark:text-red-400 hc:text-red-400' : 'text-yellow-600 dark:text-yellow-400 hc:text-yellow-300'}`}>
                  {w.days_until_due <= 0
                    ? t('dashboard.overdue')
                    : t('dashboard.daysLeft', { count: w.days_until_due })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Abteilungs-Kennzahlen-Tabelle ──────────────────────────────────────────

function DeptKpiTable({ month }: { month?: UtilizationMonth }) {
  const { t } = useTranslation()
  if (!month || month.departments.length === 0) {
    return <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('dashboard.utilizationNoData')}</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
          <tr>
            <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('common.name')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colUtilization')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colOvertime')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colAbsenceRate')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colOverUtilized')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colUnderUtilized')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {month.departments.map(d => (
            <tr key={d.name} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
              <td className="px-3 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{d.name}</td>
              <td className={`px-3 py-2 text-right font-medium tabular-nums ${utilizationTextColor(d.utilization_pct)}`}>{d.utilization_pct}%</td>
              <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400 hc:text-gray-200 tabular-nums">{d.overtime_hours}h</td>
              <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400 hc:text-gray-200 tabular-nums">{d.absence_rate_pct}%</td>
              <td className="px-3 py-2 text-right tabular-nums">
                {d.over_utilized_count > 0
                  ? <span className="badge-red">{d.over_utilized_count}</span>
                  : <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300">–</span>}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">
                {d.under_utilized_count > 0
                  ? <span className="badge-yellow">{d.under_utilized_count}</span>
                  : <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300">–</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ─── Projekt-Kennzahlen-Tabelle ─────────────────────────────────────────────

function ProjectKpiTable({ projects }: { projects: ProjectKpi[] }) {
  const { t } = useTranslation()
  if (projects.length === 0) {
    return <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('dashboard.noProjects')}</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
          <tr>
            <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colProject')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colBudgetHours')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colBookedHours')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colBudgetUtilization')}</th>
            <th className="text-right px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colHardShare')}</th>
            <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colFlags')}</th>
            <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('dashboard.colForecast')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {projects.map(p => (
            <tr key={p.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
              <td className="px-3 py-2 text-gray-800 dark:text-gray-200 hc:text-white">
                <span className="font-medium">{p.project_number}</span>
                <span className="text-gray-500 dark:text-gray-400 hc:text-gray-300"> — {p.name}</span>
              </td>
              <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400 hc:text-gray-200 tabular-nums">
                {p.budget_hours > 0 ? `${p.budget_hours}h` : '–'}
              </td>
              <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400 hc:text-gray-200 tabular-nums">{p.booked_hours}h</td>
              <td className={`px-3 py-2 text-right font-medium tabular-nums ${p.budget_hours > 0 ? utilizationTextColor(p.budget_utilization_pct) : 'text-gray-400 dark:text-gray-500 hc:text-gray-300'}`}>
                {p.budget_hours > 0 ? `${p.budget_utilization_pct}%` : '–'}
              </td>
              <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-400 hc:text-gray-200 tabular-nums">{p.hard_pct}%</td>
              <td className="px-3 py-2">
                <div className="flex gap-1.5 flex-wrap">
                  {p.is_over_budget && <span className="badge-red">⚠ {t('dashboard.flagOverBudget')}</span>}
                  {p.is_over_schedule && <span className="badge-yellow"><ClockIcon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" />{t('dashboard.flagOverSchedule')}</span>}
                  {!p.is_over_budget && !p.is_over_schedule && <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300">–</span>}
                </div>
              </td>
              <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">
                {p.remaining_weeks !== null && p.remaining_weeks <= 8 ? (
                  p.remaining_weeks < 0
                    ? <span className="text-red-600 dark:text-red-400 hc:text-red-400">{t('dashboard.forecastExceeded')}</span>
                    : <span className="text-yellow-700 dark:text-yellow-400 hc:text-yellow-300">{t('dashboard.forecastWeeksLeft', { weeks: p.remaining_weeks })}</span>
                ) : '–'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ─── Angebot vs. Bedarf (verfügbare vs. gebuchte Stunden, gesamt) ──────────
// "Verfügbare Stunden" = Summe aus Arbeitsstunden/Tag der Mitarbeiter abzüglich
// Abwesenheiten (dieselbe available_hours-Berechnung wie im bestehenden
// Auslastungs-Chart). "Benötigte Stunden" = Summe der bereits gebuchten
// Projekteinsätze (booked_hours) — bewusst der bereits vorhandene Buchungs-
// Bedarf, keine über die Projektlaufzeit verteilte Budget-Schätzung.

function CapacityDemandChart({ data, isLoading }: { data: UtilizationMonth[]; isLoading: boolean }) {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const isDarkish = theme === 'dark' || theme === 'hc'
  const axisColor = isDarkish ? '#cccccc' : '#808080'
  const gridColor = isDarkish ? '#333333' : '#e5e5e5'
  const tooltipBg = isDarkish ? '#262626' : '#ffffff'
  const tooltipBorder = isDarkish ? '#525252' : '#e5e5e5'
  const tooltipText = isDarkish ? '#f5f5f5' : '#000000'
  // Dieselben Farben wie DEPT_COLORS[0]/[1] weiter oben — keine neue Palette,
  // sondern zwei bereits im Dashboard verwendete Farbtöne semantisch
  // wiederverwendet (Grün = Kapazität/verfügbar, Blau = Bedarf).
  const availableColor = '#8EA604'
  const requiredColor = '#0093D0'

  if (isLoading) return (
    <div className="card h-40 flex items-center justify-center text-gray-400 dark:text-gray-500 hc:text-gray-300 text-sm">
      {t('common.loading')}
    </div>
  )

  const chartData = data.map(m => ({
    month: m.label,
    available: Math.round(m.departments.reduce((s, d) => s + d.available_hours, 0) * 10) / 10,
    required: Math.round(m.departments.reduce((s, d) => s + d.booked_hours, 0) * 10) / 10,
  }))

  return (
    <div className="card">
      <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-1">{t('dashboard.capacityDemandTitle')}</h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300 mb-4">{t('dashboard.capacityDemandHint')}</p>
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={chartData} margin={{ top: 5, right: 24, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
          <XAxis dataKey="month" tick={{ fontSize: 12, fill: axisColor }} />
          <YAxis
            tick={{ fontSize: 12, fill: axisColor }}
            tickFormatter={v => `${v}h`}
            label={{ value: t('dashboard.hoursLabel'), angle: -90, position: 'insideLeft', offset: 10, style: { fontSize: 11, fill: axisColor } }}
          />
          <Tooltip
            contentStyle={{ background: tooltipBg, border: `1px solid ${tooltipBorder}`, borderRadius: 6, fontSize: 12 }}
            labelStyle={{ color: tooltipText, fontWeight: 600 }}
            itemStyle={{ color: tooltipText }}
            formatter={(value: any) => `${value}h`}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: axisColor }} />
          <Area
            type="monotone" dataKey="available" name={t('dashboard.availableHoursLine')}
            stroke={availableColor} fill={availableColor} fillOpacity={0.18}
            strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }}
          />
          <Area
            type="monotone" dataKey="required" name={t('dashboard.requiredHoursLine')}
            stroke={requiredColor} fill={requiredColor} fillOpacity={0.18}
            strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

function UtilizationChart({ data, isLoading }: { data: UtilizationMonth[]; isLoading: boolean }) {
  const { t } = useTranslation()
  const [viewMode, setViewMode] = useState<'pct' | 'hours'>('pct')
  const { theme } = useTheme()
  const isDarkish = theme === 'dark' || theme === 'hc'
  const axisColor = isDarkish ? '#cccccc' : '#808080'
  const gridColor = isDarkish ? '#333333' : '#e5e5e5'
  const tooltipBg = isDarkish ? '#262626' : '#ffffff'
  const tooltipBorder = isDarkish ? '#525252' : '#e5e5e5'
  const tooltipText = isDarkish ? '#f5f5f5' : '#000000'
  // Dematic Red ist auf dunklem Grund zu kontrastarm, dort helleres Rot
  const overbookedColor = isDarkish ? '#ef4444' : '#A50104'

  if (isLoading) return (
    <div className="card h-40 flex items-center justify-center text-gray-400 dark:text-gray-500 hc:text-gray-300 text-sm">
      {t('common.loading')}
    </div>
  )

  const deptNames = [...new Set(data.flatMap(m => m.departments.map(d => d.name)))]
  const colorFor = (name: string) => DEPT_COLORS[deptNames.indexOf(name) % DEPT_COLORS.length]

  if (deptNames.length === 0) return (
    <div className="card h-40 flex items-center justify-center text-gray-400 dark:text-gray-500 hc:text-gray-300 text-sm">
      {t('dashboard.utilizationNoData')}
    </div>
  )

  // Ein Balken pro Monat statt ein Balken pro Abteilung: Die Balkenhöhe ist die
  // gesamte (abteilungsübergreifende) Auslastung des Monats, aufgeteilt in nach
  // Abteilung eingefärbte Segmente — Segmenthöhe = Anteil dieser Abteilung an
  // den insgesamt gebuchten Stunden, angewendet auf die Gesamtauslastung.
  const chartData = data.map(m => {
    const entry: Record<string, string | number> = { month: m.label }
    const totalAvailable = m.departments.reduce((s, d) => s + d.available_hours, 0)
    // Kapazitätsgrenze für die Std.-Ansicht — anders als die feste 100%-Linie
    // in der %-Ansicht ist das je Monat ein anderer Wert (unterschiedliche
    // Arbeitstage/Abwesenheiten), daher als eigene Linie statt fixer
    // ReferenceLine (siehe Line "capacity" weiter unten im Chart).
    entry.capacity = Math.round(totalAvailable * 10) / 10
    if (viewMode === 'hours') {
      // Std.-Ansicht: jedes Segment ist direkt die gebuchte Stundenzahl der
      // Abteilung — keine Normierung nötig.
      m.departments.forEach(d => { entry[d.name] = d.booked_hours })
      return entry
    }
    const totalBooked = m.departments.reduce((s, d) => s + d.booked_hours, 0)
    const overallPct = totalAvailable > 0 ? (totalBooked / totalAvailable) * 100 : 0
    m.departments.forEach(d => {
      const share = totalBooked > 0 ? d.booked_hours / totalBooked : 0
      entry[d.name] = Math.round(share * overallPct * 10) / 10
    })
    return entry
  })
  // Erster Eintrag = laufender Monat (Ist, teils noch nicht abgeschlossen),
  // alle folgenden Monate sind reine Planungs-/Buchungs-Prognose — die
  // Datenbasis dafür existiert schon (zukünftige Buchungen), siehe
  // get_utilization in dashboard.py.
  const forecastBoundaryLabel = data.length > 1 ? data[0].label : null

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{t('dashboard.utilizationTitle')}</h3>
        <div className="flex rounded-lg border border-gray-300 dark:border-gray-600 hc:border-2 hc:border-white overflow-hidden">
          {(['pct', 'hours'] as const).map(mode => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className={`px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === mode
                  ? 'bg-blue-600 text-white hc:bg-blue-300 hc:text-black'
                  : 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 hc:bg-black hc:text-white hc:hover:bg-gray-800'
              }`}
            >
              {mode === 'pct' ? t('dashboard.viewModePct') : t('dashboard.viewModeHours')}
            </button>
          ))}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={chartData} margin={{ top: 5, right: 24, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
          <XAxis dataKey="month" tick={{ fontSize: 12, fill: axisColor }} />
          <YAxis
            domain={viewMode === 'pct' ? [0, 130] : [0, 'auto']}
            tickFormatter={v => viewMode === 'pct' ? `${v}%` : `${v}h`}
            tick={{ fontSize: 12, fill: axisColor }}
            label={{
              value: viewMode === 'pct' ? t('dashboard.utilizationPct') : t('dashboard.hoursLabel'),
              angle: -90, position: 'insideLeft', offset: 10, style: { fontSize: 11, fill: axisColor },
            }}
          />
          <Tooltip
            content={<UtilizationTooltip data={data} colorFor={colorFor}
              tooltipBg={tooltipBg} tooltipBorder={tooltipBorder} tooltipText={tooltipText} axisColor={axisColor} t={t} />}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: axisColor }} />
          {viewMode === 'pct' && (
            <ReferenceLine
              y={100}
              stroke={overbookedColor}
              strokeDasharray="5 3"
              label={{ value: t('dashboard.overbooked'), position: 'right', fill: overbookedColor, fontSize: 11 }}
            />
          )}
          {forecastBoundaryLabel && (
            <ReferenceLine
              x={forecastBoundaryLabel}
              stroke={axisColor}
              strokeDasharray="2 4"
              label={{ value: t('dashboard.forecastFromHere'), position: 'top', fill: axisColor, fontSize: 11 }}
            />
          )}
          {deptNames.map(name => (
            <Bar
              key={name}
              dataKey={name}
              stackId="utilization"
              fill={colorFor(name)}
              maxBarSize={48}
            />
          ))}
          {viewMode === 'hours' && (
            // Kapazitätsgrenze je Monat (Summe verfügbarer Stunden aller
            // Abteilungen) — das Std.-Pendant zur 100%-ReferenceLine oben:
            // wo der gestapelte Balken über diese Linie hinausragt, ist der
            // Monat überbucht.
            <Line
              dataKey="capacity"
              name={t('dashboard.capacityLine')}
              stroke={overbookedColor}
              strokeDasharray="5 3"
              strokeWidth={2}
              dot={{ r: 3 }}
              activeDot={{ r: 5 }}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>

      {/* Per-month detail table */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-xs text-gray-600 dark:text-gray-300 hc:text-gray-200">
          <thead>
            <tr className="border-b border-gray-100 dark:border-gray-800">
              <th className="text-left py-1 font-medium text-gray-500 dark:text-gray-400 hc:text-gray-300">{t('common.name')}</th>
              {data.map(m => (
                <th key={m.month} className="text-right py-1 font-medium text-gray-500 dark:text-gray-400 hc:text-gray-300 px-3">{m.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {deptNames.map((name, i) => (
              <tr key={name} className="border-b border-gray-50 dark:border-gray-800">
                <td className="py-1.5 flex items-center gap-1.5">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ background: DEPT_COLORS[i % DEPT_COLORS.length] }}
                  />
                  {name}
                </td>
                {data.map(m => {
                  const dept = m.departments.find(d => d.name === name)
                  const pct = dept?.utilization_pct ?? 0
                  return (
                    <td
                      key={m.month}
                      className={`text-right py-1.5 px-3 font-medium tabular-nums ${utilizationTextColor(pct)}`}
                    >
                      {pct}%
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

interface UtilizationTooltipProps {
  active?: boolean
  label?: string
  data: UtilizationMonth[]
  colorFor: (name: string) => string
  tooltipBg: string
  tooltipBorder: string
  tooltipText: string
  axisColor: string
  t: (key: string, opts?: any) => string
}

function UtilizationTooltip({ active, label, data, colorFor, tooltipBg, tooltipBorder, tooltipText, axisColor, t }: UtilizationTooltipProps) {
  if (!active || !label) return null
  const month = data.find(m => m.label === label)
  if (!month) return null

  const totalAvailable = month.departments.reduce((s, d) => s + d.available_hours, 0)
  const totalBooked = month.departments.reduce((s, d) => s + d.booked_hours, 0)
  const overallPct = totalAvailable > 0 ? Math.round((totalBooked / totalAvailable) * 1000) / 10 : 0

  return (
    <div style={{ background: tooltipBg, border: `1px solid ${tooltipBorder}`, borderRadius: 6, padding: '8px 10px', fontSize: 12 }}>
      <p style={{ color: tooltipText, fontWeight: 600, marginBottom: 4 }}>{label} — {overallPct}%</p>
      {month.departments.map(d => (
        <div key={d.name} style={{ display: 'flex', alignItems: 'center', gap: 6, color: axisColor, padding: '1px 0' }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: colorFor(d.name), flexShrink: 0 }} />
          <span style={{ color: tooltipText }}>{d.name}:</span>
          <span>{d.utilization_pct}%</span>
          <span style={{ opacity: 0.7 }}>({d.booked_hours}h / {d.available_hours}h)</span>
        </div>
      ))}
      {month.departments.length === 0 && (
        <p style={{ color: axisColor }}>{t('dashboard.utilizationNoData')}</p>
      )}
    </div>
  )
}

function StatCard({ label, value, icon, color, to }: { label: string; value: number; icon: typeof UsersIcon; color: string; to?: string }) {
  const Icon = icon
  const colorMap: Record<string, string> = {
    blue: 'bg-blue-50 border-blue-200 dark:bg-blue-950/30 dark:border-blue-800 hc:bg-black hc:border-2 hc:border-blue-400',
    green: 'bg-green-50 border-green-200 dark:bg-green-950/30 dark:border-green-800 hc:bg-black hc:border-2 hc:border-green-400',
    red: 'bg-red-50 border-red-200 dark:bg-red-950/30 dark:border-red-800 hc:bg-black hc:border-2 hc:border-red-400',
    yellow: 'bg-yellow-50 border-yellow-200 dark:bg-yellow-950/30 dark:border-yellow-800 hc:bg-black hc:border-2 hc:border-yellow-400',
    gray: 'bg-gray-50 border-gray-200 dark:bg-gray-800 dark:border-gray-700 hc:bg-black hc:border-2 hc:border-white',
  }
  const content = (
    <>
      <div className="flex items-center gap-3 mb-2">
        <Icon className="w-7 h-7 text-gray-700 dark:text-gray-300 hc:text-white" aria-hidden="true" />
        <span className="text-3xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{value}</span>
      </div>
      <p className="text-sm text-gray-600 dark:text-gray-400 hc:text-gray-200">{label}</p>
    </>
  )
  const className = `block rounded-xl border p-5 ${colorMap[color]}${to ? ' transition-transform hover:-translate-y-0.5 hover:shadow-md cursor-pointer' : ''}`
  if (to) {
    return <Link to={to} className={className}>{content}</Link>
  }
  return <div className={className}>{content}</div>
}
