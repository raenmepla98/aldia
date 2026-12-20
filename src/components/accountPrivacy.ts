import { useSyncExternalStore } from 'react'

const key = 'aldia:hide-balances'
const subscribe = (callback: () => void) => {
  window.addEventListener('aldia:balance-visibility', callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener('aldia:balance-visibility', callback)
    window.removeEventListener('storage', callback)
  }
}
export function useHiddenBalances() {
  const hidden = useSyncExternalStore(subscribe, () => localStorage.getItem(key) === '1')
  const toggle = () => {
    localStorage.setItem(key, hidden ? '0' : '1')
    window.dispatchEvent(new Event('aldia:balance-visibility'))
  }
  return { hidden, toggle }
}
