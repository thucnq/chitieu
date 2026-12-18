import { describe, expect, it } from 'vitest'
import {
  CHONG,
  VO,
  buttonsOf,
  db,
  lastOf,
  logs,
  ofMethod,
  pressCb,
  seedTxn,
  sendText,
  setNow,
  tg,
  snapshot,
  txnById,
  useSuaxoaHarness,
  NOW_MS,
} from './helpers'

function texts(calls: { method: string; params: { text?: string } }[]): string {
  return ofMethod(calls as never, 'sendMessage')
    .map((c) => c.params.text ?? '')
    .join('\n')
}

describe('suaxoa delete and undo', () => {
  useSuaxoaHarness()

  it('AC-SUAXOA-08: bấm Xoá thì hỏi lại với nút Xoá/Không, chưa xoá; bấm Không không đổi gì', async () => {
    await seedTxn()
    const before = await snapshot()
    const q = await pressCb(7001, 't:txn-k7qx:del', CHONG)
    expect(ofMethod(q.calls, 'answerCallbackQuery').length).toBeGreaterThan(0)
    const ask = lastOf(q.calls, 'sendMessage')
    expect(ask?.params.text).toContain('Xoá K7QX (30.000 ₫ Đi chợ)?')
    const btns = buttonsOf(ask?.params ?? {})
    expect(btns.find((b) => b.text === 'Xoá')?.callback_data).toBe('t:txn-k7qx:delok')
    expect(btns.find((b) => b.text === 'Không')?.callback_data).toBe('t:txn-k7qx:delno')
    expect(await snapshot()).toBe(before)

    const no = await pressCb(ask?.resultId ?? 0, 't:txn-k7qx:delno', CHONG)
    expect(ofMethod(no.calls, 'answerCallbackQuery').length).toBeGreaterThan(0)
    expect(no.calls.some((c) => c.method.startsWith('edit'))).toBe(true)
    expect(await snapshot()).toBe(before)
  })

  it('AC-SUAXOA-09: bấm Xoá là xoá mềm, 1 dòng change_log, bấm 2 lần không thêm, có mention theo AC-07', async () => {
    await seedTxn()
    const ok = await pressCb(9001, 't:txn-k7qx:delok', CHONG)
    expect(ofMethod(ok.calls, 'answerCallbackQuery').length).toBeGreaterThan(0)
    const msg = lastOf(ok.calls, 'sendMessage')
    expect(msg?.params.text).toContain('Đã xoá K7QX. Hoàn tác: /hoantac K7QX (trong 30 ngày)')
    expect(msg?.params.text ?? '').not.toContain('tg://user')
    const t = await txnById()
    expect(t?.deleted_at).toBe(NOW_MS)
    const l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ action: 'xoa', entity_code: 'K7QX', actor_id: '1001' })

    const again = await pressCb(9001, 't:txn-k7qx:delok', CHONG)
    expect(
      ofMethod(again.calls, 'answerCallbackQuery').some((c) => c.params.text === 'Đã xoá rồi'),
    ).toBe(true)
    expect(await logs()).toHaveLength(1)
    expect((await txnById())?.deleted_at).toBe(NOW_MS)

    // Vợ xoá giao dịch của Chồng: mention Chồng
    await seedTxn({ id: 'txn-m2yz', code: 'M2YZ', messageId: 7002 })
    const byVo = await pressCb(9002, 't:txn-m2yz:delok', VO)
    const m = lastOf(byVo.calls, 'sendMessage')
    expect(m?.params.parse_mode).toBe('HTML')
    expect(m?.params.text).toContain('<a href="tg://user?id=1001">Chồng</a>')
    const row = await db
      .prepare("SELECT COUNT(*) AS n FROM txn WHERE id = 'txn-m2yz'")
      .first<{ n: number }>()
    expect(row?.n).toBe(1)
  })

  it('AC-SUAXOA-10: hoàn tác lúc 15/01/2027 09:59 VN khôi phục giao dịch bị xoá 16/12/2026 10:00 VN', async () => {
    await seedTxn({ deletedAt: NOW_MS })
    setNow('2027-01-15T02:59:00Z')
    const { calls } = await sendText('/hoantac K7QX', { from: CHONG })
    expect(texts(calls)).toContain('Đã khôi phục K7QX')
    const t = await txnById()
    expect(t?.deleted_at).toBeNull()
    expect(t?.version).toBe(2)
    const l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ action: 'hoan_tac', entity_code: 'K7QX', actor_id: '1001' })
  })

  it('AC-SUAXOA-10: hoàn tác giao dịch chi đẩy danh mục lên 80% thì gửi cảnh báo mốc 80% như AC-HANMUC-07', async () => {
    await seedTxn({ amount: 100000, deletedAt: NOW_MS })
    await seedTxn({ id: 'txn-oth1', code: 'O7H1', amount: 2300000, messageId: 7002 })
    await db
      .prepare(
        "INSERT INTO budget (id, scope, category_id, amount, effective_month, created_by_id, created_at) VALUES ('b-1', 'chi_di_cho', 'chi_di_cho', 3000000, '2026-12', '1001', 0)",
      )
      .run()
    const { calls } = await sendText('/hoantac K7QX', { from: CHONG })
    const sent = texts(calls)
    expect(sent).toContain('Đã khôi phục K7QX')
    expect(sent).toContain('⚠️ Đi chợ đã dùng 80% hạn mức tháng (2,4tr / 3tr)')
    const a = (
      await db.prepare('SELECT kind, scope, period FROM alert_sent').all<{
        kind: string
        scope: string
        period: string
      }>()
    ).results
    expect(a).toEqual([{ kind: 'moc80', scope: 'chi_di_cho', period: '2026-12' }])
  })

  it('AC-SUAXOA-09: xác nhận xoá tăng version và ghi version trong change_log', async () => {
    await seedTxn()
    const oldVersion = (await txnById())?.version ?? 0
    await pressCb(9001, 't:txn-k7qx:delok', CHONG)
    expect((await txnById())?.version).toBe(oldVersion + 1)
    const l = (await logs()).filter((r) => r.action === 'xoa')
    expect(l).toHaveLength(1)
    const before = JSON.parse(l[0]?.before_json ?? 'null') as { version: number }
    const after = JSON.parse(l[0]?.after_json ?? 'null') as { version: number }
    expect(before.version).toBe(oldVersion)
    expect(after.version).toBe(oldVersion + 1)
  })

  it('AC-SUAXOA-11: hoàn tác bị từ chối khi quá 30 ngày hoặc chưa bị xoá, D1 không đổi', async () => {
    await seedTxn({ deletedAt: NOW_MS })
    setNow('2027-01-15T03:01:00Z')
    const before = await snapshot()
    const late = await sendText('/hoantac K7QX', { from: CHONG })
    expect(texts(late.calls)).toContain('Đã quá 30 ngày, không hoàn tác được')
    expect(await snapshot()).toBe(before)

    await seedTxn({ id: 'txn-m2yz', code: 'M2YZ', messageId: 7002 })
    const mid = await snapshot()
    const live = await sendText('/hoantac M2YZ', { from: CHONG })
    expect(texts(live.calls)).toContain('M2YZ chưa bị xoá')
    expect(await snapshot()).toBe(mid)
  })

  it('AC-SUAXOA-12: sửa giao dịch đã xoá mềm bị từ chối, D1 không đổi', async () => {
    await seedTxn({ deletedAt: NOW_MS })
    const before = await snapshot()
    const { calls } = await sendText('/sua K7QX 70k', { from: CHONG })
    expect(texts(calls)).toContain('K7QX đã bị xoá, dùng /hoantac K7QX trước')
    expect(await snapshot()).toBe(before)
  })

  it('AC-SUAXOA-14: người lạ không sửa/xoá/hoàn tác được, không gọi Telegram, D1 không đổi', async () => {
    await seedTxn()
    await seedTxn({ id: 'txn-d3lx', code: 'D3LX', messageId: 7002, deletedAt: NOW_MS })
    const before = await snapshot()
    const start = tg.calls.length
    const a = await sendText('/sua K7QX 70k', { from: 3003 })
    const b = await sendText('/hoantac D3LX', { from: 3003 })
    const c = await pressCb(7001, 't:txn-k7qx:del', 3003)
    const d = await pressCb(7001, 't:txn-k7qx:delok', 3003)
    for (const r of [a, b, c, d]) expect(r.res.status).toBe(200)
    expect(tg.calls.length).toBe(start)
    expect(await snapshot()).toBe(before)
  })
})
