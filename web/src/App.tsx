import { useEffect, useState } from 'react'
import { getHealth, type Health } from './api'
import { ReportPage } from './report/ReportPage'

/** Report link `/?t=<token>` opens the report; the bare page is the health check. */
export function App() {
  // The token lives in memory only: it is dropped from the address bar and history right after the first read.
  const [token] = useState(() => new URLSearchParams(window.location.search).get('t'))
  useEffect(() => {
    if (token !== null) window.history.replaceState(null, '', window.location.pathname)
  }, [token])
  return token === null ? <HealthPage /> : <ReportPage token={token} />
}

function HealthPage() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const ctrl = new AbortController()
    getHealth(ctrl.signal).then(setHealth, (e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(true)
    })
    return () => ctrl.abort()
  }, [])

  return (
    <main>
      <h1>chitieu</h1>
      {error ? (
        <p role="alert">Không kết nối được máy chủ.</p>
      ) : (
        <p>{health ? `Máy chủ: ${health.status} (${health.env})` : 'Đang kiểm tra…'}</p>
      )}
    </main>
  )
}
