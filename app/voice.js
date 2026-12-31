// Hears when somebody starts to speak. Only here in the browser, sample by sample.
// The sign is a voiced sound (a vowel): it repeats 70 to 400 times a second, stands above the noise of the room and lasts.
// A click is too short, a breath and a fan do not repeat. From the vowel the start is searched backwards,
// through a soft first consonant ("so", "his", "for"), in the sound that is already there.
const STEP = 0.01, SEEN = 200;                             // seconds for one row of numbers; rows that are kept
const dB = x => 10 * Math.log10(x + 1e-12);

/** A second-order filter, 'low' or 'high' pass. */
function filter(kind, hz, rate) {
  const w = 2 * Math.PI * hz / rate, c = Math.cos(w), q = Math.sin(w) / 1.414, n = 1 + q, m = kind === 'low' ? 1 - c : 1 + c, b0 = m / 2 / n, b1 = (kind === 'low' ? m : -m) / n, a1 = -2 * c / n, a2 = (1 - q) / n;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => { const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

export class Ear {
  constructor(rate) {
    this.rate = rate; this.hop = Math.round(rate * STEP); this.skip = Math.round(rate / 8000);
    this.under = [filter('high', 110, rate), filter('high', 110, rate), filter('low', 900, rate), filter('low', 900, rate)];
    this.over = [filter('high', 2200, rate), filter('high', 2200, rate)];
    this.slow = new Float32Array(Math.round(rate / this.skip * 0.032));       // the last 32 ms of the low sound, 8000 a second
    this.at = 0; this.n = 0; this.low = this.high = 0; this.rows = []; this.floor = null;
  }
  /** Returns the number of the first sample of the speech, or null. Before `armed` it only learns the room. */
  add(data, frame, armed = true) {
    if (this.next !== undefined && frame !== this.next) this.n = this.low = this.high = 0;
    this.next = frame + data.length;
    let found = null;
    for (let i = 0; i < data.length; i++) {
      const x = data[i]; let l = x, h = x;
      for (const f of this.under) l = f(l);
      for (const f of this.over) h = f(h);
      this.low += l * l; this.high += h * h;
      if (++this.n % this.skip === 0) { this.slow[this.at] = l; this.at = (this.at + 1) % this.slow.length; }
      if (this.n < this.hop) continue;
      this.rows.push({ end: frame + i + 1, low: dB(this.low / this.n), high: dB(this.high / this.n), beat: 0, armed });
      this.n = 0; this.low = this.high = 0;
      if (this.rows.length > SEEN) this.rows.shift();
      if (found === null) found = this.judge();
    }
    return found;
  }
  /** How well the last 32 ms repeat themselves, 0 to 1, at the pitch of a voice. */
  repeats() {
    const n = this.slow.length, x = this.line ??= new Float32Array(n), per = this.rate / this.skip;
    for (let i = 0; i < n; i++) x[i] = this.slow[(this.at + i) % n];
    let best = 0;
    for (let lag = Math.floor(per / 400), z = Math.ceil(per / 70); lag <= z; lag++) {
      let c = 0, a = 1e-12, b = 1e-12;
      for (let i = lag; i < n; i++) { c += x[i] * x[i - lag]; a += x[i] * x[i]; b += x[i - lag] * x[i - lag]; }
      best = Math.max(best, c / Math.sqrt(a * b));
    }
    return best;
  }
  /** The quiet of the room: the lower part of the last two seconds, so that words in it do not count. */
  quiet(key, rows = this.rows) {
    const all = rows.map(r => r[key]).sort((a, b) => a - b);
    return all[Math.floor(all.length * 0.2)];
  }
  judge() {
    const rows = this.rows, r = rows.at(-1);
    if (rows.length < 12) return null;
    const low = this.quiet('low'), high = this.quiet('high');
    if (r.low < low + LOUDER || r.low < LEAST) return null;
    r.beat = this.repeats();
    const last = rows.slice(-LASTS), top = Math.max(...last.map(x => x.low));
    if (last.filter(x => x.armed && x.beat > BEAT && x.low > low + LOUDER).length < LASTS - 1 || r.low < top - 5) return null;
    // Back to the start. Gaps up to 80 ms belong to it ("t" in "it"), a consonant without voice may last 250 ms.
    // A fan may have come on a moment ago, so the quiet just before counts, too.
    const near = rows.slice(-LASTS - 60, -LASTS), under = Math.max(low, this.quiet('low', near)) + 6, over = Math.max(high, this.quiet('high', near)) + 6;
    let first = rows.length - LASTS, silent = 0, plain = 0;
    for (let i = first; i >= 0 && silent < 8 && plain < 25; i--) {
      const x = rows[i], voice = x.low > under, hiss = x.high > over;
      if (!voice && !hiss) { silent++; plain++; continue; }
      silent = 0; if (voice && x.beat > BEAT) plain = 0; else plain++;
      first = i;
    }
    return Math.max(0, rows[first].end - this.hop);
  }
}
const LOUDER = 9, LEAST = -62, BEAT = 0.6, LASTS = 8;
