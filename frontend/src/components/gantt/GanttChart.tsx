import { useRef, useState, useEffect, useMemo, useCallback, memo } from 'react'
import {
  addDays, differenceInDays, format, endOfMonth,
  eachMonthOfInterval, isWeekend, isSameDay, parseISO, getISOWeek,
} from 'date-fns'
import { useTranslation } from 'react-i18next'
import { getDateFnsLocale } from '../../i18n/dateFnsLocale'
import { reducedDayOffToJsDay } from '../../utils/weekdays'
import { localizedName } from '../../utils/localizedName'
import type { GanttRow, GanttBooking, PublicHoliday, Absence } from '../../types'

export type ZoomLevel = 'month' | 'week'

const ROW_HEIGHT = 64
const MONTH_H = 22
const KW_H    = 20
const DAY_H   = 26
const HEADER_HEIGHT = MONTH_H + KW_H + DAY_H  // 68px
const LEFT_PANEL_WIDTH = 240

// Überschneiden sich zwei Einträge (Buchungen und/oder Abwesenheiten) eines
// Mitarbeiters zeitlich, werden sie statt übereinander gestapelt in eigene
// "Spuren" (Lanes) nebeneinander in derselben Zeile gezeichnet — bessere
// visuelle Übersicht als sich überlappende Balken. Buchungen und Abwesenheiten
// teilen sich dabei einen gemeinsamen Spuren-Pool je Zeile (nicht getrennt
// gezählt), damit sich z.B. eine Buchung und eine Abwesenheit im selben
// Zeitraum ebenfalls nebeneinander statt übereinander darstellen. Bei genau
// einer Spur bleibt die Optik exakt wie zuvor (großer, zentrierter Balken);
// erst ab zwei Spuren wird kompakter gestapelt und die Zeile wächst entsprechend.
const SINGLE_LANE_BAR_TOP = 10
const SINGLE_LANE_BAR_H = ROW_HEIGHT - 22
const MULTI_LANE_PAD = 8
const MULTI_LANE_H = 24
const MULTI_LANE_GAP = 4

interface LaneItem {
  key: string  // eindeutig über Buchungen UND Abwesenheiten hinweg, z.B. "b12" / "a7"
  start_date: string
  end_date: string
}

function assignLanes(items: LaneItem[]): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.start_date.localeCompare(b.start_date))
  const laneEndDates: string[] = []  // laneEndDates[lane] = end_date des letzten Eintrags dieser Spur
  const laneByKey = new Map<string, number>()
  for (const item of sorted) {
    let lane = laneEndDates.findIndex(end => end < item.start_date)
    if (lane === -1) lane = laneEndDates.length
    laneEndDates[lane] = item.end_date
    laneByKey.set(item.key, lane)
  }
  return laneByKey
}

function rowHeightForLaneCount(laneCount: number): number {
  if (laneCount <= 1) return ROW_HEIGHT
  return MULTI_LANE_PAD * 2 + laneCount * MULTI_LANE_H + (laneCount - 1) * MULTI_LANE_GAP
}

// Exportiert, damit der Urlaubsplanner dieselben Farben/Icons wie die Disposition verwendet.
export const ABSENCE_COLORS: Record<string, string> = {
  VACATION: 'bg-sky-100 border-sky-400 text-sky-800 dark:bg-sky-950/50 dark:border-sky-600 dark:text-sky-300 hc:bg-black hc:border-2 hc:border-sky-400 hc:text-sky-300',
  SICK:     'bg-purple-100 border-purple-400 text-purple-800 dark:bg-purple-950/50 dark:border-purple-600 dark:text-purple-300 hc:bg-black hc:border-2 hc:border-purple-400 hc:text-purple-300',
  OTHER:    'bg-gray-100 border-gray-400 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300 hc:bg-black hc:border-2 hc:border-white hc:text-white',
}
export const ABSENCE_ICONS: Record<string, string> = {
  VACATION: '🏖',
  SICK:     '🤒',
  OTHER:    '📅',
}

export interface GanttSelection {
  employeeId: number
  startDate: string
  endDate: string
  workingDays: number
}

interface Props {
  rows: GanttRow[]
  viewStart: Date
  viewEnd: Date
  dayWidth: number
  holidays: PublicHoliday[]
  onEditBooking: (booking: GanttBooking) => void
  onManageAbsences: (employeeId: number, employeeName: string) => void
  onMoveBooking?: (booking: GanttBooking, deltaDays: number, newEmployeeId?: number) => void
  onResizeBooking?: (booking: GanttBooking, edge: 'start' | 'end', deltaDays: number) => void
  onEditAbsence?: (absence: Absence, employeeId: number, employeeName: string) => void
  onMoveAbsence?: (absence: Absence, deltaDays: number, newEmployeeId?: number) => void
  onResizeAbsence?: (absence: Absence, edge: 'start' | 'end', deltaDays: number) => void
  onWheelZoom?: (delta: number) => void
  onSelectionChange?: (sel: GanttSelection | null) => void
  // Mehrfachauswahl von Balken (Strg/Cmd+Klick) für die Sammelverschiebung —
  // Keys im Format "b{id}"/"a{id}", analog zum LaneItem.key-Schema unten.
  // Kontrolliert vom Parent (wie onSelectionChange), damit Disposition.tsx
  // die Auswahl für die Werkzeugleiste/Bulk-Mutation auslesen kann.
  selectedKeys?: Set<string>
  onToggleSelect?: (key: string) => void
  onClearSelection?: () => void
  // Steuert, ob der aktuelle Nutzer Buchungen/Abwesenheiten einer Zeile anlegen,
  // verschieben, in der Größe ändern oder bearbeiten darf. Ohne Angabe ist alles
  // erlaubt (Planer/Admin-Ansicht). Mitarbeiter mit reduzierten Rechten dürfen i.d.R.
  // nur Abwesenheiten in ihrer eigenen Zeile verwalten.
  canManage?: (kind: 'booking' | 'absence', employeeId: number) => boolean
}

type DragTarget = { kind: 'booking' | 'absence'; id: number; originEmployeeId: number }
type ResizeTarget = { kind: 'booking' | 'absence'; id: number }

const EMPTY_SELECTION: Set<string> = new Set()

export default function GanttChart({
  rows, viewStart, viewEnd, dayWidth, holidays,
  onEditBooking, onManageAbsences, onMoveBooking, onResizeBooking,
  onEditAbsence, onMoveAbsence, onResizeAbsence,
  onWheelZoom, onSelectionChange, canManage,
  selectedKeys, onToggleSelect, onClearSelection,
}: Props) {
  const selection = selectedKeys ?? EMPTY_SELECTION
  const { t, i18n } = useTranslation()
  const canManageFn = canManage ?? (() => true)
  const locale = getDateFnsLocale(i18n.language)

  const totalDays = differenceInDays(viewEnd, viewStart) + 1
  const totalWidth = totalDays * dayWidth
  // Reine Layout-/Nachschlage-Berechnungen, die nur von rows/holidays/viewStart/
  // viewEnd abhängen — per useMemo gecacht, damit sie nicht bei jedem Drag-/
  // Resize-/Selection-Zwischenschritt (State-Updates bei jeder Mausbewegung)
  // neu berechnet werden.
  const months = useMemo(
    () => eachMonthOfInterval({ start: viewStart, end: viewEnd }),
    [viewStart, viewEnd]
  )

  const holidaySet = useMemo(() => new Set(holidays.map(h => h.date)), [holidays])
  const holidayNames = useMemo(() => {
    const names: Record<string, string> = {}
    holidays.forEach(h => { names[h.date] = h.name })
    return names
  }, [holidays])

  // Pro Zeile einmalig berechnet, damit linkes Panel und Timeline exakt dieselbe
  // Zeilenhöhe verwenden (zwei getrennte .map()-Durchläufe über dieselben `rows`).
  const rowLayouts = useMemo(() => {
    const layouts = new Map<number, { lanes: Map<string, number>; laneCount: number; height: number }>()
    for (const row of rows) {
      const combined: LaneItem[] = [
        ...row.bookings.map(b => ({ key: `b${b.id}`, start_date: b.start_date, end_date: b.end_date })),
        ...row.absences.map(a => ({ key: `a${a.id}`, start_date: a.start_date, end_date: a.end_date })),
      ]
      const lanes = assignLanes(combined)
      const laneCount = lanes.size === 0 ? 0 : Math.max(...lanes.values()) + 1
      layouts.set(row.employee.id, { lanes, laneCount, height: rowHeightForLaneCount(laneCount) })
    }
    return layouts
  }, [rows])

  // ── Non-passive wheel zoom ───────────────────────────────────────────────────
  const timelineScrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = timelineScrollRef.current
    if (!el || !onWheelZoom) return
    const handler = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault()
        onWheelZoom(e.deltaY)
      }
    }
    el.addEventListener('wheel', handler, { passive: false })
    return () => el.removeEventListener('wheel', handler)
  }, [onWheelZoom])

  // ── Bar Drag-and-Drop ────────────────────────────────────────────────────────
  const [dragging, setDragging] = useState<DragTarget | null>(null)
  const [dragDeltaDays, setDragDeltaDays] = useState(0)
  const [dragOverEmployeeId, setDragOverEmployeeId] = useState<number | null>(null)
  const dragStartX = useRef(0)
  const dragHasMoved = useRef(false)
  // Strg/Cmd war beim Start des Mousedowns auf einem Balken gedrückt — beim
  // mouseup ohne Bewegung (= reiner Klick) wird dann die Auswahl umgeschaltet
  // statt der Balken verschoben.
  const ctrlClickRef = useRef(false)

  // ── Bar Resize ───────────────────────────────────────────────────────────────
  const [resizing, setResizing]           = useState<ResizeTarget | null>(null)
  const [resizeEdge, setResizeEdge]       = useState<'start' | 'end' | null>(null)
  const [resizeDeltaDays, setResizeDeltaDays] = useState(0)
  const resizeStartX    = useRef(0)
  const resizeHasMoved  = useRef(false)

  // ── Range Selection ──────────────────────────────────────────────────────────
  const [selEmpId, setSelEmpId] = useState<number | null>(null)
  const [selStartDay, setSelStartDay] = useState<number | null>(null)
  const [selEndDay, setSelEndDay] = useState<number | null>(null)
  const isSelecting = useRef(false)

  function countWorkingDays(startOff: number, endOff: number): number {
    let count = 0
    const from = Math.min(startOff, endOff)
    const to   = Math.max(startOff, endOff)
    for (let i = from; i <= to; i++) {
      const d = addDays(viewStart, i)
      const ds = format(d, 'yyyy-MM-dd')
      if (d.getDay() !== 0 && d.getDay() !== 6 && !holidaySet.has(ds)) count++
    }
    return count
  }

  function fireSelection(empId: number, startOff: number, endOff: number) {
    const from = Math.min(startOff, endOff)
    const to   = Math.max(startOff, endOff)
    const sel: GanttSelection = {
      employeeId: empId,
      startDate: format(addDays(viewStart, from), 'yyyy-MM-dd'),
      endDate:   format(addDays(viewStart, to),   'yyyy-MM-dd'),
      workingDays: countWorkingDays(from, to),
    }
    onSelectionChange?.(sel)
  }

  function handleRowMouseDown(e: React.MouseEvent<HTMLDivElement>, empId: number) {
    if (dragging !== null || resizing !== null) return
    onClearSelection?.()
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
    const day = Math.floor((e.clientX - rect.left) / dayWidth)
    isSelecting.current = true
    setSelEmpId(empId)
    setSelStartDay(day)
    setSelEndDay(day)
    dragHasMoved.current = false
    onSelectionChange?.(null)
  }

  function handleRowMouseMove(e: React.MouseEvent<HTMLDivElement>, rowEmployeeId: number) {
    // bar resize
    if (resizing !== null) {
      const dx = e.clientX - resizeStartX.current
      if (Math.abs(dx) > 2) resizeHasMoved.current = true
      if (resizeHasMoved.current) setResizeDeltaDays(Math.round(dx / dayWidth))
      return
    }
    // bar drag
    if (dragging !== null) {
      const dx = e.clientX - dragStartX.current
      if (Math.abs(dx) > 4 || rowEmployeeId !== dragging.originEmployeeId) dragHasMoved.current = true
      if (dragHasMoved.current) setDragDeltaDays(Math.round(dx / dayWidth))
      setDragOverEmployeeId(rowEmployeeId)
      return
    }
    // range selection
    if (!isSelecting.current || selEmpId === null || selStartDay === null) return
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
    const day = Math.max(0, Math.min(totalDays - 1, Math.floor((e.clientX - rect.left) / dayWidth)))
    setSelEndDay(day)
  }

  function handleRowMouseUp(_e: React.MouseEvent<HTMLDivElement>, rowEmployeeId: number) {
    // resize release
    if (resizing !== null) {
      if (resizeHasMoved.current && resizeDeltaDays !== 0 && resizeEdge) {
        if (resizing.kind === 'booking' && onResizeBooking) {
          const booking = rows.flatMap(r => r.bookings).find(b => b.id === resizing.id)
          if (booking) onResizeBooking(booking, resizeEdge, resizeDeltaDays)
        } else if (resizing.kind === 'absence' && onResizeAbsence) {
          const absence = rows.flatMap(r => r.absences).find(a => a.id === resizing.id)
          if (absence) onResizeAbsence(absence, resizeEdge, resizeDeltaDays)
        }
      }
      setResizing(null); setResizeEdge(null); setResizeDeltaDays(0); resizeHasMoved.current = false
      return
    }
    // drag release
    if (dragging !== null) {
      const newEmployeeId = rowEmployeeId !== dragging.originEmployeeId ? rowEmployeeId : undefined
      if (dragHasMoved.current && (dragDeltaDays !== 0 || newEmployeeId !== undefined)) {
        if (dragging.kind === 'booking' && onMoveBooking) {
          const booking = rows.flatMap(r => r.bookings).find(b => b.id === dragging.id)
          if (booking) onMoveBooking(booking, dragDeltaDays, newEmployeeId)
        } else if (dragging.kind === 'absence' && onMoveAbsence) {
          const absence = rows.flatMap(r => r.absences).find(a => a.id === dragging.id)
          if (absence) onMoveAbsence(absence, dragDeltaDays, newEmployeeId)
        }
      } else if (!dragHasMoved.current && ctrlClickRef.current) {
        // reiner Strg/Cmd+Klick ohne Bewegung → Balken für die Sammelverschiebung
        // markieren, statt ihn zu verschieben
        onToggleSelect?.(`${dragging.kind === 'booking' ? 'b' : 'a'}${dragging.id}`)
      }
      setDragging(null)
      setDragDeltaDays(0)
      setDragOverEmployeeId(null)
      dragHasMoved.current = false
      ctrlClickRef.current = false
      return
    }
    // range selection release
    if (isSelecting.current && selEmpId !== null && selStartDay !== null && selEndDay !== null) {
      isSelecting.current = false
      fireSelection(selEmpId, selStartDay, selEndDay)
    }
  }

  // useCallback (stabile Referenz), damit die Bar-Komponenten diese Handler
  // direkt als Prop bekommen können, statt sie pro Zeile in eine neue Inline-
  // Funktion zu wrappen — sonst wäre React.memo an den Bars wirkungslos.
  const handleBarMouseDown = useCallback((e: React.MouseEvent, kind: 'booking' | 'absence', id: number, originEmployeeId: number) => {
    if (kind === 'booking' && !onMoveBooking) return
    if (kind === 'absence' && !onMoveAbsence) return
    e.stopPropagation()
    e.preventDefault()
    // clear range selection when starting a bar drag
    setSelEmpId(null); setSelStartDay(null); setSelEndDay(null)
    onSelectionChange?.(null)
    ctrlClickRef.current = e.ctrlKey || e.metaKey
    setDragging({ kind, id, originEmployeeId })
    setDragDeltaDays(0)
    setDragOverEmployeeId(originEmployeeId)
    dragStartX.current = e.clientX
    dragHasMoved.current = false
  }, [onMoveBooking, onMoveAbsence, onSelectionChange])

  const handleResizeMouseDown = useCallback((e: React.MouseEvent, kind: 'booking' | 'absence', id: number, edge: 'start' | 'end') => {
    if (kind === 'booking' && !onResizeBooking) return
    if (kind === 'absence' && !onResizeAbsence) return
    e.stopPropagation(); e.preventDefault()
    setSelEmpId(null); setSelStartDay(null); setSelEndDay(null)
    onSelectionChange?.(null)
    setResizing({ kind, id }); setResizeEdge(edge); setResizeDeltaDays(0)
    resizeStartX.current = e.clientX; resizeHasMoved.current = false
  }, [onResizeBooking, onResizeAbsence, onSelectionChange])

  function handleTimelineMouseLeave() {
    if (resizing !== null) {
      setResizing(null); setResizeEdge(null); setResizeDeltaDays(0); resizeHasMoved.current = false
    }
    if (dragging !== null) {
      setDragging(null); setDragDeltaDays(0); setDragOverEmployeeId(null); dragHasMoved.current = false
    }
    if (isSelecting.current) {
      isSelecting.current = false
    }
  }

  // useCallback, weil als Prop an jede einzelne Bar-Komponente durchgereicht
  // (siehe React.memo an AbsenceBar/BookingBar weiter unten) — eine bei jedem
  // Render neu erzeugte Funktion würde deren Memoization sonst wirkungslos machen.
  const dayOffset = useCallback((d: Date | string): number => {
    const dt = typeof d === 'string' ? parseISO(d) : d
    return Math.max(0, differenceInDays(dt, viewStart))
  }, [viewStart])

  const today = new Date()

  function dayLabel(d: Date): string {
    if (dayWidth >= 50) return format(d, 'EEE dd', { locale })
    if (dayWidth >= 22) return format(d, 'd')
    if (dayWidth >= 10) return d.getDay() === 1 ? format(d, 'd') : ''
    return ''
  }

  function isMajorBoundary(d: Date): boolean {
    return d.getDay() === 1 || d.getDate() === 1
  }

  const selFrom = selStartDay !== null && selEndDay !== null ? Math.min(selStartDay, selEndDay) : null
  const selTo   = selStartDay !== null && selEndDay !== null ? Math.max(selStartDay, selEndDay) : null

  return (
    <div className="border border-gray-200 dark:border-gray-700 hc:border-2 hc:border-white rounded-xl overflow-hidden bg-white dark:bg-gray-900 hc:bg-black select-none">
      <div className="flex">
        {/* ─── Left sticky panel ─── */}
        <div
          className="shrink-0 bg-white dark:bg-gray-900 hc:bg-black border-r border-gray-200 dark:border-gray-700 hc:border-white z-10"
          style={{ width: LEFT_PANEL_WIDTH, minWidth: LEFT_PANEL_WIDTH }}
        >
          <div
            className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white flex items-end px-4 pb-1"
            style={{ height: HEADER_HEIGHT }}
          >
            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 hc:text-gray-200 uppercase tracking-wide">
              {t('gantt.employeeColumn')}
            </span>
          </div>

          {rows.map(row => {
            const pct = row.capacity.utilization_pct
            const barColor = pct > 100 ? 'bg-red-500' : pct > 80 ? 'bg-yellow-400' : 'bg-green-400'
            const pctLabel = pct > 100
              ? 'text-red-700 dark:text-red-400 hc:text-red-400'
              : pct > 80
                ? 'text-yellow-700 dark:text-yellow-400 hc:text-yellow-300'
                : 'text-green-700 dark:text-green-400 hc:text-green-400'
            return (
              <div
                key={row.employee.id}
                className="border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 px-3 flex flex-col justify-center gap-0.5"
                style={{ height: rowLayouts.get(row.employee.id)!.height }}
              >
                <div className="flex items-center gap-1">
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 hc:text-white leading-tight truncate flex-1">
                    {row.employee.last_name}, {row.employee.first_name}
                  </p>
                  {canManageFn('absence', row.employee.id) && (
                    <button
                      title={t('gantt.manageAbsences')}
                      onClick={() => onManageAbsences(row.employee.id, `${row.employee.first_name} ${row.employee.last_name}`)}
                      className="text-gray-300 hover:text-blue-500 dark:text-gray-600 dark:hover:text-blue-400 hc:text-gray-400 hc:hover:text-blue-300 transition-colors text-xs leading-none shrink-0"
                    >🗓</button>
                  )}
                </div>
                <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 truncate">{row.employee.department ? localizedName(row.employee.department, i18n.language) : '–'}</p>
                <div
                  className="flex items-center gap-1.5 mt-0.5"
                  title={t('gantt.productiveHoursHint', { hours: row.capacity.productive_hours })}
                >
                  <div className="flex-1 h-1.5 bg-gray-100 dark:bg-gray-700 hc:bg-gray-800 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                  </div>
                  <span className={`text-xs font-medium shrink-0 ${pctLabel}`}>{pct}%</span>
                </div>
              </div>
            )
          })}
        </div>

        {/* ─── Scrollable timeline ─── */}
        <div
          ref={timelineScrollRef}
          className="overflow-x-auto flex-1"
          style={{ overflowY: 'hidden', cursor: resizing ? 'col-resize' : dragging ? 'grabbing' : 'crosshair' }}
          onMouseLeave={handleTimelineMouseLeave}
        >
          <div style={{ width: totalWidth, minWidth: totalWidth }}>

            {/* ── Header ── */}
            <div className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-300 dark:border-gray-600 hc:border-white relative" style={{ height: HEADER_HEIGHT }}>
              {/* Month row */}
              <div className="absolute left-0 right-0 border-b border-gray-300 dark:border-gray-600 hc:border-white" style={{ top: 0, height: MONTH_H }}>
                {months.map(monthStart => {
                  const mStart = monthStart < viewStart ? viewStart : monthStart
                  const mEnd = endOfMonth(monthStart) > viewEnd ? viewEnd : endOfMonth(monthStart)
                  const left = dayOffset(mStart) * dayWidth
                  const width = (differenceInDays(mEnd, mStart) + 1) * dayWidth
                  return (
                    <div
                      key={monthStart.toISOString()}
                      className="absolute top-0 bottom-0 border-r-2 border-gray-400 dark:border-gray-600 hc:border-white flex items-center px-2"
                      style={{ left, width, overflow: 'hidden' }}
                    >
                      <span className="text-xs font-bold text-gray-700 dark:text-gray-300 hc:text-white whitespace-nowrap">
                        {format(monthStart, dayWidth < 10 ? 'MMM yy' : 'MMMM yyyy', { locale })}
                      </span>
                    </div>
                  )
                })}
              </div>

              {/* KW row */}
              {(() => {
                const segments: { week: number; left: number; width: number }[] = []
                for (let i = 0; i < totalDays; ) {
                  const d = addDays(viewStart, i)
                  const week = getISOWeek(d)
                  let j = i + 1
                  while (j < totalDays && addDays(viewStart, j).getDay() !== 1) j++
                  segments.push({ week, left: i * dayWidth, width: (j - i) * dayWidth })
                  i = j
                }
                return (
                  <div className="absolute left-0 right-0 border-b border-gray-300 dark:border-gray-600 hc:border-white" style={{ top: MONTH_H, height: KW_H }}>
                    {segments.map(({ week, left, width }) => (
                      <div
                        key={`kw-${left}`}
                        className="absolute flex items-center justify-center border-r border-gray-300 dark:border-gray-600 hc:border-white text-gray-500 dark:text-gray-400 hc:text-gray-200 font-medium select-none"
                        style={{ left, width, height: KW_H, fontSize: 10 }}
                      >
                        {width > 16 ? (dayWidth >= 16 ? `KW ${week}` : `${week}`) : ''}
                      </div>
                    ))}
                  </div>
                )
              })()}

              {/* Day row */}
              <div className="absolute left-0 right-0" style={{ top: MONTH_H + KW_H, height: DAY_H }}>
                {Array.from({ length: totalDays }, (_, i) => {
                  const d = addDays(viewStart, i)
                  const dateStr = format(d, 'yyyy-MM-dd')
                  const isHoliday = holidaySet.has(dateStr)
                  const isToday = isSameDay(d, today)
                  const isWE = isWeekend(d)
                  const isMajor = isMajorBoundary(d)
                  const label = dayLabel(d)

                  return (
                    <div
                      key={i}
                      title={isHoliday ? holidayNames[dateStr] : undefined}
                      className={`absolute flex items-center justify-center text-center leading-tight border-r
                        ${isMajor ? 'border-r-gray-400 dark:border-r-gray-600 hc:border-r-white' : 'border-r-gray-200 dark:border-r-gray-700 hc:border-r-gray-600'}
                        ${isToday ? 'bg-blue-100 text-blue-700 font-bold dark:bg-blue-900/50 dark:text-blue-300 hc:bg-black hc:text-blue-300 hc:border hc:border-blue-400'
                          : isHoliday ? 'bg-amber-50 text-amber-600 font-semibold dark:bg-amber-950/40 dark:text-amber-400 hc:bg-black hc:text-amber-300'
                          : isWE ? 'bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500 hc:bg-gray-900 hc:text-gray-400'
                          : 'text-gray-600 dark:text-gray-400 hc:text-gray-200'}`}
                      style={{ left: i * dayWidth, width: dayWidth, height: DAY_H, fontSize: Math.min(11, dayWidth * 0.45) }}
                    >
                      {label}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* ── Resource rows ── */}
            {rows.map(row => {
              const canManageBookingsHere = canManageFn('booking', row.employee.id)
              const canManageAbsencesHere = canManageFn('absence', row.employee.id)
              const rowInteractable = canManageBookingsHere || canManageAbsencesHere
              const { lanes, laneCount, height: rowHeight } = rowLayouts.get(row.employee.id)!
              return (
              <div
                key={row.employee.id}
                className={`relative border-b border-gray-100 dark:border-gray-800 hc:border-gray-700
                  ${dragging && dragOverEmployeeId === row.employee.id && dragging.originEmployeeId !== row.employee.id
                    ? 'bg-blue-50 ring-1 ring-inset ring-blue-300 dark:bg-blue-950/40 dark:ring-blue-700 hc:bg-blue-950 hc:ring-2 hc:ring-blue-400' : ''}`}
                style={{ height: rowHeight, width: totalWidth, cursor: !rowInteractable ? 'default' : resizing ? 'col-resize' : dragging ? 'grabbing' : 'crosshair' }}
                onMouseDown={e => { if (rowInteractable) handleRowMouseDown(e, row.employee.id) }}
                onMouseMove={e => handleRowMouseMove(e, row.employee.id)}
                onMouseUp={e => handleRowMouseUp(e, row.employee.id)}
              >
                {/* Day columns */}
                {Array.from({ length: totalDays }, (_, i) => {
                  const d = addDays(viewStart, i)
                  const dateStr = format(d, 'yyyy-MM-dd')
                  const isHoliday = holidaySet.has(dateStr)
                  const isWE = isWeekend(d)
                  const isMajor = isMajorBoundary(d)
                  const isToday = isSameDay(d, today)
                  const isSelected = selEmpId === row.employee.id && selFrom !== null && i >= selFrom && i <= selTo!
                  const isFixedDayOff = row.employee.reduced_day_off != null
                    && d.getDay() === reducedDayOffToJsDay(row.employee.reduced_day_off)

                  return (
                    <div
                      key={i}
                      className={`absolute inset-y-0 border-r pointer-events-none
                        ${isMajor ? 'border-r-gray-300 dark:border-r-gray-700 hc:border-r-gray-600' : 'border-r-gray-100 dark:border-r-gray-800 hc:border-r-gray-800'}
                        ${isSelected ? 'bg-blue-200/50 dark:bg-blue-900/40 hc:bg-blue-950/70'
                          : isToday ? 'bg-blue-50/40 dark:bg-blue-950/30 hc:bg-blue-950/50'
                          : isHoliday ? 'bg-amber-50/60 dark:bg-amber-950/30 hc:bg-amber-950/50'
                          : isFixedDayOff ? 'bg-indigo-50/70 dark:bg-indigo-950/30 hc:bg-indigo-950/50'
                          : isWE ? 'bg-gray-50/80 dark:bg-gray-800/60 hc:bg-gray-900/80'
                          : ''}`}
                      style={{ left: i * dayWidth, width: dayWidth }}
                    />
                  )
                })}

                {/* Today line */}
                {(() => {
                  const offset = dayOffset(today)
                  if (offset < 0 || offset >= totalDays) return null
                  return (
                    <div
                      className="absolute inset-y-0 w-0.5 bg-blue-400 dark:bg-blue-500 hc:bg-blue-300 opacity-60 pointer-events-none z-10"
                      style={{ left: offset * dayWidth + dayWidth / 2 }}
                    />
                  )
                })()}

                {/* Selection label */}
                {selEmpId === row.employee.id && selFrom !== null && selTo !== null && (
                  <div
                    className="absolute top-1 pointer-events-none z-20 bg-blue-600 dark:bg-blue-500 hc:bg-blue-300 hc:text-black text-white text-xs px-1.5 py-0.5 rounded shadow"
                    style={{ left: selFrom * dayWidth + 4 }}
                  >
                    {countWorkingDays(selFrom, selTo)} AT
                  </div>
                )}

                {/* Absence bars */}
                {row.absences.map(a => (
                  <AbsenceBar
                    key={`abs-${a.id}`}
                    absence={a}
                    lane={lanes.get(`a${a.id}`) ?? 0}
                    laneCount={laneCount}
                    dayOffset={dayOffset}
                    dayWidth={dayWidth}
                    totalDays={totalDays}
                    employeeId={row.employee.id}
                    employeeName={`${row.employee.first_name} ${row.employee.last_name}`}
                    onEdit={canManageAbsencesHere ? onEditAbsence : undefined}
                    selected={selection.has(`a${a.id}`)}
                    isDragging={dragging?.kind === 'absence' && dragging.id === a.id}
                    onBarMouseDown={handleBarMouseDown}
                    canDrag={canManageAbsencesHere && !!onMoveAbsence}
                    isResizing={resizing?.kind === 'absence' && resizing.id === a.id}
                    resizeEdge={resizing?.kind === 'absence' && resizing.id === a.id ? resizeEdge : null}
                    resizeDeltaDays={resizing?.kind === 'absence' && resizing.id === a.id ? resizeDeltaDays : 0}
                    onResizeMouseDown={canManageAbsencesHere && onResizeAbsence ? handleResizeMouseDown : undefined}
                  />
                ))}

                {/* Booking bars */}
                {row.bookings.map(b => (
                  <BookingBar
                    key={b.id}
                    booking={b}
                    lane={lanes.get(`b${b.id}`) ?? 0}
                    laneCount={laneCount}
                    dayOffset={dayOffset}
                    dayWidth={dayWidth}
                    totalDays={totalDays}
                    employeeId={row.employee.id}
                    // Ansehen (Doppelklick) ist unabhängig von canManage
                    // immer möglich — die Infos stehen ohnehin schon im
                    // Hover-Tooltip für jede Rolle sichtbar; der Elternteil
                    // entscheidet, ob ein echter Edit- oder ein Nur-Lese-
                    // Handler übergeben wird. Verschieben/Resize bleibt
                    // separat über canDrag gesperrt.
                    onEdit={onEditBooking}
                    selected={selection.has(`b${b.id}`)}
                    isDragging={dragging?.kind === 'booking' && dragging.id === b.id}
                    onBarMouseDown={handleBarMouseDown}
                    canDrag={canManageBookingsHere && !!onMoveBooking}
                    isResizing={resizing?.kind === 'booking' && resizing.id === b.id}
                    resizeEdge={resizing?.kind === 'booking' && resizing.id === b.id ? resizeEdge : null}
                    resizeDeltaDays={resizing?.kind === 'booking' && resizing.id === b.id ? resizeDeltaDays : 0}
                    onResizeMouseDown={canManageBookingsHere && onResizeBooking ? handleResizeMouseDown : undefined}
                  />
                ))}

                {/* Drag ghost — faded preview of the bar at its would-be drop position, shown in whichever row the cursor is currently over */}
                {dragging && dragOverEmployeeId === row.employee.id && (() => {
                  if (dragging.kind === 'booking') {
                    const booking = rows.flatMap(r => r.bookings).find(b => b.id === dragging.id)
                    if (!booking) return null
                    return (
                      <BookingDragGhost
                        booking={booking}
                        dayOffset={dayOffset}
                        dayWidth={dayWidth}
                        rowHeight={ROW_HEIGHT}
                        totalDays={totalDays}
                        deltaDays={dragDeltaDays}
                      />
                    )
                  }
                  const absence = rows.flatMap(r => r.absences).find(a => a.id === dragging.id)
                  if (!absence) return null
                  return (
                    <AbsenceDragGhost
                      absence={absence}
                      dayOffset={dayOffset}
                      dayWidth={dayWidth}
                      rowHeight={ROW_HEIGHT}
                      totalDays={totalDays}
                      deltaDays={dragDeltaDays}
                    />
                  )
                })()}
              </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 px-4 py-2 border-t border-gray-200 dark:border-gray-700 hc:border-white bg-gray-50 dark:bg-gray-800 hc:bg-black text-xs text-gray-600 dark:text-gray-300 hc:text-gray-200 flex-wrap">
        <LegendItem color="bg-green-300 border-green-500 dark:bg-green-800 dark:border-green-500 hc:bg-black hc:border-2 hc:border-green-400" label={t('gantt.legendHard')} />
        <LegendItem color="bg-yellow-200 border-yellow-400 dark:bg-yellow-900 dark:border-yellow-500 hc:bg-black hc:border-2 hc:border-yellow-400" label={t('gantt.legendSoft')} />
        <LegendItem color="bg-teal-200 border-teal-500 dark:bg-teal-800 dark:border-teal-500 hc:bg-black hc:border-2 hc:border-teal-400" label={t('gantt.legendCompleted')} />
        <div className="flex items-center gap-1.5">
          <span className="text-sm leading-none">✈</span>
          <span>{t('gantt.legendTravel')}</span>
        </div>
        <LegendItem color="bg-red-100 border-red-500 ring-1 ring-red-400 dark:bg-red-950/50 hc:bg-black hc:border-2" label={t('gantt.legendHoursExceeded')} />
        <LegendItem color="bg-green-100 border-green-500 ring-1 ring-orange-400 dark:bg-green-950/50 hc:bg-black hc:border-2" label={t('gantt.legendSkillVisa')} />
        <LegendItem color="bg-yellow-100 border-yellow-400 ring-1 ring-amber-400 dark:bg-yellow-950/50 hc:bg-black hc:border-2" label={t('gantt.legendOutsideDates')} />
        <LegendItem color="bg-sky-100 border-sky-400 dark:bg-sky-950/50 dark:border-sky-600 hc:bg-black hc:border-2 hc:border-sky-400" label={t('gantt.legendVacation')} />
        <LegendItem color="bg-purple-100 border-purple-400 dark:bg-purple-950/50 dark:border-purple-600 hc:bg-black hc:border-2 hc:border-purple-400" label={t('gantt.legendSick')} />
        <LegendItem color="bg-amber-50 border-amber-300 dark:bg-amber-950/40 dark:border-amber-700 hc:bg-black hc:border-2 hc:border-amber-400" label={t('gantt.legendHoliday')} />
        <LegendItem color="bg-indigo-50 border-indigo-200 dark:bg-indigo-950/40 dark:border-indigo-700 hc:bg-black hc:border-2 hc:border-indigo-400" label={t('gantt.legendFixedDayOff')} />
        <span className="ml-auto text-gray-400 dark:text-gray-500 hc:text-gray-300 italic">{t('gantt.hint')}</span>
      </div>
    </div>
  )
}

// ─── Absence Bar ──────────────────────────────────────────────────────────────

const AbsenceBar = memo(function AbsenceBar({
  absence, lane, laneCount, dayOffset, dayWidth, totalDays, employeeId, employeeName, onEdit,
  selected, isDragging, onBarMouseDown, canDrag,
  isResizing, resizeEdge, resizeDeltaDays, onResizeMouseDown,
}: {
  absence: Absence; lane: number; laneCount: number; dayOffset: (d: string) => number; dayWidth: number
  totalDays: number; employeeId: number; employeeName: string
  onEdit?: (absence: Absence, employeeId: number, employeeName: string) => void
  selected: boolean
  isDragging: boolean
  onBarMouseDown: (e: React.MouseEvent, kind: 'booking' | 'absence', id: number, employeeId: number) => void; canDrag: boolean
  isResizing: boolean; resizeEdge: 'start' | 'end' | null; resizeDeltaDays: number
  onResizeMouseDown?: (e: React.MouseEvent, kind: 'booking' | 'absence', id: number, edge: 'start' | 'end') => void
}) {
  const { t } = useTranslation()
  const BAR_TOP = laneCount > 1 ? MULTI_LANE_PAD + lane * (MULTI_LANE_H + MULTI_LANE_GAP) : SINGLE_LANE_BAR_TOP
  const BAR_H = laneCount > 1 ? MULTI_LANE_H : SINGLE_LANE_BAR_H
  const left = dayOffset(absence.start_date) * dayWidth
  const right = (dayOffset(absence.end_date) + 1) * dayWidth
  const clampedLeft = Math.max(left, 0)
  const clampedWidth = Math.min(Math.max(right - left, dayWidth), totalDays * dayWidth - clampedLeft)
  if (clampedWidth <= 0) return null
  const colorClass = ABSENCE_COLORS[absence.absence_type] ?? ABSENCE_COLORS.OTHER
  const icon = ABSENCE_ICONS[absence.absence_type] ?? '📅'
  const typeLabel = t(`enums.absenceTypeShort.${absence.absence_type}`)
  const tooltip = `${typeLabel}: ${absence.start_date} – ${absence.end_date}${absence.notes ? '\n' + absence.notes : ''}`

  return (
    <>
      <div
        className={`absolute rounded border overflow-hidden flex items-center px-1.5 gap-1 text-xs font-medium z-10 opacity-90
          ${colorClass}
          ${selected ? 'outline outline-2 outline-offset-1 outline-blue-500 dark:outline-blue-400 hc:outline-blue-300' : ''}
          ${isDragging ? 'opacity-30' : 'hover:opacity-100 transition-opacity'}
          ${canDrag && !isDragging ? 'cursor-grab' : onEdit ? 'cursor-pointer' : ''}`}
        style={{ left: clampedLeft, width: clampedWidth, top: BAR_TOP, height: BAR_H }}
        title={tooltip}
        onMouseDown={e => { if (!isDragging && canDrag) onBarMouseDown(e, 'absence', absence.id, employeeId) }}
        onClick={e => e.stopPropagation()}
        onDoubleClick={e => { if (!isDragging && onEdit) { e.stopPropagation(); onEdit(absence, employeeId, employeeName) } }}
      >
        {onResizeMouseDown && dayWidth >= 10 && (
          <div
            className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-black/20 dark:hover:bg-white/20 hc:hover:bg-white/30 rounded-l z-20 shrink-0"
            onMouseDown={e => onResizeMouseDown(e, 'absence', absence.id, 'start')}
            onClick={e => e.stopPropagation()}
            onDoubleClick={e => e.stopPropagation()}
          />
        )}
        <span className="shrink-0">{icon}</span>
        {clampedWidth > 40 && <span className="truncate">{typeLabel}</span>}
        {onResizeMouseDown && dayWidth >= 10 && (
          <div
            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-black/20 dark:hover:bg-white/20 hc:hover:bg-white/30 rounded-r z-20 shrink-0"
            onMouseDown={e => onResizeMouseDown(e, 'absence', absence.id, 'end')}
            onClick={e => e.stopPropagation()}
            onDoubleClick={e => e.stopPropagation()}
          />
        )}
      </div>
      {/* Resize ghost bar */}
      {isResizing && resizeDeltaDays !== 0 && resizeEdge && (() => {
        const ghostLeft  = resizeEdge === 'start' ? clampedLeft + resizeDeltaDays * dayWidth : clampedLeft
        const ghostWidth = resizeEdge === 'start'
          ? Math.max(clampedWidth - resizeDeltaDays * dayWidth, dayWidth)
          : Math.max(clampedWidth + resizeDeltaDays * dayWidth, dayWidth)
        return (
          <div
            className={`absolute rounded border-2 border-blue-500 dark:border-blue-400 hc:border-blue-300 border-dashed flex items-center px-1.5 gap-1 text-xs font-medium pointer-events-none z-10 ${colorClass} opacity-70`}
            style={{ left: ghostLeft, width: ghostWidth, top: BAR_TOP, height: BAR_H }}
          >
            <span className="shrink-0">{icon}</span>
          </div>
        )
      })()}
    </>
  )
})

// ─── Absence Drag Ghost ─────────────────────────────────────────────────────────
// Faded preview shown in whichever row the cursor is currently over while dragging,
// so the exact drop day/row is visible even when moving across employee rows.

function AbsenceDragGhost({
  absence, dayOffset, dayWidth, rowHeight, totalDays, deltaDays,
}: {
  absence: Absence; dayOffset: (d: string) => number; dayWidth: number
  rowHeight: number; totalDays: number; deltaDays: number
}) {
  const { t } = useTranslation()
  const BAR_TOP = 10, BAR_H = rowHeight - 22
  const left = dayOffset(absence.start_date) * dayWidth
  const right = (dayOffset(absence.end_date) + 1) * dayWidth
  const clampedLeft = Math.max(left, 0)
  const clampedWidth = Math.min(Math.max(right - left, dayWidth), totalDays * dayWidth - clampedLeft)
  if (clampedWidth <= 0) return null
  const finalLeft = clampedLeft + deltaDays * dayWidth
  if (finalLeft + clampedWidth <= 0 || finalLeft >= totalDays * dayWidth) return null
  const colorClass = ABSENCE_COLORS[absence.absence_type] ?? ABSENCE_COLORS.OTHER
  const icon = ABSENCE_ICONS[absence.absence_type] ?? '📅'
  const typeLabel = t(`enums.absenceTypeShort.${absence.absence_type}`)

  return (
    <div
      className={`absolute rounded border-2 border-blue-500 dark:border-blue-400 hc:border-blue-300 border-dashed flex items-center px-1.5 gap-1 text-xs font-medium pointer-events-none z-30 opacity-60 ${colorClass}`}
      style={{ left: finalLeft, width: clampedWidth, top: BAR_TOP, height: BAR_H }}
    >
      <span className="shrink-0">{icon}</span>
      {clampedWidth > 40 && <span className="truncate">{typeLabel}</span>}
    </div>
  )
}

// ─── Booking Bar ──────────────────────────────────────────────────────────────

function bookingBarColorClasses(booking: GanttBooking): string {
  // Als abgeschlossen gemeldete Einsätze bekommen unabhängig vom Buchungstyp
  // eine eigene Farbe (Teal) — im gesamten Gantt-Chart sonst nirgends
  // verwendet, damit sie sich weder mit Hard-Booking (Grün), Soft-Booking
  // (Gelb) noch mit einer der Abwesenheits-/Konflikt-Farben verwechseln lässt.
  if (booking.completed) {
    return 'bg-teal-200 border-teal-500 text-teal-900 dark:bg-teal-900/60 dark:border-teal-500 dark:text-teal-200 hc:bg-black hc:border-2 hc:border-teal-400 hc:text-teal-300'
  }
  return booking.booking_type === 'HARD'
    ? 'bg-green-200 border-green-500 text-green-900 dark:bg-green-900/60 dark:border-green-500 dark:text-green-200 hc:bg-black hc:border-2 hc:border-green-400 hc:text-green-300'
    : 'bg-yellow-100 border-yellow-400 text-yellow-900 dark:bg-yellow-900/50 dark:border-yellow-500 dark:text-yellow-200 hc:bg-black hc:border-2 hc:border-yellow-400 hc:text-yellow-300'
}

const BookingBar = memo(function BookingBar({
  booking, lane, laneCount, dayOffset, dayWidth, totalDays, employeeId, onEdit,
  selected, isDragging, onBarMouseDown, canDrag,
  isResizing, resizeEdge, resizeDeltaDays, onResizeMouseDown,
}: {
  booking: GanttBooking; lane: number; laneCount: number; dayOffset: (d: string) => number; dayWidth: number
  totalDays: number; employeeId: number; onEdit?: (b: GanttBooking) => void
  selected: boolean
  isDragging: boolean
  onBarMouseDown: (e: React.MouseEvent, kind: 'booking' | 'absence', id: number, employeeId: number) => void; canDrag: boolean
  isResizing: boolean; resizeEdge: 'start' | 'end' | null; resizeDeltaDays: number
  onResizeMouseDown?: (e: React.MouseEvent, kind: 'booking' | 'absence', id: number, edge: 'start' | 'end') => void
}) {
  const { t } = useTranslation()
  const BAR_TOP = laneCount > 1 ? MULTI_LANE_PAD + lane * (MULTI_LANE_H + MULTI_LANE_GAP) : SINGLE_LANE_BAR_TOP
  const BAR_H = laneCount > 1 ? MULTI_LANE_H : SINGLE_LANE_BAR_H
  const workLeft = dayOffset(booking.start_date) * dayWidth
  const workRight = (dayOffset(booking.end_date) + 1) * dayWidth
  const clampedLeft = Math.max(workLeft, 0)
  const clampedWidth = Math.min(Math.max(workRight - workLeft, dayWidth), totalDays * dayWidth - clampedLeft)
  if (clampedWidth <= 0) return null

  const isHard = booking.booking_type === 'HARD'
  const barColor = bookingBarColorClasses(booking)
  const hasHoursExceeded   = booking.clash_reasons.some(c => c.clash_type === 'DAILY_HOURS_EXCEEDED')
  const hasSkillConflict   = booking.clash_reasons.some(c => c.clash_type.includes('SKILL'))
  const hasAbsenceConflict = booking.clash_reasons.some(c => c.clash_type === 'ABSENCE_CONFLICT')
  const hasOutsideDates    = booking.clash_reasons.some(c => c.clash_type === 'OUTSIDE_PROJECT_DATES')
  const conflictRing = hasHoursExceeded ? 'ring-2 ring-red-500 ring-inset dark:ring-red-400 hc:ring-red-400'
    : (hasSkillConflict || hasAbsenceConflict) ? 'ring-2 ring-orange-500 ring-inset dark:ring-orange-400 hc:ring-orange-400'
    : hasOutsideDates ? 'ring-2 ring-amber-400 ring-inset dark:ring-amber-400 hc:ring-amber-300' : ''

  const projectLabel = booking.project_number + (booking.project_name ? ` — ${booking.project_name}` : '')
  const label = isHard ? projectLabel : (booking.placeholder_name ? `${booking.placeholder_name} · ${projectLabel}` : projectLabel)

  // working days (weekends only, no holidays — for display)
  let workDays = 0
  let cur = parseISO(booking.start_date)
  const endDt = parseISO(booking.end_date)
  while (cur <= endDt) { if (cur.getDay() !== 0 && cur.getDay() !== 6) workDays++; cur = addDays(cur, 1) }
  const totalH = Math.round(booking.hours_per_day * Math.max(workDays, 1))

  const tooltip = [
    `${booking.project_number} — ${booking.project_name}`,
    isHard ? t('gantt.bookingTypeHard') : t('gantt.bookingTypeSoft'),
    t('gantt.workLocationLine', { location: t(`enums.workLocation.${booking.work_location}`), hours: booking.hours_per_day }),
    `${booking.start_date} → ${booking.end_date}`,
    booking.travel_out ? t('bookingModal.departure') + ` (${booking.start_date})` : '',
    booking.travel_back ? t('bookingModal.arrival') + ` (${booking.end_date})` : '',
    ...booking.clash_reasons.map(c => c.message),
    booking.notes || '',
  ].filter(Boolean).join('\n')

  return (
    <>
      <div
        className={`absolute rounded border overflow-hidden flex items-center px-1.5 gap-1 text-xs font-medium z-10
          ${barColor} ${conflictRing}
          ${selected ? 'outline outline-2 outline-offset-1 outline-blue-500 dark:outline-blue-400 hc:outline-blue-300' : ''}
          ${isDragging ? 'opacity-30' : 'hover:opacity-90 transition-opacity'}
          ${canDrag && !isDragging ? 'cursor-grab' : 'cursor-pointer'}`}
        style={{ left: clampedLeft, width: clampedWidth, top: BAR_TOP, height: BAR_H }}
        title={tooltip}
        onMouseDown={e => { if (!isDragging && canDrag) onBarMouseDown(e, 'booking', booking.id, employeeId) }}
        onClick={e => e.stopPropagation()}
        onDoubleClick={e => { if (!isDragging && onEdit) { e.stopPropagation(); onEdit(booking) } }}
      >
        {booking.travel_out && (
          <div
            className="absolute inset-y-0 left-0 bg-indigo-600/40 border-r-2 border-dashed border-white/70 pointer-events-none"
            style={{ width: Math.min(dayWidth, clampedWidth) }}
          />
        )}
        {booking.travel_back && (
          <div
            className="absolute inset-y-0 right-0 bg-indigo-600/40 border-l-2 border-dashed border-white/70 pointer-events-none"
            style={{ width: Math.min(dayWidth, clampedWidth) }}
          />
        )}
        {hasHoursExceeded   && <span className="text-red-600 dark:text-red-400 hc:text-red-400 shrink-0" title={t('gantt.hoursExceededTitle')}>🔴</span>}
        {hasAbsenceConflict && <span className="shrink-0" title={t('gantt.absenceConflictTitle')}>🏖</span>}
        {hasSkillConflict   && <span className="shrink-0" title={t('gantt.missingSkillTitle')}>🎓</span>}
        {hasOutsideDates    && <span className="shrink-0" title={t('gantt.outsideProjectDatesTitle')}>📆</span>}
        {booking.completed  && <span className="shrink-0" title={t('gantt.completedTitle')}>✅</span>}
        {/* Resize handle — start */}
        {onResizeMouseDown && dayWidth >= 10 && (
          <div
            className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-black/20 dark:hover:bg-white/20 hc:hover:bg-white/30 rounded-l z-20 shrink-0"
            onMouseDown={e => onResizeMouseDown(e, 'booking', booking.id, 'start')}
            onClick={e => e.stopPropagation()}
            onDoubleClick={e => e.stopPropagation()}
          />
        )}
        {booking.travel_out && dayWidth >= 14 && <span className="shrink-0" title={t('bookingModal.departure')}>✈</span>}
        <span className="truncate">{label}</span>
        {dayWidth >= 20 && <span className="ml-auto shrink-0 opacity-70 text-xs">{totalH}h</span>}
        {booking.travel_back && dayWidth >= 14 && <span className="shrink-0" title={t('bookingModal.arrival')}>✈</span>}
        {/* Resize handle — end */}
        {onResizeMouseDown && dayWidth >= 10 && (
          <div
            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-black/20 dark:hover:bg-white/20 hc:hover:bg-white/30 rounded-r z-20 shrink-0"
            onMouseDown={e => onResizeMouseDown(e, 'booking', booking.id, 'end')}
            onClick={e => e.stopPropagation()}
            onDoubleClick={e => e.stopPropagation()}
          />
        )}
      </div>
      {/* Resize ghost bar */}
      {isResizing && resizeDeltaDays !== 0 && resizeEdge && (() => {
        const ghostLeft  = resizeEdge === 'start' ? clampedLeft + resizeDeltaDays * dayWidth : clampedLeft
        const ghostWidth = resizeEdge === 'start'
          ? Math.max(clampedWidth - resizeDeltaDays * dayWidth, dayWidth)
          : Math.max(clampedWidth + resizeDeltaDays * dayWidth, dayWidth)
        return (
          <div
            className={`absolute rounded border-2 border-blue-500 dark:border-blue-400 hc:border-blue-300 border-dashed flex items-center px-1.5 gap-1 text-xs font-medium pointer-events-none z-10 ${barColor} opacity-70`}
            style={{ left: ghostLeft, width: ghostWidth, top: BAR_TOP, height: BAR_H }}
          >
            <span className="truncate">{label}</span>
          </div>
        )
      })()}
    </>
  )
})

// ─── Booking Drag Ghost ─────────────────────────────────────────────────────────
// Faded preview shown in whichever row the cursor is currently over while dragging,
// so the exact drop day/row is visible even when moving across employee rows.

function BookingDragGhost({
  booking, dayOffset, dayWidth, rowHeight, totalDays, deltaDays,
}: {
  booking: GanttBooking; dayOffset: (d: string) => number; dayWidth: number
  rowHeight: number; totalDays: number; deltaDays: number
}) {
  const BAR_TOP = 10, BAR_H = rowHeight - 22
  const workLeft = dayOffset(booking.start_date) * dayWidth
  const workRight = (dayOffset(booking.end_date) + 1) * dayWidth
  const clampedLeft = Math.max(workLeft, 0)
  const clampedWidth = Math.min(Math.max(workRight - workLeft, dayWidth), totalDays * dayWidth - clampedLeft)
  if (clampedWidth <= 0) return null
  const finalLeft = clampedLeft + deltaDays * dayWidth
  if (finalLeft + clampedWidth <= 0 || finalLeft >= totalDays * dayWidth) return null
  const barColor = bookingBarColorClasses(booking)
  const projectLabel = booking.project_number + (booking.project_name ? ` — ${booking.project_name}` : '')
  const label = booking.booking_type === 'HARD'
    ? projectLabel
    : (booking.placeholder_name ? `${booking.placeholder_name} · ${projectLabel}` : projectLabel)

  return (
    <div
      className={`absolute rounded border-2 border-blue-500 dark:border-blue-400 hc:border-blue-300 border-dashed flex items-center px-1.5 gap-1 text-xs font-medium pointer-events-none z-30 opacity-60 ${barColor}`}
      style={{ left: finalLeft, width: clampedWidth, top: BAR_TOP, height: BAR_H }}
    >
      <span className="truncate">{label}</span>
    </div>
  )
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className={`w-5 h-3 rounded border ${color}`} />
      <span>{label}</span>
    </div>
  )
}
