import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { afterEach, beforeEach, vi } from 'vitest'
import worker from '../../src/index'

export const GROUP = -100123
export const CHONG = 1001
export const VO = 1002
/** 16/12/2026 10:00:00 giờ VN */
export const DEFAULT_NOW = '2026-12-16T03:00:00Z'
export const db = env.DB

export const testEnv = {
  ...env,
  TELEGRAM_BOT_TOKEN: 'test-token',
  TELEGRAM_WEBHOOK_SECRET: 'test-secret',
  GROUP_CHAT_ID: '-100123',
  MEMBER_IDS: '1001,1002',
  MEMBER_NAMES: 'Chồng,Vợ',
}

export interface Button {
  text: string
  callback_data: string
}
export interface Params {
  chat_id?: number
  message_id?: number
  text?: string
  callback_query_id?: string
  reply_to_message_id?: number
  reply_markup?: { inline_keyboard?: Button[][] }
  parse_mode?: string
}
export interface TgCall {
  method: string
  params: Params
  /** message_id returned to the worker for sendMessage */
  resultId?: number
}

export const tg = { calls: [] as TgCall[] }
let nextBotMessage = 5000
let nextUpdate = 100000
let nextIncoming = 1000
let nextCallback = 1

export function startTelegram(): void {
  tg.calls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = url.split('/').pop() ?? ''
    const call: TgCall = { method, params: JSON.parse(String(init?.body ?? '{}')) as Params }
    tg.calls.push(call)
    if (method === 'sendMessage') {
      call.resultId = nextBotMessage++
      return Promise.resolve(Response.json({ ok: true, result: { message_id: call.resultId } }))
    }
    return Promise.resolve(Response.json({ ok: true, result: true }))
  })
}

export async function resetDb(): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM change_log'),
    db.prepare('DELETE FROM txn'),
    db.prepare('DELETE FROM draft'),
    db.prepare('DELETE FROM budget'),
    db.prepare('DELETE FROM fixed_occurrence'),
    db.prepare('DELETE FROM fixed_template'),
    db.prepare('DELETE FROM processed_update'),
  ])
}

export async function ensureMembers(): Promise<void> {
  await db.batch([
    db.prepare(
      "INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1001', 'chong', 'Chồng', 0)",
    ),
    db.prepare(
      "INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1002', 'vo', 'Vợ', 0)",
    ),
  ])
}

export function setNow(iso: string): void {
  vi.setSystemTime(new Date(iso))
}

/** Registers hooks: clean D1, fixed clock, stubbed Telegram. Call inside describe. */
export function useHarness(now = DEFAULT_NOW): void {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    setNow(now)
    await resetDb()
    startTelegram()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
}

export async function post(update: object): Promise<Response> {
  const ctx = createExecutionContext()
  const handler = worker.fetch as unknown as (
    req: Request,
    e: unknown,
    c: ExecutionContext,
  ) => Promise<Response>
  const res = await handler(
    new Request('https://chitieu.test/api/telegram', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Telegram-Bot-Api-Secret-Token': 'test-secret',
      },
      body: JSON.stringify(update),
    }),
    testEnv,
    ctx,
  )
  await waitOnExecutionContext(ctx)
  return res
}

export interface SendOpts {
  from?: number
  /** reply to a message of the bot (is_bot true) or of a human */
  replyTo?: { messageId: number; isBot?: boolean; text?: string }
  entities?: { type: string; offset: number; length: number }[]
}

export async function sendText(
  text: string,
  opts: SendOpts = {},
): Promise<{ res: Response; calls: TgCall[] }> {
  const start = tg.calls.length
  const from = { id: opts.from ?? CHONG, is_bot: false, first_name: 'A' }
  const message: Record<string, unknown> = {
    message_id: nextIncoming++,
    date: Math.floor(Date.now() / 1000),
    chat: { id: GROUP, type: 'supergroup' },
    from,
    text,
  }
  if (opts.entities) message.entities = opts.entities
  if (opts.replyTo) {
    message.reply_to_message = {
      message_id: opts.replyTo.messageId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: GROUP, type: 'supergroup' },
      from: {
        id: opts.replyTo.isBot ? 999 : 1002,
        is_bot: opts.replyTo.isBot ?? false,
        first_name: 'B',
      },
      text: opts.replyTo.text ?? 'x',
    }
  }
  const res = await post({ update_id: nextUpdate++, message })
  return { res, calls: tg.calls.slice(start) }
}

export async function pressCb(
  messageId: number,
  data: string,
  from: number = CHONG,
): Promise<{ res: Response; calls: TgCall[] }> {
  const start = tg.calls.length
  const res = await post({
    update_id: nextUpdate++,
    callback_query: {
      id: `cb-${nextCallback++}`,
      from: { id: from, is_bot: false, first_name: 'A' },
      message: { message_id: messageId, chat: { id: GROUP } },
      data,
    },
  })
  return { res, calls: tg.calls.slice(start) }
}

export function buttonsOf(p: Params): Button[] {
  return (p.reply_markup?.inline_keyboard ?? []).flat()
}
export function cardCalls(calls: TgCall[]): TgCall[] {
  return calls.filter((c) => c.method === 'sendMessage' && buttonsOf(c.params).length > 0)
}
export function ofMethod(calls: TgCall[], method: string): TgCall[] {
  return calls.filter((c) => c.method === method)
}

export interface Card {
  draftId: string
  messageId: number
  text: string
  call: TgCall
}

export function toCard(call: TgCall): Card {
  const first = buttonsOf(call.params)[0]
  const draftId = (first?.callback_data ?? '').split(':')[1] ?? ''
  return { draftId, messageId: call.resultId ?? 0, text: call.params.text ?? '', call }
}

/** Sends a sentence expected to produce exactly one card. */
export async function makeCard(text: string, from: number = CHONG): Promise<Card> {
  const { calls } = await sendText(text, { from })
  const cards = cardCalls(calls)
  if (cards.length !== 1 || !cards[0])
    throw new Error(`expected 1 card for "${text}", got ${cards.length}`)
  return toCard(cards[0])
}

export async function rows<T>(sql: string, ...binds: unknown[]): Promise<T[]> {
  return (
    await db
      .prepare(sql)
      .bind(...binds)
      .all<T>()
  ).results
}
export async function count(table: 'txn' | 'draft' | 'change_log'): Promise<number> {
  const sql = {
    txn: 'SELECT COUNT(*) AS n FROM txn',
    draft: 'SELECT COUNT(*) AS n FROM draft',
    change_log: 'SELECT COUNT(*) AS n FROM change_log',
  }[table]
  const r = await db.prepare(sql).first<{ n: number }>()
  return r?.n ?? 0
}

export interface TxnRow {
  id: string
  short_code: string
  kind: string
  amount: number
  category_id: string
  spender_id: string
  entered_by_id: string
  txn_date: string
  note: string | null
  version: number
  draft_id: string | null
}
export interface DraftRow {
  id: string
  status: string
  message_id: number | null
  kind: string
  amount: number
  category_id: string
  spender_id: string
  entered_by_id: string
  txn_date: string
  expires_at: number
  created_at: number
}
export async function allTxn(): Promise<TxnRow[]> {
  return rows<TxnRow>('SELECT * FROM txn ORDER BY created_at, id')
}
export async function draftById(id: string): Promise<DraftRow | null> {
  return db.prepare('SELECT * FROM draft WHERE id = ?').bind(id).first<DraftRow>()
}

export async function insertTxn(t: {
  id: string
  code: string
  kind?: 'chi' | 'thu'
  amount: number
  category: string
  date: string
  deletedAt?: number | null
  occurrenceId?: string | null
}): Promise<void> {
  await ensureMembers()
  await db
    .prepare(
      `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date,
                        fixed_occurrence_id, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '1001', '1002', ?, ?, ?, 0, 0)`,
    )
    .bind(
      t.id,
      t.code,
      t.kind ?? 'chi',
      t.amount,
      t.category,
      t.date,
      t.occurrenceId ?? null,
      t.deletedAt ?? null,
    )
    .run()
}

export function lastOf(calls: TgCall[], method: string): TgCall | undefined {
  return ofMethod(calls, method).at(-1)
}
