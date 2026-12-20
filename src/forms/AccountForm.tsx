import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { Account, AccountType, GmfMode } from '../lib/types'
import { accountTypeLabel, gmfLabel, isCreditType } from '../lib/types'
import { emptyOps, newAccount } from '../lib/finance'
import { round } from '../lib/money'
import { knownBanks } from '../lib/parser'
import { useData } from '../data/data'
import { MoneyInput, Sheet, Spinner, useToast, canAutoFocus } from '../components/ui'

const bankNames = [...new Set(knownBanks.map((b) => b.replace(/\b\w/g, (c) => c.toUpperCase())))]

export function AccountForm({ open = true, account, onClose }: { open?: boolean; account: Account | null; onClose: () => void }) {
  const { ledger, commit } = useData()
  const toast = useToast()
  const init = account ?? newAccount()
  const currentBalance = account ? ledger.balance(account) : 0
  const [name, setName] = useState(init.name)
  const [bank, setBank] = useState(init.bank)
  const [type, setType] = useState<AccountType>(init.type)
  const [lastDigits, setLastDigits] = useState(init.lastDigits)
  const [balance, setBalance] = useState<number | null>(account && !isCreditType(account.type) ? Math.max(0, currentBalance) : null)
  const [negative, setNegative] = useState(!!account && !isCreditType(account.type) && currentBalance < 0)
  const [debt, setDebt] = useState<number | null>(account && isCreditType(account.type) ? Math.max(0, -currentBalance) : null)
  const [limit, setLimit] = useState<number | null>(init.creditLimit || null)
  const [billingDay, setBillingDay] = useState(init.billingDay || 8)
  const [statementAmount, setStatementAmount] = useState<number | null>(init.statementAmount ?? null)
  const [paymentDay, setPaymentDay] = useState(init.paymentDay || 25)
  const [gmfMode, setGmfMode] = useState<GmfMode>(init.gmfMode)
  const [gmfLimit, setGmfLimit] = useState<number | null>(init.gmfExemptLimit || null)
  const [saving, setSaving] = useState(false)
  const credit = isCreditType(type)

  async function save() {
    setSaving(true)
    try {
      const desired = credit ? -(debt ?? 0) : (negative ? -1 : 1) * (balance ?? 0)
      const movementsEffect = account ? currentBalance - account.initialBalance : 0
      const a: Account = {
        ...init,
        name: name.trim(),
        bank: bank.trim(),
        type,
        lastDigits: lastDigits.replace(/\D/g, '').slice(-4),
        creditLimit: credit ? (limit ?? 0) : 0,
        statementAmount: credit ? (statementAmount ?? 0) : 0,
        billingDay: credit ? billingDay : 0,
        paymentDay: credit ? paymentDay : 0,
        gmfMode: credit || type === 'cash' ? 'never' : gmfMode,
        gmfExemptLimit: gmfMode === 'exemptUpTo' ? (gmfLimit ?? 0) : 0,
        initialBalance: round(desired - movementsEffect, 2),
      }
      const ops = emptyOps()
      ops.set.push({ col: 'accounts', item: a })
      await commit(ops)
      toast(account ? 'Cuenta actualizada' : 'Cuenta creada')
      onClose()
    } catch {
      toast('No se pudo guardar. Revisa tu conexión.', true)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!account) return
    const linked = ledger.movements.filter((m) => m.accountId === account.id || m.destinationAccountId === account.id)
    const msg = linked.length
      ? `¿Eliminar "${account.name}"? Sus ${linked.length} movimientos quedarán sin cuenta.`
      : `¿Eliminar "${account.name}"?`
    if (!confirm(msg)) return
    setSaving(true)
    const ops = emptyOps()
    for (const m of linked) {
      ops.set.push({ col: 'movements', item: {
        ...m,
        accountId: m.accountId === account.id ? null : m.accountId,
        destinationAccountId: m.destinationAccountId === account.id ? null : m.destinationAccountId,
      } })
    }
    for (const c of ledger.commitments) {
      if (c.accountId === account.id || c.creditAccountId === account.id) {
        ops.set.push({ col: 'commitments', item: {
          ...c,
          accountId: c.accountId === account.id ? null : c.accountId,
          creditAccountId: c.creditAccountId === account.id ? null : c.creditAccountId,
        } })
      }
    }
    ops.del.push({ col: 'accounts', id: account.id })
    await commit(ops)
    toast('Cuenta eliminada')
    onClose()
  }

  return (
    <Sheet open={open} title={account ? account.name : 'Nueva cuenta'} onClose={onClose} footer={
      <>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={!name.trim() || saving} onClick={save}>{saving ? <Spinner /> : 'Guardar'}</button>
      </>
    }>
      <div className="form">
        <div className="form-section">
          <input className="control" placeholder="Nombre (ej. Nómina, Nequi, Visa)" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!account && canAutoFocus()} />
          <input className="control" list="banks" placeholder="Banco o entidad" value={bank} onChange={(e) => setBank(e.target.value)} />
          <datalist id="banks">{bankNames.map((b) => <option key={b} value={b} />)}</datalist>
          <label className="field">
            <span>Tipo</span>
            <select className="control" value={type} onChange={(e) => setType(e.target.value as AccountType)}>
              {(Object.keys(accountTypeLabel) as AccountType[]).map((t) => <option key={t} value={t}>{accountTypeLabel[t]}</option>)}
            </select>
          </label>
          {type !== 'cash' && (
            <input className="control num" inputMode="numeric" placeholder="Últimos 4 dígitos (para leer mensajes)" value={lastDigits} onChange={(e) => setLastDigits(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          )}
        </div>

        {credit ? (
          <div className="form-section">
            <h3>Cupo y deuda</h3>
            <div className="field-row"><span>Día de corte</span><input className="control" type="number" min={1} max={31} value={billingDay} onChange={(e) => setBillingDay(Math.min(31, Math.max(1, Number(e.target.value) || 1)))} /></div>
            <div className="field-row"><span>Día de pago</span><input className="control" type="number" min={1} max={31} value={paymentDay} onChange={(e) => setPaymentDay(Math.min(31, Math.max(1, Number(e.target.value) || 1)))} /></div>
            <label className="field"><span>Último total del extracto a pagar</span><MoneyInput value={statementAmount} onChange={setStatementAmount} /></label>
            <p className="form-note">Referencia del extracto. No genera un pago ni cambia el saldo de la tarjeta.</p>
            <label className="field"><span>Cupo total</span><MoneyInput value={limit} onChange={setLimit} /></label>
            <label className="field"><span>Deuda actual</span><MoneyInput value={debt} onChange={setDebt} /></label>
            <p className="form-note">Lo que debes hoy según el extracto o la app del banco. Las compras suben la deuda y los pagos la bajan.</p>
          </div>
        ) : (
          <div className="form-section">
            <h3>{account ? 'Saldo actual' : 'Saldo inicial'}</h3>
            <MoneyInput value={balance} onChange={setBalance} />
            {account && (
              <label className="field-row"><span>Saldo negativo (sobregiro)</span><input type="checkbox" checked={negative} onChange={(e) => setNegative(e.target.checked)} /></label>
            )}
            <p className="form-note">{account ? 'Si cambias el saldo, se ajusta el punto de partida; tus movimientos no cambian.' : 'Lo que tienes hoy en esta cuenta.'}</p>
          </div>
        )}

        {!credit && type !== 'cash' && (
          <div className="form-section">
            <h3>4x1000</h3>
            <select className="control" value={gmfMode} onChange={(e) => setGmfMode(e.target.value as GmfMode)}>
              {(Object.keys(gmfLabel) as GmfMode[]).map((g) => <option key={g} value={g}>{gmfLabel[g]}</option>)}
            </select>
            {gmfMode === 'exemptUpTo' && (
              <label className="field"><span>Exenta hasta (al mes)</span><MoneyInput value={gmfLimit} onChange={setGmfLimit} /></label>
            )}
            <p className="form-note">Se calcula solo en gastos, pagos y transferencias que salen de esta cuenta.</p>
          </div>
        )}

        {account && <button className="btn danger" onClick={remove} disabled={saving}><Trash2 /> Eliminar cuenta</button>}
      </div>
    </Sheet>
  )
}
