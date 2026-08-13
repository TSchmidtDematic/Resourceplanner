import { de, enUS, es, lt } from 'date-fns/locale'
import type { Locale } from 'date-fns'

const LOCALES: Record<string, Locale> = { en: enUS, es, lt }

export function getDateFnsLocale(lang: string) {
  return LOCALES[lang] ?? de
}
