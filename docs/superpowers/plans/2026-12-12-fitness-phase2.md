# Fitness Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yuka-style 0–100 health score with product sheet, additive risks, better alternatives, scan history, and Cal AI-style meal photos.

**Architecture:** New `// ---------- health score ----------` and `// ---------- meal photos ----------` blocks inside the fitness section of `app.js`. Scoring is pure functions over a saved food. Additive data lives in `additives.json` (fetched on demand). The USDA category goes into `foods.json` via `tools/build-foods.js`.

**Tech Stack:** Plain JS PWA, Open Food Facts API v2, Gemini vision via `gem()`.

**Spec:** `docs/superpowers/specs/2026-12-12-fitness-phase2-design.md`

## Global Constraints
- Score = nutrition 0–60 (Nutri-Score 2023 grade band A 48–60, B 36–47, C 24–35, D 12–23, E 0–11, interpolated; band ends −17…55 general/cheese/fat, −18…40 drink, water 60) + additives 0–30 (−15 moderate, −6 limited, min 0; any high → 0 and total ≤49) + organic 0/10.
- Labels: Excellent ≥75, Good 50–74, Mediocre 25–49, Bad <25.
- No score for `src` ai/photo, alcohol, or missing kcal. USDA = "Score from nutrition only".
- Scanning never logs. `S.scans` max 100, dedupe by code.
- Nothing in the UI says "Yuka".
- `sw.js` → `cooped-v24`.

## Review Focus
1. OFF product with no categories or no additives info → general category, additives treated as none; no crash. (Task 1 check)
2. Food saved in phase 1 (no `sv`) opened in the product sheet → re-fetched once, then scored. (Task 2 check)
3. Alternatives search fails or returns nothing better → message, no empty broken section. (Task 3 check)
4. Meal photo returns zero items or the AI errors → plain message + "Describe it instead". (Task 4 check)
5. Grams edited to 0 or blank in the photo review → that item is skipped, not logged as 0. (Task 4 check)

Testing: `tests/fitness-check.js` (`FIT.all()`), browser pane, `gem`/`fetch`/`takePhoto` stubbed.

---

### Task 1: Score engine
**Files:** `app.js`, `additives.json` (new), `tools/build-foods.js` + rebuilt `foods.json`, `tests/fitness-check.js`.
**Produces:**
- `scoreCat(food) → 'general'|'drink'|'water'|'fat'|'cheese'|'alcohol'`.
- `nutriScore(food) → { points, grade, cat, parts: { energy, sugars, satfat, salt, sweeteners, fv, fiber, protein } }`, or `null`.
- `healthScore(food, ADD) → { score, label, color, nutrition, additives, organic, limited, negatives: [{ k, label, value, q, color }], positives: [...], adds: [{ code, name, risk, why, src }] }`, or `null`.
- `loadAdditives() → Promise<map>`.
- `offFood` gains `cat, redMeat, fv, additives, organic, offCat, img, sv: 2`.
- `usdaFood` gains `cat, redMeat, fv` from the foods.json 4th field (category id). The STAPLES flag moves to the 5th field.

Steps:
- [ ] Check `checkScore`: fixtures from 3 real OFF products (soda → E, oats → A, a candy bar → E) match OFF's `nutriscore_score`. Water → A and score 90 (60 + 30 + 0, nutrition only). Cap: same food + `en:e250` → total ≤ 49. Additives −15/−6 math. Organic +10. AI food → null. Product without categories/additives → general, no throw. Qualifier for sugar 0 g = low/green.
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(fitness): health score engine`.

### Task 2: Product sheet, scan flow, history, dots
**Produces:**
- `productSheet(foodOrId)`: re-fetches OFF when `code && src==='off' && !sv`.
- `scoreDot(food, big?) → html`.
- `addScan(code)`.
- `scansSheet()` and `delScan(code)`.
- `onBarcode` → `productSheet` (not `amountSheet`); "Add to diary" → `amountSheet`.
- The amount sheet shows the dot (tap → product sheet). Food rows show dots.
- The Fitness tab gets a "Scans" link.

Steps:
- [ ] Check `checkSheet`:
  - scanning a known code opens a sheet with the score and "Add to diary";
  - `S.meals` is unchanged after a scan;
  - the scan is added to `S.scans`, a re-scan dedupes, and the list is capped at 100;
  - an old OFF food without `sv` triggers exactly one fetch.
  - Update phase 1 `checkScan` expectations: sheet text, not amount sheet.
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(fitness): product sheet and scan history`.

### Task 3: Better alternatives
**Produces:** `offAlternatives(food) → Promise<food[]>`: search by `offCat`, US first, score each, keep score ≥ current + 10, top 5, cached per code. The sheet section loads asynchronously.
- [ ] Check `checkAlt`: stubbed search with mixed scores → only better ones, sorted desc, max 5; fetch throws → "Couldn't load alternatives" text and a retry link; USDA food → no section.
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(fitness): better alternatives`.

### Task 4: Meal photos
**Produces:**
- `mealPhoto()` → `takePhoto` → `photoItems(img, note) → Promise<item[]>` (vision).
- `photoReview()` sheet with editable grams and remove.
- `photoFix()` re-asks with a note.
- `photoAddAll(meal)` saves each item as `src: 'photo'` and logs it, skipping grams ≤ 0.
- Camera button beside the scanner. `SRC.photo = 'Photo estimate'`.

Steps:
- [ ] Check `checkPhoto`: stub returns 2 items; editing grams scales macros; one item set to 0 → only 1 logged; zero items → message + "Describe it instead"; `gem` throws → message; vision flag true.
- [ ] Run → FAIL. Implement. Run → PASS. Bump sw to `cooped-v24`. Commit `feat(fitness): meal photos`.

### Task 5: Docs + review
- [ ] Update README (Fitness line, `additives.json`) and the HANDOFF Fitness phase 2 bullet. Run the full `FIT.all()` + `TP.all()` and self-review the diff. Commit `docs: fitness phase 2`.
