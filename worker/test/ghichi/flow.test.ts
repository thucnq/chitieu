import { describe, expect, it } from 'vitest'
import { count, ofMethod, sendText, useHarness } from './helpers'

describe('ghichi input handling', () => {
  useHarness()

  it('AC-GHICHI-11: gọi bot (reply hoặc @bot) mà không có số tiền thì nhắc ví dụ, không tạo draft', async () => {
    const viaReply = await sendText('mua rau', { replyTo: { messageId: 4999, isBot: true } })
    expect(viaReply.res.status).toBe(200)
    const m1 = ofMethod(viaReply.calls, 'sendMessage')
    expect(m1.map((c) => c.params.text)).toEqual(['Mình chưa thấy số tiền. Ví dụ: rau 30k'])

    const text = '@chitieu_bot mua rau'
    const viaMention = await sendText(text, {
      entities: [{ type: 'mention', offset: 0, length: 12 }],
    })
    const m2 = ofMethod(viaMention.calls, 'sendMessage')
    expect(m2.map((c) => c.params.text)).toEqual(['Mình chưa thấy số tiền. Ví dụ: rau 30k'])
    expect(await count('draft')).toBe(0)
    expect(await count('txn')).toBe(0)
  })

  it('AC-GHICHI-12: trò chuyện bình thường không bị trả lời, không gọi Telegram', async () => {
    const { res, calls } = await sendText('tối nay ăn gì anh')
    expect(res.status).toBe(200)
    expect(calls).toHaveLength(0)
    expect(await count('draft')).toBe(0)

    const zero = await sendText('con được 0 điểm')
    expect(zero.res.status).toBe(200)
    expect(zero.calls).toHaveLength(0)
    expect(await count('draft')).toBe(0)
  })

  it('AC-GHICHI-15: số tiền 0 hoặc quá 1 tỷ thì báo lỗi, không tạo draft', async () => {
    const msg = 'Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫'
    const zero = await sendText('rau 0k')
    expect(ofMethod(zero.calls, 'sendMessage').map((c) => c.params.text)).toEqual([msg])
    const huge = await sendText('mua nhà 2000tr')
    expect(ofMethod(huge.calls, 'sendMessage').map((c) => c.params.text)).toEqual([msg])
    expect(await count('draft')).toBe(0)
    expect(await count('txn')).toBe(0)
  })
})
