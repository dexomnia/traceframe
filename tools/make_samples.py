#!/usr/bin/env python3
"""Regenerate the labeled demo images in samples/. Illustrative graphics only."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from PIL.PngImagePlugin import PngInfo
from PIL.TiffImagePlugin import IFDRational as R

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "samples"
SAMPLES.mkdir(exist_ok=True)

W, H = 1200, 800


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def gradient(top, bottom):
    img = Image.new("RGB", (W, H))
    px = img.load()
    for y in range(H):
        c = lerp(top, bottom, y / (H - 1))
        for x in range(W):
            px[x, y] = c
    return img


def soft_glow(img, xy, radius, color, alpha=120):
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse((xy[0] - radius, xy[1] - radius, xy[0] + radius, xy[1] + radius), fill=color + (alpha,))
    layer = layer.filter(ImageFilter.GaussianBlur(radius // 2))
    img.paste(layer, (0, 0), layer)


# ---------------------------------------------------------------- demo camera
sky = gradient((16, 47, 58), (224, 158, 104))
d = ImageDraw.Draw(sky, "RGBA")
soft_glow(sky, (860, 250), 210, (255, 210, 140), 165)
d.ellipse((790, 180, 930, 320), fill=(255, 238, 204, 235))
# layered ridges
for base, color in [(470, (28, 70, 78, 255)), (540, (22, 55, 62, 255)), (610, (15, 39, 45, 255))]:
    pts = [(0, H), (0, base + 30)]
    for x in range(0, W + 60, 60):
        y = base - int(75 * __import__("math").sin((x + base) / 145.0)) - int(28 * __import__("math").cos(x / 65.0))
        pts.append((x, y))
    pts += [(W, H)]
    d.polygon(pts, fill=color)
# lake strip + reflection
d.rectangle((0, 650, W, H), fill=(11, 32, 39, 255))
for i, y in enumerate(range(668, 790, 12)):
    w = 230 - i * 22
    d.rounded_rectangle((860 - w, y, 860 + w, y + 4), radius=2, fill=(255, 205, 142, max(20, 120 - i * 12)))
sky = sky.filter(ImageFilter.GaussianBlur(0.4))
d = ImageDraw.Draw(sky)
try:
    f_big = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 44)
    f_small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
except OSError:
    f_big = f_small = ImageFont.load_default()
d.text((56, 56), "DEMO PHOTO", font=f_big, fill=(243, 247, 240, 235))
d.text((58, 112), "Illustrative sample · Traceframe", font=f_small, fill=(243, 247, 240, 190))

exif = Image.Exif()
exif[0x010F] = "Traceframe Demo"
exif[0x0110] = "FC-1"
exif[0x0131] = "DemoCam 1.0"
exif[0x0132] = "2026:11:02 14:22:10"
exif.get_ifd(0x8769).update({
    0x829A: R(1, 125), 0x829D: R(28, 10), 0x8827: 400,
    0x9003: "2026:11:02 14:22:10", 0xA434: "35mm F1.8"
})
exif.get_ifd(0x8825).update({
    1: "N", 2: (R(40, 1), R(10, 1), R(39, 1)),
    3: "E", 4: (R(44, 1), R(31, 1), R(2, 1))
})
sky.save(SAMPLES / "camera-sample.jpg", quality=88, exif=exif)

# -------------------------------------------------------------------- demo AI
img = gradient((18, 29, 46), (79, 43, 78))
d = ImageDraw.Draw(img, "RGBA")
soft_glow(img, (360, 290), 230, (242, 201, 76), 105)
soft_glow(img, (820, 420), 260, (90, 200, 190), 90)
# greenhouse-like glass panes
d.rounded_rectangle((300, 190, 900, 640), radius=26, outline=(236, 242, 233, 210), width=7)
for x in range(390, 900, 102):
    d.line((x, 198, x, 632), fill=(236, 242, 233, 90), width=3)
d.line((308, 410, 892, 410), fill=(236, 242, 233, 120), width=4)
d.polygon([(300, 190), (600, 96), (900, 190)], outline=(236, 242, 233, 220))
d.line((300, 190, 600, 96), fill=(236, 242, 233, 220), width=7)
d.line((900, 190, 600, 96), fill=(236, 242, 233, 220), width=7)
# stylised plants
for cx, h, c in [(420, 250, (43, 138, 104)), (560, 310, (76, 173, 120)), (700, 235, (35, 120, 105)), (815, 285, (92, 186, 126))]:
    d.ellipse((cx - 46, 610 - h, cx + 46, 610), fill=c + (235,))
    d.rectangle((cx - 5, 610 - h // 2, cx + 5, 632), fill=(217, 240, 220, 220))
img = img.filter(ImageFilter.GaussianBlur(0.35))
d = ImageDraw.Draw(img)
d.text((56, 56), "DEMO AI SAMPLE", font=f_big, fill=(243, 247, 240, 240))
d.text((58, 112), "Illustrative sample · Traceframe", font=f_small, fill=(243, 247, 240, 195))

info = PngInfo()
info.add_text("Software", "ComfyUI")
info.add_text(
    "parameters",
    "tiny glass greenhouse full of plants on a hill at dusk, cinematic light, 35mm\n"
    "Negative prompt: text, watermark, blurry\n"
    "Steps: 28, Sampler: Euler a, CFG scale: 7, Seed: 1842201, Size: 1200x800, Model: flux1-dev"
)
xmp = (
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">'
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    '<rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" '
    'Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia" '
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="ComfyUI"/>'
    '</rdf:RDF></x:xmpmeta>'
)
info.add_itxt("XML:com.adobe.xmp", xmp)
img.save(SAMPLES / "ai-sample.png", pnginfo=info)

print("Wrote", SAMPLES / "camera-sample.jpg", "and", SAMPLES / "ai-sample.png")
