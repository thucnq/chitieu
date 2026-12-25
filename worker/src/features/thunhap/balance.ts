// THUNHAP: fund balance (/sodu) and opening balance (/sodu dauky). docs/acceptance/thunhap.md
// The balance is never stored: it is computed on every read.
import type { BotContext } from '../ghichi/draft'
import { money, vnDate } from '../ghichi/format'
import { uuidv7 } from '../ghichi/ids'
import { parse } from '../parser/parse'
import type { TgMessage } from '../telegram/types'

const SYNTAX = 'Cú pháp: /sodu dauky <số tiền> <dd/mm/yyyy>'
const NOT_SET = 'Chưa đặt số dư đầu kỳ: /sodu dauky <số tiền> <dd/mm/yyyy>'

interface Opening {
  amount: number
  as_of_date: string
  version: number
}

async function opening(db: D1Database): Promise<Opening | null> {
  return db
    .prepare("SELECT amount, as_of_date, version FROM opening_balance WHERE id = 'current'")
    .first<Opening>()
}

/** Opening amount + income - expense over live transactions dated from the opening date up to today (AC-INV-01). */
async function balance(db: D1Database, o: Opening | null, today: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE kind WHEN 'thu' THEN amount ELSE -amount END), 0) AS net
       FROM txn WHERE deleted_at IS NULL AND txn_date >= ? AND txn_date <= ?`,
    )
    .bind(o?.as_of_date ?? '', today)
    .first<{ net: number }>()
  return (o?.amount ?? 0) + (row?.net ?? 0)
}

/** /sodu and /sodu dauky. Returns false for other commands. */
export async function handleBalanceCommand(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const [head = '', sub = '', ...rest] = (msg.text ?? '').trim().split(/\s+/)
  if (head.toLowerCase().replace(/@\S*$/, '') !== '/sodu') return false
  if (sub.toLowerCase() === 'dauky') await setOpening(ctx, rest)
  else if (sub === '') await showBalance(ctx)
  else await ctx.tg.send(`Không hiểu lệnh. Cú pháp: /sodu | /sodu dauky <số tiền> <dd/mm/yyyy>`)
  return true
}

async function showBalance(ctx: BotContext): Promise<void> {
  const o = await opening(ctx.db)
  const today = vnDate(ctx.now)
  const month = today.slice(0, 7)
  const [total, sums] = await Promise.all([
    balance(ctx.db, o, today),
    ctx.db
      .prepare(
        `SELECT COALESCE(SUM(CASE kind WHEN 'thu' THEN amount END), 0) AS thu,
                COALESCE(SUM(CASE kind WHEN 'chi' THEN amount END), 0) AS chi
         FROM txn WHERE deleted_at IS NULL AND substr(txn_date, 1, 7) = ? AND txn_date <= ?`,
      )
      .bind(month, today)
      .first<{ thu: number; chi: number }>(),
  ])
  const lines = [
    `Số dư quỹ: ${money(total)}`,
    `Tháng ${month.slice(5)}/${month.slice(0, 4)}: Thu ${money(sums?.thu ?? 0)} · Chi ${money(sums?.chi ?? 0)}`,
  ]
  if (!o) lines.push(NOT_SET)
  await ctx.tg.send(lines.join('\n'))
}

/** 'dd/mm/yyyy' -> 'YYYY-MM-DD'; null when not a calendar day. */
function fullDate(raw: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw)
  if (!m) return null
  const iso = `${m[3]}-${m[2]?.padStart(2, '0')}-${m[1]?.padStart(2, '0')}`
  const d = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso
}

/** Amount with the message parser; a leading minus makes it negative (OQ-7). */
function readAmount(raw: string): number | null {
  const negative = raw.startsWith('-')
  const text = negative ? raw.slice(1) : raw
  if (!/^\d/.test(text)) return null
  const [item] = parse(text, {
    now: 0,
    senderId: '',
    aliases: [],
    keywords: [],
    fallbackCategoryId: { chi: '', thu: '' },
  })
  if (!item || item.amount === null) return null
  return negative ? -item.amount : item.amount
}

async function setOpening(ctx: BotContext, args: string[]): Promise<void> {
  const [rawAmount = '', rawDate = '', ...extra] = args
  const amount = readAmount(rawAmount)
  if (amount === null || extra.length > 0) {
    await ctx.tg.send(`Số tiền không hợp lệ. ${SYNTAX}`)
    return
  }
  const iso = fullDate(rawDate)
  if (!iso) {
    await ctx.tg.send(`${rawDate ? 'Ngày không hợp lệ' : 'Thiếu ngày'}. ${SYNTAX}`)
    return
  }
  if (iso > vnDate(ctx.now)) {
    await ctx.tg.send(`Không đặt được ngày trong tương lai. ${SYNTAX}`)
    return
  }

  const before = await opening(ctx.db)
  const after = { amount, as_of_date: iso }
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO opening_balance (id, amount, as_of_date, version, updated_by_id, updated_at)
         VALUES ('current', ?, ?, 1, ?, ?)
         ON CONFLICT (id) DO UPDATE SET amount = excluded.amount, as_of_date = excluded.as_of_date,
           version = opening_balance.version + 1, updated_by_id = excluded.updated_by_id,
           updated_at = excluded.updated_at`,
      )
      .bind(amount, iso, ctx.sender.id, ctx.now),
    ctx.db
      .prepare(
        `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
         VALUES (?, 'opening_balance', 'current', NULL, ?, ?, ?, ?, ?)`,
      )
      .bind(
        uuidv7(ctx.now),
        before ? 'sua' : 'tao',
        ctx.sender.id,
        ctx.now,
        before
          ? JSON.stringify({
              amount: before.amount,
              as_of_date: before.as_of_date,
              version: before.version,
            })
          : null,
        JSON.stringify({ ...after, version: (before?.version ?? 0) + 1 }),
      ),
  ])
  const total = await balance(ctx.db, { ...after, version: 0 }, vnDate(ctx.now))
  const [y, m, d] = iso.split('-')
  await ctx.tg.send(
    `Đã đặt số dư đầu kỳ ${money(amount)} từ ngày ${d}/${m}/${y}. Số dư quỹ: ${money(total)}`,
  )
}
