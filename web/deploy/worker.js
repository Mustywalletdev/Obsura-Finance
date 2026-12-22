import files from './files.js';

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  // Lets the encryption library use threads.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};
const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  webp: 'image/webp',
  woff2: 'font/woff2',
  png: 'image/png',
  webmanifest: 'application/manifest+json',
};

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Method not allowed', { status: 405, headers: { ...HEADERS, Allow: 'GET, HEAD' } });
    const url = new URL(request.url);
    const { pathname } = url;
    // On the public site, /app/ is the app, which runs in its own Worker.
    if (env.APP && pathname === '/app') return Response.redirect(new URL('/app/', url), 308);
    if (env.APP && pathname.startsWith('/app/')) return env.APP.fetch(new Request(new URL(pathname.slice(4), url), request));
    const path = pathname === '/' ? 'index.html' : pathname.slice(1);
    const body = Object.hasOwn(files, path)
      ? files[path]
      : path.startsWith('assets/') && env.ASSET_STORE
        ? await env.ASSET_STORE.get(path, { type: 'stream', cacheTtl: 86_400 })
        : null;
    if (!body) return new Response('Not found', { status: 404, headers: HEADERS });
    return new Response(body, {
      headers: {
        ...HEADERS,
        'Content-Type': TYPES[path.split('.').pop()] ?? 'application/octet-stream',
        // Names under assets/ contain a hash of the content, so they never change.
        'Cache-Control': path.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      },
    });
  },
};
