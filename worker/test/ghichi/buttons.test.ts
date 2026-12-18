import { describe, expect, it } from 'vitest'
import {
  CHONG,
  VO,
  allTxn,
  buttonsOf,
  count,
  db,
  draftById,
  lastOf,
  makeCard,
  ofMethod,
  pressCb,
  rows,
  sendText,
  setNow,
  tg,
  useHarness,
} from './helpers'

const FIVE = ['✅ Lưu', '👤 Người', '🏷 Danh mục', '📅 Ngày', '❌ Huỷ']

describe('ghichi buttons', () => {
  useHarness()

  it('AC-GHICHI-05: huỷ thẻ thì thẻ "Đã huỷ" không nút, draft huy, không giao dịch', async () => {
    const card = await makeCard('rau 30k')
    const { calls } = await pressCb(card.messageId, `d:${card.draftId}:cancel`, VO)
    const edit = lastOf(calls, 'editMessageText')!
    expect(edit.params.message_id).toBe(card.messageId)
    expect(edit.params.text).toBe('❌ Đã huỷ')
    expect(buttonsOf(edit.params)).toHaveLength(0)
    expect(ofMethod(calls, 'answerCallbackQuery').length).toBeGreaterThanOrEqual(1)
    expect((await draftById(card.draftId))!.status).toBe('huy')
    expect(await count('txn')).toBe(0)
    expect(await count('change_log')).toBe(0)
  })

  it('AC-GHICHI-06: thẻ hết hạn sau 10 phút, 10:09:59 còn lưu được, 10:10:01 thì không', async () => {
    const late = await makeCard('rau 30k')
    const ok = await makeCard('thịt 50k')
    setNow('2026-12-16T03:09:59Z')
    await pressCb(ok.messageId, `d:${ok.draftId}:save`)
    expect(await count('txn')).toBe(1)
    expect((await draftById(ok.draftId))!.status).toBe('da_luu')

    setNow('2026-12-16T03:10:01Z')
    const { calls } = await pressCb(late.messageId, `d:${late.draftId}:save`)
    expect(await count('txn')).toBe(1)
    expect(await count('change_log')).toBe(1)
    expect(ofMethod(calls, 'answerCallbackQuery').map((c) => c.params.text)).toContain(
      'Thẻ đã hết hạn, hãy nhắn lại',
    )
    const edit = lastOf(calls, 'editMessageText')!
    expect(edit.params.text).toBe('⌛ Hết hạn')
    expect((await draftById(late.draftId))!.status).toBe('het_han')
  })

  it('AC-GHICHI-07: bấm Lưu hai lần hoặc đồng thời chỉ ghi 1 giao dịch, lần sau nhận "Đã lưu rồi"', async () => {
    const seq = await makeCard('rau 30k')
    await pressCb(seq.messageId, `d:${seq.draftId}:save`, CHONG)
    const again = await pressCb(seq.messageId, `d:${seq.draftId}:save`, CHONG)
    expect(await count('txn')).toBe(1)
    expect(await count('change_log')).toBe(1)
    expect(ofMethod(again.calls, 'answerCallbackQuery').map((c) => c.params.text)).toContain(
      'Đã lưu rồi',
    )

    const conc = await makeCard('thịt 120k')
    const start = tg.calls.length
    const [a, b] = await Promise.all([
      pressCb(conc.messageId, `d:${conc.draftId}:save`, CHONG),
      pressCb(conc.messageId, `d:${conc.draftId}:save`, VO),
    ])
    expect(a.res.status).toBe(200)
    expect(b.res.status).toBe(200)
    const forDraft = await rows<{ n: number }>(
      'SELECT COUNT(*) AS n FROM txn WHERE draft_id = ?',
      conc.draftId,
    )
    expect(forDraft[0]!.n).toBe(1)
    expect(await count('txn')).toBe(2)
    expect(await count('change_log')).toBe(2)
    const answers = tg.calls
      .slice(start)
      .filter((c) => c.method === 'answerCallbackQuery')
      .map((c) => c.params.text)
    expect(answers.filter((t) => t === 'Đã lưu rồi')).toHaveLength(1)
  })

  it('AC-GHICHI-08: đổi người chi trên thẻ, giữ 5 nút, chưa lưu giao dịch', async () => {
    const card = await makeCard('rau 30k', CHONG)
    const menu = await pressCb(card.messageId, `d:${card.draftId}:who`)
    const menuEdit = lastOf(menu.calls, 'editMessageText')!
    expect(menuEdit.params.message_id).toBe(card.messageId)
    const opts = buttonsOf(menuEdit.params)
    expect(opts.map((b) => b.text)).toEqual(['Chồng', 'Vợ'])
    expect(opts.map((b) => b.callback_data)).toEqual([
      `d:${card.draftId}:who:chong`,
      `d:${card.draftId}:who:vo`,
    ])

    const pick = await pressCb(card.messageId, `d:${card.draftId}:who:vo`)
    const edit = lastOf(pick.calls, 'editMessageText')!
    expect(edit.params.text).toContain('Người chi: Vợ')
    expect(buttonsOf(edit.params).map((b) => b.text)).toEqual(FIVE)
    const d = (await draftById(card.draftId))!
    expect(d.spender_id).toBe('1002')
    expect(d.status).toBe('cho')
    expect(await count('txn')).toBe(0)
  })

  it('AC-GHICHI-09: đổi danh mục, chỉ hiện danh mục chi đang dùng, chọn Y tế thì thẻ hiển thị Y tế', async () => {
    await db.prepare("UPDATE category SET active = 0 WHERE id = 'chi_hieu_hi'").run()
    try {
      const card = await makeCard('rau 30k')
      const menu = await pressCb(card.messageId, `d:${card.draftId}:cat`)
      const opts = buttonsOf(lastOf(menu.calls, 'editMessageText')!.params)
      const expected = await rows<{ id: string; name: string }>(
        "SELECT id, name FROM category WHERE kind = 'chi' AND active = 1 ORDER BY sort_order",
      )
      expect(expected.length).toBe(9)
      expect(opts.map((b) => b.text).sort()).toEqual(expected.map((c) => c.name).sort())
      expect(opts.map((b) => b.text)).not.toContain('Hiếu hỉ')
      expect(opts.map((b) => b.text)).not.toContain('Lương')
      expect(opts.map((b) => b.callback_data).sort()).toEqual(
        expected.map((c) => `d:${card.draftId}:cat:${c.id}`).sort(),
      )

      const pick = await pressCb(card.messageId, `d:${card.draftId}:cat:chi_y_te`)
      const edit = lastOf(pick.calls, 'editMessageText')!
      expect(edit.params.text).toContain('Y tế')
      expect(buttonsOf(edit.params).map((b) => b.text)).toEqual(FIVE)
      expect((await draftById(card.draftId))!.category_id).toBe('chi_y_te')
      expect(await count('txn')).toBe(0)
    } finally {
      await db.prepare("UPDATE category SET active = 1 WHERE id = 'chi_hieu_hi'").run()
    }
  })

  it('AC-GHICHI-10: đổi ngày bằng nút Hôm qua hoặc reply 14/12, ngày tương lai bị từ chối', async () => {
    const card = await makeCard('rau 30k')
    const menu = await pressCb(card.messageId, `d:${card.draftId}:date`)
    const opts = buttonsOf(lastOf(menu.calls, 'editMessageText')!.params)
    expect(opts.map((b) => b.text)).toEqual(['Hôm nay', 'Hôm qua', 'Hôm kia'])
    expect(opts.map((b) => b.callback_data)).toEqual(
      [0, 1, 2].map((n) => `d:${card.draftId}:date:${n}`),
    )

    const pick = await pressCb(card.messageId, `d:${card.draftId}:date:1`)
    const edit = lastOf(pick.calls, 'editMessageText')!
    expect(edit.params.text).toContain('Ngày 15/12')
    expect(buttonsOf(edit.params).map((b) => b.text)).toEqual(FIVE)
    expect((await draftById(card.draftId))!.txn_date).toBe('2026-12-15')

    const reply = await sendText('14/12', {
      from: CHONG,
      replyTo: { messageId: card.messageId, isBot: true },
    })
    expect((await draftById(card.draftId))!.txn_date).toBe('2026-12-14')
    expect(reply.calls.some((c) => (c.params.text ?? '').includes('Ngày 14/12'))).toBe(true)

    const future = await sendText('20/12', {
      from: CHONG,
      replyTo: { messageId: card.messageId, isBot: true },
    })
    const msg = ofMethod(future.calls, 'sendMessage')
    expect(msg.map((c) => c.params.text)).toContain('Không ghi được ngày trong tương lai')
    expect((await draftById(card.draftId))!.txn_date).toBe('2026-12-14')
    expect(await count('txn')).toBe(0)
  })

  it('AC-GHICHI-16: nút của thẻ không tồn tại hoặc bị sửa tay thì báo "Không tìm thấy thẻ"', async () => {
    const real = await makeCard('rau 30k')
    const draftsBefore = await rows('SELECT * FROM draft ORDER BY id')
    for (const data of [
      'd:khong-ton-tai:save',
      'd:khong-ton-tai:cancel',
      'd:::',
      'd:',
      'rac-ruoi',
    ]) {
      const { res, calls } = await pressCb(real.messageId, data)
      expect(res.status).toBe(200)
      expect(
        ofMethod(calls, 'answerCallbackQuery').map((c) => c.params.text),
        data,
      ).toContain('Không tìm thấy thẻ')
      expect(ofMethod(calls, 'editMessageText'), data).toHaveLength(0)
    }
    expect(await count('txn')).toBe(0)
    expect(await count('change_log')).toBe(0)
    expect(await rows('SELECT * FROM draft ORDER BY id')).toEqual(draftsBefore)
    expect(await allTxn()).toHaveLength(0)

    // draft thật nhưng message_id của nút không khớp thẻ
    const wrong = await pressCb(real.messageId + 777, `d:${real.draftId}:save`)
    expect(wrong.res.status).toBe(200)
    expect(ofMethod(wrong.calls, 'answerCallbackQuery').map((c) => c.params.text)).toContain(
      'Không tìm thấy thẻ',
    )
    expect(ofMethod(wrong.calls, 'editMessageText')).toHaveLength(0)
    expect((await draftById(real.draftId))!.status).toBe('cho')
    expect(await count('txn')).toBe(0)
    expect(await rows('SELECT * FROM draft ORDER BY id')).toEqual(draftsBefore)
  })
})
