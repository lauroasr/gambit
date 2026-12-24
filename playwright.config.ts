import { defineConfig, devices } from '@playwright/test';

const url = process.env.GAMBIT_URL ?? 'http://localhost:4179/';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 3,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: url,
    // Half pixel density and no drop-in, so software rendering is not the bottleneck.
    contextOptions: { reducedMotion: 'reduce' },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], deviceScaleFactor: 0.5 } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1100, height: 700 }, deviceScaleFactor: 0.5 }, grepInvert: /@relay/, testIgnore: /review|features/ },
  ],
  webServer: process.env.GAMBIT_URL
    ? undefined
    : { command: 'npm run build && npx vite preview --port 4179 --strictPort', url, reuseExistingServer: true },
});
