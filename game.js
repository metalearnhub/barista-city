// Barista City — a hands-on barista game. You stand behind the bar and drag the real tools:
// portafilter, grinder, tamper, cups, pitcher, milk, syrups. Machines run by themselves while you juggle orders.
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
  easy: { name: 'Easy', text: 'The item to drag glows with a path to where it goes. Machines start as soon as you load them. Patient guests. Coins ×0.9.', pay: 0.9 },
  barista: { name: 'Barista', text: 'The hint bar tells you the next step, without the glow. You tap to start each machine and choose the foam.', pay: 1 },
  pro: { name: 'Pro', text: 'No hints at all. Tap a guest to read the order. 15% more coins.', pay: 1.15 } };

// ---------------- Runtime state ----------------
const G = { running: false, practice: false, tutorial: false, t: 0, dur: 210, spawnIn: 2, guests: [], activeId: null, nextId: 1, res: null, ended: false };
let jobs = [];             // running machine work
let choice = null;         // open choice panel {g, key}
let resultTimer = null;
const newDrink = () => ({ cup: null, layers: [], shot: null, water: 0, waterBeforeShot: false, milk: null, pumps: {},
  toppings: [], whip: false, ice: false, iceCream: false, art: null, shotAfterMilk: false });
const active = () => G.guests.find(g => g.id === G.activeId && g.state !== 'leaving') || null;
const capacity = () => 3 + tier('counter');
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
// ---------------- Workflow: the steps of each drink, in barista order ----------------
const STEP = {
  cup:      { name: 'Place cup',      icon: 'cup',    res: null },
  ice:      { name: 'Scoop ice',      icon: 'ice',    res: null },
  icecream: { name: 'Ice cream',      icon: 'ice',    res: null },
  syrup:    { name: 'Add syrup',      icon: 'syrup',  res: null },
  water:    { name: 'Hot water',      icon: 'water',  res: 'spout' },
  grind:    { name: 'Grind',          icon: 'grind',  res: 'grinder' },
  tamp:     { name: 'Tamp',           icon: 'tamp',   res: null },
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
  if (s.shot) k.push('grind', 'tamp', 'brew');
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
    case 'tamp': return ['grind'];
    case 'ice': case 'icecream': case 'syrup': return ['cup'];
    case 'water': return s.waterFirst ? ['cup', ...pre] : ['brew'];
    case 'coldmilk': return ['cup', ...pre];
    case 'brew': return ['tamp', 'cup', ...pre, ...(s.waterFirst ? ['water'] : []), ...(has('coldmilk') ? ['coldmilk'] : []), ...(s.shotLast && has('pour') ? ['pour'] : [])];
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
    case 'grind': return '18 g into the portafilter';
    case 'tamp': return tier('dist') ? 'Level the bed, press 15 kg' : 'Level by hand, press 15 kg';
    case 'brew': return `${sh.name}: ${Math.round((sh.yield[0] + sh.yield[1]) / 2)} g in ~${Math.round((sh.time[0] + sh.time[1]) / 2)} s`;
    case 'steam': return `${s.milk} ml ${MILKS[s.milkType].name.toLowerCase()}, ${FOAMS[s.foam].name.toLowerCase()}, ${Math.round((s.temp[0] + s.temp[1]) / 2)} °C`;
    case 'coldmilk': return `${s.milk} ml ${MILKS[s.milkType].name.toLowerCase()}, no steaming`;
    case 'pour': return s.artOk ? (s.art ? `${LATTE_ART[s.art].name} latte art` : 'with latte art') : s.shotLast ? 'Shots go on top after' : 'Into the cup';
    case 'whip': return 'On top';
    case 'top': return s.toppings.map(k => TOPPINGS[k].name).join(', ');
  }
  return '';
}

// ---------------- Scoring ----------------
function missingParts(s, d) {
  const m = [];
  if (s.shot && !d.shot) m.push('a shot of espresso');
  if (s.milk && !d.milk) m.push(s.cold ? 'cold milk' : 'steamed milk');
  if (s.water && !d.water) m.push('hot water');
  if (s.ice && !d.ice) m.push('ice');
  if (s.iceCream && !d.iceCream) m.push('a scoop of ice cream');
  if (s.whip && !d.whip) m.push('whipped cream');
  return m;
}
function evaluate(g, drink) {
  const s = g.spec, d = drink || g.drink, items = [];
  const add = (label, sc, w, note) => items.push({ label, s: clamp(sc, 0, 1), w, note: note || '' });
  const missing = missingParts(s, d);
  if (missing.length) add('Missing', 0, 4, 'This drink needs ' + missing.join(', '));
  const order = [];
  if (d.syrupAfterShot) order.push('syrup goes in before the shot');
  if (s.ice && d.iceLate) order.push('ice goes in first');
  if (order.length) add('Build order', 0.55, 1, order.join('; '));
  if (s.cold && d.milk && !d.milk.cold) add('Cold milk', 0.2, 1.5, 'Iced drinks use cold milk, never steamed');
  if (!s.cold && s.milk && d.milk && d.milk.cold) add('Steamed milk', 0.2, 1.5, `${s.name} needs steamed milk`);
  if (!s.milk && d.milk) add('Milk', 0.4, 1, `${s.name} has no milk`);
  if (!s.water && d.water) add('Water', 0.4, 1, `${s.name} has no added water`);
  if (!s.shot && d.shot) add('Shot', 0.6, 1, '');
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
const HEART = 'M0 2.2 C-3.4 -1 -1.6 -4.2 0 -2.2 C1.6 -4.2 3.4 -1 0 2.2z';
function hearts(x, y, h) {
  let s = '';
  for (let i = 0; i < 5; i++) { const f = clamp(h - i, 0, 1); s += `<g transform="translate(${x - 16 + i * 8},${y}) scale(1.35)"><path d="${HEART}" fill="rgba(0,0,0,.35)"/>${f > 0 ? `<path d="${HEART}" fill="#ff5a6e" transform="scale(${0.45 + f * 0.55})"/>` : ''}</g>`; }
  return s;
}

// =====================================================================
// The bar, hands on. Drag the portafilter, cups, pitcher, milk, syrups
// and toppings; tap the grinder, tamper, brew buttons, steam wand.
// =====================================================================
const VW = 400, VH = 680;
const groupXs = () => ({ 1: [232], 2: [206, 258], 3: [192, 232, 272] }[groupCount()]);
const wandXs = () => wandCount() === 2 ? [342, 376] : [354];
const pitcherCount = () => Math.max(wandCount(), tier('pitcher') >= 2 ? 2 : 1);
const GRIND = [46, 296], TAMP = [104, 334], WATER = [154, 334], TRAY_Y = 334, GROUP_Y = 270;
const SLOTS = [40, 120, 200, 280, 360];
const SLOT_Y = 512;
const stackX = i => 34 + i * 66;
const KNOCK = [300, 664];
const unlockedSyrups = () => Object.keys(SYRUPS).filter(k => SYRUPS[k].lvl <= S.lvl);
const unlockedTops = () => Object.keys(TOPPINGS).filter(k => TOPPINGS[k].lvl <= S.lvl);
const unlockedMilks = () => Object.keys(MILKS).filter(k => k === 'whole' || k === 'skim' || (k === 'half' ? S.lvl >= 9 : S.lvl >= 2));
const syrX = i => 16 + i * 25, topX = i => 252 + i * 30, ROWC_Y = 600;
const milkX = i => 18 + i * 29, ROWD_Y = 668, ICE_X = 196, ICECREAM_X = 230, WHIP_X = 264;
const restX = i => [344, 380][i];

// ---------------- World ----------------
const W = { pfs: [], cups: [], pits: [], sel: null, nid: 1, tamping: null };
function resetWorld() {
  stopAllJobs(); if (typeof closeMachine === 'function' && machOpen) closeMachine();
  W.pfs = groupXs().map((x, i) => ({ id: 'p' + i, loc: { k: 'group', i }, st: 'empty', job: null, prep: null }));
  W.cups = []; W.sel = null;
  W.pits = Array.from({ length: pitcherCount() }, (_, i) => ({ id: 'm' + i, loc: { k: 'rest', i }, milk: null, job: null }));
}
const cupById = id => W.cups.find(c => c.id === id);
const pfById = id => W.pfs.find(p => p.id === id);
const pitById = id => W.pits.find(p => p.id === id);
const pfAt = k => W.pfs.find(p => p.loc.k === k.k && (k.i == null || p.loc.i === k.i));
const cupAt = (k, i) => W.cups.find(c => c.loc.k === k && (i == null || c.loc.i === i));
const pitAt = (k, i) => W.pits.find(p => p.loc.k === k && p.loc.i === i);
const orderOf = c => c && G.guests.find(g => g.id === c.forId && g.state === 'waiting');
const cupFor = g => W.cups.find(c => c.forId === g.id);
function allJobs() { const a = []; for (const o of [...W.pfs, ...W.cups, ...W.pits]) if (o.job) a.push(o); return a; }
function stopAllJobs() { for (const o of [...W.pfs, ...W.cups, ...W.pits]) { if (o.job && o.job.h) o.job.h.stop(); o.job = null; } }

function pfPos(p) {
  const L = p.loc;
  if (L.k === 'group') return [groupXs()[L.i], GROUP_Y + 8];
  if (L.k === 'grinder') return GRIND;
  if (L.k === 'tamp') return [TAMP[0], TAMP[1] - 8];
  return [0, 0];
}
function cupPos(c) {
  const L = c.loc;
  if (L.k === 'slot') return [SLOTS[L.i], SLOT_Y];
  if (L.k === 'tray') return [groupXs()[L.i], TRAY_Y];
  if (L.k === 'water') return WATER;
  return [0, 0];
}
const cupW = c => c.loc.k === 'slot' ? 50 : 32;
function pitPos(p) { return p.loc.k === 'wand' ? [wandXs()[p.loc.i], 330] : [restX(p.loc.i), ROWD_Y - 2]; }

// ---------------- Drawing helpers ----------------
const cupCache = new Map();
function cupStr(d) {
  const key = JSON.stringify([d.cup, d.layers.map(l => [l.color, Math.round(l.ml / 4)]), d.milk && [d.milk.foam | 0, d.milk.cold], d.toppings, d.whip, d.ice]);
  let s = cupCache.get(key);
  if (!s) { s = cupSVG(d.cup, d); cupCache.set(key, s); if (cupCache.size > 300) cupCache.delete(cupCache.keys().next().value); }
  return s;
}
function drawCup(d, x, bottom, w) {
  return cupStr(d).replace('<svg viewBox="0 0 64 72">', `<svg x="${(x - w / 2).toFixed(1)}" y="${(bottom - w * 68 / 64).toFixed(1)}" width="${w}" height="${(w * 72 / 64).toFixed(1)}" viewBox="0 0 64 72">`);
}
function miniCup(d, x, y, w) { return d && d.cup ? drawCup(d, x, y + w * 68 / 64, w) : ''; }
function pfSVG(p, x, y, sc = 1) {
  const bed = { empty: '', dosing: `<ellipse cx="0" cy="-1" rx="${7 * Math.min(1, (p.job ? p.job.t / p.job.dur : 1))}" ry="3" fill="#5a3320"/>`,
    dosed: '<path d="M-11 0 q11 -9 22 0z" fill="#5a3320"/><circle cx="-3" cy="-3" r="1" fill="#3a2116"/><circle cx="4" cy="-2" r="1" fill="#3a2116"/>',
    tamped: '<ellipse cx="0" cy="0" rx="11" ry="2.6" fill="#4a2a17"/>', used: '<ellipse cx="0" cy="0" rx="11" ry="2.6" fill="#2a1a10"/><circle cx="-4" cy="-.5" r="1" fill="#6b4a35"/>' }[p.job && p.job.k === 'grind' ? 'dosing' : p.st] || '';
  return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${sc})"><rect x="12" y="-2" width="30" height="7" rx="3.5" fill="#2b1810"/><rect x="38" y="-2.5" width="6" height="8" rx="3" fill="#1a1a1a"/>
    <path d="M-14 -2 h28 v4 q0 6 -6 7 h-16 q-6 -1 -6 -7z" fill="#b8bec4" stroke="#6f767c" stroke-width="1.2"/><ellipse cx="0" cy="-2" rx="13" ry="3.4" fill="#8a9096"/>${bed}</g>`;
}
function pitcherSVG(p, x, y, tilt = 0) {
  const m = p.milk, h = m ? clamp(m.ml / 350, 0.2, 1) * 26 : 0, fh = m && !m.cold ? h * (m.foam || 0) / 100 : 0;
  const col = m ? MILKS[m.type].color : '#fff', id = 'pc' + p.id;
  return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${tilt})"><clipPath id="${id}"><path d="M-14 -38 h28 l3 36 h-34z"/></clipPath>
    <path d="M-16 -40 h32 l5 -3 l-3 7 l3 34 q0 3 -3 3 h-32 q-3 0 -3 -3z" fill="#dfe4e8" stroke="#8a949c" stroke-width="1.5"/>
    <path d="M-16 -32 q-11 3 -9 14 q1 8 9 9" stroke="#8a949c" stroke-width="3.5" fill="none"/>
    <g clip-path="url(#${id})"><rect x="-20" y="${-2 - h}" width="40" height="${h}" fill="${col}"/><rect x="-20" y="${-2 - h - fh}" width="40" height="${fh}" fill="#fffdf8"/></g>
    ${m ? `<text y="-16" text-anchor="middle" font-size="7.5" font-weight="800" fill="#3a2116" opacity=".75">${MILKS[m.type].name.split(' ')[0]}</text>` : ''}</g>`;
}
function ring(x, y, p, col, r = 8) { const c = 2 * Math.PI * r; return `<g transform="translate(${x},${y})"><circle r="${r + 2.5}" fill="#fbf4e6"/><circle r="${r}" fill="none" stroke="rgba(0,0,0,.15)" stroke-width="3"/><circle r="${r}" fill="none" stroke="${col}" stroke-width="3" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90)"/></g>`; }
const SHORT = { latte: 'Latte', conpanna: 'Con panna', caramelmac: 'Caramel mac', piccolo: 'Piccolo', spanish: 'Spanish latte', breve: 'Breve', mocha: 'Mocha', whitemocha: 'White mocha', icedlatte: 'Iced latte', longblack: 'Long black', flatwhite: 'Flat white' };
const shortName = s => SHORT[s.id] || s.name;

// ---------------- Static scene ----------------
function guestXs() { const n = capacity(); return Array.from({ length: 6 }, (_, i) => n === 1 ? 200 : 46 + (i % n) * (308 / (n - 1))); }
function bgSVG() {
  const dec = tier('decor'), t = tier('machine');
  const body = ['#c74a3d', '#d0d4d8', '#e9e2d4', '#26262a'][t], trim = ['#8f2f26', '#9aa0a6', '#b08a4a', '#c98a4b'][t];
  const gcol = ['#2b2b2e', '#c8ccd0', '#e2564a'][tier('grinder')];
  let s = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd0e0"/><stop offset="1" stop-color="#f6d9b0"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5634"/><stop offset="1" stop-color="#5c3520"/></linearGradient>
    <linearGradient id="wood2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a06a44"/><stop offset="1" stop-color="#7a4a2c"/></linearGradient>
    <pattern id="tiles" width="16" height="8" patternUnits="userSpaceOnUse"><rect width="16" height="8" fill="#f3ede2"/><path d="M0 7.5h16M8 0v8" stroke="#d9cfbf" stroke-width=".8"/></pattern></defs>
    <rect width="${VW}" height="130" fill="#e7cfaa"/>
    <rect x="12" y="10" width="92" height="64" rx="4" fill="#5c3a28"/><rect x="17" y="15" width="82" height="54" fill="url(#sky)"/><path d="M58 15v54M17 42h82" stroke="#5c3a28" stroke-width="3"/>
    <rect x="296" y="10" width="92" height="64" rx="4" fill="#5c3a28"/><rect x="301" y="15" width="82" height="54" fill="url(#sky)"/><path d="M342 15v54M301 42h82" stroke="#5c3a28" stroke-width="3"/>
    ${[110, 200, 290].map(x => `<path d="M${x} 0 v10" stroke="#3a2116"/><path d="M${x - 9} 18 q9 -12 18 0z" fill="#2aa392"/>`).join('')}
    ${dec >= 1 ? [130, 270].map(x => `<path d="M${x - 7} 20 h14 l-2 8 h-10z" fill="#c9784a"/>${[-5, -1, 3].map((o, i) => `<path d="M${x + o} 27 q${i % 2 ? 4 : -4} 10 ${i % 2 ? 1 : -2} ${16 + i * 3}" stroke="#4f8a3c" stroke-width="2.2" fill="none"/>`).join('')}`).join('') : ''}
    ${tier('sign') ? '<text x="58" y="47" font-family="Baloo 2, sans-serif" font-size="13" font-weight="800" fill="#ff7ab0" text-anchor="middle">OPEN</text>' : ''}
    <rect y="116" width="${VW}" height="16" fill="#b47c52"/><rect y="128" width="${VW}" height="4" fill="#7a4a2c"/>
    <rect y="132" width="${VW}" height="190" fill="url(#tiles)"/>`;
  // grinder
  s += `<g data-it="grinder"><path d="M24 140 h44 l-8 34 h-28z" fill="rgba(220,235,240,.35)" stroke="#e8f0f2" stroke-width="2"/>
    ${[0, 1, 2, 3, 4, 5].map(i => `<ellipse cx="${36 + (i % 3) * 10}" cy="${165 - Math.floor(i / 3) * 9}" rx="4" ry="5.5" fill="#5a3320"/>`).join('')}
    <rect x="18" y="174" width="56" height="78" rx="9" fill="${gcol}"/><rect x="26" y="184" width="40" height="14" rx="3" fill="#0d1a14"/>
    <text x="46" y="195" text-anchor="middle" font-size="9" font-weight="800" fill="#9ff0c4">18.0g</text>
    <circle cx="46" cy="222" r="9" fill="#2aa392" stroke="#fff" stroke-width="2"/><path d="M42 222 l3 3 l5 -6" stroke="#fff" stroke-width="2" fill="none"/>
    <rect x="40" y="252" width="12" height="20" fill="#888"/><path d="M28 282 h36" stroke="#666" stroke-width="3"/><rect x="16" y="300" width="60" height="22" rx="4" fill="#3a3a3e"/></g>`;
  // tamping station
  s += `<rect x="84" y="322" width="42" height="14" rx="4" fill="#2f2f33"/>`;
  // machine
  const gx = groupXs();
  s += `<rect x="138" y="160" width="190" height="86" rx="12" fill="${body}"/><rect x="138" y="234" width="190" height="12" fill="${trim}"/>
    <circle cx="160" cy="184" r="10" fill="#f4f0e8" stroke="${trim}" stroke-width="3"/><path d="M160 184 l6 -5" stroke="#333" stroke-width="2"/>
    <text x="250" y="182" text-anchor="middle" font-size="11" font-weight="800" fill="${t === 3 ? '#c98a4b' : '#fff'}" opacity=".85">BARISTA CITY</text>
    ${gx.map(x => `<rect x="${x - 17}" y="246" width="34" height="14" rx="4" fill="#8a8f96"/><rect x="${x - 13}" y="258" width="26" height="6" rx="2" fill="#6f747a"/>`).join('')}
    <rect x="146" y="246" width="16" height="10" fill="#8a8f96"/><rect x="151" y="256" width="6" height="12" fill="#6f747a"/>
    <rect x="140" y="336" width="186" height="8" rx="2" fill="#5f6166"/><rect x="140" y="336" width="186" height="3" fill="#8a8d92"/>
    ${wandXs().map(x => `<path d="M328 ${x > 360 ? 180 : 200} q${x - 328} 0 ${x - 328} 30 v66" stroke="#9aa0a6" stroke-width="4" fill="none"/><circle cx="${x}" cy="236" r="6" fill="#555"/>`).join('')}`;
  s += `<rect y="322" width="${VW}" height="26" fill="url(#wood2)"/><rect y="320" width="${VW}" height="4" fill="#c08a5c"/>`;
  s += `<text class="lbl" x="105" y="346" text-anchor="middle">Tamp</text><text class="lbl" x="154" y="346" text-anchor="middle">Water</text><text class="lbl" x="${wandXs().length > 1 ? 359 : wandXs()[0]}" y="346" text-anchor="middle">Steam</text>`;
  // front counter
  s += `<rect y="348" width="${VW}" height="${VH - 348}" fill="url(#wood)"/><rect y="348" width="${VW}" height="5" fill="#b47c52"/>
    <rect y="434" width="${VW}" height="110" fill="rgba(0,0,0,.12)"/><rect y="560" width="${VW}" height="2" fill="rgba(255,255,255,.08)"/><rect y="624" width="${VW}" height="2" fill="rgba(255,255,255,.08)"/>`;
  // cup stacks
  CUP_ORDER.forEach((k, i) => { const x = stackX(i), lock = !DRINKS.some(d => d.cup === k && d.lvl <= S.lvl);
    const d = newDrink(); d.cup = k;
    s += `<g data-it="stack:${k}" opacity="${lock ? 0.35 : 1}"><rect x="${x - 30}" y="356" width="60" height="74" fill="transparent"/>${drawCup(d, x, 404, 40)}${drawCup(d, x, 398, 40)}${drawCup(d, x, 392, 40)}
      <text class="lbl" x="${x}" y="418" text-anchor="middle">${CUPS[k].name.replace('Gibraltar glass', 'Gibraltar').replace('Cappuccino cup', 'Cappuccino')}</text><text class="lbl2" x="${x}" y="428" text-anchor="middle">${CUPS[k].size}</text></g>`; });
  // work slots
  SLOTS.forEach((x, i) => { s += `<ellipse cx="${x}" cy="${SLOT_Y}" rx="30" ry="8" fill="rgba(0,0,0,.25)"/><ellipse cx="${x}" cy="${SLOT_Y}" rx="30" ry="8" fill="none" stroke="rgba(255,255,255,.18)" stroke-dasharray="4 3"/>`; });
  // syrups and toppings
  unlockedSyrups().forEach((k, i) => { const x = syrX(i), v = SYRUPS[k];
    s += `<g data-it="syr:${k}"><rect x="${x - 12}" y="${ROWC_Y - 48}" width="24" height="58" fill="transparent"/><rect x="${x - 9}" y="${ROWC_Y - 34}" width="18" height="34" rx="4" fill="${v.color}" stroke="rgba(0,0,0,.35)"/>
      <rect x="${x - 3}" y="${ROWC_Y - 44}" width="6" height="10" fill="#333"/><rect x="${x - 3}" y="${ROWC_Y - 46}" width="10" height="3" fill="#333"/>
      <rect x="${x - 8}" y="${ROWC_Y - 24}" width="16" height="9" fill="#fbf4e6"/><text x="${x}" y="${ROWC_Y - 17.5}" text-anchor="middle" font-size="5.5" font-weight="800" fill="#3a2116">${v.name.slice(0, 5).toUpperCase()}</text></g>`; });
  s += `<text class="lbl" x="${syrX(0) - 8}" y="${ROWC_Y + 12}">Syrups &amp; sauces</text>`;
  unlockedTops().forEach((k, i) => { const x = topX(i), v = TOPPINGS[k];
    s += `<g data-it="top:${k}"><rect x="${x - 13}" y="${ROWC_Y - 48}" width="26" height="58" fill="transparent"/><rect x="${x - 9}" y="${ROWC_Y - 30}" width="18" height="30" rx="5" fill="#e8e8ee" stroke="#999"/><rect x="${x - 9}" y="${ROWC_Y - 36}" width="18" height="8" rx="3" fill="${v.color}"/>
      <circle cx="${x}" cy="${ROWC_Y - 14}" r="5" fill="${v.color}"/></g>`; });
  s += `<text class="lbl" x="${topX(0) - 10}" y="${ROWC_Y + 12}">Toppings</text>`;
  // milk, ice, whip, knock box, pitcher rests
  unlockedMilks().forEach((k, i) => { const x = milkX(i);
    s += `<g data-it="milk:${k}"><rect x="${x - 14}" y="${ROWD_Y - 46}" width="28" height="52" fill="transparent"/><path d="M${x - 11} ${ROWD_Y} v-30 l5 -8 h12 l5 8 v30z" fill="${MILKS[k].color}" stroke="#b9ad98" stroke-width="1.2"/>
      <rect x="${x - 11}" y="${ROWD_Y - 24}" width="22" height="10" fill="${['#2aa392', '#3c6fb4', '#d9a441', '#c9784a', '#7aa34a', '#e98aa6'][Object.keys(MILKS).indexOf(k)]}"/>
      <text x="${x}" y="${ROWD_Y - 16.5}" text-anchor="middle" font-size="6.5" font-weight="800" fill="#fff">${MILKS[k].name.split(' ')[0].replace('Half', 'H&amp;H').toUpperCase().slice(0, 6)}</text></g>`; });
  s += `<g data-it="ice"><rect x="${ICE_X - 16}" y="${ROWD_Y - 34}" width="32" height="34" rx="4" fill="#cfe6ef" stroke="#8ab"/>${[0, 1, 2, 3].map(i => `<rect x="${ICE_X - 11 + (i % 2) * 11}" y="${ROWD_Y - 30 + Math.floor(i / 2) * 9}" width="9" height="8" rx="2" fill="#fff" opacity=".9"/>`).join('')}<text class="lbl2" x="${ICE_X}" y="${ROWD_Y + 9}" text-anchor="middle">Ice</text></g>`;
  if (S.lvl >= 11) s += `<g data-it="icecream"><rect x="${ICECREAM_X - 15}" y="${ROWD_Y - 28}" width="30" height="28" rx="5" fill="#f3e6cf" stroke="#c9b48c"/><circle cx="${ICECREAM_X}" cy="${ROWD_Y - 30}" r="9" fill="#fbf1d6"/><text class="lbl2" x="${ICECREAM_X}" y="${ROWD_Y + 9}" text-anchor="middle">Gelato</text></g>`;
  s += `<g data-it="whip"><rect x="${WHIP_X - 8}" y="${ROWD_Y - 44}" width="16" height="44" rx="6" fill="#e8e8f0" stroke="#999"/><rect x="${WHIP_X - 3}" y="${ROWD_Y - 52}" width="6" height="9" fill="#555"/><text class="lbl2" x="${WHIP_X}" y="${ROWD_Y + 9}" text-anchor="middle">Whip</text></g>`;
  s += `<g data-it="knock"><rect x="${KNOCK[0] - 18}" y="${KNOCK[1] - 30}" width="36" height="30" rx="5" fill="#2b2b2e"/><rect x="${KNOCK[0] - 16}" y="${KNOCK[1] - 24}" width="32" height="4" fill="#555"/><text class="lbl2" x="${KNOCK[0]}" y="${KNOCK[1] + 9}" text-anchor="middle">Knock box</text></g>`;
  for (let i = 0; i < pitcherCount(); i++) s += `<ellipse cx="${restX(i)}" cy="${ROWD_Y}" rx="20" ry="5" fill="rgba(0,0,0,.25)"/>`;
  s += `<text class="lbl2" x="${restX(0) + (pitcherCount() > 1 ? 17 : 0)}" y="${ROWD_Y + 9}" text-anchor="middle">Pitcher${pitcherCount() > 1 ? 's' : ''}</text>`;
  return s;
}

// ---------------- Dynamic scene ----------------
function renderScene() {
  $('scene').innerHTML = `<svg id="room" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="xMidYMid meet"><g id="bg">${bgSVG()}</g><g id="dyn"></g><g id="dragL" pointer-events="none"></g></svg>`;
  const svg = $('room');
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onCancel);
  liveScene();
}
let curHint = null;
function liveScene() {
  const dyn = $('dyn'); if (!dyn) return;
  const dragging = drag && drag.moved ? drag.it : null, hide = id => dragging === id;
  let s = '';
  // guests
  const gx = guestXs();
  for (const g of G.guests) {
    const x = g.state === 'walking' ? -40 + Math.min(1, (G.t - g.bornAt) / 0.9) * (gx[g.slot] + 40) : g.state === 'leaving' ? gx[g.slot] + Math.min(1, (G.t - g.leftAt) / 0.9) * 460 : gx[g.slot];
    const f = clamp(g.patience / g.maxP, 0, 1), mood = g.state === 'leaving' ? g.mood : f > 0.5 ? 2 : f > 0.25 ? 1 : 0;
    s += `<g data-it="guest:${g.id}" transform="translate(${x.toFixed(1)},126)"><rect x="-34" y="-124" width="68" height="128" fill="transparent"/>
      <g transform="scale(1.3)">${person(g.look, { sit: true, mood })}</g>`;
    if (g.state === 'waiting') {
      const col = f > 0.5 ? '#2aa392' : f > 0.25 ? '#f2b632' : '#e2564a';
      s += `<g transform="translate(0,-108)"><rect x="-33" y="-12" width="66" height="26" rx="9" fill="#fff" stroke="${g.id === G.focusId ? '#2aa392' : '#3a2116'}" stroke-width="${g.id === G.focusId ? 3 : 1.5}"/>
        <text x="0" y="1" text-anchor="middle" font-size="10" font-weight="800" fill="#3a2116">${shortName(g.spec)}</text>
        <rect x="-26" y="6" width="52" height="4" rx="2" fill="#e6dccb"/><rect x="-26" y="6" width="${52 * f}" height="4" rx="2" fill="${col}"/>
        ${g.spec.mods.length ? `<circle cx="29" cy="-10" r="6" fill="#f2b632"/><text x="29" y="-7" text-anchor="middle" font-size="9" font-weight="800" fill="#3a2116">+</text>` : ''}</g>`;
    }
    s += '</g>';
  }
  // portafilters
  for (const p of W.pfs) {
    if (hide('pf:' + p.id) || (W.tamping === p && false)) continue;
    const [x, y] = pfPos(p);
    s += `<g data-it="pf:${p.id}">${pfSVG(p, x, y)}<rect x="${x - 18}" y="${y - 14}" width="${p.loc.k === 'group' ? 60 : 64}" height="26" fill="transparent"/></g>`;
    if (p.job) s += ring(x - 22, y - 16, clamp(p.job.t / p.job.dur, 0, 1), '#2aa392', 7);
    if (p.job && p.job.k === 'grind') s += `<path class="stream" d="M46 272 v${y - 276}" stroke="#4a2a1a" stroke-width="4" stroke-dasharray="3 3"/>`;
    if (p.job && p.job.k === 'brew' && p.job.t > p.job.dur * 0.15) s += `<path class="stream" d="M${x - 4} ${y + 6} V${TRAY_Y - 20} M${x + 4} ${y + 6} V${TRAY_Y - 20}" stroke="#6b3d20" stroke-width="2.4" stroke-dasharray="6 3"/>`;
  }
  // tamper
  const tp = pfAt({ k: 'tamp' }), tj = tp && tp.job && tp.job.k === 'tamp' ? clamp(tp.job.t / tp.job.dur, 0, 1) : 0;
  const ty = tp ? TAMP[1] - 36 + (tj ? Math.sin(tj * Math.PI) * 14 : 0) : TAMP[1] - 30;
  s += `<g data-it="tamper"><rect x="${TAMP[0] - 16}" y="${ty - 22}" width="32" height="52" fill="transparent"/><rect x="${TAMP[0] - 6}" y="${ty - 20}" width="12" height="20" rx="6" fill="#7a4a24"/><rect x="${TAMP[0] - 12}" y="${ty}" width="24" height="7" rx="2" fill="#b8bec4" stroke="#555"/></g>`;
  // the machine itself: tap to open the bar view
  const readyN = W.cups.filter(c => { const o = orderOf(c); return o && missingParts(o.spec, c.drink).length === 0 && pumpsOk(o.spec, c.drink) && topsOk(o.spec, c.drink); }).length + W.pits.filter(p => p.milk && p.milk.steamed && !p.job).length;
  const busyN = allJobs().length;
  s += `<g data-it="machine"><rect x="140" y="160" width="186" height="44" fill="transparent"/><rect x="196" y="190" width="108" height="15" rx="7" fill="rgba(0,0,0,.35)"/><text x="250" y="201" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">TAP FOR BAR VIEW</text></g>`;
  if (readyN || busyN) s += `<g data-it="machine" class="${readyN ? 'badgePulse' : ''}"><circle cx="320" cy="164" r="12" fill="${readyN ? '#f2b632' : '#2aa392'}" stroke="#fff" stroke-width="2"/><text x="320" y="168.5" text-anchor="middle" font-size="12" font-weight="800" fill="${readyN ? '#3a2116' : '#fff'}">${readyN || busyN}</text></g>`;
  // brew buttons
  groupXs().forEach((x, i) => {
    const p = pfAt({ k: 'group', i }), busy = p && p.job && p.job.k === 'brew';
    s += `<g data-it="brew:${i}"><circle cx="${x}" cy="214" r="11" fill="${busy ? '#2aa392' : '#f4f0e8'}" stroke="#555" stroke-width="2"/><path d="M${x - 3} 209 l7 5 l-7 5z" fill="${busy ? '#fff' : '#3a2116'}"/></g>`;
  });
  // steam wands and water spout tap areas
  wandXs().forEach((x, i) => { s += `<g data-it="wand:${i}"><rect x="${x - 16}" y="228" width="32" height="80" fill="transparent"/></g>`; });
  s += `<g data-it="water"><rect x="140" y="244" width="30" height="60" fill="transparent"/><circle cx="154" cy="238" r="7" fill="#9cc6d8" stroke="#555"/></g>`;
  // cups
  for (const c of W.cups) {
    if (hide('cup:' + c.id)) continue;
    const [x, y] = cupPos(c), w = cupW(c), o = orderOf(c);
    s += `<g data-it="cup:${c.id}"><rect x="${x - w / 2 - 6}" y="${y - w - 8}" width="${w + 12}" height="${w + 14}" fill="transparent"/>${c === W.sel ? `<ellipse cx="${x}" cy="${y}" rx="${w / 2 + 6}" ry="6" fill="none" stroke="#2aa392" stroke-width="3"/>` : ''}${drawCup(c.drink, x, y, w)}`;
    if (o && c.loc.k === 'slot') s += `<rect x="${x - 26}" y="${y + 4}" width="52" height="13" rx="6" fill="${o.look.shirt}"/><text x="${x}" y="${y + 13.5}" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">${o.name}</text>`;
    if (o && c.loc.k === 'slot' && missingParts(o.spec, c.drink).length === 0 && pumpsOk(o.spec, c.drink) && topsOk(o.spec, c.drink)) s += `<g class="spark"><path d="M${x + 20} ${y - 44} l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2z" fill="#fff"/></g>`;
    if (c.job) s += ring(x + w / 2 + 4, y - w, clamp(c.job.t / c.job.dur, 0, 1), '#2aa392', 6);
    const num = W.cups.indexOf(c) + 1;
    s += `<circle cx="${x - w / 2 - 2}" cy="${y - w - 2}" r="8" fill="#3a2116" stroke="#fff" stroke-width="1.5"/><text x="${x - w / 2 - 2}" y="${y - w + 1.8}" text-anchor="middle" font-size="10" font-weight="800" fill="#fff">${num}</text>`;
    const cl = cremaLeft(c);
    if (cl != null) s += `<g class="${cl < 8 ? 'badgePulse' : ''}">${ring(x + w / 2 + 4, y - w + (c.job ? 18 : 0), clamp(cl / 28, 0, 1), cl < 8 ? '#e2564a' : '#c98a4b', 6)}<text x="${x + w / 2 + 4}" y="${y - w + (c.job ? 18 : 0) + 3}" text-anchor="middle" font-size="7.5" font-weight="800" fill="#3a2116">${Math.ceil(cl)}</text></g>`;
    if (c.job && c.job.k === 'water') s += `<path class="stream" d="M154 268 V${y - 22}" stroke="#9cc6d8" stroke-width="2.6" stroke-dasharray="6 3"/>`;
    s += '</g>';
  }
  // pitchers
  for (const p of W.pits) {
    if (hide('pit:' + p.id)) continue;
    if (p.job && p.job.k === 'pour') {
      const c = cupById(p.job.cup); if (c) { const [cx, cy] = cupPos(c); s += `${pitcherSVG(p, cx + 26, cy - 44, -60)}<path class="stream" d="M${cx + 6} ${cy - 66} q-4 10 -4 ${26}" stroke="${MILKS[p.milk.type].color}" stroke-width="4" fill="none" stroke-dasharray="6 3"/>`; continue; }
    }
    const [x, y] = pitPos(p);
    s += `<g data-it="pit:${p.id}"><rect x="${x - 22}" y="${y - 48}" width="46" height="52" fill="transparent"/>${pitcherSVG(p, x, y)}</g>`;
    if (p.job && p.job.k === 'steam') { s += ring(x - 26, y - 46, clamp(p.job.t / p.job.dur, 0, 1), '#2aa392', 7);
      for (let i = 0; i < 3; i++) s += `<circle class="steamPuff" style="animation-delay:-${i * 0.4}s" cx="${x - 4 + i * 4}" cy="${y - 48}" r="6" fill="rgba(255,255,255,.8)"/>`;
      s += `<text x="${x}" y="${y + 13}" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">${Math.round(5 + p.job.t / p.job.dur * (p.job.temp - 5))}°C</text>`; }
    if (p.milk && p.milk.steamed && !p.job) { const age = G.t - p.milk.at, win = [20, 26, 40][tier('thermo')]; s += `<rect x="${x - 18}" y="${y + 4}" width="36" height="4" rx="2" fill="rgba(0,0,0,.35)"/><rect x="${x - 18}" y="${y + 4}" width="${36 * clamp(1 - age / win, 0, 1)}" height="4" rx="2" fill="${age > win * 0.7 ? '#e2564a' : '#f2b632'}"/>`; }
  }
  // drag targets while dragging
  if (dragging) for (const t of dropTargets(dragging)) s += `<circle class="target${drag.over === t.key ? ' over' : ''}" cx="${t.x}" cy="${t.y}" r="${t.r * 0.6}"/>`;
  // hint glow and arrow
  const h = curHint;
  if (h && h.from && !dragging && h.show) {
    const a = keyPos(h.from), b = h.to && keyPos(h.to);
    if (a) s += `<circle class="hintglow" cx="${a[0]}" cy="${a[1]}" r="${h.fromR || 24}"/>`;
    if (a && b) { const mx = (a[0] + b[0]) / 2, my = Math.min(a[1], b[1]) - 40; s += `<path class="hintpath" d="M${a[0]} ${a[1]} Q${mx} ${my} ${b[0]} ${b[1]}"/><circle class="hintdot" cx="${b[0]}" cy="${b[1]}" r="14"/>`;
      const p = (G.t * 0.7) % 1, q = 1 - p, px = q * q * a[0] + 2 * q * p * mx + p * p * b[0], py = q * q * a[1] + 2 * q * p * my + p * p * b[1];
      s += `<g transform="translate(${px.toFixed(1)},${py.toFixed(1)})"><circle r="9" fill="rgba(255,255,255,.85)"/><circle r="5" fill="#f2b632"/></g>`; }
    else if (a) s += `<g transform="translate(${a[0]},${a[1] - (h.fromR || 24) - 6 + Math.sin(G.t * 7) * 4})"><path d="M-8 -16 h16 v-8 h-16z M-14 -16 L0 0 L14 -16z" fill="#f2b632" stroke="#3a2116" stroke-width="2" stroke-linejoin="round"/></g>`;
  }
  // floating text
  G.floats = (G.floats || []).filter(o => G.t - o.t0 < 1.4);
  for (const o of G.floats) { const t = G.t - o.t0; s += `<text x="${o.x}" y="${o.y - t * 30}" text-anchor="middle" font-family="Baloo 2, sans-serif" font-weight="800" font-size="${o.size}" fill="${o.color}" stroke="#3a2116" stroke-width="3" paint-order="stroke" opacity="${clamp(1.4 - t, 0, 1)}">${o.text}</text>`; }
  dyn.innerHTML = s;
}
function addFloat(x, y, text, color = '#f2b632', size = 16) { (G.floats = G.floats || []).push({ x, y, text, color, size, t0: G.t }); }
function keyPos(key) {
  const [k, v] = key.split(':'), i = +v;
  switch (k) {
    case 'stack': return [stackX(CUP_ORDER.indexOf(v)), 392];
    case 'slot': return [SLOTS[i], SLOT_Y - 22];
    case 'tray': return [groupXs()[i], TRAY_Y - 16];
    case 'water': return [WATER[0], WATER[1] - 16];
    case 'cup': { const c = cupById(v); if (!c) return null; const [x, y] = cupPos(c); return [x, y - cupW(c) / 2]; }
    case 'pf': { const p = pfById(v); return p ? pfPos(p) : null; }
    case 'pit': { const p = pitById(v); if (!p) return null; const [x, y] = pitPos(p); return [x, y - 22]; }
    case 'grinder': return [46, 222];
    case 'grind': return GRIND;
    case 'tamp': return [TAMP[0], TAMP[1] - 10];
    case 'tamper': return [TAMP[0], TAMP[1] - 40];
    case 'group': return [groupXs()[i], GROUP_Y + 6];
    case 'brew': return [groupXs()[i], 214];
    case 'wand': return [wandXs()[i], 300];
    case 'waterbtn': return [154, 238];
    case 'syr': return [syrX(unlockedSyrups().indexOf(v)), ROWC_Y - 20];
    case 'top': return [topX(unlockedTops().indexOf(v)), ROWC_Y - 20];
    case 'milk': return [milkX(unlockedMilks().indexOf(v)), ROWD_Y - 22];
    case 'ice': return [ICE_X, ROWD_Y - 18];
    case 'icecream': return [ICECREAM_X, ROWD_Y - 20];
    case 'whip': return [WHIP_X, ROWD_Y - 24];
    case 'knock': return [KNOCK[0], KNOCK[1] - 16];
    case 'rest': return [restX(i), ROWD_Y - 20];
    case 'guest': { const g = G.guests.find(g => g.id === i); return g ? [guestXs()[g.slot], 60] : null; }
  }
  return null;
}

// ---------------- Pointer: tap and drag ----------------
let drag = null;
function svgPoint(e) { const svg = $('room'), m = svg.getScreenCTM(); if (!m) return [0, 0]; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return [p.x, p.y]; }
const DRAGGABLE = /^(pf|cup|pit|stack|milk|syr|top|ice|icecream|whip):?/;
function onDown(e) {
  SFX.init(); startAudio();
  if (drag) return;
  const el = e.target.closest && e.target.closest('[data-it]');
  if (!el || !G.running) return;
  const it = el.dataset.it;
  const [x, y] = svgPoint(e);
  drag = { it, id: e.pointerId, sx: x, sy: y, x, y, moved: false, over: null, t0: performance.now() };
  try { $('room').setPointerCapture(e.pointerId); } catch (er) {}
  e.preventDefault();
}
function onMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const [x, y] = svgPoint(e); drag.x = x; drag.y = y;
  if (!drag.moved && Math.hypot(x - drag.sx, y - drag.sy) > 7 && DRAGGABLE.test(drag.it) && canPick(drag.it)) { drag.moved = true; $('dragL').innerHTML = dragArt(drag.it); SFX.play('tap'); liveScene(); }
  if (drag.moved) {
    $('dragL').setAttribute('transform', `translate(${x.toFixed(1)},${(y - 18).toFixed(1)})`);
    const t = nearestTarget(drag.it, x, y - 18); const k = t ? t.key : null;
    if (k !== drag.over) { drag.over = k; liveScene(); }
  }
  e.preventDefault();
}
function onUp(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null; $('dragL').innerHTML = '';
  try { $('room').releasePointerCapture(e.pointerId); } catch (er) {}
  if (!d.moved) tapIt(d.it);
  else { const t = nearestTarget(d.it, d.x, d.y - 18); if (t) dropOn(d.it, t.key); else SFX.play('tap'); }
  liveScene(); applyHint();
}
function onCancel() { drag = null; const l = $('dragL'); if (l) l.innerHTML = ''; liveScene(); }
function canPick(it) {
  const [k, v] = it.split(':');
  if (k === 'pf') { const p = pfById(v); return p && !p.job; }
  if (k === 'cup') { const c = cupById(v); return c && !c.job && !W.pits.some(p => p.job && p.job.cup === c.id) && !W.pfs.some(p => p.job && p.job.k === 'brew' && p.job.cup === c.id); }
  if (k === 'pit') { const p = pitById(v); return p && !p.job; }
  if (k === 'stack') return DRINKS.some(d => d.cup === v && d.lvl <= S.lvl);
  return true;
}
function dragArt(it) {
  const [k, v] = it.split(':');
  if (k === 'pf') return pfSVG(pfById(v), 0, 0, 1.25);
  if (k === 'cup') { const c = cupById(v); return drawCup(c.drink, 0, 20, 52); }
  if (k === 'stack') { const d = newDrink(); d.cup = v; return drawCup(d, 0, 20, 48); }
  if (k === 'pit') return pitcherSVG(pitById(v), 0, 22);
  if (k === 'milk') return `<path d="M-11 20 v-30 l5 -8 h12 l5 8 v30z" fill="${MILKS[v].color}" stroke="#b9ad98" transform="rotate(-25)"/>`;
  if (k === 'syr') return `<g transform="rotate(-30)"><rect x="-9" y="-16" width="18" height="34" rx="4" fill="${SYRUPS[v].color}" stroke="#333"/><rect x="-3" y="-26" width="6" height="10" fill="#333"/></g>`;
  if (k === 'top') return `<g transform="rotate(150)"><rect x="-9" y="-15" width="18" height="30" rx="5" fill="#e8e8ee" stroke="#999"/><rect x="-9" y="-21" width="18" height="8" rx="3" fill="${TOPPINGS[v].color}"/></g>`;
  if (k === 'ice') return `<g><path d="M-14 -6 h22 l6 8 h-28z" fill="#c9d3d9"/>${[0, 1, 2].map(i => `<rect x="${-12 + i * 8}" y="-12" width="7" height="7" rx="2" fill="#fff"/>`).join('')}</g>`;
  if (k === 'icecream') return '<circle r="11" fill="#fbf1d6" stroke="#d9c79c"/>';
  if (k === 'whip') return '<g transform="rotate(160)"><rect x="-8" y="-22" width="16" height="44" rx="6" fill="#e8e8f0" stroke="#999"/></g>';
  return '';
}
function freeSlot() { for (let i = 0; i < SLOTS.length; i++) if (!cupAt('slot', i)) return i; return -1; }
function dropTargets(it) {
  const [k, v] = it.split(':'), T = [];
  const add = (key, r = 40) => { const p = keyPos(key); if (p) T.push({ key, x: p[0], y: p[1], r }); };
  const cupSpots = () => { SLOTS.forEach((x, i) => { if (!cupAt('slot', i)) add('slot:' + i, 38); }); groupXs().forEach((x, i) => { if (!cupAt('tray', i)) add('tray:' + i, 26); }); if (!cupAt('water')) add('water', 24); };
  if (k === 'stack') cupSpots();
  if (k === 'cup') { cupSpots(); G.guests.filter(g => g.state === 'waiting').forEach(g => add('guest:' + g.id, 50)); add('knock', 30); }
  if (k === 'pf') { const p = pfById(v);
    if (!pfAt({ k: 'grinder' }) && p.st === 'empty') add('grind', 40);
    if (!pfAt({ k: 'tamp' }) && p.st === 'dosed') add('tamp', 34);
    groupXs().forEach((x, i) => { if (!pfAt({ k: 'group', i })) add('group:' + i, 28); });
    if (p.st !== 'empty') add('knock', 32); }
  if (k === 'pit') { const p = pitById(v);
    if (p.milk && !p.milk.steamed) wandXs().forEach((x, i) => { if (!pitAt('wand', i)) add('wand:' + i, 34); });
    if (p.milk) W.cups.forEach(c => add('cup:' + c.id, 34));
    for (let i = 0; i < pitcherCount(); i++) if (!pitAt('rest', i)) add('rest:' + i, 30);
    if (p.milk) add('knock', 30); }
  if (k === 'milk') { W.pits.filter(p => !p.milk && !p.job).forEach(p => add('pit:' + p.id, 34)); W.cups.forEach(c => add('cup:' + c.id, 32)); }
  if (['syr', 'top', 'ice', 'icecream', 'whip'].includes(k)) W.cups.forEach(c => add('cup:' + c.id, 34));
  return T;
}
function nearestTarget(it, x, y) {
  let best = null, bd = 1e9;
  for (const t of dropTargets(it)) { const d = Math.hypot(t.x - x, t.y - y); if (d < t.r && d < bd) { bd = d; best = t; } }
  return best;
}

// ---------------- Actions ----------------
function placeCup(c, key) {
  const [k, v] = key.split(':');
  c.loc = k === 'water' ? { k: 'water' } : { k, i: +v };
  SFX.play(CUPS[c.drink.cup].glass ? 'glass' : 'cup'); W.sel = c;
  if (k === 'water' && autoMachines()) startWater(c);
  if (k === 'tray' && autoMachines()) { const p = pfAt({ k: 'group', i: +v }); if (p && p.st === 'tamped' && !p.job) startBrew(+v); }
}
const autoMachines = () => mode() === 'easy' || G.tutorial;
function newCup(type, key) {
  const d = newDrink(); d.cup = type;
  const c = { id: 'c' + W.nid++, drink: d, loc: null, job: null, forId: null };
  const open = G.guests.filter(g => g.state === 'waiting' && !cupFor(g));
  const o = open.find(g => g.id === G.focusId && g.spec.cup === type) || open.find(g => g.spec.cup === type) || null;
  if (o) c.forId = o.id;
  W.cups.push(c); placeCup(c, key);
  if (!o && open.length) toast(`Nobody is waiting for a ${CUPS[type].name.toLowerCase()}. Check the order bubbles.`, 'warn');
  return c;
}
function dropOn(it, key) {
  const [k, v] = it.split(':'), [tk, tv] = key.split(':');
  if (k === 'stack') { newCup(v, key); return; }
  if (k === 'cup') {
    const c = cupById(v);
    if (tk === 'guest') { serveCup(c, G.guests.find(g => g.id === +tv)); return; }
    if (tk === 'knock') { W.cups = W.cups.filter(x => x !== c); if (W.sel === c) W.sel = null; SFX.play('clank'); toast('Cup thrown out'); return; }
    placeCup(c, key); return;
  }
  if (k === 'pf') {
    const p = pfById(v);
    if (tk === 'grind') { p.loc = { k: 'grinder' }; SFX.play('click'); if (autoMachines()) startGrind(p); return; }
    if (tk === 'tamp') { p.loc = { k: 'tamp' }; SFX.play('click'); return; }
    if (tk === 'group') { p.loc = { k: 'group', i: +tv }; SFX.play('lock'); if (autoMachines() && p.st === 'tamped' && cupAt('tray', +tv)) startBrew(+tv); return; }
    if (tk === 'knock') { const back = groupXs().findIndex((x, i) => !pfAt({ k: 'group', i })); p.st = 'empty'; p.prep = null; p.loc = back >= 0 ? { k: 'group', i: back } : { k: 'grinder' }; SFX.play('knock'); return; }
  }
  if (k === 'pit') {
    const p = pitById(v);
    if (tk === 'wand') { p.loc = { k: 'wand', i: +tv }; SFX.play('click'); if (autoMachines()) startSteam(p); return; }
    if (tk === 'cup') { pourInto(p, cupById(tv)); return; }
    if (tk === 'rest') { p.loc = { k: 'rest', i: +tv }; SFX.play('click'); return; }
    if (tk === 'knock') { p.milk = null; SFX.play('pour'); toast('Milk poured out'); return; }
  }
  if (k === 'milk') {
    if (tk === 'pit') { const p = pitById(tv); p.milk = { type: v, ml: 300, foam: 0, temp: 5, steamed: false, cold: true }; SFX.play('pour'); return; }
    if (tk === 'cup') { coldMilk(cupById(tv), v); return; }
  }
  const c = tk === 'cup' && cupById(tv);
  if (!c) return;
  W.sel = c;
  if (k === 'syr') addPump(c, v);
  if (k === 'top') { if (!c.drink.toppings.includes(v)) c.drink.toppings.push(v); SFX.play('shake'); }
  if (k === 'whip') { c.drink.whip = true; SFX.play('whip'); }
  if (k === 'ice') { if (!c.drink.ice) { c.drink.ice = true; if (c.drink.layers.length) c.drink.iceLate = true; c.drink.layers.unshift({ k: 'ice', ml: 60, color: 'rgba(220,240,250,.55)' }); } SFX.play('ice'); }
  if (k === 'icecream') { if (!c.drink.iceCream) { c.drink.iceCream = true; c.drink.layers.unshift({ k: 'icecream', ml: 70, color: '#fbf1d6' }); } SFX.play('scoop'); }
}
function addPump(c, k) {
  const d = c.drink; d.pumps[k] = (d.pumps[k] || 0) + 1;
  if (d.shot) d.syrupAfterShot = true;
  const l = d.layers.find(l => l.k === 'syr-' + k); if (l) l.ml += PUMP_ML; else d.layers.push({ k: 'syr-' + k, ml: PUMP_ML, color: SYRUPS[k].color });
  SFX.play('pump'); const [x, y] = cupPos(c); addFloat(x, y - 50, `${SYRUPS[k].name} ×${d.pumps[k]}`, '#fff', 11);
}
function tapIt(it) {
  const [k, v] = it.split(':');
  if (k === 'guest') { const g = G.guests.find(g => g.id === +v); if (g && g.state === 'waiting') { G.focusId = g.id; SFX.play('tap'); showRecipe(g); } return; }
  if (k === 'grinder') { const p = pfAt({ k: 'grinder' }); if (!p) { toast('Drag an empty portafilter under the grinder first'); return; } if (p.st === 'empty' && !p.job) startGrind(p); return; }
  if (k === 'tamper' || (k === 'pf' && pfById(v) && pfById(v).loc.k === 'tamp')) { const p = pfAt({ k: 'tamp' }); if (!p) { toast('Put the dosed portafilter on the tamping mat first'); return; } if (p.st === 'dosed' && !p.job) startTamp(p); return; }
  if (k === 'brew') { startBrew(+v); return; }
  if (k === 'pf') { const p = pfById(v); if (p.loc.k === 'group') startBrew(p.loc.i); else if (p.loc.k === 'grinder') tapIt('grinder'); return; }
  if (k === 'wand') { const p = pitAt('wand', +v); if (!p) { toast('Drag a pitcher of milk to the steam wand'); return; } if (!p.milk.steamed && !p.job) startSteam(p); return; }
  if (k === 'water') { const c = cupAt('water'); if (!c) { toast('Put a cup under the hot water spout first'); return; } if (!c.job) startWater(c); return; }
  if (k === 'cup') { W.sel = cupById(v); SFX.play('tap'); const o = orderOf(W.sel); if (o) showRecipe(o); return; }
  if (k === 'stack') { const i = freeSlot(); if (i < 0) { toast('Your counter is full'); return; } if (canPick(it)) newCup(v, 'slot:' + i); return; }
  if (k === 'syr' || k === 'top' || k === 'whip' || k === 'ice' || k === 'icecream') {
    const c = W.sel && W.cups.includes(W.sel) ? W.sel : null;
    if (!c) { toast('Tap a cup first, or drag this onto a cup'); return; }
    dropOn(it, 'cup:' + c.id); return;
  }
  if (k === 'milk') { const p = W.pits.find(p => !p.milk && !p.job); if (p) dropOn(it, 'pit:' + p.id); else toast('Every pitcher has milk in it. Pour or empty one first.'); return; }
  if (k === 'knock') toast('Drag a used portafilter here to knock out the puck');
  if (k === 'machine') openMachine();
}
let recipeUntil = 0;
function showRecipe(g) {
  recipeUntil = G.t + 5;
  $('hintText').innerHTML = `<b>${g.name}: ${g.spec.name}</b> · ${mode() === 'pro' ? (g.spec.mods.join(' · ') || 'Classic recipe') : specLine(g.spec)}`;
  $('hint').className = 'recipe';
}

// ---------------- Machines that run by themselves ----------------
function startGrind(p) {
  p.job = { k: 'grind', t: 0, dur: [3.2, 2.3, 1.6][tier('grinder')], h: SFX.loop('grind') };
}
function startTamp(p) { p.job = { k: 'tamp', t: 0, dur: [1.2, 1, 0.8][tier('dist')] * (tier('tamper') ? 0.85 : 1) }; SFX.play('tamp'); }
function startBrew(i) {
  const p = pfAt({ k: 'group', i });
  if (!p) { toast('Lock a tamped portafilter into this group first'); return; }
  if (p.job) return;
  if (p.st === 'used') { toast('That puck is used. Knock it out and grind fresh coffee.', 'warn'); return; }
  if (p.st !== 'tamped') { toast(p.st === 'empty' ? 'The portafilter is empty. Grind and tamp first.' : 'Tamp the coffee before you brew'); return; }
  const c = cupAt('tray', i);
  if (!c) { toast('Slide a cup under the group first'); return; }
  const o = orderOf(c), sh = (o && o.spec.shot) || 'double';
  p.job = { k: 'brew', t: 0, dur: [9.5, 8.5, 8, 7.5][tier('machine')] * (sh === 'lungo' ? 1.3 : sh === 'ristretto' ? 0.7 : 1), cup: c.id, shot: sh, h: SFX.loop('brew') };
  SFX.play('lock');
  p.job.layer = { k: 'shot', ml: 0, color: c.drink.milk ? '#6b3d20' : '#3b2014' };
  c.drink.layers.push(p.job.layer);
}
function startSteam(p) {
  if (!p.milk || p.milk.steamed || p.job) return;
  const go = foam => {
    const ml = p.milk.ml;
    p.job = { k: 'steam', t: 0, dur: [7, 6, 5.5, 5][tier('machine')], foam, temp: 60, h: SFX.loop('steam') };
    p.job.h.set({ mode: 'stretch', temp: 10 });
  };
  if (autoMachines() || mode() === 'barista' && false) { go(foamTarget()); return; }
  openFoamChoice(go);
}
function foamTarget() {
  for (const g of G.guests.filter(g => g.state === 'waiting').sort((a, b) => a.bornAt - b.bornAt)) { const c = cupFor(g); if (g.spec.milk && !g.spec.cold && !(c && c.drink.milk)) return g.spec.foam; }
  return 'med';
}
function startWater(c) {
  if (c.job) return;
  const o = orderOf(c), ml = (o && o.spec.water) || 120;
  c.job = { k: 'water', t: 0, dur: 2.2, ml, h: SFX.loop('water') };
  if (!c.drink.shot) c.drink.waterBeforeShot = true;
  c.job.layer = { k: 'water', ml: 0, color: c.drink.shot ? '#5a3522' : '#a8c6d0' }; c.drink.layers.push(c.job.layer);
}
function pourInto(p, c) {
  if (!p.milk || !c) return;
  if (!p.milk.steamed && !p.milk.cold) return;
  if (p.milk.cold && !p.milk.steamed) { coldMilk(c, p.milk.type, true); p.milk = null; return; }
  const [x] = cupPos(c);
  p.job = { k: 'pour', t: 0, dur: 1.6, cup: c.id, h: SFX.loop('pour') };
  W.sel = c;
}
function coldMilk(c, type, fromPitcher) {
  if (!c || c.drink.milk) { toast('This cup already has milk'); return; }
  const o = orderOf(c), ml = o && o.spec.milk ? o.spec.milk : Math.round(CUPS[c.drink.cup].ml * 0.5);
  c.drink.milk = { type, ml, temp: 5, foam: 0, silky: 1, cold: true };
  c.drink.layers.push({ k: 'milk', ml, color: MILKS[type].color });
  if (c.drink.shot) c.drink.shotAfterMilk = false;
  SFX.play('pour'); W.sel = c;
}
function finishPour(p) {
  const c = cupById(p.job.cup); if (!c) { p.milk = null; return; }
  const d = c.drink, m = p.milk, o = orderOf(c), s = o ? o.spec : null;
  const ml = s && s.milk ? s.milk : Math.max(20, Math.round(CUPS[d.cup].ml - volume(d)) * 0.85);
  const wait = G.t - m.at, win = [20, 26, 40][tier('thermo')], stale = wait > win;
  d.milk = { type: m.type, ml, temp: m.temp - Math.max(0, wait - 8) * 0.4, foam: m.foam * (stale ? 0.6 : 1), silky: stale ? 0.3 : 1, cold: false, waited: wait };
  d.layers.push({ k: 'milk', ml, color: d.shot ? '#d7b48c' : MILKS[m.type].color });
  if (d.shotAt != null && G.t - d.shotAt > 28) d.staleShot = true;
  const artOk = s ? s.artOk : ['cap', 'latte', 'tulip', 'glass'].includes(d.cup);
  if (artOk && d.shot && m.foam > 8) {
    const pat = (s && s.art) || 'heart';
    const F = s ? FOAMS[s.foam].range : [18, 28], fit = m.foam >= F[0] - 3 && m.foam <= F[1] + 3 ? 0.1 : -0.1;
    d.art = { pattern: pat, score: clamp(0.72 + [0, 0.08, 0.15][tier('pitcher')] + fit + (stale ? -0.3 : 0) + rnd(-0.06, 0.06) - (pat === 'rosetta' ? 0.04 : pat === 'tulip' ? 0.02 : 0), 0.1, 1) };
  }
  p.milk = null;
  SFX.play(d.art && d.art.score >= 0.8 ? 'sparkle' : 'glass');
  if (d.art) { const [x, y] = cupPos(c); addFloat(x, y - 56, `${LATTE_ART[d.art.pattern].name} ${Math.round(d.art.score * 100)}%`, '#fff', 12); }
}
function tickJobs(dt) {
  let changed = false;
  for (const p of W.pfs) {
    const j = p.job; if (!j) continue; j.t += dt;
    if (j.k === 'brew') { const c = cupById(j.cup), T = SHOTS[j.shot], f = clamp(j.t / j.dur, 0, 1); j.layer.ml = Math.max(0, (f - 0.2) / 0.8) * (T.yield[0] + T.yield[1]) / 2; if (j.h) j.h.set(f > 0.2 ? 0.8 : 0.1); if (!c) { if (j.h) j.h.stop(); p.job = null; p.st = 'used'; continue; } }
    if (j.t < j.dur) continue;
    if (j.h) j.h.stop(); p.job = null; changed = true;
    if (j.k === 'grind') { const t = tier('grinder'); p.st = 'dosed'; p.prep = { dose: 18 + rnd(-1, 1) * [0.7, 0.35, 0.05][t] }; SFX.play('click'); if (autoMachines() && !pfAt({ k: 'tamp' }) && G.tutorial === false && false) {} }
    if (j.k === 'tamp') { p.st = 'tamped'; Object.assign(p.prep = p.prep || { dose: 18 }, { dist: [0.86, 0.95, 1][tier('dist')] + rnd(-0.05, 0.04), tamp: tier('tamper') ? 15 : rnd(12.5, 17.5) }); SFX.play('knock'); }
    if (j.k === 'brew') {
      const c = cupById(j.cup), T = SHOTS[j.shot], v = [2.2, 1.2, 0.5][tier('scale')], pr = p.prep || { dose: 18, dist: 0.9, tamp: 15 };
      const channel = pr.dist < 0.83 && Math.random() < 0.5;
      const y = (T.yield[0] + T.yield[1]) / 2 + rnd(-1, 1) * v, tm = (T.time[0] + T.time[1]) / 2 + rnd(-1, 1) * v * 1.5 - (channel ? 4 : 0);
      c.drink.shot = { yield: y, time: tm, dose: pr.dose, tamp: pr.tamp, dist: pr.dist, channel }; j.layer.ml = y;
      c.drink.shotAt = G.t; if (c.drink.milk) c.drink.shotAfterMilk = true;
      p.st = 'used'; SFX.play('click');
    }
  }
  for (const p of W.pits) {
    const j = p.job; if (!j) continue; j.t += dt;
    if (j.k === 'steam' && j.h) j.h.set({ mode: j.t / j.dur < 0.4 ? 'stretch' : 'texture', temp: 10 + j.t / j.dur * 52 });
    if (j.t < j.dur) continue;
    if (j.h) j.h.stop(); changed = true;
    if (j.k === 'steam') { const F = FOAMS[j.foam].range, tv = [4, 2, 1][tier('thermo')], m = p.milk;
      p.job = null; p.milk = { type: m.type, ml: m.ml, foam: (F[0] + F[1]) / 2 + rnd(-1, 1) * 2 * (MILKS[m.type].foamy || 1), temp: 60 + rnd(-1, 1) * tv, steamed: true, cold: false, at: G.t, foamKind: j.foam }; SFX.play('click'); }
    else if (j.k === 'pour') { finishPour(p); p.job = null; const back = [...Array(pitcherCount()).keys()].find(i => !pitAt('rest', i)); if (p.loc.k === 'wand' && back != null) p.loc = { k: 'rest', i: back }; }
  }
  for (const c of W.cups) {
    const j = c.job; if (!j) continue; j.t += dt;
    if (j.k === 'water') j.layer.ml = clamp(j.t / j.dur, 0, 1) * j.ml;
    if (j.t < j.dur) continue;
    if (j.h) j.h.stop(); c.job = null; c.drink.water = j.ml; changed = true;
  }
  return changed;
}
function pumpsOk(s, d) { const ks = new Set([...Object.keys(s.pumps), ...Object.keys(d.pumps)]); for (const k of ks) if ((s.pumps[k] || 0) !== (d.pumps[k] || 0)) return false; return true; }
function topsOk(s, d) { return s.toppings.every(k => d.toppings.includes(k)); }

// ---------------- Guests ----------------
function spawnGuest(spec, opts = {}) {
  const lv = S.lvl;
  const types = Object.entries(GUEST_TYPES).filter(([k, t]) => !t.lvl || t.lvl <= lv);
  let r = Math.random() * types.reduce((a, [, t]) => a + t.w, 0), type = 'regular';
  for (const [k, t] of types) { r -= t.w; if (r <= 0) { type = k; break; } }
  spec = spec || genSpec(lv);
  const used = G.guests.filter(g => g.state !== 'leaving').map(g => g.slot); let slot = 0; while (used.includes(slot)) slot++;
  const steps = buildSteps(spec).length;
  const maxP = (70 + steps * 16 + (spec.art ? 10 : 0)) * GUEST_TYPES[type].patience * (1 + 0.1 * tier('decor')) * (mode() === 'easy' ? 1.5 : 1);
  const g = { id: G.nextId++, name: opts.name || pick(NAMES), type: opts.type || type, spec, patience: maxP, maxP, slot, state: 'walking', bornAt: G.t, rush: isRush(), drink: newDrink(),
    look: { skin: pick(SKINS), hair: pick(HAIRS), style: Math.floor(Math.random() * 6), shirt: pick(SHIRTS), acc: Math.floor(Math.random() * 6), hat: pick(SHIRTS) } };
  if (G.practice || G.tutorial) g.type = 'regular';
  G.guests.push(g); SFX.play('door');
  return g;
}
function removeGuest(g, how) {
  g.state = 'leaving'; g.left = how; g.leftAt = G.t;
  for (const c of W.cups) if (c.forId === g.id) c.forId = null;
  if (G.focusId === g.id) G.focusId = null;
}
function isRush() { const f = G.t / G.dur; return G.running && !G.practice && !G.tutorial && f > 0.35 && f < 0.65; }
function walkout(g) {
  if (G.practice || G.tutorial) return;
  G.res.walkouts++; S.stats.walkouts++; S.rep = clamp(S.rep * 0.9 + 0.4, 0, 5);
  g.mood = 0; SFX.play('walkout'); toast(`${g.name} got tired of waiting and left`, 'warn');
  G.res.xp -= 12; addXp(-12); G.combo = 0;
  removeGuest(g, 'walkout');
}
function serveCup(c, g) {
  if (!g || g.state !== 'waiting') return;
  W.cups = W.cups.filter(x => x !== c); if (W.sel === c) W.sel = null;
  SFX.play('bell');
  const ev = evaluate(g, c.drink), sp = clamp(g.patience / g.maxP, 0, 1), T = GUEST_TYPES[g.type], mul = MODES[mode()].pay;
  const combo = !G.practice && !G.tutorial && G.t - (G.lastServe || -99) < 12 ? (G.combo || 1) + 1 : 1; G.combo = combo; G.lastServe = G.t;
  let coins = 0, tip = 0, xp = 0;
  if (!G.practice && !G.tutorial) {
    coins = Math.round(g.spec.price * (0.6 + ev.q * 0.8) * mul);
    tip = Math.round(g.spec.price * ev.q * ev.q * sp * T.tip * (tier('tipjar') ? 1.2 : 1) * mul);
    if (tier('pastry') && ev.stars >= 4) coins += 2;
    const points = Math.round((ev.q * 100 + sp * 40 + (c.drink.art ? c.drink.art.score * 30 : 0)) * mul);
    xp = [0, -8, 1, 6, 10, 14][ev.stars] + (c.drink.art && c.drink.art.score > 0.8 ? 3 : 0);
    if (combo >= 2) { const b = (combo - 1) * 4; coins += b; G.res.combos = Math.max(G.res.combos || 0, combo); addFloat(guestXs()[g.slot], 40, `Combo ×${combo}`, '#b9a6ff', 16); SFX.play('combo'); }
    const R = G.res; R.served++; R.stars.push(ev.stars); R.coins += coins + tip; R.tips += tip; R.points += points; R.xp += xp; if (g.rush) R.rush++;
    S.coins += coins + tip; S.rep = clamp(S.rep * 0.9 + ev.stars * 0.1, 0, 5);
    S.stats.served++; if (ev.stars === 5) S.stats.five++; S.stats.drinks[g.spec.id] = (S.stats.drinks[g.spec.id] || 0) + 1;
    if (c.drink.art) S.stats.bestArt = Math.max(S.stats.bestArt, c.drink.art.score);
    questEvent('drink', g.spec.id); if (ev.stars === 5) questEvent('five');
    if (g.shotScore >= 0.9) questEvent('shot'); if (g.milkScore >= 0.9) questEvent('milk');
    if (c.drink.art && c.drink.art.score >= 0.75) questEvent('art');
    if (c.drink.milk && PLANT_MILKS.includes(c.drink.milk.type)) questEvent('plant');
    if (g.rush) questEvent('rush');
    addXp(xp); addFloat(guestXs()[g.slot], 64, `+${coins + tip}`, '#f2b632', 18);
    setTimeout(() => SFX.play(ev.stars >= 3 ? 'coin' : 'fail'), 300);
  }
  addFloat(guestXs()[g.slot], 20, '★'.repeat(ev.stars), '#f2b632', 18);
  g.mood = ev.stars >= 4 ? 2 : ev.stars >= 3 ? 1 : 0;
  const words = ['', 'Not quite', 'Could be better', 'Good drink', 'Great drink!', 'Perfect cup!'];
  const worst = ev.items.filter(i => i.s < 0.85).sort((a, b) => a.s - b.s)[0];
  if (!G.practice && !G.tutorial) toast(`${g.name}: ${words[ev.stars]}${worst ? ' · ' + worst.label + ': ' + worst.note : ''}`, ev.stars <= 2 ? 'warn' : ev.stars >= 4 ? 'good' : '');
  removeGuest(g, 'served');
  if (G.tutorial) { tutorialDone(ev); return; }
  if (G.practice) { setTimeout(() => showResult(g, ev), 600); return; }
  updateTop(); save();
}
function showResult(g, ev) {
  const words = ['', 'Not quite', 'Could be better', 'Good drink', 'Great drink!', 'Perfect cup!'];
  openSheet(`<h2>${words[ev.stars]}</h2><p class="note">${g.spec.name} · quality ${Math.round(ev.q * 100)}%</p>${starRow(ev.stars)}${checkList(ev.items)}
    <button class="big" id="resOk">Back to recipes</button>`, true);
  $('resOk').onclick = () => { closeSheet(); endPractice(); openRecipes(); };
}

// ---------------- Foam choice (Barista and Pro) ----------------
function openFoamChoice(go) {
  const box = $('choiceBox');
  box.innerHTML = `<div class="choice"><b>How much foam?</b><small class="note">Thin for flat whites and cortados, silky for lattes, thick for cappuccinos, a dollop for macchiatos.</small>
    <div class="pair">${['thin', 'med', 'thick', 'dollop'].map(k => `<button class="big warm" data-f="${k}">${FOAMS[k].name}</button>`).join('')}</div><button class="big red" id="fNo">Cancel</button></div>`;
  box.hidden = false;
  box.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { box.hidden = true; go(b.dataset.f); });
  $('fNo').onclick = () => { box.hidden = true; };
}

// ---------------- Hints: what to drag where ----------------
function waitingOrders() { return G.guests.filter(g => g.state === 'waiting').sort((a, b) => (a.id === G.focusId ? -1 : 0) - (b.id === G.focusId ? -1 : 0) || a.bornAt - b.bornAt); }
function milkSteps(g, c, why = '') {
  const s = g.spec;
  const ready = W.pits.find(p => p.milk && p.milk.steamed && !p.job && G.t - p.milk.at < [20, 26, 40][tier('thermo')]);
  if (ready) return c ? { text: `Pour the steamed milk: drag the pitcher onto ${g.name}'s cup`, from: 'pit:' + ready.id, to: 'cup:' + c.id } : null;
  const steaming = W.pits.find(p => p.job && p.job.k === 'steam');
  if (steaming) return { wait: true, text: 'The milk is steaming…' };
  const stale = W.pits.find(p => p.milk && p.milk.steamed && !p.job);
  if (stale) return { text: 'That milk waited too long and separated. Pour it out in the knock box.', from: 'pit:' + stale.id, to: 'knock' };
  const onWand = W.pits.find(p => p.loc.k === 'wand' && p.milk && !p.milk.steamed);
  if (onWand) return { text: `Tap the steam wand to steam the milk to 60 °C${why}`, from: 'wand:' + onWand.loc.i };
  const wrong = W.pits.find(p => p.milk && !p.milk.steamed && p.milk.type !== s.milkType && !W.pits.some(q => q !== p && !q.milk));
  if (wrong) return { text: 'That pitcher has the wrong milk. Pour it out.', from: 'pit:' + wrong.id, to: 'knock' };
  const filled = W.pits.find(p => p.milk && !p.milk.steamed && p.milk.type === s.milkType);
  const freeWand = wandXs().findIndex((x, i) => !pitAt('wand', i));
  if (filled && freeWand >= 0) return { text: `Hang the pitcher on the steam wand${why}`, from: 'pit:' + filled.id, to: 'wand:' + freeWand };
  const empty = W.pits.find(p => !p.milk && !p.job);
  if (empty) return { text: `Fill a pitcher with ${MILKS[s.milkType].name.toLowerCase()}${why}`, from: 'milk:' + s.milkType, to: 'pit:' + empty.id };
  return { wait: true, text: 'Waiting for a free pitcher…' };
}
function shotSteps(g, c) {
  const pfs = W.pfs;
  if (c.loc.k !== 'tray') {
    const ready = groupXs().findIndex((x, i) => !cupAt('tray', i) && pfAt({ k: 'group', i }) && pfAt({ k: 'group', i }).st === 'tamped');
    const free = ready >= 0 ? ready : groupXs().findIndex((x, i) => !cupAt('tray', i) && !(pfAt({ k: 'group', i }) && pfAt({ k: 'group', i }).job));
    if (free >= 0 && (ready >= 0 || pfs.some(p => p.st === 'tamped' || p.st === 'dosed' || (p.job && p.job.k !== 'brew')))) return { text: `Slide ${g.name}'s cup under the group head`, from: 'cup:' + c.id, to: 'tray:' + free };
  }
  const gi = c.loc.k === 'tray' ? c.loc.i : -1;
  const inG = gi >= 0 ? pfAt({ k: 'group', i: gi }) : null;
  if (inG && inG.job && inG.job.k === 'brew') return { wait: true, text: 'The shot is pulling…' };
  if (inG && inG.st === 'tamped') return { text: 'Tap the brew button to pull the shot', from: 'brew:' + gi, fromR: 16 };
  const tamped = pfs.find(p => p.st === 'tamped' && p.loc.k !== 'group');
  if (tamped) { const tg = gi >= 0 && !inG ? gi : groupXs().findIndex((x, i) => !pfAt({ k: 'group', i })); if (tg >= 0) return { text: 'Lock the portafilter into the group head', from: 'pf:' + tamped.id, to: 'group:' + tg }; }
  const onMat = pfAt({ k: 'tamp' });
  if (onMat && onMat.job) return { wait: true, text: 'Tamping…' };
  if (onMat && onMat.st === 'dosed') return { text: 'Tap the tamper to press the coffee flat (15 kg)', from: 'tamper', fromR: 22 };
  const onG = pfAt({ k: 'grinder' });
  if (onG && onG.job) return { wait: true, text: 'The grinder is dosing 18 g…' };
  if (onG && onG.st === 'dosed' && !onMat) return { text: 'Drag the dosed portafilter to the tamping mat', from: 'pf:' + onG.id, to: 'tamp' };
  if (onG && onG.st === 'empty') return { text: 'Tap the grinder to dose 18 g of coffee', from: 'grinder', fromR: 30 };
  if (inG && inG.st === 'used') return { text: 'Knock out the used puck', from: 'pf:' + inG.id, to: 'knock' };
  if (!onG) {
    const empty = (inG && inG.st === 'empty' && !inG.job) ? inG : pfs.find(p => p.st === 'empty' && !p.job);
    if (empty) return { text: 'Drag an empty portafilter under the grinder', from: 'pf:' + empty.id, to: 'grind' };
    const used = pfs.find(p => p.st === 'used' && !p.job);
    if (used) return { text: 'Knock out the used puck so you can grind fresh coffee', from: 'pf:' + used.id, to: 'knock' };
  }
  return { wait: true, text: 'Every portafilter is busy…' };
}
function planFor(g) {
  const s = g.spec, c = cupFor(g);
  if (!c) { const i = freeSlot(); return i >= 0 ? { text: `Drag ${/^[aeiou]/i.test(CUPS[s.cup].name) ? 'an' : 'a'} ${CUPS[s.cup].name.toLowerCase()} (${CUPS[s.cup].size}) onto your counter for ${g.name}`, from: 'stack:' + s.cup, to: 'slot:' + i } : { wait: true, text: 'Your counter is full. Serve or throw out a cup.' }; }
  const d = c.drink;
  if (s.ice && !d.ice) return { text: 'Scoop ice into the glass first', from: 'ice', to: 'cup:' + c.id };
  if (s.iceCream && !d.iceCream) return { text: 'Add a scoop of gelato', from: 'icecream', to: 'cup:' + c.id };
  for (const [k, n] of Object.entries(s.pumps)) if ((d.pumps[k] || 0) < n) return { text: `Syrup goes in before the shot: ${SYRUPS[k].name.toLowerCase()} ${(d.pumps[k] || 0)} of ${n} pumps`, from: 'syr:' + k, to: 'cup:' + c.id };
  if (s.water && s.waterFirst && !d.water) return waterSteps(c, ' first, so the crema stays on top');
  if (s.cold && s.milk && !d.milk) return { text: `Pour cold ${MILKS[s.milkType].name.toLowerCase()} over the ice`, from: 'milk:' + s.milkType, to: 'cup:' + c.id };
  if (s.shotLast && s.milk && !d.milk) return milkSteps(g, c, ' (milk first for this one)');
  if (s.shot && !d.shot) {
    const sp = shotSteps(g, c);
    if (sp.wait && s.milk && !s.cold && !d.milk) { const mp = milkSteps(g, null, ' while the shot is going'); if (mp && !mp.wait) return mp; }
    return sp;
  }
  if (s.water && !s.waterFirst && !d.water) return waterSteps(c, '');
  if (s.milk && !s.cold && !d.milk) return milkSteps(g, c);
  if (s.whip && !d.whip) return { text: 'Top it with whipped cream', from: 'whip', to: 'cup:' + c.id };
  for (const k of s.toppings) if (!d.toppings.includes(k)) return { text: `Finish with ${TOPPINGS[k].name.toLowerCase()}`, from: 'top:' + k, to: 'cup:' + c.id };
  return { text: `${g.name}'s ${s.name.toLowerCase()} is ready. Drag it to ${g.name}!`, from: 'cup:' + c.id, to: 'guest:' + g.id, urgent: true };
}
function waterSteps(c, why) {
  if (c.job) return { wait: true, text: 'Pouring hot water…' };
  if (c.loc.k !== 'water') return cupAt('water') ? { wait: true, text: 'The water spout is busy…' } : { text: `Put the cup under the hot water spout${why}`, from: 'cup:' + c.id, to: 'water' };
  return { text: 'Tap the hot water spout', from: 'water', fromR: 20 };
}
function nextHint() {
  if (!G.running) return { text: S.tutDone ? 'The café is closed.' : 'Learn the bar in a short guided latte.' };
  const os = waitingOrders();
  if (!os.length) return { text: G.tutorial ? 'Your first guest is coming in…' : 'Waiting for the next guest…' };
  let firstWait = null;
  for (const g of os) { const p = planFor(g); if (!p.wait) return Object.assign(p, { g }); if (!firstWait) firstWait = Object.assign(p, { g }); }
  return firstWait;
}
let hintKey = '';
function applyHint() {
  const go = $('goBtn'); if (go) { go.hidden = G.running; go.textContent = S.tutDone ? 'Open the café' : 'Start the tutorial'; }
  const m = mode(), h = nextHint();
  if (G.t < recipeUntil && G.running) { if (h) h.show = m === 'easy' || G.tutorial; curHint = m === 'pro' && !G.tutorial ? null : h; return; }
  if (h) h.show = m === 'easy' || G.tutorial;
  curHint = m === 'pro' && !G.tutorial && G.running ? null : h;
  const text = curHint ? (G.tutorial && curHint.from ? tutWhy(curHint) : curHint.text) : '';
  if (text !== hintKey) { hintKey = text; $('hintText').textContent = text; }
  $('hint').className = curHint && curHint.urgent ? 'urgent' : G.tutorial ? 'tut' : '';
}
const TUT_WHY = {
  stack: 'Every drink starts with the right cup.', grind: 'Baristas grind fresh for every shot.', grinder: '18 g of coffee goes into the portafilter.',
  tamp: 'Tamping makes a flat, even bed.', tamper: 'Even pressure means water flows evenly through the coffee.', group: 'Lock it in tight.',
  brew: 'A double shot: about 36 g of espresso in 28 seconds.', tray: 'The shot pours straight into the cup.', milk: 'Steam only what you need.',
  wand: 'Real baristas steam while the shot pulls, so both finish together.', pit: '', guest: 'Serve it while it is hot!'
};
function tutWhy(h) { const base = (h.to || h.from).split(':')[0], k = h.from.split(':')[0]; const extra = TUT_WHY[base] || TUT_WHY[k] || ''; return h.text + (extra ? '. ' + extra : ''); }

// ---------------- Tutorial ----------------
function startTutorial() {
  closeSheet(); resetWorld();
  Object.assign(G, { running: true, practice: false, tutorial: true, t: 0, dur: 1e9, spawnIn: 1e9, guests: [], focusId: null, ended: false, res: null, floats: [] });
  renderAll();
  const s = specFor(DRINK.latte, 20, false); s.art = 'heart';
  G.tutSpec = s; G.tutSpawnAt = 0.4;
}
function tutorialDone(ev) {
  G.tutorial = false; G.running = false; S.tutDone = true; save(); renderAll();
  openSheet(`<h2>You made a latte!</h2>${starRow(ev.stars)}
    <p>That's the real workflow with your own hands: cup, grind, tamp, lock in and pull the shot, steam the milk while it pulls, pour, serve.</p>
    <ul class="checks"><li class="g"><i>1</i><span>Machines keep running<small>The grinder, the shot and the steam wand work by themselves. Start the next drink while they run.</small></span></li>
    <li class="g"><i>2</i><span>Tap shortcuts<small>Tap a cup stack to put a cup down. Tap a cup, then tap syrups or toppings to add them.</small></span></li>
    <li class="g"><i>3</i><span>Serve fresh, serve fast<small>Shots and steamed milk lose quality if they wait. Serving back to back is a combo.</small></span></li></ul>
    <button class="big" id="tutGo">Open the café</button>`, true);
  $('tutGo').onclick = startShift;
}

// ---------------- Shift flow ----------------
function startShift() {
  SFX.init(); startAudio(); closeSheet();
  if (!S.tutDone) { startTutorial(); return; }
  resetWorld();
  Object.assign(G, { running: true, practice: false, tutorial: false, t: 0, dur: 200 + Math.min(S.lvl, 20) * 6, spawnIn: 1, guests: [], focusId: null, ended: false, floats: [], combo: 0, lastServe: -99,
    res: { served: 0, walkouts: 0, stars: [], coins: 0, tips: 0, points: 0, xp: 0, rush: 0, quests: 0, combos: 0, lvl0: S.lvl } });
  renderAll(); toast('Café is open!', 'good');
}
function startPractice(id) {
  SFX.init(); startAudio(); closeSheet(); resetWorld();
  Object.assign(G, { running: true, practice: true, tutorial: false, t: 0, dur: 1e9, spawnIn: 1e9, guests: [], focusId: null, ended: false, res: null, floats: [] });
  renderAll();
  spawnGuest(specFor(DRINK[id], S.lvl, false), { name: 'Practice' });
}
function endPractice() { G.practice = false; G.running = false; G.guests = []; resetWorld(); renderAll(); }
function endShift() {
  G.running = false; G.ended = true; resetWorld();
  const R = G.res, avg = R.stars.length ? R.stars.reduce((a, b) => a + b, 0) / R.stars.length : 0;
  if (R.walkouts === 0 && R.served > 0) questEvent('clean');
  questEvent('coins', R.coins);
  S.stats.shifts++; S.stats.bestShift = Math.max(S.stats.bestShift, R.points);
  const grade = R.served === 0 ? 'D' : avg >= 4.6 && R.walkouts === 0 ? 'S' : avg >= 4 && R.walkouts <= 1 ? 'A' : avg >= 3.2 ? 'B' : avg >= 2.4 ? 'C' : 'D';
  if (grade === 'S') S.coins += 40;
  save(); updateTop(); renderAll();
  openSheet(`<h2>Shift complete</h2><div class="grade">${grade}</div>
    <p class="note" style="text-align:center">${grade === 'S' ? 'Flawless service. +40 coin bonus.' : grade === 'A' ? 'A great shift.' : grade === 'B' ? 'Solid work. Watch the details.' : 'Tough shift. Start the machines early and keep them busy.'}</p>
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
    if (G.tutorial && G.tutSpec && G.t >= G.tutSpawnAt) { const g = spawnGuest(G.tutSpec, { name: 'Mia' }); G.tutSpec = null; G.focusId = g.id; }
    for (const g of G.guests) if (g.state === 'walking' && G.t - g.bornAt >= 0.9) g.state = 'waiting';
    if (!G.practice && !G.tutorial) {
      G.spawnIn -= dt;
      const here = G.guests.filter(g => g.state !== 'leaving').length;
      if (G.spawnIn <= 0 && G.t < G.dur) {
        if (here < capacity()) spawnGuest();
        const base = clamp(26 - S.lvl * 0.8 - (S.rep - 3) * 2, 10, 28);
        G.spawnIn = base * (mode() === 'easy' ? 1.25 : 1) * (isRush() ? 0.6 : 1) / (tier('sign') ? 1.2 : 1) * rnd(0.8, 1.2);
      }
      for (const g of G.guests) { if (g.state !== 'waiting') continue; g.patience -= dt; if (g.patience <= 0) walkout(g); }
      if (G.t >= G.dur && !G.guests.some(g => g.state !== 'leaving') && !G.ended) endShift();
    }
  }
  G.guests = G.guests.filter(g => !(g.state === 'leaving' && (!G.running || G.t - g.leftAt > 1)));
  if (W.tamping) {}
  tickJobs(dt);
  if (++frameN % 2 === 0) liveScene();
  if (frameN % 6 === 0) { applyHint(); liveClock(); if (machOpen) renderMachine(); }
}
function liveClock() {
  if (G.running && !G.practice && !G.tutorial) {
    const mins = Math.min(1, G.t / G.dur) * 240, h = 7 + Math.floor(mins / 60), m = Math.floor(mins % 60);
    $('clock').textContent = G.t >= G.dur ? 'Closing' : `${h}:${String(m).padStart(2, '0')}`; $('rushTag').hidden = !isRush();
  } else { $('clock').textContent = G.tutorial ? 'Tutorial' : G.practice ? 'Practice' : 'Closed'; $('rushTag').hidden = true; }
}

// ---------------- Bar view: everything in progress, with numbers and countdowns ----------------
function cremaLeft(c) {
  const d = c.drink, o = orderOf(c);
  if (!d.shot || d.shotAt == null) return null;
  const needsMore = o ? (o.spec.milk && !d.milk) || (o.spec.water && !d.water) : false;
  if (!needsMore) return null;
  return 28 - (G.t - d.shotAt);
}
let machOpen = false, machKey = '';
function openMachine() { machOpen = true; machKey = ''; SFX.play('click'); renderMachine(); $('machineBox').hidden = false; }
function closeMachine() { machOpen = false; $('machineBox').hidden = true; }
function doHint(h) {
  if (!h || h.wait || !h.from) return false;
  if (h.to) { if (!dropTargets(h.from).some(t => t.key === h.to)) return false; dropOn(h.from, h.to); }
  else tapIt(h.from);
  return true;
}
function cupSummary(c) {
  const d = c.drink, p = [];
  if (d.ice) p.push('ice'); if (d.iceCream) p.push('gelato');
  for (const [k, n] of Object.entries(d.pumps)) p.push(`${SYRUPS[k].name.toLowerCase()} ×${n}`);
  if (d.water && d.waterBeforeShot) p.push(`${d.water} ml water`);
  if (d.shot) p.push(`shot ${d.shot.yield.toFixed(0)} g`);
  if (d.water && !d.waterBeforeShot) p.push(`${d.water} ml water`);
  if (d.milk) p.push(`${MILKS[d.milk.type].name.toLowerCase()}${d.milk.cold ? ' (cold)' : ` ${Math.round(d.milk.temp)} °C`}`);
  if (d.art) p.push(LATTE_ART[d.art.pattern].name.toLowerCase());
  if (d.whip) p.push('whip'); for (const k of d.toppings) p.push(TOPPINGS[k].name.toLowerCase());
  return p.join(' · ') || 'empty';
}
function cd(secs) { return `<span class="cd${secs < 8 ? ' warn' : ''}" data-end="${(G.t + secs).toFixed(2)}">${Math.max(0, Math.ceil(secs))}s</span>`; }
function renderMachine() {
  const box = $('machineBox'); if (!box) return;
  const os = G.guests.filter(g => g.state === 'waiting');
  const key = JSON.stringify([os.map(g => [g.id, cupFor(g) && cupFor(g).id]), W.cups.map(c => [c.id, c.forId, cupSummary(c), !!c.job, c.loc.k]), W.pits.map(p => [p.id, p.milk && [p.milk.type, p.milk.steamed], !!p.job, p.loc.k]), W.pfs.map(p => [p.id, p.st, !!p.job, p.loc.k]), mode()]);
  if (key === machKey) { liveMachine(); return; }
  machKey = key;
  const h = nextHint();
  const steamed = W.pits.filter(p => p.milk && !p.job);
  let s = `<div class="mhead"><b>Bar view</b><span class="note">Everything in progress</span><button class="icon-btn" id="mClose" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
  s += h && !h.wait && h.from ? `<button class="big" data-act="next">Do the next step: ${h.text.replace(/^Drag /, 'move ').replace(/^Tap /, 'tap ').slice(0, 70)}</button>` : `<p class="note">${h ? h.text : 'Nothing to do yet.'}</p>`;
  s += `<h4>Orders</h4>`;
  s += os.length ? os.map((g, i) => { const c = cupFor(g), miss = c ? missingParts(g.spec, c.drink) : null, f = clamp(g.patience / g.maxP, 0, 1), p = planFor(g);
    return `<div class="mrow"><span class="num" style="background:${g.look.shirt}">${g.name[0]}</span><div class="mtxt"><b>${g.name}: ${g.spec.name}</b><small>${c ? `Cup ${W.cups.indexOf(c) + 1}${miss.length ? ' · needs ' + miss.join(', ') : ' · ready to serve'}` : 'No cup yet'}</small>
      <span class="pat"><i style="width:${(f * 100).toFixed(0)}%;background:${f > 0.5 ? '#2aa392' : f > 0.25 ? '#f2b632' : '#e2564a'}" data-pat="${g.id}"></i></span></div>
      ${!p.wait && p.from ? `<button class="mbtn" data-act="nextg:${g.id}">Next step</button>` : `<span class="note sm">${p.text.replace('…', '')}</span>`}</div>`; }).join('') : '<p class="note">No guests waiting.</p>';
  s += `<h4>Cups</h4>`;
  s += W.cups.length ? W.cups.map((c, i) => { const o = orderOf(c), cl = cremaLeft(c), j = c.job, brew = W.pfs.find(p => p.job && p.job.k === 'brew' && p.job.cup === c.id);
    return `<div class="mrow"><span class="num">${i + 1}</span><div class="mtxt"><b>${CUPS[c.drink.cup].name}${o ? ' for ' + o.name : ''}</b><small>${cupSummary(c)}</small>
      ${brew ? `<small>Shot pulling ${cd(brew.job.dur - brew.job.t)}</small>` : ''}${j ? `<small>Hot water ${cd(j.dur - j.t)}</small>` : ''}${cl != null ? `<small>Crema fades in ${cd(cl, cl < 8)}</small>` : ''}
      <div class="chips">${os.map(g => `<button class="mchip${c.forId === g.id ? ' on' : ''}" data-act="assign:${c.id}:${g.id}">For ${g.name}</button>`).join('')}
      ${steamed.filter(p => !c.drink.milk).map(p => `<button class="mchip" data-act="pour:${p.id}:${c.id}">Pour pitcher ${W.pits.indexOf(p) + 1}</button>`).join('')}
      ${o && !brew && !j ? `<button class="mchip serve" data-act="serve:${c.id}:${o.id}">Serve to ${o.name}</button>` : ''}
      ${!brew && !j ? `<button class="mchip bad" data-act="dcup:${c.id}">Discard</button>` : ''}</div></div></div>`; }).join('') : '<p class="note">No cups out yet.</p>';
  s += `<h4>Milk</h4>`;
  s += W.pits.map((p, i) => { const m = p.milk, win = [20, 26, 40][tier('thermo')];
    return `<div class="mrow"><span class="num milk">${i + 1}</span><div class="mtxt"><b>Pitcher ${i + 1}${p.loc.k === 'wand' ? ' on the steam wand' : ''}</b>
      <small>${!m ? 'Empty' : p.job && p.job.k === 'steam' ? `Steaming ${MILKS[m.type].name.toLowerCase()} ${cd(p.job.dur - p.job.t)}` : p.job ? 'Pouring' : m.steamed ? `Steamed ${MILKS[m.type].name.toLowerCase()}, ${FOAMS[m.foamKind || 'med'].name.toLowerCase()} · fresh for ${cd(win - (G.t - m.at), win - (G.t - m.at) < 8)}` : `Cold ${MILKS[m.type].name.toLowerCase()}, ready to steam`}</small></div>
      ${m && !p.job ? `<button class="mchip bad" data-act="dpit:${p.id}">Discard</button>` : ''}</div>`; }).join('');
  s += `<h4>Portafilters</h4>`;
  s += W.pfs.map((p, i) => { const where = { group: `in group ${p.loc.i + 1}`, grinder: 'under the grinder', tamp: 'on the tamping mat' }[p.loc.k];
    const st = p.job ? { grind: 'grinding', tamp: 'tamping', brew: 'pulling a shot' }[p.job.k] : { empty: 'clean and empty', dosed: 'dosed, needs tamping', tamped: 'tamped, ready to brew', used: 'used puck' }[p.st];
    return `<div class="mrow"><span class="num pf">${i + 1}</span><div class="mtxt"><b>Portafilter ${i + 1} ${where}</b><small>${st}${p.job ? ' ' + cd(p.job.dur - p.job.t) : ''}</small></div>
      ${!p.job && p.st !== 'empty' ? `<button class="mchip bad" data-act="dpf:${p.id}">${p.st === 'used' ? 'Knock out' : 'Discard'}</button>` : ''}</div>`; }).join('');
  box.innerHTML = s;
  $('mClose').onclick = closeMachine;
  box.querySelectorAll('[data-act]').forEach(el => el.onclick = () => machineAct(el.dataset.act));
}
function liveMachine() {
  const box = $('machineBox');
  for (const g of G.guests) { const el = box.querySelector(`[data-pat="${g.id}"]`); if (el) el.style.width = (clamp(g.patience / g.maxP, 0, 1) * 100).toFixed(0) + '%'; }
  box.querySelectorAll('[data-end]').forEach(el => { const left = +el.dataset.end - G.t; el.textContent = Math.max(0, Math.ceil(left)) + 's'; el.classList.toggle('warn', left < 8); });
}
function machineAct(a) {
  const [k, x, y] = a.split(':');
  SFX.play('tap');
  if (k === 'next') { if (!doHint(nextHint())) toast('Nothing to do right now'); }
  if (k === 'nextg') { const g = G.guests.find(g => g.id === +x); if (g && !doHint(planFor(g))) toast('Waiting on a machine'); }
  if (k === 'assign') { const c = cupById(x), gid = +y; for (const o of W.cups) if (o !== c && o.forId === gid) o.forId = null; c.forId = c.forId === gid ? null : gid; }
  if (k === 'pour') pourInto(pitById(x), cupById(y));
  if (k === 'serve') { serveCup(cupById(x), G.guests.find(g => g.id === +y)); }
  if (k === 'dcup') { const c = cupById(x); W.cups = W.cups.filter(o => o !== c); if (W.sel === c) W.sel = null; SFX.play('clank'); }
  if (k === 'dpit') { const p = pitById(x); p.milk = null; SFX.play('pour'); }
  if (k === 'dpf') dropOn('pf:' + x, 'knock');
  machKey = ''; renderMachine(); liveScene();
}

// ---------------- Sheets ----------------
function openSheet(html, modal) {
  $('sheetBody').innerHTML = html; $('sheet').hidden = false; $('sheet').style.display = 'flex'; $('sheet').dataset.modal = modal ? '1' : '';
  $('sheetBox').scrollTop = 0;
}
function closeSheet() {
  $('sheet').hidden = true; $('sheet').style.display = 'none'; clearTimeout(resultTimer);
  if (G.practice && !G.guests.some(g => g.state !== 'leaving')) endPractice();
}
function heroCup() { const s = specFor(DRINK.cappuccino, 20, false), d = idealDrink(s); return cupSVG('cap', d); }
function modePicker() {
  return `<div class="list">${Object.entries(MODES).map(([k, m]) => `<button class="toggle${(S.settings.mode || 'easy') === k ? ' on' : ''}" data-mode="${k}"><span><b>${m.name}</b><br><small class="note">${m.text}</small></span><span class="sw"></span></button>`).join('')}</div>`;
}
function bindModePicker(reopen) { document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.settings.mode = b.dataset.mode; save(); reopen(); applyHint(); }); }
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
  openSheet(`<h2>Welcome behind the bar</h2>
    <p>You're the barista, and the bar is yours to work with your hands. Guests order at the counter, your machines are on the back bar, and your cups, syrups and milk are in front of you.</p>
    <ul class="checks">
      <li class="g"><i>1</i><span>Drag the real tools<small>Drag the portafilter to the grinder, tamp it, lock it in, slide a cup under, steam the pitcher and pour.</small></span></li>
      <li class="g"><i>2</i><span>Machines keep working<small>The grinder, the shot and the steam wand run by themselves while you start the next drink.</small></span></li>
      <li class="g"><i>3</i><span>Follow the glow<small>In Easy mode the item to drag glows and a dotted path shows where it goes.</small></span></li>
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
    updateTop(); resetWorld(); renderScene(); openShop();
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
    S = fresh(); save(); resetArmed = false; G.running = false; G.tutorial = false; G.guests = []; resetWorld(); renderAll(); openHome();
  };
}

// ---------------- Top bar & boot ----------------
function updateTop() {
  $('lvlNum').textContent = S.lvl; $('lvlFill').style.width = (S.xp / xpNeed(S.lvl) * 100) + '%';
  $('coins').textContent = S.coins; $('rep').textContent = S.rep.toFixed(1);
  $('soundBtn').classList.toggle('off', S.settings.muted);
}
function renderAll() { updateTop(); renderScene(); applyHint(); liveClock(); }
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
$('goBtn').onclick = startShift;

fillQuests();
resetWorld();
renderAll();
openHome();
requestAnimationFrame(frame);

// Test hooks (used by automated checks)
window.__bc = { get S() { return S; }, G, W, evaluate, specFor, spawnGuest, startShift, startTutorial, startPractice, tick, addXp, nextHint, dropOn, tapIt, dropTargets, nearestTarget, keyPos, serveCup, planFor, endShift, openMachine, machineAct, doHint };
}
