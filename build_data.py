"""ダメージ計算ツールのデータを作る → docs/data.js（window.DATA）と docs/icons/。

材料:
  図鑑・技・覚える技 … C:/Users/yt/pokechan-calc/data
  使用率（環境上位の並び・型の初期値） … C:/Users/yt/usage-fetch/data/usage の最新シーズン・シングル
  画像 … pokechan-calc の icons（新メガのタマゴ画像はポケ戦リンクの画像に差し替え。poke-builder の core を流用）

data.js にしているのは、index.html をダブルクリック（file://）でも開けるようにするため。

使い方:  python build_data.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"
CALC = Path("C:/Users/yt/pokechan-calc/data")
USAGE = Path("C:/Users/yt/usage-fetch/data/usage")
sys.path.insert(0, str(ROOT.parent / "poke-builder"))
import core as builder  # noqa: E402  画像の差し替え判定を流用

ICON_PX = 96

TYPE_JA = {
    "ノーマル": "Normal", "かくとう": "Fighting", "ひこう": "Flying", "どく": "Poison",
    "じめん": "Ground", "いわ": "Rock", "むし": "Bug", "ゴースト": "Ghost", "はがね": "Steel",
    "ほのお": "Fire", "みず": "Water", "くさ": "Grass", "でんき": "Electric",
    "エスパー": "Psychic", "こおり": "Ice", "ドラゴン": "Dragon", "あく": "Dark",
    "フェアリー": "Fairy",
}

# 連続技（1発の威力, 既定の回数, 回数の幅）
MULTI_HIT = {
    "みずしゅりけん": (15, 3, [2, 5]), "スケイルショット": (25, 3, [2, 5]),
    "つららばり": (25, 3, [2, 5]), "ロックブラスト": (25, 3, [2, 5]),
    "タネマシンガン": (25, 3, [2, 5]), "ミサイルばり": (25, 3, [2, 5]),
    "スイープビンタ": (25, 3, [2, 5]), "ダブルウイング": (40, 2, [2, 2]),
    "ドラゴンアロー": (50, 2, [2, 2]), "ダブルアタック": (35, 2, [2, 2]),
    "ダブルパンツァー": (60, 2, [2, 2]), "ギアソーサー": (50, 2, [2, 2]),
    "すいりゅうれんだ": (25, 3, [3, 3]), "トリプルダイブ": (30, 3, [3, 3]),
    "にどげり": (30, 2, [2, 2]), "タキオンカッター": (50, 2, [2, 2]),
    "ツインビーム": (40, 2, [2, 2]), "ネズミざん": (20, 10, [1, 10]),
}
POWERS = {"トリプルアクセル": [20, 40, 60]}
WEIGHT_MOVES = {"くさむすび": "target", "けたぐり": "target",
                "ヘビーボンバー": "ratio", "ヒートスタンプ": "ratio"}
# 計算のしかたが特殊な技
SPECIAL = {
    "ボディプレス": "bodypress",        # 自分の防御で計算
    "イカサマ": "foulplay",             # 相手の攻撃で計算
    "サイコショック": "psyshock", "サイコブレイク": "psyshock",  # 特殊だが相手の防御
    "はたきおとす": "knockoff",
    "ウェザーボール": "weatherball",
    "アシストパワー": "storedpower",
    "からげんき": "facade",
    "たたりめ": "hex",
    "ライジングボルト": "risingvoltage",
    "ワイドフォース": "expandingforce",
    "ミストバースト": "mistyexplosion",
    "テラバースト": "terablast",
    "せいなるつるぎ": "ignoredef",  "DDラリアット": "ignoredef", "なしくずし": "ignoredef",
}
FIXED = {"ちきゅうなげ": "level", "ナイトヘッド": "level", "いかりのまえば": "half",
         "カタストロフィ": "half", "いのちがけ": "hp"}
RECOIL = {"すてみタックル", "フレアドライブ", "ブレイブバード", "ウッドハンマー", "ワイルドボルト",
          "もろはのずつき", "ウェーブタックル", "とびひざげり", "とびげり", "アフロブレイク",
          "ボルテッカー"}
# 急所に必ず当たる技
ALWAYS_CRIT = {"あんこくきょうだ", "すいりゅうれんだ", "こおりのいぶき", "やまあらし", "トリックフラワー", "あんこくきょうだ"}


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def main() -> int:
    species = load(CALC / "species.json")
    rom = load(CALC / "moves_rom.json")
    learn = load(CALC / "learnsets_rom.json")
    season = int(load(USAGE / "_season.json")["season"])
    ranking = load(USAGE / f"_ranking_s{season}_r0.json")["rank"]

    # 技（ダメージ技のみ）
    moves = {}
    for m in rom.values():
        if m["category"] == "Status" or not m.get("available"):
            continue
        name = m["name_ja"]
        power = m.get("power") or 0
        mv = {"type": m["type"], "cat": m["category"][0], "power": power,
              "contact": 1 if m.get("contact") else 0, "flag": m.get("flag", ""), "pri": m.get("priority", 0)}
        if name in MULTI_HIT:
            p, n, rng = MULTI_HIT[name]
            mv.update(power=p, hits=n, hitRange=rng)
        if name in POWERS:
            mv.update(power=POWERS[name][0], powers=POWERS[name])
        if name in WEIGHT_MOVES:
            mv["weight"] = WEIGHT_MOVES[name]
        if name in SPECIAL:
            mv["sp"] = SPECIAL[name]
        if name in FIXED:
            mv["fixed"] = FIXED[name]
        if name in RECOIL:
            mv["recoil"] = 1
        if name in ALWAYS_CRIT:
            mv["crit"] = 1
        if mv["power"] <= 1 or "weight" in mv or "fixed" in mv:
            mv["power"] = 0 if mv["power"] <= 1 else mv["power"]
            mv["var"] = 1  # 威力が状況で決まる技（けたぐり・ジャイロボール等）。一覧の上に置き、画面で威力を入れる
        moves[name] = mv
    id2name = {str(m["id"]): m["name_ja"] for m in rom.values()}

    # 使用率
    usage = {}
    all_items = {}  # 持ち物は全部（メガストーンの判定用。usage 側は上位8つだけ）
    data_date = None
    for key, rank in ranking.items():
        f = USAGE / f"{key}_s{season}_r0.json"
        if not f.exists():
            continue
        u = load(f)
        all_items[key] = [(i["name"], i["rate"]) for i in u.get("items", [])]
        usage[key] = {
            "rank": rank,
            "moves": [[m["name"], m["rate"]] for m in u.get("moves", [])][:12],
            "items": [[i["name"], i["rate"]] for i in u.get("items", [])][:8],
            "abilities": [[a["name"], a["rate"]] for a in u.get("abilities", [])][:3],
            "natures": [[n["name"], n["rate"]] for n in u.get("natures", [])][:4],
            "spreads": [[s["label"], s["rate"], {c["stat"]: c["value"] for c in s["chips"]}] for s in u.get("spreads", [])][:4],
        }
        data_date = data_date or u.get("data_date")

    out_species = []
    for sp in species:
        key = sp["key"]
        base_key = f"{sp['dex']:04d}-00"
        ls = learn.get(key) or learn.get(base_key) or []
        mv_names = [id2name[str(i)] for i in ls if str(i) in id2name and id2name[str(i)] in moves]
        url, _sub = builder.icon_url(sp)
        icon_name = f"{key}.png"
        dst = DOCS / "icons" / icon_name
        src = (builder.ICONS / Path(url).name) if url.startswith("/icons/") else (builder.PL_ICONS / Path(url).name)
        if src.exists() and not dst.exists():
            im = Image.open(src).convert("RGBA")
            im.thumbnail((ICON_PX, ICON_PX))
            im.save(dst, optimize=True)
        u = usage.get(key)
        # メガは使用率が元の姿に付くので、並びは元の姿の順位を借りる
        rank = (u or {}).get("rank")
        if sp["is_mega"] and not rank:
            # メガは、元の姿の持ち物にそのメガストーンが入っているときだけ元の姿の順位を借りる。
            # 使われていないメガ（例: ガブリアスナイトＺだけ使われる時のメガガブリアス）は圏外扱い（本人の指示・2026-12-08）
            bu = usage.get(base_key) or {}
            suf = sp["name_ja"][-1] if sp["name_ja"][-1] in "ＸＹＺ" else ""
            stones = [n for n, r in all_items.get(base_key, []) if "ナイト" in n and r > 0]
            if any((n[-1] == suf) if suf else (n[-1] not in "ＸＹＺ") for n in stones):
                rank = bu.get("rank")
        out_species.append({
            "key": key, "name": sp["name_ja"], "base": sp["base_ja"], "mega": sp["is_mega"],
            "types": sp["types"], "stats": sp["stats"], "abilities": sp["abilities_ja"],
            "kg": sp.get("weight_kg") or 50, "moves": sorted(set(mv_names)),
            "rank": rank, "icon": icon_name if dst.exists() else None,
        })

    data = {"season": season, "dataDate": data_date, "species": out_species, "moves": moves, "usage": usage}
    js = "window.DATA=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (DOCS / "data.js").write_text(js, encoding="utf-8")
    print(f"species {len(out_species)} moves {len(moves)} usage {len(usage)} season {season} ({data_date})  {len(js)//1024}KB")
    try:  # すばやさライン早見表（仮想敵S）も取り直す。取れなくても前の speed.js のまま
        import build_speed
        build_speed.main()
    except Exception as e:  # noqa: BLE001
        print(f"speed.js は取り直せなかった: {e}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
