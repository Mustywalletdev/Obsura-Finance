import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createServer, defineConfig, type Plugin } from 'vite';

const shared = { root: 'site', resolve: { alias: { '@': `${import.meta.dirname}/site` } } };

/** Writes the React parts into the page as HTML, so it reads and paints without waiting for JavaScript. */
const prerender: Plugin = {
  name: 'prerender',
  transformIndexHtml: {
    order: 'pre',
    async handler(html) {
      const server = await createServer({
        ...shared,
        configFile: false,
        plugins: [react()],
        cacheDir: '../node_modules/.vite-prerender',
        appType: 'custom',
        logLevel: 'error',
        optimizeDeps: { noDiscovery: true },
        server: { middlewareMode: true, ws: false, watch: null },
      });
      try {
        const { parts } = (await server.ssrLoadModule('/render.tsx')) as { parts: Record<string, string> };
        return html.replace(/<!--\s*part:(\w+)\s*-->/g, (_, name: string) => parts[name]);
      } finally {
        await server.close();
      }
    },
  },
};

/** The public site, served from Cloudflare Pages. It shares the app's styles. */
export default defineConfig({
  ...shared,
  plugins: [react(), tailwindcss(), prerender],
  publicDir: '../public',
  cacheDir: '../node_modules/.vite-site', // Separate from the app's, which runs beside it in tests.
  build: { outDir: '../dist-site', emptyOutDir: true, assetsInlineLimit: 0 },
});
