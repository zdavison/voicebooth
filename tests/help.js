// Shared by the browser tests: a small static server, Chromium with a fake microphone, and a known sound.
import http from 'node:http';
import { readFile, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';
export const ROOT = new URL('..', import.meta.url).pathname;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

export async function site() {
  if (process.env.SITE) return { url: process.env.SITE, close() {} };
  const s = http.createServer(async (q, a) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html');
    try { const d = await readFile(join(ROOT, p)); a.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); a.end(d); } catch { a.writeHead(404); a.end(); }
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return { url: `http://localhost:${s.address().port}/`, close: () => s.close() };
}
/** WebKit needs a set of system libraries. WEBKIT names the program to start, 'default' means the one of Playwright. */
export async function webkitPage(t, options = {}) {
  const { webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
  const b = await webkit.launch(process.env.WEBKIT === 'default' ? {} : { executablePath: process.env.WEBKIT });
  t.after(() => b.close());
  const page = await (await b.newContext({ acceptDownloads: true, ...options })).newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return { page, errors };
}
export const PHONE = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
export const temp = () => mkdtemp(join(tmpdir(), 'voicebooth-'));

export async function browser(t, args = [], options = {}) {
  const dir = await temp();
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', viewport: { width: 1440, height: 900 }, acceptDownloads: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=user-gesture-required', ...args], ...options });
  t.after(() => ctx.close());
  const page = ctx.pages()[0], errors = [], outside = [];
  page.on('pageerror', e => errors.push(e.stack));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return { ctx, page, errors, outside, watch(url) { page.on('request', r => { if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) outside.push(r.url()); }); } };
}
export const idle = (page, timeout = 15000) => page.waitForSelector('body[data-state=idle]', { timeout });
/** A take starts with the voice. The sounds of these tests are no voices, so the second press starts it. */
export const recording = async page => {
  await page.waitForFunction(() => { const s = document.body.dataset.state; if (s === 'wait') document.getElementById('record').click(); return s === 'rec'; }, null, { polling: 60 });
};
/** A row of the menu. */
export const menu = async (page, id) => { await page.click('#more'); await page.click('#' + id); };
/** Space, wait for the count, speak for `ms`, Space. */
export async function take(page, ms) {
  await page.keyboard.press('Space');
  await recording(page);
  await page.waitForTimeout(ms);
  await page.keyboard.press('Space');
  await idle(page);
}

export function readWav(b) {
  let p = 12, bits = 16, rate = 0, channels = 0;
  while (p < b.length) {
    const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4);
    if (id === 'fmt ') { channels = b.readUInt16LE(p + 10); rate = b.readUInt32LE(p + 12); bits = b.readUInt16LE(p + 22); }
    if (id === 'data') {
      const w = bits / 8, x = new Float32Array(n / w);
      for (let i = 0; i < x.length; i++) x[i] = b.readIntLE(p + 8 + i * w, w) / 2 ** (bits - 1);
      return { x, rate, bits, channels };
    }
    p += 8 + n;
  }
}
/** Low noise that never repeats, in bursts like words, as a 16-bit file for the fake microphone. */
export async function knownSound(path, seconds, level = 0.3) {
  const n = seconds * 48000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  let seed = 1, a1 = 0, a2 = 0, a3 = 0;
  const random = () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2147483648 - 1; };
  for (let i = 0; i < n; i++) {                            // low tones only, so that the browser's change of sample rate alters little
    a1 += 0.12 * (random() - a1); a2 += 0.12 * (a1 - a2); a3 += 0.12 * (a2 - a3);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, a3 * 8 * level * (i % 24000 < 20000 ? 1 : 0.02))) * 32000), 44 + i * 2);
  }
  await writeFile(path, b);
  return readWav(b).x;
}
/** Where `part` starts in `whole` (which repeats), by normalised correlation of 400 samples from its middle. */
export function locate(part, whole) {
  const idx = Array.from({ length: 400 }, (_, i) => (part.length >> 1) + i * 5);
  let best = 0, at = 0, e1 = 0;
  for (const i of idx) e1 += part[i] ** 2;
  for (let s = 0; s < whole.length; s++) {
    let c = 0, e2 = 0;
    for (let k = 0; k < 400; k += 1) { const v = whole[(s + idx[k]) % whole.length]; c += v * part[idx[k]]; e2 += v * v; if (k === 40 && c <= 0) break; }
    const r = c / Math.sqrt(e1 * e2 + 1e-12);
    if (r > best) { best = r; at = s; }
  }
  return { at, score: best };
}
/** Follows the recording against the known sound in steps of 20 ms: how far the match moves, in samples, and the worst likeness. */
export function follow(x, known) {
  const { at, score } = locate(x, known), W = 960, moves = [];
  let worst = 1;
  for (let i = 0; i + W <= x.length; i += W) {
    let e1 = 0, best = -1, where = 0;
    for (let k = 0; k < W; k++) e1 += x[i + k] ** 2;
    if (e1 / W < 1e-4) continue;                           // the quiet between bursts
    for (let m = -6; m <= 6; m++) {
      let c = 0, e2 = 0;
      for (let k = 0; k < W; k++) { const v = known[(at + m + i + k + known.length) % known.length]; c += v * x[i + k]; e2 += v * v; }
      const r = c / Math.sqrt(e1 * e2 + 1e-12);
      if (r > best) { best = r; where = m; }
    }
    worst = Math.min(worst, best); moves.push(where);
  }
  return { score, worst, drift: Math.max(...moves) - Math.min(...moves) };
}

/* ---- A phone ---- */
export const say = (page, re) => page.waitForFunction(s => new RegExp(s).test(document.getElementById('message').textContent), re.source);
/** What a finger cannot use: too small, off the screen, or a page that scrolls sideways. */
export const unfit = page => page.evaluate(() => {
  const out = [], root = document.querySelector('dialog[open]') || document;
  if (document.documentElement.scrollWidth > innerWidth) out.push('the page is too wide');
  for (const e of root.querySelectorAll('button, select, input:not([type=checkbox]):not(.away)')) {
    if (!e.checkVisibility({ visibilityProperty: true })) continue;
    const r = e.getBoundingClientRect(), name = e.id || e.textContent;
    if (e.closest('#strip')) continue;                     // on a phone only a sign, not to be touched
    if (r.width < (e.closest('#lanes') ? 20 : 43.5) || r.height < 43.5) out.push(`${name} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
    if (!e.closest('#blocks') && (r.left < -1 || r.right > innerWidth + 1)) out.push(name + ' is outside');
  }
  const r = document.getElementById('record').getBoundingClientRect();
  const far = innerWidth > innerHeight ? r.left < innerWidth * 0.8 : r.top < innerHeight / 2;      // on its side the thumb is at the right edge
  if (r.height && (r.bottom > innerHeight || far)) out.push('the record button is not at the thumb');
  if (/Space|Esc|drop/.test(document.body.innerText)) out.push('speaks of keys or dropping');
  return out;
});
export async function start(t, { args = [], options = {}, init } = {}) {
  const s = await site(); t.after(() => s.close());
  const b = await browser(t, args, { ...PHONE, ...options });
  await b.page.addInitScript(() => {
    window.hide = on => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); };
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async c => { if (window.refuse) throw new DOMException('no', 'NotAllowedError'); const m = await real(c); window.track = m.getAudioTracks()[0]; return m; };
  });
  if (init) await b.page.addInitScript(init);
  await b.page.goto(s.url);
  return b;
}
export const demo = async page => { await page.tap('#tryDemo'); await page.waitForSelector('#booth', { state: 'visible' }); };
export const tapTake = async (page, ms) => { await page.tap('#record'); await recording(page); await page.waitForTimeout(ms); await page.tap('#record'); await idle(page); };

/** The browsers to test in; ENGINES=webkit takes only that one. Those that are not set up (WEBKIT, FIREFOX) are left out. A tone is the microphone where there is no fake one. */
export const engines = () => Object.fromEntries(Object.entries(all()).filter(([name]) => !process.env.ENGINES || process.env.ENGINES.includes(name)));
const all = () => ({
  chromium: async (t, options) => { const file = join(await temp(), 'k.wav'); await knownSound(file, 30, 0.2); return browser(t, ['--use-file-for-fake-audio-capture=' + file], options); },
  webkit: process.env.WEBKIT && (async (t, options) => {
    const got = await webkitPage(t, options);
    await got.page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: async () => [], addEventListener() {}, getUserMedia: async () => {
      const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination(); g.gain.value = 0.3; o.connect(g).connect(d); o.start(); await c.resume(); return d.stream;
    } } }); });
    return got;
  }),
  firefox: process.env.FIREFOX && (async (t, options) => {
    const { firefox } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
    const b = await firefox.launch({ ...(process.env.FIREFOX === 'default' ? {} : { executablePath: process.env.FIREFOX }), firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true } });
    t.after(() => b.close());
    const page = await b.newPage({ acceptDownloads: true, ...options }), errors = [];
    page.on('pageerror', e => errors.push(e.stack || e.message));
    return { page, errors };
  }),
});
