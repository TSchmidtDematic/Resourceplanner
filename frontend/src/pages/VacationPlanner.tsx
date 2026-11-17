import { useState, useMemo, useRef, useEffect, type ReactNode } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { format, addDays, parseISO, getDaysInMonth, differenceInCalendarDays } from 'date-fns'
import { employeeApi, absenceApi, holidayApi, schoolHolidayApi } from '../api/endpoints'
import { useAuth } from '../contexts/AuthContext'
import { getDateFnsLocale } from '../i18n/dateFnsLocale'
import AbsenceModal from '../components/gantt/AbsenceModal'
import { ABSENCE_COLORS, absenceIcon } from '../components/gantt/absenceStyle'
import { GERMAN_STATES } from '../utils/germanStates'
import { EMPLOYEE_COUNTRIES } from '../utils/countries'
import type { Absence, EmployeeCountry } from '../types'
import { notify } from '../components/shared/feedbackStore'

const COUNTRY_FLAGS: Record<EmployeeCountry, string> = { DE: '🇩🇪', ES: '🇪🇸', LT: '🇱🇹' }

const MONTHS = Array.from({ length: 12 }, (_, i) => i)
const MAX_DAY = 31

// Ziehen wird anhand des tatsächlichen Datums jeder Zelle verfolgt (nicht anhand
// Zeilen-/Spaltenposition) — dadurch funktioniert sowohl das Aufziehen eines neuen
// Zeitraums als auch das Verschieben/Verlängern eines bestehenden Eintrags korrekt,
// selbst wenn dabei eine Monatsspalte gewechselt wird.
interface DragState {
  mode: 'create' | 'move' | 'resize-start' | 'resize-end'
  anchorDate: string
  currentDate: string
  absenceId?: number
  originStart?: string
  originEnd?: string
}

export default function VacationPlanner() {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const locale = getDateFnsLocale(i18n.language)
  const isResource = user?.role === 'RESOURCE'

  const [employeeId, setEmployeeId] = useState<number | ''>(user?.id ?? '')
  const [year, setYear] = useState(new Date().getFullYear())

  // Mitarbeiter mit reduzierten Rechten sehen zur Urlaubskoordination auch die
  // Abwesenheiten ihrer Abteilungskolleg:innen — bearbeiten dürfen sie aber
  // weiterhin nur ihre eigene Zeile (siehe canEdit unten, serverseitig ohnehin
  // über _ensure_own_or_planner durchgesetzt).
  const { data: employees = [] } = useQuery({
    queryKey: ['employees', isResource ? user?.department_id : 'all'],
    queryFn: () => employeeApi.list({
      active_only: true,
      department_id: isResource ? (user?.department_id ?? undefined) : undefined,
    }),
    enabled: !isResource || !!user?.department_id,
  })

  useEffect(() => {
    if (isResource && user) setEmployeeId(user.id)
  }, [isResource, user])

  useEffect(() => {
    if (!isResource && employeeId === '' && employees.length > 0) setEmployeeId(employees[0].id)
  }, [isResource, employeeId, employees])

  const selectedEmployee = isResource
    ? (employees.find(e => e.id === employeeId) ?? user)
    : employees.find(e => e.id === employeeId)
  const selectedEmployeeName = selectedEmployee ? `${selectedEmployee.first_name} ${selectedEmployee.last_name}` : ''
  const selectedEmployeeCountry: EmployeeCountry = selectedEmployee?.country_code ?? 'DE'
  const selectedEmployeeState = selectedEmployeeCountry === 'DE' ? (selectedEmployee?.german_state ?? undefined) : undefined
  const canEdit = !isResource || employeeId === user?.id
  const isOwnCalendar = employeeId === user?.id

  const yearStart = `${year}-01-01`
  const yearEnd = `${year}-12-31`

  const { data: holidays = [] } = useQuery({
    queryKey: ['holidays', year, selectedEmployeeCountry, selectedEmployeeState],
    queryFn: () => holidayApi.list({ start: yearStart, end: yearEnd, country_code: selectedEmployeeCountry, state_code: selectedEmployeeState }),
  })

  const { data: schoolHolidays = [] } = useQuery({
    queryKey: ['school-holidays', year, selectedEmployeeCountry, selectedEmployeeState],
    queryFn: () => schoolHolidayApi.list({ start: yearStart, end: yearEnd, country_code: selectedEmployeeCountry, state_code: selectedEmployeeState }),
    enabled: !!selectedEmployee,
  })

  const { data: absences = [] } = useQuery({
    queryKey: ['absences', employeeId, year],
    queryFn: () => absenceApi.list({ employee_id: employeeId as number, start: yearStart, end: yearEnd }),
    enabled: !!employeeId,
  })

  // Resturlaub ist persönliche HR-Information — Kolleg:innen sehen zur
  // Koordination zwar die Abwesenheiten, aber nicht den Urlaubsstand anderer.
  const { data: vacationSummary } = useQuery({
    queryKey: ['vacation-summary', employeeId, year],
    queryFn: () => employeeApi.getVacationSummary(employeeId as number, year),
    enabled: !!employeeId && (!isResource || isOwnCalendar),
  })

  const holidayMap = useMemo(() => {
    const map = new Map<string, string>()
    holidays.forEach(h => map.set(h.date, h.name))
    return map
  }, [holidays])

  const schoolHolidayMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const h of schoolHolidays) {
      let d = parseISO(h.start_date)
      const end = parseISO(h.end_date)
      while (d <= end) {
        map.set(format(d, 'yyyy-MM-dd'), h.name)
        d = addDays(d, 1)
      }
    }
    return map
  }, [schoolHolidays])

  const absenceByDate = useMemo(() => {
    const map = new Map<string, Absence>()
    for (const a of absences) {
      let d = parseISO(a.start_date)
      const end = parseISO(a.end_date)
      while (d <= end) {
        map.set(format(d, 'yyyy-MM-dd'), a)
        d = addDays(d, 1)
      }
    }
    return map
  }, [absences])

  const qc = useQueryClient()

  // ── Ziehen: leere Zelle → neuen Zeitraum aufziehen; auf bestehende Abwesenheit
  // ziehen → den ganzen Block verschieben; an einem Balkenende ziehen → nur dieses
  // Ende verlängern/verkürzen. Ein einfacher Klick (delta = 0) tut nichts mehr —
  // das Bearbeiten geht ausschließlich per Doppelklick auf.
  const [dragState, setDragState] = useState<DragState | null>(null)
  const draggingRef = useRef(false)
  // Hält den aktuellen dragState für den window-"mouseup"-Listener bereit, ohne
  // dass der Listener bei jeder Mausbewegung (jede dragState-Änderung während
  // des Drags) ab-/neu registriert werden muss — siehe Effekt weiter unten.
  const dragStateRef = useRef<DragState | null>(null)
  useEffect(() => { dragStateRef.current = dragState }, [dragState])

  const [modalOpen, setModalOpen] = useState(false)
  const [editAbsence, setEditAbsence] = useState<Absence | undefined>()
  const [defaultRange, setDefaultRange] = useState<{ start: string; end: string } | null>(null)

  const updateAbsenceMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Pick<Absence, 'start_date' | 'end_date'>> }) =>
      absenceApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['absences', employeeId] })
      qc.invalidateQueries({ queryKey: ['gantt'] })
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  function dateStrFor(month: number, day: number): string {
    return format(new Date(year, month, day), 'yyyy-MM-dd')
  }

  function handleCellMouseDown(month: number, day: number) {
    if (!employeeId || !canEdit) return
    const ds = dateStrFor(month, day)
    const existing = absenceByDate.get(ds)
    draggingRef.current = true
    setDragState(existing
      ? { mode: 'move', anchorDate: ds, currentDate: ds, absenceId: existing.id, originStart: existing.start_date, originEnd: existing.end_date }
      : { mode: 'create', anchorDate: ds, currentDate: ds })
  }

  function handleResizeMouseDown(e: React.MouseEvent, edge: 'start' | 'end', absence: Absence) {
    e.stopPropagation()
    e.preventDefault()
    if (!canEdit) return
    draggingRef.current = true
    const anchor = edge === 'start' ? absence.start_date : absence.end_date
    setDragState({
      mode: edge === 'start' ? 'resize-start' : 'resize-end',
      anchorDate: anchor,
      currentDate: anchor,
      absenceId: absence.id,
      originStart: absence.start_date,
      originEnd: absence.end_date,
    })
  }

  function handleAbsenceDoubleClick(e: React.MouseEvent, absence: Absence) {
    e.stopPropagation()
    if (!canEdit) return
    setEditAbsence(absence)
    setDefaultRange(null)
    setModalOpen(true)
  }

  function handleCellMouseEnter(month: number, day: number) {
    if (!draggingRef.current || !dragState) return
    const ds = dateStrFor(month, day)
    setDragState(prev => (prev ? { ...prev, currentDate: ds } : prev))
  }

  useEffect(() => {
    function onMouseUp() {
      const dragState = dragStateRef.current
      if (draggingRef.current && dragState) {
        const delta = differenceInCalendarDays(parseISO(dragState.currentDate), parseISO(dragState.anchorDate))
        if (dragState.mode === 'move' && dragState.absenceId != null) {
          if (delta !== 0) {
            updateAbsenceMutation.mutate({
              id: dragState.absenceId,
              data: {
                start_date: format(addDays(parseISO(dragState.originStart!), delta), 'yyyy-MM-dd'),
                end_date: format(addDays(parseISO(dragState.originEnd!), delta), 'yyyy-MM-dd'),
              },
            })
          }
          // delta === 0 → reiner Klick, keine Aktion (Bearbeiten nur per Doppelklick)
        } else if (dragState.mode === 'resize-start' && dragState.absenceId != null) {
          let newStart = format(addDays(parseISO(dragState.originStart!), delta), 'yyyy-MM-dd')
          if (newStart > dragState.originEnd!) newStart = dragState.originEnd!
          if (newStart !== dragState.originStart) {
            updateAbsenceMutation.mutate({ id: dragState.absenceId, data: { start_date: newStart } })
          }
        } else if (dragState.mode === 'resize-end' && dragState.absenceId != null) {
          let newEnd = format(addDays(parseISO(dragState.originEnd!), delta), 'yyyy-MM-dd')
          if (newEnd < dragState.originStart!) newEnd = dragState.originStart!
          if (newEnd !== dragState.originEnd) {
            updateAbsenceMutation.mutate({ id: dragState.absenceId, data: { end_date: newEnd } })
          }
        } else {
          const from = delta <= 0 ? dragState.currentDate : dragState.anchorDate
          const to = delta <= 0 ? dragState.anchorDate : dragState.currentDate
          setEditAbsence(undefined)
          setDefaultRange({ start: from, end: to })
          setModalOpen(true)
        }
      }
      draggingRef.current = false
      setDragState(null)
    }
    window.addEventListener('mouseup', onMouseUp)
    return () => window.removeEventListener('mouseup', onMouseUp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Vorschau der neuen Position/Länge während des Verschiebens oder Verlängerns
  const preview = dragState && dragState.mode !== 'create'
    ? (() => {
        const delta = differenceInCalendarDays(parseISO(dragState.currentDate), parseISO(dragState.anchorDate))
        if (dragState.mode === 'resize-start') {
          let newStart = format(addDays(parseISO(dragState.originStart!), delta), 'yyyy-MM-dd')
          if (newStart > dragState.originEnd!) newStart = dragState.originEnd!
          return { start: newStart, end: dragState.originEnd! }
        }
        if (dragState.mode === 'resize-end') {
          let newEnd = format(addDays(parseISO(dragState.originEnd!), delta), 'yyyy-MM-dd')
          if (newEnd < dragState.originStart!) newEnd = dragState.originStart!
          return { start: dragState.originStart!, end: newEnd }
        }
        return {
          start: format(addDays(parseISO(dragState.originStart!), delta), 'yyyy-MM-dd'),
          end: format(addDays(parseISO(dragState.originEnd!), delta), 'yyyy-MM-dd'),
        }
      })()
    : null

  const remainingPct = vacationSummary && vacationSummary.entitlement > 0
    ? Math.max(0, Math.min(100, (vacationSummary.remaining_days / vacationSummary.entitlement) * 100))
    : 0

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white">{t('vacationPlanner.title')}</h2>

        <div className="flex items-center gap-3 flex-wrap">
          {(!isResource || employees.length > 1) ? (
            <select
              value={employeeId}
              onChange={e => setEmployeeId(Number(e.target.value) || '')}
              className="input text-sm w-auto"
            >
              {employees.map(e => (
                <option key={e.id} value={e.id}>
                  {e.last_name}, {e.first_name}{isResource && e.id === user?.id ? ` (${t('onlineUsers.you')})` : ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300 hc:text-white">{selectedEmployeeName}</span>
          )}
          {isResource && !isOwnCalendar && (
            <span className="badge-blue text-xs" title={t('vacationPlanner.readOnlyHint')}>{t('vacationPlanner.readOnly')}</span>
          )}

          <div className="flex items-center gap-2">
            <button className="btn-secondary py-1 px-2 text-xs" onClick={() => setYear(y => y - 1)}>‹</button>
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300 hc:text-white w-14 text-center">{year}</span>
            <button className="btn-secondary py-1 px-2 text-xs" onClick={() => setYear(y => y + 1)}>›</button>
            <button className="btn-secondary py-1 px-2 text-xs" onClick={() => setYear(new Date().getFullYear())}>
              {t('disposition.today')}
            </button>
          </div>
        </div>
      </div>

      {vacationSummary && (
        <div className="card mb-6 flex items-center gap-6 flex-wrap">
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 uppercase tracking-wide">{t('vacationPlanner.entitlement')}</p>
            <p className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{vacationSummary.entitlement} {t('vacationPlanner.days')}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 uppercase tracking-wide">{t('vacationPlanner.used')}</p>
            <p className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">{vacationSummary.used_days} {t('vacationPlanner.days')}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 uppercase tracking-wide">{t('vacationPlanner.remaining')}</p>
            <p className={`text-lg font-semibold ${vacationSummary.remaining_days < 0 ? 'text-red-600 dark:text-red-400 hc:text-red-400' : 'text-green-700 dark:text-green-400 hc:text-green-400'}`}>
              {vacationSummary.remaining_days} {t('vacationPlanner.days')}
            </p>
          </div>
          <div className="flex-1 min-w-32 max-w-xs">
            <div className="h-2 bg-gray-100 dark:bg-gray-700 hc:bg-gray-800 rounded-full overflow-hidden">
              <div className="h-full bg-green-400 dark:bg-green-500 hc:bg-green-300 rounded-full transition-all" style={{ width: `${remainingPct}%` }} />
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-4 mb-3 text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 flex-wrap">
        <LegendSwatch className="bg-amber-100 dark:bg-amber-950/40 hc:bg-gray-900" label={t('vacationPlanner.legendWeekend')} />
        <LegendSwatch className="bg-pink-200 dark:bg-pink-950/40 hc:bg-black hc:border hc:border-pink-400" label={t('vacationPlanner.legendHoliday')} />
        <LegendSwatch className="bg-indigo-50 dark:bg-indigo-950/30 hc:bg-black hc:border hc:border-indigo-400" label={t('vacationPlanner.legendSchoolHoliday')} />
        <LegendSwatch className={ABSENCE_COLORS.VACATION} label={<>{(() => { const Icon = absenceIcon('VACATION'); return <Icon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" /> })()}{t('vacationPlanner.legendVacation')}</>} />
        <LegendSwatch className={ABSENCE_COLORS.SICK} label={<>{(() => { const Icon = absenceIcon('SICK'); return <Icon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" /> })()}{t('vacationPlanner.legendSick')}</>} />
        <LegendSwatch className={ABSENCE_COLORS.OTHER} label={<>{(() => { const Icon = absenceIcon('OTHER'); return <Icon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" /> })()}{t('vacationPlanner.legendOther')}</>} />
        <span>
          {COUNTRY_FLAGS[selectedEmployeeCountry]} {selectedEmployeeCountry === 'DE'
            ? (selectedEmployeeState
                ? GERMAN_STATES.find(s => s.value === selectedEmployeeState)?.label
                : t('vacationPlanner.noStateSet'))
            : EMPLOYEE_COUNTRIES.find(c => c.value === selectedEmployeeCountry)?.label}
        </span>
        <span className="italic ml-auto">{canEdit ? t('vacationPlanner.dragHint') : t('vacationPlanner.readOnlyHint')}</span>
      </div>

      <div className="card p-0 overflow-x-auto select-none">
        <table className="text-xs w-full table-fixed min-w-[900px]" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
          <colgroup>
            <col style={{ width: '6%' }} />
            {MONTHS.map(m => <col key={m} style={{ width: `${94 / 12}%` }} />)}
          </colgroup>
          <thead>
            <tr className="bg-gray-50 dark:bg-gray-800 hc:bg-black">
              <th className="sticky left-0 bg-gray-50 dark:bg-gray-800 hc:bg-black px-2 py-2 text-gray-500 dark:text-gray-400 hc:text-gray-300 font-medium border-t border-l border-r border-b border-gray-200 dark:border-gray-700 hc:border-white">
                {selectedEmployeeName}
              </th>
              {MONTHS.map(m => (
                <th key={m} className="px-2 py-2 text-gray-700 dark:text-gray-300 hc:text-white font-semibold border-t border-r border-b border-gray-200 dark:border-gray-700 hc:border-white truncate">
                  {format(new Date(year, m, 1), 'MMMM', { locale })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: MAX_DAY }, (_, i) => i + 1).map(day => (
              <tr key={day}>
                <td className="sticky left-0 bg-white dark:bg-gray-900 hc:bg-black px-2 py-1 text-center font-mono text-gray-500 dark:text-gray-400 hc:text-gray-300 border-l border-r border-b border-gray-200 dark:border-gray-700 hc:border-white">
                  {String(day).padStart(2, '0')}
                </td>
                {MONTHS.map(month => {
                  const daysInMonth = getDaysInMonth(new Date(year, month, 1))
                  if (day > daysInMonth) {
                    return <td key={month} className="bg-gray-800 dark:bg-black border-r border-b border-gray-200 dark:border-gray-700 hc:border-white" />
                  }
                  const ds = dateStrFor(month, day)
                  const date = new Date(year, month, day)
                  const jsDay = date.getDay()
                  const isWeekend = jsDay === 0 || jsDay === 6
                  const holidayName = holidayMap.get(ds)
                  const schoolHolidayName = schoolHolidayMap.get(ds)
                  const absence = absenceByDate.get(ds)
                  const isCreateSelected = dragState?.mode === 'create'
                    && ds >= (dragState.currentDate < dragState.anchorDate ? dragState.currentDate : dragState.anchorDate)
                    && ds <= (dragState.currentDate < dragState.anchorDate ? dragState.anchorDate : dragState.currentDate)
                  const isBeingDragged = !!dragState && dragState.mode !== 'create' && dragState.absenceId === absence?.id
                  const isPreview = preview && ds >= preview.start && ds <= preview.end

                  // Nachbartage derselben Abwesenheit → keine Trennlinie/Rundung dazwischen,
                  // damit ein zusammenhängender Zeitraum als ein Balken statt Einzelzellen wirkt.
                  const prevAbsence = day > 1 ? absenceByDate.get(dateStrFor(month, day - 1)) : undefined
                  const nextAbsence = day < daysInMonth ? absenceByDate.get(dateStrFor(month, day + 1)) : undefined
                  const topConnected = !!absence && prevAbsence?.id === absence.id
                  const bottomConnected = !!absence && nextAbsence?.id === absence.id

                  const cellBg = isPreview
                    ? 'bg-blue-200 dark:bg-blue-800/60 hc:bg-blue-900'
                    : isCreateSelected
                      ? 'bg-blue-300 dark:bg-blue-700 hc:bg-blue-800'
                      : absence
                        ? ABSENCE_COLORS[absence.absence_type] ?? ABSENCE_COLORS.OTHER
                        : holidayName
                          ? 'bg-pink-200 dark:bg-pink-950/40 hc:bg-black hc:border hc:border-pink-400 text-pink-900 dark:text-pink-300 hc:text-pink-300'
                          : schoolHolidayName
                            ? 'bg-indigo-50 dark:bg-indigo-950/30 hc:bg-gray-900 hc:border hc:border-indigo-400 text-indigo-700 dark:text-indigo-300 hc:text-indigo-300'
                            : isWeekend
                              ? 'bg-amber-100 dark:bg-amber-950/40 hc:bg-gray-900 text-amber-800 dark:text-amber-300 hc:text-gray-300'
                              : 'bg-white dark:bg-gray-900 hc:bg-black'

                  // Wie in der Disposition: farbige Umrandung nur, gerundete Ecken/Umrandung
                  // nur an den tatsächlichen Enden des Balkens, damit er zusammenhängend wirkt.
                  const barBorderClass = absence
                    ? `border-l border-r ${!topConnected ? 'border-t rounded-t' : ''} ${!bottomConnected ? 'border-b rounded-b' : ''}`
                    : ''

                  const label = absence
                    ? (!topConnected ? t(`enums.absenceTypeShort.${absence.absence_type}`) : '')
                    : holidayName
                      ? holidayName
                      : isWeekend
                        ? `${format(date, 'EEEEEE', { locale })}.`
                        : ''

                  return (
                    <td
                      key={month}
                      onMouseDown={canEdit ? () => handleCellMouseDown(month, day) : undefined}
                      onMouseEnter={canEdit ? () => handleCellMouseEnter(month, day) : undefined}
                      title={holidayName
                        || (absence ? `${t(`enums.absenceType.${absence.absence_type}`)}: ${absence.start_date} – ${absence.end_date}` : undefined)
                        || schoolHolidayName}
                      className={`p-0 border-r ${bottomConnected ? '' : 'border-b'} border-gray-200 dark:border-gray-700 hc:border-white ${canEdit ? 'cursor-pointer' : ''}`}
                    >
                      <div
                        onDoubleClick={absence && canEdit ? e => handleAbsenceDoubleClick(e, absence) : undefined}
                        className={`relative min-h-[1.5rem] px-2 py-1 h-full text-center truncate
                          ${canEdit ? 'hover:ring-1 hover:ring-inset hover:ring-blue-400' : ''}
                          ${absence && canEdit ? 'cursor-grab' : ''} ${isBeingDragged ? 'opacity-40' : ''} ${cellBg} ${barBorderClass}`}
                      >
                        {absence && canEdit && !topConnected && (
                          <div
                            onMouseDown={e => handleResizeMouseDown(e, 'start', absence)}
                            className="absolute top-0 inset-x-0 h-1.5 cursor-row-resize hover:bg-black/20 dark:hover:bg-white/20 hc:hover:bg-white/30"
                          />
                        )}
                        {absence && !topConnected && (() => {
                          const Icon = absenceIcon(absence.absence_type)
                          return <Icon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" />
                        })()}
                        {label}
                        {absence && canEdit && !bottomConnected && (
                          <div
                            onMouseDown={e => handleResizeMouseDown(e, 'end', absence)}
                            className="absolute bottom-0 inset-x-0 h-1.5 cursor-row-resize hover:bg-black/20 dark:hover:bg-white/20 hc:hover:bg-white/30"
                          />
                        )}
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AbsenceModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        employeeId={employeeId as number}
        employeeName={selectedEmployeeName}
        editAbsence={editAbsence}
        defaultAbsenceType="VACATION"
        defaultStartDate={defaultRange?.start}
        defaultEndDate={defaultRange?.end}
      />
    </div>
  )
}

function LegendSwatch({ className, label }: { className: string; label: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className={`w-4 h-3 rounded border border-black/10 dark:border-white/10 ${className}`} />
      <span>{label}</span>
    </div>
  )
}
