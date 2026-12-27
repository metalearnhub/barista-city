// Barista City — a café time-management game. Seat guests, take orders, let your barista build each drink
// with the real workflow (cup, grind, shot, milk, pour), serve it and collect the tip. Chain actions for combos.
'use strict';
{
const $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt1 = v => (Math.round(v * 10) / 10).toFixed(1);
const SAVE_KEY = 'barista-city-v1';

// ---------------- Save ----------------
const fresh = () => ({ v: 2, lvl: 1, xp: 0, coins: 40, rep: 3, gear: {}, quests: [],
  stats: { served: 0, five: 0, shifts: 0, walkouts: 0, bestShift: 0, bestArt: 0, drinks: {} },
  settings: { mode: 'easy', music: 0.5, amb: 0.6, sfx: 0.85, muted: false }, welcomed: false, tutDone: false });
let S = fresh();
try { const raw = localStorage.getItem(SAVE_KEY); if (raw) S = Object.assign(fresh(), JSON.parse(raw)); } catch (e) {}
S.settings = Object.assign(fresh().settings, S.settings || {});
S.stats = Object.assign(fresh().stats, S.stats || {});
if (!S.settings.mode) S.settings.mode = S.settings.coach === false ? 'pro' : 'easy';
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {} }
const tier = id => S.gear[id] || 0;
const mode = () => G.tutorial ? 'easy' : (S.settings.mode || 'easy');
const coachOn = () => mode() !== 'pro';
const MODES = {
  easy: { name: 'Easy', text: 'Your barista makes each drink by herself, the next tap glows, and guests are patient. Coins ×0.9.', pay: 0.9 },
  barista: { name: 'Barista', text: 'She still makes the drinks, but you choose the cup, milk, foam, syrups, toppings and latte art.', pay: 1 },
  pro: { name: 'Pro', text: 'You tap every drink step yourself and choose everything. 15% more coins.', pay: 1.15 } };

// ---------------- Runtime state ----------------
const G = { running: false, practice: false, tutorial: false, t: 0, dur: 210, spawnIn: 2, guests: [], tables: [], activeId: null, nextId: 1, res: null, ended: false, floats: [] };
let jobs = [];             // running machine work
let choice = null;         // open choice panel {g, key}
let resultTimer = null;
const newDrink = () => ({ cup: null, layers: [], shot: null, water: 0, waterBeforeShot: false, milk: null, pumps: {},
  toppings: [], whip: false, ice: false, iceCream: false, art: null, shotAfterMilk: false });
const active = () => G.guests.find(g => g.id === G.activeId && g.state !== 'leaving') || null;
const capacity = () => Math.min(6, 3 + tier('counter'));
const groupCount = () => [1, 2, 2, 3][tier('machine')];
const wandCount = () => tier('machine') >= 1 || tier('pitcher') >= 2 ? 2 : 1;

function toast(msg, cls = '') {
  const d = document.createElement('div'); d.textContent = msg; if (cls) d.className = cls;
  $('toast').appendChild(d); setTimeout(() => d.remove(), 2600);
  while ($('toast').children.length > 3) $('toast').firstChild.remove();
}
function volume(d) { return d.layers.reduce((a, l) => a + l.ml, 0) + (d.milk && !d.milk.cold ? d.milk.ml * d.milk.foam / 100 : 0); }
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

const SKINS = ['#f3d2b3', '#e5b48f', '#c98d62', '#a46a43', '#7a4b2d', '#5a361f'];
const HAIRS = ['#2a1a12', '#4b2e1c', '#7a4a24', '#c58b3f', '#e3c27a', '#8a8a8a', '#a3362b', '#1e1e2a'];
const SHIRTS = ['#2aa392', '#e2564a', '#3c6fb4', '#f2b632', '#8e5bb5', '#5c8a3c', '#e98aa6', '#2f3b52', '#d98a3a'];
function inRange(v, [a, b]) { return v >= a && v <= b; }
function bandScore(v, [a, b], tol) { if (mode() === 'easy') tol *= 1.7; if (v >= a && v <= b) return 1; const d = v < a ? a - v : v - b; return clamp(1 - d / tol, 0, 1); }
function starRow(n) {
  const p = '<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/>';
  return `<div class="stars">${[1, 2, 3, 4, 5].map(i => `<svg viewBox="0 0 24 24" class="${i <= n ? 'on' : ''}">${p}</svg>`).join('')}</div>`;
}
function checkList(items) {
  return `<ul class="checks">${items.map(i => `<li class="${i.s >= 0.85 ? 'g' : i.s >= 0.5 ? 'm' : 'b'}"><i>${i.s >= 0.85 ? '✓' : i.s >= 0.5 ? '~' : '✗'}</i><span>${i.label}<small>${i.note}</small></span><em>${Math.round(i.s * 100)}%</em></li>`).join('')}</ul>`;
}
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


// ---------------- Workflow: the steps of each drink, in barista order ----------------
const STEP = {
  cup:      { name: 'Place cup',      icon: 'cup',    res: null },
  ice:      { name: 'Scoop ice',      icon: 'ice',    res: null },
  icecream: { name: 'Ice cream',      icon: 'ice',    res: null },
  syrup:    { name: 'Add syrup',      icon: 'syrup',  res: null },
  water:    { name: 'Hot water',      icon: 'water',  res: 'spout' },
  grind:    { name: 'Grind & tamp',   icon: 'grind',  res: 'grinder' },
  brew:     { name: 'Pull shot',      icon: 'brew',   res: 'group' },
  steam:    { name: 'Steam milk',     icon: 'milk',   res: 'wand' },
  coldmilk: { name: 'Cold milk',      icon: 'milk',   res: null },
  pour:     { name: 'Pour milk',      icon: 'pour',   res: null },
  whip:     { name: 'Whipped cream',  icon: 'top',    res: null },
  top:      { name: 'Topping',        icon: 'top',    res: null }
};
function buildSteps(s) {
  const k = ['cup'];
  if (s.ice) k.push('ice');
  if (s.iceCream) k.push('icecream');
  if (Object.keys(s.pumps).length) k.push('syrup');
  if (s.water && s.waterFirst) k.push('water');
  if (s.cold && s.milk) k.push('coldmilk');
  if (s.shotLast && s.milk) k.push('steam', 'pour');
  if (s.shot) k.push('grind', 'brew');
  if (s.water && !s.waterFirst) k.push('water');
  if (s.milk && !s.cold && !s.shotLast) k.push('steam', 'pour');
  if (s.whip) k.push('whip');
  if (s.toppings.length) k.push('top');
  return k;
}
function deps(g, key) {
  const st = g.steps, has = k => st.includes(k), s = g.spec;
  const pre = ['ice', 'icecream', 'syrup'].filter(has);
  switch (key) {
    case 'cup': case 'grind': case 'steam': return [];
    case 'ice': case 'icecream': case 'syrup': return ['cup'];
    case 'water': return s.waterFirst ? ['cup', ...pre] : ['brew'];
    case 'coldmilk': return ['cup', ...pre];
    case 'brew': return ['grind', 'cup', ...pre, ...(s.waterFirst ? ['water'] : []), ...(has('coldmilk') ? ['coldmilk'] : []), ...(s.shotLast && has('pour') ? ['pour'] : [])];
    case 'pour': return ['steam', 'cup', ...pre, ...(s.shotLast ? [] : has('brew') ? ['brew'] : [])];
    case 'whip': case 'top': return st.filter(k => !['whip', 'top'].includes(k));
  }
  return [];
}
const isDone = (g, k) => g.state_[k] === 'done';
const ready = g => g.steps.every(k => isDone(g, k));
function stepDetail(g, key) {
  const s = g.spec, sh = s.shot ? SHOTS[s.shot] : null;
  switch (key) {
    case 'cup': return `${CUPS[s.cup].name} ${CUPS[s.cup].size}`;
    case 'ice': return 'Ice goes in first';
    case 'icecream': return 'One scoop of vanilla';
    case 'syrup': return Object.entries(s.pumps).map(([k, n]) => `${SYRUPS[k].name} ×${n}`).join(', ');
    case 'water': return `${s.water} ml${s.waterFirst ? ', before the shot' : ''}`;
    case 'grind': return '18 g, level, tamp 15 kg';
    case 'brew': return `${sh.name}: ${Math.round((sh.yield[0] + sh.yield[1]) / 2)} g in ~${Math.round((sh.time[0] + sh.time[1]) / 2)} s`;
    case 'steam': return `${s.milk} ml ${MILKS[s.milkType].name.toLowerCase()}, ${FOAMS[s.foam].name.toLowerCase()}, ${Math.round((s.temp[0] + s.temp[1]) / 2)} °C`;
    case 'coldmilk': return `${s.milk} ml ${MILKS[s.milkType].name.toLowerCase()}, no steaming`;
    case 'pour': return s.artOk ? (s.art ? `${LATTE_ART[s.art].name} latte art` : 'with latte art') : s.shotLast ? 'Shots go on top after' : 'Into the cup';
    case 'whip': return 'On top';
    case 'top': return s.toppings.map(k => TOPPINGS[k].name).join(', ');
  }
  return '';
}

// ---------------- Machines: jobs that run by themselves ----------------
const ANIM_ONLY = 0.55;
function jobTime(g, key) {
  const s = g.spec;
  switch (key) {
    case 'water': return 2.4;
    case 'grind': return [3.2, 2.3, 1.6][tier('grinder')];
    case 'brew': return [9.5, 8.5, 8, 7.5][tier('machine')] * (s.shot === 'lungo' ? 1.3 : s.shot === 'ristretto' ? 0.7 : 1);
    case 'steam': return [7, 6, 5.5, 5][tier('machine')] * clamp(Math.pow((s.milk || 100) / 200, 0.6), 0.5, 1.3);
    case 'pour': return 1.8;
    case 'syrup': return 0.3 + Object.values(g.drink.pumps).reduce((a, b) => a + b, 0) * 0.25;
    case 'coldmilk': return 1.1;
  }
  return ANIM_ONLY;
}
function resFree(res, g) {
  const used = jobs.filter(j => j.res === res);
  if (res === 'group') return used.length < groupCount();
  if (res === 'wand') return G.guests.filter(x => x.pitcher || x.state_ && x.state_.steam === 'running').length < wandCount();
  return used.length < 1;
}
function slotOf(res) { const used = jobs.filter(j => j.res === res).map(j => j.slot); for (let i = 0; i < 4; i++) if (!used.includes(i)) return i; return 0; }
const specPick = (g, k) => mode() === 'easy' || !g.choices[k];
function needsChoice(key) { return ['cup', 'syrup', 'steam', 'coldmilk', 'top', 'pour'].includes(key); }
function canStart(g, key) {
  if (!deps(g, key).every(k => isDone(g, k))) return false;
  const res = STEP[key].res;
  return !res || resFree(res, g);
}
function tryStart(g, key, tapped) {
  if (g.state_[key] !== 'queued' || !canStart(g, key)) {
    if (tapped && g.state_[key] === 'queued') {
      const wait = deps(g, key).filter(k => !isDone(g, k));
      if (wait.length) toast(`${STEP[key].name} will start after ${wait.map(k => STEP[k].name.toLowerCase()).join(' and ')}`);
      else toast(`${STEP[key].name} is queued: the ${({ grinder: 'grinder', group: 'machine', wand: 'steam wand', spout: 'water spout' })[STEP[key].res]} is busy`);
    }
    return false;
  }
  g.state_[key] = 'running';
  const res = STEP[key].res, j = { g, key, t: 0, dur: jobTime(g, key), res, slot: res ? slotOf(res) : 0, h: null };
  if (key === 'grind') j.h = SFX.loop('grind');
  if (key === 'brew') { SFX.play('lock'); j.h = SFX.loop('brew'); g.drink.layers.push(j.layer = { k: 'shot', ml: 0, color: g.drink.milk ? '#6b3d20' : '#3b2014' }); }
  if (key === 'steam') { j.h = SFX.loop('steam'); j.h.set({ mode: 'stretch', temp: 10 }); }
  if (key === 'water') { j.h = SFX.loop('water'); if (!g.drink.shot) g.drink.waterBeforeShot = true; g.drink.layers.push(j.layer = { k: 'water', ml: 0, color: g.drink.shot ? '#5a3522' : '#a8c6d0' }); }
  if (key === 'pour') j.h = SFX.loop('pour');
  if (key === 'coldmilk') j.h = SFX.loop('milk');
  applyInstant(g, key);
  jobs.push(j);
  return true;
}
function applyInstant(g, key) {
  const d = g.drink, s = g.spec, c = g.choices[key];
  if (key === 'cup') { d.cup = specPick(g, 'cup') ? s.cup : c; SFX.play(CUPS[d.cup].glass ? 'glass' : 'cup'); }
  if (key === 'ice') { d.ice = true; d.layers.push({ k: 'ice', ml: 60, color: 'rgba(220,240,250,.55)' }); SFX.play('ice'); }
  if (key === 'icecream') { d.iceCream = true; d.layers.push({ k: 'icecream', ml: 70, color: '#fbf1d6' }); SFX.play('scoop'); }
  if (key === 'syrup') { d.pumps = Object.assign({}, specPick(g, 'syrup') ? s.pumps : c);
    for (const [k, n] of Object.entries(d.pumps)) if (n) d.layers.push({ k: 'syr-' + k, ml: n * PUMP_ML, color: SYRUPS[k].color }); SFX.play('pump'); }
  if (key === 'whip') { d.whip = true; SFX.play('whip'); }
  if (key === 'top') { d.toppings = specPick(g, 'top') ? [...s.toppings] : [...c]; SFX.play('shake'); }
}
function finishJob(j) {
  const g = j.g, d = g.drink, s = g.spec;
  if (j.h) j.h.stop();
  if (j.key === 'grind') {
    const t = tier('grinder');
    g.prep = { dose: 18 + rnd(-1, 1) * [0.7, 0.35, 0.05][t], dist: [0.86, 0.95, 1][tier('dist')] + rnd(-0.05, 0.04), tamp: tier('tamper') ? 15 : rnd(12.5, 17.5) };
    SFX.play('tamp');
  }
  if (j.key === 'brew') {
    const T = SHOTS[s.shot || 'double'], v = [2.2, 1.2, 0.5][tier('scale')], p = g.prep || { dose: 18, dist: 0.9, tamp: 15 };
    const channel = p.dist < 0.83 && Math.random() < 0.5;
    const y = (T.yield[0] + T.yield[1]) / 2 + rnd(-1, 1) * v, tm = (T.time[0] + T.time[1]) / 2 + rnd(-1, 1) * v * 1.5 - (channel ? 4 : 0);
    d.shot = { yield: y, time: tm, dose: p.dose, tamp: p.tamp, dist: p.dist, channel };
    j.layer.ml = y; d.shotAt = G.t; if (d.milk) d.shotAfterMilk = true;
    SFX.play('knock');
  }
  if (j.key === 'water') { d.water = s.water || 100; j.layer.ml = d.water; }
  if (j.key === 'steam') {
    const c = specPick(g, 'steam') ? { milk: s.milkType, foam: s.foam } : g.choices.steam, F = FOAMS[c.foam].range, tv = [4, 2, 1][tier('thermo')];
    g.pitcher = { type: c.milk, ml: s.milk || 150, foam: (F[0] + F[1]) / 2 + rnd(-1, 1) * 2, temp: (s.temp[0] + s.temp[1]) / 2 + rnd(-1, 1) * tv, silky: 1, at: G.t };
    SFX.play('click');
  }
  if (j.key === 'coldmilk') { const m = specPick(g, 'coldmilk') ? s.milkType : g.choices.coldmilk.milk;
    d.milk = { type: m, ml: s.milk, temp: 5, foam: 0, silky: 1, cold: true }; d.layers.push({ k: 'milk', ml: s.milk, color: MILKS[m].color }); }
  if (j.key === 'pour') {
    const p = g.pitcher || { type: s.milkType, ml: s.milk, foam: 20, temp: 60, silky: 1, at: G.t };
    const wait = G.t - p.at, window_ = [20, 26, 40][tier('thermo')];
    const stale = wait > window_;
    d.milk = { type: p.type, ml: p.ml, temp: p.temp - Math.max(0, wait - 8) * 0.4, foam: p.foam * (stale ? 0.6 : 1), silky: stale ? 0.3 : 1, cold: false, waited: wait };
    d.layers.push({ k: 'milk', ml: p.ml, color: d.shot ? '#d7b48c' : MILKS[p.type].color });
    if (d.shotAt != null && G.t - d.shotAt > 28) d.staleShot = true;
    if (s.artOk) {
      const pat = specPick(g, 'pour') ? (s.art || 'heart') : (g.choices.pour.art || 'heart');
      if (pat !== 'none') {
        const F = FOAMS[s.foam].range, fit = p.foam >= F[0] - 3 && p.foam <= F[1] + 3 ? 0.1 : -0.1;
        const sc = clamp(0.72 + [0, 0.08, 0.15][tier('pitcher')] + fit + (stale ? -0.3 : 0) + rnd(-0.06, 0.06) - (pat === 'rosetta' ? 0.04 : pat === 'tulip' ? 0.02 : 0), 0.1, 1);
        d.art = { pattern: pat, score: sc };
      }
    }
    g.pitcher = null;
    SFX.play(d.art && d.art.score >= 0.8 ? 'sparkle' : 'glass');
  }
  g.state_[j.key] = 'done';
  if (ready(g) && !g.readyChimed) { g.readyChimed = true; g.readyAt = G.t; SFX.play('star'); }
}
function tickJobs(dt) {
  for (const j of jobs) {
    j.t += dt;
    const f = clamp(j.t / j.dur, 0, 1);
    if (j.key === 'brew') { const T = SHOTS[j.g.spec.shot || 'double']; j.layer.ml = Math.max(0, (f - 0.2) / 0.8) * (T.yield[0] + T.yield[1]) / 2; if (j.h) j.h.set(f > 0.2 ? 0.8 : 0.1); }
    if (j.key === 'water') j.layer.ml = f * (j.g.spec.water || 100);
    if (j.key === 'steam' && j.h) j.h.set({ mode: f < 0.4 ? 'stretch' : 'texture', temp: 10 + f * 52 });
  }
  const done = jobs.filter(j => j.t >= j.dur);
  if (done.length) { jobs = jobs.filter(j => j.t < j.dur); done.forEach(finishJob); }
  // start anything queued that can go now
  let started = false;
  for (const g of G.guests) { if (g.state !== 'wait' || !g.steps) continue; for (const k of g.steps) if (g.state_[k] === 'queued' && tryStart(g, k)) started = true; }
  if (done.length || started) renderRail();
}
function stopAllJobs() { jobs.forEach(j => j.h && j.h.stop()); jobs = []; }

// ---------------- Scoring ----------------
function evaluate(g) {
  const s = g.spec, d = g.drink, items = [];
  const add = (label, sc, w, note) => items.push({ label, s: clamp(sc, 0, 1), w, note: note || '' });
  const missing = g.steps.filter(k => !isDone(g, k));
  if (missing.length) add('Steps', 0, 4, 'Not finished: ' + missing.map(k => STEP[k].name.toLowerCase()).join(', '));
  add('Cup', d.cup === s.cup ? 1 : 0.3, 1, d.cup === s.cup ? CUPS[s.cup].name : `${s.name} goes in a ${CUPS[s.cup].name.toLowerCase()} (${CUPS[s.cup].size})`);
  if (s.shot && d.shot) {
    const T = SHOTS[s.shot], sh = d.shot;
    const ys = bandScore(sh.yield, T.yield, 6), ts = bandScore(sh.time, T.time, 8);
    const ds = Math.abs(sh.dose - 18) <= 0.5 ? 1 : 0.8, dis = sh.dist >= 0.9 ? 1 : 0.6 + sh.dist * 0.4, tps = inRange(sh.tamp, [13, 17]) ? 1 : 0.8;
    let sc = ys * 0.35 + ts * 0.3 + ds * 0.15 + tps * 0.1 + dis * 0.1 - (sh.channel ? 0.12 : 0);
    sc *= 1 + [0, 0.03, 0.06, 0.09][tier('machine')] + (tier('portafilter') ? 0.03 : 0);
    const notes = [];
    if (!inRange(sh.yield, T.yield)) notes.push(`${fmt1(sh.yield)} g out, aim ${T.yield.join('–')} g (a better scale helps)`);
    if (sh.channel) notes.push('channeling: a WDT tool or distributor levels the bed');
    if (ds < 1) notes.push(`dose ${fmt1(sh.dose)} g: a better grinder doses closer to 18 g`);
    if (d.staleShot) { sc -= 0.15; notes.push('the shot waited too long and lost its crema: steam the milk while it pulls'); }
    add(T.name, sc, 3, notes.join('; ') || `${fmt1(sh.yield)} g in ${Math.round(sh.time)} s`);
    g.shotScore = sc;
  }
  if (s.water && d.water) add('Hot water', s.waterFirst && !d.waterBeforeShot ? 0.6 : 1, 1, s.waterFirst ? 'Water first keeps the crema on top' : `${s.water} ml`);
  if (s.milk && d.milk) {
    const m = d.milk;
    add('Milk', m.type === s.milkType ? 1 : 0, 1.5, m.type === s.milkType ? MILKS[m.type].name : `They asked for ${MILKS[s.milkType].name.toLowerCase()}`);
    if (!s.cold) {
      const F = FOAMS[s.foam];
      let fs = bandScore(m.foam, F.range, 10), fn = `${Math.round(m.foam)}% foam, ${F.name.toLowerCase()} is ${F.range.join('–')}%`;
      if (m.silky < 0.5) { fs -= 0.25; fn = `the milk waited ${Math.round(m.waited)} s and the foam separated: pour soon after steaming`; }
      add('Foam', fs, 1.5, fn);
      const ts = bandScore(m.temp, s.temp, 8); add('Temperature', ts, 1, `${Math.round(m.temp)} °C, aim ${s.temp.join('–')} °C`);
      g.milkScore = (fs + ts) / 2;
    }
  }
  const keys = new Set([...Object.keys(s.pumps), ...Object.keys(d.pumps)]);
  if (keys.size) { let sc = 1; const notes = [];
    for (const k of keys) { const need = s.pumps[k] || 0, got = d.pumps[k] || 0; if (need !== got) { sc -= need === 0 ? 0.4 : got === 0 ? 0.6 : 0.25 * Math.abs(need - got); notes.push(`${SYRUPS[k].name}: ${got} of ${need} pumps`); } }
    add('Syrup', sc, 1.5, notes.join('; ') || Object.entries(s.pumps).map(([k, n]) => `${SYRUPS[k].name} ×${n}`).join(', ')); }
  const tk = new Set([...s.toppings, ...d.toppings]);
  if (tk.size) { let sc = 1; const notes = [];
    for (const k of tk) { const need = s.toppings.includes(k), got = d.toppings.includes(k); if (need && !got) { sc -= 0.5; notes.push(`add ${TOPPINGS[k].name.toLowerCase()}`); } if (!need && got) { sc -= 0.3; notes.push(`no ${TOPPINGS[k].name.toLowerCase()}`); } }
    add('Toppings', sc, 1, notes.join('; ') || [...tk].map(k => TOPPINGS[k].name).join(', ')); }
  if (s.shotLast && d.shot && d.milk) add('Layers', d.shotAfterMilk ? 1 : 0.5, 1, d.shotAfterMilk ? 'Shots on top. Beautiful layers.' : 'Milk first, then the shots on top');
  if (s.art) { const a = d.art; add('Latte art', a ? (a.pattern === s.art ? a.score : a.score * 0.5) : 0, 2, a ? `${LATTE_ART[a.pattern].name} ${Math.round(a.score * 100)}%${a.pattern !== s.art ? `, they wanted a ${LATTE_ART[s.art].name.toLowerCase()}` : ''}` : `They wanted a ${LATTE_ART[s.art].name.toLowerCase()}`); }
  if (!s.shot && !s.milk) add('Drink', 1, 1, '');
  let q = items.reduce((a, i) => a + i.s * i.w, 0) / items.reduce((a, i) => a + i.w, 0);
  if (!s.art && d.art) q += d.art.score * 0.04;
  q -= GUEST_TYPES[g.type].strict;
  if (mode() === 'easy') q += (1 - q) * 0.2;
  q = clamp(q, 0, 1);
  const stars = q >= 0.9 ? 5 : q >= 0.78 ? 4 : q >= 0.62 ? 3 : q >= 0.45 ? 2 : 1;
  return { items, q, stars };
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
    if (q.prog >= q.need) { S.coins += q.coins; toast(`Quest done: ${q.text} · +${q.coins} coins`, 'good'); SFX.play('sparkle'); if (G.res) G.res.quests++; S.quests[i] = null; addXp(q.xp); }
  });
  S.quests = S.quests.filter(Boolean); fillQuests(); save();
}


// =====================================================================
// The café floor: guests queue, sit, order and pay; the barista walks.
// =====================================================================
const VW = 400, VH = 560;
const LANE = 178, GATE_X = 368, GATE_Y = 240;
const ST = {
  cups: { x: 28, name: 'cups' }, syrup: { x: 72, name: 'syrup rack' }, grinder: { x: 118, name: 'grinder' },
  machine: { x: 190, name: 'espresso machine' }, wand: { x: 258, name: 'steam wand' }, fridge: { x: 302, name: 'milk fridge' },
  top: { x: 346, name: 'topping station' }
};
const STEP_ST = { cup: 'cups', ice: 'cups', icecream: 'top', syrup: 'syrup', water: 'machine', grind: 'grinder', brew: 'machine',
  steam: 'wand', pour: 'wand', coldmilk: 'fridge', whip: 'top', top: 'top' };
const MANUAL = new Set(['cup', 'ice', 'icecream', 'syrup', 'coldmilk', 'pour', 'whip', 'top']);
const TABLE_XY = [[198, 292], [318, 292], [198, 390], [318, 390], [198, 488], [318, 488]];
const QUEUE_XY = [[36, 508], [62, 448], [36, 388], [62, 328]];
const DOOR_XY = [44, 600];
const passX = i => 30 + i * 52;
const seatXY = t => [t.x - 36, t.y + 2];
const standXY = t => [t.x + 38, t.y + 8];
const behind = p => p[1] < 215;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function route(from, to) {
  if (behind(from) === behind(to)) return [to];
  return behind(from) ? [[GATE_X, LANE], [GATE_X, GATE_Y], to] : [[GATE_X, GATE_Y], [GATE_X, LANE], to];
}
function makeTables() {
  const n = capacity(), old = G.tables;
  G.tables = TABLE_XY.slice(0, n).map(([x, y], i) => old[i] || { i, x, y, guest: null, dirty: null, pend: false });
}

// ---------------- People ----------------
const HAIR = [
  c => `<path d="M-17 -62 q0 -19 17 -19 q17 0 17 19 q-6 -9 -17 -9 q-11 0 -17 9z" fill="${c}"/>`,
  c => `<path d="M-17 -60 q0 -21 17 -21 q17 0 17 21 q-5 -10 -17 -10 q-12 0 -17 10z" fill="${c}"/><circle cx="0" cy="-84" r="8" fill="${c}"/>`,
  c => `<path d="M-19 -40 v-22 q0 -20 19 -20 q19 0 19 20 v22 h-6 v-24 q-13 -6 -26 0 v24z" fill="${c}"/>`,
  c => [-14, -7, 0, 7, 14].map((cx, i) => `<circle cx="${cx}" cy="${-74 - (i % 2) * 4}" r="7.5" fill="${c}"/>`).join(''),
  c => `<path d="M-17 -64 q2 -16 17 -16 q15 0 17 16 z" fill="${c}"/>`,
  c => `<path d="M-16 -66 q4 -14 16 -14 q12 0 16 14 q-8 -5 -16 -5 q-8 0 -16 5z" fill="${c}"/>`
];
const ACC = [() => '', () => `<g fill="none" stroke="#1a1a1a" stroke-width="2"><circle cx="-6.5" cy="-60" r="4.5"/><circle cx="6.5" cy="-60" r="4.5"/><path d="M-2 -60h4"/></g>`,
  () => `<path d="M-19 -62 q0 -23 19 -23 q19 0 19 23" fill="none" stroke="#2b2b2b" stroke-width="3"/><rect x="-22" y="-66" width="7" height="12" rx="3" fill="#2b2b2b"/><rect x="15" y="-66" width="7" height="12" rx="3" fill="#2b2b2b"/>`,
  L => `<path d="M-18 -66 q0 -18 18 -18 q18 0 18 18 z" fill="${L.hat}"/><rect x="-19" y="-69" width="38" height="5" rx="2.5" fill="rgba(0,0,0,.25)"/>`, () => '', () => ''];
const FACE = ['M-6 -49 q6 -5 12 0', 'M-5 -51 h10', 'M-6.5 -53 q6.5 7 13 0'];
const BARISTA_LOOK = { skin: '#e5b48f', hair: '#3a2116', style: 4, shirt: '#f7efe2', acc: 0 };
function person(L, o = {}) {
  const walking = o.walk != null, sw = walking ? Math.sin(o.walk) * 4.5 : 0, bob = walking ? -Math.abs(Math.cos(o.walk)) * 2 : 0;
  const by = o.sit ? 9 : 0, pants = o.barista ? '#2f2622' : L.pants || '#3b3350';
  let s = `<ellipse cx="0" cy="0" rx="13" ry="4" fill="rgba(0,0,0,.22)"/><g transform="translate(0,${bob})${o.flip ? ' scale(-1,1)' : ''}">`;
  if (!o.sit) s += `<rect x="${-7 + sw * 0.5}" y="-18" width="6" height="17" rx="3" fill="${pants}"/><rect x="${1 - sw * 0.5}" y="-18" width="6" height="17" rx="3" fill="${pants}"/>`;
  s += `<path d="M-12 ${-14 + by} q0 -21 12 -21 q12 0 12 21z" fill="${L.shirt}"/>`;
  if (o.barista) s += `<path d="M-8 ${-30 + by} h16 v15 q-8 3 -16 0z" fill="#2aa392"/><path d="M-6 ${-31 + by} l6 -4 l6 4" stroke="#2aa392" stroke-width="2" fill="none"/>`;
  const arm = o.work ? Math.sin(G.t * 18) * 3 : walking ? -sw * 0.6 : 0;
  s += `<rect x="-15" y="${-31 + by + arm}" width="5" height="13" rx="2.5" fill="${L.skin}"/><rect x="10" y="${-31 + by - arm}" width="5" height="13" rx="2.5" fill="${L.skin}"/>`;
  s += `<g transform="translate(0,${-46 + by}) scale(.62) translate(0,60)">
    <circle cx="0" cy="-60" r="17" fill="${L.skin}"/>${HAIR[L.style](L.hair)}
    <circle cx="-6.5" cy="-60" r="2.3" fill="#2a1a12"/><circle cx="6.5" cy="-60" r="2.3" fill="#2a1a12"/>
    <circle cx="-11" cy="-53" r="3" fill="#e98a8a" opacity=".4"/><circle cx="11" cy="-53" r="3" fill="#e98a8a" opacity=".4"/>
    <path d="${FACE[o.mood == null ? 2 : o.mood]}" stroke="#5a2a1a" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    ${ACC[L.acc || 0](L)}${o.barista ? `<path d="M-17 -70 q17 -12 34 0 v-6 q-17 -10 -34 0z" fill="#2aa392"/><rect x="-19" y="-71" width="40" height="5" rx="2.5" fill="#1d7a6d"/>` : ''}</g>`;
  if (o.carry) s += `<g transform="translate(${o.flip ? -16 : 16},${-30 + by})"><ellipse cx="0" cy="6" rx="11" ry="3" fill="#c9b9a0"/>${miniCup(o.carry, 0, -10, 16)}</g>`;
  return s + '</g>';
}
function miniCup(d, x, y, w) { return d && d.cup ? cupSVG(d.cup, d).replace('<svg viewBox="0 0 64 72">', `<svg x="${x - w / 2}" y="${y}" width="${w}" height="${w * 72 / 64}" viewBox="0 0 64 72">`) : ''; }
const HEART = 'M0 2.2 C-3.4 -1 -1.6 -4.2 0 -2.2 C1.6 -4.2 3.4 -1 0 2.2z';
function hearts(x, y, h) {
  let s = '';
  for (let i = 0; i < 5; i++) { const f = clamp(h - i, 0, 1); s += `<g transform="translate(${x - 16 + i * 8},${y}) scale(1.35)"><path d="${HEART}" fill="rgba(0,0,0,.35)"/>${f > 0 ? `<path d="${HEART}" fill="#ff5a6e" transform="scale(${0.45 + f * 0.55})"/>` : ''}</g>`; }
  return s;
}
const moodOf = g => g.h >= 3.4 ? 2 : g.h >= 1.7 ? 1 : 0;

// ---------------- Guests ----------------
function patienceMul(g) { return GUEST_TYPES[g.type].patience * (1 + 0.1 * tier('decor')) * (mode() === 'easy' ? 1.5 : 1); }
function spawnGuest(spec, opts = {}) {
  const lv = S.lvl;
  const types = Object.entries(GUEST_TYPES).filter(([k, t]) => !t.lvl || t.lvl <= lv);
  let r = Math.random() * types.reduce((a, [, t]) => a + t.w, 0), type = 'regular';
  for (const [k, t] of types) { r -= t.w; if (r <= 0) { type = k; break; } }
  if (opts.seat == null && freeQueue() < 0) return null;
  spec = spec || genSpec(lv);
  const steps = buildSteps(spec);
  const g = { id: G.nextId++, name: opts.name || pick(NAMES), type: opts.type || type, spec, steps, state_: Object.fromEntries(steps.map(k => [k, 'idle'])), choices: {},
    h: 5, state: 'enter', x: DOOR_XY[0], y: DOOR_XY[1], path: [], walkT: 0, drink: newDrink(), pitcher: null, prep: null, rush: isRush(), table: null, pass: -1, pend: {},
    look: { skin: pick(SKINS), hair: pick(HAIRS), style: Math.floor(Math.random() * 6), shirt: pick(SHIRTS), acc: Math.floor(Math.random() * 6), hat: pick(SHIRTS), pants: pick(['#3b3350', '#2f3b52', '#5a4632', '#24323a', '#6b2f3a']) } };
  if (G.practice || G.tutorial) g.type = 'regular';
  G.guests.push(g);
  SFX.play('door');
  if (opts.seat != null) { const t = G.tables[opts.seat]; g.table = t; t.guest = g; [g.x, g.y] = seatXY(t); g.state = 'menu'; g.menuT = 0.6; }
  else { g.qi = freeQueue(); g.path = [[DOOR_XY[0], QUEUE_XY[0][1] + 40], QUEUE_XY[g.qi]]; }
  renderRail();
  return g;
}
function freeQueue() { const used = G.guests.filter(g => g.qi != null && (g.state === 'enter' || g.state === 'queue')).map(g => g.qi); for (let i = 0; i < QUEUE_XY.length; i++) if (!used.includes(i)) return i; return -1; }
function queueCount() { return G.guests.filter(g => g.state === 'enter' || g.state === 'queue').length; }
function compactQueue() {
  const q = G.guests.filter(g => g.state === 'enter' || g.state === 'queue').sort((a, b) => a.qi - b.qi);
  q.forEach((g, i) => { if (g.qi !== i) { g.qi = i; g.path = [QUEUE_XY[i]]; } });
}
function seatGuest(g) {
  const t = G.tables.find(t => !t.guest && !t.dirty);
  if (!t) { toast(G.tables.some(t => t.dirty) ? 'No free table. Collect the tips to clear one.' : 'Every table is taken', 'warn'); return false; }
  g.table = t; t.guest = g; g.qi = null; g.state = 'toTable'; g.h = Math.min(5, g.h + 0.5);
  g.path = [[g.x + 40, g.y], seatXY(t)];
  SFX.play('tap'); compactQueue(); doneCombo('seat', g);
  return true;
}
function moveAlong(o, speed, dt) {
  if (!o.path.length) return false;
  let left = speed * dt;
  while (left > 0 && o.path.length) {
    const [tx, ty] = o.path[0], dx = tx - o.x, dy = ty - o.y, d = Math.hypot(dx, dy);
    if (Math.abs(dx) > 0.5) o.flip = dx < 0;
    if (d <= left) { o.x = tx; o.y = ty; o.path.shift(); left -= d; } else { o.x += dx / d * left; o.y += dy / d * left; left = 0; }
  }
  o.walkT = (o.walkT || 0) + dt * 12;
  return true;
}
function tickGuests(dt) {
  const easyPatience = !(G.tutorial || G.practice);
  for (const g of [...G.guests]) {
    const walking = moveAlong(g, g.state === 'leave' ? 120 : 95, dt);
    if (g.state === 'enter' && !walking) g.state = 'queue';
    if (g.state === 'toTable' && !walking) { g.state = 'menu'; g.menuT = rnd(2, 3.4); g.flip = false; }
    if (g.state === 'menu') { g.menuT -= dt; if (g.menuT <= 0) { g.state = 'order'; SFX.play('click'); } }
    if (g.state === 'drink') { g.drinkT -= dt; if (g.drinkT <= 0) leaveTable(g); }
    if (g.state === 'leave' && !walking) { G.guests = G.guests.filter(x => x !== g); continue; }
    if (easyPatience && G.running) {
      const P = patienceMul(g);
      let span = 0;
      if (g.state === 'queue' || g.state === 'enter') span = 42;
      else if (g.state === 'order') span = 34;
      else if (g.state === 'wait') span = ready(g) ? 26 : 34 + g.steps.length * 9;
      if (span) { g.h -= 5 / (span * P) * dt * (isRush() ? 1.1 : 1); if (g.h <= 0) walkout(g); }
    }
  }
}
function leaveTable(g) {
  const t = g.table;
  if (t) { t.guest = null; t.dirty = { coins: g.bill || 0, drink: g.drink, stars: g.stars || 0 }; }
  g.table = null; g.state = 'leave'; g.path = [[t ? t.x - 60 : g.x, g.y + 20], [DOOR_XY[0] + 30, 540], DOOR_XY];
  if (G.tutorial) SFX.play('coin');
}
function walkout(g) {
  if (G.practice || G.tutorial) return;
  G.res.walkouts++; S.stats.walkouts++; S.rep = clamp(S.rep * 0.9 + 0.4, 0, 5);
  SFX.play('walkout'); toast(`${g.name} got tired of waiting and left`, 'warn');
  G.res.xp -= 12; addXp(-12);
  cancelOrder(g);
  if (g.table) g.table.guest = null;
  g.table = null; g.qi = null; g.state = 'leave'; g.angry = true; g.h = 0;
  g.path = [[g.x, g.y + 10], [DOOR_XY[0] + 30, 540], DOOR_XY];
  compactQueue(); B.combo = 0;
}
function cancelOrder(g) {
  jobs.filter(j => j.g === g).forEach(j => j.h && j.h.stop()); jobs = jobs.filter(j => j.g !== g);
  g.pitcher = null; g.pass = -1;
  B.q = B.q.filter(a => a.g !== g);
  if (B.cur && B.cur.g === g) { B.cur = null; B.path = []; B.busy = 0; B.carry = null; closeChoice(); }
  if (G.activeId === g.id) G.activeId = null;
  renderRail();
}
function isRush() { const f = G.t / G.dur; return G.running && !G.practice && !G.tutorial && f > 0.35 && f < 0.65; }
function freePass() { const used = G.guests.filter(g => g.pass >= 0).map(g => g.pass); for (let i = 0; i < 6; i++) if (!used.includes(i)) return i; return 0; }
const orders = () => G.guests.filter(g => g.state === 'wait').sort((a, b) => a.orderAt - b.orderAt);

// ---------------- The barista ----------------
const B = { x: 200, y: LANE, path: [], q: [], cur: null, legI: 0, busy: 0, busyMax: 0, carry: null, flip: false, walkT: 0, deciding: false, combo: 0, lastType: '' };
function resetBarista() { Object.assign(B, { x: 200, y: LANE, path: [], q: [], cur: null, legI: 0, busy: 0, busyMax: 0, carry: null, deciding: false, combo: 0, lastType: '' }); }
const baristaSpeed = () => 190 * [1, 1.2, 1.45][tier('shoes')] * (mode() === 'easy' ? 1.1 : 1);
function queueAction(a) {
  if (B.q.length >= 8) { toast('Your barista has a lot queued. Let her catch up.'); return false; }
  B.q.push(a); SFX.play('tap'); return true;
}
function takeAction(g) {
  g.pend.take = true;
  return { type: 'take', g, legs: [{ to: () => g.table && standXY(g.table), fn: () => {
    g.pend.take = false;
    if (g.state !== 'order') return false;
    g.state = 'wait'; g.orderAt = G.t; g.pass = freePass(); g.auto = mode() !== 'pro' || G.tutorial; g.h = Math.min(5, g.h + 1);
    if (!active()) G.activeId = g.id;
    SFX.play('click'); renderRail(); return 0.5;
  } }], done: () => doneCombo('take', g), cancel: () => { g.pend.take = false; } };
}
function serveAction(g) {
  g.pend.serve = true;
  return { type: 'serve', g, legs: [
    { to: () => [passX(g.pass), LANE], fn: () => { if (g.state !== 'wait' || !ready(g)) { g.pend.serve = false; return false; } B.carry = g.drink; g.onTray = true; SFX.play(CUPS[g.drink.cup].glass ? 'glass' : 'cup'); return 0.25; } },
    { to: () => g.table && standXY(g.table), fn: () => { g.pend.serve = false; B.carry = null; if (g.state !== 'wait') return false; deliver(g); return 0.35; } }
  ], done: () => doneCombo('serve', g), cancel: () => { g.pend.serve = false; g.onTray = false; B.carry = null; } };
}
function collectAction(t) {
  t.pend = true;
  return { type: 'collect', t, legs: [{ to: () => standXY(t), fn: () => { t.pend = false; if (!t.dirty) return false; collect(t); return 0.35; } }],
    done: () => doneCombo('collect', null, t), cancel: () => { t.pend = false; } };
}
function stepAction(g, k, auto) {
  return { type: 'step', g, key: k, auto, legs: [{ to: () => [stationX(k), LANE], fn: () => doStep(g, k) }] };
}
function stationX(k) {
  if (k === 'brew' || k === 'water') { const xs = groupXs(); return k === 'water' ? ST.machine.x + 30 : xs[Math.min(xs.length - 1, jobs.filter(j => j.res === 'group').length)]; }
  if (k === 'steam' || k === 'pour') return wandXs()[0];
  return ST[STEP_ST[k]].x;
}
function groupXs() { return { 1: [190], 2: [174, 206], 3: [166, 190, 214] }[groupCount()]; }
function wandXs() { return wandCount() === 2 ? [250, 270] : [258]; }
function doStep(g, k) {
  if (g.state !== 'wait' || g.state_[k] === 'done' || g.state_[k] === 'running') return false;
  if (mode() !== 'easy' && !G.tutorial && needsChoice(k) && !g.choices[k]) {
    openChoice(g, k, () => { B.deciding = false; const r = doStep(g, k); if (r === false) abortAction(); else { B.busy = B.busyMax = r; } }, () => { B.deciding = false; g.auto = false; abortAction(); renderRail(); });
    B.deciding = true; return 'wait';
  }
  if (!canStart(g, k)) { g.state_[k] = 'queued'; tryStart(g, k, true); renderRail(); return 0.25; }
  g.state_[k] = 'queued'; tryStart(g, k);
  const j = jobs.find(j => j.g === g && j.key === k);
  B.working = k;
  renderRail();
  return MANUAL.has(k) ? (j ? j.dur : 0.5) : 0.5;
}
function autoAction() {
  if (mode() === 'pro' && !G.tutorial) return null;
  for (const g of orders()) { if (!g.auto) continue; for (const k of g.steps) if (g.state_[k] === 'idle' && canStart(g, k)) return stepAction(g, k, true); }
  return null;
}
function startLeg(i) {
  const L = B.cur.legs[i];
  if (!L) { finishAction(); return; }
  const to = L.to();
  if (!to) { abortAction(); return; }
  B.legI = i; B.path = route([B.x, B.y], to);
}
function abortAction() { if (B.cur && B.cur.cancel) B.cur.cancel(); B.cur = null; B.path = []; B.busy = 0; B.working = null; }
function finishAction() { const a = B.cur; B.cur = null; B.working = null; if (a && a.done) a.done(); }
function tickBarista(dt) {
  if (B.deciding) return;
  if (B.busy > 0) { B.busy -= dt; if (B.busy <= 0) { B.working = null; startLeg(B.legI + 1); } return; }
  if (B.path.length) {
    moveAlong(B, baristaSpeed(), dt);
    if (!B.path.length) arrive();
    return;
  }
  if (!B.cur) {
    B.cur = B.q.shift() || autoAction();
    if (B.cur) startLeg(0);
    if (B.cur && !B.path.length) arrive();
  }
}
function arrive() {
  const L = B.cur && B.cur.legs[B.legI]; if (!L) return;
  const r = L.fn();
  if (r === false) { abortAction(); return; }
  if (r === 'wait') return;
  B.busy = B.busyMax = r || 0.2;
}
function doneCombo(type, g, t) {
  if (G.practice) return;
  if (type === B.lastType) B.combo++; else B.combo = 1;
  B.lastType = type;
  if (B.combo >= 2 && !G.tutorial) {
    const bonus = (B.combo - 1) * 3;
    S.coins += bonus; if (G.res) { G.res.coins += bonus; G.res.combos = Math.max(G.res.combos || 0, B.combo); G.res.points += bonus * 5; }
    const p = g ? [g.x, g.y - 70] : t ? [t.x, t.y - 40] : [B.x, B.y - 60];
    addFloat(p[0], p[1] - 14, `Combo ×${B.combo} +${bonus}`, '#b9a6ff');
    SFX.play('combo'); updateTop();
  }
}

// ---------------- Serving and paying ----------------
function deliver(g) {
  g.onTray = false;
  const ev = evaluate(g), sp = clamp(g.h / 5, 0, 1), T = GUEST_TYPES[g.type], mul = MODES[mode()].pay;
  let coins = 0, tip = 0, points = 0, xp = 0;
  if (!G.practice && !G.tutorial) {
    coins = Math.round(g.spec.price * (0.6 + ev.q * 0.8) * mul);
    tip = Math.round(g.spec.price * ev.q * ev.q * sp * T.tip * (tier('tipjar') ? 1.2 : 1) * mul);
    if (tier('pastry') && ev.stars >= 4) coins += 2;
    points = Math.round((ev.q * 100 + sp * 40 + (g.drink.art ? g.drink.art.score * 30 : 0)) * mul);
    xp = [0, -8, 1, 6, 10, 14][ev.stars] + (g.drink.art && g.drink.art.score > 0.8 ? 3 : 0);
    const R = G.res; R.served++; R.stars.push(ev.stars); R.tips += tip; R.points += points; R.xp += xp; if (g.rush) R.rush++;
    S.rep = clamp(S.rep * 0.9 + ev.stars * 0.1, 0, 5);
    S.stats.served++; if (ev.stars === 5) S.stats.five++; S.stats.drinks[g.spec.id] = (S.stats.drinks[g.spec.id] || 0) + 1;
    if (g.drink.art) S.stats.bestArt = Math.max(S.stats.bestArt, g.drink.art.score);
    questEvent('drink', g.spec.id); if (ev.stars === 5) questEvent('five');
    if (g.shotScore >= 0.9) questEvent('shot'); if (g.milkScore >= 0.9) questEvent('milk');
    if (g.drink.art && g.drink.art.score >= 0.75) questEvent('art');
    if (g.drink.milk && PLANT_MILKS.includes(g.drink.milk.type)) questEvent('plant');
    if (g.rush) questEvent('rush');
    addXp(xp);
  }
  g.bill = coins + tip; g.stars = ev.stars; g.ev = ev;
  g.state = 'drink'; g.drinkT = G.tutorial ? 3 : rnd(3.5, 5); g.pass = -1;
  g.h = ev.stars >= 4 ? 5 : ev.stars >= 3 ? 3.5 : 1.5;
  SFX.play('bell');
  addFloat(g.x, g.y - 78, '★'.repeat(ev.stars), '#f2b632', 22);
  const worst = ev.items.filter(i => i.s < 0.85).sort((a, b) => a.s - b.s)[0];
  if (worst && !G.practice) toast(`${g.name}: ${worst.label.toLowerCase()} · ${worst.note}`, ev.stars <= 2 ? 'warn' : '');
  if (G.activeId === g.id) G.activeId = (orders()[0] || {}).id || null;
  if (G.practice) setTimeout(() => showResult(g, ev), 700);
  renderRail(); updateTop(); save();
}
function collect(t) {
  const d = t.dirty; t.dirty = null;
  if (d.coins) {
    S.coins += d.coins; if (G.res) G.res.coins += d.coins;
    addFloat(t.x, t.y - 30, `+${d.coins}`, '#f2b632', 18);
    SFX.play(d.coins >= 20 ? 'register' : 'coins');
  } else SFX.play('cup');
  if (G.res) questEvent('coins', G.res.coins);
  updateTop(); save();
  if (G.tutorial) setTimeout(tutorialDone, 900);
}
function addFloat(x, y, text, color, size = 16) { G.floats.push({ x, y, text, color, size, t: 0 }); }
function showResult(g, ev) {
  const words = ['', 'Not quite', 'Could be better', 'Good drink', 'Great drink!', 'Perfect cup!'];
  openSheet(`<h2>${words[ev.stars]}</h2><p class="note">${g.spec.name} · quality ${Math.round(ev.q * 100)}%</p>${starRow(ev.stars)}${checkList(ev.items)}
    <button class="big" id="resOk">Back to recipes</button>`, true);
  $('resOk').onclick = () => { closeSheet(); endPractice(); openRecipes(); };
}

// ---------------- Taps ----------------
function onSceneTap(e) {
  const el = e.target.closest && e.target.closest('[data-hit]');
  SFX.init(); startAudio();
  if (!el || !G.running) { if (!G.running) startHint(); return; }
  const [kind, id] = el.dataset.hit.split(':');
  if (kind === 'g') tapGuest(G.guests.find(g => g.id === +id));
  if (kind === 't') { const t = G.tables[+id]; if (t.guest) tapGuest(t.guest); else tapTable(t); }
  if (kind === 's') tapStation(id);
}
function tapGuest(g) {
  if (!g) return;
  if (G.tutorial && tutBlock(g)) return;
  if (g.state === 'queue' || g.state === 'enter') { seatGuest(g); return; }
  if (g.state === 'toTable' || g.state === 'menu') { toast(`${g.name} is still looking at the menu`); return; }
  if (g.state === 'order') { if (g.pend.take) return; queueAction(takeAction(g)); return; }
  if (g.state === 'wait') {
    G.activeId = g.id; renderRail();
    if (ready(g)) { if (!g.pend.serve) queueAction(serveAction(g)); return; }
    if (!g.auto && mode() !== 'pro') { g.auto = true; toast(`Making ${g.name}'s ${g.spec.name.toLowerCase()} again`); return; }
    const next = g.steps.find(k => g.state_[k] === 'idle');
    toast(mode() === 'pro' ? `${g.name}'s ${g.spec.name.toLowerCase()}: tap the steps on the ticket` : `Still making it${next ? ': ' + STEP[next].name.toLowerCase() + ' next' : ''}`);
  }
  if (g.state === 'drink') toast(`${g.name} is enjoying the ${g.spec.name.toLowerCase()}`);
}
function tapTable(t) {
  if (t.dirty && !t.pend) { queueAction(collectAction(t)); return; }
  if (!t.dirty) { const q = G.guests.filter(g => g.state === 'queue').sort((a, b) => a.qi - b.qi)[0]; if (q) seatGuest(q); }
}
function tapStation(st) {
  const list = [active(), ...orders()].filter(Boolean);
  for (const g of list) for (const k of g.steps) if (STEP_ST[k] === st && g.state_[k] === 'idle' && !B.q.some(a => a.g === g && a.key === k)) { tapStep(g, k); return; }
  toast(`Nothing to do at the ${ST[st].name} right now`);
}
function tapStep(g, k) {
  SFX.init();
  const st = g.state_[k];
  if (st === 'done' || st === 'running') return;
  if (st === 'queued') { g.state_[k] = 'idle'; renderRail(); return; }
  if (B.q.some(a => a.g === g && a.key === k)) { B.q = B.q.filter(a => !(a.g === g && a.key === k)); renderRail(); return; }
  G.activeId = g.id;
  if (mode() !== 'easy' && needsChoice(k) && !g.choices[k]) { openChoice(g, k, () => { queueAction(stepAction(g, k, false)); renderRail(); }, () => {}); return; }
  queueAction(stepAction(g, k, false)); renderRail();
}

// ---------------- Choices (Barista and Pro) ----------------
let choiceCtx = null;
function openChoice(g, key, ok, no) { choiceCtx = { g, key, ok, no, tmp: {} }; renderChoice(); }
function closeChoice() { choiceCtx = null; $('choiceBox').hidden = true; }
function renderChoice() {
  const C = choiceCtx; if (!C) return;
  const { g, key, tmp } = C, s = g.spec, box = $('choiceBox');
  let body = '', ok = () => true;
  if (key === 'cup') body = `<div class="cups">${CUP_ORDER.map(k => `<button class="cupbtn${tmp.cup === k ? ' on' : ''}" data-c="cup:${k}">${cupSVG(k, null)}<b>${CUPS[k].name}</b><span>${CUPS[k].size}</span></button>`).join('')}</div>`, ok = () => tmp.cup;
  if (key === 'steam' || key === 'coldmilk') {
    const milks = Object.keys(MILKS).filter(k => k === 'whole' || k === 'skim' || (k === 'half' ? S.lvl >= 9 : S.lvl >= 2));
    body = `<span class="lbl">Milk · ${s.milk} ml</span><div class="chiprow">${milks.map(k => `<button class="chip${tmp.milk === k ? ' on' : ''}" data-c="milk:${k}"><span class="dot" style="background:${MILKS[k].color}"></span>${MILKS[k].name}</button>`).join('')}</div>
      ${key === 'steam' ? `<span class="lbl">Foam</span><div class="chiprow">${['thin', 'med', 'thick', 'dollop'].map(k => `<button class="chip${tmp.foam === k ? ' on' : ''}" data-c="foam:${k}">${FOAMS[k].name}</button>`).join('')}</div>` : ''}`;
    ok = () => tmp.milk && (key === 'coldmilk' || tmp.foam);
  }
  if (key === 'syrup') {
    tmp.pumps = tmp.pumps || {};
    body = `<span class="lbl">Tap once per pump</span><div class="chiprow wrap">${Object.entries(SYRUPS).filter(([k, v]) => v.lvl <= S.lvl).map(([k, v]) => `<button class="chip" data-c="pump:${k}"><span class="dot" style="background:${v.color}"></span>${v.name}${tmp.pumps[k] ? `<span class="n">${tmp.pumps[k]}</span>` : ''}</button>`).join('')}<button class="chip" data-c="clear:1">Reset</button></div>`;
    ok = () => Object.values(tmp.pumps).some(n => n > 0);
  }
  if (key === 'top') {
    tmp.tops = tmp.tops || [];
    body = `<div class="chiprow wrap">${Object.entries(TOPPINGS).filter(([k, v]) => v.lvl <= S.lvl).map(([k, v]) => `<button class="chip${tmp.tops.includes(k) ? ' on' : ''}" data-c="top:${k}"><span class="dot" style="background:${v.color}"></span>${v.name}</button>`).join('')}</div>`;
  }
  if (key === 'pour') {
    const pats = s.artOk ? Object.keys(LATTE_ART).filter(k => LATTE_ART[k].lvl <= S.lvl && k !== 'free') : [];
    tmp.art = tmp.art || (pats[0] || 'none');
    body = pats.length ? `<span class="lbl">Latte art</span><div class="chiprow">${[...pats, 'none'].map(k => `<button class="chip${tmp.art === k ? ' on' : ''}" data-c="art:${k}">${k === 'none' ? 'No art' : LATTE_ART[k].name}</button>`).join('')}</div>` : '<p class="note">Pour the steamed milk into the cup.</p>';
  }
  box.innerHTML = `<div class="choice"><b>${g.name}'s ${g.spec.name}: ${STEP[key].name.toLowerCase()}</b><small class="note">${mode() === 'pro' ? (g.spec.mods.join(' · ') || 'Classic recipe') : specLine(s)}</small>${body}
    <div class="pair"><button class="big" id="chOk">Start</button><button class="big red" id="chNo">Cancel</button></div></div>`;
  box.hidden = false;
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
    const [k, v] = b.dataset.c.split(':'); SFX.play('tap');
    if (k === 'pump') tmp.pumps[v] = (tmp.pumps[v] || 0) + 1; else if (k === 'clear') tmp.pumps = {};
    else if (k === 'top') tmp.tops = tmp.tops.includes(v) ? tmp.tops.filter(x => x !== v) : [...tmp.tops, v];
    else tmp[k] = v;
    renderChoice();
  });
  $('chNo').onclick = () => { const c = choiceCtx; closeChoice(); c.no(); };
  $('chOk').onclick = () => {
    if (!ok()) { toast('Choose first'); return; }
    g.choices[key] = key === 'cup' ? tmp.cup : key === 'syrup' ? tmp.pumps : key === 'top' ? tmp.tops : key === 'pour' ? { art: tmp.art } : { milk: tmp.milk, foam: tmp.foam };
    const c = choiceCtx; closeChoice(); c.ok();
  };
}

// ---------------- Drawing ----------------
function bgSVG() {
  const dec = tier('decor'), menu = unlockedDrinks(S.lvl).slice(-4).map(d => d.name);
  let s = `<defs>
    <pattern id="floor" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="#e9d2ad"/><rect width="20" height="20" fill="#dcc097"/><rect x="20" y="20" width="20" height="20" fill="#dcc097"/></pattern>
    <pattern id="wall" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#f3e2c4"/><path d="M12 0v24" stroke="#ead5b1" stroke-width="6"/></pattern>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fcde4"/><stop offset="1" stop-color="#ffe2b3"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5634"/><stop offset="1" stop-color="#5c3520"/></linearGradient>
    <radialGradient id="lamp" cx=".5" cy="0" r="1"><stop offset="0" stop-color="rgba(255,214,140,.55)"/><stop offset="1" stop-color="rgba(255,214,140,0)"/></radialGradient></defs>
    <rect width="${VW}" height="${VH}" fill="url(#floor)"/>
    <rect width="${VW}" height="122" fill="url(#wall)"/>
    <rect x="128" y="8" width="62" height="40" rx="4" fill="#5c3a28"/><rect x="132" y="12" width="54" height="32" fill="url(#sky)"/><path d="M159 12v32M132 28h54" stroke="#5c3a28" stroke-width="2.5"/>
    <rect x="252" y="6" width="96" height="46" rx="4" fill="#5c3a28"/><rect x="256" y="10" width="88" height="38" fill="#22302c"/>
    <text x="300" y="21" font-family="Baloo 2, sans-serif" font-size="10" fill="#f7efe2" text-anchor="middle" font-weight="800">MENU</text>
    ${menu.map((m, i) => `<text x="262" y="${30 + i * 5.2}" font-size="4.8" fill="#e8e2d0" font-family="Nunito, sans-serif">${m}</text>`).join('')}
    <g fill="#8a5a3a"><rect x="8" y="40" width="96" height="3" rx="1"/><rect x="200" y="40" width="44" height="3" rx="1"/></g>
    ${[0, 1, 2, 3, 4].map(i => `<rect x="${14 + i * 18}" y="${26 - (i % 2) * 3}" width="11" height="${14 + (i % 2) * 3}" rx="2" fill="${['#c9822f', '#7a4a24', '#e9d6a7', '#4a2717', '#a995cf'][i]}"/>`).join('')}
    ${[0, 1].map(i => `<path d="M${206 + i * 18} 28 h12 l-1.5 12 h-9z" fill="#fbf4e6"/>`).join('')}
    ${[60, 200, 330].map(x => `<path d="M${x} 0 v8" stroke="#3a2116" stroke-width="1.2"/><path d="M${x - 7} 14 q7 -10 14 0z" fill="#2aa392"/><ellipse cx="${x}" cy="40" rx="40" ry="50" fill="url(#lamp)"/>`).join('')}`;
  if (dec >= 1) s += [112, 246].map(x => `<path d="M${x - 6} 50 h12 l-2 8 h-8z" fill="#c9784a"/>${[-5, -1, 3].map((o, i) => `<path d="M${x + o} 56 q${i % 2 ? 4 : -4} 10 ${i % 2 ? 1 : -2} ${16 + i * 3}" stroke="#4f8a3c" stroke-width="2.2" fill="none"/>`).join('')}`).join('');
  if (dec >= 2) s += `<rect x="360" y="14" width="30" height="34" fill="#f2b632" stroke="#5c3a28" stroke-width="2"/><circle cx="375" cy="31" r="8" fill="#e2564a"/>`;
  if (tier('sign')) s += `<text x="159" y="64" font-family="Baloo 2, sans-serif" font-size="11" font-weight="800" fill="#ff7ab0" text-anchor="middle" style="filter:drop-shadow(0 0 3px #ff4f9a)">OPEN</text>`;
  // back bar
  s += `<rect x="0" y="118" width="${VW}" height="10" fill="#c9a27a"/><rect x="0" y="128" width="${VW}" height="40" fill="url(#wood)"/>
    <path d="M0 128h${VW}" stroke="#3a2116" stroke-width="1.5"/>`;
  s += stationArt();
  for (const [k, v] of Object.entries(ST)) s += `<text class="stlbl" data-st="${k}" x="${v.x}" y="160" text-anchor="middle">${({ cups: 'Cups', syrup: 'Syrup', grinder: 'Grind', machine: 'Espresso', wand: 'Steam', fridge: 'Milk', top: 'Toppings' })[k]}</text>`;
  // floor details: door mat, queue rope, rug
  s += `<rect x="14" y="530" width="62" height="30" rx="6" fill="#7d2e3e"/><text x="45" y="550" text-anchor="middle" class="stlbl" style="fill:#f7d9b0">WELCOME</text>
    <path d="M74 320 V520" stroke="#b58a3c" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/>
    <circle cx="74" cy="320" r="5" fill="#d9b25a"/><circle cx="74" cy="520" r="5" fill="#d9b25a"/>`;
  if (dec >= 3) s += `<rect x="146" y="250" width="232" height="294" rx="20" fill="#7d2e3e" opacity=".22"/>`;
  return s;
}
function stationArt() {
  const n = groupCount();
  let s = '';
  // cups
  s += [0, 1, 2].map(i => `<path d="M${17 + i * 2} ${116 - i * 9} h16 l-2 10 h-12z" fill="#fbf4e6" stroke="#d8cbb6"/>`).join('') + `<rect x="30" y="100" width="12" height="18" rx="2" fill="rgba(220,235,240,.6)" stroke="#fff"/>`;
  // syrups
  s += ['#c58a3c', '#a06a3f', '#f1e6c8', '#3b2014'].map((c, i) => `<rect x="${58 + i * 8}" y="${98 + (i % 2) * 2}" width="7" height="${20 - (i % 2) * 2}" rx="2" fill="${c}"/><rect x="${59.5 + i * 8}" y="${92 + (i % 2) * 2}" width="4" height="6" fill="#333"/>`).join('');
  // grinder
  s += `<g id="grinderArt"><path d="M106 62 h24 l-4 18 h-16z" fill="rgba(240,240,250,.55)" stroke="#fff"/><ellipse cx="118" cy="66" rx="10" ry="3" fill="#5a3320"/>
    <rect x="108" y="80" width="20" height="30" rx="4" fill="#2f3b52"/><rect x="112" y="108" width="12" height="10" fill="#1a1a1a"/></g>`;
  // espresso machine
  const tierCol = ['#c9ccd2', '#d8b56a', '#b84a3a', '#2f2f35'][tier('machine')];
  s += `<rect x="150" y="66" width="80" height="44" rx="6" fill="${tierCol}" stroke="#555" stroke-width="1.2"/><rect x="152" y="68" width="76" height="8" rx="3" fill="rgba(255,255,255,.35)"/>
    <rect x="152" y="112" width="76" height="6" rx="2" fill="#444"/>
    ${groupXs().map(x => `<rect x="${x - 6}" y="88" width="12" height="9" rx="2" fill="#333"/><rect x="${x - 10}" y="96" width="20" height="4" rx="2" fill="#222"/>`).join('')}
    <rect x="${ST.machine.x + 26}" y="86" width="4" height="14" fill="#666"/>
    <circle cx="160" cy="80" r="4" fill="#fff" stroke="#555"/><circle cx="220" cy="80" r="4" fill="#fff" stroke="#555"/>`;
  // steam wands + pitchers
  s += wandXs().map(x => `<path d="M${x} 80 v24 l4 6" stroke="#9aa" stroke-width="3" fill="none"/><path d="M${x - 8} 104 h12 l1 14 h-14z" fill="#d7dde2" stroke="#8a9"/>`).join('') + `<rect x="232" y="72" width="40" height="10" rx="3" fill="${tierCol}" stroke="#555"/>`;
  // milk fridge
  s += `<rect x="286" y="88" width="32" height="30" rx="3" fill="#e8eef2" stroke="#9aa"/><rect x="290" y="92" width="11" height="20" rx="2" fill="#fff" stroke="#bcd"/><rect x="304" y="92" width="10" height="20" rx="2" fill="#f2e6d0" stroke="#d8c8a8"/>`;
  // toppings
  s += `<rect x="334" y="90" width="9" height="28" rx="4" fill="#e8e8f0" stroke="#999"/><rect x="336" y="84" width="5" height="7" fill="#555"/>
    <rect x="347" y="104" width="8" height="14" rx="3" fill="#7a4a24"/><rect x="358" y="104" width="8" height="14" rx="3" fill="#c98a4b"/>`;
  return s;
}
function frontSVG() {
  return `<rect x="0" y="184" width="334" height="12" rx="3" fill="#d9b48a"/><rect x="0" y="196" width="334" height="26" fill="url(#wood)"/>
    <path d="M0 196h334" stroke="#3a2116" stroke-width="1.2"/>${tier('pastry') ? `<rect x="8" y="164" width="40" height="22" rx="4" fill="rgba(220,240,250,.35)" stroke="#fff"/><circle cx="18" cy="180" r="5" fill="#d99a4a"/><circle cx="32" cy="180" r="5" fill="#c9784a"/>` : ''}
    ${tier('tipjar') ? `<rect x="306" y="166" width="16" height="20" rx="4" fill="rgba(220,240,250,.45)" stroke="#fff"/><circle cx="314" cy="180" r="3" fill="#f2b632"/>` : ''}
    <rect x="334" y="196" width="66" height="4" fill="#b58a5c" opacity=".5"/>`;
}
function renderScene() {
  makeTables();
  $('scene').innerHTML = `<svg id="room" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="xMidYMid meet">
    <g id="bg">${bgSVG()}</g><g id="dynBack"></g><g id="front">${frontSVG()}</g><g id="dynFront"></g></svg>`;
  liveScene();
}
let lastScene = 0;
function liveScene() {
  const back = $('dynBack'), front = $('dynFront');
  if (!back) return;
  const hint = curHint;
  let b = '', f = '';
  // station effects and progress rings
  for (const j of jobs) {
    const p = clamp(j.t / j.dur, 0, 1), k = j.key;
    let x = stationX(k), y = 56;
    if (k === 'brew') { x = groupXs()[j.slot] || groupXs()[0]; b += `<path class="stream" d="M${x} 100 v14" stroke="#4a2614" stroke-width="2.4" stroke-dasharray="4 2"/>`; }
    if (k === 'water') b += `<path class="stream" d="M${ST.machine.x + 28} 100 v14" stroke="#9cc6d8" stroke-width="2" stroke-dasharray="4 2"/>`;
    if (k === 'steam') { const wx = wandXs()[j.slot] || wandXs()[0]; x = wx; for (let i = 0; i < 3; i++) b += `<circle class="steamPuff" style="animation-delay:-${i * 0.4}s" cx="${wx - 2 + i * 3}" cy="98" r="5" fill="rgba(255,255,255,.75)"/>`; }
    if (k === 'grind') b += `<path class="stream" d="M118 110 v8" stroke="#5a3320" stroke-width="3" stroke-dasharray="2 2"/>`;
    if (!MANUAL.has(k)) b += ring(x, y, p, '#2aa392');
  }
  // glow under the hinted station
  if (hint && hint.st) b += `<rect class="glowbox" x="${stationX(hint.k || 'cup') - 22}" y="58" width="44" height="66" rx="8"/>`;
  if (hint && hint.stName) b += `<rect class="glowbox" x="${ST[hint.stName].x - 22}" y="58" width="44" height="66" rx="8"/>`;
  // station hit areas
  for (const [k, v] of Object.entries(ST)) b += `<rect data-hit="s:${k}" x="${v.x - 22}" y="56" width="44" height="112" fill="transparent"/>`;
  const items = [];
  // barista
  const bw = B.path.length ? B.walkT : null;
  const bsvg = `<g transform="translate(${B.x.toFixed(1)},${B.y.toFixed(1)})">${person(BARISTA_LOOK, { walk: bw, barista: true, flip: B.flip, carry: B.carry, work: B.busy > 0 && !!B.working })}
    ${B.busy > 0 && B.busyMax > 0.3 ? `<rect x="-14" y="-66" width="28" height="5" rx="2.5" fill="rgba(0,0,0,.4)"/><rect x="-14" y="-66" width="${28 * clamp(1 - B.busy / B.busyMax, 0, 1)}" height="5" rx="2.5" fill="#f2b632"/>` : ''}
    ${B.deciding ? `<g transform="translate(0,-74)"><circle r="9" fill="#fff"/><text y="4" text-anchor="middle" font-size="12" font-weight="800" fill="#3a2116">?</text></g>` : ''}</g>`;
  if (behind([B.x, B.y])) b += bsvg; else items.push([B.y, bsvg]);
  // cups waiting on the pass
  for (const g of G.guests) if (g.state === 'wait' && g.pass >= 0 && g.drink.cup && !g.onTray) {
    const x = passX(g.pass), rd = ready(g);
    f += `<g data-hit="g:${g.id}">${rd ? `<ellipse class="readyGlow" cx="${x}" cy="186" rx="18" ry="6"/>` : ''}${miniCup(g.drink, x, 159, 26)}
      <circle cx="${x + 13}" cy="164" r="4.5" fill="${g.look.shirt}" stroke="#fff" stroke-width="1.5"/>${rd ? `<path class="spark" d="M${x - 14} 160 l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2z" fill="#fff"/>` : ''}</g>`;
  }
  // tables
  for (const t of G.tables) {
    let tt = `<g data-hit="t:${t.i}"><rect x="${t.x - 60}" y="${t.y - 50}" width="104" height="70" fill="transparent"/>
      <ellipse cx="${t.x}" cy="${t.y + 12}" rx="20" ry="5" fill="rgba(0,0,0,.18)"/><rect x="${t.x - 3}" y="${t.y - 6}" width="6" height="18" fill="#6b3f26"/>
      <ellipse cx="${t.x}" cy="${t.y - 8}" rx="26" ry="12" fill="#fbf4e6" stroke="#d8cbb6" stroke-width="1.5"/>`;
    if (t.dirty) tt += `${miniCup(t.dirty.drink.cup ? Object.assign({}, t.dirty.drink, { layers: [] }) : null, t.x - 8, t.y - 28, 16)}${t.dirty.coins ? `<g class="coinbob"><circle cx="${t.x + 8}" cy="${t.y - 12}" r="6" fill="#f2b632" stroke="#a7781a"/><circle cx="${t.x + 13}" cy="${t.y - 9}" r="6" fill="#f2b632" stroke="#a7781a"/></g>` : ''}`;
    tt += '</g>';
    items.push([t.y + 4, tt]);
    items.push([t.y - 30, `<rect x="${t.x - 58}" y="${t.y - 34}" width="8" height="38" rx="3" fill="#8a4f2e"/><rect x="${t.x - 56}" y="${t.y - 6}" width="30" height="8" rx="3" fill="#a0603a"/><rect x="${t.x - 52}" y="${t.y + 2}" width="4" height="10" fill="#6b3f26"/><rect x="${t.x - 32}" y="${t.y + 2}" width="4" height="10" fill="#6b3f26"/>`]);
  }
  // guests
  for (const g of G.guests) {
    const seated = ['menu', 'order', 'wait', 'drink'].includes(g.state);
    const walking = g.path.length > 0;
    const mood = g.angry ? 0 : g.state === 'drink' ? (g.stars >= 4 ? 2 : g.stars >= 3 ? 1 : 0) : moodOf(g);
    let gs = `<g data-hit="g:${g.id}" transform="translate(${g.x.toFixed(1)},${g.y.toFixed(1)})"><rect x="-18" y="-58" width="36" height="62" fill="transparent"/>
      ${person(g.look, { walk: walking ? g.walkT : null, sit: seated && !walking, mood, flip: seated ? false : g.flip, carry: g.state === 'drink' ? g.drink : null })}`;
    if (!g.angry && ['queue', 'order', 'wait', 'enter'].includes(g.state) && !G.tutorial && !G.practice) gs += hearts(0, -56, g.h);
    gs += bubble(g);
    gs += '</g>';
    items.push([g.y, gs]);
  }
  items.sort((a, b) => a[0] - b[0]);
  f += items.map(i => i[1]).join('');
  // queued actions: numbered markers
  B.q.forEach((a, i) => { const p = markerPos(a); if (p) f += `<g transform="translate(${p[0]},${p[1]})"><circle r="8" fill="#b9a6ff" stroke="#fff" stroke-width="1.5"/><text y="3.6" text-anchor="middle" font-size="10" font-weight="800" fill="#2a2350">${i + 1}</text></g>`; });
  // floating text
  G.floats = G.floats.filter(o => o.t < 1.4);
  for (const o of G.floats) f += `<text x="${o.x}" y="${o.y - o.t * 30}" text-anchor="middle" font-family="Baloo 2, sans-serif" font-weight="800" font-size="${o.size}" fill="${o.color}" stroke="#3a2116" stroke-width="3" paint-order="stroke" opacity="${clamp(1.4 - o.t, 0, 1)}">${o.text}</text>`;
  // hint arrow
  const ap = hint && hintPos(hint);
  const arrowD = 'M-9 -16 h18 v-8 h-18z M-15 -16 L0 0 L15 -16z';
  if (ap && hint.side) f += `<g transform="translate(${ap[0] + Math.sin(G.t * 7) * 4},${ap[1]}) rotate(90)"><path d="${arrowD}" fill="#f2b632" stroke="#3a2116" stroke-width="2" stroke-linejoin="round"/></g>`;
  else if (ap) f += `<g transform="translate(${ap[0]},${ap[1] + Math.sin(G.t * 7) * 4})"><path d="${arrowD}" fill="#f2b632" stroke="#3a2116" stroke-width="2" stroke-linejoin="round"/></g>`;
  if (hint && (hint.g || hint.t)) { const o = hint.g || hint.t; b += ''; f = `<ellipse class="glowbox" cx="${o.x + (hint.t ? 0 : 0)}" cy="${o.y + (hint.t ? 8 : 0)}" rx="${hint.t ? 34 : 20}" ry="${hint.t ? 12 : 7}"/>` + f; }
  back.innerHTML = b; front.innerHTML = f;
}
function ring(x, y, p, col) { const c = 2 * Math.PI * 7; return `<g transform="translate(${x},${y})"><circle r="9" fill="#fbf4e6"/><circle r="7" fill="none" stroke="rgba(0,0,0,.15)" stroke-width="3"/><circle r="7" fill="none" stroke="${col}" stroke-width="3" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90)"/></g>`; }
function bubble(g) {
  const box = (inner, w = 28, cls = '') => `<g transform="translate(0,-74)"><g class="bub ${cls}"><rect x="${-w / 2}" y="-19" width="${w}" height="28" rx="9" fill="#fff" stroke="#3a2116" stroke-width="1.5"/><path d="M-4 9 l4 6 l4 -6z" fill="#fff" stroke="#3a2116" stroke-width="1.5"/><rect x="-5" y="7" width="10" height="3" fill="#fff"/>${inner}</g></g>`;
  if (g.state === 'menu') return box(`<rect x="-8" y="-10" width="16" height="13" rx="2" fill="#2aa392"/><path d="M0 -10 v13" stroke="#fff"/>`);
  if (g.state === 'order') return box(`<text y="2" text-anchor="middle" font-size="16" font-weight="800" fill="#e2564a">!</text>`, 24, g.h < 1.6 ? 'angry' : 'pop');
  if (g.state === 'wait') {
    if (ready(g)) return box(`${miniCup(idealDrink(g.spec), -10, -17, 24)}<path d="M7 -7 l3 3 l7 -8" stroke="#2aa392" stroke-width="3.2" fill="none"/>`, 42, 'pop');
    const done = g.steps.filter(k => isDone(g, k)).length / g.steps.length;
    return box(`${miniCup(idealDrink(g.spec), -10, -17, 24)}${ring(11, -3, done, '#f2b632').replace('r="9"', 'r="0"')}`, 42, g.h < 1.6 ? 'angry' : '');
  }
  if (g.state === 'drink') return `<g transform="translate(10,-62)" opacity=".9"><path d="${HEART}" transform="translate(0,${-((G.t * 14) % 14)}) scale(2)" fill="#ff5a6e"/></g>`;
  if (g.angry) return `<g transform="translate(0,-70)"><ellipse rx="12" ry="7" fill="#556"/><path d="M-3 4 l2 6 l3 -4" stroke="#f2b632" stroke-width="2" fill="none"/></g>`;
  return '';
}
function markerPos(a) {
  if (a.type === 'step') return [stationX(a.key) + 14, 66];
  if (a.type === 'serve' || a.type === 'take') return a.g.table ? [a.g.table.x + 24, a.g.table.y - 48] : null;
  if (a.type === 'collect') return [a.t.x + 24, a.t.y - 32];
  return null;
}
function hintPos(h) {
  if (h.g) { const g = h.g; if (g.state === 'queue' || g.state === 'enter') { h.side = true; return [g.x + 26, g.y - 26]; } h.side = false; return [g.x, g.y - 96]; }
  if (h.t) return [h.t.x + 6, h.t.y - 38];
  if (h.stName) return [ST[h.stName].x, 50];
  return null;
}

// ---------------- Order tickets ----------------
const SICON = {
  cup: '<path d="M5 8h12l-1.5 11h-9z"/><path d="M17 10h1.5a2.5 2.5 0 010 5H16"/>',
  ice: '<rect x="5" y="5" width="7" height="7" rx="1.5"/><rect x="12" y="11" width="7" height="7" rx="1.5"/>',
  syrup: '<path d="M9 3h6v4l2 2v12H7V9l2-2z"/><path d="M7 13h10"/>',
  water: '<path d="M12 3c3 5 6 8 6 11a6 6 0 01-12 0c0-3 3-6 6-11z"/>',
  grind: '<path d="M7 3h10l-2 6H9z"/><rect x="6" y="9" width="12" height="8" rx="2"/><path d="M9 17v3h6v-3"/>',
  brew: '<rect x="4" y="3" width="16" height="7" rx="2"/><path d="M9 10v3h6v-3M12 13v3"/><path d="M8 17h8l-1 4H9z"/>',
  milk: '<path d="M7 6h9l1 3-1 11H8L7 9z"/><path d="M16 6l3-2M8 13h8"/>',
  pour: '<path d="M4 9h9l1 2-1 7H5z"/><path d="M13 10l5-3"/><path d="M18 12v6"/>',
  top: '<path d="M8 4h8v5l-2 2v9h-4v-9l-2-2z"/><path d="M10 7h4"/>'
};
function renderRail() {
  const R = $('rail'); if (!R) return;
  if (!G.running) {
    R.innerHTML = `<div class="closed"><button class="big" id="openInline">${S.tutDone ? 'Open the café' : 'Start the tutorial'}</button></div>`;
    $('openInline').onclick = startShift; $('recipe').textContent = S.tutDone ? 'Guests will walk in and line up by the door.' : 'A short guided latte, then your first shift.';
    return;
  }
  const list = orders();
  if (!list.length) { R.innerHTML = `<p class="empty">${G.guests.some(g => g.state === 'order') ? 'Tap a guest with a red ! to take their order.' : 'Orders you take show up here.'}</p>`; $('recipe').textContent = ''; return; }
  if (!active() || active().state !== 'wait') G.activeId = list[0].id;
  const pro = mode() === 'pro' && !G.tutorial;
  R.innerHTML = list.map(g => { const rd = ready(g);
    return `<div class="tk${g.id === G.activeId ? ' sel' : ''}${rd ? ' ready' : ''}" data-gid="${g.id}">
      <div class="tkh"><span class="tag" style="background:${g.look.shirt}"></span><b>${g.name}</b>${rd ? '<em>Ready</em>' : g.auto && !pro ? '' : '<em class="man">Paused</em>'}</div>
      <small>${g.spec.name}${g.spec.mods.length ? ' · ' + g.spec.mods.join(', ') : ''}</small>
      <div class="chips">${g.steps.map(k => { const st = g.state_[k], q = B.q.findIndex(a => a.g === g && a.key === k);
        return `<button class="c ${st}${q >= 0 ? ' planned' : ''}" data-step="${k}" aria-label="${STEP[k].name}"><svg viewBox="0 0 24 24">${SICON[STEP[k].icon]}</svg>${q >= 0 ? `<i>${B.q.indexOf(B.q[q]) + 1}</i>` : ''}</button>`; }).join('')}</div>
      <span class="pbar"><i style="width:${(g.steps.filter(k => isDone(g, k)).length / g.steps.length * 100).toFixed(0)}%"></i></span></div>`; }).join('');
  R.querySelectorAll('.tk').forEach(el => el.onclick = e => {
    const g = G.guests.find(x => x.id === +el.dataset.gid); if (!g) return;
    const c = e.target.closest('[data-step]');
    if (c && (pro || mode() !== 'easy' || !g.auto)) { tapStep(g, c.dataset.step); return; }
    G.activeId = g.id; SFX.play('tap');
    if (ready(g)) { if (!g.pend.serve) queueAction(serveAction(g)); }
    else if (!g.auto && !pro) { g.auto = true; toast(`Making ${g.name}'s ${g.spec.name.toLowerCase()} again`); }
    renderRail();
  });
  const g = active();
  $('recipe').innerHTML = g ? `<b>${g.spec.name}:</b> ${pro ? (g.spec.mods.join(' · ') || 'Classic recipe') : specLine(g.spec)}` : '';
}
function liveRail() {
  for (const g of orders()) { const el = document.querySelector(`.tk[data-gid="${g.id}"] .pbar i`); if (!el) continue;
    let p = g.steps.filter(k => isDone(g, k)).length; for (const j of jobs) if (j.g === g) p += clamp(j.t / j.dur, 0, 1);
    el.style.width = (p / g.steps.length * 100).toFixed(1) + '%'; }
}

// ---------------- Hints ----------------
let curHint = null, hintKey = '';
const DOING = {
  cup: s => `Placing a ${CUPS[s.cup].name.toLowerCase()} (${CUPS[s.cup].size}). Every drink starts with the right cup.`,
  ice: () => 'Ice goes in first so the drink stays cold.',
  icecream: () => 'One scoop of vanilla ice cream for the affogato.',
  syrup: s => `Syrup goes in before the shot: ${Object.entries(s.pumps).map(([k, n]) => `${SYRUPS[k].name.toLowerCase()} ×${n}`).join(', ')}.`,
  grind: () => 'Grinding 18 g of coffee, leveling the bed and tamping at about 15 kg.',
  brew: s => `Pulling a ${SHOTS[s.shot || 'double'].name.toLowerCase()}: ${SHOTS[s.shot || 'double'].yield.join('–')} g in ${SHOTS[s.shot || 'double'].time.join('–')} seconds.`,
  steam: s => `Steaming ${s.milk} ml of milk to ${s.temp.join('–')} °C while the shot pulls. Good baristas never stand and wait.`,
  coldmilk: s => `Pouring ${s.milk} ml of cold milk. Iced drinks skip the steam wand.`,
  water: s => s.waterFirst ? `Hot water first (${s.water} ml), then the shot on top keeps the crema.` : `Topping up with ${s.water} ml of hot water.`,
  pour: s => s.art ? `Pouring the milk and drawing a ${LATTE_ART[s.art].name.toLowerCase()}.` : s.artOk ? 'Pouring the silky milk with a little latte art.' : 'Pouring the milk into the cup.',
  whip: () => 'A swirl of whipped cream on top.',
  top: s => `Finishing with ${s.toppings.map(k => TOPPINGS[k].name.toLowerCase()).join(' and ')}.`
};
function nextHint() {
  if (!G.running) return { text: S.tutDone ? 'The café is closed. Tap Open the café to start a shift.' : 'Tap Start the tutorial to learn the café.' };
  if (G.tutorial) return tutHint();
  const m = mode();
  if (m === 'pro') return null;
  const low = (a, b) => a.h - b.h;
  const rd = orders().filter(g => ready(g) && !g.pend.serve).sort(low)[0];
  if (rd) return { text: `${rd.name}'s ${rd.spec.name.toLowerCase()} is ready. Tap ${rd.name} to serve it.`, g: rd, urgent: true };
  const od = G.guests.filter(g => g.state === 'order' && !g.pend.take).sort(low)[0];
  if (od) return { text: `${od.name} is ready to order. Tap ${od.name}.`, g: od };
  const dt = G.tables.find(t => t.dirty && !t.pend);
  const qg = G.guests.filter(g => g.state === 'queue').sort((a, b) => a.qi - b.qi)[0];
  if (qg && G.tables.some(t => !t.guest && !t.dirty)) return { text: `Tap ${qg.name} to give them a table.`, g: qg };
  if (dt) return { text: `Tap the table to collect the tip${qg ? ' and free it up' : ''}.`, t: dt };
  if (B.cur && B.cur.type === 'step') return { text: DOING[B.working || B.cur.key](B.cur.g.spec), work: true };
  const anyPaused = orders().find(g => !g.auto && !ready(g));
  if (anyPaused) return { text: `${anyPaused.name}'s order is paused. Tap the ticket to keep making it.` };
  if (orders().length) return { text: 'The machines are working. Seat and serve guests in the meantime.' };
  return { text: G.t >= G.dur ? 'Last guests. The café closes after them.' : 'Waiting for guests to walk in…' };
}
function applyHint() {
  const h = nextHint(); curHint = m_hintTarget(h);
  const key = h ? h.text : '';
  if (key !== hintKey) { hintKey = key; $('hintText').textContent = key; $('hint').classList.toggle('urgent', !!(h && h.urgent)); $('hint').classList.toggle('tut', !!(h && h.tut)); $('hint').classList.toggle('work', !!(h && h.work)); }
  const open = $('openInline'); if (open) open.classList.toggle('glow', !G.running);
}
function m_hintTarget(h) { if (!h) return null; if (mode() !== 'easy' && !G.tutorial && !h.urgent) return { text: h.text }; return h; }
function startHint() { if (!G.running && $('openInline')) $('openInline').classList.add('glow'); }

// ---------------- Tutorial ----------------
const TUT = {
  walkin: 'Your first guest is walking in…',
  seat: 'This is Mia. Tap her to give her a table.',
  menu: 'Mia is reading the menu…',
  order: 'Mia raised her hand: she is ready. Tap her to take the order.',
  walkorder: 'Your barista walks over and takes the order. It shows up on a ticket below.',
  waiting: 'Both machines are running. In a real shift, this is when you seat and serve other guests.',
  serve: 'The latte is ready on the counter. Tap Mia to serve it.',
  drink: 'Mia is enjoying her latte…',
  collect: 'Mia left a tip on the table. Tap the table to collect it.'
};
function tutHint() {
  const g = G.guests[0], t = { tut: true };
  const tb = G.tables.find(x => x.dirty);
  if (tb) return tb.pend ? { ...t, text: 'Your barista collects the tip and clears the table.' } : { ...t, text: TUT.collect, t: tb };
  if (!g) return { text: TUT.walkin, tut: true };
  if (g.state === 'enter') return { ...t, text: TUT.walkin };
  if (g.state === 'queue') return { ...t, text: TUT.seat, g };
  if (g.state === 'toTable' || g.state === 'menu') return { ...t, text: TUT.menu };
  if (g.state === 'order') return g.pend.take ? { ...t, text: TUT.walkorder } : { ...t, text: TUT.order, g };
  if (g.state === 'wait') {
    if (ready(g)) return g.pend.serve ? { ...t, text: 'Your barista picks up the cup and carries it over.' } : { ...t, text: TUT.serve, g, urgent: true };
    const k = B.working || (B.cur && B.cur.type === 'step' ? B.cur.key : null);
    if (k) return { ...t, text: DOING[k](g.spec), work: true };
    return { ...t, text: jobs.length ? TUT.waiting : 'Your barista starts on the latte.' };
  }
  if (g.state === 'drink') return { ...t, text: TUT.drink };
  return { ...t, text: 'Nice work!' };
}
function tutBlock(g) { return false; }
function startTutorial() {
  closeChoice(); stopAllJobs(); resetBarista();
  Object.assign(G, { running: true, practice: false, tutorial: true, t: 0, dur: 1e9, spawnIn: 1e9, guests: [], tables: [], activeId: null, ended: false, res: null, floats: [] });
  renderAll();
  const s = specFor(DRINK.latte, 20, false); s.art = 'heart';
  setTimeout(() => { if (G.tutorial && !G.guests.length) spawnGuest(s, { name: 'Mia' }); }, 500);
}
function tutorialDone() {
  if (!G.tutorial) return;
  G.tutorial = false; G.running = false; S.tutDone = true; save(); renderAll();
  openSheet(`<h2>You ran your first table!</h2>
    <p>That's the café loop. Your barista built the latte the real way: cup, grind and tamp, pull the shot, steam the milk while it pulls, pour.</p>
    <ul class="checks"><li class="g"><i>1</i><span>Seat, order, serve, collect<small>Tap a guest in line to seat them, tap a raised hand to take the order, tap them again when the drink is ready, and tap the table to collect.</small></span></li>
    <li class="g"><i>2</i><span>Watch the hearts<small>Hearts drop while guests wait. At zero they walk out.</small></span></li>
    <li class="g"><i>3</i><span>Chain for combos<small>Do the same kind of action back to back (seat, seat or serve, serve) for bonus coins. Taps line up as numbered markers.</small></span></li></ul>
    <button class="big" id="tutGo">Open the café</button>`, true);
  $('tutGo').onclick = startShift;
}

// ---------------- Shift flow ----------------
function resetBar() { stopAllJobs(); closeChoice(); resetBarista(); }
function startShift() {
  SFX.init(); startAudio(); closeSheet();
  if (!S.tutDone) { startTutorial(); return; }
  resetBar();
  Object.assign(G, { running: true, practice: false, tutorial: false, t: 0, dur: 180 + Math.min(S.lvl, 20) * 6, spawnIn: 1, guests: [], tables: [], activeId: null, ended: false, floats: [],
    res: { served: 0, walkouts: 0, stars: [], coins: 0, tips: 0, points: 0, xp: 0, rush: 0, quests: 0, combos: 0, lvl0: S.lvl } });
  renderAll(); toast('Café is open!', 'good');
}
function startPractice(id) {
  SFX.init(); startAudio(); closeSheet(); resetBar();
  Object.assign(G, { running: true, practice: true, tutorial: false, t: 0, dur: 1e9, spawnIn: 1e9, guests: [], tables: [], activeId: null, ended: false, res: null, floats: [] });
  renderAll();
  spawnGuest(specFor(DRINK[id], S.lvl, false), { name: 'Practice', seat: 0 });
}
function endPractice() { G.practice = false; G.running = false; G.guests = []; G.activeId = null; resetBar(); G.tables = []; renderAll(); }
function endShift() {
  G.running = false; G.ended = true;
  for (const t of G.tables) if (t.dirty) { S.coins += t.dirty.coins; G.res.coins += t.dirty.coins; t.dirty = null; }
  resetBar();
  const R = G.res, avg = R.stars.length ? R.stars.reduce((a, b) => a + b, 0) / R.stars.length : 0;
  if (R.walkouts === 0 && R.served > 0) questEvent('clean');
  questEvent('coins', R.coins);
  S.stats.shifts++; S.stats.bestShift = Math.max(S.stats.bestShift, R.points);
  const grade = R.served === 0 ? 'D' : avg >= 4.6 && R.walkouts === 0 ? 'S' : avg >= 4 && R.walkouts <= 1 ? 'A' : avg >= 3.2 ? 'B' : avg >= 2.4 ? 'C' : 'D';
  if (grade === 'S') S.coins += 40;
  save(); updateTop(); renderAll();
  openSheet(`<h2>Shift complete</h2><div class="grade">${grade}</div>
    <p class="note" style="text-align:center">${grade === 'S' ? 'Flawless service. +40 coin bonus.' : grade === 'A' ? 'A great shift.' : grade === 'B' ? 'Solid work. Watch the details.' : 'Tough shift. Seat fewer guests at once and keep their hearts up.'}</p>
    <div class="res"><div><b>${R.served}</b><span>guests served</span></div><div><b>${R.walkouts}</b><span>walked out</span></div><div><b>${avg ? avg.toFixed(1) : '–'}</b><span>average stars</span></div>
    <div><b>${R.coins}</b><span>coins (${R.tips} tips)</span></div><div><b>×${R.combos || 1}</b><span>best combo</span></div><div><b>${R.xp >= 0 ? '+' : ''}${R.xp}</b><span>XP</span></div></div>
    <p>${R.lvlUp ? `You reached <b>level ${S.lvl}</b>, ${rankName(S.lvl)}.` : R.lvlDown ? `You dropped to level ${S.lvl}.` : `Level ${S.lvl}: ${S.xp} / ${xpNeed(S.lvl)} XP.`} Café rating ${S.rep.toFixed(1)} stars.</p>
    <div class="pair"><button class="big" id="againBtn">Next shift</button><button class="big warm" id="shopBtn2">Upgrades</button></div>`, true);
  $('againBtn').onclick = startShift; $('shopBtn2').onclick = openShop;
}

// ---------------- Main loop ----------------
let last = performance.now(), frameN = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  try { tick(dt); } catch (e) { console.error(e); }
  requestAnimationFrame(frame);
}
function tick(dt) {
  if (G.running) {
    G.t += dt;
    if (!G.practice && !G.tutorial) {
      G.spawnIn -= dt;
      if (G.spawnIn <= 0 && G.t < G.dur) {
        if (queueCount() < QUEUE_XY.length && G.guests.filter(g => g.state !== 'leave').length < capacity() + 2) spawnGuest();
        const base = clamp(16 - S.lvl * 0.5 - (S.rep - 3) * 1.5, 6, 18);
        G.spawnIn = base * (mode() === 'easy' ? 1.35 : 1) * (isRush() ? 0.6 : 1) / (tier('sign') ? 1.2 : 1) * rnd(0.8, 1.2);
      }
      if (G.t >= G.dur && !G.guests.length && !G.ended) endShift();
    }
    tickGuests(dt);
    tickBarista(dt);
    for (const o of G.floats) o.t += dt;
  }
  tickJobs(dt);
  if (++frameN % 2 === 0) liveScene();
  if (frameN % 6 === 0) { applyHint(); liveClock(); liveRail(); }
}
function liveClock() {
  if (G.running && !G.practice && !G.tutorial) {
    const mins = Math.min(1, G.t / G.dur) * 240, h = 7 + Math.floor(mins / 60), m = Math.floor(mins % 60);
    $('clock').textContent = G.t >= G.dur ? 'Closing' : `${h}:${String(m).padStart(2, '0')}`; $('rushTag').hidden = !isRush();
  } else { $('clock').textContent = G.tutorial ? 'Tutorial' : G.practice ? 'Practice' : 'Closed'; $('rushTag').hidden = true; }
}

// ---------------- Sheets ----------------
function openSheet(html, modal) {
  $('sheetBody').innerHTML = html; $('sheet').hidden = false; $('sheet').style.display = 'flex'; $('sheet').dataset.modal = modal ? '1' : '';
  $('sheetBox').scrollTop = 0;
}
function closeSheet() {
  $('sheet').hidden = true; $('sheet').style.display = 'none'; clearTimeout(resultTimer);
  if (G.practice && !G.guests.some(g => g.state !== 'leave' && g.state !== 'drink')) endPractice();
}
function heroCup() { const s = specFor(DRINK.cappuccino, 20, false), d = idealDrink(s); return cupSVG('cap', d); }
function modePicker() {
  return `<div class="list">${Object.entries(MODES).map(([k, m]) => `<button class="toggle${(S.settings.mode || 'easy') === k ? ' on' : ''}" data-mode="${k}"><span><b>${m.name}</b><br><small class="note">${m.text}</small></span><span class="sw"></span></button>`).join('')}</div>`;
}
function bindModePicker(reopen) { document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.settings.mode = b.dataset.mode; save(); reopen(); renderRail(); }); }
function openHome() {
  fillQuests();
  const pct = Math.min(100, ((S.lvl - 1) + S.xp / xpNeed(S.lvl)) / (GOAL_LEVEL - 1) * 100);
  const goalDone = S.lvl >= GOAL_LEVEL && S.rep >= 4.5;
  const running = G.running && !G.practice && !G.tutorial;
  openSheet(`<div class="hero"><div><h2>Barista City</h2><p>Level ${S.lvl} · <b>${rankName(S.lvl)}</b></p>
      <p class="note">${goalDone ? 'You did it: Master barista with a 5-star café. Keep going for Coffee legend.' : `Goal: reach Master barista (level ${GOAL_LEVEL}) with a café rating of 4.5+ stars.`}</p>
      <div class="goalbar"><i style="width:${pct}%"></i></div></div>${heroCup()}</div>
    <div class="res"><div><b>${S.coins}</b><span>coins</span></div><div><b>${S.rep.toFixed(1)}</b><span>café rating</span></div><div><b>${S.stats.served}</b><span>drinks served</span></div></div>
    ${running ? '<button class="big" id="resumeBtn">Back to the bar</button>' : `<button class="big" id="openBtn">${S.tutDone ? 'Open the café' : 'Start the tutorial'}</button>`}
    <h3>Difficulty</h3>${modePicker()}
    <h3>Quests</h3><div class="list">${S.quests.map(questCard).join('')}</div>
    <div class="pair" style="margin-top:14px"><button class="big warm" id="recBtn">Recipe book</button><button class="big warm" id="shopBtn">Upgrades</button></div>`, false);
  if ($('openBtn')) $('openBtn').onclick = startShift;
  if ($('resumeBtn')) $('resumeBtn').onclick = closeSheet;
  $('recBtn').onclick = openRecipes; $('shopBtn').onclick = openShop; bindModePicker(openHome);
  if (!S.welcomed) welcome();
}
function welcome() {
  S.welcomed = true; save();
  openSheet(`<h2>Welcome to your café</h2>
    <p>Guests walk in, line up by the door and wait for a table. Your barista does the walking. You tell her what to do next.</p>
    <ul class="checks">
      <li class="g"><i>1</i><span>Seat and take orders<small>Tap a guest in line to seat them. Tap a red ! to take their order.</small></span></li>
      <li class="g"><i>2</i><span>Real barista workflow<small>She builds every drink the real way: cup, grind and tamp, pull the shot, steam milk while it pulls, pour.</small></span></li>
      <li class="g"><i>3</i><span>Serve, collect, combo<small>Tap the guest when the drink is ready, then the table for the tip. Same action twice in a row is a combo.</small></span></li>
    </ul>
    <button class="big" id="wOk">Start the tutorial</button>`, false);
  $('wOk').onclick = startShift;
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
  const body = recTab === 'drinks' ? `<div class="list">${DRINKS.map(d => { const s = specFor(d, S.lvl, false), lock = d.lvl > S.lvl, steps = buildSteps(s);
      return `<div class="recipe" style="${lock ? 'opacity:.55' : ''}">${cupSVG(d.cup, idealDrink(s))}<div><b>${d.name}</b><p>${d.info}</p>
      <div class="spec">${steps.map((k, i) => `${i + 1}. ${STEP[k].name}: ${stepDetail({ spec: s, steps, drink: newDrink() }, k)}`).join('<br>')}</div>
      ${lock ? `<span class="pill">Unlocks at level ${d.lvl}</span>` : `<button class="chip" data-prac="${d.id}">Practice this drink</button>`}</div></div>`; }).join('')}</div>`
    : recTab === 'tech' ? technique() : gearGuide();
  openSheet(`<h2>Recipe book</h2><div class="tabs"><button data-rt="drinks" class="${recTab === 'drinks' ? 'on' : ''}">Drinks</button><button data-rt="tech" class="${recTab === 'tech' ? 'on' : ''}">Technique</button><button data-rt="gear" class="${recTab === 'gear' ? 'on' : ''}">Equipment</button></div>${body}`, false);
  document.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { recTab = b.dataset.rt; openRecipes(); });
  document.querySelectorAll('[data-prac]').forEach(b => b.onclick = () => { if (G.running && !G.practice) { toast('Finish the shift first'); return; } startPractice(b.dataset.prac); });
}
function technique() {
  const T = [['Dose', 'Weigh 18 g of fresh ground coffee into a double basket. Consistent dose, consistent shot.'],
    ['Ratio', 'Espresso is about 1:2: 18 g in, 36 g out. Ristretto is 1:1, lungo about 1:3.'],
    ['Time', 'A double takes 25–30 seconds. Too fast tastes sour (grind finer). Too slow tastes bitter (grind coarser).'],
    ['Distribution and tamp', 'Level the coffee bed so water flows evenly, then tamp straight down at about 15 kg. Uneven beds cause channeling.'],
    ['Work in parallel', 'Start steaming the milk while the shot pulls. Both finish together and the drink is fresh.'],
    ['Freshness', 'A shot loses its crema within about half a minute, and steamed milk separates if it waits. Pour soon.'],
    ['Stretching and texturing', 'The wand tip at the surface pulls in air (stretching, the "tss" sound). Deeper, it spins the milk into glossy microfoam.'],
    ['Temperature', 'Stop at 55–65 °C. Past 70 °C milk scalds and loses its sweetness.'],
    ['Foam by drink', 'Flat white and cortado: thin. Latte: silky. Cappuccino: thick. Macchiato: a dollop.'],
    ['Order of building', 'Syrup before the shot. Long black: water first. Iced: ice, cold milk, then the shot. Caramel macchiato: milk first, shots on top.']];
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
    updateTop(); renderScene(); renderRail(); openShop();
  });
}
let resetArmed = false;
function openSettings() {
  const st = S.settings;
  openSheet(`<h2>Settings</h2><h3>Difficulty</h3>${modePicker()}
    <h3>Sound</h3>
    <div class="setrow"><span>Music</span><input type="range" id="vMusic" min="0" max="1" step="0.05" value="${st.music}"></div>
    <div class="setrow"><span>Café sounds</span><input type="range" id="vAmb" min="0" max="1" step="0.05" value="${st.amb}"></div>
    <div class="setrow"><span>Machines</span><input type="range" id="vSfx" min="0" max="1" step="0.05" value="${st.sfx}"></div>
    <h3>Learn</h3><button class="big warm" id="tutBtn">Replay the tutorial</button>
    <h3>Progress</h3><button class="big red" id="resetBtn">Reset all progress</button>`, false);
  bindModePicker(openSettings);
  const vol = (id, k) => $(id).oninput = e => { st[k] = +e.target.value; SFX.setVol(k, st[k]); save(); };
  vol('vMusic', 'music'); vol('vAmb', 'amb'); vol('vSfx', 'sfx');
  $('tutBtn').onclick = () => { if (G.running && !G.practice && !G.tutorial) { toast('Finish the shift first'); return; } closeSheet(); SFX.init(); startAudio(); startTutorial(); };
  $('resetBtn').onclick = () => {
    if (!resetArmed) { resetArmed = true; $('resetBtn').textContent = 'Tap again to erase everything'; setTimeout(() => resetArmed = false, 3000); return; }
    S = fresh(); save(); resetArmed = false; G.running = false; G.tutorial = false; G.guests = []; G.tables = []; resetBar(); renderAll(); openHome();
  };
}

// ---------------- Top bar & boot ----------------
function updateTop() {
  $('lvlNum').textContent = S.lvl; $('lvlFill').style.width = (S.xp / xpNeed(S.lvl) * 100) + '%';
  $('coins').textContent = S.coins; $('rep').textContent = S.rep.toFixed(1);
  $('soundBtn').classList.toggle('off', S.settings.muted);
}
function renderAll() { updateTop(); renderScene(); renderRail(); applyHint(); liveClock(); }
let audioStarted = false;
function startAudio() {
  if (!SFX.init()) return;
  ['music', 'amb', 'sfx'].forEach(k => SFX.setVol(k, S.settings[k]));
  SFX.mute(S.settings.muted);
  if (!audioStarted) { audioStarted = true; SFX.ambience(true); SFX.music(true); }
}
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click']) document.addEventListener(ev, () => startAudio(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) SFX.pause(); else SFX.resume(); });
$('menuBtn').onclick = () => { $('drawer').hidden = false; };
$('drawerBg').onclick = () => { $('drawer').hidden = true; };
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
  $('drawer').hidden = true;
  ({ home: openHome, recipes: openRecipes, shop: openShop, quests: openQuests, settings: openSettings })[b.dataset.go]();
});
$('sheetClose').onclick = () => closeSheet();
$('soundBtn').onclick = () => { S.settings.muted = !S.settings.muted; SFX.mute(S.settings.muted); save(); updateTop(); };
$('scene').addEventListener('pointerdown', onSceneTap);

fillQuests();
renderAll();
openHome();
requestAnimationFrame(frame);

// Test hooks (used by automated checks)
window.__bc = { get S() { return S; }, G, B, evaluate, specFor, spawnGuest, startShift, startTutorial, tick, addXp, tapStep, tapGuest, tapTable, tapStation, nextHint, ready, get jobs() { return jobs; }, buildSteps, endShift, openChoice, get choice() { return choiceCtx; } };
}
