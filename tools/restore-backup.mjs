#!/usr/bin/env node
// Usage: node tools/restore-backup.mjs <dir with <table>.ndjson files> > restore.sql
// Then: cd worker && npx wrangler d1 execute DB --env staging --file ../restore.sql   (production: thao tác người)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildRestoreSql } from './restore-backup-lib.mjs'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: node tools/restore-backup.mjs <backup-dir>')
  process.exit(2)
}
const files = {}
for (const name of readdirSync(dir)) {
  if (name.endsWith('.ndjson')) files[name.slice(0, -'.ndjson'.length)] = readFileSync(join(dir, name), 'utf8')
}
process.stdout.write(`${buildRestoreSql(files).join(';\n')};\n`)
