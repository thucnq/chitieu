import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { beforeEach, expect, vi } from 'vitest'
import worker from '../../src/index'
import {
  CHONG,
  db,
  DEFAULT_NOW,
  ensureMembers,
  GROUP,
  setNow,
  testEnv,
  tg,
  useHarness,
} from '../ghichi/helpers'
import type { TgCall } from '../ghichi/helpers'
import { seed } from '../xemnhanh/helpers'
import type { Seed } from '../xemnhanh/helpers'

export * from '../ghichi/helpers'
export { fold, money, seed, seedFixedExtra } from '../xemnhanh/helpers'
export type { Seed } from '../xemnhanh/helpers'
export { seedBudget } from '../hanmuc/helpers'
export { seedOpening } from '../thunhap/helpers'

export const KEY = 'test-report-key'

export const reportEnv = {
  ...testEnv,
  REPORT_HMAC_KEY: KEY,
  PUBLIC_URL: 'https://chitieu.test',
}
export const accessEnv = {
  ...reportEnv,
  ACCESS_REQUIRED: 'true',
  ACCESS_AUD: 'test-aud',
  ACCESS_TEAM_DOMAIN: 'team.test',
  REPORT_EMAILS: 'a@x.test,b@x.test',
}

/** Harness plus clean opening_balance / cron_run / alert_sent (the shared reset does not clear them). */
export function useReportHarness(now = DEFAULT_NOW): void {
  useHarness(now)
  beforeEach(async () => {
    await ensureMembers()
    await db.batch([
      db.prepare('DELETE FROM opening_balance'),
      db.prepare('DELETE FROM cron_run'),
      db.prepare('DELETE FROM alert_sent'),
    ])
  })
}

// ---------- contract types (docs/api/openapi.yaml) ----------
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
export interface TransactionRow {
  id: string
  shortCode: string
  kind: 'chi' | 'thu'
  amount: number
  categoryId: string
  categoryName: string
  spender: 'chong' | 'vo'
  spenderName: string
  enteredBy: 'chong' | 'vo'
  date: string
  note: string | null
  fixed: boolean
  createdAt: number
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
  expenseBySpender: { role: 'chong' | 'vo'; name: string; amount: number }[]
  byDay: { date: string; expense: number; cumulative: number; budgetCumulative: number | null }[]
  trend: { month: string; income: number; expense: number }[]
  topExpenses: TransactionRow[]
}
export interface TransactionPage {
  items: TransactionRow[]
  page: number
  size: number
  total: number
  totalIncome: number
  totalExpense: number
}
export interface ChangeRow {
  id: string
  at: number
  atLocal: string
  actor: 'chong' | 'vo'
  actorName: string
  entity: string
  entityId: string
  entityCode: string | null
  action: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}
export interface ChangePage {
  items: ChangeRow[]
  page: number
  size: number
  total: number
}
export interface ReportMeta {
  categories: { id: string; kind: string; name: string; active: boolean; sortOrder: number }[]
  members: { role: string; name: string }[]
}

// ---------- tokens (computed independently of production code) ----------
export function b64url(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function hmac(exp: number | string, key = KEY): Promise<string> {
  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(String(exp)))
  return b64url(sig)
}

export const nowSec = (): number => Math.floor(Date.now() / 1000)
export async function tokenFor(exp: number, key = KEY): Promise<string> {
  return `${exp}.${await hmac(exp, key)}`
}
export async function validToken(): Promise<string> {
  return tokenFor(nowSec() + 7 * 86400)
}

// ---------- HTTP ----------
type FetchFn = (req: Request, e: unknown, c: ExecutionContext) => Promise<Response>

export async function call(env: unknown, req: Request): Promise<Response> {
  const ctx = createExecutionContext()
  const res = await (worker.fetch as unknown as FetchFn)(req, env, ctx)
  await waitOnExecutionContext(ctx)
  return res
}

export interface ApiOpts {
  /** undefined = a valid token, null = no Authorization header, string = that token */
  token?: string | null
  headers?: Record<string, string>
  env?: unknown
}

export async function api<T = unknown>(
  path: string,
  opts: ApiOpts = {},
): Promise<{ res: Response; body: T }> {
  const headers = new Headers(opts.headers)
  const token = opts.token === undefined ? await validToken() : opts.token
  if (token !== null) headers.set('Authorization', `Bearer ${token}`)
  const res = await call(opts.env ?? reportEnv, new Request(`https://chitieu.test/api/report${path}`, { headers }))
  const text = await res.text()
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  return { res, body: body as T }
}

export async function month(m: string, opts: ApiOpts = {}): Promise<MonthReport> {
  const { res, body } = await api<MonthReport>(`/months/${m}`, opts)
  if (res.status !== 200) throw new Error(`GET /months/${m} gave ${res.status}: ${JSON.stringify(body)}`)
  return body
}

export function qs(params: Record<string, string | number>): string {
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) u.set(k, String(v))
  const s = u.toString()
  return s === '' ? '' : `?${s}`
}

export async function txns(
  m: string,
  params: Record<string, string | number> = {},
  opts: ApiOpts = {},
): Promise<TransactionPage> {
  const { res, body } = await api<TransactionPage>(`/months/${m}/transactions${qs(params)}`, opts)
  if (res.status !== 200) throw new Error(`GET transactions gave ${res.status}: ${JSON.stringify(body)}`)
  return body
}

/** Every /api/report/* response (200 and errors) must carry both headers (AC-BAOCAO-05). */
export function expectHardened(res: Response): void {
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
  expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
  expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
}

export function expectProblem(res: Response, body: unknown, status: number): void {
  expect(res.status).toBe(status)
  expect(res.headers.get('Content-Type') ?? '').toContain('application/problem+json')
  expect((body as { status?: number }).status).toBe(status)
  expectHardened(res)
}

/** Telegram webhook with an arbitrary env (the shared `post` is bound to testEnv). */
let nextUpdate = 700000
let nextMsg = 9000
export async function sendWith(
  env: unknown,
  text: string,
  from: number = CHONG,
  extraHeaders: Record<string, string> = {},
): Promise<{ res: Response; calls: TgCall[] }> {
  const start = tg.calls.length
  const update = {
    update_id: nextUpdate++,
    message: {
      message_id: nextMsg++,
      date: Math.floor(Date.now() / 1000),
      chat: { id: GROUP, type: 'supergroup' },
      from: { id: from, is_bot: false, first_name: 'A' },
      text,
    },
  }
  const res = await call(
    env,
    new Request('https://chitieu.test/api/telegram', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Telegram-Bot-Api-Secret-Token': 'test-secret',
        ...extraHeaders,
      },
      body: JSON.stringify(update),
    }),
  )
  return { res, calls: tg.calls.slice(start) }
}

export function sentTexts(calls: TgCall[]): string[] {
  return calls.filter((c) => c.method === 'sendMessage').map((c) => c.params.text ?? '')
}

type Scheduled = (c: ScheduledController, e: unknown, x: ExecutionContext) => Promise<void>

/** Runs the cron handler with an arbitrary env at the given instant (the fake clock moves too). */
export async function cronWith(env: unknown, iso: string, cron = '0 * * * *'): Promise<TgCall[]> {
  setNow(iso)
  const start = tg.calls.length
  const ctx = createExecutionContext()
  const run = (worker as unknown as { scheduled: Scheduled }).scheduled
  await run({ cron, scheduledTime: Date.parse(iso) } as ScheduledController, env, ctx)
  await waitOnExecutionContext(ctx)
  return tg.calls.slice(start)
}

// ---------- seeding ----------
let codeN = 0
export function nextCode(): string {
  codeN++
  return `x${codeN.toString(36).padStart(3, '0')}`
}

export type Put = Omit<Seed, 'code'> & { code?: string }
/** Seed transactions with auto-generated unique short codes. Returns the codes in order. */
export async function put(...list: Put[]): Promise<string[]> {
  const full = list.map((p) => ({ ...p, code: p.code ?? nextCode() }))
  await seed(...full)
  return full.map((f) => f.code)
}

export interface LogSeed {
  id: string
  entity?: 'transaction' | 'budget' | 'fixed_template' | 'opening_balance'
  entityId: string
  code: string | null
  action?: 'tao' | 'sua' | 'xoa' | 'hoan_tac' | 'xac_nhan'
  actor?: '1001' | '1002'
  at: number
  before?: object | null
  after?: object | null
}

/** Inserts many change_log rows (and the members) in one db.batch. */
export async function seedLogs(list: LogSeed[]): Promise<void> {
  const stmts = [
    db.prepare(
      "INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1001', 'chong', 'Chồng', 0)",
    ),
    db.prepare(
      "INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1002', 'vo', 'Vợ', 0)",
    ),
    ...list.map((l) =>
      db
        .prepare(
          `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          l.id,
          l.entity ?? 'transaction',
          l.entityId,
          l.code,
          l.action ?? 'tao',
          l.actor ?? '1001',
          l.at,
          l.before == null ? null : JSON.stringify(l.before),
          l.after == null ? null : JSON.stringify(l.after),
        ),
    ),
  ]
  await db.batch(stmts)
}

export async function seedLog(l: LogSeed): Promise<void> {
  await seedLogs([l])
}

/** Epoch seconds -> "dd/mm HH:mm" in Vietnam time (UTC+7). */
export function vnShort(sec: number): string {
  const d = new Date(sec * 1000 + 7 * 3600_000)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

// ---------- Cloudflare Access (JWKS faked at the fetch layer) ----------
export interface AccessKey {
  privateKey: CryptoKey
  jwk: Record<string, unknown>
}

export async function makeAccessKey(kid = 'k1'): Promise<AccessKey> {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as unknown as Record<string, unknown>
  return { privateKey: pair.privateKey, jwk: { ...jwk, kid, alg: 'RS256', use: 'sig' } }
}

export async function signJwt(
  key: CryptoKey,
  claims: Record<string, unknown>,
  kid = 'k1',
): Promise<string> {
  const enc = (o: unknown): string => b64url(new TextEncoder().encode(JSON.stringify(o)))
  const head = enc({ alg: 'RS256', typ: 'JWT', kid })
  const body = enc(claims)
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(`${head}.${body}`),
  )
  return `${head}.${body}.${b64url(sig)}`
}

export function validClaims(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    aud: ['test-aud'],
    iss: 'https://team.test',
    sub: 'user-1',
    email: 'a@x.test',
    iat: nowSec(),
    exp: nowSec() + 3600,
    ...over,
  }
}

/**
 * Wraps the Telegram stub installed by useHarness: the Access certs URL answers with the given JWKS,
 * everything else keeps the Telegram behaviour. Call inside a beforeEach that runs after useHarness.
 */
export function stubJwks(keys: Record<string, unknown>[]): void {
  const spy = vi.mocked(globalThis.fetch)
  const telegram = spy.getMockImplementation()
  spy.mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('https://team.test/cdn-cgi/access/certs')) {
      return Promise.resolve(Response.json({ keys }))
    }
    if (!telegram) return Promise.reject(new Error('no telegram stub'))
    return telegram(input, init)
  })
}
