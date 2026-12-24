import { describe, expect, it } from 'vitest'
import {
  api,
  month,
  put,
  seedBudget,
  seedFixedExtra,
  seedLog,
  seedOpening,
  txns,
  useReportHarness,
} from './helpers'
import type { ChangePage } from './helpers'

describe('baocao khong lo giao dich da xoa', () => {
  useReportHarness()

  async function seedLive(): Promise<void> {
    await seedOpening(1_000_000, '2026-11-01')
    await seedBudget('tong', 10_000_000, '2026-12')
    await seedBudget('chi_di_cho', 5_000_000, '2026-12')
    await put(
      { kind: 'thu', amount: 30_000_000, date: '2026-11-05', category: 'thu_luong' },
      { amount: 2_000_000, date: '2026-11-10', category: 'chi_di_cho' },
      { kind: 'thu', amount: 30_000_000, date: '2026-12-01', category: 'thu_luong', spender: '1002' },
      { amount: 1_000_000, date: '2026-12-03', category: 'chi_di_cho', note: 'bun bo' },
      { amount: 2_000_000, date: '2026-12-04', category: 'chi_an_uong', spender: '1002' },
    )
    await seedFixedExtra('fx-1', 'FX01', 3_000_000, '2026-12-05', 'occ-1')
  }

  async function seedDeleted(): Promise<void> {
    await put(
      { amount: 9_999_000, date: '2026-12-10', category: 'chi_di_cho', note: 'ghostnote', code: 'del1', deletedAt: 5 },
      { kind: 'thu', amount: 8_888_000, date: '2026-12-11', category: 'thu_thuong', code: 'del2', deletedAt: 5 },
      { amount: 7_777_000, date: '2026-11-12', category: 'chi_xang_xe', code: 'del3', deletedAt: 5 },
      { amount: 6_666_000, date: '2026-12-31', category: 'chi_an_uong', spender: '1002', code: 'del4', deletedAt: 5 },
      { kind: 'thu', amount: 5_555_000, date: '2026-12-02', category: 'thu_luong', code: 'del5', deletedAt: 5 },
    )
  }

  it('AC-BAOCAO-17: báo cáo tháng (tổng, danh mục, người, ngày, xu hướng, số dư, hạn mức, top 10) không đổi khi có giao dịch đã xoá', async () => {
    await seedLive()
    const before12 = await month('2026-12')
    const before11 = await month('2026-11')
    await seedDeleted()
    const after12 = await month('2026-12')
    const after11 = await month('2026-11')
    expect(after12).toEqual(before12)
    expect(after11).toEqual(before11)
    expect(after12.topExpenses.map((t) => t.shortCode)).not.toContain('del1')
  })

  it('AC-BAOCAO-17: bảng chi tiết không có và không cộng giao dịch đã xoá, kể cả khi tìm đúng ghi chú của nó', async () => {
    await seedLive()
    const before = await txns('2026-12', { size: 100 })
    await seedDeleted()
    const after = await txns('2026-12', { size: 100 })
    expect(after).toEqual(before)
    const ghost = await txns('2026-12', { q: 'ghostnote' })
    expect(ghost.total).toBe(0)
    expect(ghost.items).toEqual([])
    const byCat = await txns('2026-12', { category: 'thu_thuong' })
    expect(byCat.total).toBe(0)
    expect(after.items.map((i) => i.shortCode)).not.toContain('del1')
  })

  it('AC-BAOCAO-17: chỉ tab lịch sử có dòng xoá của giao dịch đã xoá', async () => {
    await seedLive()
    await seedDeleted()
    await seedLog({ id: 'log-1', entityId: 'id-del1', code: 'del1', action: 'tao', at: 1_000, after: { amount: 9_999_000 } })
    await seedLog({
      id: 'log-2',
      entityId: 'id-del1',
      code: 'del1',
      action: 'xoa',
      at: 2_000,
      before: { amount: 9_999_000 },
      after: null,
    })
    const { res, body } = await api<ChangePage>('/changes')
    expect(res.status).toBe(200)
    expect(body.items.map((i) => i.id)).toEqual(['log-2', 'log-1'])
    expect(body.items[0]).toMatchObject({ action: 'xoa', entityCode: 'del1', after: null })
  })
})
