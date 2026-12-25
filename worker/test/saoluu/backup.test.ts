import { describe, expect, it, vi } from 'vitest'
import {
  bucket,
  columnsOf,
  countOf,
  db,
  FAIL_TEXT,
  GROUP,
  insertTxn,
  key,
  listKeys,
  ofMethod,
  parseNdjson,
  readText,
  RUN_1,
  runBackup,
  runCronWith,
  SECRET_NOTE,
  seedGolden,
  tableRows,
  TABLES,
  testEnv,
  useSaoluuHarness,
  userTables,
} from './helpers'

const expectedKeys = TABLES.map((t) => key(t)).sort()

describe('saoluu cron backup', () => {
  useSaoluuHarness()

  it('AC-SAOLUU-01: 20:00 UTC 15/12 ghi đúng 15 file backup/2026-12-16/<bảng>.ndjson, số dòng = COUNT(*), mỗi dòng đủ cột', async () => {
    // guard: the 15 tables of the contract are exactly the user tables of the schema
    expect(await userTables()).toEqual([...TABLES].sort())
    await seedGolden()

    await runBackup(RUN_1)

    expect(await listKeys('backup/')).toEqual(expectedKeys)
    for (const table of TABLES) {
      const text = await readText(key(table))
      expect(text, table).not.toBeNull()
      const lines = parseNdjson(text ?? '')
      expect(lines.length, `${table} rows`).toBe(await countOf(table))
      expect(lines.length, `${table} not empty`).toBeGreaterThan(0)
      const cols = await columnsOf(table)
      for (const row of lines) expect(Object.keys(row).sort(), table).toEqual([...cols].sort())
      // content equals the table, in rowid order, NULL kept as null
      expect(lines, table).toEqual(await tableRows(table))
      expect((text ?? '').endsWith('\n'), `${table} ends with newline`).toBe(true)
    }
  })

  it('AC-SAOLUU-01: giờ khác 20:00 UTC không sao lưu', async () => {
    await seedGolden()
    await runCronWith(testEnv, '2026-12-15T19:00:00Z')
    await runCronWith(testEnv, '2026-12-15T21:00:00Z')
    expect(await listKeys('backup/')).toEqual([])
  })

  it('AC-SAOLUU-02: bảng rỗng cho file 0 byte, bảng 25.000 dòng đủ 25.000 dòng', async () => {
    await db
      .prepare(
        `WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 25000)
         INSERT INTO processed_update (update_id, at) SELECT n, n * 1000 FROM s`,
      )
      .run()
    expect(await countOf('processed_update')).toBe(25000)
    expect(await countOf('cron_run')).toBe(0)

    await runBackup(RUN_1)

    const empty = await bucket.get(key('cron_run'))
    expect(empty).not.toBeNull()
    expect(empty?.size).toBe(0)
    expect(await empty?.text()).toBe('')

    const big = await readText(key('processed_update'))
    const lines = (big ?? '').split('\n')
    expect(lines.at(-1)).toBe('')
    expect(lines.length - 1).toBe(25000)
    const first = JSON.parse(lines[0] ?? '{}') as { update_id: number; at: number }
    const last = JSON.parse(lines[24999] ?? '{}') as { update_id: number; at: number }
    expect(first).toEqual({ update_id: 1, at: 1000 })
    expect(last).toEqual({ update_id: 25000, at: 25000000 })
    const ids = new Set(lines.slice(0, 25000).map((l) => (JSON.parse(l) as { update_id: number }).update_id))
    expect(ids.size).toBe(25000)
  }, 30000)

  it('AC-SAOLUU-03: giữ 90 ngày, xoá thư mục 2026-09-16 và 2026-09-17, giữ 2026-09-18 và 2026-12-15', async () => {
    const days = ['2026-09-16', '2026-09-17', '2026-09-18', '2026-12-15', '2026-01-02']
    for (const d of days) {
      await bucket.put(key('txn', d), '{"id":"old"}\n')
      await bucket.put(key('member', d), '')
    }

    await runBackup(RUN_1)

    const keys = await listKeys('backup/')
    for (const gone of ['2026-09-16', '2026-09-17', '2026-01-02'])
      expect(
        keys.filter((k) => k.startsWith(`backup/${gone}/`)),
        gone,
      ).toEqual([])
    for (const kept of ['2026-09-18', '2026-12-15'])
      expect(
        keys.filter((k) => k.startsWith(`backup/${kept}/`)),
        kept,
      ).toEqual([key('member', kept), key('txn', kept)])
    expect(keys).toEqual(expect.arrayContaining(expectedKeys))
    expect(await readText(key('txn', '2026-12-15'))).toBe('{"id":"old"}\n')
  })

  it('AC-SAOLUU-04: chạy lại cùng ngày ghi đè cùng khoá, file giao dịch thêm 1 dòng', async () => {
    await seedGolden()
    await runBackup(RUN_1)
    const before = await listKeys('backup/')
    const txnBefore = parseNdjson((await readText(key('txn'))) ?? '')
    expect(before).toEqual(expectedKeys)

    await insertTxn({ id: 't-new', code: 'ZZZZ', amount: 12345, category: 'chi_di_cho', date: '2026-12-16' })
    await runBackup('2026-12-15T20:30:00Z')

    expect(await listKeys('backup/')).toEqual(before)
    const txnAfter = parseNdjson((await readText(key('txn'))) ?? '')
    expect(txnAfter.length).toBe(txnBefore.length + 1)
    expect(txnAfter.map((r) => r.id)).toContain('t-new')
    expect(await countOf('txn')).toBe(txnAfter.length)
    expect(await bucket.head(key('member'))).not.toBeNull()
  })

  it('AC-SAOLUU-05: R2 put ném lỗi thì gửi đúng 1 tin cảnh báo, log chỉ có mã lỗi, không có nội dung dòng', async () => {
    await seedGolden()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failing = {
      put: () => Promise.reject(Object.assign(new Error('R2 put failed (10043)'), { name: 'R2Error' })),
      get: bucket.get.bind(bucket),
      head: bucket.head.bind(bucket),
      list: bucket.list.bind(bucket),
      delete: bucket.delete.bind(bucket),
    }

    const calls = await runCronWith({ ...testEnv, BACKUP: failing }, RUN_1)

    const sent = ofMethod(calls, 'sendMessage')
    expect(sent).toHaveLength(1)
    expect(sent[0]?.params.text).toBe(FAIL_TEXT)
    expect(sent[0]?.params.chat_id).toBe(GROUP)
    expect(logged).toHaveBeenCalled()
    const dump = logged.mock.calls
      .flat()
      .map((a) =>
        a instanceof Error ? `${a.name} ${a.message} ${a.stack ?? ''}` : typeof a === 'string' ? a : JSON.stringify(a),
      )
      .join('\n')
    expect(dump).not.toContain(SECRET_NOTE.slice(0, 12))
    expect(dump).not.toContain('ZXQ-7731')
    expect(dump).not.toContain('Bác Tư')
    expect(dump).not.toContain('1500000')
    expect(await listKeys('backup/')).toEqual([])
  })

  it('AC-SAOLUU-05: sao lưu thành công thì không gửi tin cảnh báo', async () => {
    await seedGolden()
    const calls = await runBackup(RUN_1)
    expect(ofMethod(calls, 'sendMessage').filter((c) => (c.params.text ?? '').includes('Sao lưu'))).toEqual([])
  })
})
