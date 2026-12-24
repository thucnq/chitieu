import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
  localStorage.clear()
})

describe('App token tu dia chi', () => {
  it('AC-BAOCAO-02: /?t=abc gọi API với Authorization Bearer abc rồi xoá token khỏi thanh địa chỉ', async () => {
    const auths: (string | null)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url.includes('/api/report/')) auths.push(new Headers(init?.headers).get('Authorization'))
        return new Response(JSON.stringify({ type: 'about:blank', title: 'x', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        })
      }),
    )
    window.history.replaceState(null, '', '/?t=abc')
    render(<App />)
    await waitFor(() => expect(auths.length).toBeGreaterThan(0))
    expect(auths.every((a) => a === 'Bearer abc')).toBe(true)
    await waitFor(() => expect(window.location.search).toBe(''))
    expect(localStorage.length).toBe(0)
  })
})
