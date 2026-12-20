"""Repair the original 奶娃笑声 character frames.

The first extraction (extract_naiwa_video.py) isolated the performer well, but a
few yellow patches on the edge / where the moving body crossed the bright
background prop were missing or transparent.  This script keeps every original
video pixel that was extracted, then fills the missing parts underneath with a
colour-matched silhouette of the clean 奶娃照片 cutout, warped to the same pose
(frame by frame).  The result is still the original video 奶娃 and its action,
but with complete, solid yellow/cream blocks.
"""
from pathlib import Path
from PIL import Image, ImageFilter
import numpy as np
import collections, json, re, sys, importlib.util, glob

HERE = Path(__file__).resolve().parent
WEB = HERE.parent
spec = importlib.util.spec_from_file_location("naiwa_extract", HERE / "extract_naiwa_video.py")
ex = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ex)

SRC_FRAMES = HERE / "_source_frames"
PHOTO = WEB / "assets" / "naiwa_win.png"
MOTION = WEB / "naiwa-motion-data.js"
OUT = HERE / "_repaired_frames"
W, H = 380, 480


def load_motion():
    text = MOTION.read_text(encoding="utf-8")
    return json.loads(re.search(r"frames:\s*(\[.*?\])\s*\};", text, re.S).group(1))


def dilate(mask, n=1):
    m = mask.copy()
    for _ in range(n):
        p = np.pad(m, 1, constant_values=False)
        m = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return m


def warp_float(channel, inv, offset):
    im = Image.fromarray(channel.astype(np.float32), "F")
    return np.array(im.transform((W, H), Image.Transform.AFFINE,
        (inv[0, 0], inv[0, 1], offset[0], inv[1, 0], inv[1, 1], offset[1]),
        resample=Image.Resampling.BICUBIC))


def render_photo(photo_arr, matrix, photo_mean, photo_std, video_mean, video_std):
    a, b, c, d, e, f = matrix
    M = np.array([[a, c], [b, d]], dtype=np.float64)
    t = np.array([e, f], dtype=np.float64)
    inv = np.linalg.inv(M)
    offset = -inv @ t
    rgb = photo_arr[:, :, :3].astype(np.float32)
    alpha = photo_arr[:, :, 3].astype(np.float32) / 255.0
    premul = rgb * alpha[:, :, None]
    warped_pre = np.stack([warp_float(premul[:, :, k], inv, offset) for k in range(3)], axis=2)
    warped_a = np.clip(warp_float(alpha, inv, offset), 0.0, 1.0)
    warped_rgb = warped_pre / np.maximum(warped_a[:, :, None], 1e-4)
    warped_rgb = np.clip(warped_rgb, 0.0, 255.0)
    # Match the old video's brighter yellow / cream palette so the filled blocks
    # blend with the original pixels instead of looking like a darker photo.
    adjusted = (warped_rgb - photo_mean) / photo_std * video_std + video_mean
    adjusted = np.clip(adjusted, 0.0, 255.0)
    return adjusted.astype(np.float32), warped_a.astype(np.float32)


def main():
    motion = load_motion()
    source_files = sorted(glob.glob(str(SRC_FRAMES / "f_*.png")))
    files = source_files[13:146]
    assert len(files) == 133 and len(motion) == 133
    background = ex.build_background(files)
    photo = Image.open(PHOTO).convert("RGBA")
    photo_arr = np.array(photo)
    pm = photo_arr[:, :, 3] > 128
    photo_mean = photo_arr[:, :, :3][pm].astype(np.float32).mean(axis=0)
    photo_std = photo_arr[:, :, :3][pm].astype(np.float32).std(axis=0)

    # Palette target from the original video extraction.
    video_mean = np.array([217.3, 196.4, 125.0], dtype=np.float32)
    video_std = np.array([46.6, 52.3, 49.7], dtype=np.float32)

    OUT.mkdir(parents=True, exist_ok=True)
    old_areas, fill_areas, final_areas = [], [], []
    for i, file_name in enumerate(files):
        crop = Image.open(file_name).convert("RGB").crop(ex.SRC_CROP)
        base, _ = ex.segment(crop, background)
        base_arr = np.array(base).astype(np.float32)
        base_rgb = base_arr[:, :, :3]
        base_a = base_arr[:, :, 3] / 255.0

        fill_rgb, fill_a = render_photo(photo_arr, motion[i], photo_mean, photo_std, video_mean, video_std)
        # Only fill inside a 10px neighbourhood of the original video silhouette.
        # This restores missing / bitten-out yellow blocks and bridges small gaps
        # while preventing unrelated parts of the photo pose becoming floating
        # stray patches far away from the original performer.
        allowed = dilate(base_arr[:, :, 3] > 40, 10)
        fill_a = fill_a * allowed.astype(np.float32)
        out_a = base_a + fill_a * (1.0 - base_a)
        premul = base_rgb * base_a[:, :, None] + fill_rgb * (fill_a * (1.0 - base_a))[:, :, None]
        out_rgb = np.zeros_like(premul)
        nz = out_a > 1e-4
        out_rgb[nz] = premul[nz] / out_a[nz, None]

        # Keep the single connected performer and fill every enclosed transparent
        # hole with warm yellow sampled from this frame's real video pixels.
        solid = out_a > 0.045
        seed_y, seed_x = np.unravel_index(np.argmax(out_a), out_a.shape)
        main = np.zeros_like(solid, dtype=bool)
        q = collections.deque([(seed_x, seed_y)])
        main[seed_y, seed_x] = True
        while q:
            px, py = q.popleft()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = px + dx, py + dy
                if 0 <= nx < W and 0 <= ny < H and solid[ny, nx] and not main[ny, nx]:
                    main[ny, nx] = True
                    q.append((nx, ny))
        out_a[~main] = 0.0
        out_rgb[~main] = 0.0
        holes = ex.fill_holes(main) & ~main
        if holes.any():
            sample_rgb = base_rgb[base_a > 0.55]
            hole_color = np.median(sample_rgb, axis=0) if len(sample_rgb) else np.array([235.0, 203.0, 110.0])
            hole_color = np.clip(hole_color * 1.04 + np.array([4.0, 7.0, 10.0]), 0, 255)
            out_rgb[holes] = hole_color
            out_a[holes] = 1.0
        # Also solidify tiny semi-transparent gaps inside the opaque body so no
        # yellow block can look "missing" when the video is displayed on a dark UI.
        solid128 = out_a > 0.5
        inner_gaps = ex.fill_holes(solid128) & ~solid128
        if inner_gaps.any():
            sample_rgb = base_rgb[base_a > 0.55]
            gap_color = np.median(sample_rgb, axis=0) if len(sample_rgb) else np.array([235.0, 203.0, 110.0])
            gap_color = np.clip(gap_color * 1.04 + np.array([4.0, 7.0, 10.0]), 0, 255)
            out_rgb[inner_gaps] = gap_color
            out_a[inner_gaps] = 1.0
        out = np.dstack([np.clip(out_rgb, 0, 255).astype(np.uint8), np.clip(out_a * 255.0, 0, 255).astype(np.uint8)])
        Image.fromarray(out, "RGBA").save(OUT / ("f_%04d.png" % (i + 1)), optimize=True)
        old_areas.append(int((base_arr[:, :, 3] > 128).sum()))
        fill_areas.append(int(((fill_a > 0.5) & (base_a <= 0.5)).sum()))
        final_areas.append(int((out_a > 0.5).sum()))

    print("frames", len(files), "old opaque mean", round(sum(old_areas) / len(old_areas)),
          "yellow fill added mean", round(sum(fill_areas) / len(fill_areas)),
          "final opaque mean", round(sum(final_areas) / len(final_areas)))
    print("old range", min(old_areas), max(old_areas), "final range", min(final_areas), max(final_areas))


if __name__ == "__main__":
    main()