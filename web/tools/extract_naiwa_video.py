"""Isolate the original 奶娃 laugh animation from the reference video frames.

Source clip is a 576x1280 WeChat recording.  The dancing 奶娃 moves around the
lower centre while a static bright object sits on the right.  We crop a generous
region, build a temporal median background plate, remove the static right-side
object with frame differencing, and keep the moving character's full body
(including limbs that briefly overlap the right-side object).  The extracted
RGBA frames are placed on a 380x480 transparent canvas.
"""
from PIL import Image, ImageFilter
import numpy as np
import collections, glob, os, sys

# Generous crop in full 576x1280 source frames.  This leaves room for the full
# moving body and right arm that previously got clipped at source x=390.
SRC_CROP = (150, 380, 440, 720)   # 290 x 340; full moving body x=188..417 with margin
RIGHT_CUT_LOCAL = 230             # local source x >= 380 uses frame-difference gating
RIGHT_MOTION_THRESHOLD = 12
OUT_W, OUT_H = 380, 480


def dilate(mask, iterations=1):
    m = mask.copy()
    for _ in range(iterations):
        p = np.pad(m, 1, constant_values=False)
        m = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return m


def erode(mask, iterations=1):
    m = mask.copy()
    for _ in range(iterations):
        p = np.pad(m, 1, constant_values=False)
        m = p[1:-1, 1:-1] & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return m


def fill_holes(mask):
    h, w = mask.shape
    inv = ~mask
    outside = np.zeros_like(inv, bool)
    q = collections.deque()
    for x in range(w):
        for y in (0, h - 1):
            if inv[y, x] and not outside[y, x]:
                outside[y, x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if inv[y, x] and not outside[y, x]:
                outside[y, x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and inv[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True
                q.append((nx, ny))
    return ~outside


def largest_component(seed):
    step = 2
    s = seed[::step, ::step]
    sh, sw = s.shape
    seen = np.zeros_like(s, bool)
    best = []
    for y in range(sh):
        for x in range(sw):
            if not s[y, x] or seen[y, x]:
                continue
            q = collections.deque([(x, y)])
            seen[y, x] = True
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < sw and 0 <= ny < sh and s[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((nx, ny))
            if len(pts) > len(best):
                best = pts
    mask = np.zeros(seed.shape, bool)
    for x, y in best:
        mask[max(0, y * step - 2):min(seed.shape[0], y * step + 4),
             max(0, x * step - 2):min(seed.shape[1], x * step + 4)] = True
    return mask


def build_background(files):
    """Temporal median plate for the static studio/background object."""
    sampled = files[::2]
    crops = [np.array(Image.open(f).convert('RGB').crop(SRC_CROP)) for f in sampled]
    return np.median(np.stack(crops, axis=0), axis=0).astype(np.int16)


def segment(frame, background):
    rgb = np.array(frame.convert('RGB')).astype(int)
    R, G, B = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]

    # Generous character palette: yellow body, cream belly, orange limbs.
    yellow = (R > 180) & (G > 130) & (R - B > 38) & (G - B > 26)
    cream = (R > 195) & (G > 175) & (B > 135) & (R - B > 12) & (R - G < 45)
    orange = (R > 150) & (G > 70) & (B < 120) & (R - B > 45) & (G > 60)
    seed = yellow | cream | orange

    if background is not None:
        diff = np.max(np.abs(rgb - background), axis=2)
        xx = np.arange(rgb.shape[1])[None, :]
        # Left of x=380 the static object is absent.  To the right, keep only
        # pixels that differ from the temporal background plate, which keeps
        # the moving arm while removing the stationary bright object.
        seed = seed & ((xx < RIGHT_CUT_LOCAL) | (diff > RIGHT_MOTION_THRESHOLD))

    # Do not pre-erode: thin moving limbs on the right must stay connected.
    mask = largest_component(seed)
    mask = fill_holes(mask)
    if background is not None:
        diff = np.max(np.abs(rgb - background), axis=2)
        mask[:, RIGHT_CUT_LOCAL:] &= (diff[:, RIGHT_CUT_LOCAL:] > 8)
    # Trim the generous component expansion by one rim pixel.
    mask = erode(mask, 1)

    alpha_img = Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), 'L')
    alpha_img = alpha_img.filter(ImageFilter.GaussianBlur(0.8))
    alpha = np.array(alpha_img)
    alpha[alpha < 6] = 0

    # Premultiplied-alpha resize so transparent background RGB cannot bleed in.
    scale = min(OUT_W / rgb.shape[1], OUT_H / rgb.shape[0])
    tw = OUT_W
    th = int(round(rgb.shape[0] * scale))
    a_f = alpha.astype(np.float32) / 255.0
    premul = rgb.astype(np.float32) * a_f[:, :, None]
    premul_im = Image.fromarray(np.clip(premul, 0, 255).astype(np.uint8), 'RGB')
    premul_im = premul_im.resize((tw, th), Image.Resampling.BICUBIC)
    alpha_res = alpha_img.resize((tw, th), Image.Resampling.BICUBIC)
    a_res = np.array(alpha_res).astype(np.float32) / 255.0
    p_arr = np.array(premul_im).astype(np.float32)
    out_rgb = np.zeros_like(p_arr)
    nz = a_res > 0.01
    out_rgb[nz] = np.clip(p_arr[nz] / a_res[nz, None], 0, 255)
    canvas = np.zeros((OUT_H, OUT_W, 4), dtype=np.uint8)
    top = (OUT_H - th) // 2
    canvas[top:top + th, :, :3] = out_rgb.astype(np.uint8)
    canvas[top:top + th, :, 3] = np.clip(np.array(alpha_res), 0, 255).astype(np.uint8)
    return Image.fromarray(canvas, 'RGBA'), float((canvas[:, :, 3] > 8).mean())


def main():
    src = sys.argv[1]
    out = sys.argv[2]
    out_start = int(sys.argv[3]) if len(sys.argv) > 3 else 14
    out_end = int(sys.argv[4]) if len(sys.argv) > 4 else 146
    os.makedirs(out, exist_ok=True)
    all_files = sorted(glob.glob(os.path.join(src, 'f_*.jpg')))
    files = all_files[out_start - 1:out_end]
    background = build_background(files)
    ratios = []
    for i, f in enumerate(files):
        im = Image.open(f).crop(SRC_CROP)
        rgba, ratio = segment(im, background)
        rgba.save(os.path.join(out, 'f_%04d.png' % (i + 1)))
        ratios.append(ratio)
    print('frames', len(files), 'size', rgba.size, 'mean opaque ratio', round(sum(ratios) / len(ratios), 3), 'min/max', round(min(ratios), 3), round(max(ratios), 3))


if __name__ == '__main__':
    main()
