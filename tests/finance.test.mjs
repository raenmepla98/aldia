import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

globalThis.localStorage = { getItem: () => null, setItem: () => {} }
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
try {
  const { Ledger, newAccount, newCommitment, newMovement, syncReimbursement, emptyOps, cardPaymentDifference } = await server.ssrLoadModule('/src/lib/finance.ts')
  const { monthTotals } = await server.ssrLoadModule('/src/lib/groups.ts')
  const { prepareReconciliation } = await server.ssrLoadModule('/src/lib/reconciliation.ts')
  const { firstCardPayment, toInputDate } = await server.ssrLoadModule('/src/lib/money.ts')
  const month = new Date(2026, 11, 1).getTime()
  const date = new Date(2026, 11, 12).getTime()
  const data = (accounts, commitments, movements) => new Ledger({ accounts, commitments, movements, categories: [] })

  test('third-party purchases and reimbursements do not change personal utility', () => {
    const card = newAccount({ type: 'creditCard', initialBalance: -1000, createdAt: month })
    const purchase = newCommitment({ kind: 'installments', amount: 100, totalInstallments: 10,
      totalAmount: 1000, dueDay: 12, startDate: date, creditAccountId: card.id,
      reimbursedBy: 'Ana', pairId: 'pair' })
    const receivable = newCommitment({ ...purchase, id: 'receivable', kind: 'owedToMe', person: 'Ana' })
    const income = newMovement('income', 500, date)
    const payment = { ...newMovement('payment', 100, date), destinationAccountId: card.id, allocations: [{ commitmentId: purchase.id, amount: 100 }] }
    const refund = { ...newMovement('income', 100, date), allocations: [{ commitmentId: receivable.id, amount: 100 }] }
    const ledger = data([card], [purchase, receivable], [income, payment, refund])
    assert.equal(ledger.personalAmount(payment), 0)
    assert.equal(ledger.personalAmount(refund), 0)
    assert.equal(monthTotals(ledger, month).monthlyProfit, 500)
    assert.equal(monthTotals(ledger, month).toCollectTotal, 0)
  })

  test('future commitments do not reduce current utility', () => {
    const future = newCommitment({ amount: 200, dueDay: 5, startDate: new Date(2027, 0, 5).getTime() })
    const expense = newMovement('expense', 700, date)
    const ledger = data([], [future], [expense])
    assert.equal(monthTotals(ledger, month).monthlyProfit, -700)
    assert.equal(monthTotals(ledger, month).toPayTotal, 0)
  })

  test('paying a purchase does not mark a separate loan as collected', () => {
    const purchase = newCommitment({ kind: 'installments', amount: 227, dueDay: 12, startDate: date })
    const loan = newCommitment({ kind: 'owedToMe', amount: 227, dueDay: 12, startDate: date })
    const payment = { ...newMovement('payment', 227, date), allocations: [{ commitmentId: purchase.id, amount: 227 }] }
    const totals = monthTotals(data([], [purchase, loan], [payment]), month)
    assert.equal(totals.toPayTotal, 0)
    assert.equal(totals.toCollectTotal, 227)
    assert.equal(totals.monthlyProfit, -227)
  })

  test('third-party purchase creates a pending loan without affecting utility', () => {
    const purchase = newCommitment({ kind: 'installments', amount: 227, dueDay: 12, startDate: date, reimbursedBy: 'Ana' })
    const ops = emptyOps()
    const linkedPurchase = syncReimbursement(data([], [], []), purchase, ops)
    const loan = ops.set.find((op) => op.col === 'commitments').item
    assert.equal(loan.kind, 'owedToMe')
    assert.equal(loan.pairId, linkedPurchase.pairId)
    const totals = monthTotals(data([], [linkedPurchase, loan], []), month)
    assert.equal(totals.toCollectTotal, 227)
    assert.equal(totals.toPayTotal, 227)
    assert.equal(totals.monthlyProfit, 0)
  })

  test('loan repayments are not profit', () => {
    const loan = newCommitment({ kind: 'owedToMe', amount: 227, dueDay: 12, startDate: date })
    const receipt = { ...newMovement('income', 227, date), allocations: [{ commitmentId: loan.id, amount: 227 }] }
    assert.equal(monthTotals(data([], [loan], [receipt]), month).monthlyProfit, 0)
  })

  test('projected balance includes all pending collections and payments', () => {
    const cash = newAccount({ type: 'cash', initialBalance: 1166049 })
    const loan = newCommitment({ kind: 'owedToMe', amount: 226585, dueDay: 12, startDate: date })
    const debt = newCommitment({ kind: 'iOwe', amount: 1304955, dueDay: 12, startDate: date })
    const totals = monthTotals(data([cash], [loan, debt], []), month)
    assert.equal(totals.endOfMonth, 87679)
    assert.equal(totals.monthlyProfit, 0)
  })

  test('one-off card charges reconcile to the actual payment', () => {
    assert.equal(cardPaymentDifference(562011, 557011, 5000), 0)
    assert.equal(cardPaymentDifference(1305651, 1223257, 0), 82394)
  })

  test('payment correction preserves all current balances', () => {
    const cash = newAccount({ type: 'savings', initialBalance: 500, createdAt: month })
    const card = newAccount({ type: 'creditCard', initialBalance: -1000, createdAt: month })
    const m = { ...newMovement('payment', 100, date), accountId: cash.id, destinationAccountId: card.id }
    const ledger = data([cash, card], [], [m])
    const plan = { format: 'aldia-reconciliation-v1', title: 'Test', updates: [], links: [], purchases: [], limits: [],
      preserveBalances: true, paymentCorrections: [{ id: m.id, expectedAmount: 100, amount: 120,
        sourceAccountId: cash.id, destinationAccountId: card.id }] }
    const result = prepareReconciliation(plan, ledger)
    const accounts = ledger.accounts.map((a) => result.ops.set.find((o) => o.col === 'accounts' && o.item.id === a.id)?.item ?? a)
    const movements = ledger.movements.map((x) => result.ops.set.find((o) => o.col === 'movements' && o.item.id === x.id)?.item ?? x)
    const corrected = data(accounts, [], movements)
    for (const a of accounts) assert.equal(corrected.balance(a), ledger.balance(ledger.account(a.id)))
    assert.equal(movements[0].amount, 120)
    assert.throws(() => prepareReconciliation(plan, corrected))
  })

  test('card billing cut determines the first payment', () => {
    assert.equal(toInputDate(firstCardPayment(new Date(2026, 11, 8).getTime())), '2026-12-25')
    assert.equal(toInputDate(firstCardPayment(new Date(2026, 11, 9).getTime())), '2027-01-25')
    assert.equal(toInputDate(firstCardPayment(new Date(2026, 11, 20).getTime())), '2027-01-25')
  })

  test('shared installments exclude only the other person’s share', () => {
    const purchase = newCommitment({ kind: 'installments', amount: 52205, totalInstallments: 6,
      dueDay: 25, startDate: date, reimbursedBy: 'Ana', reimbursementAmount: 26102 })
    const ops = emptyOps()
    const linked = syncReimbursement(data([], [], []), purchase, ops)
    const loan = ops.set[0].item
    assert.equal(loan.amount, 26102)
    const payment = { ...newMovement('payment', 52205, date), allocations: [{ commitmentId: linked.id, amount: 52205 }] }
    assert.equal(data([], [linked, loan], []).personalAmount(payment), 26103)
  })

  test('partial payments do not count as full installments', () => {
    const c = newCommitment({ kind: 'installments', amount: 100, totalInstallments: 3, dueDay: 12, startDate: date })
    const part = (amount) => ({ ...newMovement('payment', amount, date),
      allocations: [{ commitmentId: c.id, amount, partial: true }] })
    const first = data([], [c], [part(40)])
    assert.equal(first.paidInstallments(c), 0)
    assert.equal(first.amountDue(c, month), 60)
    assert.equal(first.remainingAmount(c), 260)
    const complete = data([], [c], [part(40), part(60)])
    assert.equal(complete.paidInstallments(c), 1)
    assert.equal(complete.amountDue(c, month), 0)
  })

  test('card payment credits its destination only once', () => {
    const a = newAccount({ type: 'creditCard', initialBalance: -1000, createdAt: month })
    const b = newAccount({ type: 'creditCard', initialBalance: -1000, createdAt: month })
    const c = newCommitment({ kind: 'installments', creditAccountId: b.id })
    const m = { ...newMovement('payment', 100, date), destinationAccountId: a.id,
      allocations: [{ commitmentId: c.id, amount: 100 }] }
    const ledger = data([a, b], [c], [m])
    assert.equal(ledger.balance(a), -900)
    assert.equal(ledger.balance(b), -1000)
  })

  test('mixed payments retain the personal portion', () => {
    const own = newCommitment({ kind: 'iOwe' })
    const third = newCommitment({ kind: 'iOwe', reimbursedBy: 'Ana' })
    const payment = { ...newMovement('payment', 300, date), allocations: [
      { commitmentId: own.id, amount: 200 }, { commitmentId: third.id, amount: 100 },
    ] }
    assert.equal(data([], [own, third], [payment]).personalAmount(payment), 200)
  })
} finally {
  await server.close()
}
