import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { describe, expect, it, vi } from 'vitest'
import worker from '../../src/index'
import {
  count,
  db,
  GROUP,
  CHONG,
  VO,
  ofMethod,
  pressCb,
  rows,
  sendText,
  testEnv,
  tg,
  useHarness,
} from '../ghichi/helpers'

type Env = Record<string, unknown>
const SECRET = String(testEnv.TELEGRAM_WEBHOOK_SECRET)
const HEADER = 'X-Telegram-Bot-Api-Secret-Token'

async function call(
  body: string,
  opts: { env?: Env; headers?: Record<string, string> | null } = {},
): Promise<Response> {
  const ctx = createExecutionContext()
  const handler = worker.fetch as unknown as (
    req: Request,
    e: unknown,
    c: ExecutionContext,
  ) => Promise<Response>
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (opts.headers === undefined) headers[HEADER] = SECRET
  else Object.assign(headers, opts.headers)
  const res = await handler(
    new Request('https://chitieu.test/api/telegram', { method: 'POST', headers, body }),
    opts.env ?? testEnv,
    ctx,
  )
  await waitOnExecutionContext(ctx)
  return res
}
const callUpdate = (u: object, opts: Parameters<typeof call>[1] = {}) =>
  call(JSON.stringify(u), opts)

const msg = (text: string | undefined, over: Record<string, unknown> = {}) => ({
  message_id: 777,
  date: 1_700_000_000,
  chat: { id: GROUP, type: 'supergroup' },
  from: { id: CHONG, is_bot: false, first_name: 'A' },
  ...(text === undefined ? {} : { text }),
  ...over,
})

async function totals(): Promise<{ business: number; processed: number; all: number }> {
  const r = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM draft) AS d, (SELECT COUNT(*) FROM txn) AS t,
              (SELECT COUNT(*) FROM change_log) AS c, (SELECT COUNT(*) FROM budget) AS b,
              (SELECT COUNT(*) FROM fixed_occurrence) AS fo, (SELECT COUNT(*) FROM fixed_template) AS ft,
              (SELECT COUNT(*) FROM processed_update) AS p`,
    )
    .first<Record<string, number>>()
  const x = r ?? {}
  const business = (x.d ?? 0) + (x.t ?? 0) + (x.c ?? 0) + (x.b ?? 0) + (x.fo ?? 0) + (x.ft ?? 0)
  return { business, processed: x.p ?? 0, all: business + (x.p ?? 0) }
}

async function expectProblem(res: Response, status: number, title?: string): Promise<void> {
  expect(res.status).toBe(status)
  expect(res.headers.get('content-type') ?? '').toContain('application/problem+json')
  if (title) expect(((await res.json()) as { title: string }).title).toBe(title)
}

describe('duongong webhook', () => {
  useHarness()

  it('AC-DUONGONG-01: sai hoặc thiếu secret trả 401, không gọi Telegram, không ghi D1', async () => {
    const upd = { update_id: 900001, message: msg('/help') }
    const missing = await callUpdate(upd, { headers: {} })
    const wrong = await callUpdate(upd, { headers: { [HEADER]: 'sai-secret' } })
    const empty = await callUpdate(upd, { headers: { [HEADER]: '' } })
    for (const r of [missing, wrong, empty]) await expectProblem(r, 401, 'Sai secret webhook')
    expect(tg.calls).toHaveLength(0)
    expect((await totals()).all).toBe(0)
  })

  it('AC-DUONGONG-02: /help từ thành viên gửi đúng 1 sendMessage liệt kê lệnh và ví dụ', async () => {
    const need = [
      '/help',
      '/homnay',
      '/tuan',
      '/thang',
      '/cuatoi',
      '/tim',
      '/sua',
      '/hoantac',
      '/sodu',
      '/hanmuc',
      '/codinh',
      '/lichsu',
      '/baocao',
      'rau 30k',
    ]
    for (const text of ['/help', '/help@SomeBot']) {
      const start = tg.calls.length
      const { res } = await sendText(text, { from: VO })
      expect(res.status).toBe(200)
      const sent = ofMethod(tg.calls.slice(start), 'sendMessage')
      expect(sent).toHaveLength(1)
      expect(tg.calls.slice(start)).toHaveLength(1)
      expect(sent[0]?.params.chat_id).toBe(GROUP)
      for (const n of need) expect(sent[0]?.params.text ?? '').toContain(n)
    }
  })

  it('AC-DUONGONG-03: người lạ bị bỏ qua (tin nhắn và nút bấm)', async () => {
    const stranger = 5555
    const r1 = await sendText('/help', { from: stranger })
    const r2 = await sendText('rau 30k', { from: stranger })
    const r3 = await pressCb(4242, 'ok:abc', stranger)
    for (const r of [r1.res, r2.res, r3.res]) expect(r.status).toBe(200)
    expect(tg.calls).toHaveLength(0)
    expect((await totals()).business).toBe(0)
  })

  it('AC-DUONGONG-04: chat riêng hoặc nhóm khác bị bỏ qua', async () => {
    const priv = await callUpdate({
      update_id: 900041,
      message: msg('rau 30k', { chat: { id: CHONG, type: 'private' } }),
    })
    const other = await callUpdate({
      update_id: 900042,
      message: msg('/help', { chat: { id: -100999, type: 'supergroup' } }),
    })
    const otherCb = await callUpdate({
      update_id: 900043,
      callback_query: {
        id: 'cb-x',
        from: { id: CHONG, is_bot: false, first_name: 'A' },
        message: { message_id: 1, chat: { id: -100999 } },
        data: 'ok:abc',
      },
    })
    for (const r of [priv, other, otherCb]) expect(r.status).toBe(200)
    expect(tg.calls).toHaveLength(0)
    expect((await totals()).business).toBe(0)
  })

  it('AC-DUONGONG-05: update trùng (kể cả đồng thời) chỉ xử lý 1 lần', async () => {
    const upd = { update_id: 900051, message: msg('/help') }
    const both = await Promise.all([callUpdate(upd), callUpdate(upd)])
    const later = await callUpdate(upd)
    for (const r of [...both, later]) expect(r.status).toBe(200)
    expect(ofMethod(tg.calls, 'sendMessage')).toHaveLength(1)
    const pr = await rows<{ update_id: number }>(
      'SELECT update_id FROM processed_update WHERE update_id = ?',
      900051,
    )
    expect(pr).toHaveLength(1)
  })

  it('AC-DUONGONG-06: update không hỗ trợ bị bỏ qua', async () => {
    const list = [
      { update_id: 900061, edited_message: msg('/help') },
      {
        update_id: 900062,
        my_chat_member: {
          chat: { id: GROUP, type: 'supergroup' },
          from: { id: CHONG, is_bot: false, first_name: 'A' },
          date: 1_700_000_000,
        },
      },
      {
        update_id: 900063,
        message: msg(undefined, { photo: [{ file_id: 'f', width: 1, height: 1 }] }),
      },
      { update_id: 900064, message: msg(undefined, { sticker: { file_id: 's' } }) },
    ]
    for (const u of list) expect((await callUpdate(u)).status).toBe(200)
    expect(tg.calls).toHaveLength(0)
    expect((await totals()).business).toBe(0)
  })

  it('AC-DUONGONG-07: body không hợp lệ trả 400 problem+json', async () => {
    await expectProblem(await call('đây không phải json {'), 400, 'Body không phải JSON')
    await expectProblem(
      await call(JSON.stringify({ message: msg('/help') })),
      400,
      'Thiếu update_id',
    )
    expect(tg.calls).toHaveLength(0)
  })

  it('AC-DUONGONG-08: thiếu cấu hình trả 503 không lộ secret', async () => {
    const noGroup: Env = { ...testEnv }
    delete noGroup.GROUP_CHAT_ID
    const envs: Env[] = [
      noGroup,
      { ...testEnv, MEMBER_IDS: '1001' },
      { ...testEnv, MEMBER_IDS: '1001,1002,1003' },
      { ...testEnv, MEMBER_IDS: '' },
    ]
    const upd = { update_id: 900081, message: msg('/help') }
    for (const env of envs) {
      const res = await callUpdate(upd, { env })
      await expectProblem(res.clone(), 503, 'Thiếu cấu hình bot')
      const text = await res.text()
      expect(text).not.toContain(SECRET)
      expect(text).not.toContain(String(testEnv.TELEGRAM_BOT_TOKEN))
    }
    expect(tg.calls).toHaveLength(0)
  })

  it('AC-DUONGONG-09: production không log nội dung, có update_id và loại xử lý', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    )
    const env = { ...testEnv, APP_ENV: 'production' }
    const id = 987654321
    const res = await callUpdate({ update_id: id, message: msg('rau 30k ck') }, { env })
    expect(res.status).toBe(200)
    const lines = spies.flatMap((s) =>
      s.mock.calls.map((args) =>
        args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '),
      ),
    )
    expect(lines.length).toBeGreaterThan(0)
    const banned = ['rau', '30', 'Chồng', 'Vợ', '1001', '1002']
    for (const l of lines) for (const b of banned) expect(l, `log chứa "${b}"`).not.toContain(b)
    expect(lines).toContain(`update ${id} message`)
    const warn = spies[2]
    expect(warn?.mock.calls.some((a) => a.join(' ') === `update ${id} message`)).toBe(true)
  })

  it('AC-DUONGONG-10: lệnh không biết được trả lời 1 tin', async () => {
    for (const [text, name] of [
      ['/abcxyz', '/abcxyz'],
      ['/abcxyz@SomeBot', '/abcxyz'],
    ] as const) {
      const start = tg.calls.length
      const { res } = await sendText(text)
      expect(res.status).toBe(200)
      const sent = tg.calls.slice(start)
      expect(sent).toHaveLength(1)
      expect(sent[0]?.method).toBe('sendMessage')
      expect(sent[0]?.params.chat_id).toBe(GROUP)
      expect(sent[0]?.params.text).toBe(`Không có lệnh ${name}. Gõ /help để xem danh sách lệnh.`)
    }
    expect(await count('txn')).toBe(0)
  })
})
