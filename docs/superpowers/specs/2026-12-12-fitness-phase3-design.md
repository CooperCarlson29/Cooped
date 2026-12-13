# Fitness Phase 3: Adaptive Targets (MacroFactor-style)

## Intent
Coop wants Cooped's calorie targets to learn from him, like MacroFactor. Today the target comes from a formula (Mifflin-St Jeor × activity), which is often 200–400 kcal/day off for a given person. Phase 3 estimates what his body actually burns from his food log and weight trend, and updates targets at a weekly check-in.

Coop asked to copy MacroFactor. On the method, he picked **a combination**: a simple energy-balance estimate sets the targets, and a statistical tracking model (a Kalman filter) runs alongside as a second opinion. The second opinion supplies a confidence range and an early warning, and competes on accuracy. Coop can switch to it if it proves better on his own data.

## Goals
- A daily **calories burned** (expenditure) estimate with a confidence range, shown as a 30-day chart next to the weight trend.
- A **weekly check-in** on a day Coop picks. It shows last week's summary, the burn estimate and the suggested new targets, and Coop taps **Accept** or **Keep current**. Targets never change mid-week or without a tap.
- **Adherence-neutral**, like MacroFactor: the new target is based on burn and goal rate, not on whether he hit last week's target.
- **Unlogged days are excluded**, not counted as zero. A day can be marked **not complete** to exclude a partly logged day.
- **Second opinion:** the filter's range, an early warning when it disagrees, and an automatic accuracy contest with an offer to switch.

## Non-goals
- MacroFactor's calorie shifting (more on chosen days), macro cycling, diet breaks.
- Importing steps or workouts (Apple Health is not reachable from a web app).
- Micronutrient screens (phase 4) and screen-time rewards (phase 5).

## Anti-goals
- Targets that change silently, mid-week, or without Coop's tap.
- Crash-diet swings: one check-in moves calories by at most **±250 kcal**. This is our safety call; MacroFactor smooths instead.
- The filter changing targets before Coop chooses to switch.
- NaN, blanks or wild numbers from gaps, a first week with no data, or a logging mistake.

## Constraints
- Computed on the phone, offline, with no AI calls.
- Uses data that already exists: `S.meals` (daily kcal snapshots), `S.weights`, the `trend()` EWMA (alpha 0.1), and `calcTargets`.
- localStorage key `coopsclinch.v1` is unchanged. `sw.js` → `cooped-v25`.

## Approaches
1. **Energy balance blended with the formula.** Simple, steady and explainable, but slow (1–2 weeks) to react to a real change.
2. Recalculate only at check-in from 2 weeks of data. Jumpy, no daily chart. Rejected.
3. **Statistical tracking model (Kalman filter).** Reacts faster, handles gaps, gives a real confidence range. Hard to tune and to explain.

**Picked: 1 and 3 together, with separate jobs.** 1 sets targets. 3 provides the range, an early warning, and a contest that can lead to a switch, with Coop's yes. Averaging the two was rejected: it would lose the explainability of 1 and still lag.

## Definitions
- **Logged day:** has at least one meal and is not in `S.fit.incomplete`. Other days are unlogged.
- **Formula burn** for a day: Mifflin-St Jeor × activity at that day's trend weight (the `calcTargets` maintenance step without goal adjustment).
- 7700 kcal per kg (≈3500 per lb).

## Engine 1: energy balance (sets targets)
For day D:
1. Take the most recent logged days within the 28 calendar days ending at D, up to 21 of them.
2. `avgIn` = mean kcal of those days.
3. `span` = days from the first to the last of those days.
4. `rate` = (trend at the last day − trend at the first day) / span, in kg per day. It uses the existing `trend()` series, with gaps carried as today.
5. `obs = avgIn − rate × 7700`.
6. Data weight `w = min(1, n / 21)`, where n is the logged day count. `E1 = w·obs + (1 − w)·formula`.
7. **Minimum data:** at least 7 logged days and at least 2 weigh-ins at least 7 days apart within the window. Otherwise `E1 = formula`, and the result is marked "not enough data" with what's missing.
8. **Sanity clamp:** `obs` is limited to formula ±35%. If it was clamped, the check-in says "Your numbers look off. Check your logging" (a likely logging error).

Rounded to 10 kcal for display. The daily series is computed on demand for the chart (not stored).

## Engine 2: Kalman filter (second opinion)
- **State:** true weight W (kg) and burn E (kcal/day), with a 2×2 covariance.
- **Start:** first weigh-in, variance 1 kg²; E = formula, variance 300².
- **Each calendar day:**
  - **Predict, logged day:** `W += (intake − E) / 7700`. Intake error sd is 10% of intake, added to W's variance as `(0.1·intake / 7700)²`.
  - **Predict, unlogged day:** intake is unknown, so assume intake = E (W unchanged) and add `(800 / 7700)²` to W's variance.
  - **Process noise every day:** W `(0.05)²`, E `(25)²` (burn can drift about 25 kcal/day).
  - **Update** on a weigh-in z: measurement noise R = `(0.6 kg)²` (water and scale).
  - Standard linear Kalman equations. The W row of the transition depends on E (−1/7700).
- **Output:** E2 and its sd. The range shown is E2 ± sd, rounded to 10.
- The constants above are starting values, held in one `KF` object so they can be tuned later.

## Contest (which engine predicts better)
- For each past day t with data, each engine predicts the trend weight 7 days later: `trend_t + Σ(intake on logged days in t+1…t+7, unlogged days filled with that engine's E_t) − 7·E_t`, divided by 7700. The error is measured against the actual trend at t+7.
- Each engine is replayed with data up to day t only. It is deterministic and recomputed on demand; nothing is stored.
- **Score:** mean absolute error over the last 42 days of predictions.
- **Switch offer** at check-in, when there are at least 20 scored predictions and the filter's error ≤ 0.8 × energy balance's error: "The tracking model has predicted your weight better. Use it for your targets?" If Coop accepts, `S.fit.engine = 'filter'`. The reverse offer works the same way. The engine can also be changed at any time from the goal sheet.

## Early warning
At check-in, if |E2 − E1| > 150 on each of the last 7 days and the filter's sd < 200, show a warning, for example: "Your burn may be dropping faster than the usual estimate shows (2,480 vs 2,650)". Two buttons: **Use the faster estimate this week** or **Keep the usual one**. This choice affects only this check-in's target.

## Weekly check-in
- **Check-in day:** a weekday chosen in the goal sheet. Default is the weekday setup was done. `S.fit.checkDay` (0–6).
- **Due** when today is the check-in day or later and the last check-in was at least 6 days ago (`S.fit.lastCheck`).
  - A **Weekly check-in** card appears at the top of the Fitness tab.
  - The Home calories card says "Check-in ready".
- **Sheet contents:**
  - Last 7 days: logged days (n/7), average eaten, weight trend change.
  - Burn estimate from the active engine with the filter's range, and the change since last check-in.
  - Goal and rate.
  - Current → suggested targets.
  - Buttons: **Accept** and **Keep current**.
- **Suggested targets:** `calcTargets` with maintenance replaced by the active burn estimate. Goal delta = rateKg × 7700 / 7 (lose −, gain +, maintain or healthy 0), with the existing 1200/1500 floor and macro rules at trend weight. The change from the current kcal target is capped at ±250.
- **Custom targets** (`S.fit.manual`): the sheet shows the suggestion, with **Keep my custom targets** as the main button. Accepting turns `manual` off.
- **Not enough data:** the sheet explains what's missing ("Log at least 7 days and weigh in twice a week apart") and keeps the targets.
- **History:** `S.fit.checks` stores `[{ day, burn, burnRange, engine, from, to, accepted }]`, last 52 entries. Shown as a small list in the sheet.

## Day completeness
In today's diary (and for any past day shown), a small "Mark day not complete" link toggles `S.fit.incomplete[dayKey]`. Not-complete days are excluded from both engines. The flag is pruned with meals (365 days).

## Screens
- **Fitness tab:**
  - The check-in card when due.
  - A new **Calories burned** section below Weight: the current estimate ± range, the engine name in small text, and a 30-day chart (energy balance line with the filter's band).
  - The not-complete link on the diary.
- **Goal sheet:** check-in day picker and engine choice ("Energy balance (steady)" or "Tracking model (faster)").
- **Home card:** "Check-in ready" text when due.

## Data changes
`S.fit` gains:
- `checkDay`
- `lastCheck` (dayKey)
- `checks` (array)
- `incomplete` (map dayKey → true)
- `engine` ('balance' | 'filter')

Existing saves load with defaults through `fill` (deep-merged `fit`).

## Testing (tests/fitness-check.js)
- **Simulation:** a synthetic person with true burn 2600, intake 2100 ± 200, and daily weight noise sd 0.5 kg.
  - After 42 days, E1 and E2 are both within ±150 of 2600.
  - True burn then drops to 2400. Within 14 days E2 is within 120 of 2400, and E2 reacts before E1.
- **Unlogged and not-complete days** are excluded: inserting zero-kcal days doesn't change E1.
- **Not enough data:** with 3 logged days, E1 = formula and the result is flagged.
- **Check-in math:** suggested kcal = burn − 550 for losing 0.5 kg/week. The ±250 cap applies. The floor applies. Manual targets stay unless accepted.
- **Due logic:** due on the check-in day; not due again within 6 days.
- **Contest:** the switch offer appears when the filter's error is clearly lower on simulated data where the burn changes; it does not appear on steady data.
- **Early warning** shows on the burn-drop simulation.
- No NaN anywhere with empty data, a single weigh-in, or long gaps.

## Left to the builder
Chart styling in the existing look, exact copy wording beyond what's quoted, where the not-complete link sits, and how the check-in history list looks.
