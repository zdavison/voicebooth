// Voice effects: rumble filter, tone, compressor, de-esser, and one fixed gain before and after.
// The recorded takes are never changed. Everything here makes a copy with exactly the same length and timing.
// The filters and the compressor are those of the browser, the de-esser is the original DeEss of Airwindows (tools/deess).
import { RATE } from './sound.js?v=15';

/** What the reader can set. The sliders go from 0 to 100, 50 is the setting for most voices. */
export const DEFAULTS = Object.freeze({ on: true, deess: 50, comp: 50, tone: 50 });
export const clean = s => { const n = k => Number.isFinite(s?.[k]) ? Math.max(0, Math.min(100, Math.round(s[k]))) : DEFAULTS[k]; return { on: s?.on !== false, deess: n('deess'), comp: n('comp'), tone: n('tone') }; };

const WORK = -20;          // loudness (LUFS) at which the effects work, so that they treat a quiet and a loud microphone alike
const OUT = -17;           // loudness of the result: one channel at -17 is -14 on both speakers, as usual for video on phones
const MOST = 40;           // dB; a silent take is not blown up to noise
const CEILING = 10 ** (-1.5 / 20);
export const gain = db => 10 ** (db / 20);

/** What the sliders mean. 0 switches a stage off. */
export const numbers = ({ deess, comp, tone }) => ({
  tone: { low: -3 * tone / 50, clear: 2 * tone / 50 },
  comp: comp ? { threshold: -18 - 8 * comp / 50, knee: 12, ratio: 1 + 1.2 * comp / 50, attack: 0.004, release: 0.2 } : null,
  deess: deess ? { intense: 0.38 + 0.12 * deess / 50, most: 1 - (6 + 6 * deess / 50) / 48, freq: 0.65 } : null });

/* ---------- Loudness, as in ITU-R BS.1770 ---------- */

/** The energy of blocks of 400 ms, one every 100 ms, weighted as an ear hears. Lists of several parts can be put together. */
export function energies(x) {
  const hop = RATE / 10, sums = new Float64Array(Math.max(1, Math.ceil(x.length / hop)));
  let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < x.length; i++) {
    const p = x[i] + 1.69065929318241 * a1 - 0.73248077421585 * a2, y = 1.53512485958697 * p - 2.69169618940638 * a1 + 1.19839281085285 * a2;
    a2 = a1; a1 = p;
    const q = y + 1.99004745483398 * b1 - 0.99007225036621 * b2, z = q - 2 * b1 + b2;
    b2 = b1; b1 = q;
    sums[i / hop | 0] += z * z;
  }
  const out = [];
  for (let i = 0; i + 4 <= sums.length; i++) out.push((sums[i] + sums[i + 1] + sums[i + 2] + sums[i + 3]) / (4 * hop));
  return out.length ? out : [sums.reduce((n, s) => n + s, 0) / Math.max(1, x.length)];
}
/** Loudness of the speech alone: blocks 10 below the average are pauses. -Infinity: there is nothing to hear. */
export function loudness(list) {
  const mean = l => l.reduce((n, e) => n + e, 0) / l.length, db = e => -0.691 + 10 * Math.log10(e), loud = list.filter(e => db(e) > -70);
  if (!loud.length) return -Infinity;
  const gate = db(mean(loud)) - 10;
  return db(mean(loud.filter(e => db(e) > gate)));
}
export const levelIn = loud => Number.isFinite(loud) ? Math.min(MOST, WORK - loud) : 0;
export const levelOut = loud => Number.isFinite(loud) ? Math.min(MOST, OUT - loud) : 0;

/* ---------- The original de-esser ---------- */

let deesser = null;
const load = () => deesser ??= (async () => {
  const bytes = await (await fetch(new URL('deess.wasm?v=15', import.meta.url))).arrayBuffer(), none = () => 0;
  const { instance } = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } });
  instance.exports._initialize();
  return instance.exports;
})().catch(e => { deesser = null; throw e; });
export async function deess(x, { intense, most, freq }, rate = RATE) {
  const w = await load(), at = w.block(), out = new Float32Array(x.length);
  w.start(rate, intense, most, freq);
  for (let i = 0; i < x.length; i += 4096) {
    const n = Math.min(4096, x.length - i), room = new Float64Array(w.memory.buffer, at, n);
    room.set(x.subarray(i, i + n));
    w.run(n);
    out.set(room, i);
  }
  return out;
}

/* ---------- Filters and compressor of the browser ---------- */

const squeeze = (ctx, set) => { const c = ctx.createDynamicsCompressor(); for (const k in set) c[k].value = set[k]; return c; };
const known = new Map();
/** The compressor looks ahead, so its sound comes late, and it adds gain. Both are measured with one quiet click, in this browser. */
async function habits(set) {
  const key = JSON.stringify(set);
  if (!known.has(key)) known.set(key, (async () => {
    const ctx = new OfflineAudioContext(1, 4800, RATE), b = ctx.createBuffer(1, 4800, RATE), s = ctx.createBufferSource();
    b.getChannelData(0)[1000] = 0.001;
    s.buffer = b; s.connect(squeeze(ctx, set)).connect(ctx.destination); s.start();
    const y = (await ctx.startRendering()).getChannelData(0);
    let at = 0; y.forEach((v, i) => { if (Math.abs(v) > Math.abs(y[at])) at = i; });
    return y[at] ? { late: at - 1000, gain: y[at] / 0.001 } : { late: 0, gain: 1 };
  })());
  return known.get(key);
}

/** Everything but the level at the end. db: the gain before the effects. */
export async function treat(x, db, settings) {
  const set = numbers(settings), { late, gain: made } = set.comp ? await habits(set.comp) : { late: 0, gain: 1 };
  const ctx = new OfflineAudioContext(1, x.length + late, RATE), b = ctx.createBuffer(1, x.length, RATE), s = ctx.createBufferSource(), level = ctx.createGain();
  b.copyToChannel(x, 0);
  s.buffer = b; level.gain.value = gain(db);
  const filter = (type, hz, q, up = 0) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = up; return f; };
  const row = [level, filter('highpass', 80, -3.01)];
  if (settings.tone) row.push(filter('peaking', 300, 0.9, set.tone.low), filter('peaking', 3500, 0.7, set.tone.clear));
  if (set.comp) row.push(squeeze(ctx, set.comp));
  row.reduce((from, to) => from.connect(to), s).connect(ctx.destination);
  s.start();
  let y = (await ctx.startRendering()).getChannelData(0).subarray(late, late + x.length);
  if (made !== 1) y = y.map(v => v / made);
  return set.deess ? deess(y, set.deess) : y;
}

/** The gain at the end. Peaks above -1.5 dB are turned down smoothly, 10 ms before and after, so that nothing is cut off. */
export function finish(x, db) {
  const g = gain(db), n = x.length, y = new Float32Array(n), H = 120;
  let over = false;
  for (let i = 0; i < n; i++) { y[i] = x[i] * g; if (y[i] > CEILING || y[i] < -CEILING) over = true; }
  if (!over) return y;
  const need = new Float32Array(n + 4 * H).fill(1);
  for (let i = 0; i < n; i++) {
    const a = Math.abs(y[i]);
    if (a > CEILING) { const v = CEILING / a; for (let k = i; k <= i + 4 * H; k++) if (need[k] > v) need[k] = v; }
  }
  // Two running averages, together as wide as the place that was turned down: at the peak all of them have its gain.
  const smooth = l => { const out = new Float32Array(l.length).fill(1), w = 2 * H + 1; let sum = w; for (let i = 0; i < l.length; i++) { sum += l[i] - (i >= w ? l[i - w] : 1); out[i] = sum / w; } return out; };
  const turn = smooth(smooth(need));
  for (let i = 0; i < n; i++) y[i] *= Math.min(1, turn[i + 4 * H]);
  return y;
}

/* ---------- The whole film with one setting ---------- */

const KEEP = 90 * RATE;    // samples of finished parts that stay in memory

/**
 * Remembers what was measured and made. A part is {key, get}: get() gives its raw samples.
 * All parts share the gain before and after the effects, so that they stay as loud to each other as they were recorded, and no cut jumps.
 */
export class Rack {
  constructor() { this.raw = new Map(); this.done = new Map(); }
  clear() { this.raw.clear(); this.done.clear(); }
  once(map, key, make) {
    if (!map.has(key)) { const job = make(); map.set(key, job); job.catch(() => { if (map.get(key) === job) map.delete(key); }); }
    return map.get(key);
  }
  heard(part) {
    return this.once(this.raw, part.key, async () => { const x = await part.get(); let peak = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; } return { list: energies(x), peak }; });
  }
  async made(part, db, s, want = false) {
    const key = [part.key, db, s.deess, s.comp, s.tone].join('|');
    if (want && (await this.done.get(key))?.x === null) this.done.delete(key);
    const got = await this.once(this.done, key, async () => { const x = await treat(await part.get(), db, s); return { x, list: energies(x) }; });
    this.done.delete(key); this.done.set(key, Promise.resolve(got));             // the last used is the last to go
    let sum = 0;
    for (const job of [...this.done.values()].reverse()) { const v = await job.catch(() => null); if (v?.x && (sum += v.x.length) > KEEP && v !== got) v.x = null; }
    if (this.done.size > 200) this.done.delete(this.done.keys().next().value);
    return got;
  }
  /** db: gain before the effects, out: gain after them, play: gain for listening. With and without effects it plays equally loud. */
  async plan(parts, s, pause = async () => {}) {
    const all = [];
    for (const p of parts) { await pause(); all.push(await this.heard(p)); }
    const loud = loudness(all.flatMap(a => a.list)), peak = Math.max(1e-6, ...all.map(a => a.peak)), db = Math.round(levelIn(loud) * 2) / 2;
    if (!Number.isFinite(loud)) return { on: false, set: s, db: 0, out: 0, play: 0 };
    const both = Math.min(OUT, loud + 20 * Math.log10(CEILING / peak));       // as loud as the raw voice can be without being cut off
    if (!s.on) return { on: false, set: s, db, out: 0, play: both - loud };
    const lists = [];
    for (const p of parts) { await pause(); lists.push((await this.made(p, db, s)).list); }
    return { on: true, set: s, db, out: Math.round(levelOut(loudness(lists.flat())) * 10) / 10, play: both - OUT };
  }
  /** The voice as it is sent: with effects. */
  async final(part, plan) { return finish((await this.made(part, plan.db, plan.set, true)).x, plan.out); }
  /** The voice as it is heard in the page. */
  async play(part, plan) {
    if (!plan.on) return finish(await part.get(), plan.play);
    const x = await this.final(part, plan), g = gain(plan.play);
    return g === 1 ? x : x.map(v => v * g);
  }
}
