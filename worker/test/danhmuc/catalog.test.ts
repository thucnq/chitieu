import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import {
  findCategory,
  listCategories,
  loadParseContext,
  parseMembers,
  type Member,
} from '../../src/features/danhmuc/catalog'
import { parse } from '../../src/features/parser/parse'

const db = env.DB
const NOW = new Date('2026-12-16T03:00:00Z')
const MEMBERS: Member[] = parseMembers('1001, 1002', 'Chong Thu, Vo Thu')
const CHONG = '1001'
const VO = '1002'

const EXPECTED_CHI = [
  'Ăn uống',
  'Đi chợ',
  'Xăng xe',
  'Điện nước & Internet',
  'Con cái',
  'Y tế',
  'Mua sắm',
  'Hiếu hỉ',
  'Nhà cửa',
  'Khác',
]
const EXPECTED_THU = ['Lương', 'Thưởng', 'Freelance', 'Đầu tư', 'Khác']

async function rows<T>(sql: string, ...binds: unknown[]): Promise<T[]> {
  const res = await db.prepare(sql).bind(...binds).all<T>()
  return res.results
}

async function parseWith(text: string, sender = VO) {
  const ctx = await loadParseContext(db, MEMBERS, NOW, sender)
  return parse(text, ctx)
}

describe('danhmuc', () => {
  it('AC-DANHMUC-01: có đủ danh mục chi và thu mặc định, tên duy nhất trong cùng loại', async () => {
    const all = await listCategories(db)
    const chi = all.filter((c) => c.kind === 'chi').map((c) => c.name)
    const thu = all.filter((c) => c.kind === 'thu').map((c) => c.name)
    expect([...chi].sort()).toEqual([...EXPECTED_CHI].sort())
    expect([...thu].sort()).toEqual([...EXPECTED_THU].sort())
    expect(new Set(chi).size).toBe(chi.length)
    expect(new Set(thu).size).toBe(thu.length)
    // order: chi before thu, then sort_order
    expect(all.map((c) => c.kind).join(',')).toMatch(/^(chi,)+(thu,)*thu$/)
    const chiOrder = all.filter((c) => c.kind === 'chi').map((c) => c.sortOrder)
    expect(chiOrder).toEqual([...chiOrder].sort((a, b) => a - b))
    // tên duy nhất trong cùng loại do ràng buộc D1
    await expect(
      db
        .prepare(
          "INSERT INTO category (id, kind, name, name_fold, sort_order) VALUES ('chi_dup', 'chi', 'Đi chợ', 'di cho 2', 1)",
        )
        .run(),
    ).rejects.toThrow()
    // cùng tên khác loại thì được ('Khác' có ở cả chi và thu)
    expect(all.filter((c) => c.name === 'Khác')).toHaveLength(2)
  })

  it('AC-DANHMUC-02: mỗi danh mục trừ Khác có >= 3 từ khoá, từ khoá chữ thường không dấu và duy nhất', async () => {
    const counts = await rows<{ id: string; n: number }>(
      `SELECT c.id AS id, COUNT(k.keyword) AS n FROM category c
       LEFT JOIN category_keyword k ON k.category_id = c.id
       WHERE c.name <> 'Khác' AND c.active = 1 GROUP BY c.id`,
    )
    expect(counts.length).toBe(EXPECTED_CHI.length - 1 + EXPECTED_THU.length - 1)
    for (const c of counts) expect(c.n, c.id).toBeGreaterThanOrEqual(3)

    const kws = await rows<{ keyword: string }>('SELECT keyword FROM category_keyword')
    expect(kws.length).toBeGreaterThan(0)
    for (const { keyword } of kws) {
      expect(keyword, keyword).toBe(keyword.toLowerCase())
      expect(keyword, keyword).toBe(keyword.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd'))
    }

    // UNIQUE: một từ khoá chỉ thuộc 1 danh mục
    await expect(
      db.prepare("INSERT INTO category_keyword (keyword, category_id) VALUES ('di cho', 'chi_khac')").run(),
    ).rejects.toThrow()
  })

  it('AC-DANHMUC-03: bí danh chồng/vợ đúng bộ, duy nhất, parser dùng đúng bảng D1', async () => {
    const ctx = await loadParseContext(db, MEMBERS, NOW, VO)
    const byOwner = (id: string) => ctx.aliases.filter((a) => a.spenderId === id).map((a) => a.alias)
    expect(new Set(byOwner(CHONG))).toEqual(new Set(['chong', 'anh', 'ck', 'bo']))
    expect(new Set(byOwner(VO))).toEqual(new Set(['vo', 'em', 'vk', 'me']))
    const all = ctx.aliases.map((a) => a.alias)
    expect(new Set(all).size).toBe(all.length)

    // đổi bí danh trong D1 thì parser đổi theo
    const before = await parseWith('em mua rau 50k', CHONG)
    expect(before[0]?.spenderId).toBe(VO)
    await db.prepare("UPDATE member_alias SET role = 'chong' WHERE alias = 'em'").run()
    try {
      const after = await parseWith('em mua rau 50k', VO)
      expect(after[0]?.spenderId).toBe(CHONG)
    } finally {
      await db.prepare("UPDATE member_alias SET role = 'vo' WHERE alias = 'em'").run()
    }

    // parseMembers: đúng 2 id và 2 tên, ngược lại ném lỗi
    expect(MEMBERS).toEqual([
      { id: CHONG, role: 'chong', name: 'Chong Thu' },
      { id: VO, role: 'vo', name: 'Vo Thu' },
    ])
    expect(() => parseMembers('1001', 'A')).toThrow()
    expect(() => parseMembers('1001,1002,1003', 'A,B,C')).toThrow()
    expect(() => parseMembers('1001,', 'A,B')).toThrow()
    expect(() => parseMembers('1001,1002', 'A')).toThrow()
    expect(() => parseMembers('123,123', 'A,B')).toThrow()
  })

  it('AC-DANHMUC-04: danh mục mới thêm bằng SQL xuất hiện ở danh sách, /hanmuc và parser mà không sửa mã', async () => {
    await db.batch([
      db.prepare(
        "INSERT INTO category (id, kind, name, name_fold, sort_order, active) VALUES ('chi_test_thu_cung', 'chi', 'Thú cưng', 'thu cung', 95, 1)",
      ),
      db.prepare("INSERT INTO category_keyword (keyword, category_id) VALUES ('cat vet', 'chi_test_thu_cung')"),
    ])
    try {
      const list = await listCategories(db, { kind: 'chi' })
      const added = list.find((c) => c.id === 'chi_test_thu_cung')
      expect(added?.name).toBe('Thú cưng')
      expect(added?.nameFold).toBe('thu cung')
      expect(list.every((c) => c.kind === 'chi')).toBe(true)

      // /hanmuc: cùng tên, bỏ dấu và hoa thường
      expect((await findCategory(db, 'chi', 'Thú Cưng'))?.id).toBe('chi_test_thu_cung')
      expect((await findCategory(db, 'chi', 'thu cung'))?.id).toBe('chi_test_thu_cung')
      expect(await findCategory(db, 'thu', 'thu cung')).toBeNull()
      expect((await findCategory(db, 'chi', 'Đi Chợ'))?.id).toBe('chi_di_cho')
      expect((await findCategory(db, 'chi', 'di cho'))?.id).toBe('chi_di_cho')
      expect(await findCategory(db, 'chi', 'khong ton tai')).toBeNull()

      // parser
      const items = await parseWith('cat vet 300k')
      expect(items).toHaveLength(1)
      expect(items[0]?.categoryId).toBe('chi_test_thu_cung')
    } finally {
      await db.batch([
        db.prepare("DELETE FROM category_keyword WHERE category_id = 'chi_test_thu_cung'"),
        db.prepare("DELETE FROM category WHERE id = 'chi_test_thu_cung'"),
      ])
    }
    expect((await listCategories(db)).some((c) => c.id === 'chi_test_thu_cung')).toBe(false)
  })

  it('AC-DANHMUC-05: ngưng dùng Hiếu hỉ không mất giao dịch cũ, không còn trong lựa chọn và parser', async () => {
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1001', 'chong', 'Chong Thu', 0)"),
      db.prepare("INSERT OR IGNORE INTO member (id, role, display_name, updated_at) VALUES ('1002', 'vo', 'Vo Thu', 0)"),
      ...['h001', 'h002', 'h003'].map((code, i) =>
        db
          .prepare(
            `INSERT INTO txn (id, short_code, kind, amount, category_id, spender_id, entered_by_id, txn_date, created_at, updated_at)
             VALUES (?, ?, 'chi', ?, 'chi_hieu_hi', '1001', '1002', ?, 0, 0)`,
          )
          .bind(`txn-hieu-hi-${i}`, code, 100000 * (i + 1), `2026-01-1${i}`),
      ),
    ])
    try {
      expect((await parseWith('đám cưới 500k'))[0]?.categoryId).toBe('chi_hieu_hi')

      await db.prepare("UPDATE category SET active = 0 WHERE id = 'chi_hieu_hi'").run()

      expect((await listCategories(db)).map((c) => c.id)).not.toContain('chi_hieu_hi')
      expect(await findCategory(db, 'chi', 'hieu hi')).toBeNull()
      const items = await parseWith('đám cưới 500k')
      expect(items).toHaveLength(1)
      expect(items[0]?.categoryId).toBe('chi_khac')

      const kept = await rows<{ category_id: string }>(
        "SELECT category_id FROM txn WHERE short_code IN ('h001','h002','h003') AND txn_date < '2026-02-01'",
      )
      expect(kept).toHaveLength(3)
      const withOld = await listCategories(db, { includeInactive: true })
      const names = new Map(withOld.map((c) => [c.id, c.name]))
      for (const t of kept) expect(names.get(t.category_id)).toBe('Hiếu hỉ')
      expect(withOld.find((c) => c.id === 'chi_hieu_hi')?.active).toBe(false)
    } finally {
      await db.prepare("UPDATE category SET active = 1 WHERE id = 'chi_hieu_hi'").run()
      await db.prepare("DELETE FROM txn WHERE short_code IN ('h001','h002','h003')").run()
    }
    expect((await listCategories(db)).map((c) => c.id)).toContain('chi_hieu_hi')
  })

  it('AC-DANHMUC-06: Khác luôn có cho chi và thu, active, parser dùng khi không khớp từ khoá', async () => {
    const khac = (await listCategories(db)).filter((c) => c.name === 'Khác')
    expect(khac.map((c) => c.kind).sort()).toEqual(['chi', 'thu'])
    for (const c of khac) expect(c.active).toBe(true)

    const chi = await parseWith('qwerty 30k')
    expect(chi).toHaveLength(1)
    expect(chi[0]?.categoryId).toBe(khac.find((c) => c.kind === 'chi')?.id)

    const ctx = await loadParseContext(db, MEMBERS, NOW, VO)
    expect(ctx.fallbackCategoryId).toEqual({
      chi: khac.find((c) => c.kind === 'chi')?.id,
      thu: khac.find((c) => c.kind === 'thu')?.id,
    })
    // Khác không có từ khoá riêng làm nhiễu: từ khoá nạp vào ctx đều thuộc danh mục đang hoạt động
    const active = new Set((await listCategories(db)).map((c) => c.id))
    for (const k of ctx.keywords) expect(active.has(k.categoryId), k.keyword).toBe(true)
  })
})
