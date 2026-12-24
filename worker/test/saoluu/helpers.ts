import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { beforeEach } from 'vitest'
import worker from '../../src/index'
import {
  db,
  ensureMembers,
  setNow,
  testEnv,
  tg,
  useHarness,
  DEFAULT_NOW,
} from '../ghichi/helpers'
import type { TgCall } from '../ghichi/helpers'

export * from '../ghichi/helpers'

/** The 15 tables of the schema (migrations 0001-0003), the exact set that must be backed up. */
export const TABLES = [
  'app_meta',
  'member',
  'member_alias',
  'category',
  'category_keyword',
  'draft',
  'fixed_template',
  'fixed_occurrence',
  'txn',
  'budget',
  'alert_sent',
  'opening_balance',
  'change_log',
  'processed_update',
  'cron_run',
] as const

/** 20:00 UTC 15/12/2026 = 03:00 VN 16/12/2026 */
export const RUN_1 = '2026-12-15T20:00:00Z'
export const DAY = '2026-12-16'
export const FAIL_TEXT = '⚠️ Sao lưu 16/12/2026 thất bại, xem runbook'
export const SECRET_NOTE = "Bác Tư's \"phở\" bí mật-ZXQ-7731"

export const bucket = testEnv.BACKUP

export function key(table: string, day = DAY): string {
  return `backup/${day}/${table}.ndjson`
}

/** All object keys under a prefix (follows the cursor, R2 lists at most 1000 per call). */
export async function listKeys(prefix = 'backup/'): Promise<string[]> {
  const keys: string[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await bucket.list({ prefix, cursor })
    for (const o of page.objects) keys.push(o.key)
    if (!page.truncated) break
    cursor = page.cursor
  }
  return keys.sort()
}

export async function clearBucket(): Promise<void> {
  const keys = await listKeys('')
  for (let i = 0; i < keys.length; i += 500) await bucket.delete(keys.slice(i, i + 500))
}

export async function readText(k: string): Promise<string | null> {
  const o = await bucket.get(k)
  return o ? o.text() : null
}

/** Parses one NDJSON file (every non-empty line must be valid JSON). */
export function parseNdjson(text: string): Record<string, unknown>[] {
  return text
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>)
}

const SELECT_SQL: Record<string, string> = {
  app_meta: 'SELECT * FROM app_meta ORDER BY rowid',
  member: 'SELECT * FROM member ORDER BY rowid',
  member_alias: 'SELECT * FROM member_alias ORDER BY rowid',
  category: 'SELECT * FROM category ORDER BY rowid',
  category_keyword: 'SELECT * FROM category_keyword ORDER BY rowid',
  draft: 'SELECT * FROM draft ORDER BY rowid',
  fixed_template: 'SELECT * FROM fixed_template ORDER BY rowid',
  fixed_occurrence: 'SELECT * FROM fixed_occurrence ORDER BY rowid',
  txn: 'SELECT * FROM txn ORDER BY rowid',
  budget: 'SELECT * FROM budget ORDER BY rowid',
  alert_sent: 'SELECT * FROM alert_sent ORDER BY rowid',
  opening_balance: 'SELECT * FROM opening_balance ORDER BY rowid',
  change_log: 'SELECT * FROM change_log ORDER BY rowid',
  processed_update: 'SELECT * FROM processed_update ORDER BY rowid',
  cron_run: 'SELECT * FROM cron_run ORDER BY rowid',
}
const COUNT_SQL: Record<string, string> = {
  app_meta: 'SELECT COUNT(*) AS n FROM app_meta',
  member: 'SELECT COUNT(*) AS n FROM member',
  member_alias: 'SELECT COUNT(*) AS n FROM member_alias',
  category: 'SELECT COUNT(*) AS n FROM category',
  category_keyword: 'SELECT COUNT(*) AS n FROM category_keyword',
  draft: 'SELECT COUNT(*) AS n FROM draft',
  fixed_template: 'SELECT COUNT(*) AS n FROM fixed_template',
  fixed_occurrence: 'SELECT COUNT(*) AS n FROM fixed_occurrence',
  txn: 'SELECT COUNT(*) AS n FROM txn',
  budget: 'SELECT COUNT(*) AS n FROM budget',
  alert_sent: 'SELECT COUNT(*) AS n FROM alert_sent',
  opening_balance: 'SELECT COUNT(*) AS n FROM opening_balance',
  change_log: 'SELECT COUNT(*) AS n FROM change_log',
  processed_update: 'SELECT COUNT(*) AS n FROM processed_update',
  cron_run: 'SELECT COUNT(*) AS n FROM cron_run',
}
const DELETE_SQL: Record<string, string> = {
  app_meta: 'DELETE FROM app_meta',
  member: 'DELETE FROM member',
  member_alias: 'DELETE FROM member_alias',
  category: 'DELETE FROM category',
  category_keyword: 'DELETE FROM category_keyword',
  draft: 'DELETE FROM draft',
  fixed_template: 'DELETE FROM fixed_template',
  fixed_occurrence: 'DELETE FROM fixed_occurrence',
  txn: 'DELETE FROM txn',
  budget: 'DELETE FROM budget',
  alert_sent: 'DELETE FROM alert_sent',
  opening_balance: 'DELETE FROM opening_balance',
  change_log: 'DELETE FROM change_log',
  processed_update: 'DELETE FROM processed_update',
  cron_run: 'DELETE FROM cron_run',
}

function sqlOf(map: Record<string, string>, table: string): string {
  const sql = map[table]
  if (!sql) throw new Error(`unknown table ${table}`)
  return sql
}

export async function tableRows(table: string): Promise<Record<string, unknown>[]> {
  return (await db.prepare(sqlOf(SELECT_SQL, table)).all<Record<string, unknown>>()).results
}
export async function countOf(table: string): Promise<number> {
  return (await db.prepare(sqlOf(COUNT_SQL, table)).first<{ n: number }>())?.n ?? 0
}
export async function columnsOf(table: string): Promise<string[]> {
  const r = await db
    .prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid')
    .bind(table)
    .all<{ name: string }>()
  return r.results.map((c) => c.name)
}
export async function userTables(): Promise<string[]> {
  const r = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name <> 'd1_migrations' ORDER BY name",
    )
    .all<{ name: string }>()
  return r.results.map((t) => t.name)
}

/** Children first, so deleting never violates a foreign key. */
export const WIPE_ORDER = [
  'change_log',
  'txn',
  'budget',
  'alert_sent',
  'fixed_occurrence',
  'fixed_template',
  'draft',
  'category_keyword',
  'category',
  'member_alias',
  'opening_balance',
  'member',
  'processed_update',
  'cron_run',
  'app_meta',
] as const

export async function wipeAll(): Promise<void> {
  await db.batch(WIPE_ORDER.map((t) => db.prepare(sqlOf(DELETE_SQL, t))))
}

/** Harness plus a clean bucket and clean tables the shared reset does not clear. */
export function useSaoluuHarness(): void {
  useHarness(DEFAULT_NOW)
  beforeEach(async () => {
    await db.batch([
      db.prepare('DELETE FROM alert_sent'),
      db.prepare('DELETE FROM opening_balance'),
      db.prepare('DELETE FROM cron_run'),
      db.prepare("DELETE FROM member_alias WHERE alias = 'cưng'"),
      db.prepare("DELETE FROM category_keyword WHERE keyword = 'trà đá'"),
      db.prepare("DELETE FROM app_meta WHERE key = 'ghi chú'"),
    ])
    await clearBucket()
  })
}

/** Data in every one of the 15 tables: quotes, newlines, unicode, NULLs, negative opening balance. */
export async function seedGolden(): Promise<void> {
  await ensureMembers()
  await db.batch([
    db
      .prepare("INSERT INTO app_meta (key, value, updated_at) VALUES ('ghi chú', ?, 7)")
      .bind("it's \"x\"\nđây là dòng 2 🍜"),
    db.prepare("INSERT INTO member_alias (alias, role) VALUES ('cưng', 'vo')"),
    db.prepare(
      "INSERT INTO category_keyword (keyword, category_id) VALUES ('trà đá', 'chi_an_uong')",
    ),
    db
      .prepare(
        `INSERT INTO draft (id, status, message_id, source_text, entered_by_id, kind, amount, category_id,
                            spender_id, txn_date, note, parse_json, expires_at, created_at, updated_at)
         VALUES ('drf-1', 'da_luu', NULL, ?, '1001', 'chi', 45000, 'chi_an_uong', '1001', '2026-12-15',
                 NULL, '{"conf":{"amount":0.9}}', 9000, 1, 2)`,
      )
      .bind("it's\n\"trích dẫn\" tiếng Việt 🍜"),
    db.prepare(
      `INSERT INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, active,
                                   first_month, version, deleted_at, created_at, updated_at)
       VALUES ('tpl-1', 'TPL1', 'Tiền nhà', 'chi_nha_cua', 5, '1001', NULL, 1, '2026-11', 1, NULL, 1, 2)`,
    ),
    db.prepare(
      `INSERT INTO fixed_occurrence (id, template_id, month, due_date, status, amount, message_id, reminded_at,
                                     created_at, updated_at)
       VALUES ('occ-1', 'tpl-1', '2026-12', '2026-12-05', 'da_tra', 5000000, NULL, NULL, 1, 2),
              ('occ-0', 'tpl-1', '2026-11', '2026-11-05', 'cho', NULL, 77, 5, 1, 2)`,
    ),
    db
      .prepare(
        `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, note,
                          note_fold, draft_id, fixed_occurrence_id, message_id, version, deleted_at, created_at, updated_at)
         VALUES ('t-1', 'AAAA', 'chi', 45000, 'chi_an_uong', '1001', '1002', '2026-12-15', ?1, 'bac tu', 'drf-1', NULL, 5001, 2, NULL, 10, 11),
                ('t-2', 'BBBB', 'chi', 5000000, 'chi_nha_cua', '1001', '1001', '2026-12-05', NULL, NULL, NULL, 'occ-1', NULL, 1, NULL, 12, 12),
                ('t-3', 'CCCC', 'thu', 900, 'thu_thuong', '1002', '1002', '2026-12-01', 'xoá nhầm', 'xoa nham', NULL, NULL, NULL, 3, 99, 13, 14)`,
      )
      .bind(SECRET_NOTE + "\nDROP TABLE txn; -- 'x'"),
    db.prepare(
      `INSERT INTO budget (id, scope, category_id, amount, effective_month, created_by_id, created_at)
       VALUES ('bud-1', 'tong', NULL, 20000000, '2026-12', '1001', 1),
              ('bud-2', 'chi_di_cho', 'chi_di_cho', NULL, '2026-12', '1002', 2)`,
    ),
    db.prepare("INSERT INTO alert_sent (kind, scope, period, sent_at) VALUES ('moc80', 'tong', '2026-12', 3)"),
    db.prepare(
      "INSERT INTO opening_balance (id, amount, as_of_date, version, updated_by_id, updated_at) VALUES ('current', -1500000, '2026-12-01', 2, '1001', 4)",
    ),
    db
      .prepare(
        `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
         VALUES ('cl-1', 'transaction', 't-1', 'AAAA', 'tao', '1001', 5, NULL, ?)`,
      )
      .bind('{"note":"it\'s \\"q\\"\\nline"}'),
    db.prepare("INSERT INTO processed_update (update_id, at) VALUES (1, 100), (2, 200), (9007199, 300)"),
    db.prepare("INSERT INTO cron_run (job, run_key, at) VALUES ('tocdo', '2026-12-12', 6)"),
  ])
}

type Scheduled = (c: ScheduledController, e: unknown, x: ExecutionContext) => Promise<void>

/** Runs the cron handler with a custom env (e.g. a BACKUP whose put throws). */
export async function runCronWith(
  cronEnv: unknown,
  iso: string,
  cron = '0 * * * *',
): Promise<TgCall[]> {
  setNow(iso)
  const start = tg.calls.length
  const ctx = createExecutionContext()
  const run = (worker as unknown as { scheduled: Scheduled }).scheduled
  await run({ cron, scheduledTime: Date.parse(iso) } as ScheduledController, cronEnv, ctx)
  await waitOnExecutionContext(ctx)
  return tg.calls.slice(start)
}

export async function runBackup(iso = RUN_1): Promise<TgCall[]> {
  return runCronWith(testEnv, iso)
}

/** Reads every backup file of one day into a table -> NDJSON text map. */
export async function readDay(day = DAY): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const k of await listKeys(`backup/${day}/`)) {
    const table = k.slice(`backup/${day}/`.length).replace(/\.ndjson$/, '')
    out[table] = (await readText(k)) ?? ''
  }
  return out
}
