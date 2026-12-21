// LICHSU: read-only change history in Telegram - /lichsu [MÃ] (docs/acceptance/lichsu.md).
// change_log is insert-only: rows are written by each feature in the same DB.batch as the change.
import type { BotContext } from '../ghichi/draft'
import { money } from '../ghichi/format'
import { sendLong } from '../xemnhanh/views'
import type { TgMessage } from '../telegram/types'

const RECENT_LIMIT = 20
const CODE_RE = /^[A-Z0-9]{1,8}$/
const VN_OFFSET_MS = 7 * 3600 * 1000

interface LogRow {
  entity: 'transaction' | 'budget' | 'fixed_template' | 'opening_balance'
  entity_code: string | null
  action: 'tao' | 'sua' | 'xoa' | 'hoan_tac' | 'xac_nhan'
  actor: string
  at: number
  before_json: string | null
  after_json: string | null
}

const ACTION: Record<LogRow['action'], string> = {
  tao: 'tạo',
  sua: 'sửa',
  xoa: 'xoá',
  hoan_tac: 'hoàn tác',
  xac_nhan: 'xác nhận',
}

type Value = string | number | null
type Names = { categories: Map<string, string>; members: Map<string, string> }

function dmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

/** Field order and label; each formats a non-null value. */
const FIELDS: [string, string, (v: string | number, n: Names) => string][] = [
  ['amount', 'số tiền', (v) => money(Number(v))],
  ['category_id', 'danh mục', (v, n) => n.categories.get(String(v)) ?? String(v)],
  ['spender_id', 'người chi', (v, n) => n.members.get(String(v)) ?? String(v)],
  ['txn_date', 'ngày', (v) => dmy(String(v))],
  ['note', 'ghi chú', (v) => String(v)],
  ['name', 'tên', (v) => String(v)],
  ['due_day', 'ngày hạn', (v) => String(v)],
  ['active', 'trạng thái', (v) => (Number(v) === 1 ? 'bật' : 'tắt')],
  ['as_of_date', 'ngày đầu kỳ', (v) => dmy(String(v))],
]

function parse(json: string | null): Record<string, Value> {
  return json === null ? {} : (JSON.parse(json) as Record<string, Value>)
}

function stamp(at: number): string {
  const d = new Date(at + VN_OFFSET_MS).toISOString()
  return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`
}

function detail(row: LogRow, names: Names): string {
  const before = parse(row.before_json)
  const after = parse(row.after_json)
  const created = row.entity === 'transaction' && (row.action === 'tao' || row.action === 'xac_nhan')
  const parts: string[] = []
  for (const [key, label, fmt] of FIELDS) {
    if (created && key !== 'amount') continue
    const b = created ? null : (before[key] ?? null)
    const a = after[key] ?? null
    if (b === a) continue
    const show = (v: Value): string => (v === null ? '-' : fmt(v, names))
    parts.push(`${label}: ${show(b)} → ${show(a)}`)
  }
  return parts.join(', ')
}

function entityLabel(row: LogRow): string {
  switch (row.entity) {
    case 'budget':
      return `Hạn mức ${row.entity_code ?? ''}`.trim()
    case 'opening_balance':
      return 'Số dư đầu kỳ'
    default:
      return row.entity_code ?? ''
  }
}

function render(row: LogRow, names: Names, withEntity: boolean): string {
  const parts = [stamp(row.at)]
  if (withEntity) parts.push(entityLabel(row))
  parts.push(row.actor, ACTION[row.action])
  const d = detail(row, names)
  if (d) parts.push(d)
  return parts.join(' · ')
}

async function loadNames(db: D1Database): Promise<Names> {
  const [cats, mems] = await db.batch<{ id: string; name: string }>([
    db.prepare('SELECT id, name FROM category'),
    db.prepare('SELECT id, display_name AS name FROM member'),
  ])
  return {
    categories: new Map((cats?.results ?? []).map((r) => [r.id, r.name])),
    members: new Map((mems?.results ?? []).map((r) => [r.id, r.name])),
  }
}

/** /lichsu [MÃ]. Returns false for other commands. Never writes. */
export async function handleHistoryCommand(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const [head = '', arg = ''] = (msg.text ?? '').trim().split(/\s+/)
  if (head.toLowerCase().replace(/@\S*$/, '') !== '/lichsu') return false
  const names = await loadNames(ctx.db)
  if (arg) {
    const code = arg.toUpperCase()
    // Only a plausible short code is looked up or echoed back.
    const valid = CODE_RE.test(code)
    const txn = valid
      ? await ctx.db.prepare('SELECT id FROM txn WHERE short_code = ?').bind(code).first<{ id: string }>()
      : null
    if (!txn) {
      await ctx.tg.send(valid ? `Không tìm thấy giao dịch ${code}` : 'Không tìm thấy giao dịch')
      return true
    }
    const { results } = await ctx.db
      .prepare(
        `SELECT l.entity, l.entity_code, l.action, COALESCE(m.display_name, l.actor_id) AS actor, l.at,
                l.before_json, l.after_json
           FROM change_log l LEFT JOIN member m ON m.id = l.actor_id
          WHERE l.entity = 'transaction' AND (l.entity_id = ? OR l.entity_code = ?)
          ORDER BY l.at, l.id`,
      )
      .bind(txn.id, code)
      .all<LogRow>()
    await sendLong(ctx, [`Lịch sử ${code}`, ...results.map((r) => render(r, names, false))])
    return true
  }
  const { results } = await ctx.db
    .prepare(
      `SELECT l.entity, l.entity_code, l.action, COALESCE(m.display_name, l.actor_id) AS actor, l.at,
              l.before_json, l.after_json
         FROM change_log l LEFT JOIN member m ON m.id = l.actor_id
        ORDER BY l.at DESC, l.id DESC
        LIMIT ?`,
    )
    .bind(RECENT_LIMIT)
    .all<LogRow>()
  if (results.length === 0) {
    await ctx.tg.send('Chưa có thay đổi nào')
    return true
  }
  await sendLong(ctx, [`${RECENT_LIMIT} thay đổi gần nhất`, ...results.map((r) => render(r, names, true))])
  return true
}
