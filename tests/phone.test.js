// Every step by touch on a small screen. Chromium with a fake microphone, not a real phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { idle, recording, knownSound, readWav, follow, temp, unfit, start, demo, tapTake, ROOT } from './help.js';
import { readZip } from '../app/zip.js';

for (const [width, height] of [[360, 560], [430, 780], [780, 340]]) test(`every step by touch at ${width} x ${height}`, { timeout: 90000 }, async t => {
  const dir = await temp(), known = await knownSound(join(dir, 'k.wav'), 30, 0.2);
  const { page, errors } = await start(t, { args: ['--use-file-for-fake-audio-capture=' + join(dir, 'k.wav')], options: { viewport: { width, height } },
    init: () => { navigator.canShare = () => true; navigator.share = async d => { if (!navigator.userActivation.isActive) throw new DOMException('no tap', 'NotAllowedError'); window.shared = d.files[0]; }; } });
  const fit = async where => assert.deepEqual(await unfit(page), [], where);
  assert.equal(await page.getAttribute('#projectInput', 'accept'), null);
  await fit('start');
  await demo(page); await fit('opened');
  const look = async () => { const all = ['text', 'both', 'film'], now = await page.getAttribute('#booth', 'data-look'); await page.tap(`#looks [data-look=${all[(all.indexOf(now) + 1) % 3]}]`); return page.getAttribute('#booth', 'data-look'); };
  assert.equal(await page.getAttribute('#booth', 'data-look'), 'text');
  assert.equal(await look(), 'both'); await fit('opened, both'); assert.equal(await look(), 'film'); await fit('opened, film'); await look();
  for (let i = 0; i < 3; i++) {
    await page.tap('#record'); await recording(page);
    await page.waitForTimeout(1500);
    await fit('recording');
    // Every view during the take: words large and in sight, nothing over the words, the film as large as it can be.
    for (const view of ['text', 'both', 'film']) {
    assert.equal(await page.getAttribute('#booth', 'data-look'), view);
    await page.waitForTimeout(350); await fit('recording, ' + view);
    assert.equal(await page.getAttribute('body', 'data-state'), 'rec');
    const seen = await page.evaluate(() => { const w = document.querySelector('#text .word, #text .now').getBoundingClientRect(), b = document.getElementById('roll').getBoundingClientRect(); return { inside: w.top >= b.top - 2 && w.bottom <= b.bottom + 2, size: parseFloat(getComputedStyle(document.getElementById('text')).fontSize), film: document.getElementById('video').getBoundingClientRect().toJSON(), text: b.toJSON(),
      over: !!document.getElementById('tracks').dataset.over, foot: document.getElementById('keys').getBoundingClientRect().toJSON(), head: document.getElementById('looks').getBoundingClientRect().toJSON() }; });
    const apart = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
    if (view !== 'film') assert.ok(seen.inside && seen.size >= 26 && apart(seen.text, seen.foot) && apart(seen.text, seen.head) && (seen.over || apart(seen.text, seen.film)), view + JSON.stringify(seen));
    if (view === 'text') assert.ok(seen.size >= 26 && seen.film.width >= 56 && apart(seen.film, seen.head));
    else assert.ok(seen.film.height >= height - 1 || seen.film.width >= width - 1, 'the film fills the screen: ' + JSON.stringify(seen.film));
    await look();
    }
    await page.tap('#record'); await idle(page); await fit('review');
    if (i === 0) {
      await page.tap('#listen'); await page.waitForSelector('body[data-state=take]');
      assert.equal(await page.evaluate(() => window.track.readyState), 'ended');      // let go, so that an iPhone plays aloud
      await fit('listening'); await page.waitForTimeout(700); await page.tap('#record'); await idle(page);
      await tapTake(page, 1500);                           // the microphone comes back by itself
    }
    if (i < 2) await page.tap('#next');
  }
  for (const [button, box] of [['notes', 'notesBox'], ['parts', 'partsBox'], ['more', 'menu']]) { await page.tap('#' + button); await fit(box); await page.tap(`#${box} [data-close]`); }
  await page.tap('#more'); await page.tap('#takesList'); await fit('take list'); await page.tap('#takesBox [data-close]');
  await page.tap('#toTakes'); await page.waitForTimeout(250); await fit('all takes'); await page.tap('#toRecord');
  await page.tap('#more'); await page.tap('#edit'); await fit('edit'); await page.tap('#editor [data-close]');
  await page.tap('#next'); await page.waitForSelector('body[data-state=film]'); await page.waitForTimeout(900); await fit('film');
  await page.tap('#next'); await page.waitForSelector('#exportShare:enabled'); await fit('export');
  await page.tap('#exportShare');
  await page.waitForFunction(() => window.shared);
  const bytes = Buffer.from(await page.evaluate(async () => { const b = new Uint8Array(await window.shared.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 30000) s += String.fromCharCode(...b.subarray(i, i + 30000)); return btoa(s); }), 'base64');
  await writeFile(join(dir, 'z.zip'), bytes);
  execFileSync('python3', [ROOT + 'tools/import_takes.py', join(dir, 'z.zip'), join(dir, 'out')]);
  for (const [name, get] of await readZip(new Blob([bytes]))) if (name.endsWith('.wav') && !name.startsWith('processed')) {
    const f = follow(readWav(Buffer.from(await (await get()).arrayBuffer())).x, known);
    assert.ok(f.worst > 0.98 && f.drift <= 1, name + JSON.stringify(f));
  }
  assert.deepEqual(errors, []);
});
