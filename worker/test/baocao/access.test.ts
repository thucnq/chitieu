import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  accessEnv,
  api,
  expectProblem,
  makeAccessKey,
  nowSec,
  reportEnv,
  sendWith,
  sentTexts,
  signJwt,
  stubJwks,
  tg,
  useReportHarness,
  validClaims,
} from './helpers'
import type { AccessKey } from './helpers'

let good: AccessKey
let other: AccessKey

beforeAll(async () => {
  good = await makeAccessKey('k1')
  other = await makeAccessKey('k1')
})

const PATHS = ['/meta', '/months/2026-12', '/months/2026-12/transactions', '/changes']

describe('baocao Cloudflare Access', () => {
  useReportHarness()
  beforeEach(() => {
    stubJwks([good.jwk])
  })

  async function withJwt(jwt: string | null, path = '/meta'): ReturnType<typeof api> {
    return api(path, {
      env: accessEnv,
      headers: jwt === null ? {} : { 'Cf-Access-Jwt-Assertion': jwt },
    })
  }

  it('AC-BAOCAO-03: thiếu header Cf-Access-Jwt-Assertion trả 403 problem+json', async () => {
    for (const p of PATHS) {
      const { res, body } = await withJwt(null, p)
      expectProblem(res, body, 403)
    }
  })

  it('AC-BAOCAO-03: JWT sai aud trả 403', async () => {
    const jwt = await signJwt(good.privateKey, validClaims({ aud: ['other-aud'] }))
    const { res, body } = await withJwt(jwt)
    expectProblem(res, body, 403)
  })

  it('AC-BAOCAO-03: JWT ký bằng khoá khác (cùng kid) trả 403', async () => {
    const jwt = await signJwt(other.privateKey, validClaims())
    const { res, body } = await withJwt(jwt)
    expectProblem(res, body, 403)
  })

  it('AC-BAOCAO-03: email không thuộc 2 email cấu hình trả 403', async () => {
    const jwt = await signJwt(good.privateKey, validClaims({ email: 'stranger@x.test' }))
    const { res, body } = await withJwt(jwt)
    expectProblem(res, body, 403)
  })

  it('AC-BAOCAO-03: JWT thiếu email, sai iss hoặc hết hạn trả 403', async () => {
    const bad = [
      validClaims({ email: undefined }),
      validClaims({ iss: 'https://evil.test' }),
      validClaims({ exp: nowSec() - 1 }),
    ]
    for (const c of bad) {
      const { res, body } = await withJwt(await signJwt(good.privateKey, c))
      expectProblem(res, body, 403)
    }
  })

  it('AC-BAOCAO-03: JWT rác trả 403', async () => {
    for (const j of ['garbage', 'a.b.c', '..']) {
      const { res, body } = await withJwt(j)
      expectProblem(res, body, 403)
    }
  })

  it('AC-BAOCAO-03: JWT hợp lệ + token hợp lệ trả 200 trên mọi API', async () => {
    const jwt = await signJwt(good.privateKey, validClaims())
    for (const p of PATHS) {
      const { res } = await withJwt(jwt, p)
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
  })

  it('AC-BAOCAO-03: email thứ hai, viết hoa, aud dạng chuỗi vẫn được chấp nhận', async () => {
    const jwt = await signJwt(good.privateKey, validClaims({ email: 'B@X.TEST', aud: 'test-aud' }))
    const { res } = await withJwt(jwt)
    expect(res.status).toBe(200)
  })

  it('AC-BAOCAO-03: JWT hợp lệ nhưng token sai vẫn 401', async () => {
    const jwt = await signJwt(good.privateKey, validClaims())
    const { res, body } = await api('/meta', {
      env: accessEnv,
      token: null,
      headers: { 'Cf-Access-Jwt-Assertion': jwt },
    })
    expectProblem(res, body, 401)
  })

  it('AC-BAOCAO-03: không bật ACCESS_REQUIRED thì không cần JWT (staging chỉ token)', async () => {
    const { res } = await api('/meta', { env: reportEnv })
    expect(res.status).toBe(200)
  })
})

describe('baocao ACCESS_REQUIRED fail closed', () => {
  useReportHarness()
  beforeEach(() => {
    stubJwks([good.jwk])
  })

  it('AC-BAOCAO-03: ACCESS_REQUIRED khác rỗng/true/false (True, 1, yes) trả 503 problem+json dù token hợp lệ', async () => {
    for (const v of ['True', '1', 'yes', 'TRUE', 'on']) {
      for (const p of PATHS) {
        const { res, body } = await api(p, { env: { ...accessEnv, ACCESS_REQUIRED: v } })
        expectProblem(res, body, 503)
      }
    }
  })

  it('AC-BAOCAO-03: ACCESS_REQUIRED = false, token hợp lệ, không JWT thì 200', async () => {
    const { res } = await api('/meta', { env: { ...accessEnv, ACCESS_REQUIRED: 'false' } })
    expect(res.status).toBe(200)
  })
})

describe('baocao webhook ngoài Access', () => {
  useReportHarness()
  beforeEach(() => {
    stubJwks([good.jwk])
  })

  it('AC-BAOCAO-04: webhook đúng secret, không có header Access, vẫn được xử lý', async () => {
    const { res, calls } = await sendWith(accessEnv, '/baocao')
    expect(res.status).toBe(200)
    const texts = sentTexts(calls)
    expect(texts).toHaveLength(1)
    expect(texts[0]).toContain('Link báo cáo: https://chitieu.test/?t=')
  })

  it('AC-BAOCAO-04: sai secret vẫn 401, không phải 403, và không gọi Telegram', async () => {
    const before = tg.calls.length
    const { res } = await sendWith(accessEnv, '/baocao', 1001, {
      'X-Telegram-Bot-Api-Secret-Token': 'wrong',
    })
    expect(res.status).toBe(401)
    expect(tg.calls.length).toBe(before)
  })

  it('AC-BAOCAO-04: token báo cáo từ webhook mở được API khi có JWT hợp lệ', async () => {
    const { calls } = await sendWith(accessEnv, '/baocao')
    const m = /\?t=(\S+)/.exec(sentTexts(calls)[0] ?? '')
    expect(m).not.toBeNull()
    const jwt = await signJwt(good.privateKey, validClaims())
    const { res } = await api('/meta', {
      env: accessEnv,
      token: m?.[1] ?? '',
      headers: { 'Cf-Access-Jwt-Assertion': jwt },
    })
    expect(res.status).toBe(200)
  })
})
