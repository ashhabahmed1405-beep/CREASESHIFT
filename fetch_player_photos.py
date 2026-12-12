#!/usr/bin/env python3
"""Fetch and prepare ESPNcricinfo portraits for the IPL card deck."""

from __future__ import annotations

import concurrent.futures
import json
import subprocess
import tempfile
from pathlib import Path

import duckdb
from PIL import Image, ImageEnhance, ImageOps, ImageDraw

import build_cards


ROOT = Path(__file__).resolve().parent
DATA = ROOT / "source" / "ipl-analytics-data"
PHOTO_DIR = ROOT / "source" / "player-photos"
PHOTO_DIR.mkdir(parents=True, exist_ok=True)


def int_id(value) -> str | None:
    if value is None:
        return None
    try:
        number = int(float(value))
        return str(number) if number > 0 else None
    except (TypeError, ValueError):
        return None


def get_photo_candidates() -> dict[str, list[tuple[str, str]]]:
    conn = duckdb.connect()
    rows = conn.execute(
        f"""
        SELECT p.player_id, p.key_cricinfo,
               b.key_cricinfo_2, b.key_cricinfo_3,
               s.picture_url
        FROM read_parquet('{DATA / 'dim_players.parquet'}') p
        LEFT JOIN read_parquet('{DATA / 'people.parquet'}') b ON b.identifier = p.player_id
        LEFT JOIN (
            SELECT cricsheet_player_id,
                   first(picture_url ORDER BY CASE WHEN picture_url IS NULL OR picture_url = '' THEN 1 ELSE 0 END) AS picture_url
            FROM read_parquet('{DATA / 'dim_squads.parquet'}')
            WHERE cricsheet_player_id IS NOT NULL
            GROUP BY cricsheet_player_id
        ) s ON s.cricsheet_player_id = p.player_id
        """
    ).fetchall()
    active = {p["player_id"] for p in build_cards.collect_players()}
    result = {}
    for pid, primary, alt2, alt3, picture in rows:
        if pid not in active:
            continue
        candidates: list[tuple[str, str]] = []
        seen = set()
        for value in (primary, alt2, alt3):
            code = int_id(value)
            if code and code not in seen:
                seen.add(code)
                candidates.append((f"https://a.espncdn.com/i/headshots/cricket/players/full/{code}.png", "ESPN headshot CDN"))
        if picture:
            high = picture.replace("t_h_100", "t_h_500")
            for url in (high, picture):
                if url not in {u for u, _ in candidates}:
                    candidates.append((url, "ESPNcricinfo profile photo"))
        result[pid] = candidates
    return result


def valid_image(path: Path) -> bool:
    try:
        with Image.open(path) as im:
            im.verify()
        with Image.open(path) as im:
            return im.width >= 80 and im.height >= 60
    except Exception:
        return False


def fetch_and_process(item: tuple[str, list[tuple[str, str]]]) -> tuple[str, dict]:
    pid, candidates = item
    raw = PHOTO_DIR / f"{pid}.download"
    output = PHOTO_DIR / f"{pid}.jpg"
    source_url = ""
    source_name = ""
    for url, source in candidates:
        raw.unlink(missing_ok=True)
        result = subprocess.run(
            ["curl", "-L", "--fail", "--silent", "--show-error", "--max-time", "18", "--retry", "1", "-A", "Mozilla/5.0", "-o", str(raw), "-w", "%{http_code}", url],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        if result.returncode == 0 and valid_image(raw):
            source_url, source_name = url, source
            break
    if not source_url:
        raw.unlink(missing_ok=True)
        return pid, {"photo": "", "source_url": "", "source": "missing"}

    try:
        with Image.open(raw) as original:
            source = ImageOps.exif_transpose(original).convert("RGBA")
            matte = Image.new("RGBA", source.size, (8, 18, 31, 255))
            matte.alpha_composite(source)
            im = matte.convert("RGB")
        # Landscape headshots fit the portrait window cleanly; keep face near the upper third.
        im = ImageOps.fit(im, (600, 420), method=Image.Resampling.LANCZOS, centering=(0.5, 0.25))
        im = ImageEnhance.Contrast(im).enhance(1.03)
        im = ImageEnhance.Color(im).enhance(0.95)
        rgba = im.convert("RGBA")
        mask = Image.new("L", rgba.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, rgba.width - 1, rgba.height - 1), radius=28, fill=255)
        matte = Image.new("RGB", rgba.size, (8, 18, 31))
        matte.paste(im, mask=mask)
        matte.save(output, format="JPEG", quality=85, optimize=True, progressive=True)
    except Exception as exc:
        raw.unlink(missing_ok=True)
        return pid, {"photo": "", "source_url": source_url, "source": f"processing error: {exc}"}
    raw.unlink(missing_ok=True)
    return pid, {"photo": str(output.relative_to(ROOT)), "source_url": source_url, "source": source_name}


def main() -> None:
    candidates = get_photo_candidates()
    manifest = {}
    completed = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        futures = [pool.submit(fetch_and_process, item) for item in candidates.items()]
        for future in concurrent.futures.as_completed(futures):
            pid, row = future.result()
            manifest[pid] = row
            completed += 1
            if completed % 50 == 0 or completed == len(futures):
                print(f"checked {completed}/{len(futures)}")
    (PHOTO_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    have = sum(bool(row["photo"]) for row in manifest.values())
    missing = [pid for pid, row in manifest.items() if not row["photo"]]
    print(f"photo coverage {have}/{len(manifest)}")
    if missing:
        print("missing IDs:", ", ".join(missing))
    print(f"manifest: {PHOTO_DIR / 'manifest.json'}")


if __name__ == "__main__":
    main()
