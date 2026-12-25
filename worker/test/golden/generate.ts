// Golden dataset for the business invariants (docs/acceptance/inv.md, AC-INV-*).
//
// Deterministic: a seeded PRNG (mulberry32), no Math.random, no real family data. Everything here is plain
// arithmetic on plain objects - it never imports production code, so the expected numbers in expected.yaml
// are independent of the implementation. Regenerate the YAML with:
//   node test/golden/write-expected.mjs        (run inside worker/)
// Only erasable TypeScript syntax is used so Node can run this file directly.

export const SEED = 20260116
/** "Hôm nay" of the dataset (VN calendar date) and the instant the tests set the clock to (10:00 VN). */
export const TODAY = '2026-01-16'
export const NOW_ISO = '2026-01-16T03:00:00Z'
export const NOW_MS = Date.parse(NOW_ISO)
export const FIRST_DAY = '2025-07-01'
/** Months that have data (7 months, the last one partial). */
export const MONTHS = ['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01']
/** Months listed in expected.yaml (the 6-month trend of 2025-07 reaches back to 2025-02). */
export const YAML_MONTHS = [
  '2025-02', '2025-03', '2025-04', '2025-05', '2025-06',
  ...MONTHS,
]
export const CHONG = '1001'
export const VO = '1002'

export const CHI_CATEGORIES = [
  'chi_an_uong', 'chi_di_cho', 'chi_xang_xe', 'chi_dien_nuoc', 'chi_con_cai',
  'chi_y_te', 'chi_mua_sam', 'chi_hieu_hi', 'chi_nha_cua', 'chi_khac',
]
export const THU_CATEGORIES = ['thu_luong', 'thu_thuong', 'thu_freelance', 'thu_dau_tu', 'thu_khac']
export const CATEGORY_NAME: Record<string, string> = {
  chi_an_uong: 'Ăn uống', chi_di_cho: 'Đi chợ', chi_xang_xe: 'Xăng xe',
  chi_dien_nuoc: 'Điện nước & Internet', chi_con_cai: 'Con cái', chi_y_te: 'Y tế',
  chi_mua_sam: 'Mua sắm', chi_hieu_hi: 'Hiếu hỉ', chi_nha_cua: 'Nhà cửa', chi_khac: 'Khác',
  thu_luong: 'Lương', thu_thuong: 'Thưởng', thu_freelance: 'Freelance', thu_dau_tu: 'Đầu tư',
  thu_khac: 'Khác',
}

// ---------- seeded PRNG ----------
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------- VN calendar arithmetic (UTC+7, no DST) ----------
const DAY_MS = 86_400_000
const VN_MS = 7 * 3_600_000

export function vnDate(ms: number): string {
  return new Date(ms + VN_MS).toISOString().slice(0, 10)
}
/** The UTC instant (ms) of a wall-clock time in Vietnam. */
export function vnMs(date: string, h = 0, m = 0, s = 0): number {
  const [y, mo, d] = date.split('-').map(Number)
  return Date.UTC(y!, mo! - 1, d!, h, m, s) - VN_MS
}
export function addDays(date: string, n: number): string {
  return vnDate(vnMs(date, 12) + n * DAY_MS)
}
export function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const n = new Date(Date.UTC(y!, m!, 0)).getUTCDate()
  return `${month}-${String(n).padStart(2, '0')}`
}
export function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y! + 1}-01` : `${y}-${String(m! + 1).padStart(2, '0')}`
}
export function prevMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y! - 1}-12` : `${y}-${String(m! - 1).padStart(2, '0')}`
}
/** Last day of a month, or TODAY when that month is the current one. */
export function asOfOf(month: string): string {
  return month === TODAY.slice(0, 7) ? TODAY : lastDayOf(month)
}

// ---------- types ----------
export interface GTxn {
  id: string
  code: string
  kind: 'chi' | 'thu'
  /** final amount (after the edit, if any) */
  amount: number
  /** amount when created; differs from amount only when edited */
  origAmount: number
  category: string
  spender: string
  enteredBy: string
  date: string
  note: string
  createdAt: number
  deletedAt: number | null
  version: number
  occurrenceId: string | null
  edited: boolean
  undone: boolean
  tags: string[]
}
export interface GTemplate {
  id: string
  code: string
  name: string
  category: string
  dueDay: number
  spender: string
  amount: number | null
  firstMonth: string
  createdAt: number
}
export interface GOccurrence {
  id: string
  templateId: string
  month: string
  dueDate: string
  amount: number
  createdAt: number
  updatedAt: number
}
export interface GBudget {
  id: string
  scope: string
  amount: number | null
  effectiveMonth: string
  createdAt: number
}
export interface GLog {
  id: string
  entity: 'transaction' | 'budget' | 'fixed_template' | 'opening_balance'
  entityId: string
  code: string | null
  action: 'tao' | 'sua' | 'xoa' | 'hoan_tac' | 'xac_nhan'
  actor: string
  at: number
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}
export interface Golden {
  opening: { amount: number; asOf: string; updatedAt: number }
  templates: GTemplate[]
  occurrences: GOccurrence[]
  budgets: GBudget[]
  txns: GTxn[]
  logs: GLog[]
}

// ---------- generation ----------
const FLEX_WEIGHTS: [string, number, number, number][] = [
  // category, weight, min (nghìn), max (nghìn)
  ['chi_di_cho', 30, 30, 250],
  ['chi_an_uong', 24, 25, 180],
  ['chi_xang_xe', 9, 50, 300],
  ['chi_con_cai', 8, 100, 900],
  ['chi_y_te', 5, 80, 1500],
  ['chi_mua_sam', 8, 100, 2000],
  ['chi_hieu_hi', 4, 200, 2000],
  ['chi_khac', 6, 20, 500],
  ['chi_dien_nuoc', 3, 100, 400],
  ['chi_nha_cua', 3, 200, 3000],
]
const WORDS = ['rau muống', 'thịt heo', 'cà phê', 'phở bò', 'xăng', 'thuốc ho', 'quần áo', 'đám cưới', 'sữa bột', 'linh tinh']

interface Raw {
  kind: 'chi' | 'thu'
  amount: number
  category: string
  spender: string
  enteredBy: string
  date: string
  createdAt: number
  deletedAt: number | null
  edited: boolean
  undone: boolean
  occurrenceId: string | null
  tags: string[]
  origAmount?: number
  /** insertion order, the tie-break when instants are equal */
  n: number
}

export function generate(): Golden {
  const rng = mulberry32(SEED)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]!
  const raws: Raw[] = []
  const push = (r: Omit<Raw, 'n' | 'tags'> & { tags?: string[] }): void => {
    raws.push({ ...r, tags: r.tags ?? [], n: raws.length })
  }
  const totalWeight = FLEX_WEIGHTS.reduce((s, w) => s + w[1], 0)

  // 1. flexible daily spending, 1-2 per day, every day from FIRST_DAY to TODAY
  for (let date = FIRST_DAY; date <= TODAY; date = addDays(date, 1)) {
    const n = 1 + (rng() < 0.5 ? 1 : 0)
    for (let i = 0; i < n; i++) {
      let roll = rng() * totalWeight
      let row = FLEX_WEIGHTS[0]!
      for (const w of FLEX_WEIGHTS) {
        roll -= w[1]
        if (roll < 0) {
          row = w
          break
        }
      }
      const [category, , min, max] = row
      const amount = (min + Math.floor(rng() * (max - min + 1))) * 1000
      const spender = rng() < 0.5 ? CHONG : VO
      const enteredBy = rng() < 0.7 ? spender : spender === CHONG ? VO : CHONG
      // on "today" the clock reads 10:00 VN, so nothing can have been entered after that
      const hour = 7 + Math.floor(rng() * (date === TODAY ? 3 : 15))
      const minute = Math.floor(rng() * 60)
      let createdAt = vnMs(date, hour, minute, 0)
      const tags: string[] = []
      // late entry: created days after the transaction date
      if (date <= addDays(TODAY, -12) && rng() < 0.08) {
        createdAt = vnMs(addDays(date, 3 + Math.floor(rng() * 8)), hour, minute, 0)
        tags.push('late')
      }
      let deletedAt: number | null = null
      let undone = false
      let edited = false
      let origAmount: number | undefined
      const fate = rng()
      if (fate < 0.07) {
        const at = createdAt + (1 + Math.floor(rng() * 40)) * 3_600_000
        if (at <= NOW_MS) {
          deletedAt = at
          tags.push('deleted')
        }
      } else if (fate < 0.12 && createdAt + 4 * 3_600_000 <= NOW_MS) {
        undone = true
        tags.push('undone')
      } else if (fate < 0.17) {
        edited = true
        origAmount = amount + (rng() < 0.5 ? 10_000 : 20_000)
        tags.push('edited')
      }
      push({
        kind: 'chi', amount, category, spender, enteredBy, date, createdAt, deletedAt,
        edited, undone, occurrenceId: null, tags, origAmount,
      })
    }
  }

  // 2. income: two salaries every month plus a few extras (every income category appears)
  for (const month of MONTHS) {
    push({ kind: 'thu', amount: 22_000_000, category: 'thu_luong', spender: CHONG, enteredBy: CHONG, date: `${month}-05`, createdAt: vnMs(`${month}-05`, 9, 0, 0), deletedAt: null, edited: false, undone: false, occurrenceId: null })
    push({ kind: 'thu', amount: 15_000_000, category: 'thu_luong', spender: VO, enteredBy: VO, date: `${month}-06`, createdAt: vnMs(`${month}-06`, 10, 0, 0), deletedAt: null, edited: false, undone: false, occurrenceId: null })
  }
  const extras: [string, string, number, string][] = [
    ['2025-07-20', 'thu_khac', 500_000, VO],
    ['2025-08-15', 'thu_thuong', 3_000_000, CHONG],
    ['2025-09-18', 'thu_freelance', 2_500_000, VO],
    ['2025-10-28', 'thu_dau_tu', 700_000, CHONG],
    ['2025-11-22', 'thu_freelance', 1_800_000, CHONG],
    ['2025-12-20', 'thu_thuong', 4_500_000, VO],
    ['2026-01-10', 'thu_dau_tu', 350_000, VO],
  ]
  for (const [date, category, amount, who] of extras) {
    push({ kind: 'thu', amount, category, spender: who, enteredBy: who, date, createdAt: vnMs(date, 12, 30, 0), deletedAt: null, edited: false, undone: false, occurrenceId: null })
  }

  // 3. explicit soft deletes that would be visible in the totals / top 10 if they leaked
  push({ kind: 'chi', amount: 7_777_000, category: 'chi_khac', spender: CHONG, enteredBy: CHONG, date: '2025-08-12', createdAt: vnMs('2025-08-12', 14, 0, 0), deletedAt: vnMs('2025-08-13', 9, 0, 0), edited: false, undone: false, occurrenceId: null, tags: ['deleted'] })
  push({ kind: 'thu', amount: 999_000, category: 'thu_khac', spender: VO, enteredBy: VO, date: '2025-10-03', createdAt: vnMs('2025-10-03', 15, 0, 0), deletedAt: vnMs('2025-10-04', 9, 0, 0), edited: false, undone: false, occurrenceId: null, tags: ['deleted'] })

  // 4. before the opening date: counted in month totals, never in the balance
  push({ kind: 'chi', amount: 400_000, category: 'chi_di_cho', spender: CHONG, enteredBy: CHONG, date: '2025-06-20', createdAt: vnMs('2025-06-20', 9, 0, 0), deletedAt: null, edited: false, undone: false, occurrenceId: null, tags: ['pre-opening'] })
  push({ kind: 'thu', amount: 1_000_000, category: 'thu_khac', spender: VO, enteredBy: VO, date: '2025-06-28', createdAt: vnMs('2025-06-28', 9, 0, 0), deletedAt: null, edited: false, undone: false, occurrenceId: null, tags: ['pre-opening'] })

  // 5. VN day boundaries: 16:59:59 UTC and 17:00:00 UTC of every month end (31/12 included)
  let flip = 0
  for (const month of MONTHS.slice(0, 6)) {
    const end = lastDayOf(month)
    const who = flip++ % 2 === 0 ? CHONG : VO
    const before = Date.parse(`${end}T16:59:59Z`)
    const after = Date.parse(`${end}T17:00:00Z`)
    push({ kind: 'chi', amount: 11_111, category: 'chi_di_cho', spender: who, enteredBy: who, date: vnDate(before), createdAt: before, deletedAt: null, edited: false, undone: false, occurrenceId: null, tags: ['boundary'] })
    push({ kind: 'chi', amount: 22_222, category: 'chi_di_cho', spender: who, enteredBy: who, date: vnDate(after), createdAt: after, deletedAt: null, edited: false, undone: false, occurrenceId: null, tags: ['boundary'] })
  }
  const newYear = Date.parse('2025-12-31T17:00:00Z')
  push({ kind: 'thu', amount: 1_000_000, category: 'thu_khac', spender: CHONG, enteredBy: CHONG, date: vnDate(newYear), createdAt: newYear, deletedAt: null, edited: false, undone: false, occurrenceId: null, tags: ['boundary'] })

  // 6. fixed costs: three templates, one paid occurrence per month whose due date has passed
  const templates: GTemplate[] = [
    { id: 'tpl-nha', code: 'TN5A', name: 'Tiền nhà', category: 'chi_nha_cua', dueDay: 5, spender: CHONG, amount: 5_000_000, firstMonth: '2025-07', createdAt: vnMs('2025-06-25', 10, 0, 0) },
    { id: 'tpl-net', code: 'TI10', name: 'Internet', category: 'chi_dien_nuoc', dueDay: 10, spender: VO, amount: 300_000, firstMonth: '2025-07', createdAt: vnMs('2025-06-25', 10, 1, 0) },
    { id: 'tpl-dien', code: 'TD15', name: 'Tiền điện', category: 'chi_dien_nuoc', dueDay: 15, spender: VO, amount: null, firstMonth: '2025-07', createdAt: vnMs('2025-06-25', 10, 2, 0) },
  ]
  const occurrences: GOccurrence[] = []
  for (const month of MONTHS) {
    for (const t of templates) {
      const due = `${month}-${String(t.dueDay).padStart(2, '0')}`
      if (due > TODAY) continue
      const amount = t.amount ?? (400 + Math.floor(rng() * 500)) * 1000
      const paidAt = vnMs(due, 8 + Math.floor(rng() * 12), Math.floor(rng() * 60), 0)
      const occId = `occ-${t.id}-${month}`
      occurrences.push({ id: occId, templateId: t.id, month, dueDate: due, amount, createdAt: vnMs(due, 7, 0, 0), updatedAt: paidAt })
      push({ kind: 'chi', amount, category: t.category, spender: t.spender, enteredBy: rng() < 0.5 ? CHONG : VO, date: due, createdAt: paidAt, deletedAt: null, edited: false, undone: false, occurrenceId: occId, tags: ['fixed'] })
    }
  }

  // ---- finalise: ids and codes follow creation order ----
  raws.sort((a, b) => a.createdAt - b.createdAt || a.n - b.n)
  const txns: GTxn[] = raws.map((r, i) => {
    const seq = String(i + 1).padStart(3, '0')
    let version = 1
    if (r.edited) version += 1
    if (r.deletedAt !== null) version += 1
    if (r.undone) version += 2
    return {
      id: `g-${seq}`,
      code: `G${seq}`,
      kind: r.kind,
      amount: r.amount,
      origAmount: r.edited ? (r.origAmount ?? r.amount) : r.amount,
      category: r.category,
      spender: r.spender,
      enteredBy: r.enteredBy,
      date: r.date,
      note: `n${seq} ${pick(WORDS)}`,
      createdAt: r.createdAt,
      deletedAt: r.deletedAt,
      version,
      occurrenceId: r.occurrenceId,
      edited: r.edited,
      undone: r.undone,
      tags: r.tags,
    }
  })

  const budgets: GBudget[] = [
    { id: 'bud-1', scope: 'tong', amount: 12_000_000, effectiveMonth: '2025-07', createdAt: vnMs('2025-06-26', 9, 0, 0) },
    { id: 'bud-2', scope: 'chi_di_cho', amount: 2_500_000, effectiveMonth: '2025-07', createdAt: vnMs('2025-06-26', 9, 1, 0) },
    { id: 'bud-3', scope: 'chi_xang_xe', amount: 600_000, effectiveMonth: '2025-07', createdAt: vnMs('2025-06-26', 9, 2, 0) },
    { id: 'bud-4', scope: 'chi_an_uong', amount: 1_500_000, effectiveMonth: '2025-08', createdAt: vnMs('2025-08-01', 9, 0, 0) },
    { id: 'bud-5', scope: 'chi_di_cho', amount: 3_000_000, effectiveMonth: '2025-10', createdAt: vnMs('2025-10-01', 9, 0, 0) },
    { id: 'bud-6', scope: 'chi_xang_xe', amount: null, effectiveMonth: '2025-12', createdAt: vnMs('2025-12-01', 9, 0, 0) },
  ]
  const opening = { amount: 10_000_000, asOf: FIRST_DAY, updatedAt: vnMs('2025-06-25', 11, 0, 0) }

  // ---- change_log consistent with the final rows (one row per change) ----
  const logs: GLog[] = []
  const log = (l: Omit<GLog, 'id'>): void => {
    logs.push({ ...l, id: '' })
  }
  log({ entity: 'opening_balance', entityId: 'current', code: null, action: 'tao', actor: CHONG, at: opening.updatedAt, before: null, after: { amount: opening.amount, as_of_date: opening.asOf, version: 1 } })
  for (const t of templates) {
    log({ entity: 'fixed_template', entityId: t.id, code: t.code, action: 'tao', actor: CHONG, at: t.createdAt, before: null, after: { name: t.name, category_id: t.category, due_day: t.dueDay, spender_id: t.spender, amount: t.amount, active: 1, first_month: t.firstMonth, version: 1 } })
  }
  for (const b of budgets) {
    const prev = budgets.filter((x) => x.scope === b.scope && x.createdAt < b.createdAt).at(-1)
    const name = b.scope === 'tong' ? 'Tổng' : (CATEGORY_NAME[b.scope] ?? b.scope)
    if (b.amount === null) {
      log({ entity: 'budget', entityId: b.scope, code: name, action: 'xoa', actor: CHONG, at: b.createdAt, before: { amount: prev?.amount ?? null }, after: null })
    } else {
      log({ entity: 'budget', entityId: b.scope, code: name, action: prev ? 'sua' : 'tao', actor: CHONG, at: b.createdAt, before: prev ? { amount: prev.amount } : null, after: { amount: b.amount } })
    }
  }
  for (const t of txns) {
    let version = 1
    log({ entity: 'transaction', entityId: t.id, code: t.code, action: t.occurrenceId ? 'xac_nhan' : 'tao', actor: t.enteredBy, at: t.createdAt, before: null, after: { kind: t.kind, amount: t.origAmount, category_id: t.category, spender_id: t.spender, txn_date: t.date, deleted_at: null, version } })
    if (t.edited) {
      log({ entity: 'transaction', entityId: t.id, code: t.code, action: 'sua', actor: t.enteredBy, at: t.createdAt + 3_600_000, before: { amount: t.origAmount, version }, after: { amount: t.amount, version: version + 1 } })
      version += 1
    }
    if (t.deletedAt !== null) {
      log({ entity: 'transaction', entityId: t.id, code: t.code, action: 'xoa', actor: t.enteredBy, at: t.deletedAt, before: { deleted_at: null, version }, after: { deleted_at: t.deletedAt, version: version + 1 } })
      version += 1
    }
    if (t.undone) {
      const delAt = t.createdAt + 3_600_000
      log({ entity: 'transaction', entityId: t.id, code: t.code, action: 'xoa', actor: t.enteredBy, at: delAt, before: { deleted_at: null, version }, after: { deleted_at: delAt, version: version + 1 } })
      log({ entity: 'transaction', entityId: t.id, code: t.code, action: 'hoan_tac', actor: t.enteredBy, at: delAt + 3_600_000, before: { deleted_at: delAt, version: version + 1 }, after: { deleted_at: null, version: version + 2 } })
    }
  }
  // stable order by instant (ties keep insertion order), ids sort the same way
  const order = logs.map((l, i) => ({ l, i })).sort((a, b) => a.l.at - b.l.at || a.i - b.i)
  order.forEach(({ l }, k) => {
    l.id = `cl-${String(k + 1).padStart(5, '0')}`
  })
  logs.length = 0
  for (const { l } of order) logs.push(l)

  return { opening, templates, occurrences, budgets, txns, logs }
}

// ---------- expected numbers: plain arithmetic, no production code ----------
export interface MonthExpected {
  income: number
  expense: number
  expenseFixed: number
  expenseFlexible: number
  savings: number
  expenseByCategory: Record<string, number>
  incomeByCategory: Record<string, number>
  expenseBySpender: { chong: number; vo: number }
  /** only days with spending */
  byDay: Record<string, number>
  asOfDate: string
  balance: number
  topExpenseAmounts: number[]
  budgets: { scope: string; amount: number; spent: number }[]
}

const isLive = (t: GTxn, exclude: readonly string[]): boolean =>
  t.deletedAt === null && !exclude.includes(t.code)

/** Effective limit of one scope in a month: newest row (by effective month, then creation) at or before it. */
export function budgetAmount(g: Golden, scope: string, month: string): number | null {
  const rows = g.budgets
    .filter((b) => b.scope === scope && b.effectiveMonth <= month)
    .sort((a, b) => (a.effectiveMonth === b.effectiveMonth ? a.createdAt - b.createdAt : a.effectiveMonth < b.effectiveMonth ? -1 : 1))
  return rows.at(-1)?.amount ?? null
}

export function balanceAt(g: Golden, date: string, exclude: readonly string[] = []): number {
  let sum = g.opening.amount
  for (const t of g.txns) {
    if (!isLive(t, exclude)) continue
    if (t.date < g.opening.asOf || t.date > date) continue
    sum += t.kind === 'thu' ? t.amount : -t.amount
  }
  return sum
}

export function computeMonth(g: Golden, month: string, exclude: readonly string[] = []): MonthExpected {
  const rows = g.txns.filter((t) => t.date.startsWith(month) && isLive(t, exclude))
  const out: MonthExpected = {
    income: 0, expense: 0, expenseFixed: 0, expenseFlexible: 0, savings: 0,
    expenseByCategory: {}, incomeByCategory: {}, expenseBySpender: { chong: 0, vo: 0 },
    byDay: {}, asOfDate: asOfOf(month), balance: 0, topExpenseAmounts: [], budgets: [],
  }
  for (const t of rows) {
    if (t.kind === 'thu') {
      out.income += t.amount
      out.incomeByCategory[t.category] = (out.incomeByCategory[t.category] ?? 0) + t.amount
      continue
    }
    out.expense += t.amount
    if (t.occurrenceId) out.expenseFixed += t.amount
    else out.expenseFlexible += t.amount
    out.expenseByCategory[t.category] = (out.expenseByCategory[t.category] ?? 0) + t.amount
    if (t.spender === CHONG) out.expenseBySpender.chong += t.amount
    else out.expenseBySpender.vo += t.amount
    out.byDay[t.date] = (out.byDay[t.date] ?? 0) + t.amount
  }
  out.savings = out.income - out.expense
  out.balance = balanceAt(g, out.asOfDate, exclude)
  out.topExpenseAmounts = rows
    .filter((t) => t.kind === 'chi')
    .map((t) => t.amount)
    .sort((a, b) => b - a)
    .slice(0, 10)
  const scopes = ['tong', ...CHI_CATEGORIES]
  for (const scope of scopes) {
    const amount = budgetAmount(g, scope, month)
    if (amount === null) continue
    const spent = rows
      .filter((t) => t.kind === 'chi' && !t.occurrenceId && (scope === 'tong' || t.category === scope))
      .reduce((s, t) => s + t.amount, 0)
    out.budgets.push({ scope, amount, spent })
  }
  return out
}

/** Sample transactions for the delete-and-undo round trip (AC-INV-04). */
export function pickSamples(g: Golden): { label: string; code: string }[] {
  const live = g.txns.filter((t) => t.deletedAt === null)
  const first = (label: string, f: (t: GTxn) => boolean): { label: string; code: string } => {
    const t = live.find(f)
    if (!t) throw new Error(`no golden sample for ${label}`)
    return { label, code: t.code }
  }
  const aug = live.filter((t) => t.kind === 'chi' && t.date.startsWith('2025-08'))
  const biggest = aug.reduce((a, b) => (b.amount > a.amount ? b : a))
  return [
    { label: 'top10-chi', code: biggest.code },
    first('hanmuc-di-cho', (t) => t.kind === 'chi' && !t.occurrenceId && t.category === 'chi_di_cho' && t.date.startsWith('2025-11') && t.amount >= 100_000),
    first('chi-co-dinh', (t) => t.tags.includes('fixed') && t.date.startsWith('2025-11') && t.category === 'chi_nha_cua'),
    first('thu-luong', (t) => t.kind === 'thu' && t.date.startsWith('2025-10') && t.category === 'thu_luong'),
    first('bien-ngay-nam-moi', (t) => t.tags.includes('boundary') && t.date === '2026-01-01' && t.kind === 'chi'),
    first('nhap-muon', (t) => t.tags.includes('late') && t.kind === 'chi'),
  ]
}

/** Dates (one per month start / mid / end) where the balance formula is checked (AC-INV-01). */
export function balanceDates(): string[] {
  const dates: string[] = []
  for (const m of MONTHS) {
    dates.push(`${m}-01`, `${m}-15`, asOfOf(m))
  }
  return [...new Set(dates)]
}

export function computeExpected(g: Golden): Record<string, unknown> {
  const months: Record<string, MonthExpected> = {}
  for (const m of YAML_MONTHS) months[m] = computeMonth(g, m)
  const balances: Record<string, number> = {}
  for (const d of balanceDates()) balances[d] = balanceAt(g, d)
  const has = (tag: string): number => g.txns.filter((t) => t.tags.includes(tag)).length
  return {
    seed: SEED,
    today: TODAY,
    opening: { amount: g.opening.amount, asOf: g.opening.asOf },
    counts: {
      transactions: g.txns.length,
      deleted: has('deleted'),
      undone: has('undone'),
      edited: has('edited'),
      late: has('late'),
      boundary: has('boundary'),
      fixed: has('fixed'),
      changeLog: g.logs.length,
    },
    samples: pickSamples(g),
    balanceAt: balances,
    months,
  }
}
