// Report link token (ADR 0003): `<exp>.<base64url(HMAC-SHA256(REPORT_HMAC_KEY, exp))>`, exp in epoch seconds.
import { vnDate } from '../ghichi/format'

export const TOKEN_TTL_S = 7 * 86_400

function b64url(bytes: ArrayBuffer): string {
  let s = ''
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
}

async function signature(secret: string, exp: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), new TextEncoder().encode(exp))
  return b64url(sig)
}

export async function signToken(secret: string, exp: number): Promise<string> {
  const e = String(exp)
  return `${e}.${await signature(secret, e)}`
}

/** True when the signature matches (constant time) and nowMs is before exp. */
export async function verifyToken(secret: string, token: string, nowMs: number): Promise<boolean> {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{1,100})$/.exec(token)
  if (!m?.[1] || !m[2]) return false
  const expected = await signature(secret, m[1])
  const enc = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(m[2])),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ])
  if (!crypto.subtle.timingSafeEqual(a, b)) return false
  return Math.floor(nowMs / 1000) < Number(m[1])
}

export interface ReportLink {
  url: string
  exp: number
}

/** Fresh 7-day link to the web report. */
export async function reportLink(secret: string, baseUrl: string, nowMs: number): Promise<ReportLink> {
  const exp = Math.floor(nowMs / 1000) + TOKEN_TTL_S
  const token = await signToken(secret, exp)
  return { url: `${baseUrl.replace(/\/+$/, '')}/?t=${token}`, exp }
}

/** epoch seconds -> 'dd/mm HH:mm' in VN time. */
export function vnDayTime(expS: number): string {
  const ms = expS * 1000
  const day = vnDate(ms)
  const hm = new Date(ms + 7 * 3_600_000).toISOString().slice(11, 16)
  return `${day.slice(8, 10)}/${day.slice(5, 7)} ${hm}`
}
