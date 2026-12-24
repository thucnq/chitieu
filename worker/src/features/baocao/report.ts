// BAOCAO data: month report, transaction table, change history, filter metadata (docs/api/openapi.yaml /report/*).
// Every figure comes from live rows (deleted_at IS NULL); only the change history shows deleted transactions.
import { budgetLimit, flexibleSpent, TOTAL_SCOPE } from '../budget/budget'
import { listCategories, type Role } from '../danhmuc/catalog'
import { vnDate } from '../ghichi/format'
import { fold } from '../parser/parse'

export const MONTH_RE = /^[0-9]{4}-(0[1-9]|1[0-2])$/
const TOTAL_NAME = 'Tổng chi linh hoạt'
const TREND_MONTHS = 6
const TOP_LIMIT = 10

// ---------- calendar helpers ----------

export function daysIn(month: string): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
}

/** 'YYYY-MM' shifted by whole months. */
export function addMonths(month: string, n: number): string {
  const idx = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}`
}

const firstDay = (month: string) => `${month}-01`
const lastDay = (month: string) => `${month}-${String(daysIn(month)).padStart(2, '0')}`
const round1 = (x: number) => Math.round(x * 10) / 10
const round2 = (x: number) => Math.round(x * 100) / 100

// ---------- shapes ----------

export interface TransactionRow {
  id: string
  shortCode: string
  kind: 'chi' | 'thu'
  amount: number
  categoryId: string
  categoryName: string
  spender: Role
  spenderName: string
  enteredBy: Role
  date: string
  note: string | null
  fixed: boolean
  createdAt: number
}

interface TxnDbRow {
  id: string
  short_code: string
  kind: 'chi' | 'thu'
  amount: number
  category_id: string
  category_name: string
  spender: Role
  spender_name: string
  entered_by: Role
  txn_date: string
  note: string | null
  fixed: number
  created_at: number
}

const toRow = (r: TxnDbRow): TransactionRow => ({
  id: r.id,
  shortCode: r.short_code,
  kind: r.kind,
  amount: r.amount,
  categoryId: r.category_id,
  categoryName: r.category_name,
  spender: r.spender,
  spenderName: r.spender_name,
  enteredBy: r.entered_by,
  date: r.txn_date,
  note: r.note,
  fixed: r.fixed === 1,
  createdAt: r.created_at,
})

export interface BudgetStatus {
  scope: string
  categoryId: string | null
  name: string
  amount: number
  spent: number
  percent: number
  pace: number
  projected: number
  color: 'xanh' | 'vang' | 'do'
}

export interface CategoryAmount {
  categoryId: string
  name: string
  active: boolean
  amount: number
}

export interface MonthReport {
  month: string
  asOfDate: string
  income: number
  expense: number
  savings: number
  savingsRate: number | null
  prevSavingsRate: number | null
  savingsRateDelta: number | null
  balance: number
  openingBalanceSet: boolean
  expenseFixed: number
  expenseFlexible: number
  budgets: BudgetStatus[]
  expenseByCategory: CategoryAmount[]
  incomeByCategory: CategoryAmount[]
  expenseBySpender: { role: Role; name: string; amount: number }[]
  byDay: { date: string; expense: number; cumulative: number; budgetCumulative: number | null }[]
  trend: { month: string; income: number; expense: number }[]
  topExpenses: TransactionRow[]
}

// ---------- month report ----------

interface Totals {
  income: number
  expense: number
  fixed: number
}

async function totals(db: D1Database, from: string, to: string): Promise<Totals> {
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'thu' THEN amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN kind = 'chi' THEN amount END), 0) AS expense,
              COALESCE(SUM(CASE WHEN kind = 'chi' AND fixed_occurrence_id IS NOT NULL THEN amount END), 0) AS fixed
       FROM txn WHERE deleted_at IS NULL AND txn_date >= ? AND txn_date <= ?`,
    )
    .bind(from, to)
    .first<Totals>()
  return r ?? { income: 0, expense: 0, fixed: 0 }
}

const rate = (t: Totals): number | null =>
  t.income === 0 ? null : round1(((t.income - t.expense) * 100) / t.income)

async function balanceAt(db: D1Database, asOf: string): Promise<{ balance: number; set: boolean }> {
  const o = await db
    .prepare("SELECT amount, as_of_date FROM opening_balance WHERE id = 'current'")
    .first<{ amount: number; as_of_date: string }>()
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE kind WHEN 'thu' THEN amount ELSE -amount END), 0) AS net
       FROM txn WHERE deleted_at IS NULL AND txn_date >= ? AND txn_date <= ?`,
    )
    .bind(o?.as_of_date ?? '', asOf)
    .first<{ net: number }>()
  return { balance: (o?.amount ?? 0) + (r?.net ?? 0), set: o !== null }
}

async function budgets(db: D1Database, month: string, elapsed: number): Promise<BudgetStatus[]> {
  const scopes = (
    await db
      .prepare('SELECT DISTINCT scope FROM budget WHERE effective_month <= ?')
      .bind(month)
      .all<{ scope: string }>()
  ).results.map((r) => r.scope)
  const categories = await listCategories(db, { kind: 'chi', includeInactive: true })
  const ordered = [
    ...(scopes.includes(TOTAL_SCOPE) ? [{ scope: TOTAL_SCOPE, categoryId: null, name: TOTAL_NAME }] : []),
    ...categories
      .filter((c) => scopes.includes(c.id))
      .map((c) => ({ scope: c.id, categoryId: c.id as string | null, name: c.name })),
  ]
  const days = daysIn(month)
  const out: BudgetStatus[] = []
  for (const s of ordered) {
    const amount = await budgetLimit(db, s.scope, month)
    if (amount === null) continue
    const spent = await flexibleSpent(db, s.scope, month)
    const percent = round1((spent * 100) / amount)
    const pace = elapsed === 0 ? 0 : round2(spent / amount / (elapsed / days))
    const projected = elapsed === 0 ? 0 : Math.floor((spent / elapsed) * days)
    const color = percent >= 100 || pace > 1.2 ? 'do' : pace > 1.0 ? 'vang' : 'xanh'
    out.push({ ...s, amount, spent, percent, pace, projected, color })
  }
  return out
}

async function byCategory(db: D1Database, kind: 'chi' | 'thu', from: string, to: string): Promise<CategoryAmount[]> {
  const rows = await db
    .prepare(
      `SELECT c.id, c.name, c.active, SUM(t.amount) AS amount
       FROM txn t JOIN category c ON c.id = t.category_id
       WHERE t.deleted_at IS NULL AND t.kind = ? AND t.txn_date >= ? AND t.txn_date <= ?
       GROUP BY c.id ORDER BY amount DESC, c.sort_order, c.id`,
    )
    .bind(kind, from, to)
    .all<{ id: string; name: string; active: number; amount: number }>()
  return rows.results.map((r) => ({ categoryId: r.id, name: r.name, active: r.active === 1, amount: r.amount }))
}

export async function monthReport(db: D1Database, month: string, nowMs: number): Promise<MonthReport> {
  const today = vnDate(nowMs)
  const from = firstDay(month)
  const to = lastDay(month)
  const current = today.slice(0, 7) === month
  const asOfDate = current ? today : to
  const days = daysIn(month)
  const elapsed = current ? Number(today.slice(8, 10)) : today < from ? 0 : days

  const t = await totals(db, from, to)
  const prev = await totals(db, firstDay(addMonths(month, -1)), lastDay(addMonths(month, -1)))
  const savingsRate = rate(t)
  const prevSavingsRate = rate(prev)
  const { balance, set } = await balanceAt(db, asOfDate)
  const budgetList = await budgets(db, month, elapsed)

  const members = (
    await db.prepare("SELECT id, role, display_name FROM member ORDER BY CASE role WHEN 'chong' THEN 0 ELSE 1 END").all<{
      id: string
      role: Role
      display_name: string
    }>()
  ).results
  const spenderRows = (
    await db
      .prepare(
        `SELECT spender_id, SUM(amount) AS amount FROM txn
         WHERE deleted_at IS NULL AND kind = 'chi' AND txn_date >= ? AND txn_date <= ? GROUP BY spender_id`,
      )
      .bind(from, to)
      .all<{ spender_id: string; amount: number }>()
  ).results
  const spent = new Map(spenderRows.map((r) => [r.spender_id, r.amount]))

  const dayRows = (
    await db
      .prepare(
        `SELECT txn_date, SUM(amount) AS amount FROM txn
         WHERE deleted_at IS NULL AND kind = 'chi' AND txn_date >= ? AND txn_date <= ? GROUP BY txn_date`,
      )
      .bind(from, to)
      .all<{ txn_date: string; amount: number }>()
  ).results
  const perDay = new Map(dayRows.map((r) => [r.txn_date, r.amount]))
  const total = budgetList.find((b) => b.scope === TOTAL_SCOPE)
  const categoryLimits = budgetList.filter((b) => b.scope !== TOTAL_SCOPE)
  const lineLimit = total
    ? total.amount
    : categoryLimits.length > 0
      ? categoryLimits.reduce((s, b) => s + b.amount, 0)
      : null
  let cumulative = 0
  const byDay = Array.from({ length: days }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`
    const expense = perDay.get(date) ?? 0
    cumulative += expense
    return {
      date,
      expense,
      cumulative,
      budgetCumulative: lineLimit === null ? null : Math.floor((lineLimit * (i + 1)) / days),
    }
  })

  const trendStart = addMonths(month, -(TREND_MONTHS - 1))
  const trendRows = (
    await db
      .prepare(
        `SELECT substr(txn_date, 1, 7) AS m,
                COALESCE(SUM(CASE WHEN kind = 'thu' THEN amount END), 0) AS income,
                COALESCE(SUM(CASE WHEN kind = 'chi' THEN amount END), 0) AS expense
         FROM txn WHERE deleted_at IS NULL AND txn_date >= ? AND txn_date <= ? GROUP BY m`,
      )
      .bind(firstDay(trendStart), to)
      .all<{ m: string; income: number; expense: number }>()
  ).results
  const trendMap = new Map(trendRows.map((r) => [r.m, r]))
  const trend = Array.from({ length: TREND_MONTHS }, (_, i) => {
    const m = addMonths(trendStart, i)
    const r = trendMap.get(m)
    return { month: m, income: r?.income ?? 0, expense: r?.expense ?? 0 }
  })

  const top = await db
    .prepare(
      `SELECT t.id, t.short_code, t.kind, t.amount, t.category_id, c.name AS category_name,
              s.role AS spender, s.display_name AS spender_name, e.role AS entered_by, t.txn_date, t.note,
              (t.fixed_occurrence_id IS NOT NULL) AS fixed, t.created_at
       FROM txn t
       JOIN category c ON c.id = t.category_id
       JOIN member s ON s.id = t.spender_id
       JOIN member e ON e.id = t.entered_by_id
       WHERE t.deleted_at IS NULL AND t.kind = 'chi' AND t.txn_date >= ? AND t.txn_date <= ?
       ORDER BY t.amount DESC, t.txn_date DESC, t.created_at DESC, t.id DESC LIMIT ?`,
    )
    .bind(from, to, TOP_LIMIT)
    .all<TxnDbRow>()

  return {
    month,
    asOfDate,
    income: t.income,
    expense: t.expense,
    savings: t.income - t.expense,
    savingsRate,
    prevSavingsRate,
    savingsRateDelta:
      savingsRate === null || prevSavingsRate === null ? null : round1(savingsRate - prevSavingsRate),
    balance,
    openingBalanceSet: set,
    expenseFixed: t.fixed,
    expenseFlexible: t.expense - t.fixed,
    budgets: budgetList,
    expenseByCategory: await byCategory(db, 'chi', from, to),
    incomeByCategory: await byCategory(db, 'thu', from, to),
    expenseBySpender: members.map((m) => ({ role: m.role, name: m.display_name, amount: spent.get(m.id) ?? 0 })),
    byDay,
    trend,
    topExpenses: top.results.map(toRow),
  }
}

// ---------- transaction table ----------

export interface TxnFilter {
  category: string | null
  spender: Role | null
  type: 'thu' | 'chi' | 'co_dinh' | 'linh_hoat' | null
  q: string | null
  page: number
  size: number
}

export async function categoryExists(db: D1Database, id: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 FROM category WHERE id = ?').bind(id).first()) !== null
}

export async function listTransactions(db: D1Database, month: string, f: TxnFilter) {
  const like = f.q === null ? null : `%${fold(f.q).replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const args = [firstDay(month), lastDay(month), f.category, f.spender, f.type, like]
  const sums = await db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN t.kind = 'thu' THEN t.amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN t.kind = 'chi' THEN t.amount END), 0) AS expense
       FROM txn t
       JOIN category c ON c.id = t.category_id
       JOIN member s ON s.id = t.spender_id
       WHERE t.deleted_at IS NULL AND t.txn_date >= ?1 AND t.txn_date <= ?2
         AND (?3 IS NULL OR t.category_id = ?3)
         AND (?4 IS NULL OR s.role = ?4)
         AND (?5 IS NULL
              OR (?5 = 'thu' AND t.kind = 'thu')
              OR (?5 = 'chi' AND t.kind = 'chi')
              OR (?5 = 'co_dinh' AND t.kind = 'chi' AND t.fixed_occurrence_id IS NOT NULL)
              OR (?5 = 'linh_hoat' AND t.kind = 'chi' AND t.fixed_occurrence_id IS NULL))
         AND (?6 IS NULL OR t.note_fold LIKE ?6 ESCAPE '\\' OR c.name_fold LIKE ?6 ESCAPE '\\')`,
    )
    .bind(...args)
    .first<{ total: number; income: number; expense: number }>()
  const rows = await db
    .prepare(
      `SELECT t.id, t.short_code, t.kind, t.amount, t.category_id, c.name AS category_name,
              s.role AS spender, s.display_name AS spender_name, e.role AS entered_by, t.txn_date, t.note,
              (t.fixed_occurrence_id IS NOT NULL) AS fixed, t.created_at
       FROM txn t
       JOIN category c ON c.id = t.category_id
       JOIN member s ON s.id = t.spender_id
       JOIN member e ON e.id = t.entered_by_id
       WHERE t.deleted_at IS NULL AND t.txn_date >= ?1 AND t.txn_date <= ?2
         AND (?3 IS NULL OR t.category_id = ?3)
         AND (?4 IS NULL OR s.role = ?4)
         AND (?5 IS NULL
              OR (?5 = 'thu' AND t.kind = 'thu')
              OR (?5 = 'chi' AND t.kind = 'chi')
              OR (?5 = 'co_dinh' AND t.kind = 'chi' AND t.fixed_occurrence_id IS NOT NULL)
              OR (?5 = 'linh_hoat' AND t.kind = 'chi' AND t.fixed_occurrence_id IS NULL))
         AND (?6 IS NULL OR t.note_fold LIKE ?6 ESCAPE '\\' OR c.name_fold LIKE ?6 ESCAPE '\\')
       ORDER BY t.txn_date DESC, t.created_at DESC, t.id DESC LIMIT ?7 OFFSET ?8`,
    )
    .bind(...args, f.size, (f.page - 1) * f.size)
    .all<TxnDbRow>()
  return {
    items: rows.results.map(toRow),
    page: f.page,
    size: f.size,
    total: sums?.total ?? 0,
    totalIncome: sums?.income ?? 0,
    totalExpense: sums?.expense ?? 0,
  }
}

// ---------- change history ----------

/** Telegram user ids never leave the worker (ADR 0003): every string equal to a member id becomes its role. */
function maskMembers(v: unknown, roles: Map<string, Role>): unknown {
  if (typeof v === 'string') return roles.get(v) ?? v
  if (Array.isArray(v)) return v.map((x) => maskMembers(x, roles))
  if (typeof v === 'object' && v !== null) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskMembers(x, roles)]))
  }
  return v
}

function parseSnapshot(s: string | null, roles: Map<string, Role>): Record<string, unknown> | null {
  if (s === null) return null
  try {
    const v: unknown = JSON.parse(s)
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (maskMembers(v, roles) as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** epoch ms -> 'dd/mm/yyyy HH:mm' VN time. */
export function vnDateTime(ms: number): string {
  const iso = new Date(ms + 7 * 3_600_000).toISOString()
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`
}

export async function listChanges(db: D1Database, page: number, size: number) {
  const count = await db.prepare('SELECT COUNT(*) AS total FROM change_log').first<{ total: number }>()
  const roles = new Map(
    (await db.prepare('SELECT id, role FROM member').all<{ id: string; role: Role }>()).results.map((m) => [
      m.id,
      m.role,
    ]),
  )
  const rows = await db
    .prepare(
      `SELECT l.id, l.at, l.entity, l.entity_id, l.entity_code, l.action, l.before_json, l.after_json,
              m.role, m.display_name
       FROM change_log l JOIN member m ON m.id = l.actor_id
       ORDER BY l.at DESC, l.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(size, (page - 1) * size)
    .all<{
      id: string
      at: number
      entity: string
      entity_id: string
      entity_code: string | null
      action: string
      before_json: string | null
      after_json: string | null
      role: Role
      display_name: string
    }>()
  return {
    items: rows.results.map((r) => ({
      id: r.id,
      at: r.at,
      atLocal: vnDateTime(r.at),
      actor: r.role,
      actorName: r.display_name,
      entity: r.entity,
      entityId: r.entity_id,
      entityCode: r.entity_code,
      action: r.action,
      before: parseSnapshot(r.before_json, roles),
      after: parseSnapshot(r.after_json, roles),
    })),
    page,
    size,
    total: count?.total ?? 0,
  }
}

// ---------- filter metadata ----------

export async function reportMeta(db: D1Database) {
  const categories = await listCategories(db, { includeInactive: true })
  const members = (
    await db
      .prepare("SELECT role, display_name FROM member ORDER BY CASE role WHEN 'chong' THEN 0 ELSE 1 END")
      .all<{ role: Role; display_name: string }>()
  ).results
  return {
    categories: categories.map((c) => ({
      id: c.id,
      kind: c.kind,
      name: c.name,
      active: c.active,
      sortOrder: c.sortOrder,
    })),
    members: members.map((m) => ({ role: m.role, name: m.display_name })),
  }
}
