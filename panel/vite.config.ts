import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/panel/',
  plugins: [react(), tailwindcss()],
  // The API serves these files from beside its own code.
  build: { outDir: '../dist/panel', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: { proxy: { '/panel/api': 'http://127.0.0.1:8787' } }
});
