// Report API client (docs/api/openapi.yaml /report/*). The token goes in Authorization, never in the API URL.

export type Role = 'chong' | 'vo'

export interface TransactionRow {
  id: string
  shortCode: string
  kind: 'chi' | 'thu'
  amount: number
  categoryId: string
  categoryName: string
  spender: Role
  spenderName: string
  enteredBy: Role
  date: string
  note: string | null
  fixed: boolean
  createdAt: number
}

export interface BudgetStatus {
  scope: string
  categoryId: string | null
  name: string
  amount: number
  spent: number
  percent: number
  pace: number
  projected: number
  color: 'xanh' | 'vang' | 'do'
}

export interface CategoryAmount {
  categoryId: string
  name: string
  active: boolean
  amount: number
}

export interface MonthReport {
  month: string
  asOfDate: string
  income: number
  expense: number
  savings: number
  savingsRate: number | null
  prevSavingsRate: number | null
  savingsRateDelta: number | null
  balance: number
  openingBalanceSet: boolean
  expenseFixed: number
  expenseFlexible: number
  budgets: BudgetStatus[]
  expenseByCategory: CategoryAmount[]
  incomeByCategory: CategoryAmount[]
  expenseBySpender: { role: Role; name: string; amount: number }[]
  byDay: { date: string; expense: number; cumulative: number; budgetCumulative: number | null }[]
  trend: { month: string; income: number; expense: number }[]
  topExpenses: TransactionRow[]
}

export interface TransactionPage {
  items: TransactionRow[]
  page: number
  size: number
  total: number
  totalIncome: number
  totalExpense: number
}

export interface ChangeRow {
  id: string
  at: number
  atLocal: string
  actor: Role
  actorName: string
  entity: string
  entityId: string
  entityCode: string | null
  action: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

export interface ChangePage {
  items: ChangeRow[]
  page: number
  size: number
  total: number
}

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

export async function getReport<T>(path: string, token: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/report/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal })
  if (!res.ok) throw new ApiError(res.status)
  return (await res.json()) as T
}
