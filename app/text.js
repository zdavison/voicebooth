// Words, phrases and their times.
import { parse } from './stress.js?v=14';
const clean = w => w.toLowerCase().replace(/\u2019/g, "'").replace(/[^\p{L}\p{N}']/gu, '');
export const pause = w => /[.!?:]["'\u201d\u2019)]*$/.test(w) ? 5 : /[,;]["'\u201d\u2019)]*$/.test(w) ? 3 : 0;
export const weigh = w => clean(w).length + 2;
export const split = text => text.trim().split(/\s+/).filter(Boolean);
export const tidy = text => split(text).join(' ');

function guessPhrases(words) {
  const cuts = [0];
  words.forEach((w, i) => { if (pause(w) && i + 1 < words.length) cuts.push(i + 1); });
  return shorten(cuts, words.length, 9);
}
/** Splits phrases of more than `most` words into even parts. */
function shorten(starts, count, most) {
  return starts.flatMap((a, i) => {
    const n = (starts[i + 1] ?? count) - a, parts = Math.ceil(n / most);
    return Array.from({ length: parts }, (_, k) => a + Math.round(n * k / parts));
  });
}

/** Rough blocks for a plain script: the text is spread over the whole video by its length. */
export function roughBlocks(script, length) {
  const read = script.replace(/\r/g, '').split(/\n\s*\n/).map(parse).filter(x => x.text), texts = read.map(x => x.text);
  const LEAD = 0.6, GAP = 0.55, blocks = texts.map(split);
  const load = b => b.reduce((n, w) => n + weigh(w) + pause(w), 0);
  const room = length - 2 * LEAD - GAP * (blocks.length - 1);
  if (!blocks.length || room < 1) return null;
  const unit = room / blocks.reduce((n, b) => n + load(b), 0);
  let t = LEAD;
  return blocks.map((words, i) => {
    const timed = words.map(w => { const a = t; t += weigh(w) * unit; const x = [a, t, w]; t += pause(w) * unit; return x; });
    t = timed.at(-1)[1] + GAP;
    return { text: texts[i], hint: '', say: [], words: timed, phrases: guessPhrases(words), breaths: [], stress: read[i].stress };
  });
}

/** Pairs of equal words in two lists, longest common order. */
function pairs(a, b) {
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = new Map();
  for (let i = 0, j = 0; i < a.length && j < b.length;)
    if (a[i] === b[j]) out.set(j++, i++); else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  return out;                                              // index in b -> index in a
}

/* ---------- Other words in the same time ----------
   A part keeps its phrases while its words change: `lines` holds one text for each phrase of the first script, '' if it was taken out.
   Each phrase has a window of film time that ends in the middle of the pause after it. The windows never move, so a take with
   the old words and a take with the new ones can still be cut together between two phrases. */

export const linesOf = b => b.lines || phraseList(b).map(p => p.text);
/** The window of a phrase of the first script. */
export function windowOf(first, k) {
  const w = first.words, edge = n => (w[first.phrases[n] - 1][1] + w[first.phrases[n]][0]) / 2;
  return [k ? edge(k) : -Infinity, k + 1 < first.phrases.length ? edge(k + 1) : Infinity];
}
/** Are these the same words? Commas and capitals do not count. */
export const alike = (a, b) => a === b || split(a).map(clean).filter(Boolean).join(' ') === split(b).map(clean).filter(Boolean).join(' ');

/** Which phrase does each word of a new text belong to? Words that stayed say it; the words between go to the phrases of the words they replace. */
export function spread(block, text) {
  const old = block.words.map(w => clean(w[2])), now = split(text), same = pairs(old, now.map(clean));
  const home = i => block.phrases.filter(p => p <= i).length - 1, out = block.phrases.map(() => []);
  for (let j = 0; j < now.length;) {
    if (same.has(j)) { out[home(same.get(j))].push(now[j++]); continue; }
    let z = j; while (z < now.length && !same.has(z)) z++;
    const a = j ? same.get(j - 1) + 1 : 0, b = z < now.length ? same.get(z) : old.length, n = z - j, gone = b - a;
    for (let k = 0; k < n; k++) out[home(gone ? a + Math.floor(k * gone / n) : j ? a - 1 : b)].push(now[j + k]);
    j = z;
  }
  return out.map(l => l.join(' '));
}

/** The stressed words of each phrase, counted from its start. */
export const marksOf = b => linesOf(b).map((_, k) => { const mine = b.phrases.map((_, i) => i).filter(i => homeOf(b, i) === k); if (!mine.length) return []; const from = b.phrases[mine[0]], to = b.phrases[mine.at(-1) + 1] ?? b.words.length; return b.stress.filter(i => i >= from && i < to).map(i => i - from); });
/** The block with these lines. Phrases that did not change keep their times exactly. marks: stressed words of a phrase where the reader has set them, else null. */
export function relay(block, lines, marks) {
  const home = phraseList(block), used = lines.map((t, k) => k).filter(k => lines[k]);
  if (!used.length || lines.every((t, k) => t === home[k].text && (!marks?.[k] || String(marks[k]) === String(marksOf(block)[k])))) return block;
  const words = [], phrases = [], of = [], breaths = [], stress = [], gaps = [];
  used.forEach((k, q) => {
    const h = home[k], next = home[k + 1], now = split(lines[k]), at = words.length, last = q === used.length - 1;
    const start = q ? h.start : home[0].start, old = block.words.slice(h.from, h.to);
    if (q) gaps.push(windowOf(block, k)[0]);
    if (lines[k] === h.text && start === h.start && (!last || !next)) { words.push(...old); phrases.push(at); of.push(k); for (let i = h.from; i < h.to; i++) { if (block.breaths.includes(i)) breaths.push(at + i - h.from); if (block.stress.includes(i)) stress.push(at + i - h.from); } }
    else {
      const same = pairs(old.map(w => clean(w[2])), now.map(clean)), pace = old.reduce((n, w) => n + w[1] - w[0], 0) / old.reduce((n, w) => n + weigh(w[2]), 0);
      let t = 0;
      const loose = now.map((w, j) => {                    // words that stay keep their own pace
        const i = same.get(j);
        if (j && i > 0 && same.get(j - 1) === i - 1) t += Math.max(0, old[i][0] - old[i - 1][1]); else if (j) t += pause(now[j - 1]) * pace;
        const a = t;
        t += i === undefined ? weigh(w) * pace : old[i][1] - old[i][0];
        return [a, t, w];
      });
      // Longer words may use most of the first half of the pause after them. The last phrase ends where the part ends.
      const room = last ? home.at(-1).end - start : h.end + (next.start - h.end) * 0.4 - start, scale = last ? room / t : Math.min(1, room / t);
      words.push(...loose.map(([a, z, w]) => [start + a * scale, start + z * scale, w]));
      const parts = shorten([0], now.length, 9);
      phrases.push(...parts.map(p => p + at)); of.push(...parts.map(() => k));
      now.forEach((_, j) => { if (!same.has(j)) return; const i = same.get(j) + h.from; if (block.breaths.includes(i)) breaths.push(at + j); if (block.stress.includes(i)) stress.push(at + j); });
      if (block.breaths.includes(h.from) && !breaths.includes(at)) breaths.push(at);
    }
    if (marks?.[k]) stress.splice(0, Infinity, ...stress.filter(i => i < at), ...marks[k].filter(i => i >= 0 && i < now.length).map(i => i + at));
    for (let i = at + 1; i < words.length; i++) gaps.push((words[i - 1][1] + words[i][0]) / 2);
  });
  breaths.sort((a, b) => a - b);
  words.gaps = gaps;                                       // between phrases it is the edge of the window
  return { ...block, text: words.map(w => w[2]).join(' '), lines, marks, words, phrases, of, breaths, stress };
}
export const reword = (block, text) => text === block.text ? block : relay(block, spread(block, text));
/** The phrase of the first script that a shown phrase belongs to. */
export const homeOf = (b, k) => b.of ? b.of[k] : k;

export const phraseList = b => b.phrases.map((from, i) => {
  const to = b.phrases[i + 1] ?? b.words.length;
  return { from, to, start: b.words[from][0], end: b.words[to - 1][1], text: b.words.slice(from, to).map(w => w[2]).join(' ') };
});

/** A short name for a text, to find its takes again. */
export function keyOf(text) {
  let h = 0xcbf29ce484222325n;
  for (const c of new TextEncoder().encode(text)) h = BigInt.asUintN(64, (h ^ BigInt(c)) * 0x100000001b3n);
  return h.toString(36);
}
