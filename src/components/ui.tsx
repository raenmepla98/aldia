import { createContext, useContext, useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react'
import {
  ArrowDownCircle, Banknote, BookOpen, Car, CheckCircle2, CircleEllipsis, Clapperboard, CreditCard, HeartPulse,
  Home, Laptop, PlusCircle, ShoppingBag, ShoppingCart, Tag, UserCheck, Users, Utensils, X, XCircle, Zap,
  Baby, Briefcase, Bus, Coffee, Droplets, Dumbbell, Flame, Fuel, Gamepad2, Gift, GraduationCap, Music, PawPrint,
  PiggyBank, Pill, Plane, Scissors, Shirt, Smartphone, TrendingUp, Wifi, Wrench,
  type LucideIcon,
} from 'lucide-react'
import { formatDigits, money } from '../lib/money'

// MARK: Marca

/** Logo de AlDía: el mismo ícono de la pantalla de inicio del celular. */
export function LogoMark({ size }: { size?: number }) {
  return (
    <div className="logo-mark" style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      <img src="/icon-192.png" alt="" width={192} height={192} draggable={false} />
    </div>
  )
}

// MARK: Carga

export const Spinner = ({ large }: { large?: boolean }) => <span className={`spinner${large ? ' lg' : ''}`} role="status" aria-label="Cargando" />

export const Skeleton = ({ h = 16, w = '100%', r }: { h?: number; w?: number | string; r?: number }) => (
  <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} />
)

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="card list">
      {Array.from({ length: rows }).map((_, i) => (
        <div className="row" key={i}>
          <Skeleton h={38} w={38} r={12} />
          <div className="grow" style={{ display: 'grid', gap: 6 }}>
            <Skeleton h={13} w="55%" />
            <Skeleton h={11} w="35%" />
          </div>
          <Skeleton h={14} w={70} />
        </div>
      ))}
    </div>
  )
}

// MARK: Números animados

export function AnimatedMoney({ value }: { value: number }) {
  const mv = useMotionValue(value)
  const text = useTransform(mv, (v) => money(Math.round(v)))
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      mv.set(value)
      return
    }
    const c = animate(mv, value, { duration: 0.6, ease: [0.2, 0.8, 0.2, 1] })
    return () => c.stop()
  }, [value, mv])
  return <motion.span className={`num${value < 0 ? ' negative-value' : ''}`}>{text}</motion.span>
}

// MARK: Hoja (modal en escritorio, deslizable desde abajo en celular)

/**
 * En celular el teclado tapa la parte de abajo de la pantalla sin cambiar su tamaño. Esto devuelve el espacio que
 * de verdad queda visible (visualViewport) para que la hoja se ubique justo encima del teclado.
 */
function useKeyboardSpace(active: boolean) {
  const [space, setSpace] = useState<{ bottom: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return
    const update = () => {
      const bottom = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop))
      setSpace({ bottom, height: vv.height })
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [active])
  return space
}

const isMobile = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 700px)').matches
/** En pantallas táctiles no se abre el teclado solo al mostrar un formulario: lo abre la persona al tocar el campo. */
export const canAutoFocus = () => typeof window !== 'undefined' && !window.matchMedia('(pointer: coarse)').matches

/**
 * Bloquea el scroll de la página mientras haya alguna hoja abierta. Lleva la cuenta de las hojas
 * abiertas: antes cada hoja guardaba y restauraba el valor anterior, y con dos hojas a la vez
 * (ej. pagar desde un compromiso) podía quedar bloqueado para siempre.
 */
let scrollLocks = 0
function lockScroll() {
  if (scrollLocks++ === 0) document.body.style.overflow = 'hidden'
  let done = false
  return () => {
    if (done) return
    done = true
    if (--scrollLocks <= 0) {
      scrollLocks = 0
      document.body.style.overflow = ''
    }
  }
}

export function Sheet({
  open, title, onClose, children, footer,
}: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', onKey)
    const unlock = lockScroll()
    return () => {
      window.removeEventListener('keydown', onKey)
      unlock()
    }
  }, [open])

  const mobile = isMobile()
  const space = useKeyboardSpace(open && mobile)
  const keyboardOpen = !!space && space.bottom > 80

  // Al tocar un campo, llevarlo al centro de lo que queda visible (cuando el teclado termina de subir).
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    if (!mobile || !t.matches('input, textarea, select')) return
    setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320)
  }

  const fit = mobile && space ? { bottom: space.bottom, maxHeight: space.height - (keyboardOpen ? 8 : space.height * 0.06) } : undefined

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="sheet-backdrop" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.div
            className={`sheet${keyboardOpen ? ' keyboard' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            style={fit}
            onFocus={onFocus}
            initial={mobile ? { y: '100%' } : { opacity: 0, scale: 0.96, x: '-50%', y: '-46%' }}
            animate={mobile ? { y: 0 } : { opacity: 1, scale: 1, x: '-50%', y: '-50%' }}
            exit={mobile ? { y: '100%' } : { opacity: 0, scale: 0.96, x: '-50%', y: '-46%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
          >
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h2>{title}</h2>
              <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><X /></button>
            </div>
            <div className="sheet-body">{children}</div>
            {footer && <div className="sheet-foot">{footer}</div>}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

// MARK: Avisos

interface Toast { id: number; text: string; error?: boolean }
const ToastContext = createContext<(text: string, error?: boolean) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const show = (text: string, error?: boolean) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, error }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600)
  }
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} className={`toast${t.error ? ' error' : ''}`}
              initial={{ opacity: 0, y: 16, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}>
              {t.error ? <XCircle /> : <CheckCircle2 />} {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)

// MARK: Controles

/** Teclado numérico y separador de miles en vivo: "4000" → "4.000". */
export function MoneyInput({
  value, onChange, big, placeholder = '0', autoFocus, id,
}: { value: number | null; onChange: (v: number | null) => void; big?: boolean; placeholder?: string; autoFocus?: boolean; id?: string }) {
  const digits = value === null || value === 0 ? '' : String(Math.round(value))
  return (
    <div className="money-wrap">
      <input
        id={id}
        className={`control num${big ? ' big' : ''}`}
        inputMode="numeric"
        autoFocus={autoFocus && canAutoFocus()}
        placeholder={placeholder}
        value={formatDigits(digits)}
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, '').slice(0, 15)
          onChange(d ? Number(d) : null)
        }}
      />
      <span className={`prefix${big ? ' big' : ''}`}>$</span>
    </div>
  )
}

export function Segmented<T extends string>({
  value, options, onChange, layoutId,
}: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; layoutId: string }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {value === o.value && <motion.div layoutId={layoutId} className="seg-bg" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export const Switch = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)} />
)

export function ToggleRow({ label, on, onChange, hint }: { label: string; on: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <div className="field-row">
      <span>
        {label}
        {hint && <><br /><small style={{ color: 'var(--muted)', fontSize: '.78rem' }}>{hint}</small></>}
      </span>
      <Switch on={on} onChange={onChange} label={label} />
    </div>
  )
}

export function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label="Menos">−</button>
      <span className="num">{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label="Más">+</button>
    </div>
  )
}

export function Progress({ value, done }: { value: number; done?: boolean }) {
  return (
    <div className={`progress${done ? ' done' : ''}`}>
      <motion.div initial={{ width: 0 }} animate={{ width: `${Math.round(value * 100)}%` }} transition={{ duration: 0.6, ease: 'easeOut' }} />
    </div>
  )
}

export function Dropdown({ label, children, disabled }: { label: ReactNode; children: (close: () => void) => ReactNode; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="btn block" disabled={disabled} onClick={() => setOpen((o) => !o)}>{label}</button>
      <AnimatePresence>
        {open && (
          <motion.div className="menu-list" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.15 }}>
            {children(() => setOpen(false))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function Empty({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon />
      <strong>{title}</strong>
      {text && <span style={{ fontSize: '.88rem' }}>{text}</span>}
      {action}
    </div>
  )
}

// MARK: Íconos de categorías

export const categoryIcons: Record<string, LucideIcon> = {
  home: Home, 'shopping-cart': ShoppingCart, zap: Zap, car: Car, utensils: Utensils, 'heart-pulse': HeartPulse,
  clapperboard: Clapperboard, 'shopping-bag': ShoppingBag, 'book-open': BookOpen, users: Users, laptop: Laptop,
  'credit-card': CreditCard, 'circle-ellipsis': CircleEllipsis, banknote: Banknote, 'arrow-down-circle': ArrowDownCircle,
  tag: Tag, 'user-check': UserCheck, 'plus-circle': PlusCircle,
  fuel: Fuel, bus: Bus, plane: Plane, coffee: Coffee, shirt: Shirt, gift: Gift, 'paw-print': PawPrint, baby: Baby,
  dumbbell: Dumbbell, pill: Pill, 'graduation-cap': GraduationCap, smartphone: Smartphone, wifi: Wifi,
  droplets: Droplets, flame: Flame, wrench: Wrench, scissors: Scissors, 'gamepad-2': Gamepad2, music: Music,
  briefcase: Briefcase, 'piggy-bank': PiggyBank, 'trending-up': TrendingUp,
}

export function CategoryIcon({ name }: { name?: string }) {
  const Icon = (name && categoryIcons[name]) || Tag
  return <Icon />
}

/** Botón con el ícono actual; al tocarlo muestra la cuadrícula de íconos para elegir. */
export function IconPicker({ value, onChange, className = 'row-icon', up }: { value: string; onChange: (icon: string) => void; className?: string; up?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="icon-picker" ref={ref}>
      <button type="button" className={`${className} icon-choice`} aria-label="Cambiar ícono" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <CategoryIcon name={value} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className={`icon-grid${up ? ' up' : ''}`} role="listbox" aria-label="Íconos"
            initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.97 }} transition={{ duration: 0.15 }}>
            {Object.entries(categoryIcons).map(([key, Icon]) => (
              <button key={key} type="button" role="option" aria-selected={key === value} aria-label={key}
                className={key === value ? 'on' : ''} onClick={() => { onChange(key); setOpen(false) }}>
                <Icon />
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Lista con entrada animada de cada fila. */
export const listItem = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, height: 0 },
  transition: { duration: 0.22 },
}
