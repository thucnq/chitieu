import { describe, expect, it, vi } from 'vitest'
import { SHORT_CODE_ALPHABET, shortCode } from '../../src/features/ghichi/ids'
import {
  CHONG,
  VO,
  allTxn,
  db,
  logs,
  makeCard,
  ofMethod,
  pressCb,
  rows,
  seedTxn,
  sendText,
  tg,
  txnById,
  useSuaxoaHarness,
} from './helpers'

describe('suaxoa concurrency, codes, budget', () => {
  useSuaxoaHarness()

  it('AC-SUAXOA-06: hai lệnh sửa đồng thời, đúng 1 thắng, người thua nhận thông báo kèm tên người thắng', async () => {
    await seedTxn()
    const start = tg.calls.length
    const [a, b] = await Promise.all([
      sendText('/sua K7QX 70k', { from: CHONG }),
      sendText('/sua K7QX 50k', { from: VO }),
    ])
    expect(a.res.status).toBe(200)
    expect(b.res.status).toBe(200)
    const t = await txnById()
    expect(t?.version).toBe(2)
    const l = await logs()
    expect(l.filter((r) => r.action === 'sua')).toHaveLength(1)
    const winner = t?.amount === 70000 ? 'Chồng' : 'Vợ'
    expect([70000, 50000]).toContain(t?.amount)
    const sent = ofMethod(tg.calls.slice(start), 'sendMessage').map((c) => c.params.text ?? '')
    expect(sent.some((x) => x.includes(`K7QX vừa được ${winner} sửa, xem lại rồi thử lại`))).toBe(
      true,
    )
  })

  it('AC-SUAXOA-13: mã ngắn 4 ký tự đúng bảng, UNIQUE trong D1, sinh trùng thì sinh lại', async () => {
    expect(SHORT_CODE_ALPHABET).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ23456789')
    for (let i = 0; i < 2000; i++) {
      expect(shortCode()).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
    }

    await seedTxn({ id: 'txn-aaaa', code: 'AAAA', messageId: 7100 })
    await expect(
      db
        .prepare(
          `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, created_at, updated_at)
           VALUES ('txn-dup', 'AAAA', 'chi', 1000, 'chi_di_cho', '1001', '1001', '2026-12-16', 0, 0)`,
        )
        .run(),
    ).rejects.toThrow()

    const orig = crypto.getRandomValues.bind(crypto)
    let forced = false
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(((arr: ArrayBufferView) => {
      if (!forced && arr.byteLength === 4) {
        forced = true
        new Uint8Array(arr.buffer, arr.byteOffset, 4).fill(0)
        return arr
      }
      return orig(arr as Uint8Array)
    }) as never)

    const card = await makeCard('rau 30k')
    await pressCb(card.messageId, `d:${card.draftId}:save`, CHONG)
    const saved = (await allTxn()).filter((x) => x.id !== 'txn-aaaa')
    expect(saved).toHaveLength(1)
    expect(saved[0]?.short_code).not.toBe('AAAA')
    expect(saved[0]?.short_code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
  })

  it('AC-SUAXOA-15: sửa tăng số tiền làm vượt 80% hạn mức thì gửi cảnh báo mốc 80%', async () => {
    await seedTxn()
    await seedTxn({ id: 'txn-oth1', code: 'O7H1', amount: 2270000, messageId: 7002 })
    await db
      .prepare(
        "INSERT INTO budget (id, scope, category_id, amount, effective_month, created_by_id, created_at) VALUES ('b-1', 'chi_di_cho', 'chi_di_cho', 3000000, '2026-12', '1001', 0)",
      )
      .run()
    const { calls } = await sendText('/sua K7QX 130k', { from: CHONG })
    const sent = ofMethod(calls, 'sendMessage').map((c) => c.params.text ?? '')
    expect(sent.some((x) => x.includes('⚠️ Đi chợ đã dùng 80% hạn mức tháng (2,4tr / 3tr)'))).toBe(
      true,
    )
    const a = await rows<{ kind: string; scope: string; period: string }>(
      'SELECT kind, scope, period FROM alert_sent',
    )
    expect(a).toEqual([{ kind: 'moc80', scope: 'chi_di_cho', period: '2026-12' }])
  })
})
