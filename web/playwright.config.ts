import { defineConfig } from '@playwright/test';

/** Runs against a fresh local chain with mock encryption. Ports 8545, 5198 and 5199 must be free. */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: { baseURL: 'http://localhost:5199', viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 },
  webServer: [
    { command: 'npm --prefix .. run node', port: 8545, timeout: 60_000 },
    { command: 'npm --prefix .. run deploy:local && npx vite --port 5199 --strictPort', url: 'http://localhost:5199', timeout: 90_000 },
    { command: 'npx vite -c vite.site.config.ts --port 5198 --strictPort', url: 'http://localhost:5198', timeout: 30_000 },
  ],
  projects: [
    { name: 'site', fullyParallel: true, testMatch: 'site.spec.ts', use: { baseURL: 'http://localhost:5198' } },
    { name: 'lifecycle', testMatch: 'lifecycle.spec.ts' },
    { name: 'wallets', testMatch: 'wallets.spec.ts' },
    // Reuses the positions the lifecycle leaves behind, so every screen is checked with real content.
    { name: 'screens', fullyParallel: true, testMatch: 'screens.spec.ts', dependencies: ['lifecycle'] },
  ],
});
