// Optional browser check. With Playwright and Chrome available, run
// node scripts/test-desk-layout.mjs [local-port] against a running home build.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = new URL('http://127.0.0.1:' + Number(process.argv[2] ?? 3170)).origin;

// Seed only the fresh guest profile. Never send tasks to a family account.
async function seed(stage) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('PaceDB');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction(['tasks', 'settings', 'habit_templates'], 'readwrite');
  const date = new Date().toLocaleDateString('sv-SE');
  const now = new Date().toISOString();
  tx.objectStore('settings').put({
    key: 'study-preferences-v1', value: { stage, sound: false, awake: false },
  });
  for (let i = 0; i < 8; i++) {
    tx.objectStore('tasks').add({
      title: '练习 ' + i, description: '练习说明', tags: ['数学'], status: 'PENDING',
      date, act_time: 0, est_time: 25, created_at: now, updated_at: now,
    });
  }
  tx.objectStore('habit_templates').put({
    id: 'desk-test', title: '每周练习', tags: [], created_at: now, status: 'active',
    frequency_type: 'Flexible', frequency_rule: [], estimated_duration: 25, generated_count: 0,
    schedule: { cycle: 'week', start: date, target: 1, dailyLimit: 1 },
  });
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

async function check(browser, stage, width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
  });
  await page.route('**/*', route => {
    const req = route.request();
    return req.method() === 'GET' && new URL(req.url()).origin === origin ? route.continue() : route.abort();
  });
  await page.clock.install({ time: new Date('2026-01-01T18:00:00') });
  await page.goto(origin + '/desk');
  await page.locator('.desk-empty').waitFor();
  await page.evaluate(seed, stage);
  await page.reload();
  const plan = page.getByRole('button', { name: /本周计划/ });
  await plan.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const layout = () => page.evaluate(() =>
    ['.desk-focus', '.desk-plan', '.dial', '.desk-actions', '.desk-tools', '.desk-item'].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { selector, x, y, width, height };
    }),
  );
  const initial = await layout();
  for (const running of [true, false, true, false]) {
    await page.locator('.desk-actions .go').tap();
    await page.locator(running ? '.round-rule' : '.timer-kinds').waitFor();
    assert.equal(await plan.isDisabled(), running);
    assert.equal(await page.getByRole('button', { name: '改天继续' }).isDisabled(), running);
    assert.deepEqual(await layout(), initial);
  }
  await page.close();
  console.log(stage, width, height, 'stable');
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  await check(browser, 'primary', 1194, 834);
  await check(browser, 'junior', 1194, 834);
  await check(browser, 'primary', 820, 1180);
} finally {
  await browser.close();
}
