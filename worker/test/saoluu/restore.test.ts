import { describe, expect, it } from 'vitest'
import { buildRestoreSql } from '../../../tools/restore-backup-lib.mjs'
import {
  countOf,
  db,
  readDay,
  runBackup,
  seedGolden,
  tableRows,
  TABLES,
  useSaoluuHarness,
  wipeAll,
} from './helpers'

describe('saoluu restore round-trip', () => {
  useSaoluuHarness()

  it('AC-SAOLUU-06: backup -> xoá sạch D1 -> khôi phục, mọi bảng giống hệt từng dòng', async () => {
    await seedGolden()
    await runBackup()
    const snapshot: Record<string, Record<string, unknown>[]> = {}
    for (const t of TABLES) snapshot[t] = await tableRows(t)
    const files = await readDay()
    expect(Object.keys(files).sort()).toEqual([...TABLES].sort())

    await wipeAll()
    expect(await countOf('txn')).toBe(0)
    expect(await countOf('category')).toBe(0)

    const statements = buildRestoreSql(files)
    expect(statements.length).toBeGreaterThan(0)
    await db.batch(statements.map((s) => db.prepare(s)))

    for (const t of TABLES) {
      const after = await tableRows(t)
      expect(after.length, `${t} count`).toBe(snapshot[t]?.length)
      expect(after, t).toEqual(snapshot[t])
    }
    // spot checks on the awkward values
    const opening = await tableRows('opening_balance')
    expect(opening[0]?.amount).toBe(-1500000)
    const txn = await db.prepare("SELECT note, draft_id FROM txn WHERE id = 't-1'").first<{
      note: string
      draft_id: string
    }>()
    expect(txn?.note).toContain("'")
    expect(txn?.note).toContain('\n')
    expect(txn?.draft_id).toBe('drf-1')
    const nulls = await db.prepare("SELECT note FROM txn WHERE id = 't-2'").first<{ note: string | null }>()
    expect(nulls?.note).toBeNull()
  }, 30000)

  it('AC-SAOLUU-06: khôi phục xoá dữ liệu cũ của bảng (không trộn): DELETE đứng trước INSERT, bảng con trước bảng cha', () => {
    const files = {
      txn: '',
      member: '{"id":"1001","role":"chong","display_name":"A","updated_at":0}\n',
      category: '',
    }
    const statements = buildRestoreSql(files)
    const firstInsert = statements.findIndex((s) => /^\s*INSERT/i.test(s))
    const deletes = statements.map((s, i) => ({ s, i })).filter((x) => /^\s*DELETE/i.test(x.s))
    expect(deletes).toHaveLength(3)
    for (const d of deletes) expect(d.i).toBeLessThan(firstInsert)
    const at = (t: string): number => deletes.find((d) => new RegExp(`\\b${t}\\b`).test(d.s))?.i ?? -1
    expect(at('txn')).toBeLessThan(at('member'))
    expect(at('txn')).toBeLessThan(at('category'))
  })

  it('AC-SAOLUU-06: tên bảng lạ hoặc tên cột không hợp lệ bị từ chối', () => {
    expect(() => buildRestoreSql({ d1_migrations: '{"id":1}\n' })).toThrow()
    expect(() => buildRestoreSql({ 'txn; DROP TABLE member': '' })).toThrow()
    expect(() => buildRestoreSql({ txn: '{"id\\"; DROP TABLE member; --":"x"}\n' })).toThrow()
    expect(() => buildRestoreSql({ txn: '{"khong_co_cot":"x"}\n' })).toThrow()
  })
})
