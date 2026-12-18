import { describe, expect, it } from 'vitest'
import {
  CHONG,
  VO,
  buttonsOf,
  count,
  json,
  lastOf,
  logs,
  ofMethod,
  pressCb,
  replyTo7001,
  seedTxn,
  sendText,
  setNow,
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

describe('suaxoa edit', () => {
  useSuaxoaHarness()

  it('AC-SUAXOA-01: Chồng reply "sửa 70k" vào tin đã lưu thì sửa số tiền, version 2, có change_log', async () => {
    await seedTxn()
    const { res, calls } = await sendText('sửa 70k', { from: CHONG, replyTo: replyTo7001() })
    expect(res.status).toBe(200)
    expect(texts(calls)).toContain('Đã sửa K7QX: 30.000 ₫ → 70.000 ₫')
    const t = await txnById()
    expect(t?.amount).toBe(70000)
    expect(t?.version).toBe(2)
    expect(t?.updated_at).toBe(NOW_MS)
    const l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({
      entity: 'transaction',
      entity_id: 'txn-k7qx',
      entity_code: 'K7QX',
      action: 'sua',
      actor_id: '1001',
    })
    expect(json(l[0]?.before_json ?? null)).toEqual({ amount: 30000, version: 1 })
    expect(json(l[0]?.after_json ?? null)).toEqual({ amount: 70000, version: 2 })
  })

  it('AC-SUAXOA-02: sửa người, danh mục, ngày, mỗi lần version +1 và 1 dòng change_log đúng trường', async () => {
    await seedTxn()
    const a = await sendText('sửa người vợ', { from: CHONG, replyTo: replyTo7001() })
    expect(texts(a.calls)).toContain('Đã sửa K7QX: Người chi Chồng → Vợ')
    const b = await sendText('sửa danh mục y tế', { from: CHONG, replyTo: replyTo7001() })
    expect(texts(b.calls)).toContain('Đã sửa K7QX: Danh mục Đi chợ → Y tế')
    const c = await sendText('sua ngay 14/12', { from: CHONG, replyTo: replyTo7001() })
    expect(texts(c.calls)).toContain('Đã sửa K7QX: Ngày 16/12 → 14/12')

    const t = await txnById()
    expect(t).toMatchObject({
      spender_id: '1002',
      category_id: 'chi_y_te',
      txn_date: '2026-12-14',
      version: 4,
    })
    const l = await logs()
    expect(l).toHaveLength(3)
    expect(l.every((r) => r.action === 'sua' && r.entity_code === 'K7QX')).toBe(true)
    expect(json(l[0]?.before_json ?? null)).toEqual({ spender_id: '1001', version: 1 })
    expect(json(l[0]?.after_json ?? null)).toEqual({ spender_id: '1002', version: 2 })
    expect(json(l[1]?.before_json ?? null)).toEqual({ category_id: 'chi_di_cho', version: 2 })
    expect(json(l[1]?.after_json ?? null)).toEqual({ category_id: 'chi_y_te', version: 3 })
    expect(json(l[2]?.before_json ?? null)).toEqual({ txn_date: '2026-12-16', version: 3 })
    expect(json(l[2]?.after_json ?? null)).toEqual({ txn_date: '2026-12-14', version: 4 })
  })

  it('AC-SUAXOA-03: /sua k7qx 70k như reply; nút ✏️ gửi hướng dẫn và reply vào hướng dẫn sửa được', async () => {
    await seedTxn()
    const cmd = await sendText('/sua k7qx 70k', { from: CHONG })
    expect(texts(cmd.calls)).toContain('Đã sửa K7QX: 30.000 ₫ → 70.000 ₫')
    expect((await txnById())?.amount).toBe(70000)
    expect((await txnById())?.version).toBe(2)
    expect(await logs()).toHaveLength(1)

    const btn = await pressCb(7001, 't:txn-k7qx:edit', CHONG)
    expect(ofMethod(btn.calls, 'answerCallbackQuery').length).toBeGreaterThan(0)
    const guide = lastOf(btn.calls, 'sendMessage')
    const guideText = guide?.params.text ?? ''
    expect(guideText).toContain(
      'Reply tin này: sửa 70k | sửa người vợ | sửa danh mục ... | sửa ngày dd/mm',
    )
    expect(guideText).toContain('K7QX')

    const r = await sendText('sửa 90k', {
      from: CHONG,
      replyTo: { messageId: guide?.resultId ?? 0, isBot: true, text: guideText },
    })
    expect(texts(r.calls)).toContain('Đã sửa K7QX: 70.000 ₫ → 90.000 ₫')
    expect((await txnById())?.amount).toBe(90000)
  })

  it('AC-SUAXOA-04: mã không tồn tại thì báo không tìm thấy, D1 không đổi', async () => {
    await seedTxn()
    const before = await snapshot()
    const { res, calls } = await sendText('/sua ZZZZ 70k', { from: CHONG })
    expect(res.status).toBe(200)
    expect(texts(calls)).toContain('Không tìm thấy giao dịch ZZZZ')
    expect(await snapshot()).toBe(before)
  })

  it('AC-SUAXOA-04: reply "sửa 70k" vào tin bot không ứng với giao dịch nào thì báo không tìm thấy, không tạo draft/txn', async () => {
    await seedTxn()
    const draftsBefore = await count('draft')
    const txnsBefore = await count('txn')
    const { res, calls } = await sendText('sửa 70k', {
      from: CHONG,
      replyTo: {
        messageId: 7999,
        isBot: true,
        text: '⚠️ Đi chợ đã dùng 80% hạn mức tháng (2,4tr / 3tr)',
      },
    })
    expect(res.status).toBe(200)
    expect(texts(calls)).toContain('Không tìm thấy giao dịch')
    expect(await count('draft')).toBe(draftsBefore)
    expect(await count('txn')).toBe(txnsBefore)
    expect((await txnById())?.amount).toBe(30000)
  })

  it('AC-SUAXOA-02: sửa ngày dd/mm qua ranh giới năm lấy năm trước, không coi là tương lai', async () => {
    await seedTxn({ date: '2026-12-30' })
    setNow('2027-01-03T03:00:00Z')
    const { calls } = await sendText('sửa ngày 28/12', { from: CHONG, replyTo: replyTo7001() })
    expect(texts(calls)).not.toContain('Không ghi được ngày trong tương lai')
    expect((await txnById())?.txn_date).toBe('2026-12-28')
    expect((await txnById())?.version).toBe(2)
  })

  it('AC-SUAXOA-05: nội dung sửa không hợp lệ báo lỗi cụ thể kèm cú pháp, D1 không đổi', async () => {
    await seedTxn()
    const before = await snapshot()
    const cases: [string, string][] = [
      ['sửa abc', 'Không hiểu nội dung sửa'],
      ['sửa danh mục xyz', 'Không có danh mục xyz'],
      ['sửa ngày 31/02', 'Ngày 31/02 không hợp lệ'],
      ['sửa ngày 20/12', 'Không ghi được ngày trong tương lai'],
      ['sửa 0k', 'Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫'],
    ]
    for (const [text, expected] of cases) {
      const { calls } = await sendText(text, { from: CHONG, replyTo: replyTo7001() })
      const out = texts(calls)
      expect(out, text).toContain(expected)
      expect(out, text).toContain('Cú pháp:')
    }
    expect(await snapshot()).toBe(before)
  })

  it('AC-SUAXOA-07: Vợ sửa giao dịch của Chồng thì mention Chồng; Chồng tự sửa thì không mention', async () => {
    await seedTxn()
    const a = await sendText('sửa 70k', { from: VO, replyTo: replyTo7001() })
    const msg = lastOf(a.calls, 'sendMessage')
    expect(msg?.params.parse_mode).toBe('HTML')
    expect(msg?.params.text).toContain('<a href="tg://user?id=1001">Chồng</a>')
    expect(msg?.params.text).toContain('30.000 ₫ → 70.000 ₫')

    // chỉ entered_by là Chồng, spender là Vợ: vẫn mention Chồng
    await seedTxn({ id: 'txn-m2yz', code: 'M2YZ', spender: '1002', enteredBy: '1001', messageId: 7002 })
    const b = await sendText('/sua m2yz 70k', { from: VO })
    expect(lastOf(b.calls, 'sendMessage')?.params.text).toContain(
      '<a href="tg://user?id=1001">Chồng</a>',
    )

    // Chồng tự sửa giao dịch của chính mình
    await seedTxn({ id: 'txn-s3ab', code: 'S3AB', messageId: 7003 })
    const c = await sendText('/sua s3ab 70k', { from: CHONG })
    const own = lastOf(c.calls, 'sendMessage')
    expect(own?.params.text).toContain('Đã sửa S3AB')
    expect(own?.params.text ?? '').not.toContain('tg://user')
    expect(buttonsOf(own?.params ?? {})).toBeDefined()
  })

  it('AC-SUAXOA-VALIDATION: số tiền âm, quá lớn, thẻ script, mã lạ không làm đổi D1', async () => {
    await seedTxn()
    const before = await snapshot()
    const bad = [
      '/sua K7QX -50000',
      '/sua K7QX 1000000001',
      '/sua K7QX 99999999999999999999',
      '/sua K7QX danh mục <script>alert(1)</script>',
      '/sua K7QX ngày ' + '9'.repeat(5000),
      '/sua <script>alert(1)</script> 70k',
      "/sua K7QX'; DROP TABLE txn;-- 70k",
      '/sua ' + 'A'.repeat(5000) + ' 70k',
    ]
    for (const text of bad) {
      const { res, calls } = await sendText(text, { from: CHONG })
      expect(res.status, text).toBe(200)
      for (const c of ofMethod(calls, 'sendMessage')) {
        expect(c.params.text ?? '', text).not.toContain('<script>')
      }
    }
    expect(await snapshot()).toBe(before)
  })
})
