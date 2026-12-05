import { expect, test } from '@playwright/test';

test('pastes a date range and replies first, then lists the exact all-person overlap', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '使用方式' })).toBeVisible();
  await expect(page.getByText(/每人一行寫姓名和日期時段/)).toBeVisible();
  await expect(page.getByText(/待確認的時段先校對/)).toBeVisible();
  await page.getByLabel('回覆內容').fill('統計範圍：2026/12/21～2026/12/31\n小林：12/21 下午2點到5點有空\n阿明：12/21 下午3點到6點可以');
  await page.getByRole('button', { name: /找出共同空檔/ }).click();
  await expect(page.getByLabel('姓名').nth(0)).toHaveValue('小林');
  await expect(page.getByLabel('姓名').nth(1)).toHaveValue('阿明');
  await expect(page.getByLabel('必要出席').nth(0)).toBeChecked();
  await expect(page.getByLabel('必要出席').nth(1)).toBeChecked();
  await expect(page.getByText(/15:00.*17:00/).first()).toBeVisible();
  await expect(page.getByText('全員共同空檔', { exact: true })).toBeVisible();

  await page.getByLabel('回覆內容').fill('統計範圍：2026/12/22～2026/12/22\n小周：12/22 下午1點到3點有空');
  await page.getByRole('button', { name: /找出共同空檔/ }).click();
  await expect(page.getByLabel('姓名')).toHaveCount(1);
  await expect(page.getByLabel('姓名')).toHaveValue('小周');
});

test('infers the date range from explicit dates without asking for setup first', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('回覆內容').fill('小林：2026/12/21 下午2點到5點有空\n阿明：2026/12/31 下午3點到6點可以');
  await page.getByRole('button', { name: /找出共同空檔/ }).click();
  await expect(page.getByText(/2026-12-21.*2026-12-31/)).toBeVisible();
});

test('asks for a date instead of reusing the default range when dates are missing', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('回覆內容').fill('小林：週六下午有空\n阿明：週六下午有空');
  await page.getByRole('button', { name: /找出共同空檔/ }).click();
  await expect(page.getByText(/請在第一行加上.*統計範圍/).first()).toBeVisible();
  await expect(page.getByLabel('姓名')).toHaveCount(0);
});

test('sets the event range, reviews a reply, and sees exact attendee counts', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /有空嗎/ })).toBeVisible();
  await page.getByText(/進階設定（選填）/).click();
  await page.getByLabel('活動名稱').fill('週末聚餐');
  await page.getByLabel('回覆內容').fill('小林：2026/12/06 下午2點到5點有空\n阿明：2026/12/06 下午3點到6點可以');
  await page.getByRole('button', { name: /找出共同空檔|解析回覆/ }).click();
  await expect(page.getByLabel('姓名').nth(0)).toHaveValue('小林');
  await expect(page.getByLabel('姓名').nth(1)).toHaveValue('阿明');
  await expect(page.getByText(/2\/2/).first()).toBeVisible();
});

test('keeps ambiguous replies out of confirmed attendance on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByLabel('回覆內容').fill('小林：2026/12/06 7-9點可以');
  await page.getByRole('button', { name: /找出共同空檔|解析回覆/ }).click();
  await expect(page.getByText(/需要確認/).first()).toBeVisible();
  await expect(page.getByText(/目前沒有已確認的共同空檔/)).toBeVisible();
  const layout = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    mobile: window.matchMedia('(max-width: 560px)').matches,
    shell: { width: document.querySelector('.page-shell')?.getBoundingClientRect().width, padding: getComputedStyle(document.querySelector('.page-shell')!).paddingLeft },
    layoutColumns: getComputedStyle(document.querySelector('.layout')!).gridTemplateColumns,
    overflowing: [...document.querySelectorAll('body *')]
      .map((node) => ({ node, rect: node.getBoundingClientRect() }))
      .filter(({ rect }) => rect.right > document.documentElement.clientWidth + 1)
      .slice(0, 10)
      .map(({ node, rect }) => ({ tag: node.tagName, className: (node as HTMLElement).className, right: Math.round(rect.right), width: Math.round(rect.width) }))
  }));
  expect(layout.scrollWidth, JSON.stringify(layout.overflowing)).toBe(layout.width);
});

test('adds a member and a precise manual interval, then exports candidate data', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '新增成員' }).click();
  await page.getByLabel('姓名').fill('小林');
  await page.getByLabel('成員').selectOption({ label: '小林' });
  await page.getByLabel('開始', { exact: true }).fill('14:00');
  await page.getByLabel('結束', { exact: true }).fill('16:00');
  await page.getByRole('button', { name: '新增確認時段' }).click();
  await expect(page.getByText('14:00 – 16:00', { exact: true })).toBeVisible();
  await expect(page.getByText(/1\/1/).first()).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '匯出候選 CSV' }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('有空嗎-推薦時段.csv');
});

test('reloads the installed application shell without a network connection', async ({ page }) => {
  const failedRequests: string[] = [];
  page.on('requestfailed', (request) => failedRequests.push(`${request.url()}: ${request.failure()?.errorText}`));
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.reload();
  await expect(page.getByRole('heading', { name: /有空嗎/ })).toBeVisible();
  const cachedUrls = await page.evaluate(async () => {
    const cacheNames = await caches.keys();
    const urls = await Promise.all(cacheNames.map(async (key) => (await (await caches.open(key)).keys()).map((request) => request.url)));
    const script = document.querySelector('script[type="module"]')?.getAttribute('src');
    const css = document.querySelector('link[rel="stylesheet"]')?.getAttribute('href');
    const match = async (path: string | null | undefined) => path ? (await caches.match(new URL(path, location.href).href))?.status ?? null : null;
    return { urls, scriptMatch: await match(script), cssMatch: await match(css), controller: navigator.serviceWorker.controller?.scriptURL };
  });
  expect(cachedUrls.scriptMatch).toBe(200);
  expect(cachedUrls.cssMatch).toBe(200);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: /有空嗎/ })).toBeVisible();
  expect(failedRequests).toEqual([]);
  await page.context().setOffline(false);
});
