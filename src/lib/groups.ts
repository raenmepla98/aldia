import type { Commitment } from './types'
import { commitmentKindPlural, isIncomeKind } from './types'
import type { Ledger } from './finance'
import { sameMonth, startOfMonth } from './money'

export interface CommitmentGroup {
  key: string
  title: string
  icon: 'card' | 'installments' | 'fixed' | 'iOwe' | 'owedToMe'
  items: Commitment[]
}

/** Agrupa como en el iPhone: una sección por tarjeta, luego compras a cuotas, gastos fijos, lo que debo y lo que me deben. */
export function commitmentGroups(ledger: Ledger, list = ledger.commitments): CommitmentGroup[] {
  list = list.filter((c) => !ledger.isStatementCharge(c))
  const groups: CommitmentGroup[] = []
  const used = new Set<string>()
  for (const card of ledger.creditCards) {
    const items = list.filter((c) => c.kind === 'installments' && ledger.card(c)?.id === card.id)
    items.forEach((c) => used.add(c.id))
    if (items.length) groups.push({ key: `card-${card.id}`, title: ledger.displayName(card), icon: 'card', items })
  }
  const rest = (k: Commitment['kind']) => list.filter((c) => c.kind === k && !used.has(c.id))
  const add = (key: CommitmentGroup['icon'], title: string, items: Commitment[]) => items.length && groups.push({ key, title, icon: key, items })
  add('installments', 'Otras compras a cuotas', rest('installments'))
  add('fixed', commitmentKindPlural.fixed, rest('fixed'))
  add('iOwe', commitmentKindPlural.iOwe, rest('iOwe'))
  add('owedToMe', commitmentKindPlural.owedToMe, rest('owedToMe'))
  return groups
}

/** Orden: pendientes primero, luego por día de pago. */
export function sortCommitments(ledger: Ledger, list: Commitment[], month: number) {
  const rank = (c: Commitment) => (ledger.isFinished(c) || !c.isActive ? 2 : ledger.isPaid(c, month) ? 1 : 0)
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.dueDay || 99) - (b.dueDay || 99) || a.name.localeCompare(b.name, 'es'))
}

/** Totales del mes para el resumen. */
export function monthTotals(ledger: Ledger, month: number) {
  const open = ledger.commitments.filter((c) => ledger.isOpen(c) && !ledger.isStatementCharge(c) && ledger.isMonthly(c) && startOfMonth(c.startDate) <= startOfMonth(month))
  const due = open.filter((c) => !ledger.isPaid(c, month))
  const toPay = due.filter((c) => !isIncomeKind(c.kind))
  const toCollect = due.filter((c) => isIncomeKind(c.kind))
  const sum = (l: Commitment[]) => l.reduce((s, c) => s + ledger.amountDue(c, month), 0)
  const cash = ledger.accounts.filter((a) => !ledger.isCredit(a)).reduce((s, a) => s + ledger.balance(a), 0)
  const cardDebt = ledger.creditCards.reduce((s, a) => s + ledger.debt(a), 0)
  const cardLimit = ledger.creditCards.reduce((s, a) => s + a.creditLimit, 0)
  const active = ledger.commitments.filter((c) => ledger.isOpen(c) && !ledger.isStatementCharge(c))
  const owedToMe = active.filter((c) => isIncomeKind(c.kind)).reduce((s, c) => s + ledger.outstanding(c), 0)
  const iOwe = active.filter((c) => (c.kind === 'iOwe' || c.kind === 'installments')).reduce((s, c) => s + ledger.outstanding(c), 0)
  // Los cobros de préstamos recuperan capital y no son utilidad.
  const realized = ledger.movements.filter((m) => sameMonth(m.date, month)).reduce((s, m) => {
    if (m.kind === 'income') {
      const loanPortion = m.allocations.filter((a) => {
        const c = ledger.commitment(a.commitmentId)
        return c && isIncomeKind(c.kind)
      }).reduce((n, a) => n + a.amount, 0)
      return s + (m.paidBy && !m.accountId ? 0 : Math.max(0, m.amount - loanPortion))
    }
    return s - ledger.personalAmount(m)
  }, 0)
  return {
    toPay, toCollect, toPayTotal: sum(toPay), toCollectTotal: sum(toCollect),
    cash, cardDebt, cardLimit, owedToMe, iOwe,
    endOfMonth: cash + sum(toCollect) - sum(toPay),
    monthlyProfit: realized,
  }
}
