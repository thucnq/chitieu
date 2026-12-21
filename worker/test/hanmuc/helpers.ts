import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { beforeEach } from 'vitest'
import worker from '../../src/index'
import {
  db,
  DEFAULT_NOW,
  ensureMembers,
  lastOf,
  ofMethod,
  rows,
  sendText,
  setNow,
  testEnv,
  tg,
  useHarness,
} from '../ghichi/helpers'
import type { TgCall } from '../ghichi/helpers'

export * from '../ghichi/helpers'
export { logs, json } from '../suaxoa/helpers'

export const SYNTAX =
  'Cú pháp: /hanmuc <danh mục> <số tiền> | /hanmuc tong <số tiền> | /hanmuc xoa <danh mục>'
export const EMPTY = 'Chưa đặt hạn mức. Ví dụ: /hanmuc di cho 3tr'

/** Harness plus clean alert_sent (the shared reset clears budget but not alert_sent). */
export function useHanmucHarness(now = DEFAULT_NOW): void {
  useHarness(now)
  beforeEach(async () => {
    await db.batch([db.prepare('DELETE FROM alert_sent'), db.prepare('DELETE FROM budget')])
  })
}

export interface BudgetRow {
  id: string
  scope: string
  category_id: string | null
  amount: number | null
  effective_month: string
  created_by_id: string
  created_at: number
}
export async function budgetRows(): Promise<BudgetRow[]> {
  return rows<BudgetRow>('SELECT * FROM budget ORDER BY created_at, id')
}

let nextBudget = 1
/** Seeds a limit; created_at grows so the "newest row" is unambiguous. */
export async function seedBudget(
  scope: string,
  amount: number | null,
  month = '2026-11',
  createdAt = nextBudget,
): Promise<void> {
  await ensureMembers()
  await db
    .prepare(
      "INSERT INTO budget (id, scope, category_id, amount, effective_month, created_by_id, created_at) VALUES (?, ?, ?, ?, ?, '1001', ?)",
    )
    .bind(`bud-${nextBudget++}`, scope, scope === 'tong' ? null : scope, amount, month, createdAt)
    .run()
}

export interface AlertRow {
  kind: string
  scope: string
  period: string
  sent_at: number
}
export async function alerts(): Promise<AlertRow[]> {
  return rows<AlertRow>('SELECT * FROM alert_sent ORDER BY kind, scope, period')
}

/** Everything a /hanmuc command or an alert could touch. */
export async function snapshot(): Promise<string> {
  const b = (await db.prepare('SELECT * FROM budget ORDER BY id').all()).results
  const l = (await db.prepare('SELECT * FROM change_log ORDER BY id').all()).results
  const a = (await db.prepare('SELECT * FROM alert_sent ORDER BY kind, scope, period').all())
    .results
  const t = (await db.prepare('SELECT * FROM txn ORDER BY id').all()).results
  return JSON.stringify({ b, l, a, t })
}

export function messages(calls: TgCall[]): string[] {
  return ofMethod(calls, 'sendMessage').map((c) => c.params.text ?? '')
}

/** Sends a command and returns the single bot message (throws when there is not exactly one). */
export async function hanmuc(text: string, from = 1001): Promise<string> {
  const { calls } = await sendText(text, { from })
  const sent = messages(calls)
  if (sent.length !== 1) throw new Error(`expected 1 message for "${text}", got ${sent.length}`)
  return lastOf(calls, 'sendMessage')?.params.text ?? ''
}

type Scheduled = (c: ScheduledController, e: unknown, x: ExecutionContext) => Promise<void>

/** Runs the cron handler at the given instant (the fake clock moves too). */
export async function runCron(iso: string, cron = '0 * * * *'): Promise<TgCall[]> {
  setNow(iso)
  const start = tg.calls.length
  const ctx = createExecutionContext()
  const run = (worker as unknown as { scheduled: Scheduled }).scheduled
  await run({ cron, scheduledTime: Date.parse(iso) } as ScheduledController, testEnv, ctx)
  await waitOnExecutionContext(ctx)
  return tg.calls.slice(start)
}

/** Fixed-cost occurrence row so a chi txn counts as "cố định". */
export async function seedOccurrence(id: string, category: string, date: string): Promise<void> {
  await ensureMembers()
  await db.batch([
    db
      .prepare(
        `INSERT INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, active, first_month, version, created_at, updated_at)
         VALUES ('tpl-' || ?1, 'FT01', 'Tiền nhà', ?2, 5, '1001', 5000000, 1, '2026-12', 1, 0, 0)`,
      )
      .bind(id, category),
    db
      .prepare(
        `INSERT INTO fixed_occurrence (id, template_id, month, due_date, status, amount, created_at, updated_at)
         VALUES (?1, 'tpl-' || ?1, '2026-12', ?2, 'da_tra', 5000000, 0, 0)`,
      )
      .bind(id, date),
  ])
}
