#!/usr/bin/env python3
"""
Generates an Apple-OS / Liquid Glass themed 1024x1024 iOS App Icon (no alpha channel)
and matching 2732x2732 Launch Splash Screens for Qira'ah.
"""

import math
import os
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RESOURCES_DIR = ROOT / "resources"
ICONSET_DIR = ROOT / "ios" / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
SPLASHSET_DIR = ROOT / "ios" / "App" / "App" / "Assets.xcassets" / "Splash.imageset"
PUBLIC_DIR = ROOT / "public"


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def make_icon(size: int = 1024) -> Image.Image:
    # Render at 2x for silky-smooth anti-aliasing
    S = size * 2

    # 1. Base rich Apple-OS diagonal emerald -> jade -> deep teal gradient
    bg = Image.new("RGBA", (S, S))
    px = bg.load()
    # Top-left bright emerald-mint (#1dd197) -> center emerald (#059669) -> bottom-right deep teal-pine (#043d33)
    c_tl = (28, 212, 152)
    c_mid = (6, 148, 106)
    c_br = (4, 58, 52)
    c_tr = (16, 185, 154)
    c_bl = (5, 92, 74)

    for y in range(S):
        ty = y / (S - 1)
        for x in range(S):
            tx = x / (S - 1)
            # Bilinear blend with subtle radial depth
            top_r = lerp(c_tl[0], c_tr[0], tx)
            top_g = lerp(c_tl[1], c_tr[1], tx)
            top_b = lerp(c_tl[2], c_tr[2], tx)

            bot_r = lerp(c_bl[0], c_br[0], tx)
            bot_g = lerp(c_bl[1], c_br[1], tx)
            bot_b = lerp(c_bl[2], c_br[2], tx)

            r = lerp(top_r, bot_r, ty)
            g = lerp(top_g, bot_g, ty)
            b = lerp(top_b, bot_b, ty)

            # Diagonal sheen bias toward mid emerald
            d = (tx + ty) * 0.5
            mid_w = max(0.0, 1.0 - abs(d - 0.45) * 2.2) * 0.28
            r = lerp(r, c_mid[0], mid_w)
            g = lerp(g, c_mid[1], mid_w)
            b = lerp(b, c_mid[2], mid_w)

            px[x, y] = (int(r), int(g), int(b), 255)

    # 2. Luminous Apple Liquid Glass top-left specular bloom & bottom-right warm teal glow
    bloom1 = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(bloom1)
    d1.ellipse((-S * 0.18, -S * 0.24, S * 0.88, S * 0.72), fill=(167, 243, 208, 105))
    bloom1 = bloom1.filter(ImageFilter.GaussianBlur(radius=S * 0.16))
    bg = Image.alpha_composite(bg, bloom1)

    bloom2 = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(bloom2)
    d2.ellipse((S * 0.32, S * 0.48, S * 1.18, S * 1.18), fill=(14, 165, 233, 55))
    bloom2 = bloom2.filter(ImageFilter.GaussianBlur(radius=S * 0.18))
    bg = Image.alpha_composite(bg, bloom2)

    # Subtle top specular arc (classic iOS glass curvature highlight)
    sheen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ds = ImageDraw.Draw(sheen)
    ds.ellipse((-S * 0.25, -S * 0.62, S * 1.25, S * 0.42), fill=(255, 255, 255, 36))
    sheen = sheen.filter(ImageFilter.GaussianBlur(radius=S * 0.06))
    bg = Image.alpha_composite(bg, sheen)

    cx, cy = S * 0.5, S * 0.5

    # 3. Subtle translucent Rub el Hizb (8-point Islamic geometric star) frosted glass backdrop
    def rotated_square_points(center_x: float, center_y: float, half_side: float, angle_deg: float):
        rad = math.radians(angle_deg)
        cos_a, sin_a = math.cos(rad), math.sin(rad)
        corners = [
            (-half_side, -half_side),
            (half_side, -half_side),
            (half_side, half_side),
            (-half_side, half_side),
        ]
        return [
            (center_x + x * cos_a - y * sin_a, center_y + x * sin_a + y * cos_a)
            for x, y in corners
        ]

    star_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d_star = ImageDraw.Draw(star_layer)
    half_s = S * 0.255
    sq1 = rotated_square_points(cx, cy, half_s, 0)
    sq2 = rotated_square_points(cx, cy, half_s, 45)
    # Soft frosted glass fill
    d_star.polygon(sq1, fill=(255, 255, 255, 22))
    d_star.polygon(sq2, fill=(255, 255, 255, 22))
    # Crisp glass rim stroke
    d_star.polygon(sq1, outline=(255, 255, 255, 58), width=max(2, int(S * 0.0045)))
    d_star.polygon(sq2, outline=(255, 255, 255, 58), width=max(2, int(S * 0.0045)))
    bg = Image.alpha_composite(bg, star_layer)

    # Subtle outer glass ring (Apple Podcasts-inspired depth)
    ring_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d_ring = ImageDraw.Draw(ring_layer)
    r_outer = S * 0.375
    d_ring.ellipse(
        (cx - r_outer, cy - r_outer, cx + r_outer, cy + r_outer),
        outline=(255, 255, 255, 34),
        width=max(2, int(S * 0.0035)),
    )
    bg = Image.alpha_composite(bg, ring_layer)

    # 4. Central Foreground Emblem:
    #    - Upper: 5 Apple-Music / Voice-Memos inspired luminous vertical audio waveform capsules
    #    - Lower: Refined minimalist open Quran book cradle (two graceful curved pages meeting at spine)
    motif = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dm = ImageDraw.Draw(motif)

    # 4a. Audio waveform bars (5 symmetrical rounded capsules, centered above the open book)
    bar_heights = [0.115, 0.215, 0.295, 0.215, 0.115]
    bar_width = S * 0.044
    bar_gap = S * 0.036
    total_w = len(bar_heights) * bar_width + (len(bar_heights) - 1) * bar_gap
    start_x = cx - total_w * 0.5
    wave_cy = cy - S * 0.065

    for idx, h_frac in enumerate(bar_heights):
        bh = S * h_frac
        bx0 = start_x + idx * (bar_width + bar_gap)
        by0 = wave_cy - bh * 0.5
        bx1 = bx0 + bar_width
        by1 = wave_cy + bh * 0.5
        # Pure pearlescent white with slightly brighter center bar
        alpha = 255 if idx == 2 else (246 if idx in (1, 3) else 232)
        dm.rounded_rectangle(
            (bx0, by0, bx1, by1),
            radius=bar_width * 0.5,
            fill=(255, 255, 255, alpha),
        )

    # 4b. Minimalist open Quran book pages (clean single-piece Apple Books SF-Symbol style silhouette)
    def cubic_bezier(p0, p1, p2, p3, steps=64):
        pts = []
        for i in range(steps + 1):
            t = i / steps
            u = 1.0 - t
            x = (u**3) * p0[0] + 3 * (u**2) * t * p1[0] + 3 * u * (t**2) * p2[0] + (t**3) * p3[0]
            y = (u**3) * p0[1] + 3 * (u**2) * t * p1[1] + 3 * u * (t**2) * p2[1] + (t**3) * p3[1]
            pts.append((x, y))
        return pts

    spine_y_top = cy + S * 0.172
    spine_y_bot = cy + S * 0.232
    wing_x = S * 0.242
    wing_y_top = cy + S * 0.118
    wing_y_bot = cy + S * 0.178
    tip_r = (wing_y_bot - wing_y_top) * 0.5

    # Continuous graceful open-book curve from left wing -> center spine -> right wing
    left_top = cubic_bezier(
        (cx - wing_x, wing_y_top),
        (cx - S * 0.155, wing_y_top - S * 0.018),
        (cx - S * 0.068, spine_y_top - S * 0.048),
        (cx, spine_y_top),
    )
    right_top = cubic_bezier(
        (cx, spine_y_top),
        (cx + S * 0.068, spine_y_top - S * 0.048),
        (cx + S * 0.155, wing_y_top - S * 0.018),
        (cx + wing_x, wing_y_top),
    )
    right_bot = cubic_bezier(
        (cx + wing_x, wing_y_bot),
        (cx + S * 0.155, wing_y_bot - S * 0.018),
        (cx + S * 0.068, spine_y_bot - S * 0.048),
        (cx, spine_y_bot),
    )
    left_bot = cubic_bezier(
        (cx, spine_y_bot),
        (cx - S * 0.068, spine_y_bot - S * 0.048),
        (cx - S * 0.155, wing_y_bot - S * 0.018),
        (cx - wing_x, wing_y_bot),
    )

    # Semicircular rounded caps on both outer book edges
    right_cap = [
        (
            cx + wing_x + math.sin(math.pi * i / 24) * tip_r,
            (wing_y_top + wing_y_bot) * 0.5 - math.cos(math.pi * i / 24) * tip_r,
        )
        for i in range(1, 24)
    ]
    left_cap = [
        (
            cx - wing_x - math.sin(math.pi * i / 24) * tip_r,
            (wing_y_top + wing_y_bot) * 0.5 + math.cos(math.pi * i / 24) * tip_r,
        )
        for i in range(1, 24)
    ]

    book_poly = left_top + right_top[1:] + right_cap + right_bot + left_bot[1:] + left_cap
    dm.polygon(book_poly, fill=(255, 255, 255, 248))

    # Subtle vertical glass highlight gradient across motif (pure white top -> cool mint-white bottom)
    grad_tint = Image.new("RGBA", (S, S))
    gt_px = grad_tint.load()
    for y in range(S):
        t = max(0.0, min(1.0, (y - S * 0.25) / (S * 0.55)))
        r = int(lerp(255, 224, t))
        g = int(lerp(255, 252, t))
        b = int(lerp(255, 244, t))
        for x in range(S):
            gt_px[x, y] = (r, g, b, 255)
    motif_alpha = motif.split()[3]
    motif_shaded = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    motif_shaded.paste(grad_tint, (0, 0), mask=motif_alpha)
    motif = motif_shaded

    # Soft ambient drop shadow beneath the white glass motif
    shadow_alpha = motif.split()[3]
    shadow = Image.new("RGBA", (S, S), (2, 44, 34, 0))
    shadow_fill = Image.new("RGBA", (S, S), (2, 38, 30, 125))
    shadow.paste(shadow_fill, (0, int(S * 0.022)), mask=shadow_alpha)
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=S * 0.028))

    # Soft luminous outer glow around motif for Liquid Glass feel
    glow = Image.new("RGBA", (S, S), (167, 243, 208, 0))
    glow_fill = Image.new("RGBA", (S, S), (167, 243, 208, 65))
    glow.paste(glow_fill, (0, 0), mask=shadow_alpha)
    glow = glow.filter(ImageFilter.GaussianBlur(radius=S * 0.024))

    bg = Image.alpha_composite(bg, shadow)
    bg = Image.alpha_composite(bg, glow)
    bg = Image.alpha_composite(bg, motif)

    # Downsample to exact 1024x1024 and flatten to RGB (App Store forbids alpha channel in AppIcon)
    final_icon = bg.resize((size, size), Image.Resampling.LANCZOS).convert("RGB")
    return final_icon


def make_squircle_mask(size: int, radius_ratio: float = 0.2237) -> Image.Image:
    """Approximates Apple's continuous corner squircle mask."""
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    r = int(size * radius_ratio)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=r, fill=255)
    return mask


def make_splash(icon: Image.Image, size: int = 2732) -> Image.Image:
    """Creates a clean, banding-free light-mode Apple splash screen matching #eef2f7."""
    splash = Image.new("RGBA", (size, size), (238, 242, 247, 255))

    # Place centered squircle icon with soft elevation shadow
    icon_dim = int(size * 0.19)
    small_icon = icon.resize((icon_dim, icon_dim), Image.Resampling.LANCZOS).convert("RGBA")
    mask = make_squircle_mask(icon_dim)

    rounded = Image.new("RGBA", (icon_dim, icon_dim), (0, 0, 0, 0))
    rounded.paste(small_icon, (0, 0), mask=mask)

    # Soft Apple-style ambient elevation shadow
    shadow_pad = 96
    shadow_box = Image.new("RGBA", (icon_dim + shadow_pad * 2, icon_dim + shadow_pad * 2), (0, 0, 0, 0))
    shadow_fill = Image.new("RGBA", (icon_dim, icon_dim), (6, 78, 59, 64))
    shadow_box.paste(shadow_fill, (shadow_pad, shadow_pad + 24), mask=mask)
    shadow_box = shadow_box.filter(ImageFilter.GaussianBlur(radius=38))

    offset_s = (size - shadow_box.width) // 2
    splash.alpha_composite(shadow_box, (offset_s, offset_s))

    offset_i = (size - icon_dim) // 2
    splash.alpha_composite(rounded, (offset_i, offset_i))

    return splash.convert("RGB")


def main():
    RESOURCES_DIR.mkdir(parents=True, exist_ok=True)
    ICONSET_DIR.mkdir(parents=True, exist_ok=True)
    SPLASHSET_DIR.mkdir(parents=True, exist_ok=True)

    print("Generating 1024x1024 Apple-OS themed app icon...")
    icon = make_icon(1024)

    # Save master source & iOS universal icon
    icon.save(RESOURCES_DIR / "icon.png", format="PNG", optimize=True)
    icon.save(ICONSET_DIR / "AppIcon-512@2x.png", format="PNG", optimize=True)

    # Also save web apple-touch-icon (180x180) and favicon-friendly icon (512x512)
    icon.resize((180, 180), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "apple-touch-icon.png", format="PNG", optimize=True
    )
    icon.resize((512, 512), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "icon-512.png", format="PNG", optimize=True
    )

    print("Generating 2732x2732 Liquid Glass splash screens...")
    splash = make_splash(icon, 2732)
    splash.save(RESOURCES_DIR / "splash.png", format="PNG", optimize=True)
    for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
        splash.save(SPLASHSET_DIR / name, format="PNG", optimize=True)

    print("Done! All iOS & web icons generated cleanly.")


if __name__ == "__main__":
    main()
