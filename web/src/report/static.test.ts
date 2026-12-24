/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// vitest runs with the web/ directory as cwd.
const webFile = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8')

describe('web tinh', () => {
  it('AC-BAOCAO-05: index.html có <meta name="robots" content="noindex"> và viewport', () => {
    const html = webFile('index.html')
    expect(html).toMatch(/<meta\s+name="robots"\s+content="noindex"\s*\/?>/)
    expect(html).toMatch(/<meta\s+name="viewport"\s+content="[^"]*width=device-width[^"]*"\s*\/?>/)
  })

  it('AC-BAOCAO-05: public/_headers có khối /* với X-Robots-Tag và Cache-Control: no-store', () => {
    expect(existsSync(join(process.cwd(), 'public/_headers'))).toBe(true)
    const lines = webFile('public/_headers').split(/\r?\n/)
    const start = lines.findIndex((l) => l.trim() === '/*')
    expect(start).toBeGreaterThanOrEqual(0)
    const block: string[] = []
    for (const l of lines.slice(start + 1)) {
      if (l.trim() === '' || !/^\s/.test(l)) break
      block.push(l.trim())
    }
    expect(block).toContain('X-Robots-Tag: noindex, nofollow')
    expect(block).toContain('Cache-Control: no-store')
    expect(block).toContain('Referrer-Policy: no-referrer')
  })

  it('AC-BAOCAO-15: styles.css không đặt width hoặc min-width cố định lớn hơn 360px và có .scroll-x cuộn ngang', () => {
    const css = webFile('styles.css')
    const re = /(?:^|[{;])\s*(?:min-)?width\s*:\s*([\d.]+)(px|rem|em)/gm
    for (const m of css.matchAll(re)) {
      const n = Number(m[1])
      const px = m[2] === 'px' ? n : n * 16
      expect(px, m[0].trim()).toBeLessThanOrEqual(360)
    }
    expect(css).toMatch(/\.scroll-x\s*\{[^}]*overflow-x\s*:\s*auto/)
  })
})
