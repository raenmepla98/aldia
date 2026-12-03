import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence } from 'motion/react'
import { ArrowLeft, CalendarClock, ChevronRight, CreditCard, HandCoins, Home, Layers, Plus, Receipt } from 'lucide-react'
import type { Commitment } from '../lib/types'
import { isIncomeKind } from '../lib/types'
import type { Ledger } from '../lib/finance'
import { commitmentGroups, monthTotals, sortCommitments, type CommitmentGroup } from '../lib/groups'
import { money, startOfMonth } from '../lib/money'
import { useData } from '../data/data'
import { useSheets } from '../components/sheets'
import { CommitmentRow } from '../components/rows'
import { AnimatedMoney, Empty, ListSkeleton, Segmented, Skeleton, ToggleRow } from '../components/ui'
import { PageHead } from '../components/Shell'

const PREVIEW = 3
const groupIcon = { card: CreditCard, installments: Layers, fixed: Home, iOwe: Receipt, owedToMe: HandCoins }

/** Suma mensual solo de lo abierto que se paga cada mes. */
const monthlySum = (ledger: Ledger, list: Commitment[]) =>
  list.filter((c) => ledger.isOpen(c) && ledger.isMonthly(c)).reduce((s, c) => s + ledger.monthlyAmount(c), 0)
const remainingSum = (ledger: Ledger, list: Commitment[]) =>
  list.filter((c) => ledger.isOpen(c)).reduce((s, c) => s + ledger.outstanding(c), 0)

export function CommitmentsPage() {
  const { ledger, loading } = useData()
  const sheets = useSheets()
  const [showDone, setShowDone] = useState(false)
  const month = startOfMonth(Date.now())
  const visible = ledger.commitments.filter((c) => showDone || ledger.isOpen(c))
  const groups = commitmentGroups(ledger, visible)
  const open = ledger.commitments.filter((c) => ledger.isOpen(c))
  const fixed = monthlySum(ledger, open.filter((c) => c.kind === 'fixed'))
  const debts = monthlySum(ledger, open.filter((c) => c.kind === 'installments' || c.kind === 'iOwe'))
  const incoming = monthlySum(ledger, open.filter((c) => isIncomeKind(c.kind)))

  return (
    <>
      <PageHead title="Compromisos" subtitle="Gastos fijos, compras a cuotas y deudas.">
        <button className="btn primary" onClick={() => sheets.openCommitment()}><Plus /> Nuevo compromiso</button>
      </PageHead>

      <div className="stats" style={{ marginBottom: '1.4rem' }}>
        <Tile label="Gastos fijos al mes" value={fixed} loading={loading} />
        <Tile label="Cuotas y deudas al mes" value={debts} loading={loading} />
        <Tile label="Total a pagar al mes" value={fixed + debts} loading={loading} strong />
        <Tile label="Te pagan al mes" value={incoming} loading={loading} color="var(--green)" />
      </div>

      {loading ? <ListSkeleton rows={5} /> : groups.length === 0 ? (
        <div className="card">
          <Empty icon={CalendarClock} title="Aún no tienes compromisos" text="Agrega el arriendo, una compra a cuotas o lo que te deben."
            action={<button className="btn primary" onClick={() => sheets.openCommitment()}><Plus /> Agregar</button>} />
        </div>
      ) : (
        <div className="grid-2">
          {groups.map((g) => <GroupCard key={g.key} g={g} ledger={ledger} month={month} />)}
        </div>
      )}
      <div className="card" style={{ marginTop: '1rem', padding: '0 1rem' }}>
        <ToggleRow label="Mostrar terminados e inactivos" on={showDone} onChange={setShowDone} />
      </div>
    </>
  )
}

function GroupCard({ g, ledger, month }: { g: CommitmentGroup; ledger: Ledger; month: number }) {
  const sheets = useSheets()
  const Icon = groupIcon[g.icon]
  const items = sortCommitments(ledger, g.items, month)
  return (
    <section className="section">
      <div className="section-head">
        <span className="title"><Icon /> {g.title}</span>
        <span className="total num">{money(monthlySum(ledger, g.items))}/mes</span>
      </div>
      <div className="card list">
        <AnimatePresence initial={false}>
          {items.slice(0, PREVIEW).map((c) => (
            <CommitmentRow key={c.id} c={c} ledger={ledger} month={month} onClick={() => sheets.openCommitment({ commitment: c })} />
          ))}
        </AnimatePresence>
        <Link className="see-all" to={`/compromisos/lista/${g.key}`}>
          {items.length > PREVIEW ? `Ver todo (${items.length})` : 'Ver detalle'} <ChevronRight />
        </Link>
      </div>
    </section>
  )
}

function Tile({ label, value, loading, color, strong }: { label: string; value: number; loading: boolean; color?: string; strong?: boolean }) {
  return (
    <div className="card stat" style={strong ? { background: 'var(--brand)', color: '#fff', borderColor: 'transparent' } : undefined}>
      <div className="label" style={strong ? { color: '#94a3b8' } : undefined}>{label}</div>
      <div className="value" style={{ color }}>{loading ? <Skeleton h={20} w="70%" /> : <AnimatedMoney value={value} />}</div>
    </div>
  )
}

type TotalMode = 'monthly' | 'remaining'

/** Lista completa de un grupo ("Ver todo"), con totales al mes o lo que falta. */
export function CommitmentListPage() {
  const { key = '' } = useParams()
  const navigate = useNavigate()
  const { ledger, loading } = useData()
  const sheets = useSheets()
  const [mode, setMode] = useState<TotalMode>('monthly')
  const month = startOfMonth(Date.now())

  const query = key === 'por-pagar' || key === 'por-cobrar'
  let title = ''
  let items: Commitment[] = []
  if (query) {
    const t = monthTotals(ledger, month)
    title = key === 'por-pagar' ? 'Por pagar' : 'Por cobrar'
    items = key === 'por-pagar' ? t.toPay : t.toCollect
  } else {
    const g = commitmentGroups(ledger).find((x) => x.key === key)
    title = g?.title ?? 'Compromisos'
    // Como en la lista principal: lo terminado o inactivo no aparece.
    items = (g?.items ?? []).filter((c) => ledger.isOpen(c))
  }
  items = sortCommitments(ledger, items, month)
  const total = mode === 'monthly' ? monthlySum(ledger, items) : remainingSum(ledger, items)
  const monthName = new Date(month).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })
  const count = `${items.length} ${items.length === 1 ? 'compromiso' : 'compromisos'}`

  return (
    <>
      <PageHead title={title} subtitle={query ? `Pendiente en ${monthName}` : count}>
        <button className="btn" onClick={() => navigate(-1)}><ArrowLeft /> Volver</button>
        {key.startsWith('card-') && (
          <button className="btn primary" onClick={() => sheets.openCommitment({ preset: { kind: 'installments', creditAccountId: key.slice(5) } })}><Plus /> Compra con esta tarjeta</button>
        )}
      </PageHead>
      {query ? (
        <div className="card" style={{ padding: '1rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem' }}>
          <span style={{ color: 'var(--muted)', fontSize: '.88rem' }}>{count} {key === 'por-pagar' ? 'por pagar' : 'por cobrar'}</span>
          <strong style={{ fontSize: '1.4rem' }}><AnimatedMoney value={monthlySum(ledger, items)} /></strong>
        </div>
      ) : (
        <div className="card" style={{ padding: '1rem', marginBottom: '1rem', display: 'grid', gap: '.8rem' }}>
          <Segmented layoutId="total-mode" value={mode} onChange={setMode}
            options={[{ value: 'monthly', label: 'Al mes' }, { value: 'remaining', label: 'Lo que falta' }]} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span style={{ color: 'var(--muted)', fontSize: '.88rem' }}>{mode === 'monthly' ? 'Total al mes (solo lo abierto)' : 'Total que falta'}</span>
            <strong style={{ fontSize: '1.4rem' }}><AnimatedMoney value={total} /></strong>
          </div>
        </div>
      )}
      {loading ? <ListSkeleton rows={5} /> : (
        <div className="card list">
          {items.length === 0 ? <Empty icon={CalendarClock} title={query ? 'Todo al día este mes' : 'Nada por aquí'} /> : (
            <AnimatePresence initial={false}>
              {items.map((c) => (
                <CommitmentRow key={c.id} c={c} ledger={ledger} month={month} onClick={() => sheets.openCommitment({ commitment: c })} />
              ))}
            </AnimatePresence>
          )}
        </div>
      )}
    </>
  )
}
