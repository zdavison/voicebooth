import { readZip, writeZip } from './zip.js?v=15';
import { RATE, encodeWav, decodeWav, analyse, join } from './sound.js?v=15';
import { tidy, split as wordsIn, roughBlocks, reword, relay, spread, linesOf, marksOf, windowOf, homeOf, alike, phraseList, keyOf } from './text.js?v=15';
import { judge } from './fit.js?v=15';
import { parse, write, toggle } from './stress.js?v=15';
import { Ear } from './voice.js?v=15';
import { align } from './align.js?v=15';
import { match } from './match.js?v=15';
import { whole, without, pieces, render, ties, toTake, toFilm, put, move, split, snap, takeAt, same, gapsOf, History } from './comp.js?v=15';
import { Wave } from './wave.js?v=15';
import { Tracks } from './tracks.js?v=15';
import * as store from './store.js?v=15';
import { Mic, IOS, PHONE, APPLE, soundFor } from './mic.js?v=15';
import { Rack, DEFAULTS, clean, numbers } from './fx.js?v=15';
import { Player, seek } from './player.js?v=15';

// Right after an update a browser may still hold the old index.html and run it with this new program. Then the page is loaded fresh, once.
const VERSION = '15';
if (new URL(import.meta.url).searchParams.get('v') !== VERSION) {
  let tried; try { tried = sessionStorage.fresh; sessionStorage.fresh = VERSION; } catch { tried = VERSION; }
  if (tried !== VERSION) { await fetch(location.pathname, { cache: 'reload' }).catch(() => {}); location.reload(); await new Promise(() => {}); }
}

const $ = id => document.getElementById(id);
const LEAD = 0.5;          // seconds of film before the first word of a block
const PRE = 0.5;           // seconds of sound kept from before the first word
const body = document.body, booth = $('booth'), video = $('video');
const mic = new Mic(), player = new Player(video);

let project = null;        // {id, title, guide, length, blocks: [{key, first, now, takes, chosen}]}
let current = 0;           // block on screen
let state = 'idle';        // idle | wait (for the voice) | rec | guide | take | film | busy
let speed = 1, hear = false, url = '', guideTrack = null, saving = true, lock = null;
let session = null;        // what is being recorded or shown now
let asked = false;         // the browser was asked to keep the takes
let warning = '';          // what the browser says about keeping takes, shown once after a take
let tip = '';              // about the microphone, shown after a take
let armed = false;         // the user has turned the microphone on; it may sleep between takes
let selection = null;      // {from, to}: film time inside the current part
let head = 0;              // where the playhead stands, in film time
let hearing = false;       // the guide voice is heard instead of the result
let comping = false;       // phone: the screen with all takes is open
let filmView = false, snapping = true;
let fx = { ...DEFAULTS }, fxFault = '';                    // the voice effects of this project
const rack = new Rack();
let guideWave = null, live = null, spans = [], drawn = '';
let history_ = new History();
const LONGEST = 300;       // seconds; a forgotten recording stops here
const TIP = 'Your takes are only on this device. Send them when you finish.';

const node = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const secs = s => s.toFixed(1) + ' s';
const block = () => project.blocks[current];
const done = b => !!(chosen(b) || mixed(b));
const soundOf = async t => t.wav ?? await store.get('sounds', t.id);
const chosen = b => b.takes.find(t => t.id === b.chosen) || null;
/** A result made from more than one take. Null: the chosen take is heard whole. */
const mixed = b => b.comp && b.comp.takes.length > 1 ? b.comp : null;
const wait = ms => new Promise(r => setTimeout(r, ms));
/** The words and times that belong to a take. */
const wordsOf = (b, take) => {
  if (!take) return b.now;
  const old = shown.get(take);
  if (old?.text === take.text) return old.value;
  let value;
  if (take.only === undefined) value = take.lines?.length === b.first.phrases.length ? relay(b.first, take.lines) : reword(b.first, take.text);
  else {                                                   // a take of one phrase: only its words
    const all = relay(b.first, linesOf(b.first).map((x, k) => k === take.only ? take.text : x)), mine = all.phrases.map((_, i) => i).filter(i => homeOf(all, i) === take.only);
    const from = all.phrases[mine[0]], to = all.phrases[mine.at(-1) + 1] ?? all.words.length, move = list => list.filter(i => i >= from && i < to).map(i => i - from);
    value = { ...all, text: take.text, words: all.words.slice(from, to), phrases: mine.map(i => all.phrases[i] - from), of: mine.map(() => take.only), breaths: move(all.breaths), stress: move(all.stress) };
  }
  shown.set(take, { text: take.text, value });
  return value;
};
const shown = new WeakMap();
/** The text of each phrase in a take. A take of one phrase has only that one. */
const linesIn = (b, t) => t.only === undefined ? linesOf(wordsOf(b, t)) : Object.assign([], { [t.only]: t.text });
/** The phrases (numbers in the first script) where a take has other words than the script now. */
const stale = (b, t) => { const now = linesOf(b.now); return linesIn(b, t).flatMap((x, k) => alike(x, now[k]) ? [] : [k]); };
const mid = (b, k) => (b.first.words[b.first.phrases[k]][0] + b.first.words[(b.first.phrases[k + 1] ?? b.first.words.length) - 1][1]) / 2;
/** The phrases that are heard with old words. */
const behind = b => { const c = decision(b); return c ? linesOf(b.now).flatMap((x, k) => { const t = b.takes.find(t => t.id === takeAt(c, mid(b, k))); return t && stale(b, t).includes(k) ? [k] : []; }) : []; };
/** A take of one phrase cannot be heard outside it. */
const allowed = (b, c) => pieces(c).every(p => { const t = b.takes.find(t => t.id === p.take); if (t?.only === undefined) return true; const [from, to] = windowOf(b.first, t.only); return p.from >= from - 1e-6 && p.to <= to + 1e-6; });
const full = t => !t.cut && t.only === undefined;
const planned = b => b.first.words.at(-1)[1] - b.first.words[0][0];
const gapBefore = i => i ? Math.max(0.1, project.blocks[i].first.words[0][0] - project.blocks[i - 1].first.words.at(-1)[1]) : project.blocks[0].first.words[0][0];
const tail = () => Math.max(0.3, project.length - project.blocks.at(-1).first.words.at(-1)[1]);
/** The part of the film that belongs to a block. */
function clip(i) {
  const b = project.blocks[i], next = project.blocks[i + 1];
  return [Math.max(0, b.first.words[0][0] - LEAD), next ? next.first.words[0][0] - 0.1 : project.length - 0.05];
}

/* ---------- Opening a project ---------- */

/** `job.off` is set when the user cancels. `job.unsaved` opens without the storage. */
async function loadProject(file, job = {}) {
  let files, p;
  try {
    file = new Blob([await store.within(60000, file.arrayBuffer())]);          // own copy: a phone may remove the picked file later
    files = await readZip(file);
    p = JSON.parse(await (await files.get('project.json')()).text());
  } catch { throw new Error('This is not a voicebooth project file.'); }
  if (p.format !== 'voicebooth-project' || p.version !== 1 || !files.has(p.video) || !p.blocks?.length) throw new Error('This project file has an unknown format.');
  if (p.blocks.some(b => !b.words?.length || b.words.length !== b.text.split(/\s+/).length || !b.phrases?.length)) throw new Error('This project file is damaged.');
  const clipBlob = (await files.get(p.video)()).slice(0, undefined, /\.webm$/i.test(p.video) ? 'video/webm' : 'video/mp4');
  const seen = {};
  const blocks = p.blocks.map(b => {
    const n = seen[b.text] = (seen[b.text] || 0) + 1;
    const first = { hint: '', say: [], breaths: [], stress: [], ...b };
    return { key: keyOf(b.text) + (n > 1 ? '-' + n : ''), first, now: first, takes: [], chosen: null, comp: null, byHand: false, gone: new Map() };
  });
  const next = { ...p, blocks, old: [], file };
  let keep = !job.unsaved, setting = { ...DEFAULTS };
  if (keep) try {
    const [saved, takes] = [await store.get('state', p.id), await store.takesOf(p.id)];
    for (const t of takes.sort((a, b) => a.made - b.made)) { const b = blocks.find(b => b.key === t.block); (b && (t.only === undefined || linesOf(b.first)[t.only] === t.was) ? b.takes : next.old).push(t); }
    for (const b of blocks) {
      const s = saved?.blocks?.[b.key];
      if (s?.text) b.now = s.lines?.length === b.first.phrases.length ? relay(b.first, s.lines, s.marks) : reword(b.first, s.text);
      b.chosen = b.takes.some(t => t.id === s?.chosen) ? s.chosen : b.takes.findLast(full)?.id ?? null;
      b.byHand = !!s?.byHand;
      b.comp = without(s?.comp, id => b.takes.some(t => t.id === id), b.chosen);
    }
    speed = saved?.speed || 1;
    setting = clean(saved?.fx);
    if (typeof saved?.fixed === 'boolean') next.film_fixed = saved.fixed;
  } catch (e) { if (e instanceof store.Blocked) throw e; keep = false; }
  if (job.off) return;
  saving = keep;
  // The words are shown at once. The film, the saving of the file and the question of the browser about storage come after.
  const link = URL.createObjectURL(clipBlob);
  if (url) URL.revokeObjectURL(url);
  url = link;
  guideTrack = guideWave = null;
  selection = null; hearing = comping = filmView = false; history_ = new History(); cache.clear(); rack.clear(); fx = setting; showFx();
  for (const b of blocks) for (const t of b.takes) if (t.wave) t.wave = Object.assign(new Wave(0), t.wave);
  project = next;
  project.videoBlob = clipBlob;
  body.dataset.view = 'booth';
  $('title').textContent = p.title;
  document.title = p.title + ' | voicebooth';
  current = Math.max(0, blocks.findIndex(b => !done(b)));
  if (!history.state?.booth) history.pushState({ booth: true }, '');
  try { if (saving) sessionStorage.voicebooth = p.id; } catch {}
  store.safety(false).then(t => { warning = t; });
  say(saving ? '' : 'Takes cannot be stored here. Send them before you close the page.');
  show();
  video.onloadedmetadata = () => { place(); if (state === 'idle') seek(video, clip(current)[0]); tryFilm(); };
  video.src = link;
  video.load();
  if (saving) store.putProject({ id: p.id, title: p.title, file, opened: Date.now() }).catch(() => { if (project === next) storageFailed(); });
  setTimeout(() => prepare(next), 300);
}

/**
 * Some WebKit builds stop a film of more than about 1 MB after a second when it comes from a blob address.
 * The same bytes in a data address play. The change costs memory, so it is made only when the film breaks.
 */
async function rescue(at) {
  const p = project;
  if (!p || p.rescued) return;
  p.rescued = true;
  const data = await new Promise(ok => { setTimeout(ok, 15000, ''); const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(''); f.readAsDataURL(p.videoBlob); });
  if (project !== p) return;
  if (!data) return noFilm();
  const back = video.currentTime, pace = video.playbackRate;
  await new Promise(ok => { video.addEventListener('loadedmetadata', ok, { once: true }); setTimeout(ok, 4000); video.src = data; video.load(); });
  if (project !== p) return;
  video.playbackRate = pace;
  await seek(video, at ? at() : state === 'idle' ? clip(current)[0] : back);
  if (state === 'rec' || state === 'guide') video.play().catch(() => {});
}
/** Recording works without the film, so the words stay. */
function noFilm() { say('This browser cannot play the video. You can still record.'); }
video.addEventListener('error', () => { if (!project || !video.getAttribute('src')) return; if (project.rescued) noFilm(); else rescue(session?.now); });
/** True when the film should run but has not moved for a second. */
function stuck(me) {
  const now = performance.now(), t = video.currentTime;
  if (t !== me.last || !me.moved) { me.last = t; me.moved = now; }
  return !video.paused && now - me.moved > 1000;
}
/** Safari: look at a late picture once, so that a film that breaks does so now and not during a take. */
async function tryFilm() {
  const p = project;
  if (!APPLE || p.tried || state !== 'idle') return;
  p.tried = true;
  await seek(video, p.length * 0.7);                       // an error here starts the rescue
  if (project === p && state === 'idle' && !video.error && !p.rescued) await seek(video, clip(current)[0]);
}

/** A phone may drop the page while you use another app. It then opens again where you were. */
async function reopen() {
  let id;
  try { id = sessionStorage.voicebooth; delete sessionStorage.voicebooth; } catch {}
  if (!id) return;
  await open(async () => { const p = await store.get('projects', id); if (!p) throw new Error('Open the file again.'); return store.fileOf(p); });
}

let opening = null;
/** Opens what `get` returns. It shows that it works, can be cancelled, and ends with the project or with a message. */
async function open(get, unsaved = false) {
  opening && (opening.off = true);
  const job = opening = { unsaved };
  startError('');
  body.classList.add('loading');
  const slow = setTimeout(() => { $('opening').hidden = false; }, 700);
  try {
    const stopped = new Promise((_, no) => { job.stop = () => { job.off = true; no(null); }; });
    const work = Promise.resolve(typeof get === 'function' ? get() : get).then(f => { if (!job.off) return loadProject(f, job); });
    work.catch(() => {});
    await Promise.race([store.within(90000, work, 'The file did not open in time. Load the page again.'), stopped]);
  } catch (e) {
    job.off = true;
    if (e instanceof store.Blocked) waitForTab(job, get); else if (e) startError(e.message);
  } finally {
    clearTimeout(slow);
    if (opening === job) { body.classList.remove('loading'); $('opening').hidden = true; }
  }
}
/** An older version of the page in another tab holds the storage. Goes on by itself when that tab is closed. */
function waitForTab(job, get) {
  startError('voicebooth is open in another tab. Close that tab to go on. ', ...(get ? [node('button', { textContent: 'Open without saving', onclick: () => open(get, true) })] : []));
  store.unblocked().then(() => { if (opening !== job || body.dataset.view !== 'start') return; startError(''); showRecent(); if (get) open(get); });
}
$('openStop').onclick = () => opening?.stop();
function startError(text, ...extra) { $('startError').hidden = !text; $('startError').replaceChildren(text, ...extra); }

async function showRecent() {
  try {
    const [projects, takes] = [await store.all('projects'), await store.all('takes')];
    $('recent').replaceChildren(...projects.sort((a, b) => b.opened - a.opened).slice(0, 4).map(p => {
      const n = takes.filter(t => t.project === p.id).length;
      return node('li', {}, node('button', { onclick: () => open(store.fileOf(p)) }, node('span', { className: 'name', textContent: p.title }), node('small', { textContent: n === 1 ? '1 take' : n + ' takes' })));
    }));
  } catch (e) { $('recent').replaceChildren(); if (e instanceof store.Blocked && !opening) waitForTab(null, null); }
}

async function saveState() {
  if (!saving) return;
  try {
    await store.put('state', { id: project.id, speed, fixed: !!project.film_fixed, fx, blocks: Object.fromEntries(project.blocks.map(b =>
      [b.key, { text: b.now === b.first ? null : b.now.text, lines: b.now.lines, marks: b.now.marks || undefined, chosen: b.chosen, comp: b.comp || undefined, byHand: b.byHand }])) });
  } catch { storageFailed(); }
}
function storageFailed() { saving = false; say('The browser could not store this. Send your takes before you close the page.'); }

/* ---------- The screen ---------- */

function setState(s) {
  state = body.dataset.state = s;
  if (s === 'idle' || s === 'busy') delete body.dataset.stage; else body.dataset.stage = '';
  $('level').textContent = '';
  buttons();
  if (project && mode() !== drawn) { place(); redraw(); }
}
function say(text, ...extra) {
  $('message').replaceChildren(text, ...extra);
  $('message').hidden = !text;
  place();
}
/** The take that Play plays: the one in the film, else the newest. */
const best = b => chosen(b) || b.takes.at(-1);
/** The next part without a take, or -1. */
const open_ = () => { const after = project.blocks.findIndex((b, i) => i > current && !done(b)); return after < 0 ? project.blocks.findIndex(b => !done(b)) : after; };

/** An icon of index.html, a word, or both. */
function dress(e, icon, word = '') {
  const kids = [];
  if (icon) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + icon); s.setAttribute('aria-hidden', 'true'); s.append(u); kids.push(s); }
  e.replaceChildren(...kids, ...(word ? [word] : []));
  return e;
}
function buttons() {
  body.dataset.mic = mic.on || armed ? 'on' : 'off';
  body.dataset.asleep = String(armed && !mic.on);
  if (!project) return;
  const on = wide.matches, idle = state === 'idle', b = block(), more = session?.all && current + 1 < project.blocks.length, n = b.takes.length, film = state === 'film';
  const running = player.playing && !player.paused || session?.starting;
  const [does, name] = state === 'rec' ? ['stop', 'Stop'] : state === 'wait' ? ['begin', 'Start now'] : state === 'take' || state === 'guide' ? ['halt', 'Stop']
    : film ? (running ? ['pause', 'Pause'] : ['play', 'Play']) : ['record', n ? 'Record again' : 'Record'];
  const main = $('record');
  main.dataset.does = does;
  main.setAttribute('aria-label', name);
  main.querySelector('use').setAttribute('href', '#i-' + (does === 'halt' ? 'stop' : does === 'begin' ? 'record' : does));
  main.title = name + (on ? does === 'halt' ? ' (Esc)' : ' (Space)' : '');
  $('recordText').textContent = state === 'wait' ? 'Speak' : '';
  main.disabled = state === 'busy';
  /** what: '' or [icon, name, key, word]. A word instead of the icon where a mistake would hurt or no icon is known. */
  const put = (e, what, off = false) => { e.hidden = !what; e.disabled = off; if (!what) return; const [icon, name, key, word] = what; dress(e, icon, word || ''); e.setAttribute('aria-label', name); e.title = on && key ? `${name} (${key})` : name; };
  const taking = state === 'rec' || state === 'wait';
  put($('listen'), film ? ['close', 'Close', 'Esc'] : state === 'wait' || (taking && on) ? (state === 'wait' ? ['close', 'Cancel', 'Esc'] : ['', 'Discard', 'Esc', 'Discard']) : on || (idle && (n || project.guide)) ? (n || !project.guide ? ['play', 'Play', 'P'] : ['', 'Example', 'P', 'Example']) : '', on && !film && !taking && !(idle && (n || project.guide)));
  const last = project.blocks.every(done);
  const send = [canShare() ? 'share' : 'save', sendWord(), 'S'], next = ['next', 'Next part', state === 'rec' ? 'Space' : 'Down'];
  put($('next'), film ? send : state === 'rec' && more ? next : idle && done(b) ? (last ? ['', 'Finish', '', 'Finish'] : next) : on ? next : '', on && !film && !(state === 'rec' && more) && !(idle && (done(b) || current + 1 < project.blocks.length)));
  $('fxOpen').disabled = !(idle || state === 'take' || film || state === 'guide'); if (taking && !$('fx').hidden) openFx(false);
  for (const e of ['leave', 'parts', 'more', 'notes', 'toRecord', 'filmTop', 'exportTop']) $(e).disabled = !(idle || (e === 'parts' && film));
  const some = project.blocks.some(b => b.takes.length);
  if (!some) $('filmTop').disabled = $('exportTop').disabled = true;
  dress($('exportTop'), send[0]); $('exportTop').title = send[1]; $('exportTop').setAttribute('aria-label', send[1]);
  $('toTakes').disabled = !n || !(idle || state === 'take');
  $('toTakes').textContent = n ? n === 1 ? '1 take' : n + ' takes' : 'Takes';
  $('toTakes').setAttribute('aria-pressed', comping); $('toRecord').setAttribute('aria-pressed', !comping);
  const edit = idle || state === 'take';
  $('undo').disabled = !edit || !history_.past.length; $('redo').disabled = !edit || !history_.next.length;
  $('cutHere').disabled = !edit || !decision(b);
  $('snap').setAttribute('aria-pressed', snapping);
  $('fitFilm').setAttribute('aria-pressed', filmView); $('fitPart').setAttribute('aria-pressed', !filmView);
  for (const id of ['zoomIn', 'zoomOut', 'fitPart', 'fitFilm']) $(id).disabled = taking;
  document.querySelectorAll('#looks button').forEach(e => e.setAttribute('aria-pressed', e.dataset.look === look));
}

/* ---------- The three views ---------- */

const LOOKS = { film: 'Video', both: 'Both', text: 'Text' }, ORDER = ['text', 'both', 'film'];
const remember = (key, value) => { try { if (value === undefined) return localStorage[key]; localStorage[key] = value; } catch {} };
let look = LOOKS[remember('voiceboothLook')] ? remember('voiceboothLook') : 'text';
function setLook(next) {
  look = next;
  remember('voiceboothLook', next);
  place(); redraw(); buttons();
}
/** Enough room for everything at once: then the boxes of the phone become columns. */
const wide = matchMedia('(min-width: 1000px) and (min-height: 560px)');
function arrange() {
  const on = wide.matches, put = (id, to, before) => $(to).insertBefore($(id), before ? $(before) : null);
  body.classList.toggle('wide', on);
  document.querySelectorAll('dialog[open]').forEach(d => { if (['takesBox', 'notesBox', 'menu'].includes(d.id)) d.close(); });
  put('fxOpen', on ? 'acts' : 'line', on ? 'filmTop' : 'level');
  if (on) { put('looks', 'head', 'acts'); put('tools', 'head', 'looks'); put('live', 'fields'); put('plan', 'fields'); put('line', 'fields'); put('noteText', 'side', 'sideParts'); comping = false; }
  else { put('live', 'head', 'tools'); put('plan', 'head', 'tools'); put('line', 'foot', 'keys'); put('noteText', 'notesBox'); filmView = false; }
  for (const id of ['foot', 'side', 'head', 'strip', 'tracks']) $(id).style.cssText = '';
  if (!project) return;
  show(true);
  place();
}
const box_ = (e, x, y, w, h) => Object.assign(e.style, { left: x + 'px', top: y + 'px', width: w === null ? '' : w + 'px', height: h === null ? '' : h + 'px' });
/** A computer: film and buttons at the left, all parts as a column, then script and tracks. */
function placeWide() {
  const W = booth.clientWidth, H = booth.clientHeight, ratio = video.videoWidth / video.videoHeight || 0.5625, top = 47, pad = 14;
  const foot = $('foot').offsetHeight, side = $('side'), up = ratio < 1.1;
  box_($('head'), 0, 0, W, 46);
  const tall = up ? Math.max(326, Math.min(W * 0.34, (H - 260) * ratio)) : 0, noted = !$('noteText').dataset.empty;
  $('sideParts').hidden = true;
  side.hidden = !noted;
  side.className = ''; box_(side, 0, 0, up ? 326 : W * 0.4, null);
  const under = !noted ? 0 : up ? (H >= 820 ? Math.min(180, side.offsetHeight + 12) : 0) : Math.min(120, side.offsetHeight + 12), room = H - top - pad - 12 - foot - pad - under;
  const wide_ = up ? Math.max(326, Math.min(W * 0.34, room * ratio)) : Math.min(W * 0.46, room * ratio);
  const w = Math.min(wide_, room * ratio), h = w / ratio;
  box_($('picture'), pad + (wide_ - w) / 2, top + pad, w, h);
  $('picture').className = '';
  box_($('foot'), pad, top + pad + h + 12, wide_, null);
  $('foot').style.bottom = 'auto';
  const x = pad + wide_ + pad;
  box_($('strip'), x, top + pad, 30, H - top - pad * 2);
  const left = x + 30 + pad;
  side.className = under ? '' : 'row';
  let y = top + pad;
  const below = H - (y + h + 12 + foot + 12) - 6;
  if (!up && below > 150) { side.hidden = $('sideParts').hidden = false; drawParts('sideParts'); }        // beside a wide film there is room for all parts
  if (under || !$('sideParts').hidden) { side.className = ''; box_(side, pad, H - below - 6, wide_, below); }
  else if (noted) { box_(side, left, y - 4, W - left - pad, null); const tall = Math.min(48, side.offsetHeight); side.style.height = tall + 'px'; y += tall + 2; }
  $('tracks').classList.remove('flow');
  box_($('tracks'), left, y, W - left - pad, H - y - pad);
  $('laneHead').style.height = '';
}
/** Puts film and tracks on the screen. Only sizes change, so this is safe while recording. */
function place() {
  if (!project || body.dataset.view !== 'booth') return;
  const edit = mode() === 'edit', on = wide.matches, tracks_ = $('tracks');
  body.classList.toggle('comp', !on && edit);
  booth.dataset.look = on ? 'wide' : edit ? 'text' : look;
  tracks_.dataset.mode = edit ? 'edit' : 'read';
  if (on) { placeWide(); return tracks.layout(); }
  // Upright, views and tools are at the thumb; on its side there is room for them above.
  const lying = innerHeight <= 500 && innerWidth > innerHeight, home = $(lying ? 'head' : 'line');
  if ($('looks').parentNode !== home) home.append($('looks'), $('tools'));
  const all = booth.getBoundingClientRect(), safe = $('safe').getBoundingClientRect(), foot = $('foot').getBoundingClientRect();
  const ratio = video.videoWidth / video.videoHeight || 0.5625, side = foot.top < 1, W = side ? foot.left : all.width, H = all.height;
  const low = side ? H - 8 : foot.top - 4, left = safe.left + 10, right = (side ? W : safe.right) - 10, y = safe.top + 8;
  let headW = right - left, flow = false, box;
  const small = (across, tall) => { const h = Math.min(across / ratio, tall), w = h * ratio; box_($('picture'), right - w, y + 2, w, h); $('picture').className = 'fill'; headW = right - w - 8 - left; return y + 2 + h; };
  if (edit) {
    const end = small(ratio < 1 ? 52 : 104, 96);
    box_($('head'), left, y, headW, null);
    const top = Math.max(end, y + $('head').offsetHeight) + 4;
    box = [left, top, right - left, low - top];
  } else if (look === 'text') {
    const end = small(ratio < 1 ? Math.min(200, Math.max(58, W * 0.16)) : Math.min(260, Math.max(96, W * 0.24)), H * 0.3);
    const roomy = right - left > 480, top = roomy ? y + 56 : Math.max(end, y + 50) + 8;
    box = [left, top, (roomy ? headW : right - left), low - top];
  } else {
    // The whole film is shown. Up to 8 percent is cut at two edges if it then fills the screen.
    const full = side ? all.width : W, fill = Math.abs(ratio / (full / H) - 1) < 0.08, w = Math.min(full, H * ratio), h = w / ratio;
    const beside = right - left - w - 16, under = low - (y + 54) - h;
    let x = (full - w) / 2, top = (H - h) / 2;
    if (look === 'both') {
      flow = true;
      if (beside >= 260) { x = Math.max(0, right - w); box = [left, y + 54, right - left - w - 16, low - y - 58]; }
      else if (under >= 170) { top = y + 54; box = [0, top + h + 4, W, under - 4]; }
      else {
        // Over the film. Captions in a film are mostly low, so the text is high unless the user moves it.
        const tall = Math.round(overSize() * 1.22 * (H > 600 ? 4 : 3) + 8);
        tracks_.dataset.over = '1';
        box = [0, $('low').checked ? low - tall : y + 54, W, tall];
      }
    }
    if (fill) box_($('picture'), 0, 0, full, H); else box_($('picture'), x, top, w, h);
    $('picture').className = fill ? 'fill' : '';
  }
  if (!edit) box_($('head'), left, y, headW, null);
  tracks_.classList.toggle('flow', flow);
  if (!flow || !box) delete tracks_.dataset.over;
  if (box) box_(tracks_, ...box);
  tracks.layout();
  if (flow) fit();
  spans.mark = '';
}
const overSize = () => Math.round(Math.min(40, Math.max(28, innerWidth * 0.076)));
/** Words over or beside the film: the largest type at which they fit; a long part scrolls. */
function fit() {
  const roll = $('roll'), over = !!$('tracks').dataset.over, text = $('text');
  let lo = over ? overSize() : 28, hi = over ? lo : 60;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); text.style.fontSize = mid + 'px'; if (roll.scrollHeight <= roll.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1) lo = mid; else hi = mid - 1; }
  text.style.fontSize = lo + 'px';
  roll.scrollTop = 0;
}

/* ---------- What the tracks show ---------- */

/** edit: all takes. rec: large words and the live wave. read: the same without recording. */
const mode = () => state === 'rec' || state === 'wait' ? 'rec' : wide.matches || comping ? 'edit' : 'read';
/** Which take is heard where. Null without a take. */
const decision = b => mixed(b) || (chosen(b) ? whole(b.chosen) : null);
const brief = (b, t) => t.cut ? 'cut off' : /loud/.test(t.problem) ? 'too loud' : /quiet/.test(t.problem) ? 'too quiet' : /No voice/.test(t.problem) ? 'no voice' : t.problem ? 'sound lost' : stale(b, t).length ? 'old words' : '';
function partModel(i, tiled) {
  const b = project.blocks[i], next = project.blocks[i + 1], c = decision(b), r = b.result?.key === JSON.stringify(c) ? b.result.value : null, only = c?.takes.length === 1 && chosen(b);
  return { i, from: tiled && !i ? 0 : clip(i)[0], to: next ? (tiled ? clip(i + 1)[0] : clip(i)[1]) : project.length, film: b.now.words, phrases: phraseList(b.now), stress: b.now.stress, breaths: b.now.breaths, comp: c, behind: behind(b),
    length: r ? secs(r.speech[1] - r.speech[0]) : only ? secs(only.spoken) : '',
    takes: b.takes.map(t => ({ id: t.id, number: t.number, film: wordsOf(b, t).words, only: t.only === undefined ? null : windowOf(b.first, t.only), stale: stale(b, t).map(k => windowOf(b.first, k)), wave: t.wave, points: t.times && (t.points ??= ties(wordsOf(b, t).words, t.times)), speech: t.speech, cut: t.cut, note: brief(b, t), length: secs(t.spoken) })).reverse() };
}
function redraw() {
  if (!project || body.dataset.view !== 'booth') return;
  const m = mode(), all = filmView && m === 'edit' && wide.matches, b = block();
  drawn = m;
  spans = tracks.write({ mode: m, wide: wide.matches, current, selection, hearing, snap: snapping, guide: guideWave, live, only: session?.only, next: nextNumber(b),
    parts: all ? project.blocks.map((_, i) => partModel(i, true)) : [partModel(current)] });
  spans.phrases = phraseList(b.now);
  tracks.head = head;
  tracks.layout();
  marks();
  placeChange(); placeFx();
  if ($('tracks').classList.contains('flow')) fit();
}
/** The chosen phrases and the colour of the take of each. */
function marks() {
  if (tracks.model.mode !== 'edit') return;
  const parts = new Map(tracks.model.parts.map(p => [p.i, p]));
  for (const row of tracks.rows) {
    const p = parts.get(row.block), ph = p.phrases[row.k], t = p.comp && p.takes.find(t => t.id === takeAt(p.comp, (ph.start + ph.end) / 2)), mid = (ph.start + ph.end) / 2;
    row.className = 'phrase' + (t ? ' t' + ((t.number - 1) % 5 + 1) : '');
    // Where a take ends inside the phrase: the colour of the bar changes there, and a line stands before the word.
    row.querySelectorAll('.new').forEach(e => { e.className = e.className.replace(/ new t\d/, ''); });
    const cuts = p.comp?.cuts.filter(c => c > row.start + 0.02 && c < (p.phrases[row.k + 1]?.edge ?? p.to)) || [];
    row.style.removeProperty('--bar');
    if (cuts.length) {
      const name = c => { const x = p.takes.find(t => t.id === takeAt(p.comp, c)); return x ? (x.number - 1) % 5 + 1 : 1; }, y = c => tracks.y(c) - tracks.y(row.start) + 'px', stops = [`var(--t${name(row.start + 0.01)}) 0 ${y(cuts[0])}`];
      cuts.forEach((c, i) => {
        stops.push(`var(--t${name(c + 0.001)}) ${y(c)} ${cuts[i + 1] ? y(cuts[i + 1]) : '100%'}`);
        const n = p.film.slice(ph.from, ph.to).findIndex(w => (w[0] + w[1]) / 2 > c), word = row.querySelectorAll('span')[n];
        if (word) word.className += ' new t' + name(c + 0.001);
      });
      row.style.setProperty('--bar', `linear-gradient(${stops.join()})`);
    }
    row.classList.toggle('behind', p.behind.includes(row.home));
    row.setAttribute('aria-pressed', !!selection && row.block === current && mid > selection.from && mid < selection.to);
  }
}
/** Shown until somebody has chosen between takes once. */
function teach() {
  if (mode() !== 'edit' || block().takes.length < 2 || !$('message').hidden) return;
  try { if (localStorage.voiceboothKnows) return; } catch {}
  say(wide.matches ? 'Click a take to use it. Click a phrase first to use it only there. Drag over a wave for some words.' : 'Tap a take to use it. Tap a phrase first to use it only there. Hold a wave, then move, for some words.');
}
// Deleted takes count, too: Undo may bring them back.
const nextNumber = b => Math.max(0, ...b.takes.map(t => t.number), ...[...b.gone.values()].map(t => t.number)) + 1;

/** Waves and word times of the takes are worked out once and kept with the take. The part on screen comes first. */
let preparing = null;
async function prepare(p) {
  if (preparing) { preparing.again = true; return; }
  const me = preparing = {};
  try {
    if (p === project && p.guide && !guideWave) { const g = await guideSamples(); if (p === project && g) { guideWave = Wave.of(g); redraw(); } }
    const order = [current, ...p.blocks.keys()];
    for (const i of order) for (const t of [...p.blocks[i].takes]) {
      if (p !== project) return;
      if (t.wave && t.times) continue;
      while (state === 'rec' || state === 'wait') await wait(300);        // never beside a recording
      try { const x = await samplesOf(t); t.wave ??= Wave.of(x); await heard(p.blocks[i], t); } catch { continue; }
      if (p !== project) return;
      if (p.blocks[i].takes.includes(t)) await saveTake(t);
      if (i === current || filmView) redraw();
      await wait(0);
    }
    warm(p);
  } finally { preparing = null; if (me.again && project) prepare(project); }
}
const cache = new Map();                                   // samples of the takes of the part on screen
async function samplesOf(t) {
  if (!cache.has(t.id)) { const x = decodeWav(await soundOf(t)); if (!block().takes.includes(t)) return x; cache.set(t.id, x); }
  return cache.get(t.id);
}

/* ---------- Decisions ---------- */

const snapshot = () => project.blocks.map(b => ({ comp: b.comp, chosen: b.chosen, byHand: b.byHand, now: b.now, gone: [...b.gone.keys()] }));
function decide(i, c, kind = '') {
  const b = project.blocks[i], before = snapshot();
  if (same(decision(b), c) || !allowed(b, c)) return;
  if (!(kind && history_.kind === kind)) history_.add(before);             // going through the takes is one step for Undo
  history_.kind = kind;
  remember('voiceboothKnows', '1');
  take_(b, c);
  after();
}
function take_(b, c) { if (c.takes.length === 1) { b.chosen = c.takes[0]; b.comp = null; } else b.comp = c; b.byHand = true; }
function after() { saveState(); say(''); redraw(); buttons(); drawStrip(); drawTakes(); hear_(); }
function travel(way) {
  if (state !== 'idle' && state !== 'take') return;
  const now = snapshot(), to = history_[way](now);
  if (to === now) return;
  history_.kind = '';
  let part = -1;
  project.blocks.forEach((b, i) => {
    const old = to[i];
    if (same([old.comp, old.chosen], [b.comp, b.chosen]) && old.now === b.now && same(old.gone, [...b.gone.keys()])) return;
    for (const [id, t] of [...b.gone]) if (!old.gone.includes(id)) bringBack(b, t);
    for (const id of old.gone) { const t = b.takes.find(t => t.id === id); if (t) bury(b, t); }
    const there = id => b.takes.some(t => t.id === id);
    b.chosen = there(old.chosen) ? old.chosen : b.chosen; b.byHand = old.byHand; b.now = old.now; b.comp = without(old.comp, there, b.chosen); part = i;
  });
  if (part >= 0 && part !== current) go(part);
  selection = null;
  after();
}
const near = i => { if (state === 'film' || i !== current && state !== 'idle') halt(); if (i !== current) go(i); };
const tracks = new Tracks($('tracks'), {
  free: () => state === 'idle' || state === 'take' || state === 'film',
  /** One take for the chosen stretch, or for the whole part. Where the take has old words it is only used if the user says so. */
  use(i, id, anyway) {
    near(i);
    const b = block(), was = mixed(b), c = decision(b), t = b.takes.find(t => t.id === id), more = node('button', { textContent: 'Use anyway', onclick: () => this.use(i, id, true) });
    hearing = false;
    if (selection || t.only !== undefined) { const s = selection || {}; this.lay(b, t, s.from ?? -Infinity, s.to ?? Infinity, anyway, more); }
    else {
      let next = whole(id), rest = 0;
      // A changed phrase keeps the take that has the new words.
      if (c && !anyway) for (const k of stale(b, t)) for (const p of pieces(c)) {
        const [from, to] = windowOf(b.first, k), x = b.takes.find(t => t.id === p.take);
        if (x && Math.max(p.from, from) < Math.min(p.to, to) && !stale(b, x).includes(k)) { next = put(next, Math.max(p.from, from), Math.min(p.to, to), p.take); rest++; }
      }
      decide(i, next, 'whole' + i);
      if (rest) say(`Take ${t.number}, except where it has old words.`, more);
      else if (was && !mixed(b)) say(`Take ${t.number} for the whole part.`, node('button', { textContent: 'Undo', onclick: () => travel('undo') }));
    }
    redraw();
    tracks.reveal(b.takes.length - 1 - b.takes.indexOf(t));
  },
  /** One take for a stretch. */
  lay(b, t, from, to, anyway, more) {
    const c = decision(b);
    if (t.only !== undefined) {
      const w = windowOf(b.first, t.only);
      if (!c) return say('Record the whole part first.');
      from = Math.max(from, w[0]); to = Math.min(to, w[1]);
      if (!(to > from)) return say(`Take ${t.number} has only \u201c${t.text}\u201d.`);
    }
    if (!anyway && stale(b, t).some(k => { const w = windowOf(b.first, k); return Math.max(w[0], from) < Math.min(w[1], to) - 1e-6; })) return say(`Take ${t.number} has the old words here.`, more);
    decide(current, c ? put(c, from, to, t.id) : whole(t.id));
  },
  put(i, from, to, id, anyway) { near(i); selection = null; hearing = false; const b = block(); this.lay(b, b.takes.find(t => t.id === id), from, to, anyway, node('button', { textContent: 'Use anyway', onclick: () => this.put(i, from, to, id, true) })); redraw(); },
  drop(i, id, key) { if (state !== 'idle' && state !== 'take') return; near(i); const b = block(), t = b.takes.find(t => t.id === id); if (t) deleteTake(b, t, key); },
  rewrite(i, k) { if (state !== 'idle' && state !== 'take') return; near(i); if (state === 'take') halt(); openChange(k); },
  cut(i, k, t, done) {
    near(i);
    const b = block();
    this.old ??= { before: snapshot(), comp: b.comp };
    if (!done) { const next = move(this.old.comp, k, t ?? NaN); if (allowed(b, next)) b.comp = next; const p = tracks.model.parts.find(p => p.i === i); p.comp = b.comp; marks(); return tracks.paint(); }
    const { before, comp } = this.old;
    this.old = null;
    if (same(comp, b.comp)) return;
    history_.add(before); history_.kind = '';
    selection = null;
    after();
  },
  select(i, from, to) { near(i); const off = selection && selection.from === from && selection.to === to; selection = off ? null : { from, to }; mark(); if (!off) jump(from === -Infinity ? block().now.words[0][0] - 0.05 : from); },
  phrase(i, k) {
    near(i);
    const w = block().now.words, g = gapsOf(w), p = phraseList(block().now)[k];
    this.select(i, p.from ? g[p.from - 1] : -Infinity, p.to < w.length ? g[p.to - 1] : Infinity);
  },
  play(i, id) { near(i); const b = block(); playTake(b, b.takes.find(t => t.id === id)); },
  guide() { if (state === 'film') halt(); hearing = !hearing; mark(); hear_(); },
  seek(t, done) {
    if (state === 'film') { if (done) playFilm(reelTime(t)); return; }
    if (!done) { head = t; if (state === 'idle' && !video.seeking) video.currentTime = Math.min(t, project.length - 0.05); return; }
    const i = Math.max(0, project.blocks.findLastIndex((_, i) => t >= clip(i)[0]));
    if (i !== current) { if (state !== 'idle') halt(); current = i; selection = null; head = t; show(true); }
    jump(t);
  },
});
function mark() { Object.assign(tracks.model, { selection, hearing }); marks(); tracks.heads(); tracks.paint(); }
/** The playhead goes to a moment of the film; if a take is playing, it plays on from there. */
function jump(t) {
  head = t;
  tracks.moveHead(t); tracks.show(t);
  if (state === 'idle') { seek(video, Math.min(t, project.length - 0.05)); highlight(block().now, -1); } else if (state === 'take' && session?.go) session.go(t);
}
function cutHere() { const b = block(), c = decision(b); if (!c || (state !== 'idle' && state !== 'take')) return; const at = snapping ? snap(b.now.words, head) : head; selection = null; decide(current, split(c, at)); if (Number.isFinite(at)) say(`Split. ${wide.matches ? 'Click' : 'Tap'} a piece of the result, then another take.`); }
/** The next take to the left or right. */
function step(by) {
  const b = block(), here = selection && linesOf(b.now).map((_, k) => k).filter(k => mid(b, k) > selection.from && mid(b, k) < selection.to);
  const list = b.takes.filter(t => here ? t.only === undefined ? !here.some(k => stale(b, t).includes(k)) : here.includes(t.only) && !stale(b, t).length : t.only === undefined).reverse(), c = decision(b), now = c && list.findIndex(t => t.id === takeAt(c, selection ? Math.max(selection.from, b.now.words[0][0]) + 0.001 : head));
  const t = list[Math.max(0, Math.min(list.length - 1, (now ?? -1) + by))];
  if (t) tracks.act.use(current, t.id);
}

function highlight(b, t) {
  let w = -1;
  for (let i = 0; i < b.words.length && b.words[i][0] <= t; i++) w = i;
  const over = t > b.words.at(-1)[1] + 0.25, mark = w + '|' + over;
  if (spans.mark === mark) return;
  spans.mark = mark;
  spans.forEach((s, i) => { s.classList.toggle('past', i < w || (over && i === w)); s.classList.toggle('word', i === w && !over); });
  const roll = $('roll');
  if (w >= 0 && $('tracks').classList.contains('flow') && roll.scrollHeight > roll.clientHeight + 2) {
    const e = spans[w], line = e.offsetHeight;
    roll.scrollTo({ top: Math.max(0, e.offsetTop - line * 1.3), behavior: 'smooth' });
  }
}
function clearMarks() { spans.mark = ''; spans.forEach(s => s.classList.remove('past', 'word')); }

function timer(used, target) {
  $('clock').textContent = used.toFixed(1) + ' s';
  $('planText').textContent = target.toFixed(1) + ' s';
  $('strip').style.setProperty('--done', Math.min(1, used / target));
}
function drawStrip() {
  const n = project.blocks.length;
  $('strip').replaceChildren(...project.blocks.map((b, i) => {
    const next = project.blocks[i + 1], e = node('button', { className: `${done(b) ? 'has' : ''}${i === current ? ' at' : ''}`, textContent: i + 1, title: b.now.text, tabIndex: wide.matches ? 0 : -1, onclick: () => toPart(i) });
    e.style.flexGrow = Math.round(((next ? next.first.words[0][0] : project.length) - (i ? b.first.words[0][0] : 0)) * 10);
    e.setAttribute('aria-label', `Part ${i + 1}${done(b) ? ', recorded' : ''}`);
    return e;
  }));
  $('where').textContent = wide.matches ? `Part ${current + 1} of ${n}` : `${current + 1} / ${n}`;
  $('parts').setAttribute('aria-label', `Part ${current + 1} of ${n}`);
}
const toPart = i => { if (state === 'film') playFilm(Math.max(0, reel.at[i][0] - 0.4)); else go(i); };

/** keep: the playhead stays where it is. */
function show(keep) {
  const b = block();
  for (const id of cache.keys()) if (!b.takes.some(t => t.id === id)) cache.delete(id);
  if (!keep) head = clip(current)[0];
  drawStrip();
  drawNotes();
  place();
  redraw();
  rest();
  drawTakes();
  buttons();
  if (state === 'idle' && !keep) seek(video, clip(current)[0]);
}
/** The numbers while nothing runs: how long the result is. */
function rest() {
  const b = block(), c = decision(b), r = b.result?.key === JSON.stringify(c) ? b.result.value : null, t = chosen(b);
  $('liveText').textContent = c ? 'Result' : 'Spoken';
  timer(r ? r.speech[1] - r.speech[0] : t && !mixed(b) ? t.spoken : 0, planned(b) / speed);
  if (c && !r) resultOf(b).then(() => { if (project && b === block() && state === 'idle') { rest(); const p = tracks.model.parts.find(p => p.i === current); if (p) p.length = partModel(current).length; tracks.heads(); } }).catch(() => {});
}

function drawNotes() {
  const b = block();
  const text = b.now.text.toLowerCase(), names = b.first.say.filter(([w]) => text.includes(w.toLowerCase()));
  $('hint').textContent = b.first.hint;
  $('say').replaceChildren(...names.flatMap(([w, how]) => [node('dt', { textContent: w }), node('dd', { textContent: how })]));
  $('marks').hidden = !b.now.stress.length;
  $('notes').hidden = !b.first.hint && !names.length && !b.now.stress.length;
  $('noteText').dataset.empty = b.first.hint || names.length ? '' : '1';
  if (!$('noteText').dataset.empty) delete $('noteText').dataset.empty;
}

function drawTakes() {
  const b = block();
  $('takes').replaceChildren(...b.takes.map(t => {
    const used = !!decision(b)?.takes.includes(t.id), old = stale(b, t).length > 0, note = [t.only === undefined ? '' : `Only \u201c${t.text}\u201d.`, t.problem, old ? 'Old words.' : ''].filter(Boolean).join(' ');
    const li = node('li', {}, node('button', { className: 'use', onclick: () => { selection = null; tracks.act.use(current, t.id); } },
      node('span', { className: 'name' }, `Take ${t.number}, ${secs(t.spoken)}`, ...(note ? [node('small', { textContent: note })] : [])), node('small', { className: 'pick', textContent: used ? 'In the result' : 'Use' })),
      ...(old && (t.only === undefined || linesOf(b.now)[t.only]) ? [node('button', { textContent: 'It has the new words', onclick: async () => { if (t.only === undefined) { t.text = b.now.text; t.lines = b.now.lines; } else t.text = linesOf(b.now)[t.only]; t.times = t.points = b.result = null; await saveTake(t); show(true); prepare(project); } })] : []),
      dress(node('button', { className: 'play', title: 'Play', ariaLabel: `Play take ${t.number}`, onclick: () => { $('takesBox').close(); playTake(b, t); } }), 'play'),
      dress(node('button', { className: 'delete', title: 'Delete', ariaLabel: `Delete take ${t.number}`, onclick: () => deleteTake(b, t) }), 'delete'));
    li.dataset.take = t.number;
    li.firstChild.setAttribute('aria-pressed', used);
    return li;
  }).reverse());
}

function drawParts(list = 'partsList') {
  $(list).replaceChildren(...project.blocks.map((b, i) => {
    const n = b.takes.length, e = node('li', {}, node('button', { onclick: () => { $('partsBox').close(); toPart(i); } },
      node('span', { textContent: i + 1 }), node('span', { className: 'name', textContent: b.now.text }), node('small', { textContent: n ? n === 1 ? '1 take' : n + ' takes' : 'no take' })));
    e.firstChild.setAttribute('aria-current', i === current);
    return e;
  }));
}

function go(i) {
  if (state === 'guide' || state === 'take') halt();
  if (state !== 'idle' || i < 0 || i >= project.blocks.length) return;
  current = i;
  selection = null; hearing = false;
  if (!block().takes.length) comping = false;
  say('');
  show();
  prepare(project);
}

/* ---------- Microphone ---------- */

/** The microphone sleeps while you listen: an iPhone otherwise plays quietly through the earpiece. */
function sleepMic() { if (PHONE || navigator.audioSession) mic.close(); }

async function startMic(id) {
  const problem = Mic.problem(), again = armed;
  if (problem) { say(problem); return false; }
  setState('busy');
  say('');
  const ask = setTimeout(() => { if (state === 'busy') say('Allow the microphone.'); }, 1000);
  try {
    let wanted = id;
    try { wanted ??= localStorage.voiceboothMic; } catch {}
    await mic.open(wanted || undefined);
    const list = await mic.devices(), active = mic.deviceId;
    $('micSelect').replaceChildren(...list.map((d, i) => node('option', { value: d.deviceId, textContent: d.label || 'Microphone ' + (i + 1) })));
    $('micSelect').value = active;
    const label = mic.track.label;
    armed = true;
    if ((!again || id) && /airpods|bluetooth|hands-?free|headset|buds/i.test(label)) tip = `${label} may sound like a phone call. The microphone of the ${PHONE ? 'phone' : 'computer'} is often better.`;
    try { localStorage.voiceboothMic = active; } catch {}
    stayAwake();
    return true;
  } catch (e) {
    mic.close();
    armed = false;
    say(Mic.explain(e));
    return false;
  } finally { clearTimeout(ask); if ($('message').textContent === 'Allow the microphone.') say(''); setState('idle'); }
}
/** Keeps the screen on. The phone ends this whenever the page is hidden, so it is asked again before each take. */
async function stayAwake() {
  if (lock || !navigator.wakeLock) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch {}
}
function micGone(text) {
  if (state === 'busy') return;
  if (state === 'rec') finish(false, text);
  else { if (state === 'wait') halt(); mic.close(); buttons(); }
}
mic.onlost = () => micGone('The microphone was disconnected.');
mic.onpause = () => micGone('The phone took the microphone away.');
navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
  if (!mic.on) return;
  const keep = $('micSelect').value;
  $('micSelect').replaceChildren(...(await mic.devices()).map(d => node('option', { value: d.deviceId, textContent: d.label })));
  $('micSelect').value = keep;
});

let peaks = [];
function meter() {
  if (mic.on) {
    const now = performance.now(), p = mic.level();
    peaks.push([now, p]);
    peaks = peaks.filter(x => now - x[0] < 2500);
    const stage = state === 'rec' || state === 'wait', slow = Math.max(...peaks.map(x => x[1]));
    const db = x => 20 * Math.log10(Math.max(x, 1e-5));
    const quick = Math.max(0, ...peaks.filter(x => now - x[0] < 120).map(x => x[1]));
    if (wide.matches) $('meter').querySelector('i').style.transform = `scaleX(${1 - Math.max(0, Math.min(1, (db(quick) + 60) / 60))})`;
    if (state === 'wait') {                                // the button shows that it listens
      $('record').style.setProperty('--level', Math.max(0, Math.min(1, (db(quick) + 60) / 50)));
      if (now - mic.heardAt > 1500) { halt(); say('The microphone stopped.'); }
      return void requestAnimationFrame(meter);
    }
    const text = !stage ? '' : slow > 0.96 ? 'Too loud' : db(slow) > -34 ? '' : db(slow) > -56 ? 'Too quiet' : 'No sound';
    if ($('level').textContent !== text) $('level').textContent = text;
  }
  requestAnimationFrame(meter);
}
meter();

/* ---------- Recording ---------- */

/**
 * The voice is the clock: film time `from` belongs to the moment `zero`. A voice is known only a little after it began, so the
 * film starts late, runs faster until it has caught up, and then stays with the voice. `calm`: the guide voice is heard, so only a little faster.
 */
function filmFollows(from, rate, zero, calm) {
  const most = calm ? 0.12 : 0.7;
  let live = true, until = 0, cost = null, fixed = false, tries = 0, seen = [];
  // Measured, then put right in one go: a speed that changes with every picture makes the film stumble.
  const tune = (at, shown) => {                            // film time `at` is on the screen at the moment `shown`
    if (video.paused || video.seeking || shown < until) return;
    if (video.playbackRate !== rate) { video.playbackRate = rate; until = shown + 120; seen = []; return; }
    seen.push((shown - zero) / 1000 - (at - from) / rate);   // seconds the film is behind the voice
    if (seen.length < (cost === null ? 1 : 5)) return;
    const late = seen.reduce((n, x) => n + x, 0) / seen.length, off = Math.abs(late);
    seen = [];
    if (off > 1.2) { video.currentTime = at + (late + 0.15) * rate; until = shown + 1500; return; }
    // Each change of speed holds the film up a little, about 20 ms in Chromium. What was left over last time tells how much.
    if (cost === null) cost = 0.02; else if (fixed) cost = Math.max(0, Math.min(0.06, cost + late * 0.4));
    fixed = off > (tries < 2 ? 0.014 : 0.022);
    if (!fixed) return;
    tries++;
    const need = late + cost, more = Math.max(0.05, Math.min(most, Math.abs(need) / 0.2));
    video.playbackRate = rate * (1 + Math.sign(need) * more);
    until = shown + Math.abs(need) / more * 1000;
  };
  const frame = (_, m) => { if (!live) return; tune(m.mediaTime, m.expectedDisplayTime); video.requestVideoFrameCallback(frame); };
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(frame);
  return { zero, tick() { if (live && !video.requestVideoFrameCallback) tune(video.currentTime, performance.now()); }, stop() { live = false; } };
}
/**
 * Words and film stand still at the first word until a voice is heard, or until the button is pressed again.
 * only: the number of a phrase of the first script; then the take holds only that phrase.
 * since: the next part of a run through all parts. The voice may have begun at that moment already.
 */
async function record(all = false, since = 0, only) {
  if (state !== 'idle') return;
  if (only !== undefined && block().first.phrases.length < 2) only = undefined;
  const me = session = { all, comp: comping, only }, i = current, guided = hear && project.guide, b = block();
  const ph = only === undefined ? null : wordsOf(b, { only, text: linesOf(b.now)[only] }).words, from = ph ? ph[0][0] : b.first.words[0][0], target = (ph ? ph.at(-1)[1] - from : planned(b)) / speed, to = clip(i)[1];
  // Unlock the video inside the tap, for browsers that stop sound started later.
  video.muted = !guided;
  if (guided) { video.volume = 0; video.play().then(() => { if (session === me && state !== 'rec') video.pause(); }).catch(() => {}); }
  let armed = since || performance.now();
  if (!mic.on) { if (!await startMic()) { session = null; buttons(); return; } armed = performance.now(); }
  comping = false;
  if (session !== me || document.hidden) { session = null; return; }
  stayAwake();
  if (mic.ctx && mic.ctx.state !== 'running') mic.ctx.resume();
  peaks = [];
  selection = null; hearing = false; live = null; head = from;
  setState('wait');
  say('');
  drawStrip();
  redraw();
  timer(0, target);
  clearMarks();
  highlight(b.now, from + 0.001);
  tracks.show(from);
  $('liveText').textContent = 'Speak';
  video.pause();
  const ready = seek(video, from);
  me.late = setTimeout(() => { if (session === me && state === 'wait') $('level').textContent = wide.matches ? 'No voice? Press Space' : 'No voice? Tap to start'; }, 7000);
  /** at: the moment of the first word, on the clock of the page. */
  me.go = async at => {
    if (session !== me || state !== 'wait') return;
    clearTimeout(me.late);
    mic.keep();
    const clock = me.clock = filmFollows(from, speed, at, guided);
    Object.assign(me, { from, speed, began: performance.now(), now: () => Math.min(to, from + (performance.now() - at) / 1000 * speed) });
    live = { wave: new Wave(), start: 0, k: mic.rate / RATE, at: t => ((at - live.start) / 1000 + (t - from) / speed) * live.k };
    const draw = (data, frame) => { if (!live) return; live.start ||= mic.timeOf(frame); live.wave.add(data); };
    for (const x of mic.blocks) if (mic.timeOf(x.frame) > at - 400) draw(x.data, x.frame);
    mic.onsound = draw;
    tracks.model.live = live;
    $('liveText').textContent = 'Take ' + nextNumber(b);
    setState('rec');
    const step = () => {
      if (session !== me || state !== 'rec') return;
      clock.tick();
      const t = Math.max(0, (performance.now() - at) / 1000);
      if (video.currentTime >= to - 0.03) video.pause(); else if (stuck(me)) { clock.stop(); rescue(me.now); }
      head = Math.min(to, from + t * speed);
      highlight(b.now, from + t * speed);
      tracks.moveHead(head, true);
      timer(t, target);
      if (mic.heardAt && performance.now() - mic.heardAt > 1500) return finish(false, 'The microphone stopped.');
      if (t > LONGEST) return finish(false, `Recording stops after ${LONGEST / 60} minutes.`);
      requestAnimationFrame(step);
    };
    step();
    await ready;
    if (session !== me || state !== 'rec') return;
    video.volume = 1;
    video.playbackRate = speed;
    try { await video.play(); } catch { if (session !== me) return; video.muted = true; await video.play().catch(() => {}); }
  };
  // The ear first learns the room from the last seconds, then listens for a voice from the press on.
  const ear = new Ear(mic.rate), listen = (data, frame) => { const on = ear.add(data, frame, mic.timeOf(frame) >= armed); if (on !== null) me.go(mic.timeOf(on)); };
  mic.onsound = listen;
  for (const x of [...mic.blocks]) if (state === 'wait') listen(x.data, x.frame);
}

async function finish(next, note = '') {
  if (state !== 'rec') return;
  const me = session, end = performance.now(), b = block(), i = current;
  const zero = me.clock.zero, spread = me.speed;
  me.clock.stop();
  mic.onsound = null;
  video.pause();
  setState('busy');
  const { samples, holes } = await mic.cut(zero - PRE * 1000, end);
  mic.drop();
  session = null;
  const text = me.only === undefined ? b.now.text : linesOf(b.now)[me.only];
  if (samples.length < RATE * (PRE + 0.4)) {
    setState('idle'); show(); say((note ? note + ' ' : '') + 'Too short to keep.');
    return;
  }
  const { speech, peak, level, problem } = analyse(samples);
  const take = { id: `${project.id}/${b.key}/${Date.now()}`, project: project.id, block: b.key, number: Math.max(0, ...b.takes.map(t => t.number)) + 1,
    text, length: samples.length / RATE, speech, spoken: speech[1] - speech[0], speed: spread, pre: PRE, start: me.from,
    peak, level, lost: holes, processed: mic.processed, cut: !!note, made: Date.now(),
    problem: note ? `Cut off. ${note}` : holes > 1400 ? 'Some sound was lost.' : problem };
  if (me.only !== undefined) Object.assign(take, { only: me.only, was: linesOf(b.first)[me.only] }); else if (b.now.lines) take.lines = b.now.lines;
  take.wave = Wave.of(samples);
  take.wav = encodeWav(samples);                           // in memory only until it is stored
  b.takes.push(take);
  const back = me.comp;
  // A take that was cut off never goes into the film by itself.
  let placed = false;
  if (take.only !== undefined) { const c = decision(b); if (!take.cut && c) { history_.add(snapshot()); history_.kind = ''; b.comp = put(c, ...windowOf(b.first, take.only), take.id); b.byHand = placed = true; } }
  else if (!take.cut && !mixed(b) && (!b.byHand || !chosen(b))) { b.chosen = take.id; b.comp = null; }
  if (back) comping = true;
  const stored = saveTake(take).then(() => {               // now there is something to keep: Firefox asks the user here
    if (!asked && saving) { asked = true; store.safety(true).then(t => { warning &&= t; }); }
  });                           // the screen does not wait for the disk
  saveState();
  setState('idle');
  if (me.all && next && i + 1 < project.blocks.length) {
    current = i + 1;
    show();
    return record(true, end);
  }
  show();
  prepare(project);
  const more = placed ? [node('button', { textContent: 'Undo', onclick: () => travel('undo') })] : !take.cut && !decision(b)?.takes.includes(take.id) ? [node('button', { textContent: 'Use take ' + take.number, onclick: () => tracks.act.use(i, take.id) })] : [];
  const keep = PHONE && saving && !take.cut && warning && (warning !== TIP || !remember('voiceboothTold')) ? warning : '';
  if (keep) { warning = ''; remember('voiceboothTold', 1); }
  say([take.problem, placed ? `Take ${take.number} is in the result.` : more.length ? mixed(b) ? 'The result has not changed.' : chosen(b) ? `Take ${chosen(b).number} is still used.` : '' : '', tip || keep].filter(Boolean).join(' '), ...more);
  tip = '';
  teach();
  await stored;
}

/** Escape: one block is thrown away, a run through all blocks ends and keeps what it has. */
function quit() {
  if (state === 'rec' && session.all) finish(false); else if (state !== 'idle' && state !== 'busy') halt();
}

/** Ends whatever runs now, without keeping it. */
function halt() {
  const was = state, back = was === 'rec' || was === 'wait' ? session?.comp : false;
  mic.onsound = null;
  session?.clock?.stop();
  clearTimeout(session?.late);
  session = null;
  player.stop();
  video.pause();
  video.volume = 1;
  mic.drop();
  if (was === 'idle' || was === 'busy') return;
  if (back) comping = true;
  const stay = was === 'take' || was === 'guide';
  setState('idle');
  clearMarks();
  show(stay);
}

async function saveTake(t) {
  if (!saving) return;
  const { wav, points, work, ...take } = t, w = t.wave;
  if (w) { const n = Math.ceil(w.samples / 128); take.wave = { lo: w.lo.slice(0, n), hi: w.hi.slice(0, n), samples: w.samples, faults: w.faults }; }
  try { await store.putTake(take, wav); delete t.wav; } catch { storageFailed(); }
}

/** Out of the list and out of the storage, but kept in memory for Undo. The work on one take waits for the work before it. */
function bury(b, t) {
  b.takes.splice(b.takes.indexOf(t), 1);
  b.gone.set(t.id, t);
  t.work = Promise.resolve(t.work).then(async () => { t.wav ??= await soundOf(t); if (b.gone.has(t.id)) await store.removeTake(t.id); }).catch(() => {});
}
function bringBack(b, t) {
  b.gone.delete(t.id);
  b.takes.push(t);
  b.takes.sort((x, y) => x.made - y.made);
  t.work = Promise.resolve(t.work).then(() => { if (!b.gone.has(t.id)) return saveTake(t); });
}
/** Deletes at once; Undo brings back the take and its pieces. */
function deleteTake(b, t, byKey) {
  if (state === 'take') halt();
  if (state !== 'idle' || !b.takes.includes(t)) return;
  history_.add(snapshot()); history_.kind = '';
  const c = decision(b), used = !!c?.takes.includes(t.id), long = id => pieces(c).filter(p => p.take === id).reduce((n, p) => n + Math.min(p.to, project.length) - Math.max(p.from, 0), 0);
  bury(b, t);
  // Its place goes to the take that has most of the result, else to the newest one that has the words of the script.
  const rest = b.takes.filter(full), next = (c && rest.filter(x => c.takes.includes(x.id)).sort((x, y) => long(y.id) - long(x.id))[0]) || rest.findLast(x => !stale(b, x).length) || rest.at(-1) || null;
  if (used || b.chosen === t.id) { if (b.chosen === t.id) b.byHand = false; b.chosen = next?.id ?? null; }
  if (used) { const left = mixed(b) && without(c, id => b.takes.some(x => x.id === id), b.chosen); b.comp = left && left.takes.length > 1 ? left : null; if (left?.takes.length === 1) b.chosen = left.takes[0]; }
  selection = null;
  if (!b.takes.length) comping = false;
  saveState();
  show(true);
  const words = `Take ${t.number} deleted. ` + (!used ? '' : !next ? 'This part has no take now. ' : mixed(b) ? `Its place goes to take ${next.number}. ` : `The result is take ${chosen(b).number} now. `), undo = () => node('button', { textContent: 'Undo', onclick: () => { travel('undo'); $('takesNote').textContent = ''; } });
  say(words, undo());
  $('takesNote').replaceChildren(words, undo());
  if (byKey) $('message').querySelector('button').focus();
}

/* ---------- Listening ---------- */

/** The result of the part, from the playhead or from the chosen stretch. */
async function playResult() {
  if (state !== 'idle') return;
  const b = block(), c = decision(b);
  if (!c) { const t = b.takes.at(-1); return t ? playTake(b, t) : hearGuide(); }
  sleepMic(); player.unlock(); stayAwake(); say('');
  const [from, to] = clip(current), w = b.now.words, me = session = { b };
  const first = selection ? Math.max(from, selection.from - 0.4) : head > from + 0.15 && head < w.at(-1)[1] - 0.1 ? head : from;
  me.stop = selection ? Math.min(to, selection.to + 0.3) : to; me.home = selection ? first : from;
  setState('take');
  const s = await sounding(me).catch(() => null);
  if (session !== me) return;
  if (!s) { halt(); return say('This take is not stored any more.'); }
  me.go = t => { me.stop = Math.max(me.stop, t + 0.5); start(t); };
  const start = async t => { const s = await sounding(me); if (session === me) player.play(s.samples, s.map, s.ontime, s.onend, Math.max(0, Math.min(s.samples.length / RATE - 0.06, s.place.moment(t))), s.place); };
  start(first);
}
/** Sound, picture and clock of what is heard now: the result or the guide voice. */
async function sounding(me) {
  const { b } = me, [from, to] = clip(project.blocks.indexOf(b)), w = b.now.words, w0 = w[0][0], w1 = w.at(-1)[1], guide = hearing && await guideSamples();
  const end = () => { if (session !== me) return; head = me.home; halt(); jump(head); };
  let r, place, map;
  if (guide) { place = { film: t => t, moment: t => t }; r = { samples: guide, speech: [w0, w1] }; map = t => ({ at: t, rate: 1 }); }
  else {
    r = await resultOf(b);
    if (!r) return null;
    place = { film: t => toFilm(r.points, t), moment: f => toTake(r.points, f) };
    const [a, z] = r.speech, rate = (w1 - w0) / Math.max(0.05, z - a);
    map = t => { const at = w0 + (t - a) * rate; return at < from ? { at: from, rate: 0 } : at > to ? { at: to, rate: 0 } : { at, rate }; };
  }
  const ontime = t => {
    if (session !== me) return;
    const f = place.film(t);
    if (tracks.drag?.kind !== 'head') { head = f; tracks.moveHead(Math.min(to, Math.max(from, f)), true); }
    highlight(b.now, f);
    $('clock').textContent = Math.max(0, Math.min(t, r.speech[1]) - r.speech[0]).toFixed(1) + ' s';
    $('strip').style.setProperty('--done', Math.max(0, Math.min(1, (f - w0) / (w1 - w0))));
    if (f >= me.stop) end();
  };
  return { samples: guide ? r.samples : await voiced(partOf(b), r.samples), map, ontime, onend: end, place };
}
/** After a change while it plays: the new sound goes on at the same word, without a gap. */
async function hear_() {
  const me = session;
  if (state !== 'take' || !me?.go) { if (state === 'idle') rest(); return; }
  const s = await sounding(me).catch(() => null);
  if (s && session === me) player.swap(s.samples, s.map, s.ontime, s.onend, s.place);
}

async function playTake(b, t) {
  if (state === 'take' || state === 'guide') halt();
  if (state !== 'idle') return;
  sleepMic();
  player.unlock();
  stayAwake();
  say('');
  const me = session = { take: t.id }, to = clip(current)[1], from = t.start ?? clip(current)[0], words = t.only === undefined ? wordsOf(b, t) : b.now;
  $('liveText').textContent = 'Take ' + t.number;
  setState('take');
  const wav = await soundOf(t).catch(() => null);
  if (session !== me) return;
  if (!wav) { halt(); return say('This take is not stored any more.'); }
  const samples = decodeWav(wav), part = { key: t.id, get: async () => samples }, sound = await voiced(part, samples);
  if (session !== me) return;
  const rest_ = [s => {
    const at = from + (s - t.pre) * t.speed;
    return s < t.pre ? { at: from, rate: 0 } : at >= to ? { at: to, rate: 0 } : { at, rate: t.speed };
  }, s => { const f = from + (s - t.pre) * t.speed; if (words.words.length === spans.length) highlight(words, f); if (tracks.drag?.kind !== 'head') tracks.moveHead(head = Math.max(from, Math.min(to, f)), true); timer(Math.max(0, Math.min(s, t.speech[1]) - t.speech[0]), t.only === undefined ? planned(b) : t.spoken); }, () => { head = from; halt(); jump(from); }];
  me.tune = async () => { const x = await voiced(part, samples); if (session === me) player.swap(x, ...rest_); };
  player.play(sound, ...rest_);
}

async function hearGuide() {
  if (state === 'guide') return halt();
  if (state !== 'idle') return;
  say('');
  const me = session = {}, b = block(), [from, to] = clip(current);
  sleepMic();
  soundFor('playback');
  stayAwake();
  video.muted = !project.guide;
  $('liveText').textContent = project.guide ? 'Example' : 'Part ' + (current + 1);
  setState('guide');
  if (Math.abs(video.currentTime - from) > 0.05) video.currentTime = from;
  video.playbackRate = speed;
  await video.play().catch(() => {});                      // inside the tap, or a phone plays no sound
  if (session !== me) return;
  const step = () => {
    if (session !== me) return;
    const t = video.currentTime;
    highlight(b.now, t);
    tracks.moveHead(head = t, true);
    timer(Math.max(0, t - b.first.words[0][0]) / speed, planned(b) / speed);
    if (t >= to || video.ended) { head = from; halt(); return jump(from); }
    if (stuck(me)) rescue();
    requestAnimationFrame(step);
  };
  step();
}

/**
 * A take with its samples and the times of its words. The guide voice says the same words at known times, so the take is
 * matched with it. Without a guide the pauses give the times in the first take, and the others are matched with that one.
 */
async function heard(b, t) {
  const samples = await samplesOf(t), shown = wordsOf(b, t);
  t.times ??= await wordTimes(b, t, samples, shown);
  return { samples, speech: t.speech, film: shown.words, words: t.times, points: ties(shown.words, t.times) };
}
async function wordTimes(b, t, samples, shown) {
  const w = shown.words, through = points => w.map(([a, z]) => { const s = toTake(points, a); return [s, Math.max(s + 0.02, toTake(points, z))]; });
  const guide = t.text === (t.only === undefined ? b.first.text : t.was) && await guideSamples();
  if (guide) return through(match(guide, [w[0][0], w.at(-1)[1]], samples, t.speech));
  const first = b.takes.find(x => x.text === t.text && x.only === t.only && !x.cut) || t;
  if (first === t) return align(analyse(samples).runs, shown);
  const other = await heard(b, first), points = match(other.samples, other.speech, samples, t.speech);
  return other.words.map(([a, z]) => { const s = toTake(points, a); return [s, Math.max(s + 0.02, toTake(points, z))]; });
}
/** What is heard for a part: one take, or one made from pieces of several. */
async function resultOf(b) {
  const c = decision(b), used = c ? b.takes.filter(x => c.takes.includes(x.id)) : [], key = JSON.stringify(c);
  if (!used.length) return null;
  if (b.result?.key === key) return b.result.value;
  const all = new Map();
  for (const x of used) all.set(x.id, await heard(b, x));
  const value = render(c, all);
  if (project && b === block()) { for (const x of project.blocks) if (x !== b) x.result = null; b.result = { key, value }; }        // one part in memory is enough
  return value;
}

/** The words that are heard, as a text for each phrase: pieces of takes with old and new words may be mixed. */
function asHeard(b, result) {
  const lines = b.first.phrases.map((_, k) => { const [from, to] = windowOf(b.first, k); return result.words.filter((_, i) => result.film[i] >= from && result.film[i] < to).map(w => w[2]).join(' '); });
  const now = linesOf(b.now), marks = marksOf(b.now);
  return relay(b.first, lines, lines.map((x, k) => alike(x, now[k]) && wordsIn(x).length === wordsIn(now[k]).length ? marks[k] : null));
}

/* ---------- Effects ---------- */

/** The result of a part, for the effects. The key changes when the sound does. */
function partOf(b) {
  const c = decision(b), used = b.takes.filter(t => c.takes.includes(t.id));
  return { key: used.length < 2 ? used[0].id : JSON.stringify([c, used.map(t => t.times?.flat().reduce((n, x) => n + x, 0))]), get: async () => (await resultOf(b)).samples };
}
/** One plan for all parts. extra: a take that is not in the result, if there is no result yet. Null: no effects in this browser, everything stays raw. */
async function planFx(extra, pause) {
  const parts = [];
  for (const b of project.blocks) if (done(b)) { if (mixed(b)) await resultOf(b); parts.push(partOf(b)); }
  try { return await rack.plan(parts.length ? parts : extra ? [extra] : [], fx, pause); }
  catch (e) {
    if (!fx.on) return null;
    fxFault = String(e?.message || e).slice(0, 200); showFx();
    return null;
  }
}
/** What is heard: with effects, or raw and equally loud. */
async function voiced(part, raw, plan) {
  plan ??= await planFx(part);
  try { return plan ? await rack.play(part, plan) : raw; } catch { return raw; }
}
/** Made before somebody listens, but never beside a recording. */
async function warm(p) {
  if (p.blocks.some(done)) await planFx(null, async () => { do await wait(0); while (state === 'rec' || state === 'wait'); }).catch(() => {});
}
function showFx() {
  dress($('fxOpen'), fx.on && !fxFault ? 'fx' : 'nofx');
  $('fxOpen').setAttribute('aria-label', 'Effects, ' + (fx.on && !fxFault ? 'on' : 'off')); $('fxOpen').title = 'Effects';
  $('fxOn').setAttribute('aria-pressed', fx.on); $('fxOff').setAttribute('aria-pressed', !fx.on); $('fxOn').title = $('fxOff').title = wide.matches ? 'On or off (F)' : '';
  for (const [id, k] of [['fxDeess', 'deess'], ['fxComp', 'comp'], ['fxTone', 'tone']]) { $(id).value = fx[k]; $(id).disabled = !fx.on; $(id).nextElementSibling.textContent = fx[k]; }
  $('fxReset').disabled = ['deess', 'comp', 'tone'].every(k => fx[k] === DEFAULTS[k]) && fx.on;
  $('fxNote').textContent = fxFault ? 'They do not work in this browser.' : '';
}
let tuning = 0, later = 0;
/** A change is heard at once, in what plays now. A slider waits until it rests for a moment. */
function setFx(change, slow = false) {
  fx = clean({ ...fx, ...change });
  if (change.on) fxFault = '';
  showFx();
  clearTimeout(later);
  later = setTimeout(async () => {
    const me = ++tuning, now = session;
    saveState();
    if (now?.go && state === 'take') await hear_(); else if (now?.tune && (state === 'take' || state === 'film')) await now.tune().catch(() => {}); else if (project) warm(project);
    if (me !== tuning) return;
  }, slow ? 140 : 0);
}
function openFx(on) {
  if (on && !(state === 'idle' || state === 'take' || state === 'film' || state === 'guide')) return;
  const inside = $('fx').contains(document.activeElement);
  $('fx').hidden = !on;
  $('fxOpen').setAttribute('aria-expanded', on);
  if (on) { closeChange(true); showFx(); placeFx(); $(fx.on ? 'fxOn' : 'fxOff').focus({ preventScroll: true }); } else if (inside) $('fxOpen').focus({ preventScroll: true });
}
/** Phone: above the buttons, or beside them if the phone lies on its side. */
function placeFx() {
  const e = $('fx');
  if (e.hidden) return;
  if (wide.matches) { e.style.cssText = ''; return; }
  const f = $('foot').getBoundingClientRect(), side = innerWidth > innerHeight;
  Object.assign(e.style, side ? { right: innerWidth - f.left + 'px', bottom: '0' } : { right: '0', bottom: innerHeight - f.top + 'px' });
}
$('fxOpen').onclick = () => openFx($('fx').hidden);
$('fxClose').onclick = () => openFx(false);
$('fxOn').onclick = () => setFx({ on: true });
$('fxOff').onclick = () => setFx({ on: false });
$('fxReset').onclick = () => { setFx({ ...DEFAULTS }); $('fxOn').focus(); };
$('fxDeess').oninput = e => setFx({ deess: +e.target.value }, true);
$('fxComp').oninput = e => setFx({ comp: +e.target.value }, true);
$('fxTone').oninput = e => setFx({ tone: +e.target.value }, true);

/* ---------- The whole film ---------- */

async function guideSamples() {
  if (!project.guide) return null;
  if (!guideTrack) try {
    const ctx = new OfflineAudioContext(1, 1, RATE);
    guideTrack = (await store.within(20000, ctx.decodeAudioData(await project.videoBlob.arrayBuffer()))).getChannelData(0);
  } catch { guideTrack = new Float32Array(0); }
  return guideTrack.length ? guideTrack : null;
}

let reel = null;
async function buildReel() {
  const guide = project.blocks.some(b => !done(b)) ? await guideSamples() : null;
  const parts = [], plan = await planFx();
  for (const [i, b] of project.blocks.entries()) parts.push(await part(b, i));
  async function part(b, i) {
    const t = await resultOf(b), w = b.first.words;
    const base = { gap: gapBefore(i), planned: planned(b) };
    if (t) return { ...base, samples: await voiced(partOf(b), t.samples, plan), speech: t.speech, shown: asHeard(b, t) };
    if (guide) return { ...base, samples: guide, speech: [w[0][0], w.at(-1)[1]] };
    return { ...base, speech: null };
  }
  const { samples, at } = join(parts, tail()), shown = project.blocks.map((b, i) => parts[i].shown || wordsOf(b, chosen(b)));
  // Points that tie the new time to the film: speech starts and ends, straight lines between.
  const ties = [[0, 0], ...at.flatMap(([a, z], i) => { const w = project.blocks[i].first.words; return [[a, w[0][0]], [z, w.at(-1)[1]]]; }), [samples.length / RATE, project.length]];
  const map = s => {
    let k = 0;
    while (k < ties.length - 2 && s >= ties[k + 1][0]) k++;
    const [a, x] = ties[k], [z, y] = ties[k + 1], rate = (y - x) / Math.max(0.01, z - a);
    return { at: Math.min(project.length - 0.05, x + (s - a) * rate), rate };
  };
  return { samples, at, map, length: samples.length / RATE, shown, phrases: shown.map(phraseList) };
}

async function openFilm(from = 0) {
  if (state !== 'idle') return;
  sleepMic();
  player.unlock();
  stayAwake();
  say('');
  setState('busy');
  try { reel = await buildReel(); } catch { setState('idle'); return say('The takes could not be read. Load the page again.'); }
  current = from; selection = null; hearing = false; comping = false;
  $('liveText').textContent = 'All parts';
  playFilm(from ? Math.max(0, reel.at[from][0] - 0.4) : 0);
}
async function playFilm(from) {
  const me = session = { film: true, starting: true, from }, cut = reel.samples.subarray(Math.round(from * RATE));
  me.part = -1;
  setState('film');
  setTimeout(() => { if (session === me) { me.starting = false; buttons(); } }, 1800);
  const rest_ = [s => reel.map(s + from), s => filmAt(me, s + from), () => { if (session === me) { me.starting = false; me.ended = true; buttons(); } }];
  me.tune = async () => { const next = await buildReel(); if (session === me) { reel = next; player.swap(next.samples.subarray(Math.round(from * RATE)), ...rest_); } };
  await player.play(cut, ...rest_);
}
function filmAt(me, s) {
  if (session !== me) return;
  if (me.starting) { me.starting = false; buttons(); }
  const i = Math.max(0, reel.at.findLastIndex(([a]) => s >= a - 0.4)), b = project.blocks[i], shown = reel.shown[i], w = shown.words, [a, z] = reel.at[i];
  if (me.part !== i) {
    me.part = current = i;
    drawStrip();
    drawNotes();
    place();
    redraw();
    buttons();
    const note = done(b) ? '' : `Part ${i + 1} has no take.`;
    if ($('message').textContent !== note) say(note);
  }
  const f = w[0][0] + (s - a) / (z - a) * (w.at(-1)[1] - w[0][0]);
  if (shown.words.length === spans.length) highlight(shown, f);
  if (tracks.drag?.kind !== 'head') tracks.moveHead(head = Math.max(0, Math.min(project.length, f)), true);
  timer(s, reel.length);
  $('strip').style.setProperty('--done', Math.max(0, Math.min(1, (s - a) / (z - a))));
}
/** Film time to time in the joined sound. */
function reelTime(t) {
  const i = Math.max(0, project.blocks.findLastIndex((_, i) => t >= clip(i)[0])), w = project.blocks[i].now.words, [a, z] = reel.at[i];
  return Math.max(0, Math.min(reel.length - 0.1, a + (t - w[0][0]) / (w.at(-1)[1] - w[0][0]) * (z - a)));
}
async function toggleFilm() {
  if (session.ended || !player.playing) return playFilm(0);
  if (player.paused) await player.resume(); else await player.pause();
  buttons();
}

/* ---------- Export ---------- */

function openExport() {
  if (state !== 'idle') return;
  sleepMic();
  const missing = project.blocks.map((b, i) => done(b) ? 0 : i + 1).filter(Boolean);
  const lines = project.blocks.map((b, i) => { const t = mixed(b) ? null : chosen(b); return !t ? '' : t.problem ? `Part ${i + 1}: ${t.problem}` : ''; }).filter(Boolean);
  project.blocks.forEach((b, i) => { const n = behind(b).length; if (n) lines.push(`Part ${i + 1}: ${n === 1 ? 'one phrase has' : n + ' phrases have'} the old words.`); });
  if (missing.length) lines.unshift(missing.length > 1 ? `Parts ${missing.join(', ')} have no take.` : `Part ${missing[0]} has no take.`);
  if (fxFault && fx.on) lines.push('Effects do not work in this browser. The voice is sent without them.');
  $('exportList').replaceChildren(...lines.map(textContent => node('li', { textContent })));
  $('exportDone').textContent = '';
  $('exportTitle').textContent = sendWord();
  const share = canShare();
  $('exportShare').hidden = !share;
  $('exportSave').className = share ? '' : 'solid';
  prepareZip();
  $('export').showModal();
}

export async function makeZip() {
  const r = x => Math.round(x * 1000) / 1000, two = n => String(n).padStart(2, '0'), files = [];
  const about = (t, file) => ({ file, number: t.number, length: r(t.length), speech: t.speech.map(r), spoken: r(t.spoken), pace: t.speed,
    picture_starts: t.pre, ...(t.start === undefined ? {} : { film_starts: r(t.start) }), peak_db: r(t.peak), level_db: r(t.level), lost_samples: t.lost, cut_off: !!t.cut, voice_processing: t.processed ?? null, problem: t.problem, recorded: new Date(t.made).toISOString() });
  const blocks = [], plan = await planFx();
  for (const [i, b] of project.blocks.entries()) {
    const c = mixed(b), t = c ? null : chosen(b), sound = await resultOf(b), w = sound ? asHeard(b, sound) : b.now;
    const plan0 = w.words[0][0], raw = new Map(), other = b.takes.filter(x => x !== t).map(x => {
      const file = `other-takes/block-${two(i + 1)}-take-${two(x.number)}.wav`;
      files.push([file, () => soundOf(x)]);
      raw.set(x.id, file);
      return { ...about(x, file), text: x.text, ...(x.only === undefined ? {} : { phrase: x.only + 1 }) };
    });
    const file = `chosen/block-${two(i + 1)}.wav`;
    let take = null;
    if (t) { take = about(t, file); files.push([file, () => soundOf(t)]); }
    if (c) {
      const wav = encodeWav(sound.samples), { peak, level, problem } = analyse(sound.samples), byId = id => b.takes.find(x => x.id === id);
      const longest = sound.pieces.reduce((a, p) => p.to - p.from > a.to - a.from ? p : a);
      files.push([file, () => wav]);
      take = { file, number: byId(longest.take).number, length: r(sound.samples.length / RATE), speech: sound.speech.map(r), spoken: r(sound.speech[1] - sound.speech[0]),
        peak_db: r(peak), level_db: r(level), problem, pieces: sound.pieces.map(p => ({ take: byId(p.take).number, file: raw.get(p.take), from: r(p.from), to: r(p.to), at: r(p.at),
          text: sound.words.slice(p.first, p.first + p.count).map(x => x[2]).join(' ') })), film_cuts: c.cuts.map(r) };
    }
    // The same take with effects: as long as the raw one, sample for sample at the same time.
    if (take && plan?.on) { take.processed = `processed/block-${two(i + 1)}.wav`; files.push([take.processed, async () => encodeWav(await rack.final(partOf(b), plan))]); }
    // Rough times inside the take, from its pauses.
    const words = sound ? sound.words.map(([s, e, x]) => [r(s), r(e), x]) : w.words.map(([s, e, x]) => [r(s - plan0), r(e - plan0), x]);
    const was = linesOf(b.first), now = linesOf(b.now), said = sound && linesOf(w), changes = was.flatMap((original, k) => now[k] === original && (!said || said[k] === original) ? [] : [{ phrase: k + 1, original, text: now[k], recorded: !!said && alike(said[k], now[k]), ...(said && !alike(said[k], now[k]) ? { heard: said[k] } : {}) }]);
    const marks0 = marksOf(b.first), marks1 = marksOf(b.now), emphasis = was.flatMap((original, k) => !alike(original, now[k]) || same(marks0[k], marks1[k]) ? [] : [{ phrase: k + 1, original: write(original, marks0[k]), text: write(now[k], marks1[k]) }]);
    blocks.push({ number: i + 1, text: w.text, original_text: b.first.text, changed: w.text !== b.first.text, changes, stress: w.stress, emphasis_changes: emphasis, planned: r(planned(b)), gap_before: r(gapBefore(i)),
      film: [r(plan0), r(w.words.at(-1)[1])], take, phrases: phraseList({ ...w, words }).map(p => ({ text: p.text, start: p.start, end: p.end })), words, other_takes: other });
  }
  const old = project.old.map((t, i) => { const file = `other-takes/old-script-${two(i + 1)}.wav`; files.push([file, () => soundOf(t)]); return { ...about(t, file), text: t.text }; });
  const info = { format: 'voicebooth-takes', version: 1, project: project.id, title: project.title, exported: new Date().toISOString(),
    sample_rate: RATE, text: blocks.map(b => b.text).join('\n\n'), film_length: project.length, film_fixed: !!project.film_fixed, effects: { ...fx, on: !!plan?.on, ...(plan?.on ? { gain_in_db: plan.db, gain_out_db: plan.out, used: numbers(fx), de_esser: 'Airwindows DeEss' } : {}), ...(fxFault ? { problem: fxFault } : {}) }, tail: r(tail()), blocks, old_script_takes: old };
  return writeZip([['voicebooth.json', JSON.stringify(info, null, 1)], ...files]);
}

/** Where the browser cannot share a file, it is saved, and the button says so. */
const sendWord = () => canShare() ? 'Send' : 'Save';
function canShare() {
  try { return PHONE && !!navigator.canShare?.({ files: [new File(['x'], 'x.zip', { type: 'application/zip' })] }); } catch { return false; }
}

/** The zip is made when the box opens: a phone shares only straight after a tap. */
let zip = null;
async function prepareZip() {
  const me = zip = {}, some = project.blocks.some(b => b.takes.length);
  $('exportShare').disabled = $('exportSave').disabled = true;
  if (!some) return;
  $('exportDone').textContent = 'Getting ready';
  try {
    const d = new Date(), stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const file = new File([await makeZip()], `${project.id}-voice-${stamp}.zip`, { type: 'application/zip' });
    if (zip !== me) return;
    me.file = file;
    $('exportDone').textContent = `${canShare() ? '' : 'Save the file, then send it back. '}${(file.size / 1e6).toFixed(1)} MB`;
    $('exportShare').disabled = $('exportSave').disabled = false;
  } catch { if (zip === me) $('exportDone').textContent = 'The file could not be made. Load the page again. Your takes are safe.'; }
}

async function shareZip() {
  try {
    await navigator.share({ files: [zip.file] });
    $('exportDone').textContent = 'Keep your takes until the file has arrived.';
  } catch (e) {
    if (e.name === 'AbortError') return;
    saveZip();                                             // some phones do not share a zip
    $('exportDone').textContent = `This phone cannot send it from here. ${zip.file.name} is in Downloads. Attach it to a message.`;
  }
}

function saveZip() {
  const link = URL.createObjectURL(zip.file), a = node('a', { href: link, download: zip.file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(link), 60000);
  $('exportDone').textContent = `${zip.file.name} is in ${IOS ? 'Files, Downloads' : 'Downloads'}. Send that file back.`;
}

/* ---------- Boxes for writing ---------- */

const fingers = matchMedia('(pointer: coarse)');
let readSize = 34;                                         // the type of the large script, for writing on a phone
/** What can be seen: the keyboard of a phone covers the page, it does not make it smaller. */
function visible() {
  const H = document.documentElement.clientHeight, v = window.visualViewport, zoom = v?.scale || 1;
  const h = v ? Math.min(H, v.height * zoom) : H;
  return { W: innerWidth, H, h, top: v && zoom < 1.01 ? Math.max(0, v.offsetTop) : 0, keyboard: h < H - 90 };
}
/** e takes all that can be seen, the words take what the bar and the buttons leave. */
function fill(e, text, most) {
  const { W, H, h, top, keyboard } = visible(), flat = W >= 540 && H <= 500;
  e.classList.toggle('flat', flat);
  e.classList.toggle('low', h < (flat ? 190 : 310));
  e.classList.toggle('typing', keyboard);
  Object.assign(e.style, { top: top + 'px', height: h + 'px' });
  if (e.dataset.across !== String(W)) { e.dataset.across = W; text.style.fontSize = most + 'px'; }
  // The keyboard comes a moment later. The type is chosen for the room that stays then, so that it does not change in between.
  fitType(text, Math.max(60, text.clientHeight - (fingers.matches && !keyboard ? h * (flat ? 0.6 : 0.52) : 0)));
}
/** Smaller type until all words can be seen, down to 20; then the box scrolls. It does not grow again while writing. */
function fitType(text, room) {
  const seen = text.scrollTop;
  let size = parseFloat(text.style.fontSize);
  Object.assign(text.style, { flex: 'none', height: '0', minHeight: '0' });
  while (size > 20 && text.scrollHeight > room) text.style.fontSize = --size + 'px';
  Object.assign(text.style, { flex: '', height: '', minHeight: '' });
  text.scrollTop = seen;
}
/** The words of a whole part. */
function placeEditor() {
  const e = $('editor'), text = $('editText'), all = !wide.matches || fingers.matches;
  if (!e.open) return;
  if (e.classList.contains('full') !== all) { e.classList.toggle('full', all); e.style.cssText = ''; delete e.dataset.across; }
  if (all) return fill(e, text, readSize);
  text.style.fontSize ||= '26px';
  fitType(text, text.clientHeight);
}
/** A script has no line breaks: pasted ones become spaces. */
function oneLine(e) {
  if (!/[\r\n]/.test(e.value)) return;
  const flat = x => x.replace(/\s*[\r\n]+\s*/g, ' '), at = flat(e.value.slice(0, e.selectionEnd)).length;
  e.value = flat(e.value); e.setSelectionRange(at, at);
}
/** Enter saves. Some keyboards send no key, only the line break. */
const enterSaves = (e, save) => e.addEventListener('beforeinput', x => { if (/^insert(LineBreak|Paragraph)$/.test(x.inputType) && !x.isComposing) { x.preventDefault(); save(); } });
const replace = () => { placeChange(); placeEditor(); };
window.visualViewport?.addEventListener('resize', replace);
window.visualViewport?.addEventListener('scroll', replace);

/* ---------- Editing words ---------- */

const box = id => { if (state === 'idle') $(id).showModal(); };
$('edit').onclick = () => { $('editText').value = marked(block().now); $('editReset').hidden = block().now === block().first; box('editor'); freshEditor(); };
function freshEditor() { const e = $('editText'); delete $('editor').dataset.across; e.style.fontSize = ''; placeEditor(); e.focus({ preventScroll: true }); e.setSelectionRange(0, 0); e.scrollTop = 0; }
$('editText').oninput = () => { oneLine($('editText')); placeEditor(); };
enterSaves($('editText'), () => $('editSave').click());
$('editText').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('editSave').click(); } };
$('editor').querySelector('form').onsubmit = () => {
  const b = block(), { text, stress } = parse($('editText').value);
  if (!text) return;
  let at = 0;
  const lines = spread(b.first, text), marks = lines.map(x => { const n = wordsIn(x).length, mine = stress.filter(i => i >= at && i < at + n).map(i => i - at); at += n; return mine; });
  setWords(b, relay(b.first, lines, marks));
};
/** A text as it is typed: _word_ is stressed. */
const marked = b => write(b.text, b.stress), markedLine = (b, k) => write(linesOf(b)[k], marksOf(b)[k]);
function setWords(b, now) {
  const moved = !same(marksOf(now), marksOf(b.now)), words = !same(linesOf(now), linesOf(b.now));
  if (!moved && !words) return false;
  if (moved) remember('voiceboothStress', '1');
  history_.add(snapshot()); history_.kind = '';
  b.now = now;
  saveState();
  show(true);
  const n = words ? behind(b).length : 0;
  say(n ? `Changed. The takes have the old words${n > 1 ? ` in ${n} phrases` : ''}.` : '');
  return true;
}
$('editReset').onclick = () => { $('editText').value = marked(block().first); freshEditor(); };

/* ---------- One phrase with other words ---------- */

let change = null;                                         // {b, k, full}: the phrase that is open for writing
const STATES = { fits: 'fits', tight: 'tight: speak a little faster', long: 'too long' };
/** Length of each phrase in the takes, for the estimate. */
function spokenLines(b) {
  const c = decision(b);
  return b.takes.filter(t => t.times && !t.cut).flatMap(t => {
    const w = wordsOf(b, t), all = linesOf(w), out = new Map();
    if (t.times.length !== w.words.length) return [];
    w.phrases.forEach((from, i) => { const k = homeOf(w, i), to = (w.phrases[i + 1] ?? w.words.length) - 1, x = out.get(k); out.set(k, { from: x?.from ?? t.times[from][0], to: t.times[to][1], after: t.times[to + 1]?.[0] }); });
    return [...out].map(([k, x]) => ({ k, text: t.only === undefined ? all[k] : t.text, length: x.to - x.from, pause: x.after === undefined ? 0.4 : x.after - x.to, used: !!c && takeAt(c, mid(b, k)) === t.id }));
  });
}
function verdicts(b, lines) {
  const i = project.blocks.indexOf(b), list = phraseList(b.first), after = i + 1 < project.blocks.length ? gapBefore(i + 1) : tail();
  return judge({ film: list.map((p, k) => ({ text: p.text, length: p.end - p.start, pause: list[k + 1] ? list[k + 1].start - p.end : after })), lines, heard: change.heard, others: change.others,
    sure: !!project.guide || !!project.timed, fixed: !!project.film_fixed });
}
function openChange(at) {
  const b = block();
  if (change) closeChange(true);
  // The phrase that was named, else the chosen one, else the one at the playhead.
  const rows = phraseList(b.now), g = gapsOf(b.now.words), p = at ?? Math.max(0, rows.findLastIndex((p, k) => !k || g[p.from - 1] <= (selection ? Math.max(selection.from, 0) + 0.01 : head)));
  const k = homeOf(b.now, p);
  change = { b, k, heard: spokenLines(b), others: project.blocks.filter(x => x !== b).flatMap(spokenLines) };
  const whole = b.first.phrases.length < 2;
  selection = whole ? null : { from: windowOf(b.first, k)[0], to: windowOf(b.first, k)[1] };
  say('');
  $('changeText').value = markedLine(b.now, k);
  $('changeHint').hidden = !!remember('voiceboothStress');
  $('changeRecord').hidden = !whole && !b.takes.some(full);
  if (mode() !== 'edit') readSize = Math.max(28, Math.min(44, parseFloat(getComputedStyle($('text')).fontSize)));
  delete $('change').dataset.across;
  $('change').hidden = false;
  mark();
  weighChange();
  placeChange();
  $('changeText').focus({ preventScroll: true });
  $('changeText').setSelectionRange(1e6, 1e6);
}
/** Bar and numbers, at every key. */
function weighChange() {
  const { b, k } = change, { text, stress } = parse($('changeText').value), lines = linesOf(b.now).map((x, i) => i === k ? text : x), v = verdicts(b, lines), one = v.phrases[k], all = v.part, first = linesOf(b.first)[k];
  const long = project.film_fixed ? 'too long for the film' : 'too long', name = x => x.state === 'long' ? long : STATES[x.state];
  $('change').dataset.fit = one.state;
  $('gauge').style.setProperty('--need', Math.min(1, one.ratio / 1.5));
  const time = x => `${x.need.toFixed(1)} of ${x.slot.toFixed(1)} s, `;
  $('changeFit').replaceChildren(text ? time(one) : 'This phrase is left out', ...(text ? [node('strong', { textContent: name(one) })] : []));
  $('changeSyl').textContent = one.syl + (one.syl === 1 ? ' syllable' : ' syllables') + (text === first ? '' : `, was ${one.was}`);
  $('changePart').textContent = b.first.phrases.length > 1 ? `Whole part: ${time(all)}${name(all)}` : '';
  $('changeWas').hidden = text === first && same(stress, marksOf(b.first)[k]);
  $('changeWas').title = `Back to \u201c${first}\u201d`;
}
/** On a computer it lies on the phrase, in the same type. Where fingers type it fills what the keyboard leaves free. */
function placeChange() {
  const e = $('change'), text = $('changeText'), side = $('changeSide');
  if (!change) return;
  if (!project || change.b !== block() || state !== 'idle') return closeChange(false);
  const all = !wide.matches || fingers.matches, home = $(all ? 'booth' : 'sheet');
  if (e.parentNode !== home) { const at = document.activeElement === text; home.append(e); if (at) text.focus({ preventScroll: true }); }
  if (e.classList.contains('full') !== all) { e.classList.toggle('full', all); for (const x of [e, text, side]) x.style.cssText = ''; }
  if (all) return fill(e, text, readSize);
  const row = tracks.rows.find(r => r.block === current && r.home === change.k), y = row ? parseFloat(row.style.top) : 0, look = getComputedStyle(row || tracks.text), type = parseFloat(look.fontSize), roll = $('roll');
  const left = parseFloat(tracks.text.style.left), room = roll.clientWidth - left - 4, beside = tracks.script + 348 <= room, wideSide = Math.min(340, room);
  // The words must not move when writing starts: same place, type, edges and spaces as the phrase below.
  Object.assign(text.style, { width: tracks.script + 'px', fontSize: type + 'px', wordSpacing: 0.24 * type - spaceOf(look) + 'px', padding: `3px ${parseFloat(look.paddingRight) - 1}px 7px ${parseFloat(look.paddingLeft) - 1}px` });
  side.style.width = wideSide + 'px';
  const seen = text.scrollTop, sheet = $('sheet').offsetHeight, S = side.offsetHeight, most = roll.clientHeight - (beside ? 0 : S) - 2;
  text.style.height = '0';
  const T = Math.max(44, Math.min(most, Math.max(row?.offsetHeight || 0, text.scrollHeight + 2)));
  text.style.height = T + 'px';
  text.scrollTop = seen;
  let at = Math.max(0, Math.min(y, sheet - T)), under = Math.min(at, sheet - S);
  if (!beside) { if (at + T + S <= sheet) under = at + T; else if (at >= S) under = at - S; else { at = Math.max(0, sheet - S - T); under = at + T; } }
  const top = Math.max(0, Math.min(at, under)), end = Math.max(at + T, under + S);
  text.style.top = at - top + 'px';
  Object.assign(side.style, { top: under - top + 'px', left: beside ? tracks.script + 8 + 'px' : '0' });
  Object.assign(e.style, { left: left + 'px', top: top + 'px', width: (beside ? tracks.script + 8 + wideSide : Math.max(tracks.script, wideSide)) + 'px', height: end - top + 'px' });
  if (top < roll.scrollTop) roll.scrollTop = top; else if (end > roll.scrollTop + roll.clientHeight) roll.scrollTop = end - roll.clientHeight;
}
const pen = document.createElement('canvas').getContext('2d');
const spaceOf = look => { pen.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`; return pen.measureText(' ').width; };

/** Returns the number of the phrase, or -1 if it cannot stay like this. */
function closeChange(keep) {
  if (!change) return -1;
  const { b, k } = change, { text, stress } = parse($('changeText').value), lines = linesOf(b.now).map((x, i) => i === k ? text : x), marks = lines.map((_, i) => i === k ? stress : b.now.marks?.[i] ?? null);
  change = null;
  $('change').hidden = true;
  if (document.activeElement === $('changeText')) $('changeText').blur();
  if (!keep) return k;
  if (!lines.some(Boolean)) { say('A part needs some words.'); return -1; }
  const old = linesOf(b.now)[k];
  if (setWords(b, relay(b.first, lines, marks)) && text !== old && text && behind(b).includes(k)) $('message').append(node('button', { textContent: 'Record phrase', onclick: () => recordPhrase(k) }));
  return k;
}
function recordPhrase(k) {
  const b = block();
  if (state !== 'idle' || !linesOf(b.now)[k]) return;
  if (b.first.phrases.length > 1 && !(decision(b) && b.takes.some(full))) return say('Record the whole part first.');
  record(false, false, k);
}
$('change').onsubmit = e => { e.preventDefault(); closeChange(true); };
$('changeText').oninput = () => { oneLine($('changeText')); weighChange(); placeChange(); };
enterSaves($('changeText'), () => closeChange(true));
$('changeText').onkeydown = e => {
  if (e.isComposing) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeChange(false); }
  else if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) $('changeRecord').click(); else closeChange(true); }
};
// On a phone on its side a message lies over the words: a tap on it takes it away.
$('message').onclick = e => { if (e.target === $('message') && !wide.matches) say(''); };
$('changeCancel').onclick = () => closeChange(false);
$('changeWas').onclick = () => { $('changeText').value = markedLine(change.b.first, change.k); delete $('change').dataset.across; weighChange(); placeChange(); $('changeText').focus(); };
$('changeStress').onpointerdown = e => e.preventDefault();       // the keyboard of a phone stays open
$('changeStress').onclick = () => { const e = $('changeText'), t = toggle(e.value, e.selectionStart, e.selectionEnd); e.value = t.text; e.focus({ preventScroll: true }); e.setSelectionRange(t.from, t.to); weighChange(); placeChange(); };
$('changeRecord').onclick = () => { const k = closeChange(true); if (k >= 0) recordPhrase(k); };
// A click anywhere else keeps the words, like leaving a cell of a table.
addEventListener('click', e => { if (change && !e.target.closest?.('#change')) closeChange(true); }, true);

/* ---------- Buttons and keys ---------- */

function main() {
  if (state === 'rec') finish(false);
  else if (state === 'wait') session.go?.(performance.now());
  else if (state === 'idle') record();
  else if (state === 'film') toggleFilm();
  else if (state !== 'busy') halt();
}
$('record').onclick = main;
$('listen').onclick = () => { const b = block(), t = best(b); if (state === 'rec' || state === 'wait') quit(); else if (state === 'film') halt(); else if (t && mode() === 'read' && b.takes.at(-1).only === undefined) playTake(b, b.takes.at(-1)); else if (t) playResult(); else hearGuide(); };
$('next').onclick = () => {
  if (state === 'film') { halt(); openExport(); } else if (state === 'rec') finish(true); else if (project.blocks.every(done)) openFilm(); else go(done(block()) ? open_() : current + 1);
};
document.querySelectorAll('#looks button').forEach(e => { e.onclick = () => setLook(e.dataset.look); });
$('notes').onclick = () => box('notesBox');
/** Phone: to the screen with all takes or back. Part, playhead and chosen phrase stay. */
let kept = null;                                           // where the takes stood: {part, top, pan}
function setComping(on) {
  if (wide.matches || on === comping || (state !== 'idle' && state !== 'take') || (on && !block().takes.length)) return;
  if (state === 'take') halt();
  if (!on) kept = { part: current, top: $('roll').scrollTop, pan: tracks.pan };
  comping = on;
  const e = $('tracks');
  e.classList.remove('from-left', 'from-right'); void e.offsetWidth; e.classList.add(on ? 'from-right' : 'from-left');
  show(true);
  if (!on) return;
  teach();
  if (kept?.part === current) { tracks.panTo(kept.pan); $('roll').scrollTop = kept.top; } else tracks.show(head);
}
$('toTakes').onclick = () => setComping(true);
$('toRecord').onclick = () => setComping(false);
// A swipe sideways does the same. Not from the very edge, that is the way back of the phone. The lanes come first while they can move.
{
  let from = null;
  $('booth').addEventListener('pointerdown', e => { from = e.pointerType === 'touch' && e.isPrimary && e.clientX > 24 && e.clientX < innerWidth - 24 && !e.target.closest('#now, #foot, #change') ? e : null; });
  $('booth').addEventListener('pointercancel', () => { from = null; });
  addEventListener('pointerup', e => {
    if (!from || e.pointerId !== from.pointerId) return;
    const dx = e.clientX - from.clientX, dy = e.clientY - from.clientY, held = tracks.drag && tracks.drag.kind !== 'swipe';
    from = null;
    if (!held && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) setComping(dx < 0);
  }, true);
}
$('undo').onclick = () => travel('undo');
$('redo').onclick = () => travel('redo');
$('snap').onclick = () => { snapping = !snapping; tracks.model.snap = snapping; buttons(); };
$('cutHere').onclick = cutHere;
$('zoomIn').onclick = () => tracks.setZoom(tracks.zoom * 1.4);
$('zoomOut').onclick = () => tracks.setZoom(tracks.zoom / 1.4);
const setFilmView = on => { filmView = on; tracks.zoom = 1; redraw(); tracks.show(head); buttons(); };
$('fitPart').onclick = () => setFilmView(false);
$('fitFilm').onclick = () => setFilmView(true);
$('filmTop').onclick = () => openFilm();
$('exportTop').onclick = () => openExport();
$('parts').onclick = () => {
  const film = state === 'film';
  if (film && player.playing && !player.paused) toggleFilm();
  drawParts();
  $('partsBox').showModal();
};
/** What the menu shows now. */
function settings() {
  const some = project.blocks.some(b => b.takes.length) || project.old.length > 0;
  $('guide').hidden = $('hearBox').hidden = !project.guide;
  $('recordAll').hidden = project.blocks.length < 2;
  $('exportOpen').querySelector('span').textContent = sendWord();
  $('takesList').hidden = !block().takes.length;
  for (const id of ['filmOpen', 'exportOpen', 'erase']) $(id).hidden = !some;
  $('micRow').hidden = !armed || $('micSelect').options.length < 2;
  $('placeRow').hidden = !$('tracks').dataset.over;
  $('speed').value = Math.round(speed * 100);
  $('speedText').textContent = Math.round(speed * 100) + '%';
  $('hear').checked = hear;
  $('fixed').checked = !!project.film_fixed;
}
$('more').onclick = () => { settings(); box('menu'); };
/** A row of the menu closes it first. */
const row = (id, run) => { $(id).addEventListener('click', () => { $('menu').close(); run(); }); };
row('guide', hearGuide);
row('takesList', () => { $('takesNote').textContent = ''; box('takesBox'); });
row('recordAll', () => { current = 0; show(); record(true); });
row('filmOpen', () => openFilm());
row('exportOpen', openExport);
$('edit').addEventListener('click', () => $('menu').close());
$('exportSave').onclick = saveZip;
$('exportShare').onclick = shareZip;
$('export').addEventListener('close', () => { zip = null; });
$('micSelect').onchange = async e => { await startMic(e.target.value); sleepMic(); buttons(); };
$('speed').oninput = e => { speed = e.target.value / 100; $('speedText').textContent = e.target.value + '%'; rest(); };
$('speed').onchange = saveState;
$('fixed').onchange = e => { project.film_fixed = e.target.checked; saveState(); };
$('hear').onchange = e => { hear = e.target.checked; };
$('low').checked = remember('voiceboothLow') === '1';
$('low').onchange = e => { remember('voiceboothLow', e.target.checked ? '1' : ''); place(); };
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d && !d.querySelector('textarea')) { const r = d.getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) d.close(); } }));

for (const id of ['hear', 'fixed', 'micSelect']) $(id).addEventListener('change', () => $(id).blur());      // so that Space records again
row('erase', () => {
  const n = project.blocks.reduce((x, b) => x + b.takes.length, project.old.length);
  $('confirmText').textContent = n === 1 ? 'Delete the take?' : `Delete all ${n} takes?`;
  $('confirmYes').onclick = async () => {
    $('confirm').close();
    try { await store.eraseTakes(project.id); } catch { return storageFailed(); }
    project.old = [];
    for (const b of project.blocks) { b.takes = []; b.chosen = null; b.comp = null; b.byHand = false; b.result = null; b.gone.clear(); }
    rack.clear();
    history_ = new History(); selection = null; comping = false;
    saveState(); say(''); show();
  };
  $('confirm').showModal();
});
$('leave').onclick = () => { if (state !== 'busy') history.back(); };
/** The back button and the back gesture of a phone close what is open before they leave the project. */
addEventListener('popstate', () => {
  if (body.dataset.view !== 'booth') { if (history.state?.booth) history.back(); return; }
  const box = document.querySelector('dialog[open]');
  if (box || change || !$('fx').hidden || state !== 'idle' || comping) {
    history.pushState({ booth: true }, '');
    if (box) box.close(); else if (!$('fx').hidden) openFx(false); else if (change) closeChange(false); else if (state === 'idle') setComping(false); else if (state === 'rec') finish(false, 'You went back.'); else if (state !== 'busy') halt();
    return;
  }
  mic.close();
  armed = false;
  lock?.release().catch(() => {});
  video.removeAttribute('src'); video.load();
  URL.revokeObjectURL(url); url = '';
  project = null; openFx(false); rack.clear();
  try { delete sessionStorage.voicebooth; } catch {}
  body.dataset.view = 'start';
  document.title = 'voicebooth';
  showRecent();
});

const typing = e => e.target.closest?.('textarea, select, input:not([type=checkbox]):not([type=range])');
addEventListener('keydown', e => {
  if (body.dataset.view !== 'booth' || typing(e) || document.querySelector('dialog[open]')) return;
  if ((e.metaKey || e.ctrlKey) && !e.altKey && /^[zy]$/i.test(e.key)) { e.preventDefault(); return travel(e.shiftKey || /y/i.test(e.key) ? 'redo' : 'undo'); }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const edit = mode() === 'edit' && (state === 'idle' || state === 'take');
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    if (state === 'rec' && session.all) finish(true); else main();
  } else if (e.key === 'Escape') { if (!$('fx').hidden && state !== 'rec' && state !== 'wait' && (state === 'idle' || $('fx').contains(document.activeElement))) openFx(false); else if (state === 'idle' && selection) { selection = null; mark(); } else quit(); }
  else if (e.target.type === 'range') return;
  else if (e.key === 'f' && (edit || state === 'idle' || state === 'film' || state === 'take')) setFx({ on: !fx.on });
  else if (e.key === 'ArrowDown') { e.preventDefault(); go(current + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); go(current - 1); }
  else if (edit && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
  else if (edit && /^[1-9]$/.test(e.key)) { const t = block().takes.find(t => t.number === +e.key); if (t) tracks.act.use(current, t.id); }
  else if (edit && e.key === 'c') cutHere();
  else if (edit && e.key === 'e') { e.preventDefault(); tracks.act.rewrite(current); }
  else if (edit && e.key === 'r' && selection && state === 'idle') { const b = block(), k = linesOf(b.now).findIndex((_, k) => mid(b, k) > selection.from && mid(b, k) < selection.to); if (k >= 0) recordPhrase(k); }
  else if (edit && (e.key === '+' || e.key === '=')) $('zoomIn').click();
  else if (edit && e.key === '-') $('zoomOut').click();
  else if (e.key === 'p' && (state === 'idle' || state === 'take' || state === 'guide')) { if (state === 'idle') { if (!$('listen').disabled) $('listen').click(); } else halt(); }
  else if (e.key === 's' && state === 'film') $('next').click();
  else if (e.key === 'v' && !wide.matches) setLook(ORDER[(ORDER.indexOf(look) + 1) % ORDER.length]);
});
// Space always records, so it must not also press the button that has the focus.
addEventListener('keyup', e => { if (e.code === 'Space' && body.dataset.view === 'booth' && !typing(e) && !document.querySelector('dialog[open]')) e.preventDefault(); });
addEventListener('beforeunload', e => { if (state === 'rec' || (project && !saving && project.blocks.some(b => b.takes.length))) e.preventDefault(); });
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden) return;
  if (state === 'rec') await finish(false, PHONE ? 'The screen locked or another app opened.' : 'The page was hidden.');
  else if (state !== 'idle' && state !== 'busy') halt();
  if (PHONE && document.hidden && state === 'idle') { mic.close(); buttons(); }
});
wide.addEventListener('change', arrange);
arrange();
new ResizeObserver(() => { place(); replace(); }).observe(booth);
new ResizeObserver(place).observe($('foot'));
document.fonts?.ready.then(() => { place(); redraw(); });

/* ---------- Start screen ---------- */

$('openFile').onclick = () => $('projectInput').click();
$('projectInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };
$('tryDemo').onclick = () => open(async () => {
  try { const r = await fetch('demo/demo.voicebooth', { signal: AbortSignal.timeout?.(30000) }); if (!r.ok) throw 0; return await r.blob(); } catch { throw new Error('The demo did not load. Are you online?'); }
});
$('usePlain').onclick = () => { $('plainError').hidden = true; $('plain').showModal(); };
$('plainFile').onchange = async e => { const f = e.target.files[0]; if (f) $('plainText').value = await f.text(); };
$('plainGo').onclick = async () => {
  const wrong = t => { $('plainError').hidden = !t; $('plainError').textContent = t; }, f = $('plainVideo').files[0], text = $('plainText').value;
  if (!f) return wrong('Choose a video.');
  if (!text.trim()) return wrong('Add the script.');
  const probe = node('video', { preload: 'metadata', src: URL.createObjectURL(f) });
  const length = await new Promise(ok => { probe.onloadedmetadata = () => ok(probe.duration); probe.onerror = () => ok(0); });
  URL.revokeObjectURL(probe.src);
  if (!length || !isFinite(length)) return wrong('This browser cannot play that video. An MP4 with H.264 works everywhere.');
  const blocks = roughBlocks(text, length);
  if (!blocks) return wrong('The video is too short for this script.');
  const title = f.name.replace(/\.[^.]+$/, ''), name = /webm/.test(f.type) ? 'video.webm' : 'video.mp4';
  const p = { format: 'voicebooth-project', version: 1, id: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${keyOf(title + f.size)}`.replace(/^-/, ''),
    title, video: name, guide: $('plainGuide').checked, length, timed: false, blocks };
  $('plain').close();
  await open(await writeZip([['project.json', JSON.stringify(p)], [name, f]]));
};
let drags = 0;
addEventListener('dragenter', e => { e.preventDefault(); drags++; body.classList.add('dragging'); });
addEventListener('dragleave', () => { if (--drags <= 0) { drags = 0; body.classList.remove('dragging'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); drags = 0; body.classList.remove('dragging');
  const f = e.dataTransfer.files[0];
  if (!f || state !== 'idle' || document.querySelector('dialog[open]')) return;
  if (/^video\//.test(f.type)) { const d = new DataTransfer(); d.items.add(f); $('plainVideo').files = d.files; $('plainError').hidden = true; $('plain').showModal(); }
  else open(f);
});
showRecent();
reopen();
