import { afterEach, describe, expect, it, vi } from 'vitest'
import cases from '../fixtures/parser-cases.json'
import seedSql from '../../migrations/0003_seed_categories.sql?raw'
import { parse, type ParseContext, type ParsedItem } from '../../src/features/parser/parse'

type Kind = 'chi' | 'thu'
type ConfKey = 'amount' | 'kind' | 'spender' | 'date' | 'category'

interface ExpectedItem {
  amount?: number | null
  kind?: Kind
  spenderId?: string
  date?: string
  categoryId?: string
  note?: string
  conf?: Partial<Record<ConfKey, [number, number]>>
}
interface FixtureCase {
  id: string
  text: string
  tags: string[]
  sender?: string
  now?: string
  expect: ExpectedItem[]
}

const fixture = (cases as unknown as { cases: FixtureCase[] }).cases

const CHONG = 'm-chong'
const VO = 'm-vo'
// Wed 16/12/2026 10:00 Vietnam time
const NOW = Date.parse('2026-12-16T03:00:00Z')

// Keyword rows are read from the seed migration itself (lower case, no diacritics).
function parseSeedKeywords(sql: string): Array<{ keyword: string; categoryId: string }> {
  const insert = sql.split('INSERT INTO category_keyword')[1]?.split('INSERT INTO')[0] ?? ''
  return [...insert.matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)].map((m) => ({
    keyword: m[1] as string,
    categoryId: m[2] as string,
  }))
}
const SEED_KEYWORDS = parseSeedKeywords(seedSql)

function makeCtx(overrides: Partial<ParseContext> = {}): ParseContext {
  return {
    now: NOW,
    senderId: VO,
    aliases: [
      { alias: 'chồng', spenderId: CHONG },
      { alias: 'anh', spenderId: CHONG },
      { alias: 'ck', spenderId: CHONG },
      { alias: 'bố', spenderId: CHONG },
      { alias: 'vợ', spenderId: VO },
      { alias: 'em', spenderId: VO },
      { alias: 'vk', spenderId: VO },
      { alias: 'mẹ', spenderId: VO },
    ],
    keywords: SEED_KEYWORDS.map(({ keyword, categoryId }) => ({
      keyword,
      categoryId,
      kind: (categoryId.startsWith('thu_') ? 'thu' : 'chi') as Kind,
    })),
    fallbackCategoryId: { chi: 'chi_khac', thu: 'thu_khac' },
    ...overrides,
  }
}

function one(text: string, ctx: ParseContext = makeCtx()): ParsedItem {
  const items = parse(text, ctx)
  expect(items, `"${text}" phải ra đúng 1 khoản`).toHaveLength(1)
  return items[0] as ParsedItem
}

describe('parser', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('AC-PARSER-01: nhận đúng số tiền các dạng 50k, nghìn, 1tr2, 1,5 triệu, 200.000, lít, củ, cành, không dấu', () => {
    const table: Array<[string, number]> = [
      ['50k', 50000],
      ['50 nghìn', 50000],
      ['50 ngàn', 50000],
      ['1tr2', 1200000],
      ['1tr250', 1250000],
      ['1,5 triệu', 1500000],
      ['1.5tr', 1500000],
      ['200.000', 200000],
      ['200,000', 200000],
      ['2 lít', 2000000],
      ['2 củ', 2000000],
      ['500 cành', 500000],
      ['1 triệu rưỡi', 1500000],
      ['50 nghin', 50000],
      ['2 cu', 2000000],
    ]
    for (const [text, amount] of table) {
      for (const sentence of [text, `mua đồ ${text}`]) {
        const item = one(sentence)
        expect(item.amount, sentence).toBe(amount)
        expect(item.confidence.amount, sentence).toBeGreaterThanOrEqual(0.9)
      }
    }
  })

  it('AC-PARSER-01: nhiều số trong câu thì lấy số có đơn vị cuối cùng, số lớn quá mức là không hợp lệ', () => {
    const chai = one('mua 2 chai sữa 50k')
    expect(chai.amount).toBe(50000)
    expect(chai.confidence.amount).toBeGreaterThanOrEqual(0.9)
    expect(one('mua 3 quả trứng 30k').amount).toBe(30000)

    const lit = one('đổ 2 lít xăng 50k')
    expect(lit.amount).toBe(50000)
    expect(lit.confidence.amount).toBeLessThanOrEqual(0.6)

    expect(one('rau 1tr rưỡi').amount).toBe(1500000)
    expect(one('cafe 50000đ').amount).toBe(50000)

    for (const text of ['rau 99999999999999999999k', 'rau 2000tr']) {
      const item = one(text)
      expect(item.amount, text).toBeNull()
      expect(item.confidence.amount, text).toBe(0)
    }
  })

  it('AC-PARSER-02: số không đơn vị nhỏ hơn 1000 nhân 1000 với confidence thấp, số lớn giữ nguyên', () => {
    const small = one('rau 30')
    expect(small.amount).toBe(30000)
    expect(small.confidence.amount).toBeLessThan(0.6)

    const big = one('điện 850000')
    expect(big.amount).toBe(850000)
    expect(big.confidence.amount).toBeGreaterThanOrEqual(0.9)
  })

  it('AC-PARSER-03: câu thiếu hoặc sai số tiền cho amount null, confidence 0, không ném lỗi', () => {
    for (const text of ['mua rau', 'rau k', 'rau 0k']) {
      let items: ParsedItem[] = []
      expect(() => {
        items = parse(text, makeCtx())
      }, text).not.toThrow()
      expect(items, text).toHaveLength(1)
      const item = items[0] as ParsedItem
      expect(item.amount, text).toBeNull()
      expect(item.confidence.amount, text).toBe(0)
    }
    expect(parse('', makeCtx())).toEqual([])
    expect(parse('   \n  ', makeCtx())).toEqual([])
  })

  it('AC-PARSER-04: từ lương, thưởng, nhận, được trả, thu (có dấu, không dấu, hoa thường) là thu; còn lại chi; "trả lương" là chi', () => {
    for (const text of [
      'lương 15tr', 'thưởng 3tr', 'nhận 2tr', 'được trả 2tr', 'thu 500k',
      'luong 15tr', 'thuong 3tr', 'nhan 2tr', 'duoc tra 2tr', 'THU 500k', 'LƯƠNG 15tr', 'Nhận 2tr',
    ]) {
      const item = one(text)
      expect(item.kind, text).toBe('thu')
      expect(item.confidence.kind, text).toBeGreaterThanOrEqual(0.9)
    }
    for (const text of ['đi chợ 100k', 'thuốc 50k', 'rau 30k', 'trả lương osin 5tr']) {
      expect(one(text).kind, text).toBe('chi')
    }
  })

  it('AC-PARSER-05: người chi theo bí danh nguyên từ, mặc định là người gửi', () => {
    const a = one('ck đổ xăng 200k')
    expect(a.spenderId).toBe(CHONG)
    expect(a.confidence.spender).toBeGreaterThanOrEqual(0.9)

    expect(one('CHONG an sang 40k').spenderId).toBe(CHONG)

    const c = one('đi chợ 100k')
    expect(c.spenderId).toBe(VO)
    expect(c.confidence.spender).toBeLessThan(0.6)

    // whole words only: "em" is not inside "kem", "bố" is not "bò"
    const kem = one('kem 30k', makeCtx({ senderId: CHONG }))
    expect(kem.spenderId).toBe(CHONG)
    expect(kem.confidence.spender).toBeLessThan(0.6)
    const bo = one('bò 200k')
    expect(bo.spenderId).toBe(VO)
    expect(bo.confidence.spender).toBeLessThan(0.6)

    // alias of the other member wins over the sender
    expect(one('em mua rau 50k', makeCtx({ senderId: CHONG })).spenderId).toBe(VO)
  })

  it('AC-PARSER-06: ngày theo giờ Việt Nam, năm trước cho ngày tương lai, ranh giới 23:30', () => {
    const table: Array<[string, string]> = [
      ['rau 30k hôm nay', '2026-12-16'],
      ['rau 30k hôm qua', '2026-12-15'],
      ['rau 30k hôm kia', '2026-12-14'],
      ['rau 30k tối qua', '2026-12-15'],
      ['rau 30k thứ 2 tuần trước', '2026-12-07'],
      ['rau 30k 15/12', '2026-12-15'],
      ['rau 30k', '2026-12-16'],
      ['rau 30k 20/12', '2025-12-20'],
    ]
    for (const [text, date] of table) {
      expect(one(text).date, text).toBe(date)
    }
    expect(one('rau 30k hôm qua').confidence.date).toBeGreaterThanOrEqual(0.9)
    expect(one('rau 30k').confidence.date).toBeLessThan(0.9)

    const lateNight = makeCtx({ now: Date.parse('2026-12-16T16:30:00Z') }) // 23:30 on 16/12 in VN
    expect(one('rau 30k hôm nay', lateNight).date).toBe('2026-12-16')
    expect(one('rau 30k', lateNight).date).toBe('2026-12-16')
  })

  it('AC-PARSER-06: từ "ngày", năm 2 chữ số, cụm ngày không hiểu được cho confidence thấp', () => {
    const ngay = one('rau 30k ngày 15/12')
    expect(ngay.date).toBe('2026-12-15')
    expect(ngay.note).toBe('rau')
    expect(one('rau 30k 15/12/26').date).toBe('2026-12-15')
    expect(one('rau 30k 25/12/25').date).toBe('2025-12-25')

    for (const text of ['xăng 200k tuần trước', 'rau 30k tháng trước', 'rau thứ 2 30k', 'rau 30k hôm trước']) {
      const item = one(text)
      expect(item.date, text).toBe('2026-12-16')
      expect(item.confidence.date, text).toBeLessThan(0.5)
    }
    expect(one('rau thứ 2 30k').amount).toBe(30000)
  })

  it('AC-PARSER-07: danh mục theo từ khoá, không khớp thì Khác với confidence thấp', () => {
    const table: Array<[string, string]> = [
      ['Rau 30k', 'chi_di_cho'],
      ['do xang 200k', 'chi_xang_xe'],
      ['mua thuoc 50k', 'chi_y_te'],
    ]
    for (const [text, categoryId] of table) {
      const item = one(text)
      expect(item.categoryId, text).toBe(categoryId)
      expect(item.confidence.category, text).toBeGreaterThanOrEqual(0.8)
    }
    const other = one('linh tinh 20k')
    expect(other.categoryId).toBe('chi_khac')
    expect(other.confidence.category).toBeLessThan(0.5)
  })

  it('AC-PARSER-08: tách nhiều khoản, mỗi khoản có người chi, danh mục, ngày riêng, không tách nhầm số', () => {
    const three = parse('rau 30k, thịt 120k, ck xăng 80k', makeCtx())
    expect(three).toHaveLength(3)
    expect(three.map((i) => i.spenderId)).toEqual([VO, VO, CHONG])
    expect(three.map((i) => i.categoryId)).toEqual(['chi_di_cho', 'chi_di_cho', 'chi_xang_xe'])
    expect(three.map((i) => i.amount)).toEqual([30000, 120000, 80000])

    const two = parse('rau 30k và thịt 120k', makeCtx())
    expect(two.map((i) => i.amount)).toEqual([30000, 120000])

    const lines = ['cơm 50k', 'xăng 100k', 'thuốc 70k', 'ck rau 30k']
    const multi = parse(lines.join('\n'), makeCtx())
    expect(multi).toHaveLength(lines.length)
    expect(multi.map((i) => i.spenderId)).toEqual([VO, VO, VO, CHONG])

    expect(one('tiền điện 1.200.000').amount).toBe(1200000)
    expect(one('thịt 1,5 triệu').amount).toBe(1500000)

    const mixed = parse('cà phê 30k hôm qua, cơm 50k', makeCtx())
    expect(mixed.map((i) => i.date)).toEqual(['2026-12-15', '2026-12-16'])

    const swap = parse('ck xăng 80k, rau 30k', makeCtx())
    expect(swap.map((i) => i.spenderId)).toEqual([CHONG, VO])
  })

  it('AC-PARSER-08: "và" chỉ tách khi cả hai vế có chữ số', () => {
    const joint = parse('ck và em ăn phở 100k', makeCtx())
    expect(joint).toHaveLength(1)
    expect((joint[0] as ParsedItem).amount).toBe(100000)
    expect((joint[0] as ParsedItem).spenderId).toBe(CHONG)
    expect(parse('rau 30k và thịt 120k', makeCtx())).toHaveLength(2)
  })

  it('AC-PARSER-09: ghi chú là phần chữ còn lại sau khi bỏ số tiền, bí danh, từ chỉ ngày, giữ dấu như người dùng gõ', () => {
    expect(one('ck đổ xăng 200k hôm qua').note).toBe('đổ xăng')
    expect(one('Rau 30k').note).toBe('Rau')
  })

  it('AC-PARSER-10: hàm thuần, 100 lần ra kết quả giống hệt dù đồng hồ đổi và fetch bị chặn', () => {
    const text = 'ck đổ xăng 200k hôm qua, rau 30k\nlương 15tr'
    const ctx = makeCtx()
    const ctxBefore = JSON.stringify(ctx)
    const fetchMock = vi.fn(() => {
      throw new Error('parse không được gọi mạng')
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers()

    const baseline = parse(text, ctx)
    expect(baseline).toHaveLength(3)
    const results: ParsedItem[][] = []
    for (let i = 0; i < 100; i++) {
      vi.setSystemTime(new Date(Date.UTC(2020, 0, 1) + i * 37 * 86_400_000 + i * 12_345_678))
      results.push(parse(text, ctx))
    }
    expect(results).toHaveLength(100)
    for (const r of results) expect(r).toEqual(baseline)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(JSON.stringify(ctx)).toBe(ctxBefore)
  })

  it('AC-PARSER-11: từ khoá trong ctx đọc đủ từ file seed SQL', () => {
    expect(SEED_KEYWORDS).toHaveLength(81)
    expect(SEED_KEYWORDS).toContainEqual({ keyword: 'do xang', categoryId: 'chi_xang_xe' })
    expect(SEED_KEYWORDS).toContainEqual({ keyword: 'chung khoan', categoryId: 'thu_dau_tu' })
  })

  it('AC-PARSER-11: bộ ≥ 60 câu mẫu, mọi trường đã ghi đều khớp, đủ nhóm câu', () => {
    const count = (tag: string) => fixture.filter((c) => c.tags.includes(tag)).length
    expect(fixture.length).toBeGreaterThanOrEqual(60)
    expect(new Set(fixture.map((c) => c.id)).size).toBe(fixture.length)
    expect(count('khong-dau')).toBeGreaterThanOrEqual(10)
    expect(count('nhieu-khoan')).toBeGreaterThanOrEqual(8)
    expect(count('mo-ho')).toBeGreaterThanOrEqual(8)
    for (const tag of ['viet-tat', 'thu-nhap', 'co-ngay']) {
      expect(count(tag), tag).toBeGreaterThan(0)
    }

    const failures: string[] = []
    for (const c of fixture) {
      expect(c.expect.length, `${c.id} thiếu kết quả mong đợi`).toBeGreaterThan(0)
      if (c.tags.includes('mo-ho')) {
        const lowConf = c.expect.some((e) => Object.values(e.conf ?? {}).some(([, hi]) => hi < 0.6))
        expect(lowConf, `${c.id}: câu mơ hồ phải ghi kỳ vọng confidence thấp`).toBe(true)
      }
      const ctx = makeCtx({
        senderId: c.sender ?? VO,
        now: c.now ? Date.parse(c.now) : NOW,
      })
      const got = parse(c.text, ctx)
      if (got.length !== c.expect.length) {
        failures.push(`${c.id} "${c.text}": số khoản ${got.length}, mong đợi ${c.expect.length}`)
        continue
      }
      c.expect.forEach((exp, idx) => {
        const item = got[idx] as ParsedItem
        const where = `${c.id} "${c.text}" #${idx}`
        for (const key of ['amount', 'kind', 'spenderId', 'date', 'categoryId', 'note'] as const) {
          if (key in exp && item[key] !== exp[key]) {
            failures.push(`${where}: ${key} = ${JSON.stringify(item[key])}, mong đợi ${JSON.stringify(exp[key])}`)
          }
        }
        for (const [key, range] of Object.entries(exp.conf ?? {}) as Array<[ConfKey, [number, number]]>) {
          const v = item.confidence[key]
          if (!(v >= range[0] && v <= range[1])) {
            failures.push(`${where}: confidence.${key} = ${v}, mong đợi trong [${range[0]}, ${range[1]}]`)
          }
        }
      })
    }
    expect(failures).toEqual([])
  })
})
