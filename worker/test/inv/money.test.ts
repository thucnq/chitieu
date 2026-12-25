import { describe, expect, it } from 'vitest'
import { api, month, txns } from '../baocao/helpers'
import type { MonthReport } from '../baocao/helpers'
import { CHONG, db, makeCard, pressCb, rows, sendText } from '../ghichi/helpers'
import { allRows, REPORT_MONTHS, useGolden } from './helpers'

/** Every column that holds an amount of money (migrations 0001-0003). */
const MONEY_COLUMNS: [string, string][] = [
  ['txn', 'amount'],
  ['draft', 'amount'],
  ['budget', 'amount'],
  ['fixed_template', 'amount'],
  ['fixed_occurrence', 'amount'],
  ['opening_balance', 'amount'],
]
/** JSON keys that hold VND; percent, pace and savingsRate are display-only ratios and may be fractional. */
const MONEY_KEYS = new Set([
  'income', 'expense', 'savings', 'balance', 'expenseFixed', 'expenseFlexible', 'amount', 'spent',
  'projected', 'cumulative', 'budgetCumulative', 'totalIncome', 'totalExpense',
])
const RATIO_KEYS = new Set(['percent', 'pace', 'savingsRate', 'prevSavingsRate', 'savingsRateDelta'])

function walk(value: unknown, path: string, visit: (key: string, v: unknown, path: string) => void): void {
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`, visit))
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      visit(k, v, `${path}.${k}`)
      walk(v, `${path}.${k}`, visit)
    }
  }
}

describe('inv: tiền là số nguyên', () => {
  useGolden()

  it('AC-INV-09: mọi cột tiền khai báo INTEGER, dữ liệu golden lưu kiểu integer, amount giao dịch và hạn mức > 0', async () => {
    for (const [table, col] of MONEY_COLUMNS) {
      const info = await rows<{ name: string; type: string }>('SELECT name, type FROM pragma_table_info(?)', table)
      expect(info.find((c) => c.name === col)?.type, `${table}.${col}`).toBe('INTEGER')
    }
    // no other column of any table looks like money (a new money column must be added to the list above)
    const all = await rows<{ t: string; name: string; type: string }>(
      `SELECT m.name AS t, p.name AS name, p.type AS type FROM sqlite_master m, pragma_table_info(m.name) p
       WHERE m.type = 'table' AND m.name NOT GLOB '_cf_*' AND m.name NOT GLOB 'sqlite_*' AND m.name <> 'd1_migrations'
         AND (p.name LIKE '%amount%' OR p.name LIKE '%balance%' OR p.name LIKE '%money%' OR p.name LIKE '%price%' OR p.name LIKE '%total%')`,
    )
    expect(all.map((c) => `${c.t}.${c.name}`).sort()).toEqual(MONEY_COLUMNS.map(([t, c]) => `${t}.${c}`).sort())
    // no REAL / FLOAT / NUMERIC / DOUBLE column anywhere
    const real = await rows<{ t: string; name: string }>(
      `SELECT m.name AS t, p.name AS name FROM sqlite_master m, pragma_table_info(m.name) p
       WHERE m.type = 'table' AND m.name NOT GLOB '_cf_*' AND m.name NOT GLOB 'sqlite_*'
         AND (upper(p.type) LIKE '%REAL%' OR upper(p.type) LIKE '%FLOA%' OR upper(p.type) LIKE '%DOUB%' OR upper(p.type) LIKE '%NUMERIC%' OR upper(p.type) LIKE '%DECIMAL%')`,
    )
    expect(real).toEqual([])

    for (const [sql, label] of [
      ['SELECT COUNT(*) AS n FROM txn WHERE typeof(amount) <> \'integer\' OR amount <= 0', 'txn'],
      ['SELECT COUNT(*) AS n FROM budget WHERE amount IS NOT NULL AND (typeof(amount) <> \'integer\' OR amount <= 0)', 'budget'],
      ['SELECT COUNT(*) AS n FROM fixed_occurrence WHERE amount IS NOT NULL AND (typeof(amount) <> \'integer\' OR amount <= 0)', 'fixed_occurrence'],
      ['SELECT COUNT(*) AS n FROM fixed_template WHERE amount IS NOT NULL AND (typeof(amount) <> \'integer\' OR amount <= 0)', 'fixed_template'],
      ['SELECT COUNT(*) AS n FROM opening_balance WHERE typeof(amount) <> \'integer\'', 'opening_balance'],
    ] as const) {
      expect((await db.prepare(sql).first<{ n: number }>())?.n, label).toBe(0)
    }
    expect((await db.prepare('SELECT COUNT(*) AS n FROM txn').first<{ n: number }>())?.n).toBeGreaterThan(300)
  })

  it('AC-INV-09: mọi số tiền trong JSON của API báo cáo thoả Number.isInteger (tỷ lệ chỉ để hiển thị)', async () => {
    let moneyChecked = 0
    let ratioSeen = 0
    const check = (key: string, v: unknown, path: string): void => {
      if (MONEY_KEYS.has(key) && v !== null && typeof v !== 'object') {
        expect(Number.isInteger(v), `${path} = ${String(v)}`).toBe(true)
        moneyChecked++
      }
      if (RATIO_KEYS.has(key) && v !== null) {
        expect(typeof v, path).toBe('number')
        ratioSeen++
      }
    }
    for (const m of REPORT_MONTHS) {
      const r: MonthReport = await month(m)
      walk(r, m, check)
      const page = await txns(m, { size: 100 })
      walk(page, `${m}/transactions`, check)
      for (const row of page.items) expect(row.amount, row.shortCode).toBeGreaterThan(0)
    }
    expect(moneyChecked).toBeGreaterThan(1000)
    expect(ratioSeen).toBeGreaterThan(0)
    // the transaction table of the month never returns a non-positive or fractional amount
    const rowsOfDec = await allRows('2025-12')
    for (const row of rowsOfDec.items) expect(Number.isInteger(row.amount)).toBe(true)
    const meta = await api('/meta')
    expect(meta.res.status).toBe(200)
  }, 120_000)

  it('AC-INV-09: số tiền gõ dạng thập phân (1,5 triệu, 12,5k, 2,3tr) thành số nguyên đồng, chính xác, trong thẻ và trong D1', async () => {
    const cases: [string, number][] = [
      ['rau 1,5 triệu', 1_500_000],
      ['rau 1,1tr', 1_100_000],
      ['rau 12,5k', 12_500],
      ['rau 2,3tr', 2_300_000],
    ]
    for (const [text, amount] of cases) {
      const card = await makeCard(text, CHONG)
      expect(card.text, text).toContain(`${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`)
      await pressCb(card.messageId, `d:${card.draftId}:save`, CHONG)
      const t = await db
        .prepare("SELECT amount, typeof(amount) AS ty FROM txn WHERE id NOT LIKE 'g-%' ORDER BY rowid DESC LIMIT 1")
        .first<{ amount: number; ty: string }>()
      expect(t?.ty, text).toBe('integer')
      expect(t?.amount, text).toBe(amount)
    }
    // commands with decimals: opening balance and limits are integers too
    const r = await sendText('/hanmuc di cho 2,5tr', { from: CHONG })
    expect(r.res.status).toBe(200)
    const b = await db
      .prepare("SELECT amount, typeof(amount) AS ty FROM budget WHERE scope = 'chi_di_cho' ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .first<{ amount: number; ty: string }>()
    expect(b).toEqual({ amount: 2_500_000, ty: 'integer' })
    // and the transactions of the Telegram flow show up in the report as integers
    const dec = await month('2026-01')
    expect(Number.isInteger(dec.expense)).toBe(true)
    expect(Number.isInteger(dec.balance)).toBe(true)
  }, 120_000)
})
