import { defineConfig } from 'vite';

/** The public site, served from Cloudflare Pages. It shares the app's styles and has no JavaScript. */
export default defineConfig({
  root: 'site',
  publicDir: '../public',
  build: { outDir: '../dist-site', emptyOutDir: true, assetsInlineLimit: 0 },
});
