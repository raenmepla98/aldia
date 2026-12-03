import { useState } from 'react'
import { Download, LogOut, MessageSquareText, Plus, Trash2 } from 'lucide-react'
import type { Category, CategoryKind } from '../lib/types'
import { emptyOps } from '../lib/finance'
import { getCurrency, setCurrency, uid } from '../lib/money'
import { useData } from '../data/data'
import { useAuth } from '../data/auth'
import { isFirebaseConfigured } from '../data/firebase'
import { useSheets } from '../components/sheets'
import { CategoryIcon, Segmented, categoryIcons, useToast } from '../components/ui'
import { PageHead } from '../components/Shell'

const currencies = [
  { code: 'COP', label: 'Peso colombiano (COP)' },
  { code: 'USD', label: 'Dólar (USD)' },
  { code: 'EUR', label: 'Euro (EUR)' },
  { code: 'MXN', label: 'Peso mexicano (MXN)' },
]

export function SettingsPage() {
  const { ledger, commit } = useData()
  const { user, logout } = useAuth()
  const sheets = useSheets()
  const toast = useToast()
  const [currency, setCur] = useState(getCurrency())
  const [kind, setKind] = useState<CategoryKind>('expense')
  const [newName, setNewName] = useState('')
  const [newIcon, setNewIcon] = useState('tag')
  const cats = ledger.categories.filter((c) => c.kind === kind)

  async function saveCategory(c: Category) {
    const ops = emptyOps()
    ops.set.push({ col: 'categories', item: c })
    await commit(ops)
  }

  async function addCategory() {
    if (!newName.trim()) return
    await saveCategory({ id: uid(), name: newName.trim(), icon: newIcon, kind, sortOrder: (cats.at(-1)?.sortOrder ?? 0) + 1 })
    setNewName('')
    toast('Categoría agregada')
  }

  async function removeCategory(c: Category) {
    const used = ledger.movements.filter((m) => m.categoryId === c.id)
    if (!confirm(used.length ? `"${c.name}" tiene ${used.length} movimientos; quedarán sin categoría. ¿Eliminar?` : `¿Eliminar "${c.name}"?`)) return
    const ops = emptyOps()
    for (const m of used) ops.set.push({ col: 'movements', item: { ...m, categoryId: null } })
    for (const k of ledger.commitments.filter((x) => x.categoryId === c.id)) ops.set.push({ col: 'commitments', item: { ...k, categoryId: null } })
    ops.del.push({ col: 'categories', id: c.id })
    await commit(ops)
    toast('Categoría eliminada')
  }

  function exportData() {
    const data = { accounts: ledger.accounts, categories: ledger.categories, movements: ledger.movements, commitments: ledger.commitments }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `aldia-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <>
      <PageHead title="Ajustes" />
      <div className="grid-2">
        <div>
          <section className="section">
            <div className="section-head"><span>Cuenta</span></div>
            <div className="card" style={{ padding: '1rem', display: 'grid', gap: '.8rem' }}>
              <div><strong>{user?.name || 'Mi cuenta'}</strong><div style={{ color: 'var(--muted)', fontSize: '.85rem' }}>{user?.email}</div></div>
              {!isFirebaseConfigured && <div className="callout warn">Modo demo: los datos se guardan solo en este navegador. Al conectar Firebase se sincronizan entre dispositivos.</div>}
              <button className="btn danger" onClick={() => confirm('¿Cerrar sesión?') && logout()}><LogOut /> Cerrar sesión</button>
            </div>
          </section>
          <section className="section">
            <div className="section-head"><span>General</span></div>
            <div className="card" style={{ padding: '1rem', display: 'grid', gap: '.8rem' }}>
              <label className="field">
                <span>Moneda</span>
                <select className="control" value={currency} onChange={(e) => { setCurrency(e.target.value); setCur(e.target.value); toast('Moneda actualizada'); setTimeout(() => location.reload(), 400) }}>
                  {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
              </label>
              <button className="btn" onClick={() => sheets.openPaste()}><MessageSquareText /> Probar un mensaje del banco</button>
              <button className="btn" onClick={exportData}><Download /> Descargar copia de mis datos (JSON)</button>
            </div>
          </section>
        </div>
        <section className="section">
          <div className="section-head"><span>Categorías</span></div>
          <div className="card" style={{ padding: '1rem', display: 'grid', gap: '.8rem' }}>
            <Segmented layoutId="cat-kind" value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Gastos' }, { value: 'income', label: 'Ingresos' }]} />
            <div className="list" style={{ border: '1px solid var(--line)', borderRadius: 14 }}>
              {cats.map((c) => (
                <div className="row" key={c.id}>
                  <span className="row-icon"><CategoryIcon name={c.icon} /></span>
                  <input className="control grow" defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && saveCategory({ ...c, name: e.target.value.trim() })} />
                  <button className="icon-btn" aria-label={`Eliminar ${c.name}`} onClick={() => removeCategory(c)}><Trash2 /></button>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '.5rem' }}>
              <select className="control" style={{ width: 'auto' }} value={newIcon} onChange={(e) => setNewIcon(e.target.value)} aria-label="Ícono">
                {Object.keys(categoryIcons).map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <input className="control" placeholder="Nueva categoría" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCategory()} />
              <button className="btn primary" onClick={addCategory} disabled={!newName.trim()}><Plus /></button>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
