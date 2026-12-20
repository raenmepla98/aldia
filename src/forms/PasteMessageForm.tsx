import { useMemo, useState } from 'react'
import { ClipboardPaste, MessageSquareText } from 'lucide-react'
import { movementKindLabel } from '../lib/types'
import { emptyOps, matchAccount, movementFromMessage } from '../lib/finance'
import { money } from '../lib/money'
import { parseMessage } from '../lib/parser'
import { useData } from '../data/data'
import { useSheets } from '../components/sheets'
import { Sheet, Spinner, useToast, canAutoFocus } from '../components/ui'

/** Pega el SMS o la notificación del banco y AlDía lo convierte en un movimiento. */
export function PasteMessageForm({ open = true, onClose }: { open?: boolean; onClose: () => void }) {
  const { ledger, commit } = useData()
  const sheets = useSheets()
  const toast = useToast()
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  const parsed = useMemo(() => (text.trim() ? parseMessage(text) : null), [text])
  const account = parsed ? matchAccount(ledger.accounts, parsed.lastDigits, parsed.bank, text) : undefined

  async function paste() {
    try {
      setText(await navigator.clipboard.readText())
    } catch {
      toast('El navegador no permitió leer el portapapeles. Pega con Ctrl/⌘ + V.', true)
    }
  }

  async function register(review: boolean) {
    const m = movementFromMessage(ledger, text.trim())
    if (!m) return
    setSaving(true)
    try {
      const ops = emptyOps()
      ops.set.push({ col: 'movements', item: m })
      await commit(ops)
      toast('Movimiento registrado')
      onClose()
      if (review) sheets.editMovement(m)
    } catch {
      toast('No se pudo guardar.', true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} title="Registrar movimiento" onClose={onClose} footer={
      <>
        <button className="btn" disabled={!text.trim() || saving} onClick={() => {
          sheets.openMovement({ preset: { note: text.trim() } })
          onClose()
        }}>Completar manualmente</button>
        <button className="btn" disabled={!parsed?.amount || saving} onClick={() => register(true)}>Registrar y revisar</button>
        <button className="btn primary" disabled={!parsed?.amount || saving} onClick={() => register(false)}>{saving ? <Spinner /> : 'Registrar'}</button>
      </>
    }>
      <div className="form">
        <div className="form-section">
          <textarea className="control" rows={5} autoFocus={canAutoFocus()} placeholder="Describe el movimiento que realizaste o pega el mensaje del banco" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn" onClick={paste}><ClipboardPaste /> Pegar del portapapeles</button>
        </div>
        {parsed && (
          <div className="form-section">
            <h3>Lo que entendí</h3>
            {parsed.amount ? (
              <dl className="parsed">
                <dt>Tipo</dt><dd>{movementKindLabel[parsed.kind]}</dd>
                <dt>Monto</dt><dd className="num">{money(parsed.amount)}</dd>
                {parsed.merchant && <><dt>Comercio / persona</dt><dd>{parsed.merchant}</dd></>}
                <dt>Cuenta</dt><dd>{account ? ledger.displayName(account) : parsed.bank || parsed.lastDigits ? `Sin coincidencia (${[parsed.bank, parsed.lastDigits && `*${parsed.lastDigits}`].filter(Boolean).join(' ')})` : 'No detectada'}</dd>
              </dl>
            ) : (
              <div className="callout warn"><MessageSquareText /> No encontré un monto en el texto.</div>
            )}
            <p className="form-note">Queda marcado "por revisar" para que confirmes la categoría o el compromiso.</p>
          </div>
        )}
      </div>
    </Sheet>
  )
}
