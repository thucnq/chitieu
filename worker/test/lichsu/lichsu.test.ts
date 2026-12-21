/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import {
  CHONG,
  VO,
  allTxn,
  count,
  db,
  json,
  lichsu,
  makeCard,
  money,
  pressCb,
  rows,
  seedLog,
  seedTxn,
  sendText,
  sent,
  setNow,
  snapshot,
  tg,
  txnById,
  useCodinhHarness,
  vn,
} from './helpers'
import type { SeedLog } from './helpers'
import { AT_0700, occurrences, seedTemplate, templates } from '../codinh/helpers'
import { runCron } from '../hanmuc/helpers'

const T0 = Date.parse('2026-12-16T03:00:00Z')
const MIN = 60_000

/** Real flow on one transaction: tao (Chồng) 10:00, sua (Vợ) 10:05, xoa (Chồng) 10:10, hoan_tac (Vợ) 10:15. */
async function driveTxn(steps: 3 | 4): Promise<{ id: string; code: string }> {
  const card = await makeCard('rau 30k', CHONG)
  await pressCb(card.messageId, `d:${card.draftId}:save`, CHONG)
  const t = (await allTxn())[0]
  if (!t) throw new Error('expected a saved transaction')
  setNow('2026-12-16T03:05:00Z')
  await sendText(`/sua ${t.short_code} 45k`, { from: VO })
  setNow('2026-12-16T03:10:00Z')
  await pressCb(9001, `t:${t.id}:delok`, CHONG)
  if (steps === 4) {
    setNow('2026-12-16T03:15:00Z')
    await sendText(`/hoantac ${t.short_code}`, { from: VO })
  }
  return { id: t.id, code: t.short_code }
}

interface Row {
  entity: string
  entity_id: string
  entity_code: string | null
  action: string
  actor_id: string
  at: number
  before_json: string | null
  after_json: string | null
}
async function logRows(): Promise<Row[]> {
  return rows<Row>('SELECT * FROM change_log ORDER BY at, id')
}

describe('lichsu ghi', () => {
  useCodinhHarness()

  it('AC-LICHSU-01: tạo, sửa, xoá, hoàn tác một giao dịch ghi đúng 4 dòng, đúng người, đúng thời điểm, before nối after', async () => {
    const { id, code } = await driveTxn(4)
    const l = await logRows()
    expect(l.map((r) => r.action)).toEqual(['tao', 'sua', 'xoa', 'hoan_tac'])
    expect(l.every((r) => r.entity === 'transaction' && r.entity_id === id && r.entity_code === code)).toBe(true)
    expect(l.map((r) => r.actor_id)).toEqual(['1001', '1002', '1001', '1002'])
    expect(l.map((r) => r.at)).toEqual([T0, T0 + 5 * MIN, T0 + 10 * MIN, T0 + 15 * MIN])

    expect(l[0]?.before_json).toBeNull()
    expect(json(l[0]?.after_json ?? null)).toMatchObject({ kind: 'chi', amount: 30000, version: 1 })
    expect(json(l[1]?.before_json ?? null)).toEqual({ amount: 30000, version: 1 })
    expect(json(l[1]?.after_json ?? null)).toEqual({ amount: 45000, version: 2 })

    for (let i = 1; i < l.length; i++) {
      const before = json(l[i]?.before_json ?? null)
      const prevAfter = json(l[i - 1]?.after_json ?? null)
      expect(typeof before.version).toBe('number')
      expect(before.version).toBe(prevAfter.version)
      for (const k of Object.keys(before)) {
        if (k in prevAfter) expect(before[k], `${k} của dòng ${i}`).toEqual(prevAfter[k])
      }
    }
    expect(json(l[2]?.before_json ?? null).deleted_at).toBeNull()
    expect(json(l[2]?.after_json ?? null).deleted_at).toBe(T0 + 10 * MIN)
    expect(json(l[3]?.before_json ?? null).deleted_at).toBe(T0 + 10 * MIN)
    expect(json(l[3]?.after_json ?? null).deleted_at).toBeNull()
  })

  it('AC-LICHSU-02: hạn mức, khoản cố định, xác nhận chi cố định, số dư đầu kỳ mỗi thao tác đúng 1 dòng change_log', async () => {
    let n = 0
    const step = async (cmd: string, from = 1001): Promise<Row> => {
      await sendText(cmd, { from })
      const l = await logRows()
      expect(l, cmd).toHaveLength(++n)
      return l[n - 1] as Row
    }

    // hạn mức: tạo, sửa, đặt tổng, xoá
    let r = await step('/hanmuc di cho 3tr')
    expect(r).toMatchObject({ entity: 'budget', entity_id: 'chi_di_cho', entity_code: 'Đi chợ', action: 'tao', before_json: null })
    expect(json(r.after_json)).toEqual({ amount: 3000000 })
    r = await step('/hanmuc di cho 2tr', VO)
    expect(r).toMatchObject({ entity: 'budget', action: 'sua', actor_id: '1002' })
    expect(json(r.before_json)).toEqual({ amount: 3000000 })
    expect(json(r.after_json)).toEqual({ amount: 2000000 })
    r = await step('/hanmuc tong 15tr')
    expect(r).toMatchObject({ entity: 'budget', entity_id: 'tong', entity_code: 'Tổng', action: 'tao' })
    r = await step('/hanmuc xoa di cho')
    expect(r).toMatchObject({ entity: 'budget', entity_id: 'chi_di_cho', action: 'xoa', after_json: null })
    expect(json(r.before_json)).toEqual({ amount: 2000000 })

    // khoản cố định: thêm, sửa, tắt, xoá
    r = await step('/codinh them Tiền nhà; 5tr; 5; Nhà cửa; ck')
    const tpl = (await templates())[0]
    expect(tpl).toBeDefined()
    const code = tpl?.short_code ?? ''
    expect(r).toMatchObject({ entity: 'fixed_template', entity_id: tpl?.id, entity_code: code, action: 'tao', before_json: null })
    expect(json(r.after_json)).toMatchObject({ name: 'Tiền nhà', amount: 5000000, due_day: 5, active: 1 })
    r = await step(`/codinh sua ${code} sotien 5,5tr`)
    expect(r).toMatchObject({ entity: 'fixed_template', action: 'sua' })
    expect(json(r.before_json)).toMatchObject({ amount: 5000000 })
    expect(json(r.after_json)).toMatchObject({ amount: 5500000 })
    r = await step(`/codinh tat ${code}`, VO)
    expect(r).toMatchObject({ entity: 'fixed_template', action: 'sua', actor_id: '1002' })
    expect(json(r.before_json)).toMatchObject({ active: 1 })
    expect(json(r.after_json)).toMatchObject({ active: 0 })
    r = await step(`/codinh xoa ${code}`)
    expect(r).toMatchObject({ entity: 'fixed_template', entity_id: tpl?.id, action: 'xoa' })

    // số dư đầu kỳ: tạo rồi sửa
    r = await step('/sodu dauky 50tr 01/12/2026')
    expect(r).toMatchObject({ entity: 'opening_balance', entity_id: 'current', action: 'tao', before_json: null })
    expect(json(r.after_json)).toMatchObject({ amount: 50000000, as_of_date: '2026-12-01' })
    r = await step('/sodu dauky 60tr 05/12/2026', VO)
    expect(r).toMatchObject({ entity: 'opening_balance', action: 'sua', actor_id: '1002' })
    expect(json(r.before_json)).toMatchObject({ amount: 50000000, as_of_date: '2026-12-01', version: 1 })
    expect(json(r.after_json)).toMatchObject({ amount: 60000000, as_of_date: '2026-12-05', version: 2 })
  })

  it('AC-LICHSU-02: xác nhận chi cố định bằng nút Đã trả ghi đúng 1 dòng transaction/xac_nhan, before null', async () => {
    await seedTemplate({ id: 'tpl-nha', code: 'TN5A', name: 'Tiền nhà', day: 5, amount: 5000000 })
    const calls = await runCron(AT_0700('2026-12-05'))
    const occ = (await occurrences())[0]
    const msg = sent(calls)[0]
    expect(await count('change_log')).toBe(0)
    await pressCb(msg?.resultId ?? 0, `f:${occ?.id}:paid`, VO)
    const t = (await allTxn())[0]
    const l = await logRows()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({
      entity: 'transaction',
      entity_id: t?.id,
      entity_code: t?.short_code,
      action: 'xac_nhan',
      actor_id: '1002',
      before_json: null,
    })
    expect(json(l[0]?.after_json ?? null)).toMatchObject({ amount: 5000000, kind: 'chi' })
  })

  it('AC-LICHSU-03: câu lệnh ghi change_log thất bại thì giao dịch không đổi và bot báo "Có lỗi, chưa lưu thay đổi"', async () => {
    await seedTxn()
    const before = await snapshot()
    await db
      .prepare(
        "CREATE TRIGGER fail_log BEFORE INSERT ON change_log BEGIN SELECT RAISE(ABORT, 'forced'); END",
      )
      .run()
    try {
      const { res, calls } = await sendText('/sua K7QX 70k', { from: CHONG })
      expect(res.status).toBe(200)
      expect(sent(calls).map((c) => c.params.text ?? '').join('\n')).toContain(
        'Có lỗi, chưa lưu thay đổi',
      )
      const t = await txnById()
      expect(t).toMatchObject({ amount: 30000, version: 1 })
      expect(await count('change_log')).toBe(0)
      expect(await snapshot()).toBe(before)
    } finally {
      await db.prepare('DROP TRIGGER IF EXISTS fail_log').run()
    }
  })

  it('AC-LICHSU-04: tạo thẻ xem trước, đổi người, rồi huỷ thì change_log không có dòng mới', async () => {
    const card = await makeCard('rau 30k', CHONG)
    expect(await count('change_log')).toBe(0)
    await pressCb(card.messageId, `d:${card.draftId}:who`, CHONG)
    await pressCb(card.messageId, `d:${card.draftId}:who:vo`, CHONG)
    expect(await count('change_log')).toBe(0)
    await pressCb(card.messageId, `d:${card.draftId}:cancel`, CHONG)
    expect(await count('change_log')).toBe(0)
    expect(await count('txn')).toBe(0)
  })
})

describe('lichsu xem', () => {
  useCodinhHarness()

  it('AC-LICHSU-05: /lichsu k7qx trả các dòng cũ đến mới, giờ VN, hành động và chi tiết đúng', async () => {
    const { code } = await driveTxn(3)
    const reply = await lichsu(`/lichsu ${code.toLowerCase()}`)
    expect(reply.split('\n')).toEqual([
      `Lịch sử ${code}`,
      `16/12 10:00 · Chồng · tạo · số tiền: - → ${money(30000)}`,
      `16/12 10:05 · Vợ · sửa · số tiền: ${money(30000)} → ${money(45000)}`,
      '16/12 10:10 · Chồng · xoá',
    ])
    // giao dịch đã xoá mềm vẫn xem được, hoàn tác thêm dòng cuối
    setNow('2026-12-16T03:15:00Z')
    await sendText(`/hoantac ${code}`, { from: VO })
    const again = (await lichsu(`/lichsu ${code}`)).split('\n')
    expect(again).toHaveLength(5)
    expect(again[4]).toBe('16/12 10:15 · Vợ · hoàn tác')
  })

  it('AC-LICHSU-05: nhiều trường đổi cùng lúc hiện đủ nhãn theo thứ tự, ngày dd/mm/yyyy, thiếu hiện "-"', async () => {
    await seedTxn()
    await seedLog({
      id: 'l1',
      entity: 'transaction',
      entityId: 'txn-k7qx',
      code: 'K7QX',
      action: 'sua',
      actor: '1002',
      at: T0,
      before: { amount: 30000, category_id: 'chi_di_cho', spender_id: '1001', txn_date: '2026-12-16', note: null, version: 1 },
      after: { amount: 1250000, category_id: 'chi_y_te', spender_id: '1002', txn_date: '2026-12-14', note: 'khám', version: 2 },
    })
    const lines = (await lichsu('/lichsu K7QX')).split('\n')
    expect(lines[1]).toBe(
      `16/12 10:00 · Vợ · sửa · số tiền: 30.000 ₫ → 1.250.000 ₫, danh mục: Đi chợ → Y tế, người chi: Chồng → Vợ, ngày: 16/12/2026 → 14/12/2026, ghi chú: - → khám`,
    )
  })

  it('AC-LICHSU-06: 25 dòng nhiều thực thể, /lichsu hiện đúng 20 dòng mới nhất trước, mỗi dòng có nhãn thực thể', async () => {
    const patterns: { s: Omit<SeedLog, 'id' | 'at'>; line: string }[] = [
      {
        s: { entity: 'transaction', entityId: 't1', code: 'K7QX', action: 'xoa', actor: '1001', before: { deleted_at: null, version: 1 }, after: { deleted_at: 5, version: 2 } },
        line: 'K7QX · Chồng · xoá',
      },
      {
        s: { entity: 'budget', entityId: 'chi_di_cho', code: 'Đi chợ', action: 'tao', actor: '1001', before: null, after: { amount: 3000000 } },
        line: 'Hạn mức Đi chợ · Chồng · tạo · số tiền: - → 3.000.000 ₫',
      },
      {
        s: { entity: 'budget', entityId: 'tong', code: 'Tổng', action: 'sua', actor: '1002', before: { amount: 1000000 }, after: { amount: 2000000 } },
        line: 'Hạn mức Tổng · Vợ · sửa · số tiền: 1.000.000 ₫ → 2.000.000 ₫',
      },
      {
        s: { entity: 'opening_balance', entityId: 'current', code: null, action: 'tao', actor: '1001', before: null, after: { amount: 50000000, as_of_date: '2026-12-01', version: 1 } },
        line: 'Số dư đầu kỳ · Chồng · tạo · số tiền: - → 50.000.000 ₫, ngày đầu kỳ: - → 01/12/2026',
      },
      {
        s: { entity: 'fixed_template', entityId: 'tpl-1', code: 'TN5A', action: 'sua', actor: '1002', before: { name: 'Tiền nhà', amount: 5000000, due_day: 5, active: 1 }, after: { name: 'Tiền nhà', amount: 5500000, due_day: 5, active: 1 } },
        line: 'TN5A · Vợ · sửa · số tiền: 5.000.000 ₫ → 5.500.000 ₫',
      },
    ]
    const expected: string[] = []
    for (let i = 0; i < 25; i++) {
      const p = patterns[i % 5]
      if (!p) throw new Error('pattern')
      const at = T0 + i * MIN
      // id đảo ngược để thứ tự phải đến từ `at`, không phải từ id
      await seedLog({ ...p.s, id: `log-${String(99 - i).padStart(2, '0')}`, at })
      expected.unshift(`${vn(at)} · ${p.line}`)
    }
    const before = await logRows()
    const lines = (await lichsu('/lichsu')).split('\n')
    expect(lines[0]).toBe('20 thay đổi gần nhất')
    expect(lines.slice(1)).toEqual(expected.slice(0, 20))
    expect(lines).toHaveLength(21)
    expect(await logRows()).toEqual(before)
  })

  it('AC-LICHSU-07: chưa có thay đổi thì "Chưa có thay đổi nào"; mã không tồn tại thì "Không tìm thấy giao dịch ZZZZ"', async () => {
    expect(await lichsu('/lichsu')).toBe('Chưa có thay đổi nào')
    expect(await lichsu('/lichsu ZZZZ')).toBe('Không tìm thấy giao dịch ZZZZ')
    expect(await lichsu('/lichsu zzzz')).toBe('Không tìm thấy giao dịch ZZZZ')
    await seedTxn()
    expect(await lichsu('/lichsu ZZZZ')).toBe('Không tìm thấy giao dịch ZZZZ')
    expect(await count('change_log')).toBe(0)
  })

  it('AC-LICHSU-09: người lạ gõ /lichsu bị bỏ qua, 200, không gọi Telegram', async () => {
    await seedLog({ id: 'l1', entity: 'budget', entityId: 'tong', code: 'Tổng', action: 'tao', actor: '1001', at: T0, before: null, after: { amount: 1 } })
    await seedTxn()
    for (const cmd of ['/lichsu', '/lichsu K7QX']) {
      const start = tg.calls.length
      const { res, calls } = await sendText(cmd, { from: 3003 })
      expect(res.status).toBe(200)
      expect(calls).toHaveLength(0)
      expect(tg.calls.length).toBe(start)
    }
  })

  it('AC-LICHSU-VALIDATION: mã nguy hiểm (script, quá dài, SQL) không lỗi, không ghi change_log, không rò dữ liệu', async () => {
    await seedTxn()
    const hostile = [
      '/lichsu <script>alert(1)</script>',
      `/lichsu ${'A'.repeat(5000)}`,
      "/lichsu K7QX' OR '1'='1",
      '/lichsu %',
    ]
    for (const cmd of hostile) {
      const { res, calls } = await sendText(cmd, { from: CHONG })
      expect(res.status).toBe(200)
      expect(sent(calls)).toHaveLength(1)
      const text = sent(calls)[0]?.params.text ?? ''
      expect(text.startsWith('Không tìm thấy giao dịch')).toBe(true)
      expect(text.length).toBeLessThan(200)
      expect(text).not.toContain('<script>')
    }
    expect(await count('change_log')).toBe(0)
  })
})

describe('lichsu chỉ thêm', () => {
  useCodinhHarness()

  it('AC-LICHSU-08: mã nguồn không có câu SQL sửa hoặc xoá change_log', () => {
    const files = import.meta.glob('../../src/**/*.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    const names = Object.keys(files)
    expect(names.length).toBeGreaterThan(3)
    const banned = [
      /UPDATE\s+(OR\s+\w+\s+)?change_log/i,
      /DELETE\s+FROM\s+change_log/i,
      /REPLACE\s+INTO\s+change_log/i,
      /INSERT\s+OR\s+REPLACE\s+INTO\s+change_log/i,
      /DROP\s+TABLE\s+(IF\s+EXISTS\s+)?change_log/i,
      /TRUNCATE\s+(TABLE\s+)?change_log/i,
    ]
    for (const name of names) {
      const src = files[name] ?? ''
      for (const re of banned) expect(re.test(src), `${name} khớp ${String(re)}`).toBe(false)
    }
  })

  it('AC-LICHSU-08: không có lệnh Telegram nào xoá lịch sử (/lichsu xoa, /lichsu xoa K7QX, /lichsu reset)', async () => {
    await seedTxn()
    await seedLog({ id: 'l1', entity: 'transaction', entityId: 'txn-k7qx', code: 'K7QX', action: 'tao', actor: '1001', at: T0, before: null, after: { amount: 30000, version: 1 } })
    await seedLog({ id: 'l2', entity: 'budget', entityId: 'tong', code: 'Tổng', action: 'tao', actor: '1002', at: T0 + MIN, before: null, after: { amount: 1 } })
    const before = await logRows()
    for (const cmd of ['/lichsu xoa', '/lichsu xoa K7QX', '/lichsu reset', '/lichsu sua K7QX 5k', '/lichsu delete all']) {
      await sendText(cmd, { from: CHONG })
      expect(await logRows(), cmd).toEqual(before)
    }
  })
})
