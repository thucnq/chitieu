// Cloudflare Access JWT check for /api/report/* when ACCESS_REQUIRED=true (AC-BAOCAO-03, ADR 0003).
// The JWT comes from `Cf-Access-Jwt-Assertion`; keys from https://<team>/cdn-cgi/access/certs.

interface JwtHeader {
  alg?: string
  kid?: string
}
interface JwtClaims {
  aud?: string | string[]
  iss?: string
  exp?: number
  nbf?: number
  email?: string
}
interface Jwk extends JsonWebKey {
  kid?: string
}

function b64urlBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

function decodeJson<T>(part: string): T | null {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(b64urlBytes(part)))
    return typeof v === 'object' && v !== null ? (v as T) : null
  } catch {
    return null
  }
}

async function fetchKeys(teamDomain: string): Promise<Jwk[]> {
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`)
  if (!res.ok) return []
  const body = (await res.json()) as { keys?: Jwk[] }
  return Array.isArray(body.keys) ? body.keys : []
}

function splitList(s: string | undefined): string[] {
  return (s ?? '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x !== '')
}

/** True when the request carries a valid Access JWT for this app and one of the 2 report emails. */
export async function accessAllowed(req: Request, env: Env, nowMs: number): Promise<boolean> {
  const aud = env.ACCESS_AUD
  const team = env.ACCESS_TEAM_DOMAIN
  const emails = splitList(env.REPORT_EMAILS)
  if (!aud || !team || emails.length === 0) return false
  const jwt = req.headers.get('Cf-Access-Jwt-Assertion') ?? ''
  const parts = jwt.split('.')
  if (parts.length !== 3) return false
  const [h, p, s] = parts as [string, string, string]
  const header = decodeJson<JwtHeader>(h)
  const claims = decodeJson<JwtClaims>(p)
  if (header?.alg !== 'RS256' || !header.kid || !claims) return false

  try {
    const jwk = (await fetchKeys(team)).find((k) => k.kid === header.kid)
    if (!jwk) return false
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      b64urlBytes(s),
      new TextEncoder().encode(`${h}.${p}`),
    )
    if (!ok) return false
  } catch {
    return false
  }

  const nowS = Math.floor(nowMs / 1000)
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (!auds.includes(aud)) return false
  if (claims.iss !== `https://${team}`) return false
  if (typeof claims.exp !== 'number' || claims.exp <= nowS) return false
  if (typeof claims.nbf === 'number' && claims.nbf > nowS) return false
  return typeof claims.email === 'string' && emails.includes(claims.email.toLowerCase())
}
