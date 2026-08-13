import { useEffect, useState } from 'react'
import { Dialog } from '@headlessui/react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { format, addDays, parseISO } from 'date-fns'
import { ganttApi, masterApi } from '../../api/endpoints'
import { localizedName } from '../../utils/localizedName'
import type { AvailableEmployee } from '../../types'

interface Props {
  isOpen: boolean
  onClose: () => void
  departmentIds: number[]
  initialRange?: { start: string; end: string }
  onSelectEmployee: (employeeId: number, start: string, end: string) => void
}

export default function AvailabilitySearchModal({ isOpen, onClose, departmentIds, initialRange, onSelectEmployee }: Props) {
  const { t, i18n } = useTranslation()

  const [skillId, setSkillId] = useState<number | ''>('')
  const [startInput, setStartInput] = useState('')
  const [endInput, setEndInput] = useState('')

  // Filter bei jedem Öffnen frisch aus dem aktuellen Kontext (Gantt-Auswahl
  // oder Default-Zeitraum) setzen — analog zum reset-on-open in AbsenceModal.tsx.
  useEffect(() => {
    if (!isOpen) return
    setSkillId('')
    if (initialRange) {
      setStartInput(initialRange.start)
      setEndInput(initialRange.end)
    } else {
      const today = new Date()
      setStartInput(format(today, 'yyyy-MM-dd'))
      setEndInput(format(addDays(today, 14), 'yyyy-MM-dd'))
    }
  }, [isOpen, initialRange])

  const { data: skills = [] } = useQuery({
    queryKey: ['skills'],
    queryFn: masterApi.getSkills,
    enabled: isOpen,
  })

  const rangeValid = Boolean(startInput && endInput && endInput >= startInput)

  const departmentIdsParam = departmentIds.length > 0 ? departmentIds.join(',') : undefined

  const { data: results = [], isLoading, isFetching } = useQuery({
    queryKey: ['availability', { start: startInput, end: endInput, skillId, departmentIdsParam }],
    queryFn: () => ganttApi.searchAvailability({
      start: startInput,
      end: endInput,
      skill_id: skillId || undefined,
      department_ids: departmentIdsParam,
    }),
    enabled: isOpen && rangeValid,
  })

  function handleSelect(r: AvailableEmployee) {
    onSelectEmployee(r.employee.id, startInput, endInput)
    onClose()
  }

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white shrink-0">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('employeeSearch.title')}
            </Dialog.Title>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none">×</button>
          </div>

          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="flex gap-4 items-end flex-wrap">
              <div>
                <label className="label">{t('common.from')}</label>
                <input
                  type="date" value={startInput}
                  onChange={e => setStartInput(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label className="label">{t('common.to')}</label>
                <input
                  type="date" value={endInput} min={startInput || undefined}
                  onChange={e => setEndInput(e.target.value)}
                  className="input"
                />
              </div>
              <div className="flex-1 min-w-48">
                <label className="label">{t('employeeSearch.skillLabel')}</label>
                <select
                  value={skillId}
                  onChange={e => setSkillId(e.target.value ? Number(e.target.value) : '')}
                  className="input"
                >
                  <option value="">{t('employeeSearch.allSkills')}</option>
                  {skills.map(s => (
                    <option key={s.id} value={s.id}>{localizedName(s, i18n.language)}</option>
                  ))}
                </select>
              </div>
            </div>

            {!rangeValid && (
              <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400">{t('employeeSearch.invalidRange')}</p>
            )}

            {rangeValid && (isLoading || isFetching) ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</p>
            ) : rangeValid && results.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('employeeSearch.noResults')}</p>
            ) : rangeValid ? (
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employeeSearch.colName')}</th>
                    <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employeeSearch.colDepartment')}</th>
                    {skillId !== '' && (
                      <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employeeSearch.colSkill')}</th>
                    )}
                    <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employeeSearch.colUtilization')}</th>
                    <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employeeSearch.colAvailableHours')}</th>
                    <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employeeSearch.colAbsenceDays')}</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {results.map(r => (
                    <AvailabilityRow key={r.employee.id} result={r} showSkillColumn={skillId !== ''} onSelect={() => handleSelect(r)} />
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}

function AvailabilityRow({ result, showSkillColumn, onSelect }: { result: AvailableEmployee; showSkillColumn: boolean; onSelect: () => void }) {
  const { t, i18n } = useTranslation()
  const pct = result.capacity.utilization_pct
  const barColor = pct > 100 ? 'bg-red-500' : pct > 80 ? 'bg-yellow-400' : 'bg-green-400'
  const pctLabel = pct > 100
    ? 'text-red-700 dark:text-red-400 hc:text-red-400'
    : pct > 80
      ? 'text-yellow-700 dark:text-yellow-400 hc:text-yellow-300'
      : 'text-green-700 dark:text-green-400 hc:text-green-400'

  const skillBadge = (() => {
    switch (result.skill_status) {
      case 'VALID':
        return <span className="badge-green text-xs">{t('employeeSearch.skillValid')}</span>
      case 'EXPIRING':
        return <span className="badge-yellow text-xs">{t('employeeSearch.skillExpiring', { date: result.skill_valid_until ? format(parseISO(result.skill_valid_until), 'dd.MM.yyyy') : '' })}</span>
      case 'EXPIRED':
        return <span className="badge-red text-xs">{t('employeeSearch.skillExpired', { date: result.skill_valid_until ? format(parseISO(result.skill_valid_until), 'dd.MM.yyyy') : '' })}</span>
      default:
        return <span className="badge-gray text-xs">{t('employeeSearch.skillNone')}</span>
    }
  })()

  return (
    <tr className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
      <td className="px-3 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{result.employee.last_name}, {result.employee.first_name}</td>
      <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">{result.employee.department ? localizedName(result.employee.department, i18n.language) : '–'}</td>
      {showSkillColumn && <td className="px-3 py-2">{skillBadge}</td>}
      <td className="px-3 py-2">
        <div className="flex items-center gap-2 min-w-28">
          <div className="flex-1 h-1.5 bg-gray-100 dark:bg-gray-700 hc:bg-gray-800 rounded-full overflow-hidden">
            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(pct, 100)}%` }} />
          </div>
          <span className={`text-xs font-medium shrink-0 ${pctLabel}`}>{pct}%</span>
        </div>
      </td>
      <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">{result.capacity.available_hours}h</td>
      <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">
        {result.absence_days_in_range > 0 ? t('employeeSearch.absenceDaysCount', { count: result.absence_days_in_range }) : '–'}
      </td>
      <td className="px-3 py-2 text-right">
        <button onClick={onSelect} className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline whitespace-nowrap">
          {t('employeeSearch.createBooking')}
        </button>
      </td>
    </tr>
  )
}
