// In real browsers: change of take while it plays without a gap, and a result made from two takes through reload, film, export, import.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { site, engines, idle, recording, readWav, temp, ROOT } from './help.js';
import { readZip } from '../app/zip.js';

for (const [name, open] of Object.entries(engines())) {
  test(name + ': another take while it plays, without a gap', { skip: !open, timeout: 40000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await open(t);
    await page.goto(s.url);
    await page.evaluate(() => document.addEventListener('click', () => { window.ctx = new AudioContext(); window.ctx.resume(); }, { once: true }));
    await page.mouse.click(5, 5);
    const x = await page.evaluate(async () => {
      const v = document.querySelector('script[type=module]').src.match(/v=(\d+)/)[1], base = new URL('app/', location.href), { Player } = await import(new URL(`player.js?v=${v}`, base));
      const ctx = window.ctx, p = new Player(document.createElement('video')); p.ctx = ctx;
      await ctx.audioWorklet.addModule(new URL('capture-worklet.js', base));
      const tap = new AudioWorkletNode(ctx, 'capture', { channelCount: 1, channelCountMode: 'explicit' }), got = []; tap.port.onmessage = e => got.push(e.data);
      tap.connect(ctx.destination); p.out = () => tap;
      const tone = (hz, seconds) => Float32Array.from({ length: seconds * 48000 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * hz * i / 48000)), wait = ms => new Promise(r => setTimeout(r, ms));
      const still = () => ({ at: 0, rate: 0 }), seen = [];
      // The second take is spoken twice as slowly: a moment in it is twice as late.
      const slow = { film: t => t / 2, moment: f => f * 2 };
      p.play(tone(300, 3), still, t => seen.push(['a', t]), null);
      await wait(900); const ok = [p.swap(tone(500, 6), still, t => seen.push(['b', t]), null, slow)];
      await wait(500); ok.push(p.swap(tone(700, 3), still, t => seen.push(['c', t]), null)); ok.push(p.swap(tone(900, 3), still, t => seen.push(['d', t]), null));
      await wait(700); p.stop(); await wait(100);
      const first = got[0].frame, end = got.at(-1).frame + got.at(-1).data.length, out = new Float32Array(end - first);
      for (const g of got) out.set(g.data, g.frame - first);
      return { ok, rate: ctx.sampleRate, out: Array.from(out, v => Math.round(v * 1e4) / 1e4), seen };
    });
    assert.deepEqual(x.ok, [true, true, true]);
    const w = Math.round(x.rate * 0.004), level = [];
    for (let i = 0; i + w <= x.out.length; i += w) level.push(Math.max(...x.out.slice(i, i + w).map(Math.abs)));
    const a = level.findIndex(v => v > 0.2), z = level.findLastIndex(v => v > 0.2), low = Math.min(...level.slice(a + 1, z));
    let jump = 0; for (let i = (a + 1) * w; i < z * w; i++) jump = Math.max(jump, Math.abs(x.out[i] - x.out[i - 1]));
    t.diagnostic(`${((z - a) * 0.004).toFixed(2)} s of sound, lowest level ${low.toFixed(2)} of 0.30, largest step ${jump.toFixed(3)}`);
    assert.ok((z - a) * 0.004 > 1.6 && low > 0.12, 'a gap: ' + low);
    assert.ok(jump < 0.06, 'a click: ' + jump);            // 900 Hz alone has steps of 0.036
    // The time goes on where the other take was, in the clock of the new one.
    const of = k => x.seen.filter(v => v[0] === k).map(v => v[1]), [A, B, D] = ['a', 'b', 'd'].map(of);
    assert.ok(Math.abs(B[0] / 2 - A.at(-1)) < 0.12 && Math.abs(D[0] - B.at(-1) / 2) < 0.12, [A.at(-1), B[0], B.at(-1), D[0]].join());
    assert.deepEqual(errors, []);
  });

  test(name + ': a result from two takes: reload, film, export, import', { skip: !open, timeout: 60000 }, async t => {
    const s = await site(), dir = await temp(); t.after(() => s.close());
    const { page, errors } = await open(t);
    await page.goto(s.url);
    await page.click('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(600);
    for (const ms of [2600, 3300]) { await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(ms); await page.keyboard.press('Space'); await idle(page); }
    await page.waitForTimeout(400);
    // The decision is written where the page keeps it, to have an exact cut.
    const cut = await page.evaluate(() => new Promise((ok, no) => {
      const q = indexedDB.open('voicebooth'); q.onerror = no;
      q.onsuccess = () => {
        const tx = q.result.transaction(['state', 'takes'], 'readwrite'), all = tx.objectStore('takes').getAll();
        all.onsuccess = () => { const [a, b] = all.result.sort((x, y) => x.number - y.number), st = tx.objectStore('state').get('demo');
          st.onsuccess = () => { const v = st.result; v.blocks[a.block].comp = { cuts: [2.35], takes: [a.id, b.id] }; tx.objectStore('state').put(v); }; };
        tx.oncomplete = () => { q.result.close(); ok([all.result[0].length, all.result[1].length]); }; tx.onerror = no;
      };
    }));
    await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' });
    const save = async file => { await page.evaluate(() => document.getElementById('exportOpen').click()); await page.waitForSelector('#exportSave:enabled'); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exportSave')]); await d.saveAs(file); };
    await save(join(dir, 'z.zip'));
    execFileSync('python3', [ROOT + 'tools/import_takes.py', join(dir, 'z.zip'), join(dir, 'out'), '--allow-missing']);
    const zip = await readZip(new Blob([await readFile(join(dir, 'z.zip'))])), info = JSON.parse(await (await zip.get('voicebooth.json')()).text()), b = info.blocks[0], p = b.take.pieces;
    assert.deepEqual(p.map(x => x.take), [1, 2]);
    assert.equal(p.map(x => x.text).join(' '), b.text); assert.equal(b.text, b.original_text);
    assert.equal(b.other_takes.length, 2, 'both raw takes are in the zip');
    for (const o of b.other_takes) assert.ok(zip.has(o.file));
    const wav = async f => readWav(Buffer.from(await (await zip.get(f)()).arrayBuffer())), made = await wav(b.take.file), one = await wav(p[0].file), two = await wav(p[1].file);
    assert.ok(Math.abs(made.x.length / 48000 - (p[0].to + two.x.length / 48000 - p[1].from)) < 0.002);
    const near = (x, y, at, from) => { for (let i = 0; i < 4800; i++) if (Math.abs(x[Math.round(at * 48000) + i] - y[Math.round(from * 48000) + i]) > 2e-3) return false; return true; };
    const second = Math.round((made.x.length - two.x.length));
    assert.ok(near(made.x, one.x, 0.05, 0.05), 'the beginning is take 1: ' + JSON.stringify(p));
    assert.ok(made.x.subarray(-4800).every((v, i) => Math.abs(v - two.x[made.x.length - 4800 + i - second]) < 1e-6), 'the end is take 2');
    const times = JSON.parse(await readFile(join(dir, 'out/timings.json'), 'utf8')), mine = times.words.slice(0, b.words.length);
    assert.ok(mine.every((w, i) => w[1] >= w[0] && (!i || w[0] >= mine[i - 1][0])), 'words in order');
    assert.equal(readWav(await readFile(join(dir, 'out/voice.wav'))).rate, 48000);
    assert.ok(cut.every(x => x > 2));
    assert.deepEqual(errors, []);
  });
}
