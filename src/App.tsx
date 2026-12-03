import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './data/auth'
import { DataProvider } from './data/data'
import { SheetsProvider } from './components/sheets'
import { Shell } from './components/Shell'
import { LogoMark, Spinner } from './components/ui'

// Cada sección se descarga solo cuando se abre.
const LoginPage = lazy(() => import('./pages/Login').then((m) => ({ default: m.LoginPage })))
const HomePage = lazy(() => import('./pages/Home').then((m) => ({ default: m.HomePage })))
const MovementsPage = lazy(() => import('./pages/Movements').then((m) => ({ default: m.MovementsPage })))
const CommitmentsPage = lazy(() => import('./pages/Commitments').then((m) => ({ default: m.CommitmentsPage })))
const CommitmentListPage = lazy(() => import('./pages/Commitments').then((m) => ({ default: m.CommitmentListPage })))
const AccountsPage = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.AccountsPage })))
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })))

function Splash() {
  return (
    <div className="splash">
      <LogoMark />
      <Spinner />
    </div>
  )
}

export default function App() {
  const { user, ready } = useAuth()
  if (!ready) return <Splash />
  if (!user) {
    return (
      <Suspense fallback={<Splash />}>
        <LoginPage />
      </Suspense>
    )
  }
  return (
    <DataProvider key={user.uid}>
      <BrowserRouter>
        <SheetsProvider>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<HomePage />} />
              <Route path="movimientos" element={<MovementsPage />} />
              <Route path="compromisos" element={<CommitmentsPage />} />
              <Route path="compromisos/lista/:key" element={<CommitmentListPage />} />
              <Route path="cuentas" element={<AccountsPage />} />
              <Route path="ajustes" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </SheetsProvider>
      </BrowserRouter>
    </DataProvider>
  )
}
