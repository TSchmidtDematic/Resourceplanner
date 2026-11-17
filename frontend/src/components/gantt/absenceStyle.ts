import { CalendarIcon, FaceFrownIcon, SunIcon } from '@heroicons/react/24/outline'

// Gemeinsam für Disposition (GanttChart) und Urlaubsplaner — eigene Datei,
// weil Fast Refresh Komponenten-Dateien ohne Nicht-Komponenten-Exporte will.
export const ABSENCE_COLORS: Record<string, string> = {
  VACATION: 'bg-sky-100 border-sky-400 text-sky-800 dark:bg-sky-950/50 dark:border-sky-600 dark:text-sky-300 hc:bg-black hc:border-2 hc:border-sky-400 hc:text-sky-300',
  SICK:     'bg-purple-100 border-purple-400 text-purple-800 dark:bg-purple-950/50 dark:border-purple-600 dark:text-purple-300 hc:bg-black hc:border-2 hc:border-purple-400 hc:text-purple-300',
  OTHER:    'bg-gray-100 border-gray-400 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300 hc:bg-black hc:border-2 hc:border-white hc:text-white',
}

const ABSENCE_ICONS: Record<string, typeof CalendarIcon> = {
  VACATION: SunIcon,
  SICK:     FaceFrownIcon,
  OTHER:    CalendarIcon,
}

export function absenceIcon(type: string): typeof CalendarIcon {
  return ABSENCE_ICONS[type] ?? CalendarIcon
}
