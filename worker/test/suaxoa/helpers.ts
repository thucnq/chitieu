import { beforeEach } from 'vitest'
import { db, DEFAULT_NOW, useHarness } from '../ghichi/helpers'

export * from '../ghichi/helpers'

export const BOT_TEXT = '✅ Đã lưu · K7QX\nChi · 30.000 ₫ · Đi chợ ...'
export const NOW_MS = Date.parse(DEFAULT_NOW)

export interface SeedOpts {
  id?: string
  code?: string
  amount?: number
  category?: string
  spender?: string
  enteredBy?: string
  date?: string
  messageId?: number
  deletedAt?: number | null
}

/** Inserts the sample transaction (K7QX by default). Members are upserted first. */
export async function seedTxn(o: SeedOpts = {}): Promise<string> {
  const id = o.id ?? 'txn-k7qx'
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
      `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date,
                        note, message_id, version, deleted_at, created_at, updated_at)
       VALUES (?, ?, 'chi', ?, ?, ?, ?, ?, 'rau', ?, 1, ?, 0, 0)`,
    )
    .bind(
      id,
      o.code ?? 'K7QX',
      o.amount ?? 30000,
      o.category ?? 'chi_di_cho',
      o.spender ?? '1001',
      o.enteredBy ?? '1001',
      o.date ?? '2026-12-16',
      o.messageId ?? 7001,
      o.deletedAt ?? null,
    )
    .run()
  return id
}

export interface TxnFull {
  id: string
  short_code: string
  amount: number
  category_id: string
  spender_id: string
  txn_date: string
  version: number
  deleted_at: number | null
  updated_at: number
}
export async function txnById(id = 'txn-k7qx'): Promise<TxnFull | null> {
  return db.prepare('SELECT * FROM txn WHERE id = ?').bind(id).first<TxnFull>()
}

export interface LogRow {
  entity: string
  entity_id: string
  entity_code: string | null
  action: string
  actor_id: string
  before_json: string | null
  after_json: string | null
}
export async function logs(): Promise<LogRow[]> {
  return (await db.prepare('SELECT * FROM change_log ORDER BY at, id').all<LogRow>()).results
}
export function json(s: string | null): Record<string, unknown> {
  return JSON.parse(s ?? 'null') as Record<string, unknown>
}

/** Full snapshot of everything an edit could touch, to assert "D1 unchanged". */
export async function snapshot(): Promise<string> {
  const t = (await db.prepare('SELECT * FROM txn ORDER BY id').all()).results
  const l = (await db.prepare('SELECT * FROM change_log ORDER BY id').all()).results
  const a = (await db.prepare('SELECT * FROM alert_sent ORDER BY kind, scope, period').all())
    .results
  return JSON.stringify({ t, l, a })
}

export function replyTo7001(): { messageId: number; isBot: boolean; text: string } {
  return { messageId: 7001, isBot: true, text: BOT_TEXT }
}

/** Harness plus a clean alert_sent table (the shared reset does not clear it). */
export function useSuaxoaHarness(now = DEFAULT_NOW): void {
  useHarness(now)
  beforeEach(async () => {
    await db.prepare('DELETE FROM alert_sent').run()
  })
}
