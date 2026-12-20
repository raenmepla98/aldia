import { motion } from 'motion/react'
import { Eye, EyeOff, Plus, Wallet } from 'lucide-react'
import type { Account } from '../lib/types'
import { accountTypeLabel } from '../lib/types'
import { money, startOfMonth } from '../lib/money'
import { useData } from '../data/data'
import { useSheets } from '../components/sheets'
import { accountIcon } from '../components/rows'
import { AnimatedMoney, Empty, ListSkeleton, Progress, listItem } from '../components/ui'
import { PageHead } from '../components/Shell'
import { useHiddenBalances } from '../components/accountPrivacy'
import { BankIcon } from '../components/BankIcon'

export function AccountsPage() {
  const { ledger, loading } = useData()
  const sheets = useSheets()
  const { hidden, toggle } = useHiddenBalances()
  const showMoney = (value: number) => hidden ? '••••••' : money(value)
  const own = ledger.accounts.filter((a) => !ledger.isCredit(a))
  const credit = ledger.creditCards
  const cash = own.reduce((s, a) => s + ledger.balance(a), 0)
  const debt = credit.reduce((s, a) => s + ledger.debt(a), 0)
  const month = startOfMonth(Date.now())

  const row = (a: Account) => {
    const Icon = accountIcon(a)
    const isCredit = ledger.isCredit(a)
    const gmf = ledger.gmfPaid(a, month)
    const bal = ledger.balance(a)
    return (
      <motion.button key={a.id} layout {...listItem} className="row" onClick={() => sheets.openAccount(a)}>
        <BankIcon account={a} fallback={Icon} />
        <span className="grow">
          <div className="title">{ledger.displayName(a)}</div>
          <div className="sub">{[accountTypeLabel[a.type], a.lastDigits && `*${a.lastDigits}`, !hidden && gmf > 0 && `4x1000 del mes ${money(gmf)}`].filter(Boolean).join(' · ')}</div>
          {!hidden && isCredit && a.creditLimit > 0 && <Progress value={Math.min(1, ledger.debt(a) / a.creditLimit)} />}
        </span>
        <span className="end">
          {isCredit ? (
            <>
              <div className="amount" style={{ color: ledger.debt(a) > 0 ? 'var(--red)' : undefined }}>{showMoney(ledger.debt(a))}</div>
              {a.creditLimit > 0 && <div className="hint">Disponible {showMoney(ledger.available(a))}</div>}
            </>
          ) : (
            <div className="amount" style={{ color: bal < 0 ? 'var(--red)' : undefined }}>{showMoney(bal)}</div>
          )}
        </span>
      </motion.button>
    )
  }

  return (
    <>
      <PageHead title="Cuentas" subtitle="Toca una cuenta para ajustar su saldo.">
        <button className="btn" onClick={toggle}>{hidden ? <Eye /> : <EyeOff />} {hidden ? 'Mostrar saldos' : 'Ocultar saldos'}</button>
        <button className="btn primary" onClick={() => sheets.openAccount(null)}><Plus /> Nueva cuenta</button>
      </PageHead>
      <div className="stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: '1.4rem' }}>
        <div className="card stat"><div className="label">Dinero en cuentas</div><div className="value">{hidden ? '••••••' : <AnimatedMoney value={cash} />}</div></div>
        <div className="card stat"><div className="label">Deuda en tarjetas y créditos</div><div className="value" style={{ color: debt ? 'var(--red)' : undefined }}>{hidden ? '••••••' : <AnimatedMoney value={debt} />}</div></div>
      </div>
      {loading ? <ListSkeleton rows={4} /> : ledger.accounts.length === 0 ? (
        <div className="card"><Empty icon={Wallet} title="Sin cuentas" text="Agrega tu cuenta de nómina, Nequi o tarjeta." /></div>
      ) : (
        <div className="grid-2">
          <section className="section">
            <div className="section-head"><span>Cuentas y efectivo</span><span className="total num">{showMoney(cash)}</span></div>
            <div className="card list">{own.length ? own.map(row) : <Empty icon={Wallet} title="Sin cuentas" />}</div>
          </section>
          <section className="section">
            <div className="section-head"><span>Tarjetas y créditos</span><span className="total num">{showMoney(debt)}</span></div>
            <div className="card list">{credit.length ? credit.map(row) : <Empty icon={Wallet} title="Sin tarjetas" />}</div>
          </section>
        </div>
      )}
    </>
  )
}
