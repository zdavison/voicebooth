// WebKit on a computer. It has the engine of Safari, but not the sound system, the file picker or the share sheet of an iPhone.
// It has no fake microphone, so a tone made in the page is the microphone. Runs only if WEBKIT is set (see help.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { site, webkitPage, idle, recording, readWav, PHONE } from './help.js';
import { readZip } from '../app/zip.js';

test('WebKit: open, record, reload, listen, film, export', { timeout: 100000, skip: !process.env.WEBKIT }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page, errors } = await webkitPage(t, PHONE);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: async () => [], addEventListener() {}, getUserMedia: async () => {
      const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination();
      o.frequency.value = 440; g.gain.value = 0.3; o.connect(g).connect(d); o.start(); await c.resume();
      return d.stream;
    } } });
  });
  await page.goto(s.url);
  await page.tap('#tryDemo'); await page.waitForSelector('#booth', { state: 'visible' });
  await page.tap('#record'); await page.waitForSelector('body[data-mic=on][data-state=idle]');
  for (let i = 0; i < 3; i++) {
    await page.tap('#record'); await recording(page); await page.waitForTimeout(2500);
    assert.ok(await page.evaluate(() => document.getElementById('video').currentTime) > 1, 'the film runs');
    await page.tap('#record'); await idle(page);
    if (i < 2) await page.tap('#next');
  }
  await page.reload(); await page.waitForSelector('#booth', { state: 'visible' });
  assert.equal(await page.locator('#blocks .has').count(), 3);
  await page.tap('#takes button'); await page.waitForSelector('body[data-state=take]'); await page.waitForTimeout(900); await page.tap('#record'); await idle(page);
  await page.tap('#next'); await page.waitForTimeout(2500);
  { const v = await page.evaluate(() => { const f = document.getElementById('film'); return [f.currentTime, f.readyState, f.paused, f.playbackRate, f.seeking, document.getElementById('filmTime').textContent].join(); }); t.diagnostic('film ' + v); assert.ok(parseFloat(v) > 0.8, 'the film follows the takes: ' + v); }
  await page.tap('#filmExport'); await page.waitForSelector('#exportSave:enabled');
  const [d] = await Promise.all([page.waitForEvent('download'), page.tap('#exportSave')]);
  const zip = await readZip(new Blob([await readFile(await d.path())])), x = readWav(Buffer.from(await (await zip.get('chosen/block-01.wav')()).arrayBuffer()));
  assert.equal(x.rate, 48000);
  // A pure tone: count its waves, and look for jumps.
  let waves = 0, jump = 0;
  for (let i = 4801; i < x.x.length - 4800; i++) { if (x.x[i - 1] < 0 && x.x[i] >= 0) waves++; jump = Math.max(jump, Math.abs(x.x[i] - x.x[i - 1])); }
  const hz = waves / ((x.x.length - 9601) / 48000);
  t.diagnostic(`${(x.x.length / 48000).toFixed(2)} s, ${hz.toFixed(1)} Hz of 440, largest step ${jump.toFixed(4)} (a clean tone has ${(0.3 * 2 * Math.PI * 440 / 48000).toFixed(4)})`);
  assert.ok(Math.abs(hz - 440) < 2 && jump < 0.03);
  assert.deepEqual(errors, []);
});
