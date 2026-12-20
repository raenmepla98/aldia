import type { Account, Commitment, Movement } from './types'
import { emptyOps, historyMovement, newCommitment, Ledger, type Ops } from './finance'
import { isIncomeKind } from './types'
import { money, round, toInputDate } from './money'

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
  paymentCorrections?: { id: string; expectedAmount: number; sourceAccountId: string; destinationAccountId: string; amount: number;
    allocationEdits?: { commitmentId: string; expectedAmount: number; amount: number | null }[];
    replacement?: { expected: { commitmentId: string; amount: number }[]; allocations: { commitmentId: string; amount: number }[] } }[]
  histories?: { id: string; commitmentId: string; amount: number; date: number }[]
  removePayments?: { id: string; expectedAmount: number; accountId: string; commitmentId: string }[]
  preserveBalances?: boolean
  retireImportedCharges?: boolean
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
  for (const h of p.histories ?? []) {
    const c = get(h.commitmentId)
    if (!c || !staged.has(c.id) || !h.id || ledger.movements.some((m) => m.id === h.id) ||
      ops.set.some((o) => o.col === 'movements' && o.item.id === h.id) ||
      !positive(h.amount) || h.amount <= 0 || !positive(h.date)) fail('Historial inválido o ya registrado.')
    const movement = { ...historyMovement(c!, h.amount, h.date), id: h.id }
    ops.set.push({ col: 'movements', item: movement })
    lines.push(`Historial estimado de ${c!.name} · ${toInputDate(h.date)} · ${money(h.amount)}. No cambia saldos.`)
  }
  for (const r of p.removePayments ?? []) {
    const m = ledger.movements.find((x) => x.id === r.id)
    if (!m || m.kind !== 'payment' || m.source === 'history' || m.amount !== r.expectedAmount ||
      m.accountId !== r.accountId || m.destinationAccountId || m.gmf || m.cardCharges?.length ||
      m.allocations.length !== 1 || m.allocations[0].commitmentId !== r.commitmentId ||
      m.allocations[0].amount !== r.expectedAmount) fail('El pago separado cambió. Revisa antes de aplicar.')
    ops.del.push({ col: 'movements', id: r.id })
    lines.push(`Quitar pago separado de ${ledger.commitment(r.commitmentId)?.name} por ${money(r.expectedAmount)}. Se incluirá en el pago de tarjeta.`)
  }
  for (const correction of p.paymentCorrections ?? []) {
    const m = ledger.movements.find((x) => x.id === correction.id)
    if (!m || m.kind !== 'payment' || m.source === 'history' || m.amount !== correction.expectedAmount ||
      m.accountId !== correction.sourceAccountId || m.destinationAccountId !== correction.destinationAccountId ||
      !positive(correction.amount) || correction.amount <= 0 || m.cardCharges?.length) {
      fail('El pago cambió o no coincide con el archivo. Revisa el movimiento antes de corregirlo.')
    }
    checkAccount(correction.destinationAccountId)
    let allocations = [...m!.allocations]
    if (correction.replacement) {
      if (correction.allocationEdits?.length) fail('No combines reemplazo y edición de cuotas.')
      const expected = correction.replacement.expected
      if (expected.length !== allocations.length || !expected.every((e) =>
        allocations.filter((a) => a.commitmentId === e.commitmentId && a.amount === e.amount).length === 1) ||
        new Set(expected.map((e) => e.commitmentId)).size !== expected.length) fail('Las cuotas del pago cambiaron.')
      const next = correction.replacement.allocations
      if (new Set(next.map((a) => a.commitmentId)).size !== next.length ||
        next.some((a) => !get(a.commitmentId) || !positive(a.amount) || a.amount <= 0)) fail('Cuotas inválidas.')
      for (const a of allocations) {
        const n = next.find((x) => x.commitmentId === a.commitmentId)
        if (n?.amount !== a.amount) lines.push(`Cuota de ${get(a.commitmentId)?.name} en este pago · ${money(a.amount)} → ${money(n?.amount ?? 0)}.`)
      }
      for (const a of next.filter((x) => !allocations.some((old) => old.commitmentId === x.commitmentId))) {
        lines.push(`Vincular ${get(a.commitmentId)?.name} a este pago · ${money(a.amount)}.`)
      }
      allocations = next
    }
    for (const edit of correction.allocationEdits ?? []) {
      const matches = allocations.filter((a) => a.commitmentId === edit.commitmentId)
      if (matches.length !== 1 || matches[0].amount !== edit.expectedAmount ||
        (edit.amount !== null && (!positive(edit.amount) || edit.amount <= 0))) {
        fail('Una cuota vinculada cambió. Revisa el pago antes de aplicar.')
      }
      const name = ledger.commitment(edit.commitmentId)?.name ?? edit.commitmentId
      allocations = edit.amount === null ? allocations.filter((a) => a.commitmentId !== edit.commitmentId)
        : allocations.map((a) => a.commitmentId === edit.commitmentId ? { ...a, amount: edit.amount! } : a)
      lines.push(edit.amount === null ? `Desvincular ${name} de este pago (${money(edit.expectedAmount)}).`
        : `Cuota de ${name}: ${money(edit.expectedAmount)} → ${money(edit.amount)}.`)
    }
    const allocated = allocations.reduce((sum, a) => sum + a.amount, 0)
    const remainder = round(correction.amount - allocated, 2)
    if (remainder < 0) fail('El pago indicado es menor que las cuotas vinculadas.')
    const updated: Movement = { ...m!, allocations, amount: correction.amount, needsReview: remainder > 0 || m!.needsReview,
      cardCharges: remainder > 0 ? [{ name: 'Diferencia por identificar', amount: remainder }] : [] }
    ops.set.push({ col: 'movements', item: updated })
    lines.push(`Pago ${toInputDate(m!.date)} · ${ledger.displayName(ledger.account(m!.destinationAccountId))}: ${money(m!.amount)} → ${money(correction.amount)}. Diferencia sin identificar ${money(remainder)}.`)
  }
  if (p.retireImportedCharges) {
    for (const c of ledger.commitments.filter((c) => ledger.isStatementCharge(c) && c.isActive && ledger.payments(c).length === 0)) {
      ops.set.push({ col: 'commitments', item: { ...c, isActive: false } })
      lines.push(`Desactivar cargo fijo importado: ${c.name}. Su importe se ingresará al pagar.`)
    }
  }
  if (p.preserveBalances && ops.set.length) {
    const accounts = ledger.accounts.map((a) =>
      (ops.set.find((o) => o.col === 'accounts' && o.item.id === a.id)?.item as Account | undefined) ?? a)
    const commitments = ledger.commitments.map((c) =>
      (ops.set.find((o) => o.col === 'commitments' && o.item.id === c.id)?.item as Commitment | undefined) ?? c)
    for (const o of ops.set.filter((x) => x.col === 'commitments')) {
      if (!commitments.some((c) => c.id === o.item.id)) commitments.push(o.item as Commitment)
    }
    const movements = ledger.movements.filter((m) => !ops.del.some((d) => d.col === 'movements' && d.id === m.id)).map((m) =>
      (ops.set.find((o) => o.col === 'movements' && o.item.id === m.id)?.item as Movement | undefined) ?? m)
    for (const o of ops.set.filter((x) => x.col === 'movements')) {
      if (!movements.some((m) => m.id === o.item.id)) movements.push(o.item as Movement)
    }
    const simulated = new Ledger({ accounts, commitments, movements, categories: ledger.categories })
    for (const a of accounts) {
      const original = ledger.account(a.id)!
      const delta = round(ledger.balance(original) - simulated.balance(a), 2)
      if (!delta) continue
      const adjusted = { ...a, initialBalance: round(a.initialBalance + delta, 2) }
      const op = ops.set.find((o) => o.col === 'accounts' && o.item.id === a.id)
      if (op) op.item = adjusted
      else ops.set.push({ col: 'accounts', item: adjusted })
      lines.push(`Conservar saldo actual de ${ledger.displayName(a)}: ${money(ledger.balance(original))}. Se compensa el saldo inicial en ${money(delta)}.`)
    }
  }
  return { title: p.title, lines, ops }
}
