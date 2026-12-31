// Offset between picture and sound. A perfect speaker: a tone starts at the moment the video shows a frame past each mark.
// The tone goes to the page as its microphone, so in the take it must be at PRE + (mark - start) / pace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { site, browser, idle, recording, readWav } from './help.js';
import { readZip } from '../app/zip.js';

const cases = [[100, 1, 0], [85, 1, 1], [100, 4, 2], [100, 1, 1, 'context'], [100, 1, 1, 'context 44100']];      // 'context': the way for browsers without MediaStreamTrackProcessor
for (const [pace, slow, block, way = 'direct'] of cases) test(`picture and sound at ${pace} percent, block ${block + 1}, processor ${slow} times slower, ${way}`, { timeout: 60000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page, ctx } = await browser(t);
  if (way !== 'direct') await page.addInitScript(rate => {
    delete window.MediaStreamTrackProcessor;
    const Real = AudioContext;                             // a device with another rate, as Safari would give it
    if (rate) window.AudioContext = class extends Real { constructor(o) { super(o?.keep ? o : { sampleRate: rate }); } };
  }, way.endsWith('44100') ? 44100 : 0);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = new AudioContext({ sampleRate: 48000, keep: true }), o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination(), v = document.getElementById('video');
      await c.resume();
      o.frequency.value = 3000; g.gain.value = 0; o.connect(g).connect(d); o.start();
      window.marks = [];
      let last = 0, since = 0;                             // the film needs a moment to reach the voice
      const frame = (_, m) => {
        if (!v.paused && document.body.dataset.state === 'rec' && m.mediaTime - last > 0.7 && performance.now() - (since ||= performance.now()) > 700) {
          last = m.mediaTime;
          window.marks.push(last);
          setTimeout(() => { g.gain.value = 0.5; setTimeout(() => { g.gain.value = 0; }, 150); }, Math.max(0, m.expectedDisplayTime - performance.now()));
        }
        v.requestVideoFrameCallback(frame);
      };
      v.requestVideoFrameCallback(frame);
      return d.stream;
    };
  });
  await page.goto(s.url);
  await page.click('#tryDemo'); await page.waitForSelector('#booth', { state: 'visible' });
  await page.evaluate(p => { const e = document.getElementById('speed'); e.value = p; e.dispatchEvent(new Event('input')); }, pace);
  for (let i = 0; i < block; i++) await page.keyboard.press('ArrowDown');
  if (slow > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
  await page.keyboard.press('Space'); await recording(page);
  await page.waitForTimeout(5500); await page.keyboard.press('Space'); await idle(page);
  await page.click('#exportTop');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportSave')]);
  const zip = await readZip(new Blob([await readFile(await dl.path())]));
  const info = JSON.parse(await (await zip.get('voicebooth.json')()).text());
  const x = readWav(Buffer.from(await (await zip.get(info.blocks[block].take.file)()).arrayBuffer())).x;
  const starts = [];
  for (let i = 0, quiet = 9999; i < x.length; i++) { if (Math.abs(x[i]) > 0.05) { if (quiet > 9600) starts.push(i / 48000); quiet = 0; } else quiet++; }
  const from = info.blocks[block].take.film_starts, marks = await page.evaluate(() => window.marks);
  const off = starts.map(a => { const film = from + (a - 0.5) * pace / 100, m = marks.reduce((p, q) => Math.abs(q - film) < Math.abs(p - film) ? q : p); return (film - m) / pace * 1e5; });
  t.diagnostic('sound after picture, ms: ' + off.map(o => o.toFixed(0)).join(', '));
  assert.ok(off.length >= 4);
  assert.ok(off.every(o => Math.abs(o) < 41), off.join());  // less than one picture of a 24 a second film
});
