import { db, ensureMembers, lastOf, ofMethod, sendText } from '../ghichi/helpers'
import type { TgCall } from '../ghichi/helpers'

export * from '../ghichi/helpers'
export { logs, json, seedTxn, txnById, snapshot, replyTo7001 } from '../suaxoa/helpers'
export { useCodinhHarness } from '../codinh/helpers'

/** "1250000" -> "1.250.000 ₫" (test-side copy of the money format). */
export function money(n: number): string {
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`
}

/** Epoch ms -> "dd/mm HH:mm" in Vietnam time (UTC+7), computed independently of production code. */
export function vn(at: number): string {
  const d = new Date(at + 7 * 3600_000)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

export function sent(calls: TgCall[]): TgCall[] {
  return ofMethod(calls, 'sendMessage')
}

/** Sends a command and returns the single bot message (throws unless exactly one sendMessage). */
export async function lichsu(text: string, from = 1001): Promise<string> {
  const { calls } = await sendText(text, { from })
  const m = sent(calls)
  if (m.length !== 1) throw new Error(`expected 1 message for "${text}", got ${m.length}`)
  return lastOf(calls, 'sendMessage')?.params.text ?? ''
}

export interface SeedLog {
  id: string
  entity: 'transaction' | 'budget' | 'fixed_template' | 'opening_balance'
  entityId: string
  code: string | null
  action: 'tao' | 'sua' | 'xoa' | 'hoan_tac' | 'xac_nhan'
  actor: '1001' | '1002'
  at: number
  before: object | null
  after: object | null
}

export async function seedLog(l: SeedLog): Promise<void> {
  await ensureMembers()
  await db
    .prepare(
      `INSERT INTO change_log (id, entity, entity_id, entity_code, action, actor_id, at, before_json, after_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      l.id,
      l.entity,
      l.entityId,
      l.code,
      l.action,
      l.actor,
      l.at,
      l.before === null ? null : JSON.stringify(l.before),
      l.after === null ? null : JSON.stringify(l.after),
    )
    .run()
}
