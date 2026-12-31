// Words, phrases and their times.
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
  const texts = script.replace(/\r/g, '').split(/\n\s*\n/).map(tidy).filter(Boolean);
  const LEAD = 0.6, GAP = 0.55, blocks = texts.map(split);
  const load = b => b.reduce((n, w) => n + weigh(w) + pause(w), 0);
  const room = length - 2 * LEAD - GAP * (blocks.length - 1);
  if (!blocks.length || room < 1) return null;
  const unit = room / blocks.reduce((n, b) => n + load(b), 0);
  let t = LEAD;
  return blocks.map((words, i) => {
    const timed = words.map(w => { const a = t; t += weigh(w) * unit; const x = [a, t, w]; t += pause(w) * unit; return x; });
    t = timed.at(-1)[1] + GAP;
    return { text: texts[i], hint: '', say: [], words: timed, phrases: guessPhrases(words), breaths: [], stress: [] };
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

/** The block with other words, in the same stretch of time. Words that stay keep their own pace. */
export function reword(block, text) {
  if (text === block.text) return block;
  const old = block.words, now = split(text), first = old[0][0], last = old.at(-1)[1];
  const same = pairs(old.map(w => clean(w[2])), now.map(clean));
  const pace = old.reduce((n, w) => n + w[1] - w[0], 0) / old.reduce((n, w) => n + weigh(w[2]), 0);
  let t = 0;
  const loose = now.map((w, j) => {
    const i = same.get(j);
    if (j && i > 0 && same.get(j - 1) === i - 1) t += Math.max(0, old[i][0] - old[i - 1][1]);
    else if (j) t += pause(now[j - 1]) * pace;
    const a = t;
    t += i === undefined ? weigh(w) * pace : old[i][1] - old[i][0];
    return [a, t, w];
  });
  const scale = (last - first) / t;
  const words = loose.map(([a, b, w]) => [first + a * scale, first + b * scale, w]);
  const moved = list => now.map((_, j) => j).filter(j => same.has(j) && list.includes(same.get(j)));
  // A phrase starts where its first word is now, or at the next word that is still there.
  const phraseOf = i => block.phrases.filter(p => p <= i).length;
  const phrases = [0];
  let current = same.size ? phraseOf(same.get(Math.min(...same.keys()))) : 0;
  for (let j = 1; j < now.length; j++) if (same.has(j)) {
    const p = phraseOf(same.get(j));
    if (p !== current) { phrases.push(j); current = p; }
  }
  return { ...block, text, words, phrases: same.size ? shorten(phrases, now.length, 9) : guessPhrases(now),
    breaths: moved(block.breaths), stress: moved(block.stress) };
}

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
