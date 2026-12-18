import { describe, expect, it } from 'vitest'
import {
  CHONG,
  VO,
  allTxn,
  db,
  json,
  logs,
  makeCard,
  ofMethod,
  openingRow,
  openingSnapshot,
  pressCb,
  rows,
  seedChi,
  seedFixedChi,
  seedOpening,
  seedThu,
  sendText,
  sodu,
  tg,
  txnById,
  useThunhapHarness,
} from './helpers'

const SYNTAX = 'Cú pháp: /sodu dauky <số tiền> <dd/mm/yyyy>'
const NO_OPENING_HINT = 'Chưa đặt số dư đầu kỳ: /sodu dauky <số tiền> <dd/mm/yyyy>'

describe('thunhap', () => {
  useThunhapHarness()

  it('AC-THUNHAP-01: thu nhập ghi người nhận, danh mục đúng, cùng một quỹ không có trường ví', async () => {
    const a = await makeCard('thưởng 5tr', CHONG)
    await pressCb(a.messageId, `d:${a.draftId}:save`, CHONG)
    const b = await makeCard('nhận tiền freelance 3tr', VO)
    await pressCb(b.messageId, `d:${b.draftId}:save`, VO)

    const all = await allTxn()
    expect(all).toHaveLength(2)
    const thuong = all.find((t) => t.category_id === 'thu_thuong')
    const freelance = all.find((t) => t.category_id === 'thu_freelance')
    expect(thuong).toMatchObject({ kind: 'thu', amount: 5000000, spender_id: '1001' })
    expect(freelance).toMatchObject({ kind: 'thu', amount: 3000000, spender_id: '1002' })

    const cols = await rows<{ name: string }>('SELECT name FROM pragma_table_info(?)', 'txn')
    expect(cols.map((c) => c.name).filter((n) => /wallet|vi_|account/i.test(n))).toEqual([])

    await seedOpening(0, '2026-12-01')
    const r = await sodu()
    expect(r.lines[0]).toBe('Số dư quỹ: 8.000.000 ₫')
  })

  it('AC-THUNHAP-02: /sodu trả số dư quỹ và tổng thu chi tháng hiện tại, gồm cả chi cố định', async () => {
    await seedOpening(50000000, '2026-12-01')
    await seedThu('t1', 'THU1', 20000000, '2026-12-03')
    await seedThu('t2', 'THU2', 5000000, '2026-12-10')
    await seedChi('c1', 'CHI1', 10000000, '2026-12-12')
    await seedFixedChi('c2', 'CHI2', 2300000, '2026-12-05')

    const r = await sodu()
    expect(ofMethod(r.calls, 'sendMessage')).toHaveLength(1)
    expect(r.lines[0]).toBe('Số dư quỹ: 62.700.000 ₫')
    expect(r.lines[1]).toBe('Tháng 12/2026: Thu 25.000.000 ₫ · Chi 12.300.000 ₫')
    expect(r.lines).toHaveLength(2)

    const named = await sodu('/sodu@chitieu_bot')
    expect(named.lines[0]).toBe('Số dư quỹ: 62.700.000 ₫')
  })

  it('AC-THUNHAP-03: /sodu dauky đặt số dư đầu kỳ, ghi change_log tao rồi sua, bot xác nhận kèm số dư', async () => {
    const first = await sodu('/sodu dauky 50tr 01/12/2026', CHONG)
    expect(first.text).toBe(
      'Đã đặt số dư đầu kỳ 50.000.000 ₫ từ ngày 01/12/2026. Số dư quỹ: 50.000.000 ₫',
    )
    expect(await openingRow()).toMatchObject({
      id: 'current',
      amount: 50000000,
      as_of_date: '2026-12-01',
      version: 1,
      updated_by_id: '1001',
    })
    let l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({
      entity: 'opening_balance',
      entity_id: 'current',
      action: 'tao',
      actor_id: '1001',
      before_json: null,
    })
    expect(json(l[0]?.after_json ?? null)).toMatchObject({
      amount: 50000000,
      as_of_date: '2026-12-01',
    })

    await seedChi('c1', 'CHI1', 1000000, '2026-12-10')
    const second = await sodu('/sodu dauky 60tr 05/12/2026', VO)
    expect(second.text).toBe(
      'Đã đặt số dư đầu kỳ 60.000.000 ₫ từ ngày 05/12/2026. Số dư quỹ: 59.000.000 ₫',
    )
    expect(await openingRow()).toMatchObject({
      amount: 60000000,
      as_of_date: '2026-12-05',
      version: 2,
      updated_by_id: '1002',
    })
    l = (await logs()).filter((r) => r.entity === 'opening_balance')
    expect(l).toHaveLength(2)
    expect(l[1]).toMatchObject({ action: 'sua', actor_id: '1002', entity_id: 'current' })
    expect(json(l[1]?.before_json ?? null)).toMatchObject({
      amount: 50000000,
      as_of_date: '2026-12-01',
    })
    expect(json(l[1]?.after_json ?? null)).toMatchObject({
      amount: 60000000,
      as_of_date: '2026-12-05',
    })
  })

  it('AC-THUNHAP-04: chưa đặt đầu kỳ thì tính đầu kỳ 0 trên mọi giao dịch kèm dòng nhắc; chưa có giao dịch thì 0 ₫', async () => {
    const empty = await sodu()
    expect(empty.lines[0]).toBe('Số dư quỹ: 0 ₫')
    expect(empty.lines).toContain(NO_OPENING_HINT)

    await seedThu('t1', 'THU1', 1000000, '2026-01-15')
    await seedChi('c1', 'CHI1', 300000, '2026-12-10')
    const r = await sodu()
    expect(r.lines[0]).toBe('Số dư quỹ: 700.000 ₫')
    expect(r.lines[1]).toBe('Tháng 12/2026: Thu 0 ₫ · Chi 300.000 ₫')
    expect(r.lines[2]).toBe(NO_OPENING_HINT)
    expect(await openingRow()).toBeNull()
  })

  it('AC-THUNHAP-05: số dư đầu kỳ không hợp lệ bị từ chối kèm cú pháp, D1 không đổi; số âm được chấp nhận', async () => {
    const bad = [
      '/sodu dauky 50tr',
      '/sodu dauky abc 01/12/2026',
      '/sodu dauky 50tr 01/01/2030',
      '/sodu dauky 50tr 31/02/2026',
    ]
    const before = await openingSnapshot()
    for (const cmd of bad) {
      const r = await sodu(cmd)
      expect(r.text, cmd).toContain(SYNTAX)
      expect(await openingSnapshot(), cmd).toBe(before)
    }
    expect(await openingRow()).toBeNull()

    await seedOpening(7000000, '2026-12-01')
    const withRow = await openingSnapshot()
    for (const cmd of bad) {
      const r = await sodu(cmd)
      expect(r.text, cmd).toContain(SYNTAX)
      expect(await openingSnapshot(), cmd).toBe(withRow)
    }

    const neg = await sodu('/sodu dauky -5tr 01/12/2026')
    expect(neg.text).toBe(
      'Đã đặt số dư đầu kỳ -5.000.000 ₫ từ ngày 01/12/2026. Số dư quỹ: -5.000.000 ₫',
    )
    expect(await openingRow()).toMatchObject({ amount: -5000000, as_of_date: '2026-12-01' })
  })

  it('AC-THUNHAP-06: số dư phản ánh ngay khi xoá chi và sửa thu, không lưu số dư rời', async () => {
    await seedOpening(50000000, '2026-12-01')
    await seedThu('t1', 'THU1', 5000000, '2026-12-03')
    await seedThu('t2', 'THU2', 20000000, '2026-12-04')
    await seedChi('c1', 'CHI1', 300000, '2026-12-10')
    await seedChi('c2', 'CHI2', 12000000, '2026-12-11')
    expect((await sodu()).lines[0]).toBe('Số dư quỹ: 62.700.000 ₫')

    await pressCb(9001, 't:c1:delok', CHONG)
    expect((await txnById('c1'))?.deleted_at).not.toBeNull()
    expect((await sodu()).lines[0]).toBe('Số dư quỹ: 63.000.000 ₫')

    await sendText('/sua THU1 6tr', { from: CHONG })
    expect((await txnById('t1'))?.amount).toBe(6000000)
    expect((await sodu()).lines[0]).toBe('Số dư quỹ: 64.000.000 ₫')

    const cols = await rows<{ table_name: string; name: string }>(
      `SELECT m.name AS table_name, p.name AS name FROM sqlite_master m, pragma_table_info(m.name) p
       WHERE m.type = 'table' AND m.name NOT GLOB '_cf_*' AND m.name NOT GLOB 'sqlite_*' AND (p.name LIKE '%balance%' OR p.name LIKE '%so_du%')`,
    )
    expect(cols.map((c) => `${c.table_name}.${c.name}`).sort()).toEqual([])
  })

  it('AC-THUNHAP-07: giao dịch trước ngày đầu kỳ không tính vào số dư', async () => {
    await seedOpening(50000000, '2026-12-01')
    await seedChi('c1', 'CHI1', 500000, '2026-11-30')
    await seedChi('c2', 'CHI2', 200000, '2026-12-05')
    const r = await sodu()
    expect(r.lines[0]).toBe('Số dư quỹ: 49.800.000 ₫')
    expect(r.lines[1]).toBe('Tháng 12/2026: Thu 0 ₫ · Chi 200.000 ₫')
    const still = await txnById('c1')
    expect(still).toMatchObject({ amount: 500000, txn_date: '2026-11-30', deleted_at: null })
  })

  it('AC-THUNHAP-08: người lạ bị bỏ qua, trả 200, không gọi Telegram, D1 không đổi', async () => {
    await seedOpening(50000000, '2026-12-01')
    await seedChi('c1', 'CHI1', 200000, '2026-12-05')
    const before = await openingSnapshot()
    const start = tg.calls.length
    for (const cmd of ['/sodu', '/sodu dauky 1tr 01/12/2026']) {
      const { res } = await sendText(cmd, { from: 3003 })
      expect(res.status).toBe(200)
    }
    expect(tg.calls.length).toBe(start)
    expect(await openingSnapshot()).toBe(before)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM change_log').first()).toEqual({ n: 0 })
  })

  it('AC-THUNHAP-VALIDATION: đầu vào nguy hiểm (số khổng lồ, thẻ script, thừa tham số) bị từ chối, D1 không đổi', async () => {
    const before = await openingSnapshot()
    for (const cmd of [
      '/sodu dauky 99999999999999tr 01/12/2026',
      '/sodu dauky 1tr <script>alert(1)</script>',
      '/sodu dauky <script>alert(1)</script> 01/12/2026',
      `/sodu dauky 1tr 01/12/2026 ${'x'.repeat(5000)}`,
    ]) {
      const r = await sodu(cmd.slice(0, 4096))
      expect(r.text, cmd.slice(0, 60)).toContain('Cú pháp')
      expect(r.text).not.toContain('<script>')
      expect(await openingSnapshot(), cmd.slice(0, 60)).toBe(before)
    }
  })
})
