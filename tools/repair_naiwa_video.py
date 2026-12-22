"""Complete the original video 奶娃's humanoid silhouette using 奶娃照片 as reference.

Motion and pixels still come from 传播组作业/奶娃笑声.mp4.  The old extraction
left bitten-out / missing yellow blocks around the moving body.  For every
frame we measure the original performer's centre, lean, width and height, warp
the clean 奶娃照片 silhouette into that exact pose, colour-match it to the old
video's brighter yellow palette, and use it as the complete humanoid shape.
Wherever the original video has opaque pixels, those real video pixels are kept
on top; only missing yellow parts are supplied by the colour-matched reference.
"""
from pathlib import Path
from PIL import Image
import numpy as np
import collections, glob, importlib.util

HERE = Path(__file__).resolve().parent
WEB = HERE.parent
spec = importlib.util.spec_from_file_location("naiwa_extract", HERE / "extract_naiwa_video.py")
ex = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ex)

SRC_FRAMES = HERE / "_source_frames"
PHOTO = WEB / "assets" / "naiwa_win.png"
OUT = HERE / "_repaired_frames"
W, H = 380, 480


def stats(alpha, thr=128):
    ys, xs = np.where(alpha > thr)
    x = xs.astype(np.float64) + 0.5
    y = ys.astype(np.float64) + 0.5
    cx, cy = x.mean(), y.mean()
    dx, dy = x - cx, y - cy
    cov = np.array([[(dx * dx).mean(), (dx * dy).mean()], [(dx * dy).mean(), (dy * dy).mean()]])
    return np.array([cx, cy]), cov


def sqrtm(C):
    ev, evec = np.linalg.eigh(C)
    return (evec * np.sqrt(np.maximum(ev, 1e-9))) @ evec.T


def invsqrtm(C):
    ev, evec = np.linalg.eigh(C)
    return (evec / np.sqrt(np.maximum(ev, 1e-9))) @ evec.T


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
    warped_rgb = np.clip(warped_pre / np.maximum(warped_a[:, :, None], 1e-4), 0.0, 255.0)
    adjusted = (warped_rgb - photo_mean) / photo_std * video_std + video_mean
    return np.clip(adjusted, 0.0, 255.0).astype(np.float32), warped_a.astype(np.float32)


def main():
    source_files = sorted(glob.glob(str(SRC_FRAMES / "f_*.png")))
    files = source_files[13:146]
    assert len(files) == 133, len(files)
    background = ex.build_background(files)
    photo = Image.open(PHOTO).convert("RGBA")
    photo_arr = np.array(photo)
    pm = photo_arr[:, :, 3] > 128
    photo_mean = photo_arr[:, :, :3][pm].astype(np.float32).mean(axis=0)
    photo_std = photo_arr[:, :, :3][pm].astype(np.float32).std(axis=0)
    photo_centroid, photo_cov = stats(photo_arr[:, :, 3])
    photo_inv = invsqrtm(photo_cov)

    # Original extracted video palette (brighter yellow / cream than the photo).
    video_mean = np.array([217.3, 196.4, 125.0], dtype=np.float32)
    video_std = np.array([46.6, 52.3, 49.7], dtype=np.float32)

    OUT.mkdir(parents=True, exist_ok=True)
    final_areas, video_pixels, fill_pixels = [], [], []
    for i, file_name in enumerate(files):
        crop = Image.open(file_name).convert("RGB").crop(ex.SRC_CROP)
        base, _ = ex.segment(crop, background)
        base_arr = np.array(base).astype(np.float32)
        base_rgb = base_arr[:, :, :3]
        base_a = base_arr[:, :, 3] / 255.0

        # Frame-specific pose transform measured from the original video mask.
        centroid, cov = stats(base_arr[:, :, 3])
        M = sqrtm(cov) @ photo_inv
        t = centroid - M @ photo_centroid
        matrix = [M[0, 0], M[1, 0], M[0, 1], M[1, 1], t[0], t[1]]

        fill_rgb, fill_a = render_photo(photo_arr, matrix, photo_mean, photo_std, video_mean, video_std)

        # The reference silhouette defines the complete humanoid shape in this
        # frame; original video pixels replace the reference everywhere present.
        out_a = fill_a.copy()
        weight = base_a[:, :, None]
        out_rgb = fill_rgb * (1.0 - weight) + base_rgb * weight

        # Keep the single connected body and close any tiny interior hole.
        solid = out_a > 0.045
        sy, sx = np.unravel_index(np.argmax(out_a), out_a.shape)
        main = np.zeros_like(solid, dtype=bool)
        q = collections.deque([(sx, sy)])
        main[sy, sx] = True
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
            visible = out_rgb[main]
            color = np.median(visible, axis=0) if len(visible) else np.array([236.0, 205.0, 112.0])
            out_rgb[holes] = color
            out_a[holes] = 1.0

        out = np.dstack([np.clip(out_rgb, 0, 255).astype(np.uint8), np.clip(out_a * 255.0, 0, 255).astype(np.uint8)])
        Image.fromarray(out, "RGBA").save(OUT / ("f_%04d.png" % (i + 1)), optimize=True)
        final_mask = out_a > 0.5
        video_here = (base_a > 0.5) & final_mask
        final_areas.append(int(final_mask.sum()))
        video_pixels.append(int(video_here.sum()))
        fill_pixels.append(int((final_mask & ~video_here).sum()))

    print("frames", len(files), "final humanoid area min/mean/max", min(final_areas), round(sum(final_areas) / len(final_areas)), max(final_areas))
    print("original video pixels cover mean", round(100 * sum(video_pixels) / sum(final_areas), 1), "% ; colour-matched yellow reference fill mean pixels", round(sum(fill_pixels) / len(fill_pixels)))


if __name__ == "__main__":
    main()