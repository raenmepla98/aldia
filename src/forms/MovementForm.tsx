import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, CheckCircle2, CreditCard, Plus, Trash2, XOctagon } from 'lucide-react'
import type { CardCharge, Commitment, Movement, MovementKind } from '../lib/types'
import { isIncomeKind, movementKindLabel, sourceLabel } from '../lib/types'
import {
  cardPaymentDifference, computeGmf, emptyOps, gmfApplies, newCommitment, newMovement, reimbursementMovement, syncReimbursement,
} from '../lib/finance'
import { compact, firstCardPayment, money, round, startOfMonth, toInputDate, pickDate } from '../lib/money'
import { useData } from '../data/data'
import { Dropdown, MoneyInput, Segmented, Sheet, Spinner, ToggleRow, useToast } from '../components/ui'
import { CommitmentForm } from './CommitmentForm'
import { InstallmentFields } from '../components/InstallmentFields'
import { NumberField } from '../components/NumberField'

export interface MovementFormProps {
  open?: boolean
  movement?: Movement
  commitment?: Commitment
  /** Datos iniciales para un movimiento nuevo (mensaje del banco, factura). */
  preset?: Partial<Movement>
  onClose: () => void
}

interface Draft { key: string; commitmentId: string; amount: number | null; reimbursed: boolean; partial?: boolean }

type AccountChoice = 'none' | 'other' | string

let draftKey = 0
const newKey = () => `d${draftKey++}`

export function MovementForm({ open = true, movement, commitment, preset, onClose }: MovementFormProps) {
  const { ledger, commit } = useData()
  const toast = useToast()
  const base = movement ?? (preset ? { ...newMovement(preset.kind ?? 'expense', preset.amount ?? 0), ...preset } : undefined)
  const isHistory = movement?.source === 'history'

  const [kind, setKind] = useState<MovementKind>(
    base?.kind ?? (commitment ? (isIncomeKind(commitment.kind) ? 'income' : 'payment') : 'expense'))
  const [amount, setAmount] = useState<number | null>(base?.amount || null)
  const [date, setDate] = useState(base?.date ?? Date.now())
  const [accountChoice, setAccountChoice] = useState<AccountChoice>(
    base ? (base.accountId ?? (base.paidBy ? 'other' : 'none')) : (commitment?.accountId ?? 'none'))
  const [paidBy, setPaidBy] = useState(base?.kind === 'income' ? '' : (base?.paidBy ?? ''))
  const [oweIt, setOweIt] = useState(false)
  const [destination, setDestination] = useState<string | null>(base?.kind === 'transfer' ? base.destinationAccountId : null)
  const [categoryId, setCategoryId] = useState<string | null>(base?.categoryId ?? null)
  const [note, setNote] = useState(base?.note ?? '')
  const [drafts, setDrafts] = useState<Draft[]>(() => {
    if (base) return base.allocations.filter((a) => !(
      base.kind === 'payment' && base.destinationAccountId && ledger.commitment(a.commitmentId) &&
      ledger.isStatementCharge(ledger.commitment(a.commitmentId)!)))
      .map((a) => ({ key: newKey(), commitmentId: a.commitmentId, amount: a.amount, reimbursed: false, partial: a.partial }))
    if (commitment) {
      const s = ledger.amountDue(commitment, date) || ledger.suggestedAmount(commitment)
      return [{ key: newKey(), commitmentId: commitment.id, amount: s > 0 ? s : null, reimbursed: false }]
    }
    return []
  })
  const [applyGmf, setApplyGmf] = useState(base ? base.gmf > 0 || ledger.account(base.accountId)?.gmfMode !== 'always' : true)
  // Compra con tarjeta o crédito → compromiso
  const [financeIt, setFinanceIt] = useState(true)
  const [financeInstallments, setFinanceInstallments] = useState(1)
  const [financeValue, setFinanceValue] = useState<number | null>(null)
  const [financeInterest, setFinanceInterest] = useState(0)
  const [financePartial, setFinancePartial] = useState(false)
  const [financeShare, setFinanceShare] = useState<number | null>(null)
  const [selectedFirstPayment, setFirstPayment] = useState<number | null>(null)
  const [financeReimburse, setFinanceReimburse] = useState(false)
  const [financeReimbursedBy, setFinanceReimbursedBy] = useState('')
  // Pago de tarjeta (extracto)
  const initialCard = base?.kind === 'payment' ? base.destinationAccountId : null
  const [paidCard, setPaidCard] = useState<string | null>(initialCard)
  const [cardPaidValue, setCardPaidValue] = useState<number | null>(initialCard ? (base?.amount ?? null) : null)
  const [cardCharges, setCardCharges] = useState<CardCharge[]>(() => {
    if (base?.cardCharges) return base.cardCharges
    if (!initialCard || !base) return []
    return base.allocations.flatMap((a) => {
      const c = ledger.commitment(a.commitmentId)
      return c && ledger.isStatementCharge(c) ? [{ name: c.name, amount: a.amount, commitmentId: c.id }] : []
    })
  })
  const [subForm, setSubForm] = useState<null | 'convert' | 'cardPurchase'>(null)
  const [saving, setSaving] = useState(false)

  // MARK: Derivados

  const account = accountChoice !== 'none' && accountChoice !== 'other' ? ledger.account(accountChoice) : undefined
  const firstPayment = selectedFirstPayment ?? firstCardPayment(date, account?.billingDay || 8, account?.paymentDay || 25)
  const usesAllocations = kind === 'payment' || kind === 'income'
  const allocationTotal = drafts.reduce((s, d) => s + (d.amount ?? 0), 0)
  const isCardPayment = kind === 'payment' && !!paidCard
  const total = isCardPayment && (cardPaidValue ?? 0) > 0
    ? cardPaidValue!
    : usesAllocations && drafts.length ? allocationTotal : (amount ?? 0)
  const showsCategory = !isHistory && (kind === 'expense' || (kind === 'income' && drafts.length === 0))
  const gmfValue = computeGmf(ledger, total, kind, account, date, movement?.id)
  const isCreditPurchase = kind === 'expense' && !!account && ledger.isCredit(account) && !base?.financedCommitmentId
  const chargeTotal = cardCharges.reduce((sum, charge) => sum + charge.amount, 0)
  const cardDifference = cardPaymentDifference(cardPaidValue ?? 0, allocationTotal, chargeTotal)
  const cardResolved = !isCardPayment || ((cardPaidValue ?? 0) > 0 && cardDifference === 0 &&
    cardCharges.every((charge) => charge.name.trim() && charge.amount > 0))
  // No se puede sacar de una cuenta más de lo que tiene (las tarjetas y créditos no aplican; "Sin cuenta" tampoco).
  const ownPrevious = base && !isHistory && base.accountId === account?.id && base.kind !== 'income' ? base.amount + base.gmf : 0
  const available = account && !ledger.isCredit(account) && kind !== 'income' && !isHistory ? ledger.balance(account) + ownPrevious : null
  const needed = total + (applyGmf && gmfApplies(kind, account) ? gmfValue : 0)
  // Al editar sin subir el valor ni cambiar de cuenta no se bloquea (el saldo pudo quedar así por datos anteriores).
  const grows = !base || base.accountId !== account?.id || needed > ownPrevious
  const overdrawn = available !== null && total > 0 && grows && needed > available
  const installment = (financeValue ?? (financeInstallments > 0 ? round(total / financeInstallments) : 0))
  const financeValid = !isCreditPurchase || !financeIt || (financeInstallments >= 1 &&
    financeInterest <= installment && financeInterest >= 0 &&
    (!financeReimburse || (!!financeReimbursedBy.trim() && (!financePartial || (!!financeShare && financeShare > 0 && financeShare <= installment)))))
  const matchingCard = !isCardPayment || drafts.every((d) => {
    const c = ledger.commitment(d.commitmentId)
    const card = c && ledger.card(c)
    return !card || card.id === paidCard
  })
  const needsPartial = !movement && drafts.some((d) => {
    const c = ledger.commitment(d.commitmentId)
    return c && !d.partial && (d.amount ?? 0) > 0 && (d.amount ?? 0) < (ledger.amountDue(c, date) || ledger.suggestedAmount(c))
  })
  const canSave = !needsPartial && matchingCard && financeValid && total > 0 && drafts.every((d) => (d.amount ?? 0) > 0) && cardResolved && !overdrawn &&
    !(accountChoice === 'other' && kind !== 'income' && !paidBy.trim())

  const categories = ledger.categories.filter((c) => c.kind === (kind === 'income' ? 'income' : 'expense'))

  const selectable = useMemo(() => ledger.commitments.filter((c) =>
    ledger.isOpen(c) && !ledger.isStatementCharge(c) && isIncomeKind(c.kind) === (kind === 'income') && !drafts.some((d) => d.commitmentId === c.id)),
  [ledger, kind, drafts])

  const entityGroups = useMemo(() => {
    const groups = new Map<string, Commitment[]>()
    for (const c of selectable) if (c.person) groups.set(c.person, [...(groups.get(c.person) ?? []), c])
    return [...groups.entries()].filter(([, v]) => v.length > 1).sort(([a], [b]) => a.localeCompare(b))
  }, [selectable])

  const cardItems = (cardId: string) => ledger.commitments
    .filter((c) => ledger.isOpen(c) && !ledger.isStatementCharge(c) && !isIncomeKind(c.kind) && ledger.card(c)?.id === cardId &&
      startOfMonth(c.startDate) <= startOfMonth(date) && !ledger.isPaid(c, date) && !drafts.some((d) => d.commitmentId === c.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))

  // MARK: Acciones

  const changeKind = (k: MovementKind) => {
    setKind(k)
    if (categoryId && ledger.category(categoryId)?.kind !== (k === 'income' ? 'income' : 'expense')) setCategoryId(null)
    if (k === 'income' && accountChoice === 'other') setPaidBy('')
    setDrafts((ds) => (k === 'payment' || k === 'income')
      ? ds.filter((d) => isIncomeKind(ledger.commitment(d.commitmentId)?.kind ?? 'fixed') === (k === 'income'))
      : [])
    if (k !== 'payment') { setPaidCard(null); setCardPaidValue(null); setCardCharges([]) }
  }

  const addDraft = (c: Commitment) => {
    const typed = drafts.length === 0 && (amount ?? 0) > 0 ? amount : null
    const s = ledger.amountDue(c, date) || ledger.suggestedAmount(c)
    setDrafts((ds) => [...ds, { key: newKey(), commitmentId: c.id, amount: typed ?? (s > 0 ? s : null), reimbursed: false }])
    if (accountChoice === 'none' && c.accountId) setAccountChoice(c.accountId)
  }

  // Un gasto que parece ser el pago de un compromiso (mismo valor o el nombre en la descripción).
  const looksLike = useMemo(() => {
    if (kind !== 'expense' || isHistory || base?.financedCommitmentId || !(amount ?? 0)) return []
    const text = compact(note)
    const month = startOfMonth(date)
    return ledger.commitments
      .filter((c) => ledger.isOpen(c) && !isIncomeKind(c.kind) &&
        (ledger.suggestedAmount(c) === amount || (text.length >= 3 && compact(c.name).length >= 3 && (text.includes(compact(c.name)) || compact(c.name).includes(text)))))
      .sort((a, b) => Number(ledger.isPaid(a, month)) - Number(ledger.isPaid(b, month)))
      .slice(0, 3)
  }, [kind, isHistory, base, amount, note, date, ledger])

  const markAsPayment = (c: Commitment) => {
    setKind('payment')
    if (categoryId && ledger.category(categoryId)?.kind !== 'expense') setCategoryId(null)
    setDrafts([{ key: newKey(), commitmentId: c.id, amount: amount ?? ledger.suggestedAmount(c), reimbursed: false }])
  }

  const chooseCard = (cardId: string) => {
    if (cardPaidValue === null && drafts.length === 0 && (amount ?? 0) > 0) setCardPaidValue(amount)
    setPaidCard(cardId)
    setCardCharges([])
    const items = cardItems(cardId)
    setDrafts(items.map((c) => {
      const s = ledger.amountDue(c, date) || ledger.suggestedAmount(c)
      return { key: newKey(), commitmentId: c.id, amount: s > 0 ? s : null, reimbursed: false }
    }))
    if (accountChoice === cardId) setAccountChoice('none')
  }

  const updateDraft = (key: string, patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)))

  async function save() {
    setSaving(true)
    try {
      const ops = emptyOps()
      const payer = paidBy.trim()
      const resolvedCharges = isCardPayment ? cardCharges.map((charge) => {
        const key = compact(charge.name)
        const legacy = ledger.commitments.find((c) => ledger.isStatementCharge(c) && ledger.isOpen(c) &&
          ledger.card(c)?.id === paidCard && (compact(c.name) === key ||
            (key === 'seguro' && compact(c.name).startsWith('seguro')) ||
            (key === 'comisionporavance' && compact(c.name).startsWith('comisionavance'))))
        return legacy ? { ...charge, commitmentId: legacy.id } : charge
      }) : []
      const m: Movement = {
        ...(base ?? newMovement(kind, total)),
        kind,
        amount: round(total, 2),
        date,
        note: note.trim(),
        accountId: isHistory ? null : (account?.id ?? null),
        paidBy: isHistory || accountChoice !== 'other' ? '' : (kind === 'income' ? 'Cruce de cuentas' : payer),
        destinationAccountId: kind === 'transfer' ? destination : isCardPayment ? paidCard : null,
        categoryId: showsCategory ? categoryId : null,
        gmf: isHistory || !applyGmf ? 0 : gmfValue,
        needsReview: false,
        allocations: usesAllocations ? [
          ...drafts.map((d) => ({ commitmentId: d.commitmentId, amount: d.amount ?? 0, ...(d.partial ? { partial: true } : {}) })),
          ...(isCardPayment ? resolvedCharges.flatMap((charge) => charge.commitmentId ? [{ commitmentId: charge.commitmentId, amount: charge.amount }] : []) : []),
        ] : [],
        cardCharges: resolvedCharges,
      }

      if (kind === 'payment' && !movement) {
        for (const d of drafts.filter((x) => x.reimbursed)) {
          const c = ledger.commitment(d.commitmentId)
          const r = c && reimbursementMovement(ledger, c, d.amount ?? 0, date, account && !ledger.isCredit(account) ? account.id : null)
          if (r) ops.set.push({ col: 'movements', item: r })
        }
      }

      if (isCreditPurchase && financeIt) {
        let c = newCommitment({
          name: m.note || m.merchant || 'Compra',
          kind: 'installments',
          amount: financeValue ?? (financeInterest > 0 ? installment + financeInterest : 0),
          installmentInterest: financeInterest,
          person: account ? (account.bank || account.name) : '',
          totalAmount: m.amount,
          totalInstallments: financeInstallments,
          startDate: firstPayment,
          dueDay: new Date(firstPayment).getDate(),
          creditAccountId: account?.id ?? null,
          categoryId,
          notes: m.rawText,
          reimbursedBy: financeReimburse ? financeReimbursedBy.trim() : '',
          reimbursementAmount: financeReimburse && financePartial ? (financeShare ?? 0) : null,
        })
        if (c.reimbursedBy) c = syncReimbursement(ledger, c, ops)
        ops.set.push({ col: 'commitments', item: c })
        m.financedCommitmentId = c.id
      }

      if (oweIt && !movement && accountChoice === 'other') {
        const names = drafts.map((d) => ledger.commitment(d.commitmentId)?.name).filter(Boolean).join(', ')
        ops.set.push({
          col: 'commitments',
          item: newCommitment({
            name: names ? `Pago de ${names}` : (m.note || 'Pago'), kind: 'iOwe', person: payer, totalAmount: m.amount, startDate: date,
          }),
        })
      }

      ops.set.push({ col: 'movements', item: m })
      await commit(ops)
      toast(movement ? 'Movimiento actualizado' : `${movementKindLabel[kind]} registrado`)
      onClose()
    } catch {
      toast('No se pudo guardar. Revisa tu conexión.', true)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!movement || !confirm('¿Eliminar este movimiento?')) return
    setSaving(true)
    await commit({ set: [], del: [{ col: 'movements', id: movement.id }] })
    toast('Movimiento eliminado')
    onClose()
  }

  // MARK: Vista

  const card = paidCard ? ledger.account(paidCard) : undefined
  const title = movement ? (isHistory ? 'Pago anterior' : 'Movimiento') : commitment ? (kind === 'income' ? 'Registrar cobro' : 'Registrar pago') : 'Nuevo movimiento'

  return (
    <Sheet open={open} title={title} onClose={onClose} footer={
      <>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={!canSave || saving} onClick={save}>
          {saving ? <Spinner /> : 'Guardar'}
        </button>
      </>
    }>
      <div className="form">
        <div className="form-section">
          {!isHistory && (
            <Segmented layoutId={`kind-${movement?.id ?? 'new'}`} value={kind} onChange={changeKind}
              options={(['expense', 'income', 'payment', 'transfer'] as const).map((k) => ({ value: k, label: k === 'transfer' ? 'Transf.' : movementKindLabel[k] }))} />
          )}
          {usesAllocations && drafts.length > 0 ? (
            <div className="field-row">
              <span>Total</span>
              <strong className="num" style={{ fontSize: '1.5rem' }}>{money(total)}</strong>
            </div>
          ) : (
            <MoneyInput big value={amount} onChange={setAmount} autoFocus={!base && !commitment} />
          )}
          <input className="control" placeholder="Describe el movimiento que realizaste" value={note} onChange={(e) => setNote(e.target.value)} />
          <label className="field">
            <span>Fecha</span>
            <input className="control" type="date" max={toInputDate(Date.now())} value={toInputDate(date)}
              onChange={(e) => e.target.value && setDate(pickDate(e.target.value, date, { max: Date.now() }))} />
          </label>
        </div>

        {looksLike.length > 0 && (
          <div className="callout info" style={{ display: 'grid', gap: '.5rem' }}>
            <span>¿Es el pago de un compromiso? Márcalo para que cuente como pagado y se descuente de lo que falta pagar.</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.4rem' }}>
              {looksLike.map((c) => (
                <button key={c.id} type="button" className="btn sm" onClick={() => markAsPayment(c)}>
                  <CheckCircle2 /> Pago de {c.name}{c.person ? ` · ${c.person}` : ''}
                </button>
              ))}
            </div>
          </div>
        )}

        {usesAllocations && (
          <div className="form-section">
            <h3>{kind === 'income' ? '¿Es pago de alguien que te debe?' : '¿Qué pagaste?'}</h3>
            <AnimatePresence initial={false}>
              {drafts.map((d) => {
                const c = ledger.commitment(d.commitmentId)
                if (!c) return null
                return (
                  <motion.div key={d.key} className="alloc" layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                    <div className="alloc-head">
                      <div>
                        <strong>{c.name}</strong>
                        {c.reimbursedBy && <><br /><small>Lo paga {c.reimbursedBy}</small></>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {c.totalInstallments > 0 && (
                          <small>Cuota {Math.min(ledger.paidInstallments(c) + (movement ? 0 : 1), c.totalInstallments)} de {c.totalInstallments}</small>
                        )}
                        <button className="icon-btn" aria-label="Quitar" onClick={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))}><Trash2 /></button>
                      </div>
                    </div>
                    <MoneyInput value={d.amount} onChange={(v) => updateDraft(d.key, { amount: v })} />
                    <ToggleRow label="Es un abono parcial" hint="Se acumula con los abonos del mismo mes." on={!!d.partial} onChange={(v) => updateDraft(d.key, { partial: v })} />
                    {needsPartial && !d.partial && (d.amount ?? 0) < (ledger.amountDue(c, date) || ledger.suggestedAmount(c)) && <p className="form-note">El importe es menor que la cuota estimada. Marca abono parcial o corrige el valor de la cuota.</p>}
                    {kind === 'payment' && !movement && c.reimbursedBy && c.pairId && (
                      <ToggleRow label={`${c.reimbursedBy} ya me lo pagó`} on={d.reimbursed} onChange={(v) => updateDraft(d.key, { reimbursed: v })} />
                    )}
                  </motion.div>
                )
              })}
            </AnimatePresence>
            <Dropdown disabled={selectable.length === 0 && (kind !== 'payment' || ledger.creditCards.length === 0)}
              label={<><Plus /> {kind === 'income' ? 'Agregar deuda que me pagan' : 'Agregar compromiso'}</>}>
              {(close) => (
                <>
                  {kind === 'payment' && ledger.creditCards.filter((a) => a.id !== paidCard).length > 0 && (
                    <>
                      <div className="menu-label">Pago de tarjeta</div>
                      {ledger.creditCards.filter((a) => a.id !== paidCard).map((a) => {
                        const n = cardItems(a.id).length
                        return (
                          <button key={a.id} onClick={() => { chooseCard(a.id); close() }}>
                            <CreditCard /> Pago de {ledger.displayName(a)} ({n} cuota{n === 1 ? '' : 's'})
                          </button>
                        )
                      })}
                      <hr />
                    </>
                  )}
                  {entityGroups.map(([name, items]) => (
                    <button key={name} onClick={() => { items.forEach(addDraft); close() }}>Todo lo de {name} ({items.length})</button>
                  ))}
                  {entityGroups.length > 0 && <hr />}
                  {selectable.map((c) => (
                    <button key={c.id} onClick={() => { addDraft(c); close() }}>{c.person ? `${c.name} · ${c.person}` : c.name}</button>
                  ))}
                </>
              )}
            </Dropdown>
            <p className="form-note">
              {kind === 'payment'
                ? 'Un solo pago puede cubrir varias cuotas, por ejemplo un pago a Addi que cubre traje, moto y regalo. Ajusta el valor de cada una según el extracto.'
                : 'Si es plata de alguien que te debe, agrégalo aquí: suma a la cuenta donde llegó y se descuenta de lo que te debe.'}
            </p>
          </div>
        )}

        {!matchingCard && <div className="callout warn">Hay cuotas de otra tarjeta en este pago. Registra cada tarjeta por separado.</div>}
        {isCardPayment && card && (
          <div className="form-section">
            <h3>Pago de {ledger.displayName(card)}</h3>
            <label className="field"><span>Valor que pagaste</span><MoneyInput value={cardPaidValue} onChange={setCardPaidValue} /></label>
            <div className="field-row"><span>Cuotas seleccionadas</span><strong className="num">{money(allocationTotal)}</strong></div>
            {cardCharges.map((charge, index) => (
              <div className="alloc" key={index}>
                <label className="field"><span>Concepto del cargo</span>
                  <input className="control" value={charge.name} placeholder="Seguro, comisión, intereses…"
                    onChange={(e) => setCardCharges((cs) => cs.map((c, i) => i === index ? { name: e.target.value, amount: c.amount } : c))} />
                </label>
                <label className="field"><span>Valor de este cargo</span>
                  <MoneyInput value={charge.amount || null} onChange={(v) => setCardCharges((cs) => cs.map((c, i) => i === index ? { ...c, amount: v ?? 0 } : c))} />
                </label>
                <button className="btn" onClick={() => setCardCharges((cs) => cs.filter((_, i) => i !== index))}><Trash2 /> Quitar cargo</button>
              </div>
            ))}
            <button className="btn" onClick={() => setCardCharges((cs) => [...cs, { name: '', amount: 0 }])}><Plus /> Agregar cargo de este pago</button>
            <div className="field-row"><span>Total desglosado</span><strong className="num">{money(allocationTotal + chargeTotal)}</strong></div>
            {(cardPaidValue ?? 0) > 0 && cardDifference !== 0 && (
              <div className="callout warn"><AlertTriangle /> {cardDifference > 0
                ? `Faltan ${money(cardDifference)} por desglosar.`
                : `El desglose supera el pago en ${money(-cardDifference)}.`}</div>
            )}
            <button className="btn danger sm" onClick={() => { setPaidCard(null); setCardPaidValue(null); setCardCharges([]) }}><XOctagon /> Quitar pago de tarjeta</button>
            <p className="form-note">Escribe el total realmente pagado y agrega los cargos de este extracto con sus valores. Se guardan solo en este pago.</p>
          </div>
        )}

        {isHistory ? (
          <div className="callout info">No suma ni resta en tus cuentas, pero sí cuenta en los totales del mes de su fecha. Si lo pagaste desde una cuenta, bórralo y usa "Registrar pago".</div>
        ) : (
          <div className="form-section">
            <h3>Cuenta</h3>
            <label className="field">
              <span>{kind === 'income' ? 'Llega a' : 'Sale de'}</span>
              <select className="control" value={accountChoice} onChange={(e) => setAccountChoice(e.target.value)}>
                <option value="none">Sin cuenta</option>
                {ledger.accounts.map((a) => <option key={a.id} value={a.id}>{ledger.displayName(a)}</option>)}
                <option value="other">{kind === 'income' ? 'No llegó a mis cuentas (cruce)' : 'Otra persona / cuenta'}</option>
              </select>
            </label>
            {accountChoice === 'other' && kind !== 'income' && (
              <>
                <input className="control" placeholder="¿Quién pagó o de qué cuenta? (ej. Tatiana)" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} />
                {!movement && <ToggleRow label="Ahora le debo este dinero" on={oweIt} onChange={setOweIt} />}
              </>
            )}
            {kind === 'transfer' && (
              <label className="field">
                <span>Hacia</span>
                <select className="control" value={destination ?? ''} onChange={(e) => setDestination(e.target.value || null)}>
                  <option value="">Otra persona / externa</option>
                  {ledger.accounts.filter((a) => a.id !== account?.id).map((a) => <option key={a.id} value={a.id}>{ledger.displayName(a)}</option>)}
                </select>
              </label>
            )}
            {overdrawn && (
              <div className="callout error" role="alert">
                <AlertTriangle /> {ledger.displayName(account!)} solo tiene {money(available!)}. Elige otra cuenta o "Sin cuenta" (por ejemplo, si fue un cruce y no salió de tus cuentas).
              </div>
            )}
            {gmfApplies(kind, account) && (
              <ToggleRow label="Cobrar 4x1000" hint={gmfValue > 0 ? money(gmfValue) : 'Dentro del tope exento'} on={applyGmf} onChange={setApplyGmf} />
            )}
            {accountChoice === 'other' && (
              <p className="form-note">
                {kind === 'income'
                  ? 'Para cruces de cuentas: te lo pagó (por ejemplo pagando algo tuyo) pero la plata no entró a tus cuentas. Se descuenta de lo que te debe sin cambiar tus saldos.'
                  : oweIt ? 'No afecta tus saldos. Se crea una deuda en "Lo que debo".' : 'No afecta el saldo de tus cuentas.'}
              </p>
            )}
          </div>
        )}

        {isCreditPurchase ? (
          <div className="form-section">
            <h3>Compra con {ledger.displayName(account)}</h3>
            <ToggleRow label="Crear compromiso de pago" on={financeIt} onChange={setFinanceIt} />
            {financeIt && (
              <>
                <div className="field-row"><span>Cuotas</span><NumberField value={financeInstallments} min={1} max={72} onChange={setFinanceInstallments} /></div>
                <InstallmentFields total={financeValue} interest={financeInterest} estimatedPrincipal={financeInstallments > 0 ? round(total / financeInstallments) : null}
                  onTotal={setFinanceValue} onInterest={setFinanceInterest} />
                <label className="field">
                  <span>Fecha del primer pago</span>
                  <input className="control" type="date" value={toInputDate(firstPayment)}
                    onChange={(e) => e.target.value && setFirstPayment(pickDate(e.target.value, firstPayment, {}))} />
                </label>
                <ToggleRow label="Me la paga otra persona" on={financeReimburse} onChange={setFinanceReimburse} />
                {financeReimburse && <p className="form-note">Se creará un préstamo por cobrar. El dinero se registra en tu cuenta cuando lo recibas y no cuenta como utilidad.</p>}
                {financeReimburse && <input className="control" placeholder="¿Quién? (ej. Mamá)" value={financeReimbursedBy} onChange={(e) => setFinanceReimbursedBy(e.target.value)} />}
                {financeReimburse && <>
                  <ToggleRow label="Comparte la cuota conmigo" on={financePartial} onChange={setFinancePartial} />
                  {financePartial && <label className="field"><span>Parte de la otra persona por cuota</span><MoneyInput value={financeShare} onChange={setFinanceShare} /></label>}
                </>}
                <p className="form-note">
                  Se crea en Compras a cuotas y usa cupo de la tarjeta. En los gastos del mes cuentan las cuotas que pagas, no la compra completa.
                  Si no sabes la cuota, déjala vacía (≈ {total > 0 ? money(round(total / financeInstallments)) : 'total ÷ cuotas'}).
                </p>
              </>
            )}
          </div>
        ) : base?.financedCommitmentId && ledger.commitment(base.financedCommitmentId) ? (
          <div className="form-section">
            <h3>Compra a cuotas</h3>
            <div className="field-row">
              <span>{ledger.commitment(base.financedCommitmentId)!.name}</span>
              <strong>{ledger.progressText(ledger.commitment(base.financedCommitmentId)!) ? `Cuota ${ledger.progressText(ledger.commitment(base.financedCommitmentId)!)}` : 'A cuotas'}</strong>
            </div>
            <p className="form-note">Esta compra no cuenta entera en los gastos del mes: cuentan las cuotas que pagas.</p>
          </div>
        ) : null}

        {showsCategory && (
          <div className="form-section">
            <h3>Categoría</h3>
            <select className="control" value={categoryId ?? ''} onChange={(e) => setCategoryId(e.target.value || null)}>
              <option value="">Sin categoría</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}

        {base && (base.source === 'message' || base.source === 'invoice' || base.merchant) && (
          <div className="form-section">
            <h3>Detectado automáticamente</h3>
            {base.merchant && <div className="field-row"><span>Comercio / persona</span><strong>{base.merchant}</strong></div>}
            <div className="field-row"><span>Origen</span><strong>{sourceLabel[base.source]}</strong></div>
            {base.rawText && <p className="form-note">{base.rawText}</p>}
          </div>
        )}

        {movement && kind === 'expense' && !movement.financedCommitmentId && !(account && ledger.isCredit(account)) && (
          <div className="form-section">
            <button className="btn" onClick={() => setSubForm('convert')}><CreditCard /> Convertir en compra a cuotas</button>
            <p className="form-note">Para compras a crédito (Addi, almacén…). Se crea en Compromisos y en los gastos del mes cuentan las cuotas, no la compra completa.</p>
          </div>
        )}

        {movement && <button className="btn danger" onClick={remove}><Trash2 /> Eliminar movimiento</button>}
      </div>

      {subForm === 'convert' && movement && (
        <CommitmentForm fromPurchase={movement} onClose={() => setSubForm(null)} onSaved={async (c) => {
          await commit({ set: [{ col: 'movements', item: { ...movement, financedCommitmentId: c.id, needsReview: false } }], del: [] })
          onClose()
        }} />
      )}
      {subForm === 'cardPurchase' && card && (
        <CommitmentForm preset={{ kind: 'installments', person: card.bank || card.name, creditAccountId: card.id }}
          onClose={() => setSubForm(null)}
          onSaved={(c) => {
            const s = c.amount > 0 ? c.amount : c.totalAmount > 0 && c.totalInstallments > 0 ? round(c.totalAmount / c.totalInstallments) : 0
            setDrafts((ds) => [...ds, { key: newKey(), commitmentId: c.id, amount: s || null, reimbursed: false }])
          }} />
      )}
    </Sheet>
  )
}
