// Kein URLSearchParams: dessen "+"-Kodierung für Leerzeichen wird von vielen
// Mailprogrammen im Body wörtlich als "+" statt als Leerzeichen dargestellt.
export function openMailDraft(to: string, subject: string, body: string) {
  window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
