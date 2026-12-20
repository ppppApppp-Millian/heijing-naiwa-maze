"""Build the bright Minecraft meadow homepage background.

Source: https://wallpapers.com/images/high/grass-with-trees-2560x1440-minecraft-185ifl3wjmuln1ux.webp
Found through https://wallpapers.com/minecraft-landscape (pure grassland / trees
landscape scenery; no Steve, Alex, villagers or other characters).

The downloaded 900x506 scene is colour-graded toward the bright sky / meadow
palette of 传播组作业/风格.jpg, then reduced to a 640x360 logical pixel canvas
and saved with crisp 2x2 pixel blocks for CSS image-rendering: pixelated.
"""
from pathlib import Path
from PIL import Image, ImageEnhance
import numpy as np

WEB = Path(__file__).resolve().parents[1]
ASSETS = WEB / "assets"
SRC = ASSETS / "minecraft_meadow_source.webp"
OUT = ASSETS / "home_minecraft_meadow_bg.webp"


def main():
    src = Image.open(SRC).convert("RGB")
    w, h = src.size
    target = 16 / 9
    if w / h > target:
        nw = int(h * target)
        x0 = (w - nw) // 2
        im = src.crop((x0, 0, x0 + nw, h))
    else:
        nh = int(w / target)
        y0 = (h - nh) // 2
        im = src.crop((0, y0, w, y0 + nh))
    # Move the stock Minecraft meadow toward the sunny, saturated pixel-art
    # palette of the reference 风格.jpg while keeping grass and sky natural.
    im = ImageEnhance.Color(im).enhance(1.16)
    im = ImageEnhance.Contrast(im).enhance(1.05)
    im = ImageEnhance.Brightness(im).enhance(1.17)
    arr = np.asarray(im, dtype=np.float32) / 255.0
    arr = np.power(arr, 0.90)
    # Gentle warm sunlight tint in the highlights, cool-green lift in shadows.
    arr[..., 0] = np.clip(arr[..., 0] * 1.025 + 0.008, 0.0, 1.0)
    arr[..., 1] = np.clip(arr[..., 1] * 1.035 + 0.010, 0.0, 1.0)
    arr[..., 2] = np.clip(arr[..., 2] * 0.985 + 0.004, 0.0, 1.0)
    im = Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), "RGB")
    pixels = im.resize((640, 360), Image.Resampling.LANCZOS)
    crisp = pixels.resize((1280, 720), Image.Resampling.NEAREST)
    # Lossy WebP keeps the 2x2 pixel blocks crisp while shrinking the homepage
    # hero from ~450 KB PNG to roughly 90 KB, so it paints quickly on GitHub Pages.
    crisp.save(OUT, "WEBP", quality=82, method=6)
    print("wrote", OUT.name, crisp.size, OUT.stat().st_size)


if __name__ == "__main__":
    main()
