// /baocao (7-day report link) and the 08:00 VN day-1 monthly summary (AC-BAOCAO-01, 16).
import type { BotContext } from '../ghichi/draft'
import { money, vnDate } from '../ghichi/format'
import type { Telegram } from '../telegram/api'
import type { TgMessage } from '../telegram/types'
import { addMonths, monthReport } from './report'
import { reportLink, vnDayTime } from './token'

const SUMMARY_HOUR_VN = 8
const TOP_CATEGORIES = 3

export interface ReportConfig {
  key: string
  baseUrl: string
}

/** Command word of a message ('/baocao@bot args' -> 'baocao'). */
function command(msg: TgMessage): string {
  const first = (msg.text ?? '').trim().split(/\s+/)[0] ?? ''
  return first.replace(/^\//, '').split('@')[0]?.toLowerCase() ?? ''
}

export async function handleReportCommand(ctx: BotContext, msg: TgMessage): Promise<boolean> {
  if (command(msg) !== 'baocao') return false
  if (!ctx.report) {
    await ctx.tg.send('Chưa cấu hình báo cáo web')
    return true
  }
  const link = await reportLink(ctx.report.key, ctx.report.baseUrl, ctx.now)
  await ctx.tg.send(`Link báo cáo: ${link.url}\nLink hết hạn ${vnDayTime(link.exp)}`)
  return true
}

export interface SummaryContext {
  db: D1Database
  tg: Telegram
  now: number
  report: ReportConfig
}

const pct = (x: number | null) => (x === null ? '-' : `${x.toFixed(1).replace('.', ',')}%`)

/** Hourly cron: at 08:00 VN on day 1, one summary of the previous month, once (cron_run tongket/<month>). */
export async function monthlySummary(ctx: SummaryContext): Promise<void> {
  const vn = new Date(ctx.now + 7 * 3_600_000)
  if (vn.getUTCHours() !== SUMMARY_HOUR_VN || vn.getUTCDate() !== 1) return
  const month = addMonths(vnDate(ctx.now).slice(0, 7), -1)
  const claim = await ctx.db
    .prepare("INSERT OR IGNORE INTO cron_run (job, run_key, at) VALUES ('tongket', ?, ?)")
    .bind(month, ctx.now)
    .run()
  if (claim.meta.changes !== 1) return

  const r = await monthReport(ctx.db, month, ctx.now)
  const label = `${month.slice(5, 7)}/${month.slice(0, 4)}`
  const top = r.expenseByCategory.slice(0, TOP_CATEGORIES).map((c) => `${c.name} ${money(c.amount)}`)
  const over = r.budgets.filter((b) => b.spent >= b.amount).length
  const link = await reportLink(ctx.report.key, ctx.report.baseUrl, ctx.now)
  await ctx.tg.send(
    [
      `Tổng kết ${label}: Thu ${money(r.income)} · Chi ${money(r.expense)} · Tiết kiệm ${money(r.savings)} (${pct(r.savingsRate)})`,
      `Chi nhiều nhất: ${top.length > 0 ? top.join(' · ') : '-'}`,
      `Hạn mức bị vượt: ${over}`,
      `Báo cáo: ${link.url}`,
    ].join('\n'),
  )
}
