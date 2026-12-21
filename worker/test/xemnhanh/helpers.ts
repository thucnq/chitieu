import { CHONG, db, ensureMembers, insertTxn, ofMethod, sendText } from '../ghichi/helpers'

export * from '../ghichi/helpers'
export { seedChi, seedFixedChi, seedThu } from '../thunhap/helpers'

export const VO_ID = '1002'
export const CHONG_ID = '1001'

/** "1250000" -> "1.250.000 ₫" */
export function money(n: number): string {
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`
}

/** Lower case, no diacritics (test-side copy of the note_fold rule). */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}

export interface Seed {
  code: string
  amount: number
  date: string
  kind?: 'chi' | 'thu'
  category?: string
  spender?: string
  enteredBy?: string
  note?: string | null
  createdAt?: number
  deletedAt?: number | null
}

/** Inserts transactions directly in D1 (members upserted first). */
export async function seed(...list: Seed[]): Promise<void> {
  await ensureMembers()
  const stmts = list.map((o) => {
    const kind = o.kind ?? 'chi'
    return db
      .prepare(
        `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date,
                          note, note_fold, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      )
      .bind(
        `id-${o.code}`,
        o.code,
        kind,
        o.amount,
        o.category ?? (kind === 'thu' ? 'thu_luong' : 'chi_di_cho'),
        o.spender ?? CHONG_ID,
        o.enteredBy ?? o.spender ?? CHONG_ID,
        o.date,
        o.note ?? null,
        o.note == null ? null : fold(o.note),
        o.deletedAt ?? null,
        o.createdAt ?? 0,
      )
  })
  await db.batch(stmts)
}

/** Second fixed-cost occurrence (the shared seedFixedChi only makes one, for 2026-12). */
export async function seedFixedExtra(
  id: string,
  code: string,
  amount: number,
  date: string,
  occId: string,
): Promise<void> {
  await ensureMembers()
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, active, first_month, version, created_at, updated_at)
         VALUES ('tpl-1', 'TPL1', 'Tiền nhà', 'chi_di_cho', 5, '1001', ?, 1, '2026-11', 1, 0, 0)`,
      )
      .bind(amount),
    db
      .prepare(
        `INSERT INTO fixed_occurrence (id, template_id, month, due_date, status, amount, created_at, updated_at)
         VALUES (?, 'tpl-1', ?, ?, 'da_tra', ?, 0, 0)`,
      )
      .bind(occId, date.slice(0, 7), date, amount),
  ])
  await insertTxn({ id, code, kind: 'chi', amount, category: 'chi_di_cho', date, occurrenceId: occId })
}

/** Expected transaction line. Empty/NULL note: the line ends after the person. */
export function line(
  code: string,
  amount: number,
  category: string,
  person: string,
  note?: string | null,
): string {
  return [code, money(amount), category, person, ...(note ? [note] : [])].join(' · ')
}

/** Sends a command and returns the text of every sendMessage in order. */
export async function ask(
  text: string,
  from: number = CHONG,
): Promise<{ res: Response; texts: string[]; text: string; total: number }> {
  const { res, calls } = await sendText(text, { from })
  const sent = ofMethod(calls, 'sendMessage')
  const texts = sent.map((c) => c.params.text ?? '')
  return { res, texts, text: texts.join('\n'), total: calls.length }
}
