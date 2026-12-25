import * as fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setNow, startTelegram } from '../ghichi/helpers'
import { runScript, SCRIPT_START } from './helpers'
import type { Actor, Op, PressAct } from './helpers'

// Property-based checks over random update sequences. Each webhook call costs several D1 queries (~66 ms
// each on WSL), so the runs are few and the sequences short; the seed is fixed so a failure replays.
const SEED = 20260116
const TEXTS = [
  'rau 30k',
  'thịt 50k',
  'xăng 80k',
  'cà phê 25k',
  'thưởng 5tr',
  'nhận tiền freelance 3tr',
  'tối nay ăn gì anh',
  'rau 0k',
  '/homnay',
  '/thang',
  '/sodu',
  '/hanmuc',
  '/hanmuc di cho 3tr',
  '/codinh',
  '/tim rau',
]
const ACTS: PressAct[] = ['save', 'save', 'save', 'cancel', 'who', 'cat', 'date', 'who:vo', 'cat:chi_y_te', 'date:1']

const members = fc.constantFrom<Actor>('chong', 'vo')
const anyone = fc.constantFrom<Actor>('chong', 'vo', 'chong', 'vo', 'la', 'chatla')

function opArb(by: fc.Arbitrary<Actor>): fc.Arbitrary<Op> {
  return fc.oneof(
    { weight: 6, arbitrary: fc.record({ t: fc.constant('text' as const), text: fc.constantFrom(...TEXTS), by }) },
    {
      weight: 6,
      arbitrary: fc.record({
        t: fc.constant('press' as const),
        card: fc.integer({ min: 0, max: 2 }),
        act: fc.constantFrom(...ACTS),
        by,
      }),
    },
    { weight: 1, arbitrary: fc.record({ t: fc.constant('paid' as const), by }) },
    { weight: 1, arbitrary: fc.constant<Op>({ t: 'cron' }) },
    // 4 and 11 minutes: no sum of them is exactly 10 minutes, so a card is never on the expiry instant
    { weight: 2, arbitrary: fc.record({ t: fc.constant('advance' as const), min: fc.constantFrom(4, 11) }) },
  )
}
const script = (by: fc.Arbitrary<Actor>): fc.Arbitrary<Op[]> => fc.array(opArb(by), { minLength: 3, maxLength: 8 })
const params = (numRuns: number): fc.Parameters<[Op[]]> => ({ numRuns, seed: SEED, endOnFailure: true })

describe('inv: chuỗi update ngẫu nhiên qua webhook', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    setNow(SCRIPT_START)
    startTelegram()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('AC-INV-05: số giao dịch mới = số lần bấm Lưu / Đã trả thành công lần đầu còn hạn; không đường nào khác tạo giao dịch', async () => {
    let totalSaves = 0
    let totalScripts = 0
    await fc.assert(
      fc.asyncProperty(script(anyone), async (ops) => {
        const out = await runScript(ops)
        totalSaves += out.modelSaves
        totalScripts++
        expect(out.txns).toBe(out.modelSaves)
        // every transaction is traceable to a confirmation: a saved draft or a paid fixed occurrence
        return true
      }),
      params(8),
    )
    expect(totalScripts).toBeGreaterThan(0)
    expect(totalSaves, 'các chuỗi sinh ra phải có ít nhất một lần lưu thành công').toBeGreaterThan(0)
  }, 300_000)

  it('AC-INV-05: một chuỗi cố định gồm hết hạn, huỷ, bấm đúp, người lạ và Đã trả cho đúng số giao dịch dự đoán', async () => {
    const ops: Op[] = [
      { t: 'text', text: 'rau 30k', by: 'chong' }, // card 0
      { t: 'text', text: 'thịt 50k', by: 'vo' }, // card 1
      { t: 'text', text: 'thưởng 5tr', by: 'chong' }, // card 2
      { t: 'press', card: 0, act: 'save', by: 'la' }, // người lạ: không lưu
      { t: 'press', card: 0, act: 'save', by: 'vo' }, // lưu #1
      { t: 'press', card: 0, act: 'save', by: 'chong' }, // bấm lại: không thêm
      { t: 'press', card: 1, act: 'cancel', by: 'chong' }, // huỷ
      { t: 'press', card: 1, act: 'save', by: 'chong' }, // đã huỷ: không lưu
      { t: 'cron' }, // tạo nhắc khoản cố định
      { t: 'paid', by: 'vo' }, // lưu #2
      { t: 'paid', by: 'chong' }, // bấm lại: không thêm
      { t: 'advance', min: 11 }, // card 2 hết hạn
      { t: 'press', card: 2, act: 'save', by: 'chong' }, // hết hạn: không lưu
    ]
    const out = await runScript(ops)
    expect(out.modelSaves).toBe(2)
    expect(out.txns).toBe(2)
  }, 120_000)

  it('AC-INV-06: phát chuỗi một lần và phát lại với mỗi update lặp 1-3 lần (cùng update_id) cho cùng D1 (trừ processed_update) và cùng tin Telegram', async () => {
    let compared = 0
    await fc.assert(
      fc.asyncProperty(
        script(members),
        fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 8, maxLength: 8 }),
        async (ops, dups) => {
          const once = await runScript(ops)
          const repeated = await runScript(ops, { dup: dups })
          expect(repeated.state).toBe(once.state)
          expect(repeated.sent).toBe(once.sent)
          expect(repeated.txns).toBe(once.txns)
          compared += once.calls.length
          return true
        },
      ),
      { numRuns: 5, seed: SEED, endOnFailure: true },
    )
    expect(compared, 'các chuỗi sinh ra phải có tin gửi đi để so sánh').toBeGreaterThan(0)
  }, 400_000)

  it('AC-INV-06: chuỗi cố định có lưu, đổi người, huỷ và Đã trả; mỗi update lặp đủ 3 lần cho kết quả giống hệt', async () => {
    const ops: Op[] = [
      { t: 'text', text: 'rau 30k', by: 'chong' },
      { t: 'press', card: 0, act: 'who:vo', by: 'vo' },
      { t: 'press', card: 0, act: 'save', by: 'vo' },
      { t: 'text', text: '/hanmuc di cho 3tr', by: 'chong' },
      { t: 'text', text: 'thịt 50k', by: 'vo' },
      { t: 'press', card: 1, act: 'cancel', by: 'vo' },
      { t: 'cron' },
      { t: 'paid', by: 'chong' },
    ]
    const once = await runScript(ops)
    const thrice = await runScript(ops, { dup: ops.map(() => 3) })
    expect(once.txns).toBe(2)
    expect(thrice.state).toBe(once.state)
    expect(thrice.sent).toBe(once.sent)
  }, 120_000)

  it('AC-INV-13: chuỗi có xen tin và nút bấm của người lạ / chat lạ cho cùng D1 nghiệp vụ và cùng tin Telegram như chuỗi đã loại các update đó', async () => {
    let strangers = 0
    await fc.assert(
      fc.asyncProperty(script(anyone), async (ops) => {
        const isStranger = (op: Op): boolean => 'by' in op && (op.by === 'la' || op.by === 'chatla')
        strangers += ops.filter(isStranger).length
        const full = await runScript(ops)
        const clean = await runScript(ops, { skip: isStranger })
        expect(full.state).toBe(clean.state)
        expect(full.sent).toBe(clean.sent)
        expect(full.txns).toBe(clean.txns)
        return true
      }),
      { numRuns: 5, seed: SEED, endOnFailure: true },
    )
    expect(strangers, 'các chuỗi sinh ra phải có update của người lạ').toBeGreaterThan(0)
  }, 400_000)

  it('AC-INV-13: chuỗi cố định, người lạ nhắn ghi chi, bấm Lưu vào thẻ thật, gõ lệnh sửa số liệu và bấm Đã trả không để lại dấu vết', async () => {
    const stranger: Op[] = [
      { t: 'text', text: 'rau 99k', by: 'la' },
      { t: 'text', text: '/hanmuc tong 1tr', by: 'la' },
      { t: 'text', text: '/sodu dauky 1tr 01/01/2026', by: 'la' },
      { t: 'text', text: 'rau 77k', by: 'chatla' },
      { t: 'press', card: 0, act: 'save', by: 'la' },
      { t: 'press', card: 0, act: 'cancel', by: 'chatla' },
      { t: 'paid', by: 'la' },
    ]
    const real: Op[] = [
      { t: 'text', text: 'rau 30k', by: 'chong' },
      { t: 'cron' },
      { t: 'press', card: 0, act: 'who:vo', by: 'vo' },
      { t: 'press', card: 0, act: 'save', by: 'vo' },
      { t: 'paid', by: 'chong' },
    ]
    // interleave: a stranger update after every real one, the stranger presses aimed at the real card
    const mixed: Op[] = []
    real.forEach((op, i) => {
      mixed.push(op)
      const s = stranger[i]
      if (s) mixed.push(s)
    })
    mixed.push(...stranger.slice(real.length))
    const isStranger = (op: Op): boolean => 'by' in op && (op.by === 'la' || op.by === 'chatla')
    const full = await runScript(mixed)
    const clean = await runScript(mixed, { skip: isStranger })
    expect(clean.txns).toBe(2)
    expect(full.txns).toBe(2)
    expect(full.state).toBe(clean.state)
    expect(full.sent).toBe(clean.sent)
  }, 120_000)
})
