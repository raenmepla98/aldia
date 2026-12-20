import { useRef, useState } from 'react'
import { Download, LogOut, MessageSquareText, Plus, Trash2, Upload } from 'lucide-react'
import type { Category, CategoryKind, Data } from '../lib/types'
import { emptyOps } from '../lib/finance'
import { downloadExcel } from '../lib/exportExcel'
import { prepareReconciliation } from '../lib/reconciliation'
import { getCurrency, setCurrency, uid } from '../lib/money'
import { useData } from '../data/data'
import { useAuth } from '../data/auth'
import { isFirebaseConfigured } from '../data/firebase'
import { useSheets } from '../components/sheets'
import { IconPicker, Segmented, Spinner, useToast } from '../components/ui'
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
  const fileRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const planRef = useRef<HTMLInputElement>(null)
  const [plan, setPlan] = useState<unknown>(null)
  const [preview, setPreview] = useState<{ title: string; lines: string[] } | null>(null)
  const [applying, setApplying] = useState(false)

  async function readPlan(file: File) {
    try {
      const raw: unknown = JSON.parse(await file.text())
      const result = prepareReconciliation(raw, ledger)
      setPlan(raw)
      setPreview({ title: result.title, lines: result.lines })
    } catch (e) {
      setPlan(null)
      setPreview(null)
      toast(e instanceof Error ? e.message : 'No se pudo leer el plan.', true)
    } finally {
      if (planRef.current) planRef.current.value = ''
    }
  }

  async function applyPlan() {
    if (!plan || !confirm('¿Aplicar los cambios de la vista previa a esta cuenta? Descarga antes una copia JSON.')) return
    setApplying(true)
    try {
      const result = prepareReconciliation(plan, ledger)
      await commit(result.ops)
      setPlan(null)
      setPreview(null)
      toast('Conciliación aplicada')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo aplicar la conciliación.', true)
    } finally {
      setApplying(false)
    }
  }

  /** Reemplaza todos los datos por los de un archivo (copia de AlDía o datos convertidos del iPhone). */
  async function importFile(file: File) {
    let data: Data
    try {
      const raw = JSON.parse(await file.text())
      const cols = ['accounts', 'categories', 'movements', 'commitments'] as const
      if (!cols.every((k) => Array.isArray(raw[k]))) throw new Error('formato')
      data = { accounts: raw.accounts, categories: raw.categories, movements: raw.movements, commitments: raw.commitments }
    } catch {
      toast('El archivo no es una copia válida de AlDía.', true)
      return
    }
    const summary = `${data.accounts.length} cuentas, ${data.commitments.length} compromisos y ${data.movements.length} movimientos`
    if (!confirm(`Se reemplazarán TODOS tus datos actuales por los del archivo (${summary}). Esto no se puede deshacer. ¿Continuar?`)) return
    setImporting(true)
    try {
      const ops = emptyOps()
      for (const a of ledger.accounts) ops.del.push({ col: 'accounts', id: a.id })
      for (const c of ledger.categories) ops.del.push({ col: 'categories', id: c.id })
      for (const m of ledger.movements) ops.del.push({ col: 'movements', id: m.id })
      for (const c of ledger.commitments) ops.del.push({ col: 'commitments', id: c.id })
      const keep = new Set<string>()
      for (const col of ['accounts', 'categories', 'movements', 'commitments'] as const) {
        for (const item of data[col]) {
          ops.set.push({ col, item })
          keep.add(`${col}/${item.id}`)
        }
      }
      // No borrar lo que el archivo vuelve a escribir (mismo id).
      ops.del = ops.del.filter((d) => !keep.has(`${d.col}/${d.id}`))
      await commit(ops)
      toast(`Importado: ${summary}`)
    } catch {
      toast('No se pudo importar. Revisa tu conexión e inténtalo de nuevo.', true)
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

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
              <button className="btn" disabled={exporting} onClick={async () => {
                setExporting(true)
                try {
                  await downloadExcel(ledger)
                  toast('Excel generado con los datos actuales')
                } catch {
                  toast('No se pudo generar el Excel. Inténtalo de nuevo.', true)
                } finally {
                  setExporting(false)
                }
              }}>{exporting ? <Spinner /> : <Download />} Descargar Excel de conciliación</button>
              <p className="form-note">Incluye hojas de movimientos, compromisos y cuentas. Cada descarga usa los datos actuales y no modifica tus registros.</p>
              <button className="btn" onClick={() => planRef.current?.click()}><Upload /> Revisar plan de conciliación</button>
              <input ref={planRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && readPlan(e.target.files[0])} />
              {preview && <div className="callout info" style={{ display: 'grid', gap: '.5rem' }}>
                <strong>{preview.title}</strong>
                <span>Se modificarán estos registros de tu cuenta.</span>
                <ul style={{ maxHeight: '16rem', overflow: 'auto', margin: 0 }}>{preview.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
                <button className="btn primary" disabled={applying} onClick={applyPlan}>{applying ? <Spinner /> : 'Aplicar cambios'}</button>
                <button className="btn" disabled={applying} onClick={() => { setPlan(null); setPreview(null) }}>Cancelar</button>
              </div>}
              <button className="btn" onClick={exportData}><Download /> Descargar copia de mis datos (JSON)</button>
              <button className="btn" disabled={importing} onClick={() => fileRef.current?.click()}>
                {importing ? <><Spinner /> Importando…</> : <><Upload /> Importar datos (JSON)</>}
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
              <p className="form-note" style={{ margin: 0 }}>Importar reemplaza todos tus datos por los del archivo: una copia descargada de AlDía o los datos convertidos de la app de iPhone.</p>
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
                  <IconPicker value={c.icon} onChange={(icon) => saveCategory({ ...c, icon })} />
                  <input className="control grow" defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && saveCategory({ ...c, name: e.target.value.trim() })} />
                  <button className="icon-btn" aria-label={`Eliminar ${c.name}`} onClick={() => removeCategory(c)}><Trash2 /></button>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '.5rem' }}>
              <IconPicker value={newIcon} onChange={setNewIcon} className="btn icon-only" up />
              <input className="control" placeholder="Nueva categoría" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCategory()} />
              <button className="btn primary" onClick={addCategory} disabled={!newName.trim()}><Plus /></button>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
