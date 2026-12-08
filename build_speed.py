"""バトルデータベースの「すばやさライン早見表」（https://champs.pokedb.tokyo/speed）を取り込んで docs/speed.js に置く。

ダメ計の配分パネルの「仮想敵S」ボタンから開く docs/speed.html がこれを読み、今のSの位置に赤線を引く
（本人の指示・2026-12-08。元のページには線を引けないので、同じ表を手元に作る）。
取得は usage-fetch の _get（UA と間隔の決まりを守る）を使う。build_data.py の最後からも呼ぶ。
"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "usage-fetch"))
URL = "https://champs.pokedb.tokyo/speed"


def parse(h: str) -> dict:
    rows = []
    for block in re.split(r'<div class="speed-table__row" role="row">', h)[1:]:
        m = re.search(r'speed-table__speed ([^"]*)".*?<span class="is-family-monospace">\s*(\d+)', block, re.S)
        if not m:
            continue
        groups = []
        for g in re.split(r'<div class="speed-chips-group">', block)[1:]:
            lm = re.search(r'<span class="tag [^"]*">([^<]*)</span>([^<]*)</div>', g)
            mons = []
            for c in re.finditer(r'href="/pokemon/show/([0-9]{4}-[0-9]{2})[^"]*".*?speed-chip__name">([^<]*)</div>(.*?)</a>', g, re.S):
                note = re.search(r'speed-chip__note[^"]*">([^<]*)<', c.group(3))
                mons.append({"key": c.group(1), "name": html.unescape(c.group(2).strip()),
                             "note": html.unescape(note.group(1).strip()) if note else ""})
            if lm and mons:
                groups.append({"kind": lm.group(1).strip(), "label": html.unescape(lm.group(2).strip()), "mons": mons})
        rows.append({"s": int(m.group(2)), "top": "is-highlight" in m.group(1), "groups": groups})
    title = re.search(r"<title>([^<]*)</title>", h)
    return {"title": html.unescape(title.group(1)) if title else "", "rows": rows}


def main() -> int:
    import datetime
    import usage  # usage-fetch
    data = parse(usage._get(URL))
    if len(data["rows"]) < 50:
        print(f"行が少なすぎる（{len(data['rows'])}行）。ページの形が変わったかもしれないので書き換えない")
        return 1
    data["fetched"] = datetime.date.today().isoformat()
    data["url"] = URL
    (ROOT / "docs" / "speed.js").write_text(
        "// build_speed.py が作る。バトルデータベースのすばやさライン早見表\nwindow.SPEED = "
        + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    print(f"speed.js: {len(data['rows'])}行 {data['title']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
