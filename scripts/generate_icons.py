#!/usr/bin/env python3
"""Generate BLU VPN launcher, adaptive foreground, notification, and web icons."""
from __future__ import annotations

import os
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BRAND_NAVY = (11, 45, 107)  # #0B2D6B


def synthesize_fallback_master(size: int = 512) -> Image.Image:
    """Deterministic fallback generator if icon.png is absent."""
    scale = 4
    S = size * scale
    img = Image.new("RGBA", (S, S), (255, 255, 255, 255))
    draw = ImageDraw.Draw(img)

    # Geometric bold capital 'B' centered in canvas
    x0 = int(S * 0.27)
    y0 = int(S * 0.21)
    y1 = int(S * 0.79)
    stem_w = int(S * 0.125)
    stroke = int(S * 0.105)
    mid_y = int(S * 0.485)

    # Vertical stem
    draw.rectangle([x0, y0, x0 + stem_w, y1], fill=(*BRAND_NAVY, 255))

    # Top bowl
    top_right = int(S * 0.71)
    top_r = (mid_y - y0 + stroke // 2) // 2
    draw.rounded_rectangle(
        [x0, y0, top_right, mid_y + stroke // 2],
        radius=top_r,
        fill=(*BRAND_NAVY, 255),
    )
    hole_top_y0 = y0 + stroke
    hole_top_y1 = mid_y - stroke // 2
    hole_r_top = max(4, (hole_top_y1 - hole_top_y0) // 2)
    draw.rounded_rectangle(
        [x0 + stem_w, hole_top_y0, top_right - stroke, hole_top_y1],
        radius=hole_r_top,
        fill=(255, 255, 255, 255),
    )

    # Bottom bowl (slightly wider for classic optical balance)
    bot_right = int(S * 0.74)
    bot_r = (y1 - (mid_y - stroke // 2)) // 2
    draw.rounded_rectangle(
        [x0, mid_y - stroke // 2, bot_right, y1],
        radius=bot_r,
        fill=(*BRAND_NAVY, 255),
    )
    hole_bot_y0 = mid_y + stroke // 2
    hole_bot_y1 = y1 - stroke
    hole_r_bot = max(4, (hole_bot_y1 - hole_bot_y0) // 2)
    draw.rounded_rectangle(
        [x0 + stem_w, hole_bot_y0, bot_right - stroke, hole_bot_y1],
        radius=hole_r_bot,
        fill=(255, 255, 255, 255),
    )
    # Clean sharp left corners
    draw.rectangle([x0, y0, x0 + stem_w, y1], fill=(*BRAND_NAVY, 255))

    return img.resize((size, size), Image.Resampling.LANCZOS)


def extract_glyph_rgba(master: Image.Image) -> Image.Image:
    """Extract the dark-blue 'B' glyph onto a transparent RGBA canvas with smooth alpha."""
    rgb = master.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    opx = out.load()

    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            # White background has (255, 255, 255); dark navy has low r, g
            whiteness = (r + g + b) / 3.0
            if whiteness >= 250.0:
                continue
            # Map darkness smoothly to 0..255 alpha
            alpha = int(min(255.0, max(0.0, (252.0 - whiteness) / (252.0 - 45.0) * 255.0)))
            if alpha > 0:
                opx[x, y] = (*BRAND_NAVY, alpha)
    return out


def make_rounded_icon(master: Image.Image, size: int, circle: bool = False) -> Image.Image:
    """Render anti-aliased rounded-square or circular launcher icon."""
    ss = 4
    S = size * ss
    scaled = master.convert("RGBA").resize((S, S), Image.Resampling.LANCZOS)

    mask = Image.new("L", (S, S), 0)
    mdraw = ImageDraw.Draw(mask)
    if circle:
        mdraw.ellipse([0, 0, S - 1, S - 1], fill=255)
    else:
        radius = int(S * 0.22)
        mdraw.rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=255)

    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    canvas.paste(scaled, (0, 0), mask)

    # Subtle crisp border so white background stands out cleanly on light wallpapers
    bdraw = ImageDraw.Draw(canvas)
    border_w = max(2, ss)
    if circle:
        bdraw.ellipse(
            [border_w // 2, border_w // 2, S - 1 - border_w // 2, S - 1 - border_w // 2],
            outline=(218, 226, 238, 220),
            width=border_w,
        )
    else:
        radius = int(S * 0.22)
        bdraw.rounded_rectangle(
            [border_w // 2, border_w // 2, S - 1 - border_w // 2, S - 1 - border_w // 2],
            radius=radius,
            outline=(218, 226, 238, 220),
            width=border_w,
        )

    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def make_adaptive_foreground(glyph: Image.Image, size: int) -> Image.Image:
    """Place glyph inside Android 108dp adaptive-icon safe zone (inner ~58%)."""
    bbox = glyph.getbbox()
    cropped = glyph.crop(bbox) if bbox else glyph
    cw, ch = cropped.size
    target_box = int(size * 0.48)
    scale = min(target_box / max(1, cw), target_box / max(1, ch))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(resized, ((size - nw) // 2, (size - nh) // 2), resized)
    return canvas


def make_status_icon(glyph: Image.Image, size: int, color: tuple[int, int, int]) -> Image.Image:
    """Generate monochrome status-bar notification icon with clean alpha."""
    bbox = glyph.getbbox()
    cropped = glyph.crop(bbox) if bbox else glyph
    cw, ch = cropped.size
    target_box = int(size * 0.78)
    scale = min(target_box / max(1, cw), target_box / max(1, ch))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    rpx = resized.load()
    cpx = canvas.load()
    for y in range(nh):
        for x in range(nw):
            a = rpx[x, y][3]
            if a > 0:
                cpx[ox + x, oy + y] = (color[0], color[1], color[2], a)
    return canvas


def generate_all(root: Path = ROOT) -> None:
    icon_path = root / "icon.png"
    if not icon_path.exists():
        master = synthesize_fallback_master(512)
        master.save(icon_path, optimize=True)
    else:
        master = Image.open(icon_path).convert("RGBA")
        if master.size != (512, 512):
            master = master.resize((512, 512), Image.Resampling.LANCZOS)
            master.save(icon_path, optimize=True)

    glyph = extract_glyph_rgba(master)

    app_main = root / "V2rayNG" / "app" / "src" / "main"
    res_dir = app_main / "res"
    assets_dir = app_main / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)

    # Web / Store / Asset icons
    master.save(app_main / "ic_launcher-web.png", optimize=True)
    master.resize((256, 256), Image.Resampling.LANCZOS).save(assets_dir / "icon.png", optimize=True)

    fastlane_icon = root / "fastlane" / "metadata" / "android" / "en-US" / "images" / "icon.png"
    if fastlane_icon.parent.exists():
        master.convert("RGB").save(fastlane_icon, optimize=True)

    # Launcher legacy + round + adaptive foreground icons
    launcher_sizes = {
        "mdpi": (48, 108),
        "hdpi": (72, 162),
        "xhdpi": (96, 216),
        "xxhdpi": (144, 324),
        "xxxhdpi": (192, 432),
    }
    for density, (legacy_px, fg_px) in launcher_sizes.items():
        mdir = res_dir / f"mipmap-{density}"
        mdir.mkdir(parents=True, exist_ok=True)
        make_rounded_icon(master, legacy_px, circle=False).save(mdir / "ic_launcher.png", optimize=True)
        make_rounded_icon(master, legacy_px, circle=True).save(mdir / "ic_launcher_round.png", optimize=True)
        make_adaptive_foreground(glyph, fg_px).save(mdir / "ic_launcher_foreground.png", optimize=True)

    # Notification status-bar icons
    stat_sizes = {
        "mdpi": 24,
        "hdpi": 36,
        "xhdpi": 48,
        "xxhdpi": 72,
        "xxxhdpi": 96,
    }
    for density, px in stat_sizes.items():
        ddir = res_dir / f"drawable-{density}"
        ddir.mkdir(parents=True, exist_ok=True)
        make_status_icon(glyph, px, (255, 255, 255)).save(ddir / "ic_stat_name.png", optimize=True)
        make_status_icon(glyph, px, BRAND_NAVY).save(ddir / "ic_stat_name_black.png", optimize=True)

    # Ensure adaptive background color is pure white (#FFFFFF)
    bg_xml = res_dir / "values" / "ic_launcher_background.xml"
    bg_xml.parent.mkdir(parents=True, exist_ok=True)
    bg_xml.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        '    <color name="ic_launcher_background">#FFFFFF</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )
    print("[icons] Generated icon.png, launcher mipmaps, adaptive foregrounds, and status-bar icons.")


if __name__ == "__main__":
    generate_all()
