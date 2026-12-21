// HANMUC: monthly budgets (/hanmuc), progress list, and the 21:00 spending-speed alert (docs/acceptance/hanmuc.md).
// Budgets are append-only versions (ADR 0005); instant 80%/100% alerts live in ../budget/budget.ts.
import { findCategory, listCategories, type Category } from '../danhmuc/catalog'
import type { BotContext } from '../ghichi/draft'
import { addDays, money, shortMoney, vnDate } from '../ghichi/format'
import { uuidv7 } from '../ghichi/ids'
import { fold, parse } from '../parser/parse'
import type { Telegram } from '../telegram/api'
import type { TgMessage } from '../telegram/types'
import { budgetLimit, flexibleSpent, TOTAL_SCOPE } from '../budget/budget'

const SYNTAX =
  'Cú pháp: /hanmuc <danh mục> <số tiền> | /hanmuc tong <số tiền> | /hanmuc xoa <danh mục>'
const TOTAL_LIST_NAME = 'Tổng'
const TOTAL_ALERT_NAME = 'Tổng chi linh hoạt'
const SPEED_HOUR_VN = 21
const SPEED_QUIET_DAYS = 7
const MAX_AMOUNT = 1_000_000_000

interface Scope {
  id: string // category id or 'tong'
  name: string
  categoryId: string | null
}

/** Applying limits of the month: categories in sort order, the total last. */
async function applyingLimits(
  db: D1Database,
  month: string,
): Promise<{ scope: Scope; limit: number }[]> {
  const scopes = (
    await db
      .prepare('SELECT DISTINCT scope FROM budget WHERE effective_month <= ?')
      .bind(month)
      .all<{ scope: string }>()
  ).results.map((r) => r.scope)
  const categories = await listCategories(db, { kind: 'chi', includeInactive: true })
  const ordered: Scope[] = [
    ...categories
      .filter((c) => scopes.includes(c.id))
      .map((c) => ({ id: c.id, name: c.name, categoryId: c.id })),
    ...(scopes.includes(TOTAL_SCOPE)
      ? [{ id: TOTAL_SCOPE, name: TOTAL_LIST_NAME, categoryId: null }]
      : []),
  ]
  const out: { scope: Scope; limit: number }[] = []
  for (const scope of ordered) {
    const limit = await budgetLimit(db, scope.id, month)
    if (limit !== null) out.push({ scope, limit })
  }
  return out
}

// ---------- /hanmuc ----------

/** /hanmuc ... Returns false for other commands. */
export async function handleBudgetCommand(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const [head = '', ...args] = (msg.text ?? '').trim().split(/\s+/)
  if (head.toLowerCase().replace(/@\S*$/, '') !== '/hanmuc') return false
  if (args.length === 0) await showLimits(ctx)
  else if (fold(args[0] ?? '') === 'xoa') await removeLimit(ctx, args.slice(1).join(' '))
  else await setLimit(ctx, args)
  return true
}

function bar(percent: number): string {
  const filled = Math.min(10, Math.floor(percent / 10))
  return '▓'.repeat(filled) + '░'.repeat(10 - filled)
}

async function showLimits(ctx: BotContext): Promise<void> {
  const month = vnDate(ctx.now).slice(0, 7)
  const limits = await applyingLimits(ctx.db, month)
  if (limits.length === 0) {
    await ctx.tg.send('Chưa đặt hạn mức. Ví dụ: /hanmuc di cho 3tr')
    return
  }
  const lines: string[] = []
  for (const { scope, limit } of limits) {
    const spent = await flexibleSpent(ctx.db, scope.id, month)
    const p = Math.round((spent * 100) / limit)
    lines.push(`${scope.name} ${bar(p)} ${p}% · ${shortMoney(spent)} / ${shortMoney(limit)}`)
  }
  await ctx.tg.send(lines.join('\n'))
}

/** Category (expense) or total named by the user; an error text when there is none. */
async function readScope(ctx: BotContext, raw: string): Promise<Scope | string> {
  const name = raw.trim()
  if (!name) return `Thiếu danh mục. ${SYNTAX}`
  if (fold(name) === 'tong') return { id: TOTAL_SCOPE, name: TOTAL_LIST_NAME, categoryId: null }
  const category: Category | null = await findCategory(ctx.db, 'chi', name)
  if (category) return { id: category.id, name: category.name, categoryId: category.id }
  const income = await findCategory(ctx.db, 'thu', name)
  if (income) return `${income.name} là danh mục thu, chỉ đặt hạn mức cho danh mục chi. ${SYNTAX}`
  return `Không có danh mục chi ${name.replace(/[<>&]/g, '').slice(0, 40)}. ${SYNTAX}`
}

function readAmount(raw: string): number | null {
  if (!/^\d/.test(raw)) return null
  const [item] = parse(raw, {
    now: 0,
    senderId: '',
    aliases: [],
    keywords: [],
    fallbackCategoryId: { chi: '', thu: '' },
  })
  const amount = item?.amount ?? null
  return amount !== null && amount >= 1 && amount <= MAX_AMOUNT ? amount : null
}

async function setLimit(ctx: BotContext, args: string[]): Promise<void> {
  const last = args[args.length - 1] ?? ''
  const amount = readAmount(last)
  if (args.length < 2 || amount === null) {
    const hint = /^\d/.test(last) ? 'Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫' : 'Thiếu số tiền'
    await ctx.tg.send(`${hint}. ${SYNTAX}`)
    return
  }
  const scope = await readScope(ctx, args.slice(0, -1).join(' '))
  if (typeof scope === 'string') {
    await ctx.tg.send(scope)
    return
  }
  const month = vnDate(ctx.now).slice(0, 7)
  const before = await budgetLimit(ctx.db, scope.id, month)
  await writeVersion(ctx, scope, month, amount, before)
  await ctx.tg.send(`Hạn mức ${scope.name}: ${money(amount)}/tháng`)
}

async function removeLimit(ctx: BotContext, raw: string): Promise<void> {
  const scope = await readScope(ctx, raw)
  if (typeof scope === 'string') {
    await ctx.tg.send(scope)
    return
  }
  const month = vnDate(ctx.now).slice(0, 7)
  const before = await budgetLimit(ctx.db, scope.id, month)
  if (before === null) {
    await ctx.tg.send(`${scope.name} chưa có hạn mức`)
    return
  }
  await writeVersion(ctx, scope, month, null, before)
  await ctx.tg.send(`Đã xoá hạn mức ${scope.name}`)
}

/** New budget version from this month on, with its change_log row in the same batch. */
async function writeVersion(
  ctx: BotContext,
  scope: Scope,
  month: string,
  amount: number | null,
  before: number | null,
): Promise<void> {
  const action = amount === null ? 'xoa' : before === null ? 'tao' : 'sua'
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO budget (id, scope, category_id, amount, effective_month, created_by_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(uuidv7(ctx.now), scope.id, scope.categoryId, amount, month, ctx.sender.id, ctx.now),
    ctx.db
      .prepare(
        `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
         VALUES (?, 'budget', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        uuidv7(ctx.now),
        scope.id,
        scope.name,
        action,
        ctx.sender.id,
        ctx.now,
        before === null ? null : JSON.stringify({ amount: before }),
        amount === null ? null : JSON.stringify({ amount }),
      ),
  ])
}

// ---------- 21:00 speed alert ----------

export interface SpeedContext {
  db: D1Database
  tg: Telegram
  now: number
}

/** Hourly cron: at 21:00 VN, one message listing every budget whose month-end projection exceeds it. */
export async function speedAlert(ctx: SpeedContext): Promise<void> {
  const vnHour = new Date(ctx.now + 7 * 3_600_000).getUTCHours()
  if (vnHour !== SPEED_HOUR_VN) return
  const today = vnDate(ctx.now)
  const month = today.slice(0, 7)
  const daysPassed = Number(today.slice(8, 10))
  const daysInMonth = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate()
  const monthPercent = Math.round((daysPassed * 100) / daysInMonth)

  const candidates: { scope: Scope; line: string }[] = []
  for (const { scope, limit } of await applyingLimits(ctx.db, month)) {
    const spent = await flexibleSpent(ctx.db, scope.id, month)
    const projection = Math.floor((spent / daysPassed) * daysInMonth)
    if (projection <= limit) continue
    const recent = await ctx.db
      .prepare("SELECT 1 FROM alert_sent WHERE kind = 'tocdo' AND scope = ? AND period > ?")
      .bind(scope.id, addDays(today, -SPEED_QUIET_DAYS))
      .first()
    if (recent) continue
    const name = scope.id === TOTAL_SCOPE ? TOTAL_ALERT_NAME : scope.name
    const p = Math.round((spent * 100) / limit)
    candidates.push({
      scope,
      line: `⚠️ ${name}: đã tiêu ${p}% khi tháng mới qua ${monthPercent}%. Cứ đà này cuối tháng vượt ~${shortMoney(projection - limit)}.`,
    })
  }
  if (candidates.length === 0) return
  // Claim each line first: a rerun (or a concurrent run) of the same day finds the rows and stays silent.
  const claimed = await ctx.db.batch(
    candidates.map((c) =>
      ctx.db
        .prepare(
          "INSERT OR IGNORE INTO alert_sent (kind, scope, period, sent_at) VALUES ('tocdo', ?, ?, ?)",
        )
        .bind(c.scope.id, today, ctx.now),
    ),
  )
  const lines = candidates.filter((_, i) => claimed[i]?.meta.changes === 1).map((c) => c.line)
  if (lines.length > 0) await ctx.tg.send(lines.join('\n'))
}
