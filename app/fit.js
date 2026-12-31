// How long do words take to say? Syllables, letters and pauses together; numbers count as they are spoken. Made for English.
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const ORDER = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const SIGNS = { '%': 'percent', '&': 'and', '+': 'plus', '=': 'equals', '@': 'at', '$': 'dollars', '\u20ac': 'euros', '\u00a3': 'pounds', '\u00b0': 'degrees' };

/** A whole number in words. */
export function cardinal(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + cardinal(n % 100) : '');
  for (const [size, name] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']])
    if (n >= size) return cardinal(Math.floor(n / size)) + ' ' + name + (n % size ? (n % size < 100 ? ' and ' : ' ') + cardinal(n % size) : '');
}
function year(n) {
  const a = Math.floor(n / 100), b = n % 100;
  if (n >= 2000 && n < 2010) return cardinal(n);
  return cardinal(a) + ' ' + (b === 0 ? 'hundred' : b < 10 ? 'oh ' + ONES[b] : cardinal(b));
}
const last = (text, f) => text.replace(/[a-z]+$/, f);
const several = text => last(text, w => /y$/.test(w) ? w.slice(0, -1) + 'ies' : /x$/.test(w) ? w + 'es' : w + 's');
const nth = text => last(text, w => ORDER[w] || (/y$/.test(w) ? w.slice(0, -1) + 'ieth' : w + 'th'));

/** One written word as it is spoken: "1940s" is "nineteen forties". */
export function spoken(word) {
  let w = word.replace(/\u2019/g, "'");
  const money = /^[$\u20ac\u00a3](?=\d)/.exec(w)?.[0];
  if (money) w = w.slice(1) + ' ' + SIGNS[money];
  w = w.replace(/\d[\d,]*(\.\d+)?(st|nd|rd|th|'?s)?(?![\d])/g, (all, part, end) => {
    const digits = all.match(/^[\d,]*/)[0].replace(/,+$/, ''), n = Number(digits.replace(/,/g, '')), plain = /^\d{4}$/.test(digits);
    if (!Number.isFinite(n) || n >= 1e12 || /^0\d/.test(digits)) return ' ' + digits.replace(/\D/g, '').split('').map(d => ONES[d]).join(' ') + ' ';
    let text = plain && !part && n >= 1100 && n < 2100 ? year(n) : cardinal(n);
    if (part) text += ' point ' + part.slice(1).split('').map(d => ONES[d]).join(' ');
    if (/s$/.test(end || '') && end !== 'st') text = several(text); else if (end) text = nth(text);
    return ' ' + text + ' ';
  });
  w = w.replace(/[%&+=@$\u20ac\u00a3\u00b0]/g, s => ' ' + SIGNS[s] + ' ');
  // Capitals without a vowel, or up to three of them, are read as letters.
  return w.split(/[\s/\u2013-]+/).map(x => x.replace(/[^\p{L}\p{N}']/gu, '')).filter(Boolean)
    .flatMap(x => /^\p{Lu}{2,3}$/u.test(x) || /^[B-DF-HJ-NP-TV-XZ]{2,5}$/.test(x) ? x.split('').map(l => l === 'W' ? 'doubleyou' : l.toLowerCase() + '.') : [x.toLowerCase()]).join(' ');
}

const ODD = { ninety: 2, hundred: 2, sacred: 2, naked: 2, wicked: 2, hatred: 2, forever: 3, pineapple: 3, people: 2, every: 2, business: 2, evening: 2, different: 2, several: 2, camera: 2, chocolate: 2, vegetable: 3, vegetables: 3, once: 1, someone: 2, something: 2, sometimes: 2, somewhere: 2, area: 3, idea: 3, being: 2, seeing: 2, doing: 2, going: 2, science: 2, quiet: 2, poem: 2, lion: 2, giant: 2, create: 2, created: 3, usually: 4, actually: 4, really: 2, real: 1, maybe: 2, whole: 1, eye: 1, eyes: 1, queue: 1, the: 1, recipe: 3, beloved: 3, doubleyou: 3, cafe: 2, quietly: 3, does: 1, goes: 1, shoes: 1, treaty: 2, wednesday: 2, rhythm: 2, soldier: 2, soldiers: 2, diet: 2, client: 2, clients: 2 };
/** Syllables of one spoken word. */
export function syllables(word) {
  const w = word.toLowerCase().replace(/'/g, '');
  if (/^.\.$/.test(w)) return 1;
  if (Object.hasOwn(ODD, w)) return ODD[w];
  let x = w.normalize('NFD').replace(/\p{M}/gu, '').replace(/^y(?=[aeiou])/, 'j').replace(/^every/, 'evry');
  if (w === w.normalize('NFD') && /^[a-z]+$/.test(w)) {    // silent letters of English, only for words without accents
    x = x.replace(/^(some|fore|there|where|here|more|like|life|time|home|house|made|make|side|fire|wire)(?=[a-z]{2})/, m => m.slice(0, -1));
    x = x.replace(/^(nine|white|grape|base|ware|pine|face|space|stone|smoke|cake|safe|bone|nose|name|game|gate|love|note|state|store|shore|whole|wave|knife|cheese|horse|house|race|lake|snake)(?=[bcdfghjklmpqstvwz][a-z])/, m => m.slice(0, -1));
    x = x.replace(/([^aeiouy])e(?=(ly|ful|fully|less|ness|ment|ments)$)/, '$1');
    x = x.replace(/gue(?=s?$)/, 'g').replace(/que(?=s?$)/, 'k');
    if (!/([^aeiouyl]l|[tb]r)es?$/.test(x)) {
      if (/[^aeiouy]es$/.test(x) && !/([sxzcg]|[cs]h)es$/.test(x)) x = x.slice(0, -2) + 's';
      else if (/[^td]ed$/.test(x)) x = x.slice(0, -2) + 'd';
      else if (/[aeiouy].*[^aeiouy]e$/.test(x)) x = x.slice(0, -1);
    }
  }
  const more = x.match(/(?<![ctsgx]|ll|ni)i[ao]|(?<!q)uie|iu|eum$|eo$|^geo|^neo|oe(?=[mt])|ea(?=tre?)|[^qg]ua(?=[lrt])|uou|[aeiouy]ing|yi(?!n)|ie(?=t[^s]|r$)/g)?.length || 0;
  return Math.max(1, (x.match(/[aeiouy\u0430\u0435\u0438\u043e\u0443\u044b\u044d\u044e\u044f\u0454\u0456\u03b1\u03b5\u03b7\u03b9\u03bf\u03c5\u03c9]+/g) || []).length + more);
}

/** What a stretch of words costs, in the parts of the estimate. */
export function measure(words) {
  let syl = 0, letters = 0, count = 0, pauses = 0;
  words.forEach((word, i) => {
    for (const s of spoken(word).split(' ').filter(Boolean)) { syl += syllables(s); letters += s.replace(/[.']/g, '').length; count++; }
    if (i + 1 < words.length) pauses += /[.!?:]["'\u201d\u2019)]*$/.test(word) ? 1 : /[,;]["'\u201d\u2019)]*$|^[\u2013\u2014-]$/.test(word) ? 0.5 : 0;
  });
  return { syl, letters, count, pauses };
}

/* ---------- Does it fit? ---------- */

// Weights and average pace were measured on 332 phrases of four computer voices; see README.
export const cost = words => { const m = measure(words); return m.count ? 0.5 * m.syl + 0.7 * m.letters + 0.5 : 0; };
export const AVERAGE = 0.07;                              // seconds for one unit of cost
const USE = 0.6;                                           // how much of the pause after a phrase its words may take
const list = text => text.split(/\s+/).filter(Boolean), sum = a => a.reduce((x, y) => x + y, 0);
/** How much of two texts is the same, 0 to 1. */
export function share(a, b) {
  if (a === b) return 1;
  const bare = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), rest = list(a).map(bare), kept = list(b).filter(w => { const i = rest.indexOf(bare(w)); if (i < 0) return false; rest.splice(i, 1); return true; });
  return Math.min(1, cost(kept) / Math.max(cost(list(a)), cost(list(b)), 0.01));
}
/** What is shown. The state follows from the rounded seconds on the screen, so that the two never disagree. */
export function verdict(need, slot) {
  const round = x => Math.round(x * 10) / 10, a = round(need), b = Math.max(0.1, round(slot)), ratio = a / b;
  return { need: a, slot: b, ratio, state: a <= b ? 'fits' : ratio <= 1.2 + 1e-9 ? 'tight' : 'long' };
}
/**
 * film: [{text, length, pause}] for each phrase of the first script, in seconds of the film. lines: the texts now.
 * heard: [{k, text, length, pause, used}], this phrase in the takes. others: [{text, length}], everything else this speaker has said.
 * sure: the film times come from a voice. fixed: the film cannot stretch.
 * The time there is does not depend on the new words. Returns the verdict and the syllables for each phrase, and the verdict for the whole part.
 */
export function judge({ film, lines, heard = [], others = [], sure = true, fixed = false }) {
  const all = [...heard, ...others].filter(x => x.length > 0.05), units = x => sum(x.map(y => cost(list(y.text))));
  const filmPace = sum(film.map(x => x.length)) / units(film), pace = all.length ? sum(all.map(x => x.length)) / units(all) : sure ? filmPace : AVERAGE;
  const tempo = all.length && sure ? pace / filmPace : 1;  // this speaker beside the guide
  const phrases = film.map((f, k) => {
    const text = lines[k], known = heard.filter(x => x.k === k), was = known.filter(x => x.text === f.text), first = was.find(x => x.used) || was.at(-1);
    const slot = fixed || !first ? (f.length + USE * f.pause) * (fixed ? 1 : tempo) : first.length + USE * Math.max(0, first.pause);
    // The same phrase, or one like it, was said before: its time counts as far as the words are the same.
    const like = [...(first ? [first] : []), ...known, ...(sure && !first ? [{ text: f.text, length: f.length * tempo }] : [])].map(x => ({ ...x, s: share(x.text, text) })).sort((a, b) => b.s - a.s || !!b.used - !!a.used)[0];
    const c = cost(list(text)), own = like ? like.length / cost(list(like.text)) : pace, s = like ? like.s : 0;
    return { need: c * (own * s + pace * (1 - s)), slot, syl: measure(list(text)).syl, was: measure(list(f.text)).syl };
  });
  const total = f => sum(phrases.map(f));
  return { phrases: phrases.map(p => ({ ...p, ...verdict(p.need, p.slot) })), part: verdict(total(p => p.need), total(p => p.slot)) };
}
