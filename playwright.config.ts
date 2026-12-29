import { defineConfig } from '@playwright/test'

// Runs against the production build (`pnpm test:e2e` makes one first). Every worker gets its
// own LiveKit and app server; see e2e/stack.ts.
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/livekit-binary.ts',
  outputDir: './node_modules/.cache/e2e-results',
  workers: 3,
  fullyParallel: true,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    // The installed Chrome: Playwright's Chromium lacks some codecs
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    permissions: ['camera', 'microphone'],
    screenshot: 'only-on-failure'
  }
})
