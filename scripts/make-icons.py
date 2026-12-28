from PIL import Image, ImageDraw
import os

out = "/workspace/sketchnote-library/public/icons"
os.makedirs(out, exist_ok=True)

def draw_icon(size, maskable=False, background=True):
    S = 1024
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle([0, 0, S, S], fill=(47, 42, 36, 255))
        scale = 0.66
    else:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=220, fill=(47, 42, 36, 255))
        scale = 0.84
    art = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    a = ImageDraw.Draw(art)
    # Open sketchbook
    a.polygon([(120, 300), (500, 240), (512, 800), (130, 850)], fill=(247, 242, 231, 255))
    a.polygon([(904, 300), (524, 240), (512, 800), (894, 850)], fill=(255, 253, 248, 255))
    a.line([(512, 250), (512, 800)], fill=(180, 84, 42, 255), width=14)
    # Sketch strokes on left page: a lightbulb-ish doodle
    ink = (43, 38, 32, 255)
    a.ellipse([(230, 360), (410, 540)], outline=ink, width=18)
    a.rectangle([(285, 540), (355, 590)], outline=ink, width=14)
    a.line([(250, 330), (225, 300)], fill=(180, 84, 42, 255), width=14)
    a.line([(320, 320), (320, 285)], fill=(180, 84, 42, 255), width=14)
    a.line([(392, 330), (418, 300)], fill=(180, 84, 42, 255), width=14)
    # shading hatch
    for i in range(5):
        x = 200 + i * 40
        a.line([(x, 720), (x + 60, 650)], fill=(150, 140, 125, 255), width=10)
    # right page: arrow and box
    a.rounded_rectangle([(590, 360), (830, 500)], radius=30, outline=ink, width=16)
    a.line([(610, 640), (800, 560)], fill=(180, 84, 42, 255), width=18)
    a.polygon([(820, 548), (770, 540), (800, 590)], fill=(180, 84, 42, 255))
    art = art.resize((int(S * scale), int(S * scale)), Image.LANCZOS)
    off = (S - art.width) // 2
    img.alpha_composite(art, (off, off))
    return img.resize((size, size), Image.LANCZOS)

draw_icon(192).save(f"{out}/icon-192.png")
draw_icon(512).save(f"{out}/icon-512.png")
draw_icon(192, maskable=True).save(f"{out}/icon-192-maskable.png")
draw_icon(512, maskable=True).save(f"{out}/icon-512-maskable.png")
draw_icon(180).convert("RGB").save(f"{out}/apple-touch-icon.png")
draw_icon(64).save("/workspace/sketchnote-library/src/app/icon.png")
print("icons done")
