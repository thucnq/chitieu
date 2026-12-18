// Card texts and number/date formatting for the bot (Vietnamese UI).
import type { Kind } from '../parser/parse'

const VN_OFFSET_MS = 7 * 60 * 60 * 1000

/** VN calendar day of an instant, 'YYYY-MM-DD'. */
export function vnDate(now: number): string {
  return new Date(now + VN_OFFSET_MS).toISOString().slice(0, 10)
}

/** 'YYYY-MM-DD' shifted by whole days. */
export function addDays(isoDay: string, days: number): string {
  const ms = Date.parse(`${isoDay}T00:00:00Z`) + days * 86_400_000
  return new Date(ms).toISOString().slice(0, 10)
}

export function ddmm(isoDay: string): string {
  return `${isoDay.slice(8, 10)}/${isoDay.slice(5, 7)}`
}

/** 30000 -> '30.000 ₫' */
export function money(amount: number): string {
  return `${amount.toLocaleString('de-DE')} ₫`
}

/** Short budget form: 2100000 -> '2,1tr', 3000000 -> '3tr', 450000 -> '450k'. */
export function shortMoney(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) {
    const tr = Math.round(amount / 100_000) / 10
    return `${String(tr).replace('.', ',')}tr`
  }
  return `${Math.round(amount / 1000)}k`
}

export interface CardData {
  kind: Kind
  amount: number
  categoryName: string
  spenderId: string
  enteredById: string
  txnDate: string
  note: string | null
}

/** "Chi · 30.000 ₫ · Đi chợ · Người chi: Chồng · Ngày 16/12 · Ghi chú: rau" */
export function cardSummary(d: CardData, nameOf: (memberId: string) => string): string {
  const parts = [
    d.kind === 'chi' ? 'Chi' : 'Thu',
    money(d.amount),
    d.categoryName,
    `${d.kind === 'chi' ? 'Người chi' : 'Người nhận'}: ${nameOf(d.spenderId)}`,
  ]
  if (d.spenderId !== d.enteredById) parts.push(`Người nhập: ${nameOf(d.enteredById)}`)
  parts.push(`Ngày ${ddmm(d.txnDate)}`)
  if (d.note) parts.push(`Ghi chú: ${d.note}`)
  return parts.join(' · ')
}

/** "Đi chợ: 2,1tr / 3tr · 70%" */
export function budgetLine(categoryName: string, spent: number, limit: number): string {
  return `${categoryName}: ${shortMoney(spent)} / ${shortMoney(limit)} · ${Math.round((spent / limit) * 100)}%`
}
