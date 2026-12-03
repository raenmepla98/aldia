import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import type { Account, Commitment, Movement } from '../lib/types'
import { MovementForm, type MovementFormProps } from '../forms/MovementForm'
import { CommitmentForm, type CommitmentFormProps } from '../forms/CommitmentForm'
import { AccountForm } from '../forms/AccountForm'
import { PasteMessageForm } from '../forms/PasteMessageForm'
import { HistoryPaymentForm } from '../forms/HistoryPaymentForm'

type Entry =
  | { id: number; open: boolean; type: 'movement'; props: Omit<MovementFormProps, 'onClose'> }
  | { id: number; open: boolean; type: 'commitment'; props: Omit<CommitmentFormProps, 'onClose'> }
  | { id: number; open: boolean; type: 'account'; account: Account | null }
  | { id: number; open: boolean; type: 'paste' }
  | { id: number; open: boolean; type: 'history'; commitment: Commitment }

type NewEntry =
  | { type: 'movement'; props: Omit<MovementFormProps, 'onClose'> }
  | { type: 'commitment'; props: Omit<CommitmentFormProps, 'onClose'> }
  | { type: 'account'; account: Account | null }
  | { type: 'paste' }
  | { type: 'history'; commitment: Commitment }

interface SheetsValue {
  openMovement(props?: Omit<MovementFormProps, 'onClose'>): void
  editMovement(m: Movement): void
  pay(c: Commitment): void
  openCommitment(props?: Omit<CommitmentFormProps, 'onClose'>): void
  openAccount(a: Account | null): void
  openPaste(): void
  openHistory(c: Commitment): void
}

const SheetsContext = createContext<SheetsValue | null>(null)
let nextId = 1

/** Pila de hojas: un formulario puede abrir otro encima (ej. pagar desde un compromiso). */
export function SheetsProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Entry[]>([])

  const push = useCallback((e: NewEntry) => {
    setStack((s) => [...s, { ...e, id: nextId++, open: true } as Entry])
  }, [])

  const close = (id: number) => {
    setStack((s) => s.map((e) => (e.id === id ? { ...e, open: false } : e)))
    setTimeout(() => setStack((s) => s.filter((e) => e.id !== id)), 350)
  }

  const value: SheetsValue = {
    openMovement: (props = {}) => push({ type: 'movement', props }),
    editMovement: (movement) => push({ type: 'movement', props: { movement } }),
    pay: (commitment) => push({ type: 'movement', props: { commitment } }),
    openCommitment: (props = {}) => push({ type: 'commitment', props }),
    openAccount: (account) => push({ type: 'account', account }),
    openPaste: () => push({ type: 'paste' }),
    openHistory: (commitment) => push({ type: 'history', commitment }),
  }

  return (
    <SheetsContext.Provider value={value}>
      {children}
      {stack.map((e) => {
        const onClose = () => close(e.id)
        switch (e.type) {
          case 'movement': return <MovementForm key={e.id} open={e.open} {...e.props} onClose={onClose} />
          case 'commitment': return <CommitmentForm key={e.id} open={e.open} {...e.props} onClose={onClose} />
          case 'account': return <AccountForm key={e.id} open={e.open} account={e.account} onClose={onClose} />
          case 'paste': return <PasteMessageForm key={e.id} open={e.open} onClose={onClose} />
          case 'history': return <HistoryPaymentForm key={e.id} open={e.open} commitment={e.commitment} onClose={onClose} />
        }
      })}
    </SheetsContext.Provider>
  )
}

export function useSheets() {
  const v = useContext(SheetsContext)
  if (!v) throw new Error('useSheets fuera de SheetsProvider')
  return v
}
