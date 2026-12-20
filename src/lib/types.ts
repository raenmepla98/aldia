export type AccountType = 'savings' | 'checking' | 'wallet' | 'creditCard' | 'credit' | 'cash'
export type GmfMode = 'never' | 'always' | 'exemptUpTo'
export type MovementKind = 'expense' | 'income' | 'payment' | 'transfer'
export type MovementSource = 'manual' | 'message' | 'wallet' | 'history' | 'invoice'
export type CategoryKind = 'expense' | 'income'
export type CommitmentKind = 'fixed' | 'installments' | 'iOwe' | 'owedToMe'

export interface Account {
  id: string
  name: string
  bank: string
  type: AccountType
  lastDigits: string
  initialBalance: number
  gmfMode: GmfMode
  gmfExemptLimit: number
  creditLimit: number
  billingDay?: number
  paymentDay?: number
  statementAmount?: number
  createdAt: number
}

export interface Category {
  id: string
  name: string
  icon: string
  kind: CategoryKind
  sortOrder: number
}

export interface Allocation {
  commitmentId: string
  amount: number
  partial?: boolean
}

export interface CardCharge {
  name: string
  amount: number
  commitmentId?: string
}

export interface Movement {
  id: string
  date: number
  amount: number
  gmf: number
  kind: MovementKind
  note: string
  merchant: string
  source: MovementSource
  rawText: string
  needsReview: boolean
  createdAt: number
  /** Lo pagó otra persona o una cuenta que no es tuya (no afecta tus saldos). */
  paidBy: string
  /** Compra que se pasó a compra a cuotas: no cuenta entera en el mes. */
  financedCommitmentId: string | null
  accountId: string | null
  destinationAccountId: string | null
  categoryId: string | null
  allocations: Allocation[]
  cardCharges?: CardCharge[]
}

export interface Commitment {
  id: string
  name: string
  kind: CommitmentKind
  person: string
  /** Valor de cada pago o cuota. */
  amount: number
  /** 0 = sin número fijo de cuotas. */
  totalInstallments: number
  totalAmount: number
  /** Día del mes en que vence (0 = sin día fijo). */
  dueDay: number
  startDate: number
  isActive: boolean
  notes: string
  /** "Se paga desde" / "Llega a". */
  accountId: string | null
  categoryId: string | null
  /** Tarjeta o crédito con el que se compró. */
  creditAccountId: string | null
  /** Persona que te devuelve este dinero; crea un "Me deben" vinculado. */
  reimbursedBy: string
  /** Parte de cada cuota que debe devolver la otra persona. Ausente significa cuota completa. */
  reimbursementAmount?: number | null
  /** Interés incluido en la cuota estimada, según el último extracto. */
  installmentInterest?: number
  pairId: string
}

export interface Data {
  accounts: Account[]
  categories: Category[]
  movements: Movement[]
  commitments: Commitment[]
}

export type CollectionName = keyof Data

export const accountTypeLabel: Record<AccountType, string> = {
  savings: 'Ahorros',
  checking: 'Corriente',
  wallet: 'Billetera digital',
  creditCard: 'Tarjeta de crédito',
  credit: 'Crédito (Addi, libranza…)',
  cash: 'Efectivo',
}

export const gmfLabel: Record<GmfMode, string> = {
  never: 'No cobra 4x1000',
  always: 'Cobra 4x1000',
  exemptUpTo: 'Exenta hasta un tope mensual',
}

export const movementKindLabel: Record<MovementKind, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  payment: 'Pago',
  transfer: 'Transferencia',
}

export const sourceLabel: Record<MovementSource, string> = {
  manual: 'Manual',
  message: 'Mensaje del banco',
  wallet: 'Apple Pay',
  history: 'Pago anterior',
  invoice: 'Factura',
}

export const commitmentKindLabel: Record<CommitmentKind, string> = {
  fixed: 'Gasto fijo',
  installments: 'Compra a cuotas',
  iOwe: 'Yo debo',
  owedToMe: 'Me deben',
}

export const commitmentKindPlural: Record<CommitmentKind, string> = {
  fixed: 'Gastos fijos',
  installments: 'Compras a cuotas',
  iOwe: 'Lo que debo',
  owedToMe: 'Lo que me deben',
}

export const personPrompt: Record<CommitmentKind, string> = {
  fixed: 'Empresa o a quién se paga (opcional)',
  installments: 'Entidad (Addi, tarjeta, almacén…)',
  iOwe: '¿A quién le debo?',
  owedToMe: '¿Quién me debe?',
}

export const isCreditType = (t: AccountType) => t === 'creditCard' || t === 'credit'
export const isIncomeKind = (k: CommitmentKind) => k === 'owedToMe'
export const isDebtKind = (k: CommitmentKind) => k === 'iOwe' || k === 'owedToMe'
