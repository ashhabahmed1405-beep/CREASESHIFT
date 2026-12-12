#!/usr/bin/env python3
"""Build the static IPL card-game catalogue from the printable-deck index."""

from __future__ import annotations

import csv
import json
import math
from pathlib import Path

from career_index import build
from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "game"
INDEX = ROOT / "output" / "IPL_Player_Card_Index_2015-2026.csv"
DATA = GAME / "data"
PORTRAITS = GAME / "assets" / "players"
PHOTO_ROOT = ROOT / "source" / "player-photos"
SUPPLEMENTAL_ROOT = PHOTO_ROOT / "supplemental"
SUPPLEMENTAL_INDEX = PHOTO_ROOT / "supplemental-sources.json"
PHOTO_MANIFEST = PHOTO_ROOT / "manifest.json"
DATA.mkdir(parents=True, exist_ok=True)
PORTRAITS.mkdir(parents=True, exist_ok=True)


def cap_at(values: list[float], quantile: float) -> float:
    clean = sorted(v for v in values if v > 0)
    if not clean:
        return 1.0
    return clean[min(len(clean) - 1, round((len(clean) - 1) * quantile))]


def clamp(value: float, low: float = 0, high: float = 100) -> float:
    return max(low, min(high, value))


def log_score(value: float, cap: float) -> float:
    return clamp(100 * math.log1p(max(0, value)) / math.log1p(max(1, cap)))


def main() -> None:
    with build().open(newline="", encoding="utf-8-sig") as source:
        rows = list(csv.DictReader(source))
    supplemental = json.loads(SUPPLEMENTAL_INDEX.read_text(encoding="utf-8")) if SUPPLEMENTAL_INDEX.exists() else {}
    photo_manifest = json.loads(PHOTO_MANIFEST.read_text(encoding="utf-8")) if PHOTO_MANIFEST.exists() else {}
    manifest_by_file = {
        Path(item.get("photo", "")).name: item
        for item in photo_manifest.values()
        if item.get("photo")
    }

    run_cap = cap_at([float(r["runs"] or 0) for r in rows], 0.95)
    six_cap = cap_at([float(r["sixes"] or 0) for r in rows], 0.95)
    wicket_cap = cap_at([float(r["wickets"] or 0) for r in rows], 0.95)
    high_score_cap = cap_at([float(r["high_score"] or 0) for r in rows], 0.95)
    sr_cap = cap_at([float(r["strike_rate"] or 0) for r in rows], 0.95)
    econ_cap = cap_at([float(r["economy"] or 0) for r in rows], 0.95)

    cards: list[dict] = []
    credits: list[dict] = []
    for row in rows:
        runs = int(row["runs"] or 0)
        sixes = int(row["sixes"] or 0)
        wickets = int(row["wickets"] or 0)
        matches = int(row["matches"] or 0)
        high_score = int(row["high_score"] or 0)
        sr = float(row["strike_rate"]) if row["strike_rate"] else None
        economy = float(row["economy"]) if row["economy"] else None
        figures = row["best_bowling"].strip()
        best_wickets, best_runs = (0, 0)
        if "/" in figures:
            try:
                best_wickets, best_runs = (int(v) for v in figures.split("/", 1))
            except ValueError:
                best_wickets, best_runs = (0, 0)

        batting = (
            0.35 * log_score(runs, run_cap)
            + 0.27 * clamp(((sr or 80) - 80) * 100 / max(1, sr_cap - 80))
            + 0.20 * log_score(sixes, six_cap)
            + 0.18 * clamp(high_score * 100 / max(1, high_score_cap))
        )
        economy_skill = clamp((econ_cap - economy) * 100 / max(1, econ_cap - 6.0)) if economy else 0
        bowling = (
            0.57 * log_score(wickets, wicket_cap)
            + 0.25 * economy_skill
            + 0.18 * clamp((best_wickets * 17 + max(0, 35 - best_runs) * 0.85))
        )
        role = (row["2026_roster_role"] or "").lower()
        has_batting = runs >= 100 or sixes >= 8 or high_score >= 35
        has_bowling = wickets >= 5 or best_wickets >= 2
        if not has_batting and has_bowling:
            skill = bowling
        elif has_batting and not has_bowling:
            skill = batting
        elif "bowl" in role:
            skill = batting * 0.32 + bowling * 0.68
        elif "allround" in role:
            skill = batting * 0.51 + bowling * 0.49
        elif "keeper" in role or "batter" in role:
            skill = batting * 0.74 + bowling * 0.26
        else:
            batting_weight = clamp(50 + (batting - bowling) * 0.35, 35, 70) / 100
            skill = batting * batting_weight + bowling * (1 - batting_weight)
        experience = log_score(matches, max(12, cap_at([float(r["matches"] or 0) for r in rows], 0.95)))
        overall = round(clamp(skill * 0.84 + experience * 0.16, 43, 99))

        if overall >= 90:
            rarity = "ICON"
            rarity_multiplier = 2.2
        elif overall >= 82:
            rarity = "LEGEND"
            rarity_multiplier = 1.75
        elif overall >= 73:
            rarity = "EPIC"
            rarity_multiplier = 1.4
        elif overall >= 62:
            rarity = "RARE"
            rarity_multiplier = 1.16
        elif overall >= 54:
            rarity = "MID-RARE"
            rarity_multiplier = 1.06
        else:
            rarity = "COMMON"
            rarity_multiplier = 1.0
        value = round((260 + overall * 27 + matches * 2.3 + runs / 45 + wickets * 7) * rarity_multiplier / 10) * 10

        photo_name = Path(row["portrait_file"]).name if row["portrait_file"] else ""
        photo_url = ""
        photo_source_page = row["portrait_source_page"] or ""
        if photo_name and not photo_source_page:
            manifest_entry = manifest_by_file.get(photo_name, {})
            photo_source_page = manifest_entry.get("source_page") or manifest_entry.get("source_url", "")
        source_photo = PHOTO_ROOT / photo_name if photo_name else None
        if not source_photo or not source_photo.exists():
            supplemental_photo = SUPPLEMENTAL_ROOT / f"{row['card_no']}.jpg"
            supplemental_entry = supplemental.get(row["card_no"], {})
            if supplemental_photo.exists():
                source_photo = supplemental_photo
                photo_source_page = supplemental_entry.get("source_page", "")
        cutout = GAME / "assets" / "cutouts" / f"{row['card_no']}.webp"
        if cutout.is_file():
            photo_url = cutout.relative_to(GAME).as_posix()
        elif source_photo and source_photo.exists():
            target = PORTRAITS / f"{row['card_no']}.jpg"
            if not target.exists() or target.stat().st_mtime < source_photo.stat().st_mtime:
                with Image.open(source_photo) as im:
                    im = ImageOps.fit(im.convert("RGB"), (480, 336), method=Image.Resampling.LANCZOS, centering=(0.5, 0.34))
                    im.save(target, "JPEG", quality=84, optimize=True, progressive=True)
            photo_url = f"assets/players/{row['card_no']}.jpg"

        card = {
            "id": row["card_no"], "number": int(row["card_no"]), "name": row["player"],
            "team": row["primary_franchise"], "teams": [t.strip() for t in row["franchise_history"].split(",") if t.strip()],
            "firstSeason": int(row["first_season"]), "lastSeason": int(row["last_season"]),
            "seasons": int(row["seasons"]), "matches": matches, "runs": runs,
            "strikeRate": round(sr, 1) if sr is not None else None, "sixes": sixes,
            "wickets": wickets, "economy": round(economy, 2) if economy is not None else None,
            "highScore": high_score if row["high_score"] else None,
            "bestWickets": best_wickets if figures else None, "bestRuns": best_runs if figures else None,
            "role": row["2026_roster_role"] or "IPL player", "overall": overall,
            "rarity": rarity, "value": value, "portrait": photo_url,
            "photoSource": photo_source_page,
        }
        cards.append(card)
        if card["portrait"]:
            credits.append({"id": card["id"], "name": card["name"], "source": card["photoSource"]})

    catalogue = json.dumps(cards, ensure_ascii=True, separators=(",", ":"))
    (DATA / "catalogue.js").write_text("window.boundaryCards = " + catalogue + ";\n", encoding="utf-8")
    (DATA / "cards.json").write_text(json.dumps(cards, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA / "photo-credits.json").write_text(json.dumps(credits, ensure_ascii=False, indent=2), encoding="utf-8")
    counts = {rarity: sum(card["rarity"] == rarity for card in cards) for rarity in ("COMMON", "MID-RARE", "RARE", "EPIC", "LEGEND", "ICON")}
    print(json.dumps({"cards": len(cards), "portraits": sum(bool(c["portrait"]) for c in cards), "rarity": counts,
                      "ratingRange": [min(c["overall"] for c in cards), max(c["overall"] for c in cards)],
                      "starters": [c["name"] for c in cards[:8]]}))


if __name__ == "__main__":
    main()
