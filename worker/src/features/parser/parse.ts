// Tier-1 rule-based parser for Vietnamese expense/income messages (docs/acceptance/parser.md).
// Pure: no clock, no network, no randomness. `ctx.now` and the dictionaries are passed in.

export type Kind = 'chi' | 'thu'

export interface ParseContext {
  /** Epoch ms UTC. The parser never reads the clock. */
  now: number
  /** Member id of the sender: default spender. */
  senderId: string
  /** Aliases as normally typed, with diacritics, lowercase (e.g. 'chồng', 'ck'). */
  aliases: ReadonlyArray<{ alias: string; spenderId: string }>
  /** Category keywords, lowercase, without diacritics. */
  keywords: ReadonlyArray<{ keyword: string; categoryId: string; kind: Kind }>
  fallbackCategoryId: { chi: string; thu: string }
}

export interface Confidence {
  amount: number
  kind: number
  spender: number
  date: number
  category: number
}

export interface ParsedItem {
  amount: number | null
  kind: Kind
  spenderId: string
  /** YYYY-MM-DD in Vietnam time. */
  date: string
  categoryId: string
  note: string
  confidence: Confidence
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const CONF = {
  amountSure: 0.95,
  amountBare: 0.5,
  kindMatched: 0.9,
  kindDefault: 0.8,
  spenderAlias: 0.95,
  spenderDefault: 0.5,
  dateExplicit: 0.95,
  dateDefault: 0.8,
  categoryMatched: 0.9,
  categoryFallback: 0.3,
} as const

/** Lowercase, strip Vietnamese diacritics, đ → d. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
}

interface Token {
  raw: string
  /** Lowercase core without surrounding punctuation, diacritics kept. */
  lower: string
  /** Folded core. */
  folded: string
  used: boolean
}

function tokenize(segment: string): Token[] {
  return segment
    .split(/\s+/)
    .filter((raw) => raw.length > 0)
    .map((raw) => {
      const lower = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase()
      return { raw, lower, folded: fold(lower), used: false }
    })
}

/** Diacritic-aware word match: exact with diacritics, or the token has none and equals the folded word. */
function wordMatches(token: Token, word: string): boolean {
  const w = word.toLowerCase()
  if (token.lower === w) return true
  const tokenHasDiacritics = token.folded !== token.lower
  return !tokenHasDiacritics && token.lower === fold(w)
}

function splitItems(text: string): string[] {
  return text
    .split(/\n|;|\s\/\s|\s+(?:và|va)\s+|,(?!\d)|(?<!\d),/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

// ---------- dates ----------

interface VnDay {
  /** UTC midnight of the VN calendar day, as epoch ms. */
  dayMs: number
}

function vnToday(now: number): VnDay {
  const d = new Date(now + VN_OFFSET_MS)
  return { dayMs: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) }
}

function isoDate(dayMs: number): string {
  return new Date(dayMs).toISOString().slice(0, 10)
}

const RELATIVE_DAYS: ReadonlyArray<[string, string, number]> = [
  ['hom', 'nay', 0],
  ['sang', 'nay', 0],
  ['trua', 'nay', 0],
  ['chieu', 'nay', 0],
  ['toi', 'nay', 0],
  ['hom', 'qua', -1],
  ['sang', 'qua', -1],
  ['trua', 'qua', -1],
  ['chieu', 'qua', -1],
  ['toi', 'qua', -1],
  ['dem', 'qua', -1],
  ['hom', 'kia', -2],
]

function validDay(year: number, month: number, day: number): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const ms = Date.UTC(year, month - 1, day)
  const d = new Date(ms)
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? ms : null
}

/** Finds the first date phrase, marks its tokens used, returns the VN day in ms. */
function extractDate(tokens: Token[], today: VnDay): number | null {
  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i]
    const b = tokens[i + 1]
    if (!a || a.used) continue

    if (b) {
      for (const [w1, w2, offset] of RELATIVE_DAYS) {
        if (a.folded === w1 && b.folded === w2) {
          a.used = true
          b.used = true
          return today.dayMs + offset * DAY_MS
        }
      }
    }

    // "thứ N tuần trước" / "chủ nhật tuần trước" (weeks start on Monday)
    const weekday = weekdayAt(tokens, i)
    if (weekday) {
      const dow = new Date(today.dayMs).getUTCDay()
      const thisMonday = today.dayMs - ((dow + 6) % 7) * DAY_MS
      for (let k = 0; k < weekday.length; k++) {
        const t = tokens[i + k]
        if (t) t.used = true
      }
      return thisMonday - 7 * DAY_MS + weekday.mondayOffset * DAY_MS
    }

    const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(a.lower)
    if (m) {
      const day = Number(m[1])
      const month = Number(m[2])
      const todayYear = new Date(today.dayMs).getUTCFullYear()
      let ms = validDay(m[3] ? Number(m[3]) : todayYear, month, day)
      if (ms !== null && !m[3] && ms > today.dayMs) ms = validDay(todayYear - 1, month, day)
      if (ms !== null) {
        a.used = true
        return ms
      }
    }
  }
  return null
}

function weekdayAt(tokens: Token[], i: number): { length: number; mondayOffset: number } | null {
  const f = (k: number) => tokens[i + k]?.folded ?? ''
  if (f(0) === 'thu' && /^[2-7]$/.test(f(1)) && f(2) === 'tuan' && f(3) === 'truoc') {
    return { length: 4, mondayOffset: Number(f(1)) - 2 }
  }
  if (f(0) === 'chu' && f(1) === 'nhat' && f(2) === 'tuan' && f(3) === 'truoc') {
    return { length: 4, mondayOffset: 6 }
  }
  if (f(0) === 'cn' && f(1) === 'tuan' && f(2) === 'truoc') {
    return { length: 3, mondayOffset: 6 }
  }
  return null
}

// ---------- amount ----------

const UNITS: Readonly<Record<string, number>> = {
  k: 1_000,
  nghin: 1_000,
  ngan: 1_000,
  canh: 1_000,
  tr: 1_000_000,
  trieu: 1_000_000,
  cu: 1_000_000,
  lit: 1_000_000,
  d: 1,
  dong: 1,
  vnd: 1,
}

const AMOUNT_TOKEN = /^(\d+(?:[.,]\d+)*)([a-z]+)?(\d+)?$/

function numberValue(digits: string, hasUnit: boolean): number {
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(digits) && !(hasUnit && /^\d+[.,]\d{1,2}$/.test(digits))) {
    return Number(digits.replace(/[.,]/g, ''))
  }
  if (/^\d+[.,]\d+$/.test(digits)) return Number(digits.replace(',', '.'))
  return Number(digits.replace(/[.,]/g, ''))
}

interface AmountResult {
  amount: number | null
  confidence: number
}

/** Finds the first amount expression, marks its tokens used. */
function extractAmount(tokens: Token[]): AmountResult {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t || t.used) continue
    const m = AMOUNT_TOKEN.exec(t.folded)
    if (!m || !m[1]) continue
    const digits = m[1]
    let unitWord = m[2]
    const tail = m[3]
    if (unitWord !== undefined && UNITS[unitWord] === undefined) continue
    if (tail !== undefined && unitWord === undefined) continue

    t.used = true
    let consumedNext = 0
    if (unitWord === undefined) {
      const next = tokens[i + 1]
      if (next && !next.used && UNITS[next.folded] !== undefined) {
        unitWord = next.folded
        next.used = true
        consumedNext = 1
      }
    }
    const half = tokens[i + 1 + consumedNext]
    let addHalf = false
    if (unitWord !== undefined && half && !half.used && half.folded === 'ruoi') {
      half.used = true
      addHalf = true
    }

    const multiplier = unitWord === undefined ? undefined : UNITS[unitWord]
    let value = numberValue(digits, multiplier !== undefined)
    if (tail !== undefined) value += Number(`0.${tail}`)
    if (addHalf) value += 0.5

    if (multiplier !== undefined) {
      const amount = Math.round(value * multiplier)
      return amount > 0 ? { amount, confidence: CONF.amountSure } : { amount: null, confidence: 0 }
    }
    if (value <= 0) return { amount: null, confidence: 0 }
    if (value < 1000) return { amount: Math.round(value * 1000), confidence: CONF.amountBare }
    return { amount: Math.round(value), confidence: CONF.amountSure }
  }
  return { amount: null, confidence: 0 }
}

// ---------- spender, kind, category ----------

function extractSpender(tokens: Token[], ctx: ParseContext): string | null {
  for (const t of tokens) {
    if (t.used || t.lower.length === 0) continue
    const hit = ctx.aliases.find((a) => wordMatches(t, a.alias))
    if (hit) {
      t.used = true
      return hit.spenderId
    }
  }
  return null
}

const THU_WORDS = ['lương', 'thưởng', 'nhận', 'thu'] as const

function detectKind(tokens: Token[]): Kind | null {
  const live = tokens.filter((t) => !t.used)
  for (let i = 0; i < live.length; i++) {
    const t = live[i]
    if (!t) continue
    const next = live[i + 1]
    if (wordMatches(t, 'được') && next && wordMatches(next, 'trả')) return 'thu'
    if (wordMatches(t, 'trả')) return 'chi'
    if (THU_WORDS.some((w) => wordMatches(t, w))) return 'thu'
  }
  return null
}

function detectCategory(tokens: Token[], kind: Kind, ctx: ParseContext): string | null {
  const text = ` ${tokens
    .filter((t) => !t.used && t.folded.length > 0)
    .map((t) => t.folded)
    .join(' ')} `
  let best: { categoryId: string; length: number; index: number } | null = null
  for (const k of ctx.keywords) {
    if (k.kind !== kind) continue
    const index = text.indexOf(` ${k.keyword} `)
    if (index < 0) continue
    if (!best || k.keyword.length > best.length || (k.keyword.length === best.length && index < best.index)) {
      best = { categoryId: k.categoryId, length: k.keyword.length, index }
    }
  }
  return best?.categoryId ?? null
}

function buildNote(tokens: Token[]): string {
  return tokens
    .filter((t) => !t.used)
    .map((t) => t.raw)
    .join(' ')
    .replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '')
}

// ---------- entry point ----------

function parseItem(segment: string, ctx: ParseContext, today: VnDay): ParsedItem {
  const tokens = tokenize(segment)
  const dateMs = extractDate(tokens, today)
  const amount = extractAmount(tokens)
  const aliasSpender = extractSpender(tokens, ctx)
  const kind = detectKind(tokens)
  const resolvedKind: Kind = kind ?? 'chi'
  const categoryId = detectCategory(tokens, resolvedKind, ctx)

  return {
    amount: amount.amount,
    kind: resolvedKind,
    spenderId: aliasSpender ?? ctx.senderId,
    date: isoDate(dateMs ?? today.dayMs),
    categoryId: categoryId ?? ctx.fallbackCategoryId[resolvedKind],
    note: buildNote(tokens),
    confidence: {
      amount: amount.confidence,
      kind: kind === 'thu' ? CONF.kindMatched : CONF.kindDefault,
      spender: aliasSpender ? CONF.spenderAlias : CONF.spenderDefault,
      date: dateMs === null ? CONF.dateDefault : CONF.dateExplicit,
      category: categoryId ? CONF.categoryMatched : CONF.categoryFallback,
    },
  }
}

/** Splits a message into items and parses each. Never throws; [] only for blank text. */
export function parse(text: string, ctx: ParseContext): ParsedItem[] {
  const today = vnToday(ctx.now)
  return splitItems(text).map((segment) => parseItem(segment, ctx, today))
}
