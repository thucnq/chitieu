// XEMNHANH: quick views in Telegram - /homnay, /tuan, /thang, /cuatoi, /tim (docs/acceptance/xemnhanh.md).
// Periods are VN calendar days on txn_date; soft-deleted transactions never appear.
import type { BotContext } from '../ghichi/draft'
import { addDays, money, vnDate } from '../ghichi/format'
import { fold } from '../parser/parse'
import type { TgMessage } from '../telegram/types'

const TELEGRAM_MAX = 4096
const SEARCH_LIMIT = 20

interface Line {
  short_code: string
  kind: 'chi' | 'thu'
  amount: number
  category: string
  spender_id: string
  note: string | null
}

function dmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

function monthLabel(month: string): string {
  return `${month.slice(5, 7)}/${month.slice(0, 4)}`
}

function lastDay(month: string): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  return `${month}-${String(d).padStart(2, '0')}`
}

/** Sends text as several messages of at most 4096 characters, cutting only between lines. */
export async function sendLong(ctx: BotContext, lines: string[]): Promise<void> {
  let chunk = ''
  for (const raw of lines) {
    const line = raw.length > TELEGRAM_MAX ? raw.slice(0, TELEGRAM_MAX) : raw
    const next = chunk ? `${chunk}\n${line}` : line
    if (next.length > TELEGRAM_MAX) {
      await ctx.tg.send(chunk)
      chunk = line
    } else {
      chunk = next
    }
  }
  if (chunk) await ctx.tg.send(chunk)
}

function render(ctx: BotContext, l: Line): string {
  const who = ctx.members.find((m) => m.id === l.spender_id)?.name ?? l.spender_id
  const parts = [l.short_code, money(l.amount), l.category, who]
  if (l.note) parts.push(l.note)
  return parts.join(' · ')
}

async function linesBetween(db: D1Database, from: string, to: string): Promise<Line[]> {
  const { results } = await db
    .prepare(
      `SELECT x.short_code, x.kind, x.amount, c.name AS category, x.spender_id, x.note
         FROM txn x JOIN category c ON c.id = x.category_id
       WHERE x.deleted_at IS NULL AND x.txn_date BETWEEN ? AND ?
       ORDER BY x.txn_date, x.created_at, x.id`,
    )
    .bind(from, to)
    .all<Line>()
  return results
}

interface Totals {
  thu: number
  chi: number
  fixed: number
  byCategory: { name: string; amount: number }[]
  bySpender: Map<string, number>
}

async function totals(db: D1Database, from: string, to: string): Promise<Totals> {
  const [sums, cats, people] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE kind WHEN 'thu' THEN amount END), 0) AS thu,
                COALESCE(SUM(CASE kind WHEN 'chi' THEN amount END), 0) AS chi,
                COALESCE(SUM(CASE WHEN kind = 'chi' AND fixed_occurrence_id IS NOT NULL THEN amount END), 0) AS fixed
         FROM txn WHERE deleted_at IS NULL AND txn_date BETWEEN ? AND ?`,
      )
      .bind(from, to),
    db
      .prepare(
        `SELECT c.name AS name, SUM(x.amount) AS amount FROM txn x JOIN category c ON c.id = x.category_id
         WHERE x.deleted_at IS NULL AND x.kind = 'chi' AND x.txn_date BETWEEN ? AND ?
         GROUP BY c.id ORDER BY amount DESC, c.name`,
      )
      .bind(from, to),
    db
      .prepare(
        `SELECT spender_id, SUM(amount) AS amount FROM txn
         WHERE deleted_at IS NULL AND kind = 'chi' AND txn_date BETWEEN ? AND ? GROUP BY spender_id`,
      )
      .bind(from, to),
  ])
  const s = (sums?.results[0] ?? {}) as { thu?: number; chi?: number; fixed?: number }
  return {
    thu: s.thu ?? 0,
    chi: s.chi ?? 0,
    fixed: s.fixed ?? 0,
    byCategory: (cats?.results ?? []) as { name: string; amount: number }[],
    bySpender: new Map(
      ((people?.results ?? []) as { spender_id: string; amount: number }[]).map((r) => [
        r.spender_id,
        r.amount,
      ]),
    ),
  }
}

// ---------- commands ----------

const COMMANDS = new Set(['/homnay', '/tuan', '/thang', '/cuatoi', '/tim'])

/** Quick view commands. Returns false for other commands. */
export async function handleViewCommand(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const text = (msg.text ?? '').trim()
  const [head = ''] = text.split(/\s+/)
  const command = head.toLowerCase().replace(/@\S*$/, '')
  if (!COMMANDS.has(command)) return false
  const arg = text.slice(head.length).trim()
  if (command === '/homnay') await today(ctx)
  else if (command === '/tuan') await week(ctx)
  else if (command === '/thang') await month(ctx, arg)
  else if (command === '/cuatoi') await mine(ctx)
  else await search(ctx, arg)
  return true
}

async function today(ctx: BotContext): Promise<void> {
  const day = vnDate(ctx.now)
  const lines = await linesBetween(ctx.db, day, day)
  if (lines.length === 0) {
    await ctx.tg.send('Hôm nay chưa có khoản nào')
    return
  }
  const chi = lines.filter((l) => l.kind === 'chi').reduce((a, l) => a + l.amount, 0)
  const thu = lines.filter((l) => l.kind === 'thu').reduce((a, l) => a + l.amount, 0)
  await sendLong(ctx, [
    `Hôm nay ${dmy(day)}:`,
    ...lines.map((l) => render(ctx, l)),
    `Chi: ${money(chi)} · Thu: ${money(thu)}`,
  ])
}

async function week(ctx: BotContext): Promise<void> {
  const day = vnDate(ctx.now)
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7 // Monday = 0
  const from = addDays(day, -weekday)
  const to = addDays(from, 6)
  const t = await totals(ctx.db, from, to)
  if (t.thu === 0 && t.chi === 0) {
    await ctx.tg.send('Tuần này chưa có khoản nào')
    return
  }
  await sendLong(ctx, [
    `Tuần ${from.slice(8, 10)}/${from.slice(5, 7)} - ${dmy(to)}:`,
    `Chi: ${money(t.chi)} · Thu: ${money(t.thu)}`,
    ...t.byCategory.map((c) => `- ${c.name}: ${money(c.amount)}`),
  ])
}

async function month(ctx: BotContext, arg: string): Promise<void> {
  let m = vnDate(ctx.now).slice(0, 7)
  if (arg) {
    const parsed = /^(\d{1,2})\/(\d{4})$/.exec(arg)
    const mm = Number(parsed?.[1] ?? 0)
    if (!parsed || mm < 1 || mm > 12) {
      await ctx.tg.send('Cú pháp: /thang hoặc /thang MM/YYYY')
      return
    }
    m = `${parsed[2]}-${String(mm).padStart(2, '0')}`
  }
  const t = await totals(ctx.db, `${m}-01`, lastDay(m))
  if (t.thu === 0 && t.chi === 0) {
    await ctx.tg.send(`Tháng ${monthLabel(m)} chưa có khoản nào`)
    return
  }
  const people = ctx.members
    .filter((p) => (t.bySpender.get(p.id) ?? 0) > 0)
    .map((p) => `- ${p.name}: ${money(t.bySpender.get(p.id) ?? 0)}`)
  await sendLong(ctx, [
    `Tháng ${monthLabel(m)}:`,
    `Thu: ${money(t.thu)}`,
    `Chi: ${money(t.chi)} (Cố định: ${money(t.fixed)} · Linh hoạt: ${money(t.chi - t.fixed)})`,
    'Theo danh mục:',
    ...t.byCategory.map((c) => `- ${c.name}: ${money(c.amount)}`),
    'Theo người:',
    ...people,
  ])
}

async function mine(ctx: BotContext): Promise<void> {
  const m = vnDate(ctx.now).slice(0, 7)
  const { results } = await ctx.db
    .prepare(
      `SELECT x.short_code, x.kind, x.amount, c.name AS category, x.spender_id, x.note
         FROM txn x JOIN category c ON c.id = x.category_id
       WHERE x.deleted_at IS NULL AND x.kind = 'chi' AND x.spender_id = ?
         AND x.txn_date BETWEEN ? AND ? ORDER BY x.txn_date, x.created_at, x.id`,
    )
    .bind(ctx.sender.id, `${m}-01`, lastDay(m))
    .all<Line>()
  if (results.length === 0) {
    await ctx.tg.send('Tháng này bạn chưa có khoản chi nào')
    return
  }
  await sendLong(ctx, [
    `Khoản chi của ${ctx.sender.name} tháng ${monthLabel(m)}:`,
    ...results.map((l) => render(ctx, l)),
    `Tổng: ${money(results.reduce((a, l) => a + l.amount, 0))}`,
  ])
}

async function search(ctx: BotContext, arg: string): Promise<void> {
  const keyword = arg.slice(0, 50)
  const needle = fold(keyword).trim()
  if (!needle) {
    await ctx.tg.send('Cú pháp: /tim <từ khoá>')
    return
  }
  const pattern = `%${needle.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
  const [rows, count] = await ctx.db.batch<Record<string, unknown>>([
    ctx.db
      .prepare(
        `SELECT x.short_code, x.kind, x.amount, c.name AS category, x.spender_id, x.note
         FROM txn x JOIN category c ON c.id = x.category_id
         WHERE x.deleted_at IS NULL AND (x.note_fold LIKE ?1 ESCAPE '\\' OR c.name_fold LIKE ?1 ESCAPE '\\')
         ORDER BY x.txn_date DESC, x.created_at DESC, x.id DESC LIMIT ?2`,
      )
      .bind(pattern, SEARCH_LIMIT),
    ctx.db
      .prepare(
        `SELECT COUNT(*) AS n FROM txn x JOIN category c ON c.id = x.category_id
         WHERE x.deleted_at IS NULL AND (x.note_fold LIKE ?1 ESCAPE '\\' OR c.name_fold LIKE ?1 ESCAPE '\\')`,
      )
      .bind(pattern),
  ])
  const found = (rows?.results ?? []) as unknown as Line[]
  const total = ((count?.results[0] ?? {}) as { n?: number }).n ?? 0
  const shown = keyword.trim().replace(/[<>&]/g, '')
  if (found.length === 0) {
    await ctx.tg.send(`Không tìm thấy giao dịch nào khớp '${shown}'`)
    return
  }
  await sendLong(ctx, [
    `Kết quả cho '${shown}':`,
    ...found.map((l) => render(ctx, l)),
    ...(total > found.length ? [`Còn ${total - found.length} kết quả nữa`] : []),
  ])
}
