// The whole job in Firefox: open fast, record, listen, reload, all views, save, import. Runs only if FIREFOX is set:
// 'default' is the one of Playwright (npx playwright-core install firefox). It needs the H.264 decoder of the
// system and a sound output (a silent one will do): without an output Firefox does not run its sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { site, idle, recording, readWav, temp, ROOT } from './help.js';
import { readZip } from '../app/zip.js';

test('Firefox: open, record, listen, reload, views, save, import', { timeout: 90000, skip: !process.env.FIREFOX }, async t => {
  const { firefox } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core'), s = await site(), dir = await temp();
  const b = await firefox.launch({ ...(process.env.FIREFOX === 'default' ? {} : { executablePath: process.env.FIREFOX }), firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true } });
  t.after(() => { b.close(); s.close(); });
  const page = await b.newPage({ viewport: { width: 700, height: 900 }, acceptDownloads: true }), errors = [];
  page.on('pageerror', e => errors.push(e.stack || e.message));
  await page.addInitScript(() => { if (navigator.storage) navigator.storage.persist = () => { window.persistAsked = (window.persistAsked || 0) + 1; return new Promise(() => {}); }; });   // the question is never answered
  await page.goto(s.url);
  const t0 = Date.now();
  await page.click('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' });
  const took = Date.now() - t0;
  t.diagnostic(`demo open after ${took} ms`);
  if (!process.env.SITE) assert.ok(took < 1000, took + ' ms');
  assert.equal(await page.evaluate(() => window.persistAsked), undefined);           // nobody is asked before there is a take
  await page.waitForFunction(() => document.getElementById('video').readyState >= 2);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(900);
    for (let k = 0; k < 3; k++) { await page.keyboard.press('v'); await page.waitForTimeout(300); }
    assert.ok(await page.evaluate(() => document.getElementById('video').currentTime - (window.last || 0)) > 0.8, 'the film runs');
    await page.evaluate(() => { window.last = document.getElementById('video').currentTime; });
    await page.keyboard.press('Space'); await idle(page);
    if (i < 2) await page.click('#next');
  }
  await page.waitForFunction(() => window.persistAsked === 1);
  await page.click('#listen'); await page.waitForSelector('body[data-state=take]'); await page.waitForTimeout(700); await page.keyboard.press('Escape'); await idle(page);
  await page.reload(); await page.waitForSelector('#booth', { state: 'visible' });
  assert.equal(await page.locator('#strip .has').count(), 3);
  await page.click('#next'); await page.waitForSelector('body[data-state=film]');
  await page.waitForFunction(() => { const v = document.getElementById('video'); return document.body.dataset.state === 'film' && !v.paused && v.currentTime > 0.8; }, null, { timeout: 5000 });   // the film follows the takes
  await page.click('#next'); await page.waitForSelector('#exportSave:enabled');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exportSave')]);
  await d.saveAs(join(dir, 'z.zip'));
  execFileSync('python3', [ROOT + 'tools/import_takes.py', join(dir, 'z.zip'), join(dir, 'out')]);
  const x = readWav(Buffer.from(await (await (await readZip(new Blob([await readFile(join(dir, 'z.zip'))]))).get('chosen/block-01.wav')()).arrayBuffer()));
  assert.equal(x.rate, 48000);
  // The fake microphone of Firefox is a tone: loud from start to end, with no holes.
  let quiet = 0, longest = 0; for (let i = 24000; i < x.x.length - 4800; i++) { quiet = Math.abs(x.x[i]) < 1e-4 ? quiet + 1 : 0; longest = Math.max(longest, quiet); }
  t.diagnostic(`${(x.x.length / 48000).toFixed(2)} s, longest hole ${(longest / 48).toFixed(1)} ms`);
  assert.ok(longest < 240, longest + ' silent samples');
  assert.deepEqual(errors, []);
});
