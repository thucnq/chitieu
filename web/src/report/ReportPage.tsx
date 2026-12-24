import { useEffect, useState, type ReactNode } from 'react'
import { ApiError, getReport, type ChangePage, type MonthReport, type TransactionPage } from './api'
import { currentMonth, formatDay, formatMoney, formatPercent } from './format'

const EXPIRED = 'Link đã hết hạn, gõ /baocao trong nhóm để lấy link mới'
const FAILED = 'Không tải được báo cáo, thử lại sau'
const EMPTY = 'Chưa có dữ liệu tháng này'
const COLOR_LABEL = { xanh: 'Ổn', vang: 'Cần chú ý', do: 'Vượt' } as const
const ACTION_LABEL: Record<string, string> = {
  tao: 'tạo',
  sua: 'sửa',
  xoa: 'xoá',
  hoan_tac: 'hoàn tác',
  xac_nhan: 'xác nhận',
}

type Tab = 'tongquan' | 'chitiet' | 'lichsu'
type Load<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'error'; expired: boolean }

/** Loads one report resource; re-runs when path changes. */
function useReport<T>(token: string | null, path: string | null): Load<T> {
  // The result remembers which path it belongs to: a new path reads as loading without a synchronous setState.
  const [result, setResult] = useState<{ path: string; load: Load<T> } | null>(null)
  useEffect(() => {
    if (token === null || path === null) return
    const ctrl = new AbortController()
    getReport<T>(path, token, ctrl.signal).then(
      (data) => setResult({ path, load: { state: 'ok', data } }),
      (e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setResult({ path, load: { state: 'error', expired: e instanceof ApiError && e.status === 401 } })
      },
    )
    return () => ctrl.abort()
  }, [token, path])
  if (token === null) return { state: 'error', expired: true }
  return result !== null && result.path === path ? result.load : { state: 'loading' }
}

function Status<T>({ load, children }: { load: Load<T>; children: (data: T) => ReactNode }) {
  if (load.state === 'loading') return <p>Đang tải…</p>
  if (load.state === 'error') return <p role="alert">{load.expired ? EXPIRED : FAILED}</p>
  return <>{children(load.data)}</>
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div role="group" aria-label={label} className="tile">
      <span className="tile-label">{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  )
}

function Bars({ rows }: { rows: { key: string; label: string; amount: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.amount))
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.key}>
          <span>{r.label}</span>
          <span className="bar" style={{ width: `${(r.amount * 100) / max}%` }} />
          <span>{formatMoney(r.amount)}</span>
        </li>
      ))}
    </ul>
  )
}

function Overview({ r }: { r: MonthReport }) {
  const empty = r.income === 0 && r.expense === 0 && r.byDay.every((d) => d.expense === 0)
  return (
    <>
      <section className="tiles">
        <Tile label="Thu" value={formatMoney(r.income)} />
        <Tile label="Chi" value={formatMoney(r.expense)} />
        <Tile label="Tiết kiệm" value={formatMoney(r.savings)} />
        <Tile
          label="Tỷ lệ tiết kiệm"
          value={formatPercent(r.savingsRate)}
          hint={
            r.savingsRateDelta === null
              ? undefined
              : `Tháng trước ${formatPercent(r.prevSavingsRate)} · chênh ${r.savingsRateDelta > 0 ? '+' : ''}${r.savingsRateDelta.toFixed(1).replace('.', ',')} điểm %`
          }
        />
        <Tile
          label="Số dư quỹ"
          value={formatMoney(r.balance)}
          hint={r.openingBalanceSet ? `Đến ${formatDay(r.asOfDate)}` : 'Chưa đặt số dư đầu kỳ'}
        />
      </section>
      {empty ? (
        <p>{EMPTY}</p>
      ) : (
        <>
          <p>
            Chi cố định {formatMoney(r.expenseFixed)} · Chi linh hoạt {formatMoney(r.expenseFlexible)}
          </p>
          {r.budgets.length > 0 ? (
            <section>
              <h2>Hạn mức</h2>
              <ul className="budgets">
                {r.budgets.map((b) => (
                  <li key={b.scope} className={`budget budget-${b.color}`}>
                    {b.name}: {formatMoney(b.spent)} / {formatMoney(b.amount)} ({formatPercent(b.percent)}) ·{' '}
                    {COLOR_LABEL[b.color]} · dự phóng {formatMoney(b.projected)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section>
            <h2>Chi theo danh mục</h2>
            <Bars rows={r.expenseByCategory.map((c) => ({ key: c.categoryId, label: c.name, amount: c.amount }))} />
          </section>
          <section>
            <h2>Chi theo người</h2>
            <Bars rows={r.expenseBySpender.map((s) => ({ key: s.role, label: s.name, amount: s.amount }))} />
          </section>
          <section>
            <h2>Xu hướng 6 tháng</h2>
            <div className="scroll-x">
              <table>
                <thead>
                  <tr>
                    <th>Tháng</th>
                    <th>Thu</th>
                    <th>Chi</th>
                  </tr>
                </thead>
                <tbody>
                  {r.trend.map((t) => (
                    <tr key={t.month}>
                      <td>{`${t.month.slice(5, 7)}/${t.month.slice(0, 4)}`}</td>
                      <td>{formatMoney(t.income)}</td>
                      <td>{formatMoney(t.expense)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section>
            <h2>10 khoản chi lớn nhất</h2>
            <TxnTable rows={r.topExpenses} />
          </section>
        </>
      )}
    </>
  )
}

function TxnTable({ rows }: { rows: TransactionPage['items'] }) {
  return (
    <div className="scroll-x">
      <table>
        <thead>
          <tr>
            <th>Ngày</th>
            <th>Mã</th>
            <th>Số tiền</th>
            <th>Danh mục</th>
            <th>Người</th>
            <th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td>{formatDay(t.date)}</td>
              <td>{t.shortCode}</td>
              <td>{formatMoney(t.kind === 'chi' ? -t.amount : t.amount)}</td>
              <td>{t.categoryName}</td>
              <td>{t.spenderName}</td>
              <td>{t.note ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Details({ token, month }: { token: string; month: string }) {
  const [page, setPage] = useState(1)
  const load = useReport<TransactionPage>(token, `months/${month}/transactions?page=${page}`)
  return (
    <Status load={load}>
      {(p) => (
        <>
          <p>
            {p.total} giao dịch · Thu {formatMoney(p.totalIncome)} · Chi {formatMoney(p.totalExpense)}
          </p>
          <TxnTable rows={p.items} />
          <nav className="pager">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Trang trước
            </button>
            <button type="button" disabled={page * p.size >= p.total} onClick={() => setPage(page + 1)}>
              Trang sau
            </button>
          </nav>
        </>
      )}
    </Status>
  )
}

function History({ token }: { token: string }) {
  const load = useReport<ChangePage>(token, 'changes')
  return (
    <Status load={load}>
      {(p) => (
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Người</th>
                <th>Mã</th>
                <th>Hành động</th>
              </tr>
            </thead>
            <tbody>
              {p.items.map((c) => (
                <tr key={c.id}>
                  <td>{c.atLocal}</td>
                  <td>{c.actorName}</td>
                  <td>{c.entityCode ?? ''}</td>
                  <td>{ACTION_LABEL[c.action] ?? c.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Status>
  )
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'tongquan', label: 'Tổng quan' },
  { id: 'chitiet', label: 'Chi tiết' },
  { id: 'lichsu', label: 'Lịch sử' },
]

export function ReportPage({ token, month: initial }: { token: string | null; month?: string }) {
  const [month, setMonth] = useState(initial ?? currentMonth())
  const [tab, setTab] = useState<Tab>('tongquan')
  const overview = useReport<MonthReport>(token, tab === 'tongquan' ? `months/${month}` : null)

  return (
    <main>
      <h1>Báo cáo chi tiêu</h1>
      <label>
        Tháng{' '}
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </label>
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      {tab === 'tongquan' ? <Status load={overview}>{(r) => <Overview r={r} />}</Status> : null}
      {tab === 'chitiet' && token !== null ? <Details token={token} month={month} /> : null}
      {tab === 'lichsu' && token !== null ? <History token={token} /> : null}
    </main>
  )
}
