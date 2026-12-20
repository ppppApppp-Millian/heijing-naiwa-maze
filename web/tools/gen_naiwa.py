"""Extract the real 奶娃 from 传播组作业/奶娃形象.jpg and build clean transparent assets.

Outputs:
  web/assets/naiwa_character.png : 270x449 smooth high-resolution cutout for the cover
  web/assets/naiwa_maze.png      : compact 16x25 (14x23 artwork + 1px outline) sprite for the maze
"""
from PIL import Image, ImageFilter, ImageEnhance
import numpy as np
import collections, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, '..', '..'))
CROP = (409, 97, 679, 546)  # full 3/4-front 奶娃 figure from the 1200x623 reference sheet
OUTLINE = [74, 45, 28, 255]

def find_reference():
    candidates = [
        os.environ.get('NAIWA_REF'),
        os.path.join(PROJECT, '..', '传播组作业', '奶娃形象.jpg'),
        os.path.join(PROJECT, '传播组作业', '奶娃形象.jpg'),
    ]
    for p in candidates:
        if p and os.path.exists(p):
            return os.path.abspath(p)
    raise FileNotFoundError('找不到 奶娃形象.jpg，可用环境变量 NAIWA_REF 指定路径')

def dilate(mask, n=1):
    m = mask.copy()
    for _ in range(n):
        p = np.pad(m, 1, constant_values=False)
        m = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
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
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and inv[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True; q.append((nx, ny))
    return ~outside

def extract_character(ref_path):
    src = Image.open(ref_path).convert('RGB').crop(CROP)
    rgb = np.array(src).astype(int)
    R, G, B = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    mn = np.minimum(np.minimum(R, G), B)
    mx = np.maximum(np.maximum(R, G), B)
    # Near-white neutral backdrop + soft gray floor shadows, leaving warm cream belly intact.
    foreground = ~((mn > 180) & ((mx - mn) < 22))
    h, w = foreground.shape
    # Keep the figure connected to its body centre (removes neighbouring pose fragments).
    seen = np.zeros((h, w), bool)
    q = collections.deque([(135, 220)])
    seen[220, 135] = True
    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and foreground[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True; q.append((nx, ny))
    mask = fill_holes(seen)
    # Trim one rim pixel, feather gently, then enhance colour slightly for a clean sticker look.
    inner = np.zeros_like(mask)
    inner[1:-1, 1:-1] = mask[1:-1, 1:-1] & mask[:-2, 1:-1] & mask[2:, 1:-1] & mask[1:-1, :-2] & mask[1:-1, 2:]
    alpha_im = Image.fromarray(np.where(inner, 255, 0).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(0.75))
    alpha = np.array(alpha_im)
    alpha[alpha < 5] = 0
    cut = Image.fromarray(np.dstack([rgb.astype(np.uint8), alpha]), 'RGBA')
    base = Image.new('RGBA', cut.size, (0, 0, 0, 0))
    enhanced = ImageEnhance.Color(cut.convert('RGB')).enhance(1.06)
    enhanced = ImageEnhance.Contrast(enhanced).enhance(1.03)
    enhanced = ImageEnhance.Brightness(enhanced).enhance(1.02)
    enhanced.putalpha(Image.fromarray(alpha, 'L'))
    base.alpha_composite(enhanced)
    return base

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
    small = premultiplied_resize(highres, (14, 23))
    # Reinforce the two olive-green eyes and dark pupils so they read clearly at 16x25.
    small[1, 5] = [126, 170, 78, 255]
    small[1, 8] = [126, 170, 78, 255]
    small[2, 5] = [58, 41, 25, 255]
    small[2, 8] = [58, 41, 25, 255]
    full_mask = np.zeros((25, 16), bool)
    full_mask[1:24, 1:15] = small[:, :, 3] > 90
    outline = dilate(full_mask, 1) & ~full_mask
    canvas = np.zeros((25, 16, 4), np.uint8)
    canvas[outline] = OUTLINE
    sub = canvas[1:24, 1:15]
    m = full_mask[1:24, 1:15]
    sub[m] = small[m]
    return Image.fromarray(canvas, 'RGBA')

def main():
    ref = find_reference()
    print('reference:', ref)
    highres = extract_character(ref)
    assets = os.path.join(PROJECT, 'web', 'assets')
    os.makedirs(assets, exist_ok=True)
    highres.save(os.path.join(assets, 'naiwa_character.png'))
    maze = build_maze_sprite(highres)
    maze.save(os.path.join(assets, 'naiwa_maze.png'))
    print('saved web/assets/naiwa_character.png', highres.size)
    print('saved web/assets/naiwa_maze.png', maze.size)
    arr = np.array(maze)
    for y in range(25):
        row = ''
        for x in range(16):
            r, g, b, a = map(int, arr[y, x])
            if a < 40: row += ' '; continue
            if abs(r-126)<12 and abs(g-170)<12 and abs(b-78)<12: ch = 'E'
            elif abs(r-58)<12 and abs(g-41)<12 and abs(b-25)<12: ch = 'P'
            elif r > 225 and g > 175 and b < 150: ch = 'Y'
            elif r > 215 and g > 190 and b >= 150 and (r-b) < 75: ch = 'C'
            elif r > 165 and g > 95 and b < 115: ch = 'O'
            elif (r + g + b) / 3 < 115: ch = '#'
            elif (r + g + b) / 3 < 155: ch = '+'
            else: ch = '.'
            row += ch
        print(row.rstrip())

if __name__ == '__main__':
    main()
