import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/**/*.test.js', 'src/**/*.test.js'], env: { NODE_ENV: 'test', DEMO_MODE: 'true' }, testTimeout: 30000, hookTimeout: 60000, maxWorkers: 4 } });
