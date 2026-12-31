// The result of a part: which take is heard from where to where.
// Everything is measured in the time of the film. Takes are faster or slower than the film, so each has a map from
// film time to its own time, tied at every word. A cut between two words is then a cut between the same words in every take.
import { RATE } from './sound.js?v=15';
const FADE = 0.012, NEAR = 0.06;

/* ---------- The decisions: {cuts: [film time, ...], takes: [id, ...]}, always one take more than cuts ---------- */

export const whole = id => ({ cuts: [], takes: [id] });
export const pieces = c => c.takes.map((take, i) => ({ take, from: c.cuts[i - 1] ?? -Infinity, to: c.cuts[i] ?? Infinity }));
export const takeAt = (c, t) => c.takes[c.cuts.filter(x => x <= t).length];
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The middle of each quiet place between two words. Where words were changed, text.js has set them. */
export const gapsOf = words => words.gaps || words.slice(1).map((w, i) => (words[i][1] + w[0]) / 2);
/** The nearest place between two words, or the start or end of the part (minus and plus infinity). */
export function snap(words, t) {
  const all = [[words[0][0], -Infinity], ...gapsOf(words).map(g => [g, g]), [words.at(-1)[1], Infinity]];
  return all.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a)[1];
}

/** Hear `take` from one film time to another. */
export function put(c, from, to, take) {
  if (!(to > from)) return c;
  const list = pieces(c), out = [
    ...list.filter(p => p.from < from).map(p => ({ ...p, to: Math.min(p.to, from) })),
    { take, from, to, fresh: true },
    ...list.filter(p => p.to > to).map(p => ({ ...p, from: Math.max(p.from, to) }))];
  return build(out.filter((p, i) => {                      // the new piece grows together with a neighbour of the same take
    const before = out[i - 1];
    if (before && before.take === p.take && (before.fresh || p.fresh)) { p.from = before.from; p.fresh = true; before.gone = true; }
    return true;
  }).filter(p => !p.gone));
}
const build = list => ({ cuts: list.slice(1).map(p => p.from), takes: list.map(p => p.take) });

/** A cut without a change of take, so that one side can be changed later. */
export const split = (c, t) => !Number.isFinite(t) || c.cuts.includes(t) ? c
  : build(pieces(c).flatMap(p => p.from < t && t < p.to ? [{ ...p, to: t }, { ...p, from: t }] : [p]));
/** Moves a cut. Pushed over a neighbour, it covers the piece between. */
export function move(c, i, t) {
  if (Number.isNaN(t) || t === c.cuts[i]) return c;
  if (t > (c.cuts[i - 1] ?? -Infinity) && t < (c.cuts[i + 1] ?? Infinity)) return { ...c, cuts: c.cuts.map((x, k) => k === i ? t : x) };
  return t > c.cuts[i] ? put(c, c.cuts[i - 1] ?? -Infinity, t, c.takes[i]) : put(c, t, c.cuts[i + 1] ?? Infinity, c.takes[i + 1]);      // over a neighbour: its piece is covered
}
/** Removes a cut: the piece before it goes on. */
export const heal = (c, i) => ({ cuts: c.cuts.filter((_, k) => k !== i), takes: c.takes.filter((_, k) => k !== i + 1) });
/** After takes were deleted: their pieces go to `other`. */
export function without(c, exists, other) {
  if (!c || c.takes.length !== c.cuts.length + 1 || !c.cuts.every((x, i) => Number.isFinite(x) && (!i || x > c.cuts[i - 1]))) return null;
  if (c.takes.every(exists)) return c;
  if (!other) return null;
  const takes = c.takes.map(t => exists(t) ? t : other), list = pieces({ ...c, takes });
  return build(list.filter((p, i) => !i || p.take !== list[i - 1].take));
}

/** Undo and redo. States are never changed, only replaced. */
export class History {
  constructor(most = 200) { this.most = most; this.past = []; this.next = []; }
  add(before) { this.past.push(before); if (this.past.length > this.most) this.past.shift(); this.next = []; }
  undo(now) { if (!this.past.length) return now; this.next.push(now); return this.past.pop(); }
  redo(now) { if (!this.next.length) return now; this.past.push(now); return this.next.pop(); }
}

/* ---------- Two clocks ---------- */

/** Points that tie film time to take time: start and end of each word. */
export function ties(filmWords, takeWords) {
  const out = [];
  const add = (x, y) => { const l = out.at(-1); if (!l || (x > l[0] + 1e-4 && y > l[1] + 1e-4)) out.push([x, y]); };
  filmWords.forEach(([a, z], i) => { add(a, takeWords[i][0]); add(z, takeWords[i][1]); });
  return out;
}
const along = (points, x, from, to) => {
  let k = 0;
  while (k < points.length - 2 && x >= points[k + 1][from]) k++;
  const p = points[k], q = points[k + 1];
  if (!q || x < points[0][from]) return points[0][to] + x - points[0][from];          // outside the words both clocks run alike
  if (x > points.at(-1)[from]) return points.at(-1)[to] + x - points.at(-1)[from];
  return p[to] + (x - p[from]) * (q[to] - p[to]) / (q[from] - p[from]);
};
export const toTake = (points, film) => along(points, film, 0, 1);
export const toFilm = (points, t) => along(points, t, 1, 0);

/** The quietest moment near t: a cut there is not heard. */
export function quiet(x, t, near = NEAR) {
  const w = Math.round(FADE * RATE), hop = 48, a = Math.max(0, Math.round((t - near) * RATE)), z = Math.min(x.length - w, Math.round((t + near) * RATE));
  let best = Infinity, at = Math.round(t * RATE);
  for (let i = a; i <= z; i += hop) {
    let sum = 0;
    for (let k = i; k < i + w; k += 3) sum += x[k] * x[k];
    sum *= 1 + 0.5 * Math.abs(i + w / 2 - t * RATE) / (near * RATE);                 // of equal places the nearest
    if (sum < best) { best = sum; at = i + (w >> 1); }
  }
  return Math.max(0, Math.min(x.length, at)) / RATE;
}

/* ---------- The sound ---------- */

/**
 * One take made from the pieces, with a crossfade at each cut.
 * takes: Map id -> {samples, speech: [from, to], points, film: film words, words: times in the take}
 * Returns samples, speech, words [[from, to, word]], points (film time to result time) and the pieces with their times.
 */
export function render(c, takes) {
  const list = pieces(c).map(p => ({ ...p, t: takes.get(p.take) })), f = Math.round(FADE * RATE), h = f >> 1;
  list.forEach((p, i) => {
    const { samples: x, points } = p.t, cut = film => Math.round(quiet(x, toTake(points, film)) * RATE);
    p.a = i ? Math.min(cut(p.from), x.length - 2 * f) : 0;
    p.z = i + 1 < list.length ? cut(p.to) : x.length;
    p.a = Math.max(0, p.a); p.z = Math.min(x.length, Math.max(p.z, p.a + 2 * f));    // a piece is never shorter than its fades
  });
  const out = new Float32Array(list.reduce((n, p) => n + p.z - p.a, 0)), words = [];
  let at = 0;
  list.forEach((p, i) => {
    const { samples: x, film, words: times } = p.t, last = i + 1 === list.length, from = i ? -h : 0, to = p.z - p.a + (last ? 0 : h);
    for (let k = from; k < to; k++) {
      let g = 1;                                           // both sides together keep the same loudness
      if (i && k < h) g = Math.sin((k + h) / f * Math.PI / 2);
      if (!last && k >= p.z - p.a - h) g *= Math.cos((k - (p.z - p.a - h)) / f * Math.PI / 2);
      const s = x[p.a + k];
      if (s !== undefined && at + k >= 0 && at + k < out.length) out[at + k] += s * g;
    }
    p.at = at; p.first = words.length;
    film.forEach(([a, z, w], n) => {
      const mid = (a + z) / 2;
      if (mid < p.from || mid >= p.to) return;
      const put = v => Math.max(0, Math.min(p.z - p.a, v * RATE - p.a)) / RATE + at / RATE, s = put(times[n][0]);
      words.push([s, Math.max(s + 0.01, put(times[n][1])), w, a, z]);
    });
    p.count = words.length - p.first;
    at += p.z - p.a;
  });
  const end = list.at(-1), s0 = Math.min(list[0].t.speech[0], (list[0].z - 1) / RATE);
  return { samples: out, speech: [s0, Math.max(s0 + 0.05, (end.at - end.a) / RATE + end.t.speech[1])],
    words: words.map(([a, z, w]) => [a, z, w]), film: words.map(w => (w[3] + w[4]) / 2), points: ties(words.map(w => [w[3], w[4]]), words),
    pieces: list.map(p => ({ take: p.take, from: p.a / RATE, to: p.z / RATE, at: p.at / RATE, first: p.first, count: p.count })) };
}
