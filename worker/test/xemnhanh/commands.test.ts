import { describe, expect, it } from 'vitest'
import {
  ask,
  CHONG,
  GROUP,
  insertTxn,
  line,
  money,
  seed,
  seedFixedChi,
  seedFixedExtra,
  sendText,
  setNow,
  tg,
  useHarness,
  VO,
  VO_ID,
  ofMethod,
} from './helpers'
import type { Seed } from './helpers'

const SYNTAX_THANG = 'Cú pháp: /thang hoặc /thang MM/YYYY'

describe('xemnhanh', () => {
  useHarness() // 16/12/2026 10:00 VN (thứ Tư)

  const todayData: Seed[] = [
    // inserted out of order on purpose: output is ordered by created_at
    { code: 'A004', kind: 'thu', amount: 500000, category: 'thu_thuong', date: '2026-12-16', spender: VO_ID, note: 'thưởng nóng', createdAt: 4 },
    { code: 'A001', amount: 100000, category: 'chi_di_cho', date: '2026-12-16', note: 'rau muống', createdAt: 1 },
    { code: 'A003', amount: 50000, category: 'chi_xang_xe', date: '2026-12-16', note: '', createdAt: 3 },
    { code: 'A002', amount: 80000, category: 'chi_an_uong', date: '2026-12-16', spender: VO_ID, enteredBy: '1001', note: null, createdAt: 2 },
    { code: 'B001', amount: 20000, date: '2026-12-15', createdAt: 5 },
    { code: 'B002', kind: 'thu', amount: 1000000, date: '2026-12-15', createdAt: 6 },
    { code: 'C001', amount: 11000, date: '2026-12-17', createdAt: 7 },
  ]

  it('AC-XEMNHANH-01: /homnay liệt kê 4 giao dịch hôm nay và dòng tổng', async () => {
    await seed(...todayData)
    const { res, texts } = await ask('/homnay')
    expect(res.status).toBe(200)
    expect(texts).toEqual([
      [
        'Hôm nay 16/12/2026:',
        line('A001', 100000, 'Đi chợ', 'Chồng', 'rau muống'),
        line('A002', 80000, 'Ăn uống', 'Vợ'),
        line('A003', 50000, 'Xăng xe', 'Chồng'),
        line('A004', 500000, 'Thưởng', 'Vợ', 'thưởng nóng'),
        'Chi: 230.000 ₫ · Thu: 500.000 ₫',
      ].join('\n'),
    ])
    expect(ofMethod(tg.calls, 'sendMessage')[0]?.params.chat_id).toBe(GROUP)
  })

  it('AC-XEMNHANH-01: /homnay@bot và người vợ cũng dùng được', async () => {
    await seed(...todayData)
    const a = await ask('/homnay@chitieu_bot', VO)
    expect(a.texts).toHaveLength(1)
    expect(a.text.startsWith('Hôm nay 16/12/2026:\n')).toBe(true)
    expect(a.text).toContain('Chi: 230.000 ₫ · Thu: 500.000 ₫')
  })

  it('AC-XEMNHANH-02: /tuan tổng hợp thứ Hai 14/12 đến Chủ nhật 20/12, chi theo danh mục giảm dần', async () => {
    await seed(
      { code: 'W000', amount: 999000, category: 'chi_di_cho', date: '2026-12-13' },
      { code: 'W001', amount: 300000, category: 'chi_di_cho', date: '2026-12-14' },
      { code: 'W002', amount: 100000, category: 'chi_xang_xe', date: '2026-12-16' },
      { code: 'W003', amount: 100000, category: 'chi_con_cai', date: '2026-12-17' },
      { code: 'W004', amount: 50000, category: 'chi_di_cho', date: '2026-12-20' },
      { code: 'W005', kind: 'thu', amount: 2000000, category: 'thu_luong', date: '2026-12-20' },
      { code: 'W006', kind: 'thu', amount: 7000000, date: '2026-12-21' },
      { code: 'W007', amount: 888000, category: 'chi_khac', date: '2026-12-21' },
    )
    const { texts } = await ask('/tuan')
    expect(texts).toEqual([
      [
        'Tuần 14/12 - 20/12/2026:',
        'Chi: 550.000 ₫ · Thu: 2.000.000 ₫',
        '- Đi chợ: 350.000 ₫',
        '- Con cái: 100.000 ₫',
        '- Xăng xe: 100.000 ₫',
      ].join('\n'),
    ])
  })

  async function seedMonths(): Promise<void> {
    await seed(
      { code: 'T001', kind: 'thu', amount: 10000000, category: 'thu_luong', date: '2026-12-01' },
      { code: 'F002', amount: 200000, category: 'chi_an_uong', date: '2026-12-31', spender: VO_ID },
      { code: 'F003', amount: 150000, category: 'chi_di_cho', date: '2026-12-10' },
      { code: 'F004', amount: 50000, category: 'chi_an_uong', date: '2026-12-11' },
      { code: 'J001', amount: 555000, category: 'chi_khac', date: '2027-01-01' },
      { code: 'N001', kind: 'thu', amount: 5000000, category: 'thu_luong', date: '2026-11-01', spender: VO_ID },
      { code: 'N003', amount: 20000, category: 'chi_xang_xe', date: '2026-11-30' },
    )
    await seedFixedChi('fx-dec', 'FX01', 3000000, '2026-12-05')
    await seedFixedExtra('fx-nov', 'FX02', 80000, '2026-11-15', 'occ-nov')
  }

  it('AC-XEMNHANH-03: /thang và /thang 11/2026 tổng hợp đúng tháng, tách cố định/linh hoạt', async () => {
    await seedMonths()
    const dec = await ask('/thang')
    expect(dec.texts).toEqual([
      [
        'Tháng 12/2026:',
        'Thu: 10.000.000 ₫',
        'Chi: 3.400.000 ₫ (Cố định: 3.000.000 ₫ · Linh hoạt: 400.000 ₫)',
        'Theo danh mục:',
        '- Đi chợ: 3.150.000 ₫',
        '- Ăn uống: 250.000 ₫',
        'Theo người:',
        '- Chồng: 3.200.000 ₫',
        '- Vợ: 200.000 ₫',
      ].join('\n'),
    ])
    const nov = await ask('/thang 11/2026')
    expect(nov.texts).toEqual([
      [
        'Tháng 11/2026:',
        'Thu: 5.000.000 ₫',
        'Chi: 100.000 ₫ (Cố định: 80.000 ₫ · Linh hoạt: 20.000 ₫)',
        'Theo danh mục:',
        '- Đi chợ: 80.000 ₫',
        '- Xăng xe: 20.000 ₫',
        'Theo người:',
        '- Chồng: 100.000 ₫',
      ].join('\n'),
    ])
  })

  it('AC-XEMNHANH-04: /thang sai định dạng trả cú pháp', async () => {
    await seedMonths()
    for (const cmd of ['/thang 13/2026', '/thang abc', '/thang 2026-12', '/thang 00/2026']) {
      const { res, texts } = await ask(cmd)
      expect(res.status, cmd).toBe(200)
      expect(texts, cmd).toEqual([SYNTAX_THANG])
    }
  })

  it('AC-XEMNHANH-05: /cuatoi liệt kê khoản chi có spender là người gõ và tổng', async () => {
    await seed(
      { code: 'V001', amount: 30000, category: 'chi_di_cho', date: '2026-12-03', spender: VO_ID, enteredBy: '1001', note: 'rau', createdAt: 1 },
      { code: 'V002', amount: 45000, category: 'chi_an_uong', date: '2026-12-10', spender: VO_ID, note: 'phở', createdAt: 2 },
      { code: 'V003', amount: 120000, category: 'chi_xang_xe', date: '2026-12-02', spender: VO_ID, createdAt: 3 },
      { code: 'H001', amount: 70000, category: 'chi_khac', date: '2026-12-04', enteredBy: VO_ID, note: 'linh tinh', createdAt: 4 },
      { code: 'H002', amount: 15000, category: 'chi_an_uong', date: '2026-12-05', createdAt: 5 },
      { code: 'V004', amount: 999000, date: '2026-11-30', spender: VO_ID },
      { code: 'V005', kind: 'thu', amount: 888000, date: '2026-12-06', spender: VO_ID },
    )
    const vo = await ask('/cuatoi', VO)
    expect(vo.texts).toEqual([
      [
        'Khoản chi của Vợ tháng 12/2026:',
        line('V003', 120000, 'Xăng xe', 'Vợ'),
        line('V001', 30000, 'Đi chợ', 'Vợ', 'rau'),
        line('V002', 45000, 'Ăn uống', 'Vợ', 'phở'),
        'Tổng: 195.000 ₫',
      ].join('\n'),
    ])
    const chong = await ask('/cuatoi', CHONG)
    expect(chong.texts).toEqual([
      [
        'Khoản chi của Chồng tháng 12/2026:',
        line('H001', 70000, 'Khác', 'Chồng', 'linh tinh'),
        line('H002', 15000, 'Ăn uống', 'Chồng'),
        `Tổng: ${money(85000)}`,
      ].join('\n'),
    ])
  })

  it('AC-XEMNHANH-05: /cuatoi không có khoản chi nào trong tháng', async () => {
    await seed(
      { code: 'V005', kind: 'thu', amount: 888000, date: '2026-12-06', spender: VO_ID },
      { code: 'H001', amount: 70000, date: '2026-12-04' },
    )
    const { texts } = await ask('/cuatoi', VO)
    expect(texts).toEqual(['Tháng này bạn chưa có khoản chi nào'])
  })

  async function seedTim(): Promise<void> {
    const an: Seed[] = []
    for (let i = 1; i <= 25; i++) {
      an.push({
        code: `AN${String(i).padStart(2, '0')}`,
        amount: i * 1000,
        category: 'chi_an_uong',
        date: `2026-11-${String(i).padStart(2, '0')}`,
        note: `ăn sáng ${i}`,
        createdAt: i,
      })
    }
    await seed(
      { code: 'R001', amount: 30000, category: 'chi_di_cho', date: '2026-12-12', note: 'rau muống', createdAt: 5 },
      { code: 'R002', amount: 25000, category: 'chi_di_cho', date: '2026-12-12', note: 'Rau cải', createdAt: 9 },
      { code: 'R003', amount: 40000, category: 'chi_di_cho', date: '2026-12-10', note: 'gạo', createdAt: 8 },
      { code: 'X001', amount: 10000, category: 'chi_khac', date: '2026-12-13', note: 'xe buýt', createdAt: 10 },
      ...an,
    )
  }

  it('AC-XEMNHANH-06: /tim rau và /tim an (không dấu, mới nhất trước, tối đa 20 kết quả)', async () => {
    await seedTim()
    const rau = await ask('/tim rau')
    expect(rau.texts).toEqual([
      [
        "Kết quả cho 'rau':",
        line('R002', 25000, 'Đi chợ', 'Chồng', 'Rau cải'),
        line('R001', 30000, 'Đi chợ', 'Chồng', 'rau muống'),
      ].join('\n'),
    ])
    const an = await ask('/tim an')
    expect(an.texts).toHaveLength(1)
    const lines = an.text.split('\n')
    expect(lines[0]).toBe("Kết quả cho 'an':")
    expect(lines).toHaveLength(22)
    expect(lines[1]).toBe(line('AN25', 25000, 'Ăn uống', 'Chồng', 'ăn sáng 25'))
    expect(lines[20]).toBe(line('AN06', 6000, 'Ăn uống', 'Chồng', 'ăn sáng 6'))
    expect(lines[21]).toBe('Còn 5 kết quả nữa')
    expect(an.text).not.toContain('AN05')
  })

  it('AC-XEMNHANH-06: /tim so khớp cả tên danh mục, hoa thường và dấu', async () => {
    await seedTim()
    const { texts } = await ask('/tim ĐI CHỢ')
    expect(texts).toHaveLength(1)
    const lines = (texts[0] ?? '').split('\n').slice(1)
    expect(lines).toEqual([
      line('R002', 25000, 'Đi chợ', 'Chồng', 'Rau cải'),
      line('R001', 30000, 'Đi chợ', 'Chồng', 'rau muống'),
      line('R003', 40000, 'Đi chợ', 'Chồng', 'gạo'),
    ])
  })

  it('AC-XEMNHANH-06: /tim coi % và _ là ký tự thường', async () => {
    await seed(
      { code: 'P001', amount: 1000, category: 'chi_khac', date: '2026-12-01', note: 'giảm 50%', createdAt: 1 },
      { code: 'P002', amount: 2000, category: 'chi_khac', date: '2026-12-02', note: 'giảm 500', createdAt: 2 },
      { code: 'P003', amount: 3000, category: 'chi_khac', date: '2026-12-03', note: 'a_b', createdAt: 3 },
      { code: 'P004', amount: 4000, category: 'chi_khac', date: '2026-12-04', note: 'axb', createdAt: 4 },
    )
    const pct = await ask('/tim %')
    expect(pct.text.split('\n').slice(1)).toEqual([line('P001', 1000, 'Khác', 'Chồng', 'giảm 50%')])
    const us = await ask('/tim a_b')
    expect(us.text.split('\n').slice(1)).toEqual([line('P003', 3000, 'Khác', 'Chồng', 'a_b')])
    const us2 = await ask('/tim _')
    expect(us2.text.split('\n').slice(1)).toEqual([line('P003', 3000, 'Khác', 'Chồng', 'a_b')])
  })

  it('AC-XEMNHANH-07: /tim thiếu từ khoá trả cú pháp', async () => {
    await seedTim()
    for (const cmd of ['/tim', '/tim   ', '/tim@chitieu_bot']) {
      const { res, texts } = await ask(cmd)
      expect(res.status, cmd).toBe(200)
      expect(texts, cmd).toEqual(['Cú pháp: /tim <từ khoá>'])
    }
  })

  it('AC-XEMNHANH-08: trạng thái rỗng của /homnay, /tuan, /thang, /tim', async () => {
    await seed({ code: 'O001', amount: 1000, date: '2026-10-01' })
    expect((await ask('/homnay')).texts).toEqual(['Hôm nay chưa có khoản nào'])
    expect((await ask('/tuan')).texts).toEqual(['Tuần này chưa có khoản nào'])
    expect((await ask('/thang 11/2026')).texts).toEqual(['Tháng 11/2026 chưa có khoản nào'])
    expect((await ask('/thang 5/2026')).texts).toEqual(['Tháng 05/2026 chưa có khoản nào'])
    expect((await ask('/thang')).texts).toEqual(['Tháng 12/2026 chưa có khoản nào'])
    expect((await ask('/tim xyz')).texts).toEqual(["Không tìm thấy giao dịch nào khớp 'xyz'"])
  })

  it('AC-XEMNHANH-09: giao dịch xoá mềm không xuất hiện và không được cộng vào tổng', async () => {
    await seed(
      { code: 'LIV1', amount: 100000, date: '2026-12-16', spender: VO_ID, note: 'rau', createdAt: 1 },
      { code: 'LIV2', kind: 'thu', amount: 40000, date: '2026-12-16', note: 'lì xì', createdAt: 2 },
      { code: 'DEL1', amount: 77000, date: '2026-12-16', spender: VO_ID, note: 'rau xoama', createdAt: 3, deletedAt: 5 },
      { code: 'DEL2', kind: 'thu', amount: 9000000, date: '2026-12-16', createdAt: 4, deletedAt: 5 },
    )
    const homnay = await ask('/homnay')
    expect(homnay.texts).toEqual([
      [
        'Hôm nay 16/12/2026:',
        line('LIV1', 100000, 'Đi chợ', 'Vợ', 'rau'),
        line('LIV2', 40000, 'Lương', 'Chồng', 'lì xì'),
        'Chi: 100.000 ₫ · Thu: 40.000 ₫',
      ].join('\n'),
    ])
    const tuan = await ask('/tuan')
    expect(tuan.text).toContain('Chi: 100.000 ₫ · Thu: 40.000 ₫')
    expect(tuan.text).toContain('- Đi chợ: 100.000 ₫')
    const thang = await ask('/thang')
    expect(thang.text).toContain('Thu: 40.000 ₫')
    expect(thang.text).toContain('Chi: 100.000 ₫')
    expect(thang.text).toContain('- Vợ: 100.000 ₫')
    const cuatoi = await ask('/cuatoi', VO)
    expect(cuatoi.text).toContain('LIV1')
    expect(cuatoi.text).toContain('Tổng: 100.000 ₫')
    const tim = await ask('/tim rau')
    expect(tim.text.split('\n').slice(1)).toEqual([line('LIV1', 100000, 'Đi chợ', 'Vợ', 'rau')])
    expect((await ask('/tim xoama')).texts).toEqual(["Không tìm thấy giao dịch nào khớp 'xoama'"])
    for (const r of [homnay, tuan, thang, cuatoi, tim]) {
      expect(r.text).not.toContain('DEL')
      expect(r.text).not.toContain('77.000')
      expect(r.text).not.toContain('9.000.000')
    }
  })

  it('AC-XEMNHANH-10: /homnay theo ngày giờ VN (23:59 và 00:01 hôm sau)', async () => {
    await seed({ code: 'D001', amount: 12000, date: '2026-12-16', note: 'cà phê' })
    setNow('2026-12-16T16:59:00Z')
    const before = await ask('/homnay')
    expect(before.text).toContain('Hôm nay 16/12/2026:')
    expect(before.text).toContain(line('D001', 12000, 'Đi chợ', 'Chồng', 'cà phê'))
    setNow('2026-12-16T17:01:00Z')
    expect((await ask('/homnay')).texts).toEqual(['Hôm nay chưa có khoản nào'])
  })

  it('AC-XEMNHANH-10: ranh giới tuần và tháng theo giờ VN', async () => {
    await seed(
      { code: 'M001', amount: 12000, date: '2026-12-31', spender: VO_ID },
      { code: 'M002', amount: 5000, date: '2026-12-20', spender: VO_ID },
    )
    setNow('2026-12-20T16:59:00Z') // Chủ nhật 23:59 VN
    expect((await ask('/tuan')).text).toContain('Tuần 14/12 - 20/12/2026:')
    setNow('2026-12-20T17:01:00Z') // thứ Hai 21/12 00:01 VN
    const week = await ask('/tuan')
    expect(week.texts).toEqual(['Tuần này chưa có khoản nào'])
    setNow('2026-12-31T16:59:00Z')
    expect((await ask('/cuatoi', VO)).text).toContain('Tổng: 17.000 ₫')
    setNow('2026-12-31T17:01:00Z') // 01/01/2027 VN
    expect((await ask('/cuatoi', VO)).texts).toEqual(['Tháng này bạn chưa có khoản chi nào'])
    expect((await ask('/thang')).texts).toEqual(['Tháng 01/2027 chưa có khoản nào'])
  })

  it('AC-XEMNHANH-11: tin quá dài được chia theo dòng, mỗi tin tối đa 4.096 ký tự', async () => {
    const list: Seed[] = []
    const expected: string[] = []
    for (let i = 1; i <= 70; i++) {
      const code = `L${String(i).padStart(3, '0')}`
      const note = `ghi chú số ${i} ${'x'.repeat(90)}`
      list.push({ code, amount: 1000 * i, category: 'chi_an_uong', date: '2026-12-16', spender: VO_ID, note, createdAt: i })
      expected.push(line(code, 1000 * i, 'Ăn uống', 'Vợ', note))
    }
    list.push({ code: 'L071', kind: 'thu', amount: 5000, date: '2026-12-16', createdAt: 71 })
    await seed(...list)
    const total = (70 * 71) / 2 * 1000

    const homnay = await ask('/homnay')
    expect(homnay.texts.length).toBeGreaterThanOrEqual(2)
    for (const t of homnay.texts) expect(t.length).toBeLessThanOrEqual(4096)
    const flat = homnay.texts.flatMap((t) => t.split('\n')).filter((l) => l !== '')
    expect(flat).toEqual([
      'Hôm nay 16/12/2026:',
      ...expected,
      line('L071', 5000, 'Lương', 'Chồng'),
      `Chi: ${money(total)} · Thu: 5.000 ₫`,
    ])

    const cuatoi = await ask('/cuatoi', VO)
    expect(cuatoi.texts.length).toBeGreaterThanOrEqual(2)
    for (const t of cuatoi.texts) expect(t.length).toBeLessThanOrEqual(4096)
    const flat2 = cuatoi.texts.flatMap((t) => t.split('\n')).filter((l) => l !== '')
    expect(flat2).toEqual(['Khoản chi của Vợ tháng 12/2026:', ...expected, `Tổng: ${money(total)}`])
  })

  it('AC-XEMNHANH-12: người lạ gõ lệnh xem được trả 200 và không gọi Telegram', async () => {
    await seed(...todayData)
    await insertTxn({ id: 'ins-1', code: 'ZZ01', amount: 1000, category: 'chi_di_cho', date: '2026-12-16' })
    const before = tg.calls.length
    for (const cmd of ['/homnay', '/tuan', '/thang', '/thang 11/2026', '/thang abc', '/cuatoi', '/tim rau', '/tim', '/homnay@chitieu_bot']) {
      const { res, calls } = await sendText(cmd, { from: 9999 })
      expect(res.status, cmd).toBe(200)
      expect(calls, cmd).toHaveLength(0)
    }
    expect(tg.calls.length).toBe(before)
  })
})
