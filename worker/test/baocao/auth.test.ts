import { describe, expect, it } from 'vitest'
import {
  api,
  expectHardened,
  expectProblem,
  hmac,
  nowSec,
  put,
  tokenFor,
  useReportHarness,
  validToken,
} from './helpers'

const PATHS = [
  '/meta',
  '/months/2026-12',
  '/months/2026-12/transactions',
  '/changes',
]

describe('baocao token', () => {
  useReportHarness()

  async function expectAllUnauthorized(token: string | null): Promise<void> {
    for (const p of PATHS) {
      const { res, body } = await api(p, { token })
      expectProblem(res, body, 401)
    }
  }

  it('AC-BAOCAO-02: thiếu token trả 401 problem+json trên mọi API báo cáo', async () => {
    await expectAllUnauthorized(null)
  })

  it('AC-BAOCAO-02: sai chữ ký trả 401', async () => {
    const exp = nowSec() + 3600
    const sig = await hmac(exp)
    const bad = `${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`
    await expectAllUnauthorized(`${exp}.${bad}`)
  })

  it('AC-BAOCAO-02: ký bằng khoá khác trả 401', async () => {
    await expectAllUnauthorized(await tokenFor(nowSec() + 3600, 'another-key'))
  })

  it('AC-BAOCAO-02: sửa phần exp (giữ chữ ký cũ) trả 401', async () => {
    const exp = nowSec() + 60
    const sig = await hmac(exp)
    await expectAllUnauthorized(`${exp + 7 * 86400}.${sig}`)
  })

  it('AC-BAOCAO-02: hết hạn 1 giây trả 401 (chữ ký đúng)', async () => {
    await expectAllUnauthorized(await tokenFor(nowSec() - 1))
  })

  it('AC-BAOCAO-02: exp bằng đúng hiện tại cũng là hết hạn', async () => {
    await expectAllUnauthorized(await tokenFor(nowSec()))
  })

  it('AC-BAOCAO-02: còn 1 giây thì vẫn hợp lệ', async () => {
    const { res } = await api('/meta', { token: await tokenFor(nowSec() + 1) })
    expect(res.status).toBe(200)
  })

  it('AC-BAOCAO-02: token rác, thiếu dấu chấm, phần sau rỗng trả 401', async () => {
    for (const t of ['garbage', '.', `${nowSec() + 60}.`, `abc.${await hmac('abc')}`, '']) {
      const { res, body } = await api('/months/2026-12', { token: t })
      expectProblem(res, body, 401)
    }
  })

  it('AC-BAOCAO-02: scheme không phải Bearer trả 401', async () => {
    const t = await validToken()
    const { res, body } = await api('/meta', { token: null, headers: { Authorization: `Basic ${t}` } })
    expectProblem(res, body, 401)
  })

  it('AC-BAOCAO-02: token ở query không có tác dụng (chỉ nhận Authorization)', async () => {
    const t = await validToken()
    const { res, body } = await api(`/meta?t=${encodeURIComponent(t)}`, { token: null })
    expectProblem(res, body, 401)
  })
})

describe('baocao headers', () => {
  useReportHarness()

  it('AC-BAOCAO-05: mọi API báo cáo 200 có no-store và noindex', async () => {
    await put({ amount: 50000, date: '2026-12-05' })
    for (const p of PATHS) {
      const { res } = await api(p)
      expect(res.status).toBe(200)
      expectHardened(res)
    }
  })

  it('AC-BAOCAO-05: có Referrer-Policy no-referrer và X-Content-Type-Options nosniff', async () => {
    for (const p of PATHS) {
      const { res } = await api(p)
      expect(res.headers.get('Referrer-Policy'), p).toBe('no-referrer')
      expect(res.headers.get('X-Content-Type-Options'), p).toBe('nosniff')
    }
  })

  it('AC-BAOCAO-05: lỗi 400 và 401 cũng có no-store và noindex', async () => {
    const bad = await api('/months/2026-13')
    expectProblem(bad.res, bad.body, 400)
    const noTok = await api('/months/2026-12', { token: null })
    expectProblem(noTok.res, noTok.body, 401)
    const badFilter = await api('/months/2026-12/transactions?page=0')
    expectProblem(badFilter.res, badFilter.body, 400)
  })
})
