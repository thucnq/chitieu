// GHICHI: natural sentence -> preview card (draft) -> buttons -> saved transaction (docs/acceptance/ghichi.md).
import { listCategories, loadCatalog, type Member } from '../danhmuc/catalog'
import { fold, parse, type Kind, type ParseContext, type ParsedItem } from '../parser/parse'
import type { Keyboard, Telegram } from '../telegram/api'
import type { TgCallbackQuery, TgMessage } from '../telegram/types'
import { checkThresholds, budgetLimit, flexibleSpent } from '../budget/budget'
import { handleCommand, handleEditReply, handleTxnCallback } from '../suaxoa/edit'
import { handleBalanceCommand } from '../thunhap/balance'
import { handleBudgetCommand } from '../hanmuc/limits'
import { handleFixedCallback, handleFixedCommand, handleFixedReply } from '../codinh/fixed'
import { handleViewCommand } from '../xemnhanh/views'
import { handleReportCommand, type ReportConfig } from '../baocao/bot'
import { handleHistoryCommand } from '../lichsu/history'
import { handleFallbackCommand } from '../duongong/help'
import { addDays, budgetLine, cardSummary, vnDate, type CardData } from './format'
import { shortCode, uuidv7 } from './ids'

export interface BotContext {
  db: D1Database
  tg: Telegram
  members: Member[]
  sender: Member
  now: number
  /** Report link settings; absent when REPORT_HMAC_KEY is not configured. */
  report?: ReportConfig
}

const DRAFT_TTL_MS = 10 * 60 * 1000
const SHORT_CODE_ATTEMPTS = 3

export const TEXT = {
  noAmount: 'Mình chưa thấy số tiền. Ví dụ: rau 30k',
  badAmount: 'Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫',
  futureDate: 'Không ghi được ngày trong tương lai',
  expired: 'Thẻ đã hết hạn, hãy nhắn lại',
  alreadySaved: 'Đã lưu rồi',
  cancelledAnswer: 'Thẻ đã huỷ',
  notFound: 'Không tìm thấy thẻ',
  saved: 'Đã lưu',
  cancelledCard: '❌ Đã huỷ',
  expiredCard: '⌛ Hết hạn',
} as const

/**
 * The member_alias seed holds folded forms only; the parser matches a diacritic token ("chồng") only against
 * an alias written with diacritics, so the usual spellings are added here (PARSER doc comment on aliases).
 */
const ALIAS_SPELLINGS: Readonly<Record<string, readonly string[]>> = {
  chong: ['chồng'],
  bo: ['bố'],
  vo: ['vợ'],
  me: ['mẹ'],
}

function withSpellings(ctx: ParseContext): ParseContext {
  const extra = ctx.aliases.flatMap((a) =>
    (ALIAS_SPELLINGS[a.alias] ?? []).map((alias) => ({ alias, spenderId: a.spenderId })),
  )
  return { ...ctx, aliases: [...ctx.aliases, ...extra] }
}

// ---------- drafts in D1 ----------

type DraftStatus = 'cho' | 'da_luu' | 'huy' | 'het_han'

interface DraftRow {
  id: string
  status: DraftStatus
  message_id: number | null
  entered_by_id: string
  kind: Kind
  amount: number
  category_id: string
  spender_id: string
  txn_date: string
  note: string | null
  expires_at: number
}

async function loadDraft(db: D1Database, id: string): Promise<DraftRow | null> {
  return db
    .prepare(
      `SELECT id, status, message_id, entered_by_id, kind, amount, category_id, spender_id, txn_date, note, expires_at
       FROM draft WHERE id = ?`,
    )
    .bind(id)
    .first<DraftRow>()
}

async function categoryNames(db: D1Database): Promise<Map<string, string>> {
  const all = await listCategories(db, { includeInactive: true })
  return new Map(all.map((c) => [c.id, c.name]))
}

function nameOf(ctx: BotContext): (id: string) => string {
  return (id) => ctx.members.find((m) => m.id === id)?.name ?? id
}

function cardData(d: DraftRow, names: Map<string, string>): CardData {
  return {
    kind: d.kind,
    amount: d.amount,
    categoryName: names.get(d.category_id) ?? d.category_id,
    spenderId: d.spender_id,
    enteredById: d.entered_by_id,
    txnDate: d.txn_date,
    note: d.note,
  }
}

function cardButtons(draftId: string): Keyboard {
  const b = (text: string, action: string) => ({ text, callback_data: `d:${draftId}:${action}` })
  return [
    [
      b('✅ Lưu', 'save'),
      b('👤 Người', 'who'),
      b('🏷 Danh mục', 'cat'),
      b('📅 Ngày', 'date'),
      b('❌ Huỷ', 'cancel'),
    ],
  ]
}

async function renderCard(
  ctx: BotContext,
  d: DraftRow,
  keyboard: Keyboard = cardButtons(d.id),
): Promise<void> {
  if (d.message_id === null) return
  const text = cardSummary(cardData(d, await categoryNames(ctx.db)), nameOf(ctx))
  await ctx.tg.edit(d.message_id, text, keyboard)
}

// ---------- messages ----------

function addressedToBot(msg: TgMessage): boolean {
  if (msg.reply_to_message?.from?.is_bot) return true
  const text = msg.text ?? ''
  return (msg.entities ?? []).some(
    (e) =>
      e.type === 'mention' &&
      text
        .slice(e.offset, e.offset + e.length)
        .toLowerCase()
        .endsWith('bot'),
  )
}

export async function handleMessage(ctx: BotContext, msg: TgMessage): Promise<void> {
  const text = msg.text ?? ''
  if (text.trimStart().startsWith('/')) {
    // Each handler returns false for commands it does not own; /help and unknown commands fall through.
    for (const handler of [
      handleCommand,
      handleBalanceCommand,
      handleBudgetCommand,
      handleFixedCommand,
      handleViewCommand,
      handleHistoryCommand,
      handleReportCommand,
    ])
      if (await handler(ctx, msg)) return
    await handleFallbackCommand(ctx, msg)
    return
  }

  const replyTo = msg.reply_to_message?.message_id
  if (replyTo !== undefined && (await replyToCard(ctx, msg, replyTo))) return
  if (await handleFixedReply(ctx, msg)) return
  if (await handleEditReply(ctx, msg)) return

  const catalog = await loadCatalog(ctx.db, ctx.members, new Date(ctx.now), ctx.sender.id)
  const names = new Map(catalog.categories.map((c) => [c.id, c.name]))
  const parseCtx = withSpellings(catalog.context)
  const items = parse(text, parseCtx)
  const valid = items.filter((i): i is ParsedItem & { amount: number } => i.amount !== null)
  const invalid = items.some((i) => i.amountInvalid)

  for (const item of valid) await createDraft(ctx, item, text, names)
  if (invalid) {
    await ctx.tg.send(TEXT.badAmount, undefined, msg.message_id)
  } else if (valid.length === 0 && addressedToBot(msg)) {
    await ctx.tg.send(TEXT.noAmount, undefined, msg.message_id)
  }
}

async function createDraft(
  ctx: BotContext,
  item: ParsedItem & { amount: number },
  source: string,
  names: Map<string, string>,
): Promise<void> {
  const draft: DraftRow = {
    id: uuidv7(ctx.now),
    status: 'cho',
    message_id: null,
    entered_by_id: ctx.sender.id,
    kind: item.kind,
    amount: item.amount,
    category_id: item.categoryId,
    spender_id: item.spenderId,
    txn_date: item.date,
    note: item.note || null,
    expires_at: ctx.now + DRAFT_TTL_MS,
  }
  // Card first, then one INSERT carrying its message_id: a press needs a Telegram round trip, so it
  // cannot arrive before the row exists; if Telegram refuses the card, no draft is kept.
  const text = cardSummary(cardData(draft, names), nameOf(ctx))
  const messageId = await ctx.tg.send(text, cardButtons(draft.id))
  if (messageId === null) return
  await ctx.db
    .prepare(
      `INSERT INTO draft (id, status, message_id, entered_by_id, kind, amount, category_id, spender_id, txn_date,
         note, source_text, parse_json, expires_at, created_at, updated_at)
       VALUES (?, 'cho', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      draft.id,
      messageId,
      draft.entered_by_id,
      draft.kind,
      draft.amount,
      draft.category_id,
      draft.spender_id,
      draft.txn_date,
      draft.note,
      source,
      JSON.stringify({ confidence: item.confidence, ai: false }),
      draft.expires_at,
      ctx.now,
      ctx.now,
    )
    .run()
}

/** A reply "14/12" to a pending card changes its date. Returns false when the reply is not for a card. */
async function replyToCard(
  ctx: BotContext,
  msg: TgMessage,
  cardMessageId: number,
): Promise<boolean> {
  const m = /^\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s*$/.exec(msg.text ?? '')
  if (!m) return false
  const d = await ctx.db
    .prepare(
      `SELECT id, status, message_id, entered_by_id, kind, amount, category_id, spender_id, txn_date, note, expires_at
       FROM draft WHERE message_id = ? AND status = 'cho' ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(cardMessageId)
    .first<DraftRow>()
  if (!d) return false
  if (ctx.now > d.expires_at) {
    await expire(ctx, d)
    return true
  }
  const today = vnDate(ctx.now)
  const year = m[3] ?? today.slice(0, 4)
  const iso = `${year}-${m[2]?.padStart(2, '0')}-${m[1]?.padStart(2, '0')}`
  const valid = new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso
  if (!valid) return false
  if (iso > today) {
    await ctx.tg.send(TEXT.futureDate, undefined, msg.message_id)
    return true
  }
  await updateDraft(ctx, d, 'txn_date', iso)
  return true
}

// ---------- callbacks ----------

const CALLBACK = /^d:([0-9a-f-]{36}):(save|cancel|who|cat|date)(?::([a-z0-9_]{1,40}))?$/

export async function handleCallback(ctx: BotContext, cb: TgCallbackQuery): Promise<void> {
  const data = cb.data ?? ''
  if (data.startsWith('t:')) return handleTxnCallback(ctx, cb)
  if (data.startsWith('f:')) return handleFixedCallback(ctx, cb)
  const m = CALLBACK.exec(data)
  const draft = m?.[1] ? await loadDraft(ctx.db, m[1]) : null
  // The draft id alone is not enough: the button must sit on that draft's own card.
  if (!m || !draft || draft.message_id !== cb.message?.message_id) {
    await ctx.tg.answer(cb.id, TEXT.notFound)
    return
  }
  if (draft.status === 'da_luu') return ctx.tg.answer(cb.id, TEXT.alreadySaved)
  if (draft.status === 'huy') return ctx.tg.answer(cb.id, TEXT.cancelledAnswer)
  if (draft.status === 'het_han' || ctx.now > draft.expires_at) {
    await expire(ctx, draft)
    return ctx.tg.answer(cb.id, TEXT.expired)
  }

  const action = m[2]
  const value = m[3]
  switch (action) {
    case 'save':
      return save(ctx, draft, cb.id)
    case 'cancel':
      await ctx.db
        .prepare("UPDATE draft SET status = 'huy', updated_at = ? WHERE id = ? AND status = 'cho'")
        .bind(ctx.now, draft.id)
        .run()
      if (draft.message_id !== null) await ctx.tg.edit(draft.message_id, TEXT.cancelledCard)
      return ctx.tg.answer(cb.id)
    case 'who':
      await pickSpender(ctx, draft, value)
      return ctx.tg.answer(cb.id)
    case 'cat':
      await pickCategory(ctx, draft, value)
      return ctx.tg.answer(cb.id)
    default:
      await pickDate(ctx, draft, value)
      return ctx.tg.answer(cb.id)
  }
}

async function expire(ctx: BotContext, d: DraftRow): Promise<void> {
  await ctx.db
    .prepare("UPDATE draft SET status = 'het_han', updated_at = ? WHERE id = ? AND status = 'cho'")
    .bind(ctx.now, d.id)
    .run()
  if (d.message_id !== null) await ctx.tg.edit(d.message_id, TEXT.expiredCard)
}

type DraftField = 'spender_id' | 'category_id' | 'txn_date'

async function updateDraft(
  ctx: BotContext,
  d: DraftRow,
  field: DraftField,
  value: string,
): Promise<void> {
  // Field names come from the DraftField union, never from input.
  const sql = {
    spender_id: "UPDATE draft SET spender_id = ?, updated_at = ? WHERE id = ? AND status = 'cho'",
    category_id: "UPDATE draft SET category_id = ?, updated_at = ? WHERE id = ? AND status = 'cho'",
    txn_date: "UPDATE draft SET txn_date = ?, updated_at = ? WHERE id = ? AND status = 'cho'",
  }[field]
  await ctx.db.prepare(sql).bind(value, ctx.now, d.id).run()
  await renderCard(ctx, { ...d, [field]: value })
}

async function pickSpender(ctx: BotContext, d: DraftRow, role: string | undefined): Promise<void> {
  const member = ctx.members.find((x) => x.role === role)
  if (member) return updateDraft(ctx, d, 'spender_id', member.id)
  await renderCard(ctx, d, [
    ctx.members.map((x) => ({ text: x.name, callback_data: `d:${d.id}:who:${x.role}` })),
  ])
}

async function pickCategory(
  ctx: BotContext,
  d: DraftRow,
  categoryId: string | undefined,
): Promise<void> {
  const active = await listCategories(ctx.db, { kind: d.kind })
  const chosen = active.find((c) => c.id === categoryId)
  if (chosen) return updateDraft(ctx, d, 'category_id', chosen.id)
  const buttons = active.map((c) => ({ text: c.name, callback_data: `d:${d.id}:cat:${c.id}` }))
  const rows: Keyboard = []
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2))
  await renderCard(ctx, d, rows)
}

const DATE_CHOICES: ReadonlyArray<[string, number]> = [
  ['Hôm nay', 0],
  ['Hôm qua', 1],
  ['Hôm kia', 2],
]

async function pickDate(ctx: BotContext, d: DraftRow, value: string | undefined): Promise<void> {
  const choice = DATE_CHOICES.find(([, n]) => String(n) === value)
  if (choice) return updateDraft(ctx, d, 'txn_date', addDays(vnDate(ctx.now), -choice[1]))
  await renderCard(ctx, d, [
    DATE_CHOICES.map(([text, n]) => ({ text, callback_data: `d:${d.id}:date:${n}` })),
  ])
}

// ---------- save ----------

/**
 * One D1 batch (one transaction): claim the draft (status cho -> da_luu), insert the transaction only if the
 * claim changed a row, then its change_log row. A second or concurrent press claims nothing and inserts nothing.
 */
async function save(ctx: BotContext, d: DraftRow, callbackId: string): Promise<void> {
  const txnId = uuidv7(ctx.now)
  let saved = false
  for (let attempt = 0; attempt < SHORT_CODE_ATTEMPTS && !saved; attempt++) {
    try {
      await ctx.db.batch([
        ctx.db
          .prepare(
            "UPDATE draft SET status = 'da_luu', updated_at = ? WHERE id = ? AND status = 'cho' AND expires_at >= ?",
          )
          .bind(ctx.now, d.id, ctx.now),
        ctx.db
          .prepare(
            `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, note,
               note_fold, draft_id, message_id, version, created_at, updated_at)
             SELECT ?, ?, kind, amount, category_id, spender_id, entered_by_id, txn_date, note, ?, id, message_id, 1, ?, ?
             FROM draft WHERE id = ? AND changes() = 1`,
          )
          .bind(txnId, shortCode(), foldNote(d.note), ctx.now, ctx.now, d.id),
        ctx.db
          .prepare(
            `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
             SELECT ?, 'transaction', id, short_code, 'tao', ?, ?, NULL,
               json_object('kind', kind, 'amount', amount, 'category_id', category_id, 'spender_id', spender_id,
                 'entered_by_id', entered_by_id, 'txn_date', txn_date, 'note', note, 'version', version)
             FROM txn WHERE id = ?`,
          )
          .bind(uuidv7(ctx.now), ctx.sender.id, ctx.now, txnId),
      ])
      saved = true
    } catch (err) {
      if (!(err instanceof Error && /UNIQUE.*short_code/.test(err.message))) throw err
    }
  }
  if (!saved) throw new Error('short_code collisions')
  const txn = await ctx.db
    .prepare(
      `SELECT short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, note
       FROM txn WHERE id = ?`,
    )
    .bind(txnId)
    .first<{ short_code: string } & Omit<DraftRow, 'id' | 'status' | 'message_id' | 'expires_at'>>()
  if (!txn) {
    // Nothing inserted: another press saved it, or the claim lost the race against the 10-minute expiry.
    const status = await ctx.db
      .prepare('SELECT status FROM draft WHERE id = ?')
      .bind(d.id)
      .first<{ status: string }>()
    return ctx.tg.answer(callbackId, status?.status === 'da_luu' ? TEXT.alreadySaved : TEXT.expired)
  }

  // Render from the stored row, not the draft read before the batch (a concurrent edit may have changed it).
  const names = await categoryNames(ctx.db)
  const stored = { ...d, ...txn }
  const lines = [`✅ Đã lưu · ${txn.short_code}`, cardSummary(cardData(stored, names), nameOf(ctx))]
  const budget =
    txn.kind === 'chi'
      ? await budgetStatus(ctx.db, txn.category_id, txn.txn_date.slice(0, 7))
      : null
  if (budget)
    lines.push(
      budgetLine(names.get(txn.category_id) ?? txn.category_id, budget.spent, budget.limit),
    )
  if (d.message_id !== null) {
    await ctx.tg.edit(d.message_id, lines.join('\n'), [
      [
        { text: '✏️ Sửa', callback_data: `t:${txnId}:edit` },
        { text: '🗑 Xoá', callback_data: `t:${txnId}:del` },
      ],
    ])
  }
  await ctx.tg.answer(callbackId, TEXT.saved)
  if (txn.kind === 'chi') {
    await checkThresholds(
      ctx,
      { id: txn.category_id, name: names.get(txn.category_id) ?? txn.category_id },
      txn.txn_date,
    )
  }
}

function foldNote(note: string | null): string | null {
  return note === null ? null : fold(note)
}

async function budgetStatus(
  db: D1Database,
  categoryId: string,
  month: string,
): Promise<{ limit: number; spent: number } | null> {
  const limit = await budgetLimit(db, categoryId, month)
  return limit === null ? null : { limit, spent: await flexibleSpent(db, categoryId, month) }
}
