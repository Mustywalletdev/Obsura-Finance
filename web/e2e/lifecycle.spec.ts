import { expect, test, type Page } from '@playwright/test';

import { connect, OPERATOR, race, rpc, TRADER, visit } from './wallet';

test.describe.configure({ mode: 'serial' });

let trader: Page;
let operator: Page;
const problems: string[] = [];

test.beforeAll(async ({ browser }) => {
  [operator, trader] = await Promise.all([browser.newPage(), browser.newPage()]);
  for (const page of [operator, trader]) {
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  }
  await Promise.all([connect(operator, OPERATOR), connect(trader, TRADER)]);
});
test.afterAll(async () => {
  await Promise.all([operator.close(), trader.close()]);
  expect(problems).toEqual([]);
});

const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();
async function fill(page: Page, label: string, button: string, value: string) {
  const form = page.locator('form', { has: page.getByLabel(label, { exact: true }) });
  await form.getByLabel(label, { exact: true }).fill(value);
  await form.getByRole('button', { name: button, exact: true }).click();
}
async function order(side: 'Long' | 'Short', quantity: string, collateral: string, route = 'trade/2') {
  await visit(trader, route);
  await trader.getByRole('button', { name: new RegExp(`^${side}`) }).click();
  await trader.getByLabel('Quantity').fill(quantity);
  await trader.getByLabel('Collateral').fill(collateral);
  await trader.getByRole('button', { name: 'Review order' }).click();
  await expect(trader.getByRole('heading', { name: 'Confirm your order' })).toBeFocused();
  if (process.env.SHOTS) await trader.screenshot({ path: `${process.env.SHOTS}/review-${side}.png` });
  await trader.getByRole('button', { name: 'Encrypt and submit' }).click();
  await expect(trader.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
}

test('shield and deposit', async () => {
  await visit(trader, 'funds');
  await trader.getByRole('button', { name: 'Get $10,000 test USDC' }).click();
  await toast(trader, 'added to your wallet');
  await fill(trader, 'Shield USDC', 'Shield', '99999');
  await expect(trader.getByRole('alert')).toContainText('You have $10,000.00 in your wallet');
  await fill(trader, 'Shield USDC', 'Shield', '5000');
  await toast(trader, 'USDC shielded.');
  await fill(trader, 'Deposit to trading balance', 'Deposit', '4000');
  await toast(trader, 'Deposit processed');
  await expect(trader.locator('.sealed')).toHaveCount(2);
  await trader.getByRole('button', { name: 'Decrypt balances' }).click();
  await expect(trader.getByText('$4,000.00')).toBeVisible();
});

test('open a long and a short', async () => {
  await visit(trader, 'trade/2');
  await trader.getByLabel('Quantity').fill('1000');
  await trader.getByLabel('Collateral').fill('100');
  await expect(trader.getByRole('alert')).toContainText('needs at least $480.00');
  await trader.getByRole('button', { name: 'Use minimum' }).click();
  await expect(trader.getByLabel('Collateral')).toHaveValue('480.00');
  // If the price moves during review, the order that no longer meets its margin cannot be sent.
  await trader.getByRole('button', { name: 'Review order' }).click();
  await visit(operator, 'market/simulate');
  await fill(operator, 'Set a price', 'Publish', '2.5');
  await toast(operator, 'New price published.');
  await expect(trader.getByRole('region', { name: 'Confirm your order' }).getByRole('alert')).toContainText('needs at least $500.00', {
    timeout: 20_000,
  });
  await expect(trader.getByRole('button', { name: 'Encrypt and submit' })).toBeDisabled();
  await rpc('evm_mine'); // two prices cannot share a timestamp
  await fill(operator, 'Set a price', 'Publish', '2.4');
  await expect(trader.getByRole('button', { name: 'Encrypt and submit' })).toBeEnabled({ timeout: 20_000 });
  await trader.getByRole('button', { name: 'Edit' }).click();
  await order('Long', '1000', '600');
  await order('Short', '500', '260');
  await expect(trader.getByRole('link', { name: 'H100 #2' })).toBeVisible();
});

test('move the price, check margin and liquidate privately', async () => {
  await visit(operator, 'market/simulate');
  await fill(operator, 'Set a price', 'Publish', '2.88');
  await toast(operator, 'New price published.');
  for (const id of [2, 1]) {
    await visit(trader, `position/${id}`);
    await expect(trader.getByRole('heading', { name: `H100 position #${id}` })).toBeVisible();
    await trader.getByRole('button', { name: 'Update at current price' }).click();
    await expect(trader.getByText(/^At \$2\.8800/)).toBeVisible();
  }
  await trader.getByRole('button', { name: 'Decrypt position' }).click();
  await expect(trader.getByText('+$480.00')).toBeVisible();
  await fill(trader, 'Add collateral', 'Add', '100');
  await expect(trader.getByLabel('Add collateral')).toHaveValue(''); // cleared once the transaction confirms
  await expect(trader.getByRole('alert')).toHaveCount(0);
  await trader.getByRole('button', { name: 'Decrypt position' }).click();
  await expect(trader.getByText('$1,180.00')).toBeVisible();
  await expect(trader.getByText('4.1 times')).toBeVisible();
  if (process.env.SHOTS) await trader.screenshot({ path: `${process.env.SHOTS}/active-position.png`, fullPage: true });
  await visit(trader, 'portfolio');
  await expect(trader.getByRole('cell', { name: 'Liquidated' })).toHaveCount(0);
  await trader.getByRole('button', { name: 'Decrypt portfolio' }).click();
  await expect(trader.getByRole('cell', { name: 'Liquidated' })).toBeVisible();
});

test('another wallet cannot decrypt a position', async () => {
  await visit(operator, 'portfolio');
  await operator.getByLabel('Position number').fill('1');
  await operator.getByRole('button', { name: 'Open', exact: true }).click();
  await operator.getByRole('button', { name: 'Try to decrypt it anyway' }).click();
  await expect(operator.getByRole('alert')).toContainText('Decryption refused');
  expect(await operator.locator('.sealed').count()).toBeGreaterThan(5);
});

test('the public page shows who may decrypt a trade, with and without a wallet', async ({ browser }) => {
  const visitor = await browser.newPage();
  await visitor.goto('/#/try');
  const access = visitor.locator('section', { has: visitor.getByRole('heading', { name: 'Who may decrypt it' }) });
  await expect(access).toContainText('Its ownerYesObsura’s operatorNoYour walletConnect to checkEveryone, without a walletNo');
  await visitor.close();

  await visit(operator, 'try');
  await expect(operator.getByText('Your walletNo')).toBeVisible();
  await operator.getByRole('button', { name: 'Try to decrypt it' }).click();
  await expect(operator.getByRole('alert')).toContainText('Decryption refused');
  await expect(operator.locator('.revealed')).toHaveCount(0);
  await visit(operator, 'portfolio');
  await expect(operator.getByRole('heading', { name: 'Portfolio' })).toBeVisible();
  await expect(operator.locator('main').getByRole('alert')).toHaveCount(0);

  await visit(trader, 'try');
  await trader.getByRole('button', { name: 'Decrypt my trade' }).click();
  await expect(trader.locator('.revealed')).toHaveCount(6);
  await expect(trader.getByText('-$240.00')).toBeVisible();
  await visit(trader, 'start');
  await expect(trader.getByRole('listitem').filter({ hasText: '(done)' })).toHaveCount(3);
});

test('choose another market, then close a position early', async () => {
  await visit(trader, '');
  await trader.getByRole('link', { name: /^US electricity/ }).click();
  await expect(trader.getByRole('heading', { name: 'US electricity, per MWh' })).toBeVisible();
  await expect(trader.getByText('$15.00 to $120.00')).toBeVisible();
  await visit(trader, 'trade');
  await trader.getByLabel('Quantity').fill('1000');
  await trader.getByLabel('Market', { exact: true }).selectOption('US electricity');
  await expect(trader.getByLabel('Quantity')).toHaveValue('');
  await trader.getByRole('slider').focus();
  await trader.keyboard.press('ArrowRight');
  await expect(trader.getByLabel('Quantity')).toHaveValue('2');
  await expect(trader.locator('main').getByRole('alert')).toHaveCount(0);
  await trader.getByLabel('Quantity').fill('251');
  await expect(trader.getByRole('alert')).toContainText('Enter 250 MWh or less.');
  await order('Long', '100', '1000', 'trade/7');
  await expect(trader.getByRole('link', { name: 'US electricity #3' })).toBeVisible();

  await visit(operator, 'market/simulate-us-electricity');
  await fill(operator, 'Set a price', 'Publish', '49.5');
  await toast(operator, 'New price published.');
  await visit(operator, 'position/3');
  await expect(operator.getByRole('button', { name: 'Close position' })).toHaveCount(0);

  await visit(trader, 'position/3');
  // Removing collateral revalues the position, so PnL and margin must match the price shown beside them.
  await fill(trader, 'Remove collateral', 'Remove', '1');
  await expect(trader.getByLabel('Remove collateral')).toHaveValue('');
  await trader.getByRole('button', { name: 'Decrypt position' }).click();
  await expect(trader.getByText(/^At \$49\.5000/)).toBeVisible();
  await expect(trader.getByText('+$450.00')).toBeVisible();
  await expect(trader.getByText('$495.00')).toBeVisible();
  await fill(trader, 'Add collateral', 'Add', '1');
  await expect(trader.getByLabel('Add collateral')).toHaveValue('');
  await trader.getByRole('button', { name: 'Close position' }).click();
  const dialog = trader.getByRole('dialog', { name: 'Close at $49.5000?' });
  await expect(dialog).toBeVisible();
  if (process.env.SHOTS) await trader.screenshot({ path: `${process.env.SHOTS}/close.png` });
  await dialog.getByRole('button', { name: 'Keep it open' }).click();
  await expect(dialog).toBeHidden();
  await trader.getByRole('button', { name: 'Close position' }).click();
  await dialog.getByRole('button', { name: 'Close position' }).click();
  await toast(trader, 'Position closed.');
  await expect(trader.getByText('Closing price$49.5000')).toBeVisible();
  await expect(trader.locator('.lifecycle')).toHaveText('CreatedCollateralisedActiveClosed');
  await trader.getByRole('button', { name: 'Decrypt position' }).click();
  await expect(trader.getByText('+$450.00')).toBeVisible();
  await expect(trader.getByText('$1,450.00')).toBeVisible();
});

test('operator pauses trading and cannot take the pool early', async () => {
  await visit(operator, 'operator');
  await expect(operator.getByRole('button', { name: 'Withdraw the whole pool' })).toBeDisabled();
  await operator.getByRole('button', { name: 'Pause new positions' }).click();
  await toast(operator, 'New positions are paused.');
  await trader.reload();
  await visit(trader, 'trade');
  await expect(trader.getByText('The operator has paused new positions.')).toBeVisible();
  await operator.getByRole('button', { name: 'Resume new positions' }).click();
  await toast(operator, 'New positions are open again.');
  await operator.getByLabel('Wallet address').fill('0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC');
  await operator.getByRole('button', { name: 'Allow' }).click();
  await toast(operator, 'This wallet can now publish prices.');
  await operator.getByLabel('Runs for').selectOption({ label: '7 days' });
  await operator.getByRole('button', { name: 'Open series' }).click();
  await toast(operator, 'New series opened.');
});

test('expire, settle and withdraw', async () => {
  await rpc('evm_increaseTime', [3_700]);
  await rpc('evm_mine');
  await operator.goto('/#/');
  await operator.reload();
  await operator.getByRole('button', { name: 'Advance price' }).click();
  await toast(operator, 'New price published.');
  await operator.getByRole('button', { name: 'Fix settlement price' }).click();
  await toast(operator, 'Settlement price fixed');
  await operator.getByRole('button', { name: 'Open next series' }).click();
  await toast(operator, 'Next series opened.');
  await visit(trader, 'position/1');
  await trader.reload();
  await trader.getByRole('button', { name: 'Settle position' }).click();
  await toast(trader, 'Position settled.');
  await trader.getByRole('button', { name: 'Decrypt position' }).click();
  await expect(trader.getByText('Realised PnL')).toBeVisible();
  await trader.getByRole('link', { name: 'Withdraw funds' }).click();
  await expect(trader.getByLabel('Withdraw to shielded cUSDC')).toBeFocused();
  await fill(trader, 'Withdraw to shielded cUSDC', 'Withdraw', '1000');
  await toast(trader, 'Withdrawal processed');
  await fill(trader, 'Unshield to wallet', 'Unshield', '500');
  await toast(trader, 'USDC is back in your wallet.');
  await expect(trader.getByText('$5,500.00')).toBeVisible();
  // Another account may finish an unshield first. The money still arrives, so it is not an error.
  race.finalize = true;
  await fill(trader, 'Unshield to wallet', 'Unshield', '100');
  await expect(trader.getByText('$5,600.00')).toBeVisible();
  await expect(trader.getByLabel('Unshield to wallet')).toHaveValue('');
  await expect(trader.locator('main').getByRole('alert')).toHaveCount(0);
  expect(race.finalize).toBe(false);
  // Declining the second transaction leaves the money waiting. It can be finished later, even after a reload.
  race.decline = true;
  await fill(trader, 'Unshield to wallet', 'Unshield', '100');
  await expect(trader.locator('main').getByRole('alert')).toContainText('You declined');
  await trader.reload();
  await trader.getByRole('button', { name: 'Finish unshielding' }).click();
  await expect(trader.getByText('$5,700.00')).toBeVisible();
  await expect(trader.getByRole('button', { name: 'Finish unshielding' })).toHaveCount(0);
});

test('command palette reaches pages and positions by keyboard', async () => {
  await visit(trader, '');
  await trader.keyboard.press('Control+k');
  await trader.getByPlaceholder('Search, or type a position number').fill('deposit');
  await trader.keyboard.press('Enter');
  await expect(trader.getByLabel('Deposit to trading balance')).toBeFocused();
  await trader.keyboard.press('Control+k');
  await trader.getByPlaceholder('Search, or type a position number').fill('2');
  await trader.keyboard.press('Enter');
  await expect(trader.getByRole('heading', { name: 'H100 position #2' })).toBeVisible();
  await trader.goBack();
  await expect(trader.getByRole('heading', { name: 'Funds', exact: true })).toBeVisible();
});

test('phone: funds tabs, order sheet and the whole position entry', async () => {
  await trader.setViewportSize({ width: 390, height: 844 });
  await visit(trader, 'funds/withdraw');
  await expect(trader.getByLabel('Withdraw to shielded cUSDC')).toBeFocused();
  await trader.getByRole('button', { name: 'Wallet', exact: true }).click();
  await expect(trader.getByLabel('Withdraw to shielded cUSDC')).toBeHidden();
  await trader.getByRole('button', { name: /^Max, \$/ }).click();
  await expect(trader.getByLabel('Shield USDC')).toHaveValue('5700.00');

  await visit(trader, 'trade');
  await trader.getByRole('slider').focus();
  await trader.keyboard.press('ArrowRight');
  await expect(trader.getByLabel('Quantity')).toHaveValue('50');
  await trader.getByRole('button', { name: 'Use minimum' }).click();
  await trader.getByRole('button', { name: 'Review order' }).click();
  const sheet = trader.getByRole('dialog', { name: 'Confirm your order' });
  await expect(sheet).toContainText('Estimated liquidation price');
  await expect(trader.getByRole('heading', { name: 'Confirm your order' })).toBeFocused();
  if (process.env.SHOTS) {
    await trader.waitForTimeout(600);
    await trader.screenshot({ path: `${process.env.SHOTS}/sheet.png` });
  }
  await trader.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trader.getByLabel('Quantity')).toHaveValue('50');

  await visit(trader, 'portfolio');
  await trader.reload(); // clears old toasts
  const entry = trader.getByText('$2.4000').first();
  await entry.scrollIntoViewIfNeeded();
  const box = (await entry.boundingBox())!;
  await trader.mouse.click(box.x + 20, box.y + 10);
  await expect(trader.getByRole('heading', { name: 'H100 position #2' })).toBeVisible();
  await trader.evaluate(() => scrollTo(0, 400));
  await expect.poll(() => trader.evaluate(() => scrollY)).toBe(400);
  await trader.getByRole('link', { name: 'Funds', exact: true }).click();
  await expect.poll(() => trader.evaluate(() => scrollY)).toBe(0);
  await trader.goBack();
  await expect.poll(() => trader.evaluate(() => scrollY)).toBe(400);
});
