"""앱 아이콘 생성 — 분포를 목표선이 가르는 모양. 앱의 시그니처 그대로."""
from PIL import Image, ImageDraw
import math

INK, HIT, FAIL, MARK = (14, 15, 22), (217, 164, 65), (57, 64, 94), (232, 88, 63)

def curve(x, mu=0.46, s=0.155, skew=0.55):
    """살짝 오른쪽으로 늘어진 종 모양"""
    z = (x - mu) / s
    return math.exp(-0.5 * z * z) * (1 + skew * math.tanh(z * 0.7) * 0.35)

def draw(size, inset):
    S = size * 4                      # 4배로 그린 뒤 축소 = 안티에일리어싱
    img = Image.new("RGBA", (S, S), INK + (255,))
    d = ImageDraw.Draw(img)
    pad = int(S * inset)
    w, h = S - pad * 2, S - pad * 2
    base = pad + int(h * 0.80)
    top = pad + int(h * 0.14)
    tx = pad + int(w * 0.575)         # 목표선 위치

    pts = [(pad + w * i / 240, base - (base - top) * curve(i / 240)) for i in range(241)]

    left = [p for p in pts if p[0] <= tx] + [(tx, base), (pts[0][0], base)]
    right = [(tx, base)] + [p for p in pts if p[0] >= tx] + [(pts[-1][0], base)]
    d.polygon(left, fill=FAIL + (255,))
    d.polygon(right, fill=HIT + (255,))

    d.line(pts, fill=(237, 234, 227, 190), width=max(2, S // 150))
    d.line([(tx, top - int(h * 0.06)), (tx, base + int(h * 0.045))],
           fill=MARK + (255,), width=max(3, S // 110))
    d.line([(pad, base), (pad + w, base)], fill=(38, 42, 59, 255), width=max(2, S // 220))
    return img.resize((size, size), Image.LANCZOS)

draw(512, 0.13).save("icons/icon-512.png")
draw(512, 0.13).resize((192, 192), Image.LANCZOS).save("icons/icon-192.png")
draw(512, 0.235).save("icons/icon-maskable-512.png")   # 마스커블은 안전 영역 안쪽으로
print("아이콘 3개 생성")
