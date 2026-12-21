// CODINH: recurring fixed costs (/codinh), the 07:00 draft and reminder, "✅ Đã trả" (docs/acceptance/codinh.md).
// A fixed cost becomes a txn only when a member confirms it; fixed txns never count toward flexible budgets.
import { findCategory, loadParseContext, type Member } from '../danhmuc/catalog'
import type { BotContext } from '../ghichi/draft'
import { addDays, ddmm, money, vnDate } from '../ghichi/format'
import { shortCode, uuidv7 } from '../ghichi/ids'
import { fold, parse } from '../parser/parse'
import type { Keyboard, Telegram } from '../telegram/api'
import type { TgCallbackQuery, TgMessage } from '../telegram/types'

const ADD_SYNTAX =
  'Cú pháp: /codinh them <tên>; <số tiền | thay doi>; <ngày 1-31>; <danh mục>; <người>'
const EDIT_SYNTAX =
  'Cú pháp: /codinh sua <mã> sotien <số tiền | thay doi> | /codinh sua <mã> ngay <1-31>'
const EXAMPLE = 'Chưa có khoản cố định. Ví dụ: /codinh them Tiền nhà; 5tr; 5; Nhà cửa; ck'
const JOB_HOUR_VN = 7
const REMIND_AFTER_DAYS = 3
const CODE_ATTEMPTS = 3
const MAX_AMOUNT = 1_000_000_000

interface Template {
  id: string
  short_code: string
  name: string
  category_id: string
  due_day: number
  spender_id: string
  amount: number | null
  active: number
  first_month: string
  version: number
}

interface Occurrence {
  id: string
  template_id: string
  month: string
  due_date: string
  status: 'cho' | 'da_tra' | 'bo_qua'
  amount: number | null
  message_id: number | null
}

function daysInMonth(month: string): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
}

/** Due date of a template in a month: due_day clamped to the month's last day (OQ-10). */
function dueDate(month: string, dueDay: number): string {
  return `${month}-${String(Math.min(dueDay, daysInMonth(month))).padStart(2, '0')}`
}

function nextMonth(month: string): string {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

function nameOf(members: Member[], id: string): string {
  return members.find((m) => m.id === id)?.name ?? id
}

/** User text quoted back: no markup characters, bounded length. */
function quote(s: string): string {
  return s.replace(/[<>&]/g, '').slice(0, 40)
}

function readAmount(raw: string): number | null | 'varies' {
  const text = raw.trim()
  if (fold(text) === 'thay doi') return 'varies'
  if (!/^\d/.test(text)) return null
  const [item] = parse(text, {
    now: 0,
    senderId: '',
    aliases: [],
    keywords: [],
    fallbackCategoryId: { chi: '', thu: '' },
  })
  const amount = item?.amount ?? null
  return amount !== null && amount >= 1 && amount <= MAX_AMOUNT ? amount : null
}

function readDay(raw: string): number | null {
  if (!/^\d{1,2}$/.test(raw.trim())) return null
  const day = Number(raw.trim())
  return day >= 1 && day <= 31 ? day : null
}

async function categoryName(db: D1Database, id: string): Promise<string> {
  const row = await db
    .prepare('SELECT name FROM category WHERE id = ?')
    .bind(id)
    .first<{ name: string }>()
  return row?.name ?? id
}

async function templateByCode(db: D1Database, code: string): Promise<Template | null> {
  return db
    .prepare(
      `SELECT id, short_code, name, category_id, due_day, spender_id, amount, active, first_month, version FROM fixed_template WHERE short_code = ? AND deleted_at IS NULL`,
    )
    .bind(code.toUpperCase())
    .first<Template>()
}

function templateJson(t: Pick<Template, 'name' | 'amount' | 'due_day' | 'active'>): string {
  return JSON.stringify({ name: t.name, amount: t.amount, due_day: t.due_day, active: t.active })
}

// ---------- /codinh ----------

/** /codinh ... Returns false for other commands. */
export async function handleFixedCommand(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const text = (msg.text ?? '').trim()
  const [head = '', sub = '', ...rest] = text.split(/\s+/)
  if (head.toLowerCase().replace(/@\S*$/, '') !== '/codinh') return false
  switch (fold(sub)) {
    case '':
      await list(ctx)
      break
    case 'them':
      // Everything after the command word and the subcommand ('them' or 'thêm'), whatever their spelling.
      await add(ctx, text.slice(head.length).trimStart().slice(sub.length))
      break
    case 'sua':
    case 'tat':
    case 'xoa':
      await change(ctx, fold(sub), rest)
      break
    default:
      await ctx.tg.send(`Không hiểu lệnh. ${ADD_SYNTAX}`)
  }
  return true
}

async function list(ctx: BotContext): Promise<void> {
  const month = vnDate(ctx.now).slice(0, 7)
  const { results } = await ctx.db
    .prepare(
      `SELECT t.short_code, t.name, t.amount, t.due_day, t.spender_id, t.active,
              o.status, o.amount AS occ_amount, x.amount AS paid_amount
       FROM fixed_template t
       LEFT JOIN fixed_occurrence o ON o.template_id = t.id AND o.month = ?
       LEFT JOIN txn x ON x.fixed_occurrence_id = o.id AND x.deleted_at IS NULL
       WHERE t.deleted_at IS NULL
       ORDER BY t.due_day, t.name`,
    )
    .bind(month)
    .all<{
      short_code: string
      name: string
      amount: number | null
      due_day: number
      spender_id: string
      active: number
      status: string | null
      occ_amount: number | null
      paid_amount: number | null
    }>()
  if (results.length === 0) {
    await ctx.tg.send(EXAMPLE)
    return
  }
  let total = 0
  const lines = results.map((r) => {
    const state =
      r.active === 0
        ? 'Đang tắt'
        : r.status === 'da_tra'
          ? 'Đã trả'
          : r.status === 'cho'
            ? 'Chờ xác nhận'
            : 'Chưa tới hạn'
    if (r.active === 1)
      total += (r.status === 'da_tra' ? r.paid_amount : null) ?? r.occ_amount ?? r.amount ?? 0
    const amount = r.amount === null ? 'thay đổi' : money(r.amount)
    return `${r.short_code} · ${r.name} · ${amount} · ngày ${r.due_day} · ${nameOf(ctx.members, r.spender_id)} · ${state}`
  })
  lines.push(`Tổng cố định tháng ${Number(month.slice(5, 7))}: ${money(total)}`)
  await ctx.tg.send(lines.join('\n'))
}

async function add(ctx: BotContext, args: string): Promise<void> {
  const parts = args.split(';').map((p) => p.trim())
  const [name = '', rawAmount = '', rawDay = '', rawCategory = '', rawWho = ''] = parts
  if (parts.length !== 5 || parts.some((p) => p === '')) {
    await ctx.tg.send(`Thiếu trường. ${ADD_SYNTAX}`)
    return
  }
  if (name.length > 60) {
    await ctx.tg.send(`Tên quá dài (tối đa 60 ký tự). ${ADD_SYNTAX}`)
    return
  }
  const amount = readAmount(rawAmount)
  if (amount === null) {
    await ctx.tg.send(`Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫ hoặc "thay doi". ${ADD_SYNTAX}`)
    return
  }
  const day = readDay(rawDay)
  if (day === null) {
    await ctx.tg.send(`Ngày phải từ 1 đến 31. ${ADD_SYNTAX}`)
    return
  }
  const category = await findCategory(ctx.db, 'chi', rawCategory)
  if (!category) {
    const income = await findCategory(ctx.db, 'thu', rawCategory)
    await ctx.tg.send(
      income
        ? `${income.name} là danh mục thu, khoản cố định phải là danh mục chi. ${ADD_SYNTAX}`
        : `Không có danh mục chi ${quote(rawCategory)}. ${ADD_SYNTAX}`,
    )
    return
  }
  const parseCtx = await loadParseContext(ctx.db, ctx.members, new Date(ctx.now), ctx.sender.id)
  const who = fold(rawWho)
  const spenderId =
    parseCtx.aliases.find((a) => a.alias === who)?.spenderId ??
    ctx.members.find((m) => fold(m.name) === who)?.id
  if (!spenderId) {
    await ctx.tg.send(`Không có người ${quote(rawWho)}. ${ADD_SYNTAX}`)
    return
  }

  const today = vnDate(ctx.now)
  const month = today.slice(0, 7)
  // No back-fill (OQ-25): a due date already reached this month starts next month.
  const firstMonth = dueDate(month, day) > today ? month : nextMonth(month)
  const t = {
    id: uuidv7(ctx.now),
    name,
    amount: amount === 'varies' ? null : amount,
    due_day: day,
    active: 1,
  }
  let code: string | null = null
  for (let attempt = 0; attempt < CODE_ATTEMPTS && code === null; attempt++) {
    const candidate = shortCode()
    try {
      await ctx.db.batch([
        ctx.db
          .prepare(
            `INSERT INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, active,
               first_month, version, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?)`,
          )
          .bind(
            t.id,
            candidate,
            name,
            category.id,
            day,
            spenderId,
            t.amount,
            firstMonth,
            ctx.now,
            ctx.now,
          ),
        ctx.db
          .prepare(
            `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
             VALUES (?, 'fixed_template', ?, ?, 'tao', ?, ?, NULL, ?)`,
          )
          .bind(uuidv7(ctx.now), t.id, candidate, ctx.sender.id, ctx.now, templateJson(t)),
      ])
      code = candidate
    } catch (err) {
      if (!(err instanceof Error && /UNIQUE.*short_code/.test(err.message))) throw err
    }
  }
  if (code === null) throw new Error('short code space exhausted')
  const amountText = t.amount === null ? 'thay đổi' : money(t.amount)
  await ctx.tg.send(
    `Đã thêm khoản cố định ${code}: ${name} · ${amountText} · ngày ${day} · ${category.name} · ${nameOf(ctx.members, spenderId)}`,
  )
}

/** sua / tat / xoa on one template, optimistic on its version; each writes one change_log row. */
async function change(ctx: BotContext, action: string, args: string[]): Promise<void> {
  const [code = '', field = '', ...valueWords] = args
  if (!code) {
    await ctx.tg.send(`Thiếu mã. ${EDIT_SYNTAX}`)
    return
  }
  const t = await templateByCode(ctx.db, code)
  if (!t) {
    await ctx.tg.send(`Không tìm thấy khoản cố định ${quote(code.toUpperCase())}`)
    return
  }

  let after: Template
  let reply: string
  let logAction: 'sua' | 'xoa' = 'sua'
  if (action === 'tat') {
    after = { ...t, active: t.active === 1 ? 0 : 1 }
    reply = after.active === 1 ? `Đã bật ${t.short_code}` : `Đã tắt ${t.short_code}`
  } else if (action === 'xoa') {
    after = t
    logAction = 'xoa'
    reply = `Đã xoá khoản cố định ${t.short_code}`
  } else if (fold(field) === 'sotien') {
    const amount = readAmount(valueWords.join(' '))
    if (amount === null) {
      await ctx.tg.send(`Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫ hoặc "thay doi". ${EDIT_SYNTAX}`)
      return
    }
    after = { ...t, amount: amount === 'varies' ? null : amount }
    const show = (a: number | null): string => (a === null ? 'thay đổi' : money(a))
    reply = `Đã sửa ${t.short_code}: số tiền ${show(t.amount)} → ${show(after.amount)}`
  } else if (fold(field) === 'ngay') {
    const day = readDay(valueWords.join(' '))
    if (day === null) {
      await ctx.tg.send(`Ngày phải từ 1 đến 31. ${EDIT_SYNTAX}`)
      return
    }
    after = { ...t, due_day: day }
    reply = `Đã sửa ${t.short_code}: ngày ${t.due_day} → ${day}`
  } else {
    await ctx.tg.send(`Không hiểu nội dung sửa. ${EDIT_SYNTAX}`)
    return
  }

  // No back-fill (OQ-25) after switching back on or moving the day: a due date already reached this month,
  // with nothing opened for it yet, starts next month.
  const today = vnDate(ctx.now)
  const month = today.slice(0, 7)
  const reopened = after.active === 1 && (t.active === 0 || after.due_day !== t.due_day)
  if (reopened && logAction === 'sua' && dueDate(month, after.due_day) <= today) {
    const opened = await ctx.db
      .prepare('SELECT 1 FROM fixed_occurrence WHERE template_id = ? AND month = ?')
      .bind(t.id, month)
      .first()
    if (!opened && t.first_month <= month) after = { ...after, first_month: nextMonth(month) }
  }

  const statements = [
    ctx.db
      .prepare(
        `UPDATE fixed_template SET amount = ?, due_day = ?, active = ?, first_month = ?, deleted_at = ?,
           version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL`,
      )
      .bind(
        after.amount,
        after.due_day,
        after.active,
        after.first_month,
        logAction === 'xoa' ? ctx.now : null,
        ctx.now,
        t.id,
        t.version,
      ),
    ctx.db
      .prepare(
        `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
         SELECT ?, 'fixed_template', id, short_code, ?, ?, ?, ?, ? FROM fixed_template WHERE id = ? AND changes() = 1`,
      )
      .bind(
        uuidv7(ctx.now),
        logAction,
        ctx.sender.id,
        ctx.now,
        templateJson(t),
        logAction === 'xoa' ? null : templateJson(after),
        t.id,
      ),
  ]
  if (logAction === 'xoa')
    // An open draft of a deleted template can no longer be confirmed or reminded.
    statements.push(
      ctx.db
        .prepare(
          `UPDATE fixed_occurrence SET status = 'bo_qua', updated_at = ?
           WHERE template_id = ? AND status = 'cho'
             AND EXISTS (SELECT 1 FROM fixed_template WHERE id = ? AND deleted_at IS NOT NULL)`,
        )
        .bind(ctx.now, t.id, t.id),
    )
  const [updated] = await ctx.db.batch(statements)
  if (updated?.meta.changes !== 1) {
    await ctx.tg.send(`${t.short_code} vừa được sửa, xem lại rồi thử lại`)
    return
  }
  await ctx.tg.send(reply)
}

// ---------- 07:00 job ----------

export interface FixedJobContext {
  db: D1Database
  tg: Telegram
  members: Member[]
  now: number
}

function paidButton(occurrenceId: string): Keyboard {
  return [[{ text: '✅ Đã trả', callback_data: `f:${occurrenceId}:paid` }]]
}

function draftText(
  t: Pick<Template, 'name' | 'spender_id'>,
  categoryName: string,
  amount: number,
  due: string,
  members: Member[],
): string {
  return `📌 ${t.name} ${money(amount)} · ${categoryName} · ${nameOf(members, t.spender_id)} · đến hạn ${ddmm(due)}`
}

function askText(name: string, month: string): string {
  return `📌 ${name} tháng ${Number(month.slice(5, 7))} bao nhiêu? Reply số tiền`
}

/** Hourly cron: at 07:00 VN, open this month's due fixed costs and remind the ones left unconfirmed. */
export async function fixedCostJob(ctx: FixedJobContext): Promise<void> {
  if (new Date(ctx.now + 7 * 3_600_000).getUTCHours() !== JOB_HOUR_VN) return
  const today = vnDate(ctx.now)
  const month = today.slice(0, 7)

  const { results: due } = await ctx.db
    .prepare(
      `SELECT id, short_code, name, category_id, due_day, spender_id, amount, active, first_month, version FROM fixed_template t
       WHERE active = 1 AND deleted_at IS NULL AND first_month <= ?
         AND NOT EXISTS (SELECT 1 FROM fixed_occurrence o WHERE o.template_id = t.id AND o.month = ?)`,
    )
    .bind(month, month)
    .all<Template>()
  for (const t of due) {
    const dueOn = dueDate(month, t.due_day)
    if (dueOn > today) continue
    const id = uuidv7(ctx.now)
    // UNIQUE(template_id, month): a rerun or a concurrent run inserts nothing and sends nothing.
    const claim = await ctx.db
      .prepare(
        `INSERT OR IGNORE INTO fixed_occurrence (id, template_id, month, due_date, status, amount, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'cho', ?, ?, ?)`,
      )
      .bind(id, t.id, month, dueOn, t.amount, ctx.now, ctx.now)
      .run()
    if (claim.meta.changes !== 1) continue
    const messageId =
      t.amount === null
        ? await ctx.tg.send(askText(t.name, month))
        : await ctx.tg.send(
            draftText(t, await categoryName(ctx.db, t.category_id), t.amount, dueOn, ctx.members),
            paidButton(id),
          )
    // Telegram refused: release the claim so the next 07:00 run opens it again (still within the month).
    const after =
      messageId === null
        ? ctx.db.prepare('DELETE FROM fixed_occurrence WHERE id = ?').bind(id)
        : ctx.db
            .prepare('UPDATE fixed_occurrence SET message_id = ? WHERE id = ?')
            .bind(messageId, id)
    await after.run()
  }

  // Exactly 3 days after the due date (AC-CODINH-08): a missed run skips the reminder rather than nagging weeks later.
  const { results: late } = await ctx.db
    .prepare(
      `SELECT o.id, o.due_date, o.amount, t.name FROM fixed_occurrence o JOIN fixed_template t ON t.id = o.template_id
       WHERE o.status = 'cho' AND o.reminded_at IS NULL AND o.due_date = ?
         AND t.active = 1 AND t.deleted_at IS NULL`,
    )
    .bind(addDays(today, -REMIND_AFTER_DAYS))
    .all<{ id: string; due_date: string; amount: number | null; name: string }>()
  for (const o of late) {
    const claim = await ctx.db
      .prepare(
        'UPDATE fixed_occurrence SET reminded_at = ?, updated_at = ? WHERE id = ? AND reminded_at IS NULL',
      )
      .bind(ctx.now, ctx.now, o.id)
      .run()
    if (claim.meta.changes !== 1) continue
    const text = `⏰ ${o.name} (${ddmm(o.due_date)}) chưa xác nhận`
    if (o.amount === null) {
      // Still waiting for the amount: the reminder becomes the message to reply to.
      const messageId = await ctx.tg.send(`${text}. Reply tin này số tiền`)
      if (messageId !== null)
        await ctx.db
          .prepare('UPDATE fixed_occurrence SET message_id = ? WHERE id = ?')
          .bind(messageId, o.id)
          .run()
    } else {
      await ctx.tg.send(text, paidButton(o.id))
    }
  }
}

// ---------- reply with the amount, "✅ Đã trả" ----------

/** Reply to a varying fixed cost's question with its amount. Returns false when the reply is not to one. */
export async function handleFixedReply(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  const replyTo = msg.reply_to_message?.message_id
  if (replyTo === undefined) return false
  const o = await ctx.db
    .prepare(
      `SELECT o.id, o.template_id, o.month, o.due_date, o.status, o.amount, o.message_id
       FROM fixed_occurrence o JOIN fixed_template t ON t.id = o.template_id
       WHERE o.message_id = ? AND o.status = 'cho' AND t.amount IS NULL`,
    )
    .bind(replyTo)
    .first<Occurrence>()
  if (!o) return false
  const amount = readAmount(msg.text ?? '')
  if (amount === null || amount === 'varies') {
    await ctx.tg.send('Chưa hiểu số tiền. Reply số tiền, ví dụ 850k', undefined, msg.message_id)
    return true
  }
  const t = await ctx.db
    .prepare(
      `SELECT id, short_code, name, category_id, due_day, spender_id, amount, active, first_month, version FROM fixed_template WHERE id = ?`,
    )
    .bind(o.template_id)
    .first<Template>()
  if (!t) return false
  const updated = await ctx.db
    .prepare(
      "UPDATE fixed_occurrence SET amount = ?, updated_at = ? WHERE id = ? AND status = 'cho'",
    )
    .bind(amount, ctx.now, o.id)
    .run()
  if (updated.meta.changes !== 1) return true // paid meanwhile: leave the paid message alone
  await ctx.tg.edit(
    replyTo,
    draftText(t, await categoryName(ctx.db, t.category_id), amount, o.due_date, ctx.members),
    paidButton(o.id),
  )
  return true
}

/** Why a press did not pay: already paid, template removed or switched off, or no amount yet. */
async function notPaidReason(db: D1Database, occurrenceId: string): Promise<string> {
  const row = await db
    .prepare(
      `SELECT o.status, o.amount, t.active, t.deleted_at FROM fixed_occurrence o
       JOIN fixed_template t ON t.id = o.template_id WHERE o.id = ?`,
    )
    .bind(occurrenceId)
    .first<{ status: string; amount: number | null; active: number; deleted_at: number | null }>()
  if (!row) return 'Không tìm thấy khoản cố định'
  if (row.status === 'da_tra') return 'Đã trả rồi'
  if (row.deleted_at !== null || row.status === 'bo_qua') return 'Khoản cố định đã xoá'
  if (row.active === 0) return 'Khoản cố định đang tắt'
  return 'Chưa có số tiền, reply số tiền trước'
}

const PAID_CALLBACK = /^f:([0-9a-f-]{36}|[A-Za-z0-9_-]{1,40}):paid$/

/** "✅ Đã trả": one txn per occurrence (the status flip and the insert share one batch). */
export async function handleFixedCallback(ctx: BotContext, cb: TgCallbackQuery): Promise<void> {
  const m = PAID_CALLBACK.exec(cb.data ?? '')
  if (!m?.[1]) return ctx.tg.answer(cb.id)
  const occurrenceId = m[1]
  const messageId = cb.message?.message_id ?? null
  const txnId = uuidv7(ctx.now)
  let code: string | null = null
  for (let attempt = 0; attempt < CODE_ATTEMPTS && code === null; attempt++) {
    const candidate = shortCode()
    try {
      const [flipped] = await ctx.db.batch([
        ctx.db
          .prepare(
            `UPDATE fixed_occurrence SET status = 'da_tra', updated_at = ?
             WHERE id = ? AND status = 'cho' AND amount IS NOT NULL
               AND EXISTS (SELECT 1 FROM fixed_template t
                           WHERE t.id = template_id AND t.active = 1 AND t.deleted_at IS NULL)`,
          )
          .bind(ctx.now, occurrenceId),
        ctx.db
          .prepare(
            `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, note,
               note_fold, fixed_occurrence_id, message_id, version, created_at, updated_at)
             SELECT ?, ?, 'chi', o.amount, t.category_id, t.spender_id, ?, o.due_date, t.name, NULL, o.id, ?, 1, ?, ?
             FROM fixed_occurrence o JOIN fixed_template t ON t.id = o.template_id
             WHERE o.id = ? AND changes() = 1`,
          )
          .bind(txnId, candidate, ctx.sender.id, messageId, ctx.now, ctx.now, occurrenceId),
        ctx.db
          .prepare(
            `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
             SELECT ?, 'transaction', id, short_code, 'xac_nhan', ?, ?, NULL,
               json_object('kind', kind, 'amount', amount, 'category_id', category_id, 'spender_id', spender_id,
                 'entered_by_id', entered_by_id, 'txn_date', txn_date, 'fixed_occurrence_id', fixed_occurrence_id,
                 'version', version)
             FROM txn WHERE id = ?`,
          )
          .bind(uuidv7(ctx.now), ctx.sender.id, ctx.now, txnId),
      ])
      if (flipped?.meta.changes !== 1)
        return ctx.tg.answer(cb.id, await notPaidReason(ctx.db, occurrenceId))
      code = candidate
    } catch (err) {
      if (!(err instanceof Error && /UNIQUE.*short_code/.test(err.message))) throw err
    }
  }
  if (code === null) throw new Error('short code space exhausted')
  if (messageId !== null) await ctx.tg.edit(messageId, `✅ Đã trả · ${code}`)
  await ctx.tg.answer(cb.id, 'Đã lưu')
}
