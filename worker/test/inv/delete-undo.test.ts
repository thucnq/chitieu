import { describe, expect, it } from 'vitest'
import { computeMonth } from '../golden/generate'
import { db, pressCb, sendText, setNow, CHONG } from '../ghichi/helpers'
import { sodu } from '../thunhap/helpers'
import {
  ask,
  clockAtEndOf,
  expected,
  golden,
  moneyOf,
  parseHanmucPercents,
  parseThang,
  reportOf,
  useGolden,
} from './helpers'
import type { MonthReport } from '../baocao/helpers'

interface View {
  thang: string
  hanmuc: string
  sodu: string
  tim: string
  report: MonthReport
}

/** Everything the family can read about one month, through every interface. */
async function view(month: string, noteToken: string): Promise<View> {
  const [y, m] = month.split('-')
  const thang = await ask(`/thang ${m}/${y}`)
  const hm = await ask('/hanmuc')
  const s = await sodu('/sodu')
  const tim = await ask(`/tim ${noteToken}`)
  return { thang: thang.text, hanmuc: hm.text, sodu: s.text, tim: tim.text, report: await reportOf(month) }
}

describe('inv: xoá mềm và hoàn tác', () => {
  useGolden()

  it('AC-INV-04: xoá rồi hoàn tác giao dịch mẫu: sau xoá không còn trong tổng nào (Telegram, web, hạn mức, số dư, top 10, /tim), sau hoàn tác mọi tổng về như cũ', async () => {
    expect(expected.samples.length).toBeGreaterThanOrEqual(5)
    for (const sample of expected.samples) {
      const t = golden.txns.find((x) => x.code === sample.code)!
      const month = t.date.slice(0, 7)
      setNow(clockAtEndOf(month))
      const token = t.note.split(' ')[0]! // "n123": unique to this transaction

      const before = await view(month, token)
      expect(before.tim, `${sample.label} có trong /tim`).toContain(t.code)

      // xoá bằng nút Xoá (hỏi lại rồi xác nhận)
      const del = await pressCb(9001, `t:${t.id}:delok`, CHONG)
      expect(del.res.status).toBe(200)
      const after = await view(month, token)
      const want = computeMonth(golden, month, [t.code])

      // web
      expect(after.report.income, sample.label).toBe(want.income)
      expect(after.report.expense, sample.label).toBe(want.expense)
      expect(after.report.expenseFixed).toBe(want.expenseFixed)
      expect(after.report.expenseFlexible).toBe(want.expenseFlexible)
      expect(after.report.balance, `${sample.label} số dư web`).toBe(want.balance)
      expect(after.report.topExpenses.length).toBeLessThanOrEqual(10)
      expect(after.report.topExpenses.map((x) => x.shortCode)).not.toContain(t.code)
      expect(after.report.topExpenses.map((x) => x.amount)).toEqual(want.topExpenseAmounts)
      expect(Object.fromEntries(after.report.expenseByCategory.map((c) => [c.categoryId, c.amount]))).toEqual(want.expenseByCategory)
      expect(after.report.expenseBySpender.map((p) => p.amount)).toEqual([want.expenseBySpender.chong, want.expenseBySpender.vo])
      for (const b of after.report.budgets) {
        const w = want.budgets.find((x) => x.scope === b.scope)
        expect(b.spent, `${sample.label} hạn mức ${b.scope}`).toBe(w?.spent)
      }
      // Telegram
      const th = parseThang(after.thang)
      expect(th.income).toBe(want.income)
      expect(th.expense).toBe(want.expense)
      // /sodu counts every row of the fund, so compare the effect of the deletion itself
      const delta = moneyOf(after.sodu.split('\n')[0] ?? '') - moneyOf(before.sodu.split('\n')[0] ?? '')
      expect(delta, `${sample.label} /sodu đổi đúng bằng khoản đã xoá`).toBe(t.kind === 'chi' ? t.amount : -t.amount)
      expect(after.sodu).toContain(`Thu ${fmt(want.income)} · Chi ${fmt(want.expense)}`)
      expect(after.tim, `${sample.label} /tim sau xoá`).not.toContain(t.code)
      // hạn mức: % = Σ chi linh hoạt chưa xoá / hạn mức
      const pct = parseHanmucPercents(after.hanmuc)
      for (const b of want.budgets) {
        const name = b.scope === 'tong' ? 'Tổng' : after.report.budgets.find((x) => x.scope === b.scope)?.name
        if (!name) continue
        expect(Math.abs((pct[name] ?? -100) - (b.spent * 100) / b.amount), `${sample.label} % ${name}`).toBeLessThan(1)
      }

      // hoàn tác
      const undo = await sendText(`/hoantac ${t.code}`, { from: CHONG })
      expect(undo.res.status).toBe(200)
      const restored = await view(month, token)
      expect(restored.thang, `${sample.label} /thang`).toBe(before.thang)
      expect(restored.hanmuc, `${sample.label} /hanmuc`).toBe(before.hanmuc)
      expect(restored.sodu, `${sample.label} /sodu`).toBe(before.sodu)
      expect(restored.tim, `${sample.label} /tim`).toBe(before.tim)
      expect(restored.report, `${sample.label} báo cáo`).toEqual(before.report)
      const row = await db.prepare('SELECT deleted_at FROM txn WHERE id = ?').bind(t.id).first<{ deleted_at: number | null }>()
      expect(row?.deleted_at).toBeNull()
    }
  }, 600_000)
})

function fmt(n: number): string {
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`
}
