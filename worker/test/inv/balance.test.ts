import { describe, expect, it } from 'vitest'
import { asOfOf, balanceAt, balanceDates } from '../golden/generate'
import { db, setNow } from '../ghichi/helpers'
import { sodu } from '../thunhap/helpers'
import { expected, golden, moneyOf, reportOf, useGolden } from './helpers'

/**
 * /sodu always means "today", so to read the balance at an earlier day D the data must look like it did at D.
 * The tests below cut the golden dataset back day by day (newest first, never restored): the state left
 * after each cut is a state the bot could really have been in (no transaction dated after "today").
 */
async function cutAfter(date: string): Promise<void> {
  await db.prepare('DELETE FROM txn WHERE txn_date > ?').bind(date).run()
}
const money = (n: number): string => `${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`

describe('inv: số dư tại từng ngày (dữ liệu cắt dần về quá khứ)', () => {
  useGolden()

  const dates = balanceDates().sort().reverse()
  const late = dates.filter((d) => d > '2025-11-30')
  const early = dates.filter((d) => d <= '2025-11-30')

  // Must stay the first test: it needs the golden rows dated after "today" that the later tests cut away.
  it('AC-INV-01: /sodu với giao dịch ghi ngày sau hôm nay (chèn thẳng vào D1) chỉ tính đến D: số dư và dòng thu/chi tháng không gồm các giao dịch đó', async () => {
    const d = '2025-11-15'
    const later = golden.txns.filter((t) => t.deletedAt === null && t.date > d)
    expect(later.length, 'golden có giao dịch dated sau D').toBeGreaterThan(100)
    setNow(`${d}T05:00:00Z`) // 12:00 giờ VN, hôm nay = 15/11/2025
    const r = await sodu('/sodu')
    expect(moneyOf(r.lines[0] ?? ''), 'số dư tại D, không gồm giao dịch sau D').toBe(expected.balanceAt[d])
    let thu = 0
    let chi = 0
    for (const t of golden.txns) {
      if (t.deletedAt !== null || !t.date.startsWith('2025-11') || t.date > d) continue
      if (t.kind === 'thu') thu += t.amount
      else chi += t.amount
    }
    expect(r.lines[1], 'dòng tháng chỉ đến D').toBe(`Tháng 11/2025: Thu ${money(thu)} · Chi ${money(chi)}`)
  }, 60_000)

  it('AC-INV-01: /sodu từ 16/01/2026 lùi đến 01/12/2025 bằng đầu kỳ + Σ thu - Σ chi chưa xoá có as_of_date <= txn_date <= D, khớp expected.yaml', async () => {
    for (const d of late) {
      await cutAfter(d)
      setNow(`${d}T05:00:00Z`) // 12:00 giờ VN
      const r = await sodu('/sodu')
      const want = expected.balanceAt[d]
      expect(want, d).toBeDefined()
      expect(moneyOf(r.lines[0] ?? ''), `/sodu ${d}`).toBe(want)
      expect(balanceAt(golden, d)).toBe(want)
      let manual = golden.opening.amount
      for (const t of golden.txns) {
        if (t.deletedAt === null && t.date >= golden.opening.asOf && t.date <= d) manual += t.kind === 'thu' ? t.amount : -t.amount
      }
      expect(manual, d).toBe(want)
    }
  }, 120_000)

  it('AC-INV-03: [đóng phần tháng 11 của AC-THUNHAP-07] báo cáo tháng đã qua = /sodu của ngày cuối tháng đó và không đổi khi sang tháng sau', async () => {
    const m = '2025-11'
    const want = expected.months[m]!
    await cutAfter('2025-11-30')
    setNow('2025-11-30T05:00:00Z') // tháng 11 là tháng hiện tại
    const s = await sodu('/sodu')
    expect(moneyOf(s.lines[0] ?? '')).toBe(want.balance)
    expect(s.lines[1]).toBe(`Tháng 11/2025: Thu ${money(want.income)} · Chi ${money(want.expense)}`)
    const during = await reportOf(m)
    expect(during.asOfDate).toBe('2025-11-30')
    expect(during.balance).toBe(moneyOf(s.lines[0] ?? ''))
    expect(during.income).toBe(want.income)
    expect(during.expense).toBe(want.expense)

    setNow('2025-12-10T05:00:00Z') // tháng 11 đã qua
    const past = await reportOf(m)
    expect(past.asOfDate).toBe('2025-11-30')
    expect(past.balance).toBe(want.balance)
    expect(past.income).toBe(want.income)
    expect(past.expense).toBe(want.expense)
    // /sodu now talks about December, but the balance of the fund did not move
    const dec = await sodu('/sodu')
    expect(dec.lines[1]).toBe('Tháng 12/2025: Thu 0 ₫ · Chi 0 ₫')
    expect(moneyOf(dec.lines[0] ?? '')).toBe(want.balance)
  }, 60_000)

  it('AC-INV-01: /sodu lùi tiếp từ 30/11/2025 về 01/07/2025 (ngày đầu kỳ) khớp expected.yaml và báo cáo cuối tháng', async () => {
    for (const d of early) {
      await cutAfter(d)
      setNow(`${d}T05:00:00Z`)
      const r = await sodu('/sodu')
      expect(moneyOf(r.lines[0] ?? ''), `/sodu ${d}`).toBe(expected.balanceAt[d])
      expect(balanceAt(golden, d)).toBe(expected.balanceAt[d])
      if (d === asOfOf(d.slice(0, 7))) {
        // month end: the report gives the same number
        expect((await reportOf(d.slice(0, 7))).balance, d).toBe(expected.balanceAt[d])
      }
    }
  }, 120_000)
})
