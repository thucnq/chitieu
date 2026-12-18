import { describe, expect, it } from 'vitest'
import {
  CHONG,
  VO,
  allTxn,
  buttonsOf,
  cardCalls,
  count,
  draftById,
  lastOf,
  makeCard,
  ofMethod,
  pressCb,
  rows,
  sendText,
  toCard,
  useHarness,
} from './helpers'

const NOW_MS = Date.parse('2026-12-16T03:00:00Z')

describe('ghichi card', () => {
  useHarness()

  it('AC-GHICHI-01: thẻ xem trước cho 1 khoản chi, 5 nút, draft cho hết hạn sau 10 phút', async () => {
    const txnBefore = await count('txn')
    const { res, calls } = await sendText('rau 30k', { from: CHONG })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    const cards = cardCalls(calls)
    expect(cards).toHaveLength(1)
    const card = toCard(cards[0]!)
    expect(card.call.params.chat_id).toBe(-100123)
    expect(card.text).toBe('Chi · 30.000 ₫ · Đi chợ · Người chi: Chồng · Ngày 16/12 · Ghi chú: rau')
    const buttons = buttonsOf(card.call.params)
    expect(buttons.map((b) => b.text)).toEqual([
      '✅ Lưu',
      '👤 Người',
      '🏷 Danh mục',
      '📅 Ngày',
      '❌ Huỷ',
    ])
    expect(cards[0]!.params.reply_markup?.inline_keyboard).toHaveLength(1)
    expect(buttons.map((b) => b.callback_data)).toEqual(
      ['save', 'who', 'cat', 'date', 'cancel'].map((a) => `d:${card.draftId}:${a}`),
    )
    const drafts = await rows<{
      id: string
      status: string
      expires_at: number
      message_id: number
    }>('SELECT id, status, expires_at, message_id FROM draft')
    expect(drafts).toHaveLength(1)
    expect(drafts[0]!.id).toBe(card.draftId)
    expect(drafts[0]!.status).toBe('cho')
    expect(drafts[0]!.expires_at).toBe(NOW_MS + 10 * 60 * 1000)
    expect(drafts[0]!.message_id).toBe(card.messageId)
    expect(await count('txn')).toBe(txnBefore)
  })

  it('AC-GHICHI-02: bấm Lưu thì ghi giao dịch, change_log tao, sửa thẻ, answerCallbackQuery', async () => {
    const card = await makeCard('rau 30k', CHONG)
    const { calls } = await pressCb(card.messageId, `d:${card.draftId}:save`, CHONG)

    const txns = await allTxn()
    expect(txns).toHaveLength(1)
    const t = txns[0]!
    expect(t).toMatchObject({
      kind: 'chi',
      amount: 30000,
      category_id: 'chi_di_cho',
      spender_id: '1001',
      entered_by_id: '1001',
      txn_date: '2026-12-16',
      note: 'rau',
      version: 1,
      draft_id: card.draftId,
    })
    expect(t.short_code).toHaveLength(4)

    const logs = await rows<{
      entity: string
      entity_id: string
      action: string
      actor_id: string
      before_json: string | null
    }>('SELECT * FROM change_log')
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      entity: 'transaction',
      entity_id: t.id,
      action: 'tao',
      actor_id: '1001',
      before_json: null,
    })

    const edit = lastOf(calls, 'editMessageText')!
    expect(edit.params.message_id).toBe(card.messageId)
    expect(edit.params.text!.split('\n')[0]).toBe(`✅ Đã lưu · ${t.short_code}`)
    const buttons = buttonsOf(edit.params)
    expect(buttons.map((b) => b.text)).toEqual(['✏️ Sửa', '🗑 Xoá'])
    expect(buttons.map((b) => b.callback_data)).toEqual([`t:${t.id}:edit`, `t:${t.id}:del`])
    expect(ofMethod(calls, 'answerCallbackQuery').length).toBeGreaterThanOrEqual(1)
    expect((await draftById(card.draftId))!.status).toBe('da_luu')
  })

  it('AC-GHICHI-03: lưu hộ người kia, người chi Chồng, người nhập Vợ, bí danh có dấu cũng nhận', async () => {
    const card = await makeCard('ck đổ xăng 200k', VO)
    expect(card.text).toContain('Người chi: Chồng · Người nhập: Vợ')
    await pressCb(card.messageId, `d:${card.draftId}:save`, VO)
    const txns = await allTxn()
    expect(txns).toHaveLength(1)
    expect(txns[0]).toMatchObject({
      spender_id: '1001',
      entered_by_id: '1002',
      category_id: 'chi_xang_xe',
      amount: 200000,
    })

    // bí danh có dấu qua webhook
    const accent = await makeCard('chồng đổ xăng 200k', VO)
    expect(accent.text).toContain('Người chi: Chồng')

    // người khác bấm Lưu: người nhập vẫn là người viết tin, actor là người bấm
    const other = await makeCard('ck đổ xăng 200k', VO)
    const { calls } = await pressCb(other.messageId, `d:${other.draftId}:save`, CHONG)
    const saved = (await allTxn()).find((t) => t.draft_id === other.draftId)!
    expect(saved.entered_by_id).toBe('1002')
    expect(saved.spender_id).toBe('1001')
    expect(lastOf(calls, 'editMessageText')!.params.text).toContain('Người nhập: Vợ')
    const log = await rows<{ actor_id: string }>(
      'SELECT actor_id FROM change_log WHERE entity_id = ?',
      saved.id,
    )
    expect(log).toHaveLength(1)
    expect(log[0]!.actor_id).toBe('1001')
  })

  it('AC-GHICHI-04: một tin nhiều khoản thì 3 thẻ riêng, bấm Lưu 1 thẻ chỉ lưu thẻ đó', async () => {
    const { calls } = await sendText('rau 30k, thịt 120k, ck xăng 80k', { from: VO })
    const cards = cardCalls(calls).map(toCard)
    expect(cards).toHaveLength(3)
    expect(new Set(cards.map((c) => c.draftId)).size).toBe(3)
    const rau = cards.find((c) => c.text.includes('30.000 ₫'))!
    const thit = cards.find((c) => c.text.includes('120.000 ₫'))!
    const xang = cards.find((c) => c.text.includes('80.000 ₫'))!
    expect(xang.text).toContain('Người chi: Chồng')
    expect(rau.text).toContain('Người chi: Vợ')
    expect(thit.text).toContain('Người chi: Vợ')

    await pressCb(thit.messageId, `d:${thit.draftId}:save`, VO)
    const txns = await allTxn()
    expect(txns).toHaveLength(1)
    expect(txns[0]!.amount).toBe(120000)
    expect((await draftById(rau.draftId))!.status).toBe('cho')
    expect((await draftById(xang.draftId))!.status).toBe('cho')
    expect((await draftById(thit.draftId))!.status).toBe('da_luu')
  })

  it('AC-GHICHI-14: ghi khoản thu, người nhận là người nhắn, không có dòng hạn mức', async () => {
    const card = await makeCard('lương 20tr', VO)
    expect(card.text).toContain('Thu · 20.000.000 ₫ · Lương · Người nhận: Vợ')
    const { calls } = await pressCb(card.messageId, `d:${card.draftId}:save`, VO)
    const txns = await allTxn()
    expect(txns).toHaveLength(1)
    expect(txns[0]).toMatchObject({
      kind: 'thu',
      spender_id: '1002',
      amount: 20000000,
      category_id: 'thu_luong',
    })
    const edit = lastOf(calls, 'editMessageText')!
    expect(edit.params.text).toMatch(/^✅ Đã lưu · /)
    expect(edit.params.text).not.toContain('%')
    expect(edit.params.text).not.toMatch(/tr \//)
  })
})
