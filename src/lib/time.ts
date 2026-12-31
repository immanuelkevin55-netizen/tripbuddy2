export const TZ = process.env.APP_TIMEZONE || 'Asia/Kolkata'
const parts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((p) => [p.type, p.value]))
/** YYYY-MM-DD in the trip timezone. */
export const todayStr = (now: Date = new Date()) => { const p = parts(now); return `${p.year}-${p.month}-${p.day}` }
/** HH:MM (24h) in the trip timezone. */
export const clockStr = (now: Date = new Date()) => { const p = parts(now); return `${p.hour === '24' ? '00' : p.hour}:${p.minute}` }
const asDate = (s: string) => new Date(s.slice(0, 10) + 'T00:00:00Z')
export const fmtDate = (s: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  s ? new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: 'UTC' }).format(asDate(s)) : '—'
export const fmtDay = (s: string | null | undefined) => fmtDate(s, { weekday: 'short', day: 'numeric', month: 'short' })
export const fmtRange = (a: string | null | undefined, b: string | null | undefined) =>
  !a ? 'Dates not decided' : !b || a === b ? fmtDate(a) : `${fmtDate(a, { day: 'numeric', month: 'short' })} – ${fmtDate(b)}`
export const fmtDateTime = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(d)) : '—'
export const fmtTime = (t: string | null | undefined) => {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
export const addDays = (s: string, n: number) => { const d = asDate(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export const daysBetween = (a: string, b: string) => Math.round((asDate(b).getTime() - asDate(a).getTime()) / 86400000)
