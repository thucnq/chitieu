/// <reference types="node" />
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { execSync } from 'node:child_process'

const ROOT = resolve(process.cwd(), '..')
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8')

const TOKEN_RE = /\d{8,10}:[A-Za-z0-9_-]{35}/

/** Split markdown into level-2 sections keyed by exact heading line. */
function sections(md: string): Map<string, string> {
  const lines = md.split('\n')
  const map = new Map<string, string>()
  let current: string | null = null
  let buf: string[] = []
  const flush = () => {
    if (current !== null) map.set(current, buf.join('\n'))
  }
  for (const line of lines) {
    if (line.startsWith('## ')) {
      flush()
      current = line.trimEnd()
      buf = []
    } else {
      buf.push(line)
    }
  }
  flush()
  return map
}

const hasCodeOrPath = (body: string): boolean =>
  body.split('\n').some((l) => l.startsWith('```') || l.startsWith('Đường dẫn:'))

const SETUP_HEADINGS = [
  '## Tạo 2 bot qua @BotFather (staging, production)',
  '## Tắt Privacy Mode',
  '## Thêm bot vào nhóm, lấy chat_id và user_id',
  '## Tạo D1 staging và production',
  '## Tạo R2 bucket sao lưu',
  '## Bật Workers AI',
  '## Đặt wrangler secrets theo từng env',
  '## Đặt GitHub Secrets cho Actions',
  '## Cấu hình Cloudflare Access',
  '## Gắn custom domain',
  '## Đăng ký webhook',
  '## Chạy cục bộ',
]

const RUNBOOK_HEADINGS = [
  '## Deploy production (thao tác người)',
  '## Rollback',
  '## Áp migration production',
  '## Khôi phục sao lưu R2 vào staging',
  '## D1 Time Travel',
  '## Xoay secret webhook và HMAC',
  '## Đăng ký lại webhook',
  '## Bot im lặng',
  '## Vượt free tier',
]

describe('AC-HATANG-01: docs/dev/setup.md', () => {
  const secs = sections(read('docs/dev/setup.md'))

  it('AC-HATANG-01: có đủ 12 mục bắt buộc', () => {
    for (const h of SETUP_HEADINGS) {
      expect(secs.has(h), `thiếu mục: ${h}`).toBe(true)
    }
  })

  it('AC-HATANG-01: mỗi mục có khối lệnh hoặc đường dẫn giao diện', () => {
    for (const h of SETUP_HEADINGS) {
      expect(hasCodeOrPath(secs.get(h) ?? ''), `mục thiếu khối lệnh/đường dẫn: ${h}`).toBe(true)
    }
  })

  it('AC-HATANG-01: mục Access loại trừ /api/telegram', () => {
    expect(secs.get('## Cấu hình Cloudflare Access') ?? '').toContain('/api/telegram')
  })

  it('AC-HATANG-01: mục webhook có secret_token và allowed_updates', () => {
    const body = secs.get('## Đăng ký webhook') ?? ''
    expect(body).toContain('secret_token')
    expect(body).toContain('["message","callback_query"]')
  })
})

describe('AC-HATANG-02: docs/runbook.md', () => {
  const secs = sections(read('docs/runbook.md'))

  it('AC-HATANG-02: có đủ 9 mục tình huống', () => {
    for (const h of RUNBOOK_HEADINGS) {
      expect(secs.has(h), `thiếu mục: ${h}`).toBe(true)
    }
  })

  it('AC-HATANG-02: mỗi mục có khối lệnh hoặc đường dẫn giao diện', () => {
    for (const h of RUNBOOK_HEADINGS) {
      expect(hasCodeOrPath(secs.get(h) ?? ''), `mục thiếu khối lệnh/đường dẫn: ${h}`).toBe(true)
    }
  })

  it('AC-HATANG-02: mục Bot im lặng kiểm getWebhookInfo', () => {
    expect(secs.get('## Bot im lặng') ?? '').toContain('getWebhookInfo')
  })
})

/** Remove `//` comments that are outside string literals. */
function stripJsonc(text: string): string {
  let out = ''
  let inStr = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      out += c
      if (c === '\\') {
        out += text[i + 1] ?? ''
        i++
      } else if (c === '"') {
        inStr = false
      }
    } else if (c === '"') {
      inStr = true
      out += c
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else {
      out += c
    }
  }
  return out
}

type Conf = Record<string, unknown>
const CRONS = ['0 * * * *']
const OLD_CRONS = ['0 20 * * *', '0 0 * * *', '0 14 * * *', '0 1 1 * *']
const DISPATCH_TIMES = ['03:00', '07:00', '21:00', '08:00']

describe('AC-HATANG-03: worker/wrangler.jsonc', () => {
  const raw = read('worker/wrangler.jsonc')
  const conf = JSON.parse(stripJsonc(raw)) as Conf
  const env = (conf.env as Record<string, Conf> | undefined)?.staging as Conf
  const scopes: Array<[string, () => Conf]> = [
    ['mặc định', () => conf],
    ['staging', () => env],
  ]

  it('AC-HATANG-03: env staging tồn tại', () => {
    expect(env).toBeDefined()
  })

  for (const [name, get] of scopes) {
    it(`AC-HATANG-03: env ${name} có đúng 1 cron 0 * * * *`, () => {
      const crons = ((get().triggers as { crons?: string[] } | undefined)?.crons ?? []) as string[]
      expect(crons).toHaveLength(1)
      expect(new Set(crons)).toEqual(new Set(CRONS))
    })

    it(`AC-HATANG-03: env ${name} không còn cron cũ`, () => {
      const crons = ((get().triggers as { crons?: string[] } | undefined)?.crons ?? []) as string[]
      for (const old of OLD_CRONS) expect(crons).not.toContain(old)
    })

    it(`AC-HATANG-03: env ${name} có binding DB, BACKUP, AI`, () => {
      const c = get()
      const d1 = (c.d1_databases ?? []) as Array<{ binding?: string }>
      const r2 = (c.r2_buckets ?? []) as Array<{ binding?: string }>
      const ai = c.ai as { binding?: string } | undefined
      expect(d1.some((d) => d.binding === 'DB')).toBe(true)
      expect(r2.some((b) => b.binding === 'BACKUP')).toBe(true)
      expect(ai?.binding).toBe('AI')
    })

    it(`AC-HATANG-03: env ${name} không đặt secret trong vars`, () => {
      const vars = (get().vars ?? {}) as Record<string, unknown>
      for (const k of ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET', 'REPORT_HMAC_KEY']) {
        expect(Object.keys(vars)).not.toContain(k)
      }
    })
  }

  it('AC-HATANG-03: dòng cron có chú thích giờ VN và bảng rẽ nhánh (2 dòng)', () => {
    const lines = raw.split('\n').filter((l) => l.includes('0 * * * *'))
    expect(lines).toHaveLength(2)
    for (const l of lines) {
      const idx = l.indexOf('//', l.lastIndexOf('"'))
      expect(idx, `thiếu chú thích: ${l}`).toBeGreaterThan(-1)
      expect(l.slice(idx)).toContain('giờ VN')
      for (const t of DISPATCH_TIMES) expect(l.slice(idx), `thiếu ${t}`).toContain(t)
    }
  })

  it('AC-HATANG-03: không có token Telegram trong file', () => {
    expect(TOKEN_RE.test(raw)).toBe(false)
  })
})

describe('AC-HATANG-04: bỏ component pipeline', () => {
  it('AC-HATANG-04: .dk/stack.toml không còn component pipeline', () => {
    expect(read('.dk/stack.toml')).not.toMatch(/name\s*=\s*"pipeline"/)
  })

  it('AC-HATANG-04: thư mục pipeline/ không tồn tại', () => {
    expect(existsSync(resolve(ROOT, 'pipeline'))).toBe(false)
  })

  it('AC-HATANG-04: CI không còn pytest, ruff, uv sync, pipeline', () => {
    const ci = read('.github/workflows/ci.yml')
    expect(ci).not.toContain('pytest')
    expect(ci).not.toContain('ruff')
    expect(ci).not.toContain('uv sync')
    expect(ci).not.toMatch(/pipeline/i)
  })
})

const NAMES = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_WEBHOOK_SECRET',
  'REPORT_HMAC_KEY',
  'GROUP_CHAT_ID',
  'MEMBER_IDS',
  'MEMBER_NAMES',
]

describe('AC-HATANG-05: không có bí mật trong repo', () => {
  const docs: Array<[string, string]> = [
    ['docs/dev/setup.md', read('docs/dev/setup.md')],
    ['docs/runbook.md', read('docs/runbook.md')],
  ]
  const all = docs.map(([, t]) => t).join('\n')

  it('AC-HATANG-05: tài liệu nhắc đủ tên biến', () => {
    for (const n of NAMES) {
      expect(all, `thiếu tên biến ${n}`).toContain(n)
    }
  })

  it('AC-HATANG-05: tài liệu không gán giá trị cho biến', () => {
    for (const [file, text] of docs) {
      for (const n of NAMES) {
        // NAME=value (value not empty and not a <placeholder>)
        const assign = new RegExp(`\\b${n}\\s*=\\s*(?!<[^>]*>)["']?[^\\s"'<]`, 'g')
        // NAME: value (value not a <placeholder>)
        const colon = new RegExp(`\\b${n}\\s*:\\s+(?!<[^>]*>)["']?[^\\s"'<]`, 'g')
        expect(text.match(assign), `${file}: ${n}=giá trị`).toBeNull()
        expect(text.match(colon), `${file}: ${n}: giá trị`).toBeNull()
      }
    }
  })

  it('AC-HATANG-05: tài liệu không chứa token bot Telegram', () => {
    for (const [file, text] of docs) {
      expect(TOKEN_RE.test(text), file).toBe(false)
    }
  })

  it('AC-HATANG-05: lịch sử git không chứa token bot Telegram', () => {
    const log = execSync('git log -p --all', {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 1024,
    })
    expect(TOKEN_RE.test(log)).toBe(false)
  })
})
