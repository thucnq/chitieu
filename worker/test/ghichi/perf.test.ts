import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cardCalls, db, ensureMembers, post, resetDb, startTelegram, tg } from './helpers'

const SENTENCES = [
  'rau 30k',
  'thịt 120k',
  'xăng 80k',
  'cà phê 45k',
  'phở 60k',
  'grab 70k',
  'gạo 250k',
  'thuốc 90k',
  'tiền điện 500k',
  'wifi 220k',
  'sữa bột 450k',
  'đồ chơi 150k',
  'quần áo 300k',
  'shopee 199k',
  'ck xăng 100k',
  'vk đi chợ 200k',
  'lương 20tr',
  'thưởng 5tr',
  'bún 40k',
  'trứng 35k',
]

describe('ghichi perf', () => {
  beforeEach(async () => {
    await resetDb()
    startTelegram()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('AC-GHICHI-17: 20 câu đơn giản với 10.000 giao dịch trong D1, p95 < 800 ms', async () => {
    await ensureMembers()
    const stmt = db.prepare(
      `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, created_at, updated_at)
       VALUES (?, ?, 'chi', ?, 'chi_di_cho', '1001', '1002', ?, 0, 0)`,
    )
    const all = Array.from({ length: 10000 }, (_, i) =>
      stmt.bind(
        `perf-${i}`,
        i.toString(36).padStart(4, '0'),
        1000 + i,
        `2026-0${(i % 9) + 1}-1${i % 9}`,
      ),
    )
    for (let i = 0; i < all.length; i += 500) await db.batch(all.slice(i, i + 500))

    const times: number[] = []
    for (let i = 0; i < SENTENCES.length; i++) {
      const start = performance.now()
      const res = await post({
        update_id: 900000 + i,
        message: {
          message_id: 7000 + i,
          date: Math.floor(Date.now() / 1000),
          chat: { id: -100123, type: 'supergroup' },
          from: { id: i % 2 === 0 ? 1001 : 1002, is_bot: false, first_name: 'A' },
          text: SENTENCES[i],
        },
      })
      times.push(performance.now() - start)
      expect(res.status).toBe(200)
    }
    expect(cardCalls(tg.calls).length).toBe(SENTENCES.length)
    const sorted = [...times].sort((a, b) => a - b)
    const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1]!
    expect(p95).toBeLessThan(800)
  }, 120000)
})
