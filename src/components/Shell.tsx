import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { CalendarClock, ClipboardPaste, LayoutDashboard, LogOut, Menu, Plus, ReceiptText, Settings, Wallet } from 'lucide-react'
import { useAuth } from '../data/auth'
import { useData } from '../data/data'
import { useSheets } from './sheets'
import { LogoMark } from './ui'

const links = [
  { to: '/', label: 'Resumen', icon: LayoutDashboard },
  { to: '/movimientos', label: 'Movimientos', icon: ReceiptText },
  { to: '/compromisos', label: 'Compromisos', icon: CalendarClock },
  { to: '/cuentas', label: 'Cuentas', icon: Wallet },
  { to: '/ajustes', label: 'Ajustes', icon: Settings },
]

export function Shell() {
  const { user, logout } = useAuth()
  const { ledger } = useData()
  const sheets = useSheets()
  const location = useLocation()
  const [drawer, setDrawer] = useState(false)
  const review = ledger.movements.filter((m) => m.needsReview).length


  useEffect(() => setDrawer(false), [location.pathname])

  const initials = (user?.name || user?.email || '?').trim().slice(0, 1).toUpperCase()

  return (
    <div className="app">
      <aside className={`sidebar${drawer ? ' open' : ''}`}>
        <div className="sidebar-brand">
          <LogoMark size={40} />
          <div><strong>AlDía</strong><small>Tus finanzas al día</small></div>
        </div>
        <nav>
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.to === '/'} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="nav-active" className="nav-active-bg" transition={{ type: 'spring', damping: 30, stiffness: 380 }} />}
                  <l.icon /> {l.label}
                  {l.to === '/movimientos' && review > 0 && <span className="count">{review}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-actions">
          <button className="btn accent block" onClick={() => sheets.openMovement()}><Plus /> Nuevo movimiento</button>
          <button className="btn block sidebar-ghost" onClick={() => sheets.openPaste()}><ClipboardPaste /> Pegar mensaje</button>
        </div>
        <div className="sidebar-user">
          <span className="avatar">{initials}</span>
          <div className="who grow">
            <strong>{user?.name || 'Mi cuenta'}</strong>
            <span>{user?.demo ? 'Modo demo' : user?.email}</span>
          </div>
          <button className="icon-btn" aria-label="Cerrar sesión" title="Cerrar sesión" onClick={() => confirm('¿Cerrar sesión?') && logout()}><LogOut /></button>
        </div>
      </aside>
      <AnimatePresence>
        {drawer && <motion.div className="drawer-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />}
      </AnimatePresence>

      <div style={{ minWidth: 0 }}>
        <header className="mobile-top">
          <button className="icon-btn" aria-label="Abrir menú" onClick={() => setDrawer(true)}><Menu /></button>
          <strong style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}><LogoMark size={28} /> AlDía</strong>
          <button className="icon-btn" aria-label="Pegar mensaje" onClick={() => sheets.openPaste()}><ClipboardPaste /></button>
        </header>
        <main className="main">
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <nav className="bottom-nav">
        {links.slice(0, 2).map((l) => <BottomLink key={l.to} {...l} />)}
        <button className="fab" aria-label="Nuevo movimiento" onClick={() => sheets.openMovement()}><Plus /></button>
        {links.slice(2, 4).map((l) => <BottomLink key={l.to} {...l} />)}
      </nav>
    </div>
  )
}

function BottomLink({ to, label, icon: Icon }: { to: string; label: string; icon: typeof Plus }) {
  return <NavLink to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}><Icon />{label}</NavLink>
}

export function PageHead({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="head-actions">{children}</div>}
    </div>
  )
}
