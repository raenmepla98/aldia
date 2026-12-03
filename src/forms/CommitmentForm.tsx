import { useState } from 'react'
import { Clock, Link2, PlusCircle, Trash2 } from 'lucide-react'
import type { Commitment, CommitmentKind, Movement } from '../lib/types'
import { commitmentKindLabel, isDebtKind, isIncomeKind, personPrompt } from '../lib/types'
import { emptyOps, historyMovement, newCommitment, removePayment, syncReimbursement, type Ops } from '../lib/finance'
import { addMonths, dateInMonth, fromInputDate, money, round, shortDate, startOfMonth, toInputDate } from '../lib/money'
import { useData } from '../data/data'
import { useSheets } from '../components/sheets'
import { MoneyInput, Sheet, Spinner, Stepper, ToggleRow, useToast } from '../components/ui'

export interface CommitmentFormProps {
  open?: boolean
  commitment?: Commitment | null
  preset?: Partial<Commitment>
  /** Crea una compra a cuotas a partir de un gasto. */
  fromPurchase?: Movement
  onSaved?: (c: Commitment) => void
  onClose: () => void
}

export function CommitmentForm({ open = true, commitment, preset, fromPurchase, onSaved, onClose }: CommitmentFormProps) {
  const { ledger, commit } = useData()
  const sheets = useSheets()
  const toast = useToast()
  const purchaseAccount = fromPurchase ? ledger.account(fromPurchase.accountId) : undefined
  const init: Commitment = commitment ?? newCommitment(fromPurchase ? {
    kind: 'installments',
    name: fromPurchase.merchant || ledger.title(fromPurchase),
    person: purchaseAccount ? (purchaseAccount.bank || purchaseAccount.name) : '',
    totalInstallments: 12,
    totalAmount: fromPurchase.amount,
    startDate: addMonths(fromPurchase.date, 1),
    categoryId: fromPurchase.categoryId,
    notes: fromPurchase.rawText,
    creditAccountId: purchaseAccount && ledger.isCredit(purchaseAccount) ? purchaseAccount.id : null,
  } : { kind: 'fixed', ...preset })

  const [kind, setKind] = useState<CommitmentKind>(init.kind)
  const [name, setName] = useState(init.name)
  const [person, setPerson] = useState(init.person)
  const [amount, setAmount] = useState<number | null>(init.amount || null)
  const [hasInstallments, setHasInstallments] = useState(init.totalInstallments > 0)
  const [totalInstallments, setTotalInstallments] = useState(Math.max(1, init.totalInstallments || 12))
  const [totalAmount, setTotalAmount] = useState<number | null>(init.totalAmount || null)
  const [startDate, setStartDate] = useState(init.startDate)
  const [dueDay, setDueDay] = useState(init.dueDay)
  const [accountId, setAccountId] = useState(init.accountId)
  const [categoryId, setCategoryId] = useState(init.categoryId)
  const [notes, setNotes] = useState(init.notes)
  const [isActive, setIsActive] = useState(init.isActive)
  const [creditAccountId, setCreditAccountId] = useState(init.creditAccountId)
  const [reimburse, setReimburse] = useState(!!init.reimbursedBy)
  const [reimbursedBy, setReimbursedBy] = useState(init.reimbursedBy)
  const [paidBefore, setPaidBefore] = useState(0)
  const [paidBeforeAmount, setPaidBeforeAmount] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const current = commitment ? ledger.commitment(commitment.id) ?? commitment : null
  const isLinked = !!current && isIncomeKind(current.kind) && !!current.pairId
  const usesInstallments = kind === 'installments' || hasInstallments
  const usesTotal = kind === 'installments' || isDebtKind(kind)
  const estimated = !amount && totalAmount && usesInstallments ? round(totalAmount / totalInstallments) : null
  const income = isIncomeKind(kind)
  // Cuotas ya pagadas: las últimas fechas de pago que ya pasaron (ej. día 30, hoy 3/dic → 30 sep, 30 oct, 30 nov).
  const payDay = dueDay > 0 ? dueDay : new Date(startDate).getDate()
  const paidDates = (() => {
    if (commitment || !usesInstallments || paidBefore <= 0) return []
    const now = Date.now()
    let last = startOfMonth(now)
    if (dateInMonth(last, payDay) > now) last = addMonths(last, -1)
    return Array.from({ length: paidBefore }, (_, i) => dateInMonth(addMonths(last, i - paidBefore + 1), payDay))
  })()
  const nextDue = paidDates.length ? dateInMonth(addMonths(paidDates[paidDates.length - 1], 1), payDay) : null
  const canSave = name.trim().length > 0 && ((amount ?? 0) > 0 || (totalAmount ?? 0) > 0)

  async function save() {
    setSaving(true)
    try {
      const ops: Ops = emptyOps()
      let c: Commitment = {
        ...init,
        ...(current ?? {}),
        kind,
        name: name.trim(),
        person: person.trim(),
        amount: amount ?? 0,
        totalInstallments: usesInstallments ? totalInstallments : 0,
        totalAmount: usesTotal ? (totalAmount ?? 0) : 0,
        // Con cuotas ya pagadas, la primera cuota es la más antigua de ellas.
        startDate: paidDates.length ? paidDates[0] : startDate,
        dueDay,
        accountId,
        categoryId,
        notes,
        isActive,
        creditAccountId: kind === 'installments' ? creditAccountId : null,
        reimbursedBy: reimburse && !income ? reimbursedBy.trim() : '',
      }
      c = syncReimbursement(ledger, c, ops)
      ops.set.push({ col: 'commitments', item: c })

      if (!commitment) {
        // El "Me deben" vinculado recién creado (o actualizado) en este mismo lote.
        const pair = c.pairId ? ops.set.find((o) => o.col === 'commitments' && o.item.id !== c.id && (o.item as Commitment).pairId === c.pairId)?.item as Commitment | undefined : undefined
        const suggested = c.amount > 0 ? c.amount : estimated ?? 0
        if (usesInstallments && paidBefore > 0 && suggested > 0) {
          for (const when of paidDates) {
            ops.set.push({ col: 'movements', item: historyMovement(c, suggested, when) })
            // Si lo paga otra persona, esas cuotas ya te las cubrió.
            if (pair) ops.set.push({ col: 'movements', item: historyMovement(pair, suggested, when) })
          }
        } else if (isDebtKind(kind) && (paidBeforeAmount ?? 0) > 0) {
          ops.set.push({ col: 'movements', item: historyMovement(c, paidBeforeAmount!, startDate) })
        }
      }
      await commit(ops)
      toast(commitment ? 'Compromiso actualizado' : 'Compromiso creado')
      onSaved?.(c)
      onClose()
    } catch {
      toast('No se pudo guardar. Revisa tu conexión.', true)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!current || !confirm(`¿Eliminar "${current.name}"? Sus pagos dejarán de estar vinculados.`)) return
    setSaving(true)
    const ops = emptyOps()
    for (const p of ledger.payments(current)) {
      const r = removePayment(p.movement, current.id)
      ops.set.push(...r.set)
      ops.del.push(...r.del)
    }
    const pair = ledger.paired(current)
    if (pair && !isIncomeKind(current.kind)) {
      if (ledger.payments(pair).length === 0) ops.del.push({ col: 'commitments', id: pair.id })
      else ops.set.push({ col: 'commitments', item: { ...pair, pairId: '' } })
    }
    ops.del.push({ col: 'commitments', id: current.id })
    await commit(ops)
    toast('Compromiso eliminado')
    onClose()
  }

  async function removePaymentOf(m: Movement) {
    if (!current || !confirm('¿Quitar este pago?')) return
    await commit(removePayment(m, current.id))
    toast('Pago quitado')
  }

  const accountsForPay = ledger.accounts
  const categories = ledger.categories.filter((c) => c.kind === (income ? 'income' : 'expense'))

  return (
    <Sheet open={open} title={commitment ? name || 'Compromiso' : 'Nuevo compromiso'} onClose={onClose} footer={
      <>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={!canSave || saving} onClick={save}>{saving ? <Spinner /> : 'Guardar'}</button>
      </>
    }>
      <div className="form">
        <div className="form-section">
          <label className="field">
            <span>Tipo</span>
            {isLinked ? (
              <div className="callout info"><Link2 /> {commitmentKindLabel[kind]} vinculado: el nombre, las cuotas y el valor se cambian desde el compromiso que paga {person}.</div>
            ) : (
              <select className="control" value={kind} onChange={(e) => setKind(e.target.value as CommitmentKind)}>
                {(Object.keys(commitmentKindLabel) as CommitmentKind[]).map((k) => <option key={k} value={k}>{commitmentKindLabel[k]}</option>)}
              </select>
            )}
          </label>
          <input className="control" placeholder="Nombre (ej. Celular, Arriendo, Traje)" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="control" placeholder={personPrompt[kind]} value={person} onChange={(e) => setPerson(e.target.value)} />
        </div>

        <div className="form-section">
          <h3>Valores</h3>
          {kind === 'fixed' && (
            <>
              <label className="field"><span>Valor mensual</span><MoneyInput value={amount} onChange={setAmount} /></label>
              <ToggleRow label="Tiene número de cuotas" on={hasInstallments} onChange={setHasInstallments} />
              {hasInstallments && <div className="field-row"><span>Número de cuotas</span><Stepper value={totalInstallments} min={1} max={360} onChange={setTotalInstallments} /></div>}
            </>
          )}
          {kind === 'installments' && (
            <>
              <label className="field"><span>Valor total de la compra</span><MoneyInput value={totalAmount} onChange={setTotalAmount} /></label>
              <div className="field-row"><span>Número de cuotas</span><Stepper value={totalInstallments} min={1} max={360} onChange={setTotalInstallments} /></div>
              <label className="field"><span>Valor de la cuota</span><MoneyInput value={amount} onChange={setAmount} /></label>
            </>
          )}
          {isDebtKind(kind) && (
            <>
              <label className="field"><span>Monto total</span><MoneyInput value={totalAmount} onChange={setTotalAmount} /></label>
              <ToggleRow label="Se paga en cuotas" on={hasInstallments} onChange={setHasInstallments} />
              {hasInstallments && <div className="field-row"><span>Número de cuotas</span><Stepper value={totalInstallments} min={1} max={360} onChange={setTotalInstallments} /></div>}
              <label className="field"><span>{hasInstallments ? 'Valor de la cuota' : 'Pago mensual (opcional)'}</span><MoneyInput value={amount} onChange={setAmount} /></label>
            </>
          )}
          <p className="form-note">
            {estimated ? `¿No sabes el valor de la cuota? Déjalo vacío: se estima en ≈ ${money(estimated)} y al pagar pones el valor real del extracto.`
              : kind === 'installments' ? 'Si solo sabes el total, deja vacía la cuota y la ajustas al pagar.' : ''}
          </p>
        </div>

        <div className="form-section">
          <h3>¿Cuándo se paga?</h3>
          <label className="field">
            <span>Día de pago de cada mes</span>
            <select className="control" value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
              <option value={0}>Sin día fijo</option>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>Día {i + 1}</option>)}
            </select>
          </label>
          {paidDates.length > 0 ? (
            <div className="field-row"><span>Primera cuota</span><strong>{shortDate(paidDates[0])}</strong></div>
          ) : (
            <label className="field">
              <span>{usesInstallments ? 'Fecha de la primera cuota' : 'Empieza desde'}</span>
              <input className="control" type="date" value={toInputDate(startDate)} onChange={(e) => e.target.value && setStartDate(fromInputDate(e.target.value, startDate))} />
            </label>
          )}
          <p className="form-note">
            {dueDay > 0 ? `Se paga el día ${dueDay} de cada mes (en meses más cortos, el último día). ` : 'Sin día fijo: cuenta como pagado si hay un pago en el mes. '}
            {usesInstallments
              ? (paidDates.length > 0 ? 'La primera cuota se calcula con las cuotas que ya pagaste (abajo).' : 'Fecha en que pagas (o pagarás) la primera cuota. Si ya pagaste algunas, indícalo abajo y se calcula sola.')
              : 'Es desde cuándo existe este gasto (por ejemplo, el mes en que empezaste a pagar el arriendo). No es un rango: solo una fecha.'}
          </p>
        </div>

        {!commitment && usesInstallments && (
          <div className="form-section">
            <h3>¿Ya habías pagado algo?</h3>
            <div className="field-row"><span>Cuotas ya pagadas</span><Stepper value={paidBefore} min={0} max={totalInstallments} onChange={setPaidBefore} /></div>
            {paidDates.length > 0 ? (
              <div className="callout info">
                <span>
                  Se registran como pagadas: <strong>{paidDates.map(shortDate).join(', ')}</strong>.
                  {nextDue && paidBefore < totalInstallments && <> La siguiente queda pendiente para el <strong>{shortDate(nextDue)}</strong>.</>}
                </span>
              </div>
            ) : null}
            <p className="form-note">Son las últimas cuotas cuya fecha de pago ya pasó (según el día de pago). Cuentan como pagos anteriores: no restan de tus cuentas.</p>
          </div>
        )}
        {!commitment && !usesInstallments && isDebtKind(kind) && (
          <div className="form-section">
            <h3>¿Ya habías abonado algo?</h3>
            <MoneyInput value={paidBeforeAmount} onChange={setPaidBeforeAmount} />
          </div>
        )}

        {kind === 'installments' && (
          <div className="form-section">
            <h3>Comprado con</h3>
            <select className="control" value={creditAccountId ?? ''} onChange={(e) => setCreditAccountId(e.target.value || null)}>
              <option value="">Sin tarjeta (Addi, almacén…)</option>
              {ledger.creditCards.map((a) => <option key={a.id} value={a.id}>{ledger.displayName(a)}</option>)}
            </select>
            <p className="form-note">La compra usa cupo de esa tarjeta y sus cuotas aparecen al pagar la tarjeta.</p>
          </div>
        )}

        {!income && (
          <div className="form-section">
            <h3>¿Quién lo paga?</h3>
            <ToggleRow label="Lo paga otra persona" on={reimburse} onChange={setReimburse} />
            {reimburse && <input className="control" placeholder="¿Quién? (ej. Mamá, Tatiana)" value={reimbursedBy} onChange={(e) => setReimbursedBy(e.target.value)} />}
            <p className="form-note">Crea un "Me deben" vinculado con las mismas cuotas. Al pagar puedes marcar que ya te lo devolvió.</p>
          </div>
        )}

        <div className="form-section">
          <h3>Al pagar</h3>
          <label className="field">
            <span>{income ? 'Llega a' : 'Se paga desde'}</span>
            <select className="control" value={accountId ?? ''} onChange={(e) => setAccountId(e.target.value || null)}>
              <option value="">Elegir al pagar</option>
              {accountsForPay.map((a) => <option key={a.id} value={a.id}>{ledger.displayName(a)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Categoría</span>
            <select className="control" value={categoryId ?? ''} onChange={(e) => setCategoryId(e.target.value || null)}>
              <option value="">Sin categoría</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <p className="form-note">Es la cuenta que se propone por defecto al registrar un pago; la puedes cambiar en cada pago. No es la tarjeta con la que compraste.</p>
        </div>

        <div className="form-section">
          <textarea className="control" placeholder="Notas" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <ToggleRow label="Activo" on={isActive} onChange={setIsActive} />
        </div>

        {current && (
          <div className="form-section">
            <h3>Pagos ({ledger.payments(current).length})</h3>
            <div className="field-row"><span>{income ? 'Recibido' : 'Pagado'}</span><strong className="num">{money(ledger.paidAmount(current))}</strong></div>
            {ledger.remainingAmount(current) !== null && (
              <div className="field-row"><span>Falta</span><strong className="num">{money(ledger.remainingAmount(current)!)}</strong></div>
            )}
            <div className="card list" style={{ boxShadow: 'none' }}>
              {ledger.payments(current).map((p) => (
                <div className="row" key={p.movement.id + p.amount}>
                  <button className="grow" style={{ border: 0, background: 'none', padding: 0, textAlign: 'left' }} onClick={() => sheets.editMovement(p.movement)}>
                    <div className="title">{shortDate(p.movement.date)}</div>
                    <div className="sub">
                      {p.movement.source === 'history' ? 'Pago anterior' : p.movement.paidBy
                        ? (p.movement.kind === 'income' ? p.movement.paidBy : `Pagó ${p.movement.paidBy}`)
                        : ledger.displayName(ledger.account(p.movement.accountId)) || 'Sin cuenta'}
                      {p.movement.allocations.length > 1 ? ` · pago conjunto de ${money(p.movement.amount)}` : ''}
                    </div>
                  </button>
                  <span className="amount">{money(p.amount)}</span>
                  <button className="icon-btn" aria-label="Quitar pago" onClick={() => removePaymentOf(p.movement)}><Trash2 /></button>
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gap: '.5rem', gridTemplateColumns: '1fr 1fr' }}>
              <button className="btn" onClick={() => sheets.pay(current)}><PlusCircle /> {income ? 'Registrar cobro' : 'Registrar pago'}</button>
              <button className="btn" onClick={() => sheets.openHistory(current)}><Clock /> Pago anterior</button>
            </div>
            <p className="form-note">
              {income ? 'Registrar cobro: suma a la cuenta donde llegó.' : 'Registrar pago: resta de la cuenta de "Se paga desde".'} Pago anterior: cuenta en el mes pero no toca cuentas.
            </p>
          </div>
        )}

        {current && <button className="btn danger" onClick={remove}><Trash2 /> Eliminar compromiso</button>}
      </div>
    </Sheet>
  )
}
