// Records the live app on BNB testnet. Usage: node record.mjs <prep|intro|trade|decrypt|rival|advance|close|result|markets|terminal|source>
// Needs DEMO_KEYS, a file with two throwaway testnet private keys (trader, rival), one per line.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const web = createRequire(new URL('../../web/package.json', import.meta.url));
const { chromium } = web('@playwright/test');
const { createPublicClient, createWalletClient, hexToBigInt, http } = web('viem');
const { privateKeyToAccount } = web('viem/accounts');
const { bscTestnet } = web('viem/chains');

const APP = 'https://obsura-finance.pages.dev/app/#/';
const RPC = 'https://bsc-testnet-rpc.publicnode.com';
const SCALE = 3840 / 1440;
const RAW = new URL('raw/', import.meta.url).pathname;
fs.mkdirSync(RAW, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const keys = fs.readFileSync(process.env.DEMO_KEYS, 'utf8').trim().split('\n');
const chain = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const statePath = RAW + 'state.json';
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath)) : {};
const save = (patch) => fs.writeFileSync(statePath, JSON.stringify(Object.assign(state, patch), null, 2));

/** A signing wallet for the page. The key stays in Node. */
async function wallet(page, key) {
  const account = privateKeyToAccount(key);
  const signer = createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
  const handle = async (method, params) => {
    switch (method) {
      case 'eth_accounts':
      case 'eth_requestAccounts':
        return [account.address];
      case 'eth_chainId':
        return '0x61';
      case 'wallet_requestPermissions':
        return [{ parentCapability: 'eth_accounts', caveats: [{ type: 'restrictReturnedAccounts', value: [account.address] }] }];
      case 'wallet_switchEthereumChain':
      case 'wallet_revokePermissions':
        return null;
      case 'eth_sendTransaction': {
        const [{ to, data, value }] = params;
        const hash = await signer.sendTransaction({ to, data, value: value ? hexToBigInt(value) : 0n });
        save({ lastTx: hash });
        return hash;
      }
      case 'eth_signTypedData_v4': {
        const typed = JSON.parse(params[1]);
        delete typed.types.EIP712Domain;
        return account.signTypedData(typed);
      }
      default:
        return chain.request({ method, params });
    }
  };
  await page.exposeFunction('__wallet', async (json) => {
    const { method, params = [] } = JSON.parse(json);
    try {
      return JSON.stringify({ result: (await handle(method, params)) ?? null });
    } catch (error) {
      return JSON.stringify({ error: error.message });
    }
  });
  await page.addInitScript(() => {
    window.ethereum = {
      isMetaMask: true,
      on() {},
      removeListener() {},
      async request(request) {
        const { result, error } = JSON.parse(await window.__wallet(JSON.stringify(request)));
        if (error) throw new Error(error);
        return result;
      },
    };
  });
}

export async function screen(number) {
  const display = `:${number}`;
  const server = spawn('Xvfb', [display, '-screen', '0', '3840x2160x24', '-nocursor'], { stdio: 'ignore' });
  await sleep(1200);
  return { display, stop: () => server.kill() };
}

/** Records a display to raw/<name>.mp4, with a log of every pointer move, click and mark beside it. */
async function clip(name, display, run) {
  const args = `-y -f x11grab -draw_mouse 0 -framerate 30 -video_size 3840x2160 -i ${display} -c:v libx264 -preset ultrafast -crf 14 -g 30 -pix_fmt yuv420p`;
  const grab = spawn('ffmpeg', [...args.split(' '), `${RAW}${name}.mp4`]);
  let output = '';
  let started;
  grab.stderr.on('data', (d) => {
    output += d;
    started ??= output.match(/start: ([\d.]+)/)?.[1];
  });
  while (!started) await sleep(50);
  const log = [];
  const at = () => Date.now() / 1000 - Number(started);
  await sleep(500);
  try {
    await run((type, data = {}) => log.push({ t: +at().toFixed(3), type, ...data }));
  } finally {
    await sleep(700);
    grab.kill('SIGINT');
    await new Promise((r) => grab.on('close', r));
    fs.writeFileSync(`${RAW}${name}.json`, JSON.stringify(log));
    console.log(name, log.filter((e) => e.type !== 'move').map((e) => `${e.t.toFixed(1)} ${e.type} ${e.name ?? ''}`).join(' | '));
  }
}

async function open(display, key, route) {
  const browser = await chromium.launch({
    headless: false,
    env: { ...process.env, DISPLAY: display },
    proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [`--force-device-scale-factor=${SCALE}`, '--window-position=0,0', '--window-size=1440,810', '--kiosk', '--hide-scrollbars'],
  });
  const context = await browser.newContext({ viewport: null, colorScheme: 'dark', permissions: [] });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  if (key) await wallet(page, key);
  await page.goto(route.startsWith('http') ? route : APP + route);
  const top = 810 - (await page.evaluate(() => innerHeight)); // browser bars above the page
  let mouse = { x: 1000, y: 420 };
  let mark = () => {};

  const api = {
    page,
    browser,
    use: (fn) => {
      mark = fn;
      mark('move', { x: mouse.x, y: mouse.y + top });
    },
    go: (to) => page.evaluate((t) => (location.hash = '#/' + t), to),
    note: async (name, locator) => {
      const box = locator && (await locator.first().boundingBox());
      mark('mark', { name, ...(box && { box: [box.x, box.y + top, box.width, box.height].map(Math.round) }) });
    },
    /** Scrolls smoothly only if the target is hidden or behind the sticky bar. */
    async show(locator) {
      await locator.first().waitFor();
      const box = await locator.first().boundingBox();
      const [scroll, height] = await page.evaluate(() => [scrollY, innerHeight]);
      if (box.y < 90 || box.y + Math.min(box.height, 300) > height - 24) {
        await api.scroll(Math.max(0, scroll + box.y - height / 2 + box.height / 2), 700);
        await sleep(200);
      }
    },
    async glide(locator, { ms, at = [0.5, 0.5] } = {}) {
      await api.show(locator);
      const box = await locator.first().boundingBox();
      const to = { x: box.x + box.width * at[0], y: box.y + box.height * at[1] };
      const far = Math.hypot(to.x - mouse.x, to.y - mouse.y);
      const time = ms ?? Math.min(700, 400 + far * 0.4);
      const from = mouse;
      const start = Date.now();
      for (;;) {
        const k = Math.min(1, (Date.now() - start) / time);
        const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
        mouse = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
        await page.mouse.move(mouse.x, mouse.y);
        mark('move', { x: +mouse.x.toFixed(1), y: +(mouse.y + top).toFixed(1) });
        if (k === 1) break;
        await sleep(12);
      }
    },
    async click(locator, options) {
      await api.glide(locator, options);
      await sleep(140);
      mark('click', { x: Math.round(mouse.x), y: Math.round(mouse.y + top) });
      await page.mouse.click(mouse.x, mouse.y);
    },
    async type(locator, text) {
      await api.click(locator, { at: [0.25, 0.5] });
      await sleep(200);
      await page.keyboard.type(text, { delay: 100 });
    },
    async scroll(y, ms = 900) {
      await page.evaluate(
        ([to, time]) =>
          new Promise((done) => {
            const from = scrollY;
            const start = performance.now();
            const step = (now) => {
              const k = Math.min(1, (now - start) / time);
              scrollTo(0, from + (to - from) * (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2));
              k < 1 ? requestAnimationFrame(step) : done();
            };
            requestAnimationFrame(step);
          }),
        [y, ms],
      );
    },
    button: (name, exact = true) => page.getByRole('button', { name, exact }),
    async connect() {
      await page.getByRole('banner').getByRole('button', { name: /Connect/ }).click();
      await page.getByRole('banner').getByText(/0x/).waitFor();
    },
  };
  return api;
}

const revealed = (page) => page.waitForFunction(() => !document.querySelector('main dl .sealed, main .figure .sealed'));

const jobs = {
  /** Gives the trader test money. Not recorded. */
  async prep() {
    const s = await screen(81);
    const a = await open(s.display, keys[0], 'funds');
    const { page } = a;
    await a.connect();
    await a.button('Get $10,000 test USDC').click();
    await page.getByText('added to your wallet').first().waitFor();
    for (const [label, name, value] of [['Shield USDC', 'Shield', '5000'], ['Deposit to trading balance', 'Deposit', '4000']]) {
      const form = page.locator('form', { has: page.getByLabel(label, { exact: true }) });
      await form.getByLabel(label, { exact: true }).fill(value);
      await form.getByRole('button', { name, exact: true }).click();
      await page.waitForFunction((l) => [...document.querySelectorAll('form')].some((f) => f.textContent.includes(l) && f.querySelector('input').value === ''), label);
      console.log(name, value);
    }
    await a.browser.close();
    s.stop();
  },

  async intro() {
    const s = await screen(82);
    const a = await open(s.display, keys[0], 'market/h100');
    const { page } = a;
    await a.connect();
    await sleep(4000);
    await clip('market', s.display, async (log) => {
      a.use(log);
      await a.note('hero', page.locator('h1'));
      await sleep(1500);
      await a.click(page.getByRole('button', { name: '7d' }));
      await sleep(1600);
      await a.click(page.getByRole('button', { name: '30d' }));
      await sleep(1500);
      const chart = page.locator('main svg[role=img], main .chart svg').first();
      await a.note('chart', chart);
      await a.glide(chart, { at: [0.25, 0.5] });
      await a.glide(chart, { at: [0.8, 0.45], ms: 2600 });
      await sleep(1500);
    });
    await a.go('protocol');
    await page.getByText('Only you can see').waitFor();
    await sleep(1500);
    await clip('protocol', s.display, async (log) => {
      a.use(log);
      await sleep(600);
      const items = page.locator('section[aria-labelledby=private-title] li');
      await a.note('private', page.locator('section[aria-labelledby=private-title]'));
      for (const i of [0, 1]) {
        await a.note('item' + i, items.nth(i));
        await a.glide(items.nth(i), { at: [0.6, 0.5] });
        await sleep(1700);
      }
      await sleep(2000);
    });
    await a.browser.close();
    s.stop();
  },

  async trade() {
    const s = await screen(82);
    const a = await open(s.display, keys[0], 'trade/1');
    const { page } = a;
    await a.connect();
    await page.getByLabel('Quantity').waitFor();
    await a.button('Decrypt balance').click();
    await page.waitForFunction(() => !document.querySelector('form .sealed'));
    await page.evaluate(() => scrollTo(0, 232));
    await sleep(1500);
    await clip('ticket', s.display, async (log) => {
      a.use(log);
      await sleep(900);
      await a.click(page.getByRole('button', { name: /^Long/ }));
      await sleep(900);
      await a.type(page.getByLabel('Quantity'), '1000');
      await a.note('quantity', page.getByLabel('Quantity'));
      await sleep(1500);
      await a.type(page.getByLabel('Collateral'), '600');
      await a.note('collateral', page.getByLabel('Collateral'));
      await sleep(1000);
      await a.glide(page.locator('section[aria-labelledby=preview-title]'), { at: [0.6, 0.6] });
      await a.note('preview', page.locator('section[aria-labelledby=preview-title]'));
      await sleep(2500);
    });
    await clip('review', s.display, async (log) => {
      a.use(log);
      await sleep(500);
      await a.click(a.button('Review order'));
      await sleep(900);
      const card = page.locator('section[aria-labelledby=review-title]');
      await a.note('review', card);
      await a.note('encrypted', card.locator('dl').nth(0));
      await a.note('public', card.locator('dl').nth(1));
      await a.glide(card.locator('dl').nth(0), { at: [0.5, 0.5] });
      await sleep(4500);
      await a.glide(card.locator('dl').nth(1), { at: [0.5, 0.5] });
      await sleep(4500);
    });
    await clip('submit', s.display, async (log) => {
      a.use(log);
      await sleep(500);
      await a.click(a.button('Encrypt and submit'));
      await a.note('sent');
      await page.getByRole('heading', { name: 'Portfolio' }).waitFor();
      await a.note('landed');
      await page.locator('main table a[href*="position/"], main a[href*="position/"]').first().waitFor();
      await a.note('listed', page.locator('main table').first());
      await sleep(4000);
    });
    save({ openTx: state.lastTx, id: (await page.locator('main a[href*="position/"]').first().getAttribute('href')).split('/').pop() });
    await a.browser.close();
    s.stop();
  },

  async decrypt() {
    const s = await screen(82);
    const a = await open(s.display, keys[0], 'position/' + state.id);
    const { page } = a;
    await a.connect();
    await a.button('Decrypt position').waitFor();
    await sleep(3000);
    await clip('decrypt', s.display, async (log) => {
      a.use(log);
      await a.note('risk', page.locator('section[aria-labelledby=risk-title]'));
      await a.note('position', page.locator('section[aria-labelledby=position-title]'));
      await sleep(2500);
      await a.click(a.button('Decrypt position'));
      await revealed(page);
      await a.note('revealed');
      await sleep(1200);
      await a.glide(page.locator('section[aria-labelledby=position-title] dl > *').nth(1), { at: [0.7, 0.5] });
      await sleep(3500);
      await a.glide(page.locator('section[aria-labelledby=risk-title] dl > *').nth(2), { at: [0.7, 0.5] });
      await sleep(4500);
    });
    await a.browser.close();
    s.stop();
  },

  async rival() {
    const s = await screen(83);
    const b = await open(s.display, keys[1], 'try');
    const { page } = b;
    await b.connect();
    await page.getByText('Who may decrypt it').waitFor();
    await sleep(4000);
    console.log((await page.locator('main .lede').innerText()), 'ours is', state.id);
    await clip('rival', s.display, async (log) => {
      b.use(log);
      await b.note('open', page.locator('section[aria-labelledby=open-title]'));
      await b.note('sealed', page.locator('section[aria-labelledby=sealed-title]'));
      await sleep(2500);
      await b.glide(page.locator('section[aria-labelledby=open-title] dl > *').nth(2), { at: [0.6, 0.5] });
      await sleep(2000);
      await b.glide(page.locator('section[aria-labelledby=sealed-title] dl > *').nth(1), { at: [0.6, 0.5] });
      await sleep(3000);
      await b.scroll(520);
      await b.click(b.button('Try to decrypt it'));
      await page.getByRole('alert').first().waitFor();
      await b.note('refused', page.getByRole('alert').first());
      await b.note('access', page.locator('section[aria-labelledby=access-title]'));
      await sleep(4500);
    });
    console.log(await page.getByRole('alert').first().innerText());
    await b.browser.close();
    s.stop();
  },

  /** Publishes three simulated prices with the app's own button. Not recorded. */
  async advance() {
    const s = await screen(87);
    const a = await open(s.display, keys[0], 'market/h100');
    await a.connect();
    for (let i = 0; i < 3; i++) {
      if (i) await sleep(32000);
      const button = a.button('Advance price');
      await button.click();
      await a.page.getByText('New price published.').first().waitFor();
      await sleep(2500);
      console.log('price', (await a.page.locator('main a[href="#/market/h100"]').first().innerText()).replace('\n', ' '));
      if (i < 2) await a.page.reload().then(() => a.connect().catch(() => {}));
    }
    await a.browser.close();
    s.stop();
  },

  async close() {
    const s = await screen(84);
    const a = await open(s.display, keys[0], 'position/' + state.id);
    const { page } = a;
    await a.connect();
    await a.button('Decrypt position').click();
    await revealed(page);
    await sleep(2500);
    const trigger = page.locator('main').getByRole('button', { name: 'Close position' });
    await trigger.evaluate((e) => scrollTo(0, scrollY + e.getBoundingClientRect().top - 480));
    await sleep(800);
    await clip('close', s.display, async (log) => {
      a.use(log);
      await sleep(900);
      await a.click(trigger);
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      await sleep(500);
      await a.note('dialog', dialog);
      await sleep(2800);
      await a.click(dialog.getByRole('button', { name: 'Close position' }));
      await a.note('sent');
      await page.getByText('Position closed.').first().waitFor();
      await a.note('closed', page.getByText('Position closed.').first());
      await sleep(3000);
      await a.scroll(0, 700);
      await sleep(800);
    });
    save({ closeTx: state.lastTx });
    await a.browser.close();
    s.stop();
  },

  async result() {
    const s = await screen(84);
    const a = await open(s.display, keys[0], 'position/' + state.id);
    const { page } = a;
    await a.connect();
    await a.button('Decrypt position').waitFor();
    await sleep(4000);
    await page.evaluate(() => scrollTo(0, 75));
    await sleep(800);
    await clip('result', s.display, async (log) => {
      a.use(log);
      await sleep(900);
      await a.click(a.button('Decrypt position'));
      await revealed(page);
      await a.note('revealed');
      await a.note('risk', page.locator('section[aria-labelledby=risk-title]'));
      await a.note('position', page.locator('section[aria-labelledby=position-title]'));
      await a.glide(page.locator('section[aria-labelledby=risk-title] .figure'), { at: [0.5, 0.6] });
      await a.note('pnl', page.locator('section[aria-labelledby=risk-title] .figure'));
      await sleep(16000);
    });
    await a.browser.close();
    s.stop();
  },

  async markets() {
    const s = await screen(85);
    const a = await open(s.display, keys[0], 'market/h100');
    const { page } = a;
    await a.connect();
    for (const slug of ['h200', 'b200', 'a100', 'ai-tokens', 'us-electricity', 'h100']) {
      await a.go('market/' + slug);
      await sleep(2000);
    }
    await clip('markets', s.display, async (log) => {
      a.use(log);
      await a.note('picker', page.locator('main a[href="#/market/h200"]').locator('..'));
      for (const slug of ['h200', 'b200', 'a100', 'ai-tokens', 'us-electricity']) {
        await sleep(900);
        await a.click(page.locator(`main a[href="#/market/${slug}"]`));
        await a.note(slug);
      }
      await sleep(4500);
    });
    await a.browser.close();
    s.stop();
  },

  async terminal() {
    const s = await screen(86);
    // A plain shell in a real terminal. The prompt is typed into like a person would.
    const pipe = RAW + 'keys';
    fs.rmSync(pipe, { force: true });
    fs.writeFileSync(RAW + 'rc', `PS1='\\[\\e[38;5;216m\\]obsura\\[\\e[0m\\] $ '\nclear\n`);
    const term = spawn(
      'xterm',
      ['-fa', 'Geist Mono', '-fs', '40', '-bg', '#282425', '-fg', '#ebe7e3', '-bw', '0', '-b', '70', '+sb', '-geometry', '118x36+0+0', '-xrm', 'xterm*allowSendEvents: true', '-e', 'python3', new URL('typist.py', import.meta.url).pathname, RAW + 'rc', `node onchain.mjs ${state.openTx}`],
      { env: { ...process.env, DISPLAY: s.display }, cwd: new URL('.', import.meta.url).pathname, stdio: 'inherit' },
    );
    await clip('terminal', s.display, async () => sleep(12000));
    term.kill();
    s.stop();
  },

  async source() {
    const s = await screen(86);
    const p = await open(s.display, undefined, 'https://sourcify.dev/server/repo-ui/97/0x25aa48b4c82ef6ed19f6067f2424cdef245b7c8c');
    await p.page.getByText('Exact Match').first().waitFor();
    await sleep(3000);
    await clip('source', s.display, async (log) => {
      p.use(log);
      await sleep(700);
      await p.glide(p.page.getByText('Exact Match').first());
      await p.note('match', p.page.getByText('Exact Match').first());
      await sleep(6000);
    });
    await p.browser.close();
    s.stop();
  },
};

try {
  for (const job of process.argv.slice(2)) await jobs[job]();
} catch (error) {
  console.error(error);
  process.exit(1);
}
process.exit(0);
