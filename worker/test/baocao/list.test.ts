import { describe, expect, it } from 'vitest'
import {
  api,
  db,
  expectProblem,
  fold,
  makeCard,
  pressCb,
  put,
  qs,
  seedFixedExtra,
  seedLog,
  seedLogs,
  txns,
  useReportHarness,
} from './helpers'
import type { ChangePage, LogSeed, ReportMeta, TransactionPage, TransactionRow } from './helpers'

interface Model {
  id: string
  code: string
  kind: 'chi' | 'thu'
  amount: number
  categoryId: string
  categoryName: string
  spender: 'chong' | 'vo'
  date: string
  note: string | null
  createdAt: number
  fixed: boolean
}

const CAT_NAME: Record<string, string> = {
  chi_an_uong: 'Ăn uống',
  chi_di_cho: 'Đi chợ',
  chi_xang_xe: 'Xăng xe',
  thu_luong: 'Lương',
}

/** 119 plain rows (24 thu, 95 chi) + 1 fixed chi = 120 rows in 2026-12. Model is computed test-side. */
function buildModel(): { model: Model[]; puts: Parameters<typeof put> } {
  const model: Model[] = []
  const puts: Parameters<typeof put> = []
  for (let i = 0; i < 119; i++) {
    const kind = i % 5 === 0 ? 'thu' : 'chi'
    const category =
      kind === 'thu' ? 'thu_luong' : (['chi_an_uong', 'chi_di_cho', 'chi_xang_xe'] as const)[i % 3] ?? 'chi_an_uong'
    const spenderId = i % 2 === 0 ? '1001' : '1002'
    const date = `2026-12-${String((i % 28) + 1).padStart(2, '0')}`
    const note = category === 'chi_an_uong' && i % 7 === 0 ? 'Phở bò' : `khoan ${i}`
    const code = `t${String(i).padStart(3, '0')}`
    const amount = 10_000 * (i + 1)
    const createdAt = i * 1000 + 1
    puts.push({ code, kind, amount, category, spender: spenderId, date, note, createdAt })
    model.push({
      id: `id-${code}`,
      code,
      kind,
      amount,
      categoryId: category,
      categoryName: CAT_NAME[category] ?? '',
      spender: spenderId === '1001' ? 'chong' : 'vo',
      date,
      note,
      createdAt,
      fixed: false,
    })
  }
  model.push({
    id: 'fx-1',
    code: 'FX01',
    kind: 'chi',
    amount: 5_000_000,
    categoryId: 'chi_di_cho',
    categoryName: 'Đi chợ',
    spender: 'chong',
    date: '2026-12-05',
    note: null,
    createdAt: 0,
    fixed: true,
  })
  return { model, puts }
}

async function seedModel(): Promise<Model[]> {
  const { model, puts } = buildModel()
  await put(...puts)
  await seedFixedExtra('fx-1', 'FX01', 5_000_000, '2026-12-05', 'occ-1')
  return model
}

const order = (a: Model, b: Model): number =>
  b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id.localeCompare(a.id)

interface Filter {
  category?: string
  spender?: 'chong' | 'vo'
  type?: 'thu' | 'chi' | 'co_dinh' | 'linh_hoat'
  q?: string
}
function expected(model: Model[], f: Filter): Model[] {
  return model
    .filter((m) => {
      if (f.category && m.categoryId !== f.category) return false
      if (f.spender && m.spender !== f.spender) return false
      if (f.type === 'thu' && m.kind !== 'thu') return false
      if (f.type === 'chi' && m.kind !== 'chi') return false
      if (f.type === 'co_dinh' && !(m.kind === 'chi' && m.fixed)) return false
      if (f.type === 'linh_hoat' && !(m.kind === 'chi' && !m.fixed)) return false
      if (f.q) {
        const q = fold(f.q)
        if (!fold(m.note ?? '').includes(q) && !fold(m.categoryName).includes(q)) return false
      }
      return true
    })
    .sort(order)
}
const sum = (xs: Model[], kind: 'chi' | 'thu'): number =>
  xs.filter((m) => m.kind === kind).reduce((a, m) => a + m.amount, 0)

function rowOf(m: Model): Partial<TransactionRow> {
  return {
    id: m.id,
    shortCode: m.code,
    kind: m.kind,
    amount: m.amount,
    categoryId: m.categoryId,
    categoryName: m.categoryName,
    spender: m.spender,
    spenderName: m.spender === 'chong' ? 'Chồng' : 'Vợ',
    date: m.date,
    note: m.note,
    fixed: m.fixed,
    createdAt: m.createdAt,
  }
}

async function check(model: Model[], f: Filter, page = 1, size?: number): Promise<TransactionPage> {
  const params: Record<string, string | number> = { ...f, page }
  if (size) params.size = size
  const got = await txns('2026-12', params)
  const exp = expected(model, f)
  const s = size ?? 50
  expect(got.total).toBe(exp.length)
  expect(got.totalIncome).toBe(sum(exp, 'thu'))
  expect(got.totalExpense).toBe(sum(exp, 'chi'))
  expect(got.page).toBe(page)
  expect(got.size).toBe(s)
  const slice = exp.slice((page - 1) * s, page * s)
  expect(got.items.map((i) => i.id)).toEqual(slice.map((m) => m.id))
  return got
}

describe('baocao bang chi tiet co loc', () => {
  useReportHarness()

  it('AC-BAOCAO-12: 120 giao dịch, trang 1-3 gồm 50, 50, 20 dòng, mới nhất trước, kèm tổng số dòng và tổng tiền', async () => {
    const model = await seedModel()
    expect(model).toHaveLength(120)
    const p1 = await check(model, {}, 1)
    expect(p1.items).toHaveLength(50)
    expect(p1.total).toBe(120)
    expect((await check(model, {}, 2)).items).toHaveLength(50)
    expect((await check(model, {}, 3)).items).toHaveLength(20)
    const p4 = await check(model, {}, 4)
    expect(p4.items).toEqual([])
    expect(p4.total).toBe(120)
  })

  it('AC-BAOCAO-12: mỗi dòng có đủ trường theo hợp đồng (tên người, tên danh mục, cố định)', async () => {
    const model = await seedModel()
    const got = await txns('2026-12', { page: 1, size: 100 })
    const sorted = expected(model, {})
    expect(got.items).toHaveLength(100)
    got.items.forEach((item, i) => {
      const m = sorted[i]
      expect(m).toBeDefined()
      if (m) expect(item).toMatchObject(rowOf(m))
    })
    const fixed = got.items.find((i) => i.id === 'fx-1')
    expect(fixed?.fixed).toBe(true)
    expect(fixed?.enteredBy).toBe('vo')
  })

  it('AC-BAOCAO-12: kích thước trang mặc định 50, tối đa 100, size nhỏ hơn được tôn trọng', async () => {
    const model = await seedModel()
    expect((await txns('2026-12')).items).toHaveLength(50)
    expect((await txns('2026-12', { size: 100 })).items).toHaveLength(100)
    await check(model, {}, 2, 30)
    await check(model, {}, 1, 1)
  })

  it('AC-BAOCAO-12: lọc theo danh mục', async () => {
    const model = await seedModel()
    await check(model, { category: 'chi_di_cho' })
    await check(model, { category: 'thu_luong' })
  })

  it('AC-BAOCAO-12: lọc theo người', async () => {
    const model = await seedModel()
    await check(model, { spender: 'vo' })
    await check(model, { spender: 'chong' })
  })

  it('AC-BAOCAO-12: lọc theo loại thu, chi, cố định, linh hoạt', async () => {
    const model = await seedModel()
    const thu = await check(model, { type: 'thu' })
    expect(thu.totalExpense).toBe(0)
    const chi = await check(model, { type: 'chi' })
    expect(chi.totalIncome).toBe(0)
    const fixed = await check(model, { type: 'co_dinh' })
    expect(fixed.total).toBe(1)
    expect(fixed.items[0]?.id).toBe('fx-1')
    const flex = await check(model, { type: 'linh_hoat' })
    expect(flex.total).toBe(chi.total - 1)
  })

  it('AC-BAOCAO-12: từ khoá không dấu, không phân biệt hoa thường, khớp ghi chú hoặc tên danh mục', async () => {
    const model = await seedModel()
    const a = await check(model, { q: 'pho' })
    expect(a.total).toBeGreaterThan(0)
    expect(a.items.every((i) => i.note === 'Phở bò')).toBe(true)
    await check(model, { q: 'PHỞ' })
    await check(model, { q: 'uong' })
    await check(model, { q: 'Di Cho' })
    await check(model, { q: 'khoan 11' })
    const none = await check(model, { q: 'khongcogi' })
    expect(none.items).toEqual([])
  })

  it('AC-BAOCAO-12: chỉ trả giao dịch khớp mọi điều kiện (lọc kết hợp) và phân trang trên tập đã lọc', async () => {
    const model = await seedModel()
    await check(model, { category: 'chi_an_uong', spender: 'chong', type: 'linh_hoat', q: 'pho' })
    await check(model, { category: 'chi_di_cho', type: 'linh_hoat' })
    const f = await check(model, { type: 'chi', spender: 'vo' }, 2, 20)
    expect(f.total).toBeLessThan(120)
  })

  it('AC-BAOCAO-12: tham số lọc sai trả 400 problem+json (danh mục không tồn tại, trang <= 0, size, người, loại)', async () => {
    await seedModel()
    const bad: Record<string, string | number>[] = [
      { category: 'chi_khong_ton_tai' },
      { page: 0 },
      { page: -1 },
      { page: 'abc' },
      { page: 1.5 },
      { size: 0 },
      { size: 101 },
      { size: 'x' },
      { spender: 'con' },
      { type: 'xyz' },
    ]
    for (const p of bad) {
      const { res, body } = await api(`/months/2026-12/transactions${qs(p)}`)
      expectProblem(res, body, 400)
    }
  })

  it('AC-BAOCAO-12: đầu vào nguy hiểm (q quá dài, mã danh mục quá dài, chèn mã, ký tự đại diện LIKE) không làm hỏng và không khớp bừa', async () => {
    const model = await seedModel()
    const long = await api(`/months/2026-12/transactions${qs({ q: 'a'.repeat(51) })}`)
    expectProblem(long.res, long.body, 400)
    const longCat = await api(`/months/2026-12/transactions${qs({ category: 'c'.repeat(41) })}`)
    expectProblem(longCat.res, longCat.body, 400)

    for (const q of ["'; DROP TABLE txn; --", '<script>alert(1)</script>', '%', '_', '\\']) {
      const got = await txns('2026-12', { q })
      expect(got.total, q).toBe(expected(model, { q }).length)
    }
    const count = await db.prepare('SELECT COUNT(*) AS n FROM txn').first<{ n: number }>()
    expect(count?.n).toBe(120)
  })

  it('AC-BAOCAO-12: chỉ giao dịch của tháng được hỏi, tháng khác không lẫn vào', async () => {
    await seedModel()
    await put({ amount: 777_000, date: '2026-11-30' }, { amount: 888_000, date: '2027-01-01' })
    const got = await txns('2026-12', { size: 100 })
    expect(got.items.some((i) => i.amount === 777_000 || i.amount === 888_000)).toBe(false)
    expect(got.total).toBe(120)
    const nov = await txns('2026-11')
    expect(nov.total).toBe(1)
  })

  it('AC-BAOCAO-12: meta có đủ danh mục (cả ngưng dùng) và hai thành viên', async () => {
    await db.prepare("UPDATE category SET active = 0 WHERE id = 'chi_hieu_hi'").run()
    const { res, body } = await api<ReportMeta>('/meta')
    expect(res.status).toBe(200)
    expect(body.categories).toHaveLength(15)
    expect(body.categories.find((c) => c.id === 'chi_hieu_hi')).toEqual({
      id: 'chi_hieu_hi',
      kind: 'chi',
      name: 'Hiếu hỉ',
      active: false,
      sortOrder: 80,
    })
    expect(body.categories.find((c) => c.id === 'thu_luong')).toMatchObject({ kind: 'thu', name: 'Lương', active: true })
    expect(body.members).toEqual([
      { role: 'chong', name: 'Chồng' },
      { role: 'vo', name: 'Vợ' },
    ])
  })
})

describe('baocao lich su thay doi', () => {
  useReportHarness()

  const BASE = Date.parse('2026-12-10T00:00:00Z')

  async function seed70(): Promise<void> {
    const list: LogSeed[] = []
    for (let i = 0; i < 70; i++) {
      list.push({
        id: `log-${String(i).padStart(3, '0')}`,
        entityId: `id-${i}`,
        code: `c${String(i).padStart(3, '0')}`,
        action: i % 2 === 0 ? 'tao' : 'sua',
        actor: i % 2 === 0 ? '1001' : '1002',
        at: BASE + i * 60_000,
        before: i % 2 === 0 ? null : { amount: i },
        after: { amount: i + 1, note: `n${i}` },
      })
    }
    await seedLogs(list)
  }

  it('AC-BAOCAO-13: 70 dòng lịch sử, trang 1 có 50, trang 2 có 20, mới nhất trước', async () => {
    await seed70()
    const p1 = (await api<ChangePage>('/changes')).body
    expect(p1.total).toBe(70)
    expect(p1.page).toBe(1)
    expect(p1.size).toBe(50)
    expect(p1.items).toHaveLength(50)
    expect(p1.items[0]?.id).toBe('log-069')
    expect(p1.items[49]?.id).toBe('log-020')
    const p2 = (await api<ChangePage>('/changes?page=2')).body
    expect(p2.items).toHaveLength(20)
    expect(p2.items[0]?.id).toBe('log-019')
    expect(p2.items[19]?.id).toBe('log-000')
    expect(p2.total).toBe(70)
    const p3 = (await api<ChangePage>('/changes?page=3')).body
    expect(p3.items).toEqual([])
  })

  it('AC-BAOCAO-13: mỗi dòng có thời gian giờ VN, người, thực thể (mã), hành động, trước, sau', async () => {
    await seed70()
    const { items } = (await api<ChangePage>('/changes')).body
    // log-069: i odd -> sua by vo, at = 10/12 00:00Z + 69 min = 01:09Z = 08:09 VN
    expect(items[0]).toMatchObject({
      id: 'log-069',
      at: BASE + 69 * 60_000,
      atLocal: '10/12/2026 08:09',
      actor: 'vo',
      actorName: 'Vợ',
      entity: 'transaction',
      entityId: 'id-69',
      entityCode: 'c069',
      action: 'sua',
      before: { amount: 69 },
      after: { amount: 70, note: 'n69' },
    })
    // log-068: tao by chong, before null
    expect(items[1]).toMatchObject({ actor: 'chong', actorName: 'Chồng', action: 'tao', before: null })
  })

  it('AC-BAOCAO-13: giờ VN qua nửa đêm UTC sang ngày và năm kế tiếp', async () => {
    await seedLog({ id: 'a', entityId: 'e', code: null, at: Date.parse('2026-12-31T18:30:00Z') })
    const { items } = (await api<ChangePage>('/changes')).body
    expect(items[0]?.atLocal).toBe('01/01/2027 01:30')
    expect(items[0]?.entityCode).toBeNull()
  })

  it('AC-BAOCAO-13: cùng thời điểm thì id lớn hơn đứng trước; kích thước trang tuỳ chọn', async () => {
    const at = BASE
    await seedLog({ id: 'l-a', entityId: 'e1', code: 'a', at })
    await seedLog({ id: 'l-c', entityId: 'e3', code: 'c', at })
    await seedLog({ id: 'l-b', entityId: 'e2', code: 'b', at })
    const all = (await api<ChangePage>('/changes')).body
    expect(all.items.map((i) => i.id)).toEqual(['l-c', 'l-b', 'l-a'])
    const small = (await api<ChangePage>('/changes?size=2&page=2')).body
    expect(small.items.map((i) => i.id)).toEqual(['l-a'])
    expect(small.size).toBe(2)
    expect(small.total).toBe(3)
  })

  it('AC-BAOCAO-13: các thực thể khác (hạn mức, đầu kỳ, khoản cố định) cũng có trong lịch sử', async () => {
    await seedLog({ id: 'l1', entity: 'budget', entityId: 'tong', code: 'Tổng chi linh hoạt', at: BASE, after: { amount: 1 } })
    await seedLog({ id: 'l2', entity: 'opening_balance', entityId: 'current', code: null, at: BASE + 1, after: { amount: 2 } })
    await seedLog({ id: 'l3', entity: 'fixed_template', entityId: 'tpl-1', code: 'TPL1', at: BASE + 2 })
    const { items } = (await api<ChangePage>('/changes')).body
    expect(items.map((i) => i.entity)).toEqual(['fixed_template', 'opening_balance', 'budget'])
    expect(items[2]?.entityCode).toBe('Tổng chi linh hoạt')
  })

  it('AC-BAOCAO-13: lịch sử không lộ user id Telegram: chuỗi trùng id thành viên được đổi thành vai trò', async () => {
    await seedLog({
      id: 'p1',
      entityId: 'id-p1',
      code: 'p001',
      at: BASE,
      before: { spender_id: '1002', list: ['1002', 'khac'] },
      after: {
        amount: 50000,
        count: 1001,
        spender_id: '1001',
        entered_by_id: '1002',
        nested: { by: '1001' },
        note: 'ăn phở',
        list: ['1001', '1002', 'khac'],
      },
    })
    const { res, body } = await api<ChangePage>('/changes')
    expect(res.status).toBe(200)
    const row = body.items[0]
    expect(row?.after).toEqual({
      amount: 50000,
      count: 1001,
      spender_id: 'chong',
      entered_by_id: 'vo',
      nested: { by: 'chong' },
      note: 'ăn phở',
      list: ['chong', 'vo', 'khac'],
    })
    expect(row?.before).toEqual({ spender_id: 'vo', list: ['vo', 'khac'] })
    expect(JSON.stringify(body)).not.toMatch(/"100[12]"/)
  })

  it('AC-BAOCAO-13: chi lưu qua thẻ bot rồi xem /changes không chứa user id dạng chuỗi', async () => {
    const card = await makeCard('rau 100k')
    await pressCb(card.messageId, `d:${card.draftId}:save`)
    const { res, body } = await api<ChangePage>('/changes')
    expect(res.status).toBe(200)
    expect(body.items.length).toBeGreaterThan(0)
    expect(JSON.stringify(body)).not.toMatch(/"100[12]"/)
  })

  it('AC-BAOCAO-13: tham số trang sai trả 400', async () => {
    for (const q of ['page=0', 'page=-3', 'page=x', 'size=0', 'size=101', 'size=abc']) {
      const { res, body } = await api(`/changes?${q}`)
      expectProblem(res, body, 400)
    }
  })

  it('AC-BAOCAO-13: lịch sử rỗng trả total 0 và danh sách rỗng', async () => {
    const { res, body } = await api<ChangePage>('/changes')
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ items: [], total: 0, page: 1 })
  })
})
