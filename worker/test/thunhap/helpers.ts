import { beforeEach } from 'vitest'
import {
  db,
  DEFAULT_NOW,
  ensureMembers,
  insertTxn,
  lastOf,
  sendText,
  useHarness,
} from '../ghichi/helpers'
import type { TgCall } from '../ghichi/helpers'

export * from '../ghichi/helpers'
export { logs, json, txnById } from '../suaxoa/helpers'

export interface OpeningRow {
  id: string
  amount: number
  as_of_date: string
  version: number
  updated_by_id: string
  updated_at: number
}

/** Harness plus a clean opening_balance (the shared reset does not clear it). */
export function useThunhapHarness(now = DEFAULT_NOW): void {
  useHarness(now)
  beforeEach(async () => {
    await db.prepare('DELETE FROM opening_balance').run()
  })
}

export async function openingRow(): Promise<OpeningRow | null> {
  return db.prepare("SELECT * FROM opening_balance WHERE id = 'current'").first<OpeningRow>()
}

export async function seedOpening(amount: number, asOf: string): Promise<void> {
  await ensureMembers()
  await db
    .prepare(
      "INSERT INTO opening_balance (id, amount, as_of_date, version, updated_by_id, updated_at) VALUES ('current', ?, ?, 1, '1001', 0)",
    )
    .bind(amount, asOf)
    .run()
}

export async function seedThu(
  id: string,
  code: string,
  amount: number,
  date: string,
): Promise<void> {
  await insertTxn({ id, code, kind: 'thu', amount, category: 'thu_thuong', date })
}
export async function seedChi(
  id: string,
  code: string,
  amount: number,
  date: string,
): Promise<void> {
  await insertTxn({ id, code, kind: 'chi', amount, category: 'chi_di_cho', date })
}

/** A chi row produced by a fixed-cost occurrence. */
export async function seedFixedChi(
  id: string,
  code: string,
  amount: number,
  date: string,
): Promise<void> {
  await ensureMembers()
  await db.batch([
    db
      .prepare(
        `INSERT INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, active, first_month, version, created_at, updated_at)
         VALUES ('tpl-1', 'TPL1', 'Tiền nhà', 'chi_di_cho', 5, '1001', ?, 1, '2026-12', 1, 0, 0)`,
      )
      .bind(amount),
    db
      .prepare(
        `INSERT INTO fixed_occurrence (id, template_id, month, due_date, status, amount, created_at, updated_at)
         VALUES ('occ-1', 'tpl-1', '2026-12', ?, 'da_tra', ?, 0, 0)`,
      )
      .bind(date, amount),
  ])
  await insertTxn({
    id,
    code,
    kind: 'chi',
    amount,
    category: 'chi_di_cho',
    date,
    occurrenceId: 'occ-1',
  })
}

/** Sends /sodu and returns the single bot message split into lines. */
export async function sodu(
  text = '/sodu',
  from = 1001,
): Promise<{ lines: string[]; calls: TgCall[]; text: string }> {
  const { calls } = await sendText(text, { from })
  const sent = calls.filter((c) => c.method === 'sendMessage')
  const t = lastOf(calls, 'sendMessage')?.params.text ?? ''
  if (sent.length > 1) throw new Error(`expected at most 1 message, got ${sent.length}`)
  return { lines: t.split('\n'), calls, text: t }
}

export async function openingSnapshot(): Promise<string> {
  const o = (await db.prepare('SELECT * FROM opening_balance').all()).results
  const l = (await db.prepare('SELECT * FROM change_log ORDER BY id').all()).results
  const t = (await db.prepare('SELECT * FROM txn ORDER BY id').all()).results
  return JSON.stringify({ o, l, t })
}
