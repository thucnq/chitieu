import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import expectedRaw from '../golden/expected.yaml?raw'
import {
  CATEGORY_NAME,
  CHI_CATEGORIES,
  computeExpected,
  computeMonth,
  generate,
  THU_CATEGORIES,
  vnDate,
} from '../golden/generate'
import { sodu } from '../thunhap/helpers'
import {
  ask,
  clockAtEndOf,
  expected,
  golden,
  parseThang,
  REPORT_MONTHS,
  reportOf,
  sum,
  thangOf,
  useGolden,
} from './helpers'
import { setNow } from '../ghichi/helpers'
import type { MonthReport } from '../baocao/helpers'

const NAMES = { chong: 'Chồng', vo: 'Vợ' }
const mm = (m: string): string => `${m.slice(5)}/${m.slice(0, 4)}`

/** Non-zero entries only: the bot lists just the people / categories that spent. */
function nonZero(r: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(r).filter(([, v]) => v !== 0))
}
function reportByCategory(r: MonthReport): Record<string, number> {
  return Object.fromEntries(r.expenseByCategory.map((c) => [c.name, c.amount]))
}
function reportByPerson(r: MonthReport): Record<string, number> {
  return nonZero(Object.fromEntries(r.expenseBySpender.map((p) => [p.name, p.amount])))
}

describe('inv: số dư, các cách chia, Telegram = web', () => {
  useGolden()

  it('AC-INV-01: golden dataset cố định theo seed, đủ phủ (6 tháng, 2 người, mọi danh mục, xoá mềm, hoàn tác, nhập muộn, biên ngày) và khớp expected.yaml', () => {
    const again = generate()
    expect(again).toEqual(golden)
    expect(computeExpected(golden)).toEqual(parse(expectedRaw))

    const months = new Set(golden.txns.filter((t) => t.date >= '2025-07-01').map((t) => t.date.slice(0, 7)))
    expect(months.size).toBeGreaterThanOrEqual(6)
    expect(new Set(golden.txns.map((t) => t.spender))).toEqual(new Set(['1001', '1002']))
    const cats = new Set(golden.txns.map((t) => t.category))
    for (const c of [...CHI_CATEGORIES, ...THU_CATEGORIES]) expect(cats.has(c), c).toBe(true)
    expect(golden.templates.length).toBeGreaterThanOrEqual(2)
    expect(golden.txns.some((t) => t.occurrenceId !== null)).toBe(true)
    expect(golden.txns.some((t) => t.deletedAt !== null)).toBe(true)
    expect(golden.txns.some((t) => t.undone && t.deletedAt === null)).toBe(true)
    expect(golden.txns.some((t) => t.tags.includes('late') && t.createdAt > Date.parse(`${t.date}T00:00:00Z`) + 2 * 86_400_000)).toBe(true)
    const boundary = golden.txns.filter((t) => t.tags.includes('boundary'))
    expect(boundary.some((t) => new Date(t.createdAt).toISOString() === '2025-12-31T17:00:00.000Z' && t.date === '2026-01-01')).toBe(true)
    expect(boundary.some((t) => new Date(t.createdAt).toISOString() === '2025-12-31T16:59:59.000Z' && t.date === '2025-12-31')).toBe(true)
    for (const t of boundary) expect(vnDate(t.createdAt)).toBe(t.date)
    expect(golden.txns.length).toBeLessThanOrEqual(500)
    expect(expected.counts.transactions).toBe(golden.txns.length)
  })

  it('AC-INV-01: API báo cáo trả số dư cuối tháng (tháng hiện tại: hôm nay) đúng công thức và khớp expected.yaml', async () => {
    for (const m of REPORT_MONTHS) {
      const r = await reportOf(m)
      const want = expected.months[m]!
      expect(r.asOfDate, m).toBe(want.asOfDate)
      expect(r.openingBalanceSet).toBe(true)
      expect(r.balance, m).toBe(want.balance)
    }
  }, 60_000)

  it('AC-INV-02: tổng chi = Σ danh mục = Σ người = Σ ngày = luỹ kế ngày cuối = cố định + linh hoạt; tổng thu = Σ thu theo danh mục; khớp expected.yaml', async () => {
    for (const m of REPORT_MONTHS) {
      const r = await reportOf(m)
      const want = expected.months[m]!
      expect(r.expense, m).toBe(want.expense)
      expect(sum(r.expenseByCategory.map((c) => c.amount)), `${m} Σ danh mục`).toBe(r.expense)
      expect(sum(r.expenseBySpender.map((c) => c.amount)), `${m} Σ người`).toBe(r.expense)
      expect(sum(r.byDay.map((d) => d.expense)), `${m} Σ ngày`).toBe(r.expense)
      expect(r.byDay.at(-1)?.cumulative, `${m} luỹ kế`).toBe(r.expense)
      expect(r.expenseFixed + r.expenseFlexible, `${m} cố định + linh hoạt`).toBe(r.expense)
      expect(r.income, m).toBe(want.income)
      expect(sum(r.incomeByCategory.map((c) => c.amount)), `${m} Σ thu`).toBe(r.income)
      expect(r.savings).toBe(r.income - r.expense)
      // and the same split as the independent arithmetic
      expect(r.expenseFixed, m).toBe(want.expenseFixed)
      expect(r.expenseFlexible, m).toBe(want.expenseFlexible)
      expect(Object.fromEntries(r.expenseByCategory.map((c) => [c.categoryId, c.amount])), m).toEqual(want.expenseByCategory)
      expect(Object.fromEntries(r.incomeByCategory.map((c) => [c.categoryId, c.amount])), m).toEqual(want.incomeByCategory)
      expect(r.expenseBySpender.map((p) => p.amount), m).toEqual([want.expenseBySpender.chong, want.expenseBySpender.vo])
      const days = Object.fromEntries(r.byDay.filter((d) => d.expense !== 0).map((d) => [d.date, d.expense]))
      expect(days, m).toEqual(want.byDay)
      expect(r.topExpenses.map((t) => t.amount), m).toEqual(want.topExpenseAmounts)
      // trend of the 6 months ending here
      for (const t of r.trend) {
        expect(t.income, `${m} trend ${t.month}`).toBe(expected.months[t.month]?.income)
        expect(t.expense, `${m} trend ${t.month}`).toBe(expected.months[t.month]?.expense)
      }
    }
  }, 60_000)

  it('AC-INV-03: /thang MM/YYYY, API báo cáo tháng và /sodu (tháng hiện tại) cho cùng tổng thu, tổng chi, chi theo danh mục, chi theo người', async () => {
    for (const m of REPORT_MONTHS) {
      const r = await reportOf(m)
      const t = await thangOf(m)
      expect(t.income, `${m} thu`).toBe(r.income)
      expect(t.expense, `${m} chi`).toBe(r.expense)
      expect(t.byCategory, `${m} danh mục`).toEqual(nonZero(reportByCategory(r)))
      expect(t.byPerson, `${m} người`).toEqual(reportByPerson(r))
      // the web numbers are the arithmetic numbers
      const want = computeMonth(golden, m)
      expect(t.income).toBe(want.income)
      expect(t.expense).toBe(want.expense)
      expect(t.byPerson).toEqual(nonZero({ [NAMES.chong]: want.expenseBySpender.chong, [NAMES.vo]: want.expenseBySpender.vo }))
      expect(t.byCategory).toEqual(
        nonZero(Object.fromEntries(Object.entries(want.expenseByCategory).map(([id, v]) => [CATEGORY_NAME[id] ?? id, v]))),
      )

      // /sodu with "today" inside the month: its month line is the same pair of totals
      setNow(clockAtEndOf(m))
      const s = await sodu('/sodu')
      expect(s.lines[1], m).toBe(`Tháng ${mm(m)}: Thu ${moneyText(r.income)} · Chi ${moneyText(r.expense)}`)
    }
  }, 120_000)

  it('AC-INV-03: [đóng AC-XEMNHANH-03] /thang và /thang MM/YYYY khớp API báo cáo, tách cố định / linh hoạt', async () => {
    const cur = await ask('/thang') // clock = 16/01/2026
    const curText = parseThang(cur.text)
    const rc = await reportOf('2026-01')
    expect(cur.text.startsWith('Tháng 01/2026:')).toBe(true)
    expect(curText.income).toBe(rc.income)
    expect(curText.expense).toBe(rc.expense)
    expect(curText.fixed).toBe(rc.expenseFixed)
    expect(curText.flexible).toBe(rc.expenseFlexible)
    expect(curText.byCategory).toEqual(nonZero(reportByCategory(rc)))
    expect(curText.byPerson).toEqual(reportByPerson(rc))

    for (const m of ['2025-11', '2025-12']) {
      const r = await reportOf(m)
      const t = await thangOf(m)
      expect(t.fixed, m).toBe(r.expenseFixed)
      expect(t.flexible, m).toBe(r.expenseFlexible)
      expect((t.fixed ?? 0) + (t.flexible ?? 0)).toBe(t.expense)
    }
  }, 60_000)

  it('AC-INV-03: [đóng AC-CODINH-12] dòng "Cố định" của /thang bằng tổng chi cố định của API báo cáo, ở mọi tháng', async () => {
    for (const m of REPORT_MONTHS) {
      const r = await reportOf(m)
      const t = await thangOf(m)
      expect(t.fixed, `${m} Cố định`).toBe(r.expenseFixed)
      expect(t.fixed, m).toBe(expected.months[m]!.expenseFixed)
      expect(r.expenseFixed).toBeGreaterThan(0)
    }
  }, 60_000)
})

function moneyText(n: number): string {
  return `${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`
}
