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
  let fetched = 0, lastOpts = null;
  function stubFetch() {
    fetched = 0;
    window.fetch = async (u, o) => {
      u = String(u); if (!u.includes('openfoodfacts')) return realFetch(u, o);
      fetched++; lastOpts = o;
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
      saveFood({ name: 'Saved Bar', code: '96385074', src: 'off', n: { kcal: 100, p: 1, c: 1, f: 1 } });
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

  async function all() {
    const out = [];
    for (const f of [checkMath, checkFoods, checkTab, checkScan]) { try { out.push(await f()); } catch (e) { out.push(f.name + ': ' + e.message); } }
    restore(); fresh(); tab = 'home'; render(); return out;
  }
  return { checkMath, checkFoods, checkTab, checkScan, all };
})();
