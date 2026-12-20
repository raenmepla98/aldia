import type { Account, Category, Commitment, Data, Movement, MovementKind } from './types'
import { isCreditType, isIncomeKind } from './types'
import { addMonths, compact, dateInMonth, round, sameMonth, startOfMonth, uid } from './money'
import { parseMessage } from './parser'

/** Días de gracia: un pago hecho hasta estos días después de la fecha límite sigue contando para ese mes. */
export const GRACE_DAYS = 5
const DAY = 86_400_000

/**
 * Mes que cubre un pago hecho en `date` para algo que vence el día `dueDay`: la próxima fecha
 * límite (pagar antes cuenta para ese mes), salvo que se pague pocos días tarde, que cuenta para
 * el mes que vencía. Ej. vence el 1 y se paga el 30 del mes anterior → ese mes; vence el 10 y se
 * paga el 12 → ese mismo mes; vence el 20 y se paga el 3 del mes siguiente → el mes siguiente.
 * Un pago atrasado nunca cuenta para un mes anterior al inicio del compromiso.
 */
export function coveredMonth(dueDay: number, date: number, startMonth = -Infinity) {
  const month = startOfMonth(date)
  if (dueDay <= 0) return month
  const day = new Date(date)
  day.setHours(0, 0, 0, 0)
  const dues = [-1, 0, 1].map((n) => dateInMonth(addMonths(month, n), dueDay))
  const prev = dues.filter((d) => d <= day.getTime()).pop()
  const next = dues.find((d) => d >= day.getTime())!
  // Pago atrasado: solo si esa fecha límite ya le correspondía (no antes de que empezara el compromiso).
  if (prev !== undefined && prev !== next && startOfMonth(prev) >= startMonth &&
    Math.round((day.getTime() - prev) / DAY) <= GRACE_DAYS) return startOfMonth(prev)
  return startOfMonth(next)
}

export interface Payment {
  amount: number
  movement: Movement
  partial?: boolean
}

/** Índices y cálculos sobre los datos del usuario (equivalente a los modelos de la app de iPhone). */
export class Ledger {
  readonly accounts: Account[]
  readonly categories: Category[]
  readonly movements: Movement[]
  readonly commitments: Commitment[]
  private accountMap = new Map<string, Account>()
  private categoryMap = new Map<string, Category>()
  private commitmentMap = new Map<string, Commitment>()
  private paymentsMap = new Map<string, Payment[]>()
  private byAccount = new Map<string, Movement[]>()
  private incoming = new Map<string, Movement[]>()
  private financedBy = new Map<string, Commitment[]>()

  constructor(data: Data) {
    this.accounts = [...data.accounts].sort((a, b) => a.createdAt - b.createdAt)
    this.categories = [...data.categories].sort((a, b) => a.sortOrder - b.sortOrder)
    this.movements = [...data.movements].sort((a, b) => b.date - a.date)
    this.commitments = [...data.commitments].sort((a, b) => a.name.localeCompare(b.name, 'es'))
    for (const a of this.accounts) this.accountMap.set(a.id, a)
    for (const c of this.categories) this.categoryMap.set(c.id, c)
    for (const c of this.commitments) {
      this.commitmentMap.set(c.id, c)
      if (c.creditAccountId) push(this.financedBy, c.creditAccountId, c)
    }
    for (const m of this.movements) {
      if (m.accountId) push(this.byAccount, m.accountId, m)
      if (m.destinationAccountId) push(this.incoming, m.destinationAccountId, m)
      for (const a of m.allocations) push(this.paymentsMap, a.commitmentId, { amount: a.amount, movement: m, partial: a.partial })
    }
  }

  account = (id: string | null | undefined) => (id ? this.accountMap.get(id) : undefined)
  category = (id: string | null | undefined) => (id ? this.categoryMap.get(id) : undefined)
  commitment = (id: string | null | undefined) => (id ? this.commitmentMap.get(id) : undefined)

  get creditCards() {
    return this.accounts.filter((a) => isCreditType(a.type))
  }

  // MARK: Cuentas

  balance(a: Account): number {
    let total = a.initialBalance
    // Los pagos anteriores (historial) nunca mueven el saldo de una cuenta.
    for (const m of this.byAccount.get(a.id) ?? []) {
      if (m.source === 'history') continue
      total += m.kind === 'income' ? m.amount : -(m.amount + m.gmf)
    }
    for (const m of this.incoming.get(a.id) ?? []) {
      if (m.source === 'history') continue
      // El pago recibido por esta tarjeta se acredita una sola vez.
      total += m.amount
    }
    // Las cuotas pagadas de compras hechas con esta tarjeta liberan cupo.
    for (const c of this.financedBy.get(a.id) ?? []) {
      for (const p of this.payments(c)) {
        if (p.movement.source === 'history' || p.movement.date < a.createdAt || p.movement.accountId === a.id || p.movement.destinationAccountId) continue
        total += p.amount
      }
    }
    return round(total, 2)
  }

  isCredit = (a: Account) => isCreditType(a.type)
  debt = (a: Account) => (this.isCredit(a) ? Math.max(0, -this.balance(a)) : 0)
  available = (a: Account) => Math.max(0, a.creditLimit - this.debt(a))

  gmfPaid(a: Account, month: number) {
    return (this.byAccount.get(a.id) ?? []).filter((m) => sameMonth(m.date, month)).reduce((s, m) => s + m.gmf, 0)
  }

  displayName(a: Account | undefined) {
    if (!a) return ''
    const n = compact(a.name)
    const b = compact(a.bank)
    return !b || n.includes(b) ? a.name : `${a.name} · ${a.bank}`
  }

  // MARK: Compromisos

  payments(c: Commitment): Payment[] {
    return [...(this.paymentsMap.get(c.id) ?? [])].sort((a, b) => b.movement.date - a.movement.date)
  }

  /** Los abonos explícitos se acumulan hasta completar la cuota del mismo mes. */
  private completedPayments(c: Commitment): Payment[] {
    const all = [...(this.paymentsMap.get(c.id) ?? [])].sort((a, b) => a.movement.date - b.movement.date)
    const complete: Payment[] = []
    const partials = new Map<number, number>()
    const expected = c.amount > 0 ? c.amount : (this.estimatedInstallment(c) ?? 0)
    for (const p of all) {
      if (!p.partial || expected <= 0) { complete.push(p); continue }
      const month = coveredMonth(c.dueDay, p.movement.date, startOfMonth(c.startDate))
      const sum = (partials.get(month) ?? 0) + p.amount
      const count = Math.floor((sum + 0.005) / expected)
      for (let i = 0; i < count; i++) complete.push(p)
      partials.set(month, Math.max(0, sum - count * expected))
    }
    return complete
  }

  paidInstallments = (c: Commitment) => this.completedPayments(c).length
  remainingInstallments = (c: Commitment) =>
    c.totalInstallments > 0 ? Math.max(0, c.totalInstallments - this.paidInstallments(c)) : null
  paidAmount = (c: Commitment) => (this.paymentsMap.get(c.id) ?? []).reduce((s, p) => s + p.amount, 0)

  /** Cuota estimada cuando solo se conoce el total: total ÷ cuotas. */
  estimatedInstallment(c: Commitment): number | null {
    if (c.amount !== 0 || c.totalAmount <= 0 || c.totalInstallments <= 0) return null
    return round(c.totalAmount / c.totalInstallments)
  }

  remainingAmount(c: Commitment): number | null {
    const r = this.remainingInstallments(c)
    if (r !== null) {
      if (r === 0) return 0
      if (c.amount > 0) {
        const byMonth = new Map<number, number>()
        for (const p of this.payments(c).filter((p) => p.partial)) {
          const month = coveredMonth(c.dueDay, p.movement.date, startOfMonth(c.startDate))
          byMonth.set(month, (byMonth.get(month) ?? 0) + p.amount)
        }
        const remainder = [...byMonth.values()].reduce((sum, v) => sum + (v % c.amount), 0)
        return Math.max(0, c.amount * r - remainder)
      }
      if (c.totalAmount > 0) return Math.max(0, c.totalAmount - this.paidAmount(c))
      return null
    }
    if (c.totalAmount > 0) return Math.max(0, c.totalAmount - this.paidAmount(c))
    return null
  }

  /** Valor que se propone al registrar un pago. */
  suggestedAmount(c: Commitment): number {
    if (c.amount > 0) return c.amount
    return this.estimatedInstallment(c) ?? this.remainingAmount(c) ?? 0
  }

  isFinished(c: Commitment): boolean {
    const r = this.remainingInstallments(c)
    if (r !== null) return r === 0
    if (c.totalAmount > 0) return this.paidAmount(c) >= c.totalAmount
    return false
  }

  progress(c: Commitment): number | null {
    if (c.totalInstallments > 0) return Math.min(1, this.paidInstallments(c) / c.totalInstallments)
    if (c.totalAmount > 0) return Math.min(1, this.paidAmount(c) / c.totalAmount)
    return null
  }

  progressText = (c: Commitment) =>
    c.totalInstallments > 0 ? `${this.paidInstallments(c)} de ${c.totalInstallments}` : null

  private coveredCache = new Map<string, number[]>()

  /**
   * Meses con pago, igual que en la app de iPhone: cada pago cuenta para la fecha de pago más
   * cercana (la del mes anterior, la del mismo mes o la del siguiente). Si Tatiana paga el 30/nov
   * lo del día 10, cubre diciembre; si paga tarde el 12/dic, también cubre diciembre.
   * Si ese mes ya estaba pagado, el pago cubre el mes anterior si quedó pendiente o, si no, es un
   * adelanto y cubre el siguiente mes sin pagar.
   */
  coveredMonths(c: Commitment): number[] {
    const cached = this.coveredCache.get(c.id)
    if (cached) return cached
    const covered = new Set<number>()
    const payments = this.completedPayments(c)
    for (const p of payments) {
      let month = coveredMonth(c.dueDay, p.movement.date, startOfMonth(c.startDate))
      if (covered.has(month)) {
        // Dos pagos para el mismo mes: si el anterior quedó sin pagar (y es reciente), es un pago atrasado;
        // si no, es un adelanto.
        const prev = addMonths(month, -1)
        const recent = prev >= addMonths(startOfMonth(p.movement.date), -1) && prev >= startOfMonth(c.startDate)
        if (recent && !covered.has(prev)) month = prev
        else while (covered.has(month)) month = addMonths(month, 1)
      }
      covered.add(month)
    }
    const result = [...covered]
    this.coveredCache.set(c.id, result)
    return result
  }

  amountDue(c: Commitment, month: number): number {
    if (this.isPaid(c, month)) return 0
    const partial = (this.paymentsMap.get(c.id) ?? []).filter((p) => p.partial &&
      coveredMonth(c.dueDay, p.movement.date, startOfMonth(c.startDate)) === startOfMonth(month))
      .reduce((sum, p) => sum + p.amount, 0)
    return Math.max(0, this.monthlyAmount(c) - partial)
  }

  isPaid(c: Commitment, month: number) {
    const m = startOfMonth(month)
    return this.coveredMonths(c).includes(m)
  }

  isOpen = (c: Commitment) => c.isActive && !this.isFinished(c)
  /** Se paga o cobra cada mes (cuota, valor mensual o día de pago). */
  isMonthly = (c: Commitment) => c.amount > 0 || c.totalInstallments > 0 || c.dueDay > 0
  monthlyAmount = (c: Commitment) => this.suggestedAmount(c)
  outstanding = (c: Commitment) => this.remainingAmount(c) ?? this.suggestedAmount(c)

  /** Tarjeta con que se compró; si no se indicó, se deduce por "Se paga desde" o por la entidad. */
  card(c: Commitment): Account | undefined {
    if (c.creditAccountId) return this.account(c.creditAccountId)
    if (c.kind !== 'installments') return undefined
    const acc = this.account(c.accountId)
    if (acc && this.isCredit(acc)) return acc
    const who = compact(c.person)
    if (!who) return undefined
    const candidates = this.creditCards.filter((a) => {
      const b = compact(a.bank)
      return (b && b === who) || compact(a.name).includes(who)
    })
    return candidates.length === 1 ? candidates[0] : undefined
  }

  /**
   * El "Me deben" vinculado a un compromiso que paga otra persona (o al revés).
   * Algunos datos del iPhone no traen el vínculo: se reconoce por el mismo nombre y la persona que paga.
   */
  paired(c: Commitment) {
    const linked = c.pairId ? this.commitments.find((x) => x.pairId === c.pairId && x.id !== c.id) : undefined
    return linked ?? this.implicitPair(c)
  }

  private implicitPairs?: Map<string, Commitment>
  private implicitPair(c: Commitment) {
    if (!this.implicitPairs) {
      const map = new Map<string, Commitment>()
      const hasPartner = (x: Commitment) => !!x.pairId && this.commitments.some((y) => y.id !== x.id && y.pairId === x.pairId)
      const payers = this.commitments.filter((x) => !isIncomeKind(x.kind) && x.reimbursedBy && !hasPartner(x))
      const owed = this.commitments.filter((x) => isIncomeKind(x.kind) && !hasPartner(x))
      for (const p of payers) {
        const same = owed.filter((o) => !map.has(o.id) && compact(o.name) === compact(p.name))
        const match = same.find((o) => compact(o.person) === compact(p.reimbursedBy)) ?? (same.length === 1 ? same[0] : undefined)
        if (match) {
          map.set(p.id, match)
          map.set(match.id, p)
        }
      }
      this.implicitPairs = map
    }
    return this.implicitPairs.get(c.id)
  }

  // MARK: Movimientos

  /** Los cargos de extracto importados anteriormente se registran al pagar la tarjeta. */
  isStatementCharge = (c: Commitment) => c.notes === 'Agregada mediante conciliación.' &&
    ['segurodaviplata', 'segurodavivienda', 'comisionavancedavivienda'].includes(compact(c.name))

  isFinanced = (m: Movement) => !!m.financedCommitmentId

  reimbursementShare(c: Commitment): number {
    const full = this.monthlyAmount(c)
    if (c.reimbursementAmount != null) return Math.min(full, Math.max(0, c.reimbursementAmount))
    const pair = this.paired(c)
    return pair && isIncomeKind(pair.kind) && pair.amount > 0 ? Math.min(full, pair.amount) : full
  }

  /** Una compra cubierta por un tercero tiene un reembolso vinculado. */
  isReimbursed = (c: Commitment) => !isIncomeKind(c.kind) && !!(c.reimbursedBy || this.paired(c))

  /** Parte del movimiento que corresponde a tu utilidad. Los cruces y reembolsos no son ingresos propios. */
  personalAmount(m: Movement): number {
    if (m.kind === 'transfer' || (m.paidBy && !m.accountId)) return 0
    if (this.isFinanced(m)) return 0
    const excluded = m.allocations.reduce((sum, a) => {
      const c = this.commitment(a.commitmentId)
      if (!c) return sum
      const linked = this.paired(c)
      const thirdParty = isIncomeKind(c.kind) ? !!linked && this.isReimbursed(linked) : this.isReimbursed(c)
      if (!thirdParty) return sum
      if (isIncomeKind(c.kind)) return sum + a.amount
      const full = this.monthlyAmount(c)
      return sum + (full > 0 ? a.amount * this.reimbursementShare(c) / full : a.amount)
    }, 0)
    const personal = Math.max(0, m.amount - excluded)
    return personal + (m.amount > 0 ? m.gmf * personal / m.amount : 0)
  }

  title(m: Movement): string {
    if (m.note) return m.note
    const names = m.allocations.map((a) => this.commitment(a.commitmentId)?.name).filter(Boolean)
    if (names.length) return names.join(', ')
    if (m.merchant) return m.merchant
    return this.category(m.categoryId)?.name ?? kindLabel(m.kind)
  }

  categoryOf(m: Movement) {
    return this.category(m.categoryId) ?? this.category(this.commitment(m.allocations[0]?.commitmentId)?.categoryId)
  }
}

function push<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const kindLabel = (k: MovementKind) =>
  ({ expense: 'Gasto', income: 'Ingreso', payment: 'Pago', transfer: 'Transferencia' })[k]

// MARK: 4x1000

export const GMF_RATE = 4 / 1000

export const gmfApplies = (kind: MovementKind, account?: Account) =>
  !!account && kind !== 'income' && account.gmfMode !== 'never'

export function computeGmf(
  ledger: Ledger, amount: number, kind: MovementKind, account: Account | undefined, date: number, excludingId?: string,
): number {
  if (!gmfApplies(kind, account) || !account || amount <= 0) return 0
  if (account.gmfMode === 'always') return round(amount * GMF_RATE)
  // Exenta hasta un tope: solo se cobra lo que pase del tope en el mes.
  const previous = ledger.movements
    .filter((m) => m.accountId === account.id && m.id !== excludingId && m.kind !== 'income' && sameMonth(m.date, date))
    .reduce((s, m) => s + m.amount, 0)
  const limit = account.gmfExemptLimit
  const before = Math.max(0, previous - limit)
  const after = Math.max(0, previous + amount - limit)
  return round((after - before) * GMF_RATE)
}

// MARK: Creación de registros

export function newMovement(kind: MovementKind, amount: number, date = Date.now()): Movement {
  return {
    id: uid(), date, amount, gmf: 0, kind, note: '', merchant: '', source: 'manual', rawText: '',
    needsReview: false, createdAt: Date.now(), paidBy: '', financedCommitmentId: null, accountId: null,
    destinationAccountId: null, categoryId: null, allocations: [],
  }
}

export function newCommitment(partial: Partial<Commitment> = {}): Commitment {
  return {
    id: uid(), name: '', kind: 'fixed', person: '', amount: 0, totalInstallments: 0, totalAmount: 0, dueDay: 0,
    startDate: Date.now(), isActive: true, notes: '', accountId: null, categoryId: null, creditAccountId: null,
    reimbursedBy: '', pairId: '', ...partial,
  }
}

export function newAccount(partial: Partial<Account> = {}): Account {
  return {
    id: uid(), name: '', bank: '', type: 'savings', lastDigits: '', initialBalance: 0, gmfMode: 'never',
    gmfExemptLimit: 0, creditLimit: 0, createdAt: Date.now(), ...partial,
  }
}

/** Pago hecho antes de usar la app: no afecta saldos. */
export function historyMovement(c: Commitment, amount: number, date: number): Movement {
  const m = newMovement(isIncomeKind(c.kind) ? 'income' : 'payment', amount, date)
  m.source = 'history'
  m.allocations = [{ commitmentId: c.id, amount }]
  return m
}

// MARK: Operaciones (lotes de escritura)

export interface Ops {
  set: { col: keyof Data; item: Account | Category | Movement | Commitment }[]
  del: { col: keyof Data; id: string }[]
}

export const emptyOps = (): Ops => ({ set: [], del: [] })

/** Quita un pago de un compromiso; si era historial y no cubre nada más, borra el movimiento. */
export function removePayment(m: Movement, commitmentId: string): Ops {
  const ops = emptyOps()
  const others = m.allocations.filter((a) => a.commitmentId !== commitmentId)
  if (others.length === 0) {
    ops.del.push({ col: 'movements', id: m.id })
  } else {
    const amount = others.reduce((s, a) => s + a.amount, 0)
    ops.set.push({ col: 'movements', item: { ...m, allocations: others, amount } })
  }
  return ops
}

/** Crea o actualiza el "Me deben" vinculado según `reimbursedBy`. Devuelve el compromiso actualizado. */
export function syncReimbursement(ledger: Ledger, c: Commitment, ops: Ops): Commitment {
  // El "Me deben" vinculado no manda: se actualiza desde su compromiso.
  if (isIncomeKind(c.kind)) {
    // Solo se desvincula si este compromiso era el que paga y se cambió a "Me deben".
    const before = ledger.commitment(c.id)
    if (!before || isIncomeKind(before.kind)) return c
  }
  const existing = ledger.paired(c)
  if (!c.reimbursedBy || isIncomeKind(c.kind)) {
    if (existing) {
      if (ledger.payments(existing).length === 0) ops.del.push({ col: 'commitments', id: existing.id })
      else ops.set.push({ col: 'commitments', item: { ...existing, pairId: '' } })
    }
    return { ...c, pairId: '' }
  }
  const updated = { ...c, pairId: c.pairId || uid() }
  const r: Commitment = {
    ...(existing ?? newCommitment({ kind: 'owedToMe' })),
    pairId: updated.pairId,
    name: c.name,
    person: c.reimbursedBy,
    amount: c.reimbursementAmount === null ? ledger.monthlyAmount(c) : (c.reimbursementAmount ?? existing?.amount ?? ledger.monthlyAmount(c)),
    totalInstallments: c.totalInstallments,
    totalAmount: c.reimbursementAmount != null && c.amount > 0
      ? round(c.totalAmount * c.reimbursementAmount / c.amount, 2) : c.totalAmount,
    dueDay: c.dueDay,
    startDate: c.startDate,
    isActive: c.isActive,
    categoryId: null,
  }
  ops.set.push({ col: 'commitments', item: r })
  return updated
}

/** Elimina un compromiso: sus pagos quedan como movimientos sueltos y el "Me deben" vinculado sin pagos se borra. */
export function deleteCommitmentOps(ledger: Ledger, c: Commitment): Ops {
  const ops = emptyOps()
  for (const p of ledger.payments(c)) {
    const r = removePayment(p.movement, c.id)
    ops.set.push(...r.set)
    ops.del.push(...r.del)
  }
  const pair = ledger.paired(c)
  if (pair && pair.pairId && pair.pairId === c.pairId && !isIncomeKind(c.kind)) {
    if (ledger.payments(pair).length === 0) ops.del.push({ col: 'commitments', id: pair.id })
    else ops.set.push({ col: 'commitments', item: { ...pair, pairId: '' } })
  }
  ops.del.push({ col: 'commitments', id: c.id })
  return ops
}

/** La persona que paga este compromiso ya te devolvió el valor. */
export function reimbursementMovement(ledger: Ledger, c: Commitment, amount: number, date: number, accountId: string | null) {
  const r = ledger.paired(c)
  if (!r) return null
  const full = ledger.monthlyAmount(c)
  const received = full > 0 ? round(amount * ledger.reimbursementShare(c) / full, 2) : amount
  const m = newMovement('income', received, date)
  m.note = `${r.person} · ${c.name}`
  m.accountId = accountId
  m.allocations = [{ commitmentId: r.id, amount: received }]
  return m
}

// MARK: Mensajes del banco

export function matchAccount(accounts: Account[], lastDigits: string | null, bank: string | null, text = '') {
  if (lastDigits) {
    const byDigits = accounts.find((a) => a.lastDigits && (a.lastDigits.endsWith(lastDigits) || lastDigits.endsWith(a.lastDigits)))
    if (byDigits) return byDigits
  }
  if (!bank) return undefined
  const key = compact(bank)
  const matches = accounts.filter((a) => {
    const b = compact(a.bank)
    return compact(a.name).includes(key) || (b && (b.includes(key) || key.includes(b)))
  })
  if (matches.length <= 1) return matches[0]
  // Varias cuentas del mismo banco: si no habla de tarjeta o crédito, es la cuenta de ahorros / billetera.
  const t = compact(text)
  const wantsCredit = ['tarjeta', 'credito', 'tc*'].some((w) => t.includes(w))
  const byType = matches.filter((a) => isCreditType(a.type) === wantsCredit)
  if (byType.length === 1) return byType[0]
  const pool = byType.length ? byType : matches
  return pool.find((a) => compact(a.name) === key) ?? (pool.length === 1 ? pool[0] : undefined)
}

/** Si el monto coincide con una cuota pendiente (o el ingreso es de alguien que te debe), lo vincula. */
export function suggestedCommitment(ledger: Ledger, amount: number, kind: MovementKind, merchant: string) {
  const now = Date.now()
  const open = ledger.commitments.filter((c) => ledger.isOpen(c) && isIncomeKind(c.kind) === (kind === 'income'))
  const exact = open.find((c) => ledger.suggestedAmount(c) === amount && !ledger.isPaid(c, now))
  if (exact) return exact
  if (kind !== 'income' || !merchant) return undefined
  const who = compact(merchant)
  const byPerson = open.filter((c) => {
    const first = c.person.split(' ')[0]
    return first && first.length >= 3 && who.includes(compact(first))
  })
  const unpaid = byPerson.filter((c) => !ledger.isPaid(c, now))
  return unpaid.length === 1 ? unpaid[0] : byPerson.length === 1 ? byPerson[0] : undefined
}

/** Convierte el texto de un SMS o correo del banco en un movimiento "por revisar". */
export function movementFromMessage(ledger: Ledger, text: string): Movement | null {
  const p = parseMessage(text)
  if (!p.amount) return null
  const account = matchAccount(ledger.accounts, p.lastDigits, p.bank, text)
  const m = newMovement(p.kind, p.amount)
  m.merchant = p.merchant
  m.source = 'message'
  m.rawText = text
  m.needsReview = true
  m.accountId = account?.id ?? null
  m.gmf = computeGmf(ledger, p.amount, p.kind, account, m.date)
  // Solo pagos e ingresos se vinculan a compromisos; las compras nunca.
  if (p.kind === 'payment' || p.kind === 'income') {
    const c = suggestedCommitment(ledger, p.amount, p.kind, p.merchant)
    if (c) m.allocations = [{ commitmentId: c.id, amount: p.amount }]
  }
  return m
}

/** Diferencia entre el pago real y su desglose puntual. */
export function cardPaymentDifference(paid: number, installments: number, charges: number) {
  return round(paid - installments - charges, 2)
}
