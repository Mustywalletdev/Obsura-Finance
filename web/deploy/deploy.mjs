/**
 * Publishes to Cloudflare. `app` goes to a Worker, `site` goes to Pages, `keeper` is a Worker on a timer.
 * The app is larger than a free Worker may be, so its hashed assets live in KV and the Worker serves them.
 * Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. The keeper's first deployment also needs KEEPER_PRIVATE_KEY,
 * which is stored as a Worker secret and kept by later ones.
 */
import { readdirSync, readFileSync } from 'node:fs';

const NAME = 'obsura-finance';
const target = process.argv[2];
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, KEEPER_PRIVATE_KEY: keeperKey } = process.env;
if (!token || !account || !['app', 'site', 'keeper'].includes(target))
  throw new Error('Usage: CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node deploy/deploy.mjs app|site|keeper');

async function api(method, path, body, type) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${path}`, {
    method,
    body,
    headers: { Authorization: `Bearer ${token}`, ...(type && { 'Content-Type': type }) },
  });
  const json = await response.json();
  if (!json.success) throw new Error(`${method} ${path}: ${JSON.stringify(json.errors)}`);
  return json.result;
}
const json = (method, path, value) => api(method, path, JSON.stringify(value), 'application/json');

const folder = target === 'site' ? 'dist-site' : 'dist';
const paths =
  target === 'keeper'
    ? []
    : readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => `${entry.parentPath}/${entry.name}`.slice(folder.length + 1));
const read = (path) => readFileSync(`${folder}/${path}`);

/** The Worker and the files it carries, in Cloudflare's upload format. */
function bundle(embedded, bindings) {
  const form = new FormData();
  const metadata = { main_module: 'worker.js', compatibility_date: '2026-12-01', bindings };
  form.set('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  const add = (name, content, type) => form.set(name, new Blob([content], { type }), name);
  add('worker.js', readFileSync(new URL('./worker.js', import.meta.url)), 'application/javascript+module');
  embedded.forEach((path, i) => add(`file${i}.bin`, read(path), 'application/octet-stream'));
  const imports = embedded.map((_, i) => `import f${i} from './file${i}.bin';`).join('\n');
  const entries = embedded.map((path, i) => `${JSON.stringify(path)}: f${i}`).join(', ');
  add('files.js', `${imports}\nexport default { ${entries} };`, 'application/javascript+module');
  return form;
}

if (target === 'keeper') {
  const name = `${NAME}-keeper`;
  const { build } = await import('vite');
  const [{ output }] = await build({
    configFile: false,
    logLevel: 'warn',
    build: { write: false, target: 'es2023', lib: { entry: '../keeper/worker.ts', formats: ['es'], fileName: 'worker' } },
  });
  const form = new FormData();
  const metadata = {
    main_module: output[0].fileName,
    compatibility_date: '2026-12-01',
    observability: { enabled: true },
    ...(keeperKey
      ? { bindings: [{ type: 'secret_text', name: 'KEEPER_PRIVATE_KEY', text: keeperKey }] }
      : { keep_bindings: ['secret_text'] }),
  };
  form.set('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  for (const chunk of output) form.set(chunk.fileName, new Blob([chunk.code], { type: 'application/javascript+module' }), chunk.fileName);
  await api('PUT', `workers/scripts/${name}`, form);
  await json('POST', `workers/scripts/${name}/subdomain`, { enabled: false });
  await json('PUT', `workers/scripts/${name}/schedules`, [{ cron: '*/10 * * * *' }]);
  console.log(`${name} runs every 10 minutes`);
} else if (target === 'app') {
  const title = `${NAME}-assets`;
  const namespaces = await api('GET', 'storage/kv/namespaces?per_page=100');
  const store = namespaces.find((n) => n.title === title) ?? (await json('POST', 'storage/kv/namespaces', { title }));
  const values = `storage/kv/namespaces/${store.id}`;
  const stored = new Set((await api('GET', `${values}/keys?limit=1000`)).map((key) => key.name));
  const assets = paths.filter((path) => path.startsWith('assets/'));
  // Old assets stay, so tabs that are already open keep working.
  for (const path of assets.filter((path) => !stored.has(path))) {
    await api('PUT', `${values}/values/${encodeURIComponent(path)}`, read(path), 'application/octet-stream');
    console.log('stored', path);
  }
  const embedded = paths.filter((path) => !path.startsWith('assets/'));
  await api('PUT', `workers/scripts/${NAME}`, bundle(embedded, [{ type: 'kv_namespace', name: 'ASSET_STORE', namespace_id: store.id }]));
  await json('POST', `workers/scripts/${NAME}/subdomain`, { enabled: true });
  const { subdomain } = await api('GET', 'workers/subdomain');
  console.log(`https://${NAME}.${subdomain}.workers.dev`);
} else {
  const projects = await api('GET', 'pages/projects');
  if (!projects.some((project) => project.name === NAME)) await json('POST', 'pages/projects', { name: NAME, production_branch: 'main' });
  // Lets the site pass /app/ on to the app's Worker.
  const services = { APP: { service: NAME, environment: 'production' } };
  await json('PATCH', `pages/projects/${NAME}`, { deployment_configs: { production: { services } } });
  const form = new FormData();
  form.set('manifest', '{}');
  form.set('branch', 'main');
  form.set('_worker.bundle', await new Response(bundle(paths, [])).blob(), '_worker.bundle');
  const deployment = await api('POST', `pages/projects/${NAME}/deployments`, form);
  console.log(deployment.url, (await api('GET', `pages/projects/${NAME}`)).subdomain);
}
