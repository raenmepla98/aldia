import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

globalThis.localStorage = { getItem: () => null, setItem: () => {} }
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
try {
  const { Ledger, newAccount, newCommitment, newMovement, syncReimbursement, emptyOps } = await server.ssrLoadModule('/src/lib/finance.ts')
  const { monthTotals } = await server.ssrLoadModule('/src/lib/groups.ts')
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
