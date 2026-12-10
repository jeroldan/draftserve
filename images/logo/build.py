#!/usr/bin/env python3
"""
build.py - Generate the final DraftServe icon set (section-sign design).

Final layout (128x128 canvas):
  - Forged section-sign S, 100 units tall, centred at (64,64), rotated
    30 degrees counterclockwise (top points to 11 o'clock)       (forge.py)
  - Checkmark at bottom-left, clear of the S
  - Two tilted sparkles at top-right (layout "d3 r6")

Outputs (./out):
  draftserve-icon.svg              coloured rounded square + ivory S
  draftserve-icon-small.svg        same, for 16/32 px slots
  draftserve-mark.svg              transparent, ivory S   (dark toolbars)
  draftserve-mark-small.svg        transparent, ivory S (16/32 px slots)
  draftserve-mark-light.svg        transparent, bg-colour S (light toolbars)
  draftserve-mark-light-small.svg  transparent, bg-colour S (16/32 px slots)

Usage:  python3 build.py            -> ./out/ using PALETTE
        python3 build.py oxblood    -> ./out/oxblood/ (any key in PALETTES)
Requires: shapely (pip install shapely)
"""
import os
import forge
from forge import SEGMENTS, cubic, swept_shape, shape_d
from shapely.ops import unary_union

# ---- Palettes ----------------------------------------------------------------
# bg      : rounded-square fill, and the S colour on light toolbars
# ivory   : S colour on the square and on dark toolbars
# check   : checkmark colour on the square and on dark toolbars
# spark   : sparkle colour on the square and on dark toolbars
# check_l / spark_l : versions for light toolbars (#F9F9FB); darkened where
#                     needed to reach 3:1 contrast (WCAG 1.4.11, non-text)
PALETTES = {
    # Jerold's current palette: navy background, bright green check, yellow sparkles
    "navy":        dict(bg="#072F57", ivory="#F4F1EA", check="#5CE600", spark="#FFFF00",
                        check_l="#3F9E00", spark_l="#8C8C00"),
    # Jerold's earlier palette: blue background, green check, yellow sparkles
    "blue":        dict(bg="#0D559E", ivory="#F4F1EA", check="#469C2C", spark="#FFD400",
                        check_l="#469C2C", spark_l="#A67C00"),
    # same, with a lighter green so the check reaches 3:1 on the blue square
    "blue-bright": dict(bg="#0D559E", ivory="#F4F1EA", check="#6CC24A", spark="#FFD400",
                        check_l="#469C2C", spark_l="#A67C00"),
    "amazonish":   dict(bg="#1E2633", ivory="#F4F1EA", check="#E58A46", spark="#E58A46",
                        check_l="#B5621F", spark_l="#B5621F"),
    "patina":      dict(bg="#1E3B35", ivory="#F4F1EA", check="#D9B45A", spark="#D9B45A",
                        check_l="#A67C1E", spark_l="#A67C1E"),
}
PALETTE = "navy"

# ---- Final layout constants -------------------------------------------------
S_HEIGHT = 100                     # section-sign height in canvas units
S_ROTATE = -30                     # degrees; negative = counterclockwise (-30 = 11 o'clock)
BAR, TIP, TAPER = 13, 8, 0.12      # forged bar width, end width, draw-out length
CHECK_ORIGIN = (13, 94)            # top-left of the check's bounding box (clear of the S)
CHECK_WIDTH = 9
# (cx, cy, radius, rotation_deg); first is the main sparkle
SPARKLES_BASE = [(100, 15, 10.8, -12), (116, 24, 5.4, 22)]
SPARK_SCALE = 1.5     # size multiplier applied to both sparkles
SPARK_PULL = 0.20     # fraction of the way the main sparkle moves toward canvas centre (64,64)
SPARK_SPACING = 1.3   # multiplier on the main-to-small offset, so the larger stars don't overlap


def _sparkles():
    (mx, my, mr, ma), (sx, sy, sr, sa) = SPARKLES_BASE
    cx, cy = mx + (64 - mx) * SPARK_PULL, my + (64 - my) * SPARK_PULL
    ox, oy = (sx - mx) * SPARK_SPACING, (sy - my) * SPARK_SPACING
    return [(round(cx, 2), round(cy, 2), round(mr * SPARK_SCALE, 2), ma),
            (round(cx + ox, 2), round(cy + oy, 2), round(sr * SPARK_SCALE, 2), sa)]


SPARKLES = _sparkles()


def skeleton(y0, y1, sx=0.95):
    """One S centreline, squeezed vertically into [y0, y1]."""
    pts = []
    for seg in SEGMENTS:
        p = cubic(*seg)
        pts.extend(p if not pts else p[1:])
    return [(63.5 + (x - 63.5) * sx, y0 + (y - 28) * (y1 - y0) / 72) for x, y in pts]


def section_sign():
    """Two overlapping forged S-curves = section sign. Returns (path_d, transform)."""
    forge.TAPER = TAPER
    g = unary_union([swept_shape(skeleton(22, 78), BAR, TIP),
                     swept_shape(skeleton(50, 106), BAR, TIP)])
    x0, y0, x1, y1 = g.bounds
    k = S_HEIGHT / (y1 - y0)
    t = (f"rotate({S_ROTATE} 64 64) translate(64 64) scale({k:.4f}) "
         f"translate({-(x0 + x1) / 2:.3f} {-(y0 + y1) / 2:.3f})")
    return shape_d(g), t


def sparkle_d(cx, cy, r):
    """Four-point star with concave sides."""
    k = r * 0.18
    return (f"M {cx} {cy-r} Q {cx+k} {cy-k} {cx+r} {cy} Q {cx+k} {cy+k} {cx} {cy+r} "
            f"Q {cx-k} {cy+k} {cx-r} {cy} Q {cx-k} {cy-k} {cx} {cy-r} Z")


def check_d(ox, oy):
    return f"M {ox} {oy+10.8} L {ox+9} {oy+19.8} L {ox+27} {oy}"


def build(background: bool, s_color: str, sparkles, check: str, spark: str,
          bg_color: str) -> str:
    d, t = section_sign()
    bg = f'\n  <rect width="128" height="128" rx="28" fill="{bg_color}"/>' if background else ""
    spk = "".join(
        f'\n  <path transform="rotate({a} {x} {y})" d="{sparkle_d(x, y, r)}" fill="{spark}"/>'
        for x, y, r, a in sparkles)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <title>DraftServe</title>{bg}
  <path transform="{t}" d="{d}" fill="{s_color}"/>
  <path d="{check_d(*CHECK_ORIGIN)}" fill="none" stroke="{check}" stroke-width="{CHECK_WIDTH}"
        stroke-linecap="round" stroke-linejoin="round"/>{spk}
</svg>
'''


def variants(palette: str = None) -> dict:
    p = PALETTES[palette or PALETTE]
    full = small = SPARKLES   # both sparkles at every size (Jerold, 2026-09-26)
    bg, iv = p["bg"], p["ivory"]
    dark = (p["check"], p["spark"], bg)          # square + dark toolbars
    light = (p["check_l"], p["spark_l"], bg)     # light toolbars
    return {
        "draftserve-icon":             build(True,  iv, full,  *dark),
        "draftserve-icon-small":       build(True,  iv, small, *dark),
        "draftserve-mark":             build(False, iv, full,  *dark),
        "draftserve-mark-small":       build(False, iv, small, *dark),
        "draftserve-mark-light":       build(False, bg, full,  *light),
        "draftserve-mark-light-small": build(False, bg, small, *light),
    }


def main():
    import sys
    palette = sys.argv[1] if len(sys.argv) > 1 else PALETTE
    out = f"out/{palette}" if len(sys.argv) > 1 else "out"
    os.makedirs(out, exist_ok=True)
    for name, svg in variants(palette).items():
        with open(f"{out}/{name}.svg", "w") as f:
            f.write(svg)
        print(f"[build] wrote {out}/{name}.svg")


if __name__ == "__main__":
    main()
