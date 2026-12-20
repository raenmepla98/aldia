import type { Ledger } from './finance'
import { toInputDate } from './money'
import { commitmentKindLabel, movementKindLabel, sourceLabel } from './types'

export type Cell = string | number

export function movementRows(ledger: Ledger): Cell[][] {
  return [
    ['Fecha', 'Cuenta origen', 'Cuenta destino', 'Tipo', 'Monto', '4x1000', 'Descripción', 'Comercio',
      'Categoría', 'Origen del registro', 'Pagó otra persona', 'Compra a cuotas ID', 'Compromisos', 'ID'],
    ...[...ledger.movements].sort((a, b) => a.date - b.date).map((m): Cell[] => [
      toInputDate(m.date), ledger.displayName(ledger.account(m.accountId)),
      ledger.displayName(ledger.account(m.destinationAccountId)), movementKindLabel[m.kind], m.amount, m.gmf,
      m.note, m.merchant, ledger.categoryOf(m)?.name ?? '', sourceLabel[m.source], m.paidBy,
      m.financedCommitmentId ?? '', m.allocations.map((a) => `${ledger.commitment(a.commitmentId)?.name ?? a.commitmentId}: ${a.amount}`).join(' | '), m.id,
    ]),
  ]
}

export function commitmentRows(ledger: Ledger): Cell[][] {
  return [
    ['Nombre', 'Tipo', 'Persona', 'Primer pago', 'Día de pago', 'Valor cuota', 'Total', 'Número de cuotas',
      'Pagado o recibido', 'Pendiente', 'Cuenta', 'Tarjeta', 'Responsable del reembolso', 'Vínculo', 'Activo', 'ID'],
    ...ledger.commitments.map((c): Cell[] => [
      c.name, commitmentKindLabel[c.kind], c.person, toInputDate(c.startDate), c.dueDay, c.amount,
      c.totalAmount, c.totalInstallments, ledger.paidAmount(c), ledger.remainingAmount(c) ?? '',
      ledger.displayName(ledger.account(c.accountId)), ledger.displayName(ledger.account(c.creditAccountId)),
      c.reimbursedBy, c.pairId, c.isActive ? 'Sí' : 'No', c.id,
    ]),
  ]
}

