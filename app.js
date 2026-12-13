'use strict';
// ================= helpers =================
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arg = v => esc(JSON.stringify(v)); // safe value inside onclick="..."
const MIN = 6e4, HOUR = 36e5, DAY = 864e5, now = () => Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 9);
const pad = n => String(n).padStart(2, '0');
const dayKey = (t = now()) => new Date(t).toLocaleDateString('en-CA');
const dayStartAgo = n => { const x = new Date(); x.setDate(x.getDate() - n); return x.setHours(0, 0, 0, 0); };
const startOfDay = () => dayStartAgo(0);
function weekStart(t = now()) { const d = new Date(t); d.setHours(0,0,0,0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
const fmtM = m => m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`;
function time(t) { const o = { hour: 'numeric', minute: '2-digit' }; if (dayKey(t) !== dayKey()) o.weekday = 'short'; return new Date(t).toLocaleString([], o); }
function clock(ms) { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`; }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

// ================= state =================
const KEY = 'coopsclinch.v1';
const DEF = {
  settings: { apiKey: '', model: 'gemini-3.5-flash-lite', vision: 'gemini-flash-latest', persona: 'coach', dailyFree: 10, delay: 10, weeklyReport: true, gClientId: '', shortcut: 'Unlock', sound: true, haptics: true, calm: false },
  profile: { name: '', onboarded: false },
  goals: [], tasks: [], log: [], bank: 0, sessions: [], attempts: [], excuses: [], future: [], schedules: [],
  nuclearUntil: 0, focus: null, focusLog: [], contract: null, strict: 3, reports: [], week: null,
  freeUsed: { day: '', min: 0 }, cal: null, plan: null, bankResetAt: 0, unused: [],
  fit: { setup: false, units: 'us', sex: 'm', age: 0, heightCm: 0, activity: 1.375, goal: 'maintain', rateKg: 0.5, targets: null, manual: false, checkDay: null, lastCheck: null, checks: [], incomplete: {}, engine: 'balance' }, foods: {}, meals: [], weights: [], scans: [],
};
const fill = s => ({ ...structuredClone(DEF), ...s, settings: { ...DEF.settings, ...s.settings }, profile: { ...DEF.profile, ...s.profile }, fit: { ...structuredClone(DEF.fit), ...s.fit } });
function load() { try { return fill(JSON.parse(localStorage.getItem(KEY)) || {}); } catch { return structuredClone(DEF); } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Storage full: ' + e.message); } }
let S = load();
if (S.settings.aiv !== 2) { S.settings.vision = S.settings.model && !/lite/.test(S.settings.model) ? S.settings.model : 'gemini-2.5-flash'; S.settings.model = 'gemini-2.5-flash-lite'; S.settings.aiv = 2; }
if (/gemini-2\./.test(S.settings.model + S.settings.vision)) { S.settings.model = 'gemini-3.5-flash-lite'; S.settings.vision = 'gemini-flash-latest'; }
let tab = 'home', G = null, gTok = null, cdTimer = null, ob = 0, draftDays = [0, 1, 2, 3, 4, 5, 6];

(() => { const cut = now() - 90 * DAY; // prune
  S.sessions = S.sessions.filter(s => s.start > cut); S.attempts = S.attempts.filter(a => a.t > cut);
  S.log = S.log.filter(l => l.t > cut); S.focusLog = S.focusLog.filter(f => f.t > cut);
  S.meals = S.meals.filter(m => m.t > now() - 365 * DAY); const old = dayKey(now() - 365 * DAY); for (const d in S.fit.incomplete) if (d < old) delete S.fit.incomplete[d];
  if (S.fit.setup) { S.fit.lastCheck ||= dayKey(); S.fit.checkDay ??= new Date().getDay(); } // saves from before check-ins start their first week now
  S.tasks = S.tasks.filter(t => !t.done || t.doneAt > now() - 30 * DAY); save(); })();

const CATS = { gym: ['🏋️', 'Gym'], school: ['📚', 'School'], chores: ['🧹', 'Chores'], work: ['💼', 'Work'], health: ['🥗', 'Health'], other: ['⭐', 'Other'] };
const REPEAT = { none: 'Once', daily: 'Every day', weekdays: 'Weekdays', weekly: 'Weekly' };
const PERSONAS = {
  coach: ['🧢', 'Coach', 'Supportive but firm', 'a supportive but firm life coach'],
  sergeant: ['🎖️', 'Drill Sergeant', 'Loud. Tough. No excuses.', 'a loud, tough military drill sergeant (no profanity), short barked sentences'],
  parent: ['😔', 'Disappointed Parent', 'Not mad, just disappointed', 'a loving but deeply disappointed parent who uses gentle guilt trips'],
  gymbro: ['💪', 'Gym Bro', 'Everything is gains, bro', 'a hype gym bro who says "bro" and relates everything to gains and discipline'],
  philosopher: ['🏛️', 'Stoic', 'Marcus Aurelius energy', 'a calm Stoic philosopher who quotes Marcus Aurelius and Seneca'],
  random: ['🎲', 'Random', 'New personality every time', ''],
};
function pickPersona() { let p = S.settings.persona; if (p === 'random') { const k = Object.keys(PERSONAS).filter(x => x !== 'random'); p = k[Math.floor(Math.random() * k.length)]; } return p; }

// ================= time budget & locks =================
const usedSince = (t, to = Infinity) => S.sessions.filter(s => s.start >= t && s.start < to).reduce((a, s) => a + s.min, 0);
const weekUsed = () => usedSince(weekStart());
const weekLeft = () => S.contract ? Math.max(0, S.contract.limit - weekUsed()) : Infinity;
function freeLeft() { if (S.freeUsed.day !== dayKey()) S.freeUsed = { day: dayKey(), min: 0 }; return Math.max(0, S.settings.dailyFree - S.freeUsed.min); }
function spend(m) { const f = Math.min(m, freeLeft()); S.freeUsed.min += f; S.bank = Math.max(0, S.bank - (m - f)); }
function active() { const s = S.sessions.at(-1); return s && s.start + s.min * MIN > now() ? s : null; }
const sessEnd = s => s.start + s.min * MIN;
const remaining = s => Math.max(0, Math.ceil((sessEnd(s) - now()) / MIN));
// The app works out the end time itself and sends it as text (e.g. "Dec 11, 2026, 11:55 PM").
// The Unlock shortcut just saves that text to lockin.txt: no date math inside Shortcuts.
const unlockText = m => new Date(now() + m * MIN).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
function runUnlock(m) { location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(S.settings.shortcut)}&input=text&text=${encodeURIComponent(unlockText(m))}`; }
function endActive() { const a = active(); if (a) { a.min = Math.max(0, Math.floor((now() - a.start) / MIN)); save(); setTimeout(() => runUnlock(0), 300); } }

function schedWindows(list = S.schedules) {
  const out = [];
  for (let d = 1; d >= -1; d--) {
    const day0 = dayStartAgo(d), wd = new Date(day0).getDay();
    for (const s of list) {
      if (!s.on || !s.days.includes(wd)) continue;
      const a = toMin(s.from), b = toMin(s.to), st = new Date(day0), en = new Date(day0);
      st.setHours(0, a, 0, 0); en.setHours(0, b, 0, 0); if (b <= a) en.setDate(en.getDate() + 1);
      out.push({ label: s.label, start: st.getTime(), end: en.getTime() });
    }
  }
  return out;
}
function lockInfo() {
  if (S.nuclearUntil > now()) return { icon: 'lock', label: 'Nuclear lock', until: S.nuclearUntil, kind: 'nuke' };
  if (S.focus && S.focus.until > now()) return { icon: 'target', label: 'Focus session', until: S.focus.until, kind: 'focus' };
  const w = schedWindows().find(w => w.start <= now() && now() < w.end);
  return w ? { icon: 'moon', label: w.label, until: w.end, kind: 'sched' } : null;
}
const minsToLock = () => { const t = schedWindows().map(w => w.start).filter(x => x > now()); return t.length ? Math.floor((Math.min(...t) - now()) / MIN) : Infinity; };
const maxGrant = () => lockInfo() ? 0 : Math.max(0, Math.min(S.bank + freeLeft(), weekLeft(), minsToLock()));

function lifeCost() {
  const wk = usedSince(now() - 7 * DAY), y = wk / 7 * 365 / 60;
  return { wk, y, eq: [[Math.round(y / 6), '', 'books read'], [Math.round(y), '', 'gym sessions'], [Math.round(y / 2), '', 'movies'], [(y / 40).toFixed(1), '', 'full work weeks']] };
}
function streak() {
  const set = new Set(S.log.filter(l => l.cat !== 'focus').map(l => dayKey(l.t)));
  let n = 0, i = set.has(dayKey()) ? 0 : 1;
  while (set.has(dayKey(dayStartAgo(i)))) { n++; i++; }
  return n;
}

// tasks
function isOpen(t) {
  const today = dayKey(), wd = new Date().getDay();
  if (t.repeat === 'daily') return t.doneDay !== today;
  if (t.repeat === 'weekdays') return wd > 0 && wd < 6 && t.doneDay !== today;
  if (t.repeat === 'weekly') return !(t.doneAt >= weekStart());
  return !t.done;
}
const todayTasks = () => S.tasks.filter(t => isOpen(t) && (t.repeat !== 'none' || !t.due || t.due <= dayKey()));
const upcomingTasks = () => S.tasks.filter(t => t.repeat === 'none' && !t.done && t.due > dayKey()).sort((a, b) => a.due.localeCompare(b.due));

// weekly rollover: contract consequences + AI report
// ---------- earned time resets at bedtime ----------
// Bedtime = an "on" schedule named like bed/sleep/night, or one that starts in the evening (6pm-3am). No bedtime -> midnight.
const bedScheds = () => S.schedules.filter(s => s.on && (/bed|sleep|night/i.test(s.label) || toMin(s.from) >= 18 * 60 || toMin(s.from) <= 180));
function lastBankReset() { const st = schedWindows(bedScheds()).map(w => w.start).filter(t => t <= now()); return st.length ? Math.max(...st) : startOfDay(); }
function nextBankReset() { const st = schedWindows(bedScheds()).map(w => w.start).filter(t => t > now()); return st.length ? Math.min(...st) : startOfDay() + DAY; }
function bankReset() {
  const due = lastBankReset();
  if (!S.bankResetAt) { S.bankResetAt = now(); return save(); } // first run after update: don't wipe anything
  if (S.bankResetAt >= due) return;
  if (S.bank > 0) { const left = S.bank; S.unused.push({ t: due, min: left }); S.unused = S.unused.slice(-400); setTimeout(() => toast(`${left} earned minutes reset at bedtime. Saved toward future eggs.`, 4, 'ok'), 1200); }
  S.bank = 0; S.bankResetAt = now(); save();
}
function rollover() {
  bankReset();
  const ws = weekStart(); if (S.week === ws) return;
  const prev = S.week; S.week = ws;
  if (prev) {
    const used = usedSince(prev, ws), c = S.contract;
    if (c) {
      const over = used - c.limit;
      if (c.nextBase) { c.base = c.nextBase; delete c.nextBase; }
      if (over > 0) { c.limit = Math.max(30, c.base - over); S.strict = Math.min(5, S.strict + 1); c.note = `Broke last week's contract by ${fmtM(over)}. Limit cut to ${fmtM(c.limit)}, AI stricter (${S.strict}/5).`; }
      else { c.limit = c.base; S.strict = Math.max(1, S.strict - 1); c.note = `Kept last week's contract (${fmtM(used)}). AI eased up (${S.strict}/5).`; }
    }
    if (S.settings.weeklyReport && S.settings.apiKey) setTimeout(() => weeklyReport(prev, ws), 500);
  }
  save();
}

// ================= Gemini =================
// Two free models: Flash-Lite (high daily limit) for chat/plans, Flash (sharper, low daily limit) for photo checks.
// If one hits its limit, the other takes over and the tired one rests for a while.
const aiRest = {};
async function gem(input, sys, schema, vision = false, retried = false) {
  const { apiKey, model, vision: vm } = S.settings;
  if (!apiKey) throw Error('Add your free Gemini API key in Settings first.');
  const contents = input[0]?.role ? input : [{ role: 'user', parts: input }];
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.8 } });
  const order = [...new Set(vision ? [vm, model] : [model, vm])].filter(Boolean);
  const live = order.filter(m => !(aiRest[m] > now())), list = live.length ? live : order;
  let r, j, limited = false;
  for (const m of list) {
    for (let i = 0; i < 2; i++) {
      try { r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); }
      catch { throw Error('No internet connection.'); }
      j = await r.json().catch(() => ({}));
      if (r.ok || (r.status !== 429 && r.status < 500)) break;
      if (r.status === 429 && /per.?day|daily|PerDay/i.test(JSON.stringify(j))) break; // daily cap: don't wait, switch
      await sleep(1500 * (i + 1));
    }
    if (r.ok) break;
    if (r.status === 429) { limited = true; aiRest[m] = now() + (/per.?day|daily|PerDay/i.test(JSON.stringify(j)) ? 3 * HOUR : 2 * MIN); continue; }
    if (r.status === 404 || r.status >= 500 || /no longer available|not found|not supported|deprecated/i.test(j.error?.message || '')) continue; // model gone or down: try the other
    break;
  }
  if (!r.ok && limited) throw Error('AI free limit hit on both models. Try again in a bit.');
  // Google retired a model: find the newest ones this key can use, then try once more.
  if (!r.ok && !retried && (r.status === 404 || /no longer available|not found|not supported|deprecated/i.test(j.error?.message || '')) && await pickModels()) return gem(input, sys, schema, vision, true);
  if (!r.ok) throw Error(j.error?.message || 'AI error ' + r.status);
  const t = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').replace(/^\s*```(json)?|```\s*$/g, '');
  try { return JSON.parse(t); } catch { throw Error('AI gave a weird answer. Try again.'); }
}
const imgPart = d => ({ inline_data: { mime_type: 'image/jpeg', data: d.split(',')[1] } });

async function pickModels() {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(S.settings.apiKey)}`);
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error?.message || 'Key check failed ' + r.status);
  const names = (j.models || []).filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => m.name.replace('models/', ''));
  const ver = n => parseFloat(n.match(/gemini-([\d.]+)/)?.[1] || 0);
  const top = re => names.filter(n => re.test(n)).sort((a, b) => ver(b) - ver(a))[0];
  const lite = top(/^gemini-[\d.]+-flash-lite$/) || names.find(n => n === 'gemini-flash-lite-latest'), flash = top(/^gemini-[\d.]+-flash$/) || names.find(n => n === 'gemini-flash-latest');
  const before = S.settings.model + S.settings.vision;
  if (lite) S.settings.model = lite; if (flash) S.settings.vision = flash; if (!lite && flash) S.settings.model = flash; save();
  return S.settings.model + S.settings.vision !== before;
}
async function testKey() {
  try { await pickModels(); toast(`Key works · chat: ${S.settings.model}`, 4); if ($('#modal').hidden) render(); }
  catch (e) { toast(e.message, 5, 'bad'); }
}

function ctx() {
  const ev = (S.cal?.events || []).filter(e => { const t = new Date(e.start).getTime(); return t > now() - 6 * HOUR && t < now() + 2 * DAY; });
  const rated = S.sessions.filter(s => s.regret === 'worth' || s.regret === 'regret');
  const today = S.attempts.filter(a => a.t >= startOfDay());
  const doneToday = S.log.filter(l => l.t >= startOfDay());
  const fq = S.focusLog.filter(f => f.t >= now() - 7 * DAY);
  return [
    `Now: ${new Date().toLocaleString()}`,
    S.profile.name ? `User's name: ${S.profile.name}` : '',
    `Goals: ${S.goals.join('; ') || 'none set'}`,
    `Strictness: ${S.strict}/5 (5 = very hard to convince)`,
    `Earned time bank: ${S.bank}m (resets at ${time(nextBankReset())}). Free allowance left today: ${freeLeft()}m. This week used: ${weekUsed()}m${S.contract ? ` of ${S.contract.limit}m contract limit` : ''}.`,
    minsToLock() < 600 ? `Next scheduled lock starts in ${minsToLock()}m.` : '',
    `MAX YOU MAY GRANT NOW: ${maxGrant()} minutes.`,
    S.contract ? `Weekly contract promise: "${S.contract.promise}"` : '',
    `Tasks still open today: ${todayTasks().map(t => t.title).join('; ') || 'none'}`,
    `Proven done today: ${doneToday.map(l => l.title).join('; ') || 'nothing yet'}`,
    `Calendar soon: ${ev.map(e => `${e.title} @ ${time(e.start)}`).join('; ') || 'nothing / not connected'}`,
    `Streak: ${streak()} days in a row with a proven task.`,
    `Focus sessions this week: ${fq.filter(f => f.done).length} finished, ${fq.filter(f => !f.done).length} quit.`,
    `Recent sessions: ${S.sessions.slice(-8).map(s => `${s.app} ${s.min}m (${time(s.start)})${s.regret ? ' → ' + s.regret : ''}`).join('; ') || 'none'}`,
    `They regretted ${rated.filter(s => s.regret === 'regret').length} of ${rated.length} rated past sessions.`,
    `Unlock attempts today: ${today.length} (resisted ${today.filter(a => a.resisted).length})`,
    `Excuses they've used before: ${S.excuses.slice(-8).map(e => `"${e.text}" (${time(e.t)})`).join('; ') || 'none'}`,
    `Messages their past self wrote for moments like this: ${S.future.join(' | ') || 'none'}`,
  ].filter(Boolean).join('\n');
}

// ================= photos =================
function takePhoto(max = 1024) {
  return new Promise((res, rej) => {
    const i = $('#cam'); i.value = '';
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return rej(Error('No photo taken'));
      if (now() - f.lastModified > 3 * MIN) return rej(Error('Photo must be taken live with the camera, not from your library.'));
      try { res(await shrink(f, max)); } catch { rej(Error('Could not read photo')); }
    };
    i.click();
  });
}
function shrink(f, max) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
      res(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = rej; img.src = URL.createObjectURL(f);
  });
}
function verify(task, after, before, cat, mins) {
  // Workouts leave nothing visibly "improved", so their before/after is judged as the start and end of a session.
  const effort = cat === 'gym' || cat === 'health' || isMove(task);
  const ba = !before ? '' : effort
    ? `You get a BEFORE and an AFTER photo: they are the start and end of the session${mins ? `, taken ${mins} minutes apart (recorded by the app, trust this)` : ''}. Pass if they show the same kind of place (gym, field, home workout spot) and believable signs the activity happened (equipment, workout clothes, sweat, a different machine or spot). Do NOT require a visible improvement.`
    : 'You get a BEFORE and an AFTER photo: they must show the same place and a clear, real improvement.';
  const sys = `You verify photo proof for a strict productivity app. Strictness ${S.strict}/5. Be skeptical: fail photos that don't clearly show the task done, photos of screens or of other photos, stock-looking images, or unrelated scenes. Exception: for workouts, a photo of a watch or phone showing today's workout summary (duration, calories, heart rate) is valid proof. ${ba}
If the proof is believable but thin, pass with reduced minutes instead of failing. Award screen-time minutes by real effort: tiny 5, small 10, medium 15-20, big (full workout, 1h homework, deep clean) 30-45, max 60. feedback: one short, specific sentence in a ${PERSONAS[pickPersona()][3] || 'coach'} voice.`;
  const parts = [{ text: `Task: ${task}${cat ? ` (category: ${CATS[cat]?.[1]})` : ''}` }];
  if (before) parts.push({ text: 'BEFORE photo:' }, imgPart(before), { text: 'AFTER photo:' });
  parts.push(imgPart(after));
  return gem(parts, sys, { type: 'OBJECT', properties: { pass: { type: 'BOOLEAN' }, feedback: { type: 'STRING' }, minutes: { type: 'INTEGER' } }, required: ['pass', 'feedback', 'minutes'] }, true);
}

// ================= gate (AI gatekeeper) =================
const QUICK = ["I finished my work", "I'm just bored", "I need to reply to someone", "Just 5 minutes", "I'm stressed", "It's for school"];
function startGate(app) {
  clearInterval(cdTimer); closeModal();
  app = String(app || 'your phone').trim().slice(0, 40) || 'your phone';
  G = { app, t0: now(), p: pickPersona(), msgs: [{ role: 'user', text: `(I just tried to open ${app}. Start the conversation.)`, hidden: true }], phase: 'wait', card: null, busy: false, left: S.settings.delay,
    fm: S.future.length ? S.future[Math.floor(Math.random() * S.future.length)] : '' };
  S.attempts.push({ app, t: now() }); save(); tab = 'gate';
  if (lockInfo()) { G.phase = 'locked'; return render(); }
  if (G.left <= 0) { G.phase = 'chat'; render(); return aiTurn(); }
  render(); Sfx.padStart();
  cdTimer = setInterval(() => {
    if (!G) return clearInterval(cdTimer);
    G.left--; const el = $('#cd'); if (el) roll(el, String(G.left)); if (G.left > 0 && G.left <= 3) Sfx.play('tick', (3 - G.left) / 3); const bt = $('#bt'); if (bt) bt.textContent = Math.floor((now() - G.t0) / 4000) % 2 ? 'Breathe out…' : 'Breathe in…';
    if (G.left <= 0) { clearInterval(cdTimer); Sfx.padStop(); G.phase = 'chat'; render(); aiTurn(); }
  }, 1000);
}
async function aiTurn() {
  if (!G) return;
  const g = G; g.busy = true; render();
  const sys = `You are the gatekeeper of the user's personal screen-time blocker app "Cooped". They want to open ${g.app}. Personality: ${PERSONAS[g.p][3]}. Stay in character.
Your job: talk them out of it when it's a bad idea, and grant time only when it's genuinely reasonable (work done, a real earned break, a legit need like replying to someone). Check their mood: bored, stressed, procrastinating, avoiding a task? Name it kindly and suggest a specific better alternative. Use their goals, open tasks, calendar, past regrets, past excuses (call out repeats!) and past-self messages against weak excuses. Don't cave to repeated begging. Strictness ${S.strict}/5.
Rules: never grant more than the MAX below. If MAX is 0 you can't grant; instead you may offer a "challenge": a quick real-world task, rewarding 5-20 minutes. Exercise or anything with movement (pushups, squats, jumping jacks, plank) MUST use proof "video" with an exact reps count (or seconds for a plank) that takes under 30 seconds (e.g. 15 pushups). Things that can be shown in one picture (cleared desk, a page of handwritten notes, made bed) use proof "photo". Prefer short grants (5-20m) unless clearly earned. Reply in 1-3 short sentences.
EARNED TIME RULE (overrides everything above): the earned time bank (${S.bank}m) belongs to the user, they already proved the work. If they ask to use earned/banked time, you MUST reply with action "grant" and minutes = the amount they ask for (or all of it if they don't say), capped at the earned bank and MAX. One short comment is fine, but never refuse, bargain or demand a challenge for earned minutes. Only free-allowance minutes need convincing.
action: "talk" = keep chatting, "grant" = give minutes now, "deny" = firm no, "challenge" = offer the task with reward minutes.

USER DATA:
${ctx()}`;
  try {
    const contents = g.msgs.filter(m => !m.err).map(m => ({ role: m.role, parts: [{ text: m.text }] }));
    const r = await gem(contents, sys, { type: 'OBJECT', properties: { reply: { type: 'STRING' }, action: { type: 'STRING', enum: ['talk', 'grant', 'deny', 'challenge'] }, minutes: { type: 'INTEGER' }, challenge: { type: 'STRING' }, proof: { type: 'STRING', enum: ['photo', 'video'] }, reps: { type: 'INTEGER' } }, required: ['reply', 'action'] });
    g.msgs.push({ role: 'model', text: r.reply }); if (r.action === 'deny') { g.shake = true; Veins.hurt(); Sfx.play('deny'); } else Sfx.play('receive');
    const mx = maxGrant(), last = [...g.msgs].reverse().find(m => m.role === 'user' && !m.hidden)?.text || '';
    if (r.action !== 'grant' && spendable() > 0 && /earn|bank|saved|my (time|minutes)|proved|i worked|i did (it|my)/i.test(last)) { const ask = +(last.match(/(\d+)\s*(m|min)/i)?.[1] || 0); r.action = 'grant'; r.minutes = Math.min(ask || spendable(), spendable()); }
    g.card = r.action === 'grant' && mx > 0 ? { type: 'grant', min: Math.max(1, Math.min(r.minutes || 5, mx)) }
      : r.action === 'challenge' && r.challenge ? { type: 'challenge', text: r.challenge, proof: r.proof === 'video' || isMove(r.challenge) ? 'video' : 'photo', reps: r.reps || parseReps(r.challenge), min: Math.max(1, Math.min(r.minutes || 10, 30)) } : null;
  } catch (e) { g.msgs.push({ role: 'model', text: '' + e.message, err: true }); }
  g.busy = false; if (G === g && tab === 'gate') render();
}
function gateSend(text) {
  const t = (text ?? $('#gin')?.value ?? '').trim(); if (!t || !G || G.busy) return;
  G.msgs.push({ role: 'user', text: t }); G.card = null; Sfx.play('send');
  S.excuses.push({ t: now(), app: G.app, text: t.slice(0, 200) }); S.excuses = S.excuses.slice(-30); save();
  aiTurn();
}
// ---------- spend earned time (no AI arguing: you already proved the work) ----------
const spendable = () => lockInfo() ? 0 : Math.max(0, Math.min(S.bank, weekLeft(), minsToLock()));
function spendCard() {
  const max = spendable(), opts = [5, 10, 15].filter(m => m < max).concat(max);
  if (!pick.s || pick.s > max) pick.s = Math.min(10, max);
  return `<div class="offer spend"><p class="eyebrow acc">Earned time · resets at ${time(nextBankReset())}</p><h2 class="num">${max} min ready</h2>
    <div class="chips seg">${opts.map(m => `<button class="chip${m === pick.s ? ' on' : ''}" onclick="pickSpend(${m},this)">${m === max && max > 15 ? 'All' : m + 'm'}</button>`).join('')}</div>
    ${holdBtn(`Hold to unlock ${pick.s} min`, () => spendEarned(pick.s), 1000, 'tint')}</div>`;
}
function pickSpend(m, el) { pick.s = m; el.parentNode.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === el)); const l = el.closest('.offer').querySelector('.hold .lbl'); if (l) l.textContent = `Hold to unlock ${m} min`; }
function spendEarned(m) {
  m = Math.min(m, spendable()); if (!G || m <= 0) return;
  S.bank -= m; S.sessions.push({ app: G.app, min: m, start: now(), regret: null, earned: true });
  const a = S.attempts.at(-1); if (a) a.granted = m;
  save(); Sfx.play('unlock'); haptic('success'); Veins.surge(); $('.offer.spend')?.classList.add('releasing');
  G = null; setTimeout(() => { tab = 'home'; render(); runUnlock(m); }, reduced() ? 0 : 620);
}
function acceptGrant() {
  const m = Math.min(G.card.min, maxGrant()); if (m <= 0) return toast('No time available', 2.5, 'bad');
  spend(m); S.sessions.push({ app: G.app, min: m, start: now(), regret: null });
  const a = S.attempts.at(-1); if (a) a.granted = m;
  save(); Sfx.play('unlock'); haptic('success'); Veins.surge(); $('.offer')?.classList.add('releasing');
  G = null; setTimeout(() => { tab = 'home'; render(); runUnlock(m); }, reduced() ? 0 : 620);
}
async function doChallenge() {
  const g = G, c = g?.card; if (!c) return;
  let img, v;
  if (c.proof === 'video') { const res = await videoProof(c.text, c.reps, doChallenge); if (!res) return; ({ v, img } = res); }
  else { try { img = await takePhoto(); } catch (e) { return toast(e.message, 5, 'bad'); } v = await scanCheck(img, null, c.text, () => verify(c.text, img), doChallenge); }
  if (!v) { g.msgs.push({ role: 'user', text: '(My challenge proof was rejected.)' }); return; }
  S.bank += c.min; S.log.push({ title: c.text, cat: 'challenge', reward: c.min, t: now() }); save();
  g.msgs.push({ role: 'user', text: `(Challenge done with ${c.proof === 'video' ? 'video' : 'photo'} proof: "${c.text}". +${c.min} min added to my bank.)` }); g.card = null;
  rewardSheet(img, c.min, v.feedback, 0, `<button class="mag wide" onclick="closeModal();aiTurn()">Back to the chat</button>`);
  if (G === g) render();
}
function cancelGate() {
  clearInterval(cdTimer); Sfx.padStop();
  if (G) { const a = S.attempts.at(-1); if (a && !a.granted) a.resisted = true; save(); }
  const wasLocked = G?.phase === 'locked'; if (!wasLocked && G) { Veins.reward(); Sfx.play('reward'); haptic('reward'); }
  G = null; tab = 'home'; render();
  if (!wasLocked) { const n = S.attempts.filter(x => x.t >= startOfDay() && x.resisted).length; moment('check', 'Urge resisted', n > 1 ? `${n} resisted today. That's the move.` : 'That\'s the move.'); }
}
function useModal() {
  const recent = [...new Set(S.attempts.slice().reverse().map(a => a.app))].filter(a => a !== 'your phone').slice(0, 6);
  modal(`<h3>What do you want to open?</h3><div class="chips">${(recent.length ? recent : ['TikTok', 'Instagram', 'YouTube', 'Snapchat']).map(a => `<button class="chip plain" onclick="startGate(${arg(a)})">${esc(a)}</button>`).join('')}</div>
    <div class="row"><input id="ua" placeholder="Other app"><button class="ghost" onclick="startGate($('#ua').value)">Ask</button></div>
    <button class="mag wide" onclick="closeModal();toast('Good call.')">Never mind</button>`);
}

// ================= tasks =================
function addTask(title, due, cat) {
  title = (title ?? $('#tt').value).trim();
  if (!title) { const g = $('#tt')?.closest('.group'); g?.classList.remove('nudge'); void g?.offsetWidth; g?.classList.add('nudge'); haptic('warn'); return toast('Type a task first', 2, 'bad'); }
  S.tasks.push({ id: uid(), title, cat: cat || $('#tcats .on')?.dataset.v || 'other', repeat: $('#trep .on')?.dataset.v || 'none', due: due ?? $('#td')?.value ?? '', ba: !!$('#tb')?.checked, proof: $('#tproof .on')?.dataset.v || 'photo', before: null, done: false });
  { const nt = S.tasks.at(-1); if (nt.proof === 'photo' && DIGITAL.test(title)) { nt.proof = 'screen'; setTimeout(() => toast('Digital work: using screen proof', 3, 'ok'), 900); } }
  FX.newTask = S.tasks.at(-1).id; save(); render(); Sfx.play('success'); haptic('success'); toast('Task added', 2, 'ok');
}
async function takeBefore(id) {
  const t = S.tasks.find(x => x.id === id);
  try { t.before = await takePhoto(640); t.beforeAt = now(); save(); render(); Sfx.play('success'); toast('Before photo saved. Now go do it.', 3, 'ok'); } catch (e) { toast(e.message, 5, 'bad'); }
}
const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 365];
async function proveTask(id) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  if (t.proof === 'live') return t.live ? openTaskChat(id, LIVE_DONE) : startLive(id);
  let img, v; const talk = `<button class="tint wide" onclick="closeModal(true);talkFail('${id}')">Talk to the AI</button>`;
  if (t.proof === 'video' || t.proof === 'screen') { const res = await (t.proof === 'video' ? videoProof(t.title, parseReps(t.title), () => proveTask(id), talk) : screenProof(t.title, () => proveTask(id), talk)); if (!res) return; ({ v, img } = res); }
  else { try { img = await takePhoto(); } catch (e) { return toast(e.message, 5, 'bad'); } v = await scanCheck(img, t.before, t.title, () => verify(t.title, img, t.before, t.cat, t.beforeAt && Math.round((now() - t.beforeAt) / MIN)), () => proveTask(id), null, talk + `<button class="tint wide" onclick="closeModal(true);useScreen('${id}')">${ic('screen')}It's digital work: use screen proof</button>`); }
  if (!v) return;
  completeTask(t, v.minutes || 10, v.feedback, img);
}
// Pays out a proven task (photo/video/screen proof or the task chat) and shows the reward.
function completeTask(t, minutes, feedback, img) {
  const m = Math.max(1, Math.min(60, Math.round(minutes) || 10)), st0 = streak();
  if (t.repeat === 'none') t.done = true; else t.doneDay = dayKey();
  t.doneAt = now(); t.reward = m; t.before = null; delete t.beforeAt; delete t.chat; delete t.live; delete t.okN;
  S.bank += m; S.log.push({ title: t.title, cat: t.cat, reward: m, t: now() }); save();
  const st = streak(), mile = st > st0 && MILESTONES.includes(st) ? st : 0, a = active();
  rewardSheet(img, m, feedback, mile, a && !lockInfo()
    ? `<p class="center dim small">Your ${esc(a.app)} session has ${remaining(a)}m left.</p><button class="mag wide" onclick="closeModal()">Save to bank</button><button class="tint wide" onclick="extend(${m})">Add ${m}m to session now</button>`
    : `<button class="mag wide" onclick="closeModal()">Nice</button>`);
  collapseRow(t.id).then(render);
}
// ---------- video proof ----------
const MOVES = ['Hold up 1 finger', 'Hold up 2 fingers', 'Hold up 3 fingers', 'Hold up 4 fingers', 'Show an open palm', 'Give a thumbs up', 'Make a peace sign', 'Touch your nose', 'Put a hand on your head', 'Wave at the camera', 'Touch both shoulders'];
const isMove = t => /push.?up|squat|sit.?up|jumping jack|burpee|lunge|pull.?up|plank|crunch|jump|rep|workout|exercise/i.test(t || '');
const parseReps = t => +((t || '').match(/(\d+)\s*(?:x\s*)?(?:push|squat|sit|jump|burpee|lunge|pull|crunch|rep|second|sec)/i)?.[1] || 0);
function takeVideo() {
  return new Promise((res, rej) => {
    const i = $('#vcam'); i.value = '';
    i.onchange = () => {
      const f = i.files[0]; if (!f) return rej(Error('No video recorded'));
      if (now() - f.lastModified > 4 * MIN) return rej(Error('Video must be recorded live right now, not picked from your library.'));
      res(f);
    };
    i.click();
  });
}
const seekTo = (v, t) => new Promise(r => { let done = false; const fin = () => { if (done) return; done = true; v.removeEventListener('seeked', fin); r(); }; v.addEventListener('seeked', fin); v.currentTime = t; setTimeout(fin, 2000); });
// Pulls ~2 frames per second (max 40) out of the clip, small enough to send to the AI in one request.
// Up to 3 minutes: 2 frames/sec for the first 30s (rep detail), then 1 frame/sec. Max ~210 small frames, still one AI request.
const VMAX = 180;
function videoFrames(file, onProg) {
  return new Promise((res, rej) => {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; v.src = url;
    const quit = setTimeout(() => rej(Error('Could not read that video. Try a shorter one.')), 150000);
    v.onerror = () => { clearTimeout(quit); rej(Error('Could not read that video')); };
    v.onloadeddata = async () => {
      try {
        await v.play().catch(() => {}); v.pause();
        const d = v.duration; if (!isFinite(d) || d < 2.5) throw Error('Too short. Record at least 3 seconds.');
        const len = Math.min(d, VMAX), times = [];
        if (len <= 30) { const n = Math.max(8, Math.round(len * 2)); for (let i = 0; i < n; i++) times.push((i + .5) * len / n); }
        else { for (let t = .25; t < 30; t += .5) times.push(t); for (let t = 30.5; t < len; t += 1) times.push(t); }
        const k = Math.min(1, (times.length > 60 ? 384 : 480) / Math.max(v.videoWidth || 480, v.videoHeight || 480)), c = document.createElement('canvas');
        c.width = Math.round((v.videoWidth || 480) * k); c.height = Math.round((v.videoHeight || 640) * k);
        const ctx = c.getContext('2d'), out = [];
        for (let i = 0; i < times.length; i++) { await seekTo(v, Math.min(d - .05, times[i])); ctx.drawImage(v, 0, 0, c.width, c.height); out.push(c.toDataURL('image/jpeg', times.length > 60 ? .55 : .6)); onProg?.(i + 1, times.length); }
        clearTimeout(quit); URL.revokeObjectURL(url); res({ frames: out, times, dur: d, used: len, fps: times.length / len });
      } catch (e) { clearTimeout(quit); rej(e); }
    };
  });
}
function verifyVideo(task, fr, move, reps) {
  const sys = `You verify VIDEO proof for a strict productivity app. Strictness ${S.strict}/5. You get ${fr.frames.length} frames from a ${Math.round(fr.dur)}-second video recorded live, in time order${fr.used > 30 ? ' (2 per second for the first 30 seconds, then 1 per second' + (fr.dur > fr.used ? `, only the first ${fr.used} seconds were sent` : '') + ')' : ` (about ${fr.fps.toFixed(1)} per second)`}. Each frame is labeled with its timestamp.
Anti-cheat check move: "${move}". It must clearly appear on camera (usually near the start). If you cannot see it, FAIL and say so.
Fail if it looks like a recording of a screen, stock footage, a different person swapped in, or the task isn't actually happening.
${reps ? `They must complete ${reps} reps (or ${reps} seconds for holds).` : 'They must clearly do the task.'} Count complete reps conservatively by watching the body go through the full range of motion across frames; partial reps don't count. If frames are too sparse to be sure, count only reps you can see.
pass = check move seen AND ${reps ? 'count >= required' : 'task clearly done'}. reps = your count (0 if not countable). minutes = effort-based screen time (5-30). feedback: one short sentence in a ${PERSONAS[pickPersona()][3] || 'coach'} voice that states the count you saw.`;
  const parts = [{ text: `Task: ${task}` }];
  fr.frames.forEach((f, i) => parts.push({ text: `Frame ${i + 1} (t=${fr.times[i].toFixed(1)}s)` }, imgPart(f)));
  return gem(parts, sys, { type: 'OBJECT', properties: { pass: { type: 'BOOLEAN' }, checkSeen: { type: 'BOOLEAN' }, reps: { type: 'INTEGER' }, feedback: { type: 'STRING' }, minutes: { type: 'INTEGER' } }, required: ['pass', 'checkSeen', 'reps', 'feedback', 'minutes'] }, true);
}
// Shows the random check move, records a live clip, then runs the scan. Resolves { v, img } on a pass, null otherwise.
function videoProof(title, reps, retry, alt) {
  const move = MOVES[Math.floor(Math.random() * MOVES.length)];
  return new Promise(resolve => {
    window._rec = async () => {
      let f; try { f = await takeVideo(); } catch (e) { return toast(e.message, 5, 'bad'); }
      modal(`<div class="center"><div class="badge">${ic('video')}</div><h3>Reading your video…</h3><p class="dim small" id="vprog">Pulling out frames for the AI</p><div class="bar"><i id="vbar" style="width:0%"></i></div></div>`, { lock: true });
      let fr; try { fr = await videoFrames(f, (i, n) => { const b = $('#vbar'), t = $('#vprog'); if (b) b.style.width = (i / n * 100) + '%'; if (t) t.textContent = `Frame ${i} of ${n}`; }); } catch (e) { closeModal(); toast(e.message, 5, 'bad'); return resolve(null); }
      const v = await scanCheck(fr.frames[0], null, title, () => verifyVideo(title, fr, move, reps), retry, fr.frames, alt);
      resolve(v ? { v, img: fr.frames[Math.floor(fr.frames.length / 2)] } : null);
    };
    modal(`<div class="center"><div class="badge">${ic('video')}</div><h3>Video proof</h3><p class="dim">${esc(title)}</p></div>
      <div class="movecard"><span class="eyebrow">Your check move</span><b>${move}</b><span class="meta">Do this to the camera first. It changes every time, so old videos don't work.</span></div>
      <ol class="steps"><li>Prop your phone up so your whole body is in frame.</li><li>Start recording and do the check move.</li><li>Do ${reps ? `<b>${reps}</b> clean reps` : 'the task'}. Up to 3 minutes. For longer sets keep a steady pace so every rep shows.</li></ol>
      <button class="mag wide" onclick="_rec()">${ic('video')}Record video</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`);
    Sfx.play('success');
  });
}
// ---------- screen proof (digital work) ----------
const DIGITAL = /digital|online|essay|google doc|\bdocs?\b|slides|canvas|assignment|coding|\bcode\b|typing|email|spreadsheet|quizlet|khan|\bpdf\b|website|program|computer|laptop/i;
const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random() * 32 | 0]).join('');
function useScreen(id) { const t = S.tasks.find(x => x.id === id); if (!t) return; t.proof = 'screen'; save(); render(); proveTask(id); }
function verifyScreen(task, img, code) {
  const sys = `You verify proof of DIGITAL work for a strict productivity app. Strictness ${S.strict}/5. The user photographed their computer, tablet or laptop screen with their phone. A photo of a screen is EXPECTED here, do not fail it for that.
Anti-cheat code: "${code}". It must be visibly typed somewhere on the screen (document, search bar, notes app, sticky note). If you cannot read it, FAIL and say the code is missing. Accept small misreads of similar characters.
The screen must show real, substantial work that matches the task (for example the actual essay text, filled-in answers, finished slides). Fail if it is blank, a title page only, unrelated, or clearly someone else's finished example.
minutes = effort-based screen time: small 10, medium 15-20, big (1h of homework, full essay) 30-45, max 60. feedback: one short, specific sentence in a ${PERSONAS[pickPersona()][3] || 'coach'} voice about what you saw.`;
  return gem([{ text: `Task: ${task}` }, imgPart(img)], sys, { type: 'OBJECT', properties: { pass: { type: 'BOOLEAN' }, codeSeen: { type: 'BOOLEAN' }, feedback: { type: 'STRING' }, minutes: { type: 'INTEGER' } }, required: ['pass', 'codeSeen', 'feedback', 'minutes'] }, true);
}
// Shows a fresh code, then the user photographs their screen with the work + code. Resolves { v, img } on a pass.
function screenProof(title, retry, alt) {
  const code = newCode();
  return new Promise(resolve => {
    window._snap = async () => {
      let img; try { img = await takePhoto(1400); } catch (e) { return toast(e.message, 5, 'bad'); }
      const v = await scanCheck(img, null, title, () => verifyScreen(title, img, code), retry, null, alt);
      resolve(v ? { v, img } : null);
    };
    modal(`<div class="center"><div class="badge">${ic('screen')}</div><h3>Screen proof</h3><p class="dim">${esc(title)}</p></div>
      <div class="movecard"><span class="eyebrow">Type this code on your computer</span><b class="num code">${code}</b><span class="meta">It changes every time, so old screenshots don't work.</span></div>
      <ol class="steps"><li>Type <b>${code}</b> at the end of your work, in the search bar, or in a notes app.</li><li>Get your finished work and the code on screen together.</li><li>Take a clear photo of the screen with your phone.</li></ol>
      <button class="mag wide" onclick="_snap()">${ic('camera')}Take photo of screen</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`);
    Sfx.play('success');
  });
}
// ---------- task chat: talk a task through with the AI, send proof while doing it, get paid ----------
// Only text is stored on the task (photos would fill localStorage); each photo becomes the AI's one-line description.
let TC = null; // { id, p, busy, card, img, seen }
const tcTask = () => TC && S.tasks.find(x => x.id === TC.id);
function pushMsg(t, m) { (t.chat ||= []).push(m); if (t.chat.length > 30) t.chat = t.chat.slice(-30); }
function openTaskChat(id, opener) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  closeModal(true); TC = { id, p: pickPersona(), busy: false, card: null, seen: (t.chat || []).filter(m => !m.hidden).length }; tab = 'task'; render(); scrollTo(0, 0);
  if (opener) { pushMsg(t, { role: 'user', text: opener, hidden: true }); save(); return taskTurn(); }
}
const LIVE_DONE = "(I'm done. Asking for the finish check.)";
function startLive(id) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  t.live = { start: now(), proofs: [] }; delete t.chat; delete t.okN; save();
  return openTaskChat(id, '(Starting this task now.)');
}
function talkFail(id) { return openTaskChat(id, `(My proof was rejected: "${FX.lastFail || 'not enough proof'}". I want to show more.)`); }
function tapTask(id) { if (now() - (FX.swipedAt || 0) > 500) openTaskChat(id); }
function closeTaskChat() { TC = null; tab = 'tasks'; render(); }
function taskSend(text) {
  const t = tcTask(), s = String(text ?? $('#tin')?.value ?? '').trim(); if (!t || !s || TC.busy) return;
  if ($('#tin')) $('#tin').value = '';
  pushMsg(t, { role: 'user', text: s }); TC.card = null; save(); Sfx.play('send');
  return taskTurn();
}
function shotFile(f) {
  if (now() - f.lastModified > 10 * MIN) return Promise.reject(Error('Screenshot must be from the last 10 minutes.'));
  return shrink(f, 1024).catch(() => { throw Error('Could not read that screenshot'); });
}
function pickShot() {
  return new Promise((res, rej) => {
    const i = $('#shot'); i.value = '';
    i.onchange = () => { const f = i.files[0]; if (!f) return rej(Error('No screenshot picked')); shotFile(f).then(res, rej); };
    i.click();
  });
}
async function taskPhoto(kind) {
  const t = tcTask(); if (!t || TC.busy) return;
  let img; try { img = kind === 'shot' ? await pickShot() : await takePhoto(); } catch (e) { return toast(e.message, 5, 'bad'); }
  pushMsg(t, { role: 'user', text: kind === 'shot' ? '(Screenshot sent)' : '(Photo sent)', pending: true }); TC.card = null; TC.img = img; save(); Sfx.play('send');
  return taskTurn(img);
}
async function taskTurn(img) {
  const t = tcTask(); if (!t) return;
  const tc = TC, L = t.live; tc.busy = true; render();
  const sys = `You are the proof checker in the screen-time app "Cooped": the user earns screen time by proving real tasks. Personality: ${PERSONAS[tc.p][3] || 'a supportive but firm coach'}. Stay in character. Reply in 1-3 short sentences.
Task: "${t.title}" (category: ${CATS[t.cat]?.[1] || 'Other'}). Strictness ${S.strict}/5. Now: ${new Date().toLocaleString()}.
${L ? `LIVE task: started ${time(L.start)}, ${Math.round((now() - L.start) / MIN)} minutes ago (recorded by the app, trust these times). Accepted proofs so far: ${L.proofs.length}${L.proofs.length ? ' at ' + L.proofs.map(p => time(p)).join(', ') : ''}.` : ''}
Photos accepted in this chat: ${t.okN || 0}.
Be FAIR to real effort but don't get fooled. Ask for ONE specific, easy proof at a time (action "request", what to show in "ask"), and put a random check gesture in photo requests (like "${MOVES[Math.floor(Math.random() * MOVES.length)]}") so old photos can't be reused. For workouts a photo of a watch or phone showing today's workout summary is good proof. For digital work a photo of the screen is fine.
When a photo is attached: judge it. saw = one short line describing what it shows. proofOk = true only if it is a real, live photo that supports the task (and shows the gesture you asked for, if any).
${L ? 'LIVE flow: first ask for a start photo. After accepting a photo mid-task, use action "checkin" with checkInMin (5-60) for when the next check-in should be, based on how long this task should take. When they say they are done, ask for a finish photo, then award, paying by verified time and effort.' : ''}
NEVER award on words alone: "award" needs at least one accepted photo. Award minutes by real effort: tiny 5, small 10, medium 15-20, big (full workout, 1h homework, deep clean) 30-45, max 60. If the proof is believable but thin, award fewer minutes rather than refusing forever.
action: "talk" = keep chatting, "request" = ask for a specific proof, "checkin" = schedule the next live check-in, "award" = pay out now.`;
  const pend = img && [...t.chat].reverse().find(m => m.pending);
  try {
    const contents = t.chat.filter(m => !m.err).map(m => ({ role: m.role, parts: [{ text: m.text }] }));
    while (contents[0]?.role === 'model') contents.shift(); // trimming can leave an AI message first; Gemini wants the user first
    if (img) contents.at(-1).parts.push(imgPart(img));
    const r = await gem(contents, sys, { type: 'OBJECT', properties: { reply: { type: 'STRING' }, saw: { type: 'STRING' }, proofOk: { type: 'BOOLEAN' }, action: { type: 'STRING', enum: ['talk', 'request', 'checkin', 'award'] }, ask: { type: 'STRING' }, checkInMin: { type: 'INTEGER' }, minutes: { type: 'INTEGER' } }, required: ['reply', 'action'] }, !!img);
    if (pend) {
      pend.text = `(${pend.text.includes('Screenshot') ? 'Screenshot' : 'Photo'} at ${time(now())}: ${r.saw || 'photo'}${r.proofOk ? '' : '. Not accepted'})`; delete pend.pending;
      if (r.proofOk) { t.okN = (t.okN || 0) + 1; L?.proofs.push(now()); }
    }
    pushMsg(t, { role: 'model', text: r.reply || '…' }); tc.card = null;
    if (r.action === 'award') { if (t.okN) tc.card = { type: 'award', min: Math.max(1, Math.min(60, r.minutes || 10)) }; else pushMsg(t, { role: 'user', text: '(No minutes yet: send a photo the AI accepts first.)' }); }
    else if (r.action === 'request' && r.ask) tc.card = { type: 'request', ask: r.ask };
    else if (r.action === 'checkin' && L) L.due = now() + Math.max(5, Math.min(60, r.checkInMin || 20)) * MIN;
    Sfx.play(r.proofOk ? 'success' : 'receive');
  } catch (e) {
    if (pend) { pend.text = pend.text.slice(0, -1) + ' but could not be checked)'; delete pend.pending; }
    pushMsg(t, { role: 'model', text: '' + e.message, err: true });
  }
  tc.busy = false; tc.img = null; save(); if (TC === tc && tab === 'task') render();
}
function taskAward() {
  const t = tcTask(), c = TC?.card; if (!t || c?.type !== 'award') return;
  const fb = [...t.chat].reverse().find(m => m.role === 'model' && !m.err)?.text || 'Proven.';
  TC = null; tab = 'tasks'; render(); completeTask(t, c.min, fb, null);
}

// Shows the photo with a scanning beam while the AI checks it. Returns the verdict on a pass, or null after showing why it failed.
async function scanCheck(img, before, title, check, retry, strip, alt = '') {
  modal(`<div class="scan"><div class="shot${before ? ' two' : ''}">${before ? `<figure><img src="${before}" alt=""><figcaption>Before</figcaption></figure>` : ''}<figure class="cur"><img src="${img}" alt=""><i class="line"></i><i class="cnr"></i>${before ? '<figcaption>After</figcaption>' : strip ? `<figcaption>${strip.length} frames</figcaption>` : ''}</figure></div>
    ${strip ? `<div class="strip">${[0, .2, .4, .6, .8, .99].map(k => `<img src="${strip[Math.floor(k * (strip.length - 1))]}" alt="">`).join('')}</div>` : ''}
    <p class="eyebrow center"><span class="shimmer">${strip ? 'Watching your video' : 'Checking your proof'}</span></p><p class="center dim small">${esc(title)}</p></div>`, { lock: true });
  haptic('tap'); const beep = setInterval(() => Sfx.play('scan'), 420);
  let v = null, err = null;
  try { [v] = await Promise.all([check(), sleep(reduced() ? 300 : 1600)]); } catch (e) { err = e; }
  clearInterval(beep);
  if (v?.pass) return v;
  FX.lastFail = err ? err.message : v?.feedback || 'The AI could not confirm it.'; window._retry = retry; Veins.hurt(); Sfx.play('hurt'); haptic('error');
  modal(`<div class="scan fail"><div class="shot"><figure class="cur"><img src="${img}" alt=""><span class="stamp bad">${ic('x')}</span></figure></div></div>
    <div class="center"><h3>${err ? 'Couldn’t check that' : 'Not quite'}</h3><p class="dim">${esc(err ? err.message : v?.feedback || 'The AI could not confirm it.')}</p></div>
    <button class="mag wide" onclick="closeModal(true);_retry()">${ic(strip ? 'video' : 'camera')}${strip ? 'Record again' : 'Retake photo'}</button>${alt}<button class="ghost wide" onclick="closeModal()">Cancel</button>`);
  return null;
}
function rewardSheet(img, m, feedback, mile, actions) {
  Veins.reward(); Sfx.play(mile ? 'big' : 'reward'); haptic('reward');
  modal(`${img ? `<div class="scan pass"><div class="shot"><figure class="cur"><img src="${img}" alt=""><span class="stamp">${ic('check')}</span></figure></div></div>` : ''}
    <div class="center"><h2 class="rewnum num">+<span data-count="${m}">${m}</span> minutes</h2><p>${esc(feedback)}</p>
    ${mile ? `<div class="mile">${ic('flame')}<b class="num">${mile}-day streak</b><span>Keep the fire going.</span></div>` : `<p class="dim small">Streak: ${streak()} day${streak() === 1 ? '' : 's'}</p>`}</div>${actions}`);
  const c = $('#modal .rewnum [data-count]'); if (c) countUp(c, 0, m, 800);
}
function extend(m) {
  closeModal(); const a = active(); if (!a) return;
  m = Math.min(m, S.bank, weekLeft(), minsToLock()); if (m <= 0) return toast('Limit reached', 2.5, 'bad');
  S.bank -= m; a.min += m; save(); render(); Sfx.play('unlock'); runUnlock(remaining(a));
}
// In-app confirm sheet (replaces the browser's confirm box).
function ask(title, body, ok, cls = 'danger') {
  return new Promise(res => {
    window._ask = v => { closeModal(); res(v); };
    modal(`<h3>${title}</h3>${body ? `<p class="dim">${body}</p>` : ''}<button class="${cls} wide" onclick="_ask(true)">${ok}</button><button class="ghost wide" onclick="_ask(false)">Cancel</button>`);
  });
}
async function delTask(id) {
  if (!await ask('Delete this task?', esc(S.tasks.find(t => t.id === id)?.title || ''), 'Delete')) return;
  await collapseRow(id); S.tasks = S.tasks.filter(t => t.id !== id); save(); render();
}
// ================= focus / nuclear / schedules =================
const pick = {};
function pickSeg(k, v, el) {
  pick[k] = v; el.parentNode.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === el));
  const l = el.closest('.box')?.querySelector('.hold .lbl');
  if (l) l.textContent = k === 'n' ? `Hold to lock for ${v} hour${v > 1 ? 's' : ''}` : `Hold to start ${v} min focus`;
  if (k === 'n' && $('#nt')) $('#nt').value = '';
}
function focusModal() {
  if (lockInfo()?.kind === 'focus') return toast('Already focusing');
  pick.f = 45;
  modal(`<div class="center"><div class="badge">${ic('target')}</div><h3>Focus session</h3><p class="dim small">Your phone stays locked. Finish to earn 1 bonus minute per 5 minutes focused. Quitting earns nothing and the AI will remember.</p></div>
    <label>What are you working on?</label><select id="ftask"><option value="">Just deep work</option>${todayTasks().map(t => `<option>${esc(t.title)}</option>`).join('')}</select>
    <label>How long?</label><div class="chips seg">${[25, 45, 60, 90].map(m => `<button class="chip${m === 45 ? ' on' : ''}" onclick="pickSeg('f',${m},this)">${m} min</button>`).join('')}</div>
    ${holdBtn('Hold to start 45 min focus', () => startFocus(pick.f), 900)}
    <button class="ghost wide" onclick="closeModal()">Cancel</button>`);
}
function startFocus(m) {
  const task = $('#ftask')?.value || '';
  S.focus = { start: now(), until: now() + m * MIN, min: m, task }; save();
  Sfx.play('lock'); Veins.reward(); closeModal(); render(); moment('target', 'Focus mode on', `${m} minutes. Your phone is locked.`, 'lockb'); endActive();
}
function giveUpFocus() {
  const f = S.focus; if (!f) return;
  modal(`<div class="center"><div class="badge">${ic('target')}</div><h3>Quit focus?</h3><p class="dim">${Math.max(1, Math.ceil((f.until - now()) / MIN))} minutes left. Quitting earns nothing and the AI will remember.</p></div>
    <button class="mag wide" onclick="closeModal();toast('That’s the spirit.', 2.5, 'ok')">Keep going</button>
    ${holdBtn('Hold to quit', quitFocus, 1500, 'danger')}`);
}
function quitFocus() {
  const f = S.focus; if (!f) return closeModal();
  Veins.hurt(); Sfx.play('hurt'); haptic('error');
  S.focusLog.push({ t: f.start, min: Math.floor((now() - f.start) / MIN), done: false, task: f.task }); S.focus = null; save(); closeModal(); render();
}
function checkFocus() {
  const f = S.focus; if (!f || f.until > now()) return;
  const r = Math.max(1, Math.round(f.min / 5)); S.bank += r;
  S.focusLog.push({ t: f.start, min: f.min, done: true, task: f.task }); S.log.push({ title: `Focus: ${f.task || 'deep work'} (${f.min}m)`, cat: 'focus', reward: r, t: now() }); S.focus = null; save();
  Veins.reward(); Sfx.play('big'); haptic('reward');
  const ft = f.task && S.tasks.find(t => t.title === f.task && isOpen(t));
  modal(`<div class="center"><div class="badge rew">${ic('target')}</div><h2>Focus complete</h2><p>${f.min} min locked in${f.task ? ` on <b>${esc(f.task)}</b>` : ''}.</p><p class="rewnum num">+${r}m earned</p></div>
    ${ft ? `<button class="mag wide" onclick="closeModal(true);proveTask(${arg(ft.id)})">${ic('camera')}Prove “${esc(f.task)}” is done</button>` : ''}
    <button class="${ft ? 'ghost' : 'mag'} wide" onclick="closeModal()">Nice</button>`);
}
function nukeModal() {
  pick.n = 2;
  modal(`<div class="center"><div class="badge lockb">${ic('lock')}</div><h3>Nuclear lock</h3><p class="dim">No unlocks at all. The AI won't even talk to you. <b>Can't be undone.</b></p></div>
    <div class="chips seg">${[1, 2, 3, 4, 6, 8].map(h => `<button class="chip${h === 2 ? ' on' : ''}" onclick="pickSeg('n',${h},this)">${h}h</button>`).join('')}</div>
    <label>Or until a time</label><input id="nt" type="time" onchange="nukeTime(this.value)">
    ${holdBtn('Hold to lock for 2 hours', () => nuke(pick.n), 1300)}
    <button class="ghost wide" onclick="closeModal()">Cancel</button>`);
}
function nukeTime(v) {
  if (!v) return; const [h, m] = v.split(':'); let t = new Date().setHours(h, m, 0, 0); if (t < now()) t += DAY;
  pick.n = (t - now()) / HOUR; document.querySelectorAll('#modal .seg .chip').forEach(c => c.classList.remove('on'));
  const l = $('#modal .hold .lbl'); if (l) l.textContent = `Hold to lock until ${time(t)}`;
}
function heldTheLine(ms) {
  Veins.reward(); Sfx.play('big'); haptic('reward');
  modal(`<div class="center"><div class="badge rew">${ic('unlock')}</div><h2>You held the line</h2><p><b class="num">${fmtM(Math.round(ms / MIN))}</b> fully locked in.</p><p class="dim">That's time you will never regret.</p></div><button class="mag wide" onclick="closeModal()">Nice</button>`);
}
function nuke(h) {
  Sfx.play('lock'); Veins.reward(); closeModal(); if (!(S.nuclearUntil > now())) S.nukeFrom = now(); S.nuclearUntil = Math.max(S.nuclearUntil, now() + h * HOUR); S.nukeDone = false; save(); render(); moment('lock', 'Locked in', `No unlocks until ${time(S.nuclearUntil)}.`, 'lockb'); endActive();
}
function addSched() {
  const label = $('#sl').value.trim() || 'Lock', from = $('#sf').value, to = $('#st').value;
  if (!from || !to || !draftDays.length) return toast('Pick times and days');
  S.schedules.push({ id: uid(), label, from, to, days: [...draftDays], on: true }); save(); render(); toast('Lock schedule added');
}
function schedEdit(id, fn) { if (lockInfo()) { render(); return toast("Can't change locks while locked", 3, 'bad'); } const s = S.schedules.find(x => x.id === id); fn(s); S.schedules = S.schedules.filter(x => !x.del); save(); render(); }
async function delSched(id) { if (lockInfo()) return toast("Can't change locks while locked", 3, 'bad'); if (await ask('Delete this schedule?', '', 'Delete')) schedEdit(id, s => s.del = 1); }
function toggleDay(d) { draftDays = draftDays.includes(d) ? draftDays.filter(x => x !== d) : [...draftDays, d]; render(); }

function timeSheet() {
  const rows = [['Earned bank', S.bank + 'm', `From proven tasks · resets at ${time(nextBankReset())}`], ['Free today', freeLeft() + 'm', `Resets at midnight · ${S.settings.dailyFree}m a day`],
    S.contract ? ['Left this week', fmtM(weekLeft()), 'Your weekly contract'] : null, minsToLock() < 1440 ? ['Until next lock', fmtM(minsToLock()), 'Scheduled lock'] : null].filter(Boolean);
  modal(`<div class="center"><div class="badge">${ic('clock')}</div><h2 class="num">${maxGrant()} minutes</h2><p class="dim">available right now. The AI can grant up to this, never more.</p></div>
    <div class="group">${rows.map(([a, b, c]) => `<div class="item"><span class="main">${a}<span class="meta">${c}</span></span><b class="num">${b}</b></div>`).join('')}</div>
    <p class="foot">Available = earned + free today, capped by your contract and your next lock.</p>
    <button class="mag wide" onclick="closeModal();go('tasks')">${ic('camera')}Earn more: prove a task</button>`);
}
function openNewTask() { if (FX.taskOpen) return; FX.taskOpen = true; $('.newtask')?.classList.add('open'); }
function chipPick(el) {
  el.parentNode.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === el));
  if (el.parentNode.id === 'tcats') { const want = el.dataset.v === 'gym' ? 'live' : 'photo'; document.querySelectorAll('#tproof .chip').forEach(c => c.classList.toggle('on', c.dataset.v === want)); }
}
function bestStreak() {
  const days = [...new Set(S.log.filter(l => l.cat !== 'focus').map(l => dayKey(l.t)))].sort(); let best = 0, run = 0, prev = null;
  for (const d of days) { const t = new Date(d + 'T12:00').getTime(); run = prev != null && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = t; }
  return best;
}
function streakSheet() {
  const st = streak(), next = MILESTONES.find(m => m > st) || st + 1, prevM = [...MILESTONES].reverse().find(m => m <= st) || 0;
  const counts = {}; S.log.filter(l => l.cat !== 'focus').forEach(l => { const k = dayKey(l.t); counts[k] = (counts[k] || 0) + 1; });
  const offset = (new Date().getDay() + 6) % 7, cells = [];
  for (let c = 0; c < 35; c++) { const ago = offset + 28 - c; if (ago < 0) { cells.push('<i class="fut"></i>'); continue; } const d = dayKey(dayStartAgo(ago)); cells.push(`<i class="${counts[d] ? 'on' + Math.min(3, counts[d]) : ''}${ago === 0 ? ' today' : ''}" style="--k:${c}"></i>`); }
  modal(`<div class="center"><div class="bigflame ${st ? '' : 'off'}">${ic('flame')}</div><h2 class="num">${st}-day streak</h2><p class="dim">Days in a row with at least one proven task. Best: <b class="num">${bestStreak()}</b></p></div>
    <div class="heat"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>${cells.join('')}</div>
    <div class="hrow small"><span class="dim">Next milestone</span><span class="num"><b>${next} days</b> <span class="dim">· ${next - st} to go</span></span></div>
    <div class="bar"><i style="width:${Math.min(100, (st - prevM) / Math.max(1, next - prevM) * 100)}%"></i></div>
    <button class="mag wide" onclick="closeModal();go('tasks')">${ic('camera')}Prove a task today</button>`);
  Sfx.play('success'); haptic('select');
}
// ================= regret, goals, contract, plan, report =================
function regretCheck() {
  if (!$('#modal').hidden || tab === 'gate') return;
  const pend = S.sessions.filter(s => s.regret == null && s.min > 0 && sessEnd(s) < now());
  if (!pend.length) return;
  pend.slice(0, -1).forEach(s => s.regret = 'skipped');
  const s = pend.at(-1), i = S.sessions.indexOf(s);
  modal(`<div class="center"><div class="badge">${ic('clock')}</div><h3>Quick check</h3><p>Was your ${s.min}m on <b>${esc(s.app)}</b> (${time(s.start)}) worth it?</p></div>
    <div class="row"><button class="ghost" style="flex:1" onclick="setRegret(${i},'worth')">Worth it</button><button class="danger" style="flex:1" onclick="setRegret(${i},'regret')">Regret it</button></div>`);
}
function setRegret(i, v) { S.sessions[i].regret = v; if (v === 'regret') { Veins.hurt(); Sfx.play('hurt'); haptic('warn'); } else { Veins.surge(); Sfx.play('success'); haptic('success'); } save(); closeModal(); render(); if (v === 'regret') toast('Noted. The AI will remember that.'); }
function editGoals() {
  modal(`<h3>Goals</h3><p class="dim small">One per line. The AI uses these against your excuses.</p><textarea id="gl" placeholder="Make varsity&#10;Get an A in chem">${esc(S.goals.join('\n'))}</textarea>
    <button class="mag" onclick="S.goals=$('#gl').value.split('\\n').map(x=>x.trim()).filter(Boolean);save();closeModal();render()">Save</button><button class="ghost" onclick="closeModal()">Cancel</button>`);
}
function contractModal() {
  const c = S.contract;
  modal(`<h3>Weekly contract</h3><p class="dim small">Go over and next week's limit shrinks by the overage and the AI gets stricter. Keep it and the AI eases up.</p>
    <label>Max screen time per week (hours)</label><input id="ch" type="number" min="1" step="0.5" value="${c ? c.base / 60 : 7}">
    <label>Your promise</label><textarea id="cp" placeholder="This week I will...">${esc(c?.promise || '')}</textarea>
    ${c ? '<p class="dim small">A new limit starts next week. The promise updates now.</p>' : ''}
    <button class="mag" onclick="signContract()">Sign</button><button class="ghost" onclick="closeModal()">Cancel</button>`);
}
function signContract() {
  const base = Math.round(+$('#ch').value * 60), promise = $('#cp').value.trim();
  if (!(base > 0)) return toast('Enter hours');
  if (S.contract) { S.contract.promise = promise; if (base !== S.contract.base) S.contract.nextBase = base; }
  else S.contract = { base, limit: base, promise, signedAt: now(), note: '' };
  save(); closeModal(); render(); toast('Contract signed');
}
async function planDay() {
  if (FX.planning) return; FX.planning = true; render();
  try {
    const r = await gem([{ text: 'Plan the rest of my day.' }], `You are ${PERSONAS[pickPersona()][3] || 'a coach'}, the user's productivity coach. Build a realistic plan for the REST of today (starting from now) using their open tasks, calendar and goals. Hard tasks first, short breaks, earned screen time only after work, respect scheduled locks/bedtime. 4-8 blocks with times like "4:30 PM". summary: one short motivating sentence in character.\n\nUSER DATA:\n${ctx()}`,
      { type: 'OBJECT', properties: { summary: { type: 'STRING' }, blocks: { type: 'ARRAY', items: { type: 'OBJECT', properties: { time: { type: 'STRING' }, text: { type: 'STRING' } }, required: ['time', 'text'] } } }, required: ['summary', 'blocks'] });
    S.plan = { day: dayKey(), ...r }; save(); FX.planFresh = true; Sfx.play('success'); haptic('success');
  } catch (e) { toast(e.message, 5, 'bad'); }
  FX.planning = false; render();
}
async function weeklyReport(from = weekStart(), to = now()) {
  const ss = S.sessions.filter(s => s.start >= from && s.start < to), att = S.attempts.filter(a => a.t >= from && a.t < to);
  const done = S.log.filter(l => l.t >= from && l.t < to), fq = S.focusLog.filter(f => f.t >= from && f.t < to);
  const sum = `Unlocked sessions: ${ss.map(s => `${s.app} ${s.min}m ${new Date(s.start).toLocaleString([], { weekday: 'short', hour: 'numeric' })}${s.regret ? ' (' + s.regret + ')' : ''}`).join('; ') || 'none'}
Total: ${fmtM(ss.reduce((a, s) => a + s.min, 0))}${S.contract ? ` (contract limit ${fmtM(S.contract.limit)})` : ''}
Unlock attempts: ${att.length}, resisted: ${att.filter(a => a.resisted).length}
Proven tasks: ${done.map(l => l.title).join('; ') || 'none'}
Focus: ${fq.filter(f => f.done).reduce((a, f) => a + f.min, 0)}m finished, ${fq.filter(f => !f.done).length} quit
Excuses used: ${S.excuses.filter(e => e.t >= from && e.t < to).map(e => e.text).slice(-10).join(' | ') || 'none'}
Goals: ${S.goals.join('; ') || 'none'}`;
  FX.reporting = true; if (tab === 'stats') render();
  try {
    const r = await gem([{ text: sum }], `You are ${PERSONAS[pickPersona()][3] || 'a coach'}, acting as the user's productivity coach. Write a weekly report under 150 words: what went well, weak spots and patterns (times of day, apps, excuses), and one concrete plan for next week. Plain text, no markdown.`,
      { type: 'OBJECT', properties: { report: { type: 'STRING' } }, required: ['report'] });
    S.reports.unshift({ week: from, at: now(), text: r.report }); S.reports = S.reports.slice(0, 8); save(); Sfx.play('success');
  } catch (e) { toast('Report: ' + e.message, 5, 'bad'); }
  FX.reporting = false; render();
}

// ================= calendar =================
function calConnect() {
  if (!S.settings.gClientId) return toast('Add your Google Client ID in Settings first', 4);
  if (!window.google?.accounts?.oauth2) return toast('Google sign-in still loading, try again', 4);
  google.accounts.oauth2.initTokenClient({
    client_id: S.settings.gClientId, scope: 'https://www.googleapis.com/auth/calendar.readonly',
    callback: r => { if (r.error) return toast(r.error, 4); gTok = { t: r.access_token, exp: now() + (r.expires_in - 60) * 1000 }; calFetch(); },
  }).requestAccessToken();
}
async function calFetch() {
  if (!gTok || gTok.exp < now()) return calConnect();
  const a = new Date(startOfDay()).toISOString(), b = new Date(startOfDay() + 7 * DAY).toISOString();
  try {
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=60&timeMin=${a}&timeMax=${b}`, { headers: { Authorization: 'Bearer ' + gTok.t } });
    const j = await r.json(); if (!r.ok) throw Error(j.error?.message || r.status);
    S.cal = { at: now(), events: (j.items || []).map(e => ({ title: e.summary || '(no title)', start: e.start.dateTime || e.start.date + 'T00:00', allDay: !e.start.dateTime })) };
    save(); render(); toast('Calendar synced');
  } catch (e) { toast('Calendar: ' + e.message, 5); }
}

// ================= onboarding =================
function onboard(step = 0) {
  const dir = step > ob ? 'fwd' : step < ob ? 'back' : ''; ob = step;
  const dots = `<div class="dots">${[0, 1, 2, 3, 4, 5].map(i => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>`;
  const nav = (next = 'Next') => `<button class="mag wide" onclick="obNext()">${next}</button>${step ? `<button class="ghost wide" onclick="onboard(${step - 1})">Back</button>` : ''}`;
  const steps = [
    () => `<div class="center"><div class="badge">${ic('lock')}</div><h2>Welcome to Cooped</h2><p class="dim">An AI gatekeeper between you and your phone. Earn screen time by proving real work.</p></div>
      <label>What should the AI call you?</label><input id="on" value="${esc(S.profile.name)}" placeholder="Your name">${nav("Let's go")}`,
    () => `<div class="badge">${ic('target')}</div><h2>Your goals</h2><p class="dim">One per line. The AI throws these back at you when you make excuses.</p>
      <textarea id="og" placeholder="Make varsity&#10;Get an A in chem&#10;Gym 5x a week">${esc(S.goals.join('\n'))}</textarea>${nav()}`,
    () => `<div class="badge">${ic('key')}</div><h2>Free AI key</h2><ol class="small"><li>Open <a href="https://aistudio.google.com/apikey" target="_blank">aistudio.google.com/apikey</a></li><li>Sign in with Google → <b>Create API key</b></li><li>Copy it and paste it here</li></ol>
      <input id="ok" type="password" value="${esc(S.settings.apiKey)}" placeholder="Paste key"><button class="ghost sm" onclick="S.settings.apiKey=$('#ok').value.trim();save();testKey()">Test key</button>${nav()}`,
    () => `<div class="badge">${ic('user')}</div><h2>Pick your gatekeeper</h2>${Object.entries(PERSONAS).map(([k, p]) => `<button class="pcard ${S.settings.persona === k ? 'on' : ''}" onclick="S.settings.persona='${k}';save();onboard(3)"><span class="avatar">${p[0]}</span><span><b>${p[1]}</b><span class="meta">${p[2]}</span></span></button>`).join('')}${nav()}`,
    () => `<div class="badge">${ic('mail')}</div><h2>A message to future you</h2><p class="dim">When you try to open TikTok at 1am, this is what you'll see. Make it hit.</p>
      <textarea id="of" placeholder="You said you'd make varsity. Scrolling won't get you there.">${esc(S.future[0] || '')}</textarea>${nav()}`,
    () => `<div class="badge">${ic('moon')}</div><h2>Bedtime lock</h2><p class="dim">Everything locks at night. No AI deals.</p>
      <label class="chk"><input type="checkbox" id="obb" ${S.schedules.length ? '' : 'checked'}>Lock my phone every night</label>
      <div class="row"><input id="obf" type="time" value="22:30"><span class="dim">to</span><input id="obt" type="time" value="07:00"></div>${nav('Finish')}`,
  ];
  modal(dots + `<div class="onb">${steps[step]()}</div>`, { lock: true, dir });
}
function obNext() {
  const v = id => ($(id)?.value || '').trim();
  if (ob === 0) S.profile.name = v('#on');
  if (ob === 1) S.goals = $('#og').value.split('\n').map(x => x.trim()).filter(Boolean);
  if (ob === 2 && v('#ok')) S.settings.apiKey = v('#ok');
  if (ob === 4 && v('#of')) S.future = [v('#of'), ...S.future.filter(f => f !== v('#of'))];
  if (ob === 5 && $('#obb').checked) S.schedules.push({ id: uid(), label: 'Bedtime', from: v('#obf'), to: v('#obt'), days: [0, 1, 2, 3, 4, 5, 6], on: true });
  save();
  if (ob < 5) return onboard(ob + 1);
  S.profile.onboarded = true; save(); closeModal(); tab = 'settings'; render(); Veins.reward(); Sfx.play('big'); haptic('reward');
  modal(`<div class="center"><div class="badge">${ic('spark')}</div><h2>You're set</h2><p>Last step: connect the blocker to your apps with the Shortcuts app. Open the <b>Setup guide</b>.</p></div><button class="mag wide" onclick="closeModal();const d=document.querySelector('details');d.open=true;d.scrollIntoView()">Show me</button>`);
}

// ================= backup =================
function exportData() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' }));
  a.download = `cooped-backup-${dayKey()}.json`; a.click();
}
function importData(f) {
  if (!f) return; const r = new FileReader();
  r.onload = () => { try { S = fill(JSON.parse(r.result)); save(); render(); toast('Imported'); } catch { toast('Bad backup file'); } };
  r.readAsText(f);
}
async function resetAll() { if (!await ask('Erase all data?', 'Tasks, stats, streak and settings on this phone. This can’t be undone.', 'Erase everything')) return; localStorage.removeItem(KEY); S = load(); render(); onboard(0); }

// ================= UI =================
let modalT, modalLock = false, toastT, toastT2;
function modal(h, opt = {}) {
  clearTimeout(modalT); hideToast(true);
  const m = $('#modal'), open = !m.hidden && !m.classList.contains('closing');
  m.classList.remove('closing'); modalLock = !!opt.lock;
  m.innerHTML = `<div class="box">${opt.lock ? '' : '<div class="grab"></div>'}${h}</div>`; m.hidden = false;
  if (open) m.querySelector('.box').classList.add('swap', ...(opt.dir ? [opt.dir] : []));
  else { m.classList.remove('opening'); void m.offsetWidth; m.classList.add('opening'); Sfx.play('open'); }
}
function closeModal(instant) {
  const m = $('#modal'); if (m.hidden || m.classList.contains('closing')) return;
  clearTimeout(modalT); modalLock = false;
  if (instant === true || reduced()) { m.hidden = true; return; }
  m.classList.add('closing'); Sfx.play('close');
  modalT = setTimeout(() => { m.hidden = true; m.classList.remove('closing'); }, 240);
}
(() => { // drag the sheet down (or tap outside) to dismiss
  const m = $('#modal'); let y0 = null, dy = 0, t0 = 0, box = null;
  m.addEventListener('pointerdown', e => {
    if (modalLock || m.classList.contains('closing')) return;
    if (e.target === m) return closeModal();
    if (!e.target.closest('.grab')) return;
    box = m.querySelector('.box'); y0 = e.clientY; t0 = performance.now(); dy = 0; box.style.transition = 'none';
  });
  addEventListener('pointermove', e => {
    if (y0 == null) return; dy = e.clientY - y0;
    box.style.transform = `translateY(${dy > 0 ? dy : dy / 5}px)`; m.style.setProperty('--bd', Math.max(.2, 1 - Math.max(0, dy) / 500));
  }, { passive: true });
  const end = () => {
    if (y0 == null) return; const v = dy / Math.max(1, performance.now() - t0); y0 = null; m.style.removeProperty('--bd');
    if (dy > 110 || (v > .55 && dy > 30)) {
      box.style.transition = 'transform .24s cubic-bezier(.4,0,1,1)'; box.style.transform = 'translateY(110%)'; Sfx.play('close');
      const b = box; setTimeout(() => { closeModal(true); b.style.transform = ''; b.style.transition = ''; }, 230);
    } else { box.style.transition = 'transform .5s cubic-bezier(.3,1.5,.5,1)'; box.style.transform = ''; }
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
})();
function toast(t, s = 2.5, kind = '') {
  const el = $('#toast'); el.innerHTML = (kind ? ic(kind === 'bad' ? 'x' : 'check', kind) : '') + `<span>${esc(t)}</span>`;
  clearTimeout(toastT); clearTimeout(toastT2); el.classList.remove('out', 'in'); el.hidden = false; void el.offsetWidth; el.classList.add('in');
  toastT = setTimeout(hideToast, s * 1000);
}
function hideToast(instant) {
  const el = $('#toast'); if (el.hidden) return; clearTimeout(toastT); clearTimeout(toastT2);
  if (instant === true) { el.hidden = true; return; }
  el.classList.add('out'); toastT2 = setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 220);
}
(() => {
  let row = null, x0 = 0, y0 = 0, dx = 0, on = false, act = null;
  const reset = (r, a) => { if (!r) return; r.classList.remove('swiping'); r.style.transition = 'transform .45s var(--spring)'; r.style.transform = ''; r._armed = false; setTimeout(() => { r.style.transition = ''; a?.remove(); }, 450); };
  addEventListener('pointerdown', e => {
    const r = e.target.closest('.item[data-id]'); if (!r || e.target.closest('button') || !$('#modal').hidden) return;
    row = r; x0 = e.clientX; y0 = e.clientY; dx = 0; on = false;
  }, { passive: true });
  addEventListener('pointermove', e => {
    if (!row) return; const mx = e.clientX - x0, my = e.clientY - y0;
    if (!on) {
      if (Math.abs(my) > 10) { row = null; return; } if (Math.abs(mx) < 12) return;
      on = true; row.classList.add('swiping'); act = document.createElement('div'); act.className = 'swipe-act';
      act.style.top = row.offsetTop + 'px'; act.style.height = row.offsetHeight + 'px'; row.parentNode.insertBefore(act, row);
    }
    dx = mx; const a = Math.abs(dx), d = a > 90 ? Math.sign(dx) * (90 + (a - 90) * .35) : dx, right = dx > 0, armed = a > 90;
    row.style.transform = `translateX(${d}px)`;
    act.className = 'swipe-act ' + (right ? 'prove' : 'del') + (armed ? ' armed' : '');
    act.innerHTML = right ? `<span>${ic('camera')}Prove</span>` : `<span>Delete${ic('trash')}</span>`;
    if (armed !== !!row._armed) { row._armed = armed; if (armed) { haptic('select'); Sfx.play('select'); } }
  }, { passive: true });
  addEventListener('pointerup', () => {
    if (!row) return; const r = row, a = act, d = dx, was = on; row = null; act = null; if (!was) return;
    reset(r, a); FX.swipedAt = now(); if (d > 90) proveTask(r.dataset.id); else if (d < -90) delTask(r.dataset.id);
  });
  addEventListener('pointercancel', () => { if (row && on) reset(row, act); row = null; act = null; });
})();
function applyMotionPref() { document.documentElement.classList.toggle('calm', !!S.settings.calm); Veins.still(!!S.settings.calm); }
function moment(icon, title, sub = '', kind = 'rew') {
  document.querySelectorAll('.moment').forEach(m => m.remove());
  const el = document.createElement('div'); el.className = 'moment';
  el.innerHTML = `<div class="mcard"><div class="badge ${kind}">${ic(icon)}</div><h2>${title}</h2>${sub ? `<p class="dim">${sub}</p>` : ''}</div>`;
  document.body.append(el); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  const bye = () => { el.classList.add('out'); setTimeout(() => el.remove(), 420); };
  el.onclick = bye; setTimeout(bye, reduced() ? 1200 : 1900);
}
const words = (t, base = 0) => esc(t).split(/(\s+)/).map((w, j) => w.trim() ? `<span class="w" style="--j:${base + (j >> 1)}">${w}</span>` : w).join('');
const skel = n => Array.from({ length: n }, (_, i) => `<div class="item"><span class="sk" style="width:${[17, 21, 15, 19][i % 4]}%"></span><span class="sk" style="width:${[60, 46, 68, 52][i % 4]}%"></span></div>`).join('');
const swRow = (t, d, on, js) => `<label class="swrow"><span class="main">${t}<span class="meta">${d}</span></span><input type="checkbox" class="sw" ${on ? 'checked' : ''} onchange="${js}"></label>`;
const TABS = ['home', 'tasks', 'fitness', 'stats', 'settings'];
function go(t) { const a = TABS.indexOf(tab), b = TABS.indexOf(t); FX.tabDir = b > a ? 1 : b < a ? -1 : 0; if (t === 'stats' && tab !== 'stats') FX.countIn = true; tab = t; render(); scrollTo(0, 0); }
const set = (k, v) => { S.settings[k] = v; save(); };

// ================= icons =================
const ICONS = {
  home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11.5h13V9"/>',
  tasks: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="m8.5 12.2 2.4 2.4 4.6-5.2"/>',
  stats: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
  fitness: '<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/><path d="M7 12.5h2.5l1.5-2.5 2 4 1.5-1.5H17"/>',
  scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 8v8M11 8v8M13.5 8v8M16 8v8"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M11 18.5h2"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".6"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="3"/><path class="shk" d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  unlock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="3"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.8"/>',
  camera: '<path d="M4 8.5h3l1.8-2.5h6.4L17 8.5h3V19H4z"/><circle cx="12" cy="13.2" r="3.3"/>',
  flame: '<path d="M12 21.5c3.9 0 6.5-2.7 6.5-6.4 0-3.6-2.6-5.7-4-8.6-1.1 2.2-2.2 3-3.5 3 0-2.8-1.4-4.8-1.4-4.8C7 7.5 5.5 10.8 5.5 15.1c0 3.7 2.6 6.4 6.5 6.4z"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3.5l1.7 5 5 1.7-5 1.7-1.7 5-1.7-5-5-1.7 5-1.7z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  moon: '<path d="M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z"/>',
  chev: '<path d="m9.5 6 6 6-6 6"/>',
  check: '<path d="m5.5 12.5 4.2 4.2 8.8-9.4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  send: '<path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="3"/><path d="m4.5 7 7.5 6 7.5-6"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.8 20c1.2-3.6 4-5.5 7.2-5.5s6 1.9 7.2 5.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l2.5 2.5M14 9l2 2"/>',
  x: '<path d="M7 7l10 10M17 7 7 17"/>',
  screen: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8 20h8M12 16.5V20"/>',
  video: '<rect x="3" y="6.5" width="13" height="11" rx="3"/><path d="m16 10.5 5-3v9l-5-3"/>',
};
const ic = (n, c = '') => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
function ring(p, extra = '') {
  const r = 52, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, p / 100));
  return `<svg class="ring" viewBox="0 0 124 124"><circle cx="62" cy="62" r="${r}" class="trk"/>${v > 0 || extra ? `<circle cx="62" cy="62" r="${r}" class="val" data-c="${c}" ${extra} stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - v)}"/>` : ''}</svg>`;
}

const liveMeta = t => { const L = t.live; if (!L) return 'Live'; const left = Math.ceil((L.due - now()) / MIN); return `Live · ${fmtM(Math.round((now() - L.start) / MIN))}${L.due ? ` · check-in ${left <= 0 ? 'due' : 'in ' + fmtM(left)}` : ''}`; };
function taskRow(t, compact) {
  const due = t.due && t.repeat === 'none' ? (t.due < dayKey() ? '<span class="warnt">Overdue</span>' : t.due === dayKey() ? 'Due today' : 'Due ' + new Date(t.due + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })) : '';
  const meta = [CATS[t.cat]?.[1] || 'Other', t.repeat !== 'none' ? REPEAT[t.repeat] : '', due, t.ba ? (t.before ? 'Before photo taken' : 'Before & after') : '', t.proof === 'video' ? 'Video proof' : t.proof === 'screen' ? 'Screen proof' : t.proof === 'live' ? liveMeta(t) : ''].filter(Boolean).join(' · ');
  const L = t.live, ldue = L?.due && now() >= L.due;
  const btn = t.proof === 'live' ? (L ? (ldue ? `<button class="mag sm due" onclick="openTaskChat('${t.id}','(Check-in time.)')">${ic('camera')}Check in</button>` : `<button class="mag sm" onclick="openTaskChat('${t.id}',${arg(LIVE_DONE)})">${ic('check')}Finish</button>`) : `<button class="mag sm" onclick="startLive('${t.id}')">${ic('target')}Start</button>`)
    : t.ba && !t.before ? `<button class="mag sm" onclick="takeBefore('${t.id}')">${ic('camera')}Before</button>` : `<button class="mag sm" onclick="proveTask('${t.id}')">${ic(t.proof === 'video' ? 'video' : t.proof === 'screen' ? 'screen' : 'camera')}${t.proof === 'video' ? 'Record' : 'Prove'}</button>`;
  return `<div class="item${t.id === FX.newTask ? ' added' : ''}" data-id="${t.id}"><span class="dot c-${t.cat}"></span><span class="main tap" role="button" aria-label="Talk to the AI about ${esc(t.title)}" onclick="tapTask('${t.id}')">${esc(t.title)}<span class="meta">${meta}</span></span>
    <span class="acts">${btn}${compact ? '' : `<button class="icon" aria-label="Delete" onclick="delTask('${t.id}')">${ic('trash')}</button>`}</span></div>`;
}

function homeV() {
  const a = active(), lk = lockInfo(), lc = lifeCost(), open = todayTasks(), c = S.contract, avail = maxGrant(), st = streak();
  const h = new Date().getHours(), greet = h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const ev = (S.cal?.events || []).filter(e => dayKey(new Date(e.start)) === dayKey());
  const pct = c ? weekLeft() / c.limit * 100 : Math.min(100, avail / 60 * 100), plan = S.plan?.day === dayKey() ? S.plan : null;
  const wkAtt = S.attempts.filter(x => x.t >= weekStart()), cpct = c ? Math.min(100, weekUsed() / c.limit * 100) : 0;
  const hero = lk
    ? `<section class="hero lockcard">${lk.kind === 'focus' ? `<p class="eyebrow">${esc(lk.label)}</p><div class="fring">${ring((lk.until - now()) / (lk.until - S.focus.start) * 100, `data-rs="${S.focus.start}" data-ru="${lk.until}"`)}<div class="timer num" data-until="${lk.until}">${clock(lk.until - now())}</div></div>` : `<div class="lockic">${ic(lk.icon)}</div><p class="eyebrow">${esc(lk.label)}</p><div class="timer num" data-until="${lk.until}">${clock(lk.until - now())}</div>`}
        ${lk.kind === 'focus' ? `<p class="dim">${esc(S.focus.task || 'Deep work')} · +${Math.max(1, Math.round(S.focus.min / 5))}m when done</p><button class="ghost sm" onclick="giveUpFocus()">Give up</button>` : `<p class="dim">Until ${time(lk.until)} · no unlocks, no deals.</p>`}</section>`
    : `<section class="hero"><div class="ringwrap" role="button" aria-label="Where your minutes come from" onclick="timeSheet()">${ring(pct)}<div class="ringlbl"><b class="num" data-v="${avail}">${avail}</b><span>min available</span></div></div>
        <div class="kvs"><div><span>Earned<em class="till">till ${time(nextBankReset())}</em></span><b class="num">${S.bank}m</b></div><div><span>Free today</span><b class="num">${freeLeft()}m</b></div>
        ${c ? `<div><span>Left this week</span><b class="num">${fmtM(weekLeft())}</b></div>` : `<div><span>Urges resisted</span><b class="num">${wkAtt.filter(x => x.resisted).length}/${wkAtt.length}</b></div>`}
        <div><span>Strictness</span><span class="meter">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= S.strict ? 'on' : ''}"></i>`).join('')}</span></div></div></section>`;
  return `
  <header class="top"><div><p class="eyebrow">${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p><h1>${greet}${S.profile.name ? `, <span class="nm">${esc(S.profile.name)}</span>` : ''}</h1></div>
    <button class="streak ${st ? '' : 'off'}" aria-label="Day streak" onclick="streakSheet()">${ic('flame')}<b class="num">${st}</b></button></header>
  ${!S.settings.apiKey ? `<button class="banner" onclick="onboard(0)"><span><b>Finish setup</b><span class="meta">Add your AI key and pick a gatekeeper</span></span>${ic('chev')}</button>` : ''}
  ${hero}
  ${a ? `<div class="live">${ic('unlock')}<span class="main"><b>${esc(a.app)}</b> unlocked</span><b class="num" data-until="${sessEnd(a)}">${clock(sessEnd(a) - now())}</b></div>` : ''}
    <div class="qa two"><button onclick="useModal()">${ic('phone')}<span>Use phone</span></button><button onclick="focusModal()">${ic('target')}<span>Focus</span></button></div>
  ${S.fit.setup ? fitCard() : ''}
  <div class="sec"><span>Today</span><button class="link" onclick="go('tasks')">${ic('plus')}Add</button></div>
  <div class="group">${open.length ? open.slice(0, 6).map(t => taskRow(t, true)).join('') : (S.tasks.length ? '<div class="empty">Everything’s done for today.</div>' : `<button class="empty cta" onclick="go('tasks');setTimeout(()=>$('#tt')?.focus(),300)">${ic('plus')}Add your first task<span class="meta">Prove it with a photo to earn screen time.</span></button>`)}
    ${ev.map(e => `<div class="item"><span class="when num">${e.allDay ? 'All day' : time(e.start)}</span><span class="main">${esc(e.title)}<span class="meta">Calendar</span></span><span class="acts"><button class="icon" aria-label="Make task" onclick="addTask(${arg(e.title)},'${dayKey(new Date(e.start))}')">${ic('plus')}</button></span></div>`).join('')}</div>
  ${S.settings.gClientId ? `<button class="link pad" onclick="calFetch()">${ic('cal')}${S.cal ? 'Refresh' : 'Connect'} calendar</button>` : ''}
  <div class="sec"><span>Plan</span><button class="link" onclick="planDay()" ${FX.planning ? 'disabled' : ''}>${ic('spark')}${FX.planning ? 'Planning…' : plan ? 'Redo' : 'Plan my day'}</button></div>
  <div class="group${FX.planFresh ? ' stag' : ''}">${FX.planning ? skel(4) : plan ? `<div class="item"><span class="main dim">${esc(plan.summary)}</span></div>${plan.blocks.map(b => `<div class="item"><span class="when num">${esc(b.time)}</span><span class="main">${esc(b.text)}</span></div>`).join('')}` : `<div class="empty">Let the AI plan the rest of your day from your tasks and calendar.</div>`}</div>
  <div class="sec"><span>Life cost</span></div>
  <button class="group costcard" onclick="go('stats')"><span class="main"><b class="big num">${Math.round(lc.y)}</b> <span class="dim">hours a year at this pace</span><span class="meta">${lc.eq[0][0]} books or ${lc.eq[1][0]} gym sessions</span></span>${ic('chev', 'dim')}</button>
  <div class="sec"><span>Goals</span><button class="link" onclick="editGoals()">Edit</button></div>
  <div class="group">${S.goals.length ? S.goals.map((g, i) => `<div class="item"><span class="idx num">${i + 1}</span><span class="main">${esc(g)}</span></div>`).join('') : `<button class="empty cta" onclick="editGoals()">${ic('plus')}Add your first goal<span class="meta">The AI uses them against your excuses.</span></button>`}</div>
  <div class="sec"><span>Weekly contract</span><button class="link" onclick="contractModal()">${c ? 'Edit' : 'Sign'}</button></div>
  <div class="group pad">${c ? `<div class="hrow"><span><b class="num">${fmtM(weekUsed())}</b> <span class="dim">of ${fmtM(c.limit)}</span></span><span class="meta">AI strictness ${S.strict}/5</span></div><div class="bar ${cpct >= 100 ? 'over' : ''}"><i style="width:${cpct}%"></i></div>${c.promise ? `<p class="quote">“${esc(c.promise)}”</p>` : ''}${c.note ? `<p class="meta">${esc(c.note)}</p>` : ''}`
    : '<p class="dim">Set a weekly limit. Break it and next week gets tighter.</p>'}</div>`;
}

function tasksV() {
  const open = todayTasks(), up = upcomingTasks(), done = S.log.filter(l => l.t >= startOfDay() && l.cat !== 'focus').reverse(), rec = S.tasks.filter(t => t.repeat !== 'none' && !isOpen(t));
  return `<header class="top"><h1>Tasks</h1></header>
  <div class="group pad newtask${FX.taskOpen ? ' open' : ''}">
    <div class="row"><input id="tt" placeholder="What needs doing?" autocomplete="off" onfocus="openNewTask()" onkeydown="if(event.key==='Enter')addTask()"><button class="mag add" aria-label="Add task" onclick="addTask()">${ic('plus')}</button></div>
    <div class="more"><div>
      <div class="chips" id="tcats">${Object.entries(CATS).map(([k, c], i) => `<button class="chip${i === 0 ? ' on' : ''}" data-v="${k}" onclick="chipPick(this)"><span class="dot c-${k}"></span>${c[1]}</button>`).join('')}</div>
      <div class="chips" id="tproof"><button class="chip on" data-v="photo" onclick="chipPick(this)">${ic('camera')}Photo</button><button class="chip" data-v="video" onclick="chipPick(this)">${ic('video')}Video</button><button class="chip" data-v="screen" onclick="chipPick(this)">${ic('screen')}Screen</button><button class="chip" data-v="live" onclick="chipPick(this)">${ic('target')}Live</button></div>
      <div class="chips" id="trep">${Object.entries(REPEAT).map(([k, r], i) => `<button class="chip${i === 0 ? ' on' : ''}" data-v="${k}" onclick="chipPick(this)">${r}</button>`).join('')}</div>
      <div class="row opts"><label class="due">${ic('cal')}<input id="td" type="date"></label>${swRow('Before & after', '', false, "Hap.fire('select')").replace('class="sw"', 'class="sw" id="tb"')}</div>
    </div></div></div>
  <div class="sec"><span>Today</span></div>
  <div class="group">${open.length ? open.map(t => taskRow(t)).join('') : '<div class="empty">Nothing left today.</div>'}</div>
  <p class="foot">Swipe a task right to prove it, left to delete. Proof is a live photo, video, or a photo of your screen for digital work. The AI pays minutes by effort.</p>
  ${up.length ? `<div class="sec"><span>Upcoming</span></div><div class="group">${up.map(t => taskRow(t)).join('')}</div>` : ''}
  ${rec.length ? `<div class="sec"><span>Repeating · done for now</span></div><div class="group">${rec.map(t => `<div class="item"><span class="dot c-${t.cat}"></span><span class="main done">${esc(t.title)}<span class="meta">${REPEAT[t.repeat]}</span></span><span class="acts"><button class="icon" aria-label="Delete" onclick="delTask('${t.id}')">${ic('trash')}</button></span></div>`).join('')}</div>` : ''}
  ${done.length ? `<div class="sec"><span>Proven today</span></div><div class="group">${done.map(l => `<div class="item"><span class="okc">${ic('check')}</span><span class="main">${esc(l.title)}</span><span class="num acc">+${l.reward}m</span></div>`).join('')}</div>` : ''}`;
}

function statsV() {
  const days = [6, 5, 4, 3, 2, 1, 0].map(n => { const a = dayStartAgo(n), b = n ? dayStartAgo(n - 1) : Infinity; return { n, lbl: DAYS[new Date(a).getDay()], min: usedSince(a, b) }; });
  const mx = Math.max(30, ...days.map(d => d.min)), ws = weekStart(), lc = lifeCost();
  const apps = {}; S.sessions.filter(s => s.start >= ws).forEach(s => apps[s.app] = (apps[s.app] || 0) + s.min);
  const appL = Object.entries(apps).sort((a, b) => b[1] - a[1]).slice(0, 5), amx = Math.max(1, ...appL.map(a => a[1]));
  const att = S.attempts.filter(a => a.t >= ws), rated = S.sessions.filter(s => s.start >= now() - 30 * DAY && (s.regret === 'worth' || s.regret === 'regret'));
  const cats = {}; S.log.filter(l => l.t >= ws && l.cat !== 'focus').forEach(l => cats[l.cat] = (cats[l.cat] || 0) + 1);
  const foc = S.focusLog.filter(f => f.t >= ws && f.done).reduce((a, f) => a + f.min, 0);
  const earned = S.log.filter(l => l.t >= ws).reduce((a, l) => a + l.reward, 0);
  const rp = att.length ? Math.round(att.filter(a => a.resisted).length / att.length * 100) : 0, gp = rated.length ? Math.round(rated.filter(s => s.regret === 'regret').length / rated.length * 100) : 0, hp = Math.round(health() * 100);
  const tile = (v, l, n, suf = '') => `<div class="stat"><b class="num" ${n != null ? `data-count="${n}" data-suf="${suf}"` : ''}>${v}</b><span>${l}</span></div>`;
  return `<header class="top"><h1>Stats</h1></header>
  <div class="sec"><span>Unlocked time · 7 days</span><span class="num dim">${fmtM(days.reduce((a, d) => a + d.min, 0))}</span></div>
  <div class="group pad"><div class="chart ${FX.countIn ? 'grow' : ''}">${days.map((d, i) => `<div class="col ${d.n ? '' : 'today'}"><small class="num">${d.min ? fmtM(d.min) : ''}</small><div class="b" style="--i:${i};height:${Math.max(2, d.min / mx * 100)}%"></div><span>${d.lbl[0]}</span></div>`).join('')}</div></div>
  <div class="sec"><span>This week</span></div>
  <div class="grid2">${tile(hp + '%', 'Glow · how you\'re doing', hp, '%')}${tile(streak() + 'd', 'Streak', streak(), 'd')}${tile(rp + '%', 'Urges resisted', rp, '%')}${tile(fmtM(foc), 'Focused')}${tile('+' + earned + 'm', 'Earned')}${tile(fmtM(weekUsed()), 'Unlocked')}${tile(gp + '%', 'Regretted (30 days)', gp, '%')}</div>
  <div class="sec"><span>Life cost</span></div>
  <div class="group"><div class="item"><span class="main"><b class="big num" data-count="${Math.round(lc.y)}">${Math.round(lc.y)}</b> <span class="dim">hours a year at this pace</span><span class="meta">Based on ${fmtM(lc.wk)} unlocked in the last 7 days. That time could be:</span></span></div>
    ${lc.eq.map(e => `<div class="item"><span class="main">${e[2][0].toUpperCase() + e[2].slice(1)}</span><b class="num">${e[0]}</b></div>`).join('')}</div>
  ${appL.length ? `<div class="sec"><span>Top apps</span></div><div class="group pad">${appL.map(([a, m]) => `<div class="hb"><span class="l">${esc(a)}</span><div class="bar"><i style="width:${m / amx * 100}%"></i></div><span class="n num">${fmtM(m)}</span></div>`).join('')}</div>` : ''}
  ${Object.keys(cats).length ? `<div class="sec"><span>Proven</span></div><div class="group">${Object.entries(cats).map(([k, n]) => `<div class="item"><span class="dot c-${k}"></span><span class="main">${k === 'challenge' ? 'Challenges' : CATS[k]?.[1] || k}</span><b class="num">${n}</b></div>`).join('')}</div>` : ''}
  ${S.settings.weeklyReport ? `<div class="sec"><span>AI weekly report</span><button class="link" onclick="weeklyReport()">${ic('spark')}This week so far</button></div>
    <div class="group pad">${FX.reporting ? '<span class="sk line"></span><span class="sk line"></span><span class="sk line"></span><span class="sk line short"></span>' : S.reports.length ? S.reports.slice(0, 3).map(r => `<p class="meta">Week of ${new Date(r.week).toLocaleDateString([], { month: 'short', day: 'numeric' })}</p><p class="report">${esc(r.text)}</p>`).join('') : '<p class="dim">A new report arrives every Monday.</p>'}</div>` : ''}`;
}

// Chat bubbles shared by the gatekeeper and the task chat. Messages starting with "(" are system notes.
function chatHTML(all, seen = 0, busy, extra = '') {
  return `<div id="chat">${all.filter(m => !m.hidden).map((m, i) => { const sys = m.text.startsWith('('), nw = i >= seen, t = sys ? m.text.slice(1, -1) : m.text; return `<div class="msg ${sys ? 'sys' : m.role}${nw ? ' new' : ''}">${nw && m.role === 'model' && !sys ? words(t) : esc(t)}</div>`; }).join('')}${extra}${busy ? '<div class="msg model"><span class="typing"><i></i><i></i><i></i></span></div>' : ''}</div>`;
}
function taskV() {
  const t = tcTask(); if (!t) { TC = null; return tasksV(); }
  const P = PERSONAS[TC.p], c = TC.card, L = t.live, dis = TC.busy ? 'disabled' : '', msgs = t.chat || [];
  const meta = L ? `Live · ${fmtM(Math.round((now() - L.start) / MIN))} in${L.due ? ` · check-in ${now() >= L.due ? 'due now' : 'at ' + time(L.due)}` : ''}` : esc(CATS[t.cat]?.[1] || 'Other');
  const intro = msgs.some(m => !m.hidden) ? '' : `<div class="msg sys">Tell me how it's going, or send a photo of your proof.</div>`;
  return `<div class="gatehead"><span class="avatar">${P[0]}</span><span class="main"><b>${esc(t.title)}</b><span class="meta">${meta}</span></span></div>
  ${chatHTML(msgs, TC.seen, TC.busy, intro + (TC.img ? `<div class="msg user shotmsg"><img src="${TC.img}" alt="Your photo"></div>` : ''))}
  ${c?.type === 'request' ? `<div class="offer"><p class="eyebrow acc">Show this</p><p>${esc(c.ask)}</p><button class="mag wide" onclick="taskPhoto('cam')">${ic('camera')}Take photo</button></div>` : ''}
  ${c?.type === 'award' ? `<div class="offer"><p class="eyebrow acc">Proven</p><h2 class="num">+<span data-count="${c.min}">${c.min}</span> minutes</h2><button class="mag wide" onclick="taskAward()">${ic('check')}Claim ${c.min} min</button></div>` : ''}
  ${L && !TC.busy && c?.type !== 'award' ? `<div class="chips"><button class="chip" onclick="taskSend(${arg("I'm done.")})">I'm done</button><button class="chip" onclick="taskSend(${arg('Check-in time.')})">Check in</button></div>` : ''}
  <div class="composer"><button class="send" aria-label="Take a photo" onclick="taskPhoto('cam')" ${dis}>${ic('camera')}</button><button class="send" aria-label="Send a screenshot" onclick="taskPhoto('shot')" ${dis}>${ic('screen')}</button>
    <input id="tin" placeholder="Explain or ask…" ${dis} onkeydown="if(event.key==='Enter')taskSend()"><button class="send" aria-label="Send" onclick="taskSend()" ${dis}>${ic('send')}</button></div>
  <button class="ghost wide" onclick="closeTaskChat()">Back to tasks</button>`;
}
function gateV() {
  if (!G) return homeV();
  if (G.phase === 'locked') {
    const lk = lockInfo();
    return `<section class="hero lockcard enter" style="margin-top:40px"><div class="lockic">${ic(lk ? lk.icon : 'unlock')}</div><p class="eyebrow">${lk ? esc(lk.label) : 'Lock is over'}</p>
      ${lk ? `<div class="timer num" data-until="${lk.until}">${clock(lk.until - now())}</div><p class="dim">No unlocks, no deals. Close ${esc(G.app)} and get back to it.</p>` : ''}
      <button class="ghost wide" onclick="${lk ? 'cancelGate()' : `startGate(${arg(G.app)})`}">${lk ? 'OK' : 'Ask the AI'}</button></section>`;
  }
  if (G.phase === 'wait') return `<div class="center wait"><p class="eyebrow">Opening ${esc(G.app)}</p><div class="breath"><span id="cd" class="num">${G.left}</span></div>
    <h2 id="bt">Breathe in…</h2><p class="dim">Do you actually need this right now?</p>
    ${G.fm ? `<blockquote class="reveal">“${words(G.fm, 6)}”<span class="meta">From past you</span></blockquote>` : ''}
    <button class="mag wide" onclick="cancelGate()">Never mind, back to work</button></div>`;
  const c = G.card, P = PERSONAS[G.p];
  return `<div class="gatehead"><span class="avatar">${P[0]}</span><span class="main"><b>${P[1]}</b><span class="meta">About ${esc(G.app)} · up to ${maxGrant()}m</span></span></div>
  ${chatHTML(G.msgs, G.seen, G.busy)}
  ${c?.type === 'grant' ? `<div class="offer"><p class="eyebrow acc">Granted</p><h2 class="num"><span data-count="${c.min}">${c.min}</span> minutes</h2><button class="mag wide" onclick="cancelGate()">No thanks, I'm good</button><button class="tint wide" onclick="acceptGrant()">${ic('unlock')}Unlock ${esc(G.app)}</button></div>` : ''}
  ${c?.type === 'challenge' ? `<div class="offer"><p class="eyebrow acc">Challenge · +${c.min}m</p><p>${esc(c.text)}</p><button class="mag wide" onclick="doChallenge()">${ic(c.proof === 'video' ? 'video' : 'camera')}${c.proof === 'video' ? 'Record proof' : 'Prove it'}</button></div>` : ''}
  ${!G.busy && c?.type !== 'grant' && spendable() > 0 ? spendCard() : ''}
  ${!G.busy && !c && G.msgs.length < 4 ? `<div class="chips">${QUICK.map(q => `<button class="chip" onclick="gateSend(${arg(q)})">${esc(q)}</button>`).join('')}</div>` : ''}
  <div class="composer${G.shake ? ' shake' : ''}"><input id="gin" placeholder="Make your case…" ${G.busy ? 'disabled' : ''} onkeydown="if(event.key==='Enter')gateSend()"><button class="send" aria-label="Send" onclick="gateSend()" ${G.busy ? 'disabled' : ''}>${ic('send')}</button></div>
  ${c?.type === 'grant' ? '' : `<button class="mag wide" onclick="cancelGate()">Back to work</button>`}`;
}

function settingsV() {
  const st = S.settings, site = location.origin + location.pathname, locked = !!lockInfo();
  return `<header class="top"><h1>Settings</h1></header>
  <div class="card"><h3>You</h3><label>Name</label><input value="${esc(S.profile.name)}" onchange="S.profile.name=this.value.trim();save()">
    <button class="ghost sm" onclick="onboard(0)">Replay intro</button></div>
  <div class="card"><h3>Feel</h3>
    ${swRow('Sounds', 'Soft sounds for taps, locks and rewards. Follows your silent switch.', st.sound !== false, "if(this.checked){set('sound',true);Sfx.play('toggleOn')}else{Sfx.play('toggleOff');set('sound',false)}Hap.fire('select')")}
    ${swRow('Haptics', 'Vibration on taps and rewards, where your phone allows it.', st.haptics !== false, "set('haptics',this.checked);Hap.fire('success');Sfx.play(this.checked?'toggleOn':'toggleOff')")}
    ${swRow('Calm motion', 'Turns off big animations and keeps the glow still.', !!st.calm, "set('calm',this.checked);applyMotionPref();Hap.fire('select');Sfx.play(this.checked?'toggleOn':'toggleOff')")}
    <button class="tint sm" onclick="Veins.reward();Sfx.play('reward');Hap.fire('reward')">${ic('spark')}Preview a reward</button></div>
  <div class="card"><h3>AI (free Gemini)</h3>
    <label>API key, free at <a href="https://aistudio.google.com/apikey" target="_blank">aistudio.google.com/apikey</a></label>
    <input type="password" value="${esc(st.apiKey)}" onchange="set('apiKey',this.value.trim())" placeholder="Paste key">
    <button class="tint sm" onclick="testKey()">Test key + pick best models</button>
    <label>Chat model (high free limit)</label><input value="${esc(st.model)}" onchange="set('model',this.value.trim())">
    <label>Photo check model (sharper)</label><input value="${esc(st.vision)}" onchange="set('vision',this.value.trim())">
    <p class="foot">If one hits its free limit, the other takes over automatically.</p>
    <label>Gatekeeper personality</label>${Object.entries(PERSONAS).map(([k, p]) => `<button class="pcard ${st.persona === k ? 'on' : ''}" onclick="set('persona','${k}');render()"><span class="avatar">${p[0]}</span><span><b>${p[1]}</b><span class="meta">${p[2]}</span></span></button>`).join('')}
  </div>
  <div class="card"><h3>Lock schedules</h3><p class="dim small">Fully locked during these times. Can't be changed while a lock is on.</p>
    ${S.schedules.map(s => `<div class="item"><span class="main"><b>${esc(s.label)}</b> ${s.from}–${s.to}<br><span class="dim small">${s.days.length === 7 ? 'Every day' : [...s.days].sort().map(d => DAYS[d]).join(' ')}</span></span>
      <span class="acts"><input type="checkbox" class="sw" aria-label="On" ${s.on ? 'checked' : ''} onchange="schedEdit('${s.id}',s=>s.on=!s.on);Sfx.play(this.checked?'toggleOn':'toggleOff')"><button class="icon" aria-label="Delete" onclick="delSched('${s.id}')">${ic('trash')}</button></span></div>`).join('') || '<p class="dim">None yet.</p>'}
    ${locked ? '' : `<div class="sec">Add schedule</div><input id="sl" placeholder="Name (e.g. Bedtime, School)">
    <div class="row"><input id="sf" type="time" value="22:30"><span class="dim">to</span><input id="st" type="time" value="07:00"></div>
    <div class="chips">${DAYS.map((d, i) => `<button class="chip ${draftDays.includes(i) ? 'on' : ''}" onclick="toggleDay(${i})">${d}</button>`).join('')}</div>
    <button class="tint sm" onclick="addSched()">Add schedule</button>`}</div>
  <div class="card"><h3>Rules</h3>
    <label>Free minutes per day (before you must earn time)</label><input type="number" min="0" value="${st.dailyFree}" ${locked ? 'disabled' : ''} onchange="set('dailyFree',Math.max(0,+this.value))">
    <label>Breathing wait before the AI chat (seconds)</label><input type="number" min="0" value="${st.delay}" onchange="set('delay',Math.max(0,+this.value))">
    ${swRow('Weekly AI report', 'A short coaching recap every Monday.', st.weeklyReport, "set('weeklyReport',this.checked);Sfx.play(this.checked?'toggleOn':'toggleOff')")}</div>
  <div class="card"><h3>Messages to future you</h3><p class="dim small">One per line. Shown when you try to unlock, and the AI uses them.</p>
    <textarea onchange="S.future=this.value.split('\\n').map(x=>x.trim()).filter(Boolean);save()" placeholder="You said you'd make varsity. Scrolling won't get you there.">${esc(S.future.join('\n'))}</textarea></div>
  <div class="card"><h3>Connections</h3>
    <label>Unlock shortcut name</label><input value="${esc(st.shortcut)}" onchange="set('shortcut',this.value.trim())">
    <button class="ghost sm" onclick="runUnlock(0)">Test: run Unlock (0 min)</button>
    <label>Google Calendar OAuth Client ID (optional)</label><input value="${esc(st.gClientId)}" onchange="set('gClientId',this.value.trim())" placeholder="xxxx.apps.googleusercontent.com"></div>
  <div class="card"><details><summary>Setup guide (iPhone blocker)</summary>
    <p><b>1. Open this site in Safari.</b> Share → Add to Home Screen. Turn <b>OFF “Open as Web App”</b> if you see it, so the icon and the blocker share data.</p>
    <p><b>2. Shortcut “${esc(st.shortcut)}”</b> (Shortcuts app → +):</p>
    <ol><li><b>Save File</b>: save [Shortcut Input] to folder <b>Shortcuts</b>, subpath <code>lockin.txt</code>. Ask Where to Save OFF, Overwrite ON. (Cooped sends the finished end time, so no date math is needed.)</li>
      <li>Tap ⓘ → receive <b>Text</b> input. If there's no input: <b>Continue</b>.</li>
      <li>Name it <b>${esc(st.shortcut)}</b>. Tap “Test: run Unlock” above once.</li></ol>
    <p><b>3. Automation</b> (Shortcuts → Automation → + → App): pick TikTok, Instagram, etc. → <i>Is Opened</i> → <b>Run Immediately</b> → New Blank Automation:</p>
    <ol><li><b>Get File from Folder</b>: Shortcuts, path <code>lockin.txt</code>, Error If Not Found OFF.</li>
      <li><b>Get Dates from Input</b>: input = File.</li>
      <li><b>If</b> [Current Date] <i>is after</i> [Dates]</li>
      <li>  → <b>Open URLs</b>: <code>${esc(site)}?gate=Social</code></li>
      <li><b>End If</b></li></ol>
    <p class="dim small">Want the AI to know which app? Make one automation per app and use <code>?gate=TikTok</code> etc.</p>
    <p><b>4. Calendar (optional):</b> console.cloud.google.com → new project → enable <i>Google Calendar API</i> → OAuth consent screen (External, add yourself as test user) → Credentials → OAuth client ID → Web application → Authorized JavaScript origin <code>${esc(location.origin)}</code> → paste the Client ID above.</p>
    <p class="dim small">Honest limit: you can switch off the automation in iPhone Settings. For a harder lock, have someone else set a Screen Time passcode.</p>
  </details></div>
  <div class="card"><h3>Fitness</h3><label>Units</label><div class="chips"><button class="chip${S.fit.units === 'us' ? ' on' : ''}" onclick="S.fit.units='us';save();render()">lb, ft</button><button class="chip${S.fit.units === 'us' ? '' : ' on'}" onclick="S.fit.units='metric';save();render()">kg, cm</button></div>
    <p class="dim small">Food data: USDA FoodData Central (public domain) and <a href="https://world.openfoodfacts.org" target="_blank">Open Food Facts</a> (ODbL). Barcode scanning: zxing-wasm (MIT).</p></div>
  <div class="card"><h3>Data</h3><p class="dim small">Everything is saved only on this phone. Back up sometimes.</p>
    <button class="ghost sm" onclick="exportData()">Export backup</button><button class="ghost sm" onclick="$('#imp').click()">Import</button><button class="danger sm" onclick="resetAll()">Reset all</button></div>`;
}


// ================= motion & glow =================
const FX = { taskOpen: false, tabDir: 0, countIn: false, lastAvail: null, lastOff: null, lastStreak: null, lastLock: undefined, planning: false, planFresh: false, reporting: false, newTask: null };
const haptic = (k = 'tap') => Hap.fire(k);
function countUp(el, from, to, dur = 700, suf = el.dataset.suf || '') {
  if (reduced()) { el.textContent = to + suf; return; }
  const t0 = performance.now();
  const step = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(from + (to - from) * e) + suf; if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
const collapseRow = id => new Promise(r => { const el = document.querySelector(`.item[data-id="${id}"]`); if (!el) return r(); el.classList.add('leave'); setTimeout(r, 330); });
// 0..1: how well you're doing right now. Drives the base brightness of the veins.
function health() {
  let s = .5;
  const wk = S.attempts.filter(a => a.t >= now() - 7 * DAY); if (wk.length) s += (wk.filter(a => a.resisted).length / wk.length - .5) * .3;
  s += Math.min(streak(), 7) / 7 * .2;
  const did = S.log.filter(l => l.t >= startOfDay() && l.cat !== 'focus').length, open = todayTasks().length; if (did + open) s += (did / (did + open) - .5) * .25;
  const rated = S.sessions.filter(x => x.start >= now() - 14 * DAY && (x.regret === 'worth' || x.regret === 'regret')); if (rated.length) s -= rated.filter(x => x.regret === 'regret').length / rated.length * .15;
  if (S.contract) s -= Math.max(0, weekUsed() / S.contract.limit - .7) * .4;
  s -= Math.min(.2, usedSince(startOfDay()) / 600);
  s += S.focusLog.filter(f => f.t >= startOfDay() && f.done).length * .05 - S.focusLog.filter(f => f.t >= startOfDay() && !f.done).length * .08;
  return Math.max(0, Math.min(1, s));
}
function afterRender() {
  const v = $('#view');
  if (FX.tabDir) {
    v.classList.remove('in-r', 'in-l'); void v.offsetWidth; v.classList.add(FX.tabDir > 0 ? 'in-r' : 'in-l');
    const tb = $(`#tabs button[data-tab="${tab}"]`); if (tb) { tb.classList.remove('pop'); void tb.offsetWidth; tb.classList.add('pop'); }
    FX.tabDir = 0;
  }
  const lbl = tab === 'home' && $('.ringlbl b'), rv = $('.ring .val:not([data-rs])'); // minutes count-up is Home's; the Fitness ring is kcal
  if (lbl) {
    const to = +lbl.dataset.v, from = FX.lastAvail;
    if (from == null && to > 0 && document.body.classList.contains('boot')) countUp(lbl, 0, to, 1300);
    if (from != null && from !== to) { countUp(lbl, from, to); if (to > from) { $('.hero')?.classList.add('pulse'); $('.hero .ring')?.classList.add('rewarded'); lbl.classList.add('rew'); } }
    FX.lastAvail = to;
    if (rv) { const tgt = rv.getAttribute('stroke-dashoffset'), first = FX.lastOff == null, from = first ? rv.dataset.c : FX.lastOff;
      if (from !== tgt && !reduced()) { rv.style.transition = 'none'; rv.setAttribute('stroke-dashoffset', from); rv.getBoundingClientRect(); rv.style.transition = first ? 'stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1)' : ''; requestAnimationFrame(() => rv.setAttribute('stroke-dashoffset', tgt)); }
      FX.lastOff = tgt; }
  }
  const sb = $('.streak b');
  if (sb) { const st = +sb.textContent; if (FX.lastStreak != null && st > FX.lastStreak) { $('.streak').classList.add('flip'); Veins.reward(); haptic('reward'); if ($('#modal').hidden) Sfx.play('reward'); } FX.lastStreak = st; }
  const lk = lockInfo(), k = lk?.kind || null;
  if (FX.lastLock !== undefined && k !== FX.lastLock) { if (k) $('.lockcard')?.classList.add('enter'); else if (FX.lastLock === 'sched') { Veins.surge(); Sfx.play('unlock'); haptic('success'); toast('Lock is over. Use it well.', 3, 'ok'); } }
  FX.lastLock = k;
  if (S.nukeFrom && !S.nukeDone && S.nuclearUntil <= now() && $('#modal').hidden) { S.nukeDone = true; save(); heldTheLine(S.nuclearUntil - S.nukeFrom); }
  if (FX.countIn) { document.querySelectorAll('[data-count]').forEach(el => countUp(el, 0, +el.dataset.count, 900)); FX.countIn = false; }
  if (TC && tab === 'task') { TC.seen = (tcTask()?.chat || []).filter(m => !m.hidden).length; const oc = $('.offer [data-count]'); if (oc && TC.counted !== TC.card) { TC.counted = TC.card; countUp(oc, 0, +oc.dataset.count, 800); Veins.surge(); haptic('success'); } }
  if (G && tab === 'gate') {
    G.seen = G.msgs.filter(m => !m.hidden).length;
    if (G.shake) { G.shake = false; haptic('warn'); }
    const oc = $('.offer [data-count]'); if (oc && G.counted !== G.card) { G.counted = G.card; countUp(oc, 0, +oc.dataset.count, 800); Veins.surge(); haptic('success'); Sfx.play('success'); }
  }
  Veins.mode(k ? 'lock' : 'normal'); Veins.health(health()); Veins.calm(k === 'focus'); Veins.interactive(tab === 'home' || tab === 'gate');
  FX.newTask = null; FX.planFresh = false;
  const f = tab === 'home' ? $('.ringwrap') || $('.fring') || $('.lockic') : tab === 'gate' ? $('.breath') || $('.lockic') || $('.avatar') : null;
  if (f) { const r = f.getBoundingClientRect(); Veins.focus(r.left + r.width / 2, r.top + scrollY + r.height / 2); }
  Veins.dim(tab === 'home' ? 1 : tab === 'gate' ? (G?.phase === 'chat' ? .22 : 1) : .3);
}

function render() {
  rollover(); checkFocus();
  const typed = tab === 'task' ? $('#tin')?.value : ''; // re-renders (e.g. coming back to the app) shouldn't eat a half-typed message
  $('#view').innerHTML = { home: homeV, tasks: tasksV, fitness: fitV, stats: statsV, gate: gateV, task: taskV, settings: settingsV }[tab]();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const tb = $(`#tabs button[data-tab="${tab}"]`), ind = $('#tabs .ind');
  if (ind) { ind.style.opacity = tb ? 1 : 0; if (tb) ind.style.transform = `translateX(${tb.offsetLeft + tb.offsetWidth / 2 - 14}px)`; }
  if (typed && $('#tin')) $('#tin').value = typed;
  const ch = $('#chat'); if (ch) ch.scrollTop = ch.scrollHeight;
  const fab = $('#fab'); const showFab = tab === 'home' && !lockInfo(); if (fab.hidden === showFab) { fab.hidden = !showFab; if (showFab) { fab.classList.remove('in'); void fab.offsetWidth; fab.classList.add('in'); } }
  afterRender();
  regretCheck();
}

// ================= fitness: goals, food diary, scanner, weight =================
// Units are stored metric (kg, cm, g); food nutrients are per 100 g; meal entries keep a snapshot of their totals.
const FOOD_KEYS = ['kcal', 'p', 'c', 'f', 'fiber', 'sugar', 'na', 'satfat', 'chol', 'ca', 'fe', 'mg', 'k', 'zn', 'se', 'vitA', 'vitC', 'vitD', 'vitE', 'vitK', 'b1', 'b2', 'b3', 'b6', 'b12', 'folate'];
const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };
const ACTIVITY = [[1.2, 'Mostly sitting'], [1.375, 'Light: 1-3 workouts a week'], [1.55, 'Moderate: 3-5 a week'], [1.725, 'Very active: 6-7 a week'], [1.9, 'Athlete or physical job']];
const GOALS = { lose: 'Lose fat', maintain: 'Maintain', gain: 'Gain / build muscle', healthy: 'Eat healthier' };
const SRC = { usda: 'USDA', off: 'Open Food Facts', ai: 'AI estimate', photo: 'Photo estimate', label: 'From label', custom: 'Custom' };
const LB = 2.20462, r1 = v => Math.round(v * 10) / 10;
const toKg = v => S.fit.units === 'us' ? v / LB : v;
const fromKg = kg => S.fit.units === 'us' ? kg * LB : kg;
const wUnit = () => S.fit.units === 'us' ? 'lb' : 'kg';
const fmtW = kg => `${r1(fromKg(kg))} ${wUnit()}`;
const latestKg = () => S.weights.at(-1)?.kg || 0;
const mealNow = (h = new Date().getHours()) => h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 21 ? 'dinner' : 'snack';

const formulaBurn = (fit, kg) => (10 * kg + 6.25 * fit.heightCm - 5 * fit.age + (fit.sex === 'f' ? -161 : 5)) * fit.activity;
const kcalFloor = fit => fit.sex === 'f' ? 1200 : 1500;
const goalDelta = fit => (fit.goal === 'lose' ? -1 : fit.goal === 'gain' ? 1 : 0) * (fit.rateKg || 0) * 7700 / 7;
function calcTargets(fit, kg, burn = formulaBurn(fit, kg)) { return macrosFor(fit, kg, Math.round(Math.max(kcalFloor(fit), burn + goalDelta(fit)))); }
function macrosFor(fit, kg, kcal) {
  const p = Math.min(250, Math.round(kg * ({ lose: 2, gain: 1.8, maintain: 1.6, healthy: 1.2 }[fit.goal] || 1.6)));
  const f = Math.round(Math.max(kg * 0.8, kcal * 0.25 / 9));
  return { kcal, p, c: Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4)), f, fiber: Math.round(kcal / 1000 * 14) };
}
// Smoothed weight: each weigh-in pulls the trend 10% per day since the last one, so gaps catch up instead of stalling.
function trend(ws) {
  const s = [...ws].sort((a, b) => a.day < b.day ? -1 : 1), out = []; let t = s[0]?.kg, prev = null;
  for (const w of s) { const d = new Date(w.day); if (prev) t += (1 - Math.pow(0.9, Math.max(1, Math.round((d - prev) / DAY)))) * (w.kg - t); out.push({ day: w.day, kg: w.kg, t }); prev = d; }
  return out;
}
function weekRate(ws) {
  const tr = trend(ws); if (tr.length < 2) return 0;
  const last = tr.at(-1), age = x => (new Date(last.day) - new Date(x.day)) / DAY, ref = [...tr].reverse().find(x => age(x) >= 7) || tr[0];
  return age(ref) ? (last.t - ref.t) / age(ref) * 7 : 0;
}

// ---------- food sources: My Foods, built-in USDA list, Open Food Facts, AI ----------
let FOODS = null, foodsP = null;
function loadFoods() {
  return foodsP ||= fetch('foods.json').then(r => { if (!r.ok) throw Error('Could not load the food list'); return r.json(); })
    .then(d => FOODS = d.foods.map(([name, v, por, cat, st]) => ({ name, lc: name.toLowerCase(), v, por, cat, st })))
    .catch(e => { foodsP = null; throw e; });
}
// USDA category ids (foods.json 4th field) decide the score category: 14 drinks, 28 alcohol, 4/12 fats and nuts, 1 dairy (cheese by name), 10/13/17 red meat, 9/11/16 fruit, veg, legumes.
const usdaCat = (id, name) => id === 28 ? 'alcohol' : id === 14 ? (/^beverages, water|^water\b/i.test(name) ? 'water' : 'drink') : id === 4 || id === 12 ? 'fat' : id === 1 && /^cheese/i.test(name) ? 'cheese' : 'general';
const usdaFood = x => ({ name: x.name, src: 'usda', n: Object.fromEntries(FOOD_KEYS.map((k, i) => [k, x.v[i]]).filter(e => e[1] != null)), servings: x.por || [],
  cat: usdaCat(x.cat, x.name), redMeat: [10, 13, 17].includes(x.cat), fv: [9, 11, 16].includes(x.cat) ? 100 : 0 });
// Every query word must appear; whole words and names that start with the first word rank higher, shorter names win ties.
function matchScore(lc, words) {
  let s = 0;
  for (const w of words) {
    const i = lc.indexOf(w); if (i < 0) return -1;
    const after = lc.slice(i + w.length).replace(/^s/, '');
    s += (i === 0 ? 3 : 0) + (i === 0 || /[\s,(/-]/.test(lc[i - 1]) ? 2 : 0) + (!after || /^[\s,)/-]/.test(after) ? 2 : 0);
  }
  return s - lc.length / 40;
}
// USDA has no popularity data: favor the plain everyday version ("Milk, whole") over niche or processed ones ("Milk, sheep", "Rice crackers").
const PLAIN = /\b(whole|raw|cooked|boiled|roasted|baked|plain|skinless|fresh|fluid|atlantic|white|brown|regular)\b/g, NICHE = /\b(sheep|goat|buffalo|alaska native|babyfood|infant|dehydrated|dried|powder|crude|imitation|restaurant|fast foods|frozen|canned|nuggets|breaded|roll|industrial|commercial|smoked|bran|flour|substitute|mix)\b/g;
function commonScore(lc, words) {
  const first = lc.split(',')[0].replace(/s$/, ''), extra = lc.replace(new RegExp(words.join('|'), 'g'), '');
  return (words.some(w => first === w.replace(/s$/, '')) || first === words.join(' ').replace(/s$/, '') ? 3 : 0) + Math.min(2, (extra.match(PLAIN) || []).length) - 2 * Math.min(2, (extra.match(NICHE) || []).length);
}
const qWords = q => String(q || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
function searchLocal(q, max = 15) {
  const w = qWords(q); if (!FOODS || !w.length) return [];
  const res = []; for (const x of FOODS) { const s = matchScore(x.lc, w); if (s >= 0) res.push([s + commonScore(x.lc, w) + (x.st ? 6 : 0), x]); }
  return res.sort((a, b) => b[0] - a[0]).slice(0, max).map(r => usdaFood(r[1]));
}
function searchMine(q, max = 8) {
  const w = qWords(q); if (!w.length) return [];
  return Object.values(S.foods).map(f => [matchScore(`${f.name} ${f.brand || ''}`.toLowerCase(), w) + Math.min(3, (f.used || 0) / 3), f]).filter(r => r[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, max).map(r => r[1]);
}
const OFF = 'https://world.openfoodfacts.org', OFF_FIELDS = 'code,product_name,brands,nutriments,serving_size,serving_quantity,additives_tags,labels_tags,categories_tags,image_front_small_url,nova_group';
function offFood(p, code) {
  const n = p?.nutriments || {}, kcal = n['energy-kcal_100g'] ?? (n.energy_100g != null ? n.energy_100g / 4.184 : null);
  if (kcal == null || kcal === '' || !p.product_name) return null;
  const g = k => r1(+n[k + '_100g'] || 0), tags = p.categories_tags || [];
  return { name: String(p.product_name).trim().slice(0, 80), brand: String(p.brands || '').split(',')[0].trim(), code: code || p.code, src: 'off',
    n: { kcal: Math.round(+kcal), p: g('proteins'), c: g('carbohydrates'), f: g('fat'), fiber: g('fiber'), sugar: g('sugars'), satfat: g('saturated-fat'), na: Math.round((+n.sodium_100g || 0) * 1000), ...(n['energy-kj_100g'] != null ? { kj: +n['energy-kj_100g'] } : {}) },
    servings: +p.serving_quantity > 0 ? [[String(p.serving_size || '1 serving').slice(0, 40), +p.serving_quantity]] : [],
    cat: offCatOf(tags), redMeat: RED_TAGS.some(t => tags.includes(t)), fv: +(n['fruits-vegetables-legumes-estimate-from-ingredients_100g'] ?? n['fruits-vegetables-nuts-estimate-from-ingredients_100g'] ?? 0) || 0,
    additives: addCodes(p.additives_tags), organic: (p.labels_tags || []).some(l => ORGANIC_TAGS.includes(l)), offCat: tags.at(-1) || '', offCats: tags.slice(-2).reverse(), img: p.image_front_small_url || '', nova: p.nova_group || 0, sv: 2 };
}
async function offGet(url) { try { return await fetch(url, { signal: AbortSignal.timeout(10000) }); } catch { throw Error("Can't reach the food database. Check your internet."); } }
async function offProduct(code) {
  code = String(code).replace(/\D/g, ''); if (!code) return null;
  for (const c of code.length === 12 ? [code, '0' + code] : [code]) { // a 12-digit UPC-A is often stored as its 13-digit EAN form
    const r = await offGet(`${OFF}/api/v2/product/${c}.json?fields=${OFF_FIELDS}`), j = await r.json().catch(() => ({}));
    if (r.ok && j.status === 1) return offFood(j.product, code);
  }
  return null;
}
async function offSearch(q) {
  const r = await offGet(`${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&json=1&page_size=12&fields=${OFF_FIELDS}`);
  if (!r.ok) throw Error('The food database is busy. Try again in a minute.');
  return ((await r.json().catch(() => ({}))).products || []).map(p => offFood(p)).filter(Boolean);
}
const NUM = { type: 'NUMBER' };
async function aiFoods(text) {
  const r = await gem([{ text }], `You estimate nutrition for what a user ate. Split it into separate foods (a restaurant dish can be one item). For each: a short name, the amount eaten in grams, and kcal, protein p, carbs c, fat f and fiber in grams for that amount. Use typical US portions when no amount is given. Be realistic, not optimistic.`,
    { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, grams: NUM, kcal: NUM, p: NUM, c: NUM, f: NUM, fiber: NUM }, required: ['name', 'grams', 'kcal', 'p', 'c', 'f'] } } }, required: ['items'] });
  return (r.items || []).filter(i => +i.grams > 0).map(i => {
    const k = 100 / i.grams, n = {}; ['kcal', 'p', 'c', 'f', 'fiber'].forEach(x => n[x] = r1((+i[x] || 0) * k));
    return { name: String(i.name).slice(0, 80), src: 'ai', n, servings: [[`1 portion (${Math.round(i.grams)} g)`, Math.round(i.grams)]] };
  });
}
async function labelFood(img, code) {
  const r = await gem([{ text: 'Nutrition label photo:' }, imgPart(img)], 'Read this nutrition facts label. Return the product name if visible (otherwise a short description), the serving size in grams (servingG), and per-serving kcal, protein p, carbs c, fat f, saturated fat satfat, fiber and sugar in grams, and sodium na in mg. Also give cat: drink for beverages, fat for oils, butter, nuts, seeds and nut butters, cheese for cheese, else general. If an ingredients list is visible set ingredients true and list every additive as an E-number in additives (convert names, e.g. sodium nitrite to E250); otherwise ingredients false. If it is not a readable nutrition label, return servingG 0.',
    { type: 'OBJECT', properties: { name: { type: 'STRING' }, servingG: NUM, kcal: NUM, p: NUM, c: NUM, f: NUM, satfat: NUM, fiber: NUM, sugar: NUM, na: NUM, cat: { type: 'STRING', enum: ['general', 'drink', 'fat', 'cheese'] }, ingredients: { type: 'BOOLEAN' }, additives: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['servingG', 'kcal', 'p', 'c', 'f'] }, true);
  if (!(+r.servingG > 0) || r.kcal == null) throw Error("Couldn't read that label. Try again with the whole label in frame.");
  const k = 100 / r.servingG, n = {}; ['kcal', 'p', 'c', 'f', 'satfat', 'fiber', 'sugar', 'na'].forEach(x => n[x] = r1((+r[x] || 0) * k));
  return { name: String(r.name || 'Scanned product').slice(0, 80), code, src: 'label', n, servings: [[`1 serving (${Math.round(r.servingG)} g)`, Math.round(r.servingG)]],
    cat: ['general', 'drink', 'fat', 'cheese'].includes(r.cat) ? r.cat : 'general', ing: !!r.ingredients, additives: addCodes(r.additives), sv: 2 };
}
// Saves to My Foods: same barcode (or same name from the same source) updates one entry, and numbers the user edited are kept.
function saveFood(f) {
  const ex = f.id && S.foods[f.id] ? [f.id, S.foods[f.id]] : Object.entries(S.foods).find(([, x]) => f.code ? x.code === f.code : !x.code && x.name === f.name && x.src === f.src);
  const id = ex?.[0] || uid(), old = ex?.[1] || {};
  S.foods[id] = { ...old, ...f, id, n: old.edited && !f.edited ? old.n : { ...f.n }, servings: f.servings?.length ? f.servings : old.servings || [] };
  save(); return id;
}
const nutrFor = (f, g) => ({ kcal: Math.round((f.n.kcal || 0) * g / 100), p: r1((f.n.p || 0) * g / 100), c: r1((f.n.c || 0) * g / 100), f: r1((f.n.f || 0) * g / 100), fiber: r1((f.n.fiber || 0) * g / 100) });
function addMeal(id, g, meal) {
  const f = S.foods[id]; if (!f || !(g > 0)) return;
  f.used = (f.used || 0) + 1; f.last = now();
  S.meals.push({ id: uid(), t: now(), day: dayKey(), meal: meal || mealNow(), foodId: id, name: f.name, g: Math.round(g), ...nutrFor(f, g) }); save();
}
function delMeal(id) { S.meals = S.meals.filter(m => m.id !== id); save(); render(); toast('Removed', 2); }
function dayTotals(day) { const t = { kcal: 0, p: 0, c: 0, f: 0, fiber: 0 }; S.meals.filter(m => m.day === day).forEach(m => { for (const k in t) t[k] += m[k] || 0; }); return t; }
function logWeight(kg, quiet) {
  if (!(kg > 0)) return toast('Enter your weight', 2.5, 'bad');
  S.weights = S.weights.filter(w => w.day !== dayKey()); S.weights.push({ day: dayKey(), kg: Math.round(kg * 100) / 100 });
  S.weights.sort((a, b) => a.day < b.day ? -1 : 1); save();
  if (!quiet) { closeModal(); render(); toast(`Logged ${fmtW(kg)}`, 2, 'ok'); }
}

// ---------- health score: 60% Nutri-Score (2023 algorithm), 30% additives, 10% organic; a high-risk additive caps it at 49 ----------
// Thresholds match Open Food Facts' Nutriscore.pm (2023). Points = how many thresholds the value is above.
const NS = {
  energy: [335, 670, 1005, 1340, 1675, 2010, 2345, 2680, 3015, 3350], energyD: [30, 90, 150, 210, 240, 270, 300, 330, 360, 390], energySat: [120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200],
  sugars: [3.4, 6.8, 10, 14, 17, 20, 24, 27, 31, 34, 37, 41, 44, 48, 51], sugarsD: [0.5, 2, 3.5, 5, 6, 7, 8, 9, 10, 11],
  satfat: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], satRatio: [10, 16, 22, 28, 34, 40, 46, 52, 58, 64], salt: Array.from({ length: 20 }, (_, i) => r1((i + 1) * 0.2)),
  fv: [40, 60, 80, 80, 80], fvD: [40, 40, 60, 60, 80, 80], fiber: [3.0, 4.1, 5.2, 6.3, 7.4], protein: [2.4, 4.8, 7.2, 9.6, 12, 14, 17], proteinD: [1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3.0],
};
const nsPts = (v, t) => t.filter(x => v > x).length;
const SWEETENERS = ['e950', 'e951', 'e952', 'e954', 'e955', 'e960', 'e961', 'e962', 'e969'];
const FAT_TAGS = ['en:fats', 'en:vegetable-oils', 'en:olive-oils', 'en:butters', 'en:margarines', 'en:nuts', 'en:seeds', 'en:nut-butters', 'en:peanut-butters'];
const RED_TAGS = ['en:beef', 'en:pork', 'en:lamb', 'en:veal', 'en:red-meats', 'en:beef-meat', 'en:pork-meat', 'en:lamb-meat'];
const ORGANIC_TAGS = ['en:organic', 'en:usda-organic', 'en:eu-organic'];
function offCatOf(tags) {
  const has = t => tags.includes(t);
  return has('en:alcoholic-beverages') ? 'alcohol' : has('en:waters') && !has('en:flavored-waters') ? 'water' : has('en:beverages') || has('en:milks') || has('en:plant-based-milks') ? 'drink'
    : has('en:cheeses') ? 'cheese' : FAT_TAGS.some(has) ? 'fat' : 'general';
}
const addCodes = tags => [...new Set((tags || []).map(t => String(t).toLowerCase().replace(/^[a-z]{2}:/, '').replace(/\s|-/g, '')).filter(t => /^e\d{3,4}[a-z]?$/.test(t)))];
const scoreCat = f => f.cat || 'general';
function nutriScore(f) {
  const n = f.n || {}, cat = scoreCat(f);
  if (n.kcal == null || cat === 'alcohol' || f.src === 'ai' || f.src === 'photo') return null;
  const drink = cat === 'drink' || cat === 'water', fat = cat === 'fat', sat = n.satfat || 0;
  const parts = {
    energy: fat ? nsPts(sat * 37, NS.energySat) : nsPts(n.kj ?? n.kcal * 4.184, drink ? NS.energyD : NS.energy),
    sugars: nsPts(n.sugar || 0, drink ? NS.sugarsD : NS.sugars),
    satfat: fat ? nsPts(n.f ? sat / n.f * 100 : 0, NS.satRatio) : nsPts(sat, NS.satfat),
    salt: nsPts((n.na || 0) * 2.5 / 1000, NS.salt),
    sweeteners: drink && (f.additives || []).some(a => SWEETENERS.includes(a)) ? 4 : 0,
    fv: nsPts(f.fv || 0, drink ? NS.fvD : NS.fv), fiber: nsPts(n.fiber || 0, NS.fiber),
    protein: Math.min(f.redMeat ? 2 : 7, nsPts(n.p || 0, drink ? NS.proteinD : NS.protein)),
  };
  const neg = parts.energy + parts.sugars + parts.satfat + parts.salt + parts.sweeteners;
  const points = neg - parts.fv - parts.fiber - (drink || cat === 'cheese' || neg < (fat ? 7 : 11) ? parts.protein : 0);
  const cuts = drink ? [-Infinity, 2, 6, 9] : fat ? [-6, 2, 10, 18] : [0, 2, 10, 18], gi = cat === 'water' ? 0 : (i => i < 0 ? 4 : i)(cuts.findIndex(c => points <= c));
  return { points, grade: 'abcde'[gi], cat, parts };
}
// Yuka's grade-to-points map isn't public. Ours: each grade owns a band of the 60 nutrition points, interpolated by Nutri-Score points.
const NS_BANDS = { general: [[-17, 0], [1, 2], [3, 10], [11, 18], [19, 55]], fat: [[-17, -6], [-5, 2], [3, 10], [11, 18], [19, 55]], drink: [[0, 0], [-18, 2], [3, 6], [7, 9], [10, 40]] };
function nsNutrition(ns) {
  if (ns.cat === 'water') return 60;
  const gi = 'abcde'.indexOf(ns.grade), [lo, hi] = (NS_BANDS[ns.cat] || NS_BANDS.general)[gi], top = [60, 47, 35, 23, 11][gi], bot = [48, 36, 24, 12, 0][gi];
  return Math.round(top - Math.max(0, Math.min(1, (ns.points - lo) / (hi - lo || 1))) * (top - bot));
}
let ADDS = null, addsP = null;
function loadAdditives() { return addsP ||= fetch('additives.json').then(r => r.json()).then(d => ADDS = d).catch(e => { addsP = null; throw e; }); }
const SCORE_LBL = s => s >= 75 ? ['Excellent', 'ex'] : s >= 50 ? ['Good', 'good'] : s >= 25 ? ['Mediocre', 'med'] : ['Bad', 'bad'];
function healthScore(f, ADD = ADDS || {}) {
  const ns = f && nutriScore(f); if (!ns) return null;
  const n = f.n, drink = ns.cat === 'drink' || ns.cat === 'water', p = ns.parts;
  const fold = c => ADD[c] || !ADD[c.replace(/(\d)[a-z]+$/, '$1')] ? c : c.replace(/(\d)[a-z]+$/, '$1'); // e322i counts as e322
  const adds = [...new Set((f.additives || []).map(fold))].map(c => ({ code: c, ...(ADD[c] || { name: c.toUpperCase(), risk: 0, why: 'Not rated yet.', src: '' }) }));
  const cnt = r => adds.filter(a => a.risk === r).length, high = cnt(3) > 0;
  const nutrition = nsNutrition(ns), additives = high ? 0 : Math.max(0, 30 - 15 * cnt(2) - 6 * cnt(1)), organic = f.organic ? 10 : 0;
  const capped = high || ns.grade === 'd' || ns.grade === 'e'; // Yuka: a high-risk additive or Nutri-Score D/E caps the score at 49
  const score = capped ? Math.min(49, nutrition + additives + organic) : nutrition + additives + organic, [label, cls] = SCORE_LBL(score);
  const negatives = [], positives = [];
  [['energy', 'Calories', `${Math.round(n.kcal)} kcal`, 10, 'caloric'], ['sugars', 'Sugar', `${r1(n.sugar || 0)} g`, drink ? 10 : 15, 'sugary'], ['satfat', 'Saturated fat', `${r1(n.satfat || 0)} g`, 10, 'fatty'], ['salt', 'Salt', `${r1((n.na || 0) * 2.5 / 1000)} g`, 20, 'salty']].forEach(([k, l, v, max, too]) => {
    const s = p[k] / max, [q, c] = s < .25 ? ['Low', 'ex'] : s < .5 ? ['Low impact', 'good'] : s < .75 ? ['A bit too ' + too, 'med'] : ['Too ' + too, 'bad'];
    (s < .5 ? positives : negatives).push({ k, label: l, value: v, q, cls: c, s });
  });
  if (p.sweeteners) negatives.push({ k: 'sweeteners', label: 'Sweeteners', value: 'present', q: 'In a drink', cls: 'med', s: .6 });
  const risky = adds.filter(a => a.risk > 0);
  if (risky.length) { const worst = Math.max(...risky.map(a => a.risk)); negatives.push({ k: 'additives', label: 'Additives', value: `${risky.length} with ${['', 'limited', 'moderate', 'high'][worst]} risk`, q: '', cls: ['', 'good', 'med', 'bad'][worst], s: worst / 3 + .01 }); }
  else if (f.src === 'off' || f.ing) positives.push({ k: 'additives', label: 'Additives', value: adds.length ? 'none risky' : 'none', q: '', cls: 'ex', s: 0 });
  [['protein', 'Protein', `${r1(n.p || 0)} g`, 7], ['fiber', 'Fiber', `${r1(n.fiber || 0)} g`, 5], ['fv', 'Fruits & vegetables', `${Math.round(f.fv || 0)}%`, drink ? 6 : 5]].forEach(([k, l, v, max]) => {
    const s = p[k] / max; if (s > 0) positives.push({ k, label: l, value: v, q: s >= .6 ? 'Excellent amount' : k === 'fv' ? 'Good quantity' : 'Some', cls: s >= .6 ? 'ex' : 'good', s: -s });
  });
  if (organic) positives.push({ k: 'organic', label: 'Organic', value: 'yes', q: '', cls: 'ex', s: -1 });
  negatives.sort((a, b) => b.s - a.s); positives.sort((a, b) => a.s - b.s);
  return { score, label, cls, grade: ns.grade, nutrition, additives, organic, limited: !(f.src === 'off' || f.ing), negatives, positives, adds };
}

// ---------- product sheet (Yuka-style), scan history ----------
const RISK = [['No risk', 'ex'], ['Limited risk', 'good'], ['Moderate risk', 'med'], ['High risk', 'bad']];
function scoreDot(f, big) { const h = healthScore(f); return h ? `<span class="sc ${h.cls}${big ? ' big' : ''}" title="${h.label}"><i></i>${h.score}</span>` : ''; }
function addScan(code) { S.scans = S.scans.filter(s => s.code !== code); S.scans.push({ code, t: now() }); if (S.scans.length > 100) S.scans = S.scans.slice(-100); save(); }
let PF = null; // food in the product sheet
async function productSheet(x) {
  let f = typeof x === 'string' ? S.foods[x] : x; if (!f) return;
  if (f.code && f.src === 'off' && !f.sv) { // saved before scores existed: fetch the score data once
    try { const fr = await offProduct(f.code); if (fr) f = S.foods[saveFood({ ...fr, id: f.id })]; } catch {}
  }
  await loadAdditives().catch(() => {});
  PF = f; const h = healthScore(f), row = x => `<div class="item nrow"><span class="main">${x.label}<span class="meta">${esc(x.q)}</span></span><span class="num dim">${esc(x.value)}</span><i class="dot ${x.cls}"></i></div>`;
  const why = f.src === 'ai' || f.src === 'photo' ? 'AI estimates have no ingredient list, so they aren’t rated.' : f.cat === 'alcohol' ? 'Alcohol isn’t rated.' : 'Not enough nutrition data to rate this.';
  modal(`<div class="prod">${f.img ? `<img src="${esc(f.img)}" alt="" referrerpolicy="no-referrer">` : `<span class="noimg">${ic('fitness')}</span>`}<div class="grow"><h3>${esc(f.name)}</h3><p class="meta">${esc([f.brand, SRC[f.src]].filter(Boolean).join(' · '))}</p>
      ${h ? `<div class="score ${h.cls}"><i></i><b class="num">${h.score}</b><span>/100</span><em>${h.label}</em></div>` : `<p class="dim small">Not rated</p>`}</div></div>
    ${h ? `${h.limited ? '<p class="dim small">Score from nutrition only (no ingredient list).</p>' : ''}
    ${h.negatives.length ? `<div class="sec"><span>Negatives</span><span class="dim small">per 100 g</span></div><div class="group">${h.negatives.map(row).join('')}</div>` : ''}
    ${h.positives.length ? `<div class="sec"><span>Positives</span><span class="dim small">per 100 g</span></div><div class="group">${h.positives.map(row).join('')}</div>` : ''}
    ${h.adds.length ? `<div class="sec"><span>Additives</span></div><div class="group">${h.adds.map(a => `<button class="item fpick" onclick="addInfo('${a.code}')"><span class="main">${a.code.toUpperCase()} · ${esc(a.name)}<span class="meta">${RISK[a.risk][0]}</span></span><i class="dot ${RISK[a.risk][1]}"></i></button>`).join('')}</div>` : ''}
    ${f.offCat ? '<div id="alts"></div>' : ''}` : `<p class="dim">${why}</p>`}
    <button class="mag wide" onclick="amountSheet(PF)">${ic('plus')}Add to diary</button><button class="ghost wide" onclick="closeModal()">Close</button>`);
  if (h && f.offCat) loadAlts(f, h.score);
}
function addInfo(code) {
  const a = healthScore(PF).adds.find(x => x.code === code); if (!a) return;
  modal(`<h3>${code.toUpperCase()} · ${esc(a.name)}</h3><p><span class="dot ${RISK[a.risk][1]}"></span> <b>${RISK[a.risk][0]}</b></p><p>${esc(a.why)}</p>${a.src ? `<p class="meta">Source: ${esc(a.src)}</p>` : ''}
    <button class="ghost wide" onclick="productSheet(PF)">Back</button>`, { dir: 'fwd' });
}
function scansSheet() {
  const list = [...S.scans].reverse().map(s => [s, Object.values(S.foods).find(f => f.code === s.code)]).filter(r => r[1]);
  modal(`<h3>Scan history</h3>${list.length ? `<div class="group">${list.map(([s, f]) => `<div class="item"><button class="main fpick" onclick="productSheet('${f.id}')">${esc(f.name)}<span class="meta">${esc(f.brand || SRC[f.src])} · ${new Date(s.t).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span></button>${scoreDot(f)}<span class="acts"><button class="icon" aria-label="Remove ${esc(f.name)}" onclick="delScan('${s.code}')">${ic('trash')}</button></span></div>`).join('')}</div>` : '<p class="dim">Nothing scanned yet.</p>'}
    <button class="ghost wide" onclick="closeModal()">Close</button>`);
}
function delScan(code) { S.scans = S.scans.filter(s => s.code !== code); save(); scansSheet(); }

// ---------- better alternatives: same Open Food Facts category, scored with our own formula ----------
const ALTS = {}; let ALT_LIST = [];
async function offAlternatives(f, cur) {
  const key = f.code || f.name; if (ALTS[key]) return ALTS[key];
  // Open Food Facts' search service (the old search needs an account under load) finds candidates by best nutrition; full product reads give additives and labels for our score.
  const get = async (cat, us) => {
    const r = await offGet(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(`categories:"${cat}"${us ? ' AND countries:"en:united-states"' : ''}`)}&sort_by=nutriscore_score&page_size=16&fields=code,product_name`);
    if (!r.ok) throw Error('busy');
    const codes = [...new Set(((await r.json()).hits || []).map(h => h.code).filter(c => c && c !== f.code))].slice(0, 8); // product reads are limited to ~100/min
    return (await Promise.all(codes.map(c => offProduct(c).catch(() => null)))).filter(Boolean);
  };
  const seen = new Set([f.name.toLowerCase()]), out = [], cats = f.offCats?.length ? f.offCats : [f.offCat]; let any = false;
  const take = prods => { for (const x of prods) {
    any = true; if (x.code === f.code || seen.has(x.name.toLowerCase())) continue;
    const h = healthScore(x); if (h && h.score >= cur + 10) { seen.add(x.name.toLowerCase()); out.push([h.score, x]); }
  } };
  for (const c of cats) { take(await get(c, true)); if (out.length >= 3) break; } // most specific category first, broader if it finds too few
  if (!any) take(await get(cats[0], false)); // no US products at all: search anywhere
  return ALTS[key] = out.sort((a, b) => b[0] - a[0]).slice(0, 5).map(r => r[1]);
}
async function loadAlts(f, score) {
  const head = '<div class="sec"><span>Better choices</span></div>', el = () => PF === f && $('#alts');
  if (!el()) return; el().innerHTML = head + `<div class="group">${skel(2)}</div>`;
  try {
    const alts = await offAlternatives(f, score); if (!el()) return; ALT_LIST = alts;
    el().innerHTML = head + (alts.length ? `<div class="group">${alts.map((a, i) => `<button class="item fpick" onclick="productSheet(ALT_LIST[${i}])">${a.img ? `<img class="thumb" src="${esc(a.img)}" alt="" referrerpolicy="no-referrer">` : ''}<span class="main">${esc(a.name)}<span class="meta">${esc(a.brand || '')}</span></span>${scoreDot(a)}</button>`).join('')}</div>` : '<p class="dim small">No better choices found in this category.</p>');
  } catch { if (el()) el().innerHTML = head + `<p class="dim small">Couldn’t load alternatives. <button class="link" onclick="loadAlts(PF, ${score})">Retry</button></p>`; }
}

// ---------- meal photos: one vision check lists the foods with grams; the user fixes them before logging ----------
let MP = null; // { img, items: [{ name, grams, g, kcal, p, c, f, fiber }] }
async function photoItems(img, note) {
  const r = await gem([{ text: 'Meal photo:' }, imgPart(img), ...(note ? [{ text: 'Correction from the user: ' + note }] : [])],
    'You estimate nutrition from a photo of a meal. List each separate food you can see with a short name, the grams on the plate, and kcal, protein p, carbs c, fat f and fiber in grams for that amount. Judge portion size from the plate, utensils and hands. Include cooking oil and sauces you can see. Be realistic, not optimistic. If the user adds a correction, follow it. If there is no food, return an empty list.',
    { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, grams: NUM, kcal: NUM, p: NUM, c: NUM, f: NUM, fiber: NUM }, required: ['name', 'grams', 'kcal', 'p', 'c', 'f'] } } }, required: ['items'] }, true);
  return (r.items || []).filter(i => +i.grams > 0).map(i => ({ ...i, name: String(i.name).slice(0, 60), grams: Math.round(i.grams), g: Math.round(i.grams) }));
}
const photoMacros = it => { const k = (+it.g || 0) / it.grams, v = x => Math.round((+it[x] || 0) * k); return { kcal: v('kcal'), p: v('p'), c: v('c'), f: v('f') }; };
async function mealPhoto() {
  let img; try { img = await takePhoto(1280); } catch (e) { return e?.message && toast(e.message, 4, 'bad'); }
  MP = { img, items: [] }; await photoRun();
}
async function photoRun(note) {
  modal(`<div class="center"><div class="badge">${ic('camera')}</div><h3>Looking at your meal…</h3><p class="dim small">This uses one AI photo check.</p></div>`, { lock: true });
  try { MP.items = await photoItems(MP.img, note); } catch (e) { return photoFail(e.message || 'The AI couldn’t check that photo.'); }
  if (!MP.items.length) return photoFail('No food found in that photo.');
  photoReview();
}
function photoFail(msg) {
  modal(`<div class="center"><h3>Couldn’t estimate it</h3><p class="dim">${esc(msg)}</p></div>
    <button class="mag wide" onclick="closeModal();go('fitness');setTimeout(()=>$('#fq')?.focus(),300)">${ic('spark')}Describe it instead</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`);
}
function photoReview() {
  modal(`<h3>Your meal</h3><p class="dim small">AI estimate. Fix the grams if they look off.</p>
    <div class="group">${MP.items.map((it, i) => `<div class="item"><span class="main">${esc(it.name)}<span class="meta num" id="pm-${i}"></span></span><input class="gin" type="number" inputmode="decimal" value="${it.g}" aria-label="Grams of ${esc(it.name)}" oninput="photoGrams(${i},this.value)"><span class="dim small">g</span><span class="acts"><button class="icon" aria-label="Remove ${esc(it.name)}" onclick="photoDel(${i})">${ic('x')}</button></span></div>`).join('')}</div>
    <p class="amtp num" id="ptot"></p>${chipsOf('pmeal', Object.entries(MEALS), mealNow())}
    <button class="mag wide" onclick="photoAddAll(chipVal('pmeal'))">${ic('plus')}Add all</button>
    <div class="row"><input id="pnote" placeholder="Fix with a note, e.g. cooked in butter"><button class="ghost" onclick="photoFix()">Fix</button></div>
    <button class="ghost wide" onclick="closeModal()">Cancel</button>`);
  MP.items.forEach((_, i) => photoGrams(i, MP.items[i].g));
}
function photoGrams(i, v) {
  const it = MP.items[i]; if (!it) return; it.g = +v || 0;
  const m = photoMacros(it), el = $('#pm-' + i); if (el) el.textContent = `${m.kcal} kcal · P ${m.p} · C ${m.c} · F ${m.f}`;
  const t = MP.items.reduce((a, x) => a + photoMacros(x).kcal, 0), tt = $('#ptot'); if (tt) tt.innerHTML = `Total <b>${t}</b> kcal`;
}
function photoDel(i) { MP.items.splice(i, 1); MP.items.length ? photoReview() : closeModal(); }
async function photoFix() { const note = $('#pnote')?.value.trim(); if (!note) return toast('Type what to fix', 2, 'bad'); await photoRun(note); }
function photoAddAll(meal) {
  const keep = MP.items.filter(it => it.g > 0); if (!keep.length) return toast('Enter grams for at least one item', 3, 'bad');
  let kcal = 0;
  for (const it of keep) {
    const k = 100 / it.grams, n = {}; ['kcal', 'p', 'c', 'f', 'fiber'].forEach(x => n[x] = r1((+it[x] || 0) * k));
    const id = saveFood({ name: it.name, src: 'photo', n, servings: [[`1 portion (${it.grams} g)`, it.grams]] }); addMeal(id, it.g, meal); kcal += S.meals.at(-1).kcal;
  }
  MP = null; closeModal(); render(); Sfx.play('success'); haptic('success'); toast(`Added ${kcal} kcal`, 2, 'ok');
}

// ---------- adaptive targets: what you really burn, from what you ate and how your weight trend moved ----------
const NEED = 'Log at least 7 days and weigh in twice a week apart';
const addDays = (day, n) => dayKey(new Date(day + 'T12:00').getTime() + n * DAY);
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / DAY);
// Logged days only: a day with no meals or marked not complete is unknown, never 0 kcal.
function adaptData(s = S) {
  const intake = {};
  for (const m of s.meals) if (!s.fit.incomplete?.[m.day]) intake[m.day] = (intake[m.day] || 0) + m.kcal;
  return { fit: s.fit, today: dayKey(), intake, tr: trend(s.weights), wdays: new Set(s.weights.map(w => w.day)) };
}
function trendOn(A, day) { let t = null; for (const p of A.tr) { if (p.day > day) break; t = p.t; } return t; }
// Energy balance: average eaten minus the trend slope in kcal (last 28 logged days, fitted line), blended with the formula until 21 logged days.
const slope = pts => { const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n; let u = 0, v = 0; for (const [x, y] of pts) { u += (x - mx) * (y - my); v += (x - mx) ** 2; } return v ? u / v : 0; };
function balanceAt(A, day) {
  const first = A.tr[0]?.day, kg = trendOn(A, day) ?? A.tr.at(-1)?.t ?? 70, formula = formulaBurn(A.fit, kg), from = addDays(day, -34);
  const base = { burn: formula, obs: formula, n: 0, enough: false, missing: NEED, clamped: false, formula };
  if (!first) return base;
  const ds = Object.keys(A.intake).filter(d => d >= from && d <= day && d >= first).sort().slice(-28);
  const wd = [...A.wdays].filter(d => d >= from && d <= day).sort(), n = ds.length;
  if (n < 7 || wd.length < 2 || daysBetween(wd[0], wd.at(-1)) < 7) return { ...base, n };
  const pts = A.tr.filter(p => p.day >= ds[0] && p.day <= ds.at(-1)).map(p => [daysBetween(ds[0], p.day), p.t]); if (pts.length < 2) return { ...base, n };
  const rate = slope(pts);
  const avgIn = ds.reduce((a, d) => a + A.intake[d], 0) / n, raw = avgIn - rate * 7700;
  const obs = Math.min(formula * 1.35, Math.max(formula * 0.65, raw)), w = Math.min(1, n / 21);
  return { burn: w * obs + (1 - w) * formula, obs, n, enough: true, missing: '', clamped: obs !== raw, formula };
}

// Second opinion: a Kalman filter tracks true weight W and daily burn E together. Starting noise values, tune here.
const KF = { w0: 1, e0sd: 300, qW: 0.05, qE: 50, R: 0.6, inSd: 0.1, unSd: 800 };
function kalman(A) {
  const first = A.tr[0]; if (!first) return [];
  const wk = {}; for (const p of A.tr) wk[p.day] = p.kg;
  let W = first.kg, E = formulaBurn(A.fit, first.kg), P = [[KF.w0, 0], [0, KF.e0sd ** 2]];
  const out = [{ day: first.day, E, sd: KF.e0sd, W }];
  for (let d = addDays(first.day, 1); d <= A.today; d = addDays(d, 1)) {
    const I = A.intake[addDays(d, -1)], b = I != null ? -1 / 7700 : 0; // unlogged: assume you ate what you burn, weight unchanged
    if (I != null) W += (I - E) / 7700;
    const qw = KF.qW ** 2 + (I != null ? KF.inSd * I : KF.unSd) ** 2 / 7700 ** 2, p01 = P[0][1] + b * P[1][1];
    P = [[P[0][0] + 2 * b * P[0][1] + b * b * P[1][1] + qw, p01], [p01, P[1][1] + KF.qE ** 2]];
    const z = wk[d];
    if (z != null) {
      const s = P[0][0] + KF.R ** 2, k0 = P[0][0] / s, k1 = P[0][1] / s, y = z - W;
      W += k0 * y; E += k1 * y;
      P = [[(1 - k0) * P[0][0], (1 - k0) * P[0][1]], [(1 - k0) * P[0][1], P[1][1] - k1 * P[0][1]]];
    }
    out.push({ day: d, E, sd: Math.sqrt(P[1][1]), W });
  }
  return out;
}
const byDay = ks => Object.fromEntries(ks.map(k => [k.day, k]));
function burnSeries(A, days = 60, ks = kalman(A)) {
  const m = byDay(ks), out = [];
  for (let i = days - 1; i >= 0; i--) { const d = addDays(A.today, -i), e1 = balanceAt(A, d).burn, k = m[d]; out.push({ day: d, e1, e2: k ? k.E : e1, sd: k ? k.sd : KF.e0sd }); }
  return out;
}
// Which engine predicts the weight trend 7 days ahead better, over the last 42 days of predictions.
function contest(A, ks = kalman(A)) {
  const m = byDay(ks), eB = [], eK = [];
  for (let i = 48; i >= 7; i--) {
    const t = addDays(A.today, -i), t7 = addDays(t, 7), w0 = trendOn(A, t), w7 = trendOn(A, t7), b = balanceAt(A, t);
    if (w0 == null || w7 == null || !b.enough || !m[t]) continue;
    const pred = E => { let s = 0; for (let j = 0; j < 7; j++) s += A.intake[addDays(t, j)] ?? E; return w0 + (s - 7 * E) / 7700; };
    eB.push(Math.abs(pred(b.burn) - w7)); eK.push(Math.abs(pred(m[t].E) - w7));
  }
  const mae = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  return { n: eB.length, maeB: mae(eB), maeK: mae(eK) };
}
function burnNow(A = adaptData()) {
  const ks = kalman(A), s = burnSeries(A, 7, ks), b = balanceAt(A, A.today), c = contest(A, ks), last = s.at(-1), has = ks.length > 0;
  const engine = A.fit.engine === 'filter' ? 'filter' : 'balance', e1 = b.burn, e2 = last.e2, sd = last.sd;
  const offer = c.n < 20 ? null : engine === 'balance' && c.maeK <= 0.8 * c.maeB ? 'filter' : engine === 'filter' && c.maeB <= 0.8 * c.maeK ? 'balance' : null;
  const gap = s.map(x => x.e2 - x.e1), mid = gap.reduce((x, y) => x + y, 0) / gap.length; // the 7-day average gap, all on one side
  const warn = has && b.enough && sd < 250 && Math.abs(mid) > 150 && gap.every(g => Math.sign(g) === Math.sign(mid));
  return { e1, e2, sd, engine, burn: engine === 'filter' && has ? e2 : e1, enough: b.enough, missing: b.missing, clamped: b.clamped, offer, warn };
}

// ---------- weekly check-in: targets change only here, only when you tap Accept ----------
const wdayOf = day => new Date(day + 'T12:00').getDay();
function nextCheck(fit) {
  if (!fit.lastCheck) return null;
  const want = fit.checkDay ?? wdayOf(fit.lastCheck); let d = addDays(fit.lastCheck, 6);
  while (wdayOf(d) !== want) d = addDays(d, 1);
  return d;
}
const checkinDue = (fit = S.fit, today = dayKey()) => !!(fit.setup && nextCheck(fit) && today >= nextCheck(fit));
// Built on what you burn, not on whether you hit last week's target; one check-in moves calories 250 at most, the floor always wins.
function suggestTargets(fit, kg, burn, cur) {
  const lo = kcalFloor(fit), raw = Math.max(lo, burn + goalDelta(fit));
  return macrosFor(fit, kg, Math.round(Math.max(lo, Math.min(cur.kcal + 250, Math.max(cur.kcal - 250, raw)))));
}
const r10 = x => Math.round(x / 10) * 10, signed = x => (x < 0 ? '−' : '+') + Math.abs(x).toLocaleString();
const shortDay = day => new Date(day + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
let CK = null;
function checkinSheet(useFast = false) {
  const F = S.fit, A = adaptData(), k = burnNow(A), burn = useFast ? k.e2 : k.burn, kg = trendOn(A, A.today) ?? latestKg();
  const week = [...Array(7)].map((_, i) => addDays(A.today, -i)).filter(d => d in A.intake), avgIn = week.length ? Math.round(week.reduce((a, d) => a + A.intake[d], 0) / week.length) : 0;
  const t0 = trendOn(A, addDays(A.today, -7)), t1 = trendOn(A, A.today), cur = F.targets, next = suggestTargets(F, kg, burn, cur), prev = F.checks.at(-1);
  CK = { burn, sd: k.sd, engine: useFast ? 'filter' : k.engine, next, from: cur.kcal };
  const goal = F.goal === 'lose' || F.goal === 'gain' ? `To ${F.goal} ${r1(fromKg(F.rateKg))} ${wUnit()} a week` : 'To keep your weight steady';
  const hist = F.checks.slice(-4).reverse().map(c => `<div class="item"><span class="main">${shortDay(c.day)}<span class="meta num">${c.burn.toLocaleString()} kcal burned · ${c.accepted ? `${c.from} → ${c.to}` : 'kept'}</span></span></div>`).join('');
  const body = !k.enough ? `<p class="dim">${esc(k.missing)}. Until then your targets stay as they are.</p><button class="mag wide" onclick="keepCheckin()">OK</button>` : `
    <p class="amtp">You burn about <b class="num">${r10(burn).toLocaleString()}</b> kcal a day <span class="dim">(± ${r10(k.sd)})</span>${prev ? `<span class="meta num">${signed(r10(burn - prev.burn))} since last check-in</span>` : ''}</p>
    ${k.clamped ? '<p class="meta">Your numbers look off. Check your logging.</p>' : ''}
    ${k.warn ? `<div class="group pad"><p class="small">${useFast ? 'Using the faster estimate this week.' : `Your burn may be ${k.e2 < k.e1 ? 'dropping' : 'rising'} faster than the usual estimate shows (${r10(k.e2).toLocaleString()} vs ${r10(k.e1).toLocaleString()}).`}</p>${useFast ? '<button class="ghost wide" onclick="checkinSheet()">Keep the usual one</button>' : '<button class="tint wide" onclick="checkinSheet(true)">Use the faster estimate this week</button>'}</div>` : ''}
    ${k.offer ? `<div class="group pad"><p class="small">${k.offer === 'filter' ? 'The tracking model has predicted your weight better. Use it for your targets?' : 'The energy balance estimate has predicted your weight better. Go back to it?'}</p><button class="tint wide" onclick="switchEngine('${k.offer}')">Switch</button></div>` : ''}
    <p>${goal}</p><p class="amtp num">${cur.kcal.toLocaleString()} → <b>${next.kcal.toLocaleString()}</b> kcal</p><p class="meta">P ${next.p} g · C ${next.c} g · F ${next.f} g · Fiber ${next.fiber} g</p>
    ${F.manual ? '<button class="mag wide" onclick="keepCheckin()">Keep my custom targets</button><button class="tint wide" onclick="acceptCheckin()">Accept</button>' : '<button class="mag wide" onclick="acceptCheckin()">Accept</button><button class="ghost wide" onclick="keepCheckin()">Keep current</button>'}`;
  modal(`<h3>Weekly check-in</h3>
    <p class="meta num">Logged ${week.length}/7 days · avg ${avgIn.toLocaleString()} kcal${t0 != null && t1 != null ? ` · trend ${signed(r1(fromKg(t1 - t0)))} ${wUnit()}` : ''}</p>${body}
    ${hist ? `<div class="sec"><span>Past check-ins</span></div><div class="group">${hist}</div>` : ''}`);
}
function logCheck(accepted) {
  const F = S.fit; F.checks.push({ day: dayKey(), burn: Math.round(CK.burn), sd: Math.round(CK.sd), engine: CK.engine, from: CK.from, to: accepted ? CK.next.kcal : CK.from, accepted });
  F.checks = F.checks.slice(-52); F.lastCheck = dayKey(); CK = null; save(); closeModal(); render();
}
function acceptCheckin() { S.fit.targets = CK.next; S.fit.manual = false; logCheck(true); Sfx.play('success'); toast('New targets set', 2, 'ok'); }
const keepCheckin = () => logCheck(false);
function switchEngine(e) { S.fit.engine = e; save(); checkinSheet(); }
function toggleIncomplete(day) { if (S.fit.incomplete[day]) delete S.fit.incomplete[day]; else S.fit.incomplete[day] = true; save(); render(); }

// ---------- goal setup ----------
const chipsOf = (id, opts, on) => `<div class="chips" id="${id}">${opts.map(([v, l]) => `<button class="chip${String(v) === String(on) ? ' on' : ''}" data-v="${v}" onclick="chipPick(this)">${l}</button>`).join('')}</div>`;
const chipVal = id => $(`#${id} .on`)?.dataset.v;
function fitSetup() {
  const f = S.fit, us = f.units === 'us', kg = latestKg(), ft = Math.floor((f.heightCm || 175) / 2.54 / 12), inch = Math.round((f.heightCm || 175) / 2.54 - ft * 12);
  const rates = us ? [[0.227, '0.5 lb'], [0.454, '1 lb'], [0.68, '1.5 lb'], [0.907, '2 lb']] : [[0.25, '0.25 kg'], [0.5, '0.5 kg'], [0.75, '0.75 kg'], [1, '1 kg']];
  const near = rates.reduce((a, r) => Math.abs(r[0] - (f.rateKg || 0.5)) < Math.abs(a[0] - (f.rateKg || 0.5)) ? r : a)[0];
  modal(`<h3>Your goal</h3>
    ${chipsOf('fgoal', Object.entries(GOALS), f.goal)}
    <label>Rate per week (lose or gain)</label>${chipsOf('frate', rates, near)}
    <label>Units</label><div class="chips" id="funits"><button class="chip${us ? ' on' : ''}" data-v="us" onclick="S.fit.units='us';fitSetup()">lb, ft</button><button class="chip${us ? '' : ' on'}" data-v="metric" onclick="S.fit.units='metric';fitSetup()">kg, cm</button></div>
    <label>Sex (for the calorie formula)</label>${chipsOf('fsex', [['m', 'Male'], ['f', 'Female']], f.sex)}
    <div class="row"><label class="grow">Age<input id="fage" type="number" inputmode="numeric" value="${f.age || ''}"></label>
      ${us ? `<label class="grow">Height ft<input id="fft" type="number" inputmode="numeric" value="${f.heightCm ? ft : ''}"></label><label class="grow">in<input id="fin" type="number" inputmode="numeric" value="${f.heightCm ? inch : ''}"></label>` : `<label class="grow">Height cm<input id="fcm" type="number" inputmode="numeric" value="${f.heightCm || ''}"></label>`}</div>
    <label>Weight (${wUnit()})<input id="fkg" type="number" inputmode="decimal" value="${kg ? r1(fromKg(kg)) : ''}"></label>
    <label>Activity<select id="fact">${ACTIVITY.map(([v, l]) => `<option value="${v}"${v === f.activity ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Weekly check-in day</label>${chipsOf('fcheck', ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((l, i) => [i, l]), f.checkDay ?? new Date().getDay())}
    <label>Calories burned estimate</label>${chipsOf('feng', [['balance', 'Energy balance (steady)'], ['filter', 'Tracking model (faster)']], f.engine)}
    <button class="mag wide" onclick="saveFitSetup()">Save goal</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`);
}
function saveFitSetup(v) {
  v ||= { units: S.fit.units, goal: chipVal('fgoal'), rateKg: +chipVal('frate'), sex: chipVal('fsex'), age: +$('#fage').value, activity: +$('#fact').value,
    heightCm: S.fit.units === 'us' ? ((+$('#fft').value || 0) * 12 + (+$('#fin').value || 0)) * 2.54 : +$('#fcm').value, kg: toKg(+$('#fkg').value), checkDay: +chipVal('fcheck'), engine: chipVal('feng') };
  if (!(v.age >= 13 && v.heightCm > 90 && v.kg > 25)) return toast('Fill in age, height and weight', 3, 'bad');
  Object.assign(S.fit, { units: v.units, sex: v.sex, age: v.age, heightCm: Math.round(v.heightCm), activity: v.activity, goal: v.goal, rateKg: v.goal === 'lose' || v.goal === 'gain' ? v.rateKg : 0, setup: true, manual: false,
    checkDay: Number.isInteger(v.checkDay) ? v.checkDay : S.fit.checkDay ?? new Date().getDay(), engine: v.engine || S.fit.engine, lastCheck: S.fit.lastCheck || dayKey() });
  S.fit.targets = calcTargets(S.fit, v.kg); logWeight(v.kg, true); closeModal(); render(); Sfx.play('success');
}
function editTargets() {
  const T = S.fit.targets, fld = (k, l) => `<label class="grow">${l}<input id="tg-${k}" type="number" inputmode="numeric" value="${T[k]}"></label>`;
  modal(`<h3>Daily targets</h3><div class="row">${fld('kcal', 'Calories')}${fld('fiber', 'Fiber g')}</div><div class="row">${fld('p', 'Protein g')}${fld('c', 'Carbs g')}${fld('f', 'Fat g')}</div>
    <button class="mag wide" onclick="saveTargets()">Save</button><button class="tint wide" onclick="S.fit.manual=false;S.fit.targets=calcTargets(S.fit,latestKg());save();closeModal();render()">Reset to suggested</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`);
}
function saveTargets() { const t = {}; for (const k of ['kcal', 'p', 'c', 'f', 'fiber']) t[k] = Math.max(0, Math.round(+$('#tg-' + k).value || 0)); if (!t.kcal) return toast('Calories needed', 2, 'bad'); S.fit.targets = t; S.fit.manual = true; save(); closeModal(); render(); }
function weightSheet() {
  modal(`<h3>Log weight</h3><label>Today (${wUnit()})<input id="wkg" type="number" inputmode="decimal" value="${latestKg() ? r1(fromKg(latestKg())) : ''}" onkeydown="if(event.key==='Enter')logWeight(toKg(+this.value))"></label>
    <button class="mag wide" onclick="logWeight(toKg(+$('#wkg').value))">Save</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`);
  setTimeout(() => $('#wkg')?.select(), 300);
}

// ---------- search + amount sheet ----------
let FS = { q: '', list: [], online: null, ai: null, t: null };
function foodSearch(q) {
  FS.q = q; FS.online = null; FS.ai = null; clearTimeout(FS.t);
  if (!FOODS) loadFoods().then(() => FS.q && drawResults()).catch(() => {});
  if (!ADDS) loadAdditives().then(drawResults).catch(() => {});
  if (q.trim().length >= 3) FS.t = setTimeout(async () => {
    const mine = q; FS.online = 'loading'; drawResults();
    try { const r = await offSearch(q); if (FS.q === mine) FS.online = r; } catch (e) { if (FS.q === mine) FS.online = { err: e.message }; }
    if (FS.q === mine) drawResults();
  }, 700);
  drawResults();
}
function drawResults() { const el = $('#fres'); if (el) el.innerHTML = resultsHTML(); }
function foodRow(f, i) {
  const s = f.servings?.[0];
  return `<button class="item fpick" onclick="pickFood(${i})"><span class="main">${esc(f.name)}<span class="meta">${[f.brand, SRC[f.src], `${Math.round(f.n.kcal || 0)} kcal / 100 g`, s ? `${esc(s[0])} = ${Math.round((f.n.kcal || 0) * s[1] / 100)} kcal` : ''].filter(Boolean).join(' · ')}</span></span>${scoreDot(f)}${ic('plus', 'dim')}</button>`;
}
function resultsHTML() {
  FS.list = []; const add = arr => arr.map(f => foodRow(f, FS.list.push(f) - 1)).join('');
  if (!FS.q.trim()) {
    const rec = Object.values(S.foods).filter(f => f.last).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || b.last - a.last).slice(0, 8);
    return rec.length ? `<div class="sec"><span>Recent & favorites</span></div><div class="group">${add(rec)}</div>` : '';
  }
  const mine = searchMine(FS.q), seen = new Set(mine.map(f => f.src + f.name)), local = searchLocal(FS.q).filter(f => !seen.has(f.src + f.name));
  const on = FS.online, sec = (t, body) => body ? `<div class="sec"><span>${t}</span></div><div class="group">${body}</div>` : '';
  return (FS.ai ? sec('AI estimate', add(FS.ai)) : '') + sec('My foods', add(mine)) + sec('Common foods (USDA)', FOODS ? add(local) || '<div class="empty">No matches</div>' : skel(3))
    + (on === 'loading' ? sec('Online (Open Food Facts)', skel(2)) : on?.err ? sec('Online', `<div class="empty">${esc(on.err)}</div>`) : on ? sec('Online (Open Food Facts)', add(on) || '<div class="empty">No matches</div>') : '')
    + `<button class="tint wide" onclick="askAI()" ${FS.aiBusy ? 'disabled' : ''}>${ic('spark')}${FS.aiBusy ? 'Estimating…' : `Ask the AI: “${esc(FS.q.slice(0, 40))}”`}</button>`;
}
async function askAI() {
  const q = FS.q.trim(); if (!q || FS.aiBusy) return; FS.aiBusy = true; drawResults();
  try { const items = await aiFoods(q); FS.ai = items; if (items.length === 1) amountSheet(items[0]); else if (!items.length) toast("The AI couldn't work that out. Add more detail.", 4, 'bad'); }
  catch (e) { toast(e.message, 5, 'bad'); }
  FS.aiBusy = false; drawResults();
}
const pickFood = i => FS.list[i] && amountSheet(FS.list[i]);
let AF = null; // food in the amount sheet
function amountSheet(food) {
  AF = food; const sv = food.servings || [], meal = mealNow();
  const units = [['g', 1, 'g'], ['oz', 28.35, 'oz'], ...sv.map((s, i) => ['s' + i, s[1], s[0]])];
  const dot = scoreDot(food);
  modal(`<div class="hrow"><h3>${esc(food.name)}</h3>${dot ? `<button class="plain dotbtn" aria-label="Health score" onclick="productSheet(AF)">${dot}</button>` : ''}</div><p class="meta">${[food.brand, SRC[food.src], food.code ? 'Barcode ' + food.code : ''].filter(Boolean).map(esc).join(' · ')}</p>
    <div class="row"><input id="amt" type="number" inputmode="decimal" value="${sv.length ? 1 : 100}" oninput="amtPreview()"><select id="amtu" onchange="amtPreview()">${units.map(([v, g, l], i) => `<option value="${g}"${(sv.length ? i === 2 : i === 0) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
    <div class="amtp num" id="amtp"></div>
    ${chipsOf('ameal', Object.entries(MEALS), meal)}
    <button class="mag wide" onclick="addFromSheet()">${ic('plus')}Add</button>
    <div class="row"><button class="ghost grow" onclick="editFood()">Edit numbers</button><button class="ghost grow" onclick="favFood()">${food.fav ? 'Unfavorite' : 'Favorite'}</button></div>`);
  amtPreview();
}
const amtGrams = () => (+$('#amt')?.value || 0) * (+$('#amtu')?.value || 1);
function amtPreview() { const n = nutrFor(AF, amtGrams()), el = $('#amtp'); if (el) el.innerHTML = `<b>${n.kcal}</b> kcal · P <b>${n.p}</b> · C <b>${n.c}</b> · F <b>${n.f}</b> <span class="dim">(${Math.round(amtGrams())} g)</span>`; }
function addFromSheet() {
  const g = amtGrams(); if (!(g > 0)) return toast('Enter an amount', 2, 'bad');
  const id = saveFood(AF); addMeal(id, g, chipVal('ameal')); closeModal();
  FS = { q: '', list: [], online: null, ai: null, t: null }; render(); Sfx.play('success'); haptic('success'); toast(`Added ${S.meals.at(-1).kcal} kcal`, 2, 'ok');
}
function favFood() { AF.fav = !AF.fav; AF.id = saveFood(AF); S.foods[AF.id].last ||= now(); save(); amountSheet(S.foods[AF.id]); }
function editFood() {
  const n = AF.n, fld = (k, l) => `<label class="grow">${l}<input id="ef-${k}" type="number" inputmode="decimal" value="${n[k] ?? 0}"></label>`;
  modal(`<h3>Edit food</h3><label>Name<input id="ef-name" value="${esc(AF.name)}"></label><p class="dim small">Per 100 g</p>
    <div class="row">${fld('kcal', 'Calories')}${fld('p', 'Protein')}</div><div class="row">${fld('c', 'Carbs')}${fld('f', 'Fat')}${fld('fiber', 'Fiber')}</div>
    <button class="mag wide" onclick="saveEditFood()">Save</button><button class="ghost wide" onclick="amountSheet(AF)">Back</button>`);
}
function saveEditFood() {
  const n = { ...AF.n }; for (const k of ['kcal', 'p', 'c', 'f', 'fiber']) n[k] = Math.max(0, +$('#ef-' + k).value || 0);
  const id = saveFood({ ...AF, name: $('#ef-name').value.trim() || AF.name, n, edited: true }); amountSheet(S.foods[id]); toast('Saved to My Foods', 2, 'ok');
}

// ---------- barcode scanner (zxing-wasm, loaded on first use) ----------
const SCAN_FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE'];
let zxP = null, SC = null;
function loadZXing() {
  return zxP ||= new Promise((res, rej) => {
    if (window.ZXingWASM) return res();
    const s = document.createElement('script'); s.src = 'lib/zxing-reader.js'; s.onload = res; s.onerror = () => rej(Error('Could not load the scanner')); document.head.append(s);
  }).then(() => ZXingWASM.prepareZXingModule({ overrides: { locateFile: (p, pre) => p.endsWith('.wasm') ? 'lib/' + p : pre + p } }))
    .catch(e => { zxP = null; throw e; });
}
async function openScanner() {
  modal(`<div class="scanner"><video id="scv" playsinline muted autoplay></video><i class="sframe"></i></div><p class="center dim small" id="scmsg">Point the camera at the barcode</p>
    <div class="row"><input id="sccode" inputmode="numeric" placeholder="Or type the barcode number" onkeydown="if(event.key==='Enter')onBarcode(this.value)"><button class="ghost" onclick="onBarcode($('#sccode').value)">Look up</button></div>
    <button class="ghost wide" onclick="closeScanner()">Cancel</button>`, { lock: true });
  try {
    const [stream] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false }), loadZXing()]);
    const v = $('#scv'); if (!v) return stream.getTracks().forEach(t => t.stop()); // sheet closed while the camera started
    v.srcObject = stream; await v.play().catch(() => {});
    SC = { stream, busy: false, timer: setInterval(scanFrame, 300) };
  } catch (e) { const m = $('#scmsg'); if (m) m.textContent = e.name === 'NotAllowedError' ? 'Camera blocked. Allow the camera for this site in Safari settings, or type the number.' : `${e.message || 'Camera not available'}. Type the number instead.`; }
}
function stopScan() { if (!SC) return; clearInterval(SC.timer); SC.stream.getTracks().forEach(t => t.stop()); SC = null; }
function closeScanner() { stopScan(); closeModal(); }
async function scanFrame() {
  const v = $('#scv'); if (!SC || SC.busy) return; if (!v) return stopScan(); if (!v.videoWidth) return;
  SC.busy = true;
  try {
    const c = scanFrame.c ||= document.createElement('canvas'), k = Math.min(1, 960 / v.videoWidth); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, c.width, c.height);
    const hit = (await ZXingWASM.readBarcodes(x.getImageData(0, 0, c.width, c.height), { formats: SCAN_FORMATS, tryHarder: true, maxNumberOfSymbols: 1 })).find(r => r.isValid && r.text);
    if (hit) { haptic('success'); Sfx.play('success'); stopScan(); return onBarcode(hit.text); }
  } catch {}
  if (SC) SC.busy = false;
}
async function onBarcode(code) {
  code = String(code || '').replace(/\D/g, ''); if (code.length < 6) return toast('That barcode looks too short', 3, 'bad');
  stopScan();
  const alt = code.length === 12 ? '0' + code : code.length === 13 && code[0] === '0' ? code.slice(1) : '';
  const mine = Object.values(S.foods).find(f => f.code === code || (alt && f.code === alt)); if (mine) { addScan(mine.code); return productSheet(mine); }
  modal(`<div class="center"><div class="badge">${ic('scan')}</div><h3>Looking it up…</h3><p class="dim small num">${code}</p></div>`, { lock: true });
  let f = null, err = '';
  try { f = await offProduct(code); } catch (e) { err = e.message; }
  if (f) { const id = saveFood(f); addScan(code); return productSheet(id); }
  modal(`<div class="center"><div class="badge">${ic('scan')}</div><h3>${err ? 'Couldn’t look it up' : 'Not in the database yet'}</h3><p class="dim">${err ? esc(err) + ' ' : ''}Snap the nutrition label and the AI will read it. Cooped remembers it next time.</p></div>
    <button class="mag wide" onclick="snapLabel('${code}')">${ic('camera')}Snap the nutrition label</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`);
}
async function snapLabel(code) {
  let img; try { img = await takePhoto(1400); } catch (e) { return toast(e.message, 5, 'bad'); }
  modal(`<div class="center"><div class="badge">${ic('camera')}</div><h3>Reading the label…</h3></div>`, { lock: true });
  try { const id = saveFood(await labelFood(img, code)); addScan(code); productSheet(id); }
  catch (e) { modal(`<div class="center"><h3>Couldn’t read it</h3><p class="dim">${esc(e.message)}</p></div><button class="mag wide" onclick="snapLabel('${code}')">${ic('camera')}Try again</button><button class="ghost wide" onclick="closeModal()">Cancel</button>`); }
}

// ---------- Fitness tab ----------
function weightChart(tr) {
  const pts = tr.slice(-30); if (pts.length < 2) return '';
  const all = pts.flatMap(p => [p.kg, p.t]), lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1, X = i => 4 + i / (pts.length - 1) * 292, Y = v => 66 - (v - lo) / span * 58;
  return `<svg class="wchart" viewBox="0 0 300 72" aria-hidden="true">${pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.kg)}" r="2"/>`).join('')}<polyline points="${pts.map((p, i) => `${X(i)},${Y(p.t)}`).join(' ')}"/></svg>`;
}
// Energy balance line over the tracking model's ± band, last 30 days.
function burnChart(ser) {
  if (ser.length < 2) return '';
  const all = ser.flatMap(p => [p.e1, p.e2 - p.sd, p.e2 + p.sd]), lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1, X = i => 4 + i / (ser.length - 1) * 292, Y = v => 66 - (v - lo) / span * 58;
  const band = [...ser.map((p, i) => `${X(i)},${Y(p.e2 + p.sd)}`), ...ser.map((p, i) => `${X(i)},${Y(p.e2 - p.sd)}`).reverse()].join(' ');
  return `<svg class="bchart" viewBox="0 0 300 72" aria-hidden="true"><polygon class="band" points="${band}"/><polyline points="${ser.map((p, i) => `${X(i)},${Y(p.e1)}`).join(' ')}"/></svg>`;
}
function fitV() {
  const F = S.fit; if (!ADDS && F.setup) loadAdditives().then(drawResults).catch(() => {}); // score dots need additive risks
  if (!F.setup) return `<header class="top"><h1>Fitness</h1></header>
    <button class="empty cta" onclick="fitSetup()">${ic('plus')}Set up your goal<span class="meta">Calories and macros for what you want: lose fat, maintain, gain, or eat healthier.</span></button>
    <p class="foot">Log food from a big food database, by barcode, or just describe it to the AI.</p>`;
  const T = F.targets, d = dayTotals(dayKey()), left = T.kcal - Math.round(d.kcal), tr = trend(S.weights), rate = weekRate(S.weights), today = S.meals.filter(m => m.day === dayKey());
  const bar = (l, v, t) => `<div class="mbar"><span>${l}</span><div class="bar ${v > t * 1.05 && l !== 'Protein' && l !== 'Fiber' ? 'over' : ''}"><i style="width:${Math.min(100, t ? v / t * 100 : 0)}%"></i></div><b class="num">${Math.round(v)}<small>/${t}g</small></b></div>`;
  const healthy = F.goal === 'healthy';
  return `<header class="top"><div><p class="eyebrow">${esc(GOALS[F.goal])}</p><h1>Fitness</h1></div></header>
  <section class="hero"><div class="ringwrap" role="button" aria-label="Edit targets" onclick="editTargets()">${ring(d.kcal / T.kcal * 100)}<div class="ringlbl"><b class="num">${Math.abs(left)}</b><span>${left >= 0 ? 'kcal left' : 'kcal over'}</span></div></div>
    <div class="kvs fbars">${healthy ? bar('Protein', d.p, T.p) + bar('Fiber', d.fiber, T.fiber) + bar('Carbs', d.c, T.c) + bar('Fat', d.f, T.f) : bar('Protein', d.p, T.p) + bar('Carbs', d.c, T.c) + bar('Fat', d.f, T.f) + bar('Fiber', d.fiber, T.fiber)}</div></section>
  ${checkinDue() ? `<button class="banner" onclick="checkinSheet()"><span><b>Weekly check-in ready</b><span class="meta">See what you burned and your new targets</span></span>${ic('chev')}</button>` : ''}
  <div class="group pad"><div class="row"><input id="fq" placeholder="Search foods or describe a meal" autocomplete="off" value="${esc(FS.q)}" oninput="foodSearch(this.value)"><button class="tint add" aria-label="Photo of a meal" onclick="mealPhoto()">${ic('camera')}</button><button class="mag add" aria-label="Scan a barcode" onclick="openScanner()">${ic('scan')}</button></div>${S.scans.length ? `<button class="link" onclick="scansSheet()">${ic('clock')}Scan history</button>` : ''}</div>
  <div id="fres">${resultsHTML()}</div>
  ${Object.entries(MEALS).map(([k, l]) => { const ms = today.filter(m => m.meal === k); return ms.length ? `<div class="sec"><span>${l}</span><span class="num dim">${ms.reduce((a, m) => a + m.kcal, 0)} kcal</span></div><div class="group">${ms.map(m => `<div class="item" data-meal="${m.id}"><span class="main">${esc(m.name)}<span class="meta">${m.g} g · ${m.kcal} kcal · P ${m.p} · C ${m.c} · F ${m.f}</span></span><span class="acts"><button class="icon" aria-label="Remove ${esc(m.name)}" onclick="delMeal('${m.id}')">${ic('trash')}</button></span></div>`).join('')}</div>` : ''; }).join('')}
  ${today.length ? `<p class="foot"><button class="link" onclick="toggleIncomplete(dayKey())">${F.incomplete[dayKey()] ? 'Day marked not complete · Undo' : 'Mark day not complete'}</button></p>` : '<p class="foot">Nothing logged today. Search, scan a barcode, or describe what you ate.</p>'}
  <div class="sec"><span>Weight</span><button class="link" onclick="weightSheet()">${ic('plus')}Log</button></div>
  <div class="group pad">${tr.length ? `<div class="hrow"><span><b class="num">${fmtW(tr.at(-1).t)}</b> <span class="dim">trend</span></span><span class="meta">${tr.length > 1 ? `${rate <= 0 ? '↓' : '↑'} ${r1(Math.abs(fromKg(rate)))} ${wUnit()}/week` : 'Log a few days to see your trend'}</span></div>${weightChart(tr)}<p class="meta">Last weigh-in ${fmtW(tr.at(-1).kg)}</p>` : '<p class="dim">Log your weight most mornings. The trend smooths out water weight.</p>'}</div>
  ${burnHTML()}
  <div class="sec"><span>Goal</span><button class="link" onclick="fitSetup()">Edit</button></div>
  <div class="group pad"><div class="hrow"><span>${esc(GOALS[F.goal])}${F.rateKg && (F.goal === 'lose' || F.goal === 'gain') ? ` · ${r1(fromKg(F.rateKg))} ${wUnit()}/week` : ''}</span><button class="link" onclick="editTargets()">Targets</button></div>
    <p class="meta">${T.kcal} kcal · P ${T.p} g · C ${T.c} g · F ${T.f} g · Fiber ${T.fiber} g${F.manual ? ' · custom' : ''}</p></div>`;
}

function burnHTML() {
  const A = adaptData(), ks = kalman(A), k = burnNow(A);
  return `<div class="sec"><span>Calories burned</span>${k.enough ? '<button class="link" onclick="checkinSheet()">Check-in</button>' : ''}</div>
  <div class="group pad"><div class="hrow"><span><b class="num">${r10(k.burn).toLocaleString()}</b> kcal/day <span class="dim">± ${r10(k.sd)}</span></span><span class="meta">${k.engine === 'filter' ? 'Tracking model' : 'Energy balance'}</span></div>
    ${A.tr.length ? burnChart(burnSeries(A, Math.min(30, daysBetween(A.tr[0].day, A.today) + 1), ks)) : ''}<p class="meta">${k.enough ? 'From what you logged and your weight trend.' : esc(k.missing) + '. Until then this is the formula estimate.'}</p></div>`;
}
function fitCard() {
  const T = S.fit.targets, d = dayTotals(dayKey()), left = T.kcal - Math.round(d.kcal);
  return `<button class="banner" onclick="go('fitness')"><span><b class="num">${Math.abs(left)} kcal ${left >= 0 ? 'left' : 'over'}</b><span class="meta">Protein ${Math.round(d.p)}/${T.p} g · ${checkinDue() ? 'Check-in ready' : S.meals.filter(m => m.day === dayKey()).length ? 'Tap to log more' : 'Log your first meal'}</span></span>${ic('chev')}</button>`;
}

// ================= init =================
$('#fab').innerHTML = `<span class="lk">${ic('lock')}</span><b>Lock in</b>`;
$('#tabs').insertAdjacentHTML('beforeend', '<i class="ind"></i>');
document.body.insertAdjacentHTML('beforeend', '<div id="topbar"><b></b></div>');
addEventListener('scroll', () => { const tb = $('#topbar'); tb.classList.toggle('show', scrollY > 70 && tab !== 'gate' && tab !== 'task'); tb.firstChild.textContent = { home: 'Cooped', tasks: 'Tasks', fitness: 'Fitness', stats: 'Stats', settings: 'Settings' }[tab] || ''; }, { passive: true });
document.documentElement.classList.toggle('calm', !!S.settings.calm); if (S.settings.calm) Veins.still(true);
document.body.classList.add('boot'); setTimeout(() => document.body.classList.remove('boot'), 1700);
document.querySelectorAll('#tabs button').forEach(b => { b.innerHTML = ic(b.dataset.tab) + '<span>' + b.textContent.replace(/[^A-Za-z]/g, '') + '</span>'; });
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { if (tab === 'gate') cancelGate(); TC = null; go(b.dataset.tab); });
setInterval(() => {
  let exp = false;
  document.querySelectorAll('[data-until]').forEach(el => {
    const ms = +el.dataset.until - now(); roll(el, clock(ms)); if (ms <= 0) exp = true;
    const live = el.closest('.live'); if (live) { live.classList.toggle('low', ms < 120000); if (ms <= 0 && !live.dataset.done) { live.dataset.done = 1; Sfx.play('lock'); haptic('warn'); } }
  });
  document.querySelectorAll('[data-rs]').forEach(c => { const st = +c.dataset.rs, u = +c.dataset.ru; c.setAttribute('stroke-dashoffset', +c.dataset.c * (1 - Math.max(0, (u - now()) / (u - st)))); });
  if (exp && $('#modal').hidden && !(tab === 'gate' && G?.phase === 'chat')) render();
}, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#modal').hidden && tab !== 'gate') render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const q = new URLSearchParams(location.search).get('gate');
if (q) { history.replaceState(null, '', location.pathname); startGate(q); }
else { render(); if (!S.profile.onboarded) onboard(0); }
