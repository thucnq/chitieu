import { describe, expect, it } from 'vitest'
import {
  api,
  cronWith,
  db,
  hmac,
  money,
  nowSec,
  put,
  reportEnv,
  seedBudget,
  seedFixedExtra,
  sendWith,
  sentTexts,
  setNow,
  tg,
  useReportHarness,
  vnShort,
  GROUP,
} from './helpers'

const ID_CHONG = 1001
const ID_VO = 1002

describe('baocao lenh /baocao', () => {
  useReportHarness()

  it('AC-BAOCAO-01: thành viên gõ /baocao nhận đúng 1 tin có link, token hợp lệ hết hạn sau đúng 7 ngày, kèm giờ hết hạn', async () => {
    const { res, calls } = await sendWith(reportEnv, '/baocao', ID_CHONG)
    expect(res.status).toBe(200)
    const sent = calls.filter((c) => c.method === 'sendMessage')
    expect(sent).toHaveLength(1)
    expect(calls).toHaveLength(1)
    expect(sent[0]?.params.chat_id).toBe(GROUP)

    const exp = nowSec() + 7 * 86400
    const token = `${exp}.${await hmac(exp)}`
    // 16/12/2026 10:00 VN + 7 ngày
    expect(vnShort(exp)).toBe('23/12 10:00')
    expect(sent[0]?.params.text).toBe(
      `Link báo cáo: https://chitieu.test/?t=${token}\nLink hết hạn 23/12 10:00`,
    )
  })

  it('AC-BAOCAO-01: token trong link dùng được ngay ở API báo cáo', async () => {
    const { calls } = await sendWith(reportEnv, '/baocao', ID_VO)
    const text = sentTexts(calls)[0] ?? ''
    const m = /\?t=([^\s]+)/.exec(text)
    expect(m).not.toBeNull()
    const { res } = await api('/meta', { token: m?.[1] ?? '' })
    expect(res.status).toBe(200)
  })

  it('AC-BAOCAO-01: giờ hết hạn tính theo giờ Việt Nam (qua nửa đêm UTC)', async () => {
    setNow('2026-12-29T18:30:00Z')
    const { calls } = await sendWith(reportEnv, '/baocao', ID_CHONG)
    // 30/12 01:30 VN + 7 ngày = 06/01 01:30
    expect(sentTexts(calls)[0]).toMatch(/\nLink hết hạn 06\/01 01:30$/)
  })

  it('AC-BAOCAO-01: chưa cấu hình PUBLIC_URL thì trả đúng "Chưa cấu hình báo cáo web", không có link', async () => {
    const env = { ...reportEnv, PUBLIC_URL: undefined }
    const { res, calls } = await sendWith(env, '/baocao', ID_CHONG)
    expect(res.status).toBe(200)
    expect(sentTexts(calls)).toEqual(['Chưa cấu hình báo cáo web'])
    expect(JSON.stringify(calls)).not.toContain('?t=')
  })

  it('AC-BAOCAO-18: người lạ gõ /baocao thì trả 200 và không gọi Telegram', async () => {
    const before = tg.calls.length
    const { res, calls } = await sendWith(reportEnv, '/baocao', 424242)
    expect(res.status).toBe(200)
    expect(calls).toEqual([])
    expect(tg.calls.length).toBe(before)
  })
})

describe('baocao tong ket thang 08:00 ngay 1', () => {
  useReportHarness()

  const CRON = '2027-01-01T01:00:00Z'

  async function seedDec(): Promise<void> {
    await seedBudget('tong', 15_000_000, '2026-12') // flexible 13tr < 15tr; total 18tr would wrongly exceed
    await seedBudget('chi_an_uong', 5_000_000, '2026-12') // spent 5tr = limit: exceeded
    await seedBudget('chi_di_cho', 4_000_000, '2026-12') // flexible 3tr < 4tr; with fixed 8tr would wrongly exceed
    await seedBudget('chi_xang_xe', 1_000_000, '2026-12') // spent 2tr: exceeded
    await seedBudget('chi_mua_sam', 10_000_000, '2026-12') // spent 3tr
    await put(
      { kind: 'thu', amount: 30_000_000, date: '2026-12-01', category: 'thu_luong' },
      { amount: 3_000_000, date: '2026-12-03', category: 'chi_di_cho' },
      { amount: 5_000_000, date: '2026-12-10', category: 'chi_an_uong' },
      { amount: 2_000_000, date: '2026-12-11', category: 'chi_xang_xe' },
      { amount: 3_000_000, date: '2026-12-12', category: 'chi_mua_sam' },
      // deleted: must not count
      { amount: 20_000_000, date: '2026-12-13', category: 'chi_khac', deletedAt: 5 },
    )
    await seedFixedExtra('fx-1', 'FX01', 5_000_000, '2026-12-05', 'occ-1')
  }

  async function expectedLink(): Promise<string> {
    const exp = Math.floor(Date.parse(CRON) / 1000) + 7 * 86400
    return `https://chitieu.test/?t=${exp}.${await hmac(exp)}`
  }

  it('AC-BAOCAO-16: 01:00 UTC ngày 1 gửi đúng 1 tin tổng kết 12/2026 với 3 danh mục chi nhiều nhất, số hạn mức vượt và link 7 ngày', async () => {
    await seedDec()
    const calls = await cronWith(reportEnv, CRON)
    const sent = calls.filter((c) => c.method === 'sendMessage')
    expect(sent).toHaveLength(1)
    expect(sent[0]?.params.chat_id).toBe(GROUP)
    expect(sent[0]?.params.text).toBe(
      [
        'Tổng kết 12/2026: Thu 30.000.000 ₫ · Chi 18.000.000 ₫ · Tiết kiệm 12.000.000 ₫ (40,0%)',
        'Chi nhiều nhất: Đi chợ 8.000.000 ₫ · Ăn uống 5.000.000 ₫ · Mua sắm 3.000.000 ₫',
        'Hạn mức bị vượt: 2',
        `Báo cáo: ${await expectedLink()}`,
      ].join('\n'),
    )
  })

  it('AC-BAOCAO-16: chạy lại cùng ngày không gửi thêm, cron_run ghi job tongket / 2026-12', async () => {
    await seedDec()
    expect(sentTexts(await cronWith(reportEnv, CRON))).toHaveLength(1)
    const again = await cronWith(reportEnv, CRON)
    expect(sentTexts(again).filter((t) => t.startsWith('Tổng kết'))).toEqual([])
    const later = await cronWith(reportEnv, '2027-01-01T01:30:00Z')
    expect(sentTexts(later).filter((t) => t.startsWith('Tổng kết'))).toEqual([])
    const rows = (
      await db.prepare("SELECT job, run_key FROM cron_run WHERE job = 'tongket'").all<{ job: string; run_key: string }>()
    ).results
    expect(rows).toEqual([{ job: 'tongket', run_key: '2026-12' }])
  })

  it('AC-BAOCAO-16: giờ khác hoặc ngày khác không gửi tổng kết', async () => {
    await seedDec()
    for (const iso of ['2027-01-01T02:00:00Z', '2027-01-01T00:00:00Z', '2027-01-02T01:00:00Z', '2026-12-31T01:00:00Z']) {
      const calls = await cronWith(reportEnv, iso)
      expect(sentTexts(calls).filter((t) => t.startsWith('Tổng kết')), iso).toEqual([])
    }
    const rows = await db.prepare("SELECT COUNT(*) AS n FROM cron_run WHERE job = 'tongket'").first<{ n: number }>()
    expect(rows?.n).toBe(0)
  })

  it('AC-BAOCAO-16: thu = 0 thì tỷ lệ hiện (-), ít hơn 3 danh mục thì liệt kê đủ số có', async () => {
    await put({ amount: 500_000, date: '2026-12-20', category: 'chi_di_cho' })
    const calls = await cronWith(reportEnv, CRON)
    const text = sentTexts(calls)[0] ?? ''
    const lines = text.split('\n')
    expect(lines[0]).toBe(`Tổng kết 12/2026: Thu 0 ₫ · Chi ${money(500_000)} · Tiết kiệm -500.000 ₫ (-)`)
    expect(lines[1]).toBe('Chi nhiều nhất: Đi chợ 500.000 ₫')
    expect(lines[2]).toBe('Hạn mức bị vượt: 0')
    expect(lines[3]).toBe(`Báo cáo: ${await expectedLink()}`)
  })

  it('AC-BAOCAO-16: tháng không có chi thì dòng chi nhiều nhất là dấu gạch', async () => {
    await put({ kind: 'thu', amount: 1_000_000, date: '2026-12-02', category: 'thu_luong' })
    const calls = await cronWith(reportEnv, CRON)
    const lines = (sentTexts(calls)[0] ?? '').split('\n')
    expect(lines[0]).toBe('Tổng kết 12/2026: Thu 1.000.000 ₫ · Chi 0 ₫ · Tiết kiệm 1.000.000 ₫ (100,0%)')
    expect(lines[1]).toBe('Chi nhiều nhất: -')
  })

  it('AC-BAOCAO-16: link trong tin tổng kết dùng được ở API báo cáo', async () => {
    await seedDec()
    const calls = await cronWith(reportEnv, CRON)
    const m = /\?t=(\S+)/.exec(sentTexts(calls)[0] ?? '')
    expect(m).not.toBeNull()
    setNow('2027-01-02T00:00:00Z')
    const { res } = await api('/months/2026-12', { token: m?.[1] ?? '' })
    expect(res.status).toBe(200)
  })
})
