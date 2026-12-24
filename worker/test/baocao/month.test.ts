import { describe, expect, it } from 'vitest'
import {
  api,
  db,
  expectHardened,
  month,
  put,
  seedBudget,
  seedFixedExtra,
  seedOpening,
  useReportHarness,
} from './helpers'
import type { MonthReport } from './helpers'

const CHONG = '1001'
const VO = '1002'

/** Nov: thu 30tr, chi 21tr (an uong 7tr + di cho 14tr). Dec: thu 30tr, chi 18tr (an uong 8tr + di cho 10tr). */
async function seedGolden(): Promise<void> {
  await put(
    { kind: 'thu', amount: 30_000_000, date: '2026-11-05', category: 'thu_luong' },
    { amount: 14_000_000, date: '2026-11-10', category: 'chi_di_cho' },
    { amount: 7_000_000, date: '2026-11-20', category: 'chi_an_uong' },
    { kind: 'thu', amount: 30_000_000, date: '2026-12-01', category: 'thu_luong' },
    { amount: 10_000_000, date: '2026-12-03', category: 'chi_di_cho' },
    { amount: 8_000_000, date: '2026-12-10', category: 'chi_an_uong' },
  )
}

describe('baocao thu chi tiet kiem', () => {
  useReportHarness()

  it('AC-BAOCAO-06: tháng 12 thu 30tr chi 18tr tiết kiệm 12tr, tỷ lệ 40,0%, tháng trước 30,0%, chênh +10,0', async () => {
    await seedGolden()
    const r = await month('2026-12')
    expect(r.month).toBe('2026-12')
    expect(r.income).toBe(30_000_000)
    expect(r.expense).toBe(18_000_000)
    expect(r.savings).toBe(12_000_000)
    expect(r.savingsRate).toBe(40)
    expect(r.prevSavingsRate).toBe(30)
    expect(r.savingsRateDelta).toBe(10)
  })

  it('AC-BAOCAO-06: tháng đã qua 11/2026 có tỷ lệ 30,0% và tháng trước rỗng thì chênh là null', async () => {
    await seedGolden()
    const r = await month('2026-11')
    expect(r.income).toBe(30_000_000)
    expect(r.expense).toBe(21_000_000)
    expect(r.savings).toBe(9_000_000)
    expect(r.savingsRate).toBe(30)
    expect(r.prevSavingsRate).toBeNull()
    expect(r.savingsRateDelta).toBeNull()
  })

  it('AC-BAOCAO-06: tháng có thu = 0 thì tỷ lệ null, tiết kiệm âm vẫn tính', async () => {
    await put({ amount: 1_000_000, date: '2026-09-10' })
    const r = await month('2026-09')
    expect(r.income).toBe(0)
    expect(r.expense).toBe(1_000_000)
    expect(r.savings).toBe(-1_000_000)
    expect(r.savingsRate).toBeNull()
    expect(r.savingsRateDelta).toBeNull()
  })

  it('AC-BAOCAO-06: tháng trước có thu = 0 thì prevSavingsRate và chênh là null', async () => {
    await put(
      { kind: 'thu', amount: 10_000_000, date: '2026-10-05', category: 'thu_luong' },
      { amount: 5_000_000, date: '2026-10-06' },
      { amount: 2_000_000, date: '2026-09-06' },
    )
    const r = await month('2026-10')
    expect(r.savingsRate).toBe(50)
    expect(r.prevSavingsRate).toBeNull()
    expect(r.savingsRateDelta).toBeNull()
  })

  it('AC-BAOCAO-06: tỷ lệ làm tròn 1 chữ số thập phân (2/3 thành 66,7)', async () => {
    await put(
      { kind: 'thu', amount: 3_000_000, date: '2026-08-05', category: 'thu_luong' },
      { amount: 1_000_000, date: '2026-08-06' },
    )
    const r = await month('2026-08')
    expect(r.savingsRate).toBe(66.7)
  })

  it('AC-BAOCAO-06: tiết kiệm âm thì tỷ lệ âm và chênh âm', async () => {
    await put(
      { kind: 'thu', amount: 10_000_000, date: '2026-10-05', category: 'thu_luong' },
      { amount: 5_000_000, date: '2026-10-06' },
      { kind: 'thu', amount: 10_000_000, date: '2026-11-05', category: 'thu_luong' },
      { amount: 12_000_000, date: '2026-11-06' },
    )
    const r = await month('2026-11')
    expect(r.savings).toBe(-2_000_000)
    expect(r.savingsRate).toBe(-20)
    expect(r.prevSavingsRate).toBe(50)
    expect(r.savingsRateDelta).toBe(-70)
  })
})

describe('baocao so du, co dinh va linh hoat', () => {
  useReportHarness()

  async function seedBalanceData(): Promise<void> {
    await put(
      // before the opening date: never counted in the balance
      { kind: 'thu', amount: 7_000_000, date: '2026-10-15', category: 'thu_luong' },
      { kind: 'thu', amount: 30_000_000, date: '2026-11-05', category: 'thu_luong' },
      { amount: 16_000_000, date: '2026-11-10', category: 'chi_an_uong' },
      { kind: 'thu', amount: 30_000_000, date: '2026-12-01', category: 'thu_luong' },
      { amount: 10_000_000, date: '2026-12-10', category: 'chi_an_uong' },
      // after "today" (16/12): in the month totals but not in the balance
      { amount: 3_000_000, date: '2026-12-20', category: 'chi_an_uong' },
    )
    await seedFixedExtra('fx-nov', 'FN01', 5_000_000, '2026-11-08', 'occ-nov')
    await seedFixedExtra('fx-dec', 'FD01', 5_000_000, '2026-12-05', 'occ-dec')
  }

  it('AC-BAOCAO-07: tháng hiện tại, số dư tính đến hôm nay: đầu kỳ + thu - chi (bỏ giao dịch sau hôm nay)', async () => {
    await seedOpening(5_000_000, '2026-11-01')
    await seedBalanceData()
    const r = await month('2026-12')
    expect(r.asOfDate).toBe('2026-12-16')
    expect(r.openingBalanceSet).toBe(true)
    // 5tr + (30tr - 21tr) + 30tr - (5tr + 10tr) = 29tr
    expect(r.balance).toBe(29_000_000)
  })

  it('AC-BAOCAO-07: tháng đã qua, số dư tính đến ngày cuối tháng', async () => {
    await seedOpening(5_000_000, '2026-11-01')
    await seedBalanceData()
    const r = await month('2026-11')
    expect(r.asOfDate).toBe('2026-11-30')
    expect(r.balance).toBe(5_000_000 + 30_000_000 - 21_000_000)
  })

  it('AC-BAOCAO-07: cố định + linh hoạt = tổng chi', async () => {
    await seedOpening(5_000_000, '2026-11-01')
    await seedBalanceData()
    const r = await month('2026-12')
    expect(r.expense).toBe(18_000_000)
    expect(r.expenseFixed).toBe(5_000_000)
    expect(r.expenseFlexible).toBe(13_000_000)
    expect(r.expenseFixed + r.expenseFlexible).toBe(r.expense)
  })

  it('AC-BAOCAO-07: chưa có đầu kỳ thì cộng mọi giao dịch đến asOfDate, openingBalanceSet = false', async () => {
    await seedBalanceData()
    const r = await month('2026-12')
    expect(r.openingBalanceSet).toBe(false)
    // 7tr + 9tr + 30tr - 15tr
    expect(r.balance).toBe(31_000_000)
  })

  it('AC-BAOCAO-07: đầu kỳ âm được cộng đúng dấu', async () => {
    await seedOpening(-2_000_000, '2026-12-01')
    await put({ kind: 'thu', amount: 1_000_000, date: '2026-12-02', category: 'thu_luong' })
    const r = await month('2026-12')
    expect(r.balance).toBe(-1_000_000)
  })
})

describe('baocao han muc theo mau', () => {
  useReportHarness()

  // now = 16/12/2026: 16 of 31 days elapsed. Limit 3.100.000 makes spent = k * 1.600.000 / 1.0 exact:
  // pace = (spent / limit) / (16 / 31) -> 0,9 / 1,1 / 1,4 for spent 1.440.000 / 1.760.000 / 2.240.000.
  async function seedPaceData(): Promise<void> {
    await seedBudget('chi_mua_sam', 1_000_000, '2026-12')
    await seedBudget('chi_xang_xe', 3_100_000, '2026-12')
    await seedBudget('tong', 12_000_000, '2026-12')
    await seedBudget('chi_di_cho', 3_100_000, '2026-12')
    await seedBudget('chi_an_uong', 3_100_000, '2026-12')
    await put(
      { amount: 1_440_000, date: '2026-12-03', category: 'chi_an_uong' },
      { amount: 1_760_000, date: '2026-12-04', category: 'chi_di_cho' },
      { amount: 2_240_000, date: '2026-12-05', category: 'chi_xang_xe' },
      { amount: 1_000_000, date: '2026-12-06', category: 'chi_mua_sam' },
    )
    // a fixed expense must not count towards "spent" (flexible only)
    await seedFixedExtra('fx-1', 'FX01', 5_000_000, '2026-12-02', 'occ-1')
  }

  it('AC-BAOCAO-08: tốc độ 0,9 xanh; 1,1 vàng; 1,4 đỏ; đã tiêu 100% đỏ; kèm đã tiêu, %, dự phóng', async () => {
    await seedPaceData()
    const r = await month('2026-12')
    const by = Object.fromEntries(r.budgets.map((b) => [b.scope, b]))

    expect(by['chi_an_uong']).toMatchObject({
      categoryId: 'chi_an_uong',
      name: 'Ăn uống',
      amount: 3_100_000,
      spent: 1_440_000,
      percent: 46.5,
      pace: 0.9,
      projected: 2_790_000,
      color: 'xanh',
    })
    expect(by['chi_di_cho']).toMatchObject({
      amount: 3_100_000,
      spent: 1_760_000,
      percent: 56.8,
      pace: 1.1,
      projected: 3_410_000,
      color: 'vang',
    })
    expect(by['chi_xang_xe']).toMatchObject({
      spent: 2_240_000,
      percent: 72.3,
      pace: 1.4,
      projected: 4_340_000,
      color: 'do',
    })
    expect(by['chi_mua_sam']).toMatchObject({
      amount: 1_000_000,
      spent: 1_000_000,
      percent: 100,
      color: 'do',
    })
  })

  it('AC-BAOCAO-08: hạn mức tổng tính chi linh hoạt của mọi danh mục, không tính chi cố định; tên và thứ tự', async () => {
    await seedPaceData()
    const r = await month('2026-12')
    expect(r.budgets.map((b) => b.scope)).toEqual([
      'tong',
      'chi_an_uong',
      'chi_di_cho',
      'chi_xang_xe',
      'chi_mua_sam',
    ])
    const tong = r.budgets[0]
    expect(tong).toMatchObject({
      scope: 'tong',
      categoryId: null,
      name: 'Tổng chi linh hoạt',
      amount: 12_000_000,
      spent: 6_440_000,
      percent: 53.7,
      pace: 1.04,
      projected: 12_477_500,
      color: 'vang',
    })
  })

  it('AC-BAOCAO-08: tháng đã qua tính tốc độ với 100% tháng; đã tiêu >= 100% thì đỏ dù tốc độ chưa vượt 1,2', async () => {
    await seedBudget('chi_an_uong', 2_000_000, '2026-11')
    await seedBudget('chi_di_cho', 1_000_000, '2026-11')
    await seedBudget('chi_xang_xe', 1_000_000, '2026-11')
    await put(
      { amount: 1_000_000, date: '2026-11-10', category: 'chi_an_uong' },
      { amount: 1_000_000, date: '2026-11-11', category: 'chi_di_cho' },
      { amount: 1_200_000, date: '2026-11-12', category: 'chi_xang_xe' },
    )
    const r = await month('2026-11')
    const by = Object.fromEntries(r.budgets.map((b) => [b.scope, b]))
    expect(by['chi_an_uong']).toMatchObject({ percent: 50, pace: 0.5, projected: 1_000_000, color: 'xanh' })
    expect(by['chi_di_cho']).toMatchObject({ percent: 100, pace: 1, projected: 1_000_000, color: 'do' })
    expect(by['chi_xang_xe']).toMatchObject({ percent: 120, pace: 1.2, projected: 1_200_000, color: 'do' })
  })

  it('AC-BAOCAO-08: hạn mức đã gỡ (amount null) và tháng trước hiệu lực không có trong danh sách', async () => {
    await seedBudget('chi_an_uong', 2_000_000, '2026-11')
    await seedBudget('chi_xang_xe', 1_000_000, '2026-11')
    await seedBudget('chi_xang_xe', null, '2026-12')
    await seedBudget('chi_di_cho', 1_000_000, '2027-01')
    const r = await month('2026-12')
    expect(r.budgets.map((b) => b.scope)).toEqual(['chi_an_uong'])
    expect(r.budgets[0]).toMatchObject({ amount: 2_000_000, spent: 0, percent: 0, pace: 0, projected: 0, color: 'xanh' })
  })

  it('AC-BAOCAO-08: không có hạn mức nào thì budgets rỗng', async () => {
    await put({ amount: 100_000, date: '2026-12-03' })
    const r = await month('2026-12')
    expect(r.budgets).toEqual([])
  })
})

describe('baocao chi theo danh muc nguoi ngay', () => {
  useReportHarness()

  async function seedDec(): Promise<void> {
    await put(
      { kind: 'thu', amount: 30_000_000, date: '2026-12-01', category: 'thu_luong', spender: VO },
      { kind: 'thu', amount: 2_000_000, date: '2026-12-15', category: 'thu_thuong', spender: CHONG },
      { amount: 3_000_000, date: '2026-12-02', category: 'chi_di_cho', spender: CHONG },
      { amount: 500_000, date: '2026-12-02', category: 'chi_an_uong', spender: VO },
      { amount: 1_500_000, date: '2026-12-10', category: 'chi_an_uong', spender: VO },
      { amount: 1_000_000, date: '2026-12-10', category: 'chi_di_cho', spender: CHONG },
      { amount: 200_000, date: '2026-12-31', category: 'chi_xang_xe', spender: CHONG },
    )
  }

  it('AC-BAOCAO-09: chi theo danh mục giảm dần, chỉ danh mục có tiền; thu theo danh mục', async () => {
    await seedDec()
    const r = await month('2026-12')
    expect(r.expenseByCategory).toEqual([
      { categoryId: 'chi_di_cho', name: 'Đi chợ', active: true, amount: 4_000_000 },
      { categoryId: 'chi_an_uong', name: 'Ăn uống', active: true, amount: 2_000_000 },
      { categoryId: 'chi_xang_xe', name: 'Xăng xe', active: true, amount: 200_000 },
    ])
    expect(r.incomeByCategory).toEqual([
      { categoryId: 'thu_luong', name: 'Lương', active: true, amount: 30_000_000 },
      { categoryId: 'thu_thuong', name: 'Thưởng', active: true, amount: 2_000_000 },
    ])
  })

  it('AC-BAOCAO-09: bằng tiền thì xếp theo thứ tự danh mục (sort_order)', async () => {
    await put(
      { amount: 700_000, date: '2026-12-02', category: 'chi_mua_sam' },
      { amount: 700_000, date: '2026-12-03', category: 'chi_an_uong' },
      { amount: 700_000, date: '2026-12-04', category: 'chi_xang_xe' },
    )
    const r = await month('2026-12')
    expect(r.expenseByCategory.map((c) => c.categoryId)).toEqual(['chi_an_uong', 'chi_xang_xe', 'chi_mua_sam'])
  })

  it('AC-BAOCAO-09: chi theo người luôn có cả hai thành viên, chồng trước vợ', async () => {
    await seedDec()
    const r = await month('2026-12')
    expect(r.expenseBySpender).toEqual([
      { role: 'chong', name: 'Chồng', amount: 4_200_000 },
      { role: 'vo', name: 'Vợ', amount: 2_000_000 },
    ])
    const nov = await month('2026-11')
    expect(nov.expenseBySpender).toEqual([
      { role: 'chong', name: 'Chồng', amount: 0 },
      { role: 'vo', name: 'Vợ', amount: 0 },
    ])
  })

  it('AC-BAOCAO-09: theo từng ngày 1-31 kèm luỹ kế', async () => {
    await seedDec()
    const r = await month('2026-12')
    expect(r.byDay).toHaveLength(31)
    expect(r.byDay[0]).toMatchObject({ date: '2026-12-01', expense: 0, cumulative: 0 })
    expect(r.byDay[1]).toMatchObject({ date: '2026-12-02', expense: 3_500_000, cumulative: 3_500_000 })
    expect(r.byDay[2]).toMatchObject({ date: '2026-12-03', expense: 0, cumulative: 3_500_000 })
    expect(r.byDay[9]).toMatchObject({ date: '2026-12-10', expense: 2_500_000, cumulative: 6_000_000 })
    expect(r.byDay[30]).toMatchObject({ date: '2026-12-31', expense: 200_000, cumulative: 6_200_000 })
    r.byDay.forEach((d, i) => expect(d.date).toBe(`2026-12-${String(i + 1).padStart(2, '0')}`))
  })

  it('AC-BAOCAO-09: các tổng khớp nhau (theo danh mục, theo người, theo ngày = tổng chi)', async () => {
    await seedDec()
    const r = await month('2026-12')
    const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0)
    expect(r.expense).toBe(6_200_000)
    expect(sum(r.expenseByCategory.map((c) => c.amount))).toBe(r.expense)
    expect(sum(r.expenseBySpender.map((c) => c.amount))).toBe(r.expense)
    expect(sum(r.byDay.map((d) => d.expense))).toBe(r.expense)
    expect(r.byDay.at(-1)?.cumulative).toBe(r.expense)
    expect(sum(r.incomeByCategory.map((c) => c.amount))).toBe(r.income)
  })

  it('AC-BAOCAO-09: đường hạn mức luỹ kế dùng hạn mức tổng: floor(L x ngày / số ngày)', async () => {
    await seedDec()
    // a category limit exists too, but the total limit wins
    await seedBudget('chi_an_uong', 2_000_000, '2026-12')
    await seedBudget('tong', 10_000_000, '2026-12')
    const r = await month('2026-12')
    r.byDay.forEach((d, i) => expect(d.budgetCumulative).toBe(Math.floor((10_000_000 * (i + 1)) / 31)))
    expect(r.byDay[0]?.budgetCumulative).toBe(322_580)
    expect(r.byDay[30]?.budgetCumulative).toBe(10_000_000)
  })

  it('AC-BAOCAO-09: không có hạn mức tổng thì dùng tổng hạn mức danh mục (kể cả hạn mức kế thừa từ tháng trước)', async () => {
    await seedDec()
    await seedBudget('chi_an_uong', 2_000_000, '2026-11')
    await seedBudget('chi_di_cho', 3_000_000, '2026-12')
    await seedBudget('chi_xang_xe', 1_000_000, '2026-11')
    await seedBudget('chi_xang_xe', null, '2026-12')
    const r = await month('2026-12')
    r.byDay.forEach((d, i) => expect(d.budgetCumulative).toBe(Math.floor((5_000_000 * (i + 1)) / 31)))
  })

  it('AC-BAOCAO-09: không có hạn mức nào thì budgetCumulative là null ở mọi ngày', async () => {
    await seedDec()
    const r = await month('2026-12')
    expect(r.byDay).toHaveLength(31)
    expect(r.byDay.every((d) => d.budgetCumulative === null)).toBe(true)
  })

  it('AC-BAOCAO-09: số ngày theo tháng (28, 29, 30, 31)', async () => {
    expect((await month('2027-02')).byDay).toHaveLength(28)
    expect((await month('2028-02')).byDay).toHaveLength(29)
    expect((await month('2026-04')).byDay).toHaveLength(30)
    expect((await month('2026-07')).byDay).toHaveLength(31)
  })

  it('AC-BAOCAO-09: danh mục ngưng dùng vẫn hiện đúng tên với cờ active = false', async () => {
    await put({ amount: 900_000, date: '2026-12-03', category: 'chi_hieu_hi' })
    await db.prepare("UPDATE category SET active = 0 WHERE id = 'chi_hieu_hi'").run()
    const r = await month('2026-12')
    expect(r.expenseByCategory).toEqual([
      { categoryId: 'chi_hieu_hi', name: 'Hiếu hỉ', active: false, amount: 900_000 },
    ])
  })
})

describe('baocao xu huong 6 thang', () => {
  useReportHarness()

  it('AC-BAOCAO-10: 6 điểm 07-12/2026 cũ trước, tháng 08 không giao dịch có thu = 0, chi = 0', async () => {
    await put(
      { kind: 'thu', amount: 10_000_000, date: '2026-07-05', category: 'thu_luong' },
      { amount: 4_000_000, date: '2026-07-09' },
      { kind: 'thu', amount: 12_000_000, date: '2026-09-05', category: 'thu_luong' },
      { amount: 6_000_000, date: '2026-09-09' },
      { kind: 'thu', amount: 11_000_000, date: '2026-10-05', category: 'thu_luong' },
      { amount: 5_000_000, date: '2026-10-09' },
      { kind: 'thu', amount: 30_000_000, date: '2026-11-05', category: 'thu_luong' },
      { amount: 21_000_000, date: '2026-11-09' },
      { kind: 'thu', amount: 30_000_000, date: '2026-12-05', category: 'thu_luong' },
      { amount: 18_000_000, date: '2026-12-09' },
      // outside the window: 2026-06 must not appear
      { amount: 99_000_000, date: '2026-06-30' },
    )
    const r = await month('2026-12')
    expect(r.trend).toEqual([
      { month: '2026-07', income: 10_000_000, expense: 4_000_000 },
      { month: '2026-08', income: 0, expense: 0 },
      { month: '2026-09', income: 12_000_000, expense: 6_000_000 },
      { month: '2026-10', income: 11_000_000, expense: 5_000_000 },
      { month: '2026-11', income: 30_000_000, expense: 21_000_000 },
      { month: '2026-12', income: 30_000_000, expense: 18_000_000 },
    ])
  })

  it('AC-BAOCAO-10: qua ranh giới năm, tháng 2026-02 cho 2025-09 đến 2026-02', async () => {
    await put({ amount: 1_000_000, date: '2025-09-30' })
    const r = await month('2026-02')
    expect(r.trend.map((t) => t.month)).toEqual(['2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02'])
    expect(r.trend[0]).toEqual({ month: '2025-09', income: 0, expense: 1_000_000 })
  })

  it('AC-BAOCAO-10: xu hướng của tháng đã qua kết thúc ở tháng đó, không ở tháng hiện tại', async () => {
    const r = await month('2026-09')
    expect(r.trend.map((t) => t.month)).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'])
  })
})

describe('baocao top 10 khoan chi lon', () => {
  useReportHarness()

  it('AC-BAOCAO-11: đúng 10 khoản chi lớn nhất giảm dần, bỏ khoản thu; bằng tiền ở vị trí 10-11 thì ngày mới hơn đứng trước', async () => {
    const big = [1_500_000, 1_400_000, 1_300_000, 1_200_000, 1_100_000, 1_000_000, 900_000, 800_000, 700_000]
    const codes = await put(
      ...big.map((a, i) => ({ amount: a, date: `2026-12-${String(i + 1).padStart(2, '0')}` })),
      { amount: 600_000, date: '2026-12-10', createdAt: 100, note: 'cu hon' },
      { amount: 600_000, date: '2026-12-12', createdAt: 50, note: 'moi hon' },
      { amount: 500_000, date: '2026-12-13' },
      { amount: 400_000, date: '2026-12-14' },
      { amount: 300_000, date: '2026-12-15' },
      { amount: 200_000, date: '2026-12-16' },
      { kind: 'thu', amount: 50_000_000, date: '2026-12-01', category: 'thu_luong' },
    )
    const r = await month('2026-12')
    expect(r.topExpenses).toHaveLength(10)
    const amounts = r.topExpenses.map((t) => t.amount)
    expect(amounts).toEqual([...big, 600_000])
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a))
    expect(r.topExpenses[9]).toMatchObject({ amount: 600_000, date: '2026-12-12', note: 'moi hon' })
    expect(r.topExpenses.every((t) => t.kind === 'chi')).toBe(true)
    expect(r.topExpenses[9]?.shortCode).toBe(codes[10])
    expect(r.topExpenses.map((t) => t.shortCode)).not.toContain(codes[9])
    expect(r.topExpenses[0]).toMatchObject({
      shortCode: codes[0],
      amount: 1_500_000,
      categoryId: 'chi_di_cho',
      categoryName: 'Đi chợ',
      spender: 'chong',
      spenderName: 'Chồng',
      date: '2026-12-01',
      fixed: false,
    })
  })

  it('AC-BAOCAO-11: bằng tiền cùng ngày ở vị trí 10-11 thì khoản tạo sau đứng trước', async () => {
    const big = [1_500_000, 1_400_000, 1_300_000, 1_200_000, 1_100_000, 1_000_000, 900_000, 800_000, 700_000]
    const codes = await put(
      ...big.map((a, i) => ({ amount: a, date: `2026-12-${String(i + 1).padStart(2, '0')}` })),
      { amount: 600_000, date: '2026-12-10', createdAt: 100 },
      { amount: 600_000, date: '2026-12-10', createdAt: 200 },
      { amount: 100_000, date: '2026-12-10' },
    )
    const r = await month('2026-12')
    expect(r.topExpenses).toHaveLength(10)
    expect(r.topExpenses[9]?.shortCode).toBe(codes[10])
    expect(r.topExpenses.map((t) => t.shortCode)).not.toContain(codes[9])
  })

  it('AC-BAOCAO-11: chuỗi so sánh đầy đủ: tiền giảm, ngày giảm, tạo sau giảm', async () => {
    const [a, b, c, d] = await put(
      { amount: 2_000_000, date: '2026-12-01', createdAt: 1 },
      { amount: 2_000_000, date: '2026-12-01', createdAt: 9 },
      { amount: 2_000_000, date: '2026-12-05', createdAt: 1 },
      { amount: 2_000_000, date: '2026-12-03', createdAt: 5 },
    )
    const r = await month('2026-12')
    expect(r.topExpenses.map((t) => t.shortCode)).toEqual([c, d, b, a])
  })

  it('AC-BAOCAO-11: ít hơn 10 khoản chi thì trả đủ số có, tháng không chi thì rỗng', async () => {
    await put({ amount: 100_000, date: '2026-12-02' }, { amount: 200_000, date: '2026-12-03' })
    expect((await month('2026-12')).topExpenses).toHaveLength(2)
    expect((await month('2026-10')).topExpenses).toEqual([])
  })

  it('AC-BAOCAO-11: khoản chi cố định trong top 10 có fixed = true', async () => {
    await seedFixedExtra('fx-1', 'FX01', 5_000_000, '2026-12-02', 'occ-1')
    const r = await month('2026-12')
    expect(r.topExpenses[0]).toMatchObject({ id: 'fx-1', shortCode: 'FX01', fixed: true, amount: 5_000_000 })
  })
})

describe('baocao thang rong va tham so sai', () => {
  useReportHarness()

  it('AC-BAOCAO-14: tháng 01/2026 không có dữ liệu trả 200, mọi tổng = 0, danh sách rỗng', async () => {
    const { res, body } = await api<MonthReport>('/months/2026-01')
    expect(res.status).toBe(200)
    expectHardened(res)
    expect(body).toMatchObject({
      month: '2026-01',
      asOfDate: '2026-01-31',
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
      topExpenses: [],
    })
    expect(body.expenseBySpender).toEqual([
      { role: 'chong', name: 'Chồng', amount: 0 },
      { role: 'vo', name: 'Vợ', amount: 0 },
    ])
    expect(body.byDay).toHaveLength(31)
    expect(body.byDay.every((d) => d.expense === 0 && d.cumulative === 0 && d.budgetCumulative === null)).toBe(true)
    expect(body.trend).toHaveLength(6)
    expect(body.trend.map((t) => t.month)).toEqual(['2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01'])
    expect(body.trend.every((t) => t.income === 0 && t.expense === 0)).toBe(true)
  })

  it('AC-BAOCAO-14: tháng sai định dạng trả 400 problem+json', async () => {
    for (const m of ['2026-13', 'abc', '2026-00', '2026-1', '202612', '2026-12-01', '26-12', '2026-1a']) {
      const { res, body } = await api(`/months/${m}`)
      expect(res.status, m).toBe(400)
      expect(res.headers.get('Content-Type') ?? '').toContain('application/problem+json')
      expect((body as { status: number }).status).toBe(400)
      expectHardened(res)
    }
  })

  it('AC-BAOCAO-14: tháng sai định dạng ở API bảng chi tiết cũng 400; tham số tháng kiểu chèn mã không làm hỏng dữ liệu', async () => {
    const a = await api('/months/2026-13/transactions')
    expect(a.res.status).toBe(400)
    const b = await api(`/months/${encodeURIComponent("2026-12'; DROP TABLE txn; --")}`)
    expect(b.res.status).toBe(400)
    const c = await api(`/months/${encodeURIComponent('<script>alert(1)</script>')}`)
    expect(c.res.status).toBe(400)
    await put({ amount: 100_000, date: '2026-12-03' })
    expect((await month('2026-12')).expense).toBe(100_000)
  })
})
