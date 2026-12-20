import { MoneyInput } from './ui'

/** El total guardado incluye capital e interés de la cuota. */
export function InstallmentFields({ total, interest, estimatedPrincipal, onTotal, onInterest }: {
  total: number | null
  interest: number
  estimatedPrincipal?: number | null
  onTotal: (value: number | null) => void
  onInterest: (value: number) => void
}) {
  const principal = total === null ? null : Math.max(0, total - interest)
  return <>
    <label className="field"><span>Capital de la cuota</span>
      <MoneyInput value={principal} onChange={(v) => onTotal(v === null ? null : v + interest)} />
    </label>
    <label className="field"><span>Interés de esta cuota</span>
      <MoneyInput value={interest || null} onChange={(v) => {
        const next = v ?? 0
        const base = principal ?? estimatedPrincipal
        onInterest(next)
        if (base != null) onTotal(base + next)
      }} />
    </label>
    <p className="form-note">Cuota total {total === null ? 'sin definir' : new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(total)}. Revisa el interés de cada extracto, puede variar.</p>
  </>
}
