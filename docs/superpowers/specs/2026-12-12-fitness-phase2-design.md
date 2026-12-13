# Fitness Phase 2: Health Score + Meal Photos

## Intent
Coop wants Cooped to be "the ultimate well-being app" by taking the best features of Yuka, Cal AI and MacroFactor. Phase 2 adds the two remaining Yuka and Cal AI pieces. Coop's instruction: make the health score **as similar to Yuka as possible**. Coop approved everything else (meal photos as described, the build approach).

- **Health score (like Yuka):** scan a product and see a 0–100 score with a colored dot, a breakdown of what is bad and good about it, additive risks, and better alternatives. Scanning alone never logs food.
- **Meal photos (like Cal AI):** photograph a plate, the AI lists each food with grams and macros, you fix it, then log it.

## Goals
- Same score shape as Yuka: 60% nutrition (based on Nutri-Score), 30% additives, 10% organic; a high-risk additive caps the score at 49.
- Same labels and colors: Excellent ≥75 (dark green), Good 50–74 (light green), Mediocre 25–49 (orange), Bad <25 (red).
- Product sheet: product photo, name, brand, score dot, **Negatives** and **Positives** lists with a value, a qualifier and a colored dot each, the additive list (tap one for its risk and why), and up to 5 **better alternatives**.
- Scan history with score dots, like Yuka's history tab.
- The score is calculated inside Cooped, is the same every time, and works offline for foods already saved.
- Meal photo → editable list of items → logged as one batch.

## Non-goals
- Daily or weekly "diet quality" score (not a Yuka feature).
- Cosmetics scanning (Yuka has it; Cooped is food only).
- Adaptive targets (phase 3), micronutrient screens (phase 4), screen-time rewards (phase 5).
- Storing meal photos (only the AI's results are kept, same as task chat).

## Anti-goals
- A score that changes between visits for the same product.
- Logging food just because it was scanned.
- Using an AI photo check that the user did not tap for.
- Yuka's name, logo or exact artwork anywhere in the app (Cooped keeps its own look; the score method and layout follow Yuka).

## Constraints
- Free: Open Food Facts (OFF) allows ~100 product reads/min and ~10 searches/min; Gemini vision allows ~20 checks/day shared with task proof.
- iPhone Safari PWA; localStorage key `coopsclinch.v1` never changes.
- Bump `sw.js` to `cooped-v24`.
- Our additive list is public-source (EFSA re-evaluations, IARC, the EU "may affect activity and attention in children" colour warning). Yuka's list is private, so some ratings will differ. That gap is disclosed in the additive detail text ("Source: EFSA…").

## Approaches (Coop picked 1)
1. **Score calculated in Cooped (picked).** Cooped runs the official 2023 Nutri-Score formula itself, then adds the additive and organic parts. Works for OFF products, label photos and USDA foods; offline; 0–100 resolution.
2. OFF's ready-made Nutri-Score letter: less code, but only 5 steps, missing for many US products, none for USDA foods.
3. AI scoring: inconsistent and spends photo checks. Rejected.

## How the score works

### Nutri-Score (2023 algorithm; thresholds verified against Open Food Facts' `Nutriscore.pm`)
Points = the count of thresholds the value is above (value > threshold), per 100 g (or 100 ml for drinks).

**General foods**
- Negative: energy kJ `[335,670,1005,1340,1675,2010,2345,2680,3015,3350]`; sugars g `[3.4,6.8,10,14,17,20,24,27,31,34,37,41,44,48,51]`; saturated fat g `[1..10]`; salt g `[0.2,0.4,…,4.0]` (20 steps of 0.2; salt = sodium mg × 2.5 / 1000).
- Positive: fruit/veg/legumes % `[40,60,80,80,80]`; fiber g `[3.0,4.1,5.2,6.3,7.4]`; protein g `[2.4,4.8,7.2,9.6,12,14,17]`.
- Protein counts only if negative < 11, or the food is cheese. Red meat: protein points capped at 2.
- Grade: A ≤0, B ≤2, C ≤10, D ≤18, E >18.

**Fats, oils, nuts and seeds:** as general, but energy from saturated fat (sat fat g × 37 kJ) `[120,240,…,1200]` replaces energy, and the saturated fat ratio % (sat fat / total fat × 100) `[10,16,22,28,34,40,46,52,58,64]` replaces saturated fat. Protein counts only if negative < 7. Grade: A ≤−6, B ≤2, C ≤10, D ≤18, E >18.

**Beverages** (includes milk and plant drinks): energy kJ `[30,90,150,210,240,270,300,330,360,390]`; sugars g `[0.5,2,3.5,5,6,7,8,9,10,11]`; +4 if non-nutritive sweeteners are present; salt and saturated fat as general. Positive: fruit/veg % `[40,40,60,60,80,80]`, fiber as general, protein g `[1.2,1.5,1.8,2.1,2.4,2.7,3.0]`, protein always counts. Grade: A only for water, B ≤2, C ≤6, D ≤9, E >9.

### Score category of a food
- **OFF:** from `categories_tags`: beverages (not water) → drink; `en:waters` → water; fats/oils, nuts, seeds → fat; cheeses → cheese; red meat tags → red meat flag; else general.
- **USDA:** from the food category id saved in `foods.json`: 14 Beverages → drink (water by name), 4 Fats and Oils and 12 Nut and Seed → fat, 1 Dairy with "Cheese" in the name → cheese, 13 Beef, 10 Pork, 17 Lamb → red meat, 9 Fruits, 11 Vegetables, 16 Legumes → fruit/veg 100% (juices: 100%). Alcoholic beverages (28) → no score.
- **Label photo:** the AI also returns the category (general/drink/fat/cheese) and any additives it can read in the ingredients.

### From Nutri-Score to 0–100 (Yuka's 60 / 30 / 10)
- **Nutrition (0–60):** Yuka's exact mapping is not public. Our call: each grade owns a 12-point band (A 48–60, B 36–47, C 24–35, D 12–23, E 0–11), with linear interpolation by Nutri-Score points inside the band (the best possible points in the band get the top of the band). Band ends use the lowest and highest points possible: general/cheese −17…55, fats −17…55, drinks −18…40 (water is always 60).
- **Additives (0–30):** start at 30; −15 per moderate-risk additive, −6 per limited-risk one, minimum 0. Any high-risk additive sets this part to 0 and caps the total at 49.
- **Nutri-Score D or E caps the total at 49** (Yuka help center: "prevent a product with a Nutri-Score of D or E from having a score higher than 49/100"). Added during build.
- **Organic (0–10):** 10 if OFF `labels_tags` includes `en:organic`, `en:usda-organic` or `en:eu-organic`; else 0.
- **Foods with no ingredient list** (USDA foods): additives are counted as none (30) and organic as unknown (0), and the sheet says "Score from nutrition only."
- **No score:** AI estimates and meal photos (no ingredient list, rough numbers), alcohol, and foods missing calories.

### Negatives and positives (Yuka's list)
Each line: nutrient, amount per 100 g, qualifier and dot, worst first. The qualifier comes from the nutrient's Nutri-Score points as a share of its maximum: <25% → "Low" (dark green), <50% → "Low impact" (light green), <75% → "A bit too sugary/salty/fatty/caloric" (orange), else "Too …" (red), using Yuka's own wording. Green levels are listed under Positives, orange and red under Negatives. Positive nutrients show "Excellent amount" (dark green, ≥60% of max points) or "Some" / "Good quantity" for fruit and veg (light green); none at all if they score 0. Additives appear first in Negatives when any have a risk above none ("2 with moderate risk"). Organic appears in Positives when true.

### Additive list
`additives.json` (data only, loaded with the product sheet): about 60 entries `{ "e250": { "name": "Sodium nitrite", "risk": 3, "why": "…", "src": "IARC / EFSA" } }`, risk 0 none, 1 limited, 2 moderate, 3 high. It covers at least: nitrites and nitrates (E249–E252), the six "Southampton" colours (E102, E104, E110, E122, E124, E129), E171 titanium dioxide, E150c/d caramels, E320/E321 BHA/BHT, E338–E341 phosphates, E407 carrageenan, E433/E466 emulsifiers, E621 MSG, E950/E951/E955 sweeteners (also used for the drink sweetener rule), E211/E212 benzoates. Unknown codes count as risk 0 and show "Not rated yet". OFF gives additives as `additives_tags` (`en:e250`).

### Better alternatives
- From the product sheet, Cooped searches OFF for products in the product's most specific category (the last entry of `categories_tags`), US products first, sorted by Nutri-Score.
- It scores them with the same function and shows the 5 with the highest score that beat the current product by at least 10, each with photo, name, brand and score dot. Tap one → its product sheet.
- One search per product, cached for the session; it runs only when the sheet is opened.
- OFF busy or offline → "Couldn't load alternatives" with a retry link. USDA foods have no alternatives section.

## Screens and flows
- **Scan** (existing scanner button): the barcode opens the **product sheet** (not the amount sheet). The sheet has "Add to diary", which opens the existing amount sheet. A barcode missing from OFF → the existing label photo flow, then the product sheet.
- **Product sheet:** product photo (OFF `image_front_small_url`; none for USDA or label foods), name, brand, big score dot with number and label, Negatives, Positives, Additives (tap → risk, why, source), Better alternatives, "Add to diary", "Favorite".
- **Amount sheet:** shows a small score dot next to the name when the food has a score; tapping it opens the product sheet.
- **Food rows** (search results, My Foods, recent) show the score dot when there is one.
- **Scan history:** a "Scans" link on the Fitness tab opens a list of the last 100 scanned products (newest first) with photo, name and score dot; tap → product sheet; swipe or button to remove an entry.
- **Meal photo:** a camera button beside the scanner button on the Fitness tab.
  1. Take or pick a photo.
  2. The AI returns items `{ name, grams, kcal, p, c, f, fiber }` (one vision check).
  3. A review sheet lists each item with editable grams, which live-updates macros (values are scaled from the AI's per-item numbers), and a remove button. A total line and a meal picker sit below.
  4. "Add all" saves each item as a My Food (`src: 'photo'`, per 100 g) and logs it.
  5. "Fix with a note" (text such as "cooked in butter, large plate") re-asks the AI with the same photo plus the note. This is one more check, used only when tapped.
  6. Errors (no food found, quota used up) show a plain message and a "Describe it instead" button that opens the Ask the AI search.

## Data changes
- **OFF fetch fields** add `additives_tags, labels_tags, categories_tags, image_front_small_url, nova_group`, plus `fruits-vegetables-legumes-estimate-from-ingredients_100g` (fallback `fruits-vegetables-nuts-estimate-from-ingredients_100g`) from nutriments.
- **Saved food** gains `cat` (general|drink|water|fat|cheese|alcohol), `redMeat`, `fv` (%), `additives` (codes), `organic`, `offCat` (most specific category tag), `img`, `sv: 2` (score data version). An OFF food saved before phase 2 (no `sv`) is re-fetched once when its product sheet opens.
- **`foods.json`** gains the USDA category id per food, so the build script keeps `food_category_id` (Foundation: map the category description to the same ids).
- **`S.scans`**: `[{ code, t }]`, newest last, max 100, and the same code moves to the end.
- **Label photo:** the AI schema adds `cat` and `additives` (E-numbers or names mapped to codes).

## Testing
Add to `tests/fitness-check.js`:
- Nutri-Score points and grades for known cases. Use OFF's own `nutriscore_score` for 3 real products as fixtures (a candy bar → E, plain oats → A, a soda → E), and check water → A.
- 60/30/10 math, the cap at 49 with one high-risk additive, and the nutrition-only label for USDA foods.
- Negatives and positives qualifiers.
- Alternatives (stubbed OFF search) sorted and filtered.
- Scan history dedupe and cap.
- Meal photo flow with stubbed `gem`/`takePhoto`: grams edit scales macros, and Add all logs every item.

## Left to the builder
Exact layout and styling in Cooped's existing design language, the wording of additive "why" texts (plain, sourced, one or two sentences), the OFF search query parameters for alternatives, and which red-meat category tags to match.
