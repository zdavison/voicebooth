// The voice effects: same length and timing, no clipping, no clicks, off is raw, equally loud on and off, export and import.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { site, engines, idle, recording, menu, readWav, temp, ROOT, PHONE, unfit } from './help.js';
import { energies, loudness, finish, clean, DEFAULTS } from '../app/fx.js';
import { readZip, writeZip } from '../app/zip.js';

test('loudness, peaks and settings', () => {
  const tone = (a, n = 96000) => Float32Array.from({ length: n }, (_, i) => a * Math.sin(i / 48000 * 2 * Math.PI * 997)), loud = x => loudness(energies(x));
  assert.ok(Math.abs(loud(tone(1)) + 3.01) < 0.05, 'a full tone has -3.01 LUFS');
  const talk = new Float32Array(480000); talk.set(tone(0.1), 0); talk.set(tone(0.1), 300000); assert.ok(Math.abs(loud(talk) - loud(tone(0.1))) < 0.6, 'pauses do not count'); assert.equal(loud(new Float32Array(48000)), -Infinity);
  const x = tone(0.2); x[5000] = 1.5; x[5001] = -1.2; const y = finish(x, 3); let top = 0, step = 0; y.forEach((v, i) => { top = Math.max(top, Math.abs(v)); if (i > 5002 || i < 4999) step = Math.max(step, Math.abs(v - (y[i - 1] ?? 0))); });
  assert.ok(top <= 10 ** (-1.5 / 20) + 1e-6, 'peak ' + top); assert.ok(step < 0.04, 'step ' + step); assert.ok(Math.abs(y[50000] - x[50000] * 10 ** (3 / 20)) < 1e-6, 'nothing else changes');
  assert.deepEqual(clean(undefined), { ...DEFAULTS }); assert.deepEqual(clean({ on: false, deess: 170, comp: 'x', tone: -3 }), { on: false, deess: 100, comp: 50, tone: 0 });
});

const voices = await Promise.all(['so', 'his', 'for', 'that'].map(async n => [...readWav(await readFile(new URL(`voices/${n}.wav`, import.meta.url))).x]));
for (const [name, open] of Object.entries(engines())) {
  test(name + ': the sound', { skip: !open, timeout: 80000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await open(t); await page.goto(s.url);
    const r = await page.evaluate(async voices => {
      const v = document.querySelector('script[type=module]').src.match(/v=(\d+)/)[1], base = new URL('app/', location.href), F = await import(new URL(`fx.js?v=${v}`, base)), C = await import(new URL(`comp.js?v=${v}`, base));
      const x = new Float32Array(48000 * 8); let at = 9600;
      for (const w of voices) { for (let i = 0; i < w.length * 3 && at < x.length; i++) { const p = i / 3, k = p | 0; x[at++] = 0.6 * (w[k] + ((w[k + 1] ?? 0) - w[k]) * (p - k)); } at += 14400; }
      const peak = y => y.reduce((n, a) => Math.max(n, Math.abs(a)), 0), loud = y => F.loudness(F.energies(y)), out = { lag: [], peak: [], length: [] };
      const lag = y => { let best = -Infinity, l = 0; for (let d = -400; d <= 400; d++) { let c = 0; for (let i = 24000; i < 120000; i += 5) c += x[i] * y[i + d]; if (c > best) { best = c; l = d; } } return l; };
      const part = (key, x) => ({ key, get: async () => x });
      for (const set of [{}, { deess: 0, comp: 0, tone: 0 }, { comp: 100, tone: 0, deess: 0 }, { deess: 100, comp: 100, tone: 100 }, { deess: 100, comp: 0, tone: 0 }]) {
        const rack = new F.Rack(), s = F.clean(set), plan = await rack.plan([part('a', x)], s), y = await rack.final(part('a', x), plan);
        out.lag.push(lag(y)); out.peak.push(peak(y)); out.length.push(y.length === x.length); if (!y.every(Number.isFinite)) out.bad = true;
      }
      // Off is the raw voice with one gain, and as loud as on. A quiet and a loud microphone give the same result.
      const results = [];
      out.match = [];
      for (const g of [0.015, 0.2, 1.6]) {
        const z = x.map(a => a * g), rack = new F.Rack(), p = part('z', z), on = await rack.plan([p], F.clean({})), off = await rack.plan([p], F.clean({ on: false })), a = await rack.play(p, on), b = await rack.play(p, off), k = F.gain(off.play);
        out.match.push(loud(a) - loud(b)); let worst = 0; b.forEach((q, i) => { worst = Math.max(worst, Math.abs(q - z[i] * k)); }); out.raw = Math.max(out.raw || 0, worst); results.push(await rack.final(p, on));
      }
      out.same = Math.max(...results.slice(1).map(y => Math.max(...[0, 1, 2, 3, 4, 5, 6].map(k => Math.abs(loud(y.slice(k * 48000, k * 48000 + 48000)) - loud(results[0].slice(k * 48000, k * 48000 + 48000)))))));
      out.loud = loud(results[1]);
      // Two parts share their gains.
      { const rack = new F.Rack(), a = part('a', x), b = part('b', x.map(v => v * 0.5)), plan = await rack.plan([a, b], F.clean({})); out.apart = loud(await rack.final(a, plan)) - loud(await rack.final(b, plan)); }
      // A cut between a loud and a quiet take: the effects make it no sharper than it was.
      const tone = g => Float32Array.from({ length: 144000 }, (_, i) => g * Math.sin(2 * Math.PI * 200 * i / 48000)), words = [[0, 1, 'a'], [1.2, 3, 'b']], take = g => ({ samples: tone(g), speech: [0, 3], points: C.ties(words, words), film: words, words });
      const cut = C.render({ cuts: [1.1], takes: ['p', 'q'] }, new Map([['p', take(0.3)], ['q', take(0.1)]])).samples, rack = new F.Rack(), plan = await rack.plan([part('c', cut)], F.clean({})), y = await rack.final(part('c', cut), plan);
      const bend = y => { let n = 0; for (let i = 4802; i < y.length - 4800; i++) n = Math.max(n, Math.abs(y[i] - 2 * y[i - 1] + y[i - 2])); return n / peak(y); }; out.bend = bend(y) / bend(cut);
      const silent = part('s', new Float32Array(48000)), none = await new F.Rack().plan([silent], F.clean({})); out.silent = peak(await new F.Rack().play(silent, none));
      { const long = part('l', Float32Array.from({ length: 45 * 48000 }, (_, i) => x[i % x.length])), rack = new F.Rack(), t = performance.now(), plan = await rack.plan([long], F.clean({})); await rack.play(long, plan); out.ms = Math.round(performance.now() - t); }
      return out;
    }, voices);
    t.diagnostic(JSON.stringify(r));
    assert.deepEqual(r.length, [true, true, true, true, true]); assert.ok(!r.bad); r.lag.forEach(l => assert.ok(Math.abs(l) <= 10, 'moved by ' + l)); assert.ok(Math.abs(r.lag[2] - r.lag[1]) <= 1, 'the delay of the compressor (288 samples) is taken out');      // the rumble filter turns the phase by about 0.1 ms
    r.peak.forEach(p => assert.ok(p <= 10 ** (-1.5 / 20) + 1e-6, 'peak ' + p));
    r.match.forEach(d => assert.ok(Math.abs(d) < 0.4, 'on and off differ by ' + d)); assert.ok(r.raw < 1e-6, 'off is raw'); assert.ok(r.same < 0.4, 'the level of the microphone matters: ' + r.same);
    assert.ok(Math.abs(r.loud + 17) < 0.4, 'loudness ' + r.loud); assert.ok(r.apart > 1 && r.apart < 6, 'parts ' + r.apart); assert.ok(r.bend < 1.8, 'a click ' + r.bend); assert.equal(r.silent, 0);
    assert.deepEqual(errors, []);
  });

  test(name + ': panel, switching while it plays, export and import', { skip: !open, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await open(t, { viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(8000);
    await page.goto(s.url); await page.click('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400);
    const take = async ms => { await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(ms); await page.keyboard.press('Space'); await idle(page); }, on = () => page.getAttribute('#fxOn', 'aria-pressed'), state = () => page.getAttribute('body', 'data-state');
    await take(3600); await take(3300); await page.waitForTimeout(600);
    await page.click('#fxOpen'); assert.equal(await on(), 'true'); assert.equal(await page.inputValue('#fxDeess'), '50'); assert.equal(await page.isDisabled('#fxReset'), true);
    // The result, one take alone and the whole film: switching goes on playing at the same place.
    const time = () => page.evaluate(() => parseFloat(document.getElementById('clock').textContent));
    for (const start of [() => page.click('#listen'), () => page.locator('#lanes .hear').nth(1).click(), () => page.click('#filmTop')]) {
      await start(); await page.waitForFunction(() => /take|film/.test(document.body.dataset.state)); await page.waitForFunction(() => { const t = parseFloat(document.getElementById('clock').textContent); return t > 0.3 && t < 1.2; });
      const was = await state(), a = await time(); await page.click('#fxOff'); await page.waitForTimeout(250); await page.click('#fxOn'); await page.waitForTimeout(250); await page.keyboard.press('f'); assert.equal(await on(), 'false'); await page.keyboard.press('f');
      await page.waitForTimeout(200); assert.equal(await state(), was); const b = await time(); assert.ok(b > a && b < a + 2.5, `${a} to ${b}`);
      await page.keyboard.press('Escape'); if (await state() !== 'idle') await page.keyboard.press('Escape'); await idle(page); if (!await page.isVisible('#fx')) await page.click('#fxOpen');
    }
    // Settings stay with the project.
    await page.fill('#fxTone', '80'); assert.equal(await page.isDisabled('#fxReset'), false); await page.waitForTimeout(500); await page.click('#fxClose'); assert.equal(await page.isVisible('#fx'), false);
    await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(500); assert.equal(await page.inputValue('#fxTone'), '80'); await page.click('#fxOpen'); await page.click('#fxReset'); assert.equal(await page.inputValue('#fxTone'), '50'); await page.click('#fxClose'); await page.waitForTimeout(300);

    const dir = await temp(), send = async file => { await page.click('#exportTop'); await page.waitForSelector('#exportSave:enabled'); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exportSave')]); await d.saveAs(join(dir, file)); await page.click('#export [data-close]'); return readZip(new Blob([await readFile(join(dir, file))])); };
    const bytes = async (z, f) => Buffer.from(await (await z.get(f)()).arrayBuffer()), json = async z => JSON.parse((await bytes(z, 'voicebooth.json')).toString()), take_in = (file, out, ...more) => { const r = spawnSync('python3', [ROOT + 'tools/import_takes.py', join(dir, file), join(dir, out), '--allow-missing', ...more], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
    const z = await send('on.zip'), info = await json(z), one = info.blocks[0].take, raw = await bytes(z, one.file), wet = await bytes(z, one.processed);
    assert.equal(one.processed, 'processed/block-01.wav'); assert.equal(raw.length, wet.length); assert.notEqual(Buffer.compare(raw, wet), 0); assert.equal(info.effects.on, true); assert.equal(info.effects.deess, 50); assert.equal(info.effects.de_esser, 'Airwindows DeEss');
    const stored = await page.evaluate(n => new Promise(ok => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => { const tx = q.result.transaction(['takes', 'sounds']), all = tx.objectStore('takes').getAll(); all.onsuccess = () => { const g = tx.objectStore('sounds').get(all.result.find(t => t.number === n).id); g.onsuccess = () => { q.result.close(); ok([...new Uint8Array(g.result)]); }; }; }; }), one.number);
    assert.equal(Buffer.compare(raw, Buffer.from(stored)), 0, 'the raw take is sent as it was stored');
    assert.match(take_in('on.zip', 'wet'), /voice with effects: de-ess 50/); assert.match(take_in('on.zip', 'raw', '--raw'), /raw voice, as asked/);
    const [a, b] = await Promise.all(['wet', 'raw'].map(d => readFile(join(dir, d, 'voice.wav')))); assert.equal(a.length, b.length); assert.notEqual(Buffer.compare(a, b), 0); assert.equal(await readFile(join(dir, 'wet/timings.json'), 'utf8'), await readFile(join(dir, 'raw/timings.json'), 'utf8'));
    // Off, and a zip from before there were effects.
    await page.keyboard.press('f'); await page.waitForTimeout(300); const y = await send('off.zip'); assert.ok(![...y.keys()].some(k => k.startsWith('processed'))); assert.equal((await json(y)).effects.on, false); assert.equal(Buffer.compare(await bytes(y, one.file), raw), 0);
    assert.match(take_in('off.zip', 'off'), /effects were off/); assert.equal(Buffer.compare(await readFile(join(dir, 'off/voice.wav')), b), 0);
    const old = structuredClone(info); delete old.effects; old.blocks.forEach(b => { if (b.take) delete b.take.processed; });
    const { writeFile } = await import('node:fs/promises'); await writeFile(join(dir, 'old.zip'), Buffer.from(await (await writeZip([['voicebooth.json', JSON.stringify(old)], ...await Promise.all([...z.keys()].filter(k => /^(chosen|other)/.test(k)).map(async k => [k, new Blob([await bytes(z, k)])]))])).arrayBuffer()));
    assert.match(take_in('old.zip', 'old'), /raw voice\n/); assert.equal(Buffer.compare(await readFile(join(dir, 'old/voice.wav')), b), 0);
    assert.deepEqual(errors, []);
  });
}

test('phone: the panel by finger, and a browser that cannot do it', { timeout: 60000 }, async t => {
  const start = engines().chromium; if (!start) return t.skip();
  const s = await site(); t.after(() => s.close());
  const { page } = await start(t, PHONE); page.setDefaultTimeout(8000);
  await page.route('**/deess.wasm*', r => r.abort());
  await page.goto(s.url); await page.tap('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400);
  await page.tap('#fxOpen'); assert.deepEqual(await unfit(page), []); await page.tap('#fxClose'); await page.tap('#record'); await recording(page); assert.equal(await page.isVisible('#fxOpen'), false); await page.waitForTimeout(2500); await page.tap('#record'); await idle(page); await page.waitForTimeout(600);
  await page.tap('#fxOpen'); assert.match(await page.textContent('#fxNote'), /do not work/); await page.evaluate(() => history.back()); await page.waitForSelector('#fx', { state: 'hidden' });
  await page.tap('#listen'); await page.waitForSelector('body[data-state=take]'); await page.waitForTimeout(500); await page.tap('#record'); await idle(page);      // the raw voice is still heard
  await page.tap('#toTakes'); await page.waitForTimeout(300); await page.tap('#fxOpen'); assert.deepEqual(await unfit(page), []);
});
