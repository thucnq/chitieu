// Builds SQL that restores a SAOLUU backup (backup/<date>/<table>.ndjson) into a D1 with migrations applied.
// Used by tools/restore-backup.mjs (output for `wrangler d1 execute DB --env staging --file`) and by tests.
// Table and column names must be in the fixed list below, so no identifier from a file reaches SQL unchecked.

/**
 * Columns of each table, parents before children (foreign keys); DELETE runs in reverse.
 * Keep in step with worker/migrations and TABLE_QUERIES in worker/src/features/saoluu/backup.ts.
 */
const TABLES = {
  app_meta: ['key', 'value', 'updated_at'],
  member: ['id', 'role', 'display_name', 'updated_at'],
  member_alias: ['alias', 'role'],
  category: ['id', 'kind', 'name', 'name_fold', 'sort_order', 'active'],
  category_keyword: ['keyword', 'category_id'],
  draft: ['id', 'status', 'message_id', 'source_text', 'entered_by_id', 'kind', 'amount', 'category_id',
    'spender_id', 'txn_date', 'note', 'parse_json', 'expires_at', 'created_at', 'updated_at'],
  fixed_template: ['id', 'short_code', 'name', 'category_id', 'due_day', 'spender_id', 'amount', 'active',
    'first_month', 'version', 'deleted_at', 'created_at', 'updated_at'],
  fixed_occurrence: ['id', 'template_id', 'month', 'due_date', 'status', 'amount', 'message_id', 'reminded_at',
    'created_at', 'updated_at'],
  txn: ['id', 'short_code', 'kind', 'amount', 'category_id', 'spender_id', 'entered_by_id', 'txn_date', 'note',
    'note_fold', 'draft_id', 'fixed_occurrence_id', 'message_id', 'version', 'deleted_at', 'created_at', 'updated_at'],
  budget: ['id', 'scope', 'category_id', 'amount', 'effective_month', 'created_by_id', 'created_at'],
  alert_sent: ['kind', 'scope', 'period', 'sent_at'],
  opening_balance: ['id', 'amount', 'as_of_date', 'version', 'updated_by_id', 'updated_at'],
  change_log: ['id', 'entity', 'entity_id', 'entity_code', 'action', 'actor_id', 'at', 'before_json', 'after_json'],
  processed_update: ['update_id', 'at'],
  cron_run: ['job', 'run_key', 'at'],
}

export const TABLE_ORDER = Object.keys(TABLES)

/** SQLite literal. Newlines become char(10) so every statement stays on one line. */
function literal(v) {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'boolean') return v ? '1' : '0'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('invalid number')
    return String(v)
  }
  if (typeof v === 'string') {
    const parts = v.split('\n').map((p) => `'${p.replace(/'/g, "''").replace(/\r/g, "' || char(13) || '")}'`)
    return parts.length === 1 ? parts[0] : `(${parts.join(' || char(10) || ')})`
  }
  throw new Error('unsupported value')
}

function rows(ndjson) {
  return ndjson
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const v = JSON.parse(l)
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('row is not an object')
      return v
    })
}

/**
 * @param {Record<string, string>} files table name -> NDJSON text
 * @returns {string[]} statements: DELETE children first, then INSERT parents first
 */
export function buildRestoreSql(files) {
  for (const name of Object.keys(files)) {
    if (!TABLE_ORDER.includes(name)) throw new Error(`unknown table ${name}`)
  }
  const tables = TABLE_ORDER.filter((t) => t in files)
  const out = [...tables].reverse().map((t) => `DELETE FROM ${t}`)
  for (const t of tables) {
    for (const row of rows(files[t])) {
      const cols = Object.keys(row)
      for (const c of cols) if (!TABLES[t].includes(c)) throw new Error(`unknown column in ${t}`)
      out.push(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map((c) => literal(row[c])).join(', ')})`)
    }
  }
  return out
}
