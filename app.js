(() => {
'use strict';

/* ---------- Data ---------- */
const WORDS = window.WORD_SMART.words;
const ROOTS = window.WORD_SMART.roots;
const wordById = new Map(WORDS.map((w) => [w.id, w]));
const rootById = new Map(ROOTS.map((r) => [r.id, r]));
// One shape for both kinds of card. Keys: "w:abstruse", "r:r2".
const ITEMS = new Map();
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
for (const w of WORDS) ITEMS.set('w:' + w.id, { key: 'w:' + w.id, kind: 'w', name: w.word, text: w.definition, src: w, find: plain(w.word), body: plain(w.definition + ' ' + Object.values(w.definitions).join(' ')) });
for (const r of ROOTS) {
  r.shown = [...new Set(r.examples)]; // the PDF prints a few examples twice
  ITEMS.set('r:' + r.id, { key: 'r:' + r.id, kind: 'r', name: r.root, text: r.meaning, src: r, find: plain(r.root), body: plain(r.meaning), ex: r.shown.map(plain) });
}
const ALL = [...ITEMS.values()];

const STATUS = { review: 'Needs Review', learning: 'Learning', mastered: 'Mastered', new: 'New' };
const DECKS = { all: 'All', SAT: 'SAT', GRE: 'GRE', both: 'SAT + GRE', starred: 'Starred', review: 'Needs Review' };

/* ---------- Profiles and saved progress ----------
   wordsmart_v2_profiles          the list of profiles on this device, and which one is active
   wordsmart_v2_state_<profileId> everything one person has done; never shared between profiles */
const K_LIST = 'wordsmart_v2_profiles';
const K_STATE = 'wordsmart_v2_state_';
const K_OPEN = 'wordsmart_v2_unlocked';
const K_V1 = 'word-smart-progress-v1';
const AVATARS = '🦉 🦊 🐼 🐯 🦁 🐸 🐙 🦄 🐢 🐧 🐨 🐝 🦋 🐬 🦖 🐱 📚 📖 ✏️ 🎓 🧠 🚀 ⭐ 🎯'.split(' ');
// bar = header colour; day/night = accent on light and dark cards
const ACCENTS = {
  cobalt: { bar: '#1b2f9e', day: '#1f3fd0', night: '#9db1ff' },
  violet: { bar: '#4b1f94', day: '#6b2fc4', night: '#c9adff' },
  teal: { bar: '#084f57', day: '#0b6b74', night: '#74d5de' },
  rose: { bar: '#861a50', day: '#b3246b', night: '#ff9cc8' },
  copper: { bar: '#7a2e08', day: '#9c3a0b', night: '#ffb48c' },
  slate: { bar: '#2c364b', day: '#3d4a63', night: '#bac6de' },
};
const FOCUS = { GRE: 'GRE', SAT: 'SAT', all: 'SAT + GRE + Roots' };
const GOALS = [10, 20, 30, 50];

const memory = new Map(); // stands in when the browser refuses to store anything
let storageOk = true;
function readKey(k) {
  if (memory.has(k)) return JSON.parse(memory.get(k));
  try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; }
}
function writeKey(k, v) {
  const s = JSON.stringify(v);
  try { localStorage.setItem(k, s); memory.delete(k); }
  catch (e) {
    memory.set(k, s);
    if (storageOk) toast('This browser is not saving progress. Turn off private browsing or free up space.');
    storageOk = false;
  }
}
function dropKey(k) { memory.delete(k); try { localStorage.removeItem(k); } catch (e) { /* nothing stored */ } }

const blank = () => ({ items: {}, stars: {}, notes: {}, best: 0, days: {}, today: { d: '', k: [] }, quizzes: [], totals: { n: 0, right: 0, asked: 0 }, prefs: {} });
const whole = (n) => Math.max(0, Math.floor(Number(n) || 0));
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d);
// Keep only entries this app understands, so a bad backup cannot break it. Also reads v1 progress.
function clean(d) {
  d = d && typeof d === 'object' ? d : {};
  const out = blank();
  const obj = (o) => (o && typeof o === 'object' ? Object.entries(o) : []);
  for (const [k, v] of obj(d.items)) {
    if (ITEMS.has(k) && v && ['review', 'learning', 'mastered'].includes(v.s)) out.items[k] = { s: v.s, t: Number(v.t) || 0 };
  }
  for (const [k, v] of obj(d.stars)) if (ITEMS.has(k) && v) out.stars[k] = 1;
  for (const [k, v] of obj(d.notes)) if (ITEMS.has(k) && typeof v === 'string' && v) out.notes[k] = v;
  out.best = whole(d.best);
  for (const [k, v] of obj(d.days)) if (isDay(k) && whole(v)) out.days[k] = whole(v);
  if (d.today && isDay(d.today.d) && Array.isArray(d.today.k)) out.today = { d: d.today.d, k: [...new Set(d.today.k)].filter((k) => ITEMS.has(k)) };
  if (Array.isArray(d.quizzes)) {
    out.quizzes = d.quizzes.filter((q) => q && whole(q.n) && Object.hasOwn(SETS, q.set))
      .map((q) => ({ t: Number(q.t) || 0, set: q.set, r: Math.min(whole(q.r), whole(q.n)), n: whole(q.n) })).slice(-50);
  }
  const t = d.totals || {};
  out.totals = { n: whole(t.n), asked: whole(t.asked), right: Math.min(whole(t.right), whole(t.asked)) };
  const p = d.prefs || {};
  if (Object.hasOwn(DECKS, p.deck) && p.deck !== 'review') out.prefs.deck = p.deck;
  if (['shuffle', 'az'].includes(p.order)) out.prefs.order = p.order;
  if ([10, 20].includes(p.count)) out.prefs.count = p.count;
  if (typeof p.flag === 'boolean') out.prefs.flag = p.flag;
  return out;
}
const goodId = (id) => typeof id === 'string' && /^[a-z0-9]{4,24}$/.test(id);
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function cleanProfile(p) {
  p = p && typeof p === 'object' ? p : {};
  return {
    id: goodId(p.id) ? p.id : newId(),
    name: String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Student',
    avatar: AVATARS.includes(p.avatar) ? p.avatar : AVATARS[0],
    accent: Object.hasOwn(ACCENTS, p.accent) ? p.accent : 'cobalt',
    focus: Object.hasOwn(FOCUS, p.focus) ? p.focus : 'all',
    goal: GOALS.includes(p.goal) ? p.goal : 20,
    pin: p.pin && typeof p.pin.h === 'string' && typeof p.pin.s === 'string' ? { h: p.pin.h, s: p.pin.s } : null,
  };
}
function loadList() {
  const d = readKey(K_LIST) || {};
  const seen = new Set();
  return {
    active: d.active || null, theme: ['auto', 'light', 'dark'].includes(d.theme) ? d.theme : null, v1Done: !!d.v1Done,
    list: (Array.isArray(d.list) ? d.list : []).filter((p) => p && goodId(p.id) && !seen.has(p.id) && seen.add(p.id)).map(cleanProfile),
  };
}
// Always start from what is stored, so two open tabs cannot erase each other's profiles.
function editList(fn) { const d = loadList(); fn(d); writeKey(K_LIST, d); return d; }
const loadState = (id) => clean(readKey(K_STATE + id));
function v1Progress() {
  if (loadList().v1Done) return null;
  const s = clean(readKey(K_V1));
  return Object.keys(s.items).length + Object.keys(s.stars).length + Object.keys(s.notes).length ? s : null;
}

let P = null; // the active profile
let S = blank(); // the active profile's progress
const save = () => { if (P) writeKey(K_STATE + P.id, S); };
const statusOf = (key) => (S.items[key] ? S.items[key].s : 'new');
function setStatus(key, s) {
  if (s === 'new') delete S.items[key]; else S.items[key] = { s, t: Date.now() };
  save();
}

// Small non-cryptographic hash: spots damaged codes and keeps PINs out of plain sight.
function hash(str) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const makePin = (pin) => { const s = newId(); return { s, h: hash(s + pin) }; };
const pinOk = (p, pin) => hash(p.pin.s + pin) === p.pin.h;

/* ---------- Daily goal and streak ---------- */
const two = (n) => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
function dayBefore(key, step = -1) { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d + step)); }
const doneToday = (s = S) => s.days[dayKey()] || 0;
// A card counts once a day, however often it comes back. Returns true if it was new today.
function studied(key) {
  const d = dayKey();
  if (S.today.d !== d) S.today = { d, k: [] };
  if (S.today.k.includes(key)) return false;
  S.today.k.push(key);
  S.days[d] = (S.days[d] || 0) + 1;
  save(); drawChip();
  if (S.days[d] === P.goal) { toast(`Daily goal reached: ${P.goal} cards. Nice work, ${P.name}!`); buzz([30, 60, 30]); }
  return true;
}
function unstudied(key, d) {
  if (S.today.d === d) S.today.k = S.today.k.filter((k) => k !== key);
  if (S.days[d] > 1) S.days[d]--; else delete S.days[d];
  drawChip();
}
function streak(s = S) {
  let d = dayKey(), now = 0;
  if (!s.days[d]) d = dayBefore(d); // today is still open
  while (s.days[d]) { now++; d = dayBefore(d); }
  let longest = 0, run = 0, prev = '';
  for (const k of Object.keys(s.days).sort()) { run = prev && dayBefore(prev, 1) === k ? run + 1 : 1; longest = Math.max(longest, run); prev = k; }
  return { now, longest };
}

/* ---------- Helpers ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  study: svg('<rect x="3" y="7" width="14" height="14" rx="2.5"/><path d="M8 3h10.500a2.500 2.500 0 0 1 2.500 2.500V16"/>'),
  roots: svg('<path d="M12 3v8M12 11c0 4-3 4-6 5.500M12 11c0 4 3 4 6 5.500M12 11v10M6 16.500V21M18 16.500V21"/>'),
  quiz: svg('<circle cx="12" cy="12" r="9"/><path d="M9.200 9.300a2.900 2.900 0 1 1 4 2.800c-.8.400-1.200.9-1.200 1.900M12 17.200v.1"/>'),
  browse: svg('<circle cx="11" cy="11" r="7"/><path d="m20.500 20.500-4.500-4.500"/>'),
  star: svg('<path d="m12 3.500 2.700 5.500 6 .9-4.350 4.200 1 6L12 17.300l-5.350 2.800 1-6L3.300 9.900l6-.9z"/>'),
  sound: svg('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.700 7.700 0 0 1 0 11"/>'),
  undo: svg('<path d="M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-3"/>'),
  shuffle: svg('<path d="M3 7h3.500c5 0 6 10 11 10H21M3 17h3.500c2 0 3.300-1.600 4.400-3.500M13.500 9.500C14.500 8 15.700 7 17.500 7H21M18.500 4.500 21 7l-2.500 2.500M18.500 14.500 21 17l-2.500 2.500"/>'),
  az: svg('<path d="M4 11 6.500 4 9 11M4.800 9h3.400M4 14h5l-5 6h5M16 4v16M12.500 16.500 16 20l3.500-3.500"/>'),
  left: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  right: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  ok: svg('<path d="m5 12.500 4.500 4.500L19 7.500"/>'),
  phone: svg('<rect x="6.500" y="2.500" width="11" height="19" rx="2.500"/><path d="M12 7v7M9 11.500l3 3 3-3"/>'),
  share: svg('<path d="M12 15V3M8 6.500 12 3l4 3.500M7 10H5.500v11h13V10H17"/>'),
  auto: svg('<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500v17a8.500 8.500 0 0 0 0-17z" fill="currentColor"/>'),
  light: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400"/>'),
  dark: svg('<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>'),
  profile: svg('<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c.8-4 3.700-6 7.500-6s6.700 2 7.500 6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9.500" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  down: svg('<path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M5 20h14"/>'),
  flame: svg('<path d="M12 21.500c-4 0-6.500-2.700-6.500-6.200 0-3 2-4.800 3.300-6.800C9.800 7 10 5 9.500 2.500c4 1.500 5.500 4.500 5.300 7.500.9-.4 1.400-1.200 1.600-2 1.400 1.700 2.100 4.300 2.100 7 0 3.800-2.500 6.500-6.500 6.500z"/>'),
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  // A modal sheet covers everything else, so show the message inside it.
  ($('#sheet').open ? $('#sheet') : document.body).append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}
const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* not supported */ } };

const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
if (canSpeak) speechSynthesis.getVoices(); // starts loading the voice list
function speak(text) {
  if (!canSpeak) return;
  const u = new SpeechSynthesisUtterance(text);
  const en = speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
  const voice = en.find((v) => v.localService && /US/i.test(v.lang)) || en.find((v) => v.localService) || en[0];
  if (voice) u.voice = voice;
  u.lang = voice ? voice.lang : 'en-US';
  u.rate = 0.85;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

/* ---------- Shared pieces ---------- */
// Marks the letters of a word that come from its linked roots.
function marked(w) {
  const on = [];
  for (const r of w.roots) if (r.span) for (let i = r.span[0]; i < r.span[1]; i++) on[i] = r.id;
  let out = '', cur;
  [...w.word].forEach((ch, i) => {
    if (on[i] !== cur) { if (cur) out += '</mark>'; if (on[i]) out += '<mark>'; cur = on[i]; }
    out += esc(ch);
  });
  return out + (cur ? '</mark>' : '');
}
const deckBadges = (decks) => ['SAT', 'GRE'].filter((d) => decks.includes(d)).map((d) => `<span class="badge ${d}">${d}</span>`).join('');
const stBadge = (key) => { const s = statusOf(key); return `<span class="badge st ${s}">${STATUS[s]}</span>`; };
const POS = { v: 'verb', n: 'noun', adj: 'adjective' };
const starBtn = (key) => `<button type="button" class="icon star" data-star="${esc(key)}" aria-pressed="${!!S.stars[key]}" aria-label="Star ${esc(ITEMS.get(key).name)}">${I.star}</button>`;
const soundBtn = (word) => (canSpeak ? `<button type="button" class="icon" data-speak="${esc(word)}" aria-label="Hear ${esc(word)}">${I.sound}</button>` : '');

function detail(it) {
  let h = '';
  if (it.kind === 'w') {
    const w = it.src, d = w.definitions;
    h += d.SAT && d.GRE && plain(d.SAT) !== plain(d.GRE)
      ? `<div class="defs def">${['SAT', 'GRE'].map((k) => `<div><span class="badge ${k}">${k}</span><span>${esc(d[k])}</span></div>`).join('')}</div>`
      : `<p class="def">${esc(w.definition)}</p>`;
    if (w.roots.length) {
      h += `<p class="lab">Word root breakdown</p><div class="rchips">${w.roots.map((r) => `<button type="button" class="rchip" data-open="r:${r.id}"><b>${esc(r.root)}</b> <span>${esc(r.meaning)}</span></button>`).join('')}</div>`;
    }
  } else {
    const r = it.src;
    h += `<p class="def">${esc(r.meaning)}</p><p class="lab">Example words${r.vocab.length ? ' (tap an outlined word for its definition)' : ''}</p><div class="examples">${
      r.shown.map((e) => (wordById.has(e) ? `<button type="button" class="ex" data-open="w:${esc(e)}">${esc(e)}</button>` : `<span class="ex">${esc(e)}</span>`)).join('')}</div>`;
  }
  return h + `<p class="lab" id="nl-${it.src.id}">My note</p><textarea data-note="${esc(it.key)}" aria-label="My note for ${esc(it.name)}" placeholder="Add a memory trick" rows="2"></textarea>`;
}
const fillNotes = (el) => $$('[data-note]', el).forEach((t) => { t.value = S.notes[t.dataset.note] || ''; });
const rateBtns = (key) => {
  const s = statusOf(key);
  return `<div class="rate">${[['review', 'left'], ['learning', 'up'], ['mastered', 'right']].map(([k, i]) => `<button type="button" class="${k}" data-rate="${k}" aria-pressed="${s === k}">${I[i]}${STATUS[k]}</button>`).join('')}</div>`;
};
const chips = (opts, val, attr, label) => `<div class="chips" role="group" aria-label="${label}">${Object.entries(opts).map(([k, v]) => `<button type="button" ${attr}="${k}" aria-pressed="${k === val}">${v}</button>`).join('')}</div>`;
const seg = (opts, val, attr, label) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(opts).map(([k, v]) => `<button type="button" ${attr}="${k}" aria-pressed="${k === String(val)}">${v}</button>`).join('')}</div>`;

function inDeck(it, deck) {
  if (deck === 'starred') return !!S.stars[it.key];
  if (deck === 'review') return statusOf(it.key) === 'review';
  if (deck === 'all') return true;
  if (it.kind !== 'w') return false;
  return deck === 'both' ? it.src.decks.length === 2 : it.src.decks.includes(deck);
}
function tally(items) {
  const c = { review: 0, learning: 0, new: 0, mastered: 0 };
  for (const it of items) c[statusOf(it.key)]++;
  return c;
}
const tallyList = (c) => `<ul>${Object.entries(c).map(([k, n]) => `<li><span class="dot ${k}"></span>${n} ${STATUS[k].toLowerCase()}</li>`).join('')}</ul>`;

/* ---------- Flashcards (words and roots share one deck engine) ---------- */
const RANK = { review: 0, learning: 1, new: 2, mastered: 3 };
const GAP = { review: 4, learning: 10 }; // how many cards later a card comes back
const decks = { w: { queue: null, past: [] }, r: { queue: null, past: [] } };
const pref = (k, d) => (S.prefs[k] === undefined ? d : S.prefs[k]);
const deckFor = (kind) => (kind === 'w' ? wordDeck || pref('deck', 'all') : rootDeck);
let wordDeck = null; // Needs Review is a passing choice, so it is not saved as the default deck
let rootDeck = 'all';

const pool = (kind) => ALL.filter((it) => it.kind === kind && inDeck(it, deckFor(kind)));
function buildQueue(kind) {
  let items = pool(kind);
  if (pref('order', 'shuffle') === 'shuffle') items = shuffle(items);
  const when = (it) => (S.items[it.key] ? S.items[it.key].t : 0);
  // Needs Review, Learning, New, Mastered. Inside a group, longest unseen first.
  items.sort((a, b) => RANK[statusOf(a.key)] - RANK[statusOf(b.key)] || when(a) - when(b));
  decks[kind] = { queue: items.map((it) => it.key), past: [] };
}
const stale = () => { decks.w.queue = null; decks.r.queue = null; };

function rate(kind, status) {
  const d = decks[kind], key = d.queue[0];
  d.past.push({ queue: d.queue.slice(), key, item: S.items[key], day: studied(key) && dayKey() });
  if (d.past.length > 30) d.past.shift();
  d.queue.shift();
  if (deckFor(kind) !== 'review' || status === 'review') d.queue.splice(status in GAP ? Math.min(GAP[status], d.queue.length) : d.queue.length, 0, key);
  setStatus(key, status);
  buzz(12);
}
function undo(kind) {
  const p = decks[kind].past.pop();
  if (!p) return;
  if (p.item) S.items[p.key] = p.item; else delete S.items[p.key];
  decks[kind].queue = p.queue;
  if (p.day) unstudied(p.key, p.day);
  save(); drawCards(kind);
  toast('Rating undone');
}

function cardHtml(it) {
  const w = it.kind === 'w';
  const badges = (w ? deckBadges(it.src.decks) : '') + stBadge(it.key);
  const longest = Math.max(4, ...(w ? [it.name.length] : it.name.split('/').map((s) => s.length + 1)));
  const front = w ? esc(it.name) : esc(it.name).replace(/\//g, '/<wbr>');
  return `<div class="mover">
    <div class="stamp review">Needs Review</div><div class="stamp learning">Learning</div><div class="stamp mastered">Mastered</div>
    <div class="flip">
      <section class="face front" aria-label="Front">
        <div class="ftop"><div class="grow">${badges}</div>${w ? soundBtn(it.name) : ''}${starBtn(it.key)}</div>
        <div class="mid"><p class="big" style="--len:${longest}">${front}</p>${w && it.src.pos.length ? `<p class="pos">${it.src.pos.map((p) => POS[p]).join(', ')}</p>` : ''}</div>
        <button type="button" class="turn">${w ? 'Show definition' : 'Show meaning'}</button>
      </section>
      <section class="face rear" aria-label="Back" inert>
        <div class="ftop"><div class="grow"><p class="rword">${w ? marked(it.src) : esc(it.name)}</p></div>${w ? soundBtn(it.name) : ''}${starBtn(it.key)}</div>
        <div class="scroll"><div class="badges">${badges}</div>${detail(it)}</div>
        <button type="button" class="turn">${w ? 'Show word' : 'Show root'}</button>
      </section>
    </div></div>`;
}

function drawCards(kind) {
  if (!decks[kind].queue) buildQueue(kind);
  const d = decks[kind], box = $('#cards');
  if (!box) return;
  const shuf = pref('order', 'shuffle') === 'shuffle';
  const top = `<div class="tally">${tallyList(tally(pool(kind)))}
    <button type="button" class="icon" id="undo" aria-label="Undo last rating" ${d.past.length ? '' : 'disabled'}>${I.undo}</button>
    <button type="button" class="icon" id="order" aria-label="Order: ${shuf ? 'shuffled' : 'A to Z'}. Tap to change">${shuf ? I.shuffle : I.az}</button></div>`;
  if (!d.queue.length) {
    box.innerHTML = deckFor(kind) === 'review'
      ? '<div class="empty"><h2>Nothing needs review</h2><p>Cards you swipe left or miss in a quiz land here. Pick another deck to keep going.</p></div>'
      : '<div class="empty"><h2>No starred cards yet</h2><p>Tap the star on any card to collect it here.</p></div>';
    return;
  }
  const it = ITEMS.get(d.queue[0]);
  box.innerHTML = top + `<div class="stage">${cardHtml(it)}</div>` + rateBtns(it.key);
  fillNotes(box);
  $('#undo').onclick = () => undo(kind);
  $('#order').onclick = () => {
    S.prefs.order = shuf ? 'az' : 'shuffle'; save(); stale(); drawCards(kind);
    toast(shuf ? 'New cards in A to Z order' : 'New cards shuffled');
  };
  $$('.rate button', box).forEach((b) => { b.onclick = () => throwCard(kind, b.dataset.rate); });
  gestures(kind);
}

function flip() {
  const m = $('#cards .mover');
  if (!m) return;
  const back = m.classList.toggle('flipped');
  $('.front', m).inert = back;
  $('.rear', m).inert = !back;
  const sc = $('.scroll', m);
  sc.classList.toggle('fits', sc.scrollHeight <= sc.clientHeight + 1);
}

const OUT = { review: 'translate(-130%, 4%) rotate(-14deg)', mastered: 'translate(130%, 4%) rotate(14deg)', learning: 'translate(0, -120%)' };
let throwing = false;
function throwCard(kind, status) {
  const m = $('#cards .mover');
  if (!m || throwing) return;
  throwing = true;
  $('.stamp.' + status, m).style.opacity = 1;
  m.classList.remove('back'); m.classList.add('fly');
  m.style.transform = OUT[status];
  setTimeout(() => { throwing = false; rate(kind, status); drawCards(kind); }, 200);
}

function gestures(kind) {
  const m = $('#cards .mover');
  let p = null;
  const dir = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'mastered' : 'review') : dy < 0 ? 'learning' : null);
  const reset = () => {
    p = null;
    m.classList.add('back'); m.style.transform = '';
    $$('.stamp', m).forEach((s) => { s.style.opacity = 0; });
  };
  m.addEventListener('pointerdown', (e) => {
    if (throwing || p || (e.pointerType === 'mouse' && e.button) || e.target.closest('textarea')) return;
    p = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, drag: false, on: !!e.target.closest('button') };
    m.classList.remove('back');
  });
  m.addEventListener('pointermove', (e) => {
    if (!p || e.pointerId !== p.id) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (!p.drag) {
      if (Math.hypot(dx, dy) < 10) return;
      p.drag = true;
      try { m.setPointerCapture(p.id); } catch (err) { /* pointer already gone */ }
    }
    m.style.transform = `translate(${dx}px, ${Math.min(dy, 30)}px) rotate(${dx / 22}deg)`;
    const go = dir(dx, dy), far = Math.min(1, Math.max(Math.abs(dx), -dy) / 90);
    $$('.stamp', m).forEach((s) => { s.style.opacity = s.classList.contains(go) ? far : 0; });
  });
  m.addEventListener('pointerup', (e) => {
    if (!p || e.pointerId !== p.id) return;
    const { drag, on, x, y, t } = p, dx = e.clientX - x, dy = e.clientY - y;
    if (!drag) { p = null; if (!on) flip(); return; }
    const far = Math.max(Math.abs(dx), Math.abs(dy)), go = dir(dx, dy);
    if (go && (far > 85 || (far > 35 && far / Math.max(1, e.timeStamp - t) > 0.5))) { p = null; throwCard(kind, go); } else reset();
  });
  m.addEventListener('pointercancel', () => { if (p) reset(); });
  $$('.turn', m).forEach((b) => { b.onclick = flip; });
}

/* ---------- Screens ---------- */
let tab = 'study', rootMode = 'cards';
const TABS = { study: 'Study', roots: 'Roots', quiz: 'Quiz', browse: 'Browse', profile: 'Profile' };
const main = $('#main');

function drawNav() {
  $('#nav').innerHTML = Object.entries(TABS).map(([k, v]) => `<button type="button" data-tab="${k}" ${k === tab ? 'aria-current="page"' : ''}>${I[k]}${v}</button>`).join('');
}
function draw() {
  drawNav();
  main.scrollTop = 0;
  ({ study: drawStudy, roots: drawRoots, quiz: drawQuiz, browse: drawBrowse, profile: drawProfile })[tab]();
}

function drawStudy() {
  main.innerHTML = `<div class="view fill">${chips(DECKS, deckFor('w'), 'data-deck', 'Deck')}<div id="cards"></div></div>`;
  $$('[data-deck]').forEach((b) => { b.onclick = () => { const k = b.dataset.deck; wordDeck = k === 'review' ? k : null; if (!wordDeck) { S.prefs.deck = k; save(); } decks.w.queue = null; drawStudy(); }; });
  drawCards('w');
}

let rootQuery = '';
function drawRoots() {
  const head = seg({ cards: 'Flashcards', explore: 'Explore' }, rootMode, 'data-mode', 'Roots view');
  if (rootMode === 'cards') {
    main.innerHTML = `<div class="view fill">${head}${chips({ all: 'All 200 roots', starred: 'Starred', review: 'Needs Review' }, rootDeck, 'data-deck', 'Roots')}<div id="cards"></div></div>`;
    $$('[data-deck]').forEach((b) => { b.onclick = () => { rootDeck = b.dataset.deck; decks.r.queue = null; drawRoots(); }; });
    drawCards('r');
  } else {
    main.innerHTML = `<div class="view"><div class="stick">${head}${searchBox('Search roots, meanings, examples', rootQuery)}</div><div id="out"></div></div>`;
    const go = () => list(ALL.filter((it) => it.kind === 'r'), rootQuery, 'root');
    $('#q').oninput = (e) => { rootQuery = e.target.value; go(); };
    go();
  }
  $$('[data-mode]').forEach((b) => { b.onclick = () => { rootMode = b.dataset.mode; drawRoots(); }; });
}

const searchBox = (ph, val) => `<div class="search">${I.browse}<input id="q" type="search" placeholder="${ph}" aria-label="${ph}" value="${esc(val)}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search"></div>`;

// Best matches first: name starts with it, name contains it, definition, then root examples.
function match(it, q) {
  if (!q) return 1;
  if (it.find.split('/').some((n) => n.startsWith(q))) return 1;
  if (it.find.includes(q)) return 2;
  if (it.body.includes(q)) return 3;
  if (it.ex && it.ex.some((e) => e.includes(q))) return 4;
  return 0;
}
function list(items, query, noun) {
  const q = plain(query.trim());
  const hits = items.map((it) => [match(it, q), it]).filter((h) => h[0]).sort((a, b) => a[0] - b[0]);
  $('#out').innerHTML = `<p class="count" role="status">${plural(hits.length, noun)}</p>` + (hits.length ? `<ul class="list">${hits.map(([m, it]) => {
    const ex = m === 4 ? `<span class="d">Examples: ${esc(it.src.shown.filter((e) => plain(e).includes(q)).join(', '))}</span>` : '';
    return `<li><button type="button" class="row" data-open="${esc(it.key)}"><span class="t"><b>${esc(it.name)}</b>${S.stars[it.key] ? I.star : ''}${it.kind === 'w' ? deckBadges(it.src.decks) : '<span class="badge st">Root</span>'}<span class="dot ${statusOf(it.key)}"></span><span class="vh">${STATUS[statusOf(it.key)]}</span></span><span class="d">${esc(it.text)}</span>${ex}</button></li>`;
  }).join('')}</ul>` : '<div class="empty"><h2>Nothing matches</h2><p>Try fewer letters or clear the filters.</p></div>');
}

const B = { q: '', deck: 'all', status: 'any' };
function drawBrowse() {
  main.innerHTML = `<div class="view"><div class="stick">${searchBox('Search words, definitions, roots', B.q)}</div>
      ${chips({ all: 'Everything', SAT: 'SAT', GRE: 'GRE', both: 'SAT + GRE', roots: 'Roots', starred: 'Starred' }, B.deck, 'data-bd', 'Deck')}
      <div style="height:8px"></div>
      ${chips({ any: 'Any status', review: 'Needs Review', learning: 'Learning', new: 'New', mastered: 'Mastered' }, B.status, 'data-bs', 'Status')}
      <div id="out"></div></div>`;
    $('#q').oninput = (e) => { B.q = e.target.value; browseList(); };
    const wire = (attr, prop) => $$(`[${attr}]`).forEach((b) => {
      b.onclick = () => {
        B[prop] = b.getAttribute(attr);
        $$(`[${attr}]`).forEach((x) => x.setAttribute('aria-pressed', x === b));
        browseList();
      };
    });
    wire('data-bd', 'deck'); wire('data-bs', 'status');
    browseList();
}
function browseList() {
  list(ALL.filter((it) => (B.deck === 'roots' ? it.kind === 'r' : inDeck(it, B.deck)) && (B.status === 'any' || statusOf(it.key) === B.status)), B.q, 'result');
}

/* ---------- Quiz ---------- */
const SETS = {
  SAT: ['SAT Words', () => ALL.filter((i) => inDeck(i, 'SAT'))],
  GRE: ['GRE Words', () => ALL.filter((i) => inDeck(i, 'GRE'))],
  both: ['SAT+GRE Overlap', () => ALL.filter((i) => inDeck(i, 'both'))],
  roots: ['Word Roots', () => ALL.filter((i) => i.kind === 'r')],
  review: ['Needs Review Only', () => ALL.filter((i) => statusOf(i.key) === 'review')],
};
let quiz = null, quizSet = 'SAT';

// Near-synonyms never appear together, so each question has one right answer.
const ALIKE = [
  'banal conventional mundane quotidian', 'arcane abstruse recondite inscrutable impenetrable obscure opaque enigma',
  'shrewd acute adroit canny cunning', 'assiduous diligent industrious', 'indolent lethargy stagnation', 'austere stringent rigorous',
  'spurious dubious skeptical', 'tacit implicit', 'taciturn laconic', 'garrulous prolix eloquent', 'munificent benevolent',
  'mendacious prevaricate belie duplicity feign dissemble', 'veracious candor artless authentic', 'dispassionate impartial neutral objective',
  'partial partisan bias', 'penchant predilection bias', 'laud revere', 'denounce disparage malign belittle ridicule', 'disdain contempt aversion',
  'trivial trifling superficial peripheral', 'meager scanty', 'opulent lucrative', 'exacerbate undermine debilitate', 'ameliorate alleviate enhance mitigate',
  'instigate evoke conjure provocative', 'pervade ubiquitous omnipresent', 'coalesce synthesis integrate merger', 'disseminate promulgate herald proliferate',
  'archaic vintage erstwhile extant', 'novel innovation unprecedented', 'fortuitous serendipity', 'innocuous benign', 'temperate temperance prudent provident',
  'dogmatic doctrinaire hidebound', 'orthodox conventional', 'heterodox eccentric iconoclast', 'fickle volatile sporadic', 'tenacious relentless resolute willful',
  'refute rebut', 'repudiate retract', 'vex perturb irksome', 'daunt cow', 'incense incendiary', 'feckless negligence inadvertent perfunctory cursory frivolous facetious',
  'surrogate proxy makeshift supplant', 'appease reconcile mediation', 'deter inhibit impediment repress', 'ominous sinister harbinger', 'explicit lucid articulate',
  'despondent glum morbid', 'exigent imperative', 'imminent inevitable', 'solemn', 'erudite', 'vanquish undermine', 'insular', 'deflect divert digress', 'augment magnify enhance amass',
  'ambiguous equivocal ambivalent', 'homogeneous uniform', 'diverse disparate', 'narcissism vain arrogant egoism pretentious', 'compliant indulgent deference resignation',
  'profuse opulent tumultuous', 'peruse scrutinize', 'comprehensive inclusive', 'illuminate construe', 'lament remorse', 'apathy indifferent', 'belligerent',
  'temporal tentative', 'ruthless malicious', 'verify substantiate vindicate', 'relevant', 'speculative hypothetical hypothesis', 'epitome recapitulate', 'covet avarice',
  'congenial', 'hortatory', 'ebullient dynamism', 'adverse', 'transgress encroach', 'distinguish discriminate discernment', 'concise brevity laconic', 'extraneous redundant',
  'uninfluenced', 'aspiration', 'precarious jeopardy', 'complacent', 'willful voluntary', 'subtle imperceptible cunning', 'abstract hypothetical', 'collusion',
].map((s) => new Set(s.split(' ')));
const ALIKE_ROOTS = [
  ['hypo', 'sub/sup', 'infra', 'de'], ['hyper', 'super/sur', 'extra'], ['intra', 'inter', 'im/in/em/en', 'im/in'], ['im/in', 'a', 'dis/dif'], ['trans', 'di/dia', 'per'], ['dys', 'mal/male', 'per'],
  ['nam/nom/noun/nown/nym', 'nom/nym/noun/nown'], ['cap/cip/capit/cipit', 'cap/cip/cept'], ['amb/amph', 'circu', 'peri', 'bi'], ['voc/vok', 'phone', 'claim/clam', 'nounc/nunc'],
  ['archy', 'crat/cracy', 'arch/archi'], ['cad/cid', 'fort'], ['frac', 'cis', 'tom', 'cast/chast', 'fra/frac/frag/fring'], ['auc/aug/aux', 'cre/cresc/cret'], ['sanct/sacr/secr', 'theo'], ['anim', 'vi'], ['mort', 'nec/nic/noc/nox'],
  ['ply', 'tort', 'plex/plic/ply', 'flect/flex'], ['loc/log/loqu', 'dic/dict/dit', 'fab/fam'], ['cred', 'fid'], ['cur/cour', 'flu/flux', 'amb'], ['gen', 'nat/nas/nai'], ['pug', 'bel/bell', 'flict'], ['tain/ten/tent/tin', 'prehend/prise', 'cap/cip/cept'],
  ['prob', 'ver'], ['fer', 'port'], ['anti', 'ob/oc/of/op'], ['mag/maj/max', 'grand'], ['min', 'pau/po/pov/pu'], ['nom/nym/noun/nown', 'voc/vok'],
].map((a) => new Set(a));
const STOP = new Set('to of the a an and or by in on at as is be with for from not that than one what who when into'.split(' '));
const toks = (s) => plain(s).split(/[^a-z]+/).filter((t) => t.length > 1 && !STOP.has(t));
for (const it of ALL) it.toks = toks(it.text + (it.kind === 'w' ? ' ' + Object.values(it.src.definitions).join(' ') : ''));
const near = (a, b) => a === b || (a.length > 3 && b.length > 3 && (a.includes(b) || b.includes(a) || a.slice(0, 5) === b.slice(0, 5)));
function clash(a, b) {
  if (a === b) return true;
  // Roots that share a spelling, such as ped (child) and ped/pod (foot).
  if (a.kind === 'r' && a.name.split('/').some((n) => b.name.split('/').includes(n))) return true;
  if ((a.kind === 'w' ? ALIKE : ALIKE_ROOTS).some((g) => g.has(a.name) && g.has(b.name))) return true;
  return a.toks.some((x) => b.toks.some((y) => near(x, y)));
}
const form = (it) => (it.kind === 'r' ? (/^to /.test(it.text) ? 'v' : 'x') : /^to /i.test(it.text) ? 'v' : /^(an?|the|one|someone|something)\b/i.test(it.text) ? 'n' : 'x');

function makeQuestion(it, set) {
  const others = shuffle(ALL.filter((o) => o.kind === it.kind));
  // Prefer wrong answers from the same deck and grammatical form, so they are plausible.
  const fit = (o) => (form(o) === form(it) ? 0 : 2) + (set === 'SAT' || set === 'GRE' ? (inDeck(o, set) ? 0 : 1) : 0);
  others.sort((a, b) => fit(a) - fit(b));
  const wrong = [];
  for (const o of others) {
    if (wrong.length === 3) break;
    if (!clash(it, o) && !wrong.some((w) => clash(w, o))) wrong.push(o);
  }
  for (const o of others) if (wrong.length < 3 && !wrong.includes(o) && !clash(it, o)) wrong.push(o);
  return { it, byName: Math.random() < 0.6, options: shuffle([it, ...wrong]), picked: null };
}
function startQuiz(items) {
  const n = pref('count', 10);
  quiz = { qs: shuffle(items).slice(0, n).map((it) => makeQuestion(it, quizSet)), at: 0, streak: 0, top: 0, right: 0, done: false, record: false };
  drawQuiz();
}

function drawQuiz() {
  if (!quiz) return drawQuizSetup();
  if (quiz.done) return drawQuizEnd();
  const q = quiz.qs[quiz.at], it = q.it, root = it.kind === 'r', done = q.picked !== null;
  const ask = q.byName
    ? `<p>What does this ${root ? 'root' : 'word'} mean?</p><p class="big" style="--len:${Math.max(6, ...(root ? it.name.split('/').map((s) => s.length + 1) : [it.name.length]))}">${esc(it.name).replace(/\//g, '/<wbr>')}</p>`
    : `<p>Which ${root ? 'root' : 'word'} means this?</p><p class="def">${esc(it.text)}</p>`;
  const hit = done && q.options[q.picked] === it;
  main.innerHTML = `<div class="view fill">
    <div class="qhead"><button type="button" class="icon" id="quit" aria-label="End quiz">${I.close}</button><div class="bar"><i style="width:${(quiz.at + (done ? 1 : 0)) / quiz.qs.length * 100}%"></i></div><span>${quiz.at + 1}/${quiz.qs.length}</span><span class="streak ${hit ? 'pop' : ''}" aria-label="Streak ${quiz.streak}">${I.flame}${quiz.streak}</span></div>
    <div class="ask">${ask}</div>
    <div class="opts">${q.options.map((o, i) => {
      const c = done ? (o === it ? 'right' : i === q.picked ? 'wrong' : '') : '';
      return `<button type="button" class="ans ${c}" data-ans="${i}" ${done ? 'disabled' : ''}><span>${esc(q.byName ? o.text : o.name)}</span>${c === 'right' ? I.ok + '<span class="vh">Correct answer</span>' : c === 'wrong' ? I.close + '<span class="vh">Your answer</span>' : ''}</button>`;
    }).join('')}</div>
    ${done ? `<div class="after"><p role="status"><b>${hit ? (quiz.streak > 2 ? quiz.streak + ' in a row!' : 'Correct.') : 'Not quite.'}</b> <b>${esc(it.name)}</b>: ${esc(it.text)}${root ? `<br>As in ${esc(it.src.shown.slice(0, 3).join(', '))}` : ''}</p><button type="button" class="btn block" id="next">${quiz.at + 1 < quiz.qs.length ? 'Next question' : 'See results'}</button></div>` : ''}</div>`;
  $('#quit').onclick = () => {
    if (!quiz.qs[0].picked && quiz.qs[0].picked !== 0) quiz = null;
    else { quiz.qs = quiz.qs.filter((x) => x.picked !== null); finishQuiz(); return; }
    drawQuiz();
  };
  if (!done) $$('[data-ans]').forEach((b) => { b.onclick = () => answer(Number(b.dataset.ans)); });
  else {
    $('#next').onclick = () => { main.scrollTop = 0; if (quiz.at + 1 < quiz.qs.length) { quiz.at++; drawQuiz(); } else finishQuiz(); };
    $('#next').focus({ preventScroll: true });
  }
}
function answer(i) {
  const q = quiz.qs[quiz.at];
  q.picked = i;
  studied(q.it.key);
  if (q.options[i] === q.it) {
    quiz.right++; quiz.streak++; quiz.top = Math.max(quiz.top, quiz.streak);
    if (quiz.top > S.best) { S.best = quiz.top; quiz.record = true; save(); }
    buzz(18);
  } else {
    quiz.streak = 0;
    if (pref('flag', true)) { setStatus(q.it.key, 'review'); stale(); }
    buzz([40, 50, 40]);
  }
  drawQuiz();
}
function finishQuiz() {
  quiz.done = true;
  S.quizzes = [...S.quizzes, { t: Date.now(), set: quizSet, r: quiz.right, n: quiz.qs.length }].slice(-50);
  S.totals.n++; S.totals.right += quiz.right; S.totals.asked += quiz.qs.length;
  save(); drawQuiz();
}

function drawQuizSetup() {
  const n = SETS[quizSet][1]().length, count = pref('count', 10);
  main.innerHTML = `<div class="view"><h2>Set up a quiz</h2>
    <p class="lab">Quiz me on</p>
    <div class="opts" role="group" aria-label="Quiz me on">${Object.entries(SETS).map(([k, [name, get]]) => `<button type="button" class="pick" data-set="${k}" aria-pressed="${k === quizSet}">${name}<span>${get().length}</span></button>`).join('')}</div>
    <p class="lab">Questions</p>${seg({ 10: '10', 20: '20' }, count, 'data-n', 'Questions')}
    <label class="check"><input type="checkbox" id="flag" ${pref('flag', true) ? 'checked' : ''}> Move missed items to Needs Review</label>
    <button type="button" class="btn block" id="go" ${n ? '' : 'disabled'}>${n ? 'Start ' + Math.min(n, count) + '-question quiz' : 'Nothing needs review yet'}</button>
    <p class="count" style="text-align:center">Best run of right answers: ${S.best}</p></div>`;
  $$('[data-set]').forEach((b) => { b.onclick = () => { quizSet = b.dataset.set; const y = main.scrollTop; drawQuizSetup(); main.scrollTop = y; }; });
  $$('[data-n]').forEach((b) => { b.onclick = () => { S.prefs.count = Number(b.dataset.n); save(); const y = main.scrollTop; drawQuizSetup(); main.scrollTop = y; }; });
  $('#flag').onchange = (e) => { S.prefs.flag = e.target.checked; save(); };
  $('#go').onclick = () => { main.scrollTop = 0; startQuiz(SETS[quizSet][1]()); };
}
function drawQuizEnd() {
  const missed = quiz.qs.filter((q) => q.options[q.picked] !== q.it).map((q) => q.it);
  main.innerHTML = `<div class="view"><p class="lab">${SETS[quizSet][0]}</p><p class="score">${quiz.right}/${quiz.qs.length}</p>
    <p style="margin:8px 0 18px">Longest run of right answers: ${quiz.top}${quiz.record ? ', a new best!' : `. Your best is ${S.best}.`}</p>
    <div class="opts">${missed.length ? '<button type="button" class="btn block" id="again">Retry the ones I missed</button>' : ''}<button type="button" class="btn block ${missed.length ? 'alt' : ''}" id="new">New quiz</button></div>
    ${missed.length ? `<p class="lab">Missed</p><ul class="list">${missed.map((it) => `<li><button type="button" class="row" data-open="${esc(it.key)}"><span class="t"><b>${esc(it.name)}</b></span><span class="d">${esc(it.text)}</span></button></li>`).join('')}</ul>` : '<p>No misses.</p>'}</div>`;
  $('#new').onclick = () => { quiz = null; main.scrollTop = 0; drawQuiz(); };
  if (missed.length) $('#again').onclick = () => { main.scrollTop = 0; startQuiz(missed); };
}

/* ---------- Pop-up sheet (each layer is a history step, so the phone's back gesture closes it) ---------- */
const sheet = $('#sheet');
let layers = [], touched = false;
const sheetHead = (title, extra = '') => `<div class="shead">${layers.length > 1 ? `<button type="button" class="icon" data-back aria-label="Back" style="margin-left:-12px">${I.left}</button>` : ''}<div class="grow"><h2 id="sheet-title">${title}</h2></div>${extra}<button type="button" class="icon" data-close aria-label="Close">${I.close}</button></div>`;
function openSheet(make) {
  layers.push(make);
  history.pushState({ layer: layers.length, gate: gateOpen }, '');
  drawSheet();
}
function drawSheet() {
  const { html, wire } = layers[layers.length - 1]();
  $('#sheet-body').innerHTML = html;
  $('#sheet-body').scrollTop = 0;
  fillNotes(sheet);
  if (wire) wire();
  if (!sheet.open) sheet.showModal();
}
const closeSheet = () => { if (layers.length) history.go(-layers.length); };
window.addEventListener('popstate', (e) => {
  const had = layers.length;
  layers.length = Math.min(had, (e.state && e.state.layer) || 0);
  if (layers.length) drawSheet();
  else if (had) {
    sheet.close();
    document.body.append($('#toast')); // keep a message visible after its sheet closes
    // Ratings, stars or notes may have changed underneath.
    if (touched) { touched = false; if (P && !gateOpen) refresh(); }
  } else if (gateOpen && P && !(e.state && e.state.gate)) hideGate();
});
sheet.addEventListener('cancel', (e) => { e.preventDefault(); history.back(); });
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

function refresh() {
  if (tab === 'profile') { const y = main.scrollTop; drawProfile(); main.scrollTop = y; }
  else if (tab === 'browse') { const y = main.scrollTop; browseList(); main.scrollTop = y; }
  else if (tab === 'roots' && rootMode === 'explore') { const y = main.scrollTop; list(ALL.filter((it) => it.kind === 'r'), rootQuery, 'root'); main.scrollTop = y; }
  else if (tab === 'study' || tab === 'roots') {
    const c = $('#cards .mover'), back = c && c.classList.contains('flipped');
    const kind = tab === 'study' ? 'w' : 'r', cur = $('#cards [data-star]');
    // Keep the card being studied in front, even if the queue was rebuilt.
    if (!decks[kind].queue) buildQueue(kind);
    const q = decks[kind].queue, i = cur ? q.indexOf(cur.dataset.star) : -1;
    if (i > 0) { q.splice(i, 1); q.unshift(cur.dataset.star); }
    drawCards(kind);
    if (back && i >= 0) { const f = $('#cards .flip'); f.style.transition = 'none'; flip(); f.offsetWidth; f.style.transition = ''; }
  }
}

function openItem(key) {
  const it = ITEMS.get(key);
  openSheet(() => ({
    html: `${sheetHead(it.kind === 'w' ? marked(it.src) : esc(it.name).replace(/\//g, '/<wbr>'), (it.kind === 'w' ? soundBtn(it.name) : '') + starBtn(key))}
      <div class="badges">${it.kind === 'w' ? deckBadges(it.src.decks) : '<span class="badge st">Root</span>'}<span id="sheet-st">${stBadge(key)}</span></div>
      ${detail(it)}<p class="lab">Status</p>${rateBtns(key)}`,
    wire() {
      $$('.rate button', sheet).forEach((b) => {
        b.onclick = () => {
          setStatus(key, statusOf(key) === b.dataset.rate ? 'new' : b.dataset.rate); // tap again to clear
          touched = true; stale(); buzz(12);
          $$('.rate button', sheet).forEach((x) => x.setAttribute('aria-pressed', x.dataset.rate === statusOf(key)));
          $('#sheet-st').innerHTML = stBadge(key);
        };
      });
    },
  }));
}

/* ---------- Install guide ---------- */
const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let installPrompt = null, guide = isAndroid ? 'android' : 'ios', offline = false;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if ($('#guide')) drawSheet(); });
window.addEventListener('appinstalled', () => { installPrompt = null; drawInstallBtn(); if ($('#guide')) closeSheet(); toast('Installed. Open Word Smart from your Home Screen.'); });
function drawInstallBtn() {
  const b = $('#install-btn');
  b.innerHTML = I.phone + '<span>Install</span>';
  b.setAttribute('aria-label', 'Install on phone');
  b.hidden = installed();
  b.style.display = b.hidden ? 'none' : '';
}
function openInstall() {
  openSheet(() => {
    const secure = window.isSecureContext && /^http/.test(location.protocol);
    const inSafari = !/CriOS|FxiOS|EdgiOS|GSA|FBAN|FBAV|Instagram/.test(ua);
    const ios = `<ol class="steps">
        <li><span>${isIOS && !inSafari ? 'Open this page in <b>Safari</b>, then tap' : 'In <b>Safari</b>, tap'} <b>Share</b> ${I.share}. On newer iPhones it can be inside the <b>•••</b> button.</span></li>
        <li><span>Scroll down and tap <b>Add to Home Screen</b>. If you do not see it, tap <b>View More</b> first.</span></li>
        <li><span>If there is an <b>Open as Web App</b> switch, leave it on. Tap <b>Add</b>.</span></li>
        <li><span>Open <b>Word Smart</b> from your Home Screen once while you are online.</span></li></ol>
      <p class="tip">Install before you start studying. The Home Screen app keeps its own progress, separate from Safari. To move a profile across, copy its sync code on the Profile tab and paste it in the installed app.</p>`;
    const android = `${installPrompt ? '<button type="button" class="btn block" id="native" style="margin-top:16px">Install Word Smart</button><p class="lab" style="text-align:center">or do it by hand</p>' : ''}<ol class="steps">
        <li><span>In <b>Chrome</b>, tap the <b>⋮</b> menu at the top right.</span></li>
        <li><span>Tap <b>Add to Home screen</b> or <b>Install app</b>.</span></li>
        <li><span>Tap <b>Install</b>, then open <b>Word Smart</b> from your Home screen.</span></li></ol>`;
    return {
      html: `<div id="guide">${sheetHead('Install on your phone')}
        ${isIOS || isAndroid ? '' : '<p style="margin-bottom:12px">Open this page’s address on your phone, then follow the steps for it.</p>'}
        ${seg({ ios: 'iPhone or iPad', android: 'Android' }, guide, 'data-guide', 'Phone type')}
        ${guide === 'ios' ? ios : android}
        <p class="tip">${secure ? (offline ? 'Every word is saved on this device. It works in Airplane Mode.' : 'Saving the words for offline use. Keep this page open for a moment.') : 'This copy is not on a secure (https) address, so it cannot be installed or saved for offline use. Put the files on an https web host first.'}</p></div>`,
      wire() {
        $$('[data-guide]').forEach((b) => { b.onclick = () => { guide = b.dataset.guide; drawSheet(); }; });
        if ($('#native')) $('#native').onclick = async () => {
          const p = installPrompt; installPrompt = null;
          p.prompt(); await p.userChoice;
          if ($('#guide')) drawSheet();
        };
      },
    };
  });
}

/* ---------- Header chip and accent ---------- */
const goalPct = (p, s) => Math.min(100, Math.round(doneToday(s) / p.goal * 100));
function drawChip() {
  const b = $('#chip');
  b.hidden = !P;
  if (!P) return;
  b.innerHTML = `<span class="ring" style="--p:${goalPct(P, S)}"><i>${P.avatar}</i></span><span class="nm">${esc(P.name)}</span>`;
  b.setAttribute('aria-label', `${P.name}, ${doneToday()} of ${P.goal} cards today. Switch profile`);
}

/* ---------- Who's Studying? ---------- */
const gate = $('#gate');
let gateOpen = false;
const mustPick = () => !P;
function showGate() {
  gateOpen = true;
  const { list: people } = loadList();
  const old = v1Progress();
  gate.innerHTML = `<div class="ginner">
    <div class="gtop"><p class="gname">Word Smart</p>${mustPick() ? '' : `<button type="button" class="hbtn" id="gate-close" aria-label="Back to studying">${I.close}</button>`}</div>
    <h2 tabindex="-1">Who’s Studying?</h2>
    ${people.length ? '' : `<p class="gsub">${old ? 'Your saved progress is safe. Create a profile and it moves in automatically.' : 'Create a profile to keep your own progress, streak and notes on this device.'}</p>`}
    <div class="people">${people.map((p) => {
      const s = loadState(p.id), n = streak(s).now;
      // A locked profile shows only its name until the PIN is entered.
      return `<button type="button" class="person" data-pick="${p.id}" style="--pc:${ACCENTS[p.accent].bar}"><span class="ring" style="--p:${p.pin ? 0 : goalPct(p, s)}"><i>${p.avatar}</i></span><b>${esc(p.name)}</b><span>${p.pin ? I.lock + 'PIN' : n ? n + '-day streak' : `${doneToday(s)} of ${p.goal} today`}</span></button>`;
    }).join('')}<button type="button" class="person add" id="gate-new"><span class="ring"><i>${I.plus}</i></span><b>${people.length ? 'Add profile' : 'Create profile'}</b></button></div>
    <div class="gfoot"><button type="button" class="glink" data-import>${I.down}Import a profile</button>${installed() ? '' : `<button type="button" class="glink" data-install>${I.phone}Install on phone</button>`}</div></div>`;
  gate.hidden = false;
  $('#app').inert = true;
  $$('[data-pick]', gate).forEach((b) => { b.onclick = () => pick(b.dataset.pick); });
  $('#gate-new').onclick = () => openProfileForm(null);
  if ($('#gate-close')) $('#gate-close').onclick = () => history.back();
  $('h2', gate).focus({ preventScroll: true });
}
function hideGate() { gateOpen = false; gate.hidden = true; gate.innerHTML = ''; $('#app').inert = false; }
function openGate() {
  if (P && P.pin) lock(); // handing over the device locks a PIN profile
  if (P) history.pushState({ gate: true }, '');
  showGate();
}
function lock() {
  P = null; S = blank(); quiz = null;
  try { sessionStorage.removeItem(K_OPEN); } catch (e) { /* no session storage */ }
  main.innerHTML = ''; drawChip(); applyTheme();
}
function pick(id) {
  const p = loadList().list.find((x) => x.id === id);
  if (!p) return showGate();
  if (p.pin) askPin(p, () => activate(id)); else activate(id);
}
function activate(id) {
  const same = P && P.id === id;
  P = loadList().list.find((x) => x.id === id);
  S = loadState(id);
  editList((d) => { d.active = id; });
  try { if (P.pin) sessionStorage.setItem(K_OPEN, id); else sessionStorage.removeItem(K_OPEN); } catch (e) { /* no session storage */ }
  if (!same) { quiz = null; quizSet = P.focus === 'GRE' ? 'GRE' : 'SAT'; tab = 'study'; rootMode = 'cards'; rootQuery = ''; rootDeck = 'all'; wordDeck = null; Object.assign(B, { q: '', deck: 'all', status: 'any' }); }
  stale(); applyTheme(); drawChip(); hideGate(); draw();
}

function askPin(p, then) {
  openSheet(() => ({
    html: `${sheetHead(esc(p.name) + '’s PIN')}<form id="pin-form"><label class="lab" for="pin">Enter the 4-digit PIN</label>
      <input id="pin" class="pin" ${PIN_ATTRS}><p class="err" id="pin-err" role="alert"></p></form>
      <button type="button" class="btn alt block" id="pin-forgot">Forgot PIN</button>`,
    wire() {
      const box = $('#pin');
      const check = () => {
        box.value = box.value.replace(/\D/g, '').slice(0, 4);
        if (box.value.length < 4) return;
        if (pinOk(p, box.value)) { closeSheet(); then(); return; }
        box.value = ''; $('#pin-err').textContent = 'That PIN is not right. Try again.';
        box.classList.remove('shake'); box.offsetWidth; box.classList.add('shake'); buzz([40, 50, 40]);
      };
      box.oninput = check;
      $('#pin-form').onsubmit = (e) => { e.preventDefault(); check(); };
      $('#pin-forgot').onclick = () => openSheet(() => ({
        html: `${sheetHead('Remove this PIN?')}<form id="forgot-form"><p>This opens ${esc(p.name)}’s profile and turns its PIN off. No progress is lost. Type the profile name to confirm.</p>
          <label class="lab" for="forgot">Profile name</label><input id="forgot" class="field" autocomplete="off"><p class="err" id="forgot-err" role="alert"></p>
          <button class="btn block">Remove PIN and open</button></form>`,
        wire() {
          $('#forgot-form').onsubmit = (e) => {
            e.preventDefault();
            if (plain($('#forgot').value.trim()) !== plain(p.name)) { $('#forgot-err').textContent = 'That does not match the profile name.'; return; }
            editList((d) => { const x = d.list.find((y) => y.id === p.id); if (x) x.pin = null; });
            closeSheet(); then();
          };
        },
      }));
      box.focus();
    },
  }));
}
const PIN_ATTRS = 'type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"';

function openProfileForm(id) {
  const old = id && loadList().list.find((p) => p.id === id);
  const p = old || cleanProfile({ avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)] });
  const v1 = !old && v1Progress();
  const radios = (name, opts, val, cls) => `<div class="${cls}" role="radiogroup" aria-labelledby="l-${name}">${opts.map(([v, html, label]) => `<label><input type="radio" name="${name}" value="${esc(v)}" ${String(v) === String(val) ? 'checked' : ''}><span${label ? ` aria-hidden="true"` : ''}>${html}</span>${label ? `<span class="vh">${label}</span>` : ''}</label>`).join('')}</div>`;
  openSheet(() => ({
    html: `${sheetHead(old ? 'Edit profile' : 'New profile')}<form id="pf" autocomplete="off">
      ${v1 ? `<p class="tip" style="margin:0 0 4px">Your existing progress moves into this profile: ${plural(Object.keys(v1.items).length, 'rated card')}, ${plural(Object.keys(v1.stars).length, 'star')} and ${plural(Object.keys(v1.notes).length, 'note')}.</p>` : ''}
      <label class="lab" for="pf-name">Name</label><input id="pf-name" class="field" maxlength="20" placeholder="Your name" value="${old ? esc(p.name) : ''}"><p class="err" id="pf-err" role="alert"></p>
      <p class="lab" id="l-avatar">Avatar</p>${radios('avatar', AVATARS.map((a, i) => [a, a, 'Avatar ' + (i + 1)]), p.avatar, 'avatars')}
      <p class="lab" id="l-accent">Color</p>${radios('accent', Object.entries(ACCENTS).map(([k, c]) => [k, `<i style="background:${c.day}"></i>`, k]), p.accent, 'swatches')}
      <p class="lab" id="l-focus">I’m studying for</p>${radios('focus', Object.entries(FOCUS).map(([k, v]) => [k, v]), p.focus, 'radios f')}
      <p class="lab" id="l-goal">Cards per day</p>${radios('goal', GOALS.map((g) => [g, g]), p.goal, 'radios')}
      <label class="check"><input type="checkbox" id="pf-lock" ${p.pin ? 'checked' : ''}> Lock with a 4-digit PIN</label>
      <div id="pf-pinbox" ${p.pin ? '' : 'hidden'}><label class="lab" for="pf-pin" style="margin-top:0">${p.pin ? 'New PIN (leave empty to keep the current one)' : 'PIN'}</label><input id="pf-pin" class="pin" ${PIN_ATTRS}><p class="err" id="pf-pinerr" role="alert"></p></div>
      <button class="btn block" style="margin-top:14px">${old ? 'Save changes' : 'Create profile'}</button></form>`,
    wire() {
      const f = $('#pf');
      $('#pf-lock').onchange = (e) => { $('#pf-pinbox').hidden = !e.target.checked; if (e.target.checked) $('#pf-pin').focus(); };
      $('#pf-pin').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); };
      f.onsubmit = (e) => {
        e.preventDefault();
        const name = $('#pf-name').value.trim(), pin = $('#pf-pin').value, locked = $('#pf-lock').checked;
        $('#pf-err').textContent = name ? '' : 'Enter a name.';
        const badPin = locked && !(pin.length === 4 || (!pin && p.pin));
        $('#pf-pinerr').textContent = badPin ? 'Enter 4 digits, or turn the lock off.' : '';
        if (!name || badPin) { (name ? $('#pf-pin') : $('#pf-name')).focus(); return; }
        const next = cleanProfile({ id: p.id, name, avatar: f.avatar.value, accent: f.accent.value, focus: f.focus.value, goal: Number(f.goal.value), pin: !locked ? null : pin ? makePin(pin) : p.pin });
        if (old) {
          editList((d) => { d.list = d.list.map((x) => (x.id === id ? next : x)); });
          P = next;
          if (next.focus !== old.focus) { S.prefs.deck = next.focus; wordDeck = null; quizSet = next.focus === 'GRE' ? 'GRE' : 'SAT'; save(); stale(); }
          try { if (P.pin) sessionStorage.setItem(K_OPEN, id); else sessionStorage.removeItem(K_OPEN); } catch (err) { /* no session storage */ }
          applyTheme(); drawChip(); closeSheet(); draw(); toast('Profile saved');
        } else {
          const state = v1 || blank();
          state.prefs.deck = next.focus;
          writeKey(K_STATE + next.id, state);
          editList((d) => { d.list.push(next); d.v1Done = true; }); // the old v1 entry stays in place, unused
          closeSheet(); activate(next.id);
          toast(v1 ? 'Your earlier progress is in this profile' : `Welcome, ${next.name}`);
        }
      };
    },
  }));
}

/* ---------- Profile & Stats ---------- */
const BADGES = [3, 7, 14, 30, 60, 100];
function drawProfile() {
  const n = doneToday(), st = streak(), t = S.totals, words = ALL.filter((i) => i.kind === 'w');
  const weak = (k) => ALL.filter((i) => i.kind === k && statusOf(i.key) === 'review');
  const weakW = weak('w'), weakR = weak('r'), acc = t.asked ? Math.round(t.right / t.asked * 100) : 0;
  const bar = (name, items) => {
    const c = tally(items), pct = Math.round(c.mastered / items.length * 100), order = ['mastered', 'learning', 'review', 'new'];
    return `<div class="pbar"><div class="h">${name}<span>${c.mastered} of ${items.length} mastered (${pct}%)</span></div>
      <div class="track" role="img" aria-label="${order.map((k) => c[k] + ' ' + STATUS[k]).join(', ')}">${order.filter((k) => c[k]).map((k) => `<i class="${k}" style="flex:${c[k]}"></i>`).join('')}</div>${tallyList({ mastered: c.mastered, learning: c.learning, review: c.review, new: c.new })}</div>`;
  };
  main.innerHTML = `<div class="view">
    <section class="who"><span class="face-em">${P.avatar}</span><div><h2>${esc(P.name)}</h2><p>Studying ${FOCUS[P.focus]}</p></div><button type="button" class="btn alt sm" id="p-edit">Edit</button></section>
    <section class="panel day">
      <svg class="goal" viewBox="0 0 120 120" role="img" aria-label="${n} of ${P.goal} cards today"><circle cx="60" cy="60" r="51"/><circle class="v" cx="60" cy="60" r="51" pathLength="100" stroke-dasharray="${goalPct(P, S)} 100" ${n ? '' : 'style="display:none"'}/><text x="60" y="64">${n}</text><text class="s" x="60" y="82">of ${P.goal} today</text></svg>
      <dl><div><dt>Current streak</dt><dd>${plural(st.now, 'day')}</dd></div><div><dt>Longest streak</dt><dd>${plural(st.longest, 'day')}</dd></div></dl>
      <div class="medals" aria-label="Streak badges">${BADGES.map((b) => `<span class="${st.longest >= b ? 'on' : ''}">${I.flame}<b>${b}</b><span class="vh">day badge, ${st.longest >= b ? 'earned' : 'not earned yet'}</span></span>`).join('')}</div>
      <p class="fine">${st.now && !n ? 'Study one card today to keep your streak.' : 'Badges are for days studied in a row. Any card you rate or answer in a quiz counts.'}</p>
    </section>
    <section class="panel"><h2>Mastery</h2>${bar('GRE', words.filter((i) => inDeck(i, 'GRE')))}${bar('SAT', words.filter((i) => inDeck(i, 'SAT')))}${bar('Roots', ALL.filter((i) => i.kind === 'r'))}</section>
    <section class="panel"><h2>Weak words</h2>
      ${weakW.length + weakR.length ? `<p>${plural(weakW.length, 'word')} and ${plural(weakR.length, 'root')} marked Needs Review.</p>
        <div class="examples" style="margin-bottom:12px">${[...weakW, ...weakR].slice(0, 8).map((i) => `<button type="button" class="ex" data-open="${esc(i.key)}">${esc(i.name)}</button>`).join('')}</div>
        <div class="two"><button type="button" class="btn" id="weak-study">Study these</button><button type="button" class="btn alt" id="weak-quiz">Quiz me</button></div>`
    : '<p style="margin-bottom:0">Nothing needs review. Cards you swipe left or miss in a quiz show up here.</p>'}</section>
    <section class="panel"><h2>Quizzes</h2>
      ${t.n ? `<dl class="trio"><div><dt>Taken</dt><dd>${t.n}</dd></div><div><dt>Average accuracy</dt><dd>${acc}%</dd></div><div><dt>Best answer run</dt><dd>${S.best}</dd></div></dl>
        <ul class="hist">${S.quizzes.slice(-5).reverse().map((q) => `<li><span><b>${SETS[q.set][0]}</b>${new Date(q.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><span class="mini"><i style="width:${q.r / q.n * 100}%"></i></span><b>${q.r}/${q.n}</b></li>`).join('')}</ul>` : '<p style="margin-bottom:0">No quizzes yet. Your scores will show up here.</p>'}</section>
    <section class="panel"><h2>Move or back up this profile</h2>
      <p>Send ${esc(P.name)}’s progress, notes and stats to another phone or computer. The PIN is not included.</p>
      <div class="opts" style="margin:0"><button type="button" class="btn" id="p-code">Copy Compact Sync Code</button><button type="button" class="btn alt" id="p-file">Export My Profile (.json)</button><button type="button" class="btn alt" data-import>Import Profile / Paste Sync Code</button></div></section>
    <section class="panel"><h2>Manage profile</h2><div class="opts" style="margin:12px 0 0"><button type="button" class="btn alt" id="p-switch">Switch profile</button><button type="button" class="btn alt danger" id="p-reset">Reset progress</button><button type="button" class="btn alt danger" id="p-delete">Delete profile</button></div></section></div>`;
  $('#p-edit').onclick = () => openProfileForm(P.id);
  $('#p-switch').onclick = openGate;
  $('#p-code').onclick = copyCode;
  $('#p-file').onclick = exportFile;
  $('#p-reset').onclick = askReset;
  $('#p-delete').onclick = askDelete;
  if ($('#weak-study')) {
    $('#weak-study').onclick = () => {
      if (weakW.length) { tab = 'study'; wordDeck = 'review'; } else { tab = 'roots'; rootMode = 'cards'; rootDeck = 'review'; }
      stale(); draw();
    };
    $('#weak-quiz').onclick = () => { tab = 'quiz'; quizSet = 'review'; quiz = null; draw(); };
  }
}
function askReset() {
  openSheet(() => ({
    html: `${sheetHead(`Reset ${esc(P.name)}’s progress?`)}<p>This clears every rating, the daily count, streaks and quiz history. It cannot be undone. Other profiles are not affected.</p>
      <label class="check"><input type="checkbox" id="keep" checked> Keep my notes and stars</label>
      <div class="two"><button type="button" class="btn alt" data-close>Cancel</button><button type="button" class="btn red" id="do-reset">Reset</button></div>`,
    wire() {
      $('#do-reset').onclick = () => {
        const next = blank(); next.prefs = S.prefs;
        if ($('#keep').checked) { next.notes = S.notes; next.stars = S.stars; }
        S = next; quiz = null; save(); stale(); drawChip(); closeSheet(); draw(); toast('Progress reset');
      };
    },
  }));
}
function askDelete() {
  openSheet(() => ({
    html: `${sheetHead(`Delete ${esc(P.name)}?`)}<p>This removes the profile with all its ratings, notes, streaks and quiz history from this device. It cannot be undone. To keep a copy, cancel and export the profile first.</p>
      <div class="two" style="margin-top:18px"><button type="button" class="btn alt" data-close>Cancel</button><button type="button" class="btn red" id="do-delete">Delete</button></div>`,
    wire() {
      $('#do-delete').onclick = () => {
        const { id, name } = P;
        editList((d) => { d.list = d.list.filter((p) => p.id !== id); if (d.active === id) d.active = null; });
        dropKey(K_STATE + id);
        lock(); closeSheet(); showGate(); toast(`${name} was deleted`);
      };
    },
  }));
}

/* ---------- Moving a profile between devices ---------- */
// LZW with growing code widths. Plain JavaScript, so it works on every phone.
function squeeze(bytes) {
  const dict = new Map(), out = [];
  let cur = '', n = 0, acc = 0, bits = 0;
  for (let i = 0; i < 256; i++) dict.set(String.fromCharCode(i), i);
  const emit = (code) => {
    const w = 32 - Math.clz32(255 + n++);
    acc = (acc << w) | code; bits += w;
    while (bits >= 8) { bits -= 8; out.push((acc >>> bits) & 255); }
    acc &= (1 << bits) - 1;
  };
  for (const b of bytes) {
    const c = String.fromCharCode(b);
    if (dict.has(cur + c)) cur += c;
    else { emit(dict.get(cur)); dict.set(cur + c, dict.size); cur = c; }
  }
  if (cur) emit(dict.get(cur));
  if (bits) out.push((acc << (8 - bits)) & 255);
  return Uint8Array.from(out);
}
function unsqueeze(bytes) {
  const dict = [], out = [];
  for (let i = 0; i < 256; i++) dict.push([i]);
  let prev = null, n = 0, acc = 0, bits = 0, at = 0;
  for (;;) {
    const w = 32 - Math.clz32(255 + n);
    while (bits < w && at < bytes.length) { acc = (acc << 8) | bytes[at++]; bits += 8; }
    if (bits < w) return Uint8Array.from(out);
    bits -= w;
    const code = acc >>> bits;
    acc &= (1 << bits) - 1; n++;
    let e;
    if (code < dict.length) e = dict[code];
    else if (prev && code === dict.length) e = prev.concat(prev[0]);
    else throw new Error('damaged');
    for (const b of e) out.push(b);
    if (prev) dict.push(prev.concat(e[0]));
    prev = e;
  }
}
// Codes refer to cards by position, so both devices need the same word list. This checks that.
const KEYS = ALL.map((i) => i.key), LIST_ID = hash(KEYS.join()).slice(0, 6), HOUR = 3600000;
const LETTER = { new: 'n', review: 'r', learning: 'l', mastered: 'm' };
const bareProfile = (p) => { const { pin, ...rest } = p; return rest; };
function makeCode() {
  const rated = KEYS.filter((k) => S.items[k]), at = (k) => KEYS.indexOf(k);
  let last = 0;
  const json = JSON.stringify({
    w: LIST_ID, p: bareProfile(P),
    s: KEYS.map((k) => LETTER[statusOf(k)]).join(''),
    t: rated.map((k) => { const h = Math.round(S.items[k].t / HOUR), d = h - last; last = h; return d; }),
    x: Object.keys(S.stars).map(at), o: Object.entries(S.notes).map(([k, v]) => [at(k), v]),
    b: S.best, d: S.days, y: [S.today.d, S.today.k.map(at)], q: S.quizzes.map((q) => [Math.round(q.t / 1000), q.set, q.r, q.n]), a: S.totals, f: S.prefs,
  });
  let bin = '';
  for (const b of squeeze(new TextEncoder().encode(json))) bin += String.fromCharCode(b);
  const body = btoa(bin).replace(/=+$/, '');
  return `WS2.${hash(body)}.${body}`;
}
function readCode(text) {
  const [, sum, body] = text.replace(/\s+/g, '').split('.');
  if (!body || hash(body) !== sum) throw new Error('This sync code is incomplete. Copy the whole code and try again.');
  const j = JSON.parse(new TextDecoder().decode(unsqueeze(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)))));
  if (j.w !== LIST_ID) throw new Error('This code comes from a different version of the word list. Update both devices, or use the .json export.');
  const back = { n: 'new', r: 'review', l: 'learning', m: 'mastered' }, items = {};
  let h = 0, i = 0;
  [...j.s].forEach((c, n) => { if (c !== 'n') { h += j.t[i++]; items[KEYS[n]] = { s: back[c], t: h * HOUR }; } });
  return {
    profile: cleanProfile(j.p),
    state: clean({
      items, stars: Object.fromEntries(j.x.map((n) => [KEYS[n], 1])), notes: Object.fromEntries(j.o.map(([n, v]) => [KEYS[n], v])),
      best: j.b, days: j.d, today: { d: j.y[0], k: j.y[1].map((n) => KEYS[n]) }, quizzes: j.q.map(([t, set, r, n]) => ({ t: t * 1000, set, r, n })), totals: j.a, prefs: j.f,
    }),
  };
}
function readBackup(text) {
  text = text.trim();
  if (/^WS2\./.test(text)) return readCode(text);
  let d;
  try { d = JSON.parse(text); } catch (e) { d = null; }
  if (!d || d.app !== 'word-smart') throw new Error('That is not a Word Smart profile or sync code.');
  // Version 1 backups had no profile.
  if (!d.profile) return { profile: cleanProfile({ name: 'Imported' }), state: clean(d) };
  return { profile: cleanProfile({ ...d.profile, pin: null }), state: clean(d.state) };
}

async function copyCode() {
  const code = makeCode();
  let copied = false;
  try { await navigator.clipboard.writeText(code); copied = true; } catch (e) { /* show it for manual copy */ }
  openSheet(() => ({
    html: `${sheetHead(copied ? 'Sync code copied' : 'Your sync code')}<p>On the other device, open Word Smart, tap <b>Import</b> and paste this code.</p>
      <textarea id="code" class="code" readonly rows="5" aria-label="Sync code">${code}</textarea>
      <p class="fine">Anyone with this code can read this profile’s progress and notes. It is a snapshot, so copy a new one after you study more.</p>
      <button type="button" class="btn block" id="copy-again">Copy again</button>`,
    wire() {
      $('#code').onclick = (e) => e.target.select();
      $('#copy-again').onclick = async () => {
        $('#code').select();
        let ok = false;
        try { await navigator.clipboard.writeText(code); ok = true; } catch (e) { try { ok = document.execCommand('copy'); } catch (e2) { /* manual copy */ } }
        toast(ok ? 'Sync code copied' : 'Press and hold the code, then tap Copy');
      };
    },
  }));
}
async function exportFile() {
  const slug = plain(P.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile';
  const name = `word-smart-${slug}-${dayKey()}.json`;
  const json = JSON.stringify({ app: 'word-smart', version: 2, exportedAt: new Date().toISOString(), profile: bareProfile(P), state: S }, null, 2);
  // Home Screen apps on iPhone save files through the share sheet.
  if (isIOS) {
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('Saved ' + name);
}
function openImport() {
  openSheet(() => ({
    html: `${sheetHead('Import a profile')}<p>Other profiles on this device stay as they are.</p>
      <label class="lab" for="paste">Paste a sync code</label><textarea id="paste" class="code" rows="4" placeholder="WS2…" autocapitalize="none" autocorrect="off" spellcheck="false"></textarea>
      <p class="err" id="imp-err" role="alert"></p><button type="button" class="btn block" id="imp-go">Import code</button>
      <p class="lab" style="text-align:center">or</p><button type="button" class="btn alt block" id="imp-file">Choose a .json file</button>`,
    wire() {
      $('#imp-go').onclick = () => tryImport($('#paste').value);
      $('#imp-file').onclick = () => $('#import-file').click();
    },
  }));
}
function tryImport(text) {
  let got;
  try { got = readBackup(text); }
  catch (e) { if ($('#imp-err')) $('#imp-err').textContent = /\. |\.$/.test(e.message) && !(e instanceof SyntaxError) ? e.message : 'That is not a Word Smart profile or sync code.'; return; }
  confirmImport(got);
}
$('#import-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) tryImport(await file.text());
};
function confirmImport({ profile, state }) {
  const here = loadList().list.find((p) => p.id === profile.id);
  const locked = here && here.pin && !(P && P.id === here.id);
  const sum = (s) => `${plural(Object.keys(s.items).length, 'rated card')}, ${plural(Object.keys(s.notes).length, 'note')}, ${s.totals.n === 1 ? '1 quiz' : s.totals.n + ' quizzes'}`;
  const finish = (p) => {
    writeKey(K_STATE + p.id, state);
    editList((d) => { const i = d.list.findIndex((x) => x.id === p.id); if (i < 0) d.list.push(p); else d.list[i] = p; });
    closeSheet(); activate(p.id); toast(`${p.name} is ready`);
  };
  openSheet(() => ({
    html: `${sheetHead(`Import ${esc(profile.name)}?`)}<div class="who"><span class="face-em">${profile.avatar}</span><div><b>${esc(profile.name)}</b><p>${sum(state)}</p></div></div>
      ${!here ? '<button type="button" class="btn block" id="imp-add">Add to this device</button>' : locked
    ? `<p>${esc(here.name)} is already on this device and locked. Open it with its PIN first to replace it, or add this as a separate copy.</p><div class="opts"><button type="button" class="btn alt block" id="imp-add">Add as a copy</button></div>`
    : `<p>This profile is already on this device with ${sum(loadState(here.id))}. Replacing it overwrites that progress.</p><div class="opts"><button type="button" class="btn block" id="imp-replace">Replace it</button><button type="button" class="btn alt block" id="imp-add">Add as a copy</button></div>`}`,
    wire() {
      $('#imp-add').onclick = () => finish(here ? { ...profile, id: newId() } : profile);
      if ($('#imp-replace')) $('#imp-replace').onclick = () => finish({ ...profile, pin: here.pin });
    },
  }));
}

/* ---------- Theme ---------- */
const theme = () => loadList().theme || (readKey(K_V1) || { prefs: {} }).prefs?.theme || 'auto';
const mix = (hex, to, amt) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amt) + parseInt(to.slice(i, i + 2), 16) * amt).toString(16).padStart(2, '0')).join('');
function applyTheme() {
  const t = I[theme()] ? theme() : 'auto', root = document.documentElement;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const c = ACCENTS[P ? P.accent : 'cobalt'], bar = dark ? mix(c.bar, '#0c1021', 0.55) : c.bar;
  root.dataset.theme = t;
  root.style.setProperty('--bar', bar);
  root.style.setProperty('--bar-soft', mix(bar, '#ffffff', 0.14));
  root.style.setProperty('--accent', dark ? c.night : c.day);
  $('meta[name="theme-color"]').content = bar;
  $('#theme-btn').innerHTML = I[t];
  $('#theme-btn').setAttribute('aria-label', `Theme: ${t === 'auto' ? 'match phone' : t}. Tap to change`);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
$('#theme-btn').onclick = () => {
  const next = { auto: 'light', light: 'dark', dark: 'auto' }[theme()] || 'light';
  editList((d) => { d.theme = next; }); applyTheme();
  toast({ auto: 'Theme matches your phone', light: 'Light theme', dark: 'Dark theme' }[next]);
};

/* ---------- Taps handled in one place ---------- */
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.tab) { if (d.tab !== tab || (tab !== 'quiz' && (!decks.w.queue || !decks.r.queue))) { tab = d.tab; draw(); } else main.scrollTo({ top: 0 }); }
  else if ('import' in d) openImport();
  else if ('install' in d) openInstall();
  else if (d.open) openItem(d.open);
  else if (d.speak) speak(d.speak);
  else if (d.star) {
    if (S.stars[d.star]) delete S.stars[d.star]; else S.stars[d.star] = 1;
    save(); buzz(8);
    $$('[data-star]').forEach((x) => { if (x.dataset.star === d.star) x.setAttribute('aria-pressed', !!S.stars[d.star]); });
    if (sheet.open) touched = true;
  } else if ('close' in d) closeSheet();
  else if ('back' in d) history.back();
});
document.addEventListener('input', (e) => {
  const k = e.target.dataset && e.target.dataset.note;
  if (!k) return;
  if (e.target.value.trim()) S.notes[k] = e.target.value; else delete S.notes[k];
  if (sheet.open) touched = true;
  save();
});
document.addEventListener('keydown', (e) => {
  if (sheet.open || gateOpen || !$('#cards .mover') || e.target.closest('textarea, input')) return;
  const kind = tab === 'study' ? 'w' : 'r';
  const go = { ArrowLeft: 'review', ArrowUp: 'learning', ArrowRight: 'mastered' }[e.key];
  if (go) { e.preventDefault(); throwCard(kind, go); }
  else if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); flip(); }
});
$('#install-btn').onclick = openInstall;
$('#chip').onclick = openGate;

/* ---------- Start ---------- */
if (history.state) history.replaceState(null, '');
applyTheme();
drawInstallBtn();
{
  const { active, list: people } = loadList(), p = people.find((x) => x.id === active);
  let open = null;
  try { open = sessionStorage.getItem(K_OPEN); } catch (e) { /* no session storage */ }
  if (p && (!p.pin || open === p.id)) activate(p.id); else showGate();
}
// A second tab on the same profile: pick up what it saved.
window.addEventListener('storage', (e) => {
  if (!P || e.key !== K_STATE + P.id || !e.newValue) return;
  S = loadState(P.id); stale(); drawChip();
  if (!sheet.open && !gateOpen && !(tab === 'quiz' && quiz)) draw();
});
// A new day may start while the app sits open.
document.addEventListener('visibilitychange', () => { if (!document.hidden && P) drawChip(); });
if ('serviceWorker' in navigator && /^http/.test(location.protocol)) {
  // When an update arrives, switch to it the next time the app goes to the background.
  let update = !navigator.serviceWorker.controller ? null : false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (update === false) update = true; else update = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && update === true && !sheet.open) location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline copy not available here */ });
  navigator.serviceWorker.ready.then(() => { offline = true; if ($('#guide')) drawSheet(); });
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
