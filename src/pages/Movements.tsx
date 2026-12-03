import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, ClipboardPaste, Plus, ReceiptText, Search } from 'lucide-react'
import type { Movement } from '../lib/types'
import { addMonths, dayTitle, fold, money, monthTitle, sameMonth, startOfMonth } from '../lib/money'
import { useData } from '../data/data'
import { useSheets } from '../components/sheets'
import { MovementRow } from '../components/rows'
import { Empty, ListSkeleton } from '../components/ui'
import { PageHead } from '../components/Shell'

type Filter = 'all' | 'expense' | 'income' | 'payment' | 'transfer' | 'review' | 'history'
const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'review', label: 'Por revisar' },
  { value: 'expense', label: 'Gastos' },
  { value: 'income', label: 'Ingresos' },
  { value: 'payment', label: 'Pagos' },
  { value: 'transfer', label: 'Transferencias' },
  { value: 'history', label: 'Pagos anteriores' },
]

export function MovementsPage() {
  const { ledger, loading } = useData()
  const sheets = useSheets()
  const [params, setParams] = useSearchParams()
  const filter = (params.get('revisar') ? 'review' : params.get('f') ?? 'all') as Filter
  const [month, setMonth] = useState<number | null>(() => (params.get('revisar') ? null : startOfMonth(Date.now())))
  const [query, setQuery] = useState('')

  const setFilter = (f: Filter) => {
    setParams(f === 'all' ? {} : f === 'review' ? { revisar: '1' } : { f })
    if (f === 'review') setMonth(null)
  }

  const list = useMemo(() => {
    const q = fold(query.trim())
    return ledger.movements.filter((m) => {
      // Los pagos anteriores solo se ven en su filtro (no mueven cuentas).
      if (filter === 'history') { if (m.source !== 'history') return false }
      else if (m.source === 'history') return false
      if (filter === 'review' && !m.needsReview) return false
      if (filter !== 'all' && filter !== 'review' && filter !== 'history' && m.kind !== filter) return false
      if (month !== null && !sameMonth(m.date, month)) return false
      if (q) {
        const hay = fold([ledger.title(m), m.merchant, m.note, m.rawText, ledger.category(m.categoryId)?.name ?? '', ledger.displayName(ledger.account(m.accountId)), String(m.amount)].join(' '))
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [ledger, filter, month, query])

  const days = useMemo(() => {
    const map = new Map<string, Movement[]>()
    for (const m of list) {
      const d = new Date(m.date)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      const arr = map.get(key)
      if (arr) arr.push(m)
      else map.set(key, [m])
    }
    return [...map.values()]
  }, [list])

  const inTotal = list.filter((m) => m.kind === 'income').reduce((s, m) => s + m.amount, 0)
  const outTotal = list.filter((m) => m.kind !== 'income' && m.kind !== 'transfer' && !ledger.isFinanced(m)).reduce((s, m) => s + m.amount + m.gmf, 0)

  return (
    <>
      <PageHead title="Movimientos" subtitle={<>Entró <strong style={{ color: 'var(--green)' }}>{money(inTotal)}</strong> · Salió <strong>{money(outTotal)}</strong></>}>
        <div className="month-switch">
          <button className="icon-btn" aria-label="Mes anterior" onClick={() => setMonth((m) => addMonths(m ?? startOfMonth(Date.now()), -1))}><ChevronLeft /></button>
          <span>{month === null ? 'Todos los meses' : monthTitle(month)}</span>
          <button className="icon-btn" aria-label="Mes siguiente" onClick={() => setMonth((m) => addMonths(m ?? startOfMonth(Date.now()), 1))}><ChevronRight /></button>
        </div>
        <button className="btn hide-mobile" onClick={() => sheets.openPaste()}><ClipboardPaste /> Pegar mensaje</button>
        <button className="btn primary hide-mobile" onClick={() => sheets.openMovement()}><Plus /> Nuevo</button>
      </PageHead>

      <div className="input-icon search" style={{ background: 'var(--surface)' }}>
        <Search />
        <input placeholder="Buscar por comercio, nota, categoría o monto" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="chips" style={{ marginBottom: '1rem' }}>
        {filters.map((f) => (
          <button key={f.value} className={`chip${filter === f.value ? ' on' : ''}`} onClick={() => setFilter(f.value)}>{f.label}</button>
        ))}
        {month !== null && <button className="chip" onClick={() => setMonth(null)}>Ver todos los meses</button>}
      </div>

      {loading ? <ListSkeleton rows={6} /> : days.length === 0 ? (
        <div className="card"><Empty icon={ReceiptText} title="No hay movimientos" text={query ? 'Prueba con otra búsqueda.' : 'Registra uno con el botón +.'} /></div>
      ) : (
        <AnimatePresence initial={false}>
          {days.map((group) => {
            const total = group.reduce((s, m) => s + (m.kind === 'income' ? m.amount : m.kind === 'transfer' ? 0 : -m.amount), 0)
            return (
              <motion.section className="section" key={group[0].id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="section-head"><span>{dayTitle(group[0].date)}</span><span className="total num">{total >= 0 ? '+' : '−'}{money(Math.abs(total))}</span></div>
                <div className="card list">
                  {group.map((m) => <MovementRow key={m.id} m={m} ledger={ledger} onClick={() => sheets.editMovement(m)} />)}
                </div>
              </motion.section>
            )
          })}
        </AnimatePresence>
      )}
    </>
  )
}
