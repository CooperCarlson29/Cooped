// Builds foods.json (the built-in food list) from the USDA FoodData Central downloads (public domain, CC0).
// Usage: node tools/build-foods.js <sr_legacy_csv_folder> <foundation_json_file> [out=foods.json]
// Downloads: https://fdc.nal.usda.gov/download-datasets/ (SR Legacy CSV, Foundation Foods JSON)
const fs = require('fs'), path = require('path'), readline = require('readline');
const [srDir, foundationFile, out = 'foods.json'] = process.argv.slice(2);
if (!srDir || !foundationFile) { console.error('usage: node tools/build-foods.js <sr_csv_dir> <foundation.json> [out]'); process.exit(1); }

// Per 100 g. Order matters: the app reads values by position (see FOOD_KEYS in app.js).
const NUT = [['kcal', [1008, 2048, 2047]], ['p', [1003]], ['c', [1005]], ['f', [1004]], ['fiber', [1079]], ['sugar', [2000]], ['na', [1093]],
  ['satfat', [1258]], ['chol', [1253]], ['ca', [1087]], ['fe', [1089]], ['mg', [1090]], ['k', [1092]], ['zn', [1095]], ['se', [1103]],
  ['vitA', [1106]], ['vitC', [1162]], ['vitD', [1114]], ['vitE', [1109]], ['vitK', [1185]], ['b1', [1165]], ['b2', [1166]], ['b3', [1167]],
  ['b6', [1175]], ['b12', [1178]], ['folate', [1190]]];
// Everyday versions that should rank first for a plain search ("milk", "rice"). USDA itself has no popularity data.
const STAPLES = new Set(['Milk, whole, 3.25% milkfat, with added vitamin D', 'Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D', 'Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D',
  'Rice, white, long-grain, regular, enriched, cooked', 'Rice, brown, long-grain, cooked', 'Egg, whole, raw, fresh', 'Egg, whole, cooked, hard-boiled', 'Egg, whole, cooked, scrambled', 'Egg, white, raw, fresh',
  'Chicken, broilers or fryers, breast, meat only, cooked, roasted', 'Chicken, breast, boneless, skinless, raw', 'Beef, ground, 80% lean meat / 20% fat, raw', 'Beef, ground, 90% lean meat / 10% fat, raw', 'Beef, top sirloin steak, raw',
  'Turkey, Ground, raw', 'Pork, fresh, loin, tenderloin, separable lean only, cooked, roasted', 'Fish, salmon, Atlantic, farmed, cooked, dry heat', 'Fish, salmon, Atlantic, wild, raw', 'Fish, tuna, light, canned in water, drained solids',
  'Crustaceans, shrimp, cooked', 'Potatoes, baked, flesh and skin, without salt', 'Potatoes, russet, without skin, raw', 'Sweet potato, cooked, baked in skin, flesh, without salt', 'Cheese, cheddar', 'Cheese, mozzarella, whole milk', 'Cheese, parmesan, hard',
  'Cheese, cottage, lowfat, 2% milkfat', 'Bread, whole-wheat, commercially prepared', 'Bread, white, commercially prepared (includes soft bread crumbs)', 'Pasta, cooked, enriched, without added salt', 'Butter, salted', 'Oil, olive, salad or cooking',
  'Cereals, oats, regular and quick, not fortified, dry', 'Bananas, raw', 'Apples, raw, with skin', 'Oranges, raw, navels', 'Broccoli, raw', 'Avocados, raw, all commercial varieties', 'Spinach, raw',
  'Carrots, raw', 'Strawberries, raw', 'Blueberries, raw', 'Nuts, almonds', 'Peanut butter, smooth style, without salt', 'Yogurt, Greek, plain, nonfat', 'Yogurt, plain, whole milk', 'Beans, black, mature seeds, cooked, boiled, without salt',
  'Tortillas, ready-to-bake or -fry, flour, refrigerated', 'Beverages, coffee, brewed, prepared with tap water', 'Sugars, granulated', 'Honey']);
const idPos = new Map(); NUT.forEach(([, ids], i) => ids.forEach((id, j) => idPos.set(id, [i, j])));
const round = v => v == null ? null : v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;

function parseCSVLine(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out;
}
async function eachRow(file, fn) {
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(srDir, file)), crlfDelay: Infinity });
  let head = null;
  for await (const line of rl) { if (!line) continue; const r = parseCSVLine(line); if (!head) { head = r; continue; } fn(Object.fromEntries(head.map((h, i) => [h, r[i]]))); }
}
const label = (amount, unit, desc, mod) => {
  const a = +amount, n = a && a !== 1 ? String(round(a)) : '1';
  const u = unit && unit !== 'undetermined' ? unit : '';
  return [n, u, desc || mod].filter(Boolean).join(' ').replace(/\bRACC\b/g, 'serving').replace(/\s+/g, ' ').trim().slice(0, 40);
};
const everyday = l => /\bmedium\b|^1 large$/i.test(l) ? 3 : /\b(medium|large|serving|slice|piece|each|fillet|breast|cup)\b/i.test(l) ? (/\b(medium|serving|slice|large)\b/i.test(l) ? 2 : 1) : 0; // keep the portions people actually eat first
function finish(name, vals, prio, portions, cat) {
  name = name.replace(/ \(Includes foods for USDA's Food Distribution Program\)/i, '');
  const v = vals.map(x => x ? round(x[0]) : null);
  if (v[0] == null) return null; // no calories: skip
  const out = [name.slice(0, 120), v, portions.filter(p => p[1] > 0).sort((x, y) => everyday(y[0]) - everyday(x[0])).slice(0, 3).map(([l, g]) => [l, round(g)])];
  out.push(cat || 0); // USDA food category id: the app derives the health score category from it
  if (STAPLES.has(name)) out.push(1);
  return out;
}

(async () => {
  const foods = new Map(); // fdc_id -> { name, vals, portions }
  await eachRow('food.csv', r => foods.set(r.fdc_id, { name: r.description, cat: +r.food_category_id, vals: Array(NUT.length).fill(null), portions: [] }));
  const catIds = new Map(); await eachRow('food_category.csv', r => catIds.set(r.description, +r.id));
  const units = new Map(); await eachRow('measure_unit.csv', r => units.set(r.id, r.name));
  await eachRow('food_nutrient.csv', r => {
    const f = foods.get(r.fdc_id), pos = idPos.get(+r.nutrient_id); if (!f || !pos || r.amount === '') return;
    const [i, prio] = pos, cur = f.vals[i]; if (!cur || prio < cur[1]) f.vals[i] = [+r.amount, prio];
  });
  await eachRow('food_portion.csv', r => { const f = foods.get(r.fdc_id); if (f) f.portions.push([label(r.amount, units.get(r.measure_unit_id), r.portion_description, r.modifier), +r.gram_weight]); });
  const list = [];
  for (const f of foods.values()) { const x = finish(f.name, f.vals, 0, f.portions, f.cat); if (x) list.push(x); }
  const fnd = JSON.parse(fs.readFileSync(foundationFile, 'utf8')).FoundationFoods || [];
  let nf = 0;
  for (const f of fnd) {
    const vals = Array(NUT.length).fill(null);
    for (const n of f.foodNutrients || []) { const pos = idPos.get(n.nutrient?.id); if (!pos || n.amount == null) continue; const [i, prio] = pos; if (!vals[i] || prio < vals[i][1]) vals[i] = [n.amount, prio]; }
    const portions = (f.foodPortions || []).map(p => [label(p.amount, p.measureUnit?.name, p.portionDescription, p.modifier), p.gramWeight]);
    const x = finish(f.description, vals, 0, portions, catIds.get(f.foodCategory?.description)); if (x) { list.push(x); nf++; }
  }
  const seen = new Set(), uniq = list.reverse().filter(x => { const k = x[0].toLowerCase(); return !seen.has(k) && seen.add(k); }); // Foundation (added last) wins over SR Legacy
  uniq.sort((a, b) => a[0].length - b[0].length); list.length = 0; list.push(...uniq);
  fs.writeFileSync(out, JSON.stringify({ v: 1, src: 'USDA FoodData Central (SR Legacy 2018-04, Foundation Foods), public domain', keys: NUT.map(n => n[0]), foods: list }));
  const miss = [...STAPLES].filter(n => !list.some(x => x[0] === n)); if (miss.length) console.log('staples not found:', miss);
  console.log(`${list.length} foods (${nf} Foundation) → ${out} ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
})();
