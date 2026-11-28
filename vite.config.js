import { defineConfig } from 'vite';

export default defineConfig({
  build: { chunkSizeWarningLimit: 6000 },
  worker: { format: 'es' },
});
