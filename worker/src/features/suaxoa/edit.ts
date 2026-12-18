// SUAXOA: edit (reply "sửa ...", /sua), soft delete with confirmation, undo within 30 days (docs/acceptance/suaxoa.md).
import { findCategory, listCategories, loadParseContext } from '../danhmuc/catalog'
import { checkThresholds } from '../budget/budget'
import type { BotContext } from '../ghichi/draft'
import { ddmm, money, vnDate } from '../ghichi/format'
import { uuidv7 } from '../ghichi/ids'
import { fold, parse } from '../parser/parse'
import type { TgCallbackQuery, TgMessage } from '../telegram/types'

const UNDO_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
const SYNTAX = 'Cú pháp: sửa 70k | sửa người vợ | sửa danh mục ... | sửa ngày dd/mm'
const GUIDE = 'Reply tin này: sửa 70k | sửa người vợ | sửa danh mục ... | sửa ngày dd/mm'

interface TxnRow {
  id: string
  short_code: string
  kind: 'chi' | 'thu'
  amount: number
  category_id: string
  spender_id: string
  entered_by_id: string
  txn_date: string
  version: number
  deleted_at: number | null
  fixed_occurrence_id: string | null
}

async function txnById(db: D1Database, id: string): Promise<TxnRow | null> {
  return db
    .prepare(
      'SELECT id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, version, deleted_at, fixed_occurrence_id FROM txn WHERE id = ?',
    )
    .bind(id)
    .first<TxnRow>()
}

async function txnByCode(db: D1Database, code: string): Promise<TxnRow | null> {
  return db
    .prepare(
      'SELECT id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, version, deleted_at, fixed_occurrence_id FROM txn WHERE short_code = ?',
    )
    .bind(code.toUpperCase())
    .first<TxnRow>()
}

async function txnByMessage(db: D1Database, messageId: number): Promise<TxnRow | null> {
  return db
    .prepare(
      'SELECT id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, version, deleted_at, fixed_occurrence_id FROM txn WHERE message_id = ? ORDER BY created_at DESC LIMIT 1',
    )
    .bind(messageId)
    .first<TxnRow>()
}

// ---------- messages with mentions ----------

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Sends text; mentions (by user id) the other member when the txn is theirs as spender or entered_by. */
async function sendWithMention(ctx: BotContext, text: string, t: TxnRow): Promise<void> {
  const others = ctx.members.filter(
    (m) => m.id !== ctx.sender.id && (m.id === t.spender_id || m.id === t.entered_by_id),
  )
  if (others.length === 0) {
    await ctx.tg.send(text)
    return
  }
  const links = others.map(
    (m) => `<a href="tg://user?id=${encodeURIComponent(m.id)}">${escapeHtml(m.name)}</a>`,
  )
  await ctx.tg.send(`${escapeHtml(text)} · ${links.join(' ')}`, undefined, undefined, 'HTML')
}

/** User text quoted back in a reply: no markup characters, bounded length. */
function quote(s: string): string {
  return s.replace(/[<>&]/g, '').slice(0, 40)
}

function memberName(ctx: BotContext, id: string): string {
  return ctx.members.find((m) => m.id === id)?.name ?? id
}

// ---------- commands ----------

/** /sua <mã> <nội dung>, /hoantac <mã>. Returns false for other commands. */
export async function handleCommand(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const [head = '', code = '', ...rest] = (msg.text ?? '').trim().split(/\s+/)
  const command = head.toLowerCase().replace(/@\S*$/, '')
  if (command !== '/sua' && command !== '/hoantac') return false
  if (!code) {
    await ctx.tg.send(command === '/sua' ? 'Cú pháp: /sua <mã> 70k' : 'Cú pháp: /hoantac <mã>')
    return true
  }
  const txn = await txnByCode(ctx.db, code)
  if (!txn) {
    await ctx.tg.send(`Không tìm thấy giao dịch ${quote(code.toUpperCase())}`)
    return true
  }
  if (command === '/hoantac') await undo(ctx, txn)
  else await edit(ctx, txn, rest.join(' '))
  return true
}

const CODE_IN_BOT_TEXT = /(?:· |Sửa )([A-Z2-9]{4})(?![A-Za-z0-9])/

/** A reply "sửa ..." to a bot message. Returns false when it is not one; never falls through to the parser. */
export async function handleEditReply(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const reply = msg.reply_to_message
  const words = (msg.text ?? '').trim().split(/\s+/)
  if (!reply?.from?.is_bot || fold(words[0] ?? '') !== 'sua') return false
  const code = CODE_IN_BOT_TEXT.exec(reply.text ?? '')?.[1]
  const txn =
    (await txnByMessage(ctx.db, reply.message_id)) ?? (code ? await txnByCode(ctx.db, code) : null)
  if (!txn) {
    await ctx.tg.send(
      code
        ? `Không tìm thấy giao dịch ${code}`
        : 'Không tìm thấy giao dịch để sửa. Cú pháp: /sua <mã> 70k',
    )
    return true
  }
  await edit(ctx, txn, words.slice(1).join(' '))
  return true
}

// ---------- edit ----------

type Field = 'amount' | 'spender_id' | 'category_id' | 'txn_date'
type Change = { field: Field; value: string | number; describe: string }

async function edit(ctx: BotContext, txn: TxnRow, content: string): Promise<void> {
  if (txn.deleted_at !== null) {
    await ctx.tg.send(`${txn.short_code} đã bị xoá, dùng /hoantac ${txn.short_code} trước`)
    return
  }
  const change = await readChange(ctx, txn, content)
  if (typeof change === 'string') {
    await ctx.tg.send(change)
    return
  }
  await applyChange(ctx, txn, change)
}

/** Parses the edit content; returns an error text (with the syntax hint) when it cannot be applied. */
async function readChange(ctx: BotContext, txn: TxnRow, content: string): Promise<Change | string> {
  const words = content.trim().split(/\s+/).filter(Boolean)
  const folded = words.map(fold)

  if (folded[0] === 'nguoi') {
    const who = folded.slice(1).join(' ')
    const parseCtx = await loadParseContext(ctx.db, ctx.members, new Date(ctx.now), ctx.sender.id)
    const id =
      parseCtx.aliases.find((a) => a.alias === who)?.spenderId ??
      ctx.members.find((m) => fold(m.name) === who)?.id
    if (!id)
      return `Không có người ${quote(words.slice(1).join(' '))}. Cú pháp: sửa người vợ | sửa người chồng`
    return {
      field: 'spender_id',
      value: id,
      describe: `Người chi ${memberName(ctx, txn.spender_id)} → ${memberName(ctx, id)}`,
    }
  }

  if (folded[0] === 'danh' && folded[1] === 'muc') {
    const name = words.slice(2).join(' ')
    const category = name ? await findCategory(ctx.db, txn.kind, name) : null
    if (!category)
      return `Không có danh mục ${quote(name)}. Cú pháp: sửa danh mục <tên>, ví dụ: sửa danh mục y tế`
    const names = new Map(
      (await listCategories(ctx.db, { includeInactive: true })).map((c) => [c.id, c.name]),
    )
    return {
      field: 'category_id',
      value: category.id,
      describe: `Danh mục ${names.get(txn.category_id) ?? txn.category_id} → ${category.name}`,
    }
  }

  if (folded[0] === 'ngay') {
    const raw = words.slice(1).join(' ')
    const iso = dayMonth(raw, vnDate(ctx.now))
    if (!iso) return `Ngày ${quote(raw)} không hợp lệ. Cú pháp: sửa ngày dd/mm`
    if (iso > vnDate(ctx.now)) return 'Không ghi được ngày trong tương lai. Cú pháp: sửa ngày dd/mm'
    return { field: 'txn_date', value: iso, describe: `Ngày ${ddmm(txn.txn_date)} → ${ddmm(iso)}` }
  }

  const [item] = parse(content, {
    now: ctx.now,
    senderId: ctx.sender.id,
    aliases: [],
    keywords: [],
    fallbackCategoryId: { chi: '', thu: '' },
  })
  // A minus sign would be dropped by the parser ("-50000" reads as 50000): reject it instead.
  if (/(^|\s)-\s*\d/.test(content))
    return 'Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫. Cú pháp: sửa 70k'
  if (item?.amountInvalid) return 'Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫. Cú pháp: sửa 70k'
  if (!item || item.amount === null) return `Không hiểu nội dung sửa. ${SYNTAX}`
  return {
    field: 'amount',
    value: item.amount,
    describe: `${money(txn.amount)} → ${money(item.amount)}`,
  }
}

/** 'dd/mm' or 'dd/mm/yyyy' (current year by default) -> 'YYYY-MM-DD'; null when not a calendar day. */
function dayMonth(raw: string, today: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(raw.trim())
  if (!m) return null
  const iso = `${m[3] ?? today.slice(0, 4)}-${m[2]?.padStart(2, '0')}-${m[1]?.padStart(2, '0')}`
  const d = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso
}

// Column names come from the Field union, never from input.
const UPDATE_SQL: Record<Field, string> = {
  amount:
    'UPDATE txn SET amount = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL',
  spender_id:
    'UPDATE txn SET spender_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL',
  category_id:
    'UPDATE txn SET category_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL',
  txn_date:
    'UPDATE txn SET txn_date = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL',
}

/** Optimistic lock: the UPDATE matches only the version read; its change_log row is written in the same batch. */
async function applyChange(ctx: BotContext, txn: TxnRow, change: Change): Promise<void> {
  const before = txn[change.field]
  const [updated] = await ctx.db.batch([
    ctx.db.prepare(UPDATE_SQL[change.field]).bind(change.value, ctx.now, txn.id, txn.version),
    ctx.db
      .prepare(
        `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
         SELECT ?, 'transaction', id, short_code, 'sua', ?, ?, json_object(?, ?, 'version', ?),
           json_object(?, ?, 'version', version)
         FROM txn WHERE id = ? AND changes() = 1`,
      )
      .bind(
        uuidv7(ctx.now),
        ctx.sender.id,
        ctx.now,
        change.field,
        before,
        txn.version,
        change.field,
        change.value,
        txn.id,
      ),
  ])
  if (updated?.meta.changes !== 1) return conflict(ctx, txn)

  await sendWithMention(ctx, `Đã sửa ${txn.short_code}: ${change.describe}`, txn)
  if (txn.kind === 'chi' && txn.fixed_occurrence_id === null && change.field !== 'spender_id')
    await alertCategory(ctx, { ...txn, [change.field]: change.value } as TxnRow)
}

/** Budget marks (80% / 100%) for the category and month of a flexible expense that just grew. */
async function alertCategory(ctx: BotContext, txn: TxnRow): Promise<void> {
  const name = await categoryName(ctx.db, txn.category_id)
  await checkThresholds(ctx, { id: txn.category_id, name }, txn.txn_date)
}

async function conflict(ctx: BotContext, txn: TxnRow): Promise<void> {
  const now = await txnById(ctx.db, txn.id)
  if (now?.deleted_at !== null && now?.deleted_at !== undefined) {
    await ctx.tg.send(`${txn.short_code} đã bị xoá, dùng /hoantac ${txn.short_code} trước`)
    return
  }
  const last = await ctx.db
    .prepare(
      "SELECT actor_id FROM change_log WHERE entity = 'transaction' AND entity_id = ? AND actor_id <> ? ORDER BY id DESC LIMIT 1",
    )
    .bind(txn.id, ctx.sender.id)
    .first<{ actor_id: string }>()
  const who = last ? memberName(ctx, last.actor_id) : 'người khác'
  await ctx.tg.send(`${txn.short_code} vừa được ${who} sửa, xem lại rồi thử lại`)
}

// ---------- delete / undo ----------

const TXN_CALLBACK = /^t:([0-9a-f-]{36}|[A-Za-z0-9_-]{1,40}):(edit|del|delok|delno)$/

export async function handleTxnCallback(ctx: BotContext, cb: TgCallbackQuery): Promise<void> {
  const m = TXN_CALLBACK.exec(cb.data ?? '')
  const txn = m?.[1] ? await txnById(ctx.db, m[1]) : null
  if (!m || !txn) return ctx.tg.answer(cb.id, 'Không tìm thấy giao dịch')
  const questionId = cb.message?.message_id

  switch (m[2]) {
    case 'edit':
      await ctx.tg.send(`✏️ Sửa ${txn.short_code}\n${GUIDE}`, undefined, questionId)
      return ctx.tg.answer(cb.id)
    case 'del':
      if (txn.deleted_at !== null) return ctx.tg.answer(cb.id, 'Đã xoá rồi')
      await ctx.tg.send(
        `Xoá ${txn.short_code} (${money(txn.amount)} ${await categoryName(ctx.db, txn.category_id)})?`,
        [
          [
            { text: 'Xoá', callback_data: `t:${txn.id}:delok` },
            { text: 'Không', callback_data: `t:${txn.id}:delno` },
          ],
        ],
      )
      return ctx.tg.answer(cb.id)
    case 'delno':
      if (questionId !== undefined) await ctx.tg.edit(questionId, `Không xoá ${txn.short_code}`)
      return ctx.tg.answer(cb.id)
    default:
      return softDelete(ctx, txn, cb.id, questionId)
  }
}

async function categoryName(db: D1Database, id: string): Promise<string> {
  const all = await listCategories(db, { includeInactive: true })
  return all.find((c) => c.id === id)?.name ?? id
}

async function softDelete(
  ctx: BotContext,
  txn: TxnRow,
  callbackId: string,
  questionId?: number,
): Promise<void> {
  const [updated] = await ctx.db.batch([
    ctx.db
      .prepare(
        'UPDATE txn SET deleted_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
      )
      .bind(ctx.now, ctx.now, txn.id),
    ctx.db
      .prepare(
        `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
         SELECT ?, 'transaction', id, short_code, 'xoa', ?, ?, json_object('deleted_at', NULL, 'version', version - 1),
           json_object('deleted_at', deleted_at, 'version', version)
         FROM txn WHERE id = ? AND changes() = 1`,
      )
      .bind(uuidv7(ctx.now), ctx.sender.id, ctx.now, txn.id),
  ])
  if (updated?.meta.changes !== 1) return ctx.tg.answer(callbackId, 'Đã xoá rồi')
  if (questionId !== undefined) await ctx.tg.edit(questionId, `Đã xoá ${txn.short_code}`)
  await sendWithMention(
    ctx,
    `Đã xoá ${txn.short_code}. Hoàn tác: /hoantac ${txn.short_code} (trong 30 ngày)`,
    txn,
  )
  await ctx.tg.answer(callbackId, 'Đã xoá')
}

async function undo(ctx: BotContext, txn: TxnRow): Promise<void> {
  if (txn.deleted_at === null) {
    await ctx.tg.send(`${txn.short_code} chưa bị xoá`)
    return
  }
  if (ctx.now - txn.deleted_at > UNDO_WINDOW_MS) {
    await ctx.tg.send('Đã quá 30 ngày, không hoàn tác được')
    return
  }
  const [updated] = await ctx.db.batch([
    ctx.db
      .prepare(
        'UPDATE txn SET deleted_at = NULL, version = version + 1, updated_at = ? WHERE id = ? AND deleted_at = ?',
      )
      .bind(ctx.now, txn.id, txn.deleted_at),
    ctx.db
      .prepare(
        `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
         SELECT ?, 'transaction', id, short_code, 'hoan_tac', ?, ?, json_object('deleted_at', ?, 'version', ?),
           json_object('deleted_at', NULL, 'version', version)
         FROM txn WHERE id = ? AND changes() = 1`,
      )
      .bind(uuidv7(ctx.now), ctx.sender.id, ctx.now, txn.deleted_at, txn.version, txn.id),
  ])
  if (updated?.meta.changes !== 1) {
    await ctx.tg.send(`${txn.short_code} chưa bị xoá`)
    return
  }
  await ctx.tg.send(`Đã khôi phục ${txn.short_code}`)
  if (txn.kind === 'chi' && txn.fixed_occurrence_id === null) await alertCategory(ctx, txn)
}
