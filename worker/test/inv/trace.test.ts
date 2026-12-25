import { describe, expect, it } from 'vitest'
import { allRows, REPORT_MONTHS, reportOf, sum, useGolden } from './helpers'

describe('inv: mọi con số truy được tới dòng', () => {
  useGolden()

  it('AC-INV-12: mỗi ô số của báo cáo tháng (danh mục, người, ngày, cố định / linh hoạt, thu) bằng tổng các dòng của bảng chi tiết lọc tương ứng', async () => {
    let cells = 0
    for (const m of REPORT_MONTHS) {
      const r = await reportOf(m)

      // tổng thu / tổng chi: toàn bộ bảng chi tiết của tháng
      const all = await allRows(m)
      expect(sum(all.items.filter((t) => t.kind === 'thu').map((t) => t.amount)), `${m} Σ thu`).toBe(r.income)
      expect(sum(all.items.filter((t) => t.kind === 'chi').map((t) => t.amount)), `${m} Σ chi`).toBe(r.expense)
      expect(all.totalIncome, `${m} totalIncome`).toBe(r.income)
      expect(all.totalExpense, `${m} totalExpense`).toBe(r.expense)
      expect(all.items.length).toBe(all.total)
      cells += 2

      // chi theo danh mục và thu theo danh mục
      for (const c of r.expenseByCategory) {
        const rows = await allRows(m, { category: c.categoryId })
        expect(sum(rows.items.map((t) => t.amount)), `${m} chi ${c.categoryId}`).toBe(c.amount)
        expect(rows.items.every((t) => t.kind === 'chi' && t.categoryId === c.categoryId)).toBe(true)
        cells++
      }
      for (const c of r.incomeByCategory) {
        const rows = await allRows(m, { category: c.categoryId })
        expect(sum(rows.items.map((t) => t.amount)), `${m} thu ${c.categoryId}`).toBe(c.amount)
        cells++
      }

      // chi theo người
      for (const p of r.expenseBySpender) {
        const rows = await allRows(m, { spender: p.role, type: 'chi' })
        expect(sum(rows.items.map((t) => t.amount)), `${m} chi ${p.role}`).toBe(p.amount)
        cells++
      }

      // cố định / linh hoạt
      const fixed = await allRows(m, { type: 'co_dinh' })
      const flexible = await allRows(m, { type: 'linh_hoat' })
      expect(sum(fixed.items.map((t) => t.amount)), `${m} cố định`).toBe(r.expenseFixed)
      expect(fixed.items.every((t) => t.fixed && t.kind === 'chi')).toBe(true)
      expect(sum(flexible.items.map((t) => t.amount)), `${m} linh hoạt`).toBe(r.expenseFlexible)
      expect(flexible.items.every((t) => !t.fixed && t.kind === 'chi')).toBe(true)
      cells += 2

      // chi theo ngày: bảng chi tiết (chi) gom theo ngày của dòng
      const chi = await allRows(m, { type: 'chi' })
      const byDate = new Map<string, number>()
      for (const t of chi.items) byDate.set(t.date, (byDate.get(t.date) ?? 0) + t.amount)
      for (const d of r.byDay) {
        expect(byDate.get(d.date) ?? 0, `${m} ngày ${d.date}`).toBe(d.expense)
        cells++
      }
      // luỹ kế đến ngày cuối = tổng các dòng
      expect(r.byDay.at(-1)?.cumulative).toBe(sum(chi.items.map((t) => t.amount)))
      expect(chi.totalExpense).toBe(r.expense)

      // đã tiêu của hạn mức = Σ dòng chi linh hoạt của danh mục (hoặc của mọi danh mục với hạn mức tổng)
      for (const b of r.budgets) {
        const rows = b.categoryId ? await allRows(m, { category: b.categoryId, type: 'linh_hoat' }) : flexible
        expect(sum(rows.items.map((t) => t.amount)), `${m} hạn mức ${b.scope}`).toBe(b.spent)
        cells++
      }

      // top 10: mỗi dòng có thật trong bảng chi tiết, cùng số tiền
      const byId = new Map(all.items.map((t) => [t.id, t]))
      for (const t of r.topExpenses) {
        expect(byId.get(t.id)?.amount, `${m} top ${t.shortCode}`).toBe(t.amount)
        cells++
      }
    }
    expect(cells).toBeGreaterThan(400)
  }, 600_000)
})
