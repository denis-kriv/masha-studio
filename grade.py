"""One colour transform for local canvas previews and original-resolution FFmpeg renders."""

import colorsys
import math
from functools import lru_cache

from model import Grade

GRID = 17
BANDS = {
    "red": 0,
    "orange": 30,
    "yellow": 60,
    "green": 120,
    "cyan": 180,
    "blue": 240,
    "purple": 275,
    "pink": 320,
}
SPATIAL = {"sharpness", "clarity", "grain", "vignette"}


def clamp(n):
    return min(1.0, max(0.0, n))


def curve(value, points):
    if not points:
        return value
    x = value * 4
    j = min(3, int(x))
    return (points[j] + (x - j) * (points[j + 1] - points[j])) / 100


def transform(g):
    exposure = 2 ** (g.exposure / 50)
    contrast = 1 + g.contrast / 100
    lift = g.brightness * 0.004
    offsets = (
        g.temperature * 0.0018 + g.tint * 0.0007,
        -g.tint * 0.0014,
        -g.temperature * 0.0018 + g.tint * 0.0007,
    )
    hsl = [(BANDS[k], v) for k, v in g.hsl.items() if any(v)]
    fade = 1 - g.fade * 0.005
    dim = 1 - g.dim / 100
    channels = [g.curves.get(k) for k in "rgb"]
    master = g.curves.get("rgb")

    def color(r, green, b):
        l = 0.2126 * r + 0.7152 * green + 0.0722 * b
        shift = (
            lift
            + g.shadows * 0.004 * (1 - l) ** 2
            + g.highlights * 0.004 * l * l
            + g.blacks * 0.003 * (1 - l) ** 6
            + g.whites * 0.003 * l**6
        )
        sat = (1 + g.saturation / 100) * (
            1 + g.vibrance / 100 * (1 - max(r, green, b) + min(r, green, b))
        )
        rgb = [
            clamp(
                ((l + (v - l) * sat) * exposure - 0.5) * contrast + 0.5 + shift + offset
            )
            for v, offset in zip((r, green, b), offsets)
        ]
        if hsl:
            h, light, s = colorsys.rgb_to_hls(*rgb)
            if s:
                dh = ds = dl = 0
                for center, (hue, saturation, lum) in hsl:
                    distance = abs((h * 360 - center + 180) % 360 - 180)
                    radius = 36 if center in (0, 30, 60, 275, 320) else 60
                    if distance >= radius:
                        continue
                    weight = (1 + math.cos(math.pi * distance / radius)) * 0.5
                    dh += hue * weight
                    ds += saturation * weight
                    dl += lum * weight
                rgb = colorsys.hls_to_rgb(
                    (h + dh / 600) % 1,
                    clamp(light + dl * 0.004 * min(s * 3, 1)),
                    clamp(s * (1 + ds / 100)),
                )
        return [
            clamp(((curve(curve(v, master), channel) - 0.5) * fade + 0.5) * dim)
            for v, channel in zip(rgb, channels)
        ]

    return color


@lru_cache(maxsize=48)
def table(key):
    color = transform(Grade.model_validate_json(key))
    steps = [v / (GRID - 1) for v in range(GRID)]
    # The .cube convention varies red fastest.
    return tuple(tuple(color(r, g, b)) for b in steps for g in steps for r in steps)


def lut(settings):
    key = settings.model_dump_json(exclude=SPATIAL, exclude_defaults=True)
    return table(key) if key != "{}" else ()


def filters(item, path, w, h):
    """Return the filter chain and the placement correction for trimmed edges."""
    g = Grade(**item.get("grade", {}))
    colors = lut(g)
    chain = []
    if colors:
        path.write_text(
            f"LUT_3D_SIZE {GRID}\n"
            + "".join(f"{r:.8f} {g:.8f} {b:.8f}\n" for r, g, b in colors)
        )
        escaped = (
            str(path).replace("\\", "\\\\").replace(":", "\\:").replace("'", "'\\''")
        )
        chain += [
            "scale=in_color_matrix=bt709:in_range=tv:out_range=full",
            "format=gbrp",
            f"lut3d=file='{escaped}':interp=trilinear",
            "scale=out_color_matrix=bt709:in_range=full:out_range=tv",
            "format=yuv420p",
        ]
    if g.sharpness:
        chain.append(f"unsharp=5:5:{g.sharpness * 0.018}:5:5:0")
    if g.clarity:
        chain.append(f"unsharp=13:13:{g.clarity * 0.013}:5:5:0")
    if g.vignette:
        chain.append(f"vignette=angle={g.vignette * 0.009}:dither=1")
    if g.grain:
        chain.append(f"noise=c0s={max(1, round(g.grain * 0.65))}:c0f=t+u")
    top, right, bottom, left = [
        round(v * n / 200) * 2 for v, n in zip(item.get("crop", [0] * 4), [h, w, h, w])
    ]
    if top or right or bottom or left:
        chain.append(
            f"crop={max(2, w - left - right)}:{max(2, h - top - bottom)}:{left}:{top}"
        )
    opacity = item.get("opacity", 100)
    if opacity < 100:
        chain += ["format=yuva420p", f"lut=a=val*{opacity / 100}"]
    return "".join(f + "," for f in chain), left, top
