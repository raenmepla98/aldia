export function NumberField({ value, min = 1, max, onChange }: {
  value: number; min?: number; max: number; onChange: (value: number) => void
}) {
  return <input className="control num" type="number" inputMode="numeric" min={min} max={max} step={1}
    style={{ width: '7rem' }} value={value === 0 && min > 0 ? '' : value}
    onChange={(e) => {
      const text = e.target.value
      if (text === '') { onChange(0); return }
      if (/^\d+$/.test(text)) onChange(Math.min(max, Number(text)))
    }}
    onBlur={() => { if (value < min) onChange(min) }} />
}
