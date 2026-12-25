import math
from PIL import Image, ImageDraw

S = 4
size = 300 * S
im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
d = ImageDraw.Draw(im)


def p(x, y):
    return (x * S, y * S)


# Ribbon tails
d.polygon(
    [p(110, 170), p(145, 185), p(115, 300), p(85, 275)],
    fill=(220, 38, 38, 255),
)
d.polygon(
    [p(190, 170), p(155, 185), p(185, 300), p(215, 275)],
    fill=(185, 28, 28, 255),
)

# Gold medal circles
d.ellipse([p(35, 25), p(265, 255)], fill=(202, 138, 4, 255))
d.ellipse([p(45, 35), p(255, 245)], fill=(250, 204, 21, 255))
d.ellipse(
    [p(60, 50), p(240, 230)],
    fill=(254, 240, 138, 255),
    outline=(234, 179, 8, 255),
    width=4 * S,
)

# Star
cx, cy = 150 * S, 140 * S
r1, r2 = 80 * S, 34 * S
points = []
for i in range(10):
    angle = -math.pi / 2 + i * math.pi / 5
    radius = r1 if i % 2 == 0 else r2
    points.append(
        (cx + math.cos(angle) * radius, cy + math.sin(angle) * radius)
    )
d.polygon(points, fill=(217, 119, 6, 255))

# Highlight arc
d.arc(
    [p(75, 65), p(225, 215)],
    200,
    310,
    fill=(255, 255, 255, 190),
    width=8 * S,
)

im = im.resize((300, 300), Image.LANCZOS)
im.save("/tmp/opencode/badge-221.png")
