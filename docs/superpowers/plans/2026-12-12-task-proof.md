# Task Proof (fair judge, proof chat, live tasks) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make hard-to-prove tasks provable: a fairer photo judge, a per-task chat with the AI that can request and judge proof, and Live tasks proven with start/check-in/finish photos.

**Architecture:** All in `app.js`, following its style (globals, template strings, inline `onclick`). A new full-screen view `task` (like `gate`) renders the chat stored on the task (`t.chat`, text only). One `taskTurn()` calls `gem()` with a structured schema; a code backstop gates awards. `completeTask()` is extracted from `proveTask()` and shared.

**Tech Stack:** Plain JS PWA, Gemini via existing `gem()`, localStorage `coopsclinch.v1`.

**Spec:** `docs/superpowers/specs/2026-12-12-task-proof-design.md`

## Global Constraints
- Never rename localStorage key `coopsclinch.v1`; new task fields are optional (`t.chat`, `t.live`, `t.beforeAt`) so old data loads.
- No images stored in `t.chat`; only text. Chat capped at last 30 messages.
- Award requires at least one `proofOk: true` in the current chat; minutes clamped 1-60.
- Magenta (`mag`) for prove/start/check-in buttons; follow existing classes (`msg`, `offer`, `composer`, `chip`).
- Bump `sw.js` cache to `cooped-v21`.

## Review Focus
1. AI returns `award` before any accepted proof → no minutes, chat says proof is needed. (Task 3 check)
2. Coop leaves Safari mid-Live-task and reopens → chat, start time and due check-in persist. (Task 4 check)
3. Repeating task completed via chat → `doneDay` set, `chat`/`live` cleared, appears fresh tomorrow. (Task 2 check)
4. Gemini error (no key, limit) mid-chat → error bubble, composer still usable, nothing lost. (Task 3 check)
5. Screenshot file older than 10 minutes → rejected with a toast. (Task 3 check)

Testing: no test runner in the repo. Each task ends with an assert-based self-check run in the browser pane (`python -m http.server 8123`, page `http://localhost:8123/`) via JS injected through the browser tool, with `gem` and `takePhoto` replaced by stubs (`window.gem = async (...) => ({...})` works because they are global function declarations). The checks are kept in `tests/taskproof-check.js` so they can be re-run.

---

### Task 1: Fair judge + Live proof type

**Files:** Modify `app.js`: `verify()` (~246), `takeBefore()` (~357), `addTask()` (~350), `chipPick()` (~594), `tasksV()` proof chips (~908), `taskRow()` meta (~860). Create `tests/taskproof-check.js`.

**Interfaces:** Produces `verify(task, after, before, cat, mins)` (new optional `mins` = minutes between before and after); task field `beforeAt: number`; proof value `'live'`.

- [ ] Step 1: In `tests/taskproof-check.js` write `checkJudge()`: stub `gem` to capture `sys`; call `verify('Gym workout', 'data:image/jpeg;base64,AA', 'data:image/jpeg;base64,AA', 'gym', 62)`; assert `sys` contains `start and end` and `62 minutes` and does not contain `clear, real improvement`; call with cat `'chores'` and assert it does contain `clear, real improvement`; assert both contain `workout summary` handling and `reduced minutes`. Also: simulate `chipPick` on the gym chip in the tasks view and assert `#tproof .on` has `data-v="live"`.
- [ ] Step 2: Run in browser; expect FAIL.
- [ ] Step 3: Implement. `verify` branches on `cat === 'gym' || cat === 'health' || isMove(task)` when `before` is set: the two photos are the start and end of a session, same place, `${mins} minutes` apart (app-recorded), signs of effort → pass, no improvement needed. All photo checks: a photo of a watch/phone workout summary dated today is valid workout proof; believable-but-thin proof passes with reduced minutes. `takeBefore` sets `t.beforeAt = now()`; `proveTask` passes `Math.round((now()-t.beforeAt)/MIN)`. Add `Live` chip (`ic('target')`) to `#tproof`; `chipPick` maps gym → `'live'`; `addTask` keeps `proof:'live'` (skip the DIGITAL override for it); meta shows `Live` for live tasks.
- [ ] Step 4: Re-run; expect PASS.
- [ ] Step 5: Commit `feat(tasks): fair workout judge and Live proof type`.

### Task 2: Extract `completeTask`

**Files:** Modify `app.js` `proveTask()` (~362-377).

**Interfaces:** Produces `completeTask(t, minutes, feedback, img)` → void. Does bank, log, repeat (`done` or `doneDay`), `doneAt`, `reward`, clears `before`, `beforeAt`, `chat`, `live`, streak milestone, reward sheet, `collapseRow`.

- [ ] Step 1: Add `checkComplete()`: create a daily repeating task with `chat:[{role:'user',text:'x'}]`, `live:{start:1}`; call `completeTask(t, 15, 'ok', null)`; assert `S.bank` grew by 15, `t.doneDay === dayKey()`, `t.chat` and `t.live` are undefined/null, last `S.log` entry reward 15; minutes 999 → clamped to 60.
- [ ] Step 2: Run; FAIL (not defined).
- [ ] Step 3: Move the success half of `proveTask` into `completeTask`; `proveTask` calls it.
- [ ] Step 4: Run `checkJudge` + `checkComplete`; PASS. Manually prove a normal photo task with stubbed `gem` → reward sheet still shows.
- [ ] Step 5: Commit `refactor(tasks): share completeTask`.

### Task 3: Task chat view and AI turn

**Files:** Modify `app.js`: new section `// ---------- task chat ----------` after screen proof; `render()` view map; init tab-click handler (leaving chat); `taskRow()` title tap. Modify `style.css`: only if new bits need it (`.msg.img`, header timer).

**Interfaces:**
- State: `TC = null | { id, busy, card, seen }` (global, like `G`). Persisted: `t.chat = [{ role:'user'|'model', text, hidden? , err? }]`.
- `openTaskChat(id, opener?: string)`: sets `tab='task'`, `TC`; if `opener`, pushes it as hidden user msg and calls `taskTurn()`.
- `taskSend(text?)`, `taskPhoto(kind: 'cam'|'shot')`, `taskTurn(img?)`, `taskAward()`, `closeTaskChat()`, `taskV()`.
- `pickShot()`: library file input (no `capture`), rejects `now()-lastModified > 10*MIN` with `Error('Screenshot must be from the last 10 minutes.')`, returns `shrink(f, 1024)`. Add `<input type="file" id="shot" accept="image/*" hidden>` to `index.html`.
- Schema: `{ reply: STRING, saw: STRING, proofOk: BOOLEAN, action: talk|request|checkin|award, ask: STRING, checkInMin: INTEGER, minutes: INTEGER }`, required `reply, action`.

- [ ] Step 1: Add `checkChat()`:
  - stub `gem` → `{reply:'Show it', action:'award', minutes:30}`; open chat on a task, send text; assert no award card (`TC.card` null or not award), `S.bank` unchanged, a model message exists.
  - stub `takePhoto` → fake data URL, `gem` → `{reply:'Nice', saw:'squat rack', proofOk:true, action:'award', minutes:90}`; call `taskPhoto('cam')`; assert `TC.card.type==='award'`, `TC.card.min===60`; `t.chat` has a message containing `squat rack` and no string containing `data:image`.
  - `taskAward()` → bank +60, task done.
  - stub `gem` to throw `Error('AI free limit hit')`; send; assert last message `err:true`, `TC.busy===false`.
  - push 40 messages, save; assert `t.chat.length <= 30`.
  - `pickShot` with a fake file `lastModified = now()-11*MIN` rejects.
- [ ] Step 2: Run; FAIL.
- [ ] Step 3: Implement.
  - `taskTurn(img)`: `gem(contents, sys, schema, !!img)`; contents from non-err `t.chat` messages; if `img`, the last user part gets `imgPart(img)`. System prompt (persona voice, strictness, task title/category/proof, `Started: <time>` and elapsed minutes for Live, accepted proofs count, now) with rules: be fair to real effort; ask for one specific proof at a time and include a random check gesture (`MOVES`) in photo requests; never award on words alone; pay by verified effort, same scale as today, max 60; Live: request a start photo, then set `checkin` 5-60 min, award only after a finish photo.
  - On reply: if `img`, replace the pending user msg text with `(Photo ${time(now())}: ${r.saw || 'photo'})` and if `r.proofOk` push `now()` to `t.live?.proofs` / set `t.proofOk = (t.proofOk||0)+1` for this chat. Card: `award` only if accepted proofs > 0 → `{type:'award', min: clamp(1,60)}`, else drop it and append `(Needs a photo the AI accepts first.)` sys msg; `request` → `{type:'request', ask}`; `checkin` → set `t.live.due = now()+clamp(5,60)*MIN`.
  - `taskV()`: gatehead with persona avatar, task title, Live elapsed (`data-since` not needed: show `fmtM` minutes), chat bubbles (reuse gate markup), request card with camera button, award card (`Claim +Nm` → `taskAward()`), composer with text input, camera button (`taskPhoto('cam')`), screenshot button (`taskPhoto('shot')`), `Back` button → `closeTaskChat()`.
  - `taskAward()` → `completeTask(t, TC.card.min, last model reply, null)`, `TC=null`, `tab='tasks'`.
  - Title tap in `taskRow` → `openTaskChat(id)`.
- [ ] Step 4: Run all checks; PASS.
- [ ] Step 5: Commit `feat(tasks): proof chat with the AI`.

### Task 4: Live task flow + fail-sheet entry

**Files:** Modify `app.js`: `taskRow()` buttons/meta, swipe-right handler (~808), `proveTask()` (live → chat), `scanCheck()` fail sheet (`alt` param from `proveTask`), `sw.js`.

**Interfaces:** Consumes `openTaskChat`. Produces `startLive(id)` (sets `t.live={start:now(),proofs:[]}`, opens chat with `(Starting this task now.)`), Check in → `openTaskChat(id,'(Check-in time.)')`, Finish → `openTaskChat(id,"(I'm done. Asking for the finish check.)")`.

- [ ] Step 1: Add `checkLive()`: add live task; row HTML has `Start`; `startLive(id)` → `t.live.start` set, `tab==='task'`; set `t.live.due = now()-1`, render tasks → row contains `Check in` with due styling and `Finish`; `localStorage` round-trip (`S = load()`) keeps `t.live` and `t.chat`; `proveTask(id)` on a live task opens chat instead of camera; failed photo proof on a normal task shows a `Talk to the AI` button which opens chat with a hidden message containing the verdict feedback.
- [ ] Step 2: Run; FAIL.
- [ ] Step 3: Implement row states (not started → `Start`; started → `Check in` (+ `.due` class when `now() >= t.live.due`) and `Finish`; meta `Live · 23m in · Check-in in 12m|due`), swipe-right on live tasks calls `proveTask` which routes to chat, fail-sheet button via `scanCheck` `alt` (`Talk to the AI` → `openTaskChat(id, '(My proof was rejected: "<feedback>". I want to show more.)')`). Pass the feedback into `alt` by building the button after the verdict: give `scanCheck` an optional `onFailAlt(v)` callback returning HTML instead of the static string.
- [ ] Step 4: Run all checks; PASS. Bump `sw.js` to `cooped-v21`; add `shot` input is in `index.html`.
- [ ] Step 5: Commit `feat(tasks): live tasks with check-ins`.

### Task 5: Docs

- [ ] Update `HANDOFF.md`-equivalent notes: add a "Task proof" bullet to `README.md` "What's inside" and note `cooped-v21`. Commit `docs: task proof`.
