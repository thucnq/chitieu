// POST /api/telegram: secret -> config -> JSON -> claim update_id -> group/member filter -> route.
// Error logs carry update_id only: never text, amounts, names or user ids (AC-DUONGONG-09).
import { parseMembers, type Member } from '../danhmuc/catalog'
import { handleCallback, handleMessage, type BotContext } from '../ghichi/draft'
import { json, problem } from '../../http'
import { Telegram } from './api'
import type { TgUpdate } from './types'

async function sameSecret(given: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(given)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ])
  return crypto.subtle.timingSafeEqual(a, b)
}

type UpdateKind = 'command' | 'message' | 'callback' | 'ignored' | 'duplicate'

/** The only per-update log line: update_id and how it was handled, never content or ids of people. */
function logUpdate(updateId: number, kind: UpdateKind): void {
  console.warn('update', updateId, kind)
}

export function readMembers(env: Env): Member[] | null {
  try {
    return parseMembers(env.MEMBER_IDS ?? '', env.MEMBER_NAMES ?? '')
  } catch {
    return null
  }
}

function syncMembers(db: D1Database, members: Member[], now: number): D1PreparedStatement[] {
  return members.map((m) =>
      db
        .prepare(
          `INSERT INTO member (id, role, display_name, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET role = excluded.role, display_name = excluded.display_name,
             updated_at = excluded.updated_at
           WHERE member.role IS NOT excluded.role OR member.display_name IS NOT excluded.display_name`,
        )
        .bind(m.id, m.role, m.name, now),
  )
}

export async function telegramWebhook(req: Request, env: Env): Promise<Response> {
  const expected = env.TELEGRAM_WEBHOOK_SECRET
  if (!expected) return problem(503, 'Thiếu cấu hình bot')
  const given = req.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? ''
  if (!(await sameSecret(given, expected))) return problem(401, 'Sai secret webhook')

  const members = readMembers(env)
  if (!env.TELEGRAM_BOT_TOKEN || !env.GROUP_CHAT_ID || !members) return problem(503, 'Thiếu cấu hình bot')

  let update: TgUpdate
  try {
    update = (await req.json()) as TgUpdate
  } catch {
    return problem(400, 'Body không phải JSON')
  }
  if (typeof update !== 'object' || update === null || !Number.isSafeInteger(update.update_id)) {
    return problem(400, 'Thiếu update_id')
  }

  const now = Date.now()
  // One round trip: claim the update and keep member rows in step with MEMBER_IDS / MEMBER_NAMES (FK targets).
  const [claim] = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO processed_update (update_id, at) VALUES (?, ?)').bind(update.update_id, now),
    ...syncMembers(env.DB, members, now),
  ])
  if (claim?.meta.changes !== 1) {
    logUpdate(update.update_id, 'duplicate')
    return json({ ok: true })
  }

  const chatId = String(update.message?.chat.id ?? update.callback_query?.message?.chat.id ?? '')
  const fromId = String(update.message?.from?.id ?? update.callback_query?.from.id ?? '')
  const sender = members.find((m) => m.id === fromId)
  if (chatId !== env.GROUP_CHAT_ID || !sender) {
    logUpdate(update.update_id, 'ignored')
    return json({ ok: true })
  }

  const tg = new Telegram(env.TELEGRAM_BOT_TOKEN, env.GROUP_CHAT_ID)
  // PUBLIC_URL is required: falling back to the request origin could hand out a *.workers.dev link past Access.
  const report =
    env.REPORT_HMAC_KEY && env.PUBLIC_URL ? { key: env.REPORT_HMAC_KEY, baseUrl: env.PUBLIC_URL } : undefined
  const ctx: BotContext = { db: env.DB, tg, members, sender, now, ...(report ? { report } : {}) }
  const text = update.message?.text
  const kind: UpdateKind = update.callback_query
    ? 'callback'
    : typeof text !== 'string'
      ? 'ignored'
      : text.trimStart().startsWith('/')
        ? 'command'
        : 'message'
  logUpdate(update.update_id, kind)
  try {
    if (update.callback_query) {
      await handleCallback(ctx, update.callback_query)
    } else if (typeof update.message?.text === 'string') {
      await handleMessage(ctx, update.message)
    } // other update types (edited_message, photos...) are ignored
  } catch (err) {
    console.error('update', update.update_id, 'failed', err instanceof Error ? err.name : 'unknown')
    await tg.send('Có lỗi, chưa lưu thay đổi').catch(() => null)
  }
  return json({ ok: true })
}
