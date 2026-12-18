#!/usr/bin/env python3
"""Render the Shipcove logo into every file the app, installer and docs use.

    python3 -m pip install cairosvg pillow   # once
    python3 brand/build-icons.py

brand/shipcove-logo.svg is the master. Change it, run this script, and commit the
files it writes (they are listed at the end of its output). Each size is drawn
from the vector, not scaled down from a big PNG, so small icons stay sharp.
"""
import io
import pathlib
import shutil

import cairosvg
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
MASTER = ROOT / "brand" / "shipcove-logo.svg"
ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]


def render(size: int) -> Image.Image:
    png = cairosvg.svg2png(url=str(MASTER), output_width=size, output_height=size)
    return Image.open(io.BytesIO(png)).convert("RGBA")


def save_png(size: int, dest: pathlib.Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    render(size).save(dest, optimize=True)
    print("wrote", dest.relative_to(ROOT))


def save_ico(dest: pathlib.Path) -> None:
    # Bitmap entries (not PNG) so every Windows tool, NSIS included, can read them.
    images = [render(s) for s in ICO_SIZES]
    dest.parent.mkdir(parents=True, exist_ok=True)
    images[-1].save(dest, format="ICO", sizes=[(s, s) for s in ICO_SIZES], append_images=images[:-1], bitmap_format="bmp")
    print("wrote", dest.relative_to(ROOT))


def copy(dest: pathlib.Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(MASTER, dest)
    print("wrote", dest.relative_to(ROOT))


save_ico(ROOT / "installer" / "resources" / "icon.ico")      # exe, installer, shortcuts, taskbar
save_png(512, ROOT / "installer" / "resources" / "icon.png")  # electron-builder's fallback
save_png(256, ROOT / "app" / "src" / "renderer" / "public" / "icon.png")  # window icon (Linux, dev)
save_png(256, ROOT / "brand" / "shipcove-logo-256.png")         # docs, release pages
copy(ROOT / "app" / "src" / "renderer" / "assets" / "shipcove-logo.svg")  # sidebar and title strip
