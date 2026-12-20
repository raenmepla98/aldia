import { useState } from 'react'
import type { Commitment } from '../lib/types'
import { isIncomeKind } from '../lib/types'
import { emptyOps, historyMovement } from '../lib/finance'
import { addMonths, dateInMonth, startOfMonth, toInputDate, pickDate } from '../lib/money'
import { useData } from '../data/data'
import { MoneyInput, Sheet, Spinner, ToggleRow, useToast } from '../components/ui'

/** Pago hecho antes de usar AlDía: cuenta en el mes y en las cuotas, pero no mueve el saldo de ninguna cuenta. */
export function HistoryPaymentForm({ open = true, commitment, onClose }: { open?: boolean; commitment: Commitment; onClose: () => void }) {
  const { ledger, commit } = useData()
  const toast = useToast()
  const c = ledger.commitment(commitment.id) ?? commitment
  const pair = !isIncomeKind(c.kind) ? ledger.paired(c) : undefined
  const payments = ledger.payments(c)
  // Por defecto, el mes anterior al pago más antiguo (o la primera cuota).
  const oldest = payments.length ? payments[payments.length - 1].movement.date : null
  const baseMonth = oldest ? addMonths(startOfMonth(oldest), -1) : startOfMonth(c.startDate)
  const defaultDate = c.dueDay > 0 ? dateInMonth(baseMonth, c.dueDay) : (oldest ? baseMonth : c.startDate)

  const [amount, setAmount] = useState<number | null>(ledger.suggestedAmount(c) || null)
  const [date, setDate] = useState(Math.min(defaultDate, Date.now()))
  const [mirror, setMirror] = useState(false)
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!amount) return
    setSaving(true)
    try {
      const ops = emptyOps()
      ops.set.push({ col: 'movements', item: historyMovement(c, amount, date) })
      if (pair && mirror) ops.set.push({ col: 'movements', item: historyMovement(pair, amount * (ledger.monthlyAmount(c) > 0 ? ledger.reimbursementShare(c) / ledger.monthlyAmount(c) : 1), date) })
      await commit(ops)
      toast('Pago anterior agregado')
      onClose()
    } catch {
      toast('No se pudo guardar.', true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} title="Pago anterior" onClose={onClose} footer={
      <>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={!amount || saving} onClick={save}>{saving ? <Spinner /> : 'Agregar'}</button>
      </>
    }>
      <div className="form">
        <div className="form-section">
          <h3>{c.name}</h3>
          <MoneyInput value={amount} onChange={setAmount} big autoFocus />
          <label className="field">
            <span>Fecha</span>
            <input className="control" type="date" max={toInputDate(Date.now())} value={toInputDate(date)}
              onChange={(e) => e.target.value && setDate(pickDate(e.target.value, date, { max: Date.now() }))} />
          </label>
          {pair && (
            <ToggleRow label={`${pair.person} ya me lo pagó`} hint={'Actívalo solo si recibiste el dinero en esa fecha.'} on={mirror} onChange={setMirror} />
          )}
          <p className="form-note">Para {isIncomeKind(c.kind) ? 'cobros' : 'pagos'} hechos antes de usar AlDía. Cuenta en las cuotas y en el resumen de ese mes, pero no resta ni suma en tus cuentas.</p>
        </div>
      </div>
    </Sheet>
  )
}
