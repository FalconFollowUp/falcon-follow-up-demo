import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  server: {
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL('.', import.meta.url)), fileURLToPath(new URL('../data', import.meta.url))] },
    // The Django version: backend 8002, this page on 5175 (the FastAPI version stays on 8001/5174).
    proxy: { '/admin': 'http://127.0.0.1:8002', '/static': 'http://127.0.0.1:8002', '/api': { target: 'http://127.0.0.1:8002', ws: true } },
  },
});
