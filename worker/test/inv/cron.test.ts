import { describe, expect, it } from 'vitest'
import { cronWith } from '../baocao/helpers'
import { db, testEnv } from '../ghichi/helpers'
import { bucket, listKeys } from '../saoluu/helpers'
import { useGolden } from './helpers'

/** Days around the golden data (month starts, fixed-cost due days and reminder days, today, and days just after it). */
const DAYS = [
  '2025-08-08',
  '2025-12-31',
  '2026-01-01',
  '2026-01-05',
  '2026-01-08',
  '2026-01-16',
  '2026-02-01',
  '2026-02-05',
  '2026-02-08',
  '2026-02-10',
  '2026-02-15',
]
/** Job hours of the hourly cron: 07:00 VN fixed costs, 21:00 VN pace alerts, 03:00 VN backup, 08:00 VN on the 1st. */
function runsFor(day: string): string[] {
  const hours = ['00:00', '14:00', '20:00']
  if (day.endsWith('-01')) hours.push('01:00')
  return hours.map((h) => `${day}T${h}:00Z`)
}

async function snapshot(): Promise<string> {
  const occ = (await db.prepare('SELECT * FROM fixed_occurrence ORDER BY id').all()).results
  const alerts = (await db.prepare('SELECT * FROM alert_sent ORDER BY kind, scope, period').all()).results
  const runs = (await db.prepare('SELECT * FROM cron_run ORDER BY job, run_key').all()).results
  const keys = await listKeys('')
  return JSON.stringify({ occ, alerts, runs, keys })
}

describe('inv: cron idempotent', () => {
  useGolden()

  it('AC-INV-07: chạy mỗi cron 2 lần cho cùng thời điểm thì lần 2 không thêm fixed_occurrence, alert_sent, tin Telegram hay object R2 mới', async () => {
    let firstRunMessages = 0
    const occCount = async (): Promise<number> =>
      (await db.prepare('SELECT COUNT(*) AS n FROM fixed_occurrence').first<{ n: number }>())?.n ?? 0
    const occurrencesBefore = await occCount()

    for (const day of DAYS) {
      for (const iso of runsFor(day)) {
        const first = await cronWith(testEnv, iso)
        firstRunMessages += first.filter((c) => c.method === 'sendMessage').length
        const afterFirst = await snapshot()
        const second = await cronWith(testEnv, iso)
        const afterSecond = await snapshot()
        expect(second.filter((c) => c.method === 'sendMessage'), `tin gửi lần 2 lúc ${iso}`).toHaveLength(0)
        expect(second, `lệnh Telegram lần 2 lúc ${iso}`).toEqual([])
        expect(afterSecond, `D1/R2 sau lần 2 lúc ${iso}`).toBe(afterFirst)
      }
    }
    // the check is not vacuous: the runs did create occurrences, send reminders and write backups
    expect(await occCount()).toBeGreaterThan(occurrencesBefore)
    expect(firstRunMessages).toBeGreaterThan(0)
    const keys = await listKeys('backup/')
    expect(keys.length).toBeGreaterThanOrEqual(15)
    const sample = await bucket.get(keys[0] ?? '')
    expect(sample).not.toBeNull()
  }, 600_000)
})
