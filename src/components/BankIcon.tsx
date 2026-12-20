import { Landmark, type LucideIcon } from 'lucide-react'
import type { Account } from '../lib/types'
import { compact } from '../lib/money'

const brands: [string[], string, string][] = [
  [['bancolombia'], 'B', '#ffdb00'],
  [['nequi'], 'N', '#a900e8'],
  [['davivienda'], 'D', '#d92128'],
  [['daviplata'], 'D', '#e52b35'],
  [['bbva'], 'BBVA', '#004481'],
  [['nu', 'nubank'], 'Nu', '#820ad1'],
  [['banco de bogota'], 'B', '#e77817'],
  [['av villas'], 'AV', '#d51d35'],
  [['falabella'], 'F', '#78aa29'],
  [['rappi'], 'R', '#ff5733'],
  [['addí', 'addi'], 'A', '#6445ff'],
]

export function BankIcon({ account, fallback: Fallback = Landmark }: { account: Account; fallback?: LucideIcon }) {
  const bank = compact(account.bank || account.name)
  const brand = brands.find(([names]) => names.some((name) => bank.includes(compact(name))))
  if (!brand) return <span className="row-icon"><Fallback /></span>
  const [, text, color] = brand
  return <span className="row-icon bank-icon" style={{ background: color, color: text === 'B' && color === '#ffdb00' ? '#242424' : '#fff' }} aria-label={account.bank}>{text}</span>
}
