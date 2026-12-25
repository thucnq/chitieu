// SAOLUU: 03:00 VN daily backup of every D1 table to R2 as NDJSON, 90-day retention (ADR 0004).
// SQL is fixed text per table (no string-built SQL): a new migration table must be added to TABLE_QUERIES,
// otherwise the job fails loudly instead of silently skipping it.
import { addDays, vnDate } from '../ghichi/format'
import type { Telegram } from '../telegram/api'

const BACKUP_HOUR_VN = 3
const PAGE = 1000
const KEEP_DAYS = 90
const PREFIX = 'backup/'

/** Keyset page by rowid; `_r` is the cursor and is not written to the file. */
const TABLE_QUERIES: Record<string, string> = {
  app_meta: 'SELECT rowid AS _r, * FROM app_meta WHERE rowid > ? ORDER BY rowid LIMIT ?',
  member: 'SELECT rowid AS _r, * FROM member WHERE rowid > ? ORDER BY rowid LIMIT ?',
  member_alias: 'SELECT rowid AS _r, * FROM member_alias WHERE rowid > ? ORDER BY rowid LIMIT ?',
  category: 'SELECT rowid AS _r, * FROM category WHERE rowid > ? ORDER BY rowid LIMIT ?',
  category_keyword: 'SELECT rowid AS _r, * FROM category_keyword WHERE rowid > ? ORDER BY rowid LIMIT ?',
  draft: 'SELECT rowid AS _r, * FROM draft WHERE rowid > ? ORDER BY rowid LIMIT ?',
  fixed_template: 'SELECT rowid AS _r, * FROM fixed_template WHERE rowid > ? ORDER BY rowid LIMIT ?',
  fixed_occurrence: 'SELECT rowid AS _r, * FROM fixed_occurrence WHERE rowid > ? ORDER BY rowid LIMIT ?',
  txn: 'SELECT rowid AS _r, * FROM txn WHERE rowid > ? ORDER BY rowid LIMIT ?',
  budget: 'SELECT rowid AS _r, * FROM budget WHERE rowid > ? ORDER BY rowid LIMIT ?',
  alert_sent: 'SELECT rowid AS _r, * FROM alert_sent WHERE rowid > ? ORDER BY rowid LIMIT ?',
  opening_balance: 'SELECT rowid AS _r, * FROM opening_balance WHERE rowid > ? ORDER BY rowid LIMIT ?',
  change_log: 'SELECT rowid AS _r, * FROM change_log WHERE rowid > ? ORDER BY rowid LIMIT ?',
  processed_update: 'SELECT rowid AS _r, * FROM processed_update WHERE rowid > ? ORDER BY rowid LIMIT ?',
  cron_run: 'SELECT rowid AS _r, * FROM cron_run WHERE rowid > ? ORDER BY rowid LIMIT ?',
}

class UnknownTable extends Error {
  override name = 'UnknownTable'
}

async function liveTables(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'
       ORDER BY name`,
    )
    .all<{ name: string }>()
  return results.map((r) => r.name)
}

async function dumpTable(db: D1Database, sql: string): Promise<string> {
  const lines: string[] = []
  let cursor = 0
  for (;;) {
    const { results } = await db.prepare(sql).bind(cursor, PAGE).all<Record<string, unknown>>()
    for (const row of results) {
      const { _r, ...rest } = row
      cursor = Number(_r)
      lines.push(`${JSON.stringify(rest)}\n`)
    }
    if (results.length < PAGE) break
  }
  return lines.join('')
}

/** Deletes every backup/<date>/ folder older than the last 90 VN days (today included). */
async function prune(bucket: R2Bucket, today: string): Promise<void> {
  const oldest = addDays(today, -(KEEP_DAYS - 1))
  const stale: string[] = []
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: PREFIX, cursor })
    for (const o of page.objects) {
      const day = o.key.slice(PREFIX.length, PREFIX.length + 10)
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day < oldest) stale.push(o.key)
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  for (let i = 0; i < stale.length; i += PAGE) await bucket.delete(stale.slice(i, i + PAGE))
}

export interface BackupContext {
  db: D1Database
  bucket: R2Bucket
  tg: Telegram | null
  now: number
}

/** Hourly cron: at 03:00 VN writes backup/<VN date>/<table>.ndjson (overwrite on rerun), then prunes. */
export async function backupJob(ctx: BackupContext): Promise<void> {
  if (new Date(ctx.now + 7 * 3_600_000).getUTCHours() !== BACKUP_HOUR_VN) return
  const today = vnDate(ctx.now)
  try {
    for (const table of await liveTables(ctx.db)) {
      const sql = TABLE_QUERIES[table]
      if (!sql) throw new UnknownTable()
      await ctx.bucket.put(`${PREFIX}${today}/${table}.ndjson`, await dumpTable(ctx.db, sql), {
        httpMetadata: { contentType: 'application/x-ndjson' },
      })
    }
    await prune(ctx.bucket, today)
  } catch (err) {
    // Error name only: never row content (AC-SAOLUU-05).
    console.error('backup failed', err instanceof Error ? err.name : 'unknown')
    const day = `${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}`
    await ctx.tg?.send(`⚠️ Sao lưu ${day} thất bại, xem runbook`).catch(() => null)
  }
}
