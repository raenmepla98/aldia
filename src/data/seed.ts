import type { Data } from '../lib/types'
import { newAccount } from '../lib/finance'
import { uid } from '../lib/money'

const expenses: [string, string][] = [
  ['Vivienda', 'home'], ['Mercado', 'shopping-cart'], ['Servicios', 'zap'], ['Transporte', 'car'],
  ['Comida', 'utensils'], ['Salud', 'heart-pulse'], ['Entretenimiento', 'clapperboard'], ['Compras', 'shopping-bag'],
  ['Educación', 'book-open'], ['Familia', 'users'], ['Tecnología', 'laptop'], ['Deudas', 'credit-card'],
  ['Otros gastos', 'circle-ellipsis'],
]
const incomes: [string, string][] = [
  ['Salario', 'banknote'], ['Transferencia recibida', 'arrow-down-circle'], ['Ventas', 'tag'],
  ['Cobro de deuda', 'user-check'], ['Otros ingresos', 'plus-circle'],
]

export function seedData(): Data {
  return {
    categories: [
      ...expenses.map(([name, icon], i) => ({ id: uid(), name, icon, kind: 'expense' as const, sortOrder: i })),
      ...incomes.map(([name, icon], i) => ({ id: uid(), name, icon, kind: 'income' as const, sortOrder: 100 + i })),
    ],
    accounts: [newAccount({ name: 'Efectivo', type: 'cash' })],
    movements: [],
    commitments: [],
  }
}
