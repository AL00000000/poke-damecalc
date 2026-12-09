// ダメージ計算の本体（Lv50・個体値31・能力ポイント制）。
// 計算の順番と丸めは poke-tuning/web/engine.js と同じ：
// 基礎ダメージ → 天候 → 急所 → 乱数(85〜100) → タイプ一致 → 相性 → やけど → 最終補正（4096分率）
'use strict';

const C = (() => {
  const pokeRound = x => (x - Math.floor(x) > 0.5 ? Math.ceil(x) : Math.floor(x));
  const chain = mods => {
    let m = 4096;
    for (const mod of mods) if (mod !== 4096) m = Math.floor((m * mod + 2048) / 4096);
    return m;
  };
  const applyMod = (v, mod) => pokeRound(v * mod / 4096);
  const IDX = { H: 0, A: 1, B: 2, C: 3, D: 4, S: 5 };

  const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground',
    'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
  const TYPE_JA = {
    Normal: 'ノーマル', Fire: 'ほのお', Water: 'みず', Electric: 'でんき', Grass: 'くさ', Ice: 'こおり',
    Fighting: 'かくとう', Poison: 'どく', Ground: 'じめん', Flying: 'ひこう', Psychic: 'エスパー', Bug: 'むし',
    Rock: 'いわ', Ghost: 'ゴースト', Dragon: 'ドラゴン', Dark: 'あく', Steel: 'はがね', Fairy: 'フェアリー',
  };
  const TYPE_COLOR = {
    Normal: '#9fa19f', Fire: '#e62829', Water: '#2980ef', Electric: '#d8b300', Grass: '#3fa129', Ice: '#3dcef3',
    Fighting: '#ff8000', Poison: '#9141cb', Ground: '#915121', Flying: '#81b9ef', Psychic: '#ef4179', Bug: '#91a119',
    Rock: '#afa981', Ghost: '#704170', Dragon: '#5060e1', Dark: '#624d4e', Steel: '#60a1b8', Fairy: '#ef70ef',
  };
  const CHART = {
    Normal: { Rock: .5, Ghost: 0, Steel: .5 },
    Fire: { Fire: .5, Water: .5, Grass: 2, Ice: 2, Bug: 2, Rock: .5, Dragon: .5, Steel: 2 },
    Water: { Fire: 2, Water: .5, Grass: .5, Ground: 2, Rock: 2, Dragon: .5 },
    Electric: { Water: 2, Electric: .5, Grass: .5, Ground: 0, Flying: 2, Dragon: .5 },
    Grass: { Fire: .5, Water: 2, Grass: .5, Poison: .5, Ground: 2, Flying: .5, Bug: .5, Rock: 2, Dragon: .5, Steel: .5 },
    Ice: { Fire: .5, Water: .5, Grass: 2, Ice: .5, Ground: 2, Flying: 2, Dragon: 2, Steel: .5 },
    Fighting: { Normal: 2, Ice: 2, Poison: .5, Flying: .5, Psychic: .5, Bug: .5, Rock: 2, Ghost: 0, Dark: 2, Steel: 2, Fairy: .5 },
    Poison: { Grass: 2, Poison: .5, Ground: .5, Rock: .5, Ghost: .5, Steel: 0, Fairy: 2 },
    Ground: { Fire: 2, Electric: 2, Grass: .5, Poison: 2, Flying: 0, Bug: .5, Rock: 2, Steel: 2 },
    Flying: { Electric: .5, Grass: 2, Fighting: 2, Bug: 2, Rock: .5, Steel: .5 },
    Psychic: { Fighting: 2, Poison: 2, Psychic: .5, Dark: 0, Steel: .5 },
    Bug: { Fire: .5, Grass: 2, Fighting: .5, Poison: .5, Flying: .5, Psychic: 2, Ghost: .5, Dark: 2, Steel: .5, Fairy: .5 },
    Rock: { Fire: 2, Ice: 2, Fighting: .5, Ground: .5, Flying: 2, Bug: 2, Steel: .5 },
    Ghost: { Normal: 0, Psychic: 2, Ghost: 2, Dark: .5 },
    Dragon: { Dragon: 2, Steel: .5, Fairy: 0 },
    Dark: { Fighting: .5, Psychic: 2, Ghost: 2, Dark: .5, Fairy: .5 },
    Steel: { Fire: .5, Water: .5, Electric: .5, Ice: 2, Rock: 2, Steel: .5, Fairy: 2 },
    Fairy: { Fire: .5, Fighting: 2, Poison: .5, Dragon: 2, Dark: 2, Steel: .5 },
  };

  const NATURES = {
    'さみしがり': ['A', 'B'], 'ゆうかん': ['A', 'S'], 'いじっぱり': ['A', 'C'], 'やんちゃ': ['A', 'D'],
    'ずぶとい': ['B', 'A'], 'のんき': ['B', 'S'], 'わんぱく': ['B', 'C'], 'のうてんき': ['B', 'D'],
    'おくびょう': ['S', 'A'], 'せっかち': ['S', 'B'], 'ようき': ['S', 'C'], 'むじゃき': ['S', 'D'],
    'ひかえめ': ['C', 'A'], 'おっとり': ['C', 'B'], 'れいせい': ['C', 'S'], 'うっかりや': ['C', 'D'],
    'おだやか': ['D', 'A'], 'おとなしい': ['D', 'B'], 'なまいき': ['D', 'S'], 'しんちょう': ['D', 'C'],
  };

  // 持ち物 → タイプ強化（1.2倍）
  const TYPE_ITEMS = {
    'シルクのスカーフ': 'Normal', 'もくたん': 'Fire', 'しんぴのしずく': 'Water', 'じしゃく': 'Electric',
    'きせきのタネ': 'Grass', 'とけないこおり': 'Ice', 'くろおび': 'Fighting', 'どくバリ': 'Poison',
    'やわらかいすな': 'Ground', 'するどいくちばし': 'Flying', 'まがったスプーン': 'Psychic', 'ぎんのこな': 'Bug',
    'かたいいし': 'Rock', 'のろいのおふだ': 'Ghost', 'りゅうのキバ': 'Dragon', 'くろいメガネ': 'Dark',
    'メタルコート': 'Steel', 'ようせいのハネ': 'Fairy',
  };
  // 半減の実
  const BERRIES = {
    'ホズのみ': 'Normal', 'オッカのみ': 'Fire', 'イトケのみ': 'Water', 'ソクノのみ': 'Electric', 'リンドのみ': 'Grass',
    'ヤチェのみ': 'Ice', 'ヨプのみ': 'Fighting', 'ビアーのみ': 'Poison', 'シュカのみ': 'Ground', 'バコウのみ': 'Flying',
    'ウタンのみ': 'Psychic', 'タンガのみ': 'Bug', 'ヨロギのみ': 'Rock', 'カシブのみ': 'Ghost', 'ハバンのみ': 'Dragon',
    'ナモのみ': 'Dark', 'リリバのみ': 'Steel', 'ロゼルのみ': 'Fairy',
  };
  // 持ち物は倍率が同じものを1つにまとめる（本人の指示・2026-12-08）。[値, 表示]
  // x12 はタイプ強化アイテムとたつじんのおびを1つにしたもので、技のタイプや相性を問わず ×1.2 をかける
  // 並びは倍率の高い順（本人の指示・2026-12-08）。でんきだまはピカチュウのときだけ画面に出す
  const ATK_ITEMS = [
    ['でんきだま', '×2（でんきだま）'],
    ['choice', '×1.5（こだわりハチマキ・メガネ）'],
    ['x13', '×1.3（いのちのたま・ジュエル）'],
    ['x12', '×1.2（タイプ強化アイテム・たつじんのおび）'],
    ['x11', '×1.1（ちからのハチマキ・ものしりメガネ）'],
  ];
  const DEF_ITEMS = [
    ['とつげきチョッキ', 'とつげきチョッキ（特防×1.5）'],
    ['berry', '半減きのみ（ばつぐんの技を×0.5）'],
    ['ふうせん', 'ふうせん（じめん無効）'],
    ['オボンのみ', 'オボンのみ（HP半分以下で1/4回復・1回）'],
  ];

  const SKINS = { 'スカイスキン': 'Flying', 'フェアリースキン': 'Fairy', 'フリーズスキン': 'Ice', 'エレキスキン': 'Electric', 'ドラゴンスキン': 'Dragon' };
  const MOLD = new Set(['かたやぶり', 'ターボブレイズ', 'テラボルテージ']);
  const IMMUNE = {
    'ふゆう': 'Ground', 'もらいび': 'Fire', 'こんがりボディ': 'Fire', 'ちょすい': 'Water', 'よびみず': 'Water',
    'かんそうはだ': 'Water', 'ちくでん': 'Electric', 'ひらいしん': 'Electric', 'でんきエンジン': 'Electric',
    'そうしょく': 'Grass', 'どしょく': 'Ground',
  };
  const PINCH = { 'もうか': 'Fire', 'げきりゅう': 'Water', 'しんりょく': 'Grass', 'むしのしらせ': 'Bug' };

  const effectiveness = (t, defTypes) => defTypes.reduce((e, d) => e * ((CHART[t] || {})[d] ?? 1), 1);
  const hpStat = (base, pt) => (base === 1 ? 1 : Math.floor((2 * base + 31) * 50 / 100 + 60) + pt);
  const otherStat = (base, pt, mult) => Math.floor((Math.floor((2 * base + 31) * 50 / 100) + 5 + pt) * mult);
  const rankStat = (v, r) => (r >= 0 ? Math.floor(v * (2 + r) / 2) : Math.floor(v * 2 / (2 - r)));
  const stat = (sp, side, s) => (s === 'H' ? hpStat(sp.stats[0], side.pt.H) : otherStat(sp.stats[IDX[s]], side.pt[s], side.nat[s]));

  function weightPower(kind, attKg, defKg) {
    if (kind === 'target') return defKg < 10 ? 20 : defKg < 25 ? 40 : defKg < 50 ? 60 : defKg < 100 ? 80 : defKg < 200 ? 100 : 120;
    const r = attKg / defKg;
    return r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
  }

  // ポケモンが決まれば決まる威力（本人の指示・2026-12-08）：体重の技と、素早さの比で決まるエレキボール・ジャイロボール。
  // 返り値 {power, note}（note は「何倍から何倍未満なので威力いくつ」）。素早さはランク込み。スカーフ・まひ・追い風などは入れていない
  const r2 = x => (Math.round(x * 100) / 100).toFixed(2);
  function autoPower(mv, a, aSp, d, dSp) {
    if (mv.weight === 'target') {
      const kg = dSp.kg, P = weightPower('target', 0, kg);
      const band = [[0, 10], [10, 25], [25, 50], [50, 100], [100, 200], [200, null]].find(([lo, hi]) => kg >= lo && (hi == null || kg < hi));
      return { power: P, note: `相手 ${kg}kg（${band[1] == null ? '200kg以上' : `${band[0]}kg以上${band[1]}kg未満`}）→ 威力${P}` };
    }
    if (mv.weight === 'ratio') {
      const r = aSp.kg / dSp.kg, P = weightPower('ratio', aSp.kg, dSp.kg);
      const band = r >= 5 ? '5倍以上' : r >= 4 ? '4倍以上5倍未満' : r >= 3 ? '3倍以上4倍未満' : r >= 2 ? '2倍以上3倍未満' : '2倍未満';
      return { power: P, note: `体重比 ${r2(r)}倍（自分 ${aSp.kg}kg ÷ 相手 ${dSp.kg}kg・${band}）→ 威力${P}` };
    }
    const sp = (s, side) => rankStat(stat(s, side, 'S'), side.rank.S || 0);
    if (mv.name === 'エレキボール') {
      const u = sp(aSp, a), t = sp(dSp, d), r = u / t;
      const P = r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
      const band = r >= 4 ? '4倍以上' : r >= 3 ? '3倍以上4倍未満' : r >= 2 ? '2倍以上3倍未満' : r >= 1 ? '1倍以上2倍未満' : '1倍未満';
      return { power: P, note: `素早さ ${u} ÷ 相手 ${t} = ${r2(r)}倍（${band}）→ 威力${P}` };
    }
    if (mv.name === 'ジャイロボール') {
      const u = sp(aSp, a), t = sp(dSp, d), r = t / u;
      const P = Math.min(150, Math.floor(25 * t / u) + 1);
      const band = P >= 150 ? '5.96倍以上' : `${r2((P - 1) / 25)}倍以上${r2(P / 25)}倍未満`;
      return { power: P, note: `相手の素早さ ${t} ÷ 自分 ${u} = ${r2(r)}倍（${band}）→ 威力${P}（25×倍率+1、最大150）` };
    }
    return null;
  }

  // a/d = 画面の状態（側）, aSp/dSp = 図鑑, mv = 技データ, o = {name, power, hits, crit}, env = {weather, field}
  // 返り値: {hits: [[16乱数]...], eff, notes: [...], atk, def, power, type, cat}
  function calc(a, aSp, d, dSp, mv, o, env) {
    const notes = [];
    const aAb = a.ability || '';
    const mold = MOLD.has(aAb);
    const dAb = mold ? '' : (d.ability || '');
    const maxHp = stat(dSp, d, 'H');
    const zero = extra => ({ hits: [Array(16).fill(0)], eff: 0, notes: extra ? [extra] : ['効果なし'], power: 0, type: mv.type, cat: mv.cat });

    let type = mv.type;
    const cat = mv.cat; // 'P' | 'S'
    const phys = cat === 'P';
    const weather = env.weather;
    let power = o.power ?? mv.power;
    const bp = [], am = [], dm = [], fm = [];

    // タイプが変わる
    if (mv.sp === 'weatherball' && weather) {
      type = { sun: 'Fire', rain: 'Water', sand: 'Rock', snow: 'Ice' }[weather]; if (o.power == null) power = 100;
      notes.push('ウェザーボール ' + TYPE_JA[type]);
    }
    if (SKINS[aAb] && type === 'Normal') { type = SKINS[aAb]; bp.push(4915); notes.push(aAb + ' ×1.2'); }
    if (aAb === 'ノーマルスキン') { type = 'Normal'; bp.push(4915); notes.push('ノーマルスキン ×1.2'); }

    // 相性
    let eff = effectiveness(type, dSp.types);
    if (eff === 0 && aAb === 'きもったま' && (type === 'Normal' || type === 'Fighting')) eff = effectiveness(type, dSp.types.filter(t => t !== 'Ghost'));
    if (IMMUNE[dAb] === type) return zero(dAb + 'で無効');
    if (type === 'Ground' && d.item === 'ふうせん' && mv.name !== 'サウザンアロー') return zero('ふうせんで無効');
    if (eff === 0) return zero();

    // 固定ダメージ
    if (mv.fixed) {
      let v = mv.fixed === 'level' ? 50 : mv.fixed === 'half' ? Math.max(1, Math.floor(d.hpNow / 2)) : a.hpNow;
      if (mv.fixed === 'hp') notes.push('自分の残りHPぶん');
      return { hits: [Array(16).fill(v)], eff, notes, power: 0, type, cat, fixed: true };
    }

    // 威力
    if (o.power == null) {
      const ap = autoPower(mv, a, aSp, d, dSp);
      if (ap) { power = ap.power; notes.push(ap.note); }
    }
    if (mv.sp === 'storedpower' && o.power == null) {
      power = 20 + 20 * ['A', 'B', 'C', 'D', 'S'].reduce((s, k) => s + Math.max(0, a.rank[k] || 0), 0);
    }
    if (mv.sp === 'facade' && a.burn && o.power == null) { power = 140; notes.push('からげんき 威力140'); }
    if (mv.sp === 'risingvoltage' && env.field === 'electric' && d.grounded && o.power == null) power = 140;
    if (mv.sp === 'expandingforce' && env.field === 'psychic' && a.grounded && o.power == null) power = 120;
    if (!power) return { hits: [Array(16).fill(0)], eff, notes: ['威力を入れてください'], power: 0, type, cat, needPower: true };

    if (mv.sp === 'mistyexplosion' && env.field === 'misty' && a.grounded) bp.push(6144);
    // はたきおとす：相手が持ち物を持っていれば1.5倍。持ち物欄で選んでいればあり、「なし」のときは技の下のチェック（o.knockItem・既定あり）で決める
    if (mv.sp === 'knockoff' && ((d.item && d.item !== 'なし') || o.knockItem)) { bp.push(6144); notes.push('はたきおとす ×1.5'); }
    const flag = mv.flag || '';
    const tech = aAb === 'テクニシャン' && power <= 60;
    if (tech) { bp.push(6144); notes.push('テクニシャン ×1.5'); }
    if (aAb === 'てつのこぶし' && flag === 'パンチ') { bp.push(4915); notes.push('てつのこぶし ×1.2'); }
    if (aAb === 'がんじょうあご' && flag === 'あご') { bp.push(6144); notes.push('がんじょうあご ×1.5'); }
    if (aAb === 'メガランチャー' && flag === '波動') { bp.push(6144); notes.push('メガランチャー ×1.5'); }
    if (aAb === 'きれあじ' && flag === '切る') { bp.push(6144); notes.push('きれあじ ×1.5'); }
    if (aAb === 'パンクロック' && flag === '音') { bp.push(5325); notes.push('パンクロック ×1.3'); }
    if (aAb === 'すてみ' && mv.recoil) { bp.push(4915); notes.push('すてみ ×1.2'); }
    if (aAb === 'かたいツメ' && mv.contact) { bp.push(5325); notes.push('かたいツメ ×1.3'); }
    if (aAb === 'すなのちから' && weather === 'sand' && ['Rock', 'Ground', 'Steel'].includes(type)) { bp.push(5325); notes.push('すなのちから ×1.3'); }
    if (aAb === 'はがねのせいしん' && type === 'Steel') { bp.push(6144); notes.push('はがねのせいしん ×1.5'); }
    if ((aAb === 'フェアリーオーラ' && type === 'Fairy') || (aAb === 'ダークオーラ' && type === 'Dark')) { bp.push(5448); notes.push(aAb + ' ×1.33'); }
    if (a.charge && type === 'Electric') { bp.push(8192); notes.push('じゅうでん ×2'); }
    if (a.item === 'x12') { bp.push(4915); notes.push('持ち物 ×1.2'); }
    if (a.item === 'x11') { bp.push(4505); notes.push('持ち物 ×1.1'); }
    if (a.grounded && ((env.field === 'electric' && type === 'Electric') || (env.field === 'grassy' && type === 'Grass') || (env.field === 'psychic' && type === 'Psychic'))) { bp.push(5325); notes.push('フィールド ×1.3'); }
    if (env.field === 'misty' && type === 'Dragon' && d.grounded) { bp.push(2048); notes.push('ミストフィールド ×0.5'); }
    if (env.field === 'grassy' && ['じしん', 'じならし'].includes(mv.name) && d.grounded) { bp.push(2048); notes.push('グラスフィールド ×0.5'); }
    if (dAb === 'かんそうはだ' && type === 'Fire') { bp.push(5120); notes.push('かんそうはだ ×1.25'); }
    const power2 = Math.max(1, applyMod(power, chain(bp)));

    // 攻撃側の実数値
    let crit = !!(o.crit || mv.crit);
    if (crit && (dAb === 'シェルアーマー' || dAb === 'カブトアーマー')) { crit = false; notes.push(dAb + 'で急所なし'); }
    let atkSide = a, atkSp = aSp, atkKey = phys ? 'A' : 'C';
    if (mv.sp === 'bodypress') atkKey = 'B';
    if (mv.sp === 'foulplay') { atkSide = d; atkSp = dSp; atkKey = 'A'; }
    let raw = stat(atkSp, atkSide, atkKey);
    let ar = atkSide.rank[atkKey] || 0;
    if (dAb === 'てんねん') ar = 0;
    if (crit && ar < 0) ar = 0;
    let atkStat = rankStat(raw, ar);
    if (mv.sp !== 'foulplay') {
      if (a.item === 'choice') { am.push(6144); notes.push(phys ? 'ハチマキ ×1.5' : 'メガネ ×1.5'); }
      if (a.item === 'でんきだま' && aSp.base === 'ピカチュウ') { am.push(8192); notes.push('でんきだま ×2'); }
      if ((aAb === 'ちからもち' || aAb === 'ヨガパワー') && phys) { am.push(8192); notes.push(aAb + ' ×2'); }
      if ((aAb === 'はりきり' || aAb === 'ごりむちゅう') && phys) { am.push(6144); notes.push(aAb + ' ×1.5'); }
      if (aAb === 'こんじょう' && a.burn && phys) { am.push(6144); notes.push('こんじょう ×1.5'); }
      if (aAb === 'サンパワー' && weather === 'sun' && !phys) { am.push(6144); notes.push('サンパワー ×1.5'); }
      if (a.flashfire && type === 'Fire') { am.push(6144); notes.push('もらいび ×1.5'); }
      if (aAb === 'トランジスタ' && type === 'Electric') { am.push(5325); notes.push('トランジスタ ×1.3'); }
      if (aAb === 'りゅうのあぎと' && type === 'Dragon') { am.push(6144); notes.push('りゅうのあぎと ×1.5'); }
      if (aAb === 'すいほう' && type === 'Water') { am.push(8192); notes.push('すいほう ×2'); }
      if (aAb === 'はがねつかい' && type === 'Steel') { am.push(6144); notes.push('はがねつかい ×1.5'); }
      if (aAb === 'いわはこび' && type === 'Rock') { am.push(6144); notes.push('いわはこび ×1.5'); }
      if (PINCH[aAb] === type && a.hpPct <= 33) { am.push(6144); notes.push(aAb + ' ×1.5'); }
    }
    if (dAb === 'あついしぼう' && (type === 'Fire' || type === 'Ice')) { am.push(2048); notes.push('あついしぼう ×0.5'); }
    if ((dAb === 'たいねつ' || dAb === 'すいほう') && type === 'Fire') { am.push(2048); notes.push(dAb + ' ×0.5'); }
    atkStat = Math.max(1, applyMod(atkStat, chain(am)));

    // 防御側の実数値
    const defKey = (phys || mv.sp === 'psyshock') ? 'B' : 'D';
    let dr = d.rank[defKey] || 0;
    if (aAb === 'てんねん' || mv.sp === 'ignoredef') dr = 0;
    if (crit && dr > 0) dr = 0;
    let defStat = rankStat(stat(dSp, d, defKey), dr);
    if (weather === 'sand' && defKey === 'D' && dSp.types.includes('Rock')) { defStat = Math.floor(defStat * 1.5); notes.push('すなあらし 特防×1.5'); }
    if (weather === 'snow' && defKey === 'B' && dSp.types.includes('Ice')) { defStat = Math.floor(defStat * 1.5); notes.push('ゆき 防御×1.5'); }
    if (d.item === 'とつげきチョッキ' && defKey === 'D' && !phys) { dm.push(6144); notes.push('チョッキ ×1.5'); }
    if (dAb === 'ファーコート' && phys) { dm.push(8192); notes.push('ファーコート ×2'); }
    if (dAb === 'ふしぎなうろこ' && phys && d.status) { dm.push(6144); notes.push('ふしぎなうろこ ×1.5'); }
    defStat = Math.max(1, applyMod(defStat, chain(dm)));

    // 補正
    let wm = 4096;
    if (weather === 'sun') wm = type === 'Fire' ? 6144 : type === 'Water' ? 2048 : 4096;
    if (weather === 'rain') wm = type === 'Water' ? 6144 : type === 'Fire' ? 2048 : 4096;
    if (wm === 6144) notes.push('天候 ×1.5'); if (wm === 2048) notes.push('天候 ×0.5');
    let stab = 4096;
    // リベロ・へんげんじざいは画面のチェック（o.protean・既定は一致）で一致にするか選ぶ（本人の指示・2026-12-08）
    if (aSp.types.includes(type) || ((aAb === 'へんげんじざい' || aAb === 'リベロ') && o.protean !== false)) stab = aAb === 'てきおうりょく' ? 8192 : 6144;
    if (stab !== 4096) notes.push('タイプ一致 ×' + (stab / 4096));
    if (eff !== 1) notes.push('相性 ×' + eff);
    const burn = a.burn && phys && aAb !== 'こんじょう' && mv.sp !== 'facade';
    if (burn) notes.push('やけど ×0.5');
    if (crit) notes.push('急所 ×1.5');

    if (!crit && aAb !== 'すりぬけ') {
      if (d.reflect && phys) { fm.push(2048); notes.push('リフレクター ×0.5'); }
      if (d.lightscreen && !phys) { fm.push(2048); notes.push('ひかりのかべ ×0.5'); }
    }
    if (aAb === 'いろめがね' && eff < 1) { fm.push(8192); notes.push('いろめがね ×2'); }
    if (aAb === 'スナイパー' && crit) { fm.push(6144); notes.push('スナイパー ×1.5'); }
    if (a.item === 'x13') { fm.push(5324); notes.push('持ち物 ×1.3'); }
    let multi = false;
    if ((dAb === 'マルチスケイル' || dAb === 'ファントムガード') && d.hpNow >= maxHp) { fm.push(2048); notes.push(dAb + ' ×0.5'); multi = true; }
    if (['フィルター', 'ハードロック', 'プリズムアーマー'].includes(dAb) && eff > 1) { fm.push(3072); notes.push(dAb + ' ×0.75'); }
    if (dAb === 'こおりのりんぷん' && !phys) { fm.push(2048); notes.push('こおりのりんぷん ×0.5'); }
    if (dAb === 'もふもふ') { if (mv.contact) { fm.push(2048); notes.push('もふもふ ×0.5'); } if (type === 'Fire') { fm.push(8192); notes.push('もふもふ 炎×2'); } }
    if (dAb === 'パンクロック' && flag === '音') { fm.push(2048); notes.push('パンクロック ×0.5'); }
    if (dAb === 'きよめのしお' && type === 'Ghost') { fm.push(2048); notes.push('きよめのしお ×0.5'); }
    if (d.item === 'berry' && eff > 1) { fm.push(2048); notes.push('半減きのみ ×0.5'); }

    const roll = (pw, finals) => {
      let base = Math.floor(Math.floor(Math.floor(22 * pw * atkStat / defStat) / 50) + 2);
      if (wm !== 4096) base = pokeRound(base * wm / 4096);
      if (crit) base = pokeRound(base * 6144 / 4096);
      const f = chain(finals);
      const out = [];
      for (let i = 0; i < 16; i++) {
        let x = Math.floor(base * (85 + i) / 100);
        if (stab !== 4096) x = pokeRound(x * stab / 4096);
        x = Math.floor(x * eff);
        if (burn) x = pokeRound(x * 2048 / 4096);
        out.push(Math.max(1, applyMod(x, f)));
      }
      return out;
    };
    let powers;
    if (mv.powers) powers = mv.powers.map(p => Math.max(1, applyMod(p, chain(bp))));
    else {
      let n = o.hits || mv.hits || 1;
      if (aAb === 'スキルリンク' && mv.hitRange) n = mv.hitRange[1];
      powers = Array(n).fill(power2);
    }
    const noMulti = multi ? (() => { const f = fm.slice(); f.splice(f.indexOf(2048), 1); return f; })() : fm;
    const hits = powers.map((p, i) => roll(p, i === 0 ? fm : noMulti));
    if (aAb === 'おやこあい' && powers.length === 1) {
      hits.push(roll(Math.max(1, applyMod(power, chain(bp.concat([1024])))), noMulti)); notes.push('おやこあい 2発目×0.25');
    }
    if (powers.length > 1) notes.push(`${powers.length}回攻撃`);
    return { hits, eff, notes, atk: atkStat, def: defStat, power: power2, type, cat, crit };
  }

  // 1回使ったときの合計ダメージの分布（各発16通りの組み合わせ）。hp で頭打ち
  function dist(hits, cap) {
    let m = new Map([[0, 1]]);
    for (const rolls of hits) {
      const n = new Map();
      for (const [s, p] of m) for (const r of rolls) {
        const t = Math.min(s + r, cap);
        n.set(t, (n.get(t) || 0) + p / 16);
      }
      m = n;
    }
    return m;
  }
  function conv(a, b, cap) {
    const n = new Map();
    for (const [s, p] of a) for (const [t, q] of b) {
      const u = Math.min(s + t, cap);
      n.set(u, (n.get(u) || 0) + p * q);
    }
    return n;
  }
  // 何発で落ちるか。{n, p}（p=そのn発で落ちる確率。1なら確定）
  function nko(one, hp, maxN = 10) {
    let cur = one;
    for (let n = 1; n <= maxN; n++) {
      const p = cur.get(hp) || 0;
      if (p > 0) return { n, p };
      cur = conv(cur, one, hp);
    }
    return { n: null, p: 0 };
  }

  return { TYPES, TYPE_JA, TYPE_COLOR, NATURES, TYPE_ITEMS, BERRIES, ATK_ITEMS, DEF_ITEMS, IDX,
    stat, hpStat, otherStat, effectiveness, calc, dist, conv, nko, autoPower };
})();
window.C = C;
