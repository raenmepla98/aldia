import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, CheckCircle2, CheckCircle, Clock, CreditCard, Landmark, Banknote, MoreVertical, Pencil, Smartphone, Trash2, WalletCards } from 'lucide-react'
import type { Account, Commitment, Movement } from '../lib/types'
import { isIncomeKind } from '../lib/types'
import type { Ledger } from '../lib/finance'
import { deleteCommitmentOps } from '../lib/finance'
import { useData } from '../data/data'
import { useSheets } from './sheets'
import { money, startOfMonth } from '../lib/money'
import { Progress, listItem, useToast } from './ui'

const kindIcon = { expense: ArrowUpRight, income: ArrowDownLeft, payment: CheckCircle, transfer: ArrowLeftRight }

export function MovementRow({ m, ledger, onClick }: { m: Movement; ledger: Ledger; onClick: () => void }) {
  const Icon = kindIcon[m.kind]
  const parts: string[] = []
  if (m.paidBy) parts.push(m.kind === 'income' ? m.paidBy : `Pagó ${m.paidBy}`)
  const acc = ledger.account(m.accountId)
  if (acc) {
    parts.push(m.kind === 'transfer'
      ? `${ledger.displayName(acc)} → ${ledger.displayName(ledger.account(m.destinationAccountId)) || 'otra cuenta'}`
      : ledger.displayName(acc))
  }
  const cat = ledger.category(m.categoryId)
  if (cat) parts.push(cat.name)
  if (ledger.isFinanced(m)) parts.push('A cuotas')
  if (m.source !== 'manual') parts.push(m.source === 'message' ? 'Mensaje' : m.source === 'history' ? 'Pago anterior' : 'Factura')
  return (
    <motion.button layout {...listItem} className="row" onClick={onClick}>
      <span className={`row-icon ${m.kind}`}><Icon /></span>
      <span className="grow">
        <div className="title">{ledger.title(m)}</div>
        <div className="sub">{parts.join(' · ') || ' '}</div>
      </span>
      <span className="end">
        <div className="amount" style={{ color: m.kind === 'income' ? 'var(--green)' : m.kind === 'transfer' ? undefined : 'var(--red)' }}>
          {m.kind === 'income' ? '+' : '−'}{money(m.amount)}
        </div>
        {m.gmf > 0 && <div className="hint">4x1000 {money(m.gmf)}</div>}
        {m.needsReview && <span className="pill orange">Revisar</span>}
      </span>
    </motion.button>
  )
}

export function CommitmentRow({
  c, ledger, month = Date.now(), onClick, menu = true,
}: { c: Commitment; ledger: Ledger; month?: number; onClick?: () => void; menu?: boolean }) {
  const parts: string[] = []
  if (c.person) parts.push(c.person)
  if (c.dueDay > 0) parts.push(`Día ${c.dueDay}`)
  const p = ledger.progressText(c)
  if (p) parts.push(`${p} pagadas`)
  if (c.reimbursedBy) parts.push(`Lo paga ${c.reimbursedBy}`)
  const est = ledger.estimatedInstallment(c)
  const main = c.amount > 0 ? money(c.amount) : est ? `≈ ${money(est)}` : money(c.totalAmount)
  const remaining = ledger.remainingAmount(c)
  const progress = ledger.progress(c)
  return (
    <motion.div layout {...listItem} className="row" style={{ cursor: onClick ? 'pointer' : undefined }} onClick={onClick}>
      <span className="grow">
        <div className="title">{c.name}</div>
        {parts.length > 0 && <div className="sub">{parts.join(' · ')}</div>}
        {progress !== null && <Progress value={progress} done={ledger.isFinished(c)} />}
      </span>
      <span className="end" style={{ display: 'grid', justifyItems: 'end', gap: 4 }}>
        <div className="amount">{main}</div>
        {remaining !== null && remaining > 0 && <div className="hint">Faltan {money(remaining)}</div>}
        <CommitmentStatus c={c} ledger={ledger} month={month} />
      </span>
      {menu && <CommitmentMenu c={c} ledger={ledger} />}
    </motion.div>
  )
}

/** Estado del mes: solo informa, no es un botón. */
export function CommitmentStatus({ c, ledger, month }: { c: Commitment; ledger: Ledger; month: number }) {
  const income = isIncomeKind(c.kind)
  if (ledger.isFinished(c)) return <span className="pill green"><CheckCircle2 /> Terminado</span>
  if (!c.isActive) return <span className="pill gray">Inactivo</span>
  if (!ledger.isMonthly(c)) return null
  return ledger.isPaid(c, startOfMonth(month))
    ? <span className="pill green"><Check /> {income ? 'Recibido' : 'Pagado'}</span>
    : <span className="pill orange"><Clock /> {income ? 'Pendiente' : 'Por pagar'}</span>
}

/** Menú ⋯ con las acciones del compromiso. */
function CommitmentMenu({ c, ledger }: { c: Commitment; ledger: Ledger }) {
  const sheets = useSheets()
  const { commit } = useData()
  const toast = useToast()
  const income = isIncomeKind(c.kind)
  const [pos, setPos] = useState<{ top: number; right: number; up: boolean } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!pos) return
    const close = () => setPos(null)
    const onDoc = (e: Event) => !(e.target as Element).closest?.('.row-menu-list') && close()
    document.addEventListener('pointerdown', onDoc)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', onDoc)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [pos])

  const toggle = (e: MouseEvent) => {
    e.stopPropagation()
    if (pos) return setPos(null)
    const r = btn.current!.getBoundingClientRect()
    const up = r.bottom + 170 > window.innerHeight
    setPos({ top: up ? r.top - 6 : r.bottom + 6, right: window.innerWidth - r.right, up })
  }
  const run = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation()
    setPos(null)
    fn()
  }
  async function remove() {
    if (!confirm(`¿Eliminar "${c.name}"? Sus pagos quedarán como movimientos sin compromiso.`)) return
    try {
      await commit(deleteCommitmentOps(ledger, c))
      toast('Compromiso eliminado')
    } catch {
      toast('No se pudo eliminar. Revisa tu conexión.', true)
    }
  }

  return (
    <>
      <button ref={btn} type="button" className="icon-btn row-more" aria-label="Acciones" onClick={toggle}><MoreVertical /></button>
      {pos && createPortal(
        <motion.div className="menu-list row-menu-list" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.12 }}
          style={{ position: 'fixed', right: pos.right, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), left: 'auto', width: '12rem' }}>
          {ledger.isOpen(c) && (
            <button onClick={run(() => sheets.pay(c))}>{income ? <ArrowDownLeft /> : <CheckCircle />} {income ? 'Recibir pago' : 'Pagar'}</button>
          )}
          <button onClick={run(() => sheets.openCommitment({ commitment: c }))}><Pencil /> Editar</button>
          <hr />
          <button className="danger" onClick={run(remove)}><Trash2 /> Eliminar</button>
        </motion.div>,
        document.body,
      )}
    </>
  )
}

export const accountIcon = (a: Account) =>
  ({ savings: Landmark, checking: Landmark, wallet: Smartphone, creditCard: CreditCard, credit: WalletCards, cash: Banknote })[a.type]

export const HistoryIcon = Clock
