import { describe, expect, it } from 'vitest'
import { cronWith, month, txns } from '../baocao/helpers'
import { occurrences, seedTemplate } from '../codinh/helpers'
import {
  CHONG,
  db,
  ensureMembers,
  makeCard,
  pressCb,
  rows,
  setNow,
  testEnv,
  useHarness,
} from '../ghichi/helpers'
import { listKeys, clearBucket } from '../saoluu/helpers'
import { ask, clearAll } from './helpers'

interface Saved {
  code: string
  date: string
}

async function save(text: string, iso: string): Promise<Saved> {
  setNow(iso)
  const card = await makeCard(text, CHONG)
  await pressCb(card.messageId, `d:${card.draftId}:save`, CHONG)
  const t = await db.prepare('SELECT short_code, txn_date FROM txn ORDER BY created_at DESC, rowid DESC LIMIT 1').first<{ short_code: string; txn_date: string }>()
  return { code: t?.short_code ?? '', date: t?.txn_date ?? '' }
}

describe('inv: ngày theo giờ VN', () => {
  useHarness('2025-12-31T16:59:59Z')

  it('AC-INV-10: giao dịch lúc 16:59:59 UTC và 17:00:00 UTC cùng ngày UTC thuộc hai ngày VN khác nhau ở parser, /homnay, /tuan, /thang, hạn mức, báo cáo; 17:00 UTC 31/12 thuộc tháng 01 năm sau', async () => {
    await clearAll()
    await ensureMembers()
    const A = '2025-12-31T16:59:59Z'
    const B = '2025-12-31T17:00:00Z'

    // parser / lưu: ngày mặc định của thẻ là ngày VN
    const a = await save('rau 30k', A)
    const b = await save('thịt 50k', B)
    expect(a.date).toBe('2025-12-31')
    expect(b.date).toBe('2026-01-01')

    // hạn mức: tháng hiệu lực theo ngày VN
    setNow(A)
    await ask('/hanmuc di cho 3tr')
    setNow(B)
    await ask('/hanmuc an uong 1tr')
    const budgets = await rows<{ scope: string; effective_month: string }>('SELECT scope, effective_month FROM budget ORDER BY created_at, rowid')
    expect(budgets.map((x) => `${x.scope}:${x.effective_month}`)).toEqual(['chi_di_cho:2025-12', 'chi_an_uong:2026-01'])

    // /homnay
    setNow(A)
    const h1 = await ask('/homnay')
    expect(h1.text).toContain('Hôm nay 31/12/2025:')
    expect(h1.text).toContain(a.code)
    expect(h1.text).not.toContain(b.code)
    setNow(B)
    const h2 = await ask('/homnay')
    expect(h2.text).toContain('Hôm nay 01/01/2026:')
    expect(h2.text).toContain(b.code)
    expect(h2.text).not.toContain(a.code)

    // /thang: tháng 12/2025 và tháng 01/2026
    setNow(A)
    const t1 = await ask('/thang')
    expect(t1.text.startsWith('Tháng 12/2025:')).toBe(true)
    expect(t1.text).toContain('Chi: 30.000 ₫')
    setNow(B)
    const t2 = await ask('/thang')
    expect(t2.text.startsWith('Tháng 01/2026:')).toBe(true)
    expect(t2.text).toContain('Chi: 50.000 ₫')
    expect((await ask('/thang 12/2025')).text).toContain('Chi: 30.000 ₫')

    // báo cáo: mỗi giao dịch ở đúng tháng và đúng ngày
    const dec = await month('2025-12')
    const jan = await month('2026-01')
    expect(dec.expense).toBe(30_000)
    expect(jan.expense).toBe(50_000)
    expect(dec.byDay.find((d) => d.date === '2025-12-31')?.expense).toBe(30_000)
    expect(jan.byDay.find((d) => d.date === '2026-01-01')?.expense).toBe(50_000)
    expect((await txns('2025-12')).items.map((r) => r.shortCode)).toEqual([a.code])
    expect((await txns('2026-01')).items.map((r) => r.shortCode)).toEqual([b.code])
    // hạn mức theo tháng: Đi chợ chỉ có hạn mức từ 12/2025 (kế thừa sang 01/2026), chi 30k thuộc tháng 12
    expect(dec.budgets.find((x) => x.scope === 'chi_di_cho')?.spent).toBe(30_000)
    expect(jan.budgets.find((x) => x.scope === 'chi_di_cho')?.spent).toBe(50_000)
  }, 120_000)

  it('AC-INV-10: /tuan đổi tuần đúng lúc 17:00 UTC Chủ nhật (thứ Hai 05/01/2026 theo giờ VN)', async () => {
    await clearAll()
    await ensureMembers()
    const sun = await save('rau 30k', '2026-01-04T16:59:59Z') // Chủ nhật 23:59:59 VN
    const mon = await save('thịt 50k', '2026-01-04T17:00:00Z') // thứ Hai 00:00:00 VN
    expect(sun.date).toBe('2026-01-04')
    expect(mon.date).toBe('2026-01-05')
    setNow('2026-01-04T16:59:59Z')
    const w1 = await ask('/tuan')
    expect(w1.text).toContain('Tuần 29/12 - 04/01/2026:')
    expect(w1.text).toContain('Chi: 30.000 ₫')
    setNow('2026-01-04T17:00:00Z')
    const w2 = await ask('/tuan')
    expect(w2.text).toContain('Tuần 05/01 - 11/01/2026:')
    expect(w2.text).toContain('Chi: 50.000 ₫')
    expect(w2.text).not.toContain('30.000')
  }, 120_000)

  it('AC-INV-10: cron tính ngày VN: 17:00 UTC 31/12 không phải giờ chạy, 00:00 UTC 01/01 tạo khoản cố định ngày 01/01/2026; sao lưu 20:00 UTC 31/12 ghi vào thư mục ngày VN 01/01/2026', async () => {
    await clearAll()
    await ensureMembers()
    await clearBucket()
    await seedTemplate({ id: 'tpl-1st', code: 'T1ST', name: 'Tiền học', day: 1, amount: 2_000_000, firstMonth: '2026-01' })

    const early = await cronWith(testEnv, '2025-12-31T00:00:00Z')
    expect(early.filter((c) => c.method === 'sendMessage')).toHaveLength(0)
    expect(await occurrences()).toHaveLength(0)
    const edge = await cronWith(testEnv, '2025-12-31T17:00:00Z')
    expect(edge.filter((c) => c.method === 'sendMessage')).toHaveLength(0)
    expect(await occurrences()).toHaveLength(0)

    const calls = await cronWith(testEnv, '2026-01-01T00:00:00Z')
    expect(calls.filter((c) => c.method === 'sendMessage')).toHaveLength(1)
    const occ = await occurrences()
    expect(occ).toHaveLength(1)
    expect(occ[0]).toMatchObject({ month: '2026-01', due_date: '2026-01-01', status: 'cho' })

    await cronWith(testEnv, '2025-12-31T20:00:00Z') // 03:00 ngày 01/01/2026 giờ VN
    const keys = await listKeys('backup/')
    expect(keys.length).toBeGreaterThan(0)
    expect(keys.every((k) => k.startsWith('backup/2026-01-01/')), keys.join(',')).toBe(true)
  }, 120_000)
})
