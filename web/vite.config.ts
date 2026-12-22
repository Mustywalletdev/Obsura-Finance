import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  base: './',
  worker: { format: 'es' },
  optimizeDeps: {
    // Only the app. By default the scan also reads the public site, fails on its imports and prepares nothing.
    entries: ['index.html'],
    // The SDK spawns its encryption worker with `new Worker(new URL(...))`, which pre-bundling would break.
    exclude: ['@zama-fhe/sdk', '@fhevm/sdk'],
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
});
