import { reportApi } from './features/baocao/api'
import { monthlySummary } from './features/baocao/bot'
import { fixedCostJob } from './features/codinh/fixed'
import { speedAlert } from './features/hanmuc/limits'
import { Telegram } from './features/telegram/api'
import { readMembers, telegramWebhook } from './features/telegram/webhook'
import { json, problem } from './http'

type Handler = (req: Request, env: Env) => Promise<Response>

const routes: Record<string, Partial<Record<string, Handler>>> = {
  '/api/health': {
    GET: async (_req, env) => {
      const row = await env.DB.prepare('SELECT value FROM app_meta WHERE key = ?').bind('schema').first<{ value: string }>()
      return json({ status: 'ok', env: env.APP_ENV, schema: row?.value ?? null })
    },
  },
  '/api/telegram': { POST: telegramWebhook },
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    if (url.pathname.startsWith('/api/report/')) return reportApi(req, env)
    const route = routes[url.pathname]
    if (!route) return problem(404, 'Không tìm thấy')
    const handler = route[req.method]
    if (!handler) return problem(405, 'Phương thức không hỗ trợ')
    try {
      return await handler(req, env)
    } catch (err) {
      console.error('unhandled', err instanceof Error ? err.message : err)
      return problem(500, 'Lỗi máy chủ')
    }
  },

  /** Hourly cron ("0 * * * *"): each job checks the VN hour itself (07:00 fixed costs, 08:00 day-1 summary, 21:00 speed alert). */
  async scheduled(controller, env): Promise<void> {
    if (!env.TELEGRAM_BOT_TOKEN || !env.GROUP_CHAT_ID) {
      console.warn('scheduled: bot not configured')
      return
    }
    const tg = new Telegram(env.TELEGRAM_BOT_TOKEN, env.GROUP_CHAT_ID)
    const now = controller.scheduledTime
    await speedAlert({ db: env.DB, tg, now })
    const members = readMembers(env)
    if (members) await fixedCostJob({ db: env.DB, tg, members, now })
    if (env.REPORT_HMAC_KEY && env.PUBLIC_URL) {
      await monthlySummary({ db: env.DB, tg, now, report: { key: env.REPORT_HMAC_KEY, baseUrl: env.PUBLIC_URL } })
    }
  },
} satisfies ExportedHandler<Env>
