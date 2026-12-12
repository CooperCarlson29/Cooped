# Fitness Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fitness tab with goal-based targets, a food diary fed by My Foods / built-in USDA / Open Food Facts / AI, a barcode scanner, and a weight trend.

**Architecture:** New `// ================= fitness =================` section in `app.js` (pure math helpers, food sources, scanner, views), `fitV()` registered in `render()` and the tab bar. Built-in foods in `foods.json` (from `tools/build-foods.js`), scanner in `lib/zxing-reader.js` + `lib/zxing_reader.wasm`, loaded lazily.

**Tech Stack:** Plain JS PWA, localStorage `coopsclinch.v1`, Gemini via `gem()`, Open Food Facts API v2, zxing-wasm 3.1.9 (IIFE global `ZXingWASM`).

**Spec:** `docs/superpowers/specs/2026-12-12-fitness-phase1-design.md`

## Global Constraints
- New state keys `fit`, `foods`, `meals`, `weights` added to `DEF`; old saves load unchanged. Internal units metric (kg, cm, g); display follows `S.fit.units`.
- Food nutrients stored per 100 g; meal entries store a totals snapshot.
- `FOOD_KEYS` in app.js equals `foods.json` `keys` (kcal, p, c, f, fiber, sugar, na, satfat, chol, ca, fe, mg, k, zn, se, vitA, vitC, vitD, vitE, vitK, b1, b2, b3, b6, b12, folate).
- Open Food Facts search only after 3+ chars and a 700 ms pause; product lookups by barcode only.
- AI only for "Ask the AI" and label photos.
- Bump `sw.js` to `cooped-v23`.

## Review Focus
1. Open Food Facts product missing calories or fields → treated as not found / zeros, no crash. (Task 2 check)
2. Offline or OFF down → local results still show, online section shows a short error. (Task 2 check)
3. UPC-A (12 digits) not found → retried as EAN-13 with a leading 0. (Task 2 check)
4. Weigh-in gaps of several days → trend carries over, no NaN. (Task 1 check)
5. Editing a My Food after logging → past meal totals unchanged. (Task 3 check)

Testing: `tests/fitness-check.js`, same harness style as `tests/taskproof-check.js` (browser pane, `gem`/`fetch` stubbed, assert-based, `FIT.all()`).

---

### Task 1: State, targets, trend
**Files:** `app.js` (DEF, prune, new fitness section), `tests/fitness-check.js`.
**Produces:** `calcTargets(fit, kg) → {kcal,p,c,f,fiber}`, `trend(weights) → [{day, kg, t}]` (EWMA α 0.1, gaps carried day by day), `weekRate(weights) → kg/week`, `latestKg()`, `toKg/fromKg`, `fmtW(kg)`, `cmFromFtIn`.
- [ ] Check `checkMath`: male 30y 180 cm 80 kg activity 1.55 maintain → kcal = round((10*80+6.25*180-5*30+5)*1.55) = 2759; lose 0.5 kg/wk → 2759-550 = 2209; protein lose = 160; fat ≥ 25% kcal; carbs = remainder ≥ 0; female floor 1200; trend over weights with a 5-day gap has no NaN and moves toward the new value; weekRate of steady -0.5 kg/wk data ≈ -0.5 (±0.15 once settled... use 60 days of data).
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(fitness): goals, targets and weight trend`.

### Task 2: Food sources
**Produces:** `FOOD_KEYS`, `loadFoods() → Promise<array>`, `searchLocal(q) → [{name, n, servings, src:'usda'}]` (max 15; every word must match; rank: whole-word, then shorter name), `searchMine(q)`, `offSearch(q) → Promise<foods>`, `offProduct(code) → Promise<food|null>` (UPC-A retry), `aiFoods(text) → Promise<foods>`, `labelFood(img, code) → Promise<food>`, `saveFood(food) → id` (dedupe by code, else by name+src), `nutrFor(food, g) → {kcal,p,c,f,fiber}`.
- [ ] Check `checkFoods`: searchLocal('egg raw') first result contains "Egg" and "raw"; searchLocal('rice cooked') returns kcal≈130 per 100 g; stub fetch: OFF product with nutriments energy-kcal_100g 250 → food n.kcal 250, sodium g→mg; product without kcal → null; 12-digit code 404 then 13-digit hit → found; OFF fetch throwing → offSearch rejects with readable message; aiFoods stub → foods with per-100 g values from grams; saveFood twice with same code → one entry; nutrFor(150 g) scales.
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(fitness): food databases, My Foods, AI fallback`.

### Task 3: Fitness tab
**Produces:** tab `fitness` (index.html button, `ICONS.fitness`, `TABS`, topbar label, `render` map), `fitV()`, `fitSetup()` sheet + `saveFitSetup()`, `foodSearch(q)` (live results: My Foods, Built-in, Online, Ask the AI), `amountSheet(food)` + `addMeal(...)`, `delMeal(id)`, `editFood(id)`, `logWeight()`, `dayTotals(day)`, Home card in `homeV`, Settings units + attribution line.
- [ ] Check `checkTab`: not set up → setup button; saveFitSetup with form values → targets set, setup true; addMeal(food, 150, 'lunch') → dayTotals matches nutrFor; editFood changes n.kcal → past meal kcal unchanged; delMeal removes; logWeight twice same day → one entry; Home shows calories left; fitV renders without errors with empty data.
- [ ] Run → FAIL. Implement. Run → PASS; screenshot at 375 px. Commit `feat(fitness): Fitness tab, diary, weight log`.

### Task 4: Scanner
**Produces:** `openScanner()`, `closeScanner()`, `loadZXing() → Promise` (adds `<script src="lib/zxing-reader.js">`, `ZXingWASM.prepareZXingModule({ overrides: { locateFile: p => 'lib/' + p } })`), `scanFrame()` loop (formats EAN13, EAN8, UPCA, UPCE), `onBarcode(code)` (My Foods by code → offProduct → label fallback), manual number entry.
- [ ] Check `checkScan`: onBarcode with a saved My Food code → amount sheet for it, no fetch; unknown code + OFF hit → saved with code; OFF miss → sheet offers "Snap the nutrition label"; labelFood stub → saved with code, second onBarcode uses My Foods. Real decode: load the library and decode a generated EAN-13 image (ZXingWASM writer not shipped: draw a known barcode PNG from tests/fixtures if available; otherwise verify `loadZXing()` resolves and `readBarcodes` exists).
- [ ] Run → FAIL. Implement. Run → PASS. Bump sw to `cooped-v23`. Commit `feat(fitness): barcode scanner`.

### Task 5: Docs + review
- [ ] README (Fitness section, data credits, rebuild command), HANDOFF.md section. Final self-review of the branch diff; fix Critical/Important with a failing check first. Commit `docs: fitness phase 1`.
