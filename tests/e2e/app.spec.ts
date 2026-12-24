import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { splitTranscript } from '../../src/core/member-grammar.mjs';

async function fillReplies(page: import('@playwright/test').Page, text: string) {
  const { people, unassigned } = splitTranscript(text);
  expect(unassigned).toEqual([]);
  const cards = page.locator('.member-input-card');
  while (await cards.count() < people.length) await page.getByRole('button', { name: '新增成員', exact: true }).click();
  while (await cards.count() > people.length) await page.getByRole('button', { name: /移除成員/ }).last().click();
  for (const [index, person] of people.entries()) {
    await page.getByLabel(`成員 ${index + 1} 姓名`).fill(person.name);
    await page.getByLabel(`成員 ${index + 1} 空檔回覆`).fill(person.text);
  }
}

async function confirmActivity(page: import('@playwright/test').Page, start = '2026-12-21', end = '2026-12-31', duration = '2 小時') {
  await page.getByLabel('活動開始日期').fill(start);
  await page.getByLabel('活動結束日期').fill(end);
  await page.getByRole('button', { name: duration }).click();
  await page.getByRole('button', { name: /確認日期範圍與活動時長/ }).click();
}

test('imports the four-person example into separate cards and requires daypart confirmation', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-25', '2026-12-31');
  await page.getByText('從整段聊天文字匯入').click();
  await page.getByLabel('整段聊天文字').fill(`統計範圍 12/25~12/31
甲：25號 下午到晚上
27號下午到晚上
28 29 30晚
乙：25號 20：00以後
26號 18：00以前
27號 20：00後
28號 18：00前
29號 都可
30號 都可
31號 20：00前
丙：26、28、29、30、31晚上都可
丁：27、28不行 其他都可以`);
  await page.getByRole('button', { name: '匯入成員' }).click();
  await expect(page.locator('.member-input-card')).toHaveCount(4);
  await expect(page.getByLabel('成員 1 空檔回覆')).toHaveValue(/28 29 30晚/);
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByRole('heading', { name: '待確認內容 · 4 則' })).toBeVisible();
  await expect(page.locator('.matching-window')).toHaveCount(0);
  for (let index = 0; index < 4; index += 1) {
    await page.getByRole('button', { name: '確認此時段' }).first().click();
  }
  await expect(page.locator('.matching-window')).toHaveCount(2);
  await expect(page.getByText(/活動需 2 小時，可開始時間 18:00–20:00/)).toHaveCount(2);
  await expect(page.getByText('已儲存在這部裝置。')).toBeVisible();
  await page.reload();
  await expect(page.locator('.matching-window')).toHaveCount(2);
  await expect(page.getByLabel('成員 4 姓名')).toHaveValue('丁');
});

test('keeps confirmed wording after duration changes and reloads the local record', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-21');
  await fillReplies(page, '昱宏：12/21 下午到晚上都可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await page.getByLabel('確認開始時間').fill('13:00');
  await page.getByLabel('確認結束時間').fill('23:00');
  await page.getByRole('button', { name: '確認此時段' }).click();
  await expect(page.getByText(/活動需 2 小時，可開始時間 13:00–21:00/)).toBeVisible();

  await page.getByRole('button', { name: '3 小時' }).click();
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await expect(page.getByRole('heading', { name: /待確認內容/ })).toHaveCount(0);
  await expect(page.getByText(/活動需 3 小時，可開始時間 13:00–20:00/)).toBeVisible();
  await expect(page.getByText('已儲存在這部裝置。')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('成員 1 姓名')).toHaveValue('昱宏');
  await expect(page.getByLabel('成員 1 空檔回覆')).toHaveValue('12/21 下午到晚上都可以');
  await expect(page.getByRole('heading', { name: /待確認內容/ })).toHaveCount(0);
  await expect(page.getByText(/活動需 3 小時，可開始時間 13:00–20:00/)).toBeVisible();
  await page.getByText('更多：成員校對、匯入、匯出與備份').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '下載本機備份' }).click();
  const backupPath = await (await downloadPromise).path();
  const backup = JSON.parse(await readFile(backupPath!, 'utf8')) as { events: Array<{ analysisInput: string; messages: Array<{ facts?: Array<{ certainty: string }> }> }> };
  expect(JSON.parse(backup.events[0]!.analysisInput)).toMatchObject([{ name: '昱宏', text: '12/21 下午到晚上都可以' }]);
  expect(backup.events[0]?.messages[0]?.facts?.some((fact) => fact.certainty === 'confirmed')).toBe(true);
});

test('retains an unchanged confirmed source when another reply is added', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-21');
  const source = '小林：12/21 下午到晚上都可以\n阿明：12/21 下午2點到6點都可以';
  await fillReplies(page, source);
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await page.getByLabel('確認開始時間').fill('13:00');
  await page.getByLabel('確認結束時間').fill('23:00');
  await page.getByRole('button', { name: '確認此時段' }).click();

  await fillReplies(page, `${source}\n小周：12/21 下午2點到6點可以`);
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByRole('heading', { name: /待確認內容/ })).toHaveCount(0);
  await expect(page.getByText(/活動需 2 小時，可開始時間 14:00–16:00/)).toBeVisible();
});

test('invalidates a result when its selected date range or timezone changes', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-21');
  await fillReplies(page, '小林：12/21 下午2點到5點有空');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText(/活動需 2 小時，可開始時間 14:00–15:00/)).toBeVisible();

  await page.getByLabel('活動開始日期').fill('2026-12-22');
  await page.getByLabel('活動結束日期').fill('2026-12-22');
  await expect(page.getByText(/內容或活動條件已變更，請重新分析/)).toBeVisible();
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await expect(page.getByText(/內容或活動條件已變更，請重新分析/)).toBeVisible();
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText('尚有內容待確認，確認後才會更新共同時段。')).toBeVisible();

  await page.getByText('更多：成員校對、匯入、匯出與備份').click();
  await page.getByText('時區與每日搜尋範圍').click();
  await page.getByLabel('顯示時區').fill('America/Los_Angeles');
  await expect(page.getByText(/內容或活動條件已變更，請重新分析/)).toBeVisible();
  await expect(page.getByRole('button', { name: '下載完全符合時段 CSV' })).toBeDisabled();
});

test('loads a legacy V1 local database record and marks its unknown parse context for review', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('成員 1 空檔回覆')).toBeVisible();
  await page.evaluate(async () => {
    const open = indexedDB.open('youkongma-local');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const transaction = database.transaction('events', 'readwrite');
    transaction.objectStore('events').put({
      id: 'legacy-event', title: '舊版聚會', startDate: '2026-12-21', endDate: '2026-12-21', timeZone: 'Asia/Taipei',
      durationMinutes: 120, stepMinutes: 15, dayWindow: { startMinute: 540, endMinute: 1380 }, allowCrossMidnight: false,
      requiredParticipantIds: ['legacy-person'], participants: [{ id: 'legacy-person', name: '舊成員', required: true, availability: [] }],
      messages: [{ id: 'legacy-message', participantId: 'legacy-person', rawText: '12/21 下午2點到5點有空', source: 'chat-transcript' }],
      createdAt: 1797850000000, updatedAt: Date.now() + 1000
    });
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  });
  await page.reload();
  await expect(page.getByLabel('成員 1 姓名')).toHaveValue('舊成員');
  await expect(page.getByLabel('成員 1 空檔回覆')).toHaveValue('12/21 下午2點到5點有空');
  await expect(page.getByText(/內容或活動條件已變更，請重新分析/)).toBeVisible();
  await expect(page.getByRole('button', { name: '找出符合時長的共同時段' })).toBeDisabled();
});

test('v2 compact workflow confirms activity conditions, shows only full matches, and invalidates stale copy', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('先設定活動日期範圍與持續時長，再貼上大家的空檔回覆。系統會找出全員都能完整參加的時段。')).toBeVisible();
  await expect(page.getByRole('button', { name: '找出符合時長的共同時段' })).toBeDisabled();
  await expect(page.getByRole('heading', { name: '已辨識' })).toHaveCount(0);

  await page.getByLabel('活動開始日期').fill('2026-12-21');
  await page.getByLabel('活動結束日期').fill('2026-12-31');
  await page.getByRole('button', { name: '2 小時' }).click();
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await fillReplies(page, '小林：12/23 下午1點到6點有空\n阿明：12/23 下午1點到6點可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();

  await expect(page.getByText('已辨識 2 位成員', { exact: true })).toBeVisible();
  await expect(page.getByText('活動需 2 小時，可開始時間 13:00–16:00')).toBeVisible();
  await expect(page.getByRole('button', { name: '複製結果' })).toBeEnabled();
  await fillReplies(page, '小林：12/23 下午1點到6點有空');
  await expect(page.getByText(/內容或活動條件已變更，請重新分析/)).toBeVisible();
  await expect(page.getByRole('button', { name: '複製結果' })).toHaveCount(0);
  await page.getByText('更多：成員校對、匯入、匯出與備份').click();
  await expect(page.getByRole('button', { name: '下載完全符合時段 CSV' })).toBeDisabled();
});

test('v2 compact workflow asks one source-level question and confirms only the supplied time range', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('活動開始日期').fill('2026-12-21');
  await page.getByLabel('活動結束日期').fill('2026-12-31');
  await page.getByRole('button', { name: '2 小時' }).click();
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await fillReplies(page, '昱宏：12月以下日期22,23,24,25,27下午到晚上都可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();

  await expect(page.getByRole('heading', { name: '待確認內容 · 1 則' })).toBeVisible();
  await expect(page.getByText(/已識別日期：12\/22、12\/23、12\/24、12\/25、12\/27/)).toBeVisible();
  await page.getByLabel('確認開始時間').fill('13:00');
  await page.getByLabel('確認結束時間').fill('23:00');
  await page.getByRole('button', { name: '確認此時段' }).click();
  await expect(page.getByRole('heading', { name: '待確認內容' })).toHaveCount(0);
  await expect(page.getByText('活動需 2 小時，可開始時間 13:00–21:00').first()).toBeVisible();
});

test('v2 compact workflow fits a mobile screen without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByLabel('活動開始日期')).toBeVisible();
  await expect(page.getByLabel('活動時長（小時）')).toBeVisible();
  await expect(page.getByLabel('活動時長（分鐘）')).toBeVisible();
  const dimensions = await page.evaluate(() => ({ client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(dimensions.scroll).toBe(dimensions.client);
});

test('uses the full selected day by default instead of a hidden 09:00–23:00 window', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-21');
  await expect(page.locator('.condition-summary')).toContainText('每日搜尋範圍：00:00–24:00');
  await fillReplies(page, '小林：12/21 00:30到23:30有空');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText(/活動需 2 小時，可開始時間 00:30–21:30/)).toBeVisible();
});

test('applies the visible daily search range to the exact match', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-21');
  await page.getByText('更多：成員校對、匯入、匯出與備份').click();
  await page.getByText(/時區與每日搜尋範圍/).click();
  await page.getByLabel('每日開始時間').fill('09:00');
  await page.getByLabel('每日結束時間').fill('17:00');
  await expect(page.locator('.condition-summary')).toContainText('每日搜尋範圍：09:00–17:00');
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await fillReplies(page, '小林：12/21 08:00到19:00有空');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText(/09:00–17:00/).first()).toBeVisible();
  await expect(page.getByText(/活動需 2 小時，可開始時間 09:00–15:00/)).toBeVisible();
});

test('clips a cross-midnight daily search range to the selected activity dates', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-21', '3 小時');
  await page.getByText('更多：成員校對、匯入、匯出與備份').click();
  await page.getByText(/時區與每日搜尋範圍/).click();
  await page.getByLabel('每日開始時間').fill('22:00');
  await page.getByLabel('允許時段跨午夜').check();
  await page.getByLabel('每日結束時間').fill('02:00');
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await fillReplies(page, '甲：12/21 晚上10點到凌晨2點有空\n乙：12/21 晚上10點到凌晨2點可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();

  await expect(page.getByText('確認後目前沒有足夠長的全員共同空檔。')).toBeVisible();
  await expect(page.locator('.matching-window')).toHaveCount(0);

  await page.getByLabel('活動結束日期').fill('2026-12-22');
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.locator('.matching-window')).toHaveCount(1);
  await expect(page.getByText(/活動需 3 小時，可開始時間 22:00–23:00/)).toBeVisible();
});

test('verifies the three screenshot phrases and 120/300/301-minute results in the app', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-31');
  await fillReplies(page, [
    '甲：12月以下日期21,23,25,26,27,28,29,30 的中午11:00~18:00都行',
    '乙：22,23,24,25,27下午到晚上都可以',
    '丙：目前31不行 1.後都可以'
  ].join('\n'));
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByRole('heading', { name: '待確認內容 · 2 則' })).toBeVisible();
  await expect(page.getByText(/已識別日期：12\/22、12\/23、12\/24、12\/25、12\/27/)).toBeVisible();

  await page.getByLabel('確認開始時間').nth(0).fill('13:00');
  await page.getByLabel('確認結束時間').nth(0).fill('23:00');
  await page.getByRole('button', { name: '確認此時段' }).nth(0).click();
  await page.getByLabel('確認開始時間').fill('13:00');
  await page.getByLabel('確認結束時間').fill('24:00');
  await page.getByRole('button', { name: '確認此時段' }).click();

  await expect(page.getByRole('heading', { name: /待確認內容/ })).toHaveCount(0);
  await expect(page.locator('.matching-window')).toHaveCount(3);
  await expect(page.getByText(/活動需 2 小時，可開始時間 13:00–16:00/)).toHaveCount(3);

  await page.getByLabel('活動時長（小時）').fill('5');
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await expect(page.getByText(/活動需 5 小時，可開始時間 13:00–13:00/)).toHaveCount(3);
  await page.getByLabel('活動時長（分鐘）').fill('1');
  await page.getByRole('button', { name: '確認日期範圍與活動時長' }).click();
  await expect(page.getByText('確認後目前沒有足夠長的全員共同空檔。')).toBeVisible();
});

test('shows the concise date-duration-paste guide and creator links', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('有空嗎｜設定時長，找共同空檔');
  await expect(page.getByRole('heading', { level: 1, name: /找出大家都能完整參加的時段/ })).toBeVisible();
  const copy = await page.locator('body').innerText();
  expect(copy).not.toContain('大家都有空的時候，一眼就找到。');
  expect(copy).not.toContain('活動紀錄');
  expect(copy).toContain('先設定活動日期範圍與持續時長');
  expect(copy).toContain('設定活動日期與時長');
  expect(copy).toContain('確認模糊時段');
  await expect(page.getByLabel('活動開始日期')).toBeVisible();
  await expect(page.getByLabel('活動結束日期')).toBeVisible();
  await expect(page.getByLabel('活動時長（小時）')).toBeVisible();
  await expect(page.getByLabel('活動時長（分鐘）')).toBeVisible();
  await expect(page.getByRole('button', { name: '找出符合時長的共同時段' })).toBeDisabled();
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /貼上多人空檔文字/);
  await expect(page.getByText('茶茶茶Bass', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '茶茶茶Bass 的 Bilibili 主頁' })).toHaveAttribute('href', 'https://space.bilibili.com/324972877');
  await expect(page.getByRole('link', { name: '茶茶茶Bass 的 YouTube 主頁' })).toHaveAttribute('href', 'https://www.youtube.com/@TeaaaBass');
});

test('exports the selected exact start time as an activity of the configured duration', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-21');
  await fillReplies(page, '甲：12/21 13:00到18:00有空\n乙：12/21 13:00到18:00可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText(/可開始時間 13:00–16:00/)).toBeVisible();
  await page.getByText('更多：成員校對、匯入、匯出與備份').click();
  await page.getByText('選擇開始時間並加入行事曆').click();
  await page.getByLabel('選擇共同時段').selectOption({ index: 1 });
  const start = page.getByLabel('活動開始時間（Asia/Taipei）');
  await expect(start).toHaveAttribute('min', '2026-12-21T13:00');
  await expect(start).toHaveAttribute('max', '2026-12-21T16:00');
  await start.fill('2026-12-21T16:01');
  await expect(page.getByRole('button', { name: '下載所選時段行事曆' })).toBeDisabled();
  await start.fill('2026-12-21T15:07');
  await expect(page.getByRole('button', { name: '下載所選時段行事曆' })).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '下載所選時段行事曆' }).click();
  const path = await (await downloadPromise).path();
  const ics = await readFile(path!, 'utf8');
  expect(ics).toContain('DTSTART:20261221T070700Z');
  expect(ics).toContain('DTEND:20261221T090700Z');
});

test('pastes replies and lists only the exact all-person overlap', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '使用方式' })).toBeVisible();
  await expect(page.getByText(/選擇開始、結束日期，並確認活動需要持續多久/)).toBeVisible();
  await confirmActivity(page);
  await fillReplies(page, '小林：12/21 下午2點到5點有空\n阿明：12/21 下午3點到6點可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText('已辨識 2 位成員', { exact: true })).toBeVisible();
  await expect(page.getByText(/15:00–17:00/).first()).toBeVisible();
  await expect(page.getByText('全員共同空檔', { exact: true })).toBeVisible();

  await fillReplies(page, '小周：12/22 下午1點到3點有空');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText('已辨識 1 位成員', { exact: true })).toBeVisible();
  await expect(page.getByText(/活動需 2 小時，可開始時間 13:00–13:00/)).toBeVisible();
});

test('keeps the explicitly selected date range when replies mention other dates', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page);
  await fillReplies(page, '小林：2026/12/21 下午2點到5點有空\n阿明：2026/12/31 下午3點到6點可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByLabel('活動開始日期')).toHaveValue('2026-12-21');
  await expect(page.getByLabel('活動結束日期')).toHaveValue('2026-12-31');
  await expect(page.getByText('確認後目前沒有足夠長的全員共同空檔。')).toBeVisible();
});

test('uses the selected range to resolve weekday replies without inventing dates outside it', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-21', '2026-12-27');
  await fillReplies(page, '小林：週六下午2點到5點有空\n阿明：週六下午2點到5點有空');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText('12/26 (Sat)', { exact: true })).toBeVisible();
  await expect(page.getByText('已辨識 2 位成員', { exact: true })).toBeVisible();
});

test('shows the exact full-participant overlap after an explicit range and duration', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '找出大家都能完整參加的時段' })).toBeVisible();
  await confirmActivity(page, '2026-12-06', '2026-12-06');
  await fillReplies(page, '小林：2026/12/06 下午2點到5點有空\n阿明：2026/12/06 下午3點到6點可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByText(/2\/2 位已辨識成員全程有空/)).toBeVisible();
  await expect(page.getByText(/15:00–17:00/).first()).toBeVisible();
});

test('keeps ambiguous replies out of confirmed attendance on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await confirmActivity(page, '2026-12-06', '2026-12-06');
  await fillReplies(page, '小林：2026/12/06 7-9點可以');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await expect(page.getByRole('heading', { name: /待確認內容/ })).toBeVisible();
  await expect(page.getByText('尚有內容待確認，確認後才會更新共同時段。')).toBeVisible();
  const layout = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    mobile: window.matchMedia('(max-width: 560px)').matches,
    shell: { width: document.querySelector('.page-shell')?.getBoundingClientRect().width, padding: getComputedStyle(document.querySelector('.page-shell')!).paddingLeft },
    layoutColumns: getComputedStyle(document.querySelector('.constraint-grid')!).gridTemplateColumns,
    overflowing: [...document.querySelectorAll('body *')]
      .map((node) => ({ node, rect: node.getBoundingClientRect() }))
      .filter(({ rect }) => rect.right > document.documentElement.clientWidth + 1)
      .slice(0, 10)
      .map(({ node, rect }) => ({ tag: node.tagName, className: (node as HTMLElement).className, right: Math.round(rect.right), width: Math.round(rect.width) }))
  }));
  expect(layout.scrollWidth, JSON.stringify(layout.overflowing)).toBe(layout.width);
});

test('keeps manual editing and fully matched exports under More', async ({ page }) => {
  await page.goto('/');
  await confirmActivity(page, '2026-12-06', '2026-12-06');
  await fillReplies(page, '小林：12/6 下午2點到4點有空');
  await page.getByRole('button', { name: '找出符合時長的共同時段' }).click();
  await page.getByText('更多：成員校對、匯入、匯出與備份').click();
  await page.getByText('成員空檔與手動修正').click();
  await page.locator('.manual-add-participant').click();
  await page.getByLabel('姓名', { exact: true }).last().fill('小周');
  await page.getByLabel('成員', { exact: true }).selectOption({ label: '小周' });
  await page.getByLabel('開始', { exact: true }).fill('14:00');
  await page.getByLabel('結束', { exact: true }).fill('16:00');
  await page.getByRole('button', { name: '新增空檔' }).click();
  await expect(page.getByText(/14:00–16:00/).first()).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '下載完全符合時段 CSV' }).click();
  const csvDownload = await downloadPromise;
  expect(csvDownload.suggestedFilename()).toBe('有空嗎-完全符合時段.csv');
  const csv = await readFile((await csvDownload.path())!, 'utf8');
  expect(csv).toContain('2026-12-06T14:00');
  expect(csv).toContain('2026-12-06T16:00');
  expect(csv).toContain('all_required_participants_present');
});

test('reloads the installed application shell without a network connection', async ({ page }) => {
  const failedRequests: string[] = [];
  page.on('requestfailed', (request) => failedRequests.push(`${request.url()}: ${request.failure()?.errorText}`));
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.reload();
  await expect(page.getByRole('heading', { name: /找出大家都能完整參加的時段/ })).toBeVisible();
  const cachedUrls = await page.evaluate(async () => {
    const cacheNames = await caches.keys();
    const urls = await Promise.all(cacheNames.map(async (key) => (await (await caches.open(key)).keys()).map((request) => request.url)));
    const script = document.querySelector('script[type="module"]')?.getAttribute('src');
    const css = document.querySelector('link[rel="stylesheet"]')?.getAttribute('href');
    const match = async (path: string | null | undefined) => path ? (await caches.match(new URL(path, location.href).href))?.status ?? null : null;
    return { cacheNames, urls, scriptMatch: await match(script), cssMatch: await match(css), controller: navigator.serviceWorker.controller?.scriptURL };
  });
  expect(cachedUrls.cacheNames.filter((name) => name.startsWith('youkongma-shell-'))).toHaveLength(1);
  expect(cachedUrls.scriptMatch).toBe(200);
  expect(cachedUrls.cssMatch).toBe(200);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: /找出大家都能完整參加的時段/ })).toBeVisible();
  expect(failedRequests).toEqual([]);
  await page.context().setOffline(false);
});
