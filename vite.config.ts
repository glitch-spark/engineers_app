import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // Loopback only. '0.0.0.0' exposed the dev server (and its Node process) to every machine on the network;
    // use `npm run dev -- --host` deliberately when a phone or another device needs to reach it.
    host: '127.0.0.1',
    port: 3000,
  },
  preview: {
    port: 3000,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    // Node 25 ships its own global `localStorage`, which shadows jsdom's (`localStorage.clear is not a function`).
    // The flag only exists from Node 22, so older Node gets no flag.
    poolOptions: {
      forks: { execArgv: Number(process.versions.node.split('.')[0]) >= 22 ? ['--no-experimental-webstorage'] : [] },
    },
  },
});
