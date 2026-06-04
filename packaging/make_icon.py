"""Generate packaging/AppIcon.icns from scratch (no external asset).

Sonar Dark brand: deep void background, concentric sonar rings shading violet -> cyan, on a rounded
squircle. Rendered at 1024 then downscaled into the .iconset macOS expects, assembled with iconutil.
"""

from __future__ import annotations

import math
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
VOID = (5, 5, 16, 255)
VIOLET = (139, 92, 246)
CYAN = (6, 182, 212)


def _lerp(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))  # type: ignore[return-value]


def render(size: int = 1024) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded squircle filling the canvas with a small margin (macOS adds no rounding itself here).
    margin = int(size * 0.08)
    radius = int(size * 0.225)
    draw.rounded_rectangle([margin, margin, size - margin, size - margin], radius=radius, fill=VOID)

    cx = cy = size / 2
    rings = 5
    max_r = size * 0.30
    for i in range(rings, 0, -1):
        t = (i - 1) / (rings - 1)
        color = _lerp(VIOLET, CYAN, t)
        r = max_r * i / rings
        width = max(2, int(size * 0.012))
        alpha = int(70 + 185 * t)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(*color, alpha), width=width)

    # Bright core dot.
    core = size * 0.045
    draw.ellipse([cx - core, cy - core, cx + core, cy + core], fill=(*CYAN, 255))

    # A subtle sweep line (sonar arm).
    angle = math.radians(-45)
    ex = cx + max_r * math.cos(angle)
    ey = cy + max_r * math.sin(angle)
    draw.line([cx, cy, ex, ey], fill=(*VIOLET, 220), width=max(2, int(size * 0.012)))
    return img


def main() -> None:
    base = render(1024)
    iconset = HERE / "AppIcon.iconset"
    iconset.mkdir(exist_ok=True)
    specs = [
        (16, "16x16"), (32, "16x16@2x"), (32, "32x32"), (64, "32x32@2x"),
        (128, "128x128"), (256, "128x128@2x"), (256, "256x256"), (512, "256x256@2x"),
        (512, "512x512"), (1024, "512x512@2x"),
    ]
    for px, name in specs:
        base.resize((px, px), Image.LANCZOS).save(iconset / f"icon_{name}.png")
    subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(HERE / "AppIcon.icns")], check=True)
    print("Wrote", HERE / "AppIcon.icns")


if __name__ == "__main__":
    main()
