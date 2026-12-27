// Barista City — game logic, stations, scoring and UI.
'use strict';
{
const $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt1 = v => (Math.round(v * 10) / 10).toFixed(1);
const SAVE_KEY = 'barista-city-v1';

// ---------------- Save ----------------
const fresh = () => ({ v: 1, lvl: 1, xp: 0, coins: 40, rep: 3, grind: 5, gear: {}, quests: [],
  stats: { served: 0, five: 0, shifts: 0, walkouts: 0, bestShift: 0, bestArt: 0, drinks: {} },
  settings: { mode: 'easy', music: 0.5, amb: 0.6, sfx: 0.85, muted: false }, welcomed: false });
let S = fresh();
try { const raw = localStorage.getItem(SAVE_KEY); if (raw) S = Object.assign(fresh(), JSON.parse(raw)); } catch (e) {}
S.settings = Object.assign(fresh().settings, S.settings || {});
S.stats = Object.assign(fresh().stats, S.stats || {});
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {} }
const tier = id => S.gear[id] || 0;
if (!S.settings.mode) S.settings.mode = S.settings.coach === false ? 'pro' : 'easy';
const mode = () => S.settings.mode || 'easy';
const coachOn = () => mode() !== 'pro';
const MODES = { easy: { name: 'Easy', text: 'Glowing step-by-step hints, patient guests, forgiving scoring. Coins ×0.9.', pay: 0.9 },
  barista: { name: 'Barista', text: 'Hints point to the next station only. Normal patience and scoring.', pay: 1 },
  pro: { name: 'Pro', text: 'No hints or target zones. 15% more points and coins.', pay: 1.15 } };

// ---------------- Runtime state ----------------
const G = { running: false, practice: false, t: 0, dur: 210, spawnIn: 2, guests: [], activeId: null, nextId: 1, res: null, ended: false };
const pf = { dose: 0, dist: 0, tamp: 0, tamped: false, used: false };
const pitcher = { type: null, ml: 0, temp: 5, foam: 0, silky: 0 };
let station = 'cup', brew = null, grinding = null, tamping = null, steaming = null, pouringMilk = null, pouringWater = null;
let whyOpen = false, wandMode = 'stretch', milkChoice = 'whole', live = null, art = null, resultTimer = null;

const newDrink = () => ({ cup: null, layers: [], shot: null, water: 0, waterBeforeShot: false, milk: null, pumps: {},
  toppings: [], whip: false, ice: false, iceCream: false, art: null, shotAfterMilk: false });
const active = () => G.guests.find(g => g.id === G.activeId && g.state !== 'leaving') || null;
const capacity = () => 3 + tier('counter');

// ---------------- Toasts ----------------
function toast(msg, cls = '') {
  const d = document.createElement('div'); d.textContent = msg; if (cls) d.className = cls;
  $('toast').appendChild(d); setTimeout(() => d.remove(), 2600);
  while ($('toast').children.length > 3) $('toast').firstChild.remove();
}

// ---------------- Orders ----------------
function genSpec(lv) {
  const pool = unlockedDrinks(lv);
  const weights = pool.map(d => 1 + (d.lvl >= lv - 1 ? 0.8 : 0));
  let r = Math.random() * weights.reduce((a, b) => a + b, 0), d = pool[0];
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) { d = pool[i]; break; } }
  return specFor(d, lv, true);
}
function specFor(d, lv, mods) {
  const s = { id: d.id, name: d.name, cup: d.cup, shot: d.shot || null, water: d.water || 0, waterFirst: !!d.waterFirst,
    milk: d.milk || 0, foam: d.foam || 'none', milkType: d.milkType || 'whole', cold: !!d.cold, temp: [55, 65],
    pumps: Object.assign({}, d.pumps || {}), toppings: [...(d.toppings || [])], whip: !!d.whip, ice: !!d.ice,
    iceCream: !!d.iceCream, shotLast: !!d.shotLast, artOk: !!d.art, art: null, mods: [], price: d.price };
  if (!mods) return s;
  if (s.milk && !d.milkType && lv >= 2 && Math.random() < 0.35) {
    s.milkType = pick(['oat', 'oat', 'almond', 'soy', 'skim']); s.mods.push(MILKS[s.milkType].name);
  }
  if (s.milk && !s.cold && lv >= 3 && Math.random() < 0.1) {
    if (Math.random() < 0.5) { s.temp = [66, 72]; s.mods.push('Extra hot'); } else { s.temp = [45, 52]; s.mods.push('Kids temp'); }
  }
  if (['latte', 'cappuccino', 'flatwhite', 'breve', 'americano', 'icedlatte'].includes(s.id) && Math.random() < 0.32) {
    const syr = Object.entries(SYRUPS).filter(([k, v]) => v.kind === 'syrup' && v.lvl <= lv).map(([k]) => k);
    const k = pick(syr), n = { demi: 1, glass: 1, cap: 1, tulip: 2, latte: 3, iced: 3 }[s.cup];
    s.pumps[k] = n; s.mods.push(`${SYRUPS[k].name} ×${n}`);
  }
  if (['cappuccino', 'latte', 'mocha', 'flatwhite'].includes(s.id) && Math.random() < 0.28) {
    const k = pick(Object.keys(TOPPINGS).filter(k => k !== 'drizzle' && TOPPINGS[k].lvl <= lv && !s.toppings.includes(k)));
    if (k) { s.toppings.push(k); s.mods.push(`${TOPPINGS[k].name} on top`); }
  }
  if (s.id === 'mocha' && Math.random() < 0.35) { s.whip = true; s.mods.push('Whipped cream'); }
  if (s.artOk && lv >= 3 && Math.random() < 0.38) {
    const pats = Object.keys(LATTE_ART).filter(k => k !== 'free' && LATTE_ART[k].lvl <= lv);
    s.art = pick(pats); s.mods.push(`${LATTE_ART[s.art].name} art please`);
  }
  return s;
}
function specLine(s) {
  const p = [CUPS[s.cup].name + ' ' + CUPS[s.cup].size];
  if (s.iceCream) p.push('1 scoop ice cream');
  if (s.ice) p.push('ice');
  for (const [k, n] of Object.entries(s.pumps)) p.push(`${SYRUPS[k].name} ×${n}`);
  if (s.water && s.waterFirst) p.push(`${s.water} ml hot water first`);
  if (s.shot && !s.shotLast) p.push(SHOTS[s.shot].name.toLowerCase() + ' ' + SHOTS[s.shot].yield.join('–') + ' g');
  if (s.water && !s.waterFirst) p.push(`${s.water} ml hot water`);
  if (s.milk) p.push(`${s.milk} ml ${MILKS[s.milkType].name.toLowerCase()}${s.cold ? ' (cold)' : ', ' + FOAMS[s.foam].name.toLowerCase() + ' ' + FOAMS[s.foam].range.join('–') + '%, ' + s.temp.join('–') + ' °C'}`);
  if (s.shot && s.shotLast) p.push('shots poured on top last');
  if (s.whip) p.push('whipped cream');
  for (const k of s.toppings) p.push(TOPPINGS[k].name.toLowerCase());
  if (s.art) p.push(LATTE_ART[s.art].name.toLowerCase() + ' latte art');
  return p.join(' · ');
}

// ---------------- Guests ----------------
const SKINS = ['#f3d2b3', '#e5b48f', '#c98d62', '#a46a43', '#7a4b2d', '#5a361f'];
const HAIRS = ['#2a1a12', '#4b2e1c', '#7a4a24', '#c58b3f', '#e3c27a', '#8a8a8a', '#a3362b', '#1e1e2a'];
const SHIRTS = ['#2aa392', '#e2564a', '#3c6fb4', '#f2b632', '#8e5bb5', '#5c8a3c', '#e98aa6', '#2f3b52', '#d98a3a'];
function spawnGuest(spec) {
  const lv = S.lvl;
  const types = Object.entries(GUEST_TYPES).filter(([k, t]) => !t.lvl || t.lvl <= lv);
  let r = Math.random() * types.reduce((a, [, t]) => a + t.w, 0), type = 'regular';
  for (const [k, t] of types) { r -= t.w; if (r <= 0) { type = k; break; } }
  spec = spec || genSpec(lv);
  const used = G.guests.filter(g => g.state !== 'leaving').map(g => g.slot);
  let slot = 0; while (used.includes(slot)) slot++;
  const complexity = 60 + (spec.shot ? 15 : 0) + (spec.milk ? 25 : 0) + (spec.art ? 15 : 0) + Object.keys(spec.pumps).length * 5 + spec.toppings.length * 4;
  const maxP = complexity * GUEST_TYPES[type].patience * (1 + 0.1 * tier('decor')) * (mode() === 'easy' ? 1.6 : 1) * (G.practice ? 99 : 1);
  const g = { id: G.nextId++, name: pick(NAMES), type, spec, patience: maxP, maxP, slot, state: 'walking', drink: newDrink(), born: G.t,
    look: { skin: pick(SKINS), hair: pick(HAIRS), style: Math.floor(Math.random() * 6), shirt: pick(SHIRTS), acc: Math.floor(Math.random() * 6) },
    rush: isRush() };
  if (G.practice) { g.name = 'Practice'; g.type = 'regular'; }
  G.guests.push(g);
  SFX.play('door');
  renderScene(); renderTickets();
  setTimeout(() => { if (g.state === 'walking') { g.state = 'waiting'; renderScene(); if (!G.activeId) selectGuest(g.id); } }, 950);
  return g;
}
function selectGuest(id) {
  G.activeId = id; SFX.play('tap');
  renderTickets(); renderScene(); renderDrinkBar(); renderStation(); renderRail();
}
function removeGuest(g, how) {
  g.state = 'leaving'; g.left = how;
  const wasActive = G.activeId === g.id;
  if (wasActive) { G.activeId = null; const next = G.guests.find(x => x.state === 'waiting'); if (next) G.activeId = next.id; }
  if (brew && brew.guest === g) brew.guest = null;
  renderScene(); renderTickets();
  if (wasActive) { renderDrinkBar(); renderStation(); renderRail(); }
  setTimeout(() => { G.guests = G.guests.filter(x => x !== g); renderScene(); }, 1000);
}
function isRush() { const f = G.t / G.dur; return G.running && !G.practice && f > 0.35 && f < 0.65; }

// ---------------- Scoring ----------------
function inRange(v, [a, b]) { return v >= a && v <= b; }
function bandScore(v, [a, b], tol) { if (mode() === 'easy') tol *= 1.7; if (v >= a && v <= b) return 1; const d = v < a ? a - v : v - b; return clamp(1 - d / tol, 0, 1); }
function evaluate(g) {
  const s = g.spec, d = g.drink, items = [];
  const add = (label, sc, w, note) => items.push({ label, s: clamp(sc, 0, 1), w, note: note || '' });
  add('Cup', d.cup === s.cup ? 1 : 0.3, 1, d.cup === s.cup ? CUPS[s.cup].name : `Use the ${CUPS[s.cup].name.toLowerCase()} (${CUPS[s.cup].size})`);
  // espresso
  if (s.shot) {
    if (!d.shot) add('Espresso', 0, 4, 'No shot was pulled');
    else {
      const T = SHOTS[s.shot], sh = d.shot;
      const ys = bandScore(sh.yield, T.yield, s.shot === 'lungo' ? 8 : 6), ts = bandScore(sh.time, T.time, 8);
      const ds = Math.abs(sh.dose - 18) <= 0.5 ? 1 : Math.abs(sh.dose - 18) <= 1.5 ? 0.75 : clamp(1 - Math.abs(sh.dose - 18) / 4, 0, 1);
      const tps = inRange(sh.tamp, [13, 17]) ? 1 : inRange(sh.tamp, [9, 21]) ? 0.75 : 0.35;
      const dis = sh.dist >= 0.85 ? 1 : 0.4 + sh.dist * 0.6;
      let sc = ys * 0.35 + ts * 0.3 + ds * 0.15 + tps * 0.1 + dis * 0.1;
      if (sh.channel) sc -= 0.12;
      sc *= 1 + [0, 0.03, 0.06, 0.09][tier('machine')] + (tier('portafilter') ? 0.03 : 0);
      const notes = [];
      if (!inRange(sh.yield, T.yield)) notes.push(`${fmt1(sh.yield)} g out, aim ${T.yield.join('–')} g`);
      if (sh.time < T.time[0]) notes.push(`ran fast (${Math.round(sh.time)} s): grind finer`);
      else if (sh.time > T.time[1]) notes.push(`ran slow (${Math.round(sh.time)} s): grind coarser`);
      if (ds < 1) notes.push(`dose ${fmt1(sh.dose)} g, aim 18 g`);
      if (tps < 1) notes.push(`tamp ${Math.round(sh.tamp)} kg, aim 13–17`);
      if (sh.channel) notes.push('channeling: level the bed better');
      add(T.name, sc, 3, notes.join('; ') || `${fmt1(sh.yield)} g in ${Math.round(sh.time)} s. Lovely.`);
      g.shotScore = sc;
    }
  } else if (d.shot) add('Espresso', 0.2, 2, 'This drink has no espresso');
  // water
  if (s.water) {
    let sc = d.water ? bandScore(d.water, [s.water * 0.9, s.water * 1.1], s.water * 0.4) : 0, note = `${Math.round(d.water)} ml, aim ${s.water} ml`;
    if (s.waterFirst && d.water && !d.waterBeforeShot) { sc *= 0.6; note = 'Water goes in first so the crema stays on top'; }
    add('Hot water', sc, 1.5, note);
  } else if (d.water > 5) add('Hot water', 0.2, 1.5, 'No water in this drink');
  // milk
  if (s.milk) {
    if (!d.milk) add('Milk', 0, 4, 'Milk is missing');
    else {
      const m = d.milk;
      add('Milk type', m.type === s.milkType ? 1 : 0, 1.5, m.type === s.milkType ? MILKS[m.type].name : `They asked for ${MILKS[s.milkType].name.toLowerCase()}`);
      add('Milk amount', bandScore(m.ml, [s.milk * 0.88, s.milk * 1.12], s.milk * 0.4), 1.5, `${Math.round(m.ml)} ml, aim ${s.milk} ml`);
      if (s.cold) add('Cold milk', m.temp < 12 ? 1 : 0.2, 1.5, m.temp < 12 ? 'Nice and cold' : 'Iced drinks use cold milk, no steaming');
      else {
        let ts = bandScore(m.temp, s.temp, 8), tn = `${Math.round(m.temp)} °C, aim ${s.temp.join('–')} °C`;
        if (m.temp > 74) { ts = 0.15; tn = `${Math.round(m.temp)} °C: scalded milk loses its sweetness`; }
        add('Milk temperature', ts, 1.5, tn);
        const F = FOAMS[s.foam];
        let fs = bandScore(m.foam, F.range, 10), fn = `foam grew ${Math.round(m.foam)}%, ${F.name.toLowerCase()} is ${F.range.join('–')}%`;
        if (m.foam > 8 && m.silky < 0.5) { fs -= 0.15; fn += '; big bubbles: texture longer after stretching'; }
        add('Foam', fs, 1.5, fn);
        g.milkScore = (ts + fs) / 2;
      }
    }
  } else if (d.milk) add('Milk', 0.1, 3, 'This drink has no milk');
  // syrups
  const keys = new Set([...Object.keys(s.pumps), ...Object.keys(d.pumps)]);
  if (keys.size) {
    let sc = 1; const notes = [];
    for (const k of keys) { const need = s.pumps[k] || 0, got = d.pumps[k] || 0;
      if (need !== got) { sc -= need === 0 ? 0.4 : got === 0 ? 0.6 : 0.25 * Math.abs(need - got); notes.push(`${SYRUPS[k].name}: ${got} of ${need} pumps`); } }
    add('Syrup & sauce', sc, 1.5, notes.join('; ') || 'Spot on');
  }
  const tk = new Set([...s.toppings, ...d.toppings]);
  if (tk.size) {
    let sc = 1; const notes = [];
    for (const k of tk) { const need = s.toppings.includes(k), got = d.toppings.includes(k);
      if (need && !got) { sc -= 0.5; notes.push(`add ${TOPPINGS[k].name.toLowerCase()}`); }
      if (!need && got) { sc -= 0.3; notes.push(`no ${TOPPINGS[k].name.toLowerCase()}`); } }
    add('Toppings', sc, 1, notes.join('; ') || 'Spot on');
  }
  if (s.whip || d.whip) add('Whipped cream', s.whip === d.whip ? 1 : 0.2, 1, s.whip === d.whip ? 'Yes' : s.whip ? 'Add whipped cream' : 'No whipped cream for this one');
  if (s.ice || d.ice) add('Ice', s.ice === d.ice ? 1 : 0.1, 1.5, s.ice === d.ice ? 'Yes' : s.ice ? 'Iced drinks need ice first' : 'No ice in a hot drink');
  if (s.iceCream || d.iceCream) add('Ice cream', s.iceCream === d.iceCream ? 1 : 0.1, 2, s.iceCream === d.iceCream ? 'Yes' : s.iceCream ? 'Add a scoop of ice cream' : 'No ice cream');
  if (s.shotLast && d.shot && d.milk) add('Layering', d.shotAfterMilk ? 1 : 0.5, 1, d.shotAfterMilk ? 'Shots on top. Beautiful layers.' : 'Steam the milk first, then pour the shots on top');
  if (s.art) {
    const a = d.art; let sc = 0, n = `They wanted a ${LATTE_ART[s.art].name.toLowerCase()}`;
    if (a) { sc = a.pattern === s.art ? a.score : a.score * 0.5; n = a.pattern === s.art ? `${LATTE_ART[a.pattern].name} ${Math.round(a.score * 100)}%` : `${LATTE_ART[a.pattern].name} poured, they wanted a ${LATTE_ART[s.art].name.toLowerCase()}`; }
    add('Latte art', sc, 2, n);
  }
  const vol = volume(d), cap = d.cup ? CUPS[d.cup].ml : 999;
  if (vol > cap * 1.04) add('Fill', 0.3, 1.5, `Overflowing: ${Math.round(vol)} ml in a ${cap} ml cup`);
  let q = items.reduce((a, i) => a + i.s * i.w, 0) / items.reduce((a, i) => a + i.w, 0);
  if (!s.art && d.art) q += d.art.score * 0.05;
  q -= GUEST_TYPES[g.type].strict;
  if (mode() === 'easy') q += (1 - q) * 0.2;
  q = clamp(q, 0, 1);
  const stars = q >= 0.9 ? 5 : q >= 0.78 ? 4 : q >= 0.62 ? 3 : q >= 0.45 ? 2 : 1;
  return { items, q, stars };
}
function volume(d) { return d.layers.reduce((a, l) => a + l.ml, 0) + (d.milk && !d.milk.cold ? d.milk.ml * d.milk.foam / 100 : 0); }

// ---------------- Serving ----------------
function serve() {
  const g = active();
  if (!g) { toast('Pick an order first'); return; }
  if (!g.drink.cup) { toast('Put the drink in a cup first', 'warn'); station = 'cup'; renderStation(); renderRail(); return; }
  if (brew && brew.drink === g.drink) { toast('The shot is still pouring'); return; }
  SFX.play('bell');
  const ev = evaluate(g), sp = clamp(g.patience / g.maxP, 0, 1), T = GUEST_TYPES[g.type], coachMul = MODES[mode()].pay;
  let coins = 0, tip = 0, points = 0, xp = 0;
  if (!G.practice) {
    coins = Math.round(g.spec.price * (0.6 + ev.q * 0.8) * coachMul);
    tip = Math.round(g.spec.price * ev.q * ev.q * sp * T.tip * (tier('tipjar') ? 1.2 : 1) * coachMul);
    if (tier('pastry') && ev.stars >= 4) coins += 2;
    points = Math.round((ev.q * 100 + sp * 40 + (g.drink.art ? g.drink.art.score * 30 : 0)) * coachMul);
    xp = [0, -8, 1, 6, 10, 14][ev.stars] + (g.drink.art && g.drink.art.score > 0.75 ? 3 : 0);
    const R = G.res; R.served++; R.stars.push(ev.stars); R.coins += coins + tip; R.tips += tip; R.points += points; R.xp += xp;
    if (g.rush) R.rush++;
    S.coins += coins + tip; S.rep = clamp(S.rep * 0.9 + ev.stars * 0.1, 0, 5);
    S.stats.served++; if (ev.stars === 5) S.stats.five++; S.stats.drinks[g.spec.id] = (S.stats.drinks[g.spec.id] || 0) + 1;
    if (g.drink.art) S.stats.bestArt = Math.max(S.stats.bestArt, g.drink.art.score);
    questEvent('drink', g.spec.id); if (ev.stars === 5) questEvent('five');
    if (g.shotScore >= 0.9) questEvent('shot'); if (g.milkScore >= 0.9) questEvent('milk');
    if (g.drink.art && g.drink.art.score >= 0.75) questEvent('art');
    if (g.drink.milk && PLANT_MILKS.includes(g.drink.milk.type)) questEvent('plant');
    if (g.rush) questEvent('rush');
    addXp(xp);
    floatText(g, `+${coins + tip}`);
    setTimeout(() => SFX.play(ev.stars >= 3 ? 'coin' : 'fail'), 350);
  } else setTimeout(() => SFX.play(ev.stars >= 4 ? 'sparkle' : 'tap'), 350);
  g.mood = ev.stars >= 4 ? 2 : ev.stars >= 3 ? 1 : 0;
  showResult(g, ev, { coins, tip, points, xp });
  removeGuest(g, 'served');
  updateTop(); save();
}
function floatText(g, txt) {
  const el = document.querySelector(`[data-gid="${g.id}"]`); if (!el) return;
  const r = el.getBoundingClientRect(), s = $('scene').getBoundingClientRect();
  const f = document.createElement('div'); f.className = 'float'; f.textContent = txt;
  f.style.left = (r.left + r.width / 2 - s.left) + 'px'; f.style.top = (r.top - s.top) + 'px';
  $('scene').appendChild(f); setTimeout(() => f.remove(), 1500);
}
function starRow(n) {
  const p = '<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/>';
  return `<div class="stars">${[1, 2, 3, 4, 5].map(i => `<svg viewBox="0 0 24 24" class="${i <= n ? 'on' : ''}">${p}</svg>`).join('')}</div>`;
}
function checkList(items) {
  return `<ul class="checks">${items.map(i => `<li class="${i.s >= 0.85 ? 'g' : i.s >= 0.5 ? 'm' : 'b'}"><i>${i.s >= 0.85 ? '✓' : i.s >= 0.5 ? '~' : '✗'}</i><span>${i.label}<small>${i.note}</small></span><em>${Math.round(i.s * 100)}%</em></li>`).join('')}</ul>`;
}
function showResult(g, ev, r) {
  clearTimeout(resultTimer);
  const words = ['', 'Not quite', 'Could be better', 'Good drink', 'Great drink!', 'Perfect cup!'];
  openSheet(`<h2>${words[ev.stars]}</h2>
    <p class="note">${g.name} · ${GUEST_TYPES[g.type].name} · ${g.spec.name}</p>
    ${starRow(ev.stars)}
    ${G.practice ? `<p class="note" style="text-align:center">Quality ${Math.round(ev.q * 100)}%</p>` :
    `<div class="res"><div><b>${r.coins + r.tip}</b><span>coins (${r.tip} tip)</span></div><div><b>${r.points}</b><span>points</span></div><div><b>${r.xp >= 0 ? '+' : ''}${r.xp}</b><span>XP</span></div></div>`}
    ${checkList(ev.items)}
    <button class="big" id="resOk">${G.practice ? 'Back to recipes' : 'Next guest'}</button>`, true);
  $('resOk').onclick = () => { closeSheet(); if (G.practice) { G.practice = false; G.running = false; openRecipes(); } };
  if (!G.practice) resultTimer = setTimeout(() => { if ($('resOk')) closeSheet(); }, 4500);
}

// ---------------- XP, levels, quests ----------------
function addXp(n) {
  const before = S.lvl;
  S.xp += n;
  while (S.xp >= xpNeed(S.lvl)) { S.xp -= xpNeed(S.lvl); S.lvl++; }
  while (S.xp < 0 && S.lvl > 1) { S.lvl--; S.xp += xpNeed(S.lvl); }
  if (S.lvl === 1 && S.xp < 0) S.xp = 0;
  if (S.lvl > before) {
    SFX.play('levelup');
    const nd = DRINKS.filter(d => d.lvl > before && d.lvl <= S.lvl).map(d => d.name);
    toast(`Level ${S.lvl}! ${rankName(S.lvl)}${nd.length ? ' · New: ' + nd.join(', ') : ''}`, 'good');
    if (G.res) G.res.lvlUp = true;
  } else if (S.lvl < before) {
    SFX.play('leveldown'); toast(`Dropped to level ${S.lvl}. Slow down and nail the basics.`, 'warn');
    if (G.res) G.res.lvlDown = true;
  }
  updateTop();
}
function newQuest(exclude) {
  for (let i = 0; i < 30; i++) { const q = pick(QUESTS)(S.lvl); if (q && !exclude.includes(q.kind)) return Object.assign(q, { prog: 0 }); }
  return Object.assign(QUESTS[1](S.lvl), { prog: 0 });
}
function fillQuests() { while (S.quests.length < 3) S.quests.push(newQuest(S.quests.map(q => q.kind))); }
function questEvent(kind, val) {
  S.quests.forEach((q, i) => {
    if (q.kind !== kind) return;
    if (kind === 'drink' && q.drink !== val) return;
    if (kind === 'coins') q.prog = Math.max(q.prog, val); else q.prog++;
    if (q.prog >= q.need) {
      S.coins += q.coins; toast(`Quest done: ${q.text} · +${q.coins} coins`, 'good'); SFX.play('sparkle');
      if (G.res) G.res.quests++;
      S.quests[i] = null; addXp(q.xp);
    }
  });
  S.quests = S.quests.filter(Boolean); fillQuests(); save();
}

// ---------------- Shift flow ----------------
function startShift() {
  SFX.init(); startAudio();
  closeSheet();
  Object.assign(G, { running: true, practice: false, t: 0, dur: 180 + Math.min(S.lvl, 20) * 6, spawnIn: 1.5, guests: [], activeId: null, ended: false,
    res: { served: 0, walkouts: 0, stars: [], coins: 0, tips: 0, points: 0, xp: 0, rush: 0, quests: 0, lvl0: S.lvl } });
  resetBar(); station = 'cup';
  renderAll(); toast('Café is open!', 'good');
}
function startPractice(id) {
  SFX.init(); startAudio(); closeSheet();
  Object.assign(G, { running: true, practice: true, t: 0, dur: 1e9, spawnIn: 1e9, guests: [], activeId: null, ended: false, res: null });
  resetBar(); station = 'cup';
  renderAll();
  spawnGuest(specFor(DRINK[id], S.lvl, false));
}
function resetBar() {
  if (brew) stopBrew(); if (steaming) stopSteam();
  Object.assign(pf, { dose: 0, dist: 0, tamp: 0, tamped: false, used: false });
  Object.assign(pitcher, { type: null, ml: 0, temp: 5, foam: 0, silky: 0 }); art = null;
}
function endShift() {
  G.running = false; G.ended = true;
  const R = G.res, avg = R.stars.length ? R.stars.reduce((a, b) => a + b, 0) / R.stars.length : 0;
  if (R.walkouts === 0 && R.served > 0) questEvent('clean');
  questEvent('coins', R.coins);
  S.stats.shifts++; S.stats.bestShift = Math.max(S.stats.bestShift, R.points);
  const grade = R.served === 0 ? 'D' : avg >= 4.6 && R.walkouts === 0 ? 'S' : avg >= 4 && R.walkouts <= 1 ? 'A' : avg >= 3.2 ? 'B' : avg >= 2.4 ? 'C' : 'D';
  if (grade === 'S') { S.coins += 40; }
  save(); updateTop();
  openSheet(`<h2>Shift complete</h2>
    <div class="grade">${grade}</div>
    <p class="note" style="text-align:center">${grade === 'S' ? 'Flawless service. +40 coin bonus.' : grade === 'A' ? 'A great shift.' : grade === 'B' ? 'Solid work. Watch the details.' : 'Tough shift. Practice the recipes and try again.'}</p>
    <div class="res"><div><b>${R.served}</b><span>guests served</span></div><div><b>${R.walkouts}</b><span>walked out</span></div><div><b>${avg ? avg.toFixed(1) : '–'}</b><span>average stars</span></div>
    <div><b>${R.points}</b><span>points</span></div><div><b>${R.coins}</b><span>coins (${R.tips} tips)</span></div><div><b>${R.xp >= 0 ? '+' : ''}${R.xp}</b><span>XP</span></div></div>
    <p>${R.lvlUp ? `You reached <b>level ${S.lvl}</b>, ${rankName(S.lvl)}.` : R.lvlDown ? `You dropped to level ${S.lvl}.` : `Level ${S.lvl}: ${S.xp} / ${xpNeed(S.lvl)} XP.`} Café rating ${S.rep.toFixed(1)} stars.${R.points >= S.stats.bestShift && R.points > 0 ? ' New best shift!' : ''}</p>
    <div class="row"><button class="big" id="againBtn">Next shift</button><button class="big warm" id="shopBtn2">Upgrades</button></div>`, true);
  $('againBtn').onclick = startShift; $('shopBtn2').onclick = openShop;
}
function walkout(g) {
  if (G.practice) return;
  G.res.walkouts++; S.stats.walkouts++; S.rep = clamp(S.rep * 0.9 + 0.4, 0, 5);
  g.mood = 0; SFX.play('walkout'); toast(`${g.name} got tired of waiting and left`, 'warn');
  G.res.xp -= 12; addXp(-12);
  removeGuest(g, 'walkout');
}

// ---------------- Main loop ----------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  try { tick(dt); } catch (e) { console.error(e); }
  requestAnimationFrame(frame);
}
function tick(dt) {
  if (G.running) {
    G.t += dt;
    if (!G.practice) {
      G.spawnIn -= dt;
      const waiting = G.guests.filter(g => g.state !== 'leaving').length;
      if (G.spawnIn <= 0 && G.t < G.dur) {
        if (waiting < capacity()) spawnGuest();
        const base = clamp(38 - S.lvl * 1.1 - (S.rep - 3) * 3, 13, 40);
        G.spawnIn = base * (mode() === 'easy' ? 1.35 : 1) * (isRush() ? (mode() === 'easy' ? 0.7 : 0.55) : 1) / (tier('sign') ? 1.2 : 1) * rnd(0.8, 1.2);
      }
      for (const g of G.guests) {
        if (g.state !== 'waiting') continue;
        g.patience -= dt * (g.id === G.activeId ? 0.6 : 1);
        if (g.patience <= 0) walkout(g);
      }
      if (G.t >= G.dur && !G.guests.some(g => g.state !== 'leaving') && !G.ended) endShift();
    }
  }
  // grinder
  if (grinding) {
    const rate = [2.0, 3.0, 3.0][tier('grinder')];
    pf.dose = Math.min(24, pf.dose + rate * dt);
  }
  if (tamping) { tamping.kg = Math.min(32, tamping.kg + 11 * dt); }
  if (brew) tickBrew(dt);
  if (steaming) tickSteam(dt);
  if (pouringMilk) {
    const cap = tier('pitcher') === 2 ? 600 : 350;
    pitcher.ml = Math.min(cap, pitcher.ml + 45 * dt);
    if (pitcher.ml >= cap) { stopMilkPour(); toast('The pitcher is full'); }
  }
  if (pouringWater) {
    const d = pouringWater.drink; d.water += 30 * dt;
    const L = d.layers[d.layers.length - 1]; if (L && L.k === 'water') L.ml += 30 * dt;
  }
  if (art && art.holdBase) artBase(dt);
  if (art && art.pouring) artDraw(dt);
  if (live) live();
  liveCommon();
}

function liveCommon() {
  // clock
  if (G.running && !G.practice) {
    const mins = Math.min(1, G.t / G.dur) * 240, h = 7 + Math.floor(mins / 60), m = Math.floor(mins % 60);
    $('clock').textContent = G.t >= G.dur ? 'Closing' : `${h}:${String(m).padStart(2, '0')}`;
    $('rushTag').hidden = !isRush();
  } else { $('clock').textContent = G.practice ? 'Practice' : 'Closed'; $('rushTag').hidden = true; }
  // patience rings and tickets
  for (const g of G.guests) {
    const f = clamp(g.patience / g.maxP, 0, 1), col = f > 0.5 ? '#2aa392' : f > 0.25 ? '#f2b632' : '#e2564a';
    const ring = document.querySelector(`[data-gid="${g.id}"] .ring`);
    if (ring) { ring.setAttribute('stroke-dasharray', `${f * 56.5} 56.5`); ring.setAttribute('stroke', col); }
    const bar = document.querySelector(`[data-tid="${g.id}"] .pat`);
    if (bar) { bar.style.width = (f * 100) + '%'; bar.style.background = col; }
    const mood = g.state === 'leaving' ? g.mood : f > 0.5 ? 2 : f > 0.25 ? 1 : 0;
    if (mood !== g.shownMood) { g.shownMood = mood; const m = document.querySelector(`[data-gid="${g.id}"] .mouth`); if (m) m.setAttribute('d', MOUTHS[mood]); }
  }
  // cup mini (cheap redraw at 10 fps)
  liveBar();
  liveCommon.n = (liveCommon.n || 0) + 1;
  if (liveCommon.n % 4 === 0) applyHint();
  if (liveCommon.n % 6 === 0) { renderCupMini(); renderRailBusy(); }
}

// ---------------- Grinder ----------------
function startGrind() {
  if (pf.used) { SFX.play('knock'); Object.assign(pf, { dose: 0, dist: 0, tamp: 0, tamped: false, used: false }); toast('Knocked out the old puck'); }
  if (pf.tamped) { pf.tamped = false; pf.tamp = 0; }
  if (tier('grinder') === 2) {
    SFX.play('click'); const h = SFX.loop('grind'); grinding = { h, auto: true };
    const need = 18 - pf.dose;
    setTimeout(() => { pf.dose = 18; grinding = null; h.stop(); pf.dist = Math.max(pf.dist, 0.3); }, Math.max(300, need / 3.0 * 1000));
    pf.dose = Math.max(pf.dose, 0); return;
  }
  grinding = { h: SFX.loop('grind') };
}
function stopGrind() {
  if (!grinding || grinding.auto) return;
  grinding.h.stop(); grinding = null;
  pf.dose = Math.min(24, pf.dose + rnd(0, [0.5, 0.25, 0][tier('grinder')]));
  pf.dist = Math.min(pf.dist, 0.3);
}

// ---------------- Tamp & distribute ----------------
function addDist(amount) {
  if (pf.dose <= 0) return;
  if (pf.tamped) { if (!addDist.warned) { toast('Already tamped. Grind again to redo it.'); addDist.warned = true; } return; }
  pf.dist = Math.min(1, pf.dist + amount * (tier('dist') === 1 ? 2 : 1));
}
function startTamp() {
  if (pf.dose <= 0) { toast('Grind some coffee first'); return; }
  if (pf.used) { toast('Knock out the used puck at the grinder'); return; }
  if (tier('tamper') === 1) { pf.tamp = 15; pf.tamped = true; SFX.play('tamp'); setTimeout(() => SFX.play('click'), 120); return; }
  tamping = { kg: 0 };
}
function stopTamp() {
  if (!tamping) return;
  pf.tamp = tamping.kg; pf.tamped = true; tamping = null; SFX.play('tamp');
  if (pf.tamp < 9) toast('Light tamp: the shot will run fast');
  else if (pf.tamp > 21) toast('Heavy tamp: the shot will choke');
}

// ---------------- Espresso ----------------
function shotTarget(g) { return g && g.spec.shot ? SHOTS[g.spec.shot] : SHOTS.double; }
function startBrew() {
  const g = active();
  if (brew) { stopBrew(); return; }
  if (!g) { toast('Pick an order first'); return; }
  if (!g.drink.cup) { toast('Place a cup under the group first', 'warn'); return; }
  if (pf.used) { toast('Knock out the used puck and grind fresh'); return; }
  if (pf.dose < 5) { toast('The portafilter is empty. Grind first.'); return; }
  if (!pf.tamped) toast('Untamped coffee! The water will rush through.', 'warn');
  const d = g.drink;
  const layer = { k: 'shot', ml: 0, color: d.milk ? '#6b3d20' : '#3b2014' };
  d.layers.push(layer);
  let rate = 1.57 * Math.pow(1.17, S.grind - 5);
  const tp = pf.tamped ? pf.tamp : 0;
  rate *= tp < 9 ? 1.45 : tp < 13 ? 1.12 : tp <= 17 ? 1 : tp <= 22 ? 0.88 : 0.75;
  rate *= Math.pow(18 / pf.dose, 1.6);
  const channel = pf.dist < 0.6 || tp < 8;
  if (channel) rate *= 1.22;
  brew = { guest: g, drink: d, layer, t: 0, yield: (d.shot ? d.shot.yield : 0), add: 0, rate, channel, pre: [6, 4.5, 4, 3.5][tier('machine')],
    dose: pf.dose, tamp: tp, dist: pf.dist, h: SFX.loop('brew'), target: shotTarget(g) };
  SFX.play('lock');
  if (station === 'brew') renderStation(); renderRail();
}
function tickBrew(dt) {
  const b = brew; b.t += dt;
  let flow = 0;
  if (b.t > b.pre) flow = b.rate * clamp((b.t - b.pre) / 2, 0.25, 1);
  else if (b.t > b.pre - 1.5) flow = 0.15;
  b.add += flow * dt; b.layer.ml = b.add;
  b.h.set(clamp(flow / 2, 0, 1));
  if (b.channel && tier('portafilter') && !b.warned && b.t > b.pre + 1) { b.warned = true; toast('Spraying from the basket: that is channeling', 'warn'); }
  if (tier('scale') === 2 && b.add >= (b.target.yield[0] + b.target.yield[1]) / 2) stopBrew();
  else if (b.t > 70) stopBrew();
}
function stopBrew() {
  const b = brew; if (!b) return; brew = null; b.h.stop();
  const d = b.drink, prev = d.shot;
  d.shot = { yield: (prev ? prev.yield : 0) + b.add, time: prev ? prev.time + b.t : b.t, dose: b.dose, tamp: b.tamp, dist: b.dist, channel: b.channel || (prev && prev.channel) };
  if (d.milk) d.shotAfterMilk = true;
  pf.used = true;
  SFX.play('click');
  if (station === 'brew') renderStation(); renderRail(); renderCupMini();
}
function startWater() {
  const g = active(); if (!g) { toast('Pick an order first'); return; }
  if (!g.drink.cup) { toast('Place a cup first', 'warn'); return; }
  const d = g.drink; if (!d.shot && !brew) d.waterBeforeShot = true;
  const L = d.layers[d.layers.length - 1];
  if (!L || L.k !== 'water') d.layers.push({ k: 'water', ml: 0, color: d.shot ? '#5a3522' : '#a8c6d0' });
  pouringWater = { drink: d, h: SFX.loop('water') };
}
function stopWater() { if (!pouringWater) return; pouringWater.h.stop(); pouringWater = null; }

// ---------------- Milk ----------------
function startMilkPour() {
  if (pitcher.ml > 0 && pitcher.type !== milkChoice) { toast('That pitcher has another milk. Dump it first.'); return; }
  if (pitcher.temp > 20) { toast('Do not top up steamed milk. Dump it and start cold.'); return; }
  pitcher.type = milkChoice; pouringMilk = { h: SFX.loop('milk') };
}
function stopMilkPour() { if (!pouringMilk) return; pouringMilk.h.stop(); pouringMilk = null; }
function startSteam() {
  if (pitcher.ml < 15) { toast('Pour some milk into the pitcher first'); return; }
  steaming = { h: SFX.loop('steam') }; steaming.h.set({ mode: wandMode, temp: pitcher.temp });
}
function stopSteam() { if (!steaming) return; steaming.h.stop(); steaming = null; }
function steamPower() { return [1, 1.3, 1.4, 1.6][tier('machine')]; }
function tickSteam(dt) {
  const p = steamPower(), foamy = MILKS[pitcher.type].foamy;
  const heat = (1100 / Math.max(40, pitcher.ml)) * p;
  pitcher.temp = Math.min(90, pitcher.temp + heat * dt);
  if (wandMode === 'stretch') {
    pitcher.foam = Math.min(90, pitcher.foam + 1.1 * heat * foamy * (pitcher.temp < 45 ? 1 : 0.25) * dt);
    pitcher.silky = Math.max(0, pitcher.silky - 0.3 * dt);
  } else if (pitcher.foam > 0) pitcher.silky = Math.min(1, pitcher.silky + dt / 2.6);
  steaming.h.set({ mode: wandMode, temp: pitcher.temp });
  if (tier('thermo') === 2) { const g = active(), tgt = g && g.spec.milk && !g.spec.cold ? (g.spec.temp[0] + g.spec.temp[1]) / 2 : 60;
    if (pitcher.temp >= tgt) { stopSteam(); SFX.play('click'); if (station === 'milk') renderStation(); } }
  if (pitcher.temp > 75 && !tickSteam.w) { tickSteam.w = true; toast('Too hot! The milk is scalding.', 'warn'); setTimeout(() => tickSteam.w = false, 4000); }
}
function pourMilk(withArt) {
  const g = active(); if (!g) { toast('Pick an order first'); return false; }
  if (!g.drink.cup) { toast('Place a cup first', 'warn'); return false; }
  if (pitcher.ml < 5) { toast('The pitcher is empty'); return false; }
  if (steaming) stopSteam();
  const d = g.drink;
  if (d.milk) { toast('This drink already has milk'); return false; }
  d.milk = { type: pitcher.type, ml: pitcher.ml, temp: pitcher.temp, foam: pitcher.temp < 12 ? 0 : pitcher.foam, silky: pitcher.silky, cold: pitcher.temp < 12 };
  const c = MILKS[pitcher.type].color;
  d.layers.push({ k: 'milk', ml: pitcher.ml, color: d.shot ? '#d7b48c' : c });
  if (!withArt) SFX.play('glass');
  Object.assign(pitcher, { type: null, ml: 0, temp: 5, foam: 0, silky: 0 });
  renderCupMini(); renderRail();
  return true;
}
function dumpPitcher() { stopSteam(); stopMilkPour(); Object.assign(pitcher, { type: null, ml: 0, temp: 5, foam: 0, silky: 0 }); SFX.play('dump'); }
function tempWord(t) { return t < 12 ? 'Cold' : t < 35 ? 'Cool' : t < 50 ? 'Warm' : t < 62 ? 'Hot (hand-hot)' : t < 70 ? 'Very hot' : 'Too hot to touch!'; }

// ---------------- Extras ----------------
function needDrink() { const g = active(); if (!g) { toast('Pick an order first'); return null; } if (!g.drink.cup) { toast('Place a cup first', 'warn'); return null; } return g.drink; }
function addPump(k) {
  const d = needDrink(); if (!d) return;
  d.pumps[k] = (d.pumps[k] || 0) + 1;
  const L = d.layers[d.layers.length - 1];
  if (L && L.k === 'syr-' + k) L.ml += PUMP_ML; else d.layers.push({ k: 'syr-' + k, ml: PUMP_ML, color: SYRUPS[k].color });
  SFX.play('pump'); bumpBottle();
}
function clearPumps() {
  const d = needDrink(); if (!d) return;
  if (d.shot || d.milk || d.water) { toast('Too late, the syrup is mixed in. Start over with the bin.'); return; }
  d.pumps = {}; d.layers = d.layers.filter(l => !l.k.startsWith('syr-')); SFX.play('dump');
}
function toggleTop(k) {
  const d = needDrink(); if (!d) return;
  if (d.toppings.includes(k)) d.toppings = d.toppings.filter(x => x !== k); else { d.toppings.push(k); SFX.play(k === 'drizzle' ? 'pump' : 'shake'); }
}
function toggleExtra(k) {
  const d = needDrink(); if (!d) return;
  if (k === 'ice') { if (d.ice) { toast('The ice is already in'); return; } d.ice = true; d.layers.push({ k: 'ice', ml: 60, color: 'rgba(220,240,250,.55)' }); SFX.play('ice'); }
  if (k === 'whip') { d.whip = !d.whip; if (d.whip) SFX.play('whip'); }
  if (k === 'iceCream') { if (d.iceCream) return; d.iceCream = true; d.layers.push({ k: 'icecream', ml: 70, color: '#fbf1d6' }); SFX.play('scoop'); }
}

// ---------------- Cup drawing ----------------
function cupSVG(cupId, d, opt = {}) {
  if (!cupId) return `<svg viewBox="0 0 64 72"><ellipse cx="32" cy="66" rx="22" ry="4" fill="rgba(0,0,0,.25)"/><path d="M14 24h36l-4 40H18z" fill="none" stroke="rgba(247,239,226,.35)" stroke-width="2" stroke-dasharray="4 3"/></svg>`;
  const c = CUPS[cupId], w = c.w * 22, h = c.h * 44, top = 66 - h, bot = 64, bw = w * (c.glass ? 0.85 : 0.72);
  const body = `M${32 - w} ${top} L${32 + w} ${top} L${32 + bw} ${bot - 4} Q${32 + bw} ${bot} ${32 + bw - 4} ${bot} L${32 - bw + 4} ${bot} Q${32 - bw} ${bot} ${32 - bw} ${bot - 4} Z`;
  const inner = `M${32 - w + 2} ${top + 1} L${32 + w - 2} ${top + 1} L${32 + bw - 2} ${bot - 2} L${32 - bw + 2} ${bot - 2} Z`;
  const id = 'c' + Math.random().toString(36).slice(2, 8), H = bot - 2 - (top + 1);
  let y = bot - 2, layers = '';
  const L = d ? d.layers : [];
  for (const l of L) { const lh = l.ml / c.ml * H; if (lh <= 0) continue; y -= lh; layers += `<rect x="0" y="${y}" width="64" height="${lh + 0.6}" fill="${l.color}"/>`;
    if (l.k === 'shot' && lh > 1.5) layers += `<rect x="0" y="${y}" width="64" height="${Math.min(2.5, lh * 0.3)}" fill="#c98a4b" opacity=".85"/>`; }
  if (d && d.milk && !d.milk.cold && d.milk.foam > 0) { const fh = d.milk.ml * d.milk.foam / 100 / c.ml * H; y -= fh; layers += `<rect x="0" y="${y}" width="64" height="${fh + 0.6}" fill="#f8f0e2"/>`; }
  if (d && d.ice) for (let i = 0; i < 4; i++) layers += `<rect x="${24 + (i % 2) * 9}" y="${bot - 12 - i * 8}" width="8" height="7" rx="1.5" fill="rgba(255,255,255,.35)" stroke="rgba(255,255,255,.6)" stroke-width=".6"/>`;
  const surf = Math.max(top - 2, y);
  let extra = '';
  if (d && d.whip) extra += `<path d="M${32 - w + 3} ${surf} q4 -8 8 -3 q4 -9 9 -2 q5 -8 9 0 q4 -6 6 3 z" fill="#fffaf0" stroke="#e9dcc4" stroke-width=".6"/>`;
  if (d) d.toppings.forEach((k, j) => { for (let i = 0; i < 7; i++) extra += `<circle cx="${32 - w * 0.6 + (i * 37 + j * 11) % (w * 1.2)}" cy="${surf + (d.whip ? -4 : 0.8) + (i % 3) * 0.6}" r="${k === 'drizzle' ? 1.2 : 0.8}" fill="${TOPPINGS[k].color}"/>`; });
  const glass = c.glass;
  const handle = glass ? '' : `<path d="M${32 + w - 1} ${top + h * 0.18} q${10} 0 ${9} ${h * 0.3} q-1 ${h * 0.25} -${9 + (w - bw) * 0.6} ${h * 0.3}" fill="none" stroke="#f4ece0" stroke-width="3.2"/>`;
  const saucer = ['demi', 'cap', 'tulip'].includes(cupId) ? `<ellipse cx="32" cy="${bot + 1.5}" rx="${w + 8}" ry="3.4" fill="#efe6d8" stroke="#cdbfa9" stroke-width=".6"/>` : `<ellipse cx="32" cy="${bot + 2}" rx="${w + 3}" ry="2.4" fill="rgba(0,0,0,.25)"/>`;
  const over = d && d.cup && volume(d) > c.ml * 1.04 ? `<path d="M${32 + w} ${top} q2 6 0 12" stroke="${(L[L.length - 1] || {}).color || '#d7b48c'}" stroke-width="2.5" fill="none"/>` : '';
  return `<svg viewBox="0 0 64 72"><defs><clipPath id="${id}"><path d="${inner}"/></clipPath></defs>${saucer}${handle}
    <path d="${body}" fill="${glass ? 'rgba(220,235,240,.18)' : '#f4ece0'}" stroke="${glass ? 'rgba(255,255,255,.7)' : '#d8cbb6'}" stroke-width="1.2"/>
    <g clip-path="url(#${id})">${glass ? '' : `<path d="${inner}" fill="#e9dfcf"/>`}${layers}</g>
    ${glass ? '' : `<path d="${inner}" fill="none" stroke="rgba(0,0,0,.08)"/>`}${extra}${over}
    ${glass ? `<path d="M${32 - w + 3} ${top + 4} L${32 - bw + 3} ${bot - 6}" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/>` : ''}</svg>`;
}
function idealDrink(s) {
  const d = newDrink(); d.cup = s.cup;
  if (s.iceCream) { d.iceCream = true; d.layers.push({ k: 'icecream', ml: 70, color: '#fbf1d6' }); }
  if (s.ice) { d.ice = true; d.layers.push({ k: 'ice', ml: 60, color: 'rgba(220,240,250,.55)' }); }
  for (const [k, n] of Object.entries(s.pumps)) d.layers.push({ k: 'syr-' + k, ml: n * PUMP_ML, color: SYRUPS[k].color });
  if (s.water && s.waterFirst) d.layers.push({ k: 'water', ml: s.water, color: '#a8c6d0' });
  const shotMl = s.shot ? (SHOTS[s.shot].yield[0] + SHOTS[s.shot].yield[1]) / 2 : 0;
  const milk = () => { if (s.milk) { d.milk = { type: s.milkType, ml: s.milk, foam: s.cold ? 0 : (FOAMS[s.foam].range[0] + FOAMS[s.foam].range[1]) / 2, temp: s.cold ? 5 : 60, cold: s.cold }; d.layers.push({ k: 'milk', ml: s.milk, color: s.shotLast ? MILKS[s.milkType].color : '#d7b48c' }); } };
  if (s.shotLast) milk();
  if (s.shot) d.layers.push({ k: 'shot', ml: shotMl, color: s.shotLast ? '#6b3d20' : '#3b2014' });
  if (s.water && !s.waterFirst) d.layers.push({ k: 'water', ml: s.water, color: '#5a3522' });
  if (!s.shotLast) milk();
  d.whip = s.whip; d.toppings = [...s.toppings];
  return d;
}

// ---------------- Scene ----------------
const MOUTHS = ['M-5 -50 q5 -4 10 0', 'M-4.5 -51 h9', 'M-5.5 -52 q5.5 5 11 0'];
function guestSVG(g) {
  const L = g.look, x = slotX(g.slot), leaving = g.state === 'leaving';
  const tx = g.state === 'walking' && !g.placed ? -60 : leaving && g.gone ? 470 : x;
  const hairs = [
    `<path d="M-17 -62 q0 -19 17 -19 q17 0 17 19 q-6 -9 -17 -9 q-11 0 -17 9z" fill="${L.hair}"/>`,
    `<path d="M-17 -60 q0 -21 17 -21 q17 0 17 21 q-5 -10 -17 -10 q-12 0 -17 10z" fill="${L.hair}"/><circle cx="0" cy="-84" r="8" fill="${L.hair}"/>`,
    `<path d="M-19 -40 v-22 q0 -20 19 -20 q19 0 19 20 v22 h-6 v-24 q-13 -6 -26 0 v24z" fill="${L.hair}"/>`,
    `${[-14, -7, 0, 7, 14].map((cx, i) => `<circle cx="${cx}" cy="${-74 - (i % 2) * 4}" r="7.5" fill="${L.hair}"/>`).join('')}`,
    `<path d="M-17 -64 q2 -16 17 -16 q15 0 17 16 z" fill="${L.hair}"/><path d="M-18 -66 q18 -10 36 0" stroke="${L.hair}" stroke-width="3" fill="none"/>`,
    `<path d="M-16 -66 q4 -14 16 -14 q12 0 16 14 q-8 -5 -16 -5 q-8 0 -16 5z" fill="${L.hair}"/>`
  ];
  const accs = ['', `<g fill="none" stroke="#1a1a1a" stroke-width="1.6"><circle cx="-6.5" cy="-60" r="4.5"/><circle cx="6.5" cy="-60" r="4.5"/><path d="M-2 -60h4"/></g>`,
    `<path d="M-19 -62 q0 -23 19 -23 q19 0 19 23" fill="none" stroke="#2b2b2b" stroke-width="3"/><rect x="-22" y="-66" width="7" height="12" rx="3" fill="#2b2b2b"/><rect x="15" y="-66" width="7" height="12" rx="3" fill="#2b2b2b"/>`,
    `<path d="M-18 -66 q0 -18 18 -18 q18 0 18 18 z" fill="${pick(SHIRTS)}"/><rect x="-19" y="-69" width="38" height="5" rx="2.5" fill="rgba(0,0,0,.25)"/>`, '', ''];
  const T = g.type;
  const badge = T === 'critic' ? `<rect x="-11" y="-22" width="22" height="9" rx="2" fill="#fff"/><text x="0" y="-15.5" font-size="6.5" text-anchor="middle" fill="#333" font-weight="800">PRESS</text>` :
    T === 'rush' ? `<path d="M-3 -34 l3 22 l3 -22 l-3 -4z" fill="#2f3b52"/>` : T === 'snob' ? `<path d="M-9 -36 q9 7 18 0" stroke="#fff" stroke-width="2.5" fill="none"/>` : '';
  return `<g class="guest${g.id === G.activeId ? ' active' : ''}" data-gid="${g.id}" style="transform:translate(${tx}px,150px)">
    <g class="bob" style="animation-delay:-${(g.id * 0.37) % 2}s">
    <ellipse class="halo" cx="0" cy="-4" rx="34" ry="8" fill="rgba(42,163,146,.55)"/>
    <path d="M-27 10 q0 -44 27 -44 q27 0 27 44z" fill="${L.shirt}"/>
    ${badge}
    <rect x="-6" y="-44" width="12" height="10" fill="${L.skin}"/>
    <circle cx="0" cy="-60" r="17" fill="${L.skin}"/>
    ${hairs[L.style]}
    <circle cx="-6.5" cy="-60" r="2.1" fill="#2a1a12"/><circle cx="6.5" cy="-60" r="2.1" fill="#2a1a12"/>
    <circle cx="-11" cy="-53" r="3" fill="#e98a8a" opacity=".35"/><circle cx="11" cy="-53" r="3" fill="#e98a8a" opacity=".35"/>
    <path class="mouth" d="${MOUTHS[2]}" stroke="#5a2a1a" stroke-width="2" fill="none" stroke-linecap="round"/>
    ${accs[L.acc]}
    ${leaving ? '' : `<g transform="translate(0,-98)"><circle r="12" fill="#fbf4e6"/><circle class="ring-bg" r="9"/><circle class="ring" r="9" stroke-dasharray="56.5 56.5"/>
      <path d="M-4 -3h8l-1 6h-6z M4 -2q3 0 2.5 2.5q-.5 2 -3 1.5" fill="#6b3f26" stroke="#6b3f26" stroke-width="1"/></g>`}
    </g></g>`;
}
function slotX(i) { const n = capacity(); return 60 + (280 / Math.max(1, n - 1)) * i * (n > 1 ? 1 : 0) + (n === 1 ? 140 : 0); }
function sceneStatic() {
  const dec = tier('decor'), menu = unlockedDrinks(S.lvl).slice(-5).map(d => d.name);
  let s = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd0e0"/><stop offset="1" stop-color="#f6d9b0"/></linearGradient>
    <pattern id="tiles" width="14" height="7" patternUnits="userSpaceOnUse"><rect width="14" height="7" fill="#f3ede2"/><path d="M0 6.5h14M7 0v7" stroke="#d9cfbf" stroke-width=".8"/></pattern>
    <radialGradient id="lamp" cx=".5" cy="0" r="1"><stop offset="0" stop-color="rgba(255,214,140,.45)"/><stop offset="1" stop-color="rgba(255,214,140,0)"/></radialGradient></defs>
    <rect width="400" height="260" fill="#e7cfaa"/><rect y="0" width="400" height="12" fill="#cfa77a"/>
    <rect y="96" width="400" height="60" fill="url(#tiles)"/>
    <rect x="16" y="22" width="92" height="70" rx="4" fill="#5c3a28"/><rect x="21" y="27" width="82" height="60" fill="url(#sky)"/>
    <path d="M21 87 v-20 h12 v-12 h10 v32 M48 87 v-28 h14 v28 M66 87 v-16 h16 v-8 h10 v24 h11" fill="#b78f74" opacity=".7"/>
    <path d="M62 27v60M21 57h82" stroke="#5c3a28" stroke-width="3"/>
    <rect x="286" y="20" width="98" height="72" rx="4" fill="#6b3f26"/><rect x="291" y="25" width="88" height="62" fill="#22302c"/>
    <text x="335" y="39" font-family="Baloo 2, sans-serif" font-size="11" fill="#f7efe2" text-anchor="middle" font-weight="800">Menu</text>
    ${menu.map((m, i) => `<text x="297" y="${51 + i * 8}" font-size="6.5" fill="#e8e2d0" font-family="Nunito, sans-serif">${m}</text><text x="373" y="${51 + i * 8}" font-size="6.5" fill="#f2b632" text-anchor="end">${DRINK[menu[i]] ? '' : ''}</text>`).join('')}
    <g fill="#8a5a3a"><rect x="128" y="46" width="138" height="4" rx="1"/><rect x="128" y="78" width="138" height="4" rx="1"/></g>
    ${[0, 1, 2, 3, 4, 5].map(i => `<rect x="${134 + i * 22}" y="${30 - (i % 2) * 3}" width="13" height="${16 + (i % 2) * 3}" rx="2" fill="${['#c9822f', '#7a4a24', '#e9d6a7', '#4a2717', '#a995cf', '#9c6a3c'][i]}"/><rect x="${133 + i * 22}" y="${27 - (i % 2) * 3}" width="15" height="4" rx="1" fill="#3a2116"/>`).join('')}
    ${[0, 1, 2, 3, 4, 5, 6].map(i => `<path d="M${134 + i * 19} 66 h12 l-1.5 12 h-9z" fill="#f4ece0"/><path d="M${146 + i * 19} 68 q4 1 1 6" stroke="#f4ece0" stroke-width="1.6" fill="none"/>`).join('')}
    ${[120, 200, 280].map(x => `<path d="M${x} 0 v18" stroke="#3a2116" stroke-width="1.2"/><path d="M${x - 9} 26 q9 -12 18 0z" fill="#2aa392"/><ellipse cx="${x}" cy="66" rx="48" ry="70" fill="url(#lamp)"/>`).join('')}`;
  if (dec >= 1) s += [24, 112, 390].map(x => `<path d="M${x} 0 v14" stroke="#6b4a35"/><path d="M${x - 8} 14 h16 l-2 8 h-12z" fill="#c9784a"/>${[-7, -3, 1, 5].map((o, i) => `<path d="M${x + o} 20 q${(i % 2 ? 4 : -4)} 12 ${(i % 2 ? 1 : -2)} ${20 + i * 3}" stroke="#4f8a3c" stroke-width="2.4" fill="none"/>`).join('')}`).join('');
  if (dec >= 2) s += `<rect x="236" y="96" width="34" height="26" fill="#f2b632" stroke="#5c3a28" stroke-width="2"/><circle cx="253" cy="109" r="7" fill="#e2564a"/><rect x="200" y="100" width="26" height="20" fill="#2aa392" stroke="#5c3a28" stroke-width="2"/><path d="M204 116 l6 -8 l5 5 l4 -4 l4 7z" fill="#f7efe2"/>`;
  if (dec >= 3) s += `<path d="M300 140 v-30 q0 -8 10 -8 h60 q10 0 10 8 v30z" fill="#7d2e3e"/><rect x="296" y="124" width="88" height="16" rx="6" fill="#962f45"/>`;
  if (tier('sign')) s += `<text x="62" y="50" font-family="Baloo 2, sans-serif" font-size="13" font-weight="800" fill="#ff7ab0" text-anchor="middle" style="filter:drop-shadow(0 0 3px #ff4f9a)">OPEN</text>`;
  return s;
}
function sceneFront() {
  let s = barSVG();
  if (tier('pastry')) s += `<rect x="318" y="114" width="70" height="30" rx="3" fill="rgba(220,240,245,.35)" stroke="#f4ece0" stroke-width="1.5"/><path d="M326 136 q8 -12 16 0z M346 136 q8 -12 16 0z M366 136 q8 -12 16 0z" fill="#d9952f"/>`;
  if (tier('tipjar')) s += `<path d="M14 124 h18 v18 q0 3 -3 3 h-12 q-3 0 -3 -3z" fill="rgba(220,240,245,.35)" stroke="#f4ece0" stroke-width="1.2"/><circle cx="21" cy="140" r="3" fill="#f2b632"/><circle cx="26" cy="137" r="3" fill="#f2b632"/>`;
  return s;
}
function renderScene() {
  G.guests.forEach(g => { if (g.state === 'walking' && g.rendered) g.placed = true; g.rendered = true; });
  $('scene').innerHTML = `<svg class="room" viewBox="0 0 400 260" preserveAspectRatio="xMidYMax slice">${sceneStatic()}<g id="guests">${G.guests.map(guestSVG).join('')}</g>${sceneFront()}</svg>`;
  // trigger the walk-in transition on next frame
  const goers = G.guests.filter(g => g.state === 'leaving' && !g.gone);
  if (goers.length) requestAnimationFrame(() => requestAnimationFrame(() => goers.forEach(g => {
    g.gone = true; const el = document.querySelector(`[data-gid="${g.id}"]`); if (el) el.style.transform = 'translate(470px,150px)'; })));
  const walking = G.guests.filter(g => g.state === 'walking' && !g.placed);
  if (walking.length) requestAnimationFrame(() => requestAnimationFrame(() => walking.forEach(g => {
    g.placed = true; const el = document.querySelector(`[data-gid="${g.id}"]`); if (el) el.style.transform = `translate(${slotX(g.slot)}px,150px)`; })));
  document.querySelectorAll('#scene .eq').forEach(el => el.onclick = () => { station = el.dataset.eq; SFX.play('tap'); renderStation(); renderRail(); });
  document.querySelectorAll('#scene .guest').forEach(el => el.onclick = () => { const g = G.guests.find(x => x.id === +el.dataset.gid); if (g && g.state !== 'leaving') selectGuest(g.id); });
  G.guests.forEach(g => g.shownMood = null);
}
function renderTickets() {
  const list = G.guests.filter(g => g.state !== 'leaving');
  $('tickets').innerHTML = list.length ? list.map(g => `<button class="ticket${g.id === G.activeId ? ' active' : ''}" data-tid="${g.id}">
    <span class="who">${g.name}${g.type !== 'regular' ? ' · ' + GUEST_TYPES[g.type].name : ''}</span><b>${g.spec.name}</b><small>${g.spec.mods.join(', ') || CUPS[g.spec.cup].size + ' ' + CUPS[g.spec.cup].name.toLowerCase()}</small><span class="pat"></span></button>`).join('')
    : G.running ? '<span class="empty">Waiting for guests…</span>' : '<button class="big" id="openInline" style="width:auto;min-height:48px;font-size:16px">Open the café</button>';
  document.querySelectorAll('.ticket').forEach(el => el.onclick = () => selectGuest(+el.dataset.tid));
  if ($('openInline')) $('openInline').onclick = startShift;
}
function renderDrinkBar() {
  const g = active();
  $('orderName').textContent = g ? g.spec.name : 'No order selected';
  $('orderMods').textContent = g ? (g.spec.mods.join(' · ') || 'Classic recipe') : (G.running ? 'Tap a guest or ticket to start' : 'The café is closed');
  $('bellBtn').disabled = !g;
  renderCupMini();
}
function renderCupMini() { const g = active(); $('cupMini').innerHTML = cupSVG(g ? g.drink.cup : null, g ? g.drink : null); }

// ---------------- The bar: the barista's own counter, drawn in the scene ----------------
const EQ = {
  cup:    { x: 32,  top: 186, box: [6, 184, 52, 44],   label: 'Cup' },
  grind:  { x: 92,  top: 140, box: [68, 142, 48, 86],  label: 'Grind' },
  tamp:   { x: 150, top: 166, box: [122, 168, 58, 60], label: 'Tamp' },
  brew:   { x: 222, top: 140, box: [164, 142, 122, 86], label: 'Brew' },
  milk:   { x: 314, top: 150, box: [288, 152, 52, 76], label: 'Milk' },
  extras: { x: 369, top: 182, box: [342, 184, 56, 44], label: 'Extras' },
  art:    { x: 226, top: 196, box: [208, 198, 36, 30], label: '' }
};
function barSVG() {
  const t = tier('machine'), body = ['#c74a3d', '#d0d4d8', '#e9e2d4', '#26262a'][t], trim = ['#8f2f26', '#9aa0a6', '#b08a4a', '#c98a4b'][t];
  const gcol = ['#2b2b2e', '#c8ccd0', '#e2564a'][tier('grinder')];
  const glows = Object.entries(EQ).map(([k, e]) => `<rect class="eqglow" data-glow="${k}" x="${e.box[0]}" y="${e.box[1]}" width="${e.box[2]}" height="${e.box[3]}" rx="10"/>`).join('');
  const bottles = ['#e9d6a7', '#c9822f', '#4a2717'].map((c, i) => `<g class="btl" id="btl${i}"><rect x="${346 + i * 15}" y="200" width="12" height="26" rx="2.5" fill="${c}"/><rect x="${349 + i * 15}" y="192" width="6" height="8" fill="#2b2b2e"/><rect x="${347 + i * 15}" y="190" width="12" height="3" rx="1" fill="#2b2b2e"/></g>`).join('');
  return `
  <rect y="158" width="400" height="70" fill="#4a2c1c"/>
  ${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<rect x="${8 + i * 50}" y="162" width="42" height="58" rx="3" fill="none" stroke="#3a2116" stroke-width="2"/>`).join('')}
  <rect y="146" width="400" height="12" fill="#8a5a3a"/><rect y="144" width="400" height="4" fill="#b47c52"/>
  <rect y="226" width="400" height="8" fill="#c08a5c"/><rect y="234" width="400" height="26" fill="#2b1a12"/>
  ${glows}
  <g class="eq" data-eq="cup"><rect x="10" y="222" width="44" height="5" rx="2" fill="#6b4a35"/>
    ${[[14, 206], [32, 206], [23, 190]].map(([x, y]) => `<path d="M${x} ${y + 16} l3 -16 h12 l3 16z" fill="#f4ece0" stroke="#cdbfa9"/>`).join('')}</g>
  <g class="eq" data-eq="grind"><path d="M76 150 h32 l-6 22 h-20z" fill="rgba(220,235,240,.3)" stroke="#e8f0f2" stroke-width="1.5"/>
    ${[0, 1, 2, 3, 4, 5].map(i => `<ellipse cx="${84 + (i % 3) * 8}" cy="${166 - Math.floor(i / 3) * 6}" rx="3" ry="4" fill="#5a3320"/>`).join('')}
    <rect x="74" y="172" width="36" height="36" rx="6" fill="${gcol}"/><rect x="80" y="178" width="24" height="9" rx="2" fill="#0d1a14"/><rect x="83" y="181" width="12" height="3" fill="#9ff0c4"/>
    <rect x="88" y="208" width="8" height="5" fill="#888"/><g id="bGrounds" opacity="0"><path class="grindFall" d="M92 213 v8" stroke="#4a2a1a" stroke-width="3" stroke-dasharray="2 2"/></g>
    <rect x="72" y="221" width="40" height="6" rx="2" fill="#555"/></g>
  <g class="eq" data-eq="tamp"><rect x="124" y="222" width="54" height="5" rx="2" fill="#1d1d20"/>
    <g id="bPf"><ellipse cx="146" cy="217" rx="15" ry="5" fill="#3a3a3e"/><ellipse id="bPfCoffee" cx="146" cy="216" rx="12" ry="3.5" fill="#4a2a1a" opacity="0"/><rect x="160" y="214" width="18" height="5" rx="2.5" fill="#3a2116"/></g>
    <g id="bTamper"><circle cx="146" cy="178" r="6" fill="#6b3f26"/><rect x="144" y="183" width="4" height="10" fill="#9aa0a6"/><rect x="134" y="193" width="24" height="6" rx="2" fill="#b8bcc2"/></g></g>
  <g class="eq" data-eq="brew">
    ${t === 2 ? `<g id="bLever"><rect x="219" y="118" width="7" height="34" rx="3.5" fill="#3a2116"/><circle cx="222.5" cy="118" r="6" fill="#3a2116"/></g>` : ''}
    <rect x="168" y="150" width="114" height="40" rx="9" fill="${body}"/><rect x="168" y="182" width="114" height="8" fill="${trim}"/>
    <circle cx="186" cy="166" r="7" fill="#f4f0e8" stroke="${trim}" stroke-width="2"/><path d="M186 166 l4 -4" stroke="#333" stroke-width="1.5"/>
    <rect x="236" y="158" width="30" height="13" rx="3" fill="#0d1a14"/><text id="bMt" x="251" y="168" text-anchor="middle" font-size="10" fill="#9ff0c4" font-weight="800">0.0</text>
    <rect x="214" y="190" width="24" height="7" rx="2" fill="#8a8f96"/>
    <g id="bPfLocked" opacity="0"><rect x="208" y="196" width="36" height="6" rx="3" fill="#2b2b2e"/><rect x="244" y="197" width="26" height="4" rx="2" fill="#3a2116"/></g>
    <g id="bStream" opacity="0"><path class="stream" d="M222 202 v12 M230 202 v12" stroke="#6b3d20" stroke-width="2.2" stroke-dasharray="5 3"/></g>
    <rect x="246" y="190" width="6" height="6" fill="#8a8f96"/><g id="bWater" opacity="0"><path class="stream" d="M249 196 q-3 10 -12 16" stroke="#a8c6d0" stroke-width="2.2" fill="none" stroke-dasharray="5 3"/></g>
    <g id="bCup"></g>
    <rect x="196" y="224" width="62" height="3" fill="#777"/>
    <path d="M280 170 q14 4 16 32" stroke="#9aa0a6" stroke-width="3" fill="none"/></g>
  <g class="eq" data-eq="milk">
    <g id="bCarton" opacity="0"><g transform="rotate(-50 330 166)"><rect x="322" y="150" width="16" height="26" rx="2" fill="#f4f6f7" stroke="#9aa3ab"/><path d="M322 150 l8 -7 l8 7z" fill="#e2564a"/></g><path class="stream" d="M318 172 v22" stroke="#fbf7ef" stroke-width="2.5" stroke-dasharray="5 3"/></g>
    <clipPath id="bPClip"><path d="M301 197 h24 l2 28 h-28z"/></clipPath>
    <path d="M298 196 h28 l4 -3 l-2 6 l2 27 h-32z" fill="#d6dbe0" stroke="#9aa3ab" stroke-width="1.2"/><path d="M298 202 q-8 2 -6 10 q1 6 6 7" stroke="#9aa3ab" stroke-width="3" fill="none"/>
    <g clip-path="url(#bPClip)"><rect id="bPMilk" x="296" y="226" width="34" height="0" fill="#fbf7ef"/><rect id="bPFoam" x="296" y="226" width="34" height="0" fill="#fffdf8"/></g>
    <g id="bPuffs" opacity="0" fill="#fff"><circle class="steamPuff" cx="300" cy="188" r="5"/><circle class="steamPuff" cx="310" cy="184" r="4" style="animation-delay:.4s"/><circle class="steamPuff" cx="294" cy="182" r="3.5" style="animation-delay:.8s"/></g>
    <g id="bArtPour" opacity="0"><g transform="rotate(-35 250 190)"><path d="M244 182 h20 l3 -2 l-1 4 l1 18 h-22z" fill="#d6dbe0" stroke="#9aa3ab"/></g><path class="stream" d="M240 196 v10" stroke="#fbf7ef" stroke-width="2.5" stroke-dasharray="5 3"/></g></g>
  <g class="eq" data-eq="extras">${bottles}</g>
  ${Object.entries(EQ).filter(([k]) => k !== 'art').map(([k, e]) => `<text class="eqlbl" data-lbl="${k}" x="${e.x}" y="252" text-anchor="middle">${e.label}</text>`).join('')}
  <g id="bArrow" opacity="0"><g class="bounce"><path d="M-8 -12 h16 l-8 10z" fill="#f2b632" stroke="#3a2116" stroke-width="1.5"/></g></g>`;
}
let barN = 0;
function liveBar() {
  const set = (id, a, v) => { const e = document.getElementById(id); if (e) e.setAttribute(a, v); };
  const inMachine = !!brew || pf.used;
  set('bGrounds', 'opacity', grinding ? 1 : 0);
  set('bPfCoffee', 'opacity', pf.dose > 0 && !inMachine ? 1 : 0);
  set('bPf', 'opacity', inMachine ? 0.35 : 1);
  set('bPfLocked', 'opacity', inMachine ? 1 : 0);
  set('bTamper', 'transform', `translate(0,${tamping ? 12 : pf.tamped && !inMachine ? 6 : 0})`);
  set('bStream', 'opacity', brew && brew.t > brew.pre - 1.5 ? 1 : 0);
  set('bWater', 'opacity', pouringWater ? 1 : 0);
  set('bLever', 'transform', brew ? 'translate(0,16)' : '');
  set('bCarton', 'opacity', pouringMilk ? 1 : 0);
  set('bPuffs', 'opacity', steaming ? 1 : 0);
  set('bArtPour', 'opacity', art && (art.holdBase || art.pouring) ? 1 : 0);
  const g = active(), d = brew ? brew.drink : g && g.drink;
  const mt = document.getElementById('bMt'); if (mt) mt.textContent = fmt1(brew ? brew.t : d && d.shot ? d.shot.time : 0);
  const cap = tier('pitcher') === 2 ? 600 : 350, mh = pitcher.ml / cap * 28, fh = pitcher.ml * pitcher.foam / 100 / cap * 28;
  set('bPMilk', 'y', 226 - mh); set('bPMilk', 'height', mh); set('bPMilk', 'fill', pitcher.type ? MILKS[pitcher.type].color : '#fbf7ef');
  set('bPFoam', 'y', 226 - mh - fh); set('bPFoam', 'height', fh);
  if (++barN % 6 === 0) { const c = document.getElementById('bCup'); if (c) c.innerHTML = d && d.cup ? cupSVG(d.cup, d).replace('<svg viewBox="0 0 64 72">', '<svg x="211" y="198" width="30" height="34" viewBox="0 0 64 72">') : ''; }
}
function bumpBottle() { const b = document.getElementById('btl' + Math.floor(Math.random() * 3)); if (!b) return; b.classList.remove('bump'); void b.getBBox; requestAnimationFrame(() => b.classList.add('bump')); setTimeout(() => b.classList.remove('bump'), 400); }

// ---------------- Hints: what to press next, and when to let go ----------------
const STLABEL = { cup: 'Cup', grind: 'Grind', tamp: 'Tamp', brew: 'Brew', milk: 'Milk', extras: 'Extras', art: 'Art', serve: 'Serve' };
function stationGoal(st, s) {
  const sh = s.shot ? SHOTS[s.shot] : null;
  return { cup: `Choose the right cup for ${s.name}`, grind: 'Grind about 18 g of coffee', tamp: 'Level the coffee, then tamp 13–17 kg',
    brew: sh ? `Pull ${sh.yield.join('–')} g in ${sh.time.join('–')} s` : 'Add hot water',
    milk: s.milk ? `Steam ${s.milk} ml ${MILKS[s.milkType].name.toLowerCase()}${s.cold ? ' (cold, no steam)' : ''}` : '',
    extras: 'Add the syrups, ice or toppings', art: 'Pour the base, then draw your latte art' }[st] || '';
}
function nextAction() {
  const m = mode();
  if (m === 'pro' || !G.running) return null;
  const g = active();
  if (!g) { const w = G.guests.find(x => x.state === 'waiting'); return w ? { sel: `[data-tid="${w.id}"]`, text: `Tap ${w.name}'s ticket to take the order` } : { text: 'Waiting for the next guest…' }; }
  const st = nextStep(), s = g.spec, d = g.drink, easy = m === 'easy';
  if (st === 'serve') return { st, sel: '#bellBtn', text: 'The drink is ready. Ring the bell to serve!', urgent: true };
  if (st !== station) return { st, sel: `#rail [data-st="${st}"]`, text: `Next: ${STLABEL[st]}. ${stationGoal(st, s)}` };
  if (!easy) return { st, text: stationGoal(st, s) };
  const R = (sel, text, urgent) => ({ st, sel, text, urgent: !!urgent });
  if (st === 'cup') return R(`[data-cup="${s.cup}"]`, `Tap the ${CUPS[s.cup].name.toLowerCase()} (${CUPS[s.cup].size})`);
  if (st === 'grind') {
    if (tier('grinder') === 2) return R('#grindBtn', 'Tap Grind 18.0 g');
    if (grinding) return pf.dose >= 17.6 ? R('#grindBtn', 'Let go now!', true) : R('#grindBtn', `Keep holding… ${fmt1(pf.dose)} of 18 g`);
    return R('#grindBtn', pf.used ? 'Hold Grind. It knocks out the old puck first.' : `Hold Grind until the dose reaches 18 g`);
  }
  if (st === 'tamp') {
    if (pf.dist < 0.85 && !pf.tamped) return tier('dist') === 2 ? R('#palmBtn', 'Tap Spin distributor') : R('#puck', `Swirl your finger on the coffee to level it (${Math.round(pf.dist * 100)}%)`);
    if (tier('tamper') === 1) return R('#tampBtn', 'Tap Tamp');
    if (tamping) return tamping.kg >= 13 && tamping.kg <= 17 ? R('#tampBtn', 'Let go now!', true) : R('#tampBtn', `Keep pressing… ${Math.round(tamping.kg)} kg`);
    return R('#tampBtn', 'Hold Tamp and let go in the green zone (13–17 kg)');
  }
  if (st === 'brew') {
    const water = () => pouringWater ? (d.water >= s.water * 0.95 ? R('#waterBtn', 'Let go now!', true) : R('#waterBtn', `Keep pouring… ${Math.round(d.water)} of ${s.water} ml`)) : R('#waterBtn', `Hold Hot water to ${s.water} ml${s.waterFirst ? ' (water goes in first)' : ''}`);
    if (s.water && s.waterFirst && d.water < s.water * 0.9 && !d.shot) return water();
    if (brew && brew.drink === d) { const T = SHOTS[s.shot] || SHOTS.double, y = brew.yield + brew.add;
      if (y >= T.yield[0]) return R('#brewBtn', y > T.yield[1] ? 'Over the target! Stop the shot' : 'Stop the shot now!', true);
      return R('#brewBtn', brew.t < brew.pre ? 'Pre-infusion. The shot starts in a moment…' : `Pouring… stop at ${T.yield.join('–')} g (${Math.round(y)} g)`); }
    if (s.shot && !d.shot) return R('#brewBtn', 'Tap Start shot');
    if (s.water && d.water < s.water * 0.9) return water();
    return R(null, 'Shot done.');
  }
  if (st === 'milk') {
    if (pitcher.ml > 0 && pitcher.type !== s.milkType) return R('#dumpBtn', `Wrong milk in the pitcher. Dump it, then use ${MILKS[s.milkType].name.toLowerCase()}`);
    if (pitcher.ml < s.milk * 0.9 && pitcher.temp < 20) {
      if (!pouringMilk && milkChoice !== s.milkType) return R(`[data-milk="${s.milkType}"]`, `Pick ${MILKS[s.milkType].name}`);
      if (pouringMilk) return pitcher.ml >= s.milk * 0.95 ? R('#pourBtn', 'Let go now!', true) : R('#pourBtn', `Keep pouring… ${Math.round(pitcher.ml)} of ${s.milk} ml`);
      return R('#pourBtn', `Hold Pour milk to ${s.milk} ml`);
    }
    if (s.cold) return R('#toCupBtn', 'Cold milk is ready. Tap Pour into cup');
    const F = FOAMS[s.foam].range, T = s.temp;
    if (pitcher.foam < F[0] && pitcher.temp < 45) {
      if (wandMode !== 'stretch') return R('[data-wand="stretch"]', 'Set the wand to Stretch to add foam');
      return R('#steamBtn', steaming ? `Stretching… foam ${Math.round(pitcher.foam)}%, aim ${F[0]}–${F[1]}%` : `Hold Steam to stretch the foam to ${F[0]}–${F[1]}%`);
    }
    if (pitcher.temp < T[0]) {
      if (wandMode !== 'texture') return R('[data-wand="texture"]', steaming ? 'Foam done. Switch to Texture now!' : 'Switch the wand to Texture', steaming);
      return R('#steamBtn', steaming ? `Heating… ${Math.round(pitcher.temp)} °C, stop at ${T[0]}–${T[1]} °C` : `Hold Steam to heat to ${T[0]}–${T[1]} °C`);
    }
    if (steaming) return R('#steamBtn', 'Let go now!', true);
    return R('#toCupBtn', 'Milk is ready. Tap Pour into cup');
  }
  if (st === 'extras') {
    if (s.ice && !d.ice) return R('[data-ex="ice"]', 'Tap Scoop of ice (ice goes in first)');
    if (s.iceCream && !d.iceCream) return R('[data-ex="iceCream"]', 'Tap Ice cream scoop');
    for (const [k, n] of Object.entries(s.pumps)) { const got = d.pumps[k] || 0; if (got < n) return R(`[data-pump="${k}"]`, `Tap ${SYRUPS[k].name}: ${got} of ${n} pumps`); }
    for (const k of s.toppings) if (!d.toppings.includes(k)) return R(`[data-top="${k}"]`, `Tap ${TOPPINGS[k].name}`);
    if (s.whip && !d.whip) return R('[data-ex="whip"]', 'Tap Whipped cream');
    return R(null, 'Extras done.');
  }
  if (st === 'art') {
    if (!art) return R(null, 'Steam the milk first at Milk.');
    const bf = art.base / art.total;
    if (bf < 0.4) return R('#baseBtn', art.holdBase ? `Pouring the base… ${Math.round(bf * 100)}%` : 'Hold Base pour to fill the cup about halfway');
    if (art.holdBase) return R('#baseBtn', 'Let go now!', true);
    if (milkLeft() > 8) return R('#artCv', art.pattern === 'free' ? 'Hold a finger on the cup to draw. Swipe fast to finish.' : `Draw a ${LATTE_ART[art.pattern].name.toLowerCase()}: hold inside the dashed shape, then swipe down through it`);
    return R('#finBtn', 'Tap Finish pour');
  }
  return null;
}
let hintEl = null, hintKey = '';
function applyHint() {
  const a = nextAction(), sel = a && a.sel ? document.querySelector(a.sel) : null;
  if (hintEl !== sel) { if (hintEl) hintEl.classList.remove('glow'); if (sel) sel.classList.add('glow'); hintEl = sel; }
  if (sel && !sel.classList.contains('glow')) sel.classList.add('glow');
  const key = a ? a.text + (a.urgent ? '!' : '') : '';
  if (key !== hintKey) {
    hintKey = key; $('hintText').textContent = a ? a.text : (G.running ? '' : 'The café is closed. Tap Open the café to start a shift.');
    $('hint').classList.toggle('urgent', !!(a && a.urgent));
    if (a && a.urgent) SFX.play('tap');
  }
  // scene: highlight the current and next equipment, point the arrow
  const nx = a && a.st && a.st !== 'serve' ? a.st : null;
  document.querySelectorAll('.eqglow').forEach(r => { const k = r.dataset.glow; r.classList.toggle('on', k === station && G.running && !!active()); r.classList.toggle('next', k === nx && k !== station); });
  document.querySelectorAll('.eqlbl').forEach(t => { t.classList.toggle('on', t.dataset.lbl === station); t.classList.toggle('next', t.dataset.lbl === nx); });
  const ar = document.getElementById('bArrow');
  if (ar) { const e = nx && EQ[nx]; ar.setAttribute('opacity', e ? 1 : 0); if (e) ar.setAttribute('transform', `translate(${e.x},${e.top})`); }
}

// ---------------- Rail ----------------
const ICONS = {
  cup: '<path d="M5 8h12l-1.5 11h-9z"/><path d="M17 10h1.5a2.5 2.5 0 010 5H16"/><path d="M8 3c0 2 2 2 2 4M12 3c0 2 2 2 2 4"/>',
  grind: '<path d="M7 3h10l-2 6H9z"/><rect x="6" y="9" width="12" height="8" rx="2"/><path d="M9 17v3h6v-3M12 12v2"/>',
  tamp: '<circle cx="12" cy="6" r="3"/><path d="M12 9v4M6 13h12v3H6z"/><path d="M5 20h14"/>',
  brew: '<rect x="4" y="3" width="16" height="7" rx="2"/><path d="M9 10v3h6v-3M12 13v3"/><path d="M8 17h8l-1 4H9z"/>',
  milk: '<path d="M7 6h9l1 3-1 11H8L7 9z"/><path d="M16 6l3-2M8 13h8"/>',
  extras: '<path d="M9 3h6v4l2 2v12H7V9l2-2z"/><path d="M12 3V1M7 13h10"/>',
  art: '<circle cx="12" cy="12" r="9"/><path d="M12 17c-4-3-5-6-3-8 1.5-1.5 3 0 3 1 0-1 1.5-2.5 3-1 2 2 1 5-3 8z"/>'
};
const STATIONS = [['cup', 'Cup'], ['grind', 'Grind'], ['tamp', 'Tamp'], ['brew', 'Brew'], ['milk', 'Milk'], ['extras', 'Extras'], ['art', 'Art']];
function renderRail() {
  const nx = coachOn() ? nextStep() : null;
  $('rail').innerHTML = STATIONS.map(([k, n]) => `<button data-st="${k}" class="${k === station ? 'on' : ''}${k === nx ? ' next' : ''}"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${n}</button>`).join('');
  document.querySelectorAll('#rail button').forEach(b => b.onclick = () => { station = b.dataset.st; SFX.play('tap'); renderStation(); renderRail(); });
  renderRailBusy();
  $('bellBtn').style.animation = nx === 'serve' ? 'pulse .6s infinite alternate' : '';
}
function renderRailBusy() {
  const nx = coachOn() ? nextStep() : null;
  document.querySelectorAll('#rail button').forEach(b => b.classList.toggle('next', b.dataset.st === nx));
  $('bellBtn').style.animation = nx === 'serve' ? 'pulse .6s infinite alternate' : '';
  const busy = { brew: !!brew, milk: !!steaming, grind: !!grinding };
  document.querySelectorAll('#rail button').forEach(b => b.classList.toggle('busy', !!busy[b.dataset.st] && b.dataset.st !== station));
}
function nextStep() {
  const g = active(); if (!g) return null;
  const s = g.spec, d = g.drink;
  if (!d.cup) return 'cup';
  if (s.ice && !d.ice) return 'extras';
  if (s.iceCream && !d.iceCream) return 'extras';
  for (const [k, n] of Object.entries(s.pumps)) if ((d.pumps[k] || 0) < n && !d.shot) return 'extras';
  if (s.water && s.waterFirst && d.water < s.water * 0.9) return 'brew';
  const shotStep = () => brew ? 'brew' : (pf.used || pf.dose < 17) ? 'grind' : !pf.tamped ? 'tamp' : 'brew';
  const milkStep = () => ((s.art || mode() !== 'easy') && s.artOk && !s.cold && !steaming && pitcher.temp >= s.temp[0] - 3 && d.shot && pitcher.type === s.milkType) ? 'art' : 'milk';
  if (s.shotLast) { if (s.milk && !d.milk) return 'milk'; if (s.shot && !d.shot) return shotStep(); }
  if (s.shot && !d.shot) return shotStep();
  if (brew && brew.drink === d) return s.milk && !d.milk ? 'milk' : 'brew';
  if (s.water && !s.waterFirst && d.water < s.water * 0.9) return 'brew';
  if (s.milk && !d.milk) return milkStep();
  for (const [k, n] of Object.entries(s.pumps)) if ((d.pumps[k] || 0) < n) return 'extras';
  if (s.toppings.some(k => !d.toppings.includes(k)) || (s.whip && !d.whip)) return 'extras';
  return 'serve';
}

// ---------------- Coach ----------------
function coachText() {
  if (!coachOn()) return '';
  const g = active(), s = g && g.spec;
  if (!g) return G.running ? 'Tap a guest at the counter or a ticket below to take their order.' : '';
  const sh = s.shot ? SHOTS[s.shot] : null;
  switch (station) {
    case 'cup': return `<b>${s.name}</b> goes in a <b>${CUPS[s.cup].name.toLowerCase()} (${CUPS[s.cup].size})</b>. ${DRINK[s.id].info}`;
    case 'grind': return s.shot ? `Dose <b>18 g</b>. A finer grind slows the shot, coarser speeds it up. ${sh.name}: ${sh.tip}.` : `${s.name} has no espresso.`;
    case 'tamp': return 'Swirl over the coffee bed until it is level (85%+), then tamp firmly: <b>13–17 kg</b>.';
    case 'brew': return s.shot ? `${s.waterFirst ? `Hot water first: <b>${s.water} ml</b>, then the shot. ` : ''}Pull <b>${sh.yield.join('–')} g</b> in <b>${sh.time.join('–')} s</b>.${s.water && !s.waterFirst ? ` Then <b>${s.water} ml</b> hot water.` : ''}${s.shotLast ? ' Steam and pour the milk before the shot.' : ''}` : '';
    case 'milk': return s.milk ? (s.cold ? `Pour <b>${s.milk} ml cold ${MILKS[s.milkType].name.toLowerCase()}</b> straight into the cup. No steaming.` :
      `<b>${s.milk} ml ${MILKS[s.milkType].name.toLowerCase()}</b>. Stretch with the tip at the surface while it is cold (under 45 °C) until foam grows <b>${FOAMS[s.foam].range.join('–')}%</b>, then texture to <b>${s.temp.join('–')} °C</b>.`) : `${s.name} has no milk.`;
    case 'extras': { const p = [];
      for (const [k, n] of Object.entries(s.pumps)) p.push(`${n} pump${n > 1 ? 's' : ''} ${SYRUPS[k].name.toLowerCase()}`);
      if (s.ice) p.push('ice in first'); if (s.iceCream) p.push('one scoop of ice cream before the shot'); if (s.whip) p.push('whipped cream on top');
      s.toppings.forEach(k => p.push(TOPPINGS[k].name.toLowerCase() + ' to finish'));
      return p.length ? 'This drink needs: <b>' + p.join(', ') + '</b>.' : 'No extras for this drink.'; }
    case 'art': return s.artOk && !s.cold ? `Hold <b>Base pour</b> to fill about half the cup from high, then draw on the cup${s.art ? `: they want a <b>${LATTE_ART[s.art].name.toLowerCase()}</b>` : ''}. Hold still to grow a blob, swipe fast to pull through.` : `${s.name} is not a latte art drink.`;
  }
  return '';
}

// ---------------- Station panels ----------------
function holdBtn(el, start, end) {
  if (!el) return;
  let on = false;
  el.addEventListener('pointerdown', e => { e.preventDefault(); SFX.init(); if (el.disabled) return; on = true; try { el.setPointerCapture(e.pointerId); } catch (x) {} el.classList.add('held'); start(); });
  const up = () => { if (!on) return; on = false; el.classList.remove('held'); end(); };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => el.addEventListener(ev, up));
  el.oncontextmenu = e => e.preventDefault();
}
function meter(id, max, band) {
  const b = band && coachOn() ? `<em style="left:${band[0] / max * 100}%;width:${(band[1] - band[0]) / max * 100}%"></em>` : '';
  return `<div class="meter" id="${id}">${b}<i></i><span></span></div>`;
}
function setMeter(id, v, max, label, color) {
  const m = $(id); if (!m) return;
  const i = m.querySelector('i'); i.style.width = clamp(v / max * 100, 0, 100) + '%'; if (color) i.style.background = color;
  m.querySelector('span').textContent = label;
}
function renderStation() {
  live = null; stopHoldsOnSwitch();
  $('coach').innerHTML = whyOpen ? coachText() : '';
  document.body.classList.toggle('artmode', station === 'art');
  document.body.classList.toggle('compact', station === 'milk');
  hintEl = null; hintKey = '';
  const P = $('panel'), g = active(), d = g && g.drink;
  const fn = { cup: stCup, grind: stGrind, tamp: stTamp, brew: stBrew, milk: stMilk, extras: stExtras, art: stArt }[station];
  fn(P, g, d);
}
function stopHoldsOnSwitch() {
  if (grinding && !grinding.auto) stopGrind(); if (tamping) stopTamp(); stopMilkPour(); stopWater();
  if (art) { art.pouring = false; art.holdBase = false; if (art.h) { art.h.stop(); art.h = null; } }
}
function stCup(P, g, d) {
  P.innerHTML = `<div class="cups">${CUP_ORDER.map(k => `<button class="cupbtn${d && d.cup === k ? ' on' : ''}" data-cup="${k}">${cupSVG(k, null)}<b>${CUPS[k].name}</b><span>${CUPS[k].size} · ${CUPS[k].ml} ml</span></button>`).join('')}</div>`;
  P.querySelectorAll('.cupbtn').forEach(b => b.onclick = () => {
    const g = active(); if (!g) { toast('Pick an order first'); return; }
    const d = g.drink, k = b.dataset.cup;
    if (d.layers.length && d.cup !== k) { toast('The drink is already in a cup. Tap the bin twice to start over.'); return; }
    d.cup = k; SFX.play(CUPS[k].glass ? 'glass' : 'cup'); renderStation(); renderRail(); renderCupMini();
  });
}
function readout(cells) { return `<div class="readout">${cells.map(([l, id, v]) => `<div><small>${l}</small><span id="${id || ''}">${v}</span></div>`).join('')}</div>`; }
function stGrind(P) {
  const auto = tier('grinder') === 2;
  P.innerHTML = `<div class="ctl">${readout([['Dose', 'gDose', '0.0 g'], ['Target', '', '18 g'], ['Grind', 'gsz', S.grind]])}
    <label class="lbl" for="grindSize">Grind size: 1 is fine (slower shot), 10 is coarse (faster shot)</label>
    <input type="range" id="grindSize" min="1" max="10" step="1" value="${S.grind}">
    <button class="big" id="grindBtn">${auto ? 'Grind 18.0 g' : 'Hold to grind'}</button>
    <p class="note" id="gNote"></p></div>`;
  $('grindSize').oninput = e => { S.grind = +e.target.value; $('gsz').textContent = S.grind; save(); };
  if (auto) $('grindBtn').onclick = () => { SFX.init(); startGrind(); };
  else holdBtn($('grindBtn'), startGrind, stopGrind);
  live = () => {
    $('gDose').textContent = fmt1(pf.dose) + ' g';
    $('gNote').textContent = pf.used ? 'Old puck in the basket. Grinding knocks it out first.' : pf.dose === 0 ? 'The portafilter is empty.' :
      Math.abs(pf.dose - 18) <= 0.5 ? 'Right on dose. Next: Tamp.' : pf.dose < 18 ? `${fmt1(18 - pf.dose)} g to go.` : `${fmt1(pf.dose - 18)} g over.`;
  };
}
function stTamp(P) {
  const palm = tier('dist') === 2, click = tier('tamper') === 1;
  P.innerHTML = `<div class="tamprow"><svg viewBox="0 0 200 200" class="puck" id="puck" aria-label="Coffee bed, swirl to level">
      <circle cx="100" cy="100" r="96" fill="#3a3a3e"/><circle cx="100" cy="100" r="82" fill="#2a2a2e"/><circle cx="100" cy="100" r="78" fill="#4a2a1a"/>
      <g id="clumps"></g><circle id="tampFace" cx="100" cy="100" r="76" fill="#b8bcc2" opacity="0"/></svg>
    <div class="ctl"><span class="lbl">Level the bed</span>${meter('distM', 100, [85, 100])}
      ${palm ? '<button class="big warm" id="palmBtn">Spin distributor</button>' : '<p class="note">Swirl your finger on the coffee.</p>'}
      <span class="lbl">Tamp pressure</span>${meter('tampM', 30, [13, 17])}</div></div>
    <button class="big" id="tampBtn">${click ? 'Tamp (clicks at 15 kg)' : 'Hold to tamp'}</button>
    <p class="note" id="tNote"></p>`;
  const clumps = [...Array(26)].map(() => [rnd(40, 160), rnd(40, 160), rnd(4, 10)]).filter(([x, y]) => Math.hypot(x - 100, y - 100) < 66);
  $('clumps').innerHTML = clumps.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#2e180e"/>`).join('');
  if (palm) $('palmBtn').onclick = () => { if (pf.dose <= 0) { toast('Grind some coffee first'); return; } if (pf.tamped) { toast('Already tamped'); return; } pf.dist = 1; SFX.play('swoosh'); };
  const pk = $('puck'); let lastP = null;
  pk.addEventListener('pointerdown', e => { e.preventDefault(); lastP = [e.clientX, e.clientY]; try { pk.setPointerCapture(e.pointerId); } catch (x) {} });
  pk.addEventListener('pointermove', e => { if (!lastP) return; const dd = Math.hypot(e.clientX - lastP[0], e.clientY - lastP[1]); lastP = [e.clientX, e.clientY];
    if (dd > 0) { addDist(dd / 1100); if (Math.random() < 0.12) SFX.play('tap'); } });
  ['pointerup', 'pointercancel'].forEach(ev => pk.addEventListener(ev, () => lastP = null));
  if (click) $('tampBtn').onclick = () => { SFX.init(); startTamp(); }; else holdBtn($('tampBtn'), startTamp, stopTamp);
  live = () => {
    setMeter('distM', pf.dist * 100, 100, pf.dose ? Math.round(pf.dist * 100) + '%' : 'Empty', pf.dist >= 0.85 ? '#2aa392' : '#c98a4b');
    const kg = tamping ? tamping.kg : pf.tamp;
    setMeter('tampM', kg, 30, Math.round(kg) + ' kg', kg >= 13 && kg <= 17 ? '#2aa392' : kg > 17 ? '#e2564a' : '#c98a4b');
    const c = $('clumps'); if (c) c.setAttribute('opacity', pf.dose ? 1 - pf.dist : 0);
    const tf = $('tampFace'); if (tf) tf.setAttribute('opacity', tamping ? 0.85 : pf.tamped ? 0.25 : 0);
    $('tNote').textContent = pf.used ? 'Used puck. Go to Grind for fresh coffee.' : !pf.dose ? 'Grind coffee first.' : pf.tamped ? `Tamped at ${Math.round(pf.tamp)} kg. Next: Brew.` : '';
  };
}
function stBrew(P, g) {
  const T = shotTarget(g), scaleT = tier('scale'), lever = tier('machine') === 2;
  P.innerHTML = `<div class="ctl">${readout([['Time', 'bTime', '0.0 s'], ['Weight', 'bWt', '0 g'], ['Target', '', T.yield.join('–') + ' g']])}
    ${meter('yM', 70, scaleT >= 1 || coachOn() ? T.yield : null)}
    <div class="pair"><button class="big ${brew ? 'red' : ''}" id="brewBtn">${brew ? (lever ? 'Release lever' : 'Stop shot') : (lever ? 'Pull lever' : 'Start shot')}</button>
    <button class="big warm" id="waterBtn">Hold: hot water</button></div>
    <p class="note" id="bNote"></p></div>`;
  $('brewBtn').onclick = () => { SFX.init(); startBrew(); };
  holdBtn($('waterBtn'), startWater, stopWater);
  live = () => {
    const g = active(), d = g && g.drink, b = brew;
    const t = b ? b.t : (d && d.shot ? d.shot.time : 0), y = b ? b.yield + b.add : (d && d.shot ? d.shot.yield : 0);
    $('bTime').textContent = fmt1(t) + ' s'; $('bWt').textContent = (scaleT ? fmt1(y) : Math.round(y)) + ' g';
    setMeter('yM', y, 70, (scaleT ? fmt1(y) : Math.round(y)) + ' g', y >= T.yield[0] && y <= T.yield[1] ? '#2aa392' : y > T.yield[1] ? '#e2564a' : '#c98a4b');
    $('bNote').textContent = b ? (b.t < b.pre ? 'Pre-infusion: water soaks the puck…' : b.channel ? 'Watery, uneven flow' : 'Honey-like flow') :
      (d && d.water ? `Hot water in the cup: ${Math.round(d.water)} ml. ` : '') + (pf.used ? 'Shot done.' : !pf.dose ? 'The portafilter is empty.' : !pf.tamped ? 'Not tamped yet.' : 'Ready to brew.');
  };
}
function stMilk(P, g) {
  const milkTypes = Object.keys(MILKS).filter(k => k === 'whole' || k === 'skim' || (k === 'half' ? S.lvl >= 9 : S.lvl >= 2));
  if (g && g.spec.milk && pitcher.ml === 0 && milkTypes.includes(g.spec.milkType) && !pouringMilk && mode() === 'easy') milkChoice = g.spec.milkType;
  if (!milkTypes.includes(milkChoice)) milkChoice = 'whole';
  const sp = g && g.spec.milk ? g.spec : null, F = sp && !sp.cold ? FOAMS[sp.foam].range : null, Tm = sp && !sp.cold ? sp.temp : null;
  const cap = tier('pitcher') === 2 ? 600 : 350;
  P.innerHTML = `<div class="chiprow">${milkTypes.map(k => `<button class="chip${k === milkChoice ? ' on' : ''}" data-milk="${k}"><span class="dot" style="background:${MILKS[k].color}"></span>${MILKS[k].name}</button>`).join('')}</div>
    <div class="ctl"><div><span class="lbl">In the pitcher${sp ? ` · target ${sp.milk} ml` : ''}</span>${meter('mlM', cap, sp ? [sp.milk * 0.88, sp.milk * 1.12] : null)}</div>
    <button class="big warm" id="pourBtn">Hold to pour milk</button>
    <div class="seg"><button class="chip${wandMode === 'stretch' ? ' on' : ''}" data-wand="stretch">Stretch (adds foam)</button><button class="chip${wandMode === 'texture' ? ' on' : ''}" data-wand="texture">Texture (heats, silky)</button></div>
    <div class="pair"><div><span class="lbl">Foam</span>${meter('foamM', 70, F)}</div><div><span class="lbl">Temperature</span>${meter('tempM', 85, Tm)}</div></div>
    <button class="big" id="steamBtn">Hold to steam</button>
    <div class="pair"><button class="big" id="toCupBtn">Pour into cup</button><button class="big red" id="dumpBtn">Dump pitcher</button></div></div>`;
  P.querySelectorAll('[data-milk]').forEach(b => b.onclick = () => { milkChoice = b.dataset.milk; SFX.play('tap'); renderStation(); });
  P.querySelectorAll('[data-wand]').forEach(b => b.onclick = () => { wandMode = b.dataset.wand; SFX.play('tap'); P.querySelectorAll('[data-wand]').forEach(x => x.classList.toggle('on', x === b)); });
  holdBtn($('pourBtn'), startMilkPour, stopMilkPour);
  holdBtn($('steamBtn'), startSteam, stopSteam);
  $('toCupBtn').onclick = () => { if (pourMilk(false)) renderStation(); };
  $('dumpBtn').onclick = () => { dumpPitcher(); };
  live = () => {
    const exact = tier('thermo') >= 1;
    setMeter('mlM', pitcher.ml, cap, Math.round(pitcher.ml) + ' ml' + (pitcher.type ? ' ' + MILKS[pitcher.type].name.toLowerCase() : ''));
    setMeter('foamM', pitcher.foam, 70, Math.round(pitcher.foam) + '%' + (pitcher.foam > 8 ? (pitcher.silky >= 0.5 ? ' silky' : ' bubbly') : ''), '#f0e4cf');
    setMeter('tempM', pitcher.temp, 85, exact || coachOn() ? Math.round(pitcher.temp) + ' °C' : tempWord(pitcher.temp), pitcher.temp > 72 ? '#e2564a' : pitcher.temp > 50 ? '#e08a3a' : '#7fb7d8');
  };
}
function stExtras(P, g, d) {
  const syr = Object.entries(SYRUPS).filter(([k, v]) => v.lvl <= S.lvl), tops = Object.entries(TOPPINGS).filter(([k, v]) => v.lvl <= S.lvl);
  const n = k => d && d.pumps[k] ? `<span class="n">${d.pumps[k]}</span>` : '';
  P.innerHTML = `<span class="lbl">Syrups and sauces · one tap is one pump (${PUMP_ML} ml)</span>
    <div class="row" style="margin:6px 0 12px">${syr.map(([k, v]) => `<button class="chip" data-pump="${k}"><span class="dot" style="background:${v.color}"></span>${v.name}${n(k)}</button>`).join('')}
    <button class="chip" id="clrPump">Reset pumps</button></div>
    <span class="lbl">Toppings</span>
    <div class="row" style="margin:6px 0 12px">${tops.map(([k, v]) => `<button class="chip${d && d.toppings.includes(k) ? ' on' : ''}" data-top="${k}"><span class="dot" style="background:${v.color}"></span>${v.name}</button>`).join('')}</div>
    <span class="lbl">Cold and cream</span>
    <div class="row" style="margin:6px 0">
      <button class="chip${d && d.ice ? ' on' : ''}" data-ex="ice"><span class="dot" style="background:#dff1f7"></span>Scoop of ice</button>
      <button class="chip${d && d.whip ? ' on' : ''}" data-ex="whip"><span class="dot" style="background:#fffaf0"></span>Whipped cream</button>
      ${S.lvl >= 11 ? `<button class="chip${d && d.iceCream ? ' on' : ''}" data-ex="iceCream"><span class="dot" style="background:#fbf1d6"></span>Ice cream scoop</button>` : ''}
    </div>`;
  const re = () => { renderStation(); renderCupMini(); renderRail(); };
  P.querySelectorAll('[data-pump]').forEach(b => b.onclick = () => { addPump(b.dataset.pump); re(); });
  P.querySelectorAll('[data-top]').forEach(b => b.onclick = () => { toggleTop(b.dataset.top); re(); });
  P.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => { toggleExtra(b.dataset.ex); re(); });
  $('clrPump').onclick = () => { clearPumps(); re(); };
}

// ---------------- Latte art ----------------
const PATTERNS = {
  heart: [{ c: [-0.27, -0.12, 0.33] }, { c: [0.27, -0.12, 0.33] }, { t: [[-0.56, -0.04], [0.56, -0.04], [0, 0.62]] }],
  tulip: [{ c: [0, 0.38, 0.3] }, { c: [0, 0.0, 0.24] }, { c: [0, -0.33, 0.18] }, { r: [-0.035, -0.6, 0.035, 0.55] }],
  rosetta: [...[0, 1, 2, 3, 4, 5, 6].map(i => ({ e: [0, 0.5 - i * 0.16, 0.5 - i * 0.055, 0.085] })), { r: [-0.03, -0.64, 0.03, 0.62] }]
};
function inPrim(p, x, y) {
  if (p.c) return Math.hypot(x - p.c[0], y - p.c[1]) <= p.c[2];
  if (p.e) return ((x - p.e[0]) / p.e[2]) ** 2 + ((y - p.e[1]) / p.e[3]) ** 2 <= 1;
  if (p.r) return x >= p.r[0] && x <= p.r[2] && y >= p.r[1] && y <= p.r[3];
  if (p.t) { const [a, b, c] = p.t, s = (p1, p2, p3) => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
    const d1 = s([x, y], a, b), d2 = s([x, y], b, c), d3 = s([x, y], c, a); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); }
  return false;
}
function artCovered(x, y) {
  for (const b of art.blobs) if (Math.hypot(x - b.x, y - b.y) <= b.r) return true;
  for (const l of art.lines) { const dx = l.x2 - l.x1, dy = l.y2 - l.y1, L2 = dx * dx + dy * dy || 1e-6;
    const t = clamp(((x - l.x1) * dx + (y - l.y1) * dy) / L2, 0, 1); if (Math.hypot(x - (l.x1 + t * dx), y - (l.y1 + t * dy)) <= l.w * 1.3) return true; }
  return false;
}
function artScore() {
  const pat = PATTERNS[art.pattern]; let both = 0, either = 0, cov = 0, n = 0;
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
    const x = (i + 0.5) / 20 - 1, y = (j + 0.5) / 20 - 1; if (x * x + y * y > 1) continue; n++;
    const dr = artCovered(x, y); if (dr) cov++;
    if (pat) { const tg = pat.some(p => inPrim(p, x, y)); if (dr && tg) both++; if (dr || tg) either++; }
  }
  let sc = pat ? (either ? both / either : 0) / 0.7 : (cov / n > 0.12 && cov / n < 0.55 ? 0.85 : 0.5);
  const bf = art.base / Math.max(1, art.total);
  if (bf < 0.3 || bf > 0.75) sc *= 0.85;
  if (art.silky < 0.5) sc *= 0.75;
  sc *= [1, 1.08, 1.15][tier('pitcher')];
  return clamp(sc, 0, 1);
}
function stArt(P, g, d) {
  const pats = Object.keys(LATTE_ART).filter(k => LATTE_ART[k].lvl <= S.lvl);
  let msg = '';
  if (!g) msg = 'Pick an order first.';
  else if (!d.cup) msg = 'Place a cup first.';
  else if (g.spec.cold || !g.spec.artOk && !g.spec.milk) msg = `${g.spec.name} is not a latte art drink.`;
  else if (!d.shot) msg = 'Pull the espresso first. The crema is your canvas.';
  else if (d.milk) msg = d.art ? `Poured: ${LATTE_ART[d.art.pattern].name} ${Math.round(d.art.score * 100)}%.` : 'This drink already has its milk.';
  else if (pitcher.ml < 20 || pitcher.temp < 40) msg = 'Steam milk at the Milk station first.';
  if (msg) { P.innerHTML = `<div class="st one"><p class="note" style="font-size:16px">${msg}</p>${d && d.art ? '' : ''}</div>`; art = null; return; }
  if (!art || art.drink !== d) art = { drink: d, pattern: g.spec.art || (LATTE_ART.heart.lvl <= S.lvl ? 'heart' : 'free'), base: 0, drawn: 0, total: pitcher.ml, blobs: [], lines: [],
    silky: pitcher.silky, foam: pitcher.foam, pouring: false, holdBase: false, pt: null, lastPt: null, h: null };
  P.innerHTML = `<div class="row" style="margin-bottom:8px">${pats.map(k => `<button class="chip${k === art.pattern ? ' on' : ''}" data-pat="${k}">${LATTE_ART[k].name}</button>`).join('')}</div>
    <canvas id="artCv" width="600" height="600"></canvas>
    <div style="margin:8px 0"><span class="lbl">Milk left in the pitcher</span>${meter('artM', 100, coachOn() ? [35, 55] : null)}</div>
    <div class="row"><button class="big warm" style="flex:1;width:auto" id="baseBtn">Hold: base pour</button><button class="big" style="flex:1;width:auto" id="finBtn">Finish pour</button></div>`;
  P.querySelectorAll('[data-pat]').forEach(b => b.onclick = () => { if (art.drawn > 0) { toast('Already drawing this one'); return; } art.pattern = b.dataset.pat; renderStation(); });
  holdBtn($('baseBtn'), () => { art.holdBase = true; art.h = SFX.loop('pour'); }, () => { art.holdBase = false; if (art.h) { art.h.stop(); art.h = null; } });
  $('finBtn').onclick = finishArt;
  const cv = $('artCv');
  const toN = e => { const r = cv.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width * 2 - 1) / 0.86, y: ((e.clientY - r.top) / r.height * 2 - 1) / 0.86, t: performance.now() }; };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); if (art.base < art.total * 0.2) toast('Do a base pour first to fill the cup'); art.pouring = true; art.pt = toN(e); art.lastPt = art.pt; try { cv.setPointerCapture(e.pointerId); } catch (x) {} if (!art.h) art.h = SFX.loop('pour'); });
  cv.addEventListener('pointermove', e => { if (art && art.pouring) art.pt = toN(e); });
  const up = () => { if (!art) return; art.pouring = false; if (art.h && !art.holdBase) { art.h.stop(); art.h = null; } };
  ['pointerup', 'pointercancel'].forEach(ev => cv.addEventListener(ev, up));
  live = () => { drawArt(); const left = art.total - art.base - art.drawn; setMeter('artM', left / art.total * 100, 100, Math.max(0, Math.round(left)) + ' ml'); };
}
function milkLeft() { return art.total - art.base - art.drawn; }
function artBase(dt) { const a = Math.min(milkLeft(), 50 * dt); art.base += a; if (milkLeft() <= 0.1) art.holdBase = false; }
function artDraw(dt) {
  if (art.base < art.total * 0.2) return;
  const left = milkLeft(); if (left <= 0.1) { art.pouring = false; return; }
  const p = art.pt, q = art.lastPt, v = Math.hypot(p.x - q.x, p.y - q.y) / dt, fine = [1, 0.8, 0.65][tier('pitcher')];
  const vol = Math.min(left, 26 * dt); art.drawn += vol;
  const spread = 1 + art.foam / 100 * 0.6;
  if (v > 1.6) art.lines.push({ x1: q.x, y1: q.y, x2: p.x, y2: p.y, w: 0.028 * fine });
  else {
    let b = art.blobs.find(b => Math.hypot(b.x - p.x, b.y - p.y) < 0.04 * fine);
    if (!b) { b = { x: p.x, y: p.y, vol: 0, r: 0 }; art.blobs.push(b); }
    b.vol += vol; b.r = 0.052 * Math.sqrt(b.vol) * spread * fine;
    // milk pushes outward from the pour point, slowly
    for (const o of art.blobs) if (o !== b) { const dx = o.x - p.x, dy = o.y - p.y, dd = Math.hypot(dx, dy) || 1; if (dd < b.r + o.r) { o.x += dx / dd * 0.05 * dt; o.y += dy / dd * 0.05 * dt; } }
  }
  art.lastPt = p;
}
function drawArt() {
  const cv = $('artCv'); if (!cv || !cv.getContext) return; const c = cv.getContext('2d'); if (!c) return;
  const W = cv.width, R = W / 2;
  c.clearRect(0, 0, W, W);
  c.fillStyle = '#f4ece0'; c.beginPath(); c.arc(R, R, R * 0.995, 0, 7); c.fill();
  const SR = R * 0.86, bf = clamp(art.base / Math.max(1, art.total * 0.5), 0, 1);
  const g = c.createRadialGradient(R, R, SR * 0.1, R, R, SR);
  const lerp = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * bf));
  const c1 = lerp([176, 110, 52], [196, 142, 92]), c2 = lerp([96, 52, 24], [150, 98, 58]);
  g.addColorStop(0, `rgb(${c1})`); g.addColorStop(1, `rgb(${c2})`);
  c.fillStyle = g; c.beginPath(); c.arc(R, R, SR, 0, 7); c.fill();
  c.save(); c.beginPath(); c.arc(R, R, SR, 0, 7); c.clip();
  c.fillStyle = 'rgba(70,35,15,.25)'; for (let i = 0; i < 60; i++) { const a = i * 2.4, rr = (i * 37 % 100) / 100 * SR; c.beginPath(); c.arc(R + Math.cos(a) * rr, R + Math.sin(a) * rr, 2.5, 0, 7); c.fill(); }
  const pat = PATTERNS[art.pattern];
  if (pat && coachOn()) {
    c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 3; c.setLineDash([10, 8]);
    for (const p of pat) { c.beginPath();
      if (p.c) c.arc(R + p.c[0] * SR, R + p.c[1] * SR, p.c[2] * SR, 0, 7);
      if (p.e) c.ellipse(R + p.e[0] * SR, R + p.e[1] * SR, p.e[2] * SR, p.e[3] * SR, 0, 0, 7);
      if (p.r) c.rect(R + p.r[0] * SR, R + p.r[1] * SR, (p.r[2] - p.r[0]) * SR, (p.r[3] - p.r[1]) * SR);
      if (p.t) { c.moveTo(R + p.t[0][0] * SR, R + p.t[0][1] * SR); c.lineTo(R + p.t[1][0] * SR, R + p.t[1][1] * SR); c.lineTo(R + p.t[2][0] * SR, R + p.t[2][1] * SR); c.closePath(); }
      c.stroke(); }
    c.setLineDash([]);
  }
  const milkCol = '#fbf6ec';
  for (const b of art.blobs) { const gg = c.createRadialGradient(R + b.x * SR, R + b.y * SR, 0, R + b.x * SR, R + b.y * SR, b.r * SR);
    gg.addColorStop(0, milkCol); gg.addColorStop(0.85, milkCol); gg.addColorStop(1, 'rgba(240,225,200,.7)');
    c.fillStyle = gg; c.beginPath(); c.arc(R + b.x * SR, R + b.y * SR, b.r * SR, 0, 7); c.fill(); }
  c.strokeStyle = milkCol; c.lineCap = 'round';
  for (const l of art.lines) { c.lineWidth = l.w * 2 * SR; c.beginPath(); c.moveTo(R + l.x1 * SR, R + l.y1 * SR); c.lineTo(R + l.x2 * SR, R + l.y2 * SR); c.stroke(); }
  if (art.silky < 0.5 && art.blobs.length) { c.fillStyle = 'rgba(200,180,150,.6)'; art.blobs.forEach((b, i) => { for (let k = 0; k < 6; k++) { const a = k * 1.7 + i; c.beginPath(); c.arc(R + (b.x + Math.cos(a) * b.r * 0.6) * SR, R + (b.y + Math.sin(a) * b.r * 0.6) * SR, 3, 0, 7); c.fill(); } }); }
  if (art.pouring && art.pt) { c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(R + art.pt.x * SR, R + art.pt.y * SR, 10, 0, 7); c.fill(); }
  c.restore();
}
function finishArt() {
  if (!art) return;
  if (art.h) { art.h.stop(); art.h = null; }
  const left = milkLeft(); art.base += Math.max(0, left);
  const drew = art.blobs.length + art.lines.length > 0, sc = drew ? artScore() : 0, pattern = art.pattern;
  if (!pourMilk(true)) return;
  const g = active();
  if (g && drew) { g.drink.art = { pattern, score: sc }; toast(`${LATTE_ART[pattern].name}: ${Math.round(sc * 100)}%`, sc >= 0.75 ? 'good' : ''); SFX.play(sc >= 0.75 ? 'sparkle' : 'tap'); }
  art = null; renderStation(); renderRail();
}

// ---------------- Sheets ----------------
function openSheet(html, modal) {
  $('sheetBody').innerHTML = html; $('sheet').hidden = false; $('sheet').style.display = 'flex'; $('sheet').dataset.modal = modal ? '1' : '';
  $('sheetBox').scrollTop = 0;
}
function closeSheet() {
  $('sheet').hidden = true; $('sheet').style.display = 'none'; clearTimeout(resultTimer);
  if (G.practice && !G.guests.some(g => g.state !== 'leaving')) { G.practice = false; G.running = false; renderAll(); }
}
function heroCup() { const s = specFor(DRINK.cappuccino, 20, false), d = idealDrink(s); return cupSVG('cap', d); }
function openHome() {
  fillQuests();
  const pct = Math.min(100, ((S.lvl - 1) + S.xp / xpNeed(S.lvl)) / (GOAL_LEVEL - 1) * 100);
  const goalDone = S.lvl >= GOAL_LEVEL && S.rep >= 4.5;
  openSheet(`<div class="hero"><div><h2>Barista City</h2><p>Level ${S.lvl} · <b>${rankName(S.lvl)}</b></p>
      <p class="note">${goalDone ? 'You did it: Master barista with a 5-star café. Keep going for Coffee legend.' : `Goal: reach Master barista (level ${GOAL_LEVEL}) with a café rating of 4.5+ stars.`}</p>
      <div class="goalbar"><i style="width:${pct}%"></i></div></div>${heroCup()}</div>
    <div class="res"><div><b>${S.coins}</b><span>coins</span></div><div><b>${S.rep.toFixed(1)}</b><span>café rating</span></div><div><b>${S.stats.served}</b><span>drinks served</span></div></div>
    ${G.running && !G.practice ? '<button class="big" id="resumeBtn">Back to the bar</button>' : '<button class="big" id="openBtn">Open the café</button>'}
    <h3>Difficulty</h3>${modePicker()}
    <h3>Quests</h3><div class="list">${S.quests.map(questCard).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="big warm" style="flex:1;width:auto" id="recBtn">Recipe book</button><button class="big warm" style="flex:1;width:auto" id="shopBtn">Upgrades</button></div>`, false);
  if ($('openBtn')) $('openBtn').onclick = startShift;
  if ($('resumeBtn')) $('resumeBtn').onclick = closeSheet;
  $('recBtn').onclick = openRecipes; $('shopBtn').onclick = openShop; bindModePicker(openHome);
  if (!S.welcomed) welcome();
}
function welcome() {
  S.welcomed = true; save();
  openSheet(`<h2>Welcome behind the bar</h2>
    <p>Guests line up at the counter with their orders. Make each drink the way a real barista would, then ring the bell to serve.</p>
    <ul class="checks">
      <li class="g"><i>1</i><span>Tap a guest or ticket<small>Their order shows above the stations.</small></span></li>
      <li class="g"><i>2</i><span>Follow the glow<small>The button to press next glows gold, and the hint bar tells you what to do and when to let go. Your whole bar is on screen: grinder, tamp, machine, pitcher and syrups.</small></span></li>
      <li class="g"><i>3</i><span>Ring the bell to serve<small>Quality, speed and art earn coins, tips and XP. Walkouts and bad drinks cost XP, and you can drop a level.</small></span></li>
      <li class="g"><i>4</i><span>Upgrade your gear<small>Better grinders, tampers, scales, pitchers and machines make you faster and more precise.</small></span></li>
    </ul>
    <p class="note">You start in Easy mode. Switch to Barista or Pro on the home screen when you're ready.</p>
    <button class="big" id="wOk">Let's brew</button>`, false);
  $('wOk').onclick = openHome;
}
function modePicker() {
  return `<div class="list">${Object.entries(MODES).map(([k, m]) => `<button class="toggle${mode() === k ? ' on' : ''}" data-mode="${k}"><span><b>${m.name}</b><br><small class="note">${m.text}</small></span><span class="sw"></span></button>`).join('')}</div>`;
}
function bindModePicker(reopen) {
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.settings.mode = b.dataset.mode; save(); reopen(); renderStation(); renderRail(); hintKey = ''; });
}
function questCard(q) { return `<div class="card"><b>${q.text}</b><span class="pill">+${q.coins}</span><div class="sub"><div class="goalbar"><i style="width:${Math.min(100, q.prog / q.need * 100)}%;background:var(--teal)"></i></div>${Math.min(q.prog, q.need)} / ${q.need} · ${q.xp} XP</div></div>`; }
function openQuests() {
  fillQuests();
  const st = S.stats, fav = Object.entries(st.drinks).sort((a, b) => b[1] - a[1])[0];
  openSheet(`<h2>Quests</h2><p class="note">Finish one and a new one takes its place.</p><div class="list">${S.quests.map(questCard).join('')}</div>
    <h3>Your record</h3><div class="res"><div><b>${st.shifts}</b><span>shifts</span></div><div><b>${st.served}</b><span>drinks</span></div><div><b>${st.five}</b><span>five-star drinks</span></div>
    <div><b>${st.bestShift}</b><span>best shift points</span></div><div><b>${Math.round(st.bestArt * 100)}%</b><span>best latte art</span></div><div><b>${st.walkouts}</b><span>walkouts</span></div></div>
    ${fav ? `<p>Most made: <b>${DRINK[fav[0]].name}</b> (${fav[1]}).</p>` : ''}`, false);
}
let recTab = 'drinks';
function openRecipes() {
  const body = recTab === 'drinks' ? `<div class="list">${DRINKS.map(d => { const s = specFor(d, S.lvl, false), lock = d.lvl > S.lvl;
      return `<div class="recipe${lock ? ' locked' : ''}" style="${lock ? 'opacity:.55' : ''}">${cupSVG(d.cup, idealDrink(s))}<div><b>${d.name}</b><p>${d.info}</p><div class="spec">${specLine(s)}</div>
      ${lock ? `<span class="pill">Unlocks at level ${d.lvl}</span>` : `<button class="chip" data-prac="${d.id}">Practice this drink</button>`}</div></div>`; }).join('')}</div>`
    : recTab === 'tech' ? technique() : gearGuide();
  openSheet(`<h2>Recipe book</h2><div class="tabs"><button data-rt="drinks" class="${recTab === 'drinks' ? 'on' : ''}">Drinks</button><button data-rt="tech" class="${recTab === 'tech' ? 'on' : ''}">Technique</button><button data-rt="gear" class="${recTab === 'gear' ? 'on' : ''}">Equipment</button></div>${body}`, false);
  document.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { recTab = b.dataset.rt; openRecipes(); });
  document.querySelectorAll('[data-prac]').forEach(b => b.onclick = () => {
    if (G.running && !G.practice) { toast('Finish the shift first'); return; } startPractice(b.dataset.prac); });
}
function technique() {
  const T = [['Dose', 'Weigh 18 g of fresh ground coffee into a double basket. Consistent dose, consistent shot.'],
    ['Ratio', 'Espresso is about 1:2: 18 g in, 36 g out. Ristretto is 1:1, lungo about 1:3.'],
    ['Time', 'A double should take 25–30 seconds including pre-infusion. Too fast tastes sour: grind finer. Too slow tastes bitter: grind coarser.'],
    ['Distribution', 'Break up clumps and level the bed so water flows evenly. Uneven beds cause channeling: water rushes through weak spots.'],
    ['Tamp', 'Press straight down, about 13–17 kg. Level and consistent matters more than force.'],
    ['Stretching milk', 'Keep the steam tip just under the surface to pull in air (the "tss-tss" sound). Only stretch while the milk is cold, under about 45 °C. The longer you stretch, the more foam.'],
    ['Texturing', 'Sink the tip a little deeper to spin the milk into a whirlpool. This folds big bubbles into glossy microfoam.'],
    ['Temperature', 'Stop at 55–65 °C, when the pitcher is too hot to hold. Past 70 °C milk scalds and loses its sweetness.'],
    ['Foam by drink', 'Flat white and cortado: thin (8–16%). Latte: silky (18–28%). Cappuccino: thick (33–48%). Macchiato: a dollop.'],
    ['Latte art', 'Pour from high to fill about half the cup (the base), then bring the pitcher close and pour faster so white foam sits on top. Hold still to grow a shape, then pull through to finish.'],
    ['Syrups', 'Pump syrups into the cup before the espresso so they mix. Standard: 1 pump small, 2 for 8 oz, 3 for 12 oz.'],
    ['Iced drinks', 'Ice first, then cold milk, then the shot on top. Never steam milk for an iced drink.']];
  return `<div class="list">${T.map(([h, p]) => `<div class="card"><b>${h}</b><div class="sub" style="color:var(--cream2)">${p}</div></div>`).join('')}</div>`;
}
function gearGuide() {
  return `<div class="list">${GEAR.filter(g => g.group !== 'Café').map(g => `<div class="card"><b>${g.name}</b><div class="sub">${g.tiers.map((t, i) => `${i <= tier(g.id) ? '✓' : '·'} <b style="font-size:14px">${t.name}</b>: ${t.text}`).join('<br>')}</div></div>`).join('')}</div>`;
}
let shopTab = 'Espresso';
function openShop() {
  const groups = ['Espresso', 'Milk', 'Café'];
  openSheet(`<h2>Upgrades</h2><p class="note">You have <b style="color:var(--gold)">${S.coins}</b> coins.</p>
    <div class="tabs">${groups.map(g => `<button data-sg="${g}" class="${g === shopTab ? 'on' : ''}">${g}</button>`).join('')}</div>
    <div class="list">${GEAR.filter(g => g.group === shopTab).map(g => { const t = tier(g.id), cur = g.tiers[t], nx = g.tiers[t + 1];
      return `<div class="card"><b>${g.name}</b>${nx ? `<button class="buy" data-buy="${g.id}" ${S.coins < nx.cost ? 'disabled' : ''}>${nx.cost} coins</button>` : '<span class="pill">Maxed</span>'}
        <div class="sub">Now: ${cur.name}${cur.text ? '. ' + cur.text : ''}${nx ? `<br>Next: <b style="color:var(--cream)">${nx.name}</b>. ${nx.text}` : ''}</div></div>`; }).join('')}</div>`, false);
  document.querySelectorAll('[data-sg]').forEach(b => b.onclick = () => { shopTab = b.dataset.sg; openShop(); });
  document.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
    const g = GEAR_BY[b.dataset.buy], nx = g.tiers[tier(g.id) + 1]; if (!nx || S.coins < nx.cost) return;
    S.coins -= nx.cost; S.gear[g.id] = tier(g.id) + 1; save(); SFX.play('coin'); toast(`Installed: ${nx.name}`, 'good');
    updateTop(); renderScene(); renderStation(); openShop();
  });
}
let resetArmed = false;
function openSettings() {
  const st = S.settings;
  openSheet(`<h2>Settings</h2>
    <h3>Difficulty</h3>${modePicker()}
    <h3>Sound</h3>
    <div class="setrow"><span>Music</span><input type="range" id="vMusic" min="0" max="1" step="0.05" value="${st.music}"></div>
    <div class="setrow"><span>Café ambience</span><input type="range" id="vAmb" min="0" max="1" step="0.05" value="${st.amb}"></div>
    <div class="setrow"><span>Machines</span><input type="range" id="vSfx" min="0" max="1" step="0.05" value="${st.sfx}"></div>
    <p class="note">All sounds are made live in your browser: the grinder, pump, steam wand, bell, café chatter and the jazz.</p>
    <h3>Progress</h3><button class="big red" id="resetBtn">Reset all progress</button>`, false);
  bindModePicker(openSettings);
  const vol = (id, k) => $(id).oninput = e => { st[k] = +e.target.value; SFX.setVol(k, st[k]); save(); };
  vol('vMusic', 'music'); vol('vAmb', 'amb'); vol('vSfx', 'sfx');
  $('resetBtn').onclick = () => {
    if (!resetArmed) { resetArmed = true; $('resetBtn').textContent = 'Tap again to erase everything'; setTimeout(() => resetArmed = false, 3000); return; }
    S = fresh(); save(); resetArmed = false; G.running = false; G.guests = []; resetBar(); renderAll(); openHome();
  };
}

// ---------------- Top bar & boot ----------------
function updateTop() {
  $('lvlNum').textContent = S.lvl; $('lvlFill').style.width = (S.xp / xpNeed(S.lvl) * 100) + '%';
  $('coins').textContent = S.coins; $('rep').textContent = S.rep.toFixed(1);
  $('soundBtn').classList.toggle('off', S.settings.muted);
}
function renderAll() { updateTop(); renderScene(); renderTickets(); renderDrinkBar(); renderStation(); renderRail(); }
let audioStarted = false;
function startAudio() {
  if (!SFX.init()) return;
  ['music', 'amb', 'sfx'].forEach(k => SFX.setVol(k, S.settings[k]));
  SFX.mute(S.settings.muted);
  if (!audioStarted) { audioStarted = true; SFX.ambience(true); SFX.music(true); }
}
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click']) document.addEventListener(ev, () => startAudio(), { capture: true, passive: true });
function releaseHolds() {
  if (grinding && !grinding.auto) stopGrind(); if (tamping) stopTamp(); stopMilkPour(); stopWater(); if (steaming) stopSteam();
  if (art) { art.pouring = false; art.holdBase = false; if (art.h) { art.h.stop(); art.h = null; } }
  document.querySelectorAll('.held').forEach(b => b.classList.remove('held'));
}
// Safety net: a finger lifted anywhere ends every press-and-hold, so nothing keeps running by mistake.
document.addEventListener('pointerup', () => setTimeout(() => { if (!document.querySelector('.held') && !(art && art.pouring)) releaseHolds(); }, 0), true);
document.addEventListener('pointercancel', releaseHolds, true);
window.addEventListener('blur', releaseHolds);
document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseHolds(); SFX.pause(); } else SFX.resume(); });
$('menuBtn').onclick = () => { $('drawer').hidden = false; };
$('drawerBg').onclick = () => { $('drawer').hidden = true; };
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
  $('drawer').hidden = true;
  ({ home: openHome, recipes: openRecipes, shop: openShop, quests: openQuests, settings: openSettings })[b.dataset.go]();
});
$('sheetClose').onclick = () => closeSheet();
$('soundBtn').onclick = () => { S.settings.muted = !S.settings.muted; SFX.mute(S.settings.muted); save(); updateTop(); };
$('bellBtn').onclick = serve;
$('whyBtn').onclick = () => { whyOpen = !whyOpen; $('whyBtn').textContent = whyOpen ? 'Hide' : 'Why?'; $('coach').innerHTML = whyOpen ? coachText() : ''; };
let trashArmed = 0;
$('trashBtn').onclick = () => { const g = active(); if (!g) return;
  if (Date.now() - trashArmed > 2500) { trashArmed = Date.now(); toast('Tap the bin again to start this drink over'); return; } trashArmed = 0; if (brew && brew.drink === g.drink) stopBrew(); g.drink = newDrink(); art = null; SFX.play('dump'); renderDrinkBar(); renderStation(); renderRail(); };

fillQuests();
renderAll();
openHome();
requestAnimationFrame(frame);

// Test hooks (used by automated checks)
window.__bc = { nextAction: () => nextAction(), get S() { return S; }, G, pf, pitcher, evaluate, specFor, idealDrink, spawnGuest, serve, startShift, tick, addXp, get art() { return art; }, artScore, PATTERNS };
}
