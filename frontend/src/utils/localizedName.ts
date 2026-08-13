interface Named {
  name: string
  name_en?: string
  name_es?: string
  name_lt?: string
}

export function localizedName(entity: Named, lang: string): string {
  if (lang === 'en') return entity.name_en || entity.name
  if (lang === 'es') return entity.name_es || entity.name
  if (lang === 'lt') return entity.name_lt || entity.name
  return entity.name
}
