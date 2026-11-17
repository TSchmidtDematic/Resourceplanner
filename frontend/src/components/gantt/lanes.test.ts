import { describe, expect, it } from 'vitest'
import { assignLanes } from './lanes'

const item = (key: string, start_date: string, end_date: string) => ({ key, start_date, end_date })

describe('assignLanes', () => {
  it('legt nicht überlappende Einträge in dieselbe Spur', () => {
    const lanes = assignLanes([item('b1', '2026-11-02', '2026-11-04'), item('b2', '2026-11-05', '2026-11-06')])
    expect([lanes.get('b1'), lanes.get('b2')]).toEqual([0, 0])
  })

  it('verteilt überlappende Einträge auf getrennte Spuren', () => {
    const lanes = assignLanes([item('b1', '2026-11-02', '2026-11-06'), item('a1', '2026-11-04', '2026-11-05')])
    expect([lanes.get('b1'), lanes.get('a1')]).toEqual([0, 1])
  })

  it('wertet gleiches End- und Startdatum als Überlappung', () => {
    const lanes = assignLanes([item('b1', '2026-11-02', '2026-11-04'), item('b2', '2026-11-04', '2026-11-06')])
    expect(lanes.get('b2')).toBe(1)
  })

  it('nutzt eine frei gewordene Spur wieder', () => {
    const lanes = assignLanes([
      item('b1', '2026-11-02', '2026-11-03'),
      item('b2', '2026-11-02', '2026-11-10'),
      item('b3', '2026-11-05', '2026-11-06'),
    ])
    expect([lanes.get('b1'), lanes.get('b2'), lanes.get('b3')]).toEqual([0, 1, 0])
  })

  it('ist unabhängig von der Eingabereihenfolge', () => {
    const lanes = assignLanes([item('spaet', '2026-11-05', '2026-11-06'), item('frueh', '2026-11-02', '2026-11-06')])
    expect([lanes.get('frueh'), lanes.get('spaet')]).toEqual([0, 1])
  })
})
