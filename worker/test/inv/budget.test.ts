import { describe, expect, it } from 'vitest'
import { budgetAmount, computeMonth } from '../golden/generate'
import { CHONG, lastOf, makeCard, pressCb, setNow } from '../ghichi/helpers'
import { ask, clockAtEndOf, expected, golden, parseHanmucPercents, REPORT_MONTHS, reportOf, useGolden } from './helpers'

describe('inv: hạn mức nhất quán', () => {
  useGolden()

  it('AC-INV-11: % đã tiêu ở thẻ "Đã lưu", /hanmuc và API báo cáo cùng bằng Σ chi linh hoạt chưa xoá của danh mục trong tháng / hạn mức', async () => {
    let lines = 0
    for (const m of REPORT_MONTHS) {
      setNow(clockAtEndOf(m)) // "hôm nay" nằm trong tháng m, nên /hanmuc và thẻ nói về tháng m

      // 1. thẻ "Đã lưu" của một khoản chi Đi chợ (khoản này cũng tính vào tháng)
      const card = await makeCard('rau 30k', CHONG)
      const saved = await pressCb(card.messageId, `d:${card.draftId}:save`, CHONG)
      const cardText = lastOf(saved.calls, 'editMessageText')?.params.text ?? ''
      const cardLine = cardText.split('\n').find((l) => l.startsWith('Đi chợ: ')) ?? ''
      const cardPct = /· (\d+)%$/.exec(cardLine)?.[1]
      expect(cardPct, `${m} thẻ: "${cardText}"`).toBeDefined()

      // 2. /hanmuc
      const hm = parseHanmucPercents((await ask('/hanmuc')).text)

      // 3. API báo cáo
      const r = await reportOf(m)

      // đại lượng gốc, tính độc lập: Σ chi linh hoạt chưa xoá của Đi chợ trong tháng (kể cả khoản vừa lưu) / hạn mức
      const limit = budgetAmount(golden, 'chi_di_cho', m)!
      const base = expected.months[m]!.budgets.find((b) => b.scope === 'chi_di_cho')!
      expect(base.amount).toBe(limit)
      const spent = base.spent + 30_000
      const exact = (spent * 100) / limit

      const api = r.budgets.find((b) => b.scope === 'chi_di_cho')!
      expect(api.spent, `${m} đã tiêu`).toBe(spent)
      expect(api.amount).toBe(limit)
      expect(Math.abs(api.percent - exact), `${m} API ${api.percent} vs ${exact}`).toBeLessThanOrEqual(0.05 + 1e-9)

      // bot hiển thị % nguyên: thẻ và /hanmuc phải bằng nhau và bằng % thật làm tròn
      expect(Number(cardPct), `${m} thẻ = /hanmuc`).toBe(hm['Đi chợ'])
      expect(Math.abs(Number(cardPct) - exact), `${m} thẻ ${cardPct} vs ${exact}`).toBeLessThan(1)
      // the bot shows a whole percent (it truncates), the API one decimal: same value up to that display rounding
      expect([Math.floor(api.percent), Math.round(api.percent)], `${m} thẻ ${cardPct} vs API ${api.percent}`).toContain(Number(cardPct))

      // mọi hạn mức khác: /hanmuc và API cùng số
      for (const b of r.budgets) {
        const name = b.scope === 'tong' ? 'Tổng' : b.name
        expect(hm[name], `${m} /hanmuc ${name}`).toBeDefined()
        expect(Math.abs((hm[name] ?? -9) - b.percent), `${m} ${name}`).toBeLessThan(1)
        lines++
      }
      // hạn mức đã gỡ khỏi tháng thì không còn dòng nào
      expect(Object.keys(hm).length).toBe(r.budgets.length)
    }
    expect(lines).toBeGreaterThan(REPORT_MONTHS.length)
    // the removed limit (xăng xe from 2025-12) really is absent from the last months
    expect(computeMonth(golden, '2025-12').budgets.some((b) => b.scope === 'chi_xang_xe')).toBe(false)
  }, 300_000)
})
