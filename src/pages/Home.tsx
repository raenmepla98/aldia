import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertCircle, ArrowDownLeft, ArrowUpRight, CalendarCheck, ChevronLeft, ChevronRight, ClipboardPaste, CreditCard,
  HandCoins, Landmark, Plus, ReceiptText, TrendingDown, TrendingUp, Wallet,
} from 'lucide-react'
import { addMonths, money, monthTitle, sameMonth, startOfMonth } from '../lib/money'
import { monthTotals, sortCommitments } from '../lib/groups'
import { useData } from '../data/data'
import { useAuth } from '../data/auth'
import { useSheets } from '../components/sheets'
import { CommitmentRow, MovementRow } from '../components/rows'
import { AnimatedMoney, CategoryIcon, Empty, ListSkeleton, Progress, Skeleton } from '../components/ui'
import { PageHead } from '../components/Shell'
import { useHiddenBalances } from '../components/accountPrivacy'

const PREVIEW = 3

export function HomePage() {
  const { ledger, loading } = useData()
  const { user } = useAuth()
  const { hidden } = useHiddenBalances()
  const sheets = useSheets()
  const [month, setMonth] = useState(() => startOfMonth(Date.now()))
  const isCurrent = sameMonth(month, Date.now())
  const t = monthTotals(ledger, month)

  // Movimientos del mes (incluye pagos anteriores, que cuentan en el mes pero no en cuentas).
  const monthMovements = ledger.movements.filter((m) => sameMonth(m.date, month))
  const income = monthMovements.filter((m) => m.kind === 'income').reduce((s, m) => s + ledger.personalAmount(m), 0)
  const spent = monthMovements.filter((m) => (m.kind === 'expense' && !ledger.isFinanced(m)) || m.kind === 'payment').reduce((s, m) => s + ledger.personalAmount(m), 0)
  const review = ledger.movements.filter((m) => m.needsReview).length

  const byCategory = new Map<string, number>()
  for (const m of monthMovements) {
    if (m.kind !== 'expense' && m.kind !== 'payment') continue
    if (ledger.isFinanced(m)) continue
    const key = ledger.categoryOf(m)?.id ?? (m.kind === 'payment' ? 'payments' : '')
    byCategory.set(key, (byCategory.get(key) ?? 0) + ledger.personalAmount(m))
  }
  const topCategories = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
  const maxCat = topCategories[0]?.[1] ?? 1

  const toPay = sortCommitments(ledger, t.toPay, month)
  const toCollect = sortCommitments(ledger, t.toCollect, month)
  const hello = user?.name ? `Hola, ${user.name.split(' ')[0]}` : 'Resumen'

  return (
    <>
      <PageHead title={hello} subtitle="Así van tus finanzas este mes.">
        <div className="month-switch">
          <button className="icon-btn" aria-label="Mes anterior" onClick={() => setMonth((m) => addMonths(m, -1))}><ChevronLeft /></button>
          <AnimatePresence mode="wait">
            <motion.span key={month} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}>{monthTitle(month)}</motion.span>
          </AnimatePresence>
          <button className="icon-btn" aria-label="Mes siguiente" onClick={() => setMonth((m) => addMonths(m, 1))}><ChevronRight /></button>
        </div>
        <button className="btn hide-mobile" onClick={() => sheets.openPaste()}><ClipboardPaste /> Registrar</button>
        <button className="btn primary hide-mobile" onClick={() => sheets.openMovement()}><Plus /> Nuevo</button>
      </PageHead>

      {review > 0 && (
        <Link to="/movimientos?revisar=1" className="review-banner" style={{ textDecoration: 'none' }}>
          <AlertCircle /> {review === 1 ? 'Tienes 1 movimiento por revisar' : `Tienes ${review} movimientos por revisar`}
        </Link>
      )}

      {loading ? (
        <div className="hero" style={{ minHeight: 210 }}>
          <Skeleton h={14} w={120} /><div style={{ height: 12 }} /><Skeleton h={38} w={220} />
        </div>
      ) : (
        <motion.div className="hero" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35 }}>
          <div className="label">Dinero en cuentas</div>
          <div className="big">{hidden ? '••••••' : <AnimatedMoney value={t.cash} />}</div>
          <div className="hero-grid">
            <div className="hero-tile warn">
              <div className="label"><ArrowUpRight /> Deudas{isCurrent ? '' : ' (mes)'}</div>
              <div className="value"><AnimatedMoney value={t.toPayTotal} /></div>
            </div>
            <div className="hero-tile">
              <div className="label"><ArrowDownLeft /> Préstamos</div>
              <div className="value"><AnimatedMoney value={t.toCollectTotal} /></div>
            </div>
            <div className="hero-tile">
              <div className="label"><CalendarCheck /> Te quedaría a fin de mes</div>
              <div className="value" style={{ color: t.endOfMonth < 0 ? '#ff8078' : undefined }}><AnimatedMoney value={t.endOfMonth} /></div>
            </div>
          </div>
        </motion.div>
      )}

      <div className="stats" style={{ margin: '1rem 0 1.4rem' }}>
        <Stat icon={TrendingUp} label="Utilidad del mes" value={t.monthlyProfit} color={t.monthlyProfit < 0 ? 'var(--red)' : undefined} loading={loading} />
        <Stat icon={TrendingUp} label="Ingresos del mes" value={income} color="var(--green)" loading={loading} />
        <Stat icon={TrendingDown} label="Gastos y pagos" value={spent} color="var(--red)" loading={loading} />
        <Stat icon={CreditCard} label={t.cardLimit ? `Deuda tarjetas · cupo ${money(t.cardLimit)}` : 'Deuda tarjetas'} value={t.cardDebt} loading={loading} wide />
        <Stat icon={HandCoins} label="Préstamos pendientes / Deudas en cuotas" value={t.owedToMe} extra={t.iOwe} loading={loading} wide />
      </div>

      <div className="grid-2">
        <div>
          <Preview title="Por pagar" total={t.toPayTotal} to="/compromisos/lista/por-pagar" count={toPay.length} loading={loading}
            empty={isCurrent ? 'Nada pendiente este mes' : 'Nada pendiente ese mes'}>
            {toPay.slice(0, PREVIEW).map((c) => (
              <CommitmentRow key={c.id} c={c} ledger={ledger} month={month} onClick={() => sheets.openCommitment({ commitment: c })} />
            ))}
          </Preview>
          <Preview title="Por cobrar" total={t.toCollectTotal} to="/compromisos/lista/por-cobrar" count={toCollect.length} loading={loading} empty="Nadie te debe este mes">
            {toCollect.slice(0, PREVIEW).map((c) => (
              <CommitmentRow key={c.id} c={c} ledger={ledger} month={month} onClick={() => sheets.openCommitment({ commitment: c })} />
            ))}
          </Preview>
        </div>
        <div>
          <section className="section">
            <div className="section-head"><span className="title"><ReceiptText /> Movimientos del mes</span></div>
            {loading ? <ListSkeleton rows={4} /> : (
              <div className="card list">
                {monthMovements.length === 0 ? (
                  <Empty icon={Wallet} title="Sin movimientos" text="Registra un gasto o pega el mensaje del banco." />
                ) : (
                  <AnimatePresence initial={false}>
                    {monthMovements.slice(0, 5).map((m) => <MovementRow key={m.id} m={m} ledger={ledger} onClick={() => sheets.editMovement(m)} />)}
                  </AnimatePresence>
                )}
                {monthMovements.length > 5 && <Link className="see-all" to="/movimientos">Ver todos ({monthMovements.length}) <ChevronRight /></Link>}
              </div>
            )}
          </section>
          {topCategories.length > 0 && (
            <section className="section">
              <div className="section-head"><span className="title"><Landmark /> En qué se fue</span></div>
              <div className="card list">
                {topCategories.map(([id, value]) => {
                  const cat = ledger.category(id)
                  return (
                    <div className="row" key={id || 'none'}>
                      <span className="row-icon"><CategoryIcon name={cat?.icon ?? (id === 'payments' ? 'credit-card' : undefined)} /></span>
                      <span className="grow">
                        <div className="title">{cat?.name ?? (id === 'payments' ? 'Pagos de compromisos' : 'Sin categoría')}</div>
                        <Progress value={value / maxCat} />
                      </span>
                      <span className="amount">{money(value)}</span>
                    </div>
                  )
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  )
}

function Stat({ icon: Icon, label, value, extra, color, loading, wide }: { icon: typeof Wallet; label: string; value: number; extra?: number; color?: string; loading: boolean; wide?: boolean }) {
  return (
    <div className={`card stat${wide ? ' wide' : ''}`}>
      <div className="label"><Icon /> {label}</div>
      <div className="value" style={{ color }}>
        {loading ? <Skeleton h={20} w="70%" /> : extra !== undefined ? <><AnimatedMoney value={value} /> <span style={{ color: 'var(--faint)' }}>/</span> <AnimatedMoney value={extra} /></> : <AnimatedMoney value={value} />}
      </div>
    </div>
  )
}

function Preview({ title, total, to, count, loading, empty, children }: {
  title: string; total: number; to: string; count: number; loading: boolean; empty: string; children: ReactNode
}) {
  return (
    <section className="section">
      <div className="section-head"><span>{title}</span><span className="total num">{money(total)}</span></div>
      {loading ? <ListSkeleton rows={3} /> : (
        <div className="card list">
          {count === 0 ? <Empty icon={CalendarCheck} title={empty} /> : <AnimatePresence initial={false}>{children}</AnimatePresence>}
          {count > PREVIEW && <Link className="see-all" to={to}>Ver todo ({count}) <ChevronRight /></Link>}
        </div>
      )}
    </section>
  )
}
