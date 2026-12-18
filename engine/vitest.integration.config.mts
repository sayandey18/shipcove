import { defineConfig } from 'vitest/config';

// Integration tests need a real WordPress Studio site (and optionally a real
// WordPress + MySQL with the Shipcove plugin). They skip themselves, with a
// reason, when their environment variables are not set. See engine/README.md.
export default defineConfig({
  test: {
    include: ['test/**/*.integration.test.ts'],
    testTimeout: 15 * 60_000,
    hookTimeout: 15 * 60_000,
    fileParallelism: false,
  },
});
