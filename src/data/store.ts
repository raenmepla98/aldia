import {
  collection, doc, onSnapshot, writeBatch, type Firestore, type Unsubscribe,
} from 'firebase/firestore'
import type { CollectionName, Data } from '../lib/types'
import type { Ops } from '../lib/finance'
import { seedData } from './seed'

export interface Store {
  /** Llama a `cb` con todos los datos cada vez que cambian. */
  subscribe(cb: (data: Data) => void): () => void
  commit(ops: Ops): Promise<void>
}

const COLLECTIONS: CollectionName[] = ['accounts', 'categories', 'movements', 'commitments']
const emptyData = (): Data => ({ accounts: [], categories: [], movements: [], commitments: [] })

function applyOps(data: Data, ops: Ops): Data {
  const next: Data = { ...data }
  for (const { col, id } of ops.del) {
    next[col] = (next[col] as { id: string }[]).filter((x) => x.id !== id) as never
  }
  for (const { col, item } of ops.set) {
    const list = next[col] as { id: string }[]
    const i = list.findIndex((x) => x.id === item.id)
    next[col] = (i >= 0 ? list.map((x, j) => (j === i ? item : x)) : [...list, item]) as never
  }
  return next
}

/** Modo demo: los datos quedan en este navegador. */
export class LocalStore implements Store {
  private key: string
  private data: Data
  private listeners = new Set<(d: Data) => void>()

  constructor(userKey: string) {
    this.key = `aldia:data:${userKey}`
    const saved = localStorage.getItem(this.key)
    this.data = saved ? (JSON.parse(saved) as Data) : seedData()
    if (!saved) this.persist()
  }

  private persist() {
    localStorage.setItem(this.key, JSON.stringify(this.data))
  }

  subscribe(cb: (d: Data) => void) {
    this.listeners.add(cb)
    // Pequeña espera para que se vea igual que con la nube.
    const t = setTimeout(() => cb(this.data), 350)
    return () => {
      clearTimeout(t)
      this.listeners.delete(cb)
    }
  }

  async commit(ops: Ops) {
    await new Promise((r) => setTimeout(r, 250))
    this.data = applyOps(this.data, ops)
    this.persist()
    this.listeners.forEach((l) => l(this.data))
  }
}

/** Datos en Firestore: users/{uid}/{colección}/{id}. Solo el dueño puede leerlos (ver firestore.rules). */
export class FirestoreStore implements Store {
  private db: Firestore
  private uid: string

  constructor(db: Firestore, uid: string) {
    this.db = db
    this.uid = uid
  }

  subscribe(cb: (d: Data) => void) {
    const data = emptyData()
    const loaded = new Set<CollectionName>()
    let firstLoad = true
    const unsubs: Unsubscribe[] = COLLECTIONS.map((col) =>
      onSnapshot(collection(this.db, 'users', this.uid, col), (snap) => {
        data[col] = snap.docs.map((d) => ({ ...d.data(), id: d.id })) as never
        loaded.add(col)
        if (loaded.size < COLLECTIONS.length) return
        const isFirst = firstLoad
        firstLoad = false
        // Solo en la primera carga: si quedan vacíos después (p. ej. al importar), no se vuelve a sembrar.
        if (isFirst && data.categories.length === 0 && data.accounts.length === 0) {
          // Usuario nuevo: categorías y cuenta de efectivo iniciales.
          const s = seedData()
          void this.commit({
            set: [
              ...s.categories.map((item) => ({ col: 'categories' as const, item })),
              ...s.accounts.map((item) => ({ col: 'accounts' as const, item })),
            ],
            del: [],
          })
          return
        }
        cb({ ...data })
      }),
    )
    return () => unsubs.forEach((u) => u())
  }

  async commit(ops: Ops) {
    const all = [
      ...ops.del.map((o) => ({ type: 'del' as const, ...o })),
      ...ops.set.map((o) => ({ type: 'set' as const, ...o })),
    ]
    // Firestore permite hasta 500 escrituras por lote.
    for (let i = 0; i < all.length; i += 450) {
      const batch = writeBatch(this.db)
      for (const op of all.slice(i, i + 450)) {
        if (op.type === 'del') {
          batch.delete(doc(this.db, 'users', this.uid, op.col, op.id))
        } else {
          const { id, ...rest } = op.item
          batch.set(doc(this.db, 'users', this.uid, op.col, id), rest)
        }
      }
      await batch.commit()
    }
  }
}
