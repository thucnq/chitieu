// Bindings declared in wrangler.jsonc. Keep in sync (or generate with `npx wrangler types`).
declare namespace Cloudflare {
  interface Env {
    DB: D1Database
    ASSETS: Fetcher
    BACKUP: R2Bucket
    AI: Ai
    APP_ENV: string
    ADMIN_TOKEN?: string
    // Secrets (wrangler secret put), see docs/dev/setup.md. Optional here: a missing one answers 503.
    TELEGRAM_BOT_TOKEN?: string
    TELEGRAM_WEBHOOK_SECRET?: string
    GROUP_CHAT_ID?: string
    MEMBER_IDS?: string
    MEMBER_NAMES?: string
  }
}
type Env = Cloudflare.Env
