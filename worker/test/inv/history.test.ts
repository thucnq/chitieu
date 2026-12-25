import { describe, expect, it } from 'vitest'
import { runCron } from '../codinh/helpers'
import {
  CHONG,
  db,
  ensureMembers,
  makeCard,
  pressCb,
  sendText,
  setNow,
  useHarness,
  VO,
} from '../ghichi/helpers'
import { clearAll, golden, useGolden } from './helpers'

interface LogRow {
  id: string
  entity: string
  entity_id: string
  entity_code: string | null
  action: string
  actor_id: string
  at: number
  before_json: string | null
  after_json: string | null
}

async function allLogs(): Promise<LogRow[]> {
  return (await db.prepare('SELECT * FROM change_log ORDER BY rowid').all<LogRow>()).results
}

type State = Record<string, unknown>
/** Applies after_json of every row, in order, from the empty state: entity -> id -> merged fields (null = removed). */
function replay(logs: LogRow[]): Map<string, Map<string, State | null>> {
  const out = new Map<string, Map<string, State | null>>()
  for (const l of logs) {
    let byId = out.get(l.entity)
    if (!byId) {
      byId = new Map()
      out.set(l.entity, byId)
    }
    if (l.after_json === null) {
      byId.set(l.entity_id, null)
      continue
    }
    const prev = byId.get(l.entity_id) ?? {}
    byId.set(l.entity_id, { ...prev, ...(JSON.parse(l.after_json) as State) })
  }
  return out
}

/** Every field the replay knows must equal the column of the same name in the table. */
function expectFieldsMatchRow(label: string, state: State, row: Record<string, unknown>): number {
  let compared = 0
  for (const [k, v] of Object.entries(state)) {
    if (!(k in row)) continue
    expect(row[k], `${label}.${k}`).toEqual(v)
    compared++
  }
  return compared
}

async function checkReplayAgainstTables(logs: LogRow[]): Promise<void> {
  const state = replay(logs)

  const txns = state.get('transaction') ?? new Map()
  const rows = (await db.prepare('SELECT * FROM txn').all<Record<string, unknown>>()).results
  const byId = new Map(rows.map((r) => [String(r.id), r]))
  expect([...txns.keys()].sort(), 'mọi giao dịch có lịch sử và ngược lại').toEqual([...byId.keys()].sort())
  for (const [id, s] of txns) {
    expect(s, id).not.toBeNull()
    const compared = expectFieldsMatchRow(`txn ${id}`, s as State, byId.get(id) as Record<string, unknown>)
    expect(compared, `txn ${id} có ít nhất amount/kind/version để so`).toBeGreaterThanOrEqual(3)
  }

  const budgets = state.get('budget') ?? new Map()
  const brows = (await db.prepare('SELECT * FROM budget ORDER BY created_at, rowid').all<Record<string, unknown>>()).results
  const latest = new Map<string, Record<string, unknown>>()
  for (const b of brows) latest.set(String(b.scope), b)
  expect([...budgets.keys()].sort(), 'mọi hạn mức có lịch sử').toEqual([...latest.keys()].sort())
  for (const [scope, s] of budgets) {
    const row = latest.get(scope)!
    if (s === null) expect(row.amount, `hạn mức ${scope} đã xoá`).toBeNull()
    else expect(row.amount, `hạn mức ${scope}`).toBe((s as State).amount)
  }

  const tpls = state.get('fixed_template') ?? new Map()
  const trows = (await db.prepare('SELECT * FROM fixed_template').all<Record<string, unknown>>()).results
  expect([...tpls.keys()].sort()).toEqual(trows.map((r) => String(r.id)).sort())
  for (const [id, s] of tpls) {
    expectFieldsMatchRow(`khoản cố định ${id}`, s as State, trows.find((r) => r.id === id) as Record<string, unknown>)
  }

  const op = state.get('opening_balance')?.get('current') ?? null
  const orow = await db.prepare("SELECT * FROM opening_balance WHERE id = 'current'").first<Record<string, unknown>>()
  if (orow) {
    expect(op).not.toBeNull()
    expectFieldsMatchRow('đầu kỳ', op as State, orow)
  } else {
    expect(op).toBeNull()
  }
}

describe('inv: lịch sử golden', () => {
  useGolden()

  it('AC-INV-08: change_log golden đúng 1 dòng cho mỗi thay đổi và phát lại after_json từ trạng thái rỗng ra đúng các bảng', async () => {
    const logs = await allLogs()
    expect(logs).toHaveLength(golden.logs.length)
    const per = new Map<string, number>()
    for (const l of logs) per.set(`${l.entity}:${l.entity_id}`, (per.get(`${l.entity}:${l.entity_id}`) ?? 0) + 1)
    for (const t of golden.txns) {
      const want = 1 + (t.edited ? 1 : 0) + (t.deletedAt !== null ? 1 : 0) + (t.undone ? 2 : 0)
      expect(per.get(`transaction:${t.id}`), t.code).toBe(want)
    }
    expect(per.get('opening_balance:current')).toBe(1)
    for (const t of golden.templates) expect(per.get(`fixed_template:${t.id}`), t.id).toBe(1)
    await checkReplayAgainstTables(logs)
  }, 60_000)
})

describe('inv: lịch sử của các thao tác thật qua webhook', () => {
  useHarness('2026-01-16T03:00:00Z')

  it('AC-INV-08: mỗi thao tác nghiệp vụ ghi đúng 1 dòng change_log, thao tác không đổi dữ liệu không ghi, và phát lại after_json ra đúng trạng thái hiện tại', async () => {
    await clearAll() // this scenario starts from an empty book
    await ensureMembers()
    let minute = 0
    let expectedRows = 0
    const tick = (): void => setNow(new Date(Date.parse('2026-01-16T03:00:00Z') + ++minute * 60_000).toISOString())
    const step = async (what: string, delta: number, run: () => Promise<unknown>): Promise<void> => {
      tick()
      await run()
      expectedRows += delta
      expect((await allLogs()).length, what).toBe(expectedRows)
    }

    await step('đặt đầu kỳ', 1, () => sendText('/sodu dauky 10tr 01/01/2026', { from: CHONG }))
    await step('đặt lại đầu kỳ', 1, () => sendText('/sodu dauky 12tr 02/01/2026', { from: VO }))
    await step('đầu kỳ sai cú pháp', 0, () => sendText('/sodu dauky abc', { from: CHONG }))

    let card = await makeCard('rau 30k', CHONG)
    await step('thẻ chưa lưu', 0, async () => undefined)
    await step('đổi người trên thẻ', 0, () => pressCb(card.messageId, `d:${card.draftId}:who:vo`, VO))
    await step('lưu thẻ', 1, () => pressCb(card.messageId, `d:${card.draftId}:save`, VO))
    await step('bấm lưu lần 2', 0, () => pressCb(card.messageId, `d:${card.draftId}:save`, CHONG))
    const code = ((await db.prepare('SELECT short_code FROM txn').first<{ short_code: string }>())?.short_code) ?? ''
    expect(code).toHaveLength(4)

    card = await makeCard('thịt 50k', CHONG)
    await step('huỷ thẻ', 0, () => pressCb(card.messageId, `d:${card.draftId}:cancel`, CHONG))
    card = await makeCard('thưởng 5tr', CHONG)
    await step('lưu khoản thu', 1, () => pressCb(card.messageId, `d:${card.draftId}:save`, CHONG))

    await step('sửa số tiền', 1, () => sendText(`/sua ${code} 45k`, { from: CHONG }))
    await step('sửa mã không có', 0, () => sendText('/sua ZZZZ 45k', { from: CHONG }))
    const id = ((await db.prepare('SELECT id FROM txn WHERE short_code = ?').bind(code).first<{ id: string }>())?.id) ?? ''
    await step('hỏi xoá', 0, () => pressCb(9001, `t:${id}:del`, CHONG))
    await step('xoá', 1, () => pressCb(9001, `t:${id}:delok`, CHONG))
    await step('xoá lần 2', 0, () => pressCb(9001, `t:${id}:delok`, CHONG))
    await step('hoàn tác', 1, () => sendText(`/hoantac ${code}`, { from: VO }))
    await step('hoàn tác khi chưa xoá', 0, () => sendText(`/hoantac ${code}`, { from: VO }))

    await step('đặt hạn mức danh mục', 1, () => sendText('/hanmuc di cho 3tr', { from: CHONG }))
    await step('sửa hạn mức', 1, () => sendText('/hanmuc di cho 2tr', { from: VO }))
    await step('đặt hạn mức tổng', 1, () => sendText('/hanmuc tong 10tr', { from: CHONG }))
    await step('xoá hạn mức', 1, () => sendText('/hanmuc xoa di cho', { from: CHONG }))
    await step('xem hạn mức', 0, () => sendText('/hanmuc', { from: CHONG }))
    await step('hạn mức sai', 0, () => sendText('/hanmuc di cho 0', { from: CHONG }))

    await step('thêm khoản cố định', 1, () => sendText('/codinh them Tiền nhà; 5tr; 20; Nhà cửa; ck', { from: CHONG }))
    const tpl = await db.prepare('SELECT short_code FROM fixed_template').first<{ short_code: string }>()
    expect(tpl?.short_code).toBeDefined()
    await step('sửa khoản cố định', 1, () => sendText(`/codinh sua ${tpl?.short_code} sotien 6tr`, { from: VO }))
    await step('tắt khoản cố định', 1, () => sendText(`/codinh tat ${tpl?.short_code}`, { from: CHONG }))
    await step('bật lại khoản cố định (tat đảo trạng thái)', 1, () => sendText(`/codinh tat ${tpl?.short_code}`, { from: CHONG }))
    await step('lệnh xem', 0, async () => {
      await sendText('/homnay', { from: CHONG })
      await sendText('/thang', { from: CHONG })
      await sendText('/sodu', { from: CHONG })
      await sendText('/lichsu', { from: CHONG })
    })

    // 20/01/2026 07:00 VN: the job creates the occurrence and its reminder; paying it is one confirmation
    tick()
    const calls = await runCron('2026-01-20T00:00:00Z')
    const reminder = calls.find((c) => c.method === 'sendMessage' && (c.params.reply_markup?.inline_keyboard ?? []).flat().some((b) => b.callback_data.startsWith('f:')))
    expect(reminder, 'nhắc khoản cố định').toBeDefined()
    expect((await allLogs()).length, 'cron không ghi lịch sử').toBe(expectedRows)
    const btn = (reminder?.params.reply_markup?.inline_keyboard ?? []).flat()[0]
    await step('bấm Đã trả', 1, () => pressCb(reminder?.resultId ?? 0, btn?.callback_data ?? '', VO))
    await step('bấm Đã trả lần 2', 0, () => pressCb(reminder?.resultId ?? 0, btn?.callback_data ?? '', CHONG))

    const logs = await allLogs()
    expect(logs.map((l) => `${l.entity}/${l.action}`)).toEqual([
      'opening_balance/tao',
      'opening_balance/sua',
      'transaction/tao',
      'transaction/tao',
      'transaction/sua',
      'transaction/xoa',
      'transaction/hoan_tac',
      'budget/tao',
      'budget/sua',
      'budget/tao',
      'budget/xoa',
      'fixed_template/tao',
      'fixed_template/sua',
      'fixed_template/sua',
      'fixed_template/sua',
      'transaction/xac_nhan',
    ])
    await checkReplayAgainstTables(logs)
  }, 300_000)
})
