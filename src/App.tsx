import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './data/auth'
import { DataProvider } from './data/data'
import { SheetsProvider } from './components/sheets'
import { Shell } from './components/Shell'
import { LogoMark, Spinner } from './components/ui'
import { LoginPage } from './pages/Login'
import { HomePage } from './pages/Home'
import { MovementsPage } from './pages/Movements'
import { CommitmentListPage, CommitmentsPage } from './pages/Commitments'
import { AccountsPage } from './pages/Accounts'
import { SettingsPage } from './pages/Settings'

export default function App() {
  const { user, ready } = useAuth()
  if (!ready) {
    return (
      <div className="splash">
        <LogoMark />
        <Spinner />
      </div>
    )
  }
  if (!user) return <LoginPage />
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
