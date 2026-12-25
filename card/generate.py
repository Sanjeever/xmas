"""Generate the hand-drawn watercolor Christmas postcard GIF for email greetings."""

from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageSequence

CARD_DIR = Path(__file__).resolve().parent
DEFAULT_BASE = CARD_DIR / "assets" / "postcard-base.jpg"
DEFAULT_OUTPUT = CARD_DIR / "xmas-card-2026.gif"

NUM_FRAMES = 32
FRAME_MS = 110  # ~9.1 fps -> 3.52s seamless loop (hand-drawn animation cadence)
DEFAULT_WIDTH = 660  # Crisp HiDPI 3:2 email postcard (660x440, ~850 KB)

# Landmarks on the 1248x832 hand-painted watercolor base illustration
STAR_CENTER = (379.0, 148.0)

# 8 vintage glass ornaments ordered bottom-to-top (C5 -> C6)
# (cx, cy, radius, color_key, glow_rgb, core_rgb, note_drift_x)
BULBS = [
    (280.5, 550.5, 25.5, "blue", (118, 200, 248), (244, 251, 255), -1.0),
    (440.0, 540.0, 26.0, "red", (250, 118, 92), (255, 242, 218), 1.0),
    (296.0, 448.5, 25.5, "red", (250, 118, 92), (255, 242, 218), -1.0),
    (420.0, 439.5, 25.5, "gold", (255, 208, 92), (255, 250, 222), 0.4),
    (507.0, 465.5, 25.5, "pink", (248, 152, 186), (255, 244, 248), 1.1),
    (327.0, 343.5, 25.5, "pink", (248, 152, 186), (255, 244, 248), -1.0),
    (451.0, 353.0, 26.0, "blue", (118, 200, 248), (244, 251, 255), 1.0),
    (407.0, 266.5, 25.0, "gold", (255, 208, 92), (255, 250, 222), 0.9),
]

# Circular melody hit schedule across NUM_FRAMES.
# The warm chord at frame 28 decays smoothly across frame 0 so static first-frame
# email clients (e.g. desktop Outlook) still show a luminous, complete greeting.
MELODY_HITS = [
    (2, 2, 1.05, True),
    (5, 3, 1.00, False),
    (8, 6, 1.10, True),
    (12, 4, 1.05, True),
    (15, 1, 1.00, False),
    (18, 0, 1.08, True),
    (21, 5, 1.04, True),
    (23, 7, 1.12, True),
    (25, 2, 0.98, False),
    (26, 3, 1.04, False),
    (28, 0, 0.92, False),
    (28, 1, 0.96, False),
    (28, 4, 0.92, False),
    (28, 6, 0.96, False),
    (28, 7, 1.12, True),
]


def circular_dt(frame: int, hit_frame: int) -> int:
    return (frame - hit_frame) % NUM_FRAMES


def bulb_intensity(frame: int, bulb_idx: int) -> float:
    """Compute warm glow intensity in [0, 1.18] for a bulb at the given frame."""
    phase = (2.0 * math.pi * frame / NUM_FRAMES) + bulb_idx * 0.85
    val = 0.06 + 0.04 * math.sin(phase)

    for hit_f, b_idx, strength, _ in MELODY_HITS:
        if b_idx != bulb_idx:
            continue
        dt = circular_dt(frame, hit_f)
        if dt == 0:
            env = 0.90
        elif dt == 1:
            env = 1.00
        elif dt <= 9:
            env = math.exp(-0.34 * (dt - 1))
        else:
            env = 0.0
        val = max(val, strength * env)

    return min(val, 1.18)


def rebalance_greeting_layout(base_rgb: np.ndarray) -> np.ndarray:
    """
    Reposition the hand-lettered "Merry Christmas / 2026 / brass flourish" block
    into optical balance on the right half of the postcard without extra text below.

    Extracts the calligraphy as a multiplicative ink transmission layer over the
    local cotton paper color, restores clean cotton paper in its original region,
    and multiplies the slightly enlarged calligraphy onto the optically balanced
    center between the top-right postmark and bottom border.
    """
    out = base_rgb.astype(np.float32).copy()

    # Original typography block bounds (clear of DEC 25 postmark above and sky wash left)
    sx0, sy0, sx1, sy1 = 742, 266, 1142, 574
    sw, sh = sx1 - sx0, sy1 - sy0
    src_patch = out[sy0:sy1, sx0:sx1].copy()

    # Sample genuine clean cotton paper right below the flourish (y=582..766)
    clean_strip = out[582:766, sx0:sx1].copy()  # 184 x 400
    strip_h = clean_strip.shape[0]

    # Build a seamless 308px-tall clean cotton paper patch with matched edge brightness
    paper_tile = np.zeros((sh, sw, 3), dtype=np.float32)
    top_part = clean_strip[::-1, :, :]  # 184px mirrored vertically
    bot_part = clean_strip  # 184px
    overlap = 2 * strip_h - sh  # 60px smooth cross-fade zone
    paper_tile[: strip_h - overlap] = top_part[: strip_h - overlap]
    blend = np.linspace(0.0, 1.0, overlap, dtype=np.float32)[:, None, None]
    paper_tile[strip_h - overlap : strip_h] = (
        top_part[strip_h - overlap :] * (1.0 - blend) + bot_part[:overlap] * blend
    )
    paper_tile[strip_h:] = bot_part[overlap:]

    # Match row-by-row luminance drift to the flanking clean paper margins
    left_margin = np.median(out[sy0:sy1, sx0 - 16 : sx0 - 4], axis=1)
    right_margin = np.median(out[sy0:sy1, sx1 + 4 : sx1 + 16], axis=1)
    target_row = 0.5 * (left_margin + right_margin)
    tile_row = np.median(paper_tile, axis=1)
    paper_matched = np.clip(paper_tile + (target_row - tile_row)[:, None, :], 0, 255)

    # Compute smooth paper baseline to extract pure ink transmission (preserves sepia & brass hues)
    bg_smooth = np.asarray(
        Image.fromarray(paper_matched.astype(np.uint8)).filter(ImageFilter.GaussianBlur(12.0)),
        dtype=np.float32,
    )
    transmission = np.clip(src_patch / np.maximum(bg_smooth, 1.0), 0.0, 1.0)

    # Soft-knee cleanup so subtle paper grain stays untouched (T = 1.0) while all ink strokes remain crisp
    ink_depth = 1.0 - np.min(transmission, axis=2)
    ink_mask = np.clip((ink_depth - 0.042) / 0.055, 0.0, 1.0)
    transmission_clean = 1.0 - (1.0 - transmission) * ink_mask[:, :, None]

    # Erase original lettering with feathered real cotton paper
    feather_y = np.minimum(
        np.clip(np.arange(sh, dtype=np.float32) / 10.0, 0.0, 1.0),
        np.clip((sh - 1 - np.arange(sh, dtype=np.float32)) / 10.0, 0.0, 1.0),
    )
    feather_x = np.minimum(
        np.clip(np.arange(sw, dtype=np.float32) / 10.0, 0.0, 1.0),
        np.clip((sw - 1 - np.arange(sw, dtype=np.float32)) / 10.0, 0.0, 1.0),
    )
    feather = (feather_y[:, None] * feather_x[None, :])[:, :, None]
    out[sy0:sy1, sx0:sx1] = out[sy0:sy1, sx0:sx1] * (1.0 - feather) + paper_matched * feather

    # Gently enlarge (+6%) and place at optical center (954, 494) between postmark and bottom border
    scale = 1.06
    nw = int(round(sw * scale))
    nh = int(round(sh * scale))
    trans_img = Image.fromarray(np.clip(transmission_clean * 255.0, 0, 255).astype(np.uint8), mode="RGB")
    trans_scaled = np.asarray(
        trans_img.resize((nw, nh), resample=Image.Resampling.LANCZOS),
        dtype=np.float32,
    ) / 255.0

    cx_target, cy_target = 954, 494
    dx0 = cx_target - nw // 2
    dy0 = cy_target - nh // 2
    dx1 = dx0 + nw
    dy1 = dy0 + nh

    # Multiply onto the authentic cotton paper so natural grain runs right through every stroke
    out[dy0:dy1, dx0:dx1] = out[dy0:dy1, dx0:dx1] * trans_scaled
    return np.clip(out, 0, 255).astype(np.uint8)


def build_sky_wash_mask(base_rgb: np.ndarray) -> np.ndarray:
    """Build a feathered mask covering the painted indigo sky wash on the left."""
    h, w, _ = base_rgb.shape
    r = base_rgb[:, :, 0].astype(np.float32)
    g = base_rgb[:, :, 1].astype(np.float32)
    b = base_rgb[:, :, 2].astype(np.float32)

    cream_dist = np.sqrt((r - 242.0) ** 2 + (g - 235.0) ** 2 + (b - 220.0) ** 2)
    yy, xx = np.mgrid[0:h, 0:w]
    region = (xx >= 58) & (xx <= 720) & (yy >= 55) & (yy <= 635)

    raw = np.clip((cream_dist - 24.0) / 48.0, 0.0, 1.0) * region.astype(np.float32)
    mask_img = Image.fromarray((raw * 255).astype(np.uint8), mode="L")
    mask_img = mask_img.filter(ImageFilter.GaussianBlur(radius=14))
    mask = np.asarray(mask_img, dtype=np.float32) / 255.0

    y_fade = np.clip((635.0 - yy) / 65.0, 0.0, 1.0)
    mask *= y_fade
    return mask


def inpaint_masked_region(rgb: np.ndarray, mask: np.ndarray, iterations: int = 80) -> np.ndarray:
    """Reconstruct watercolor paper behind a small moving part via boundary interpolation + harmonic smoothing."""
    out = rgb.astype(np.float32).copy()
    m = mask.astype(bool).copy()
    m[0, :] = False
    m[-1, :] = False
    m[:, 0] = False
    m[:, -1] = False

    h, w, _ = out.shape
    if not np.any(m):
        return rgb.copy()

    init_sum = np.zeros_like(out)
    init_wt = np.zeros((h, w, 1), dtype=np.float32)

    for y in range(h):
        row_m = m[y]
        if not np.any(row_m):
            continue
        valid_xs = np.flatnonzero(~row_m)
        mask_xs = np.flatnonzero(row_m)
        if len(valid_xs) == 0:
            continue
        idx = np.searchsorted(valid_xs, mask_xs)
        left_x = valid_xs[np.clip(idx - 1, 0, len(valid_xs) - 1)]
        right_x = valid_xs[np.clip(idx, 0, len(valid_xs) - 1)]
        wl = (1.0 / np.maximum(1.0, np.abs(mask_xs - left_x)).astype(np.float32))[:, None]
        wr = (1.0 / np.maximum(1.0, np.abs(right_x - mask_xs)).astype(np.float32))[:, None]
        init_sum[y, mask_xs] += out[y, left_x] * wl + out[y, right_x] * wr
        init_wt[y, mask_xs] += wl + wr

    for x in range(w):
        col_m = m[:, x]
        if not np.any(col_m):
            continue
        valid_ys = np.flatnonzero(~col_m)
        mask_ys = np.flatnonzero(col_m)
        if len(valid_ys) == 0:
            continue
        idx = np.searchsorted(valid_ys, mask_ys)
        top_y = valid_ys[np.clip(idx - 1, 0, len(valid_ys) - 1)]
        bot_y = valid_ys[np.clip(idx, 0, len(valid_ys) - 1)]
        wt = (1.0 / np.maximum(1.0, np.abs(mask_ys - top_y)).astype(np.float32))[:, None]
        wb = (1.0 / np.maximum(1.0, np.abs(bot_y - mask_ys)).astype(np.float32))[:, None]
        init_sum[mask_ys, x] += out[top_y, x] * wt + out[bot_y, x] * wb
        init_wt[mask_ys, x] += wt + wb

    out[m] = init_sum[m] / np.maximum(init_wt[m], 1e-6)

    for _ in range(iterations):
        acc = (
            out[:-2, 1:-1] + out[2:, 1:-1] + out[1:-1, :-2] + out[1:-1, 2:]
        ) * 0.25
        interior_m = m[1:-1, 1:-1]
        out[1:-1, 1:-1][interior_m] = acc[interior_m]

    return np.clip(out, 0, 255).astype(np.uint8)


def restore_paper_grain(
    clean_patch: np.ndarray, mask: np.ndarray, ref_patch: np.ndarray
) -> np.ndarray:
    """Transfer fine cotton-paper texture from nearby clean paper into an inpainted patch."""
    ref_f = ref_patch.astype(np.float32)
    ref_blur = np.asarray(
        Image.fromarray(ref_patch).filter(ImageFilter.GaussianBlur(2.2)),
        dtype=np.float32,
    )
    grain = ref_f - ref_blur
    m_soft = (
        np.asarray(
            Image.fromarray((mask.astype(np.uint8) * 255), mode="L").filter(
                ImageFilter.GaussianBlur(1.5)
            ),
            dtype=np.float32,
        )
        / 255.0
    )
    res = clean_patch.astype(np.float32) + grain * m_soft[:, :, None]
    return np.clip(res, 0, 255).astype(np.uint8)


def extract_snowman_arm(
    base_rgb: np.ndarray,
) -> tuple[np.ndarray, Image.Image, tuple[int, int], tuple[float, float]]:
    """Extract the snowman's right twig arm cleanly so it can pivot and wave."""
    x0, y0, x1, y1 = 650, 602, 726, 680
    patch = base_rgb[y0:y1, x0:x1].copy()
    ph, pw, _ = patch.shape

    poly_img = Image.new("L", (pw, ph), 0)
    pdraw = ImageDraw.Draw(poly_img)
    twig_poly = [
        (663 - x0, 649 - y0),
        (679 - x0, 625 - y0),
        (686 - x0, 615 - y0),
        (715 - x0, 612 - y0),
        (718 - x0, 646 - y0),
        (696 - x0, 652 - y0),
        (668 - x0, 665 - y0),
        (663 - x0, 659 - y0),
    ]
    pdraw.polygon(twig_poly, fill=255)
    roi_mask = np.asarray(poly_img, dtype=np.float32) / 255.0

    r = patch[:, :, 0].astype(np.float32)
    g = patch[:, :, 1].astype(np.float32)
    b = patch[:, :, 2].astype(np.float32)
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    darkness = np.clip((206.0 - lum) / 52.0, 0.0, 1.0)
    warmth = np.clip((r - b + 8.0) / 18.0, 0.0, 1.0)
    arm_alpha = darkness * warmth * roi_mask

    alpha_img = Image.fromarray((arm_alpha * 255).astype(np.uint8), mode="L")
    inpaint_mask = (
        np.asarray(alpha_img.filter(ImageFilter.MaxFilter(7)), dtype=np.float32) > 20
    ) & (roi_mask > 0.5)

    clean_patch = inpaint_masked_region(patch, inpaint_mask, iterations=70)
    ref_paper = base_rgb[685 : 685 + ph, 750 : 750 + pw]
    clean_patch = restore_paper_grain(clean_patch, inpaint_mask, ref_paper)

    clean_bg = base_rgb.copy()
    clean_bg[y0:y1, x0:x1] = clean_patch

    alpha_u8 = np.clip(arm_alpha * 1.40 * 255.0, 0, 255).astype(np.uint8)
    arm_rgba = Image.fromarray(np.dstack([patch, alpha_u8]), mode="RGBA")
    pivot_local = (662.0 - x0, 657.5 - y0)
    return clean_bg, arm_rgba, (x0, y0), pivot_local


def extract_windup_key(
    base_rgb: np.ndarray,
) -> tuple[np.ndarray, Image.Image, tuple[int, int], float]:
    """Extract the brass music-box wind-up key wing so it turns smoothly on its stem."""
    x0, y0, x1, y1 = 488, 632, 542, 714
    patch = base_rgb[y0:y1, x0:x1].copy()
    ph, pw, _ = patch.shape

    r = patch[:, :, 0].astype(np.float32)
    g = patch[:, :, 1].astype(np.float32)
    b = patch[:, :, 2].astype(np.float32)
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    yy, xx = np.mgrid[0:ph, 0:pw]
    gx = xx + x0
    gy = yy + y0
    wing_box = (gx >= 497) & (gx <= 531) & (gy >= 644) & (gy <= 702)

    key_score = np.maximum(
        np.clip((r - b - 10.0) / 18.0, 0.0, 1.0),
        np.clip((165.0 - lum) / 42.0, 0.0, 1.0),
    ) * wing_box.astype(np.float32)

    alpha_img = Image.fromarray((key_score * 255).astype(np.uint8), mode="L")
    inpaint_mask = (
        np.asarray(alpha_img.filter(ImageFilter.MaxFilter(9)), dtype=np.float32) > 25
    ) & (gx >= 498) & (gx <= 534) & (gy >= 640) & (gy <= 706)

    clean_patch = inpaint_masked_region(patch, inpaint_mask, iterations=120)
    ref_paper = base_rgb[685 : 685 + ph, 750 : 750 + pw]
    clean_patch = restore_paper_grain(clean_patch, inpaint_mask, ref_paper)

    clean_bg = base_rgb.copy()
    clean_bg[y0:y1, x0:x1] = clean_patch

    alpha_u8 = np.clip(key_score * 1.30 * 255.0, 0, 255).astype(np.uint8)
    key_rgba = Image.fromarray(np.dstack([patch, alpha_u8]), mode="RGBA")
    axis_y_local = 672.5 - y0
    return clean_bg, key_rgba, (x0, y0), axis_y_local


def add_radial_glow(
    canvas_f: np.ndarray,
    cx: float,
    cy: float,
    radius: float,
    color_rgb: tuple[int, int, int],
    strength: float,
    power: float = 2.0,
) -> None:
    """In-place soft watercolor screen-blend radial glow."""
    if strength <= 0.005:
        return
    h, w, _ = canvas_f.shape
    r_int = int(math.ceil(radius))
    x0 = max(0, int(cx) - r_int)
    x1 = min(w, int(cx) + r_int + 1)
    y0 = max(0, int(cy) - r_int)
    y1 = min(h, int(cy) + r_int + 1)
    if x0 >= x1 or y0 >= y1:
        return

    yy, xx = np.mgrid[y0:y1, x0:x1]
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / radius
    falloff = np.clip(1.0 - dist, 0.0, 1.0) ** power
    a = np.clip(falloff * strength, 0.0, 1.0)[:, :, None]

    col = np.array(color_rgb, dtype=np.float32) / 255.0
    sub = canvas_f[y0:y1, x0:x1]
    screened = 1.0 - (1.0 - sub) * (1.0 - col)
    canvas_f[y0:y1, x0:x1] = sub * (1.0 - a) + screened * a


def draw_hand_sparkle(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    size: float,
    alpha: int,
    boil_idx: int,
    color: tuple[int, int, int] = (255, 248, 220),
    tilt_deg: float = 0.0,
) -> None:
    """Draw a hand-sketched 4-point sparkle with subtle 3-state line boil."""
    if alpha <= 8 or size < 2.0:
        return
    rng = np.random.default_rng(int(cx * 31 + cy * 17) + boil_idx * 997)
    base_ang = math.radians(tilt_deg)
    for k in range(4):
        ang = base_ang + k * (math.pi / 2.0) + float(rng.uniform(-0.07, 0.07))
        ray_len = size * (1.0 if k % 2 == 0 else 0.78) * float(rng.uniform(0.90, 1.12))
        jx = float(rng.uniform(-0.8, 0.8))
        jy = float(rng.uniform(-0.8, 0.8))
        x1 = cx + jx + math.cos(ang) * 2.0
        y1 = cy + jy + math.sin(ang) * 2.0
        x2 = cx + jx + math.cos(ang) * ray_len
        y2 = cy + jy + math.sin(ang) * ray_len
        draw.line([(x1, y1), (x2, y2)], fill=(*color, alpha), width=3)
        draw.line([(x1, y1), (x2, y2)], fill=(255, 252, 238, min(255, alpha + 20)), width=1)
    r = max(1.8, size * 0.16)
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 252, 238, min(255, int(alpha * 1.1))))


def draw_star_boil_rays(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    pulse: float,
    boil_idx: int,
) -> None:
    """Hand-drawn radiating gold pencil ticks around the tree-top star (3-state line boil)."""
    rng = np.random.default_rng(20261225 + boil_idx * 131)
    angles_deg = [-90, -40, 12, 58, 122, 168, -140]
    base_alpha = int(125 + 115 * pulse)
    for deg in angles_deg:
        ang = math.radians(deg + float(rng.uniform(-4.0, 4.0)))
        r_in = 42.0 + float(rng.uniform(-2.0, 2.5))
        r_out = r_in + (12.0 + 10.0 * pulse) * float(rng.uniform(0.85, 1.15))
        x1 = cx + math.cos(ang) * r_in
        y1 = cy + math.sin(ang) * r_in
        x2 = cx + math.cos(ang) * r_out
        y2 = cy + math.sin(ang) * r_out
        draw.line([(x1, y1), (x2, y2)], fill=(250, 220, 140, base_alpha), width=3)
        draw.line([(x1, y1), (x2, y2)], fill=(255, 248, 222, min(255, base_alpha + 25)), width=1)

    for idx, deg in enumerate((-65, 35, -118)):
        ang = math.radians(deg + boil_idx * 2.5)
        dist = 57.0 + idx * 5.0 + float(rng.uniform(-1.5, 1.5))
        dx = cx + math.cos(ang) * dist
        dy = cy + math.sin(ang) * dist
        rad = 2.2 + 1.2 * pulse
        draw.ellipse(
            [dx - rad, dy - rad, dx + rad, dy + rad],
            fill=(255, 244, 200, int(base_alpha * 0.90)),
        )


def draw_tiny_music_note(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    scale: float,
    alpha: int,
    double: bool,
    color: tuple[int, int, int],
) -> None:
    """Draw a warm hand-sketched musical note with soft pine shadow for legibility."""
    if alpha <= 10:
        return
    r = 5.4 * scale
    stem_h = 21.0 * scale
    w_main = max(2, int(round(2.6 * scale)))

    shadow = (22, 36, 48, int(alpha * 0.55))
    fill = (*color, alpha)

    for col, pad in ((shadow, 1.8), (fill, 0.0)):
        rr = r + pad
        draw.ellipse([x - rr * 1.15, y - rr * 0.85, x + rr * 1.15, y + rr * 0.85], fill=col)
        sx1 = x + r * 0.9
        draw.line([(sx1, y), (sx1, y - stem_h)], fill=col, width=w_main + (2 if pad > 0 else 0))

        if double:
            x2 = x + 15.5 * scale
            y2 = y - 3.5 * scale
            draw.ellipse([x2 - rr * 1.15, y2 - rr * 0.85, x2 + rr * 1.15, y2 + rr * 0.85], fill=col)
            sx2 = x2 + r * 0.9
            draw.line([(sx2, y2), (sx2, y2 - stem_h)], fill=col, width=w_main + (2 if pad > 0 else 0))
            draw.line(
                [(sx1, y - stem_h), (sx2, y2 - stem_h)],
                fill=col,
                width=max(3, int(round(3.6 * scale))) + (2 if pad > 0 else 0),
            )
        else:
            draw.line(
                [
                    (sx1, y - stem_h),
                    (sx1 + 7.5 * scale, y - stem_h + 5.0 * scale),
                    (sx1 + 5.2 * scale, y - stem_h + 12.0 * scale),
                ],
                fill=col,
                width=w_main + (2 if pad > 0 else 0),
            )


def generate_snowflakes(seed: int = 2026) -> list[dict]:
    """Generate deterministic periodic snowfall particles clipped to the painted indigo wash."""
    rng = np.random.default_rng(seed)
    flakes = []
    x_min, x_max = 72.0, 700.0
    y_min, y_max = 65.0, 620.0
    span_y = y_max - y_min

    for i in range(44):
        layer = i % 3
        period_y = span_y / (3.0 if layer == 0 else (2.5 if layer == 1 else 2.0))
        y0 = float(rng.uniform(0.0, period_y))
        x0 = float(rng.uniform(x_min, x_max))
        sway_amp = float(rng.uniform(4.0, 10.5)) * (0.7 + 0.35 * layer)
        sway_phase = float(rng.uniform(0.0, 2.0 * math.pi))
        radius = (
            float(rng.uniform(1.8, 2.7))
            if layer == 0
            else (float(rng.uniform(2.6, 3.8)) if layer == 1 else float(rng.uniform(3.6, 5.0)))
        )
        alpha = (
            int(rng.uniform(120, 170))
            if layer == 0
            else (int(rng.uniform(160, 215)) if layer == 1 else int(rng.uniform(200, 242)))
        )
        tint = (250, 248, 240) if (i % 4 != 0) else (228, 240, 250)
        flakes.append(
            {
                "x0": x0,
                "y0": y0,
                "period_y": period_y,
                "sway_amp": sway_amp,
                "sway_phase": sway_phase,
                "radius": radius,
                "alpha": alpha,
                "tint": tint,
                "y_min": y_min,
                "y_max": y_max,
                "oval_ratio": float(rng.uniform(0.85, 1.15)),
            }
        )
    return flakes


def snowman_wave_angle(frame: int) -> float:
    """Cheerful double-wave angle in degrees during frames 8..23."""
    if frame < 8 or frame > 23:
        return 0.0
    u = (frame - 8) / 15.0
    env = math.sin(math.pi * u) ** 1.3
    wiggle = 0.65 + 0.35 * math.sin(2.0 * math.pi * (2.0 * u - 0.15))
    return 19.0 * env * wiggle


def compose_rotated_arm(
    canvas_img: Image.Image,
    arm_rgba: Image.Image,
    box_origin: tuple[int, int],
    pivot_local: tuple[float, float],
    angle_deg: float,
) -> None:
    if abs(angle_deg) < 0.05:
        canvas_img.alpha_composite(arm_rgba, dest=box_origin)
        return

    pad = 24
    pw, ph = arm_rgba.size
    padded = Image.new("RGBA", (pw + 2 * pad, ph + 2 * pad), (0, 0, 0, 0))
    padded.paste(arm_rgba, (pad, pad))

    center = (pivot_local[0] + pad, pivot_local[1] + pad)
    rotated = padded.rotate(
        angle_deg,
        resample=Image.Resampling.BICUBIC,
        center=center,
        expand=False,
    )
    canvas_img.alpha_composite(rotated, dest=(box_origin[0] - pad, box_origin[1] - pad))


def compose_turning_key(
    canvas_img: Image.Image,
    key_rgba: Image.Image,
    box_origin: tuple[int, int],
    axis_y_local: float,
    frame: int,
) -> None:
    """Smoothly turn the brass wind-up key around its horizontal stem axis."""
    theta = math.pi * (frame / NUM_FRAMES)
    cos_t = abs(math.cos(theta))
    scale_y = 0.24 + 0.76 * cos_t

    kw, kh = key_rgba.size
    new_h = max(6, int(round(kh * scale_y)))
    scaled = key_rgba.resize((kw, new_h), resample=Image.Resampling.LANCZOS)

    arr = np.asarray(scaled, dtype=np.float32).copy()
    sheen = 0.94 + 0.13 * (1.0 - cos_t)
    arr[:, :, :3] = np.clip(arr[:, :, :3] * sheen, 0, 255)
    scaled = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    scaled_axis = axis_y_local * scale_y
    dest_y = int(round(box_origin[1] + axis_y_local - scaled_axis))
    canvas_img.alpha_composite(scaled, dest=(box_origin[0], dest_y))


def render_all_frames(
    base_path: Path,
    out_size: tuple[int, int],
    preview_dir: Path | None = None,
) -> list[Image.Image]:
    base_pil = Image.open(base_path).convert("RGB")
    base_rgb = np.asarray(base_pil, dtype=np.uint8)
    h, w, _ = base_rgb.shape

    # Rebalance right-side greeting block for clean layout without extra Chinese text
    base_rgb = rebalance_greeting_layout(base_rgb)
    sky_mask = build_sky_wash_mask(base_rgb)

    clean_rgb, arm_rgba, arm_origin, arm_pivot = extract_snowman_arm(base_rgb)
    clean_rgb, key_rgba, key_origin, key_axis_y = extract_windup_key(clean_rgb)

    flakes = generate_snowflakes(2026)
    frames_small: list[Image.Image] = []

    for f in range(NUM_FRAMES):
        boil_idx = (f // 2) % 3
        canvas_f = clean_rgb.astype(np.float32) / 255.0

        # A. Tree-top star warm breathing halo
        star_pulse = 0.55 + 0.45 * math.sin(2.0 * math.pi * (f + 4) / NUM_FRAMES)
        chord_dt = circular_dt(f, 28)
        if chord_dt <= 8:
            star_pulse = min(1.0, star_pulse + 0.38 * math.exp(-0.32 * chord_dt))

        add_radial_glow(
            canvas_f,
            STAR_CENTER[0],
            STAR_CENTER[1],
            radius=104.0,
            color_rgb=(250, 210, 108),
            strength=0.40 + 0.28 * star_pulse,
            power=2.1,
        )
        add_radial_glow(
            canvas_f,
            STAR_CENTER[0],
            STAR_CENTER[1],
            radius=40.0,
            color_rgb=(255, 248, 212),
            strength=0.28 + 0.28 * star_pulse,
            power=1.6,
        )

        # B. 8 musical glass bulbs warm watercolor halos
        lower_warmth = 0.0
        bulb_levels = []
        for idx, (bx, by, br, _cname, glow_rgb, core_rgb, _dir_x) in enumerate(BULBS):
            lvl = bulb_intensity(f, idx)
            bulb_levels.append(lvl)
            if idx in (0, 1):
                lower_warmth += lvl

            add_radial_glow(
                canvas_f,
                bx,
                by,
                radius=br * 3.65,
                color_rgb=glow_rgb,
                strength=0.62 * lvl,
                power=2.15,
            )
            add_radial_glow(
                canvas_f,
                bx - br * 0.12,
                by - br * 0.14,
                radius=br * 1.25,
                color_rgb=core_rgb,
                strength=0.78 * lvl,
                power=1.45,
            )

        add_radial_glow(
            canvas_f,
            375.0,
            636.0,
            radius=100.0,
            color_rgb=(248, 202, 124),
            strength=min(0.22, 0.09 * lower_warmth),
            power=2.0,
        )

        frame_rgba = Image.fromarray(
            np.clip(canvas_f * 255.0, 0, 255).astype(np.uint8), mode="RGB"
        ).convert("RGBA")

        # C. Snowman waving twig arm & turning brass music-box key
        compose_rotated_arm(frame_rgba, arm_rgba, arm_origin, arm_pivot, snowman_wave_angle(f))
        compose_turning_key(frame_rgba, key_rgba, key_origin, key_axis_y, f)

        # D. Falling watercolor snow clipped to the painted indigo wash
        snow_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        sdraw = ImageDraw.Draw(snow_layer)
        t_norm = f / NUM_FRAMES

        for fl in flakes:
            py = fl["period_y"]
            y = fl["y_min"] + ((fl["y0"] + t_norm * py) % py)
            while y < fl["y_max"]:
                x = fl["x0"] + fl["sway_amp"] * math.sin(
                    2.0 * math.pi * t_norm + fl["sway_phase"] + y * 0.012
                )
                r = fl["radius"]
                rx = r * fl["oval_ratio"]
                ry = r / fl["oval_ratio"]
                sdraw.ellipse([x - rx, y - ry, x + rx, y + ry], fill=(*fl["tint"], fl["alpha"]))
                y += py

        snow_layer = snow_layer.filter(ImageFilter.GaussianBlur(radius=0.85))
        snow_arr = np.asarray(snow_layer, dtype=np.float32)
        snow_arr[:, :, 3] *= sky_mask
        frame_rgba.alpha_composite(
            Image.fromarray(np.clip(snow_arr, 0, 255).astype(np.uint8), mode="RGBA")
        )

        # E. Hand-drawn line-boil overlays (star rays, bulb glints, rising chime notes)
        overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        odraw = ImageDraw.Draw(overlay)

        draw_star_boil_rays(odraw, STAR_CENTER[0], STAR_CENTER[1], star_pulse, boil_idx)

        for idx, (bx, by, br, _cname, _glow_rgb, core_rgb, _dir_x) in enumerate(BULBS):
            lvl = bulb_levels[idx]
            if lvl > 0.45:
                sp_alpha = int(min(245, (lvl - 0.42) * 390))
                sp_size = 11.0 + 13.0 * (lvl - 0.42)
                draw_hand_sparkle(
                    odraw,
                    bx - br * 0.24,
                    by - br * 0.26,
                    size=sp_size,
                    alpha=sp_alpha,
                    boil_idx=boil_idx,
                    color=core_rgb,
                    tilt_deg=12.0 if idx % 2 == 0 else -10.0,
                )

        for hit_idx, (hit_f, b_idx, _strength, spawn_note) in enumerate(MELODY_HITS):
            if not spawn_note:
                continue
            dt = circular_dt(f, hit_f)
            if 0 <= dt <= 10:
                u = dt / 10.0
                bx, by, br, _cname, glow_rgb, _core, dir_x = BULBS[b_idx]
                nx = bx + dir_x * (18.0 + u * 26.0) + math.sin(u * 4.2 + hit_idx) * 6.0
                ny = by - br - 6.0 - u * 60.0
                fade = math.sin(math.pi * min(1.0, u)) ** 0.72
                n_alpha = int(225 * fade)
                note_col = (
                    int(0.32 * glow_rgb[0] + 0.68 * 255),
                    int(0.32 * glow_rgb[1] + 0.68 * 246),
                    int(0.32 * glow_rgb[2] + 0.68 * 214),
                )
                draw_tiny_music_note(
                    odraw,
                    nx,
                    ny,
                    scale=0.88 + 0.16 * (1.0 - u),
                    alpha=n_alpha,
                    double=(hit_idx % 3 == 0),
                    color=note_col,
                )

        overlay = overlay.filter(ImageFilter.GaussianBlur(radius=0.3))
        frame_rgba.alpha_composite(overlay)

        if preview_dir is not None and f in (0, 15, 28):
            preview_dir.mkdir(parents=True, exist_ok=True)
            frame_rgba.convert("RGB").save(preview_dir / f"frame_{f:02d}.png")

        small = frame_rgba.convert("RGB").resize(out_size, resample=Image.Resampling.LANCZOS)
        frames_small.append(small)

    return frames_small


def export_email_gif(frames: list[Image.Image], out_path: Path) -> None:
    """
    Export a vibrant, compact, flicker-free email-ready GIF:
    - Shared 255-color palette trained on full frames plus zoomed crops of the
      colorful left scene so crimson reds, honey golds, and pinks stay rich.
    - Static pixel stabilization locks unchanged pixels to Frame 0's palette
      index, preventing dither crawl and maximizing LZW delta compression.
    """
    sample_indices = [0, 8, 15, 23, 28]
    sw, sh = frames[0].size
    tree_w = int(sw * 0.56)

    strip = Image.new("RGB", (sw, sh * (len(sample_indices) + 3)))
    for i, idx in enumerate(sample_indices):
        strip.paste(frames[idx], (0, i * sh))
    for j, idx in enumerate((0, 15, 28)):
        crop_left = frames[idx].crop((0, 0, tree_w, sh)).resize((sw, sh), Image.Resampling.NEAREST)
        strip.paste(crop_left, (0, (len(sample_indices) + j) * sh))

    palette_img = strip.quantize(colors=255, method=Image.Quantize.FASTOCTREE)

    p0 = frames[0].quantize(palette=palette_img, dither=Image.Dither.FLOYDSTEINBERG)
    arr0_rgb = np.asarray(frames[0], dtype=np.int16)
    arr0_idx = np.asarray(p0, dtype=np.uint8)
    raw_palette = p0.getpalette()

    p_frames = [p0]
    for fr in frames[1:]:
        arr_rgb = np.asarray(fr, dtype=np.int16)
        diff = np.max(np.abs(arr_rgb - arr0_rgb), axis=2)
        changed = diff > 3

        pf = fr.quantize(palette=palette_img, dither=Image.Dither.FLOYDSTEINBERG)
        arr_idx = np.asarray(pf, dtype=np.uint8).copy()
        arr_idx[~changed] = arr0_idx[~changed]

        clean_p = Image.fromarray(arr_idx, mode="P")
        clean_p.putpalette(raw_palette)
        p_frames.append(clean_p)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    p_frames[0].save(
        out_path,
        save_all=True,
        append_images=p_frames[1:],
        duration=FRAME_MS,
        loop=0,
        optimize=True,
        disposal=1,
    )


def save_contact_sheet(gif_path: Path, out_sheet: Path) -> None:
    """Save a 2x2 contact sheet of decoded GIF frames for visual verification."""
    with Image.open(gif_path) as gif:
        decoded = [fr.convert("RGB") for fr in ImageSequence.Iterator(gif)]
    w, h = decoded[0].size
    sheet = Image.new("RGB", (w * 2, h * 2))
    for i, idx in enumerate((0, 8, 15, 28)):
        sheet.paste(decoded[idx], ((i % 2) * w, (i // 2) * h))
    out_sheet.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_sheet)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build the animated watercolor Christmas postcard GIF.")
    parser.add_argument("--base", type=Path, default=DEFAULT_BASE, help="Base watercolor postcard image.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Output GIF file path.")
    parser.add_argument("--width", type=int, default=DEFAULT_WIDTH, help="Output GIF width in pixels (3:2 height).")
    parser.add_argument("--preview-dir", type=Path, default=None, help="Optional directory for QA preview frames.")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    out_size = (args.width, int(round(args.width * 2 / 3)))
    frames = render_all_frames(args.base, out_size, preview_dir=args.preview_dir)
    export_email_gif(frames, args.output)
    if args.preview_dir is not None:
        save_contact_sheet(args.output, args.preview_dir / "gif_contact_sheet.png")
    size_kb = args.output.stat().st_size / 1024.0
    print(f"Built {args.output} ({out_size[0]}x{out_size[1]}, {NUM_FRAMES} frames, {size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
