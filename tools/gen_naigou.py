"""Extract the real 奶狗 from 传播组作业/奶狗.jpg and build transparent co-op assets.

Outputs:
  web/assets/naigou_character.png : smooth high-resolution cutout for cover/win panels
  web/assets/naigou_maze.png      : compact 20x24 sprite for the co-op canvas
"""
from PIL import Image, ImageFilter, ImageEnhance
import numpy as np
import collections, os

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..'))
CROP = (138, 20, 1042, 1024)
OUTLINE = [55, 39, 28, 255]

def find_reference():
    for p in [
        os.environ.get('NAIGOU_REF'),
        os.path.join(PROJECT, '..', '传播组作业', '奶狗.jpg'),
        os.path.join(PROJECT, '传播组作业', '奶狗.jpg'),
    ]:
        if p and os.path.exists(p):
            return os.path.abspath(p)
    raise FileNotFoundError('找不到 奶狗.jpg，可用环境变量 NAIGOU_REF 指定路径')

def dilate(mask, n=1):
    m = mask.copy()
    for _ in range(n):
        p = np.pad(m, 1, constant_values=False)
        m = p[1:-1,1:-1] | p[:-2,1:-1] | p[2:,1:-1] | p[1:-1,:-2] | p[1:-1,2:]
    return m

def erode(mask, n=1):
    m = mask.copy()
    for _ in range(n):
        p = np.pad(m, 1, constant_values=False)
        m = p[1:-1,1:-1] & p[:-2,1:-1] & p[2:,1:-1] & p[1:-1,:-2] & p[1:-1,2:]
    return m

def fill_holes(mask):
    h, w = mask.shape
    inv = ~mask
    outside = np.zeros_like(inv, bool)
    q = collections.deque()
    for x in range(w):
        for y in (0, h - 1):
            if inv[y, x] and not outside[y, x]:
                outside[y, x] = True; q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if inv[y, x] and not outside[y, x]:
                outside[y, x] = True; q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and inv[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True; q.append((nx, ny))
    return ~outside

def largest_component(mask):
    h, w = mask.shape
    seen = np.zeros_like(mask, bool)
    best = []
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or seen[y, x]:
                continue
            q = collections.deque([(x, y)])
            seen[y, x] = True
            comp = []
            while q:
                cx, cy = q.popleft(); comp.append((cx, cy))
                for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True; q.append((nx, ny))
            if len(comp) > len(best):
                best = comp
    out = np.zeros_like(mask, bool)
    for x, y in best:
        out[y, x] = True
    return out

def extract_character(ref_path):
    src = Image.open(ref_path).convert('RGB').crop(CROP)
    rgb = np.array(src).astype(int)
    R, G, B = rgb[:,:,0], rgb[:,:,1], rgb[:,:,2]
    mn = np.minimum(np.minimum(R, G), B)
    mx = np.maximum(np.maximum(R, G), B)
    # Neutral near-white or light-gray paper/background; colored cream fur stays foreground.
    fg = ~((mn > 174) & ((mx - mn) < 27))
    # Close tiny JPEG gaps and remove speckle, then keep the main dog silhouette.
    fg_im = Image.fromarray(np.where(fg, 255, 0).astype(np.uint8), 'L')
    fg_im = fg_im.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
    closed = np.array(fg_im) > 127
    main = largest_component(closed)
    main = fill_holes(main)
    # Erode one rim pixel for a sticker-free edge, keep a soft alpha feather.
    inner = erode(main, 1)
    alpha_im = Image.fromarray(np.where(inner, 255, 0).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(0.8))
    alpha = np.array(alpha_im)
    alpha[alpha < 6] = 0
    cut = Image.fromarray(rgb.astype(np.uint8), 'RGB').convert('RGBA')
    enhanced = ImageEnhance.Color(cut.convert('RGB')).enhance(1.08)
    enhanced = ImageEnhance.Contrast(enhanced).enhance(1.04)
    enhanced = ImageEnhance.Brightness(enhanced).enhance(1.02)
    enhanced.putalpha(Image.fromarray(alpha, 'L'))
    # Tight crop to visible alpha with a tiny margin.
    bbox = enhanced.getbbox()
    if bbox:
        enhanced = enhanced.crop(bbox)
    return enhanced

def premultiplied_resize(img, size):
    arr = np.array(img).astype(np.float32)
    a = arr[:, :, 3:4] / 255.0
    pm = Image.fromarray(np.clip(arr[:, :, :3] * a, 0, 255).astype(np.uint8), 'RGB').resize(size, Image.Resampling.LANCZOS)
    al = Image.fromarray(arr[:, :, 3].astype(np.uint8), 'L').resize(size, Image.Resampling.LANCZOS)
    a2 = np.array(al).astype(np.float32) / 255.0
    p = np.array(pm).astype(np.float32)
    rgb = np.zeros_like(p)
    nz = a2 > 0.02
    rgb[nz] = np.clip(p[nz] / a2[nz, None], 0, 255)
    return np.dstack([rgb.astype(np.uint8), np.array(al)])

def build_maze_sprite(highres):
    small = premultiplied_resize(highres, (18, 22))
    full_mask = np.zeros((24, 20), bool)
    full_mask[1:23, 1:19] = small[:, :, 3] > 85
    outline = dilate(full_mask, 1) & ~full_mask
    canvas = np.zeros((24, 20, 4), np.uint8)
    canvas[outline] = OUTLINE
    sub = canvas[1:23, 1:19]
    m = full_mask[1:23, 1:19]
    sub[m] = small[m]
    return Image.fromarray(canvas, 'RGBA')

def main():
    ref = find_reference()
    print('reference:', ref)
    high = extract_character(ref)
    assets = os.path.join(PROJECT, 'web', 'assets')
    os.makedirs(assets, exist_ok=True)
    # Keep the cover cutout at a practical size while preserving original proportions.
    high.thumbnail((360, 520), Image.Resampling.LANCZOS)
    high.save(os.path.join(assets, 'naigou_character.png'))
    maze = build_maze_sprite(high)
    maze.save(os.path.join(assets, 'naigou_maze.png'))
    print('saved web/assets/naigou_character.png', high.size)
    print('saved web/assets/naigou_maze.png', maze.size)

if __name__ == '__main__':
    main()