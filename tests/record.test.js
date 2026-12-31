// The whole job with a fake microphone that plays a known sound file: record, retake, edit, reload, preview, export, import.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { site, browser, idle, recording, take, knownSound, readWav, follow, temp, ROOT } from './help.js';
import { readZip } from '../app/zip.js';

test('record, retake, edit, reload, preview, export, import', { timeout: 120000 }, async t => {
  const dir = await temp(), known = await knownSound(join(dir, 'known.wav'), 40), s = await site();
  t.after(() => s.close());
  const { page, errors, outside, watch } = await browser(t, ['--use-file-for-fake-audio-capture=' + join(dir, 'known.wav')]);
  watch(s.url);
  await page.goto(s.url);
  await page.click('#tryDemo');
  await page.waitForSelector('#booth', { state: 'visible' });
  assert.equal(await page.getAttribute('#record', 'aria-label'), 'Record');

  // Block 1: two takes, the first one chosen by hand, a third thrown away.
  await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(1200);
  await page.evaluate(() => { const end = performance.now() + 1100; while (performance.now() < end); });   // the page hangs for a second: no sound may be lost
  for (let i = 0; i < 4; i++) { await page.keyboard.press('v'); await page.waitForTimeout(300); }                             // other views, and no sound may be lost
  await page.keyboard.press('Space'); await idle(page);
  await take(page, 7000);
  await page.click('#takesOpen'); await page.click('li[data-take="1"] .use'); await page.click('#takesBox [data-close]');
  await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(600); await page.keyboard.press('Escape'); await idle(page);
  assert.equal(await page.locator('#takes li').count(), 2);

  // Delete and undo.
  await page.click('#takesOpen'); await page.click('li[data-take="2"] .delete');
  await page.waitForFunction(() => document.querySelectorAll('#takes li').length === 1);
  await page.click('#takesNote >> text=Undo');
  await page.waitForFunction(() => document.querySelectorAll('#takes li').length === 2);

  await page.click('#takesBox [data-close]');

  // Block 2 with changed words. A space typed in the editor must not record.
  await page.keyboard.press('ArrowRight');
  await page.click('#more'); await page.click('#edit');
  await page.fill('#editText', 'Halfway over it meets a yellow sponge, which is large and not in');
  await page.keyboard.press('End'); await page.keyboard.type(' any hurry.');
  await page.click('#editSave');
  assert.match(await page.textContent('#text'), /yellow\s+sponge/);
  await take(page, 4200);

  // Reload: project, takes, choice and words are still there.
  await page.reload();                                      // the project opens again by itself
  await page.waitForSelector('#booth', { state: 'visible' });
  assert.match(await page.textContent('#where'), /3 \/ 3/);
  await page.keyboard.press('ArrowLeft');
  assert.match(await page.textContent('#text'), /yellow\s+sponge/);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('#takes li').count(), 2);
  assert.equal(await page.getAttribute('li[data-take="1"] .use', 'aria-pressed'), 'true');

  // Take playback with the picture, preview with a missing block, then record all in one go.
  await page.click('#takesOpen'); await page.click('li[data-take="1"] .play');
  await page.waitForSelector('body[data-state=take]');
  await page.waitForTimeout(1500);
  assert.ok(await page.evaluate(() => document.getElementById('video').currentTime) > 0.9);
  await page.keyboard.press('Escape'); await idle(page);
  await page.click('#more'); await page.click('#filmOpen'); await page.waitForSelector('body[data-state=film]');
  await page.keyboard.press('Space'); await page.waitForSelector('#record[data-does=play]'); await page.keyboard.press('Space'); await page.waitForSelector('#record[data-does=pause]');
  await page.click('#parts'); await page.click('#partsList li:nth-child(3) button');
  await page.waitForFunction(() => /Part 3 has no take/.test(document.getElementById('message').textContent));
  await page.click('#listen'); await idle(page);
  await page.click('#more'); await page.click('#recordAll');
  for (let i = 0; i < 3; i++) { await recording(page); await page.waitForTimeout(2600); await page.keyboard.press('Space'); await page.waitForSelector('body:not([data-state=rec])'); }
  await idle(page);
  assert.equal(await page.textContent('#next'), 'Finish');

  // Export and check the sound against the file the fake microphone played.
  await page.click('#more'); await page.click('#exportOpen');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportSave')]);
  const zipPath = join(dir, 'takes.zip');
  await dl.saveAs(zipPath);
  assert.match(dl.suggestedFilename(), /^demo-voice-\d{4}-\d\d-\d\d\.zip$/);
  const zip = await readZip(new Blob([await readFile(zipPath)])), info = JSON.parse(await (await zip.get('voicebooth.json')()).text());
  assert.equal([...zip.keys()].filter(k => k.startsWith('chosen/')).length, 3);
  assert.equal([...zip.keys()].filter(k => k.startsWith('other-takes/')).length, 3);
  assert.equal(info.blocks[0].take.number, 1);
  assert.equal(info.blocks[1].changed, true);
  assert.match(info.text, /yellow sponge, which is large and not in any hurry\./);
  const report = [];
  for (const [name, get] of zip) {
    if (!name.endsWith('.wav')) continue;
    const w = readWav(Buffer.from(await (await get()).arrayBuffer()));
    assert.deepEqual([w.rate, w.channels, w.bits], [48000, 1, 24]);
    // The same alignment from start to end means no gap and no lost or doubled samples.
    const { score, worst, drift } = follow(w.x, known);
    report.push(`${name}: ${(w.x.length / 48000).toFixed(3)} s, match ${score.toFixed(4)}, worst 20 ms ${worst.toFixed(4)}, alignment moves ${drift} samples`);
  }
  t.diagnostic(report.join('\n'));
  for (const r of report) assert.ok(+r.match(/worst 20 ms ([\d.-]+)/)[1] > 0.98 && +r.match(/moves (\d+)/)[1] <= 1, r);
  assert.ok(Math.abs(info.blocks[0].take.length - 4) < 0.4, 'length ' + info.blocks[0].take.length);

  // Import: joined file, text, phrase times.
  const out = join(dir, 'out');
  t.diagnostic(execFileSync('python3', [ROOT + 'tools/import_takes.py', zipPath, out], { encoding: 'utf8' }));
  const voice = readWav(await readFile(join(out, 'voice.wav'))), times = JSON.parse(await readFile(join(out, 'timings.json')));
  assert.equal((await readFile(join(out, 'script.txt'), 'utf8')).trim(), info.text);
  assert.ok(Math.abs(voice.x.length / 48000 - times.end) < 0.01);
  info.blocks.forEach((b, i) => { const [a, z] = times.thoughts[i]; assert.ok(Math.abs(z - a - b.take.spoken) < 0.02); if (i) assert.ok(Math.abs(a - times.thoughts[i - 1][1] - b.gap_before) < 0.02); });
  assert.equal(times.captions.map(c => c[1]).join(' '), times.words.map(w => w[2]).join(' '));
  // The joined file holds the take itself, sample for sample, at the time it says (after the short fade at the cut).
  const first = readWav(Buffer.from(await (await zip.get('chosen/block-01.wav')()).arrayBuffer())).x, at = Math.round(info.blocks[0].gap_before * 48000), from = Math.round(info.blocks[0].take.speech[0] * 48000);
  for (let i = 480; i < 48000 * 2; i++) if (voice.x[at + i] !== first[from + i]) assert.fail('sample ' + i);

  // Erase.
  await page.click('#export [data-close]');
  await page.click('#more'); await page.click('#erase'); await page.click('#confirmYes');
  await page.waitForFunction(() => !document.querySelector('#strip .has'));
  await page.click('#leave');
  await page.waitForFunction(() => /0 takes/.test(document.getElementById('recent').textContent));
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
});

test('microphone refused, and settings that must be off', { timeout: 40000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page } = await browser(t);
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async c => { if (window.refuse) throw new DOMException('Permission denied', 'NotAllowedError'); const m = await real(c); window.track = m.getAudioTracks()[0]; return m; };
  });
  await page.goto(s.url);
  await page.click('#tryDemo'); await page.waitForSelector('#booth', { state: 'visible' });
  await page.evaluate(() => { window.refuse = true; });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => /blocked/.test(document.getElementById('message').textContent));
  await page.evaluate(() => { window.refuse = false; });
  await page.keyboard.press('Space');
  await recording(page);
  const set = await page.evaluate(() => window.track.getSettings());
  assert.deepEqual([set.echoCancellation, set.noiseSuppression, set.autoGainControl], [false, false, false]);
  // Unplugged while recording: the take is kept.
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.track.stop(); window.track.dispatchEvent(new Event('ended')); });
  await page.waitForFunction(() => /disconnected/.test(document.getElementById('message').textContent));
  assert.equal(await page.locator('#takes li').count(), 1);
  // A wrong file says so.
  assert.match(await page.textContent('#takes'), /Cut off/);
  assert.equal(await page.locator('#takes [aria-pressed=true]').count(), 0);
  await page.click('#leave');
  await page.waitForSelector('#start', { state: 'visible' });
  await page.setInputFiles('#projectInput', { name: 'x.voicebooth', mimeType: 'application/zip', buffer: Buffer.from('not a project') });
  await page.waitForSelector('#startError:not([hidden])');
});
