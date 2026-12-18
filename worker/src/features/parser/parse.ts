// Tier-1 rule-based parser for Vietnamese expense/income messages (docs/acceptance/parser.md).
// Pure: no clock, no network, no randomness. `ctx.now` and the dictionaries are passed in.

export type Kind = 'chi' | 'thu'

export interface ParseContext {
  /** Epoch ms UTC. The parser never reads the clock. */
  now: number
  /** Member id of the sender: default spender. */
  senderId: string
  /**
   * Aliases, lowercase. A token matches an alias written with diacritics exactly, or an alias's folded form
   * when the token itself has no diacritics ("bò" never matches "bố"). The seed (member_alias) holds only
   * folded forms, so the caller must also pass the diacritic spellings (chồng, bố, vợ, mẹ) - see GHICHI.
   */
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
  /** An amount with a unit (or >= 1000) was found but is out of range (0, above 1.000.000.000 ₫): amount is null. */
  amountInvalid: boolean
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
  dateGuess: 0.3,
  amountAmbiguous: 0.6,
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

const HAS_DIGIT = /\d/

/** Splits on new line, ";", " / ", commas outside numbers; "và" only when both sides hold a number. */
function splitItems(text: string): string[] {
  const parts = text
    .split(/\n|;|\s\/\s|,(?!\d)|(?<!\d),/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  const items: string[] = []
  for (const part of parts) {
    const pieces = part.split(/(\s+(?:và|va)\s+)/i)
    let current = pieces[0] ?? ''
    for (let i = 1; i + 1 < pieces.length; i += 2) {
      const joiner = pieces[i] ?? ''
      const next = pieces[i + 1] ?? ''
      if (HAS_DIGIT.test(current) && HAS_DIGIT.test(next)) {
        items.push(current)
        current = next
      } else {
        current += joiner + next
      }
    }
    items.push(current)
  }
  return items.map((s) => s.trim()).filter((s) => s.length > 0)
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

    const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(a.lower)
    if (m) {
      const day = Number(m[1])
      const month = Number(m[2])
      const todayYear = new Date(today.dayMs).getUTCFullYear()
      const year = m[3] === undefined ? todayYear : m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
      let ms = validDay(year, month, day)
      if (ms !== null && m[3] === undefined && ms > today.dayMs) ms = validDay(todayYear - 1, month, day)
      if (ms !== null) {
        a.used = true
        const before = tokens[i - 1]
        if (before && !before.used && before.folded === 'ngay') before.used = true
        return ms
      }
    }
  }
  return null
}

/** A date-like phrase the parser does not resolve ("tuần trước", "thứ 2", ...): the default date is then a guess. */
function hasUnresolvedDatePhrase(tokens: Token[]): boolean {
  const live = tokens.filter((t) => !t.used)
  for (let i = 0; i < live.length; i++) {
    const f = (k: number) => live[i + k]?.folded ?? ''
    if ((f(0) === 'tuan' || f(0) === 'thang') && (f(1) === 'truoc' || f(1) === 'nay')) return true
    if (f(0) === 'hom' && f(1) === 'truoc') return true
    if (f(0) === 'chu' && f(1) === 'nhat') return true
    const t = live[i]
    if (t && t.lower === 'thứ' && /^[2-7]$/.test(f(1))) return true
  }
  return false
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

/** Same ceiling as the amount CHECK in worker/migrations/0002_core_schema.sql. */
const MAX_AMOUNT = 1_000_000_000

/** Unit words, folded. Units that may stand as a separate token after the number. */
const UNITS: Readonly<Record<string, number>> = {
  k: 1_000,
  nghin: 1_000,
  ngan: 1_000,
  canh: 1_000,
  tr: 1_000_000,
  trieu: 1_000_000,
  cu: 1_000_000,
  lit: 1_000_000,
  dong: 1,
  vnd: 1,
}

/** Units accepted only when glued to the number ("50000đ"): a lone "d" is too common as a word. */
const GLUED_ONLY_UNITS: Readonly<Record<string, number>> = { d: 1 }

const AMOUNT_TOKEN = /^(\d+(?:[.,]\d+)*)([a-z]+)?(\d+)?$/

function numberValue(digits: string, hasUnit: boolean): number {
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(digits) && !(hasUnit && /^\d+[.,]\d{1,2}$/.test(digits))) {
    return Number(digits.replace(/[.,]/g, ''))
  }
  if (/^\d+[.,]\d+$/.test(digits)) return Number(digits.replace(',', '.'))
  return Number(digits.replace(/[.,]/g, ''))
}

interface AmountCandidate {
  tokens: Token[]
  /** null when the expression is out of range (0, too large, unsafe). */
  amount: number | null
  /** Has a unit or is a plain number >= 1000; weak = bare number < 1000. */
  strong: boolean
}

interface AmountResult {
  amount: number | null
  confidence: number
  invalid: boolean
}

function readCandidate(tokens: Token[], i: number, taken: Set<Token>): AmountCandidate | null {
  const t = tokens[i]
  if (!t || t.used || taken.has(t)) return null
  const m = AMOUNT_TOKEN.exec(t.folded)
  if (!m || !m[1]) return null
  const digits = m[1]
  const glued = m[2]
  const tail = m[3]
  let multiplier: number | undefined
  if (glued !== undefined) {
    multiplier = UNITS[glued] ?? GLUED_ONLY_UNITS[glued]
    if (multiplier === undefined) return null
  } else if (tail !== undefined) {
    return null
  }

  const used: Token[] = [t]
  if (multiplier === undefined) {
    const next = tokens[i + 1]
    const unit = next && !next.used && !taken.has(next) ? UNITS[next.folded] : undefined
    if (next && unit !== undefined) {
      multiplier = unit
      used.push(next)
    }
  }
  let value = numberValue(digits, multiplier !== undefined)
  if (tail !== undefined) value += Number(`0.${tail}`)
  const half = tokens[i + used.length]
  if (multiplier !== undefined && half && !half.used && !taken.has(half) && half.folded === 'ruoi') {
    used.push(half)
    value += 0.5
  }

  let amount: number
  let strong: boolean
  if (multiplier !== undefined) {
    amount = Math.round(value * multiplier)
    strong = true
  } else if (value < 1000) {
    amount = Math.round(value * 1000)
    strong = false
  } else {
    amount = Math.round(value)
    strong = true
  }
  const valid = Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT
  return { tokens: used, amount: valid ? amount : null, strong }
}

/**
 * Collects every amount expression, then picks the last strong one (amounts usually end the message;
 * earlier numbers are quantities: "mua 2 chai sữa 50k"). With no strong one, the first bare number < 1000
 * is read as thousands. Marks the chosen tokens used; the others stay in the note.
 */
function extractAmount(tokens: Token[]): AmountResult {
  const taken = new Set<Token>()
  const candidates: AmountCandidate[] = []
  for (let i = 0; i < tokens.length; i++) {
    const c = readCandidate(tokens, i, taken)
    if (!c) continue
    candidates.push(c)
    for (const t of c.tokens) taken.add(t)
  }
  const strong = candidates.filter((c) => c.strong)
  const chosen = strong.length > 0 ? strong[strong.length - 1] : candidates[0]
  if (!chosen) return { amount: null, confidence: 0, invalid: false }
  for (const t of chosen.tokens) t.used = true
  // Only an amount written as one (unit, or >= 1000) is reported invalid: a bare "0" is chat, not an amount.
  if (chosen.amount === null) return { amount: null, confidence: 0, invalid: chosen.strong }
  if (!chosen.strong) return { amount: chosen.amount, confidence: CONF.amountBare, invalid: false }
  return {
    amount: chosen.amount,
    confidence: strong.length > 1 ? CONF.amountAmbiguous : CONF.amountSure,
    invalid: false,
  }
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

/** Note = the item's words minus amount, alias and date words; kind and category words stay (AC-PARSER-09). */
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
    amountInvalid: amount.invalid,
    kind: resolvedKind,
    spenderId: aliasSpender ?? ctx.senderId,
    date: isoDate(dateMs ?? today.dayMs),
    categoryId: categoryId ?? ctx.fallbackCategoryId[resolvedKind],
    note: buildNote(tokens),
    confidence: {
      amount: amount.confidence,
      kind: kind === 'thu' ? CONF.kindMatched : CONF.kindDefault,
      spender: aliasSpender ? CONF.spenderAlias : CONF.spenderDefault,
      date: dateMs !== null ? CONF.dateExplicit : hasUnresolvedDatePhrase(tokens) ? CONF.dateGuess : CONF.dateDefault,
      category: categoryId ? CONF.categoryMatched : CONF.categoryFallback,
    },
  }
}

/** Splits a message into items and parses each. Never throws; [] only for blank text. */
export function parse(text: string, ctx: ParseContext): ParsedItem[] {
  const today = vnToday(ctx.now)
  return splitItems(text).map((segment) => parseItem(segment, ctx, today))
}
