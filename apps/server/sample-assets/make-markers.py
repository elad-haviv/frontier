"""
Draws the sample library's stand-in marker set (the PNGs in markers/Skyrim/).

These are plain pictures made here from the corner points below: white shapes with a black
outline, 64 by 64 pixels. They are NOT the game's icons and are not traced from them; only the
file names are those of the author's Skyrim set, so the World Wizard's table for that set finds
them. Run with Python and Pillow from the repository root:  python3 apps/server/sample-assets/make-markers.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "markers", "Skyrim")
S = 64 * 4  # drawn four times too large, then scaled down, for smooth edges


def make(name, shapes):
    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)
    for kind, pts in shapes:
        pts = [(x * 4, y * 4) for x, y in pts]
        if kind == "p":
            d.polygon(pts, fill=255)
        elif kind == "e":
            d.ellipse(pts[0] + pts[1], fill=255)
        elif kind == "l":
            d.line(pts, fill=255, width=24, joint="curve")
    edge = mask.filter(ImageFilter.MaxFilter(25))
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    im.paste((0, 0, 0, 255), mask=edge)
    im.paste((255, 255, 255, 255), mask=mask)
    im.resize((64, 64), Image.LANCZOS).save(os.path.join(OUT, name + ".png"), optimize=True)


def house(x0, x1, top, eave, base):
    return [("p", [(x0, base), (x0, eave), ((x0 + x1) / 2, top), (x1, eave), (x1, base)])]


os.makedirs(OUT, exist_ok=True)
make("Palace_of_the_Kings", [("p", [(10, 56), (10, 30), (18, 30), (18, 20), (26, 20), (26, 8), (32, 4), (38, 8), (38, 20), (46, 20), (46, 30), (54, 30), (54, 56)])])
make("SR-mapicon-Castle_3.png", [("p", [(10, 56), (10, 18), (18, 18), (18, 26), (27, 26), (27, 18), (37, 18), (37, 26), (46, 26), (46, 18), (54, 18), (54, 56)])])
make("Town", house(8, 36, 14, 30, 56) + house(34, 56, 28, 40, 56))
make("Wheat_Mill", [("p", [(24, 56), (28, 26), (36, 26), (40, 56)]), ("l", [(12, 8), (52, 44)]), ("l", [(52, 8), (12, 44)])])
make("Shack", [("p", [(12, 56), (12, 34), (52, 20), (52, 56)])])
make("Docks", [("l", [(32, 10), (32, 50)]), ("l", [(14, 36), (32, 52), (50, 36)]), ("l", [(22, 20), (42, 20)]), ("e", [(26, 4), (38, 16)])])
make("Nordic_Ruin", [("p", [(10, 56), (10, 24), (20, 24), (20, 56)]), ("p", [(27, 56), (27, 36), (37, 30), (37, 56)]), ("p", [(44, 56), (44, 14), (54, 20), (54, 56)])])
make("Shrine", [("p", [(26, 56), (26, 30), (18, 30), (32, 6), (46, 30), (38, 30), (38, 56)]), ("p", [(14, 56), (14, 50), (50, 50), (50, 56)])])
make("Fort", [("p", [(16, 56), (16, 10), (24, 10), (24, 18), (29, 18), (29, 10), (35, 10), (35, 18), (40, 18), (40, 10), (48, 10), (48, 56)])])
make("Nordic_Tower", [("p", [(24, 56), (26, 16), (22, 16), (22, 8), (42, 8), (42, 16), (38, 16), (40, 56)])])
make("Mine", [("l", [(14, 50), (46, 14)]), ("l", [(50, 50), (18, 14)]), ("l", [(10, 22), (22, 10)]), ("l", [(42, 10), (54, 22)])])
make("SR-mapicon-Smelter.png", [("p", [(10, 36), (54, 36), (48, 52), (16, 52)]), ("e", [(14, 48), (26, 60)]), ("e", [(38, 48), (50, 60)]), ("p", [(16, 36), (24, 22), (40, 22), (48, 36)])])
make("SR-mapicon-Standing_Stones.png", [("p", [(10, 56), (12, 24), (20, 24), (22, 56)]), ("p", [(27, 56), (28, 8), (36, 8), (37, 56)]), ("p", [(42, 56), (44, 30), (52, 30), (54, 56)])])
make("Landmark", [("p", [(22, 8), (42, 8), (42, 34), (32, 58), (22, 34)])])
