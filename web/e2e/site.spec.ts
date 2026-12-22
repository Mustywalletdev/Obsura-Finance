import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [600, 960],
  [844, 390],
  [1440, 900],
  [2560, 1300],
]) {
  test(`landing page at ${width}x${height}`, async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    await page.goto('/');

    const order = page.getByRole('group', { name: 'Example order' });
    await order.getByRole('button', { name: 'Encrypt' }).click();
    await expect(order.locator('.sealed')).toHaveCount(3);
    await expect(order).not.toContainText('$600');
    await order.getByRole('button', { name: 'Decrypt' }).click();
    await expect(order).toContainText('$600');

    // Hydrates as it nears the screen.
    const others = page.getByRole('tab', { name: 'Everyone else' });
    await expect(page.getByRole('tabpanel')).toContainText('$1,195.00');
    await others.scrollIntoViewIfNeeded();
    await expect(async () => {
      await others.click();
      await expect(others).toHaveAttribute('aria-selected', 'true', { timeout: 500 });
    }).toPass();
    await expect(page.getByRole('tabpanel')).not.toContainText('$1,195.00');
    await others.press('ArrowLeft');
    await expect(page.getByRole('tabpanel')).toContainText('$1,195.00');

    const layout = await page.evaluate(() => {
      const right = document.documentElement.clientWidth;
      return {
        overflow: document.documentElement.scrollWidth - right,
        cut: [...document.querySelectorAll('.site-bar > *, .intro > *')].filter((el) => el.getBoundingClientRect().right > right).length,
        small: [...document.querySelectorAll<HTMLElement>('a, button')].filter((el) => el.offsetParent && el.offsetHeight < 44).length,
      };
    });
    expect(layout).toEqual({ overflow: 0, cut: 0, small: 0 });
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`)).toEqual([]);
    expect(problems).toEqual([]);
  });
}
