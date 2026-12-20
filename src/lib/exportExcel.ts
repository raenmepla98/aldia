import type { Ledger } from './finance'
import { movementRows, commitmentRows, type Cell } from './exportRows'
import { accountTypeLabel } from './types'

export async function downloadExcel(ledger: Ledger) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const exportedAt = new Date()
  workbook.created = exportedAt
  workbook.title = 'Conciliación AlDía'

  const addSheet = (name: string, rows: Cell[][], numericColumns: number[] = []) => {
    const sheet = workbook.addWorksheet(name)
    sheet.addRows(rows)
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: rows[0].length } }
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF164E63' } }
    sheet.columns.forEach((column, index) => {
      const width = rows.reduce((max, row) => Math.max(max, String(row[index] ?? '').length), 0)
      column.width = Math.min(55, Math.max(14, width + 2))
      if (numericColumns.includes(index + 1)) column.numFmt = '#,##0.00;[Red]-#,##0.00'
    })
  }

  addSheet('Movimientos', movementRows(ledger), [5, 6])
  addSheet('Compromisos', commitmentRows(ledger), [6, 7, 9, 10])
  addSheet('Cuentas', [
    ['Nombre', 'Banco', 'Tipo', 'Saldo inicial registrado', 'Saldo actual', 'Deuda bancaria', 'ID'],
    ...ledger.accounts.map((a): Cell[] => [a.name, a.bank, accountTypeLabel[a.type], a.initialBalance,
      ledger.balance(a), ledger.debt(a), a.id]),
  ], [4, 5, 6])

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([new Uint8Array(buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `aldia-conciliacion-${exportedAt.toISOString().replace(/[:.]/g, '-')}.xlsx`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
