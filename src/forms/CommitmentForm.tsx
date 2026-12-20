import { useState } from 'react'
import { Clock, Link2, PlusCircle, Trash2 } from 'lucide-react'
import type { Commitment, CommitmentKind, Movement } from '../lib/types'
import { commitmentKindLabel, isDebtKind, isIncomeKind, personPrompt } from '../lib/types'
import { deleteCommitmentOps, emptyOps, historyMovement, newCommitment, removePayment, syncReimbursement, type Ops } from '../lib/finance'
import { addMonths, dateInMonth, money, pickDate, round, shortDate, toInputDate } from '../lib/money'
import { useData } from '../data/data'
import { InstallmentFields } from '../components/InstallmentFields'
import { NumberField } from '../components/NumberField'
import { useSheets } from '../components/sheets'
import { MoneyInput, Sheet, Spinner, ToggleRow, useToast } from '../components/ui'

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
  // La fecha inicial conserva el primer vencimiento del compromiso.
  const [dueDate, setDueDate] = useState(() => {
    const day = init.dueDay > 0 ? init.dueDay : new Date(init.startDate).getDate()
    return dateInMonth(init.startDate, day)
  })
  const [accountId, setAccountId] = useState(init.accountId)
  const [categoryId, setCategoryId] = useState(init.categoryId)
  const [notes, setNotes] = useState(init.notes)
  const [isActive, setIsActive] = useState(init.isActive)
  const [creditAccountId, setCreditAccountId] = useState(init.creditAccountId)
  const [reimburse, setReimburse] = useState(!!init.reimbursedBy)
  const [reimbursedBy, setReimbursedBy] = useState(init.reimbursedBy)
  const existingShare = init.reimbursementAmount ?? (commitment ? ledger.paired(commitment)?.amount : undefined)
  const [partialShare, setPartialShare] = useState(existingShare != null && existingShare > 0 && existingShare < init.amount)
  const [share, setShare] = useState<number | null>(existingShare != null && existingShare < init.amount ? existingShare : null)
  const [interest, setInterest] = useState(init.installmentInterest ?? 0)
  const [paidBefore, setPaidBefore] = useState(0)
  const [paidBeforeAmount, setPaidBeforeAmount] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const current = commitment ? ledger.commitment(commitment.id) ?? commitment : null
  const isLinked = !!current && isIncomeKind(current.kind) && !!current.pairId
  const usesInstallments = kind === 'installments' || hasInstallments
  const usesTotal = kind === 'installments' || isDebtKind(kind)
  const estimated = !amount && totalAmount && usesInstallments && totalInstallments > 0 ? round(totalAmount / totalInstallments) : null
  const income = isIncomeKind(kind)
  const dueDay = new Date(dueDate).getDate()
  // Cuotas ya pagadas: los meses anteriores a la fecha límite (ej. 30 dic con 3 pagadas → 30 sep, 30 oct, 30 nov).
  const paidDates = commitment || !usesInstallments || paidBefore <= 0 ? []
    : Array.from({ length: paidBefore }, (_, i) => dateInMonth(addMonths(dueDate, i - paidBefore), dueDay))
  const fullInstallment = amount || estimated || 0
  const canSave = (!usesInstallments || totalInstallments >= 1) && (!reimburse || income || (!!reimbursedBy.trim() && (!partialShare || (!!share && share > 0 && share <= fullInstallment)))) &&
    interest >= 0 && interest <= fullInstallment && name.trim().length > 0 && ((amount ?? 0) > 0 || (totalAmount ?? 0) > 0)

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
        amount: amount ?? estimated ?? 0,
        totalInstallments: usesInstallments ? totalInstallments : 0,
        totalAmount: usesTotal ? (totalAmount ?? 0) : 0,
        startDate: current ? dueDate : (paidDates[0] ?? dueDate),
        dueDay,
        accountId,
        categoryId,
        notes,
        isActive,
        creditAccountId: kind === 'installments' ? creditAccountId : null,
        reimbursedBy: reimburse && !income ? reimbursedBy.trim() : '',
        reimbursementAmount: reimburse && partialShare && !income ? (share ?? 0) : null,
        installmentInterest: kind === 'installments' ? interest : 0,
      }
      c = syncReimbursement(ledger, c, ops)
      ops.set.push({ col: 'commitments', item: c })

      if (!commitment) {
        const suggested = c.amount > 0 ? c.amount : estimated ?? 0
        if (usesInstallments && paidBefore > 0 && suggested > 0) {
          for (const when of paidDates) {
            ops.set.push({ col: 'movements', item: historyMovement(c, suggested, when) })
          }
        } else if (isDebtKind(kind) && (paidBeforeAmount ?? 0) > 0) {
          ops.set.push({ col: 'movements', item: historyMovement(c, paidBeforeAmount!, addMonths(dueDate, -1)) })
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
    const ops = deleteCommitmentOps(ledger, current)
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
              {hasInstallments && <div className="field-row"><span>Número de cuotas</span><NumberField value={totalInstallments} min={1} max={360} onChange={setTotalInstallments} /></div>}
            </>
          )}
          {kind === 'installments' && (
            <>
              <label className="field"><span>Valor total de la compra</span><MoneyInput value={totalAmount} onChange={setTotalAmount} /></label>
              <div className="field-row"><span>Número de cuotas</span><NumberField value={totalInstallments} min={1} max={360} onChange={setTotalInstallments} /></div>
              <InstallmentFields total={amount} interest={interest} estimatedPrincipal={totalAmount && totalInstallments > 0 ? round(totalAmount / totalInstallments) : null}
                onTotal={setAmount} onInterest={setInterest} />
            </>
          )}
          {isDebtKind(kind) && (
            <>
              <label className="field"><span>Monto total</span><MoneyInput value={totalAmount} onChange={setTotalAmount} /></label>
              <ToggleRow label="Se paga en cuotas" on={hasInstallments} onChange={setHasInstallments} />
              {hasInstallments && <div className="field-row"><span>Número de cuotas</span><NumberField value={totalInstallments} min={1} max={360} onChange={setTotalInstallments} /></div>}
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
            <span>Fecha del primer pago</span>
            <input className="control" type="date" value={toInputDate(dueDate)}
              onChange={(e) => e.target.value && setDueDate(pickDate(e.target.value, dueDate, {}))} />
          </label>
          <p className="form-note">
            Se paga el día {dueDay} de cada mes{dueDay > 28 ? ' (en meses más cortos, el último día)' : ''}. Cada pago cuenta para la fecha límite más cercana: si pagas unos días antes o después, ese mes queda al día.
          </p>
        </div>

        {!commitment && usesInstallments && (
          <div className="form-section">
            <h3>¿Ya habías pagado algo?</h3>
            <div className="field-row"><span>Cuotas ya pagadas</span><NumberField value={paidBefore} min={0} max={totalInstallments} onChange={setPaidBefore} /></div>
            {paidDates.length > 0 && (
              <div className="callout info">
                <span>Pagadas: <strong>{paidDates.map(shortDate).join(', ')}</strong>. Próximo pago: <strong>{shortDate(dueDate)}</strong>.</span>
              </div>
            )}
            <p className="form-note">Se marcan en los meses anteriores a la fecha límite. No restan de tus cuentas.</p>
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
            {reimburse && <>
              <ToggleRow label="Comparte la cuota conmigo" on={partialShare} onChange={setPartialShare} />
              {partialShare && <label className="field"><span>Parte de la otra persona por cuota</span><MoneyInput value={share} onChange={setShare} /></label>}
            </>}
            <p className="form-note">Crea un préstamo por cobrar por la parte indicada. Registra el ingreso cuando recibas el dinero.</p>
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
