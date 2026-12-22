import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test, type Page } from '@playwright/test';

/** Announces wallets the way browser extensions do (EIP-6963). */
const announce = (page: Page, names: string[]) =>
  page.addInitScript((list) => {
    const icon = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
    const send = () =>
      list.forEach((name) => {
        let allowed = false;
        const provider = {
          on() {},
          removeListener() {},
          async request({ method }: { method: string }) {
            if (method === 'eth_chainId') return '0x7a69';
            if (method === 'eth_requestAccounts' || method === 'wallet_requestPermissions') allowed = true;
            if (method === 'eth_accounts' || method === 'eth_requestAccounts')
              return allowed
                ? [name === 'First' ? '0x1111111111111111111111111111111111111111' : '0x2222222222222222222222222222222222222222']
                : [];
            throw new Error('unsupported');
          },
        };
        const detail = Object.freeze({ info: { uuid: name, name, icon, rdns: `test.${name.toLowerCase()}` }, provider });
        dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
      });
    addEventListener('eip6963:requestProvider', send);
    send();
  }, names);
const open = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', { name: 'Connect wallet' }).click();
};

test('phone without a wallet: offers to open wallet apps', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  await open(page);
  const dialog = page.getByRole('dialog', { name: 'Open in your wallet app' });
  const { host } = new URL(page.url());
  await expect(dialog.getByRole('link', { name: 'MetaMask' })).toHaveAttribute('href', `https://metamask.app.link/dapp/${host}/`);
  await expect(dialog.getByRole('link', { name: 'OKX Wallet' })).toHaveAttribute('href', /okx\.com\/download\?deeplink=okx%3A/);
  await page.waitForTimeout(300);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wallet-phone.png` });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await context.close();
});

test('computer without a wallet: says how to get one', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('dialog', { name: 'Install a wallet' }).getByRole('link', { name: 'Get MetaMask' })).toBeVisible();
});

test('one wallet connects straight away', async ({ page }) => {
  await announce(page, ['First']);
  await open(page);
  await expect(page.getByRole('button', { name: 'Wallet 0x1111…1111' })).toBeVisible();
});

test('two wallets: the chosen one connects', async ({ page }) => {
  await announce(page, ['First', 'Second']);
  await open(page);
  await page.getByRole('dialog', { name: 'Choose a wallet' }).getByRole('button', { name: 'Second' }).click();
  await expect(page.getByRole('button', { name: 'Wallet 0x2222…2222' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
