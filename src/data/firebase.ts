import { initializeApp, type FirebaseApp } from 'firebase/app'
import { getAuth, type Auth } from 'firebase/auth'
import {
  initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager, type Firestore,
} from 'firebase/firestore'

const env = import.meta.env
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
}

/** Sin configuración de Firebase la app funciona en "modo demo" con los datos guardados en este navegador. */
export const isFirebaseConfigured = Boolean(config.apiKey && config.projectId)

let app: FirebaseApp | undefined
let auth: Auth | undefined
let db: Firestore | undefined

export function firebase() {
  if (!isFirebaseConfigured) throw new Error('Firebase no está configurado')
  app ??= initializeApp(config)
  auth ??= getAuth(app)
  db ??= initializeFirestore(app, { localCache: localCache() })
  return { app, auth, db }
}

/**
 * Caché en el navegador (IndexedDB): al abrir la app los datos salen de inmediato del caché y de Firebase
 * solo llegan los cambios. También permite ver y registrar sin conexión; se sincroniza al volver.
 */
function localCache() {
  try {
    return persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  } catch {
    // Navegación privada o navegadores sin IndexedDB.
    return memoryLocalCache()
  }
}
