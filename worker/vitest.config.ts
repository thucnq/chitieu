import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

// Tests run inside workerd (Miniflare) with a local D1 built from migrations/. No network, no real account.
export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations')
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        remoteBindings: false,
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    test: {
      setupFiles: ['./test/apply-migrations.ts'],
      // Miniflare D1 costs ~66 ms per query on WSL: the 5 s default timed out 110 times in lau-meme (2026-10).
      testTimeout: 30_000,
      coverage: { provider: 'istanbul' as const, include: ['src/**'], thresholds: { lines: 80 } },
      // Timing tests run alone after everything else: parallel heavy files (test/inv) pushed p95 past 800 ms.
      projects: [
        { extends: true, test: { name: 'unit', include: ['test/**/*.test.ts'], exclude: ['test/**/perf.test.ts'] } },
        { extends: true, test: { name: 'perf', include: ['test/**/perf.test.ts'], sequence: { groupOrder: 1 } } },
      ],
    },
  }
})
