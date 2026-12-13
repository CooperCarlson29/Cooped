# Cooped: AI screen-time gatekeeper (free web app)

## Put it online (free, no GitHub needed): Cloudflare Pages
1. Go to dash.cloudflare.com and sign up free (email only).
2. Workers & Pages → Create → Pages → "Upload assets" (drag-and-drop / direct upload).
3. Project name: `coopsclinch` → Create.
4. Upload `CoopsClinch.zip` (or all the files) → Deploy.
5. Your app: `https://coopsclinch.pages.dev`

To update later: open the project → Create new deployment → upload the new zip. Your data stays.

## Then on iPhone
Open the link in Safari. The intro walks you through setup.
Then Settings → Setup guide for the Shortcuts blocker.

## What's inside
- `index.html`, `style.css`: the app shell and design.
- `app.js`: screens, AI gatekeeper, tasks (photo/video/screen proof, task chat, Live tasks), locks, stats.
- Task chat: tap a task title (or "Talk to the AI" on a failed proof) to argue it and send extra proof. Live tasks: Start, check in when due, Finish; pay is by verified time.
- `tests/taskproof-check.js`: browser self-check for task proof (run on a local copy, see the file header).
- Fitness tab: pick a goal (lose, maintain, gain, eat healthier) for calorie and macro targets; log food by search, barcode scan, or describing it to the AI; log weight for a smoothed trend. Every food you log is saved to My Foods.
- `foods.json`: built-in food list (about 8,000 foods) made from USDA FoodData Central (public domain) by `tools/build-foods.js`. Rebuild: download the SR Legacy CSV and Foundation Foods JSON from fdc.nal.usda.gov, then `node tools/build-foods.js <sr_csv_folder> <foundation.json>`. Online search and barcodes use Open Food Facts (ODbL, credited in Settings).
- `lib/`: barcode scanner (zxing-wasm 3.1.9, MIT), loaded only when you scan.
- Health score (phase 2): scanned products get a 0–100 score in the style of Yuka (60% nutrition from the 2023 Nutri-Score formula, 30% additives, 10% organic; a high-risk additive or Nutri-Score D/E caps it at 49), a breakdown, additive risks, better alternatives and a scan history. Meal photos: the camera button on Fitness lists the foods on your plate with grams for you to fix, then logs them (one AI photo check).
- Adaptive targets (phase 3): Cooped estimates what you burn from your food log and weight trend (energy balance over your last 28 logged days) and suggests new targets at a weekly check-in you accept. A tracking model (Kalman filter) runs alongside as a second opinion: it gives the ± range, warns when your burn seems to be changing fast, and offers to take over if it predicts your weight better. Unlogged days and days marked not complete are left out; one check-in moves calories by 250 at most.
- `additives.json`: Cooped's own additive risk list (EFSA, IARC and EU sources), not Yuka's.
- `tests/fitness-check.js`: browser self-check for Fitness (same use as the task proof one).
- `veins.js`: the glowing light background (reacts to how you're doing).
- `fx.js`: sounds (made in code, no audio files), haptics, hold-to-confirm, rolling digits.
- Sounds and haptics can be switched off in Settings → Feel. Sounds follow your silent switch.
