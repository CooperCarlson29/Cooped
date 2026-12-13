# Fitness Phase 3: Adaptive Targets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Estimate what Coop's body burns from his food log and weight trend, and update targets at a weekly check-in that he accepts.

**Architecture:**
- **New code** goes in a new `// ---------- adaptive targets ----------` section of `app.js`, placed before `// ---------- goal setup ----------`.
- **Pure engine functions** take one data object `A` (built from `S` by `adaptData()`), so tests can feed them simulated people.
- **Energy balance (E1)** sets targets. **Kalman filter (E2)** gives the range, the early warning and the accuracy contest.
- **UI** is added to the Fitness tab, the goal sheet and the Home card.

**Tech Stack:** Vanilla JS PWA (`app.js`, `style.css`, `sw.js`). Browser self-check in `tests/fitness-check.js`, run in the browser pane.

**Spec:** `docs/superpowers/specs/2026-12-12-fitness-phase3-design.md`

## Global Constraints
- Compute on the phone, offline, no AI calls.
- 7700 kcal per kg.
- Never rename the localStorage key `coopsclinch.v1`.
- `sw.js` cache → `cooped-v25`.
- Targets change only when Coop taps Accept. One check-in moves kcal by at most ±250. The existing floor (1200 f / 1500 m) always wins.
- Unlogged and not-complete days are excluded, never counted as 0.
- No NaN or blank numbers on any screen, with empty data, one weigh-in, or long gaps.
- No "MacroFactor" name in the app UI.
- Files are CRLF. Edit with the normalize → replace-once → write-CRLF patch scripts used in phases 1 and 2.

## Review Focus
1. **Brand-new user:** set up today, one weigh-in, no meals. The Fitness tab shows the formula burn, the "not enough data" note, and no NaN. Test in Task 4.
2. **lb user:** the check-in says "lose 1.1 lb a week" for rateKg 0.5, not "0.5" in kg. Test in Task 3.
3. **Goal changed since last check-in** (lose → maintain): the suggestion uses the current goal, and the ±250 cap still applies. Test in Task 3.
4. **Existing save made before phase 3** (setup done, no `lastCheck`): it loads with defaults, is not due immediately, and new state isn't shared through `DEF`. Test in Task 3.
5. **A 7-day logging gap with weigh-ins:** E2 moves less than 200 kcal across the gap, and E1 falls back to fewer days without NaN. Test in Task 2.

Each line's test is written into the owning task's Step 1 below.

---

### Task 1: Data plumbing and energy balance (E1)

**Files:**
- Modify: `app.js`. Change `DEF.fit` (line 28), `fill` (line 30), `calcTargets` (lines 1238–1245), and add the new adaptive targets section.
- Test: `tests/fitness-check.js`. Add `sim()`, `checkAdapt()` and an entry in `all()`.

**Interfaces:**
- Produces:
  - `DEF.fit` gains `checkDay: null, lastCheck: null, checks: [], incomplete: {}, engine: 'balance'`.
  - `fill` deep-copies fit: `fit: { ...structuredClone(DEF.fit), ...s.fit }`. Otherwise `checks` and `incomplete` would be shared with `DEF` across `fresh()`.
  - `formulaBurn(fit, kg) → number`: Mifflin-St Jeor BMR × activity, unrounded.
  - `macrosFor(fit, kg, kcal) → {kcal,p,c,f,fiber}`: the macro lines of today's `calcTargets`.
  - `calcTargets(fit, kg, burn = formulaBurn(fit, kg))`. It equals `macrosFor(fit, kg, round(max(floor, burn + sign·rateKg·7700/7)))`. Existing calls are unchanged; `checkMath` must still pass.
  - `adaptData(s = S) → A`, where `A = { fit, today, intake: {day: kcal}, tr: trend(s.weights), wdays: Set<day> }`.
    - `intake` holds only logged days: at least one meal, and not in `fit.incomplete`.
    - `today` is `dayKey()`.
  - `trendOn(A, day) → number|null`: the `t` of the last trend point with `day ≤` the given day; null before the first weigh-in.
  - `addDays(day, n) → day`: a dayKey string, local time.
  - `balanceAt(A, day) → { burn, obs, n, enough, missing, clamped, formula }`.
    - `formula` is `formulaBurn(fit, trendOn(A, day) ?? latest kg)`.
    - All numbers are finite. `burn` is unrounded.

`balanceAt` follows the spec's Engine 1 exactly:
1. Take the most recent logged days within the 28 calendar days ending at `day`, at most 21 of them.
2. `avgIn` is their mean intake. `span` = days between the first and last of them.
3. `rate = (trendOn(last) − trendOn(first)) / span`.
4. `obs = avgIn − rate·7700`, clamped to formula ±35% (set `clamped: true` when it was).
5. `w = min(1, n/21)` and `burn = w·obs + (1−w)·formula`.

- **Not enough data:** fewer than 7 logged days, or no two weigh-in days (from `wdays`) inside the window at least 7 days apart. Then `burn = formula`, `enough = false`, and `missing` is the exact copy `"Log at least 7 days and weigh in twice a week apart"`.

- [ ] **Step 1: Write the failing test `checkAdapt` (E1 part) and the `sim` helper**

`sim(opts)` replaces `S.meals` and `S.weights` with a simulated person. Days run from `days − 1` ago to today.

Options and defaults:
- `days = 56`, `kg0 = 85`
- `burn = i => 2600`, `intake = i => 2100`
- `kcalSd = 200`, `noise = 0.5`, `seed = 1`
- `skip = i => false`: no meal that day, the weigh-in is still logged
- `noWeigh = i => false`

How it works:
- A seeded RNG (mulberry32 with Box-Muller) keeps runs deterministic.
- Each logged day adds one meal: `{ id, t, day, meal: 'lunch', foodId: 'x', name: 'Sim', g: 100, kcal, p: 0, c: 0, f: 0, fiber: 0 }`, with `kcal = round(intake(i) + N(0, kcalSd))`.
- True weight changes by `(kcal − burn(i)) / 7700` each day. Skipped days use `intake(i)` with no noise.
- The weigh-in for day i is `W_i + N(0, noise)`.

```js
async function checkAdapt() {
  fresh(); setUp();
  let b = balanceAt(adaptData(), dayKey());
  ok(!b.enough && b.burn === b.formula && /7 days/.test(b.missing), 'no data: formula + missing note');
  ok(Object.values(b).every(v => typeof v !== 'number' || isFinite(v)), 'no NaN with one weigh-in');
  for (const seed of [1, 2, 3]) {
    sim({ seed }); b = balanceAt(adaptData(), dayKey());
    ok(b.enough && Math.abs(b.burn - 2600) <= 150, `steady E1 near 2600 (seed ${seed}): ${Math.round(b.burn)}`);
  }
  sim({ seed: 1 }); const base = balanceAt(adaptData(), dayKey()).burn;
  S.meals = S.meals.filter(m => ![3, 9, 15].includes(Math.round((now() - m.t) / DAY))); // 3 unlogged days
  ok(Math.abs(balanceAt(adaptData(), dayKey()).burn - base) < 60, 'unlogged days excluded, not zero');
  const d5 = dayKey(now() - 5 * DAY); S.fit.incomplete[d5] = true;
  ok(!(d5 in adaptData().intake), 'not-complete day excluded');
  sim({ days: 5 }); ok(!balanceAt(adaptData(), dayKey()).enough, '5 days is not enough');
  sim({ intake: () => 600, kcalSd: 0 }); b = balanceAt(adaptData(), dayKey());
  ok(b.clamped && b.burn >= b.formula * 0.65 - 1, 'wild numbers clamped to formula ±35%');
  ok(calcTargets(S.fit, 80, 2600).kcal === 2050, 'calcTargets with burn override: 2600 − 550');
  return 'adapt ok';
}
```

The clamped case: 600 kcal logged per day against a 2600 burn makes obs very high, so it hits the +35% limit. The assertion stays valid whichever side gets clamped.

Add `checkAdapt` to `all()` and to the exported object.

- [ ] **Step 2: Run and see it fail**

Run in the browser pane: `eval(await (await fetch('tests/fitness-check.js',{cache:'no-store'})).text()); await FIT.checkAdapt().catch(e=>e.message)`
Expected: `"balanceAt is not defined"`.

- [ ] **Step 3: Implement the Interfaces above in `app.js`**

Also prune `S.fit.incomplete` keys older than 365 days in the prune IIFE (line 38).

- [ ] **Step 4: Reload and run `FIT.all()`**

Reload: `for (const f of ['app.js']) await fetch(f,{cache:'reload'}); location.reload();`
Expected: all checks `ok`, including `math ok` and `adapt ok`.

- [ ] **Step 5: Commit**

`git add app.js tests/fitness-check.js && git commit -m "feat(fitness): calories burned from energy balance"`

### Task 2: Kalman filter (E2), contest and early warning

**Files:**
- Modify: `app.js` (adaptive targets section)
- Test: `tests/fitness-check.js` (extend `checkAdapt`)

**Interfaces:**
- Consumes: `adaptData`, `trendOn`, `addDays`, `balanceAt`, `formulaBurn` from Task 1.
- Produces:
  - `KF = { w0: 1, e0sd: 300, qW: 0.05, qE: 25, R: 0.6, inSd: 0.1, unSd: 800 }`. These are the spec's starting values; sd values are squared where used.
  - `kalman(A) → [{ day, E, sd, W }]`: one entry per calendar day from the first weigh-in to `A.today`. An empty array when there are no weigh-ins.
  - `burnSeries(A, days = 60) → [{ day, e1, e2, sd }]`: the last `days` days, using `balanceAt` per day and `kalman` once.
  - `contest(A) → { n, maeB, maeK }`
  - `burnNow(A = adaptData()) → { e1, e2, sd, engine, burn, enough, missing, clamped, offer: 'filter'|'balance'|null, warn: bool }`
    - `burn` is the active engine's value: `e1` when `fit.engine === 'balance'`, else `e2` (or `e1` if the filter has no data yet).

**`kalman`** keeps state `[W, E]` and a 2×2 covariance P.
- **Start:** `W` = first weigh-in, `P = diag(KF.w0, KF.e0sd²)`, `E = formulaBurn` at that weight.
- **For each later day d:**
  1. **Predict** from day `d−1`'s intake `I`.
     - **Logged:** transition `F = [[1, −1/7700], [0, 1]]`, `W += (I − E)/7700`, and add `(KF.inSd·I/7700)²` to P's W variance.
     - **Unlogged:** `W` unchanged, F is the identity, and add `(KF.unSd/7700)²`.
     - **Both cases:** add `KF.qW²` to the W variance and `KF.qE²` to the E variance.
  2. **Update** when day d has a weigh-in z: `H = [1, 0]`, measurement noise `KF.R²`, using the standard gain.

**`contest`** goes over each day t in the last 42 days with `t + 7 ≤ today`, where both engines have a value at t and trend values exist at t and t+7.
- **Prediction:** `trendOn(t) + (Σ_{d=t}^{t+6} (intake[d] ?? E_t) − 7·E_t) / 7700`, where `E_t` is that engine's value at t.
- **E1 at t** is `balanceAt(A, t).burn`, which already uses only data up to t.
- **E2 at t** is the `kalman` entry for t. The filter is causal, so it also uses only data up to t.
- **Score:** `maeB` and `maeK` are the mean absolute errors against `trendOn(t + 7)`. `n` is the number of days scored.

**`burnNow` flags:**
- **`offer: 'filter'`** when the engine is 'balance', `n ≥ 20` and `maeK ≤ 0.8·maeB`.
- **`offer: 'balance'`** in the reverse case.
- **`warn`** when `|e2 − e1| > 150` on each of the last 7 days of `burnSeries`, and `sd < 200` today.

- [ ] **Step 1: Extend `checkAdapt` with the failing E2 tests**

Insert before `return 'adapt ok'`:
```js
for (const seed of [1, 2, 3]) {
  sim({ seed }); const k = burnNow();
  ok(Math.abs(k.e2 - 2600) <= 150 && k.sd > 0 && k.sd < 300, `steady E2 near 2600 (seed ${seed}): ${Math.round(k.e2)} ± ${Math.round(k.sd)}`);
  ok(!k.warn && k.offer === null, 'steady data: no warning, no switch offer');
}
for (const seed of [1, 2, 3]) {
  sim({ seed, burn: i => i >= 42 ? 2400 : 2600 }); const k = burnNow(), s = burnSeries(adaptData(), 14);
  ok(Math.abs(k.e2 - 2400) <= 120, `E2 follows the drop to 2400 (seed ${seed}): ${Math.round(k.e2)}`);
  ok(k.e2 < k.e1, 'E2 reacts before E1');
  ok(s.every(x => isFinite(x.e1) && isFinite(x.e2) && isFinite(x.sd)), 'series has no NaN');
}
sim({ seed: 1, days: 84, burn: i => i >= 42 ? 2400 : 2600 });
const c = contest(adaptData()); ok(c.n >= 20 && c.maeK <= 0.8 * c.maeB, `filter wins when burn changes: ${c.maeK} vs ${c.maeB}`);
ok(burnNow().offer === 'filter', 'switch offer appears');
sim({ seed: 1, days: 70, burn: i => i >= 42 ? 2350 : 2600 }); ok(burnNow().warn, 'early warning on a burn drop');
sim({ seed: 2, skip: i => i >= 30 && i < 37 }); const ks = kalman(adaptData()), at = d => ks.find(x => x.day === dayKey(now() - d * DAY)).E;
ok(Math.abs(at(19) - at(26)) < 200, '7-day logging gap: E2 moves < 200');
ok(isFinite(balanceAt(adaptData(), dayKey(now() - 20 * DAY)).burn), 'E1 finite right after the gap');
fresh(); setUp(); ok(kalman(adaptData()).length === 1 && isFinite(burnNow().e2), 'one weigh-in: filter starts, no NaN');
```
In `sim`, i counts from the oldest day (i = 0 is `days − 1` days ago). In the gap test (56 days), i = 30…36 are 25–19 days ago, so days 26 and 19 ago bracket the gap.

- [ ] **Step 2: Run and see it fail**

Run: `await FIT.checkAdapt().catch(e=>e.message)`
Expected: `"burnNow is not defined"`.

- [ ] **Step 3: Implement the `kalman`, `burnSeries`, `contest` and `burnNow` interfaces above**

- [ ] **Step 4: Reload and run `FIT.all()`**

Expected: all `ok`.

If a bound fails with the spec's `KF` values:
- First tune only `KF`. The spec calls them starting values; candidates are `qE` 25 → 35 and `R` 0.6 → 0.5.
- Then re-run all three seeds.
- Loosening a test bound is a last resort and must be ledgered as `Ruling:` with the value reached.

- [ ] **Step 5: Commit**

`git add app.js tests/fitness-check.js && git commit -m "feat(fitness): tracking-model second opinion, contest and early warning"`

### Task 3: Weekly check-in

**Files:**
- Modify: `app.js`
  - adaptive targets section
  - `fitSetup` / `saveFitSetup` (lines 1549–1570)
  - `fitV` (line 1711): the check-in card and the diary's not-complete link
  - `fitCard` (line 1733)
- Test: `tests/fitness-check.js`. Add `checkCheckin()` and an entry in `all()`.

**Interfaces:**
- Consumes: `burnNow`, `macrosFor`, `calcTargets` and `trendOn` from Tasks 1–2.
- Produces:
  - `nextCheck(fit) → day`: `addDays(lastCheck, 6)`, then advanced to the first day whose `getDay() === checkDay`. If `lastCheck` is null, it returns null.
  - `checkinDue(fit = S.fit, today = dayKey()) → bool`: `fit.setup && nextCheck(fit) && today >= nextCheck(fit)`.
  - `suggestTargets(fit, kg, burn, cur) → targets`:
    - `raw = max(floor, burn + sign·rateKg·7700/7)`
    - `kcal = max(floor, clamp(raw, cur.kcal − 250, cur.kcal + 250))`
    - returns `macrosFor(fit, kg, round(kcal))`, where kg is the trend weight.
  - `checkinSheet(useFast = false)` renders the check-in modal.
  - `acceptCheckin(useFast)` and `keepCheckin()`. Both push to `fit.checks` (keep the last 52), set `lastCheck = today`, `save()`, `closeModal()` and `render()`.
    - Each history entry is `{ day, burn, sd, engine, from, to, accepted }`.
    - `acceptCheckin` also sets `targets` and `manual = false`.
  - `switchEngine(e)`: sets `fit.engine`, saves, and re-opens `checkinSheet()`.
  - `toggleIncomplete(day)`: toggles `fit.incomplete[day]`, saves and renders.

**Wiring:**
- **Setup:** `saveFitSetup` sets `checkDay` (from a new `fcheck` chip row of Sun–Sat, defaulting to `fit.checkDay ?? today's weekday`), `engine` (from a new `feng` chip row: "Energy balance (steady)" and "Tracking model (faster)"), and `lastCheck ||= today`. In the test object form, missing `v.checkDay` / `v.engine` keep the current values or the defaults.
- **Existing saves:** in the prune IIFE, `if (S.fit.setup && !S.fit.lastCheck) S.fit.lastCheck = dayKey()`. An old save then starts its first week now instead of being due at once. The same goes for `checkDay ??= new Date().getDay()`.

**Check-in sheet copy:**
- Title: `Weekly check-in`.
- Last 7 days: `Logged ${n}/7 days · avg ${kcal} kcal · trend ${±x} ${wUnit()}`.
- Burn: `You burn about ${burn} kcal a day (± ${sd})`, plus `${±change} since last check-in` when there is a previous check.
- Goal: `To ${lose|gain} ${r1(fromKg(rateKg))} ${wUnit()} a week` (or `To maintain`), then `${cur.kcal} → ${new.kcal} kcal` and the macros.
- Buttons: **Accept** (`mag`) and **Keep current** (`ghost`).
- **Manual targets:** the main button is **Keep my custom targets**, and Accept becomes `tint`.
- **Not enough data:** show `missing`, a single **OK** button that calls `keepCheckin()`, and no Accept.
- **Clamped:** `Your numbers look off. Check your logging.`
- **Warn:** `Your burn may be ${dropping|rising} faster than the usual estimate shows (${e2} vs ${e1}).` with buttons **Use the faster estimate this week** (`checkinSheet(true)`) and **Keep the usual one**.
- **Offer 'filter':** `The tracking model has predicted your weight better. Use it for your targets?` with **Switch** (`switchEngine('filter')`). Offer 'balance' uses the mirror copy.
- **History:** a small list of the last 4 `checks` (day, burn, from → to, or `kept`).

**Fitness tab:**
- When `checkinDue()`, a `banner` button `Weekly check-in ready` goes above the search group and calls `checkinSheet()`.
- When today has meals, the diary ends with `<button class="link" onclick="toggleIncomplete(dayKey())">Mark day not complete</button>`. The label reads `Day marked not complete · Undo` when the day is flagged.

**Home card:** when `checkinDue()`, `fitCard`'s meta text becomes `Check-in ready`.

- [ ] **Step 1: Write the failing test `checkCheckin`**

```js
async function checkCheckin() {
  fresh(); setUp(); const T0 = { ...S.fit.targets };
  ok(S.fit.lastCheck === dayKey() && Number.isInteger(S.fit.checkDay) && !checkinDue(), 'setup starts the week, not due today');
  const fit = { ...S.fit, lastCheck: dayKey(now() - 6 * DAY), checkDay: new Date().getDay() };
  ok(checkinDue(fit), 'due on check-in day after 6 days');
  ok(!checkinDue({ ...fit, lastCheck: dayKey(now() - 3 * DAY) }), 'not due within 6 days');
  ok(checkinDue({ ...fit, lastCheck: dayKey(now() - 9 * DAY), checkDay: (new Date().getDay() + 6) % 7 }), 'missed check-in day is still due');
  ok(suggestTargets(S.fit, 80, 2600, { kcal: 2209 }).kcal === 2050, 'burn 2600, lose 0.5 kg → 2050');
  ok(suggestTargets(S.fit, 80, 2600, { kcal: 2600 }).kcal === 2350, '±250 cap');
  ok(suggestTargets({ ...S.fit, sex: 'f' }, 45, 1100, { kcal: 1300 }).kcal === 1200, 'floor wins over cap');
  ok(suggestTargets({ ...S.fit, goal: 'maintain', rateKg: 0 }, 80, 2600, { kcal: 2209 }).kcal === 2459, 'goal changed to maintain: capped +250');
  sim({ seed: 1 }); S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.checkDay = new Date().getDay(); save(); render();
  ok(/Weekly check-in ready/.test($('#view').textContent), 'check-in card on Fitness');
  checkinSheet(); const txt = $('#modal').textContent;
  ok(/You burn about \d/.test(txt) && /lose 1\.1 lb a week/.test(txt) && !/NaN|undefined/.test(txt), 'sheet copy in lb, no NaN: ' + txt.slice(0, 160));
  acceptCheckin(); ok(S.fit.targets.kcal !== T0.kcal && S.fit.checks.length === 1 && S.fit.checks[0].accepted && !checkinDue(), 'accept updates targets, logs, not due');
  S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.manual = true; const Tm = { ...S.fit.targets };
  checkinSheet(); ok(/Keep my custom targets/.test($('#modal').textContent), 'custom targets: keep is the main button');
  keepCheckin(); ok(S.fit.targets.kcal === Tm.kcal && S.fit.manual && S.fit.checks.at(-1).accepted === false, 'keep leaves targets alone');
  fresh(); setUp(); S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.checkDay = new Date().getDay(); checkinSheet();
  ok(/7 days/.test($('#modal').textContent) && !/Accept/.test($('#modal').textContent), 'not enough data: explains, no Accept');
  closeModal(true); fresh(); ok(fill({}).fit.checks !== DEF.fit.checks, 'fit state is not shared with DEF');
  S = fill({ fit: { setup: true, targets: T0, heightCm: 180, age: 30 } }); ok(S.fit.engine === 'balance' && Array.isArray(S.fit.checks), 'old save loads with defaults');
  fresh(); setUp(); sim({ seed: 1 }); render(); toggleIncomplete(dayKey()); ok(S.fit.incomplete[dayKey()] && /Undo/.test($('#view').textContent), 'mark today not complete');
  S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.checkDay = new Date().getDay(); go('home'); ok(/Check-in ready/.test($('#view').textContent), 'Home card says check-in ready');
  go('fitness'); return 'checkin ok';
}
```
The old-save migration in the IIFE runs only at page load, so the test checks the `fill` defaults; the IIFE line is reviewed by reading it.

Add `checkCheckin` to `all()` and to the exported object.

- [ ] **Step 2: Run and see it fail**

Run: `await FIT.checkCheckin().catch(e=>e.message)`
Expected: a FAIL on `setup starts the week`, or `checkinDue is not defined`.

- [ ] **Step 3: Implement the Interfaces and wiring above**

- [ ] **Step 4: Reload and run `FIT.all()` and `TP.all()`**

Expected: every fitness check is `ok`, and `TP.all()` gives 5/5.

- [ ] **Step 5: Commit**

`git add app.js tests/fitness-check.js && git commit -m "feat(fitness): weekly check-in with suggested targets"`

### Task 4: Calories burned section, chart, docs and v25

**Files:**
- Modify:
  - `app.js`: `fitV` (Weight section) and a new `burnChart`
  - `style.css`: `.bchart`
  - `sw.js`: `cooped-v25`
  - `README.md`
  - `C:\Users\lake5\Downloads\HANDOFF.md`
- Test: `tests/fitness-check.js`. Add `checkBurnUI()` and an entry in `all()`.

**Interfaces:**
- Consumes: `burnNow`, `burnSeries` and `adaptData` from Task 2.
- Produces: `burnChart(series) → svg string`.
  - Shape: `viewBox 0 0 300 72`, the same frame as `weightChart`.
  - The filter band is a `<path class="band">` polygon of `e2 ± sd`. The E1 line is a `<polyline>`.
  - It returns `''` when the series has fewer than 2 points.

**Fitness tab:** a new section after Weight.
- Header: `<div class="sec"><span>Calories burned</span></div>`.
- Group content:
  - `<b class="num">${round10(burn)}</b> kcal/day <span class="dim">± ${round10(sd)}</span>`
  - meta: `Energy balance` or `Tracking model`
  - `burnChart(burnSeries(A, 30))`
  - when `!enough`: `<p class="meta">${missing}</p>`
- Compute `burnNow` once per render.

- [ ] **Step 1: Write the failing test `checkBurnUI`**

```js
async function checkBurnUI() {
  fresh(); setUp(); go('fitness'); let t = $('#view').textContent;
  ok(/Calories burned/.test(t) && /7 days/.test(t) && !/NaN|undefined/.test(t), 'new user: formula burn + note, no NaN');
  sim({ seed: 1 }); render(); t = $('#view').textContent;
  ok(/\d,?\d{3} ?kcal\/day/.test(t) && /± \d/.test(t) && $('.bchart polyline') && $('.bchart .band'), 'burn number, range and chart');
  S.fit.engine = 'filter'; render(); ok(/Tracking model/.test($('#view').textContent), 'engine label follows choice');
  return 'burn ui ok';
}
```
Add `checkBurnUI` to `all()` and to the exported object.

- [ ] **Step 2: Run and see it fail**

Run: `await FIT.checkBurnUI().catch(e=>e.message)`
Expected: `FAIL: new user: …`.

- [ ] **Step 3: Implement the section, `burnChart` and the `.bchart` CSS**

- `.bchart` copies `.wchart` sizing.
- The band uses the accent color at about 18% opacity; the line uses the accent color.

- [ ] **Step 4: Bump the cache and update the docs**

- `sw.js`: `cooped-v24` → `cooped-v25`.
- README Fitness section: one line on adaptive targets, covering the weekly check-in, energy balance, the second-opinion tracking model and the not-complete days.
- HANDOFF.md:
  - Change the cache line to `cooped-v25`, next v26.
  - Add a phase 3 bullet naming `balanceAt`, `kalman`/`KF`, `contest`, `burnNow`, `checkinSheet`, the new `S.fit` fields and the ±250 cap.

- [ ] **Step 5: Reload everything and run the full suite**

Reload: `for (const f of ['app.js','style.css','sw.js']) await fetch(f,{cache:'reload'}); location.reload();`
Then run `FIT.all()` and `TP.all()`.
Expected: fitness `math, foods, tab, scan, score, sheet, alt, photo, adapt, checkin, burn ui` all `ok`; `TP.all()` 5/5. The console has no errors from this load.

- [ ] **Step 6: Commit**

`git add app.js style.css sw.js tests/fitness-check.js README.md && git commit -m "feat(fitness): calories burned chart; docs for phase 3 (sw v25)"`
