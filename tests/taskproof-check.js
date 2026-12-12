// Browser self-check for task proof (judge, proof chat, live tasks).
// Run on a LOCAL copy only (it wipes app data): serve the folder, open it, then in the console:
//   eval(await (await fetch('tests/taskproof-check.js')).text()); await TP.all()
// gem / takePhoto are stubbed, so no AI key or camera is needed.
window.TP = (() => {
  const ok = (c, m) => { if (!c) throw Error('FAIL: ' + m); };
  const IMG = 'data:image/jpeg;base64,AAAA';
  const task = (id, title, cat, proof, extra = {}) => ({ id, title, cat, repeat: 'none', due: '', ba: false, proof, before: null, done: false, ...extra });
  const row = id => document.querySelector(`#view [data-id="${id}"]`)?.outerHTML || '';
  function fresh() {
    document.documentElement.classList.add('calm'); // reduced(): no animation waits
    closeModal(true); G = null; if (typeof TC !== 'undefined') TC = null;
    S = fill({ settings: { apiKey: 'test' }, profile: { onboarded: true, name: 'T' } }); save();
  }

  async function checkJudge() {
    fresh(); let sys = '';
    window.gem = async (p, s) => { sys = s; return { pass: true, feedback: 'ok', minutes: 10 }; };
    await verify('Gym workout', IMG, IMG, 'gym', 62);
    ok(/start and end/i.test(sys), 'gym prompt treats photos as start and end');
    ok(/62 minutes/.test(sys), 'gym prompt has app-recorded minutes');
    ok(!/clear, real improvement/.test(sys), 'gym prompt has no improvement rule');
    ok(/workout summary/i.test(sys), 'workout summary accepted');
    ok(/reduced minutes/i.test(sys), 'partial credit rule');
    await verify('Clean room', IMG, IMG, 'chores');
    ok(/clear, real improvement/.test(sys), 'chores keep improvement rule');
    ok(/reduced minutes/i.test(sys), 'partial credit for all photo checks');
    // before photo time is recorded and passed through
    S.tasks.push(task('b1', 'Leg day', 'gym', 'photo', { ba: true }));
    window.takePhoto = async () => IMG;
    await takeBefore('b1'); ok(S.tasks[0].beforeAt > 0, 'beforeAt recorded');
    S.tasks[0].beforeAt = now() - 30 * MIN;
    await proveTask('b1'); closeModal(true);
    ok(/30 minutes/.test(sys), 'proveTask passes elapsed minutes');
    tab = 'tasks'; render(); chipPick(document.querySelector('#tcats [data-v="gym"]'));
    ok(document.querySelector('#tproof .on')?.dataset.v === 'live', 'gym category selects Live');
    return 'judge ok';
  }

  async function checkComplete() {
    fresh();
    S.tasks.push(task('r1', 'Stretch', 'health', 'photo', { repeat: 'daily', chat: [{ role: 'user', text: 'x' }], live: { start: 1, proofs: [] } }));
    const t = S.tasks[0];
    completeTask(t, 15, 'ok', null); closeModal(true);
    ok(S.bank === 15, 'bank +15'); ok(t.doneDay === dayKey(), 'repeat sets doneDay');
    ok(!t.chat && !t.live, 'chat and live cleared'); ok(S.log.at(-1).reward === 15, 'logged');
    completeTask(t, 999, 'ok', null); closeModal(true);
    ok(S.log.at(-1).reward === 60, 'minutes clamped to 60');
    return 'complete ok';
  }

  async function checkChat() {
    fresh(); S.tasks.push(task('c1', 'Gym workout', 'gym', 'photo'));
    window.gem = async () => ({ reply: 'Show it', action: 'award', minutes: 30 });
    await openTaskChat('c1'); ok(tab === 'task', 'chat view open');
    await taskSend('I did it trust me');
    ok(TC.card?.type !== 'award', 'no award on words alone'); ok(S.bank === 0, 'bank unchanged');
    ok(S.tasks[0].chat.some(m => m.role === 'model' && !m.err), 'model replied');
    window.takePhoto = async () => IMG;
    window.gem = async (p, s, sc, vision) => { ok(vision === true, 'photo turn uses vision model'); return { reply: 'Nice', saw: 'squat rack', proofOk: true, action: 'award', minutes: 90 }; };
    await taskPhoto('cam');
    ok(TC.card?.type === 'award' && TC.card.min === 60, 'award card, clamped to 60');
    const ch = JSON.stringify(S.tasks[0].chat);
    ok(ch.includes('squat rack'), 'photo description stored'); ok(!ch.includes('data:image'), 'no image stored');
    taskAward(); closeModal(true);
    ok(S.bank === 60 && S.tasks[0].done && tab !== 'task', 'award completes task');
    // AI error keeps the chat usable
    S.tasks.push(task('c2', 'Read', 'school', 'photo'));
    window.gem = async () => { throw Error('AI free limit hit'); };
    await openTaskChat('c2'); await taskSend('hi');
    const t2 = S.tasks.find(t => t.id === 'c2');
    ok(t2.chat.at(-1).err && !TC.busy, 'error bubble, not busy');
    window.gem = async () => ({ reply: 'k', action: 'talk' });
    for (let i = 0; i < 20; i++) await taskSend('m' + i);
    ok(load().tasks.find(t => t.id === 'c2').chat.length <= 30, 'chat capped at 30');
    closeTaskChat();
    let rej = ''; await shotFile({ lastModified: now() - 11 * MIN }).catch(e => rej = e.message);
    ok(/10 minutes/.test(rej), 'old screenshot rejected');
    return 'chat ok';
  }

  async function checkLive() {
    fresh(); S.tasks.push(task('l1', 'Gym session', 'gym', 'live')); save(); tab = 'tasks'; render();
    ok(/Start/.test(row('l1')), 'not started shows Start');
    window.gem = async () => ({ reply: 'Send a start photo with 2 fingers up', action: 'request', ask: 'Start photo, 2 fingers up' });
    await startLive('l1'); const t = S.tasks[0];
    ok(t.live?.start > 0 && tab === 'task', 'started, chat open'); ok(TC.card?.type === 'request', 'request card');
    window.gem = async () => ({ reply: 'Good', saw: 'gym floor', proofOk: true, action: 'checkin', checkInMin: 2 });
    await taskPhoto('cam');
    ok(t.live.proofs.length === 1 && t.live.due > now(), 'proof logged and check-in scheduled');
    closeTaskChat(); t.live.due = now() - 1; save(); render();
    const r = row('l1'); ok(/Check in/.test(r) && /\bdue\b/.test(r), 'due check-in shows Check in'); t.live.due = now() + 5 * MIN; render(); ok(/Finish/.test(row('l1')), 'not due shows Finish');
    S = load(); ok(S.tasks[0].live?.start && S.tasks[0].chat?.length, 'live state and chat survive reload');
    await proveTask('l1'); ok(tab === 'task', 'proving a live task opens the chat'); closeTaskChat();
    // fail sheet offers the chat, carrying the verdict
    S.tasks.push(task('p1', 'Clean desk', 'chores', 'photo'));
    window.takePhoto = async () => IMG; window.gem = async () => ({ pass: false, feedback: 'Desk not visible', minutes: 0 });
    await proveTask('p1');
    const btn = [...document.querySelectorAll('#modal button')].find(b => /Talk to the AI/.test(b.textContent)); ok(btn, 'fail sheet has Talk to the AI');
    window.gem = async () => ({ reply: 'Show the whole desk', action: 'request', ask: 'whole desk' });
    btn.click(); for (let i = 0; i < 50 && (!TC || TC.busy); i++) await sleep(20);
    ok(tab === 'task' && S.tasks.find(t => t.id === 'p1').chat.some(m => m.hidden && m.text.includes('Desk not visible')), 'chat opened with the verdict');
    closeTaskChat();
    return 'live ok';
  }

  async function checkReview() {
    fresh();
    // m0 user, m1 model, ...: one more message trims m0, leaving a model message first
    const chat = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: 'm' + i }));
    S.tasks.push(task('rv', 'Essay', 'school', 'photo', { chat })); save();
    let sent = null; window.gem = async c => { sent = c; return { reply: 'ok', action: 'talk' }; };
    await openTaskChat('rv');
    ok(!document.querySelector('#chat .msg.new'), 'reopening a chat does not replay old messages');
    await taskSend('next');
    ok(sent[0].role === 'user', 'request to the AI starts with a user message after trimming');
    // half-typed text survives a re-render (e.g. coming back to the app), and clears once sent
    $('#tin').value = 'half typed'; render();
    ok($('#tin').value === 'half typed', 'typed text kept across re-render');
    await taskSend(); ok($('#tin').value === '', 'text cleared after sending');
    // no blank top bar while scrolling the chat
    const scrolled = () => { document.body.style.paddingBottom = '2000px'; scrollTo(0, 400); dispatchEvent(new Event('scroll')); const s = $('#topbar').classList.contains('show'); scrollTo(0, 0); document.body.style.paddingBottom = ''; dispatchEvent(new Event('scroll')); return s; };
    ok(!scrolled(), 'no top bar in the task chat');
    closeTaskChat();
    ok(scrolled(), 'control: top bar still shows on the Tasks tab');
    return 'review ok';
  }

  async function all() {
    const out = [];
    for (const f of [checkJudge, checkComplete, checkChat, checkLive, checkReview]) { try { out.push(await f()); } catch (e) { out.push(f.name + ': ' + e.message); } }
    fresh(); tab = 'home'; render(); return out;
  }
  return { checkJudge, checkComplete, checkChat, checkLive, checkReview, all };
})();
