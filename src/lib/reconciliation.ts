import type { Commitment } from './types'
import { emptyOps, newCommitment, type Ledger, type Ops } from './finance'
import { isIncomeKind } from './types'
import { money, toInputDate } from './money'

type Changes = Partial<Pick<Commitment, 'amount' | 'totalAmount' | 'totalInstallments' | 'dueDay' |
  'startDate' | 'creditAccountId' | 'installmentInterest' | 'isActive'>>
interface Update { id: string; name: string; expectedAmount: number; changes: Changes }
interface Link { purchaseId: string; loanId: string; person: string; amount: number; pairId: string }
interface NewItem { id: string; name: string; amount: number; totalAmount: number; totalInstallments: number; startDate: number; dueDay: number; creditAccountId: string }
export interface ReconciliationPlan {
  format: 'aldia-reconciliation-v1'
  title: string
  updates: Update[]
  links: Link[]
  purchases: NewItem[]
  limits: { id: string; name: string; creditLimit: number; billingDay: number; paymentDay: number; statementAmount: number }[]
}

const fields = new Set(['amount', 'totalAmount', 'totalInstallments', 'dueDay', 'startDate', 'creditAccountId', 'installmentInterest', 'isActive'])
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0
const fail = (message: string): never => { throw new Error(message) }

/** Prepara una vista previa en memoria. No escribe en la cuenta. */
export function prepareReconciliation(raw: unknown, ledger: Ledger): { title: string; lines: string[]; ops: Ops } {
  if (!raw || typeof raw !== 'object') return fail('Archivo inválido.')
  const p = raw as ReconciliationPlan
  if (p.format !== 'aldia-reconciliation-v1' || typeof p.title !== 'string' ||
    ![p.updates, p.links, p.purchases, p.limits].every(Array.isArray)) return fail('Formato de conciliación inválido.')
  const ops = emptyOps()
  const lines: string[] = []
  const staged = new Map<string, Commitment>()
  const get = (id: string) => staged.get(id) ?? ledger.commitment(id)
  const put = (c: Commitment) => staged.set(c.id, c)
  const checkAccount = (id: string) => {
    const a = ledger.account(id)
    if (!a || !ledger.isCredit(a)) fail('No se encontró una tarjeta del plan.')
    return a!
  }
  for (const u of p.updates) {
    const c = get(u.id)
    if (!c || c.name !== u.name || c.amount !== u.expectedAmount) fail(`Cambió el registro ${u.name}. Descarga un Excel actualizado antes de aplicar.`)
    if (!u.changes || typeof u.changes !== 'object') fail('Cambio inválido.')
    for (const [key, value] of Object.entries(u.changes)) {
      if (!fields.has(key)) fail('Campo no permitido.')
      if (key === 'creditAccountId') checkAccount(String(value))
      else if (key === 'isActive') { if (typeof value !== 'boolean') fail('Estado inválido.') }
      else if (!positive(value)) fail('Importe o fecha inválidos.')
    }
    put({ ...c!, ...u.changes })
    const labels: Record<string, string> = { amount: 'Cuota', totalAmount: 'Total', totalInstallments: 'Número de cuotas',
      dueDay: 'Día de pago', startDate: 'Primer pago', creditAccountId: 'Tarjeta',
      installmentInterest: 'Interés incluido', isActive: 'Activo' }
    const display = (key: string, value: unknown) => key === 'creditAccountId' ? ledger.displayName(ledger.account(String(value)))
      : key === 'startDate' ? toInputDate(Number(value))
      : key === 'amount' || key === 'totalAmount' || key === 'installmentInterest' ? money(Number(value ?? 0))
      : key === 'isActive' ? (value ? 'Sí' : 'No') : String(value ?? 'Sin dato')
    const details = Object.entries(u.changes).map(([key, value]) =>
      `${labels[key]}: ${display(key, c![key as keyof Commitment])} → ${display(key, value)}`)
    lines.push(`${c!.name} · ${details.join(' · ')}`)
  }
  for (const n of p.purchases) {
    if (!n.id || get(n.id) || ledger.commitments.some((c) => c.name.trim().toLowerCase() === n.name.trim().toLowerCase()) || !n.name || !positive(n.amount) || n.amount <= 0 ||
      !positive(n.totalAmount) || !positive(n.totalInstallments) || n.totalInstallments < 1 ||
      !positive(n.startDate) || !positive(n.dueDay) || n.dueDay > 31) fail('Nueva compra inválida o ya existente.')
    checkAccount(n.creditAccountId)
    put(newCommitment({ ...n, kind: 'installments', notes: 'Agregada mediante conciliación.' }))
    lines.push(`Crear compra: ${n.name} · ${money(n.amount)} · ${toInputDate(n.startDate)}`)
  }
  for (const l of p.links) {
    const c = get(l.purchaseId)
    const existing = get(l.loanId)
    if (!c || isIncomeKind(c.kind) || !l.loanId || !l.pairId || !l.person ||
      !positive(l.amount) || l.amount <= 0 || l.amount > ledger.monthlyAmount(c)) fail('Vínculo inválido.')
    if (existing && !isIncomeKind(existing.kind)) fail('El destino no es un préstamo.')
    if (c!.pairId && c!.pairId !== l.pairId) fail(`${c!.name} ya tiene otro vínculo.`)
    if (existing?.pairId && existing.pairId !== l.pairId) fail(`${existing.name} ya tiene otro vínculo.`)
    const full = ledger.monthlyAmount(c!)
    const updated = { ...c!, pairId: l.pairId, reimbursedBy: l.person, reimbursementAmount: l.amount < full ? l.amount : null }
    const loan = {
      ...(existing ?? newCommitment({ id: l.loanId, kind: 'owedToMe', startDate: c!.startDate, dueDay: c!.dueDay })),
      name: c!.name, person: l.person, pairId: l.pairId, amount: l.amount,
      totalInstallments: c!.totalInstallments,
      totalAmount: c!.totalAmount > 0 && full > 0 ? Math.round(c!.totalAmount * l.amount / full) : 0,
      isActive: c!.isActive,
    }
    put(updated)
    put(loan)
    lines.push(`${c!.name} · préstamo de ${l.person} por ${money(l.amount)} por cuota${existing ? ' (vincular)' : ' (crear)'}`)
  }
  for (const l of p.limits) {
    const a = checkAccount(l.id)
    if (a.name !== l.name || !positive(l.creditLimit) || !positive(l.statementAmount) || l.billingDay < 1 || l.billingDay > 31 ||
      l.paymentDay < 1 || l.paymentDay > 31) fail('Cupo o fecha de tarjeta inválidos.')
    ops.set.push({ col: 'accounts', item: { ...a, creditLimit: l.creditLimit, billingDay: l.billingDay, paymentDay: l.paymentDay, statementAmount: l.statementAmount } })
    lines.push(`${ledger.displayName(a)} · cupo ${l.creditLimit}, corte ${l.billingDay}, pago ${l.paymentDay}, extracto ${l.statementAmount}`)
  }
  for (const c of staged.values()) ops.set.push({ col: 'commitments', item: c })
  return { title: p.title, lines, ops }
}
