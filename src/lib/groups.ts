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
  const open = ledger.commitments.filter((c) => ledger.isOpen(c) && ledger.isMonthly(c) && startOfMonth(c.startDate) <= startOfMonth(month))
  const due = open.filter((c) => !ledger.isPaid(c, month))
  const toPay = due.filter((c) => !isIncomeKind(c.kind))
  const toCollect = due.filter((c) => isIncomeKind(c.kind))
  const sum = (l: Commitment[]) => l.reduce((s, c) => s + ledger.monthlyAmount(c), 0)
  const cash = ledger.accounts.filter((a) => !ledger.isCredit(a)).reduce((s, a) => s + ledger.balance(a), 0)
  const cardDebt = ledger.creditCards.reduce((s, a) => s + ledger.debt(a), 0)
  const cardLimit = ledger.creditCards.reduce((s, a) => s + a.creditLimit, 0)
  const active = ledger.commitments.filter((c) => ledger.isOpen(c))
  const owedToMe = active.filter((c) => isIncomeKind(c.kind)).reduce((s, c) => s + ledger.outstanding(c), 0)
  const iOwe = active.filter((c) => (c.kind === 'iOwe' || c.kind === 'installments') && !ledger.isReimbursed(c)).reduce((s, c) => s + ledger.outstanding(c), 0)
  const realized = ledger.movements.filter((m) => sameMonth(m.date, month)).reduce((s, m) => {
    const amount = ledger.personalAmount(m)
    return s + (m.kind === 'income' ? amount : -amount)
  }, 0)
  // Las compras vinculadas a reembolsos pertenecen a terceros. En tarjetas se descuentan
  // únicamente del saldo bancario de la tarjeta asociada.
  const cardPersonalDebt = ledger.creditCards.reduce((sum, card) => {
    const thirdParty = active.filter((c) => ledger.card(c)?.id === card.id && ledger.isReimbursed(c))
      .reduce((s, c) => s + ledger.outstanding(c), 0)
    return sum + Math.max(0, ledger.debt(card) - thirdParty)
  }, 0)
  const otherPersonalDebt = active.filter((c) => (c.kind === 'iOwe' || c.kind === 'installments') &&
    !ledger.card(c) && !ledger.isReimbursed(c)).reduce((s, c) => s + ledger.outstanding(c), 0)
  const personalPay = toPay.filter((c) => !ledger.isReimbursed(c))
  const personalCollect = toCollect.filter((c) => {
    const pair = ledger.paired(c)
    return !pair || !ledger.isReimbursed(pair)
  })
  return {
    toPay, toCollect, toPayTotal: sum(toPay), toCollectTotal: sum(toCollect),
    cash, cardDebt, cardLimit, owedToMe, iOwe,
    personalDebt: cardPersonalDebt + otherPersonalDebt,
    personalPayTotal: sum(personalPay),
    personalCollectTotal: sum(personalCollect),
    endOfMonth: realized + sum(personalCollect) - sum(personalPay),
  }
}
