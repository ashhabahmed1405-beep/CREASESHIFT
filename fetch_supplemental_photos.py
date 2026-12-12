#!/usr/bin/env python3
"""Fetch verified supplemental IPL player portraits listed in source/player-photos."""

from __future__ import annotations

import concurrent.futures
import json
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent
PHOTO_ROOT = ROOT / "source" / "player-photos"
SOURCE_INDEX = PHOTO_ROOT / "supplemental-sources.json"
OUTPUT = PHOTO_ROOT / "supplemental"
OUTPUT.mkdir(parents=True, exist_ok=True)


def fetch(item: tuple[str, dict]) -> tuple[str, str]:
    card_id, entry = item
    target = OUTPUT / f"{card_id}.jpg"
    if target.exists() and target.stat().st_size > 2_000:
        return card_id, "already downloaded"
    with tempfile.NamedTemporaryFile(suffix=".image") as raw:
        result = subprocess.run(
            ["curl", "-fLsS", "--max-time", "30", "-A", "Mozilla/5.0 (compatible; BoundaryClub/1.0)", "-o", raw.name, entry["image_url"]],
            check=False, capture_output=True, text=True,
        )
        if result.returncode:
            return card_id, f"download failed: {result.stderr.strip()[:180]}"
        try:
            with Image.open(raw.name) as image:
                image = ImageOps.exif_transpose(image).convert("RGB")
                image = ImageOps.fit(image, (960, 672), method=Image.Resampling.LANCZOS, centering=(0.5, 0.34))
                image.save(target, "JPEG", quality=88, optimize=True, progressive=True)
        except Exception as error:
            return card_id, f"not a usable image: {error}"
    return card_id, "downloaded"


def main() -> None:
    sources = json.loads(SOURCE_INDEX.read_text(encoding="utf-8"))
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(fetch, sources.items()))
    for card_id, status in results:
        print(f"{card_id}: {status}")
    print(f"\nDownloaded {sum(status in {'downloaded', 'already downloaded'} for _, status in results)} of {len(results)} supplemental portraits.")


if __name__ == "__main__":
    main()
