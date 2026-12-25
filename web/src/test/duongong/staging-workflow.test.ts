/// <reference types="node" />
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(process.cwd(), '..')
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8')

/** Text of a top-level job: from "  <name>:" to the next 2-space-indented key. */
function job(yml: string, name: string): string {
  const lines = yml.split('\n')
  const start = lines.findIndex((l) => l.trimEnd() === `  ${name}:`)
  if (start < 0) return ''
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(lines[i] ?? '')) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join('\n')
}

describe('AC-DUONGONG-11: .github/workflows/staging.yml', () => {
  const yml = read('.github/workflows/staging.yml')

  it('AC-DUONGONG-11: chạy khi push vào nhánh main', () => {
    const on = yml.slice(yml.indexOf('on:'), yml.indexOf('jobs:'))
    expect(on).toMatch(/push:/)
    expect(on).toMatch(/branches:\s*\[\s*['"]?main['"]?\s*\]|branches:\s*\n\s*-\s*['"]?main['"]?/)
  })

  it('AC-DUONGONG-11: job test chạy vitest worker, web và typecheck', () => {
    const t = job(yml, 'test')
    expect(t).not.toBe('')
    expect(t).toMatch(/working-directory:\s*worker|--prefix worker|cd worker/)
    expect(t).toMatch(/working-directory:\s*web|--prefix web|cd web/)
    expect(t.match(/npx vitest run|run test -- --run/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    expect(t).toMatch(/typecheck|tsc/)
  })

  it('AC-DUONGONG-11: job deploy cần test, áp migration và deploy với --env staging', () => {
    const d = job(yml, 'deploy')
    expect(d).not.toBe('')
    expect(d).toMatch(/needs:\s*(\[\s*test\s*\]|test)\b/)
    expect(d).toContain('npx wrangler d1 migrations apply DB --env staging --remote')
    expect(d).toContain('npx wrangler deploy --env staging')
    expect(d).toMatch(/working-directory:\s*worker|cd worker/)
    expect(d.indexOf('migrations apply')).toBeLessThan(d.indexOf('wrangler deploy'))
  })

  it('AC-DUONGONG-11: bước smoke gọi /api/health bằng curl -fsS sau deploy', () => {
    const d = job(yml, 'deploy')
    expect(d).toContain('curl -fsS')
    expect(d).toContain('${{ vars.STAGING_URL }}')
    expect(d).toContain('/api/health')
    expect(d.indexOf('/api/health')).toBeGreaterThan(d.indexOf('npx wrangler deploy --env staging'))
  })

  it('AC-DUONGONG-11: không có wrangler deploy thiếu --env staging', () => {
    for (const l of yml.split('\n')) {
      if (/wrangler deploy/.test(l)) expect(l, l).toContain('--env staging')
    }
    expect(yml).not.toMatch(/--env production/)
  })
})
