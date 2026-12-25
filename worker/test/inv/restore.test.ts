import { describe, expect, it } from 'vitest'
import { buildRestoreSql } from '../../../tools/restore-backup-lib.mjs'
import { month } from '../baocao/helpers'
import { db } from '../ghichi/helpers'
import { countOf, readDay, runBackup, tableRows, TABLES, wipeAll } from '../saoluu/helpers'
import { REPORT_MONTHS, useGolden } from './helpers'

/** 20:00 UTC 15/01/2026 = 03:00 VN 16/01/2026. */
const RUN = '2026-01-15T20:00:00Z'
const DAY = '2026-01-16'

describe('inv: sao lưu và khôi phục nguyên vẹn', () => {
  useGolden()

  it('AC-INV-14: sao lưu D1 golden rồi khôi phục vào D1 rỗng cho mọi bảng giống hệt và API báo cáo cho kết quả giống hệt', async () => {
    await runBackup(RUN) // moves the fake clock to the run time; both report reads below use that same clock
    const snapshot: Record<string, Record<string, unknown>[]> = {}
    for (const t of TABLES) snapshot[t] = await tableRows(t)
    expect(snapshot['txn']?.length).toBe(await countOf('txn'))
    expect(snapshot['txn']?.length).toBeGreaterThan(300)
    expect(snapshot['change_log']?.length).toBeGreaterThan(400)
    const reportsBefore = []
    for (const m of REPORT_MONTHS) reportsBefore.push(await month(m))

    const files = await readDay(DAY)
    expect(Object.keys(files).sort()).toEqual([...TABLES].sort())

    await wipeAll()
    expect(await countOf('txn')).toBe(0)
    expect(await countOf('category')).toBe(0)

    const statements = buildRestoreSql(files)
    expect(statements.length).toBeGreaterThan(800)
    for (let i = 0; i < statements.length; i += 100) {
      await db.batch(statements.slice(i, i + 100).map((s) => db.prepare(s)))
    }

    for (const t of TABLES) {
      const after = await tableRows(t)
      expect(after.length, `${t} count`).toBe(snapshot[t]?.length)
      expect(after, t).toEqual(snapshot[t])
    }
    for (const [i, m] of REPORT_MONTHS.entries()) {
      expect(await month(m), `báo cáo ${m} trên D1 khôi phục`).toEqual(reportsBefore[i])
    }
  }, 300_000)
})
