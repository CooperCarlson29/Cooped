// Browser self-check for Fitness phase 1 (targets, trend, food sources, tab, scanner).
// Run on a LOCAL copy only (it wipes app data): serve the folder, open it, then in the console:
//   eval(await (await fetch('tests/fitness-check.js')).text()); await FIT.all()
// gem / fetch (Open Food Facts) / takePhoto are stubbed; the real scanner library is loaded and fed a drawn barcode.
window.FIT = (() => {
  const ok = (c, m) => { if (!c) throw Error('FAIL: ' + m); };
  const IMG = 'data:image/jpeg;base64,AAAA';
  const realFetch = window.fetch.bind(window);
  const resp = (j, good = true) => ({ ok: good, status: good ? 200 : 404, json: async () => j });
  const BAR = { product_name: 'Test Bar', brands: 'Acme', nutriments: { 'energy-kcal_100g': 250, proteins_100g: 10, carbohydrates_100g: 30, fat_100g: 9, fiber_100g: 3, sugars_100g: 12, sodium_100g: 0.4 }, serving_quantity: 40, serving_size: '1 bar (40 g)' };
  let fetched = 0, lastOpts = null, altProducts = [], altIndex = {};
  function stubFetch() {
    fetched = 0;
    window.fetch = async (u, o) => {
      u = String(u); if (!u.includes('openfoodfacts')) return realFetch(u, o);
      fetched++; lastOpts = o;
      if (u.includes('search.openfoodfacts.org')) { if (altProducts === 'fail') throw TypeError('Failed to fetch'); const list = typeof altProducts === 'function' ? altProducts(u) : altProducts; list.forEach(p => altIndex[p.code] = p); return resp({ hits: list.map(p => ({ code: p.code, product_name: p.product_name })) }); }
      const pc = u.match(/\/product\/(\d+)\./)?.[1]; if (pc && altIndex[pc]) return resp({ status: 1, product: altIndex[pc] });
      if (u.includes('/product/123456789012.')) return resp({ status: 0 }, false);
      if (u.includes('/product/0123456789012.')) return resp({ status: 1, product: BAR });
      if (u.includes('/product/111.')) return resp({ status: 1, product: { product_name: 'No kcal', nutriments: {} } });
      if (u.includes('/product/')) return resp({ status: 0 }, false);
      throw TypeError('Failed to fetch');
    };
  }
  const restore = () => { window.fetch = realFetch; };
  function fresh() {
    document.documentElement.classList.add('calm'); closeModal(true); G = null; if (typeof TC !== 'undefined') TC = null;
    S = fill({ settings: { apiKey: 'test' }, profile: { onboarded: true, name: 'T' } }); save();
  }
  const setUp = () => saveFitSetup({ units: 'us', sex: 'm', age: 30, heightCm: 180, kg: 80, activity: 1.55, goal: 'lose', rateKg: 0.5 });

  async function checkMath() {
    fresh();
    const fit = { units: 'metric', sex: 'm', age: 30, heightCm: 180, activity: 1.55, goal: 'maintain', rateKg: 0 };
    let t = calcTargets(fit, 80); ok(t.kcal === 2759, 'maintenance kcal 2759, got ' + t.kcal);
    t = calcTargets({ ...fit, goal: 'lose', rateKg: 0.5 }, 80);
    ok(t.kcal === 2209, 'lose 0.5 kg/wk = 2209, got ' + t.kcal); ok(t.p === 160, 'protein 2 g/kg');
    ok(t.f * 9 >= t.kcal * 0.25 - 9, 'fat at least 25%'); ok(t.c >= 0, 'carbs not negative');
    ok(Math.abs(t.p * 4 + t.c * 4 + t.f * 9 - t.kcal) < 20, 'macros add up to kcal');
    t = calcTargets({ ...fit, sex: 'f', age: 60, heightCm: 150, activity: 1.2, goal: 'lose', rateKg: 1 }, 45);
    ok(t.kcal === 1200, 'female floor 1200, got ' + t.kcal);
    const ws = []; for (let i = 60; i >= 0; i--) if (i < 20 || i > 25) ws.push({ day: dayKey(now() - i * DAY), kg: 90 - (60 - i) * 0.5 / 7 });
    ok(trend(ws).every(x => isFinite(x.t)), 'trend has no NaN across gaps');
    ok(Math.abs(weekRate(ws) + 0.5) < 0.15, 'weekly rate about -0.5, got ' + weekRate(ws));
    const tr = trend([{ day: dayKey(now() - 5 * DAY), kg: 80 }, { day: dayKey(), kg: 78 }]);
    ok(tr.at(-1).t < 80 && tr.at(-1).t > 78, 'trend moves toward a new weigh-in after a gap');
    S.fit.units = 'us'; ok(fmtW(80) === '176.4 lb', 'lb display, got ' + fmtW(80)); ok(Math.abs(toKg(176.4) - 80) < 0.05, 'lb to kg');
    return 'math ok';
  }

  async function checkFoods() {
    fresh(); stubFetch();
    try {
      await loadFoods();
      let r = searchLocal('egg raw'); ok(r.length && /egg/i.test(r[0].name) && /raw/i.test(r[0].name), 'egg raw found first: ' + r[0]?.name);
      ok(/^milk, (whole|reduced|lowfat|nonfat|fluid)/i.test(searchLocal('milk')[0]?.name), 'plain milk first: ' + searchLocal('milk')[0]?.name);
      ok(/^rice, (white|brown)/i.test(searchLocal('rice')[0]?.name), 'plain rice first: ' + searchLocal('rice')[0]?.name);
      ok(/salmon, (atlantic|coho|pink|sockeye|chinook)/i.test(searchLocal('salmon')[0]?.name), 'plain salmon first: ' + searchLocal('salmon')[0]?.name);
      const pb = searchLocal('peanut butter', 30).map(f => f.name.toLowerCase()); ok(pb.length === new Set(pb).size, 'no duplicate names');
      r = searchLocal('rice white cooked'); ok(r.length && r[0].n.kcal > 100 && r[0].n.kcal < 160, 'cooked rice ~130 kcal: ' + r[0]?.name);
      const p = await offProduct('123456789012');
      ok(p && p.n.kcal === 250 && p.n.na === 400, 'OFF product parsed (sodium g→mg)'); ok(p.code === '123456789012', 'keeps scanned code');
      ok(p.servings.some(s => s[1] === 40), 'serving size from OFF');
      ok(lastOpts?.signal instanceof AbortSignal, 'lookups time out instead of hanging');
      ok(await offProduct('111') === null, 'product without kcal = not found');
      let msg = ''; await offSearch('bar').catch(e => msg = e.message); ok(/internet|online|reach/i.test(msg), 'offline search gives a readable error: ' + msg);
      window.gem = async () => ({ items: [{ name: 'Burrito', grams: 300, kcal: 600, p: 30, c: 70, f: 20, fiber: 8 }] });
      const ai = await aiFoods('chicken burrito'); ok(ai[0].n.kcal === 200 && ai[0].src === 'ai' && ai[0].servings[0][1] === 300, 'AI item stored per 100 g');
      saveFood(p); saveFood({ ...p, name: 'Test Bar again' });
      ok(Object.values(S.foods).filter(f => f.code === '123456789012').length === 1, 'same barcode saved once');
      ok(searchMine('test bar').length === 1, 'My Foods search finds it');
      ok(nutrFor(p, 150).kcal === 375, 'nutrFor scales to grams');
    } finally { restore(); }
    return 'foods ok';
  }

  async function checkTab() {
    fresh(); tab = 'fitness'; render();
    ok(/set up/i.test($('#view').textContent), 'setup prompt before setup');
    setUp(); ok(S.fit.setup && S.fit.targets.kcal === 2209, 'setup saves targets'); ok(S.weights.length === 1, 'setup logs starting weight');
    const id = saveFood({ name: 'Oats', src: 'custom', n: { kcal: 380, p: 13, c: 67, f: 7, fiber: 10 }, servings: [['1 cup', 80]] });
    addMeal(id, 80, 'breakfast'); ok(Math.round(dayTotals(dayKey()).kcal) === 304, 'day total from meal');
    S.foods[id].n.kcal = 500; save(); ok(Math.round(dayTotals(dayKey()).kcal) === 304, 'editing a food keeps past meals');
    render(); ok($('#view').textContent.includes('Oats'), 'meal listed');
    delMeal(S.meals[0].id); ok(S.meals.length === 0, 'meal deleted');
    logWeight(79.5); logWeight(79.2); ok(S.weights.filter(w => w.day === dayKey()).length === 1 && latestKg() === 79.2, 'one weigh-in per day, latest wins');
    tab = 'home'; render(); ok(/left/i.test($('#view').textContent) && $('#view').innerHTML.includes("go('fitness')"), 'home card');
    S.meals = []; S.weights = []; tab = 'fitness'; render(); ok($('#view').innerHTML.length > 200, 'tab renders with no data');
    ok(/^\d+$/.test($('.ringlbl b').textContent), 'kcal ring shows a number after Home: ' + $('.ringlbl b').textContent);
    return 'tab ok';
  }

  // Draws a real EAN-13 barcode so the scanner library can be tested without a camera.
  function ean13Canvas(code) {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const R = L.map(s => [...s].map(b => b === '1' ? '0' : '1').join('')), Gc = R.map(s => [...s].reverse().join(''));
    const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    const d = [...code].map(Number); let bits = '101';
    for (let i = 1; i <= 6; i++) bits += (PAR[d[0]][i - 1] === 'L' ? L : Gc)[d[i]];
    bits += '01010'; for (let i = 7; i <= 12; i++) bits += R[d[i]]; bits += '101';
    const m = 3, q = 12, c = document.createElement('canvas'); c.width = (bits.length + 2 * q) * m; c.height = 120;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
    [...bits].forEach((b, i) => { if (b === '1') x.fillRect((q + i) * m, 10, m, 100); });
    return x.getImageData(0, 0, c.width, c.height);
  }

  async function checkScan() {
    fresh(); setUp(); stubFetch();
    try {
      saveFood({ name: 'Saved Bar', code: '96385074', src: 'off', sv: 2, n: { kcal: 100, p: 1, c: 1, f: 1 } });
      await onBarcode('96385074'); ok(fetched === 0 && $('#modal').textContent.includes('Saved Bar'), 'known barcode uses My Foods, no network');
      closeModal(true);
      await onBarcode('0123456789012'); ok(Object.values(S.foods).some(f => f.code === '0123456789012') && $('#modal').textContent.includes('Test Bar'), 'OFF hit saved and opened');
      closeModal(true);
      await onBarcode('5555555555555'); ok(/nutrition label/i.test($('#modal').textContent), 'miss offers the label photo');
      window.takePhoto = async () => IMG;
      window.gem = async (p, s, sc, vision) => { ok(vision === true, 'label read uses vision'); return { name: 'Mystery Chips', servingG: 28, kcal: 150, p: 2, c: 15, f: 10, fiber: 1, sugar: 1, na: 170 }; };
      await snapLabel('5555555555555'); closeModal(true);
      const lf = Object.values(S.foods).find(f => f.code === '5555555555555'); ok(lf && Math.round(lf.n.kcal) === 536, 'label saved per 100 g with barcode');
      fetched = 0; await onBarcode('5555555555555'); ok(fetched === 0, 'label food found next time without network'); closeModal(true);
    } finally { restore(); }
    await loadZXing(); ok(typeof ZXingWASM.readBarcodes === 'function', 'scanner library loaded');
    const res = await ZXingWASM.readBarcodes(ean13Canvas('4006381333931'), { formats: SCAN_FORMATS, tryHarder: true, maxNumberOfSymbols: 1 });
    ok(res[0]?.text === '4006381333931', 'scanner decodes a real EAN-13: ' + JSON.stringify(res[0]?.text));
    return 'scan ok';
  }

  // Nutri-Score fixtures: real Open Food Facts products, expected points/grades are OFF's own 2023 nutriscore_score.
  async function checkScore() {
    fresh(); const ADD = await loadAdditives();
    const P = (name, cats, n, add = [], labels = []) => offFood({ product_name: name, categories_tags: cats, additives_tags: add, labels_tags: labels, nutriments: n }, '1');
    const coke = P('Coca-Cola', ['en:beverages', 'en:carbonated-drinks', 'en:sodas', 'en:colas'], { 'energy-kcal_100g': 44, 'energy-kj_100g': 185, sugars_100g: 10.9, 'saturated-fat_100g': 0, fat_100g: 0, sodium_100g: 0, proteins_100g: 0 }, ['en:e150d']);
    const snick = P('Snickers', ['en:snacks', 'en:bars', 'en:candy-chocolate-bars'], { 'energy-kcal_100g': 481, 'energy-kj_100g': 2018, sugars_100g: 51.8, 'saturated-fat_100g': 7.9, fat_100g: 22.5, sodium_100g: 0.2515, fiber_100g: 4.3, proteins_100g: 8.6, 'fruits-vegetables-legumes-estimate-from-ingredients_100g': 0 }, ['en:e322', 'en:e322i']);
    const nut = P('Nutella', ['en:spreads', 'en:hazelnut-spreads', 'en:confectionary-based-spreads'], { 'energy-kcal_100g': 539, 'energy-kj_100g': 2252, sugars_100g: 56.3, 'saturated-fat_100g': 10.6, fat_100g: 30.9, sodium_100g: 0.0428, fiber_100g: 0, proteins_100g: 6.3 }, ['en:e322']);
    const spag = P('Spaghetti', ['en:pastas', 'en:spaghetti', 'en:dry-durum-wheat-pasta'], { 'energy-kcal_100g': 359, 'energy-kj_100g': 1521, sugars_100g: 3.5, 'saturated-fat_100g': 0.5, fat_100g: 2, sodium_100g: 0.004, fiber_100g: 3, proteins_100g: 13 });
    const mues = P('Muesli', ['en:breakfast-cereals', 'en:mueslis-with-fruits'], { 'energy-kcal_100g': 352, 'energy-kj_100g': 1485, sugars_100g: 14, 'saturated-fat_100g': 0.9, fat_100g: 5.8, sodium_100g: 0.012, fiber_100g: 10, proteins_100g: 11, 'fruits-vegetables-legumes-estimate-from-ingredients_100g': 23 }, [], ['en:organic', 'en:eu-organic']);
    const crue = P('Cruesly', ['en:breakfast-cereals', 'en:cereals-with-nuts'], { 'energy-kcal_100g': 462, 'energy-kj_100g': 1913, sugars_100g: 12, 'saturated-fat_100g': 2, fat_100g: 19, sodium_100g: 0, fiber_100g: 10, proteins_100g: 8.5, 'fruits-vegetables-legumes-estimate-from-ingredients_100g': 0, 'fruits-vegetables-nuts-estimate-from-ingredients_100g': 10.7 });
    for (const [f, pts, g] of [[coke, 12, 'e'], [snick, 29, 'e'], [nut, 31, 'e'], [spag, 0, 'a'], [mues, -2, 'a'], [crue, 1, 'b']]) {
      const ns = nutriScore(f); ok(ns && ns.points === pts && ns.grade === g, `${f.name} Nutri-Score ${pts}/${g}, got ${ns?.points}/${ns?.grade}`);
    }
    ok(scoreCat(coke) === 'drink' && scoreCat(crue) === 'general', 'categories: cola is a drink, nut cereal is general');
    const water = P('Spring water', ['en:beverages', 'en:waters', 'en:spring-waters'], { 'energy-kcal_100g': 0, sugars_100g: 0, sodium_100g: 0 });
    let h = healthScore(water); ok(nutriScore(water).grade === 'a' && h.score === 90, 'water: A and 90, got ' + h?.score);
    h = healthScore(mues); ok(h.organic === 10 && h.label === 'Excellent' && h.score >= 75, 'organic muesli excellent: ' + h.score);
    h = healthScore({ ...spag, additives: ['e250'] }); ok(h.score <= 49 && h.additives === 0 && h.adds[0].risk === 3, 'high-risk additive caps at 49: ' + h.score);
    ok(healthScore({ ...spag, additives: ['e211'] }).additives === 15 && healthScore({ ...spag, additives: ['e211', 'e471'] }).additives === 9, 'additive points 30-15-6');
    ok(healthScore(snick).adds.length === 1, 'additive sub-codes (e322i) fold into their base code');
    ok(healthScore({ name: 'Burrito', src: 'ai', n: { kcal: 200, p: 10, c: 20, f: 8 } }) === null, 'AI estimates get no score');
    const bare = offFood({ product_name: 'Plain thing', nutriments: { 'energy-kcal_100g': 100 } }, '2');
    ok(scoreCat(bare) === 'general' && healthScore(bare)?.score >= 0, 'product without categories or additives still scores');
    const sp = healthScore(spag); ok(sp.positives.some(x => x.k === 'sugars' && x.q === 'Low' && x.cls === 'ex'), 'low sugar listed as a positive');
    ok(sp.positives.some(x => x.k === 'protein' && x.q === 'Excellent amount'), 'protein: Excellent amount');
    const dfood = { name: 'D food', src: 'off', organic: true, additives: [], n: { kcal: 500, sugar: 20, satfat: 3, na: 0, p: 0, fiber: 0 } };
    ok(nutriScore(dfood).grade === 'd' && healthScore(dfood).score === 49, 'Nutri-Score D caps the total at 49, got ' + healthScore(dfood).score);
    ok(healthScore(snick).negatives[0].k === 'sugars' && healthScore(snick).negatives[0].cls === 'bad' && healthScore(snick).negatives[0].q === 'Too sugary', 'Snickers: sugar is the worst negative');
    const apple = usdaFood({ name: 'Apples, raw, with skin', v: [52, 0.26, 13.8, 0.17, 2.4, 10.4, 1], por: [], cat: 9 });
    ok(apple.fv === 100 && healthScore(apple).limited && healthScore(apple).label === 'Excellent', 'USDA apple: fruit 100%, nutrition-only, excellent');
    const tea = usdaFood({ name: 'Alcoholic beverage, beer, regular, all', v: [43], por: [], cat: 28 }); ok(healthScore(tea) === null, 'alcohol gets no score');
    return 'score ok';
  }

  async function checkSheet() {
    fresh(); setUp(); stubFetch();
    try {
      await onBarcode('0123456789012');
      ok(/\d+\s*\/\s*100/.test($('#modal').textContent) && /Add to diary/.test($('#modal').textContent), 'scan opens the product sheet with a score');
      ok(S.meals.length === 0, 'scanning does not log food');
      ok(S.scans.length === 1 && S.scans[0].code === '0123456789012', 'scan saved to history');
      closeModal(true); await onBarcode('0123456789012'); ok(S.scans.length === 1, 're-scan does not duplicate history');
      $('#modal').querySelector('button.mag').click(); ok($('#amt'), 'Add to diary opens the amount sheet'); ok($('#modal .sc'), 'amount sheet shows the score dot');
      closeModal(true);
      for (let i = 0; i < 120; i++) addScan('9' + String(i).padStart(7, '0'));
      ok(S.scans.length === 100 && S.scans.at(-1).code === '90000119', 'history capped at 100, newest last');
      S.scans = [{ code: '0123456789012', t: now() }]; scansSheet(); ok($('#modal').textContent.includes('Test Bar'), 'history lists the product');
      delScan('0123456789012'); ok(!S.scans.length, 'history entry removed'); closeModal(true);
      const old = saveFood({ name: 'Old Bar', code: '123456789012', src: 'off', n: { kcal: 250, p: 10, c: 30, f: 9 } });
      await productSheet(old); ok(S.foods[old].sv === 2 && Array.isArray(S.foods[old].additives), 'phase 1 food re-fetched for score data');
      const n = fetched; closeModal(true); await productSheet(old); ok(fetched === n, 'and only once'); closeModal(true);
      FS.q = 'test bar'; ok(resultsHTML().includes('class="sc '), 'search rows show score dots'); FS.q = '';
      await productSheet({ name: 'Burrito', src: 'ai', n: { kcal: 200, p: 10, c: 20, f: 8 } }); ok(/not rated/i.test($('#modal').textContent), 'AI food shows not rated'); closeModal(true);
    } finally { restore(); }
    return 'sheet ok';
  }

  async function checkAlt() {
    fresh(); setUp(); stubFetch(); await loadAdditives();
    const good = { 'energy-kcal_100g': 359, 'energy-kj_100g': 1521, sugars_100g: 3.5, 'saturated-fat_100g': 0.5, fat_100g: 2, sodium_100g: 0.004, fiber_100g: 3, proteins_100g: 13 };
    const bad = { 'energy-kcal_100g': 481, sugars_100g: 51.8, 'saturated-fat_100g': 7.9, fat_100g: 22.5, sodium_100g: 0.25, proteins_100g: 8.6 };
    const prod = (code, name, n, extra = {}) => ({ code, product_name: name, brands: 'Acme', categories_tags: ['en:snacks', 'en:bars'], nutriments: n, additives_tags: [], labels_tags: [], ...extra });
    altProducts = [prod('1', 'Good A', good), prod('2', 'Good B', good, { labels_tags: ['en:organic'] }), prod('3', 'Good C', good), prod('4', 'Good D', good), prod('5', 'Good E', good), prod('6', 'Good F', good),
      prod('7', 'Worse', bad), prod('777', 'Current', bad), prod('8', 'Good A', good)];
    try {
      const cur = offFood(prod('777', 'Current', bad), '777'), cs = healthScore(cur).score;
      const alts = await offAlternatives(cur, cs);
      ok(alts.length === 5, 'max 5 alternatives, got ' + alts.length);
      const sc = alts.map(a => healthScore(a).score); ok(sc.every((s, i) => s >= cs + 10 && (!i || s <= sc[i - 1])), 'better by 10+, sorted best first: ' + sc);
      ok(alts[0].name === 'Good B' && !alts.some(a => a.code === '777' || a.name === 'Worse'), 'organic best first, current and worse left out');
      ok(new Set(alts.map(a => a.name)).size === alts.length, 'no duplicate names');
      const n = fetched; await offAlternatives(cur, cs); ok(fetched === n, 'alternatives cached');
      await productSheet(cur); await new Promise(r => setTimeout(r, 50)); ok(/Better choices/.test($('#alts')?.textContent) && $('#alts .sc'), 'sheet shows better choices with dots');
      altProducts = 'fail'; const cur2 = offFood(prod('778', 'Other', bad, { categories_tags: ['en:cookies'] }), '778');
      await productSheet(cur2); await new Promise(r => setTimeout(r, 50)); ok(/Couldn.t load alternatives/.test($('#alts').textContent) && /Retry/.test($('#alts').textContent), 'failed search shows retry');
      altProducts = [prod('9', 'Worse 2', bad, { categories_tags: ['en:candies'] })]; const cur3 = offFood(prod('779', 'Best', good, { categories_tags: ['en:candies'] }), '779');
      await productSheet(cur3); await new Promise(r => setTimeout(r, 50)); ok(/no better choices/i.test($('#alts').textContent), 'nothing better shows a message');
      altProducts = u => u.includes('en%3Arare-bars') ? [] : u.includes('en%3Abars') ? [prod('11', 'Broad Good', good)] : [];
      const narrow = offFood(prod('780', 'Narrow', bad, { categories_tags: ['en:snacks', 'en:bars', 'en:rare-bars'] }), '780');
      const na = await offAlternatives(narrow, healthScore(narrow).score); ok(na.length === 1 && na[0].name === 'Broad Good', 'narrow category falls back to the broader one');
      await productSheet(usdaFood({ name: 'Bananas, raw', v: [89, 1.1, 22.8, 0.3, 2.6, 12.2, 1], por: [], cat: 9 })); ok(!$('#alts'), 'USDA food has no alternatives section');
      closeModal(true);
    } finally { restore(); }
    return 'alt ok';
  }

  async function checkPhoto() {
    fresh(); setUp(); window.takePhoto = async () => IMG; let vis = null, calls = 0; const sent = [];
    window.gem = async (parts, sys, schema, vision) => { calls++; vis = vision; sent.push(JSON.stringify(parts.filter(p => p.text))); return { items: [{ name: 'Rice', grams: 200, kcal: 260, p: 5, c: 56, f: 1, fiber: 1 }, { name: 'Chicken', grams: 150, kcal: 248, p: 46, c: 0, f: 5, fiber: 0 }] }; };
    await mealPhoto(); ok(vis === true && $('#modal').textContent.includes('Rice') && $('#modal').textContent.includes('Chicken'), 'photo lists the items (vision check)');
    photoGrams(0, 100); ok(/130 kcal/.test($('#pm-0').textContent), 'editing grams scales macros: ' + $('#pm-0').textContent);
    photoGrams(1, ''); photoAddAll('lunch');
    ok(S.meals.length === 1 && S.meals[0].kcal === 130 && S.meals[0].meal === 'lunch', 'only items with grams are logged');
    ok(Object.values(S.foods).some(f => f.src === 'photo' && f.name === 'Rice' && f.n.kcal === 130), 'saved to My Foods per 100 g');
    await mealPhoto(); $('#pnote').value = 'cooked in butter'; await photoFix(); ok(calls === 3 && sent.at(-1).includes('butter'), 'fix with a note re-asks with the note');
    photoDel(0); ok(!$('#modal').textContent.includes('Rice') && $('#modal').textContent.includes('Chicken'), 'item removed from the list');
    window.gem = async () => ({ items: [] }); await mealPhoto(); ok(/describe it instead/i.test($('#modal').textContent), 'no food found offers describing it');
    window.gem = async () => { throw Error('Daily AI limit reached'); }; await mealPhoto(); ok(/limit/i.test($('#modal').textContent) && /describe it instead/i.test($('#modal').textContent), 'AI error shows the reason');
    closeModal(true); return 'photo ok';
  }

  // Simulated person: i = 0 is the oldest day. True weight moves by (eaten − burned) / 7700; the scale adds noise.
  function sim({ days = 56, kg0 = 85, burn = () => 2600, intake = () => 2100, kcalSd = 200, noise = 0.5, seed = 1, skip = () => false, noWeigh = () => false } = {}) {
    let a = seed >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const N = sd => sd * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    S.meals = []; S.weights = []; let W = kg0;
    for (let i = 0; i < days; i++) {
      const t = now() - (days - 1 - i) * DAY, day = dayKey(t);
      if (!noWeigh(i)) S.weights.push({ day, kg: Math.round((W + N(noise)) * 100) / 100 });
      const kcal = skip(i) ? intake(i) : Math.round(intake(i) + N(kcalSd));
      if (!skip(i)) S.meals.push({ id: 'm' + i, t, day, meal: 'lunch', foodId: 'x', name: 'Sim', g: 100, kcal, p: 0, c: 0, f: 0, fiber: 0 });
      W += (kcal - burn(i)) / 7700;
    }
    save();
  }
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
    S.meals = S.meals.filter(m => ![3, 9, 15].includes(Math.round((now() - m.t) / DAY)));
    ok(Math.abs(balanceAt(adaptData(), dayKey()).burn - base) < 60, 'unlogged days excluded, not zero');
    const d5 = dayKey(now() - 5 * DAY); S.fit.incomplete[d5] = true;
    ok(!(d5 in adaptData().intake), 'not-complete day excluded');
    sim({ days: 5 }); ok(!balanceAt(adaptData(), dayKey()).enough, '5 days is not enough');
    sim({ seed: 1 }); S.meals.forEach(m => m.kcal = 300); b = balanceAt(adaptData(), dayKey()); // under-logging: weight says ~2100 eaten
    ok(b.clamped && b.burn >= b.formula * 0.65 - 1, 'wild numbers clamped to formula ±35%');
    ok(calcTargets(S.fit, 80, 2600).kcal === 2050, 'calcTargets with burn override: 2600 − 550');
    // Scored over 20 simulated people: one unlucky week of scale noise shouldn't fail the check.
    const seeds = [...Array(20)].map((_, i) => i + 1), rms = a => Math.sqrt(a.reduce((x, y) => x + y * y, 0) / a.length), avg = a => a.reduce((x, y) => x + y, 0) / a.length;
    const runs = (o, f) => seeds.map(seed => { sim({ seed, ...o }); return f(burnNow(), adaptData()); });
    const st = runs({}, k => [k.e1 - 2600, k.e2 - 2600, k.sd, k.warn, k.offer]);
    ok(rms(st.map(x => x[0])) <= 80 && rms(st.map(x => x[1])) <= 100, `steady: E1 rms ${Math.round(rms(st.map(x => x[0])))} ≤ 80, E2 rms ${Math.round(rms(st.map(x => x[1])))} ≤ 100`);
    ok(st.every(x => x[2] > 0 && x[2] < 300), 'filter range is sane');
    ok(st.filter(x => x[3]).length <= 2 && st.filter(x => x[4]).length <= 2, 'steady: warning and switch offer rarely appear');
    const d14 = runs({ burn: i => i >= 42 ? 2400 : 2600 }, k => [k.e1 - 2400, k.e2 - 2400]), d28 = runs({ days: 70, burn: i => i >= 42 ? 2400 : 2600 }, k => [k.e1 - 2400, k.e2 - 2400]);
    ok(avg(d14.map(x => x[1])) < avg(d14.map(x => x[0])), `E2 reacts before E1 at 2 weeks: ${Math.round(avg(d14.map(x => x[1])))} vs ${Math.round(avg(d14.map(x => x[0])))}`);
    ok(avg(d28.map(x => x[1])) <= 40 && avg(d28.map(x => x[1])) < avg(d28.map(x => x[0])), `E2 has caught the drop by 4 weeks: ${Math.round(avg(d28.map(x => x[1])))} off`);
    const big = runs({ days: 63, burn: i => i >= 42 ? 2000 : 2600 }, k => k.warn).filter(Boolean).length;
    ok(big >= 10, `early warning on a big burn drop (${big}/20)`);
    const off = runs({ days: 84, burn: i => i >= 42 ? 2000 : 2600 }, k => k.offer === 'filter').filter(Boolean).length;
    ok(off >= 5, `switch offer when the filter predicts better (${off}/20)`);
    sim({ seed: 1, burn: i => i >= 42 ? 2400 : 2600 }); ok(burnSeries(adaptData(), 14).every(x => isFinite(x.e1) && isFinite(x.e2) && isFinite(x.sd)), 'series has no NaN');
    const c = contest(adaptData()); ok(c.n >= 20 && isFinite(c.maeK) && isFinite(c.maeB), 'contest scores ≥ 20 days');
    sim({ seed: 2, skip: i => i >= 30 && i < 37 }); const ks = kalman(adaptData()), at = d => ks.find(x => x.day === dayKey(now() - d * DAY)).E;
    ok(Math.abs(at(19) - at(26)) < 200, '7-day logging gap: E2 moves < 200');
    ok(isFinite(balanceAt(adaptData(), dayKey(now() - 20 * DAY)).burn), 'E1 finite right after the gap');
    fresh(); setUp(); ok(kalman(adaptData()).length === 1 && isFinite(burnNow().e2), 'one weigh-in: filter starts, no NaN');
    return 'adapt ok';
  }

  async function checkCheckin() {
    fresh(); setUp(); const T0 = { ...S.fit.targets }, wd = new Date().getDay();
    ok(S.fit.lastCheck === dayKey() && Number.isInteger(S.fit.checkDay) && !checkinDue(), 'setup starts the week, not due today');
    const fit = { ...S.fit, lastCheck: dayKey(now() - 6 * DAY), checkDay: wd };
    ok(checkinDue(fit), 'due on check-in day after 6 days');
    ok(!checkinDue({ ...fit, lastCheck: dayKey(now() - 3 * DAY) }), 'not due within 6 days');
    ok(checkinDue({ ...fit, lastCheck: dayKey(now() - 9 * DAY), checkDay: (wd + 6) % 7 }), 'missed check-in day is still due');
    ok(!checkinDue({ ...fit, lastCheck: dayKey(now() - 6 * DAY), checkDay: (wd + 1) % 7 }), 'not due before the check-in weekday');
    ok(suggestTargets(S.fit, 80, 2600, { kcal: 2209 }).kcal === 2050, 'burn 2600, lose 0.5 kg → 2050');
    ok(suggestTargets(S.fit, 80, 2600, { kcal: 2600 }).kcal === 2350, '±250 cap');
    ok(suggestTargets({ ...S.fit, sex: 'f' }, 45, 1100, { kcal: 1300 }).kcal === 1200, 'floor wins over cap');
    ok(suggestTargets({ ...S.fit, goal: 'maintain', rateKg: 0 }, 80, 2600, { kcal: 2209 }).kcal === 2459, 'goal changed to maintain: capped +250');
    sim({ seed: 1 }); S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.checkDay = wd; save(); go('fitness');
    ok(/Weekly check-in ready/.test($('#view').textContent), 'check-in card on Fitness');
    checkinSheet(); const txt = $('#modal').textContent;
    ok(/You burn about \d/.test(txt) && /lose 1\.1 lb a week/.test(txt) && /Logged \d\/7 days/.test(txt) && !/NaN|undefined/.test(txt), 'sheet copy in lb, no NaN: ' + txt.slice(0, 200));
    acceptCheckin(); ok(S.fit.targets.kcal !== T0.kcal && S.fit.checks.length === 1 && S.fit.checks[0].accepted && !checkinDue(), 'accept updates targets, logs, not due');
    S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.manual = true; const Tm = { ...S.fit.targets };
    checkinSheet(); ok(/Keep my custom targets/.test($('#modal').textContent), 'custom targets: keep is the main button');
    keepCheckin(); ok(S.fit.targets.kcal === Tm.kcal && S.fit.manual && S.fit.checks.at(-1).accepted === false, 'keep leaves targets alone');
    fresh(); setUp(); S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.checkDay = wd; checkinSheet();
    ok(/7 days/.test($('#modal').textContent) && !/Accept/.test($('#modal').textContent), 'not enough data: explains, no Accept');
    closeModal(true); fresh(); ok(fill({}).fit.checks !== DEF.fit.checks, 'fit state is not shared with DEF');
    S = fill({ fit: { setup: true, targets: T0, heightCm: 180, age: 30 } }); ok(S.fit.engine === 'balance' && Array.isArray(S.fit.checks), 'old save loads with defaults');
    fresh(); setUp(); sim({ seed: 1 }); go('fitness'); toggleIncomplete(dayKey()); ok(S.fit.incomplete[dayKey()] && /Undo/.test($('#view').textContent), 'mark today not complete');
    S.fit.lastCheck = dayKey(now() - 7 * DAY); S.fit.checkDay = wd; go('home'); ok(/Check-in ready/.test($('#view').textContent), 'Home card says check-in ready');
    go('fitness'); return 'checkin ok';
  }

  async function checkBurnUI() {
    fresh(); setUp(); go('fitness'); let t = $('#view').textContent;
    ok(/Calories burned/.test(t) && /7 days/.test(t) && !/NaN|undefined/.test(t), 'new user: formula burn + note, no NaN');
    sim({ seed: 1 }); render(); t = $('#view').textContent;
    ok(/\d,?\d{3} ?kcal\/day/.test(t) && /± \d/.test(t) && $('.bchart polyline') && $('.bchart .band') && !/NaN/.test($('.bchart').outerHTML), 'burn number, range and chart');
    sim({ seed: 1, days: 3 }); render(); ok(($('.bchart polyline')?.getAttribute('points') || '').split(' ').length === 3, 'chart starts at the first weigh-in');
    S.fit.engine = 'filter'; render(); ok(/Tracking model/.test($('#view').textContent), 'engine label follows choice');
    return 'burn ui ok';
  }

  async function all() {
    const out = [];
    for (const f of [checkMath, checkFoods, checkTab, checkScan, checkScore, checkSheet, checkAlt, checkPhoto, checkAdapt, checkCheckin, checkBurnUI]) { try { out.push(await f()); } catch (e) { out.push(f.name + ': ' + e.message); } }
    restore(); fresh(); tab = 'home'; render(); return out;
  }
  return { checkMath, checkFoods, checkTab, checkScan, checkScore, checkSheet, checkAlt, checkPhoto, checkAdapt, checkCheckin, checkBurnUI, all };
})();
