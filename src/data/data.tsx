import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Data } from '../lib/types'
import { Ledger, type Ops } from '../lib/finance'
import { FirestoreStore, LocalStore, type Store } from './store'
import { firebase } from './firebase'
import { useAuth } from './auth'

interface DataValue {
  ledger: Ledger
  loading: boolean
  commit(ops: Ops): Promise<void>
}

const DataContext = createContext<DataValue | null>(null)
const empty: Data = { accounts: [], categories: [], movements: [], commitments: [] }

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [data, setData] = useState<Data>(empty)
  const [loading, setLoading] = useState(true)

  const store: Store | null = useMemo(() => {
    if (!user) return null
    return user.demo ? new LocalStore(user.uid) : new FirestoreStore(firebase().db, user.uid)
  }, [user])

  useEffect(() => {
    if (!store) return
    setLoading(true)
    return store.subscribe((d) => {
      setData(d)
      setLoading(false)
    })
  }, [store])

  const ledger = useMemo(() => new Ledger(data), [data])

  const value: DataValue = {
    ledger,
    loading,
    commit: async (ops) => {
      if (store) await store.commit(ops)
    },
  }
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData() {
  const v = useContext(DataContext)
  if (!v) throw new Error('useData fuera de DataProvider')
  return v
}
