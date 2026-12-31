// The film starts with the voice: when it is known, that the first sound is in the take, and what must not start it.
// The voices are computer voices (Kokoro, free to use), 16 kHz, cut to begin with their first sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { site, engines, idle, menu, readWav } from './help.js';

const voices = Object.fromEntries(await Promise.all(['so', 'his', 'for', 'that'].map(async n => [n, [...readWav(await readFile(new URL(`voices/${n}.wav`, import.meta.url))).x]])));
/** A room as the microphone: noise as loud as the test wants, and the voice or a click when it wants. */
const room = voices => {
  const get = async () => {
    const c = new AudioContext(), out = c.createMediaStreamDestination(), air = c.createGain(), b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), x = b.getChannelData(0), n = c.createBufferSource();
    let low = 0; for (let i = 0; i < x.length; i++) { low += 0.05 * (Math.random() * 2 - 1 - low); x[i] = low * 3 + (Math.random() * 2 - 1) * 0.2; }
    n.buffer = b; n.loop = true; air.gain.value = 0.0005; n.connect(air).connect(out); n.start(); await c.resume();
    const play = (data, rate, level) => { const s = c.createBufferSource(), g = c.createGain(), d = c.createBuffer(1, data.length, rate); d.getChannelData(0).set(data); s.buffer = d; g.gain.value = level; s.connect(g).connect(out); s.start(); };
    window.room = { noise: v => { air.gain.value = v; }, say: (name, level) => play(voices[name], 16000, level), click: () => play(Array.from({ length: 200 }, (_, i) => Math.exp(-i / 40) * (i % 7 < 3 ? 1 : -1)), 48000, 0.5) };
    return out.stream;
  };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: async () => [], addEventListener() {}, getUserMedia: get } });
};
/** Where the voice begins in the newest take, in seconds, and how alike the sound is there. */
const begins = (page, voice) => page.evaluate(voice => new Promise((ok, no) => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => {
  const tx = q.result.transaction(['takes', 'sounds']), all = tx.objectStore('takes').getAll();
  all.onsuccess = () => { const t = all.result.sort((a, b) => a.made - b.made).at(-1), w = tx.objectStore('sounds').get(t.id); w.onsuccess = async () => {
    q.result.close();
    try {
      const v = new DataView(w.result instanceof Blob ? await w.result.arrayBuffer() : w.result.buffer || w.result), rate = v.getUint32(24, true), from = 44, n = Math.floor((v.byteLength - from) / 3), step = rate / 8000, x = [];
      for (let i = 0; i * step + step < n; i++) { let s = 0; for (let k = 0; k < step; k++) { const p = from + Math.floor(i * step + k) * 3; s += (v.getInt8(p + 2) * 65536 + v.getUint16(p, true)) / 8388608; } x.push(s / step); }
      const y = []; for (let i = 0; i + 1 < voice.length && i < 24000; i += 2) y.push((voice[i] + voice[i + 1]) / 2);
      let best = 0, at = 0;
      for (let s = 0; s < 12000 && s < x.length; s++) { let c = 0, a = 1e-12, b = 1e-12; const m = Math.min(y.length, x.length - s); for (let i = 0; i < m; i += 3) { c += x[s + i] * y[i]; a += x[s + i] ** 2; b += y[i] ** 2; } const r = c / Math.sqrt(a * b); if (r > best) { best = r; at = s; } }
      ok({ at: at / 8000, like: best, start: t.start, pre: t.pre });
    } catch (e) { no(e); }
  }; };
}; }), voice);

for (const [name, start] of Object.entries(engines())) test(name + ': the voice starts the film', { skip: !start, timeout: 95000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page, errors } = await start(t, { viewport: { width: 1280, height: 720 } });
  await page.addInitScript(room, voices);
  await page.goto(s.url); await page.click('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400);
  const state = (x, timeout = 6000) => page.waitForSelector(`body[data-state=${x}]`, { timeout }), now = () => page.getAttribute('body', 'data-state');
  const film = () => page.evaluate(() => { const v = document.getElementById('video'); return [v.paused, +v.currentTime.toFixed(2)]; });

  // Waiting: everything stands still at the first word. A fan and clicks do not start it. After a while it says what to do.
  await page.keyboard.press('Space'); await state('wait'); await page.waitForTimeout(500);
  const [paused, first] = await film(); assert.equal(paused, true); assert.ok(first > 0.5, 'at the first word');
  assert.match(await page.textContent('#record'), /Speak/); assert.equal(await page.textContent('#clock'), '0.0 s');
  await page.evaluate(() => room.noise(0.03));
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(1150); await page.evaluate(() => room.click()); assert.equal(await now(), 'wait', 'a click or the fan started it'); }
  assert.deepEqual(await film(), [true, first]); assert.match(await page.textContent('#level'), /No voice\?/);
  assert.equal(await page.locator('.pen:visible, .drop:visible').count(), 0);
  // Cancel keeps nothing.
  await page.keyboard.press('Escape'); await idle(page); assert.equal(await page.locator('#takes li').count(), 0);
  // The second press starts at once.
  await page.keyboard.press('Space'); await state('wait'); await page.keyboard.press('Space'); await state('rec', 1000); await page.keyboard.press('Escape'); await idle(page);

  const report = [];
  for (const [voice, level, noise, click] of [['so', 0.5, 0.0005], ['his', 0.05, 0.0005, true], ['for', 1, 0.02], ['that', 0.4, 0.03, true], ['his', 0.5, 0.005], ['for', 0.06, 0.001]]) {
    await page.evaluate(n => room.noise(n), noise); await page.waitForTimeout(300);
    await page.keyboard.press('Space'); await state('wait'); await page.waitForTimeout(700);
    if (click) { await page.evaluate(() => room.click()); await page.waitForTimeout(500); }
    assert.equal(await now(), 'wait');
    await page.evaluate(([v, l]) => { const t = performance.now(); room.say(v, l); window.known = new Promise(ok => { const o = new MutationObserver(() => { if (document.body.dataset.state === 'rec') { o.disconnect(); ok(performance.now() - t); } }); o.observe(document.body, { attributes: true }); }); }, [voice, level]);
    await state('rec'); const known = await page.evaluate(() => window.known); await page.waitForTimeout(2000); await page.keyboard.press('Space'); await idle(page); await page.waitForTimeout(250);
    const b = await begins(page, voices[voice]), off = Math.round((b.at - b.pre) * 1000);
    report.push(`"${voice}" level ${level}, noise ${noise}: start ${off} ms before the voice was taken as its start, known after ${Math.round(known)} ms, likeness ${b.like.toFixed(2)}`);
    assert.ok(b.like > 0.7, report.at(-1)); assert.ok(b.at > 0.1, 'the first sound is in the take'); assert.ok(Math.abs(off) < 100, report.at(-1)); assert.ok(Math.abs(b.start - first) < 0.06, `film time ${b.start}`);
  }
  t.diagnostic(report.join('\n'));

  // All parts in one go: the next part waits for the voice again.
  await menu(page, 'recordAll'); await state('wait'); await page.waitForTimeout(500); await page.evaluate(() => room.say('that', 0.5)); await state('rec'); await page.waitForTimeout(1800);
  await page.keyboard.press('Space'); await page.waitForFunction(() => /Part 2/.test(document.getElementById('where').textContent)); await state('wait'); await page.waitForTimeout(900); assert.equal(await now(), 'wait'); assert.equal((await film())[0], true);
  await page.evaluate(() => room.say('so', 0.5)); await state('rec'); await page.keyboard.press('Escape'); await idle(page);
  assert.deepEqual(errors, []);
});
