import type { MovementKind } from './types'
import { compact } from './money'

export interface ParsedMessage {
  amount: number | null
  kind: MovementKind
  merchant: string
  lastDigits: string | null
  bank: string | null
}

const incomeKeywords = [
  'recibiste', 'recibió', 'recibio', 'has recibido', 'te enviaron', 'te envió', 'te envio',
  'te transfirieron', 'consignación', 'consignacion', 'consignaron', 'depósito', 'deposito',
  'pago recibido', 'reembolso', 'devolución', 'devolucion', 'ingreso', 'llegó', 'llego', 'abonaron',
  'abono', 'nómina', 'nomina', 'salario', 'pago de nómina', 'pago de nomina', 'dispersión', 'dispersion',
]

/** Frases que parecen ingreso pero son pagos tuyos (ej. "abono a tarjeta"). */
const expenseOverrides = [
  'abono a tarjeta', 'abono a tu tarjeta', 'abono a su tarjeta', 'abono a crédito', 'abono a credito',
  'abono a tu crédito', 'abono a tu credito', 'abono a obligación', 'abono a obligacion',
  'abono a préstamo', 'abono a prestamo', 'abonaste', 'realizaste un abono', 'realizó un abono',
]

const expenseKeywords = [
  'compra', 'compraste', 'pagaste', 'pago', 'transferiste', 'transferencia', 'enviaste',
  'retiro', 'retiraste', 'débito', 'debito', 'cargo', 'avance', 'realizaste',
]

/** Pagos de obligaciones (no compras): pueden vincularse a un compromiso. */
const paymentKeywords = [
  'pagaste', 'pago de', 'pago a', 'pago pse', 'pse', 'pago exitoso', 'pago aprobado', 'pago realizado',
  'débito automático', 'debito automatico', 'abono a', 'abonaste',
]

export const knownBanks = [
  'bancolombia', 'nequi', 'daviplata', 'davivienda', 'bbva', 'banco de bogotá', 'banco de bogota',
  'scotiabank', 'colpatria', 'nubank', 'lulo', 'itaú', 'itau', 'av villas', 'banco popular',
  'falabella', 'banco de occidente', 'caja social', 'rappipay', 'movii', 'bancoomeva', 'banco agrario',
]

/** "Davi plata", "DAVIPLATA", "DaviPlata" → "daviplata". */
export function detectBank(text: string): string | null {
  const c = compact(text)
  return knownBanks.map(compact).find((b) => c.includes(b)) ?? null
}

export function parseMessage(text: string): ParsedMessage {
  const lower = text.toLowerCase()
  const kind = detectKind(lower)
  return {
    amount: extractAmount(text),
    kind,
    merchant: extractCounterpart(text, kind),
    lastDigits: extractLastDigits(text),
    bank: detectBank(text),
  }
}

function firstIndex(words: string[], text: string): number | null {
  const idx = words.map((w) => text.indexOf(w)).filter((i) => i >= 0)
  return idx.length ? Math.min(...idx) : null
}

export function detectKind(lower: string): MovementKind {
  if (expenseOverrides.some((w) => lower.includes(w))) return 'payment'
  const income = firstIndex(incomeKeywords, lower)
  const expense = firstIndex(expenseKeywords, lower)
  const isIncome = income !== null && (expense === null || income <= expense)
  if (isIncome) return 'income'
  // Una compra nunca es pago de un compromiso.
  if (!lower.includes('compra') && paymentKeywords.some((w) => lower.includes(w))) return 'payment'
  return 'expense'
}

/** Entiende "45.230,00", "45,230.00", "50.000", "50,000" y "1500". */
export function parseNumber(raw: string): number | null {
  let s = raw.replace(/^[.,]+|[.,]+$/g, '')
  if (!s) return null
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  if (last >= 0) {
    const decimals = s.length - last - 1
    s = decimals <= 2 ? s.slice(0, last).replace(/\D/g, '') + '.' + s.slice(last + 1) : s.replace(/\D/g, '')
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function captures(pattern: RegExp, text: string): string[] {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
  return [...text.matchAll(re)].map((m) => m[1]).filter(Boolean)
}

export function extractAmount(text: string): number | null {
  const patterns = [/(?:\$|COP|USD|US\$)\s?([0-9][0-9.,]*)/, /([0-9]{1,3}(?:[.,][0-9]{3})+(?:[.,][0-9]{1,2})?)/]
  for (const p of patterns) {
    for (const raw of captures(p, text)) {
      const v = parseNumber(raw)
      if (v && v > 0) return v
    }
  }
  return null
}

export function extractLastDigits(text: string): string | null {
  const patterns = [
    /\*\s?(\d{3,4})/,
    /(?:terminada en|terminado en|cuenta|tarjeta|t\.cred|t\.deb)\s*(?:no\.?\s*)?(\d{4})\b/i,
  ]
  for (const p of patterns) {
    const d = captures(p, text)[0]
    if (d) return d
  }
  return null
}

export function extractCounterpart(text: string, kind: MovementKind): string {
  const name = "([A-Za-zÁÉÍÓÚÑÜáéíóúñü0-9&'\\-\\* ]{2,40}?)"
  const stop = '(?=\\s+(?:el|a las|desde|con|por|en tu|en su|hoy|ref|cuenta|tarjeta)\\b|\\s+\\d|[.,;:]|$)'
  const prefixes = ['\\blugar\\s*:?\\s+', ...(kind === 'income' ? ['\\bde\\s+'] : ['\\ben\\s+', '\\ba\\s+'])]
  const ignored = ['cuenta', 'tarjeta', 'tu ', 'su ', 'la ', 'nequi', 'bancolombia']
  for (const prefix of prefixes) {
    for (const candidate of captures(new RegExp(prefix + name + stop, 'i'), text)) {
      const value = candidate.trim()
      const lower = value.toLowerCase()
      if (
        value.length >= 3 &&
        !['las', 'los', 'una', 'tu', 'su'].includes(lower) &&
        !ignored.some((w) => lower.startsWith(w) || lower.includes('cuenta'))
      ) {
        return value
      }
    }
  }
  return ''
}
