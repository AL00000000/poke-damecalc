'use strict';
// 画面。状態 state を持ち、変わるたびに描き直す（スライダーを動かしている間だけは数字と結果だけ書き換える）。
const D = window.DATA;
const SP = {};
D.species.forEach(s => { SP[s.key] = s; });
for (const [n, m] of Object.entries(D.moves)) m.name = n;
const BASE_KEY = {};
D.species.forEach(s => { if (s.mega) { const b = D.species.find(x => !x.mega && x.name === s.base); if (b) BASE_KEY[s.key] = b.key; } });
// メガ進化の切り替え（本人の指示・2026-12-08）。元の姿のキー → メガのキー一覧
const MEGAS = {};
Object.entries(BASE_KEY).forEach(([m, b]) => (MEGAS[b] = MEGAS[b] || []).push(m));
const megaAlts = key => BASE_KEY[key] ? [BASE_KEY[key], ...MEGAS[BASE_KEY[key]].filter(k => k !== key)] : (MEGAS[key] || []);
const usageOf = key => D.usage[key] || D.usage[BASE_KEY[key]] || null;
const SORTED = D.species.slice().sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) || (a.mega - b.mega) || a.key.localeCompare(b.key));

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const kata = s => String(s || '').replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/\s/g, '').toLowerCase();
const tchip = t => `<span class="t" style="background:${C.TYPE_COLOR[t]}">${C.TYPE_JA[t]}</span>`;
const STAT_JA = { H: 'HP', A: '攻撃', B: '防御', C: '特攻', D: '特防', S: '素早さ' };
const STORE = 'poke-damecalc-v1';
const STATE_VER = 2;  // 保存の版。初期値の決め方を変えたら上げる

// ------------------------------------------------------------ 状態
function grounded(sp, ability) { return !sp.types.includes('Flying') && ability !== 'ふゆう'; }
function defaultAbility(sp) {
  const u = usageOf(sp.key);
  if (u && !sp.mega && u.abilities.length && sp.abilities.includes(u.abilities[0][0])) return u.abilities[0][0];
  return sp.abilities[0] || '';
}
// 能力ポイントの初期値＝バトルデータベース（使用率取得アプリ）の配分1位（本人の指示・2026-12-08）。
// 「＋余り」は振り先が分からないので入れない。データが無いポケモンだけ、攻撃側は攻撃・特攻32、防御側は無振り
function defaultPts(key, role) {
  const u = usageOf(key);
  const top = u && u.spreads && u.spreads[0];
  if (top) {
    const pt = { H: 0, A: 0, B: 0, C: 0, D: 0, S: 0 };
    for (const [k, v] of Object.entries(top[2])) if (k in pt && /^\d+$/.test(v)) pt[k] = Math.min(32, +v);
    return pt;
  }
  return { H: 0, A: role === 'att' ? 32 : 0, B: 0, C: role === 'att' ? 32 : 0, D: 0, S: 0 };
}
// 性格の初期値＝バトルデータベースの性格1位（本人の指示・2026-12-08）。無補正の性格やデータ無しは全部 x1.0
function defaultNat(key) {
  const nat = { A: 1, B: 1, C: 1, D: 1, S: 1 };
  const u = usageOf(key);
  const nt = u && u.natures && u.natures[0] && C.NATURES[u.natures[0][0]];
  if (nt) { nat[nt[0]] = 1.1; nat[nt[1]] = 0.9; }
  return nat;
}
function newSide(key, role) {
  const sp = SP[key];
  const ab = defaultAbility(sp);
  return {
    key, ability: ab, item: 'なし',
    pt: defaultPts(key, role),
    nat: defaultNat(key), rank: { A: 0, B: 0, C: 0, D: 0, S: 0 },
    burn: false, charge: false, flashfire: false, pinch: false, grounded: grounded(sp, ab),
    reflect: false, lightscreen: false, hpNow: null,
  };
}
function learnable(key) {
  const sp = SP[key];
  const set = new Set(sp.moves);
  const u = usageOf(key);
  if (u) u.moves.forEach(([n]) => { if (D.moves[n]) set.add(n); });
  return set;
}
function defaultMove(key) {
  const u = usageOf(key);
  if (u) for (const [n] of u.moves) if (D.moves[n] && !D.moves[n].var) return n;
  const sp = SP[key];
  let best = null, bv = -1;
  for (const n of learnable(key)) {
    const m = D.moves[n]; if (m.var) continue;
    const v = m.power * (sp.types.includes(m.type) ? 1.5 : 1);
    if (v > bv) { bv = v; best = n; }
  }
  return best || Object.keys(D.moves)[0];
}
function newAttack(key) { return { side: newSide(key, 'att'), move: defaultMove(key), power: null, hits: null, crit: false }; }

let state;
function initState() {
  const a = SORTED[0].key, d = SORTED[1].key;
  return { ver: STATE_VER, attacks: [newAttack(a)], cur: 0, def: newSide(d, 'def'), weather: '', field: '' };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && s.attacks?.length && SP[s.def?.key] && s.attacks.every(x => SP[x.side?.key] && D.moves[x.move])) {
      const ok = (side, pool) => { if (side.item !== 'なし' && !pool.some(([v]) => v === side.item)) side.item = 'なし'; };
      s.attacks.forEach(x => ok(x.side, C.ATK_ITEMS)); ok(s.def, C.DEF_ITEMS);
      // 初期値（配分・性格＝バトルデータベース1位）を変えた版より前の保存は、ポケモンと技はそのままで配分と性格だけ入れ直す
      if (s.ver !== STATE_VER) {
        s.attacks.forEach(x => { x.side.pt = defaultPts(x.side.key, 'att'); x.side.nat = defaultNat(x.side.key); });
        s.def.pt = defaultPts(s.def.key, 'def'); s.def.nat = defaultNat(s.def.key);
        s.ver = STATE_VER;
      }
      return s;
    }
  } catch (e) { /* 壊れていたら初期化 */ }
  return initState();
}
// ---- 前回の設定と履歴（本人の指示・2026-12-08）
// mem[種キー] = 最後に使ったときの配分・性格・特性・持ち物（攻撃側/防御側で別）・技。画面を保存するたびに今出ているポケモンぶんを更新する
// hist = 最近選んだポケモン10体（新しい順）
const MEM_STORE = 'poke-damecalc-mem';
let MEM = (() => { try { return JSON.parse(localStorage.getItem(MEM_STORE)) || {}; } catch (e) { return {}; } })();
MEM.mem = MEM.mem || {}; MEM.hist = MEM.hist || []; MEM.pins = MEM.pins || [];
// 配分の履歴（本人の指示・2026-12-08）：攻守交代・別のポケモンへの切り替えのたびに、その時の配分を1件として種ごとに残す
MEM.ph = MEM.ph || {};
MEM.pend = MEM.pend || {};  // 仮メモ（型(仮)1）：ポケモンごとに [{text, cat}]。「型管理ツールに登録」で型に入れて消す
function snapshot(side, role) {
  const list = MEM.ph[side.key] || [];
  const e = { t: Date.now(), role, pt: { ...side.pt }, nat: { ...side.nat } };
  const same = list[0] && JSON.stringify(list[0].pt) === JSON.stringify(e.pt) && JSON.stringify(list[0].nat) === JSON.stringify(e.nat);
  if (same) list[0].t = e.t; else list.unshift(e);  // 直前と同じ配分なら時刻だけ更新（同じものが並ばないように）
  MEM.ph[side.key] = list.slice(0, 20);
  localStorage.setItem(MEM_STORE, JSON.stringify(MEM));
}
function natName(nat) {
  const up = Object.keys(nat).find(k => nat[k] === 1.1), dn = Object.keys(nat).find(k => nat[k] === 0.9);
  if (!up || !dn) return '補正なし';
  return Object.keys(C.NATURES).find(n => C.NATURES[n][0] === up && C.NATURES[n][1] === dn) || `${up}↑${dn}↓`;
}
const ptText = pt => ['H', 'A', 'B', 'C', 'D', 'S'].filter(k => pt[k]).map(k => k + pt[k]).join(' ') || '無振り';
function remember() {
  const now = Date.now();
  const put = (side, extra) => {
    const m = MEM.mem[side.key] || {};
    MEM.mem[side.key] = { ...m, pt: { ...side.pt }, nat: { ...side.nat }, ability: side.ability, ...extra, t: now };
  };
  state.attacks.forEach(a => put(a.side, { attItem: a.side.item, move: a.move }));
  put(state.def, { defItem: state.def.item });
  localStorage.setItem(MEM_STORE, JSON.stringify(MEM));
}
function pushHist(key) {
  MEM.hist = [key, ...MEM.hist.filter(k => k !== key)].slice(0, 10);
  localStorage.setItem(MEM_STORE, JSON.stringify(MEM));
}
// ポケモンを出す：前回の設定があれば復元して印を付ける。返り値 {side, move}
function makeSide(key, role) {
  const side = newSide(key, role);
  const m = MEM.mem[key];
  let move = role === 'att' ? defaultMove(key) : null;
  if (m) {
    side.pt = { ...side.pt, ...m.pt }; side.nat = { ...side.nat, ...m.nat };
    if (SP[key].abilities.includes(m.ability)) side.ability = m.ability;
    const it = role === 'att' ? m.attItem : m.defItem;
    const pool = role === 'att' ? C.ATK_ITEMS : C.DEF_ITEMS;
    if (it && (it === 'なし' || pool.some(([v]) => v === it))) side.item = it;
    side.grounded = grounded(SP[key], side.ability) && side.item !== 'ふうせん';
    if (role === 'att' && m.move && D.moves[m.move]) move = m.move;
    side.restoredAt = m.t || Date.now();
  }
  return { side, move };
}
const save = () => { localStorage.setItem(STORE, JSON.stringify(state)); remember(); };
state = load();
const atk = () => state.attacks[state.cur];


function renderPanels() {
  const n = state.attacks.length;
  $('attStats').innerHTML = panelHtml(atk().side, 'att', 'att' + state.cur, n > 1 ? `攻撃側の配分（攻撃${state.cur + 1}）` : '攻撃側の配分');
  $('defStats').innerHTML = panelHtml(state.def, 'def', 'def', '防御側の配分');
}
// スライダーを動かしている最中は描き直さず、数字と他のスライダーだけ合わせる
function refreshLive(active) {
  const sideBy = sk => (sk === 'def' ? state.def : state.attacks[+sk.slice(3)]?.side);
  document.querySelectorAll('[data-lbl]').forEach(el => {
    const [sk, k] = el.dataset.lbl.split('-'); const side = sideBy(sk); if (!side) return;
    const v = C.stat(SP[side.key], side, k);
    el.textContent = el.dataset.plain ? v : `${v} (${side.pt[k]})`;
  });
  document.querySelectorAll('[data-ptlbl]').forEach(el => { const [sk, k] = el.dataset.ptlbl.split('-'); const side = sideBy(sk); if (side) el.textContent = side.pt[k]; });
  document.querySelectorAll('[data-sync]').forEach(el => { if (el === active) return; const [sk, k] = el.dataset.sync.split('-'); const side = sideBy(sk); if (side) el.value = side.pt[k]; });
  document.querySelectorAll('[data-hbd]').forEach(el => { const side = sideBy(el.dataset.hbd); if (side) el.innerHTML = hbdHtml(side); });
  document.querySelectorAll('[data-total]').forEach(el => {
    const side = sideBy(el.dataset.total); if (!side) return;
    const t = Object.values(side.pt).reduce((a, b) => a + b, 0);
    el.textContent = `合計 ${t} / 66（残り ${66 - t}）`; el.classList.toggle('over', t > 66);
  });
}
// 同じポケモンの攻撃カードは同じ個体として配分と性格をそろえる（ムーンフォースとアクアジェットのアシレーヌは同じ）
function syncSame() {
  const cur = atk();
  state.attacks.forEach(a => { if (a !== cur && a.side.key === cur.side.key) { a.side.pt = { ...cur.side.pt }; a.side.nat = { ...cur.side.nat }; } });
}

// ------------------------------------------------------------ 計算
function sideForCalc(side) {
  const sp = SP[side.key];
  const max = C.stat(sp, side, 'H');
  let hpNow = side.hpNow == null ? max : Math.max(1, Math.min(max, side.hpNow));
  // ミミッキュの「ばけのかわ」：はがれたときの1/8ダメージが入った状態で計算する（本人の指示・2026-12-08）
  if (side === state.def && side.disguise && isMimikyu(side)) hpNow = Math.max(1, hpNow - Math.floor(max / 8));
  return { ...side, hpNow, hpPct: side.pinch ? 33 : 100 };
}
const isMimikyu = side => (SP[side.key].base || SP[side.key].name || '').includes('ミミッキュ') || SP[side.key].name.includes('ミミッキュ');

// ------------------------------------------------------------ 定数ダメージ・回復（本人の指示・2026-12-08）
// 毎ターン、攻撃のあとに上から順に処理する：すなあらし → グラスフィールド → 持ち物（たべのこし） → やどりぎ → どく/もうどく/やけど → 自分で足したもの。
// 途中でHPが0になったら、その後の回復は入れない。オボンのみはHPが半分以下になった直後（多段技の途中でも）に1/4回復・1回だけ。
// 攻撃が1つなら「同じ技を毎ターン使う」、2つ以上ならカードの順に1ターンずつ使うとして、落ちる確率を出す
const SAND_IMMUNE_AB = ['すながくれ', 'すなかき', 'すなのちから', 'ぼうじん', 'マジックガード'];
function resAuto(k) {
  const d = state.def, sp = SP[d.key];
  if (k === 'sand') {
    if (state.weather !== 'sand') return { ok: false, why: '天候がすなあらしのときだけ' };
    if (sp.types.some(t => ['Rock', 'Ground', 'Steel'].includes(t))) return { ok: false, why: 'いわ・じめん・はがねは受けない' };
    if (SAND_IMMUNE_AB.includes(d.ability)) return { ok: false, why: `${d.ability}で受けない` };
    return { ok: true };
  }
  if (k === 'grassy') {
    if (state.field !== 'grassy') return { ok: false, why: 'グラスフィールドのときだけ' };
    if (!d.grounded) return { ok: false, why: '地面にいないので回復しない' };
    return { ok: true };
  }
  return { ok: false };
}
function resSteps(turn) {
  const d = state.def, sp = SP[d.key], R = state.res || {};
  const max = C.stat(sp, d, 'H');
  const mg = d.ability === 'マジックガード';
  const amt = (n, m) => Math.max(1, Math.floor(max * n / m));
  const out = [];
  const dmg = (name, v) => { if (!mg) out.push({ name, delta: -v }); };
  if (R.sand !== false && resAuto('sand').ok) dmg('すなあらし', amt(1, 16));
  if (R.grassy !== false && resAuto('grassy').ok) out.push({ name: 'グラスフィールド', delta: amt(1, 16) });
  if (R.hold === 'leftovers') out.push({ name: 'たべのこし', delta: amt(1, 16) });
  if (R.seed) dmg('やどりぎのタネ', amt(1, 8));
  if (R.status === 'psn' || R.status === 'tox') {
    if (d.ability === 'ポイズンヒール') out.push({ name: 'ポイズンヒール', delta: amt(1, 8) });
    else if (R.status === 'psn') dmg('どく', amt(1, 8));
    else dmg(`もうどく(${Math.min(turn, 15)}/16)`, amt(Math.min(turn, 15), 16));
  }
  if (R.status === 'brn') dmg('やけど', d.ability === 'たいねつ' ? amt(1, 32) : amt(1, 16));
  for (const c of R.custom || []) {
    if (!(c.n > 0 && c.m > 0)) continue;
    if (c.sign < 0) dmg(`ダメージ1/${c.m}×${c.n}`, amt(c.n, c.m)); else out.push({ name: `回復1/${c.m}×${c.n}`, delta: amt(c.n, c.m) });
  }
  return out;
}
// オボンのみは防御側の持ち物の欄で選ぶ（本人の指示・2026-12-10。以前は定数の「回復の持ち物」に入れていた）
const resSitrus = () => state.def.item === 'オボンのみ' || (state.res || {}).hold === 'sitrus';
const resActive = () => resSteps(1).length > 0 || resSitrus();
// hitsOf(t) = t ターン目の攻撃の各発の16通り（効果なしなら []）。返り値＝各ターンの終わりまでに落ちている確率
function resKo(hitsOf, turns, noSteps) {
  const d = sideForCalc(state.def), max = C.stat(SP[d.key], d, 'H');
  const sit = resSitrus();
  const after = (h, b) => {
    if (h <= 0) return 0;
    if (h > max) h = max;
    if (b && h * 2 <= max) { h = Math.min(max, h + Math.floor(max / 4)); b = 0; }
    return h * 2 + b;
  };
  const add = (n, k, p) => n.set(k, (n.get(k) || 0) + p);
  let m = new Map([[d.hpNow * 2 + (sit ? 1 : 0), 1]]);
  const out = [];
  for (let t = 1; t <= turns; t++) {
    for (const rolls of hitsOf(t)) {
      const n = new Map();
      for (const [k, p] of m) { if (k < 2) { add(n, 0, p); continue; } for (const r of rolls) add(n, after((k >> 1) - r, k & 1), p / 16); }
      m = n;
    }
    for (const st of noSteps ? [] : resSteps(t)) {
      const n = new Map();
      for (const [k, p] of m) add(n, k < 2 ? 0 : after((k >> 1) + st.delta, k & 1), p);
      m = n;
    }
    out.push(m.get(0) || 0);
  }
  return out;
}
function koTextRes(hits, noSteps) {
  const ps = resKo(() => hits, 10, noSteps);
  const n = ps.findIndex(p => p > 0) + 1;
  if (!n) return { text: '10発でも落ちない', sure: false };
  if (ps[n - 1] >= 1 - 1e-12) return { text: `確定 ${n} 発`, sure: true, n };
  return { text: `乱数 ${n} 発 (${pctTxt(ps[n - 1])})`, sure: false, n };
}
// 「2.34%」→ 耐える確率「97.66%」（「0.01%未満」なら「99.99%超」）
const survTxt = t => /未満/.test(t) ? '99.99%超' : (100 - parseFloat(t)).toFixed(2) + '%';
const pctTxt = p => p < 0.0001 ? '0.01%未満' : (p * 100).toFixed(2) + '%';
function resSummary() {
  const st = resSteps(1);
  const d = sideForCalc(state.def), max = C.stat(SP[d.key], d, 'H');
  const parts = st.map(x => `${x.name} ${x.delta > 0 ? '+' : '−'}${Math.abs(x.delta)}`);
  if (st.some(x => x.name.startsWith('もうどく'))) parts.push('（もうどくは毎ターン1/16ずつ増える）');
  const sit = resSitrus() ? `　オボンのみ：HP半分以下になった直後に +${Math.floor(max / 4)}（1回）` : '';
  return `${parts.length ? '毎ターン攻撃のあと：' + parts.join(' → ') : ''}${sit}${state.def.ability === 'マジックガード' ? '　マジックガードで定数ダメージは受けない' : ''}`;
}
function resHtml() {
  const R = state.res || {}, d = state.def, sp = SP[d.key], max = C.stat(sp, d, 'H');
  const amt = (n, m) => Math.max(1, Math.floor(max * n / m));
  const auto = (k, label, sign) => {
    const a = resAuto(k);
    return `<label class="ck ${a.ok ? '' : 'dis'}" title="${a.ok ? '天候・フィールドから自動で入る。外すと入れない' : esc(a.why)}"><input type="checkbox" data-act="resck" data-k="${k}" ${a.ok && R[k] !== false ? 'checked' : ''} ${a.ok ? '' : 'disabled'}>${label} <span class="rv">${sign}${amt(1, 16)}</span></label>`;
  };
  const opt = (v, l, cur) => `<option value="${v}" ${v === (cur || '') ? 'selected' : ''}>${l}</option>`;
  if (R.hold === 'sitrus') { R.hold = ''; d.item = 'オボンのみ'; }  // 古い保存の移しかえ
  if (R.hold === 'sludge') R.hold = '';  // くろいヘドロは消した（本人の指示・2026-12-10）
  const holdV = R.hold === 'leftovers' ? `+${amt(1, 16)}` : R.hold === 'sitrus' ? `+${amt(1, 4)}（半分以下で1回）` : '';
  const stV = R.status === 'psn' ? (d.ability === 'ポイズンヒール' ? `+${amt(1, 8)}` : `−${amt(1, 8)}`) : R.status === 'tox' ? (d.ability === 'ポイズンヒール' ? `+${amt(1, 8)}` : `−${amt(1, 16)}, −${amt(2, 16)}, …`) : R.status === 'brn' ? `−${d.ability === 'たいねつ' ? amt(1, 32) : amt(1, 16)}` : '';
  const custom = (R.custom || []).map((c, i) => `<div class="rescus"><select data-act="rescs" data-i="${i}">${opt('-1', 'ダメージ', String(c.sign))}${opt('1', '回復', String(c.sign))}</select>
      <select data-act="resm" data-i="${i}">${[16, 8, 6].map(m => opt(String(m), `1/${m}`, String(c.m))).join('')}</select> × <input type="number" min="1" data-act="resn" data-i="${i}" value="${c.n || ''}" title="何倍か（1/16×3＝3/16）">
      <span class="rv">${c.n > 0 && c.m > 0 ? (c.sign < 0 ? '−' : '+') + amt(c.n, c.m) : ''}</span><button class="resdel" data-act="resdel" data-i="${i}" title="消す">×</button></div>`).join('');
  return `<div class="res"><div class="restitle">定数ダメージ・回復 <small>毎ターン攻撃のあとに上から順に</small></div>
    <div class="resrow">${auto('sand', 'すなあらし', '−')}${auto('grassy', 'グラスフィールド', '+')}</div>
    <div class="resrow"><select data-act="reshold">${opt('', '回復の持ち物：なし', R.hold)}${opt('leftovers', 'たべのこし（1/16回復）', R.hold)}</select><span class="rv">${holdV}</span></div>
    <div class="resrow"><label class="ck"><input type="checkbox" data-act="resck" data-k="seed" ${R.seed ? 'checked' : ''}>やどりぎのタネ <span class="rv">−${amt(1, 8)}</span></label>
      <select data-act="resst">${opt('', '状態異常：なし', R.status)}${opt('psn', 'どく（1/8）', R.status)}${opt('tox', 'もうどく（1/16ずつ増える）', R.status)}${opt('brn', 'やけど（1/16）', R.status)}</select><span class="rv">${stV}</span></div>
    ${custom}<button class="resadd" data-act="resadd">＋ 定数を足す（1/16・1/8・1/6 × n）</button></div>`;
}
function runOne(a) {
  const mv = D.moves[a.move];
  const env = { weather: state.weather, field: state.field };
  return C.calc(sideForCalc(a.side), SP[a.side.key], sideForCalc(state.def), SP[state.def.key], mv,
    { power: a.power, hits: a.hits, crit: a.crit, knockItem: a.knockItem !== false, protean: a.protean !== false }, env);
}
function koText(one, hp) {
  const r = C.nko(one, hp);
  if (!r.n) return { text: '10発でも落ちない', sure: false };
  if (r.p >= 1 - 1e-12) return { text: `確定 ${r.n} 発`, sure: true, n: r.n };
  return { text: `乱数 ${r.n} 発 (${pctTxt(r.p)})`, sure: false, n: r.n };
}
const sumMin = hits => hits.reduce((s, h) => s + h[0], 0);
const sumMax = hits => hits.reduce((s, h) => s + h[15], 0);

// ------------------------------------------------------------ 描画
// 特性で天候・フィールドを自動で切り替える（本人の指示・2026-12-08）。ひでり→はれ、グラスメイカー→グラスフィールド など。
// 出ているポケモンの特性が変わったときだけ合わせ直す（特性が同じあいだは手で選んだ天候・フィールドを残す）。
// その特性がいなくなったら、自動で入れた天候・フィールドは消す。切り替えたら選択欄を光らせて知らせる（音はなし）
const ENV_AB = {
  weather: { ひでり: 'sun', あめふらし: 'rain', すなおこし: 'sand', ゆきふらし: 'snow' },
  field: { グラスメイカー: 'grassy', エレキメイカー: 'electric', サイコメイカー: 'psychic', ミストメイカー: 'misty' },
};
const ENV_JA = { sun: 'はれ', rain: 'あめ', sand: 'すなあらし', snow: 'ゆき', grassy: 'グラスフィールド', electric: 'エレキフィールド', psychic: 'サイコフィールド', misty: 'ミストフィールド' };
function syncEnv() {
  state.envSig = state.envSig || {}; state.envAuto = state.envAuto || {};
  const sides = [...state.attacks.map(a => ['攻撃側', a.side]), ['防御側', state.def]];
  const msgs = [];
  for (const kind of ['weather', 'field']) {
    const want = sides.filter(([, sd]) => ENV_AB[kind][sd.ability]).map(([who, sd]) => ({ who, ab: sd.ability, val: ENV_AB[kind][sd.ability], name: SP[sd.key].name }));
    const sig = JSON.stringify(want.map(w => w.who + w.name + w.ab));
    if (sig === state.envSig[kind]) continue;
    state.envSig[kind] = sig;
    if (want.length) {
      const pick = want.find(w => w.val === state[kind]) || want[0];
      if (state[kind] !== pick.val) { state[kind] = pick.val; msgs.push({ kind, text: `${pick.name}の${pick.ab}で${ENV_JA[pick.val]}にしました` }); }
      state.envAuto[kind] = pick.val;
    } else if (state.envAuto[kind]) {
      if (state[kind] === state.envAuto[kind]) { msgs.push({ kind, text: `${ENV_JA[state[kind]]}を出す特性がいなくなったので消しました` }); state[kind] = ''; }
      state.envAuto[kind] = null;
    }
  }
  return msgs;
}
function flashEnv(msgs) {
  if (!msgs.length) return;
  const note = $('envnote');
  note.textContent = msgs.map(m => m.text).join('／');
  note.classList.remove('show'); void note.offsetWidth; note.classList.add('show');
  for (const m of msgs) { const el = m.kind && $(m.kind); if (!el) continue; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
}
['weather', 'field'].forEach(k => $(k).addEventListener('animationend', e => e.target.classList.remove('flash')));
function render() {
  const envMsgs = syncEnv();
  // 攻撃はカードを縦に積む。一番下の＋で同じポケモンのカードをもう1枚足す（ムーンフォース＋アクアジェットのような合計を見る用。本人の指示・2026-12-08）
  const n = state.attacks.length;
  $('atts').innerHTML = state.attacks.map((a, i) => `<section class="card att" data-card="${i}">
      ${n > 1 ? `<div class="cardhead"><b>攻撃${i + 1}</b><button class="del" data-act="attdel" title="この攻撃を消す">×</button></div>` : ''}
      ${attCardHtml(i)}</section>`).join('')
    + `<button class="addatt" data-act="attadd">＋ 攻撃をもう1回分たす</button>`;
  $('defCard').innerHTML = defCardHtml();
  renderPanels();
  $('weather').value = state.weather;
  $('field').value = state.field;
  flashEnv(envMsgs);
  $('meta').textContent = `使用率: シーズン${D.season}・シングル（${D.dataDate || '-'}）`;
  renderResult();
  save();
}
function restoredHtml(side, role) {
  if (!side.restoredAt) return '';
  const d = new Date(side.restoredAt);
  const when = `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  // タイプの右に置く（カードの上に帯を足すと下の行がずれるため。本人の指示・2026-12-08）
  return `<span class="restored" title="${when} の設定を復元"><span>↺ 前回の設定</span>
    <button data-act="restoreok" data-role="${role}" title="この表示を消す">×</button></span>`;
}
// アイコンの下の外部リンク（本人の指示・2026-12-08）。ポケ徹は姿違い・メガを yakkun.js の対応表で引く
const yakkunUrl = sp => `https://yakkun.com/ch/zukan/${(window.YAKKUN || {})[sp.key] || 'n' + parseInt(sp.key, 10)}`;
const pokedbUrl = sp => `https://champs.pokedb.tokyo/pokemon/show/${D.usage[sp.key] ? sp.key : (BASE_KEY[sp.key] || sp.key)}?season=${D.season}&rule=0`;
function monHtml(side, role) {
  const sp = SP[side.key];
  const u = usageOf(side.key);
  return `<div class="mon">
    <div class="monpic">${sp.icon ? `<img src="icons/${sp.icon}" alt="">` : '<div class="noimg">画像なし</div>'}
      <div class="extlinks"><a href="${yakkunUrl(sp)}" target="_blank" rel="noopener" title="ポケ徹（チャンピオンズ図鑑）">ポケ徹</a><a href="${pokedbUrl(sp)}" target="_blank" rel="noopener" title="バトルデータベース（シーズン${D.season}・シングル）">バトルDB</a></div></div>
    <div>
      <button class="pickbtn" data-act="pickmon" data-role="${role}"><span>${esc(sp.name)}${sp.rank ? ` <small style="color:#9ca3af">${sp.rank}位</small>` : ''}</span></button>
      ${megaAlts(side.key).length ? `<div class="megarow">${megaAlts(side.key).map(k => `<button class="megabtn ${SP[k].mega ? '' : 'back'}" data-act="megaswap" data-role="${role}" data-key="${k}" title="配分・性格・持ち物・技はそのままで姿だけ替える">${SP[k].mega ? (SP[side.key].mega ? '⇄ ' + esc(SP[k].name) : (MEGAS[side.key].length > 1 ? 'メガシンカ → ' + esc(SP[k].name) : 'メガシンカ')) : '↩ メガシンカ前に戻す'}</button>`).join('')}</div>` : ''}
      <div class="types">${sp.types.map(tchip).join('')}${restoredHtml(side, role)}</div>
      <div class="bs"><span>${sp.stats.join('-')}</span></div>
    </div>
  </div>`;
}
function statHtml(side, s, role, sk) {
  const sp = SP[side.key];
  const v = C.stat(sp, side, s);
  const nat = s === 'H' ? '' : `<div class="natrow">${[0.9, 1, 1.1].map(m => `<button class="nb ${side.nat[s] === m ? 'on' : ''}" data-act="nat" data-role="${role}" data-s="${s}" data-m="${m}">x${m.toFixed(1)}</button>`).join('')}
    <div class="rank">ランク <button data-act="rank" data-role="${role}" data-s="${s}" data-d="-1">−</button><b>${side.rank[s] > 0 ? '+' : ''}${side.rank[s]}</b><button data-act="rank" data-role="${role}" data-s="${s}" data-d="1">＋</button></div></div>`;
  return `<div class="stat">
    <div class="lbl">${STAT_JA[s]}　<span data-lbl="${sk}-${s}">${v} (${side.pt[s]})</span></div>
    <div class="slider"><button class="pz" data-act="ptset" data-role="${role}" data-s="${s}" data-v="0" title="0にする">0</button><button data-act="pt" data-nocap="1" data-role="${role}" data-s="${s}" data-d="-1">−</button>
      <input type="range" min="0" max="32" value="${side.pt[s]}" data-act="ptr" data-nocap="1" data-role="${role}" data-s="${s}" data-sync="${sk}-${s}">
      <button data-act="pt" data-nocap="1" data-role="${role}" data-s="${s}" data-d="1">＋</button><button class="pz" data-act="ptset" data-role="${role}" data-s="${s}" data-v="32" title="32にする">32</button></div>${nat}</div>`;
}
// 能力ポイントは1つ32まで・合計66まで（本人の指示・2026-12-08）。state.noLimit なら合計の上限だけ外す
function capPt(side, k, v) {
  v = Math.max(0, Math.min(32, v));
  if (state.noLimit) return v;
  const others = Object.entries(side.pt).reduce((t, [kk, x]) => t + (kk === k ? 0 : x), 0);
  return Math.max(Math.min(v, side.pt[k]), Math.min(v, 66 - others));  // 既に66を超えている分は減らす操作だけ通す
}
// 66の上限で止めたときに、止めたことが分かるように出す（本人の指摘・2026-12-08「防御が動かせなくなった」＝合計78で増やせなかった）
function capToast(el, side, msg = '') {
  const r = el.getBoundingClientRect(), t = Object.values(side.pt).reduce((a, b) => a + b, 0);
  document.querySelectorAll('.captoast').forEach(x => x.remove());
  const d = document.createElement('div');
  d.className = 'captoast';
  d.textContent = msg || (t >= 66 ? `合計が${t}で66${t > 66 ? 'を超えている' : 'に達している'}ので増やせません。どこかを減らすか「66の上限を解除」` : `残り${66 - t}までしか増やせません`);
  d.style.left = Math.max(8, Math.min(innerWidth - 340, r.left + r.width / 2 - 160)) + 'px';
  d.style.top = (r.bottom + 6) + 'px';
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2600);
  document.querySelectorAll('[data-total]').forEach(x => { if ((x.dataset.total === 'def' ? state.def : state.attacks[+x.dataset.total.slice(3)]?.side) === side) { x.classList.remove('blocked'); void x.offsetWidth; x.classList.add('blocked'); } });
}
function phHtml(side, role) {
  const list = MEM.ph[side.key] || [];
  // 「配分の履歴」ボタンを押したときだけ一覧を出す（本人の指示・2026-12-08）。開閉は攻撃側・防御側で別に覚える
  const open = !!(state.phOpen && state.phOpen[role]);
  const btn = `<button class="phtog ${open ? 'open' : ''}" data-act="phtoggle" data-role="${role}">${open ? '▾' : '▸'} 配分の履歴（${list.length}件）</button>`;
  if (!open) return `<div class="ph">${btn}</div>`;
  if (!list.length) return `<div class="ph">${btn}<div class="phe">攻守交代かポケモンの切り替えで1件ずつ残ります</div></div>`;
  const rows = list.map((e, i) => {
    const d = new Date(e.t);
    const when = `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    const cur = JSON.stringify(e.pt) === JSON.stringify(side.pt) && JSON.stringify(e.nat) === JSON.stringify(side.nat);
    return `<button class="phr ${cur ? 'cur' : ''}" data-act="applyph" data-role="${role}" data-i="${i}" title="この配分と性格を入れる">
      <span class="pht">${when} ${e.role === 'att' ? '攻' : '守'}</span><span class="php">${ptText(e.pt)}</span><span class="phn">${natName(e.nat)}</span></button>`;
  }).join('');
  return `<div class="ph">${btn}<div class="phe">押すとその配分と性格を入れる</div><div class="phl">${rows}</div></div>`;
}
function panelHtml(side, role, sk, title) {
  const sp = SP[side.key];
  const total = ['H', 'A', 'B', 'C', 'D', 'S'].reduce((t, k) => t + side.pt[k], 0);
  const rows = ['H', 'A', 'B', 'C', 'D', 'S'].map(k => {
    const nat = k === 'H' ? '<span class="pn"></span>' : `<span class="pn">
      <button class="nb ${side.nat[k] === 0.9 ? 'on dn' : ''}" data-act="nat" data-role="${role}" data-s="${k}" data-m="${side.nat[k] === 0.9 ? 1 : 0.9}" title="性格で下げる">↓</button><button class="nb ${side.nat[k] === 1.1 ? 'on up' : ''}" data-act="nat" data-role="${role}" data-s="${k}" data-m="${side.nat[k] === 1.1 ? 1 : 1.1}" title="性格で上げる">↑</button></span>`;
    const vs = k === 'S' ? `<button class="vsbtn ${role}" data-act="vsopen" data-role="${role}" title="バトルデータベースのすばやさライン早見表を開き、今のSの位置に赤線を引く。行を押すとその＋1に合わせる">仮想敵S</button>` : '';
    return `<div class="prow ${k === 'S' ? 'has-vs' : ''}">${vs}<span class="pk">${k}</span><b class="pv" data-lbl="${sk}-${k}" data-plain="1">${C.stat(sp, side, k)}</b>
      <span class="ppt" data-ptlbl="${sk}-${k}">${side.pt[k]}</span>
      <input type="range" min="0" max="32" value="${side.pt[k]}" data-act="ptr" data-role="${role}" data-s="${k}" data-sync="${sk}-${k}">
      <span class="ppm"><button class="pz" data-act="ptset" data-role="${role}" data-s="${k}" data-v="0" title="0にする">0</button><button data-act="pt" data-role="${role}" data-s="${k}" data-d="-1" title="1下げる">−</button><button data-act="pt" data-role="${role}" data-s="${k}" data-d="1" title="1上げる">＋</button><button class="pz" data-act="ptset" data-cap="1" data-role="${role}" data-s="${k}" data-v="32" title="32にする（合計66を超える分は止まる）">32</button></span>${nat}</div>`;
  }).join('');
  // 配分パネルの上：前回の設定を復元したときだけ「元に戻す」、その下に「構築ツールに登録」（本人の指示・2026-12-08）
  const undo = side.restoredAt ? `<button class="pundo" data-act="unrestore" data-role="${role}" title="前回の設定の復元をやめて、初期値（バトルデータベースの1位の配分・性格など）に戻す">↺ 元に戻す（前回の設定を使わない）</button>` : '';
  return `<div class="ptitle">${esc(title)}<br><b>${esc(sp.name)}</b></div>
    <div class="pacts">${undo}<div class="tbrow"><button class="tobuild" data-act="toset" data-mode="new" data-role="${role}" title="この配分・性格・特性・持ち物を型管理ツールに新しい型として足す（中身がまったく同じ型が既にあればそれを使う）。仮メモ（型(仮)1）もここで一緒に入る">新しい型として登録 ↗</button>${(() => { const lr = MEM.lastReg && MEM.lastReg[side.key]; return `<button class="tobuild" data-act="toset" data-mode="overwrite" data-role="${role}" ${lr ? '' : 'disabled'} title="${lr ? `直前に${lr.how}した型（${esc(lr.label)}）を今の配分・性格・特性・持ち物で上書きする。仮メモも足す` : 'このポケモンをまだ型管理に登録・呼び出ししていないので、上書きする型がない'}">更新 ↻</button>`; })()}<button class="tomemo" data-act="tomemo" data-role="${role}" title="今の計算結果を1行にして、型(仮)1 に仮にメモする（型管理ツールに登録で入る）">調整意図としてメモ ✎</button></div><button class="fromreg" data-act="fromreg" data-role="${role}" title="構築ツールに登録済みのパーティー・型管理の型から、ポケモンを配分・性格・特性・持ち物・技ごと呼び出す">登録済みから呼び出す ↙</button>${pendHtml(side, role)}</div>${rows}
    <div class="pfoot"><button class="nolimit ${state.noLimit ? 'on' : ''}" data-act="nolimit" title="合計66で止まるのを外す／戻す">${state.noLimit ? '上限なし（戻す）' : '66の上限を解除'}</button>
    <div class="ptotal ${total > 66 ? 'over' : ''}" data-total="${sk}">合計 ${total} / 66（残り ${66 - total}）</div></div>
    <div class="hbd" data-hbd="${sk}">${hbdHtml(side)}</div>${phHtml(side, role)}`;
}
// H=B+D の警告（本人の指示・2026-12-08）：H・B・Dに振ったポイントの合計を変えずに振り直せば、
// 今よりはっきり H=B+D（耐久が最大になる形）に近づけられるときだけ出す。耐久に振っていない配分や、直しようがない配分では出さない
function hbdCheck(side) {
  const sp = SP[side.key];
  const st = pt => { const x = { ...side, pt: { ...side.pt, ...pt } }; return [C.stat(sp, x, 'H'), C.stat(sp, x, 'B'), C.stat(sp, x, 'D')]; };
  const [h, b, d] = st({});
  const T = side.pt.H + side.pt.B + side.pt.D;
  const diff = h - (b + d);
  if (!T) return { h, bd: b + d, diff, warn: false };
  let best = null;
  for (let H = Math.max(0, T - 64); H <= Math.min(32, T); H++)
    for (let B = Math.max(0, T - H - 32); B <= Math.min(32, T - H); B++) {
      const D2 = T - H - B, [hh, bb, dd] = st({ H, B, D: D2 });
      const e = Math.abs(hh - (bb + dd)), move = Math.abs(H - side.pt.H) + Math.abs(B - side.pt.B) + Math.abs(D2 - side.pt.D);
      if (!best || e < best.e || (e === best.e && move < best.move)) best = { e, move, H, B, D: D2 };
    }
  return { h, bd: b + d, diff, best, warn: Math.abs(diff) - best.e > 2 };
}
function hbdHtml(side) {
  const r = hbdCheck(side);
  if (!r.warn) return '';
  return `<div class="hbdwarn">⚠ H=B+D から離れています（H ${r.h} ／ B+D ${r.bd}・差 ${r.diff > 0 ? '+' : ''}${r.diff}）<br>
    <span>同じポイント数なら H${r.best.H} B${r.best.B} D${r.best.D} で差 ${r.best.e} まで近づく</span></div>`;
}
function abilityHtml(side, role) {
  const sp = SP[side.key];
  const u = usageOf(side.key);
  const rate = n => { const r = u && !sp.mega && u.abilities.find(x => x[0] === n); return r ? `（${r[1]}%）` : ''; };
  return `<select class="sel" data-act="ability" data-role="${role}">${sp.abilities.map(n => `<option value="${esc(n)}" ${n === side.ability ? 'selected' : ''}>特性：${esc(n)}${rate(n)}</option>`).join('')}</select>`;
}
function itemHtml(side, role) {
  const pool = (role === 'att' ? C.ATK_ITEMS : C.DEF_ITEMS)
    .filter(([v]) => v !== 'でんきだま' || SP[side.key].base === 'ピカチュウ' || side.item === v);
  const opt = (v, label) => `<option value="${esc(v)}" ${v === side.item ? 'selected' : ''}>${esc(label)}</option>`;
  return `<select class="sel" data-act="item" data-role="${role}">${opt('なし', '持ち物：なし')}${pool.map(([v, l]) => opt(v, l)).join('')}</select>`;
}
function ck(role, key, label, on) { return `<label class="ck"><input type="checkbox" data-act="ck" data-role="${role}" data-k="${key}" ${on ? 'checked' : ''}>${label}</label>`; }

function attCardHtml(i) {
  const a = state.attacks[i], s = a.side, mv = D.moves[a.move];
  const key = mv.sp === 'bodypress' ? 'B' : mv.cat === 'P' ? 'A' : 'C';
  const hitsSel = mv.hitRange && mv.hitRange[0] !== mv.hitRange[1]
    ? `<label>回数 <select data-act="hits">${Array.from({ length: mv.hitRange[1] - mv.hitRange[0] + 1 }, (_, i) => mv.hitRange[0] + i).map(n => `<option ${n === (a.hits || mv.hits) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : '';
  const pinch = ['もうか', 'げきりゅう', 'しんりょく', 'むしのしらせ'].includes(s.ability) ? ck('att', 'pinch', 'HP1/3以下', s.pinch) : '';
  const fixedNote = mv.fixed ? '固定ダメージ' : `${mv.cat === 'P' ? '物理' : '特殊'}${mv.contact ? '・接触' : ''}`;
  const ap = C.autoPower(mv, s, SP[s.key], state.def, SP[state.def.key]);  // 体重・素早さで決まる威力
  // 体重で威力が決まる技（けたぐり・くさむすび・ヘビーボンバー・ヒートスタンプ）にも「参考」（本人の依頼・2026-12-08）
  const refBtn = ['エレキボール', 'ジャイロボール'].includes(a.move) ? `<button class="apref" data-act="apref" title="使用率順の各ポケモンが最速・S無振りのときの威力">参考</button>`
    : D.moves[a.move]?.weight ? `<button class="apref" data-act="wtref" title="使用率順の各ポケモンの体重と、それぞれへの威力・威力ごとのまとめ">参考</button>` : '';
  const apNote = ap ? `<div class="apnote ${a.power ? 'off' : ''}"><span>${a.power ? `手入力の威力${a.power}を使用中（空にすると自動：${esc(ap.note)}）` : esc(ap.note)}</span>${refBtn}</div>` : '';
  // はたきおとす：技のすぐ下に「相手が持ち物あり」（既定はあり。本人の指示・2026-12-08）。防御側の持ち物を選んでいればあり固定
  const dHas = state.def.item && state.def.item !== 'なし';
  // オン・オフを選ぶ形（本人の指示・2026-12-08「オンオフを選べるような感じ」）
  const onoff = (act, label, on, lock = '') => `<div class="onoff" ${lock ? `title="${esc(lock)}"` : ''}><span>${label}</span><span class="seg">
      <button data-act="${act}" data-v="1" class="${on ? 'on' : ''}" ${lock ? 'disabled' : ''}>オン</button><button data-act="${act}" data-v="0" class="${on ? '' : 'on off'}" ${lock ? 'disabled' : ''}>オフ</button></span></div>`;
  const knock = mv.sp === 'knockoff' ? onoff('knockitem', '相手の持ち物あり（はたきおとす ×1.5）', dHas || a.knockItem !== false, dHas ? '防御側の持ち物を選んでいるので、ありで計算' : '') : '';
  // リベロ・へんげんじざい：技のタイプがもともと一致でなければ、一致にするかを選ぶ（既定は一致）
  const pro = ['リベロ', 'へんげんじざい'].includes(s.ability) && !mv.fixed && !SP[s.key].types.includes(mv.type)
    ? onoff('protean', `${esc(s.ability)}でタイプ一致（×1.5）`, a.protean !== false) : '';
  return `${monHtml(s, 'att')}
    <div class="row"><button class="pickbtn movebtn" data-act="pickmove"><span>${esc(a.move)}</span>${tchip(mv.type)}</button>
      <div class="moveinfo"><label class="ck"><input type="checkbox" data-act="crit" ${a.crit || mv.crit ? 'checked' : ''} ${mv.crit ? 'disabled' : ''}>急所</label>
        ${hitsSel}<span>${fixedNote} | 威力 <input type="number" min="0" max="999" data-act="power" value="${a.power ?? (ap ? ap.power : (mv.power || ''))}" class="${mv.var && !a.power && !ap && !mv.fixed ? 'need' : ''} ${ap && !a.power ? 'auto' : ''}" placeholder="${mv.fixed ? '-' : '入力'}"></span></div>${knock}${pro}${apNote}</div>
    ${statHtml(s, key, 'att', 'att' + i)}
    ${abilityHtml(s, 'att')}
    ${itemHtml(s, 'att')}
    <div class="checks">${ck('att', 'burn', 'やけど', s.burn)}${ck('att', 'charge', 'じゅうでん', s.charge)}${ck('att', 'flashfire', 'もらいび', s.flashfire)}${ck('att', 'grounded', '地面にいる', s.grounded)}${pinch}</div>`;
}
function defCardHtml() {
  const d = state.def;
  // 攻撃が物理と特殊に分かれていれば防御と特防の両方を出す
  const keys = new Set(state.attacks.map(a => { const mv = D.moves[a.move]; return (mv.cat === 'P' || mv.sp === 'psyshock') ? 'B' : 'D'; }));
  const max = C.stat(SP[d.key], d, 'H');
  return `${monHtml(d, 'def')}
    ${statHtml(d, 'H', 'def', 'def')}
    <div class="hpnow">残りHP <input type="number" min="1" max="${max}" data-act="hpnow" value="${d.hpNow ?? ''}" placeholder="${max}（満タン）"> / ${max}</div>
    ${['B', 'D'].filter(k => keys.has(k)).map(k => statHtml(d, k, 'def', 'def')).join('')}
    ${abilityHtml(d, 'def')}
    ${itemHtml(d, 'def')}
    ${resHtml()}
    <div class="checks">${isMimikyu(d) ? `<label class="ck disg" title="はがれたときの1/8ダメージが入った状態で計算する"><input type="checkbox" data-act="ck" data-role="def" data-k="disguise" ${d.disguise ? 'checked' : ''}>ばけのかわ（−${Math.floor(max / 8)}済み）</label>` : ''}${ck('def', 'reflect', 'リフレクター', d.reflect)}${ck('def', 'lightscreen', 'ひかりのかべ', d.lightscreen)}${ck('def', 'grounded', '地面にいる', d.grounded)}</div>`;
}

function barHtml(lo, hi, hp, ko) {
  const p = x => Math.min(100, x / hp * 100);
  return `<div class="bar ${ko ? 'ko' : ''}"><div class="lo" style="width:${p(lo)}%"></div><div class="hi" style="left:${p(lo)}%;width:${Math.max(0, p(hi) - p(lo))}%"></div></div>`;
}
function setResultHeight() { document.documentElement.style.setProperty('--rh', $('result').closest('.env').offsetHeight + 'px'); }
// 結果の横の「定数込み」の札に、何が入っているかを出す（本人の指摘・2026-12-10：オボンを入れても確定2発のままに見えたが、
// 実際は自分で足した「ダメージ1/16×1」が2ターン目の終わりに残りHPを削り切っていた）。定数ダメージ・回復を抜くと結果が変わるときはそれも添える
function resMark(withText, without) {
  const names = [...new Set(resSteps(1).map(x => x.name.replace(/\(.*\)$/, '')))].concat(resSitrus() ? ['オボン'] : []);
  const diff = without && without !== withText ? `｜${resSitrus() ? 'オボンだけ' : '定数なし'}なら ${without}` : '';
  return `<span class="resmark">定数込み：${esc(names.join('・'))}${esc(diff)}</span>`;
}
function renderResult() {
  try { return renderResultInner(); } finally { setResultHeight(); }
}
// 定数込みの説明と攻撃ごとの行は「詳細」の中に出す（本人の指示・2026-12-08）
let detailExtra = '';
let lastKo = null;  // 結果欄に出した数字（メモはこれを使う＝定数・複数攻撃込みで結果欄と同じになる）
function renderResultInner() {
  detailExtra = '';
  const d = sideForCalc(state.def);
  const max = C.stat(SP[d.key], d, 'H'), hp = d.hpNow;
  if (state.attacks.length > 1) return renderResultMulti(max, hp);
  const res = runOne(state.attacks[0]);
  const lo = sumMin(res.hits), hi = sumMax(res.hits);
  const pct = x => (x / max * 100).toFixed(2);
  let ko = { text: '' };
  if (res.needPower) ko = { text: '威力を入れてください' };
  else if (res.eff === 0) ko = { text: res.notes[0] || '効果なし' };
  else ko = resActive() ? koTextRes(res.hits) : koText(C.dist(res.hits, hp), hp);
  let resLine = '';
  if (resActive() && !res.needPower) {
    const raw = res.eff === 0 ? '' : `　定数なしなら ${koText(C.dist(res.hits, hp), hp).text}`;
    resLine = `<div class="resline">定数込み｜${esc(resSummary())}${raw}</div>`;
  }
  let total = '';
  if (state.attacks.length > 1) {
    let all = new Map([[0, 1]]), tlo = 0, thi = 0;
    for (const a of state.attacks) {
      const r = runOne(a);
      all = C.conv(all, C.dist(r.hits, hp), hp);
      tlo += sumMin(r.hits); thi += sumMax(r.hits);
    }
    const p = all.get(hp) || 0;
    const kt = p >= 1 - 1e-12 ? '確定で落ちる' : p > 0 ? `${(p * 100).toFixed(2)}%で落ちる` : '落ちない';
    total = `<div class="total">${state.attacks.length}つを1回ずつ当てた合計：<b>${tlo}〜${thi}</b> (${pct(tlo)}〜${pct(thi)}%) → <b>${kt}</b></div>`;
  }
  const hpNote = hp < max ? `<span class="sub">残りHP ${hp}/${max}</span>` : '';
  detailExtra = resLine;
  lastKo = { lo, hi, text: ko.text, multi: false, res: resActive() };
  $('result').innerHTML = `${barHtml(lo, hi, hp, ko.n === 1)}
    <div class="rline"><span class="dmg">${lo}〜${hi}</span><span>(${pct(lo)}〜${pct(hi)}%)</span><span class="ko">${ko.text}</span>${hpNote}</div>${total}${resLine ? resMark(ko.text, res.eff === 0 || res.needPower ? '' : (resSitrus() ? koTextRes(res.hits, true) : koText(C.dist(res.hits, hp), hp)).text) : ''}<span class="more">詳細 ⌄</span>`;
}

function renderResultMulti(max, hp) {
  const pct = x => (x / max * 100).toFixed(2);
  let all = new Map([[0, 1]]), tlo = 0, thi = 0;
  const cum = [];  // 攻撃k個目までで落ちる確率
  const lines = state.attacks.map((a, i) => {
    const r = runOne(a);
    all = C.conv(all, C.dist(r.hits, hp), hp);
    cum.push(all.get(hp) || 0);
    const lo = sumMin(r.hits), hi = sumMax(r.hits);
    tlo += lo; thi += hi;
    const ko = r.needPower ? '威力を入れてください' : r.eff === 0 ? (r.notes[0] || '効果なし') : koText(C.dist(r.hits, hp), hp).text;
    return `<div class="mline"><span>攻撃${i + 1} ${esc(a.move)}</span><span>${lo}〜${hi} (${pct(lo)}〜${pct(hi)}%)</span><span>${ko}</span></div>`;
  }).join('');
  let p = all.get(hp) || 0, resLine = '', ps = cum;
  if (resActive()) {
    // カードの順に1ターンずつ攻撃し、毎ターン後に定数を入れる
    const hs = state.attacks.map(a => { const r = runOne(a); return r.eff === 0 || r.needPower ? [] : r.hits; });
    const raw = p;
    ps = resKo(t => hs[t - 1], hs.length); p = ps[ps.length - 1];
    resLine = `<div class="resline">定数込み（攻撃1→定数→攻撃2→定数…）｜${esc(resSummary())}　定数なしなら ${raw >= 1 - 1e-12 ? '確定' : raw > 0 ? (raw * 100).toFixed(2) + '%' : '落ちない'}</div>`;
  }
  // 「確定○発／乱数○発 (○%)」で出す（本人の指示・2026-12-08）。確定なら確定になる最初の攻撃数、乱数なら全部当てたときの確率
  const sureAt = ps.findIndex(x => x >= 1 - 1e-12) + 1;
  const kt = sureAt ? `確定 ${sureAt} 発` : p > 0 ? `乱数 ${ps.length} 発 (${pctTxt(p)})` : '確定耐え';  // 全部当てても落ちない＝確定耐え（本人の指示・2026-12-08）
  let ktNo = '';
  if (resActive()) {  // 定数ダメージ・回復を抜いた（オボンは残す）ときの書き方
    const hs = state.attacks.map(a => { const r = runOne(a); return r.eff === 0 || r.needPower ? [] : r.hits; });
    const q = resKo(t => hs[t - 1], hs.length, true), s2 = q.findIndex(x => x >= 1 - 1e-12) + 1, p2 = q[q.length - 1];
    ktNo = s2 ? `確定 ${s2} 発` : p2 > 0 ? `乱数 ${q.length} 発 (${pctTxt(p2)})` : '確定耐え';
  }
  detailExtra = `${resLine}<div class="mlines">${lines}</div>`;
  lastKo = { lo: tlo, hi: thi, text: kt, multi: true, res: resActive() };
  const hpNote = hp < max ? `<span class="sub">残りHP ${hp}/${max}</span>` : '';
  $('result').innerHTML = `${barHtml(tlo, thi, hp, p >= 1 - 1e-12)}
    <div class="rline"><span class="sub">合計</span><span class="dmg">${tlo}〜${thi}</span><span>(${pct(tlo)}〜${pct(thi)}%)</span><span class="ko">${kt}</span>${hpNote}</div>${resLine ? resMark(kt, ktNo) : ''}<span class="more">詳細 ⌄</span>`;
}

// ------------------------------------------------------------ 詳細
function openDetail() {
  const d = sideForCalc(state.def), dsp = SP[d.key];
  const max = C.stat(dsp, d, 'H'), hp = d.hpNow;
  const body = state.attacks.map((a, i) => {
    const r = runOne(a), mv = D.moves[a.move], asp = SP[a.side.key];
    const lo = sumMin(r.hits), hi = sumMax(r.hits);
    const key = mv.sp === 'bodypress' ? 'B' : mv.cat === 'P' ? 'A' : 'C';
    const dkey = (mv.cat === 'P' || mv.sp === 'psyshock') ? 'B' : 'D';
    const ko = r.eff === 0 || r.needPower ? '' : koText(C.dist(r.hits, hp), hp).text;
    const chips = r.notes.map(n => `<span class="chip ${/×0\.|無効|なし/.test(n) ? 'dn' : ''}">${esc(n)}</span>`).join('');
    const rolls = r.hits.map((h, k) => `${r.hits.length > 1 ? `<div style="font-size:12px;color:#6b7280;margin-top:4px">${k + 1}発目</div>` : ''}<div class="rolls">${h.map((v, j) => `<div><i>${j + 1}</i>${v}</div>`).join('')}</div>`).join('');
    return `<div class="det"><h4>${i + 1}：${esc(a.move)}</h4>
      <div class="vs"><span>${esc(asp.name)}　${STAT_JA[key]} ${C.stat(asp, a.side, key)} (${a.side.pt[key]})${r.atk ? ` → 補正後 ${r.atk}` : ''}　威力 ${r.power || '-'}</span>
      <span>${esc(dsp.name)}　HP ${max} (${state.def.pt.H})　${STAT_JA[dkey]} ${C.stat(dsp, state.def, dkey)} (${state.def.pt[dkey]})${r.def ? ` → 補正後 ${r.def}` : ''}</span></div>
      <div style="margin-top:8px">${barHtml(lo, hi, hp, false)}</div>
      <div class="rline"><span class="dmg">${lo}〜${hi}</span><span>(${(lo / max * 100).toFixed(2)}〜${(hi / max * 100).toFixed(2)}%)</span><span class="ko">${ko}</span></div>
      <div class="chips">${chips}</div>${rolls}</div>`;
  }).join('');
  openModal('詳細', () => (detailExtra ? `<div class="detextra">${detailExtra}</div>` : '') + body, false);
}

// ------------------------------------------------------------ 選択の窓
let modalRender = null;
// anchor = {x, y}（クリックした位置）を渡すと、窓の中の最初の候補（使用率1位の技）がその位置に来るように窓を置く（本人の指示・2026-12-08）
function openModal(title, fn, searchable = true, anchor = null) {
  if (innerWidth <= 760) anchor = null;   // スマホでは押した位置に置かず、画面いっぱいの窓で出す（2026-12-19）
  const sheet = document.querySelector('#modal .sheet');
  sheet.classList.toggle('anchored', !!anchor);
  sheet.style.left = sheet.style.top = sheet.style.maxHeight = '';
  $('modalTitle').textContent = title;
  $('modalSearch').value = '';
  $('modalSearch').style.visibility = searchable ? 'visible' : 'hidden';
  modalRender = fn;
  $('modalBody').innerHTML = fn('');
  $('modal').hidden = false;
  $('modalBody').scrollTop = 0;
  if (anchor) {
    const first = $('modalBody').querySelector('[data-act=setmove],[data-act=setmon]');
    const sr = sheet.getBoundingClientRect();
    const fr = first ? first.getBoundingClientRect() : { left: sr.left + 40, top: sr.top + 80, width: 0, height: 0 };
    const offX = fr.left + fr.width / 2 - sr.left, offY = fr.top + fr.height / 2 - sr.top;
    const vw = innerWidth, vh = innerHeight;
    const left = Math.max(8, Math.min(vw - sr.width - 8, anchor.x - offX));
    // 下にはみ出すときは窓を上へずらさず高さを縮める（使用率1位がマウスの位置からずれないように）。縮めすぎるときだけずらす
    let top = Math.max(8, anchor.y - offY);
    const room = vh - 8 - top;
    if (sr.height > room) {
      if (room >= 320) sheet.style.maxHeight = room + 'px';
      else top = Math.max(8, vh - 8 - Math.min(sr.height, 320)), sheet.style.maxHeight = Math.min(sr.height, 320) + 'px';
    }
    sheet.style.left = left + 'px'; sheet.style.top = top + 'px';
  }
  if (searchable) setTimeout(() => $('modalSearch').focus({ preventScroll: true }), 0);
}
// ---- 構築ツールに登録（本人の依頼・2026-12-08）：今のポケモンの配分・性格・特性・持ち物を構築ツール（127.0.0.1:8841）の枠に入れる
const BUILDER = 'http://127.0.0.1:8841';
const TB = { role: 'att', card: 0, data: null, error: '', file: null, withMove: false, done: '' };
const tbSide = () => (TB.role === 'att' ? (state.attacks[TB.card] || atk()).side : state.def);
// ダメ計の持ち物は倍率でまとめてあるので、1つに決まるものだけ渡す（決まらないものは構築ツールの今の持ち物を残す）
function builderItem() {
  const side = tbSide(), it = side.item;
  if (TB.role === 'att') {
    const cat = D.moves[(state.attacks[TB.card] || atk()).move]?.cat;
    if (it === 'でんきだま') return 'でんきだま';
    if (it === 'choice') return cat === 'S' ? 'こだわりメガネ' : 'こだわりハチマキ';
    if (it === 'x13') return 'いのちのたま';
    if (it === 'x11') return cat === 'S' ? 'ものしりメガネ' : 'ちからのハチマキ';
    return '';
  }
  return ['とつげきチョッキ', 'ふうせん', 'オボンのみ'].includes(it) ? it : '';
}
function tbPayload() {
  const side = tbSide(), nn = natName(side.nat);
  const mon = { species: SP[side.key].name, points: { ...side.pt }, nature: nn === '補正なし' ? '' : nn, ability: side.ability, item: builderItem() };
  if (TB.role === 'att' && TB.withMove) mon.move = (state.attacks[TB.card] || atk()).move;
  return mon;
}
async function tbLoad() {
  TB.error = ''; TB.data = null;
  if (modalRender === tbRender) $('modalBody').innerHTML = tbRender();
  try {
    const r = await fetch(BUILDER + '/api/parties', { cache: 'no-store' });
    TB.data = await r.json();
    if (TB.file === null || !TB.data.parties.some(p => p.file === TB.file)) TB.file = TB.data.parties[0].file;
  } catch (e) { TB.error = 'down'; }
  if (modalRender === tbRender) $('modalBody').innerHTML = tbRender();
}
function tbRender() {
  const side = tbSide(), sp = SP[side.key], mon = tbPayload();
  const what = `<div class="tbwhat"><b>${esc(sp.name)}</b>　${esc(ptText(side.pt))}（計${Object.values(side.pt).reduce((a, b) => a + b, 0)}）・${esc(mon.nature || '補正なし')}・${esc(side.ability || '特性なし')}・持ち物 ${mon.item ? esc(mon.item) : '<span class="tbkeep">構築ツールの今のまま</span>'}
    ${TB.role === 'att' ? `<label class="ck"><input type="checkbox" data-act="tbmove" ${TB.withMove ? 'checked' : ''}>技（${esc((state.attacks[TB.card] || atk()).move)}）も入れる</label>` : ''}</div>`;
  if (TB.error) return `${what}<div class="tberr">構築ツールが起動していません。<a class="tbopen" href="pokelog://open/builder">構築ツールを開く</a><button data-act="tbretry">もう一度読む</button></div>`;
  if (!TB.data) return `${what}<div class="tbnote">構築ツールを読んでいます…</div>`;
  const ps = TB.data.parties;
  const tabs = ps.map(p => `<button class="tbtab ${p.file === TB.file ? 'on' : ''}" data-act="tbparty" data-file="${esc(p.file)}">${esc(p.name)}${p.current ? ' <small>（表示中）</small>' : ''}${!p.file ? ' <small class="tbkeep">未登録</small>' : ''}</button>`).join('');
  const party = ps.find(p => p.file === TB.file) || ps[0];
  const same = party.slots.findIndex(x => x && x.name === sp.name);
  const slots = party.slots.map((x, i) => {
    const tag = i === same ? '<span class="tbtag same">同じポケモン・上書き</span>' : x ? '<span class="tbtag repl">置き換え</span>' : '<span class="tbtag">空き</span>';
    const img = x && x.icon ? `<img src="${BUILDER}${x.icon}" alt="">` : '<div class="tbempty">＋</div>';
    return `<button class="tbslot ${i === same ? 'same' : ''} ${x ? '' : 'empty'}" data-act="tbput" data-i="${i + 1}"><span class="tbno">${i + 1}</span>${img}<span class="tbname">${x ? esc(x.name) : '（空き）'}</span>${tag}</button>`;
  }).join('');
  return `${what}<div class="tbtabs">${tabs}</div><div class="tbslots">${slots}</div>
    ${TB.done ? `<div class="tbdone">✓ ${esc(TB.done)}</div>` : `<div class="tbnote">入れる枠を押してください${same >= 0 ? `（同じポケモンは${same + 1}枠目）` : ''}</div>`}`;
}
async function tbPut(slot) {
  try {
    const r = await fetch(BUILDER + '/api/put', { method: 'POST', body: JSON.stringify({ file: TB.file || '', slot, mon: tbPayload() }) });
    const j = await r.json();
    TB.done = j.ok ? `「${j.party}」の${j.slot}枠目に${j.species}を入れました` : `入れられませんでした: ${j.error}`;
  } catch (e) { TB.error = 'down'; }
  await tbLoad();
}
// ---- 調整意図としてメモ（本人の依頼・2026-12-08）：今の計算結果を1行にして、そのポケモンの調整意図に足す。
// 防御側のボタン＝防御側の型に「鉢巻カイリュー（いじっぱりA32）のかみなりパンチ 45.2〜53.6% 確定3発」
// 攻撃側のボタン＝攻撃側の型に「かみなりパンチでアシレーヌ（ずぶといH32 B20）に 45.2〜53.6% 確定3発」
function memoItem(side, role, cat) {
  const it = side.item;
  if (role === 'att') return { choice: cat === 'S' ? 'メガネ' : '鉢巻', x13: '玉', x11: cat === 'S' ? '眼鏡' : '鉢巻(1.1)', でんきだま: 'でんきだま' }[it] || '';
  return { とつげきチョッキ: 'チョッキ', ふうせん: '風船' }[it] || '';
}
function memoLine(role) {
  const a = atk(), mv = D.moves[a.move], res = runOne(a);
  if (res.needPower || res.eff === 0) return '';
  const d = sideForCalc(state.def), max = C.stat(SP[d.key], d, 'H'), hp = d.hpNow;
  const pc = x => (x / max * 100).toFixed(1);
  renderResult();  // 結果欄の数字（定数・複数攻撃込み）をそろえてから使う
  const L = lastKo || { lo: sumMin(res.hits), hi: sumMax(res.hits), text: koText(C.dist(res.hits, hp), hp).text };
  let ko = L.text.replace(/ /g, '');
  // 防御側のメモは「耐え」で書く（本人の指示・2026-12-08）。確定n発→確定(n-1)耐え、乱数n発(p%)→乱数n耐え(耐える確率)
  if (role === 'def') {
    const m = ko.match(/^(確定|乱数)(\d+)発(?:\((.*)\))?$/);
    if (m && m[1] === '確定') ko = +m[2] === 1 ? '確定1発（耐えない）' : `確定${+m[2] - 1}耐え`;
    else if (m) ko = `乱数${m[2]}耐え(${survTxt(m[3])})`;
  }
  // 定数込みなら何込みかを添える（オボンのみ・すなあらし など）
  const resTags = L.res ? [...new Set(resSteps(1).map(x => x.name.replace(/\(.*\)$/, '')))].concat(resSitrus() ? ['オボン'] : []) : [];
  const nat = side => { const n = natName(side.nat); return n === '補正なし' ? '' : n; };
  const rk = (side, ks) => ks.filter(k => side.rank[k]).map(k => k + (side.rank[k] > 0 ? '+' : '') + side.rank[k]).join(' ');
  const phys = mv.cat !== 'S';
  // ポケモンは「182ガブリアス」「187-103アシレーヌ」のように実数値＋名前で書く（性格・ptは書かない。本人の指示・2026-12-08）
  const as = a.side, ak = mv.sp === 'bodypress' ? 'B' : phys ? 'A' : 'C';
  const rkTxt = (side, k) => side.rank[k] ? `(${k}${side.rank[k] > 0 ? '+' : ''}${side.rank[k]})` : '';
  const aDesc = `${C.stat(SP[as.key], as, ak)}${SP[as.key].name}${rkTxt(as, ak)}`;
  const dk = (phys || mv.sp === 'psyshock') ? 'B' : 'D';
  const dDesc = `${C.stat(SP[d.key], d, 'H')}-${C.stat(SP[d.key], d, dk)}${SP[d.key].name}${rkTxt(d, dk)}`;
  const extra = [a.crit ? '急所' : '', hp < max ? `残りHP${hp}` : '', resTags.length ? resTags.join('・') + '込み' : ''].filter(Boolean).join('・');
  const tail = `${ko}${extra ? '（' + extra + '）' : ''}`;
  // 攻撃が2つ以上なら「じしん+じしん」のように全部の技を書く（違うポケモンの攻撃は名前も添える）
  // 同じ技は「じしん×2」とまとめる（本人の指示・2026-12-08）
  const cnt = new Map();
  if (L.multi) for (const x of state.attacks) { const nm = (x.side.key !== as.key ? SP[x.side.key].name + 'の' : '') + x.move; cnt.set(nm, (cnt.get(nm) || 0) + 1); }
  const moves = L.multi ? [...cnt].map(([nm, n]) => n > 1 ? `${nm}×${n}` : nm).join('+') : a.move;
  if (role === 'def') return `${memoItem(as, 'att', mv.cat)}${aDesc}の${moves} ${tail}`;
  return `${moves}で${memoItem(d, 'def')}${dDesc}に ${tail}`;
}
async function toMemo(role, el) {
  const side = role === 'att' ? atk().side : state.def;
  const text = memoLine(role);
  if (!text) { flashEnv([{ text: 'ダメージが出ない計算なのでメモしませんでした' }]); return; }
  // 欄：攻撃側＝物理ならA・特殊ならC、防御側＝物理ならB・特殊ならD（2026-12-10 に構築ツールの雛形 H-〜S- に揃えた。前は HB/HD）
  const sp = D.moves[atk().move]?.cat === 'S';
  return sendMemo(side, text, el, '', role === 'att' ? (sp ? 'C' : 'A') : (sp ? 'D' : 'B'));
}
// 調整意図のメモは、すぐ送らずに「型(仮)1」として手元に貯める（本人の指示・2026-12-08）。「型管理ツールに登録」で型に入れる
function sendMemo(side, text, el, pre = '', cat = '') {
  const list = MEM.pend[side.key] = MEM.pend[side.key] || [];
  if (!list.some(x => x.text === text && x.cat === cat)) list.push({ text, cat });
  localStorage.setItem(MEM_STORE, JSON.stringify(MEM));
  flashEnv([{ text: `${pre}${SP[side.key].name}の型(仮)1に「${cat ? cat + '：' : ''}${text}」を仮メモしました（「型管理ツールに登録」で型に入ります）` }]);
  if (el) { el.classList.add('done'); setTimeout(() => el.classList.remove('done'), 1500); }
  renderPanels();
}
function pendHtml(side, role) {
  const list = MEM.pend[side.key] || [];
  if (!list.length) return '';
  return `<div class="pend"><div class="pendh">型(仮)1 の仮メモ ${list.length}件 <small>「新しい型として登録」か「更新」で入る</small></div>${list.map((x, i) => `<div class="pendi">${x.cat ? `<b>${esc(x.cat)}</b>` : ''}<span>${esc(x.text)}</span><button data-act="penddel" data-role="${role}" data-i="${i}" title="この仮メモを消す">×</button></div>`).join('')}</div>`;
}
// 直前の登録（本人の依頼・2026-12-18「直前の登録を上書きするボタン、名前を更新」）：ポケモンごとに型のIDを覚えておく。
// 「新しい型として登録」「更新」と、型管理の型を「登録済みから呼び出す」でしたときに入る
MEM.lastReg = MEM.lastReg || {};
function rememberReg(key, id, how, side) {
  MEM.lastReg[key] = { id, how, label: `${ptText(side.pt)}・${natName(side.nat)}`, at: Date.now() };
  localStorage.setItem(MEM_STORE, JSON.stringify(MEM));
}
async function registerSet(role, el) {
  const side = sideOf(role), sp = SP[side.key], nn = natName(side.nat);
  Object.assign(TB, { role, card: state.cur });
  const moves = role === 'att' ? [...new Set(state.attacks.filter(a => a.side.key === side.key).map(a => a.move))].slice(0, 4) : [];
  const mon = { species: sp.name, points: { ...side.pt }, nature: nn === '補正なし' ? '' : nn, ability: side.ability, item: builderItem(), moves };
  const intents = MEM.pend[side.key] || [];
  const mode = (el && el.dataset.mode) || 'new', lr = MEM.lastReg[side.key];
  if (mode === 'overwrite' && !lr) { flashEnv([{ text: '上書きする型がありません（先に「新しい型として登録」してください）' }]); return; }
  try {
    const r = await fetch(BUILDER + '/api/sets/register', { method: 'POST', body: JSON.stringify({ mon, intents, mode, set_id: lr ? lr.id : '' }) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error);
    delete MEM.pend[side.key];
    rememberReg(side.key, j.id, mode === 'overwrite' ? '更新' : '登録', side);
    flashEnv([{ text: `型管理ツールの${sp.name}を${mode === 'overwrite' ? '直前の型に上書きしました' : j.new ? '新しい型として登録しました' : 'まったく同じ型が既にあったので、それに登録しました'}${intents.length ? `（仮メモ${intents.length}件を調整意図に入れました）` : ''}` }]);
    renderPanels();
  } catch (e) {
    flashEnv([{ text: e.message && !/fetch/i.test(e.message) ? `登録できませんでした: ${e.message}` : '構築ツールのサーバーが起動していないので登録できませんでした（仮メモは残しています）' }]);
  }
}
// ---- 登録済みから呼び出す（本人の依頼・2026-12-08「登録済みの方を呼び出すっていうボタンも追加して」）
// 構築ツール（127.0.0.1:8841）の登録済みパーティーと型管理の型から、配分・性格・特性・持ち物・技ごと攻撃側／防御側に出す
const FR = { role: 'att', tab: null, data: null, sets: null, error: '', list: [] };
async function frLoad() {
  FR.error = ''; FR.data = null;
  if (modalRender === frRender) $('modalBody').innerHTML = frRender();
  try {
    const [p, s] = await Promise.all([fetch(BUILDER + '/api/parties', { cache: 'no-store' }).then(r => r.json()),
      fetch(BUILDER + '/api/sets', { cache: 'no-store' }).then(r => r.json())]);
    FR.data = p; FR.sets = (s.groups || []).flatMap(g => g.sets.filter(x => !x.empty).map(x => ({ ...x, moves: (x.moves || []).map(m => m.name || m).filter(Boolean) })));
    if (FR.tab === null || (FR.tab !== 'sets' && !p.parties.some(x => x.file === FR.tab))) FR.tab = p.parties[0].file;
  } catch (e) { FR.error = 'down'; }
  if (modalRender === frRender) $('modalBody').innerHTML = frRender();
}
function frRender() {
  if (FR.error) return `<div class="tberr">構築ツールが起動していません。<button data-act="frretry">もう一度読む</button></div>`;
  if (!FR.data) return '<div class="tbnote">構築ツールを読んでいます…</div>';
  const ps = FR.data.parties;
  const tabs = ps.map(p => `<button class="tbtab ${p.file === FR.tab ? 'on' : ''}" data-act="frtab" data-tab="${esc(p.file)}">${esc(p.name)}${p.current ? ' <small>（表示中）</small>' : ''}</button>`).join('')
    + `<button class="tbtab ${FR.tab === 'sets' ? 'on' : ''}" data-act="frtab" data-tab="sets">型管理の型（${FR.sets.length}）</button>`;
  FR.list = FR.tab === 'sets' ? FR.sets : ((ps.find(p => p.file === FR.tab) || ps[0]).slots.filter(Boolean));
  const tiles = FR.list.map((x, i) => {
    const sub = [ptText(x.points || {}), x.nature, x.item].filter(Boolean).join('・');
    return `<button class="tbslot frslot" data-act="frpick" data-i="${i}" title="${esc(sub)}${x.moves && x.moves.length ? '\n' + esc(x.moves.join('・')) : ''}${x.intent ? '\n' + esc(x.intent) : ''}">
      ${x.icon ? `<img src="${BUILDER}${x.icon}" alt="">` : '<div class="tbempty">？</div>'}<span class="tbname">${esc(x.name)}</span><span class="frsub">${esc(sub)}</span></button>`;
  }).join('');
  return `<div class="tbtabs">${tabs}</div>${FR.list.length ? `<div class="tbslots">${tiles}</div>` : '<div class="tbnote">ポケモンがいません</div>'}
    <div class="tbnote">押すと${FR.role === 'att' ? '攻撃側' : '防御側'}に、配分・性格・特性・持ち物${FR.role === 'att' ? '・技（いちばん上の攻撃技）' : ''}ごと出します</div>`;
}
// 構築ツールの持ち物名 → ダメ計の持ち物（倍率でまとめてある）。当てはまらないものは「なし」（防御側は「その他の持ち物」）
function frItem(name, role) {
  if (!name) return 'なし';
  if (role === 'att') {
    if (/^こだわり(ハチマキ|メガネ)$/.test(name)) return 'choice';
    if (name === 'いのちのたま' || /ジュエル$/.test(name)) return 'x13';
    if (name === 'たつじんのおび' || C.TYPE_ITEMS[name] || /プレート$/.test(name)) return 'x12';
    if (name === 'ちからのハチマキ' || name === 'ものしりメガネ') return 'x11';
    if (name === 'でんきだま') return 'でんきだま';
    return 'なし';
  }
  if (name === 'とつげきチョッキ' || name === 'ふうせん' || name === 'オボンのみ') return name;
  if (C.BERRIES[name]) return 'berry';
  return 'なし';  // 「その他の持ち物」は無くした（はたきおとすは技の下のチェックで決める）
}
function frKey(x) {
  if (x.key && SP[x.key]) return x.key;
  const nm = String(x.name || '').replace(/（.*）/, '');
  return Object.keys(SP).find(k => SP[k].name === x.name) || Object.keys(SP).find(k => SP[k].name === nm) || null;
}
function frApply(x) {
  const key = x && frKey(x);
  if (!key) { flashEnv([{ text: `${x ? x.name : ''}はダメ計の図鑑に無いので呼び出せませんでした` }]); return; }
  const role = FR.role, sp = SP[key];
  const side = newSide(key, role);
  side.pt = { H: 0, A: 0, B: 0, C: 0, D: 0, S: 0, ...(x.points || {}) };
  side.nat = { A: 1, B: 1, C: 1, D: 1, S: 1 };
  const nt = C.NATURES[x.nature];
  if (nt) { side.nat[nt[0]] = 1.1; side.nat[nt[1]] = 0.9; }
  if (x.ability && sp.abilities.includes(x.ability)) side.ability = x.ability;   // メガは構築ツールがメガ前の特性を持つので、合わなければダメ計の初期値のまま
  side.item = frItem(x.item, role);
  if (side.item === 'でんきだま' && sp.base !== 'ピカチュウ') side.item = 'なし';
  side.grounded = grounded(sp, side.ability) && side.item !== 'ふうせん';
  pushHist(key);
  if (role === 'att') {
    const a = atk();
    snapshot(a.side, 'att');
    const mv = (x.moves || []).find(m => D.moves[m] && D.moves[m].cat !== 'X' && (D.moves[m].power || D.moves[m].var));
    a.side = side; a.move = mv || defaultMove(key); a.power = null; a.hits = null;
    syncSame();
  } else {
    snapshot(state.def, 'def');
    state.def = side;
  }
  if (x.id && FR.tab === 'sets') rememberReg(key, x.id, '呼び出し', side);   // 型を呼び出したら、その型が「更新」の相手になる
  closeModal(); render();
  const keep = x.item && side.item === 'なし' ? `（持ち物 ${x.item} は計算に効かないので外しました）` : '';
  flashEnv([{ text: `${sp.name}を${role === 'att' ? '攻撃側' : '防御側'}に呼び出しました：${ptText(side.pt)}・${natName(side.nat)}・${side.ability}${keep}` }]);
}
function closeModal() { $('modal').hidden = true; modalRender = null; }
let pickRole = 'att';

function monTile(s, cur, out) {
  const pin = MEM.pins.includes(s.key);
  return `<div class="tile ${s.key === cur ? 'cur' : ''} ${out ? 'out' : ''} ${pin ? 'pinned' : ''}" data-act="setmon" data-key="${s.key}" title="${esc(s.name)}（右クリックでピン止め${pin ? 'を外す' : ''}）">${pin ? '<span class="pinmk">📌</span>' : ''}
    ${s.rank && !s.mega ? `<span class="rk">${s.rank}</span>` : ''}
    ${s.icon ? `<img src="icons/${s.icon}" loading="lazy" alt="">` : '<div style="height:52px"></div>'}<div class="nm">${esc(s.name)}</div></div>`;
}
// 参考：エレキボール・ジャイロボールの威力を、使用率順の各ポケモンが最速（S32・↑補正）とS無振り（補正なし）のときで出す（本人の指示・2026-12-08）
// 自分の素早さは今の配分・性格・ランクのまま。押すとそのポケモンを防御側に出す
// 体重技の参考（本人の依頼・2026-12-08「ケタグリ草結びとか、ヘビボンとかに関しても参考ボタン…順位リストと、それらに対する威力、まとめ、一覧」）
// 上：威力ごとのまとめ（体重の範囲と、そこに入るポケモンの画像）。下：使用率順の一覧（体重と威力）。押すとそのポケモンを防御側に出す
function weightRefPicker(q) {
  const a = atk(), mv = D.moves[a.move], aSp = SP[a.side.key], k = kata(q);
  const list = SORTED.filter(s => s.rank != null && s.kg != null && (!k || kata(s.name).includes(k) || kata(s.base).includes(k)));
  const pw = sp => C.autoPower(mv, a.side, aSp, state.def, sp).power;
  const cls = p => (p >= 100 ? 'hi' : p <= 40 ? 'lo' : '');
  // 威力ごとの体重の範囲
  const ranges = mv.weight === 'target'
    ? [[120, '200kg以上'], [100, '100〜200kg未満'], [80, '50〜100kg未満'], [60, '25〜50kg未満'], [40, '10〜25kg未満'], [20, '10kg未満']]
    : [[120, `${r1(aSp.kg / 5)}kg以下（自分の1/5以下）`], [100, `〜${r1(aSp.kg / 4)}kg（1/4以下）`], [80, `〜${r1(aSp.kg / 3)}kg（1/3以下）`], [60, `〜${r1(aSp.kg / 2)}kg（1/2以下）`], [40, `${r1(aSp.kg / 2)}kgより重い`]];
  const sum = ranges.map(([p, lab]) => {
    const mons = list.filter(sp => pw(sp) === p);
    return `<div class="wsum"><b class="wp ${cls(p)}">${p}</b><span class="wlab">${esc(lab)}</span><span class="wn">${mons.length}体</span>
      <span class="wicons">${mons.map(sp => `<span class="wmon" data-act="setmon" data-key="${sp.key}" title="${sp.rank}位 ${esc(sp.name)}（${sp.kg}kg）・押すと防御側に出す">${sp.icon ? `<img src="icons/${sp.icon}" loading="lazy" alt="">` : esc(sp.name)}</span>`).join('')}</span></div>`;
  }).join('');
  const rows = list.map(sp => `<div class="srow ${sp.key === state.def.key ? 'cur' : ''}" data-act="setmon" data-key="${sp.key}" title="押すと防御側に出す">
      <span class="srk">${sp.rank}</span>${sp.icon ? `<img src="icons/${sp.icon}" loading="lazy" alt="">` : '<span></span>'}<span class="snm">${esc(sp.name)}</span>
      <span class="sv"><small>体重</small>${sp.kg}kg</span><span class="sv"><small>威力</small><b class="${cls(pw(sp))}">${pw(sp)}</b></span></div>`).join('');
  const who = mv.weight === 'target' ? '相手の体重で決まる' : `自分（${esc(aSp.name)} ${aSp.kg}kg）÷相手の体重で決まる`;
  return `<div class="sec">${esc(a.move)}の威力は${who}。数字は威力（使用率順位のあるポケモンだけ・押すと防御側に出す）</div>
    <div class="wsums">${sum}</div><div class="srows">${rows || '<span style="color:#9ca3af">なし</span>'}</div>`;
}
const r1 = x => Math.round(x * 10) / 10;
function speedRefPicker(q) {
  const a = atk(), mv = D.moves[a.move], aSp = SP[a.side.key];
  const k = kata(q);
  const tgt = (sp, fast) => ({ pt: { H: 0, A: 0, B: 0, C: 0, D: 0, S: fast ? 32 : 0 }, nat: { A: 1, B: 1, C: 1, D: 1, S: fast ? 1.1 : 1 }, rank: { A: 0, B: 0, C: 0, D: 0, S: 0 } });
  const list = SORTED.filter(s => s.rank != null && (!k || kata(s.name).includes(k) || kata(s.base).includes(k)));
  const mySpeed = C.stat(aSp, a.side, 'S');
  const rows = list.map(sp => {
    const f = C.autoPower(mv, a.side, aSp, tgt(sp, true), sp), n = C.autoPower(mv, a.side, aSp, tgt(sp, false), sp);
    const fs = C.stat(sp, tgt(sp, true), 'S'), ns = C.stat(sp, tgt(sp, false), 'S');
    return `<div class="srow ${sp.key === state.def.key ? 'cur' : ''}" data-act="setmon" data-key="${sp.key}" title="押すと防御側に出す">
      <span class="srk">${sp.rank}</span>${sp.icon ? `<img src="icons/${sp.icon}" loading="lazy" alt="">` : '<span></span>'}<span class="snm">${esc(sp.name)}</span>
      <span class="sv"><small>最速 S${fs}</small><b class="${f.power >= 120 ? 'hi' : f.power <= 40 ? 'lo' : ''}">${f.power}</b></span>
      <span class="sv"><small>無振り S${ns}</small><b class="${n.power >= 120 ? 'hi' : n.power <= 40 ? 'lo' : ''}">${n.power}</b></span></div>`;
  }).join('');
  return `${speedBandHtml(a, mv, aSp, list)}<div class="sec">${esc(aSp.name)} の${esc(a.move)}（自分の素早さ ${mySpeed}${a.side.rank.S ? `・ランク${a.side.rank.S > 0 ? '+' : ''}${a.side.rank.S}込み` : ''}）。数字は威力。押すとそのポケモンを防御側に出す</div>
    <div class="srows">${rows || '<span style="color:#9ca3af">なし</span>'}</div>`;
}
// 参考の上に「相手の素早さ いくつ〜いくつ → 威力いくつ」の早見を出す（本人の指示・2026-12-08）
// 自分の素早さはランク込み。相手の素早さは実数値（相手のランク・スカーフは掛けた後の値で読む）
function speedBands(name, u) {
  const out = [];
  const add = (lo, hi, p) => { if (hi == null || lo <= hi) out.push({ lo, hi, p }); };
  if (name === 'エレキボール') {  // 自分÷相手 が 4倍以上150・3倍以上120・2倍以上80・1倍以上60・それ未満40
    const c = [Math.floor(u / 4), Math.floor(u / 3), Math.floor(u / 2), u];
    add(1, c[0], 150); add(c[0] + 1, c[1], 120); add(c[1] + 1, c[2], 80); add(c[2] + 1, c[3], 60); add(u + 1, null, 40);
  } else {  // ジャイロボール：min(150, floor(25×相手÷自分)+1)
    for (let p = 1; p < 150; p++) add(Math.max(1, Math.ceil((p - 1) * u / 25)), Math.ceil(p * u / 25) - 1, p);
    add(Math.ceil(149 * u / 25), null, 150);
  }
  return out;
}
function speedBandHtml(a, mv, aSp, list) {
  const u = effS(a.side);
  let bands = speedBands(mv.name, u);
  const dS = effS(state.def);
  if (mv.name === 'ジャイロボール') {
    // 使用率上位の素早さが入る範囲だけ出す。多すぎるときは威力10ずつにまとめる
    const ss = list.flatMap(sp => [0, 1].map(f => C.stat(sp, { pt: { S: f ? 32 : 0 }, nat: { S: f ? 1.1 : 1 }, rank: {} }, 'S')));
    const lo = Math.min(...ss, dS), hi = Math.max(...ss, dS);
    bands = bands.filter(b => (b.hi == null || b.hi >= lo) && b.lo <= hi);
    if (bands.length > 40) {
      const g = [];
      for (const b of bands) {
        const key = b.p === 150 ? 150 : Math.floor((b.p - 1) / 10);
        const last = g[g.length - 1];
        if (last && last.key === key) { last.hi = b.hi; last.p2 = b.p; } else g.push({ ...b, key, p2: b.p });
      }
      bands = g;
    }
  }
  const chips = bands.map(b => {
    const on = dS >= b.lo && (b.hi == null || dS <= b.hi);
    const pw = b.p2 != null && b.p2 !== b.p ? `${b.p}〜${b.p2}` : b.p;
    return `<span class="sband ${on ? 'on' : ''}" ${on ? `title="今の防御側（S${dS}）はここ"` : ''}><small>相手S</small> ${b.lo}${b.hi == null ? '以上' : b.hi === b.lo ? '' : `〜${b.hi}`} <span class="arr">→</span> <b>${pw}</b></span>`;
  }).join('');
  return `<div class="sec">相手の素早さと威力（自分のS ${u}${a.side.rank.S ? `・ランク${a.side.rank.S > 0 ? '+' : ''}${a.side.rank.S}込み` : ''}・相手Sは実数値、ランクやスカーフは掛けた後の値で読む${mv.name === 'ジャイロボール' && bands.some(b => b.p2 != null && b.p2 !== b.p) ? '・威力10ごとにまとめて表示' : ''}）</div>
    <div class="sbands">${chips}</div>`;
}
// 仮想敵S（本人の指示・2026-12-08）：バトルデータベースのすばやさライン早見表（build_speed.py が取り込んだ speed.js）を出し、
// 今のSの位置に赤線を引く。行を押すと、その実数値＋1になる最小のS振りに合わせる（性格・ランクはそのまま）
let vsRole = 'att';
const rankS = (v, r) => (r >= 0 ? Math.floor(v * (2 + r) / 2) : Math.floor(v * 2 / (2 - r)));
const effS = side => rankS(C.stat(SP[side.key], side, 'S'), side.rank.S || 0);
function speedLinePicker(q) {
  const SPD = window.SPEED;
  if (!SPD) return '<div class="tbnote">早見表のデータ（speed.js）がありません。build_speed.py で取り込んでください</div>';
  const side = sideOf(vsRole), me = effS(side), k = kata(q);
  const maxS = fastest(side);  // 最速（S32振り・性格↑1.1倍、ランクは今のまま）。これで＋1に届かない行は押せない（本人の指示・2026-12-08）
  const who = `${SP[side.key].name}（${vsRole === 'att' ? '攻撃側' : '防御側'}）`;
  const rows = SPD.rows.map(r => ({ ...r, groups: r.groups.map(g => ({ ...g, mons: g.mons.filter(m => !k || kata(m.name).includes(k)) })).filter(g => g.mons.length) })).filter(r => r.groups.length);
  let lined = false;
  const line = `<div class="vsline" id="vsline"><span>今のS ${me}　${esc(who)}${side.rank.S ? `・ランク${side.rank.S > 0 ? '+' : ''}${side.rank.S}込み` : ''}</span></div>`;
  const body = rows.map(r => {
    let pre = '';
    if (!lined && r.s <= me) { lined = true; pre = line; }
    // 各ラインの右に「調整意図に登録」（本人の依頼・2026-12-08「無振り67族抜きみたいな感じで」）
    const chips = r.groups.map(g => `<div class="vsg"><span class="vskind k-${esc(g.kind)}">${esc(g.kind)}</span><span class="vslbl">${esc(g.label)}</span>${g.mons.map(m => {
      const sp = SP[m.key];
      return `<span class="vsmon" title="${esc(m.name)}${m.note ? '（' + esc(m.note) + '）' : ''}">${sp && sp.icon ? `<img src="icons/${sp.icon}" alt="">` : ''}${esc(m.name)}${m.note ? `<small>${esc(m.note)}</small>` : ''}</span>`;
    }).join('')}<button class="vsmemo" data-act="vsmemo" data-s="${r.s}" data-line="${esc(vsLine(g))}" title="「${esc(vsLine(g))}+${Math.max(1, me - r.s)}」のように、今のSがこのラインより何上かを${esc(SP[side.key].name)}の調整意図に足す（まだ抜いていなければ、このライン＋1にSを合わせてから）">調整意図に登録</button></div>`).join('');
    const no = r.s + 1 > maxS;
    return `${pre}<div class="vsrow ${r.s === me ? 'same' : ''} ${no ? 'unreach' : ''}" data-act="vsset" data-s="${r.s}" data-max="${maxS}" title="${no ? `最速でも ${maxS} までで届かない` : `押すと S ${r.s + 1}（このライン＋1）に合わせる`}"><b class="vss ${r.top ? 'top' : ''}">${r.s}</b><div class="vschips">${chips}</div>${r.s === me ? '<span class="vssame">同速</span>' : ''}</div>`;
  }).join('') + (lined ? '' : line);
  return `<div class="sec vshead">${esc(SPD.title)}（${esc(SPD.fetched)} 取得）　<a href="${esc(SPD.url)}" target="_blank" rel="noopener">元のページを開く ↗</a>
    <br>赤線＝今のS。行を押すとそのライン＋1に合わせる（赤字の数字＝使用率15位までのライン）</div><div class="vsrows">${body}</div>`;
}
// 「無振り61族」「最速100族S+2 」の形。後ろに「+3」（今のSがそのラインより何上か）を付けて調整意図に書く
// （本人の依頼・2026-12-08「S84でバンギラスのところをクリックした場合は、無振り61族プラス3みたいな感じで」）
function vsLine(g) {
  const lb = g.label.trim(), kd = g.kind === '無振' ? '無振り' : g.kind;   // 早見表は「無振」表記
  return /\s/.test(lb) ? `${kd}${lb.replace(/\s+/g, '')} ` : `${kd}${lb}`;
}
const fastest = side => effS({ ...side, pt: { ...side.pt, S: 32 }, nat: { ...side.nat, S: 1.1 } });
// target 以上になる最小のS振りに合わせる。今の性格で届かないときだけ性格をS↑にする（↑だった別の能力は無補正に戻す）
function setSpeedTo(side, target) {
  const max = fastest(side);
  if (max < target) return { ok: false, max };
  const tryNat = nat => { for (let p = 0; p <= 32; p++) if (effS({ ...side, nat, pt: { ...side.pt, S: p } }) >= target) return p; return null; };
  let p = tryNat(side.nat), natChanged = false;
  if (p == null) {
    const nat = { ...side.nat };
    for (const k of ['A', 'B', 'C', 'D']) if (nat[k] === 1.1) nat[k] = 1;
    nat.S = 1.1; side.nat = nat; natChanged = true;
    p = tryNat(nat);
  }
  side.pt.S = p;
  return { ok: true, p, s: effS(side), natChanged };
}
function monPicker(q) {
  const cur = pickRole === 'att' ? atk().side.key : state.def.key;
  const k = kata(q);
  const hit = s => !k || kata(s.name).includes(k) || kata(s.base).includes(k);
  const ranked = SORTED.filter(s => s.rank && hit(s));
  const rest = SORTED.filter(s => !s.rank && hit(s));
  // 検索中は並べ方を気にせず一覧で出す
  if (k) return `${ranked.length ? `<div class="grid">${ranked.map(s => monTile(s, cur)).join('')}</div>` : ''}
    ${rest.length ? `<div class="sec">使用率に入っていないポケモン</div><div class="grid">${rest.map(s => monTile(s, cur)).join('')}</div>` : ''}
    ${!ranked.length && !rest.length ? '<div class="sec">見つかりません</div>' : ''}`;
  // 上位10位まではそのまま。その下はタイプ別に使用率順（11位以下の2タイプのポケモンは両方のタイプに入る。本人の指示・2026-12-08）
  const top = SORTED.filter(s => s.rank && s.rank <= 10);
  const btns = [['', 'すべてのタイプ'], ...C.TYPES.map(t => [t, C.TYPE_JA[t]])].map(([t, n]) =>
    `<button class="tbtn ${monType === t ? 'on' : ''}" data-act="montype" data-t="${t}" ${t ? `style="--c:${C.TYPE_COLOR[t]}"` : ''}>${n}</button>`).join('');
  // タイプを絞っていないときは11位から使用率順にそのまま並べる（本人の指示・2026-12-08）。圏外は最後に薄く
  const restAll = () => {
    const inR = SORTED.filter(s => s.rank && s.rank > 10), out = SORTED.filter(s => !s.rank);
    return `<div class="sec">11位から（使用率順）</div><div class="grid">${inR.map(s => monTile(s, cur)).join('')}</div>
      <div class="sec">使用率に入っていないポケモン</div><div class="grid">${out.map(s => monTile(s, cur, true)).join('')}</div>`;
  };
  const sections = !monType ? restAll() : [monType].map(t => {
    // 上位10位に出したポケモン（そのメガも）はタイプ別には出さない（本人の指示・2026-12-08）
    const list = SORTED.filter(s => s.types.includes(t) && !(s.rank && s.rank <= 10));
    const inR = list.filter(s => s.rank), out = list.filter(s => !s.rank);
    return `<div class="sec">${tchip(t)} <span style="font-weight:400;color:#6b7280">${inR.length}匹${out.length ? `＋圏外${out.length}匹` : ''}</span></div>
      <div class="grid">${inR.map(s => monTile(s, cur)).join('')}${out.map(s => monTile(s, cur, true)).join('')}</div>`;
  }).join('');
  // ピン止め（右クリックで付け外し）は上位10位の右下に出す（本人の指示・2026-12-10）
  const pins = MEM.pins.filter(k => SP[k]);
  const pinHtml = pins.length ? `<div class="pinbox"><div class="pinlbl">📌 ピン止め（右クリックで外す）</div><div class="pingrid">${pins.map(k => monTile(SP[k], cur)).join('')}</div></div>` : '';
  return `<div class="sec">使用率 上位10位（シーズン${D.season}・シングル。メガは元の姿の隣）<span class="pinhint">右クリックでピン止め</span></div><div class="grid">${top.map(s => monTile(s, cur)).join('')}</div>${pinHtml}
    <div class="tbtns">${btns}</div>${histHtml(cur)}${sections}`;
}
let monType = '';
function histHtml(cur) {
  const h = MEM.hist.filter(k => SP[k]);
  if (!h.length) return '';
  return `<div class="sec">履歴（最近選んだ${h.length}体。前回の設定があれば復元）</div><div class="grid hist">${h.map(k => monTile(SP[k], cur)).join('')}</div>`;
}

let showAllMoves = false;
function moveTile(n, rate) {
  const m = D.moves[n];
  const pw = m.var ? (m.weight ? '体重' : m.fixed ? '固定' : '変動') : m.power;
  return `<div class="mtile ${m.var ? 'var' : ''}" style="border-left-color:${C.TYPE_COLOR[m.type]}" data-act="setmove" data-name="${esc(n)}">
    <div class="nm">${esc(n)}</div><div class="sb"><span>${C.TYPE_JA[m.type]}</span><span>${m.cat === 'P' ? '物理' : '特殊'}</span><span>${pw}</span>${rate != null ? `<span class="rt">${rate}%</span>` : ''}</div></div>`;
}
function movePicker(q) {
  const key = atk().side.key;
  const k = kata(q);
  const hit = n => !k || kata(n).includes(k);
  const u = usageOf(key);
  const used = u ? u.moves.filter(([n]) => D.moves[n]) : [];
  const usedSet = new Set(used.map(x => x[0]));
  const pool = showAllMoves ? Object.keys(D.moves) : [...learnable(key)];
  const rest = pool.filter(n => !usedSet.has(n) && hit(n));
  const cols = C.TYPES.map(t => {
    const ms = rest.filter(n => D.moves[n].type === t)
      .sort((a, b) => (D.moves[b].var || 0) - (D.moves[a].var || 0) || D.moves[b].power - D.moves[a].power || a.localeCompare(b));
    return ms.length ? `<div class="tcol"><div class="head">${tchip(t)}</div>${ms.map(n => moveTile(n)).join('')}</div>` : '';
  }).join('');
  const u2 = used.filter(([n]) => hit(n));
  return `${u2.length ? `<div class="sec">使用率順（このポケモンの採用率）</div><div class="mgrid">${u2.map(([n, r]) => moveTile(n, r)).join('')}</div>` : ''}
    <div class="sec">${u ? 'それ以外' : '覚える技'}（タイプ別・同じタイプは縦に威力順。＊＝威力が状況で決まる技で、各列の上）
      <label class="ck" style="font-weight:400;margin-left:12px"><input type="checkbox" data-act="allmoves" ${showAllMoves ? 'checked' : ''}>覚えない技も出す</label></div>
    <div class="tcols">${cols || '<span style="color:#9ca3af">なし</span>'}</div>`;
}

// ------------------------------------------------------------ 操作
const sideOf = role => (role === 'att' ? atk().side : state.def);
function pickCard(el) { const c = el.closest('[data-card]'); if (c) state.cur = +c.dataset.card; }
function onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  pickCard(el);
  const act = el.dataset.act, role = el.dataset.role;
  const side = role ? sideOf(role) : null;
  switch (act) {
    case 'knockitem': atk().knockItem = el.dataset.v === '1'; break;
    case 'protean': atk().protean = el.dataset.v === '1'; break;
    case 'resadd': { const R = state.res = state.res || {}; (R.custom = R.custom || []).push({ sign: -1, n: 1, m: 16 }); break; }
    case 'resdel': state.res.custom.splice(+el.dataset.i, 1); break;
    case 'attadd': {
      // 一番下のカードと同じポケモン・同じ設定で1枚足す（技だけ変えればよいように）
      state.attacks.push(JSON.parse(JSON.stringify(state.attacks[state.attacks.length - 1])));
      state.cur = state.attacks.length - 1; break;
    }
    case 'attdel':
      if (state.attacks.length > 1) { state.attacks.splice(state.cur, 1); state.cur = 0; }
      break;
    case 'vsopen': {
      vsRole = role; openModal('仮想敵S（すばやさライン早見表）', speedLinePicker, true);
      const l = $('vsline'); if (l) l.scrollIntoView({ block: 'center' });
      return;
    }
    case 'vsset': {
      const sd = sideOf(vsRole), target = +el.dataset.s + 1, r = setSpeedTo(sd, target);
      if (!r.ok) {  // 届かない行：揺らして行の中に理由を出す（反応がないのではなく、押せないと分かるように。音はなし）
        el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
        let m = el.querySelector('.vsno'); if (!m) { m = document.createElement('span'); m.className = 'vsno'; el.appendChild(m); }
        m.textContent = `✕ 届かない（最速でも${r.max}・${target}が要る）`;
        return;
      }
      if (vsRole === 'att') syncSame();
      closeModal(); render();
      flashEnv([{ text: `${SP[sd.key].name}のSを${r.s}にしました（${el.dataset.s}＋1・S振り${r.p}${r.natChanged ? '・性格をS↑に変更' : ''}）` }]);
      return;
    }
    case 'wtref': pickRole = 'def'; openModal(`${atk().move}の威力（参考・使用率順）`, weightRefPicker); return;
    case 'apref': pickRole = 'def'; openModal(`${atk().move}の威力（参考・使用率順）`, speedRefPicker); return;
    case 'pickmon': pickRole = role; openModal(role === 'att' ? '攻撃側のポケモン' : '防御側のポケモン', monPicker); return;
    case 'tobuild':
      Object.assign(TB, { role, card: state.cur, done: '', withMove: false });
      openModal('構築ツールに登録', tbRender, false); tbLoad(); return;
    case 'tbparty': TB.file = el.dataset.file; TB.done = ''; $('modalBody').innerHTML = tbRender(); return;
    case 'tbmove': TB.withMove = el.checked; $('modalBody').innerHTML = tbRender(); return;
    case 'tbretry': tbLoad(); return;
    case 'fromreg': FR.role = role; openModal(role === 'att' ? '攻撃側に登録済みから呼び出す' : '防御側に登録済みから呼び出す', frRender, false); frLoad(); return;
    case 'frtab': FR.tab = el.dataset.tab; $('modalBody').innerHTML = frRender(); return;
    case 'frretry': frLoad(); return;
    case 'frpick': frApply(FR.list[+el.dataset.i]); return;
    case 'tomemo': toMemo(role, el); return;
    case 'toset': registerSet(role, el); return;
    case 'penddel': { const sd = sideOf(role), l = MEM.pend[sd.key] || []; l.splice(+el.dataset.i, 1); if (!l.length) delete MEM.pend[sd.key]; localStorage.setItem(MEM_STORE, JSON.stringify(MEM)); renderPanels(); return; }
    case 'vsmemo': {  // 仮想敵Sの「調整意図に登録」：まだ抜いていなければ＋1に合わせてからメモ
      const sd = sideOf(vsRole), line = +el.dataset.s;
      let adj = '';
      if (effS(sd) <= line) {
        const r = setSpeedTo(sd, line + 1);
        if (!r.ok) { el.textContent = `✕ 最速でも${r.max}`; return; }
        if (vsRole === 'att') syncSame();
        adj = `Sを${r.s}にして（S振り${r.p}${r.natChanged ? '・性格をS↑に変更' : ''}）`;
      }
      closeModal(); render();
      sendMemo(sd, `${el.dataset.line}+${effS(sd) - line}`, null, adj, 'S');
      return;
    }
    case 'tbput': tbPut(+el.dataset.i); return;
    case 'pickmove': openModal(`${SP[atk().side.key].name} の技`, movePicker, true, { x: e.clientX, y: e.clientY }); return;
    case 'setmon': {
      const key = el.dataset.key;
      pushHist(key);
      snapshot(pickRole === 'att' ? atk().side : state.def, pickRole);
      if (pickRole === 'att') { const a = atk(), r = makeSide(key, 'att'); a.side = r.side; a.move = r.move; a.power = null; a.hits = null; }
      else state.def = makeSide(key, 'def').side;
      closeModal(); break;
    }
    case 'megaswap': {  // 姿だけ替える。特性はメガ後は固定、戻すときは前に使っていた特性に
      const key = el.dataset.key, from = side.key, sp = SP[key];
      const swap = sd => {
        const prev = sd.preMegaAbility;
        if (sp.mega && !SP[from].mega) sd.preMegaAbility = sd.ability;
        sd.key = key;
        sd.ability = !sp.mega && prev && sp.abilities.includes(prev) ? prev : sp.abilities.includes(sd.ability) ? sd.ability : defaultAbility(sp);
        sd.grounded = grounded(sp, sd.ability) && sd.item !== 'ふうせん';
        sd.hpNow = null; sd.restoredAt = null;
      };
      if (role === 'att') state.attacks.forEach(c => { if (c.side.key === from) swap(c.side); });
      else swap(state.def);
      break;
    }
    case 'unrestore': {  // 前回の設定をやめて初期値（バトルデータベース1位）に戻す
      if (role === 'att') { const a = atk(); a.side = newSide(a.side.key, 'att'); a.move = defaultMove(a.side.key); a.power = null; a.hits = null; }
      else state.def = newSide(state.def.key, 'def');
      break;
    }
    case 'restoreok': side.restoredAt = null; break;
    case 'phtoggle': state.phOpen = { ...(state.phOpen || {}), [role]: !(state.phOpen && state.phOpen[role]) }; break;
    case 'applyph': {
      const e = (MEM.ph[side.key] || [])[+el.dataset.i];
      if (e) { side.pt = { ...e.pt }; side.nat = { ...e.nat }; if (role === 'att') syncSame(); }
      break;
    }
    case 'setmove': { const a = atk(); a.move = el.dataset.name; a.power = null; a.hits = null; closeModal(); break; }
    case 'montype': monType = el.dataset.t; $('modalBody').innerHTML = modalRender($('modalSearch').value); return;
    case 'allmoves':showAllMoves = el.checked; $('modalBody').innerHTML = modalRender($('modalSearch').value); return;
    case 'pt': {
      const want = Math.max(0, Math.min(32, side.pt[el.dataset.s] + +el.dataset.d));
      side.pt[el.dataset.s] = el.dataset.nocap ? want : capPt(side, el.dataset.s, want);  // 真ん中のカードは66で止めない・左右の配分パネルだけ止める（本人の指示・2026-12-08）
      if (side.pt[el.dataset.s] !== want) { const at = el; setTimeout(() => capToast(at.isConnected ? at : document.querySelector(`[data-act="pt"][data-role="${role}"][data-s="${el.dataset.s}"][data-d="1"]`) || at, side), 0); }
      if (role === 'att') syncSame(); break;
    }
    // 66で止めるのは左右の配分パネルの＋−・スライダー・32（data-cap）。真ん中のカードは止めない（本人の指示・2026-12-08）
    case 'ptset': {
      const want = Math.max(0, Math.min(32, +el.dataset.v));
      side.pt[el.dataset.s] = el.dataset.cap ? capPt(side, el.dataset.s, want) : want;
      if (side.pt[el.dataset.s] !== want) { const s0 = el.dataset.s; const got = side.pt[s0]; setTimeout(() => capToast(document.querySelector(`[data-act="ptset"][data-cap][data-role="${role}"][data-s="${s0}"]`) || el, side, got > 0 ? `合計66までなので${s0}は${got}で止めました（「66の上限を解除」で32まで入る）` : ''), 0); }
      if (role === 'att') syncSame(); break;
    }
    case 'nolimit': state.noLimit = !state.noLimit; break;
    case 'nat': {
      const s = el.dataset.s, m = +el.dataset.m;
      side.nat[s] = m;
      // 性格は上げる1つ・下げる1つ。同じ向きの別の能力は戻す
      if (m !== 1) for (const k of ['A', 'B', 'C', 'D', 'S']) if (k !== s && side.nat[k] === m) side.nat[k] = 1;
      if (role === 'att') syncSame();
      break;
    }
    case 'rank': side.rank[el.dataset.s] = Math.max(-6, Math.min(6, side.rank[el.dataset.s] + +el.dataset.d)); break;
    case 'ck': return; // change で処理
    case 'crit': return;
    default: return;
  }
  render();
}
function onChange(e) {
  const el = e.target, act = el.dataset.act, role = el.dataset.role;
  pickCard(el);
  const side = role ? sideOf(role) : null;
  if (act === 'ability') { side.ability = el.value; side.grounded = grounded(SP[side.key], side.ability) && side.item !== 'ふうせん'; }
  else if (act === 'item') { side.item = el.value; side.grounded = grounded(SP[side.key], side.ability) && side.item !== 'ふうせん'; }
  else if (act === 'ptr') { /* スライダーを離したら全体を描き直す（残りHPの最大など、動かしている間は直さない所をそろえる） */ }
  else if (act === 'ck') side[el.dataset.k] = el.checked;
  else if (act === 'crit') atk().crit = el.checked;
  else if (act === 'hits') atk().hits = +el.value;
  else if (act === 'power') { const v = parseInt(el.value, 10); const mv = D.moves[atk().move]; const ap = C.autoPower(mv, atk().side, SP[atk().side.key], state.def, SP[state.def.key]); atk().power = !v || (v === mv.power && !mv.var) || (ap && v === ap.power) ? null : v; }
  else if (act === 'resck' || act === 'reshold' || act === 'resst' || act === 'rescs' || act === 'resn' || act === 'resm') {
    const R = state.res = state.res || {};
    const k = el.dataset.k, i = +el.dataset.i;
    if (act === 'resck') R[k] = k === 'seed' ? el.checked : (el.checked ? null : false);
    else if (act === 'reshold') R.hold = el.value;
    else if (act === 'resst') R.status = el.value;
    else if (act === 'rescs') R.custom[i].sign = +el.value;
    else R.custom[i][act === 'resn' ? 'n' : 'm'] = Math.max(0, parseInt(el.value, 10) || 0);
  }
  else if (act === 'hpnow') { const v = parseInt(el.value, 10); state.def.hpNow = v > 0 ? v : null; }
  else if (el.id === 'weather') state.weather = el.value;
  else if (el.id === 'field') state.field = el.value;
  else return;
  render();
}
function onInput(e) {
  const el = e.target;
  if (el.dataset.act === 'ptr') {
    const before = state.cur;
    pickCard(el);
    const side = sideOf(el.dataset.role), s = el.dataset.s;
    side.pt[s] = el.dataset.nocap ? +el.value : capPt(side, s, +el.value);  // 真ん中のカードは66で止めない
    if (side.pt[s] !== +el.value) { el.value = side.pt[s]; capToast(el, side); }  // 66で止めたらつまみも戻し、止めたことを知らせる
    if (el.dataset.role === 'att') syncSame();
    if (state.cur !== before) renderPanels();  // 別の攻撃カードを触ったら左のパネルをそのカードに切り替える
    refreshLive(el);
    renderResult(); save();
  }
}

document.addEventListener('click', onClick);
// ポケモン選びで右クリック＝ピン止めの付け外し（本人の指示・2026-12-10）
$('modalBody').addEventListener('contextmenu', e => {
  const el = e.target.closest('.tile[data-act=setmon]');
  if (!el || modalRender !== monPicker) return;
  e.preventDefault();
  const k = el.dataset.key;
  MEM.pins = MEM.pins.includes(k) ? MEM.pins.filter(x => x !== k) : [...MEM.pins, k];
  localStorage.setItem(MEM_STORE, JSON.stringify(MEM));
  const top = $('modalBody').scrollTop;
  $('modalBody').innerHTML = monPicker($('modalSearch').value);
  $('modalBody').scrollTop = top;
});
document.addEventListener('change', onChange);
document.addEventListener('input', onInput);
$('modalSearch').addEventListener('input', () => { if (modalRender) $('modalBody').innerHTML = modalRender($('modalSearch').value); });
$('modalClose').addEventListener('click', closeModal);
$('modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  if (e.key === 'Enter' && !$('modal').hidden && document.activeElement === $('modalSearch')) {
    const first = $('modalBody').querySelector('[data-act=setmon],[data-act=setmove]');
    if (first) first.click();
  }
});
$('result').addEventListener('click', openDetail);
// 攻守交代：いま画面に出ている両側の設定（配分・性格・特性・ランク）をそのまま入れ替える。
// 以前は「ポケモンごとの前回の設定」を経由していたため、同じポケモン同士だと防御側の配分で両方が上書きされていた。
// 持ち物は攻撃用と防御用で選択肢が違うので、そのポケモンの前回の持ち物（無ければなし）にする。
// 攻撃カードが2枚以上あるときは今のカード以外をしまっておき、もう一度交代したら戻す（以前は1枚目しか入れ替わらなかった）
$('swap').addEventListener('click', () => {
  const a = atk(), d = state.def;
  snapshot(a.side, 'att'); snapshot(d, 'def');  // 攻守交代も1件として残す
  remember();
  const clone = o => JSON.parse(JSON.stringify(o));
  const fix = (side, role) => {
    const m = MEM.mem[side.key] || {};
    const it = role === 'att' ? m.attItem : m.defItem, pool = role === 'att' ? C.ATK_ITEMS : C.DEF_ITEMS;
    side.item = it && pool.some(([v]) => v === it) ? it : 'なし';
    if (side.item === 'でんきだま' && SP[side.key].base !== 'ピカチュウ') side.item = 'なし';
    side.grounded = grounded(SP[side.key], side.ability) && side.item !== 'ふうせん';
    side.restoredAt = null; side.hpNow = null;
    if (role === 'att') { side.reflect = side.lightscreen = false; } else { side.burn = side.charge = side.flashfire = side.pinch = false; }
    return side;
  };
  const newAtt = fix(clone(d), 'att'), newDef = fix(clone(a.side), 'def');
  const stash = state.stash;
  state.stash = state.attacks.length > 1 ? { cards: clone(state.attacks), cur: state.cur } : null;
  if (stash && stash.cards[stash.cur]?.side.key === newAtt.key) {
    // しまっておいたカードを戻す。配分・性格は今の値に合わせる
    state.attacks = stash.cards; state.cur = stash.cur;
    state.attacks.forEach(c => { if (c.side.key === newAtt.key) { c.side.pt = { ...newAtt.pt }; c.side.nat = { ...newAtt.nat }; c.side.ability = newAtt.ability; } });
  } else {
    const m = MEM.mem[newAtt.key] || {};
    const move = m.move && D.moves[m.move] ? m.move : defaultMove(newAtt.key);
    state.attacks = [{ side: newAtt, move, power: null, hits: null, crit: false }]; state.cur = 0;
  }
  state.def = newDef;
  render();
});
$('reset').addEventListener('click', () => { state = initState(); render(); });
render();
