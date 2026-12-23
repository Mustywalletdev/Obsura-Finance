import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { connect, TRADER, visit } from './wallet';

const SIZES = {
  phone320: [320, 568],
  phone390: [390, 844],
  landscape: [844, 390],
  tablet: [768, 1024],
  laptop: [1024, 768],
  desktop: [1440, 900],
  wide: [2560, 1300],
} as const;
const ROUTES = [
  '',
  'trade',
  'portfolio',
  'funds',
  'position/1',
  'position/3',
  'market/us-electricity',
  'trade/7',
  'protocol',
  'operator',
  'start',
  'try',
  'nowhere',
];

for (const theme of ['light', 'dark'] as const) {
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    test(`${size}, ${theme}`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('obsura.theme', value), theme);
      await page.setViewportSize({ width, height });
      await connect(page, TRADER);
      await visit(page, 'portfolio');
      await page.getByRole('button', { name: 'Decrypt portfolio' }).click();
      await expect(page.locator('td .revealed').first()).toBeVisible();
      for (const route of ROUTES) {
        await visit(page, route);
        await expect(page.locator('main h1').first()).toBeVisible();
        await expect(page.locator('.skeleton')).toHaveCount(0);
        const layout = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          // Links inside sentences are exempt, as in WCAG 2.5.8.
          small: [...document.querySelectorAll<HTMLElement>('button, input, select, a.button, a.link, nav a')]
            .filter((el) => el.offsetParent && (el.offsetHeight < 44 || el.offsetWidth < 44))
            .map((el) => `${el.textContent || el.id} ${el.offsetWidth}x${el.offsetHeight}`),
          zoom: [...document.querySelectorAll('input, select')].filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).length,
        }));
        expect.soft(layout, route).toEqual({ overflow: 0, small: [], zoom: 0 });
        if (size === 'phone390' || size === 'desktop') {
          await page.waitForTimeout(450); // let the reveal finish, so contrast is measured at rest
          const { violations } = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
            .analyze();
          expect
            .soft(
              violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`),
              route,
            )
            .toEqual([]);
        }
        if (process.env.SHOTS)
          await page.screenshot({
            path: `${process.env.SHOTS}/${size}-${theme}-${route.replace('/', '-') || 'market'}.png`,
            fullPage: true,
          });
      }
    });
  }
}
