#!/usr/bin/env python3
"""Apply a reproducible wider, cinematic treatment to the card portraits."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter, ImageOps, ImageDraw


ROOT = Path(__file__).resolve().parent
PHOTO_DIR = ROOT / "source" / "player-photos"
BACKUP_DIR = PHOTO_DIR / "source-crops"
MANIFEST = PHOTO_DIR / "manifest.json"
SIZE = (600, 420)


def grade(image: Image.Image) -> Image.Image:
    image = ImageOps.fit(image.convert("RGB"), SIZE, method=Image.Resampling.LANCZOS)
    image = ImageEnhance.Contrast(image).enhance(1.13)
    image = ImageEnhance.Color(image).enhance(0.88)
    # Cool shadows with a restrained warm lift in the highlights.
    red, green, blue = image.split()
    red_lut = [min(255, round(v * 1.00)) for v in range(256)]
    green_lut = [min(255, round(v * 1.01)) for v in range(256)]
    blue_lut = [min(255, round(v * 1.04 + 1)) for v in range(256)]
    return Image.merge("RGB", (red.point(red_lut), green.point(green_lut), blue.point(blue_lut)))


def cinematic(source: Path, output: Path) -> None:
    with Image.open(source) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
    image = ImageOps.fit(image, SIZE, method=Image.Resampling.LANCZOS)

    # A softened, darker echo fills the frame; the sharp inset makes the subject
    # read smaller without stretching or inventing body detail outside the source.
    backdrop = image.resize((630, 450), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(24))
    backdrop = ImageOps.fit(backdrop, SIZE, method=Image.Resampling.LANCZOS)
    backdrop = ImageEnhance.Brightness(backdrop).enhance(0.42)
    backdrop = ImageEnhance.Color(backdrop).enhance(0.72)
    canvas = backdrop.convert("RGBA")

    inset = grade(image)
    iw, ih = round(SIZE[0] * 0.78), round(SIZE[1] * 0.78)
    inset = ImageOps.fit(inset, (iw, ih), method=Image.Resampling.LANCZOS)
    inset = inset.convert("RGBA")
    mask = Image.new("L", (iw, ih), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, iw - 1, ih - 1), radius=12, fill=255)
    inset.putalpha(mask)
    x, y = (SIZE[0] - iw) // 2, (SIZE[1] - ih) // 2

    # Soft vignette on the blurred field keeps attention on the player.
    vignette = Image.new("L", SIZE, 30)
    draw = ImageDraw.Draw(vignette)
    draw.ellipse((-80, -80, SIZE[0] + 80, SIZE[1] + 80), fill=0)
    vignette = vignette.filter(ImageFilter.GaussianBlur(38))
    dark = Image.new("RGBA", SIZE, (3, 9, 17, 0))
    dark.putalpha(vignette)
    canvas = Image.alpha_composite(canvas, dark)
    canvas.alpha_composite(inset, (x, y))

    # Fine film-frame marks: restrained warm edge, tiny corner ticks, and bars.
    overlay = Image.new("RGBA", SIZE, (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.rounded_rectangle((x, y, x + iw - 1, y + ih - 1), radius=12, outline=(220, 190, 130, 105), width=2)
    for px, py, dx, dy in ((x + 8, y + 8, 1, 1), (x + iw - 9, y + 8, -1, 1),
                            (x + 8, y + ih - 9, 1, -1), (x + iw - 9, y + ih - 9, -1, -1)):
        od.line((px, py, px + dx * 12, py), fill=(235, 210, 160, 125), width=2)
        od.line((px, py, px, py + dy * 12), fill=(235, 210, 160, 125), width=2)
    od.rectangle((0, 0, SIZE[0], 7), fill=(3, 8, 15, 178))
    od.rectangle((0, SIZE[1] - 8, SIZE[0], SIZE[1]), fill=(3, 8, 15, 190))
    canvas = Image.alpha_composite(canvas, overlay).convert("RGB")
    canvas.save(output, "JPEG", quality=88, optimize=True, progressive=True)


def main() -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    count = 0
    for player_id, row in manifest.items():
        relative = row.get("photo")
        if not relative:
            continue
        output = ROOT / relative
        source = BACKUP_DIR / f"{player_id}.jpg"
        if not source.exists():
            with Image.open(output) as image:
                image.convert("RGB").save(source, "JPEG", quality=92, optimize=True)
        cinematic(source, output)
        row["style"] = "cinematic-wide-inset-v1"
        count += 1
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"cinematic portraits styled: {count}")


if __name__ == "__main__":
    main()
