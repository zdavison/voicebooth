// Every step by touch on a small screen. Chromium with a fake microphone, not a real phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { idle, recording, knownSound, readWav, follow, temp, unfit, start, demo, micOn, tapTake, ROOT } from './help.js';
import { readZip } from '../app/zip.js';

for (const [width, height] of [[360, 560], [430, 780], [780, 340]]) test(`every step by touch at ${width} x ${height}`, { timeout: 90000 }, async t => {
  const dir = await temp(), known = await knownSound(join(dir, 'k.wav'), 30, 0.2);
  const { page, errors } = await start(t, { args: ['--use-file-for-fake-audio-capture=' + join(dir, 'k.wav')], options: { viewport: { width, height } },
    init: () => { navigator.canShare = () => true; navigator.share = async d => { if (!navigator.userActivation.isActive) throw new DOMException('no tap', 'NotAllowedError'); window.shared = d.files[0]; }; } });
  const fit = async where => assert.deepEqual(await unfit(page), [], where);
  assert.equal(await page.getAttribute('#projectInput', 'accept'), null);
  await fit('start');
  await demo(page); await fit('opened');
  await micOn(page); await fit('microphone on');
  for (let i = 0; i < 3; i++) {
    await page.tap('#record'); await recording(page);
    await page.waitForTimeout(1500);
    await fit('recording');
    const seen = await page.evaluate(() => { const w = document.querySelector('#text .word, #text .now').getBoundingClientRect(), b = document.getElementById('text').getBoundingClientRect(); return { inside: w.top >= b.top - 2 && w.bottom <= b.bottom + 2, size: parseFloat(getComputedStyle(document.getElementById('text')).fontSize), film: document.getElementById('video').getBoundingClientRect().width }; });
    assert.ok(seen.inside && seen.size >= 30 && seen.film >= 60, JSON.stringify(seen));
    await page.waitForTimeout(1000);
    await page.tap('#record'); await idle(page); await fit('review');
    if (i === 0) {
      await page.tap('#takes button'); await page.waitForSelector('body[data-state=take]');
      assert.equal(await page.evaluate(() => window.track.readyState), 'ended');      // let go, so that an iPhone plays aloud
      await fit('listening'); await page.waitForTimeout(700); await page.tap('#record'); await idle(page);
      await tapTake(page, 1500);                           // the microphone comes back by itself
    }
    if (i < 2) await page.tap('#next');
  }
  await page.tap('#more'); await fit('more'); await page.tap('#moreBox [data-close]');
  await page.tap('#edit'); await fit('edit'); await page.tap('#editCancel');
  await page.tap('#next'); await page.waitForTimeout(600); await fit('film');
  await page.tap('#filmExport'); await page.waitForSelector('#exportShare:enabled'); await fit('export');
  await page.tap('#exportShare');
  await page.waitForFunction(() => window.shared);
  const bytes = Buffer.from(await page.evaluate(async () => { const b = new Uint8Array(await window.shared.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 30000) s += String.fromCharCode(...b.subarray(i, i + 30000)); return btoa(s); }), 'base64');
  await writeFile(join(dir, 'z.zip'), bytes);
  execFileSync('python3', [ROOT + 'tools/import_takes.py', join(dir, 'z.zip'), join(dir, 'out')]);
  for (const [name, get] of await readZip(new Blob([bytes]))) if (name.endsWith('.wav')) {
    const f = follow(readWav(Buffer.from(await (await get()).arrayBuffer())).x, known);
    assert.ok(f.worst > 0.98 && f.drift <= 1, name + JSON.stringify(f));
  }
  assert.deepEqual(errors, []);
});
