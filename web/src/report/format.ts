// Number formatting for the report page (Vietnamese): 1250000 -> '1.250.000 ₫'.

export function formatMoney(n: number): string {
  const digits = String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${n < 0 ? '-' : ''}${digits} ₫`
}

/** 40 -> '40,0%', null -> '-' */
export function formatPercent(x: number | null): string {
  return x === null ? '-' : `${x.toFixed(1).replace('.', ',')}%`
}

/** '2026-12-05' -> '05/12' */
export function formatDay(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}

/** Current month in VN time, 'YYYY-MM'. */
export function currentMonth(now: number = Date.now()): string {
  return new Date(now + 7 * 3_600_000).toISOString().slice(0, 7)
}
