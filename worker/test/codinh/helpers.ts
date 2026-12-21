import { beforeEach } from 'vitest'
import {
  db,
  DEFAULT_NOW,
  lastOf,
  ofMethod,
  rows,
  sendText,
  useHarness,
} from '../ghichi/helpers'
import type { TgCall } from '../ghichi/helpers'

export * from '../ghichi/helpers'
export { logs, json } from '../suaxoa/helpers'
export { runCron, seedBudget, alerts } from '../hanmuc/helpers'
export { seedOpening, sodu } from '../thunhap/helpers'

export const SYNTAX =
  'Cú pháp: /codinh them <tên>; <số tiền | thay doi>; <ngày 1-31>; <danh mục>; <người>'
export const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/

/** Harness plus clean fixed_*, budget and alert_sent tables. */
export function useCodinhHarness(now = DEFAULT_NOW): void {
  useHarness(now)
  beforeEach(async () => {
    await db.batch([
      db.prepare('DELETE FROM alert_sent'),
      db.prepare('DELETE FROM budget'),
      db.prepare('DELETE FROM opening_balance'),
      db.prepare('DELETE FROM txn'),
      db.prepare('DELETE FROM fixed_occurrence'),
      db.prepare('DELETE FROM fixed_template'),
    ])
  })
}

export interface TemplateRow {
  id: string
  short_code: string
  name: string
  category_id: string
  due_day: number
  spender_id: string
  amount: number | null
  active: number
  first_month: string
  version: number
  deleted_at: number | null
}
export interface OccurrenceRow {
  id: string
  template_id: string
  month: string
  due_date: string
  status: string
  amount: number | null
  message_id: number | null
  reminded_at: number | null
}
export interface FixedTxn {
  id: string
  short_code: string
  kind: string
  amount: number
  category_id: string
  spender_id: string
  entered_by_id: string
  txn_date: string
  fixed_occurrence_id: string | null
}

export async function templates(): Promise<TemplateRow[]> {
  return rows<TemplateRow>('SELECT * FROM fixed_template ORDER BY created_at, id')
}
export async function occurrences(): Promise<OccurrenceRow[]> {
  return rows<OccurrenceRow>('SELECT * FROM fixed_occurrence ORDER BY due_date, id')
}
export async function fixedTxns(): Promise<FixedTxn[]> {
  return rows<FixedTxn>('SELECT * FROM txn ORDER BY created_at, id')
}

export async function seedTemplate(o: {
  id: string
  code: string
  name: string
  day: number
  amount: number | null
  category?: string
  spender?: string
  active?: number
  firstMonth?: string
  deletedAt?: number | null
}): Promise<void> {
  await db.batch([
    db.prepare(
      "INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1001', 'chong', 'Chồng', 0)",
    ),
    db.prepare(
      "INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1002', 'vo', 'Vợ', 0)",
    ),
  ])
  await db
    .prepare(
      `INSERT INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, active, first_month, version, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 0)`,
    )
    .bind(
      o.id,
      o.code,
      o.name,
      o.category ?? 'chi_nha_cua',
      o.day,
      o.spender ?? '1001',
      o.amount,
      o.active ?? 1,
      o.firstMonth ?? '2026-12',
      o.deletedAt ?? null,
    )
    .run()
}

export async function seedOcc(o: {
  id: string
  templateId: string
  month?: string
  due: string
  status: 'cho' | 'da_tra' | 'bo_qua'
  amount: number | null
  messageId?: number
}): Promise<void> {
  await db
    .prepare(
      `INSERT INTO fixed_occurrence (id, template_id, month, due_date, status, amount, message_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)`,
    )
    .bind(
      o.id,
      o.templateId,
      o.month ?? '2026-12',
      o.due,
      o.status,
      o.amount,
      o.messageId ?? null,
    )
    .run()
}

export function messages(calls: TgCall[]): TgCall[] {
  return ofMethod(calls, 'sendMessage')
}

/** Sends a command and returns the single bot message text (throws unless exactly one). */
export async function codinh(text: string, from = 1001): Promise<string> {
  const { calls } = await sendText(text, { from })
  const sent = messages(calls)
  if (sent.length !== 1) throw new Error(`expected 1 message for "${text}", got ${sent.length}`)
  return lastOf(calls, 'sendMessage')?.params.text ?? ''
}

/** Everything a /codinh command, a cron run or a button could touch. */
export async function snapshot(): Promise<string> {
  const t = (await db.prepare('SELECT * FROM fixed_template ORDER BY id').all()).results
  const o = (await db.prepare('SELECT * FROM fixed_occurrence ORDER BY id').all()).results
  const x = (await db.prepare('SELECT * FROM txn ORDER BY id').all()).results
  const l = (await db.prepare('SELECT * FROM change_log ORDER BY id').all()).results
  const d = (await db.prepare('SELECT * FROM draft ORDER BY id').all()).results
  return JSON.stringify({ t, o, x, l, d })
}

/** Cron at VN 07:00 (00:00 UTC) of the given date, then the first message sent. */
export const AT_0700 = (date: string): string => `${date}T00:00:00Z`
