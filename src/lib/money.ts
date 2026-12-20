let currency = localStorage.getItem('aldia:currency') ?? 'COP'

export const getCurrency = () => currency
export function setCurrency(code: string) {
  currency = code
  localStorage.setItem('aldia:currency', code)
}

export function money(value: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value)
}

export const round = (v: number, scale = 0) => {
  const f = 10 ** scale
  return Math.round(v * f) / f
}

/** "4000" → "4.000" mientras se escribe. */
export function formatDigits(digits: string): string {
  if (!digits) return ''
  return new Intl.NumberFormat('es-CO').format(Number(digits))
}

// MARK: Fechas

export const startOfMonth = (t: number) => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}

export const addMonths = (t: number, n: number) => {
  const d = new Date(t)
  const day = d.getDate()
  const r = new Date(d.getFullYear(), d.getMonth() + n, 1, d.getHours(), d.getMinutes())
  const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()
  r.setDate(Math.min(day, last))
  return r.getTime()
}

export const sameMonth = (a: number, b: number) => {
  const x = new Date(a)
  const y = new Date(b)
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth()
}

export const daysInMonth = (t: number) => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
}

/** Fecha con el día de pago dentro del mes indicado. */
export function dateInMonth(month: number, day: number): number {
  const start = new Date(startOfMonth(month))
  if (day <= 0) return start.getTime()
  start.setDate(Math.min(day, daysInMonth(start.getTime())))
  return start.getTime()
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const monthTitle = (t: number) =>
  cap(new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric' }).format(t))

export const shortDate = (t: number) =>
  new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }).format(t)

export const dayTitle = (t: number) =>
  cap(new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }).format(t))

/** Para <input type="date">. */
export const toInputDate = (t: number) => {
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const fromInputDate = (s: string, keepTime?: number) => {
  const [y, m, d] = s.split('-').map(Number)
  const base = keepTime ? new Date(keepTime) : new Date()
  return new Date(y, m - 1, d, base.getHours(), base.getMinutes()).getTime()
}

/** Fecha elegida en un <input type="date"> sin pasar de un límite (iPhone no siempre respeta min/max). */
export const pickDate = (s: string, keepTime: number, limit: { min?: number; max?: number }) => {
  const day = s
  if (limit.max !== undefined && day > toInputDate(limit.max)) return fromInputDate(toInputDate(limit.max), keepTime)
  if (limit.min !== undefined && day < toInputDate(limit.min)) return fromInputDate(toInputDate(limit.min), keepTime)
  return fromInputDate(day, keepTime)
}

export const uid = () =>
  (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/-/g, '').slice(0, 20)

export const fold = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export const compact = (s: string) => fold(s).replace(/\s+/g, '')

/** Primer vencimiento de una compra según el corte de la tarjeta. */
export function firstCardPayment(date: number, billingDay = 8, paymentDay = 25) {
  const month = new Date(date).getDate() <= billingDay ? startOfMonth(date) : addMonths(startOfMonth(date), 1)
  return dateInMonth(month, paymentDay)
}
