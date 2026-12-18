import { describe, expect, it } from 'vitest'
import {
  CHONG,
  db,
  ensureMembers,
  insertTxn,
  lastOf,
  makeCard,
  pressCb,
  useHarness,
} from './helpers'

async function budget(id: string, scope: string, amount: number, month: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO budget (id, scope, category_id, amount, effective_month, created_by_id, created_at) VALUES (?, ?, ?, ?, ?, '1001', 0)",
    )
    .bind(id, scope, scope, amount, month)
    .run()
}

describe('ghichi budget line', () => {
  useHarness()

  it('AC-GHICHI-13: thẻ Đã lưu có dòng hạn mức, danh mục không có hạn mức thì không có dòng', async () => {
    await ensureMembers()
    await budget('b-1', 'chi_di_cho', 3000000, '2026-11')
    await db.batch([
      db.prepare(
        "INSERT INTO fixed_template (id, short_code, name, category_id, due_day, spender_id, amount, first_month, created_at, updated_at) VALUES ('ft-1', 'ft01', 'Cố định', 'chi_di_cho', 1, '1001', 800000, '2026-12', 0, 0)",
      ),
      db.prepare(
        "INSERT INTO fixed_occurrence (id, template_id, month, due_date, status, created_at, updated_at) VALUES ('fo-1', 'ft-1', '2026-12', '2026-12-01', 'da_tra', 0, 0)",
      ),
    ])
    await insertTxn({
      id: 't-1',
      code: 'a001',
      amount: 2000000,
      category: 'chi_di_cho',
      date: '2026-12-02',
    })
    await insertTxn({
      id: 't-2',
      code: 'a002',
      amount: 70000,
      category: 'chi_di_cho',
      date: '2026-12-10',
    })
    // không tính: đã xoá, tháng trước, danh mục khác, chi cố định
    await insertTxn({
      id: 't-3',
      code: 'a003',
      amount: 500000,
      category: 'chi_di_cho',
      date: '2026-12-05',
      deletedAt: 1,
    })
    await insertTxn({
      id: 't-4',
      code: 'a004',
      amount: 1000000,
      category: 'chi_di_cho',
      date: '2026-11-30',
    })
    await insertTxn({
      id: 't-5',
      code: 'a005',
      amount: 400000,
      category: 'chi_xang_xe',
      date: '2026-12-05',
    })
    await insertTxn({
      id: 't-6',
      code: 'a006',
      amount: 800000,
      category: 'chi_di_cho',
      date: '2026-12-01',
      occurrenceId: 'fo-1',
    })

    const card = await makeCard('rau 30k', CHONG)
    const { calls } = await pressCb(card.messageId, `d:${card.draftId}:save`, CHONG)
    const lines = lastOf(calls, 'editMessageText')!.params.text!.split('\n')
    expect(lines[0]).toMatch(/^✅ Đã lưu · /)
    expect(lines[1]).toContain('Chi · 30.000 ₫')
    expect(lines).toContain('Đi chợ: 2,1tr / 3tr · 70%')

    const noBudget = await makeCard('xăng 80k', CHONG)
    const res = await pressCb(noBudget.messageId, `d:${noBudget.draftId}:save`, CHONG)
    const text = lastOf(res.calls, 'editMessageText')!.params.text!
    expect(text).toMatch(/^✅ Đã lưu · /)
    expect(text).not.toContain('%')
    expect(text).not.toContain(' / ')
  })
})
