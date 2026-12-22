import { defineConfig } from 'vite';

/** The public site, served from Cloudflare Pages. It shares the app's styles. */
export default defineConfig({
  root: 'site',
  publicDir: '../public',
  cacheDir: '../node_modules/.vite-site', // Separate from the app's, which runs beside it in tests.
  build: { outDir: '../dist-site', emptyOutDir: true, assetsInlineLimit: 0 },
});
