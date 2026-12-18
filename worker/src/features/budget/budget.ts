// Budgets: limit of a scope for a month, flexible spend, and the instant 80% / 100% alerts (AC-HANMUC-07, 14).
import type { Telegram } from '../telegram/api'
import { shortMoney, vnDate } from '../ghichi/format'

export const TOTAL_SCOPE = 'tong'
const TOTAL_NAME = 'Tổng chi linh hoạt'

/** Newest budget version with effective_month <= month; null when none or removed (amount NULL). */
export async function budgetLimit(
  db: D1Database,
  scope: string,
  month: string,
): Promise<number | null> {
  const row = await db
    .prepare(
      `SELECT amount FROM budget WHERE scope = ? AND effective_month <= ?
       ORDER BY effective_month DESC, created_at DESC, id DESC LIMIT 1`,
    )
    .bind(scope, month)
    .first<{ amount: number | null }>()
  return row?.amount ?? null
}

/** Flexible spend (chi, not deleted, not a fixed cost) of a category, or of all categories for 'tong'. */
export async function flexibleSpent(db: D1Database, scope: string, month: string): Promise<number> {
  // txn_date is 'YYYY-MM-DD' text: '-31' is an upper bound for every month under string comparison.
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM txn
       WHERE (?1 = 'tong' OR category_id = ?1) AND kind = 'chi' AND deleted_at IS NULL
         AND fixed_occurrence_id IS NULL AND txn_date >= ?2 AND txn_date <= ?3`,
    )
    .bind(scope, `${month}-01`, `${month}-31`)
    .first<{ total: number }>()
  return row?.total ?? 0
}

export interface AlertContext {
  db: D1Database
  tg: Telegram
  now: number
}

/**
 * After a flexible chi is saved or edited: for the category and the total budget, record each crossed mark
 * (80, 100) in alert_sent once per month and send one message for the highest new mark.
 * Only the current VN month alerts (OQ-22: late entries for past months stay silent).
 */
export async function checkThresholds(
  ctx: AlertContext,
  category: { id: string; name: string },
  txnDate: string,
): Promise<void> {
  const month = txnDate.slice(0, 7)
  if (month !== vnDate(ctx.now).slice(0, 7)) return
  for (const scope of [category.id, TOTAL_SCOPE]) {
    const limit = await budgetLimit(ctx.db, scope, month)
    if (limit === null) continue
    const spent = await flexibleSpent(ctx.db, scope, month)
    const marks = (['moc80', 'moc100'] as const).filter(
      (k) => spent * 100 >= limit * (k === 'moc80' ? 80 : 100),
    )
    if (marks.length === 0) continue
    const results = await ctx.db.batch(
      marks.map((k) =>
        ctx.db
          .prepare(
            'INSERT OR IGNORE INTO alert_sent (kind, scope, period, sent_at) VALUES (?, ?, ?, ?)',
          )
          .bind(k, scope, month, ctx.now),
      ),
    )
    const fresh = marks.filter((_, i) => results[i]?.meta.changes === 1)
    if (fresh.length === 0) continue
    const name = scope === TOTAL_SCOPE ? TOTAL_NAME : category.name
    const amounts = `(${shortMoney(spent)} / ${shortMoney(limit)})`
    await ctx.tg.send(
      fresh.includes('moc100')
        ? `🚨 ${name} đã vượt hạn mức tháng ${amounts}`
        : `⚠️ ${name} đã dùng 80% hạn mức tháng ${amounts}`,
    )
  }
}
