import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

globalThis.localStorage = { getItem: () => null, setItem: () => {} }
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
try {
  const { Ledger, newAccount, newCommitment, newMovement } = await server.ssrLoadModule('/src/lib/finance.ts')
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
    assert.equal(monthTotals(ledger, month).endOfMonth, 500)
    assert.equal(monthTotals(ledger, month).personalDebt, 0)
  })

  test('future commitments do not reduce current utility', () => {
    const future = newCommitment({ amount: 200, dueDay: 5, startDate: new Date(2027, 0, 5).getTime() })
    const expense = newMovement('expense', 700, date)
    const ledger = data([], [future], [expense])
    assert.equal(monthTotals(ledger, month).endOfMonth, -700)
    assert.equal(monthTotals(ledger, month).toPay.length, 0)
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
