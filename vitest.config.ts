import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/setup/build-esm.ts'],
    environment: 'node',
    watch: false,
    maxWorkers: 2,
    // Render + raster (pdfjs, zxing) tests are CPU-heavy; Windows CI runners
    // exceeded the 5 s default on the QR 1..40 sweep (run 47131410875).
    testTimeout: 30_000,
  },
});
