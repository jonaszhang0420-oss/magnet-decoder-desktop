'use strict';

const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const binary = process.argv[2];
if (!binary) throw new Error('请指定打包后的可执行文件路径');
const useClipboard = !process.argv.includes('--skip-system-clipboard');
const v1 = 'a'.repeat(40);
const v2 = '1220' + 'b'.repeat(64);
const sample = 'magnet:?xt=urn:btih:' + v1 + '&dn=' + encodeURIComponent('本地样本') + '&tr=https%3A%2F%2Ftracker.example%2Fannounce';

async function run() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'magnet-smoke-'));
  let application;
  const errors = [];
  const remoteRequests = [];
  async function launch() {
    application = await electron.launch({ executablePath: path.resolve(binary), args: ['--user-data-dir=' + profile], timeout: 45000 });
    const page = await application.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) remoteRequests.push(request.url()); });
    await page.locator('#magnet-input').waitFor();
    return page;
  }
  try {
    let page = await launch();
    const input = () => page.locator('#magnet-input');
    await input().fill(sample);
    await page.getByText('本地样本', { exact: true }).first().waitFor();
    await page.waitForFunction(() => document.querySelector('#history-count').textContent === '1');
    assert.equal(await page.locator('#tracker-count').innerText(), '1');
    await page.locator('#btn-decode').click();
    assert.equal(await page.locator('#history-count').innerText(), '1');
    await input().fill('magnet:?xt=urn:btmh:test');
    await page.locator('#status-line.is-error').waitFor();
    assert.ok(await page.locator('#result-root').isHidden());
    await input().fill('magnet:?xt=urn:btmh:' + v2);
    const row = page.locator('.field-row').filter({ has: page.getByText('v2 Multihash', { exact: true }) });
    await row.getByText(v2, { exact: true }).waitFor();
    if (useClipboard) {
      await row.getByRole('button', { name: '复制' }).click();
      await row.getByRole('button', { name: '已复制' }).waitFor();
      assert.equal(await application.evaluate(({ clipboard }) => clipboard.readText()), v2);
      await application.evaluate(({ clipboard }, text) => clipboard.writeText(text), sample);
      await page.locator('#btn-paste').click();
      await page.getByText('本地样本', { exact: true }).first().waitFor();
      assert.equal(await input().inputValue(), sample);
    }
    await page.locator('label.toggle').click();
    await application.close();
    application = null;
    page = await launch();
    await page.waitForFunction(() => document.querySelector('#history-count').textContent === '2');
    assert.equal(await page.locator('#auto-decode').isChecked(), false);
    await page.locator('.history-item').filter({ hasText: '本地样本' }).getByRole('button', { name: '载入' }).click();
    assert.equal(await input().inputValue(), sample);
    await page.locator('#btn-clear-history').click();
    await application.close();
    application = null;
    page = await launch();
    assert.equal(await page.locator('#history-count').innerText(), '0');
    assert.deepEqual(errors, []);
    assert.deepEqual(remoteRequests, []);
    console.log('PASS packaged desktop: decode, invalid hash, v2 multihash, deduplication, preferences, persistence, history reload/clear, zero external window requests. System clipboard: ' + (useClipboard ? 'passed' : 'skipped'));
  } finally {
    if (application) await application.close();
    const target = await fs.realpath(profile);
    if (path.dirname(target) === await fs.realpath(os.tmpdir()) && path.basename(target).startsWith('magnet-smoke-')) {
      await fs.rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
