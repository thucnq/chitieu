// Categories, keywords and member aliases live in D1 (seeded by migrations): this module is the only reader,
// so the card button, /hanmuc, reports and the parser all see the same list (AC-DANHMUC-04).
import { fold, type Kind, type ParseContext } from '../parser/parse'

export interface Category {
  id: string
  kind: Kind
  name: string
  nameFold: string
  sortOrder: number
  active: boolean
}

export type Role = 'chong' | 'vo'

export interface Member {
  id: string
  role: Role
  name: string
}

const ROLES: readonly Role[] = ['chong', 'vo']
const OTHER_FOLD = 'khac'

/** MEMBER_IDS / MEMBER_NAMES: comma separated, order chồng, vợ. Throws unless exactly 2 non-empty of each. */
export function parseMembers(ids: string, names: string): Member[] {
  const split = (s: string) => s.split(',').map((x) => x.trim())
  const idList = split(ids)
  const nameList = split(names)
  if (idList.length !== ROLES.length || nameList.length !== ROLES.length) {
    throw new Error('MEMBER_IDS và MEMBER_NAMES phải có đúng 2 giá trị (chồng, vợ)')
  }
  if ([...idList, ...nameList].some((x) => x === '')) {
    throw new Error('MEMBER_IDS và MEMBER_NAMES không được có giá trị rỗng')
  }
  if (new Set(idList).size !== idList.length) {
    throw new Error('MEMBER_IDS không được có id trùng')
  }
  return ROLES.map((role, i) => ({ id: idList[i] ?? '', role, name: nameList[i] ?? '' }))
}

interface CategoryRow {
  id: string
  kind: Kind
  name: string
  name_fold: string
  sort_order: number
  active: number
}

const toCategory = (r: CategoryRow): Category => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  nameFold: r.name_fold,
  sortOrder: r.sort_order,
  active: r.active === 1,
})

/** Active categories by default, chi before thu, then sort_order. includeInactive names old transactions. */
export async function listCategories(
  db: D1Database,
  opts: { kind?: Kind; includeInactive?: boolean } = {},
): Promise<Category[]> {
  const { results } = await db
    .prepare(
      `SELECT id, kind, name, name_fold, sort_order, active FROM category
       WHERE (?1 IS NULL OR kind = ?1) AND (?2 = 1 OR active = 1)
       ORDER BY CASE kind WHEN 'chi' THEN 0 ELSE 1 END, sort_order, id`,
    )
    .bind(opts.kind ?? null, opts.includeInactive ? 1 : 0)
    .all<CategoryRow>()
  return results.map(toCategory)
}

/** Active category of that kind whose folded name equals the folded text ("Đi Chợ" = "di cho"). */
export async function findCategory(db: D1Database, kind: Kind, text: string): Promise<Category | null> {
  const row = await db
    .prepare(
      `SELECT id, kind, name, name_fold, sort_order, active FROM category
       WHERE kind = ? AND name_fold = ? AND active = 1`,
    )
    .bind(kind, fold(text).trim().replace(/\s+/g, ' '))
    .first<CategoryRow>()
  return row ? toCategory(row) : null
}

/** Parser context from D1: keywords of active categories, aliases by role, the active "Khác" as fallback. */
export async function loadParseContext(
  db: D1Database,
  members: Member[],
  now: Date,
  senderId: string,
): Promise<ParseContext> {
  return (await loadCatalog(db, members, now, senderId)).context
}

/** Parser context plus every category (inactive included, to name old rows) in one D1 round trip. */
export async function loadCatalog(
  db: D1Database,
  members: Member[],
  now: Date,
  senderId: string,
): Promise<{ context: ParseContext; categories: Category[] }> {
  const [keywords, aliases, all] = await db.batch<Record<string, unknown>>([
    db.prepare(
      `SELECT k.keyword, k.category_id, c.kind FROM category_keyword k
       JOIN category c ON c.id = k.category_id WHERE c.active = 1`,
    ),
    db.prepare('SELECT alias, role FROM member_alias'),
    db.prepare(
      `SELECT id, kind, name, name_fold, sort_order, active FROM category
       ORDER BY CASE kind WHEN 'chi' THEN 0 ELSE 1 END, sort_order, id`,
    ),
  ])
  if (!keywords || !aliases || !all) throw new Error('D1 batch trả thiếu kết quả')
  const categories = (all.results as unknown as CategoryRow[]).map(toCategory)
  const idByRole = new Map(members.map((m) => [m.role, m.id]))
  const fallback = new Map(
    categories.filter((c) => c.active && c.nameFold === OTHER_FOLD).map((c) => [c.kind, c.id]),
  )
  const chi = fallback.get('chi')
  const thu = fallback.get('thu')
  if (!chi || !thu) throw new Error('Thiếu danh mục "Khác" đang dùng cho chi hoặc thu')

  const context: ParseContext = {
    now: now.getTime(),
    senderId,
    keywords: (keywords.results as { keyword: string; category_id: string; kind: Kind }[]).map((r) => ({
      keyword: r.keyword,
      categoryId: r.category_id,
      kind: r.kind,
    })),
    aliases: (aliases.results as { alias: string; role: Role }[]).flatMap((r) => {
      const spenderId = idByRole.get(r.role)
      return spenderId ? [{ alias: r.alias, spenderId }] : []
    }),
    fallbackCategoryId: { chi, thu },
  }
  return { context, categories }
}
