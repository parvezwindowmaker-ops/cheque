import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Tests run against the shared package's source, so it does not have to be built first.
    alias: { '@chequeleaf/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) },
  },
  test: { include: ['test/**/*.test.ts'], testTimeout: 20000 },
});
