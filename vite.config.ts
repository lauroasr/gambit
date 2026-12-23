import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the same build works at a domain root or under /gambit/.
  base: './',
  build: { chunkSizeWarningLimit: 900 },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});
