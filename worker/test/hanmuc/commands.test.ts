import { describe, expect, it } from 'vitest'
import {
  EMPTY,
  SYNTAX,
  budgetRows,
  db,
  hanmuc,
  insertTxn,
  json,
  logs,
  messages,
  seedBudget,
  seedOccurrence,
  sendText,
  setNow,
  snapshot,
  tg,
  useHanmucHarness,
} from './helpers'

describe('hanmuc commands', () => {
  useHanmucHarness()

  it('AC-HANMUC-01: đặt hạn mức danh mục, lần đầu tao, đặt lại sua kèm before/after', async () => {
    const first = await hanmuc('/hanmuc di cho 3tr')
    expect(first).toBe('Hạn mức Đi chợ: 3.000.000 ₫/tháng')

    let b = await budgetRows()
    expect(b).toHaveLength(1)
    expect(b[0]).toMatchObject({
      scope: 'chi_di_cho',
      category_id: 'chi_di_cho',
      amount: 3000000,
      effective_month: '2026-12',
      created_by_id: '1001',
    })
    let l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({
      entity: 'budget',
      entity_id: 'chi_di_cho',
      entity_code: 'Đi chợ',
      action: 'tao',
      actor_id: '1001',
      before_json: null,
    })
    expect(json(l[0]!.after_json)).toEqual({ amount: 3000000 })

    setNow('2026-12-16T03:05:00Z')
    const second = await hanmuc('/hanmuc Đi chợ 2tr', 1002)
    expect(second).toBe('Hạn mức Đi chợ: 2.000.000 ₫/tháng')
    b = await budgetRows()
    expect(b).toHaveLength(2)
    expect(b[1]).toMatchObject({ scope: 'chi_di_cho', amount: 2000000, effective_month: '2026-12' })
    l = await logs()
    expect(l).toHaveLength(2)
    expect(l[1]).toMatchObject({
      entity: 'budget',
      entity_id: 'chi_di_cho',
      entity_code: 'Đi chợ',
      action: 'sua',
      actor_id: '1002',
    })
    expect(json(l[1]!.before_json)).toEqual({ amount: 3000000 })
    expect(json(l[1]!.after_json)).toEqual({ amount: 2000000 })
  })

  it('AC-HANMUC-02: đặt hạn mức tổng, category null, có change_log, bot xác nhận', async () => {
    const reply = await hanmuc('/hanmuc tong 15tr')
    expect(reply).toBe('Hạn mức Tổng: 15.000.000 ₫/tháng')
    const b = await budgetRows()
    expect(b).toHaveLength(1)
    expect(b[0]).toMatchObject({
      scope: 'tong',
      category_id: null,
      amount: 15000000,
      effective_month: '2026-12',
    })
    const l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({
      entity: 'budget',
      entity_id: 'tong',
      entity_code: 'Tổng',
      action: 'tao',
      before_json: null,
    })
    expect(json(l[0]!.after_json)).toEqual({ amount: 15000000 })
  })

  it('AC-HANMUC-03: /hanmuc liệt kê mỗi hạn mức một dòng có thanh tiến độ, danh mục theo thứ tự, tổng cuối', async () => {
    await seedBudget('tong', 15000000)
    await seedBudget('chi_di_cho', 3000000)
    await seedBudget('chi_an_uong', 500000)
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 2100000,
      category: 'chi_di_cho',
      date: '2026-12-03',
    })
    await insertTxn({
      id: 't2',
      code: 'a002',
      amount: 600000,
      category: 'chi_an_uong',
      date: '2026-12-04',
    })
    await insertTxn({
      id: 't3',
      code: 'a003',
      amount: 3300000,
      category: 'chi_khac',
      date: '2026-12-05',
    })

    const reply = await hanmuc('/hanmuc')
    expect(reply.split('\n')).toEqual([
      'Ăn uống ▓▓▓▓▓▓▓▓▓▓ 120% · 600k / 500k',
      'Đi chợ ▓▓▓▓▓▓▓░░░ 70% · 2,1tr / 3tr',
      'Tổng ▓▓▓▓░░░░░░ 40% · 6tr / 15tr',
    ])
  })

  it('AC-HANMUC-03: chưa có hạn mức hoặc hạn mức đã xoá thì báo chưa đặt', async () => {
    expect(await hanmuc('/hanmuc')).toBe(EMPTY)
    await seedBudget('chi_di_cho', 3000000, '2026-10', 1)
    await seedBudget('chi_di_cho', null, '2026-11', 2)
    expect(await hanmuc('/hanmuc')).toBe(EMPTY)
  })

  it('AC-HANMUC-04: xoá hạn mức ghi dòng amount NULL và change_log xoa; hạn mức hết áp dụng', async () => {
    await seedBudget('chi_di_cho', 3000000, '2026-11', 1)
    const reply = await hanmuc('/hanmuc@chitieu_bot xoa di cho')
    expect(reply).toBe('Đã xoá hạn mức Đi chợ')

    const b = await budgetRows()
    expect(b).toHaveLength(2)
    expect(b[1]).toMatchObject({
      scope: 'chi_di_cho',
      category_id: 'chi_di_cho',
      amount: null,
      effective_month: '2026-12',
    })
    const l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({
      entity: 'budget',
      entity_id: 'chi_di_cho',
      entity_code: 'Đi chợ',
      action: 'xoa',
      after_json: null,
    })
    expect(json(l[0]!.before_json)).toEqual({ amount: 3000000 })

    expect(await hanmuc('/hanmuc')).toBe(EMPTY)
  })

  it('AC-HANMUC-04: xoá danh mục chưa có hạn mức thì báo chưa có, D1 không đổi', async () => {
    await seedBudget('chi_an_uong', 2000000)
    const before = await snapshot()
    expect(await hanmuc('/hanmuc xoa di cho')).toBe('Đi chợ chưa có hạn mức')
    expect(await snapshot()).toBe(before)

    // đã xoá rồi thì cũng coi như chưa có hạn mức
    await seedBudget('chi_di_cho', 3000000, '2026-10', 10)
    await seedBudget('chi_di_cho', null, '2026-11', 11)
    const before2 = await snapshot()
    expect(await hanmuc('/hanmuc xoa di cho')).toBe('Đi chợ chưa có hạn mức')
    expect(await snapshot()).toBe(before2)
  })

  it('AC-HANMUC-05: lệnh sai trả lỗi kèm cú pháp, budget và change_log không đổi', async () => {
    await seedBudget('chi_di_cho', 3000000)
    const before = await snapshot()
    const bad = [
      '/hanmuc abc 3tr',
      '/hanmuc luong 3tr',
      '/hanmuc di cho 0',
      '/hanmuc di cho',
      '/hanmuc di cho abc',
      '/hanmuc tong',
      '/hanmuc xoa abc',
    ]
    for (const text of bad) {
      const reply = await hanmuc(text)
      expect(reply, text).toContain(SYNTAX)
      expect(await snapshot(), text).toBe(before)
    }
  })

  it('AC-HANMUC-05: lỗi cụ thể cho danh mục không tồn tại và danh mục thu', async () => {
    const unknown = await hanmuc('/hanmuc abc 3tr')
    const income = await hanmuc('/hanmuc luong 3tr')
    expect(unknown.length).toBeGreaterThan(SYNTAX.length)
    expect(income.length).toBeGreaterThan(SYNTAX.length)
    expect(unknown).not.toBe(income)
  })

  it('AC-HANMUC-06: chỉ tính chi linh hoạt trong tháng, bỏ chi cố định, khoản thu, khoản đã xoá', async () => {
    await seedBudget('chi_nha_cua', 2000000)
    await seedOccurrence('occ-1', 'chi_nha_cua', '2026-12-05')
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 1000000,
      category: 'chi_nha_cua',
      date: '2026-12-02',
    })
    await insertTxn({
      id: 't2',
      code: 'a002',
      amount: 5000000,
      category: 'chi_nha_cua',
      date: '2026-12-05',
      occurrenceId: 'occ-1',
    })
    await insertTxn({
      id: 't3',
      code: 'a003',
      kind: 'thu',
      amount: 20000000,
      category: 'thu_luong',
      date: '2026-12-01',
    })
    await insertTxn({
      id: 't4',
      code: 'a004',
      amount: 500000,
      category: 'chi_nha_cua',
      date: '2026-12-03',
      deletedAt: 1,
    })
    await insertTxn({
      id: 't5',
      code: 'a005',
      amount: 700000,
      category: 'chi_nha_cua',
      date: '2026-11-30',
    })

    expect(await hanmuc('/hanmuc')).toBe('Nhà cửa ▓▓▓▓▓░░░░░ 50% · 1tr / 2tr')
  })

  it('AC-HANMUC-15: người lạ bị bỏ qua, trả 200, không gọi Telegram, D1 không đổi', async () => {
    await seedBudget('chi_di_cho', 3000000)
    const before = await snapshot()
    const start = tg.calls.length
    for (const text of [
      '/hanmuc di cho 1tr',
      '/hanmuc',
      '/hanmuc xoa di cho',
      '/hanmuc tong 9tr',
    ]) {
      const { res, calls } = await sendText(text, { from: 9999 })
      expect(res.status, text).toBe(200)
      expect(calls, text).toHaveLength(0)
    }
    expect(tg.calls.length).toBe(start)
    expect(await snapshot()).toBe(before)
  })

  it('AC-HANMUC-VALIDATION: số quá lớn, thẻ script, âm, tên danh mục rất dài đều bị từ chối, D1 không đổi', async () => {
    const before = await snapshot()
    const bad = [
      '/hanmuc di cho 1000000000000',
      '/hanmuc di cho -3tr',
      '/hanmuc tong 99999999999tr',
      '/hanmuc <script>alert(1)</script> 3tr',
      `/hanmuc ${'a'.repeat(4000)} 3tr`,
      "/hanmuc xoa di cho'; DROP TABLE budget; --",
    ]
    for (const text of bad) {
      const { res, calls } = await sendText(text, { from: 1001 })
      expect(res.status, text).toBe(200)
      const sent = messages(calls)
      expect(sent, text).toHaveLength(1)
      expect(sent[0], text).toContain(SYNTAX)
      expect(sent[0], text).not.toContain('<script>')
      expect(await snapshot(), text).toBe(before)
    }
    const n = await db.prepare('SELECT COUNT(*) AS n FROM budget').first<{ n: number }>()
    expect(n?.n).toBe(0)
  })
})
