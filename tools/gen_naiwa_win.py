"""Cut out the complete 奶娃 from 传播组作业/奶娃照片.jpg for the win screen.

The new reference is a clean 960x1298 pure-white-background photo of the full
mascot.  Unlike the old laugh video frames, nothing is cropped: the whole pear
body, both arms and both feet are present.  Output is a tightly trimmed RGBA
PNG with a soft one-pixel matte for crisp scaling in the victory modal.
"""
from pathlib import Path
from PIL import Image, ImageFilter, ImageEnhance
import numpy as np
import collections

HERE = Path(__file__).resolve().parent
WEB = HERE.parent
PROJECT = WEB.parent
OUT = WEB / "assets" / "naiwa_win.png"


def find_reference():
    for p in [
        PROJECT.parent / "传播组作业" / "奶娃照片.jpg",
        PROJECT / "传播组作业" / "奶娃照片.jpg",
    ]:
        if p.exists():
            return p
    raise FileNotFoundError("找不到 传播组作业/奶娃照片.jpg")


def erode(mask, n=1):
    m = mask.copy()
    for _ in range(n):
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


def main():
    src_path = find_reference()
    src = Image.open(src_path).convert("RGB")
    rgb = np.asarray(src).astype(np.int16)
    R, G, B = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    # Pure white backdrop.  Warm cream highlights still have a large chroma /
    # distance from white, so the complete mascot stays in the foreground.
    dist = np.maximum(np.maximum(255 - R, 255 - G), 255 - B)
    chroma = np.maximum(np.maximum(R, G), B) - np.minimum(np.minimum(R, G), B)
    fg = (dist > 18) | (chroma > 16)
    h, w = fg.shape
    # Connected component containing the figure centre (drops JPEG specks).
    seed_x, seed_y = w // 2, h // 2
    while seed_y < h - 1 and not fg[seed_y, seed_x]:
        seed_y += 1
    seen = np.zeros((h, w), bool)
    q = collections.deque([(seed_x, seed_y)])
    seen[seed_y, seed_x] = True
    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and fg[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((nx, ny))
    mask = fill_holes(seen)
    mask = erode(mask, 1)
    alpha_im = Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(0.75))
    alpha = np.array(alpha_im)
    alpha[alpha < 5] = 0
    # Slightly enrich the already-warm reference photo for the golden UI.
    rgb_im = ImageEnhance.Color(src).enhance(1.05)
    rgb_im = ImageEnhance.Contrast(rgb_im).enhance(1.03)
    rgb_im = ImageEnhance.Brightness(rgb_im).enhance(1.01)
    rgba = np.dstack([np.asarray(rgb_im), alpha])
    ys, xs = np.where(alpha > 8)
    pad = 10
    x0, x1 = max(0, xs.min() - pad), min(w, xs.max() + pad + 1)
    y0, y1 = max(0, ys.min() - pad), min(h, ys.max() + pad + 1)
    out = Image.fromarray(rgba[y0:y1, x0:x1], "RGBA")
    out.save(OUT, optimize=True)
    print("source", src_path, src.size, "bbox", (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())))
    print("wrote", OUT.name, out.size, OUT.stat().st_size, "corner alpha", int(np.array(out)[0, 0, 3]))


if __name__ == "__main__":
    main()
