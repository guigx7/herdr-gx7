#!/usr/bin/env python3
"""Draw the GX7 mark: three letters in halftone dots, lit from the right.

    python3 logo.py

Writes logo-2.svg beside this script, and logo-small.svg in gx7-sidebar: at the
size of the top bar the dots have to touch to read as letters.
"""
from pathlib import Path

ROWS = [
    " ###  #   # #####",
    "#   # #   #     #",
    "#      # #     # ",
    "# ###   #     #  ",
    "#   #  # #   #   ",
    "#   # #   #  #   ",
    " ###  #   #  #   ",
]
PITCH = 10
DARK, LIGHT = (190, 30, 36), (255, 88, 88)


def draw(size, grow):
    dots = []
    for y, row in enumerate(ROWS):
        for x, mark in enumerate(row):
            if mark != "#":
                continue
            light = (x / 16) * 0.75 + (1 - y / 6) * 0.25
            color = "#%02x%02x%02x" % tuple(round(a + (b - a) * light) for a, b in zip(DARK, LIGHT))
            dots.append(f'<circle cx="{x * PITCH + 5}" cy="{y * PITCH + 5}" r="{size + grow * light:.2f}" fill="{color}"/>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="340" height="140" viewBox="0 0 170 70">{"".join(dots)}</svg>\n'


here = Path(__file__).resolve().parent
(here / "logo-2.svg").write_text(draw(3.6, 1.2))
if (here.parent / "gx7-sidebar").is_dir():
    (here.parent / "gx7-sidebar" / "logo-small.svg").write_text(draw(5.4, 0.4))
