// Barista City — first-person barista game. You see the bar from behind the counter.
// Every step is one tap; machines then work by themselves so you can juggle several orders.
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
  easy: { name: 'Easy', text: 'Every step is filled in for you and the next one glows. Patient guests. Coins ×0.9.', pay: 0.9 },
  barista: { name: 'Barista', text: 'You choose the cup, milk, foam, syrups and toppings yourself. No glow.', pay: 1 },
  pro: { name: 'Pro', text: 'Like Barista, with no recipe details on the steps. 15% more points and coins.', pay: 1.15 } };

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

// ---------------- Machines: jobs that run by themselves ----------------
const ANIM_ONLY = 0.55;
function jobTime(g, key) {
  const s = g.spec;
  switch (key) {
    case 'water': return 2.4;
    case 'grind': return [3.2, 2.3, 1.6][tier('grinder')];
    case 'tamp': return [1.6, 1.3, 1][tier('dist')] * (tier('tamper') ? 0.85 : 1);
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
// Tap a step: start it now, or queue it to start as soon as it can.
function tapStep(g, key) {
  SFX.init();
  const st = g.state_[key];
  if (st === 'done' || st === 'running') return;
  if (st === 'queued') { g.state_[key] = 'idle'; renderTray(); return; }
  if (mode() !== 'easy' && needsChoice(key) && !g.choices[key]) { choice = { g, key }; renderTray(); return; }
  g.state_[key] = 'queued'; SFX.play('tap');
  tryStart(g, key, true);
  renderTray();
}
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
  if (key === 'tamp') SFX.play('tamp');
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
  if (key === 'cup') { d.cup = mode() === 'easy' ? s.cup : c; SFX.play(CUPS[d.cup].glass ? 'glass' : 'cup'); }
  if (key === 'ice') { d.ice = true; d.layers.push({ k: 'ice', ml: 60, color: 'rgba(220,240,250,.55)' }); SFX.play('ice'); }
  if (key === 'icecream') { d.iceCream = true; d.layers.push({ k: 'icecream', ml: 70, color: '#fbf1d6' }); SFX.play('scoop'); }
  if (key === 'syrup') { d.pumps = Object.assign({}, mode() === 'easy' ? s.pumps : c);
    for (const [k, n] of Object.entries(d.pumps)) if (n) d.layers.push({ k: 'syr-' + k, ml: n * PUMP_ML, color: SYRUPS[k].color }); SFX.play('pump'); }
  if (key === 'whip') { d.whip = true; SFX.play('whip'); }
  if (key === 'top') { d.toppings = mode() === 'easy' ? [...s.toppings] : [...c]; SFX.play('shake'); }
}
function finishJob(j) {
  const g = j.g, d = g.drink, s = g.spec;
  if (j.h) j.h.stop();
  if (j.key === 'grind') {
    const t = tier('grinder');
    g.prep = { dose: 18 + rnd(-1, 1) * [0.7, 0.35, 0.05][t], dist: 0.8, tamp: 10 };
    SFX.play('click');
  }
  if (j.key === 'tamp') {
    g.prep = Object.assign(g.prep || { dose: 18 }, { dist: [0.86, 0.95, 1][tier('dist')] + rnd(-0.05, 0.04), tamp: tier('tamper') ? 15 : rnd(12.5, 17.5) });
    SFX.play('knock');
  }
  if (j.key === 'brew') {
    const T = SHOTS[s.shot || 'double'], v = [2.2, 1.2, 0.5][tier('scale')], p = g.prep || { dose: 18, dist: 0.9, tamp: 15 };
    const channel = p.dist < 0.83 && Math.random() < 0.5;
    const y = (T.yield[0] + T.yield[1]) / 2 + rnd(-1, 1) * v, tm = (T.time[0] + T.time[1]) / 2 + rnd(-1, 1) * v * 1.5 - (channel ? 4 : 0);
    d.shot = { yield: y, time: tm, dose: p.dose, tamp: p.tamp, dist: p.dist, channel };
    j.layer.ml = y; d.shotAt = G.t; if (d.milk) d.shotAfterMilk = true;
    SFX.play('click');
  }
  if (j.key === 'water') { d.water = s.water || 100; j.layer.ml = d.water; }
  if (j.key === 'steam') {
    const c = mode() === 'easy' ? { milk: s.milkType, foam: s.foam } : g.choices.steam, F = FOAMS[c.foam].range, tv = [4, 2, 1][tier('thermo')];
    g.pitcher = { type: c.milk, ml: s.milk || 150, foam: (F[0] + F[1]) / 2 + rnd(-1, 1) * 2, temp: (s.temp[0] + s.temp[1]) / 2 + rnd(-1, 1) * tv, silky: 1, at: G.t };
    SFX.play('click');
  }
  if (j.key === 'coldmilk') { const m = mode() === 'easy' ? s.milkType : g.choices.coldmilk.milk;
    d.milk = { type: m, ml: s.milk, temp: 5, foam: 0, silky: 1, cold: true }; d.layers.push({ k: 'milk', ml: s.milk, color: MILKS[m].color }); }
  if (j.key === 'pour') {
    const p = g.pitcher || { type: s.milkType, ml: s.milk, foam: 20, temp: 60, silky: 1, at: G.t };
    const wait = G.t - p.at, window_ = [20, 26, 40][tier('thermo')];
    const stale = wait > window_;
    d.milk = { type: p.type, ml: p.ml, temp: p.temp - Math.max(0, wait - 8) * 0.4, foam: p.foam * (stale ? 0.6 : 1), silky: stale ? 0.3 : 1, cold: false, waited: wait };
    d.layers.push({ k: 'milk', ml: p.ml, color: d.shot ? '#d7b48c' : MILKS[p.type].color });
    if (d.shotAt != null && G.t - d.shotAt > 28) d.staleShot = true;
    if (s.artOk) {
      const pat = mode() === 'easy' ? (s.art || 'heart') : (g.choices.pour && g.choices.pour.art) || 'heart';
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
  if (ready(g) && !g.readyChimed) { g.readyChimed = true; SFX.play('star'); }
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
  for (const g of G.guests) { if (g.state === 'leaving' || !g.steps) continue; for (const k of g.steps) if (g.state_[k] === 'queued' && tryStart(g, k)) started = true; }
  if (done.length || started) renderTray();
}
function stopAllJobs() { jobs.forEach(j => j.h && j.h.stop()); jobs = []; }

// ---------------- Guests ----------------
function spawnGuest(spec, opts = {}) {
  const lv = S.lvl;
  const types = Object.entries(GUEST_TYPES).filter(([k, t]) => !t.lvl || t.lvl <= lv);
  let r = Math.random() * types.reduce((a, [, t]) => a + t.w, 0), type = 'regular';
  for (const [k, t] of types) { r -= t.w; if (r <= 0) { type = k; break; } }
  spec = spec || genSpec(lv);
  const used = G.guests.filter(g => g.state !== 'leaving').map(g => g.slot);
  let slot = 0; while (used.includes(slot)) slot++;
  const steps = buildSteps(spec);
  const maxP = (40 + steps.length * 13 + (spec.art ? 10 : 0)) * GUEST_TYPES[type].patience * (1 + 0.1 * tier('decor')) * (mode() === 'easy' ? 1.5 : 1);
  const g = { id: G.nextId++, name: opts.name || pick(NAMES), type: opts.type || type, spec, steps, state_: Object.fromEntries(steps.map(k => [k, 'idle'])), choices: {},
    patience: maxP, maxP, slot, state: 'walking', drink: newDrink(), pitcher: null, prep: null, rush: isRush(),
    look: { skin: pick(SKINS), hair: pick(HAIRS), style: Math.floor(Math.random() * 6), shirt: pick(SHIRTS), acc: Math.floor(Math.random() * 6) } };
  if (G.practice || G.tutorial) g.type = 'regular';
  G.guests.push(g);
  SFX.play('door');
  renderScene();
  g.arriveAt = G.t + 0.95;
  return g;
}
function selectGuest(id) { G.activeId = id; choice = null; SFX.play('tap'); renderScene(); renderTray(); }
function removeGuest(g, how) {
  g.state = 'leaving'; g.left = how;
  jobs.filter(j => j.g === g).forEach(j => j.h && j.h.stop()); jobs = jobs.filter(j => j.g !== g);
  g.pitcher = null;
  if (G.activeId === g.id) { G.activeId = null; choice = null; const next = G.guests.find(x => x.state === 'waiting'); if (next) G.activeId = next.id; }
  renderScene(); renderTray();
  g.goneAt = G.t + 1;
}
function isRush() { const f = G.t / G.dur; return G.running && !G.practice && !G.tutorial && f > 0.35 && f < 0.65; }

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

// ---------------- Serving ----------------
function serve() {
  const g = active();
  if (!g) { toast('Pick an order first'); return; }
  if (!isDone(g, 'cup')) { toast('Place the cup first', 'warn'); return; }
  if (jobs.some(j => j.g === g)) { toast('Still working on this drink'); return; }
  if (!ready(g) && !serve.armed) { serve.armed = true; setTimeout(() => serve.armed = false, 2500); toast('Not finished yet. Tap Serve again to serve it anyway.', 'warn'); return; }
  serve.armed = false;
  SFX.play('bell');
  const combo = !G.practice && !G.tutorial && G.t - (G.lastServe || -99) < 10 ? (G.combo || 1) + 1 : 1; G.combo = combo; G.lastServe = G.t;
  const ev = evaluate(g), sp = clamp(g.patience / g.maxP, 0, 1), T = GUEST_TYPES[g.type], mul = MODES[mode()].pay;
  let coins = 0, tip = 0, points = 0, xp = 0;
  if (!G.practice && !G.tutorial) {
    coins = Math.round(g.spec.price * (0.6 + ev.q * 0.8) * mul);
    tip = Math.round(g.spec.price * ev.q * ev.q * sp * T.tip * (tier('tipjar') ? 1.2 : 1) * mul);
    if (tier('pastry') && ev.stars >= 4) coins += 2;
    points = Math.round((ev.q * 100 + sp * 40 + (g.drink.art ? g.drink.art.score * 30 : 0)) * mul);
    xp = [0, -8, 1, 6, 10, 14][ev.stars] + (g.drink.art && g.drink.art.score > 0.8 ? 3 : 0);
    const R = G.res; R.served++; R.stars.push(ev.stars); R.coins += coins + tip; R.tips += tip; R.points += points; R.xp += xp; if (g.rush) R.rush++;
    S.coins += coins + tip; S.rep = clamp(S.rep * 0.9 + ev.stars * 0.1, 0, 5);
    S.stats.served++; if (ev.stars === 5) S.stats.five++; S.stats.drinks[g.spec.id] = (S.stats.drinks[g.spec.id] || 0) + 1;
    if (g.drink.art) S.stats.bestArt = Math.max(S.stats.bestArt, g.drink.art.score);
    questEvent('drink', g.spec.id); if (ev.stars === 5) questEvent('five');
    if (g.shotScore >= 0.9) questEvent('shot'); if (g.milkScore >= 0.9) questEvent('milk');
    if (g.drink.art && g.drink.art.score >= 0.75) questEvent('art');
    if (g.drink.milk && PLANT_MILKS.includes(g.drink.milk.type)) questEvent('plant');
    if (g.rush) questEvent('rush');
    if (combo >= 2) { const b = (combo - 1) * 4; coins += b; R.coins += b; S.coins += b; R.combos = Math.max(R.combos || 0, combo); toast(`Combo ×${combo}! Served back to back: +${b} coins`, 'good'); SFX.play('combo'); }
    addXp(xp); floatText(g, `+${coins + tip}`);
    setTimeout(() => SFX.play(ev.stars >= 3 ? 'coin' : 'fail'), 350);
  }
  g.mood = ev.stars >= 4 ? 2 : ev.stars >= 3 ? 1 : 0;
  if (G.tutorial) { removeGuest(g, 'served'); tutorialDone(ev); return; }
  showResult(g, ev, { coins, tip, points, xp });
  removeGuest(g, 'served');
  updateTop(); save();
}
function floatText(g, txt) {
  const el = document.querySelector(`[data-gid="${g.id}"]`); if (!el) return;
  const r = el.getBoundingClientRect(), sc = $('scene').getBoundingClientRect();
  const f = document.createElement('div'); f.className = 'float'; f.textContent = txt;
  f.style.left = (r.left + r.width / 2 - sc.left) + 'px'; f.style.top = Math.max(10, r.top - sc.top) + 'px';
  $('scene').appendChild(f); setTimeout(() => f.remove(), 1500);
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
    <button class="big" id="resOk">${G.practice ? 'Back to recipes' : 'Keep going'}</button>`, true);
  $('resOk').onclick = () => { closeSheet(); if (G.practice) { endPractice(); openRecipes(); } };
  if (!G.practice) resultTimer = setTimeout(() => { if ($('resOk')) closeSheet(); }, 3500);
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

// ---------------- Shift flow ----------------
function resetBar() { stopAllJobs(); choice = null; }
function startShift() {
  SFX.init(); startAudio(); closeSheet();
  if (!S.tutDone) { startTutorial(); return; }
  resetBar();
  Object.assign(G, { running: true, practice: false, tutorial: false, t: 0, dur: 180 + Math.min(S.lvl, 20) * 6, spawnIn: 1.5, guests: [], activeId: null, ended: false,
    res: { served: 0, walkouts: 0, stars: [], coins: 0, tips: 0, points: 0, xp: 0, rush: 0, quests: 0, combos: 0, lvl0: S.lvl }, combo: 0, lastServe: -99 });
  renderAll(); toast('Café is open!', 'good');
}
function startPractice(id) {
  SFX.init(); startAudio(); closeSheet(); resetBar();
  Object.assign(G, { running: true, practice: true, tutorial: false, t: 0, dur: 1e9, spawnIn: 1e9, guests: [], activeId: null, ended: false, res: null });
  renderAll();
  spawnGuest(specFor(DRINK[id], S.lvl, false), { name: 'Practice' });
}
function endPractice() { G.practice = false; G.running = false; G.guests = []; G.activeId = null; resetBar(); renderAll(); }
function endShift() {
  G.running = false; G.ended = true; resetBar();
  const R = G.res, avg = R.stars.length ? R.stars.reduce((a, b) => a + b, 0) / R.stars.length : 0;
  if (R.walkouts === 0 && R.served > 0) questEvent('clean');
  questEvent('coins', R.coins);
  S.stats.shifts++; S.stats.bestShift = Math.max(S.stats.bestShift, R.points);
  const grade = R.served === 0 ? 'D' : avg >= 4.6 && R.walkouts === 0 ? 'S' : avg >= 4 && R.walkouts <= 1 ? 'A' : avg >= 3.2 ? 'B' : avg >= 2.4 ? 'C' : 'D';
  if (grade === 'S') S.coins += 40;
  save(); updateTop(); renderAll();
  openSheet(`<h2>Shift complete</h2><div class="grade">${grade}</div>
    <p class="note" style="text-align:center">${grade === 'S' ? 'Flawless service. +40 coin bonus.' : grade === 'A' ? 'A great shift.' : grade === 'B' ? 'Solid work. Watch the details.' : 'Tough shift. Take fewer orders at once and try again.'}</p>
    <div class="res"><div><b>${R.served}</b><span>guests served</span></div><div><b>${R.walkouts}</b><span>walked out</span></div><div><b>${avg ? avg.toFixed(1) : '–'}</b><span>average stars</span></div>
    <div><b>×${R.combos || 1}</b><span>best combo</span></div><div><b>${R.coins}</b><span>coins (${R.tips} tips)</span></div><div><b>${R.xp >= 0 ? '+' : ''}${R.xp}</b><span>XP</span></div></div>
    <p>${R.lvlUp ? `You reached <b>level ${S.lvl}</b>, ${rankName(S.lvl)}.` : R.lvlDown ? `You dropped to level ${S.lvl}.` : `Level ${S.lvl}: ${S.xp} / ${xpNeed(S.lvl)} XP.`} Café rating ${S.rep.toFixed(1)} stars.</p>
    <div class="pair"><button class="big" id="againBtn">Next shift</button><button class="big warm" id="shopBtn2">Upgrades</button></div>`, true);
  $('againBtn').onclick = startShift; $('shopBtn2').onclick = openShop;
}
function walkout(g) {
  if (G.practice || G.tutorial) return;
  G.res.walkouts++; S.stats.walkouts++; S.rep = clamp(S.rep * 0.9 + 0.4, 0, 5);
  g.mood = 0; SFX.play('walkout'); toast(`${g.name} got tired of waiting and left`, 'warn');
  G.res.xp -= 12; addXp(-12);
  removeGuest(g, 'walkout');
}

// ---------------- Tutorial ----------------
const TUT = {
  select: 'This is your bar, seen from behind the counter. Mia wants a latte. Tap her cup on the counter in front of you.',
  cup: 'Every drink starts with the right cup. A latte goes in a 12 oz latte mug. Tap Place cup.',
  grind: 'Tap Grind. The grinder doses 18 g of fresh coffee into the portafilter.',
  tamp: 'Tap Tamp. Level the coffee bed and press it flat at about 15 kg so water flows evenly.',
  brew: 'Tap Pull shot. The machine pulls a double espresso: about 36 g in 28 seconds. It runs by itself.',
  steam: 'Don\'t wait for the shot! Real baristas steam the milk while it pulls. Tap Steam milk.',
  waitbrew: 'Both machines are working. In a busy shift, this is when you take the next order.',
  pour: 'Shot and milk are ready. Tap Pour milk to finish with a latte art heart.',
  serve: 'The latte is done. Ring the bell to serve Mia.',
  queue: 'Tip: you can tap several steps in a row. They wait their turn and start by themselves.'
};
function startTutorial() {
  resetBar();
  Object.assign(G, { running: true, practice: false, tutorial: true, t: 0, dur: 1e9, spawnIn: 1e9, guests: [], activeId: null, ended: false, res: null });
  renderAll();
  const s = specFor(DRINK.latte, 20, false); s.art = 'heart';
  G.tutSpec = s; G.tutSpawnAt = 0.4;
}
function tutorialDone(ev) {
  G.tutorial = false; G.running = false; S.tutDone = true; save(); renderAll();
  openSheet(`<h2>You made a latte!</h2>${starRow(ev.stars)}
    <p>That's the real workflow: cup, grind, tamp, lock in and pull the shot, steam the milk while it pulls, pour, serve.</p>
    <ul class="checks"><li class="g"><i>1</i><span>Take several orders<small>Tap each guest's cup and start their steps. Machines keep working while you switch.</small></span></li>
    <li class="g"><i>2</i><span>Queue steps<small>Tap steps ahead of time. They start by themselves as soon as they can.</small></span></li>
    <li class="g"><i>3</i><span>Serve fresh<small>A shot or steamed milk that waits too long loses quality.</small></span></li></ul>
    <button class="big" id="tutGo">Open the café</button>`, true);
  $('tutGo').onclick = startShift;
}

// ---------------- Scene: your view from behind the counter ----------------
// viewBox 0 0 400 440: wall and guests (0-150), service counter, your back bar with the machines (160-300), your counter with the cups (310-440)
function passX(i) { const n = capacity(); return n === 1 ? 200 : 42 + i * (316 / (n - 1)); }
function slotX(i) { return passX(i); }
function groupXs() { return { 1: [210], 2: [168, 252], 3: [146, 210, 274] }[groupCount()]; }
function wandXs() { return wandCount() === 2 ? [336, 376] : [352]; }
const EQ = { grind: [10, 168, 74, 128], brew: [94, 166, 214, 130], steam: [308, 170, 90, 126], water: [100, 240, 26, 56] };
function machineSVG() {
  const t = tier('machine'), body = ['#c74a3d', '#d0d4d8', '#e9e2d4', '#26262a'][t], trim = ['#8f2f26', '#9aa0a6', '#b08a4a', '#c98a4b'][t];
  const gx = groupXs();
  return `<g class="eq" data-eq="brew">
    ${t === 2 ? gx.map(x => `<g class="lever" data-lever="${x}"><rect x="${x - 4}" y="132" width="8" height="44" rx="4" fill="#3a2116"/><circle cx="${x}" cy="132" r="7" fill="#3a2116"/></g>`).join('') : ''}
    <rect x="98" y="172" width="206" height="66" rx="12" fill="${body}"/><rect x="98" y="226" width="206" height="12" fill="${trim}"/>
    <circle cx="122" cy="196" r="10" fill="#f4f0e8" stroke="${trim}" stroke-width="3"/><path d="M122 196 l6 -5" stroke="#333" stroke-width="2"/>
    <text x="210" y="198" text-anchor="middle" font-size="13" font-weight="800" fill="${t === 3 ? '#c98a4b' : '#fff'}" opacity=".85">BARISTA CITY</text>
    ${gx.map((x, i) => `<rect x="${x - 18}" y="238" width="36" height="9" rx="3" fill="#8a8f96"/>
      <g id="grp${i}"><g class="pfl" opacity="0"><rect x="${x - 22}" y="246" width="44" height="8" rx="4" fill="#2b2b2e"/><rect x="${x + 22}" y="247" width="30" height="6" rx="3" fill="#3a2116"/></g>
      <g class="strm" opacity="0"><path class="stream" d="M${x - 5} 254 v16 M${x + 5} 254 v16" stroke="#6b3d20" stroke-width="2.6" stroke-dasharray="6 3"/></g>
      <g class="gcup"></g><rect class="gbar" x="${x - 20}" y="300" width="0" height="4" rx="2" fill="#2aa392"/></g>`).join('')}
    <rect x="104" y="288" width="196" height="6" rx="2" fill="#6f6f74"/>
    <rect x="108" y="238" width="8" height="10" fill="#8a8f96"/><g id="spout" opacity="0"><path class="stream" d="M112 248 v26" stroke="#a8c6d0" stroke-width="2.6" stroke-dasharray="6 3"/></g>
    <path d="M300 200 q20 2 26 36" stroke="#9aa0a6" stroke-width="4" fill="none"/>${wandCount() === 2 ? '<path d="M300 186 q56 0 70 50" stroke="#9aa0a6" stroke-width="4" fill="none"/>' : ''}
  </g>`;
}
function barStatic() {
  const gcol = ['#2b2b2e', '#c8ccd0', '#e2564a'][tier('grinder')];
  let s = `<rect y="158" width="400" height="146" fill="#4a2c1c"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<rect x="${6 + i * 50}" y="164" width="42" height="132" rx="3" fill="none" stroke="#3a2116" stroke-width="2"/>`).join('')}
    <rect y="146" width="400" height="12" fill="#8a5a3a"/><rect y="144" width="400" height="4" fill="#b47c52"/>
    <rect y="294" width="400" height="10" fill="#c08a5c"/>
    ${Object.entries(EQ).map(([k, b]) => `<rect class="eqglow" data-glow="${k}" x="${b[0]}" y="${b[1]}" width="${b[2]}" height="${b[3]}" rx="12"/>`).join('')}
    <g class="eq" data-eq="grind"><path d="M22 170 h50 l-10 34 h-30z" fill="rgba(220,235,240,.3)" stroke="#e8f0f2" stroke-width="2"/>
      ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => `<ellipse cx="${36 + (i % 3) * 11}" cy="${196 - Math.floor(i / 3) * 8}" rx="4" ry="5.5" fill="#5a3320"/>`).join('')}
      <rect x="18" y="204" width="58" height="56" rx="9" fill="${gcol}"/><rect x="27" y="213" width="40" height="14" rx="3" fill="#0d1a14"/><rect id="gdisp" x="31" y="218" width="0" height="4" fill="#9ff0c4"/>
      <rect x="42" y="260" width="10" height="8" fill="#888"/><g id="grounds" opacity="0"><path class="grindFall" d="M47 268 v14" stroke="#4a2a1a" stroke-width="4" stroke-dasharray="3 3"/></g>
      <ellipse cx="47" cy="286" rx="16" ry="5" fill="#3a3a3e"/><rect x="61" y="283" width="22" height="6" rx="3" fill="#3a2116"/>
      <g id="tamper" opacity="0"><rect x="41" y="254" width="12" height="18" rx="5" fill="#7a4a24"/><rect x="35" y="271" width="24" height="7" rx="2" fill="#b8bec4" stroke="#555"/></g>
      <rect id="gbar" x="20" y="300" width="0" height="4" rx="2" fill="#2aa392"/></g>
    ${machineSVG()}
    <g class="eq" data-eq="steam">${wandXs().map((x, i) => `<g id="wand${i}"><clipPath id="pc${i}"><path d="M${x - 13} 252 h26 l2 36 h-30z"/></clipPath>
      <path d="M${x - 16} 250 h32 l4 -3 l-2 7 l2 34 h-36z" fill="#d6dbe0" stroke="#9aa3ab" stroke-width="1.5"/><path d="M${x - 16} 258 q-9 3 -7 12 q1 7 7 8" stroke="#9aa3ab" stroke-width="3.5" fill="none"/>
      <g clip-path="url(#pc${i})"><rect class="pm" x="${x - 18}" y="290" width="36" height="0" fill="#fbf7ef"/><rect class="pf" x="${x - 18}" y="290" width="36" height="0" fill="#fffdf8"/></g>
      <g class="puffs" opacity="0" fill="#fff"><circle class="steamPuff" cx="${x - 6}" cy="244" r="6"/><circle class="steamPuff" cx="${x + 6}" cy="238" r="5" style="animation-delay:.4s"/><circle class="steamPuff" cx="${x - 12}" cy="234" r="4" style="animation-delay:.8s"/></g>
      <text class="wtag" x="${x}" y="282" text-anchor="middle" font-size="9" font-weight="800" fill="#3a2116"></text>
      <rect class="wbar" x="${x - 18}" y="300" width="0" height="4" rx="2" fill="#2aa392"/></g>`).join('')}</g>
    <text class="eqlbl" x="47" y="160" text-anchor="middle">Grinder</text><text class="eqlbl" x="352" y="164" text-anchor="middle">Steam</text>`;
  return s;
}
function passStatic() {
  const n = capacity();
  let s = `<rect y="304" width="400" height="136" fill="#6b4a35"/><rect y="304" width="400" height="6" fill="#8a5a3a"/>
    <rect y="304" width="400" height="136" fill="url(#wood)" opacity=".35"/>`;
  for (let i = 0; i < n; i++) {
    const x = passX(i), g = G.guests.find(q => q.slot === i && q.state !== 'leaving' && q.state !== 'walking');
    const sel = g && g.id === G.activeId;
    s += `<g class="slot${sel ? ' sel' : ''}" data-slot="${i}">
      <rect class="slotbg" x="${x - 30}" y="314" width="60" height="120" rx="12"/>
      <ellipse cx="${x}" cy="392" rx="24" ry="6" fill="rgba(0,0,0,.25)"/>
      <g class="pcup" data-pc="${i}"></g>
      ${g ? `<text x="${x}" y="414" text-anchor="middle" class="ptag">${g.name}</text><text x="${x}" y="428" text-anchor="middle" class="ptag2">${g.spec.name.replace('Caffè ', '').replace('Espresso con panna', 'Con panna')}</text>
        <g class="pready" opacity="0"><circle cx="${x + 22}" cy="330" r="9" fill="#2aa392"/><path d="M${x + 17} 330 l4 4 l6 -7" stroke="#fff" stroke-width="2.5" fill="none"/></g>`
        : `<text x="${x}" y="418" text-anchor="middle" class="ptag2" opacity=".6">Free</text>`}
    </g>`;
  }
  return s;
}
function renderScene() {
  G.guests.forEach(g => { if (g.state === 'walking' && g.rendered) g.placed = true; g.rendered = true; });
  $('scene').innerHTML = `<svg class="room" viewBox="0 0 400 440" preserveAspectRatio="xMidYMax slice">
    <defs><pattern id="wood" width="80" height="12" patternUnits="userSpaceOnUse"><path d="M0 6 q20 -4 40 0 t40 0" stroke="#4a2c1c" fill="none"/></pattern></defs>
    <rect width="400" height="440" fill="#e7cfaa"/>${sceneStatic()}<g id="guests">${G.guests.map(guestSVG).join('')}</g>
    ${tier('pastry') ? `<rect x="330" y="112" width="62" height="32" rx="3" fill="rgba(220,240,245,.35)" stroke="#f4ece0" stroke-width="1.5"/><path d="M338 136 q7 -11 14 0z M356 136 q7 -11 14 0z M374 136 q7 -11 14 0z" fill="#d9952f"/>` : ''}
    ${tier('tipjar') ? `<path d="M8 124 h18 v18 q0 3 -3 3 h-12 q-3 0 -3 -3z" fill="rgba(220,240,245,.35)" stroke="#f4ece0" stroke-width="1.2"/><circle cx="15" cy="140" r="3" fill="#f2b632"/>` : ''}
    ${barStatic()}${passStatic()}
    <g id="arrow" opacity="0"><g class="bounce"><path d="M-9 -14 h18 l-9 12z" fill="#f2b632" stroke="#3a2116" stroke-width="1.5"/></g></g></svg>`;
  const walking = G.guests.filter(g => g.state === 'walking' && !g.placed);
  if (walking.length) requestAnimationFrame(() => requestAnimationFrame(() => walking.forEach(g => {
    g.placed = true; const el = document.querySelector(`[data-gid="${g.id}"]`); if (el) el.style.transform = `translate(${slotX(g.slot)}px,150px)`; })));
  const goers = G.guests.filter(g => g.state === 'leaving' && !g.gone);
  if (goers.length) requestAnimationFrame(() => requestAnimationFrame(() => goers.forEach(g => {
    g.gone = true; const el = document.querySelector(`[data-gid="${g.id}"]`); if (el) el.style.transform = 'translate(470px,150px)'; })));
  document.querySelectorAll('#scene .guest').forEach(el => el.onclick = () => { const g = G.guests.find(x => x.id === +el.dataset.gid); if (g && g.state === 'waiting') selectGuest(g.id); });
  document.querySelectorAll('#scene .slot').forEach(el => el.onclick = () => { const g = G.guests.find(q => q.slot === +el.dataset.slot && q.state === 'waiting'); if (g) selectGuest(g.id); });
  document.querySelectorAll('#scene .eq').forEach(el => el.onclick = () => eqTap(el.dataset.eq));
  G.guests.forEach(g => g.shownMood = null);
  sceneN = 0; liveScene();
}
// Tapping a machine starts that machine's step for the selected order.
function eqTap(eq) {
  const g = active(); if (!g) { toast('Tap a cup on your counter to pick an order'); return; }
  const key = { grind: g.steps.includes('tamp') && isDone(g, 'grind') && !isDone(g, 'tamp') ? 'tamp' : 'grind', brew: g.steps.includes('brew') && !isDone(g, 'brew') ? 'brew' : 'water', steam: g.steps.includes('steam') && !isDone(g, 'steam') ? 'steam' : 'pour', water: 'water' }[eq];
  if (!g.steps.includes(key)) { toast(`${g.spec.name} doesn't need the ${eq === 'grind' ? 'grinder' : eq === 'steam' ? 'steam wand' : 'machine'}`); return; }
  tapStep(g, key);
}
let sceneN = 0;
function cupAt(d, x, y, w) { return d && d.cup ? cupSVG(d.cup, d).replace('<svg viewBox="0 0 64 72">', `<svg x="${x - w / 2}" y="${y}" width="${w}" height="${w * 72 / 64}" viewBox="0 0 64 72">`) : ''; }
function liveScene() {
  const q = s => document.querySelector(s);
  const heavy = sceneN++ % 6 === 0;
  // grinder
  const gj = jobs.find(j => j.key === 'grind');
  const gr = q('#grounds'); if (gr) gr.setAttribute('opacity', gj ? 1 : 0);
  const gd = q('#gdisp'); if (gd) gd.setAttribute('width', gj ? 32 * clamp(gj.t / gj.dur, 0, 1) : 0);
  const tj = jobs.find(j => j.key === 'tamp'), tp = q('#tamper');
  if (tp) { tp.setAttribute('opacity', tj ? 1 : 0); if (tj) { const f = clamp(tj.t / tj.dur, 0, 1); tp.setAttribute('transform', `translate(0,${(f < 0.5 ? f * 2 : (1 - f) * 2) * 8 - 6})`); } }
  const gb = q('#gbar'); if (gb) gb.setAttribute('width', gj ? 54 * clamp(gj.t / gj.dur, 0, 1) : tj ? 54 * clamp(tj.t / tj.dur, 0, 1) : 0);
  // groups
  const gx = groupXs(), brews = jobs.filter(j => j.key === 'brew');
  gx.forEach((x, i) => {
    const el = document.getElementById('grp' + i); if (!el) return; const j = brews.find(b => b.slot === i);
    el.querySelector('.pfl').setAttribute('opacity', j ? 1 : 0);
    el.querySelector('.strm').setAttribute('opacity', j && j.t > j.dur * 0.2 ? 1 : 0);
    el.querySelector('.gbar').setAttribute('width', j ? 40 * clamp(j.t / j.dur, 0, 1) : 0);
    if (heavy) el.querySelector('.gcup').innerHTML = j ? cupAt(j.g.drink, x, 256, 30) : '';
    const lv = document.querySelector(`[data-lever="${x}"]`); if (lv) lv.setAttribute('transform', j ? 'translate(0,18)' : '');
  });
  const wj = jobs.find(j => j.key === 'water'); const sp = q('#spout'); if (sp) sp.setAttribute('opacity', wj ? 1 : 0);
  // steam wands: a pitcher per wand, filled by the order steaming or waiting to pour
  const users = G.guests.filter(g => g.state !== 'leaving' && (g.pitcher || g.state_ && g.state_.steam === 'running')).slice(0, wandCount());
  wandXs().forEach((x, i) => {
    const el = document.getElementById('wand' + i); if (!el) return; const g = users[i];
    const sj = g && jobs.find(j => j.g === g && j.key === 'steam'), p = g && g.pitcher, f = sj ? clamp(sj.t / sj.dur, 0, 1) : 1;
    const ml = g ? (g.spec.milk || 150) : 0, mh = g ? clamp(ml / 300, 0.25, 1) * 30 : 0, foam = sj ? f * 25 : p ? p.foam : 0, fh = mh * foam / 100;
    const pm = el.querySelector('.pm'), pfm = el.querySelector('.pf');
    pm.setAttribute('y', 290 - mh); pm.setAttribute('height', mh); pm.setAttribute('fill', g ? MILKS[(p && p.type) || g.spec.milkType].color : '#fbf7ef');
    pfm.setAttribute('y', 290 - mh - fh); pfm.setAttribute('height', fh);
    el.querySelector('.puffs').setAttribute('opacity', sj ? 1 : 0);
    el.querySelector('.wtag').textContent = g ? g.name.slice(0, 6) : '';
    el.querySelector('.wbar').setAttribute('width', sj ? 36 * f : p ? 36 : 0);
    el.querySelector('.wbar').setAttribute('fill', p ? (G.t - p.at > [20, 26, 40][tier('thermo')] * 0.7 ? '#e2564a' : '#f2b632') : '#2aa392');
  });
  // cups on your counter
  if (heavy) document.querySelectorAll('#scene .pcup').forEach(el => {
    const i = +el.dataset.pc, g = G.guests.find(x => x.slot === i && x.state === 'waiting');
    const atGroup = g && jobs.some(j => j.g === g && j.key === 'brew');
    el.innerHTML = g && g.drink.cup && !atGroup ? cupAt(g.drink, passX(i), 336, 50) + artMark(g.drink, passX(i)) : g && !g.drink.cup ? `<path d="M${passX(i) - 16} 352 h32 l-4 36 h-24z" fill="none" stroke="rgba(247,239,226,.5)" stroke-width="2" stroke-dasharray="4 3"/>` : atGroup ? `<text x="${passX(i)}" y="374" text-anchor="middle" class="ptag2">Brewing</text>` : '';
    const rd = el.parentNode.querySelector('.pready'); if (rd) rd.setAttribute('opacity', g && ready(g) ? 1 : 0);
  });
  // patience rings and faces
  for (const g of G.guests) {
    const f = clamp(g.patience / g.maxP, 0, 1), col = f > 0.5 ? '#2aa392' : f > 0.25 ? '#f2b632' : '#e2564a';
    const ring = document.querySelector(`[data-gid="${g.id}"] .ring`);
    if (ring) { ring.setAttribute('stroke-dasharray', `${f * 56.5} 56.5`); ring.setAttribute('stroke', col); }
    const mood = g.state === 'leaving' ? g.mood : f > 0.5 ? 2 : f > 0.25 ? 1 : 0;
    if (mood !== g.shownMood) { g.shownMood = mood; const m = document.querySelector(`[data-gid="${g.id}"] .mouth`); if (m) m.setAttribute('d', MOUTHS[mood]); }
  }
}
function artMark(d, x) {
  if (!d.art) return '';
  const p = { heart: `<path d="M${x} 343 c-3 -4 -8 -1 -5 3 l5 5 l5 -5 c3 -4 -2 -7 -5 -3z" fill="#fbf6ec"/>`,
    tulip: `<circle cx="${x}" cy="346" r="3" fill="#fbf6ec"/><circle cx="${x}" cy="341" r="2.2" fill="#fbf6ec"/>`,
    rosetta: `<path d="M${x} 338 v12 M${x - 4} 341 q4 2 8 0 M${x - 5} 344 q5 2 10 0 M${x - 4} 347 q4 2 8 0" stroke="#fbf6ec" stroke-width="1.4" fill="none"/>`,
    free: `<circle cx="${x}" cy="345" r="3.5" fill="#fbf6ec"/>` }[d.art.pattern] || '';
  return p;
}

// ---------------- Tray: the selected order and its steps ----------------
const SICON = {
  cup: '<path d="M5 8h12l-1.5 11h-9z"/><path d="M17 10h1.5a2.5 2.5 0 010 5H16"/>',
  ice: '<rect x="5" y="5" width="7" height="7" rx="1.5"/><rect x="12" y="11" width="7" height="7" rx="1.5"/>',
  syrup: '<path d="M9 3h6v4l2 2v12H7V9l2-2z"/><path d="M7 13h10"/>',
  water: '<path d="M12 3c3 5 6 8 6 11a6 6 0 01-12 0c0-3 3-6 6-11z"/>',
  grind: '<path d="M7 3h10l-2 6H9z"/><rect x="6" y="9" width="12" height="8" rx="2"/><path d="M9 17v3h6v-3"/>',
  tamp: '<rect x="9" y="3" width="6" height="8" rx="3"/><path d="M6 12h12v3H6z"/><path d="M5 18h14"/>',
  brew: '<rect x="4" y="3" width="16" height="7" rx="2"/><path d="M9 10v3h6v-3M12 13v3"/><path d="M8 17h8l-1 4H9z"/>',
  milk: '<path d="M7 6h9l1 3-1 11H8L7 9z"/><path d="M16 6l3-2M8 13h8"/>',
  pour: '<path d="M4 9h9l1 2-1 7H5z"/><path d="M13 10l5-3"/><path d="M18 12v6"/>',
  top: '<path d="M8 4h8v5l-2 2v9h-4v-9l-2-2z"/><path d="M10 7h4"/>'
};
function renderTray() {
  const g = active(), T = $('steps');
  $('orderName').textContent = g ? `${g.name} · ${g.spec.name}` : (G.running ? 'No order selected' : 'The café is closed');
  $('orderMods').textContent = g ? (g.spec.mods.join(' · ') || 'Classic recipe') : (G.running ? 'Tap a cup on your counter' : '');
  $('bellBtn').disabled = !g;
  $('bellBtn').classList.toggle('ready', !!(g && ready(g)));
  if (!G.running) { T.innerHTML = `<button class="big" id="openInline">${S.tutDone ? 'Open the café' : 'Start the tutorial'}</button><p class="note" style="text-align:center;margin:8px 0 0">${S.tutDone ? 'Guests will start lining up at the counter.' : 'A short guided latte, then your first shift.'}</p>`; $('openInline').onclick = startShift; applyHint(true); return; }
  if (!g) { T.innerHTML = `<p class="note" style="text-align:center;padding:16px 8px">${G.guests.some(x => x.state === 'waiting') ? 'Tap a cup on your counter to work on that order.' : 'Waiting for guests…'}</p>`; applyHint(true); return; }
  if (choice && choice.g === g) { renderChoice(g, choice.key); applyHint(true); return; }
  const detail = mode() !== 'pro';
  T.innerHTML = `<div class="stepgrid">${g.steps.map(k => { const st = g.state_[k], dep = deps(g, k).filter(x => !isDone(g, x));
    return `<button class="step ${st}" data-step="${k}"><span class="sbar"></span><svg viewBox="0 0 24 24">${SICON[STEP[k].icon]}</svg>
      <b>${STEP[k].name}</b><small>${st === 'done' ? 'Done' : st === 'running' ? 'Working…' : st === 'queued' ? (dep.length ? 'Waits for ' + STEP[dep[0]].name.toLowerCase() : 'Waiting for machine') : detail ? stepDetail(g, k) : 'Tap to start'}</small></button>`; }).join('')}</div>`;
  T.querySelectorAll('[data-step]').forEach(b => b.onclick = () => tapStep(g, b.dataset.step));
  applyHint(true);
}
function liveTray() {
  const g = active(); if (!g) return;
  for (const j of jobs) if (j.g === g) { const b = document.querySelector(`[data-step="${j.key}"] .sbar`); if (b) b.style.width = clamp(j.t / j.dur * 100, 0, 100) + '%'; }
}
function renderChoice(g, key) {
  const T = $('steps'), c = g.choices, s = g.spec;
  let body = '', ok = () => true;
  const tmp = choice.tmp || (choice.tmp = {});
  if (key === 'cup') body = `<div class="cups">${CUP_ORDER.map(k => `<button class="cupbtn${tmp.cup === k ? ' on' : ''}" data-c="cup:${k}">${cupSVG(k, null)}<b>${CUPS[k].name}</b><span>${CUPS[k].size}</span></button>`).join('')}</div>`, ok = () => tmp.cup;
  if (key === 'steam' || key === 'coldmilk') {
    const milks = Object.keys(MILKS).filter(k => k === 'whole' || k === 'skim' || (k === 'half' ? S.lvl >= 9 : S.lvl >= 2));
    body = `<span class="lbl">Milk · ${s.milk} ml</span><div class="chiprow">${milks.map(k => `<button class="chip${tmp.milk === k ? ' on' : ''}" data-c="milk:${k}"><span class="dot" style="background:${MILKS[k].color}"></span>${MILKS[k].name}</button>`).join('')}</div>
      ${key === 'steam' ? `<span class="lbl">Foam</span><div class="chiprow">${['thin', 'med', 'thick', 'dollop'].map(k => `<button class="chip${tmp.foam === k ? ' on' : ''}" data-c="foam:${k}">${FOAMS[k].name}</button>`).join('')}</div>` : ''}`;
    ok = () => tmp.milk && (key === 'coldmilk' || tmp.foam);
  }
  if (key === 'syrup') {
    tmp.pumps = tmp.pumps || {};
    const syr = Object.entries(SYRUPS).filter(([k, v]) => v.lvl <= S.lvl);
    body = `<span class="lbl">Tap to add a pump · long list scrolls</span><div class="chiprow wrap">${syr.map(([k, v]) => `<button class="chip" data-c="pump:${k}"><span class="dot" style="background:${v.color}"></span>${v.name}${tmp.pumps[k] ? `<span class="n">${tmp.pumps[k]}</span>` : ''}</button>`).join('')}<button class="chip" data-c="clear:1">Reset</button></div>`;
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
  T.innerHTML = `<div class="choice"><b>${STEP[key].name}</b>${body}<div class="pair"><button class="big" id="chOk">Start</button><button class="big red" id="chNo">Cancel</button></div></div>`;
  T.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
    const [k, v] = b.dataset.c.split(':'); SFX.play('tap');
    if (k === 'pump') tmp.pumps[v] = (tmp.pumps[v] || 0) + 1; else if (k === 'clear') tmp.pumps = {};
    else if (k === 'top') tmp.tops = tmp.tops.includes(v) ? tmp.tops.filter(x => x !== v) : [...tmp.tops, v];
    else tmp[k] = v;
    renderChoice(g, key);
  });
  $('chNo').onclick = () => { choice = null; renderTray(); };
  $('chOk').onclick = () => {
    if (!ok()) { toast('Choose first'); return; }
    g.choices[key] = key === 'cup' ? tmp.cup : key === 'syrup' ? tmp.pumps : key === 'top' ? tmp.tops : key === 'pour' ? { art: tmp.art } : { milk: tmp.milk, foam: tmp.foam };
    choice = null; g.state_[key] = 'queued'; tryStart(g, key, true); renderTray();
  };
}

// ---------------- Hints and glow ----------------
let hintEl = null, hintKey = '';
function nextHint() {
  const m = mode();
  if (!G.running) return { text: S.tutDone ? 'The café is closed. Tap Open the café to start a shift.' : 'Tap Start the tutorial to learn the bar.', sel: '#openInline' };
  const g = active(), waiting = G.guests.filter(x => x.state === 'waiting');
  if (G.tutorial && !g) return waiting.length ? { text: TUT.select, slot: waiting[0].slot, tut: true } : { text: 'Your first guest is coming in…', tut: true };
  if (m === 'pro') return null;
  if (!g) return waiting.length ? { text: `Tap ${waiting[0].name}'s cup to take the order`, slot: waiting[0].slot } : { text: 'Waiting for the next guest…' };
  if (choice) return { text: 'Choose what this drink needs, then tap Start' };
  const rdOther = !G.tutorial && !ready(g) && waiting.find(x => x !== g && ready(x));
  if (rdOther) return { text: `${rdOther.name}'s ${rdOther.spec.name.toLowerCase()} is ready. Tap ${rdOther.name}'s cup, then ring the bell.`, slot: rdOther.slot, urgent: true };
  if (ready(g)) return { text: G.tutorial ? TUT.serve : `${g.spec.name} is ready. Ring the bell to serve ${g.name}!`, sel: '#bellBtn', urgent: true, tut: G.tutorial };
  const idle = g.steps.filter(k => g.state_[k] === 'idle');
  const startable = idle.filter(k => canStart(g, k));
  const k = G.tutorial ? idle[0] : startable[0] || idle[0];
  if (!k) {
    const other = waiting.find(x => x !== g && x.steps.some(s => x.state_[s] === 'idle'));
    if (G.tutorial) return { text: TUT.waitbrew, tut: true };
    return other ? { text: `The machines are working. Take the next order: tap ${other.name}'s cup.`, slot: other.slot } : { text: 'The machines are working…' };
  }
  const eq = { grind: 'grind', tamp: 'grind', brew: 'brew', water: 'brew', steam: 'steam', pour: 'steam' }[k];
  if (G.tutorial) { const running = jobs.some(j => j.g === g && j.key === 'brew') || g.state_.brew === 'queued'; return { text: k === 'steam' && running ? TUT.steam : TUT[k] || `Tap ${STEP[k].name}`, sel: `[data-step="${k}"]`, eq, tut: true }; }
  const hint = m === 'easy' ? `Tap ${STEP[k].name}: ${stepDetail(g, k)}` : `Next for ${g.name}: ${STEP[k].name}`;
  return { text: hint, sel: m === 'easy' ? `[data-step="${k}"]` : null, eq: m === 'easy' ? eq : null };
}
function applyHint(force) {
  const a = nextHint(), sel = a && a.sel ? document.querySelector(a.sel) : null;
  if (hintEl && hintEl !== sel) hintEl.classList.remove('glow');
  if (sel) sel.classList.add('glow'); hintEl = sel;
  const key = a ? a.text + (a.urgent ? '!' : '') : '';
  if (key !== hintKey || force) {
    hintKey = key; $('hintText').textContent = a ? a.text : '';
    $('hint').classList.toggle('urgent', !!(a && a.urgent)); $('hint').classList.toggle('tut', !!(a && a.tut));
  }
  document.querySelectorAll('#scene .eqglow').forEach(r => r.classList.toggle('next', !!(a && a.eq === r.dataset.glow)));
  document.querySelectorAll('#scene .slot').forEach(r => r.classList.toggle('next', !!(a && a.slot === +r.dataset.slot)));
  const ar = document.getElementById('arrow');
  if (ar) {
    let pos = null;
    if (a && a.slot != null) pos = [passX(a.slot), 322];
    else if (a && a.eq) { const b = EQ[a.eq]; pos = [b[0] + b[2] / 2, b[1] + 2]; }
    ar.setAttribute('opacity', pos ? 1 : 0); if (pos) ar.setAttribute('transform', `translate(${pos[0]},${pos[1]})`);
  }
}

// ---------------- Main loop ----------------
let last = performance.now(), frameN = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  try { tick(dt); } catch (e) { console.error(e); }
  requestAnimationFrame(frame);
}
function tick(dt) {
  const gone = g => g.state === 'leaving' && (!G.running || G.t >= g.goneAt);
  if (G.guests.some(gone)) { G.guests = G.guests.filter(g => !gone(g)); renderScene(); }
  if (G.running) {
    G.t += dt;
    if (G.tutorial && G.tutSpec && G.t >= G.tutSpawnAt) { spawnGuest(G.tutSpec, { name: 'Mia' }); G.tutSpec = null; G.activeId = null; }
    for (const g of G.guests) if (g.state === 'walking' && G.t >= g.arriveAt) { g.state = 'waiting'; renderScene(); if (!active() && !G.tutorial) selectGuest(g.id); else renderTray(); }

    if (!G.practice && !G.tutorial) {
      G.spawnIn -= dt;
      const here = G.guests.filter(g => g.state !== 'leaving').length;
      if (G.spawnIn <= 0 && G.t < G.dur) {
        if (here < capacity()) spawnGuest();
        const base = clamp(19 - S.lvl * 0.6 - (S.rep - 3) * 2, 7, 21);
        G.spawnIn = base * (mode() === 'easy' ? 1.2 : 1) * (isRush() ? 0.6 : 1) / (tier('sign') ? 1.2 : 1) * rnd(0.8, 1.2);
      }
      for (const g of G.guests) { if (g.state !== 'waiting') continue; g.patience -= dt; if (g.patience <= 0) walkout(g); }
      if (G.t >= G.dur && !G.guests.some(g => g.state !== 'leaving') && !G.ended) endShift();
    }
  }
  tickJobs(dt);
  liveScene(); liveTray();
  if (++frameN % 5 === 0) { applyHint(); liveClock(); }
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
  if (G.practice && !G.guests.some(g => g.state !== 'leaving')) endPractice();
}
function heroCup() { const s = specFor(DRINK.cappuccino, 20, false), d = idealDrink(s); return cupSVG('cap', d); }
function modePicker() {
  return `<div class="list">${Object.entries(MODES).map(([k, m]) => `<button class="toggle${(S.settings.mode || 'easy') === k ? ' on' : ''}" data-mode="${k}"><span><b>${m.name}</b><br><small class="note">${m.text}</small></span><span class="sw"></span></button>`).join('')}</div>`;
}
function bindModePicker(reopen) { document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.settings.mode = b.dataset.mode; save(); reopen(); renderTray(); }); }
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
    <p>You're the barista. You see the café the way a barista does: guests at the counter, your machines on the back bar, and their cups right in front of you.</p>
    <ul class="checks">
      <li class="g"><i>1</i><span>One tap per step<small>Tap a step and the machine does it: the grinder doses and tamps, the machine pulls the shot, the wand steams the milk.</small></span></li>
      <li class="g"><i>2</i><span>Juggle orders<small>While machines work, switch to the next guest's cup and start their drink.</small></span></li>
      <li class="g"><i>3</i><span>Follow the glow<small>In Easy mode the next step glows and the hint bar explains it.</small></span></li>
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
    updateTop(); renderScene(); openShop();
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
    S = fresh(); save(); resetArmed = false; G.running = false; G.tutorial = false; G.guests = []; resetBar(); renderAll(); openHome();
  };
}

// ---------------- Top bar & boot ----------------
function updateTop() {
  $('lvlNum').textContent = S.lvl; $('lvlFill').style.width = (S.xp / xpNeed(S.lvl) * 100) + '%';
  $('coins').textContent = S.coins; $('rep').textContent = S.rep.toFixed(1);
  $('soundBtn').classList.toggle('off', S.settings.muted);
}
function renderAll() { updateTop(); renderScene(); renderTray(); liveClock(); }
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
$('bellBtn').onclick = serve;

fillQuests();
renderAll();
openHome();
requestAnimationFrame(frame);

// Test hooks (used by automated checks)
window.__bc = { get S() { return S; }, G, evaluate, specFor, spawnGuest, serve, startShift, startTutorial, tick, addXp, tapStep, nextHint, ready, get jobs() { return jobs; }, buildSteps };
}
