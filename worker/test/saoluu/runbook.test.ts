import { describe, expect, it } from 'vitest'
import runbook from '../../../docs/runbook.md?raw'

interface Section {
  title: string
  lines: string[]
}

/** Splits the markdown by headings; `#` lines inside fenced blocks are shell comments, not headings. */
function sections(md: string): Section[] {
  const out: Section[] = []
  let fenced = false
  let current: Section | null = null
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced
    const h = !fenced ? /^(#{1,6})\s+(.*?)\s*$/.exec(line) : null
    if (h && !/^\s*```/.test(line)) {
      current = { title: h[2] ?? '', lines: [] }
      out.push(current)
    } else current?.lines.push(line)
  }
  return out
}

function bashBlocks(sec: Section): string[][] {
  const blocks: string[][] = []
  let cur: string[] | null = null
  for (const line of sec.lines) {
    if (cur === null && /^\s*```bash\s*$/.test(line)) cur = []
    else if (cur !== null && /^\s*```\s*$/.test(line)) {
      blocks.push(cur)
      cur = null
    } else cur?.push(line)
  }
  return blocks
}

const WRITES = /(d1 execute|d1 time-travel restore|r2 object (put|delete)|d1 migrations apply)/
const MARK = /(--env staging|thao tác người)/

/** Wrangler write commands (continuations joined), each with the nearest comment line above it. */
function writeCommands(block: string[]): { cmd: string; comment: string }[] {
  const res: { cmd: string; comment: string }[] = []
  let comment = ''
  for (let i = 0; i < block.length; i++) {
    let line = block[i] ?? ''
    if (/^\s*#/.test(line)) {
      comment = line
      continue
    }
    while (line.trimEnd().endsWith('\\') && i + 1 < block.length) line += ' ' + (block[++i] ?? '')
    if (/wrangler/.test(line) && WRITES.test(line)) res.push({ cmd: line, comment })
  }
  return res
}

const RESTORE = 'Khôi phục từ sao lưu R2 vào D1 staging'
const TRAVEL = 'Khôi phục bằng D1 Time Travel'

describe('saoluu runbook', () => {
  const all = sections(runbook)
  const find = (t: string): Section | undefined => all.find((s) => s.title === t)

  it('AC-SAOLUU-07: có mục "Khôi phục từ sao lưu R2 vào D1 staging" và "Khôi phục bằng D1 Time Travel"', () => {
    expect(find(RESTORE)).toBeDefined()
    expect(find(TRAVEL)).toBeDefined()
  })

  it('AC-SAOLUU-07: mỗi mục có ít nhất một khối ```bash để copy-paste', () => {
    for (const t of [RESTORE, TRAVEL]) {
      const sec = find(t)
      expect(sec, t).toBeDefined()
      expect(bashBlocks(sec as Section).length, t).toBeGreaterThan(0)
    }
  })

  it('AC-SAOLUU-07: mọi lệnh wrangler ghi đều có --env staging hoặc ghi rõ là thao tác người', () => {
    for (const t of [RESTORE, TRAVEL]) {
      const sec = find(t)
      expect(sec, t).toBeDefined()
      const cmds = bashBlocks(sec as Section).flatMap(writeCommands)
      expect(cmds.length, `${t} has write commands`).toBeGreaterThan(0)
      for (const c of cmds) expect(MARK.test(c.cmd) || MARK.test(c.comment), c.cmd).toBe(true)
    }
  })

  it('AC-SAOLUU-07: mục khôi phục R2 dùng tools/restore-backup và d1 execute --env staging, không còn ghi "chưa dùng được"', () => {
    const sec = find(RESTORE)
    expect(sec).toBeDefined()
    const text = (sec as Section).lines.join('\n')
    expect(text).toContain('restore-backup')
    expect(text).toMatch(/d1 execute[^\n]*--env staging/)
    expect(text).not.toMatch(/Chưa dùng được/i)
  })

  it('AC-SAOLUU-07: mục Time Travel có lệnh d1 time-travel restore cho staging', () => {
    const sec = find(TRAVEL)
    expect(sec).toBeDefined()
    expect((sec as Section).lines.join('\n')).toMatch(/d1 time-travel restore[^\n]*--env staging/)
  })
})
