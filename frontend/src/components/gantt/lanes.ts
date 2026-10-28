// Verteilt überlappende Einträge einer Gantt-Zeile auf Spuren (0, 1, 2, ...):
// Ein Eintrag kommt in die erste Spur, deren letzter Eintrag vor seinem Beginn
// endet. Buchungen und Abwesenheiten teilen sich einen Spuren-Pool.

export interface LaneItem {
  key: string  // eindeutig über Buchungen UND Abwesenheiten hinweg, z.B. "b12" / "a7"
  start_date: string
  end_date: string
}

export function assignLanes(items: LaneItem[]): Map<string, number> {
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
