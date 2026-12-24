import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReportPage } from './ReportPage'

const EXPIRED = 'Link đã hết hạn, gõ /baocao trong nhóm để lấy link mới'

interface Row {
  id: string
  shortCode: string
  kind: 'chi' | 'thu'
  amount: number
  categoryId: string
  categoryName: string
  spender: 'chong' | 'vo'
  spenderName: string
  enteredBy: 'chong' | 'vo'
  date: string
  note: string | null
  fixed: boolean
  createdAt: number
}

function row(over: Partial<Row> = {}): Row {
  return {
    id: 'id-1',
    shortCode: 'a001',
    kind: 'chi',
    amount: 8_000_000,
    categoryId: 'chi_di_cho',
    categoryName: 'Đi chợ',
    spender: 'chong',
    spenderName: 'Chồng',
    enteredBy: 'chong',
    date: '2026-12-10',
    note: 'siêu thị',
    fixed: false,
    createdAt: 1_000,
    ...over,
  }
}

/** A full MonthReport per docs/api/openapi.yaml (December 2026, thu 30tr, chi 18tr). */
function report(over: Record<string, unknown> = {}): Record<string, unknown> {
  const byDay = Array.from({ length: 31 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, '0')}`,
    expense: i === 9 ? 18_000_000 : 0,
    cumulative: i >= 9 ? 18_000_000 : 0,
    budgetCumulative: null,
  }))
  return {
    month: '2026-12',
    asOfDate: '2026-12-16',
    income: 30_000_000,
    expense: 18_000_000,
    savings: 12_000_000,
    savingsRate: 40,
    prevSavingsRate: 30,
    savingsRateDelta: 10,
    balance: 29_000_000,
    openingBalanceSet: true,
    expenseFixed: 5_000_000,
    expenseFlexible: 13_000_000,
    budgets: [
      {
        scope: 'chi_di_cho',
        categoryId: 'chi_di_cho',
        name: 'Đi chợ',
        amount: 10_000_000,
        spent: 8_000_000,
        percent: 80,
        pace: 1.55,
        projected: 15_500_000,
        color: 'do',
      },
    ],
    expenseByCategory: [
      { categoryId: 'chi_di_cho', name: 'Đi chợ', active: true, amount: 10_000_000 },
      { categoryId: 'chi_an_uong', name: 'Ăn uống', active: true, amount: 8_000_000 },
    ],
    incomeByCategory: [{ categoryId: 'thu_luong', name: 'Lương', active: true, amount: 30_000_000 }],
    expenseBySpender: [
      { role: 'chong', name: 'Chồng', amount: 10_000_000 },
      { role: 'vo', name: 'Vợ', amount: 8_000_000 },
    ],
    byDay,
    trend: [
      { month: '2026-07', income: 10_000_000, expense: 4_000_000 },
      { month: '2026-08', income: 0, expense: 0 },
      { month: '2026-09', income: 12_000_000, expense: 6_000_000 },
      { month: '2026-10', income: 11_000_000, expense: 5_000_000 },
      { month: '2026-11', income: 30_000_000, expense: 21_000_000 },
      { month: '2026-12', income: 30_000_000, expense: 18_000_000 },
    ],
    topExpenses: [row(), row({ id: 'id-2', shortCode: 'a002', amount: 5_000_000, categoryName: 'Ăn uống' })],
    ...over,
  }
}

function emptyReport(): Record<string, unknown> {
  return report({
    income: 0,
    expense: 0,
    savings: 0,
    savingsRate: null,
    prevSavingsRate: null,
    savingsRateDelta: null,
    balance: 0,
    openingBalanceSet: false,
    expenseFixed: 0,
    expenseFlexible: 0,
    budgets: [],
    expenseByCategory: [],
    incomeByCategory: [],
    expenseBySpender: [
      { role: 'chong', name: 'Chồng', amount: 0 },
      { role: 'vo', name: 'Vợ', amount: 0 },
    ],
    byDay: Array.from({ length: 31 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, '0')}`,
      expense: 0,
      cumulative: 0,
      budgetCumulative: null,
    })),
    trend: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((m) => ({
      month: m,
      income: 0,
      expense: 0,
    })),
    topExpenses: [],
  })
}

interface Call {
  url: string
  auth: string | null
}
let calls: Call[] = []

/** Stubs fetch by URL; `month` answers /api/report/months/{m}, other report endpoints answer empty pages. */
function stubApi(month: (url: string) => Response): void {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push({ url, auth: new Headers(init?.headers).get('Authorization') })
      if (/\/api\/report\/months\/[^/]+$/.test(url.split('?')[0] ?? '')) return month(url)
      if (url.includes('/transactions'))
        return Response.json({ items: [], page: 1, size: 50, total: 0, totalIncome: 0, totalExpense: 0 })
      if (url.includes('/changes')) return Response.json({ items: [], page: 1, size: 50, total: 0 })
      if (url.includes('/meta')) return Response.json({ categories: [], members: [] })
      return new Response('x', { status: 404 })
    }),
  )
}

const ok = (body: Record<string, unknown>) => (): Response => Response.json(body)
const unauthorized = (): Response =>
  new Response(JSON.stringify({ type: 'about:blank', title: 'Unauthorized', status: 401 }), {
    status: 401,
    headers: { 'Content-Type': 'application/problem+json' },
  })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
})

describe('ReportPage token', () => {
  beforeEach(() => localStorage.clear())

  it('AC-BAOCAO-02: không có token thì không gọi API và hiện cảnh báo hết hạn (role="alert")', async () => {
    stubApi(ok(report()))
    render(<ReportPage token={null} month="2026-12" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(EXPIRED)
    expect(calls).toEqual([])
  })

  it('AC-BAOCAO-02: API trả 401 thì hiện cảnh báo hết hạn (role="alert")', async () => {
    stubApi(unauthorized)
    render(<ReportPage token="123.abc" month="2026-12" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(EXPIRED)
    expect(screen.queryByRole('group', { name: 'Thu' })).not.toBeInTheDocument()
  })

  it('AC-BAOCAO-02: gửi token trong Authorization Bearer, không đưa vào URL, không ghi vào localStorage', async () => {
    stubApi(ok(report()))
    render(<ReportPage token="1781000000.sig_abc-123" month="2026-12" />)
    await screen.findByRole('group', { name: 'Thu' })
    const monthCall = calls.find((c) => c.url.includes('/api/report/months/2026-12'))
    expect(monthCall).toBeDefined()
    expect(monthCall?.auth).toBe('Bearer 1781000000.sig_abc-123')
    expect(calls.every((c) => !c.url.includes('sig_abc-123'))).toBe(true)
    expect(calls.every((c) => c.auth === 'Bearer 1781000000.sig_abc-123')).toBe(true)
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
})

describe('ReportPage hien thi', () => {
  it('AC-BAOCAO-06: các ô Thu, Chi, Tiết kiệm, Tỷ lệ tiết kiệm, Số dư quỹ có giá trị đúng; tỷ lệ 40,0% kèm chênh +10,0', async () => {
    stubApi(ok(report()))
    render(<ReportPage token="t" month="2026-12" />)
    expect(await screen.findByRole('group', { name: 'Thu' })).toHaveTextContent('30.000.000 ₫')
    expect(screen.getByRole('group', { name: 'Chi' })).toHaveTextContent('18.000.000 ₫')
    expect(screen.getByRole('group', { name: 'Tiết kiệm' })).toHaveTextContent('12.000.000 ₫')
    const rate = screen.getByRole('group', { name: 'Tỷ lệ tiết kiệm' })
    expect(rate).toHaveTextContent('40,0%')
    expect(rate).toHaveTextContent('+10,0')
    expect(rate).toHaveTextContent('30,0%')
    expect(screen.getByRole('group', { name: 'Số dư quỹ' })).toHaveTextContent('29.000.000 ₫')
  })

  it('AC-BAOCAO-06: tháng có thu = 0 thì tỷ lệ tiết kiệm hiện dấu "-"', async () => {
    stubApi(
      ok(
        report({
          income: 0,
          expense: 500_000,
          savings: -500_000,
          savingsRate: null,
          prevSavingsRate: null,
          savingsRateDelta: null,
        }),
      ),
    )
    render(<ReportPage token="t" month="2026-12" />)
    const rate = await screen.findByRole('group', { name: 'Tỷ lệ tiết kiệm' })
    expect(rate).toHaveTextContent('-')
    expect(rate).not.toHaveTextContent(/null|NaN|undefined|%/)
  })

  it('AC-BAOCAO-15: số 1250000 hiện 1.250.000 ₫ và -500000 hiện -500.000 ₫', async () => {
    stubApi(ok(report({ income: 750_000, expense: 1_250_000, savings: -500_000, savingsRate: -66.7 })))
    render(<ReportPage token="t" month="2026-12" />)
    expect(await screen.findByRole('group', { name: 'Chi' })).toHaveTextContent('1.250.000 ₫')
    expect(screen.getByRole('group', { name: 'Tiết kiệm' })).toHaveTextContent('-500.000 ₫')
    expect(screen.getByRole('group', { name: 'Tỷ lệ tiết kiệm' })).toHaveTextContent('-66,7%')
  })

  it('AC-BAOCAO-15: toàn bộ nhãn tiếng Việt, không lộ từ tiếng Anh hay giá trị thô', async () => {
    stubApi(ok(report()))
    render(<ReportPage token="t" month="2026-12" />)
    await screen.findByRole('group', { name: 'Thu' })
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/\b(Income|Expense|Savings|Balance|Loading|Budget|Total|undefined|NaN|null)\b/)
    expect(text).not.toMatch(/\d{7,}/) // money is always grouped with dots
  })

  it('AC-BAOCAO-15: bảng được bọc trong phần tử .scroll-x để không tràn ngang ở 360 px', async () => {
    stubApi(ok(report()))
    const { container } = render(<ReportPage token="t" month="2026-12" />)
    await screen.findByRole('group', { name: 'Thu' })
    for (const table of Array.from(container.querySelectorAll('table'))) {
      expect(table.closest('.scroll-x'), 'table must sit inside .scroll-x').not.toBeNull()
    }
  })

  it('AC-BAOCAO-14: tháng không có dữ liệu hiện "Chưa có dữ liệu tháng này"', async () => {
    stubApi(ok(emptyReport()))
    render(<ReportPage token="t" month="2026-12" />)
    expect(await screen.findByText('Chưa có dữ liệu tháng này')).toBeInTheDocument()
  })

  it('AC-BAOCAO-14: tháng có dữ liệu không hiện thông báo rỗng', async () => {
    stubApi(ok(report()))
    render(<ReportPage token="t" month="2026-12" />)
    await screen.findByRole('group', { name: 'Thu' })
    expect(screen.queryByText('Chưa có dữ liệu tháng này')).not.toBeInTheDocument()
  })

  it('AC-BAOCAO-14: tháng chỉ có chi trong một ngày vẫn là có dữ liệu', async () => {
    stubApi(ok(report({ income: 0, savings: -18_000_000, savingsRate: null })))
    render(<ReportPage token="t" month="2026-12" />)
    await screen.findByRole('group', { name: 'Chi' })
    expect(screen.queryByText('Chưa có dữ liệu tháng này')).not.toBeInTheDocument()
  })

  it('AC-BAOCAO-14: không truyền tháng thì dùng tháng hiện tại theo giờ Việt Nam (23:30 UTC 31/12 đã là tháng 1)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))
    stubApi(ok(report({ month: '2027-01' })))
    render(<ReportPage token="t" />)
    await waitFor(() => expect(calls.some((c) => c.url.includes('/api/report/months/2027-01'))).toBe(true))
    expect(calls.some((c) => c.url.includes('/api/report/months/2026-12'))).toBe(false)
    // sanity: the tile region is reachable once data arrived
    await within(document.body).findByRole('group', { name: 'Thu' })
  })
})
