import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signInWithPopup, signOut, updateProfile,
} from 'firebase/auth'
import { firebase, isFirebaseConfigured } from './firebase'

export interface AppUser {
  uid: string
  email: string
  name: string
  demo: boolean
}

interface AuthValue {
  user: AppUser | null
  ready: boolean
  login(email: string, password: string): Promise<void>
  register(name: string, email: string, password: string): Promise<void>
  loginWithGoogle(): Promise<void>
  resetPassword(email: string): Promise<void>
  logout(): Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)
const DEMO_KEY = 'aldia:demoUser'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!isFirebaseConfigured) {
      const saved = localStorage.getItem(DEMO_KEY)
      setUser(saved ? (JSON.parse(saved) as AppUser) : null)
      setReady(true)
      return
    }
    return onAuthStateChanged(firebase().auth, (u) => {
      setUser(u ? { uid: u.uid, email: u.email ?? '', name: u.displayName ?? '', demo: false } : null)
      setReady(true)
    })
  }, [])

  const demoLogin = (email: string, name = '') => {
    const u: AppUser = { uid: `demo-${email.toLowerCase()}`, email, name: name || email.split('@')[0], demo: true }
    localStorage.setItem(DEMO_KEY, JSON.stringify(u))
    setUser(u)
  }

  const value: AuthValue = {
    user,
    ready,
    async login(email, password) {
      if (!isFirebaseConfigured) return demoLogin(email)
      await signInWithEmailAndPassword(firebase().auth, email, password)
    },
    async register(name, email, password) {
      if (!isFirebaseConfigured) return demoLogin(email, name)
      const cred = await createUserWithEmailAndPassword(firebase().auth, email, password)
      if (name) await updateProfile(cred.user, { displayName: name })
      setUser({ uid: cred.user.uid, email, name, demo: false })
    },
    async loginWithGoogle() {
      if (!isFirebaseConfigured) return demoLogin('demo@aldia.app', 'Demo')
      await signInWithPopup(firebase().auth, new GoogleAuthProvider())
    },
    async resetPassword(email) {
      if (!isFirebaseConfigured) return
      await sendPasswordResetEmail(firebase().auth, email)
    },
    async logout() {
      if (!isFirebaseConfigured) {
        localStorage.removeItem(DEMO_KEY)
        setUser(null)
        return
      }
      await signOut(firebase().auth)
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const v = useContext(AuthContext)
  if (!v) throw new Error('useAuth fuera de AuthProvider')
  return v
}

/** Mensajes de Firebase en español. */
export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? ''
  const map: Record<string, string> = {
    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
    'auth/wrong-password': 'Correo o contraseña incorrectos.',
    'auth/user-not-found': 'No existe una cuenta con ese correo.',
    'auth/invalid-email': 'El correo no es válido.',
    'auth/email-already-in-use': 'Ya existe una cuenta con ese correo.',
    'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
    'auth/popup-closed-by-user': 'Cerraste la ventana de Google antes de terminar.',
    'auth/network-request-failed': 'Sin conexión. Revisa tu internet.',
  }
  return map[code] ?? 'Algo salió mal. Inténtalo de nuevo.'
}
