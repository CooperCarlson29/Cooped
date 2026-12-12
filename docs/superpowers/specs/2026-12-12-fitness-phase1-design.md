# Fitness phase 1: goals, food diary with databases + scanner, weight trend

## Why
Coop wants Cooped to become an all-in-one well-being app that adapts to whatever goal the user has, with a Cronometer-style calorie tracker, real food databases, and barcode scanning. Phase 1 is the foundation the later phases (health score + meal photos, adaptive targets, micronutrients, screen-time rewards) build on.

## Goals
1. **Any goal.** Setup takes sex, age, height, weight, activity, units (lb/ft or kg/cm) and a goal: lose fat, maintain, gain/build muscle, eat healthier. Lose/gain take a weekly rate. Targets (calories, protein, carbs, fat, fiber) are computed and can be edited by hand.
2. **Fast, accurate logging from real data.** Search order: My Foods → built-in USDA foods → Open Food Facts → "Ask the AI". Pick a result, set an amount, add to a meal.
3. **Barcode scanner.** Live camera scan → My Foods (by barcode) → Open Food Facts → if missing, photo of the nutrition label read by the AI. Typing the number is a fallback.
4. **Remembers everything.** Any food logged from any source is saved to My Foods (with barcode if it has one). Edits to a food's numbers are remembered. My Foods results come first and need no network or AI.
5. **Weight trend.** Log weigh-ins; show raw weight, trend weight and weekly rate on a small chart.

## Non-goals (later phases)
Product health score, meal photo logging (phase 2); adaptive expenditure and weekly check-ins (phase 3); micronutrient screens (phase 4; the data is stored now); screen-time rewards and gatekeeper nutrition context (phase 5); USDA branded-foods API (needs a key).

## Anti-goals
- Don't break or wipe existing data (`coopsclinch.v1`); all new state is optional and filled by `fill()` defaults.
- Don't make logging slower than typing a meal into a notes app: the common case (a food logged before) is one search and one tap.
- Don't burn the Gemini free quota: AI is only used when the databases have nothing (Ask the AI, label photo).

## Constraints
- iPhone Safari PWA, GitHub Pages, no backend. localStorage (~5 MB) for user data; static files cached by the service worker.
- Safari has no `BarcodeDetector`: use the open-source `zxing-wasm` reader (MIT), vendored into the repo, loaded only when scanning.
- Open Food Facts: no key, CORS open (verified), 100 product reads/min, ~10 searches/min, ODbL licence → attribution line in Settings. Fields can be missing.
- USDA FoodData Central data is public domain (CC0). Built-in list comes from Foundation Foods + SR Legacy, trimmed to what the app needs.
- Follow the app's style: one `app.js`, globals, template strings, inline `onclick`, existing design rules (lime progress, magenta for main actions).

## Approaches considered
1. AI-typed logging only: fast, no data, but estimates only.
2. **Chosen (Coop):** hybrid: real databases (built-in USDA + Open Food Facts) first, AI as the fallback, and a personal My Foods list that grows with use.
3. Barcode scanner was planned for phase 2; Coop moved it into phase 1.

## Design

### Data (all optional, inside `S`)
- `S.fit = { setup: false, units: 'us'|'metric', sex, age, heightCm, activity: 1.2|1.375|1.55|1.725|1.9, goal: 'lose'|'maintain'|'gain'|'healthy', rateKg (per week, positive), targets: { kcal, p, c, f, fiber }, manual: false }`
- `S.foods = { [id]: { name, brand, code, src: 'usda'|'off'|'ai'|'label'|'custom', n: { kcal, p, c, f, fiber, sugar, na }, per100: true, servings: [{ label, g }], fav, used, last } }` (nutrients per 100 g).
- `S.meals = [{ id, t, day, meal: 'breakfast'|'lunch'|'dinner'|'snack', foodId, name, g, kcal, p, c, f, fiber }]`: totals are a snapshot so editing a food later doesn't rewrite history. Entries older than 365 days are pruned with the existing prune.
- `S.weights = [{ day, kg }]` (one per day, latest wins).

### Targets
Mifflin-St Jeor BMR × activity = maintenance. Lose/gain: ± rateKg × 7700 / 7 kcal per day, floored at 1200 (female) / 1500 (male). Protein: lose 2.0 g/kg, gain 1.8, maintain 1.6, healthy 1.2 (per kg of current bodyweight, max 250 g). Fat 0.8 g/kg (at least 25% of kcal). Carbs = remainder. Fiber 14 g per 1000 kcal. "Eat healthier" shows maintenance calories but leads with protein and fiber. Editing any target sets `manual: true` and stops auto-recalc until "Reset to suggested".

### Weight trend
Exponentially weighted moving average over days, alpha 0.1, carrying the trend across gaps. Weekly rate = trend today − trend 7 days ago. Chart: last 30 days, raw dots + trend line, inline SVG.

### Built-in USDA foods (`foods.json`)
Built once by a script from the USDA downloads (not shipped: the raw data). Each food: name, kcal, protein, carbs, fat, fiber, sugar, sodium, ~20 micronutrients (for phase 4), and up to 3 household portions (e.g. "1 cup" = 158 g). Target size ≈ 0.5 MB gzipped. Loaded on first search, cached by the service worker. Search runs in memory: every query word must match; shorter names and whole-word matches rank first.

### Open Food Facts
- Search (text) only after a pause in typing and only for 3+ characters, shown in an "Online" section below local results.
- Product by barcode: `api/v2/product/{code}.json` with only needed fields; try the code as scanned, then the EAN-13 form of a UPC-A. Missing kcal → treat as not found.

### Ask the AI
Text model: "Chipotle chicken bowl" → items with grams, kcal, protein, carbs, fat, fiber. Each item becomes a My Food (`src: 'ai'`) and goes to the amount sheet.

### Scanner
Full-screen sheet with the live rear camera (`getUserMedia`), a framing box, and a "Type the number" field. Frames are decoded a few times a second with zxing-wasm (EAN-13/8, UPC-A/E). On a hit: haptic, stop the camera, look up. Not found → "Snap the nutrition label": a photo read by the vision model (serving size in g + per-serving values) → saved as a My Food with that barcode.

### Amount sheet
Food name/brand/source, serving chips (from portions/serving size), a number + unit (g, oz, serving), live calories/macros preview, meal picker (pre-set by time of day), Add. Pencil → edit the food's numbers (saved to My Foods).

### Screens
- **Fitness tab** (new, between Tasks and Stats): goal setup prompt until set up; then calories-left ring + protein/carbs/fat bars; search field with a scan button; meals for today grouped by meal (swipe/delete like tasks); Recents and Favorites when the search is empty; weight card with chart and "Log weight"; goal card → setup sheet.
- **Home:** small card with calories left and protein; tap → Fitness.
- **Settings:** units, "Data from Open Food Facts (ODbL) and USDA FoodData Central" line.

## Left to the builder
Exact copy and layout within the design rules, search ranking details, scanner frame rate, which ~20 micronutrients, portion choice, test layout (browser self-check with stubbed `gem`/`fetch`, like `tests/taskproof-check.js`).
