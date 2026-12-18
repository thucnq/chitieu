import { describe, expect, it } from 'vitest'
import {
  alerts,
  db,
  insertTxn,
  makeCard,
  messages,
  pressCb,
  runCron,
  seedBudget,
  setNow,
  snapshot,
  allTxn,
  useHanmucHarness,
} from './helpers'
import type { TgCall } from './helpers'

async function save(text: string): Promise<TgCall[]> {
  const card = await makeCard(text)
  const { calls } = await pressCb(card.messageId, `d:${card.draftId}:save`)
  return calls
}
const marks = (rs: { kind: string; scope: string; period: string }[]): string[] =>
  rs.map((r) => `${r.kind}|${r.scope}|${r.period}`)

describe('hanmuc instant alerts', () => {
  useHanmucHarness()

  it('AC-HANMUC-07: lên 80% báo ⚠️, lên 103% báo 🚨, alert_sent ghi mốc 80 và 100 của tháng', async () => {
    await seedBudget('chi_di_cho', 3000000)
    await insertTxn({
      id: 't0',
      code: 'a000',
      amount: 2300000,
      category: 'chi_di_cho',
      date: '2026-12-02',
    })

    const c1 = await save('rau 100k')
    expect(messages(c1)).toEqual(['⚠️ Đi chợ đã dùng 80% hạn mức tháng (2,4tr / 3tr)'])
    expect(marks(await alerts())).toEqual(['moc80|chi_di_cho|2026-12'])

    const c2 = await save('rau 700k')
    expect(messages(c2)).toEqual(['🚨 Đi chợ đã vượt hạn mức tháng (3,1tr / 3tr)'])
    expect(marks(await alerts())).toEqual(['moc100|chi_di_cho|2026-12', 'moc80|chi_di_cho|2026-12'])
  })

  it('AC-HANMUC-07: một giao dịch vượt cả 80% và 100% chỉ gửi tin mốc 100% và ghi cả hai mốc', async () => {
    await seedBudget('chi_di_cho', 3000000)
    await insertTxn({
      id: 't0',
      code: 'a000',
      amount: 2300000,
      category: 'chi_di_cho',
      date: '2026-12-02',
    })

    const calls = await save('rau 800k')
    expect(messages(calls)).toEqual(['🚨 Đi chợ đã vượt hạn mức tháng (3,1tr / 3tr)'])
    expect(marks(await alerts())).toEqual(['moc100|chi_di_cho|2026-12', 'moc80|chi_di_cho|2026-12'])
  })

  it('AC-HANMUC-07: dưới 80% thì không báo và không ghi alert_sent', async () => {
    await seedBudget('chi_di_cho', 3000000)
    await insertTxn({
      id: 't0',
      code: 'a000',
      amount: 2000000,
      category: 'chi_di_cho',
      date: '2026-12-02',
    })
    const calls = await save('rau 100k')
    expect(messages(calls)).toEqual([])
    expect(await alerts()).toEqual([])
  })

  it('AC-HANMUC-08: mỗi mốc báo một lần mỗi tháng, sang tháng mới báo lại', async () => {
    await seedBudget('chi_di_cho', 3000000)
    await insertTxn({
      id: 't0',
      code: 'a000',
      amount: 2300000,
      category: 'chi_di_cho',
      date: '2026-12-02',
    })

    const first = await save('rau 100k')
    expect(messages(first)).toEqual(['⚠️ Đi chợ đã dùng 80% hạn mức tháng (2,4tr / 3tr)'])

    // xoá giao dịch vừa lưu để xuống dưới 80%, rồi lưu lại để lên trên 80%
    const saved = (await allTxn()).find((t) => t.amount === 100000)
    expect(saved).toBeDefined()
    await db.prepare('UPDATE txn SET deleted_at = 1 WHERE id = ?').bind(saved!.id).run()
    const again = await save('rau 100k')
    expect(messages(again)).toEqual([])
    expect(marks(await alerts())).toEqual(['moc80|chi_di_cho|2026-12'])

    // tháng 1/2027: hạn mức vẫn áp dụng, vượt 80% thì báo lại
    setNow('2027-01-16T03:00:00Z')
    await insertTxn({
      id: 't1',
      code: 'b001',
      amount: 2300000,
      category: 'chi_di_cho',
      date: '2027-01-02',
    })
    const jan = await save('rau 100k')
    expect(messages(jan)).toEqual(['⚠️ Đi chợ đã dùng 80% hạn mức tháng (2,4tr / 3tr)'])
    expect(marks(await alerts())).toEqual(['moc80|chi_di_cho|2026-12', 'moc80|chi_di_cho|2027-01'])
  })

  it('AC-HANMUC-09: nhập muộn giao dịch tháng 11 làm vượt hạn mức thì lưu vào tháng 11, không cảnh báo', async () => {
    await seedBudget('chi_di_cho', 3000000)
    await insertTxn({
      id: 't0',
      code: 'a000',
      amount: 2900000,
      category: 'chi_di_cho',
      date: '2026-11-20',
    })
    const card = await makeCard('rau 200k')
    await db
      .prepare('UPDATE draft SET txn_date = ? WHERE id = ?')
      .bind('2026-11-30', card.draftId)
      .run()
    const before = await alerts()

    const { calls } = await pressCb(card.messageId, `d:${card.draftId}:save`)
    const t = (await allTxn()).find((x) => x.amount === 200000)
    expect(t?.txn_date).toBe('2026-11-30')
    expect(messages(calls)).toEqual([])
    expect(await alerts()).toEqual(before)
    expect(await alerts()).toEqual([])
  })

  it('AC-HANMUC-14: hạn mức tổng cũng báo khi tổng chi linh hoạt vượt 80%', async () => {
    await seedBudget('tong', 15000000)
    await insertTxn({
      id: 't0',
      code: 'a000',
      amount: 11900000,
      category: 'chi_an_uong',
      date: '2026-12-02',
    })

    const calls = await save('rau 200k')
    expect(messages(calls)).toEqual([
      '⚠️ Tổng chi linh hoạt đã dùng 80% hạn mức tháng (12,1tr / 15tr)',
    ])
    expect(marks(await alerts())).toEqual(['moc80|tong|2026-12'])
  })
})

describe('hanmuc speed alerts (cron 21:00 VN)', () => {
  useHanmucHarness('2026-12-12T03:00:00Z')
  const AT_21 = '2026-12-12T14:00:00Z'

  async function seedSpeedScenario(): Promise<void> {
    await seedBudget('chi_di_cho', 3000000)
    await seedBudget('chi_an_uong', 2000000)
    await seedBudget('chi_xang_xe', 1000000)
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 2100000,
      category: 'chi_di_cho',
      date: '2026-12-03',
    })
    await insertTxn({
      id: 't2',
      code: 'a002',
      amount: 1500000,
      category: 'chi_an_uong',
      date: '2026-12-04',
    })
    await insertTxn({
      id: 't3',
      code: 'a003',
      amount: 200000,
      category: 'chi_xang_xe',
      date: '2026-12-05',
    })
  }

  it('AC-HANMUC-10: 21:00 gửi một tin gộp hai dòng, không có Xăng xe, ghi alert_sent tocdo', async () => {
    await seedSpeedScenario()
    const calls = await runCron(AT_21)
    const sent = messages(calls)
    expect(sent).toHaveLength(1)
    const lines = sent[0]!.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(
      /^⚠️ Ăn uống: đã tiêu 75% khi tháng mới qua 39%\. Cứ đà này cuối tháng vượt ~\d+(,\d)?tr\.$/,
    )
    expect(lines[1]).toBe(
      '⚠️ Đi chợ: đã tiêu 70% khi tháng mới qua 39%. Cứ đà này cuối tháng vượt ~2,4tr.',
    )
    expect(sent[0]).not.toContain('Xăng xe')
    expect(marks(await alerts())).toEqual([
      'tocdo|chi_an_uong|2026-12-12',
      'tocdo|chi_di_cho|2026-12-12',
    ])
  })

  it('AC-HANMUC-11: không có gì vượt dự phóng thì không gọi sendMessage', async () => {
    await seedBudget('chi_di_cho', 3000000)
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 1000000,
      category: 'chi_di_cho',
      date: '2026-12-03',
    })
    const calls = await runCron(AT_21)
    expect(messages(calls)).toEqual([])
    expect(await alerts()).toEqual([])
  })

  it('AC-HANMUC-11: chưa có hạn mức nào thì không gọi sendMessage', async () => {
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 9000000,
      category: 'chi_di_cho',
      date: '2026-12-03',
    })
    const calls = await runCron(AT_21)
    expect(messages(calls)).toEqual([])
  })

  it('AC-HANMUC-11: ngoài 21:00 giờ VN cron không gửi gì dù có hạn mức vượt dự phóng', async () => {
    await seedSpeedScenario()
    const before = await snapshot()
    for (const iso of ['2026-12-12T13:00:00Z', '2026-12-12T15:00:00Z', '2026-12-12T02:00:00Z']) {
      const calls = await runCron(iso)
      expect(messages(calls), iso).toEqual([])
    }
    expect(await snapshot()).toBe(before)
  })

  it('AC-HANMUC-12: mỗi danh mục tối đa một lần trong 7 ngày, ngày thứ 7 báo lại', async () => {
    await seedBudget('chi_di_cho', 3000000)
    await seedBudget('chi_xang_xe', 1000000)
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 2100000,
      category: 'chi_di_cho',
      date: '2026-12-03',
    })
    await insertTxn({
      id: 't3',
      code: 'a003',
      amount: 360000,
      category: 'chi_xang_xe',
      date: '2026-12-05',
    })

    const d12 = messages(await runCron('2026-12-12T14:00:00Z'))
    expect(d12).toHaveLength(1)
    expect(d12[0]).toContain('Đi chợ')
    expect(d12[0]).not.toContain('Xăng xe')

    expect(messages(await runCron('2026-12-13T14:00:00Z'))).toEqual([])

    // ngày 14 Xăng xe mới đủ điều kiện, Đi chợ vẫn im
    await insertTxn({
      id: 't4',
      code: 'a004',
      amount: 600000,
      category: 'chi_xang_xe',
      date: '2026-12-14',
    })
    const d14 = messages(await runCron('2026-12-14T14:00:00Z'))
    expect(d14).toHaveLength(1)
    expect(d14[0]).toContain('⚠️ Xăng xe: ')
    expect(d14[0]).not.toContain('Đi chợ')

    for (const d of [15, 16, 17, 18]) {
      const sent = messages(await runCron(`2026-12-${d}T14:00:00Z`))
      expect(sent, `ngày ${d}`).toEqual([])
    }

    const d19 = messages(await runCron('2026-12-19T14:00:00Z'))
    expect(d19).toHaveLength(1)
    expect(d19[0]!.split('\n')).toHaveLength(1)
    expect(d19[0]).toContain('⚠️ Đi chợ: đã tiêu 70% khi tháng mới qua 61%.')
    expect(d19[0]).not.toContain('Xăng xe')
    expect(marks(await alerts())).toEqual([
      'tocdo|chi_di_cho|2026-12-12',
      'tocdo|chi_di_cho|2026-12-19',
      'tocdo|chi_xang_xe|2026-12-14',
    ])
  })

  it('AC-HANMUC-13: chạy lại cron cùng ngày không gửi thêm và không ghi thêm', async () => {
    await seedSpeedScenario()
    expect(messages(await runCron(AT_21))).toHaveLength(1)
    const after = await snapshot()
    expect(messages(await runCron(AT_21))).toEqual([])
    expect(messages(await runCron('2026-12-12T14:30:00Z'))).toEqual([])
    expect(await snapshot()).toBe(after)
  })

  it('AC-HANMUC-14: cron cũng xét tốc độ của hạn mức tổng, tên Tổng chi linh hoạt', async () => {
    await seedBudget('tong', 15000000)
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 6000000,
      category: 'chi_an_uong',
      date: '2026-12-04',
    })
    const sent = messages(await runCron(AT_21))
    expect(sent).toEqual([
      '⚠️ Tổng chi linh hoạt: đã tiêu 40% khi tháng mới qua 39%. Cứ đà này cuối tháng vượt ~500k.',
    ])
    expect(marks(await alerts())).toEqual(['tocdo|tong|2026-12-12'])
  })

  it('AC-HANMUC-14: tổng đứng cuối tin gộp, sau các danh mục', async () => {
    await seedBudget('tong', 5000000)
    await seedBudget('chi_di_cho', 3000000)
    await insertTxn({
      id: 't1',
      code: 'a001',
      amount: 2100000,
      category: 'chi_di_cho',
      date: '2026-12-03',
    })
    await insertTxn({
      id: 't2',
      code: 'a002',
      amount: 3000000,
      category: 'chi_khac',
      date: '2026-12-04',
    })
    const sent = messages(await runCron(AT_21))
    expect(sent).toHaveLength(1)
    const lines = sent[0]!.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/^⚠️ Đi chợ: /)
    expect(lines[1]).toMatch(/^⚠️ Tổng chi linh hoạt: /)
  })
})
