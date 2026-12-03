import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, CheckCircle2, CheckCircle, Clock, CreditCard, Landmark, Banknote, Smartphone, WalletCards } from 'lucide-react'
import type { Account, Commitment, Movement } from '../lib/types'
import { isIncomeKind } from '../lib/types'
import type { Ledger } from '../lib/finance'
import { money, startOfMonth } from '../lib/money'
import { Progress, listItem } from './ui'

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
        <div className="amount" style={{ color: m.kind === 'income' ? 'var(--green)' : undefined }}>
          {m.kind === 'income' ? '+' : '−'}{money(m.amount)}
        </div>
        {m.gmf > 0 && <div className="hint">4x1000 {money(m.gmf)}</div>}
        {m.needsReview && <span className="pill orange">Revisar</span>}
      </span>
    </motion.button>
  )
}

export function CommitmentRow({
  c, ledger, month = Date.now(), onClick, action,
}: { c: Commitment; ledger: Ledger; month?: number; onClick?: () => void; action?: ReactNode }) {
  const parts: string[] = []
  if (c.person) parts.push(c.person)
  if (c.dueDay > 0) parts.push(`Día ${c.dueDay}`)
  const p = ledger.progressText(c)
  if (p) parts.push(`${p} pagadas`)
  if (c.reimbursedBy) parts.push(`Lo paga ${c.reimbursedBy}`)
  const est = ledger.estimatedInstallment(c)
  const main = c.amount > 0 ? money(c.amount) : est ? `≈ ${money(est)}` : money(c.totalAmount)
  const remaining = ledger.remainingAmount(c)
  const finished = ledger.isFinished(c)
  const paid = ledger.isPaid(c, startOfMonth(month))
  const progress = ledger.progress(c)
  return (
    <motion.div layout {...listItem} className="row" style={{ cursor: onClick ? 'pointer' : undefined }} onClick={onClick}>
      <span className="grow">
        <div className="title">{c.name}</div>
        {parts.length > 0 && <div className="sub">{parts.join(' · ')}</div>}
        {progress !== null && <Progress value={progress} done={finished} />}
      </span>
      <span className="end" style={{ display: 'grid', justifyItems: 'end', gap: 4 }}>
        <div className="amount">{main}</div>
        {remaining !== null && remaining > 0 && <div className="hint">Faltan {money(remaining)}</div>}
        {finished ? (
          <span className="pill green"><CheckCircle2 /> Terminado</span>
        ) : paid ? (
          <span className="pill green"><Check /> {isIncomeKind(c.kind) ? 'Recibido' : 'Pagado'}</span>
        ) : (
          action
        )}
      </span>
    </motion.div>
  )
}

export function PayButton({ income, onClick }: { income: boolean; onClick: () => void }) {
  return (
    <button className="row-action" onClick={(e) => { e.stopPropagation(); onClick() }}>
      <Check /> {income ? 'Recibí' : 'Pagar'}
    </button>
  )
}

export const accountIcon = (a: Account) =>
  ({ savings: Landmark, checking: Landmark, wallet: Smartphone, creditCard: CreditCard, credit: WalletCards, cash: Banknote })[a.type]

export const HistoryIcon = Clock
