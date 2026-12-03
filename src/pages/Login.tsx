import { useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react'
import { authErrorMessage, useAuth } from '../data/auth'
import { isFirebaseConfigured } from '../data/firebase'
import { LogoMark, Spinner } from '../components/ui'

type Mode = 'login' | 'register' | 'forgot'

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
)

export function LoginPage() {
  const auth = useAuth()
  const [mode, setMode] = useState<Mode>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; ok?: boolean } | null>(null)
  const [shake, setShake] = useState(0)

  const fail = (e: unknown) => {
    setMessage({ text: authErrorMessage(e) })
    setShake((s) => s + 1)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      if (mode === 'login') await auth.login(email.trim(), password)
      else if (mode === 'register') await auth.register(name.trim(), email.trim(), password)
      else {
        await auth.resetPassword(email.trim())
        setMessage({ text: 'Te enviamos un correo para restablecer la contraseña.', ok: true })
      }
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  async function google() {
    setBusy(true)
    setMessage(null)
    try {
      await auth.loginWithGoogle()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const go = (m: Mode) => {
    setMode(m)
    setMessage(null)
  }

  const titles: Record<Mode, [string, string]> = {
    login: ['Bienvenido a AlDía', 'Tus cuentas, cuotas y deudas, siempre al día.'],
    register: ['Crea tu cuenta', 'Empieza a organizar tu plata en un minuto.'],
    forgot: ['¿Olvidaste tu contraseña?', 'Te enviamos un enlace para crear una nueva.'],
  }

  return (
    <main className="login-page">
      <motion.section
        key={shake}
        className={`login-card${shake ? ' shake' : ''}`}
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <div className="login-brand">
          <LogoMark />
          <AnimatePresence mode="wait">
            <motion.div key={mode} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              <h1>{titles[mode][0]}</h1>
              <p>{titles[mode][1]}</p>
            </motion.div>
          </AnimatePresence>
        </div>

        {!isFirebaseConfigured && <div className="demo-badge">Modo demo: los datos se guardan solo en este navegador</div>}

        <form className="auth-form" onSubmit={submit}>
          <AnimatePresence initial={false}>
            {mode === 'register' && (
              <motion.label key="name" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                Nombre
                <span className="input-icon">
                  <User />
                  <input autoComplete="name" placeholder="¿Cómo te llamas?" value={name} onChange={(e) => setName(e.target.value)} required />
                </span>
              </motion.label>
            )}
          </AnimatePresence>
          <label>
            Correo electrónico
            <span className="input-icon">
              <Mail />
              <input type="email" autoComplete="email" placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </span>
          </label>
          {mode !== 'forgot' && (
            <label>
              Contraseña
              <span className="input-icon">
                <Lock />
                <input
                  type={show ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  placeholder={mode === 'register' ? 'Mínimo 6 caracteres' : '••••••••'}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button type="button" className="eye" aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setShow((s) => !s)}>
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </label>
          )}
          {mode === 'login' && <button type="button" className="link auth-forgot" onClick={() => go('forgot')}>¿Olvidaste tu contraseña?</button>}

          <button className="btn-dark" disabled={busy}>
            {busy ? <Spinner /> : mode === 'login' ? 'Iniciar sesión' : mode === 'register' ? 'Crear cuenta' : 'Enviar enlace'}
          </button>

          {mode !== 'forgot' && (
            <>
              <div className="divider">o</div>
              <button type="button" className="btn-google" disabled={busy} onClick={google}><GoogleIcon /> Continuar con Google</button>
            </>
          )}
        </form>

        <p className={`auth-message${message?.ok ? ' ok' : ''}`} role="alert">{message?.text}</p>

        <p className="auth-switch">
          {mode === 'login' ? (
            <>¿No tienes cuenta? <button className="link" onClick={() => go('register')}>Regístrate</button></>
          ) : (
            <>¿Ya tienes cuenta? <button className="link" onClick={() => go('login')}>Inicia sesión</button></>
          )}
        </p>
      </motion.section>
    </main>
  )
}
