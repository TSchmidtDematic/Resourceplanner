import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ReferenceLine, ResponsiveContainer,
} from 'recharts'
import { dashboardApi, type UtilizationMonth } from '../api/endpoints'
import { useTheme } from '../contexts/ThemeContext'

const DEPT_COLORS = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#06b6d4', '#ef4444', '#ec4899']

export default function Dashboard() {
  const { t } = useTranslation()
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: dashboardApi.getStats,
  })

  if (isLoading) return <div className="p-8 text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>

  return (
    <div className="p-8">
      <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white mb-6">{t('dashboard.title')}</h2>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        <StatCard label={t('dashboard.activeEmployees')} value={data?.total_employees ?? 0} icon="👷" color="blue" />
        <StatCard label={t('dashboard.activeProjects')} value={data?.active_projects ?? 0} icon="🏗️" color="green" />
        <StatCard
          label={t('dashboard.equipmentWarnings')}
          value={data?.equipment_warnings.length ?? 0}
          icon="⚠️"
          color={data?.equipment_warnings.length ? 'red' : 'gray'}
        />
      </div>

      {/* Utilization chart */}
      <div className="mb-6">
        <UtilizationChart />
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

function UtilizationChart() {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const isDarkish = theme === 'dark' || theme === 'hc'
  const axisColor = isDarkish ? '#d1d5db' : '#6b7280'
  const gridColor = isDarkish ? '#374151' : '#f0f0f0'
  const tooltipBg = isDarkish ? '#1f2937' : '#ffffff'
  const tooltipBorder = isDarkish ? '#4b5563' : '#e5e7eb'
  const tooltipText = isDarkish ? '#f3f4f6' : '#111827'

  const { data = [], isLoading } = useQuery({
    queryKey: ['dashboard-utilization', 12],
    queryFn: () => dashboardApi.getUtilization(12),
  })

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
    const totalAvailable = m.departments.reduce((s, d) => s + d.available_hours, 0)
    const totalBooked = m.departments.reduce((s, d) => s + d.booked_hours, 0)
    const overallPct = totalAvailable > 0 ? (totalBooked / totalAvailable) * 100 : 0
    const entry: Record<string, string | number> = { month: m.label }
    m.departments.forEach(d => {
      const share = totalBooked > 0 ? d.booked_hours / totalBooked : 0
      entry[d.name] = Math.round(share * overallPct * 10) / 10
    })
    return entry
  })

  return (
    <div className="card">
      <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('dashboard.utilizationTitle')}</h3>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={chartData} margin={{ top: 5, right: 24, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
          <XAxis dataKey="month" tick={{ fontSize: 12, fill: axisColor }} />
          <YAxis
            domain={[0, 130]}
            tickFormatter={v => `${v}%`}
            tick={{ fontSize: 12, fill: axisColor }}
            label={{ value: t('dashboard.utilizationPct'), angle: -90, position: 'insideLeft', offset: 10, style: { fontSize: 11, fill: axisColor } }}
          />
          <Tooltip
            content={<UtilizationTooltip data={data} colorFor={colorFor}
              tooltipBg={tooltipBg} tooltipBorder={tooltipBorder} tooltipText={tooltipText} axisColor={axisColor} t={t} />}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: axisColor }} />
          <ReferenceLine
            y={100}
            stroke="#ef4444"
            strokeDasharray="5 3"
            label={{ value: t('dashboard.overbooked'), position: 'right', fill: '#ef4444', fontSize: 11 }}
          />
          {deptNames.map(name => (
            <Bar
              key={name}
              dataKey={name}
              stackId="utilization"
              fill={colorFor(name)}
              maxBarSize={48}
            />
          ))}
        </BarChart>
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
                      className={`text-right py-1.5 px-3 font-medium tabular-nums ${
                        pct > 100 ? 'text-red-600 dark:text-red-400 hc:text-red-400' : pct > 80 ? 'text-yellow-600 dark:text-yellow-400 hc:text-yellow-300' : 'text-green-700 dark:text-green-400 hc:text-green-400'
                      }`}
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

function StatCard({ label, value, icon, color }: { label: string; value: number; icon: string; color: string }) {
  const colorMap: Record<string, string> = {
    blue: 'bg-blue-50 border-blue-200 dark:bg-blue-950/30 dark:border-blue-800 hc:bg-black hc:border-2 hc:border-blue-400',
    green: 'bg-green-50 border-green-200 dark:bg-green-950/30 dark:border-green-800 hc:bg-black hc:border-2 hc:border-green-400',
    red: 'bg-red-50 border-red-200 dark:bg-red-950/30 dark:border-red-800 hc:bg-black hc:border-2 hc:border-red-400',
    yellow: 'bg-yellow-50 border-yellow-200 dark:bg-yellow-950/30 dark:border-yellow-800 hc:bg-black hc:border-2 hc:border-yellow-400',
    gray: 'bg-gray-50 border-gray-200 dark:bg-gray-800 dark:border-gray-700 hc:bg-black hc:border-2 hc:border-white',
  }
  return (
    <div className={`rounded-xl border p-5 ${colorMap[color]}`}>
      <div className="flex items-center gap-3 mb-2">
        <span className="text-2xl">{icon}</span>
        <span className="text-3xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{value}</span>
      </div>
      <p className="text-sm text-gray-600 dark:text-gray-400 hc:text-gray-200">{label}</p>
    </div>
  )
}
