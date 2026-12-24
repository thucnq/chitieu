// GET /api/report/*: Access JWT (when ACCESS_REQUIRED=true) -> report token -> params -> JSON.
// Every response, errors included, carries no-store and noindex (AC-BAOCAO-05).
import { json, problem } from '../../http'
import type { Role } from '../danhmuc/catalog'
import { accessAllowed } from './access'
import {
  categoryExists,
  listChanges,
  listTransactions,
  MONTH_RE,
  monthReport,
  reportMeta,
  type TxnFilter,
} from './report'
import { verifyToken } from './token'

const PAGE_SIZE = 50
const MAX_SIZE = 100
const MAX_Q = 50
const ROLES: readonly string[] = ['chong', 'vo']
const TYPES: readonly string[] = ['thu', 'chi', 'co_dinh', 'linh_hoat']

class BadParam extends Error {}

function guard(res: Response): Response {
  const out = new Response(res.body, res)
  out.headers.set('Cache-Control', 'no-store')
  out.headers.set('X-Robots-Tag', 'noindex, nofollow')
  out.headers.set('Referrer-Policy', 'no-referrer')
  out.headers.set('X-Content-Type-Options', 'nosniff')
  return out
}

function intParam(url: URL, name: string, fallback: number, max: number): number {
  const raw = url.searchParams.get(name)
  if (raw === null) return fallback
  if (!/^\d{1,6}$/.test(raw)) throw new BadParam(name)
  const n = Number(raw)
  if (n < 1 || n > max) throw new BadParam(name)
  return n
}

function enumParam(url: URL, name: string, allowed: readonly string[]): string | null {
  const raw = url.searchParams.get(name)
  if (raw === null) return null
  if (!allowed.includes(raw)) throw new BadParam(name)
  return raw
}

async function route(path: string, url: URL, env: Env, now: number): Promise<Response> {
  if (path === '/api/report/meta') return json(await reportMeta(env.DB))
  if (path === '/api/report/changes') {
    const page = intParam(url, 'page', 1, Number.MAX_SAFE_INTEGER)
    const size = intParam(url, 'size', PAGE_SIZE, MAX_SIZE)
    return json(await listChanges(env.DB, page, size))
  }
  const m = /^\/api\/report\/months\/([^/]+)(\/transactions)?$/.exec(path)
  if (!m?.[1]) return problem(404, 'Không tìm thấy')
  const month = m[1]
  if (!MONTH_RE.test(month)) return problem(400, 'Tháng không hợp lệ', 'Dùng định dạng YYYY-MM')
  if (!m[2]) return json(await monthReport(env.DB, month, now))

  const category = url.searchParams.get('category')
  if (category !== null && (category.length > 40 || !(await categoryExists(env.DB, category)))) {
    throw new BadParam('category')
  }
  const q = url.searchParams.get('q')
  if (q !== null && (q.trim() === '' || q.length > MAX_Q)) throw new BadParam('q')
  const filter: TxnFilter = {
    category,
    spender: enumParam(url, 'spender', ROLES) as Role | null,
    type: enumParam(url, 'type', TYPES) as TxnFilter['type'],
    q: q === null ? null : q.trim(),
    page: intParam(url, 'page', 1, Number.MAX_SAFE_INTEGER),
    size: intParam(url, 'size', PAGE_SIZE, MAX_SIZE),
  }
  return json(await listTransactions(env.DB, month, filter))
}

export async function reportApi(req: Request, env: Env): Promise<Response> {
  try {
    return guard(await handle(req, env))
  } catch (err) {
    console.error('report', err instanceof Error ? err.name : 'unknown')
    return guard(problem(500, 'Lỗi máy chủ'))
  }
}

async function handle(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET') return problem(405, 'Phương thức không hỗ trợ')
  const now = Date.now()
  // Fail closed: any value other than unset / 'true' / 'false' is a config error, never a silent token-only mode.
  const access = env.ACCESS_REQUIRED
  if (access !== undefined && access !== 'true' && access !== 'false') {
    return problem(503, 'Thiếu cấu hình báo cáo')
  }
  if (access === 'true' && !(await accessAllowed(req, env, now))) {
    return problem(403, 'Không có quyền xem báo cáo')
  }
  const key = env.REPORT_HMAC_KEY
  if (!key) return problem(503, 'Thiếu cấu hình báo cáo')
  const auth = req.headers.get('Authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (token === '') return problem(401, 'Thiếu link báo cáo', 'Gõ /baocao trong nhóm để lấy link')
  if (!(await verifyToken(key, token, now))) {
    return problem(401, 'Link đã hết hạn', 'Gõ /baocao trong nhóm để lấy link mới')
  }
  const url = new URL(req.url)
  try {
    return await route(url.pathname, url, env, now)
  } catch (err) {
    if (err instanceof BadParam) return problem(400, 'Tham số không hợp lệ', err.message)
    throw err
  }
}
