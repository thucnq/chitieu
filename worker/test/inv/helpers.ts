import { afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { parse } from 'yaml'
import expectedRaw from '../golden/expected.yaml?raw'
import { generate, lastDayOf, NOW_ISO, TODAY } from '../golden/generate'
import type { MonthExpected } from '../golden/generate'
import { month as reportMonth, txns as reportTxns } from '../baocao/helpers'
import type { MonthReport, TransactionRow } from '../baocao/helpers'
import { cronWith } from '../baocao/helpers'
import { seedTemplate } from '../codinh/helpers'
import {
  db,
  ensureMembers,
  GROUP,
  post,
  setNow,
  startTelegram,
  testEnv,
} from '../ghichi/helpers'
import type { TgCall } from '../ghichi/helpers'
import { ask, fold } from '../xemnhanh/helpers'

export { ask, fold }
export { NOW_ISO, TODAY }

// ---------- golden data ----------
export const golden = generate()
export interface ExpectedYaml {
  seed: number
  today: string
  opening: { amount: number; asOf: string }
  counts: Record<string, number>
  samples: { label: string; code: string }[]
  balanceAt: Record<string, number>
  months: Record<string, MonthExpected>
}
export const expected = parse(expectedRaw) as ExpectedYaml
export const REPORT_MONTHS = ['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01']

/** Removes every business row (categories, keywords and aliases from the migrations stay). */
export async function clearAll(): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM change_log'),
    db.prepare('DELETE FROM txn'),
    db.prepare('DELETE FROM draft'),
    db.prepare('DELETE FROM budget'),
    db.prepare('DELETE FROM alert_sent'),
    db.prepare('DELETE FROM fixed_occurrence'),
    db.prepare('DELETE FROM fixed_template'),
    db.prepare('DELETE FROM opening_balance'),
    db.prepare('DELETE FROM processed_update'),
    db.prepare('DELETE FROM cron_run'),
  ])
}

/** Loads the golden dataset into D1 in batches of 100 statements (one query each costs ~66 ms on WSL). */
export async function seedGoldenData(): Promise<void> {
  await clearAll()
  await ensureMembers()
  const g = golden
  const stmts: D1PreparedStatement[] = []
  stmts.push(
    db
      .prepare(
        "INSERT INTO opening_balance (id, amount, as_of_date, version, updated_by_id, updated_at) VALUES ('current', ?, ?, 1, '1001', ?)",
      )
      .bind(g.opening.amount, g.opening.asOf, g.opening.updatedAt),
  )
  for (const t of g.templates) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, active,
                                       first_month, version, deleted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 1, NULL, ?, ?)`,
        )
        .bind(t.id, t.code, t.name, t.category, t.dueDay, t.spender, t.amount, t.firstMonth, t.createdAt, t.createdAt),
    )
  }
  for (const o of g.occurrences) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO fixed_occurrence (id, template_id, month, due_date, status, amount, message_id, reminded_at,
                                         created_at, updated_at)
           VALUES (?, ?, ?, ?, 'da_tra', ?, NULL, NULL, ?, ?)`,
        )
        .bind(o.id, o.templateId, o.month, o.dueDate, o.amount, o.createdAt, o.updatedAt),
    )
  }
  for (const b of g.budgets) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO budget (id, scope, category_id, amount, effective_month, created_by_id, created_at) VALUES (?, ?, ?, ?, ?, '1001', ?)",
        )
        .bind(b.id, b.scope, b.scope === 'tong' ? null : b.scope, b.amount, b.effectiveMonth, b.createdAt),
    )
  }
  for (const t of g.txns) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, note,
                            note_fold, draft_id, fixed_occurrence_id, message_id, version, deleted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?)`,
        )
        .bind(
          t.id, t.code, t.kind, t.amount, t.category, t.spender, t.enteredBy, t.date, t.note, fold(t.note),
          t.occurrenceId, t.version, t.deletedAt, t.createdAt, t.deletedAt ?? t.createdAt,
        ),
    )
  }
  for (const l of g.logs) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          l.id, l.entity, l.entityId, l.code, l.action, l.actor, l.at,
          l.before === null ? null : JSON.stringify(l.before),
          l.after === null ? null : JSON.stringify(l.after),
        ),
    )
  }
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100))
}

/** Seeds the golden data once per file; each test gets a fake clock (Date only) and a stubbed Telegram. */
export function useGolden(now = NOW_ISO): void {
  beforeAll(async () => {
    await seedGoldenData()
  }, 120_000)
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    setNow(now)
    startTelegram()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
}

/** Clock for "today = this day": 12:00 VN of the last day of the month (the dataset's today for January). */
export function clockAtEndOf(month: string): string {
  return month === TODAY.slice(0, 7) ? NOW_ISO : `${lastDayOf(month)}T05:00:00Z`
}

// ---------- parsing the bot's Vietnamese output ----------
/** "1.250.000 ₫" or "-5.000 ₫" -> number */
export function moneyOf(s: string): number {
  const m = /(-?)\s*([\d.]+)\s*₫/.exec(s)
  if (!m) throw new Error(`no money in "${s}"`)
  const n = Number((m[2] ?? '').replace(/\./g, ''))
  return m[1] === '-' ? -n : n
}

export interface Thang {
  income: number
  expense: number
  fixed: number | null
  flexible: number | null
  byCategory: Record<string, number>
  byPerson: Record<string, number>
}
export function parseThang(text: string): Thang {
  const out: Thang = { income: 0, expense: 0, fixed: null, flexible: null, byCategory: {}, byPerson: {} }
  let section: 'cat' | 'person' | null = null
  for (const line of text.split('\n')) {
    if (line.startsWith('Thu: ')) out.income = moneyOf(line.slice(5))
    else if (line.startsWith('Chi: ')) {
      out.expense = moneyOf(line.slice(5))
      const f = /Cố định: (-?[\d.]+ ₫)/.exec(line)
      const x = /Linh hoạt: (-?[\d.]+ ₫)/.exec(line)
      if (f?.[1]) out.fixed = moneyOf(f[1])
      if (x?.[1]) out.flexible = moneyOf(x[1])
    } else if (line.startsWith('Theo danh mục')) section = 'cat'
    else if (line.startsWith('Theo người')) section = 'person'
    else if (line.startsWith('- ') && section) {
      const m = /^- (.+): (-?[\d.]+ ₫)$/.exec(line)
      if (!m) throw new Error(`bad line "${line}"`)
      const target = section === 'cat' ? out.byCategory : out.byPerson
      target[m[1] ?? ''] = moneyOf(m[2] ?? '')
    }
  }
  return out
}

const thangCache = new Map<string, Thang>()
/** /thang MM/YYYY parsed; explicit months do not depend on the clock, so the answer is cached per file. */
export async function thangOf(month: string): Promise<Thang> {
  const cached = thangCache.get(month)
  if (cached) return cached
  const [y, m] = month.split('-')
  const r = await ask(`/thang ${m}/${y}`)
  const t = parseThang(r.text)
  thangCache.set(month, t)
  return t
}

/** "/hanmuc" lines -> name -> percent (integer shown by the bot) */
export function parseHanmucPercents(text: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const line of text.split('\n')) {
    const m = /^(.+?) [▓░]+ (\d+)% · /.exec(line)
    if (m) out[m[1] ?? ''] = Number(m[2])
  }
  return out
}

// ---------- report API helpers ----------
export async function reportOf(m: string): Promise<MonthReport> {
  return reportMonth(m)
}
export async function allRows(
  m: string,
  params: Record<string, string | number> = {},
): Promise<{ items: TransactionRow[]; totalIncome: number; totalExpense: number; total: number }> {
  const items: TransactionRow[] = []
  let page = 1
  for (;;) {
    const r = await reportTxns(m, { ...params, size: 100, page })
    items.push(...r.items)
    if (items.length >= r.total || r.items.length === 0) {
      return { items, totalIncome: r.totalIncome, totalExpense: r.totalExpense, total: r.total }
    }
    page++
  }
}
export function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0)
}

// ---------- scripted webhook sequences (AC-INV-05, 06, 13) ----------
export type Actor = 'chong' | 'vo' | 'la' | 'chatla'
export type PressAct = 'save' | 'cancel' | 'who' | 'cat' | 'date' | 'who:vo' | 'cat:chi_y_te' | 'date:1'
export type Op =
  | { t: 'text'; text: string; by: Actor }
  | { t: 'press'; card: number; act: PressAct; by: Actor }
  | { t: 'paid'; by: Actor }
  | { t: 'cron' }
  | { t: 'advance'; min: number }

const FROM: Record<Actor, number> = { chong: 1001, vo: 1002, la: 9999, chatla: 1001 }
const FOREIGN_CHAT = -999000
const isMember = (by: Actor): boolean => by === 'chong' || by === 'vo'
/** 07:00 VN of 05/01/2026: the fixed-cost job hour, so a `cron` op can create the occurrence and reminder. */
export const SCRIPT_START = '2026-01-05T00:00:00Z'
const CARD_TTL_MS = 10 * 60 * 1000

function stubTelegram(): TgCall[] {
  const calls: TgCall[] = []
  let nextBot = 5000
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = url.split('/').pop() ?? ''
    const call: TgCall = { method, params: JSON.parse(String(init?.body ?? '{}')) }
    calls.push(call)
    if (method === 'sendMessage') {
      call.resultId = nextBot++
      return Promise.resolve(Response.json({ ok: true, result: { message_id: call.resultId } }))
    }
    return Promise.resolve(Response.json({ ok: true, result: true }))
  })
  return calls
}

function buttonsOfCall(c: TgCall): { text: string; callback_data: string }[] {
  return (c.params.reply_markup?.inline_keyboard ?? []).flat()
}

export interface RunOpts {
  /** extra deliveries of the same update, per op index (0 = delivered once) */
  dup?: number[]
  /** ops for which this returns true are not sent at all (the other ops keep their indexes) */
  skip?: (op: Op) => boolean
}
export interface RunOut {
  calls: TgCall[]
  /** normalised D1 state except processed_update */
  state: string
  /** normalised Telegram calls */
  sent: string
  txns: number
  /** number of successful first saves (card save in time, or the first paid press) predicted by the model */
  modelSaves: number
}

const DUMP_SQL: [string, string][] = [
  ['draft', 'SELECT * FROM draft ORDER BY rowid'],
  ['txn', 'SELECT * FROM txn ORDER BY rowid'],
  ['change_log', 'SELECT * FROM change_log ORDER BY rowid'],
  ['budget', 'SELECT * FROM budget ORDER BY rowid'],
  ['fixed_template', 'SELECT * FROM fixed_template ORDER BY rowid'],
  ['fixed_occurrence', 'SELECT * FROM fixed_occurrence ORDER BY rowid'],
  ['opening_balance', 'SELECT * FROM opening_balance ORDER BY rowid'],
  ['alert_sent', 'SELECT * FROM alert_sent ORDER BY rowid'],
  ['cron_run', 'SELECT * FROM cron_run ORDER BY rowid'],
]

/** D1 state minus processed_update with the random ids (draft, txn, short code, log, occurrence) numbered by creation order. */
async function dumpState(): Promise<{ json: string; tokens: [string, string][] }> {
  const dump: Record<string, Record<string, unknown>[]> = {}
  for (const [name, sql] of DUMP_SQL) {
    dump[name] = (await db.prepare(sql).all<Record<string, unknown>>()).results
  }
  const tokens: [string, string][] = []
  const add = (table: string, col: string, tag: string): void => {
    ;(dump[table] ?? []).forEach((r, i) => {
      const v = r[col]
      if (typeof v === 'string' && v !== '') tokens.push([v, `<${tag}-${i + 1}>`])
    })
  }
  add('draft', 'id', 'draft')
  add('txn', 'id', 'txn')
  add('txn', 'short_code', 'code')
  add('change_log', 'id', 'log')
  add('budget', 'id', 'budget')
  add('fixed_occurrence', 'id', 'occ')
  return { json: JSON.stringify(dump), tokens }
}

function applyTokens(s: string, tokens: [string, string][]): string {
  let out = s
  for (const [v, t] of [...tokens].sort((a, b) => b[0].length - a[0].length)) out = out.split(v).join(t)
  return out
}

/**
 * Plays a script of updates through the real webhook on a clean D1 with one fixed-cost template, a fixed
 * clock and a deterministic Telegram stub (bot message ids restart at 5000), and returns the outcome.
 * Updates get update_id 800000 + index, so the same script replays with the same ids.
 */
export async function runScript(ops: Op[], o: RunOpts = {}): Promise<RunOut> {
  vi.restoreAllMocks()
  const calls = stubTelegram()
  await clearAll()
  await ensureMembers()
  await seedTemplate({ id: 'tpl-nha', code: 'TN5A', name: 'Tiền nhà', day: 5, amount: 5_000_000, firstMonth: '2026-01' })
  setNow(SCRIPT_START)

  const cards = (): TgCall[] =>
    calls.filter((c) => c.method === 'sendMessage' && buttonsOfCall(c).some((b) => b.callback_data.startsWith('d:')))
  const reminders = (): TgCall[] =>
    calls.filter((c) => c.method === 'sendMessage' && buttonsOfCall(c).some((b) => b.callback_data.startsWith('f:')))
  const info: { createdAt: number; done: boolean }[] = []
  let paid = false
  let modelSaves = 0

  for (const [i, op] of ops.entries()) {
    if (o.skip?.(op)) continue
    const times = 1 + (o.dup?.[i] ?? 0)
    const updateId = 800_000 + i
    if (op.t === 'advance') {
      setNow(new Date(Date.now() + op.min * 60_000).toISOString())
      continue
    }
    if (op.t === 'cron') {
      await cronWith(testEnv, new Date(Date.now()).toISOString())
    } else if (op.t === 'text') {
      const update = {
        update_id: updateId,
        message: {
          message_id: 2000 + i,
          date: Math.floor(Date.now() / 1000),
          chat: { id: op.by === 'chatla' ? FOREIGN_CHAT : GROUP, type: 'supergroup' },
          from: { id: FROM[op.by], is_bot: false, first_name: 'A' },
          text: op.text,
        },
      }
      for (let k = 0; k < times; k++) await post(update)
    } else {
      let data: string | undefined
      let messageId = 0
      if (op.t === 'press') {
        const card = cards()[op.card]
        const first = card ? buttonsOfCall(card)[0]?.callback_data : undefined
        const draftId = first?.split(':')[1]
        if (card && draftId) {
          data = `d:${draftId}:${op.act}`
          messageId = card.resultId ?? 0
        }
      } else {
        const rem = reminders()[0]
        const btn = rem ? buttonsOfCall(rem)[0] : undefined
        if (rem && btn) {
          data = btn.callback_data
          messageId = rem.resultId ?? 0
        }
      }
      if (data === undefined) continue // nothing to press yet: identical in every run of the script
      const update = {
        update_id: updateId,
        callback_query: {
          id: `cb-${i}`,
          from: { id: FROM[op.by], is_bot: false, first_name: 'A' },
          message: { message_id: messageId, chat: { id: op.by === 'chatla' ? FOREIGN_CHAT : GROUP } },
          data,
        },
      }
      // model of the expected effect, written from the rules in the acceptance criteria
      if (isMember(op.by)) {
        if (op.t === 'press') {
          const card = info[op.card]
          const alive = card !== undefined && !card.done && Date.now() <= card.createdAt + CARD_TTL_MS
          if (card && op.act === 'save' && alive) {
            modelSaves++
            card.done = true
          } else if (card && op.act === 'cancel' && alive) {
            card.done = true
          } else if (card && !alive) {
            card.done = true
          }
        } else if (!paid) {
          paid = true
          modelSaves++
        }
      }
      for (let k = 0; k < times; k++) await post(update)
    }
    while (info.length < cards().length) info.push({ createdAt: Date.now(), done: false })
  }

  const { json, tokens } = await dumpState()
  const txns = (await db.prepare('SELECT COUNT(*) AS n FROM txn').first<{ n: number }>())?.n ?? 0
  return {
    calls,
    state: applyTokens(json, tokens),
    sent: applyTokens(JSON.stringify(calls), tokens),
    txns,
    modelSaves,
  }
}
