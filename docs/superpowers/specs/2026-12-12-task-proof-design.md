# Task proof: fairer judge, proof chat, live tasks

## Why
Some real tasks can't be proven today. A gym workout with before/after photos failed because the photo judge is told the two photos must show "a clear, real improvement", which a workout never shows. Video proof only fits short rep sets (one clip, max 3 min). Coop wants to be able to (a) argue a failed proof with the AI and give it what it asks for, and (b) prove long tasks while doing them, not with one picture at the end.

## Goals
1. **Fair judge.** Workouts and other "effort, not result" tasks pass on believable evidence. Thin but believable proof gets fewer minutes instead of a fail.
2. **Proof chat.** Any task can be talked through with the AI. On a failed proof, "Talk to the AI" opens a chat that knows what was sent and why it failed; the AI asks for specific extra proof, judges it, and can award minutes.
3. **Live tasks.** A new proof type, **Live**. Tap **Start**, the AI says what proof it wants (start photo, one or more check-ins, finish photo), the app records real timestamps, and the AI pays by verified time and effort.

## Non-goals
Apple Health sync, gym location check, time-lapse proof, trust levels, honor claims, push notifications, fitness/nutrition features, changes to the gatekeeper's challenges.

## Anti-goals
- Words alone must never earn minutes. Every award needs at least one proof the AI accepted in that chat.
- No photos stored long-term in localStorage (5 MB limit, would break saving). Only text descriptions are kept.
- Don't break existing tasks, data (`coopsclinch.v1`), or the quick Photo/Video/Screen prove flow.

## Constraints
- iPhone Safari, not installed as a web app: no notifications. Check-ins can only happen when Coop opens the app; the task row shows when one is due.
- Gemini free tier: each chat turn with a photo is one vision request (Flash, low daily limit). Keep chats short; text-only turns use Flash-Lite.
- Single `app.js`, global functions, inline `onclick`, template strings: follow that style.

## Approaches considered
1. Fix the judge only: small, but no way to argue or prove long tasks.
2. Proof chat on top of the fixed judge: fixes arguing, still one-shot for long tasks.
3. **Chosen:** fixed judge + proof chat + live tasks, all sharing one task-chat screen. Coop picked this.

## Design

### 1. Judge fix (`verify()`)
- Before/after prompt branches on category: for `gym`/`health` (or workout-sounding titles, existing `isMove`), the photos are the start and end of a session; same place + time between them (app-recorded, from `t.beforeAt`) + signs of effort = pass. No "improvement" needed. Other categories keep the improvement rule.
- A photo of a watch or phone **workout summary** (today's date, duration/calories) is accepted as proof for workouts, even though it's a screen.
- All photo checks: if evidence is believable but thin, pass with reduced minutes rather than fail.

### 2. Task chat screen
- New full-screen view `task` (like the gate view, not in the tab bar). Reuses gate chat styles: messages, typing dots, composer, offer cards.
- Opened by: tapping a task's title; **Talk to the AI** on the fail sheet; **Start** / **Check in** / **Finish** on Live tasks.
- Header: task title, category, and for Live tasks the elapsed timer.
- Composer: text input + **camera** button (live photo, same `takePhoto`). A **screenshot** button picks from the library (no `capture`) for watch/app summaries, accepted only if the file is under 10 minutes old.
- Chat history is saved on the task (`t.chat`, text only) so leaving Safari mid-workout and coming back keeps it. Capped at the last 30 messages.

### 3. AI in the task chat
One `gem()` call per turn. Vision model when the turn includes a photo, chat model otherwise. Only the newest photo is sent as an image; older ones are replaced by the AI's own one-line description of them (`saw`), stored in the history as `(Photo 5:02 PM: squat rack, user holding 2 fingers)`.

System prompt gets: the task, category, strictness, persona voice, app-recorded timestamps (start, each proof, now), proofs accepted so far, the failed verdict if opened from a fail, and the rules: be fair, ask for specific proof, include a random check gesture in photo requests, never award on words alone, pay by verified effort (same scale as today, max 60).

Response schema: `{ reply, saw, proofOk, action: talk | request | checkin | award, ask, checkInMin, minutes }`.
- `request`: shows a proof card ("Show the weight on the bar with 3 fingers up") with a camera button.
- `checkin`: Live only; sets the next check-in time (5-60 min). Row shows "Check-in in 12m" / "Check-in due".
- `award`: shows the award card; tapping it completes the task. **Code backstop:** ignored unless at least one proof in this chat had `proofOk: true`; minutes clamped 1-60.

### 4. Live tasks
- Composer proof chips become Photo / Video / Screen / **Live**. Picking the Gym category now selects Live instead of Video (`chipPick`); Coop can still tap Video for a quick rep set.
- Task state: `t.live = { start, due, proofs: [{ t, ok }] }`.
- Row buttons: not started → **Start**; started → **Check in** (highlighted when due) and **Finish**. Elapsed time shows in the meta line.
- Start opens the chat with a hidden "(Starting now.)"; the AI asks for a start photo and says how many check-ins it wants. Finish opens the chat with "(I'm done.)"; the AI asks for a finish photo, then awards.
- Live tasks are only completed through the chat; swipe-right opens the chat instead of the camera.

### 5. Completing a task
Extract the success half of `proveTask()` into `completeTask(t, minutes, feedback, img)` (bank, log, repeat handling, streak milestone, reward sheet, collapse row). `proveTask` and the task chat both call it. `t.chat` and `t.live` are cleared on completion (repeating tasks start fresh next time).

## Left to the builder
Exact copy, styling details within the existing design rules (magenta for prove/start buttons, lime for progress), message cap tuning, test layout (Playwright with Gemini mocked, as in the handoff).
