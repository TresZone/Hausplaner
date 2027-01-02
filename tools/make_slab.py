"""Draws the solid wood of the live-edge tables (public/textures/v1/interior/slab): no photo, everything is computed.

    python3 tools/make_slab.py [target folder]      needs numpy and pillow

One sheet for the whole slab of 220 x 100 cm, so that rings, knots and cracks run from edge to edge without repeating
(rows from the top, see SLAB in src/viewer3d/diningTables.ts):
    0.00 - 0.78  top, grain along the length     0.81 - 0.89  live edge     0.92 - 1.00  end grain
The colors are relative: the app multiplies them with the color of the chosen wood.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

S = 2048  # drawn larger than the largest delivered size
LENGTH, WIDTH, THICK = 220.0, 100.0, 9.0
TOP, EDGE, END = (0.0, 0.78), (0.81, 0.89), (0.92, 1.0)
rng = np.random.default_rng(11)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(x, y, cell_x, cell_y, octaves=1):
    """Value noise, -1 ... 1, with cells of the given size in cm."""
    out, weight, total = 0, 1.0, 0.0
    for _ in range(octaves):
        grid = rng.random((257, 257)) * 2 - 1
        u, v = x / cell_x + 64, y / cell_y + 64
        i, j = np.floor(u).astype(int), np.floor(v).astype(int)
        f, g = u - i, v - j
        f, g = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
        at = lambda a, b: grid[(j + b) % 257, (i + a) % 257]
        out = out + weight * ((at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - g) + (at(0, 1) * (1 - f) + at(1, 1) * f) * g)
        total += weight
        weight *= 0.5
        cell_x, cell_y = cell_x / 2, cell_y / 2
    return out / total


def field(rows, height, length):
    y, x = np.mgrid[0:rows, 0:S].astype(float)
    return (x + 0.5) / S * length, ((y + 0.5) / rows - 0.5) * height


def paint(*stops):
    """Color along 0 ... 1 from (position, r, g, b) stops."""
    at = [s[0] for s in stops]
    return lambda t: np.stack([np.interp(t, at, [s[c] for s in stops]) for c in (1, 2, 3)], -1)


def rings(r, wobble):
    """Dark late wood at the end of every year: 0 ... 1."""
    year = r / 0.92 + 0.9 * np.sin(r / 3.3) + 0.5 * np.sin(r / 1.31) + wobble
    count = np.floor(year)
    t, kind = year - count, np.sin(count * 12.9898) ** 2
    strength = 0.22 + 0.78 * kind ** 1.5
    return smooth(0.1 + 0.3 * kind, 0.82, t) * (1 - smooth(0.84, 1.0, t)) * strength, count


# The pith runs just below the board: where it comes close, the years open into long arches
heart = lambda x: 5 * np.sin(x / 47 + 0.6) + 2.2 * np.sin(x / 19)
depth = lambda x: 6.5 + 4.2 * np.sin(x / 36 + 2.1) + 1.6 * np.sin(x / 15 + 0.4)
GRAIN = paint((0, 0.99, 0.95, 0.87), (0.45, 0.85, 0.79, 0.69), (1, 0.53, 0.45, 0.36))

KNOTS = [(38, 17, 3.6), (71, -24, 2.4), (103, 9, 1.8), (128, -12, 4.2), (163, 25, 2.9), (186, -30, 2.0), (151, -33, 1.5), (57, 33, 1.7), (199, 10, 2.3)]


def crack(x, y, points, width):
    """Distance to a wandering line relative to its width: below 1 is open."""
    px, py = np.array(points, float).T
    line = np.interp(x, px, py) + 0.9 * noise(x, y * 0, 9, 9) + 0.34 * noise(x, y * 0 + 3, 2.6, 9) + 0.12 * noise(x, y * 0 + 5, 0.8, 9)
    t = np.clip((x - px[0]) / (px[-1] - px[0]), 0, 1)
    w = width(t) * (1 + 0.55 * noise(x, y * 0 + 7, 3.5, 9, 2))
    return np.where((x >= px[0]) & (x <= px[-1]), np.abs(y - line) / np.maximum(w, 1e-3), 99)


def top(rows):
    x, y = field(rows, WIDTH, LENGTH)
    r = np.sqrt((y - heart(x)) ** 2 + depth(x) ** 2) + 1.5 * noise(x, y, 45, 11, 2) + 0.28 * noise(x, y, 14, 1.8, 2)
    core = np.zeros_like(x)
    ring_in_knot, stain, star = (np.zeros_like(x) for _ in range(3))
    for kx, ky, size in KNOTS:
        dx, dy = (x - kx) * 0.72, y - ky
        turn = np.arctan2(dy, dx)
        rho = np.hypot(dx, dy) * (1 + 0.07 * np.sin(3 * turn + kx) + 0.06 * np.sin(2 * turn + ky)) + 0.35 * noise(x, y, 2.4, 1.6, 2)
        # The fibers flow around a branch
        side = np.sign(ky - heart(kx))
        r = r + side * size * 1.5 * np.exp(-(rho / (size * 1.9)) ** 2)
        inside = 1 - smooth(size * 0.72, size * 1.06, rho)
        core = np.maximum(core, inside)
        ring_in_knot = np.maximum(ring_in_knot, inside * (0.5 + 0.5 * np.sin(rho * 8.5 / size ** 0.4 + 1.2 * noise(x, y, 1.5, 1))))
        # Dark rim, and the wood around it is stained
        core = np.maximum(core, 1.2 * np.exp(-((rho - size * 0.86) / (0.11 * size)) ** 2))
        stain = np.maximum(stain, np.exp(-(np.hypot(dx * 0.62, dy) / (size * 1.9)) ** 2))
        # Star of fine cracks in the dry branch
        for k in range(5 if size > 2.2 else 0):
            ray = np.abs(np.sin((turn - k * 1.26 - kx - 0.16 * np.sin(rho * 3 + k)) / 2)) * 2 * rho
            star = np.maximum(star, (1 - smooth(0.05, 0.16, ray)) * (1 - smooth(size * 0.45, size * 0.85, rho)))
    dark, year = rings(r, 0.12 * noise(x, y, 9, 0.9))
    flow = y + 0.9 * (r - np.abs(y - heart(x)))
    fiber = 0.6 * noise(x, flow, 34, 0.55, 2) + 0.55 * noise(x, flow, 13, 0.16)
    pores = smooth(0.42, 0.75, noise(x, flow, 2.2, 0.17)) * (0.35 + 0.65 * (1 - dark))
    tone = np.clip(0.24 + 0.50 * dark + 0.24 * fiber + 0.06 * np.sin(year * 7.3), 0, 1)
    color = GRAIN(tone)
    # Red-brown heart in the middle, pale sapwood along the live edges, darker clouds in between
    reach = np.abs(y) + 2.5 * noise(x, y, 30, 30, 2)
    sap = smooth(38.5, 42, reach)
    warm = smooth(34, 6, np.abs(y - heart(x)) + 7 * noise(x, y, 60, 12, 2))
    color *= 1 + warm[..., None] * np.array([-0.13, -0.19, -0.25])
    color *= (1 + 0.10 * noise(x, y, 70, 9, 3) - 0.10 * pores)[..., None]
    color = color * (1 - sap[..., None]) + np.clip(color * np.array([1.05, 1.07, 1.06]), 0, 1) * sap[..., None]
    color *= 1 - stain[..., None] * np.array([0.17, 0.24, 0.29])
    burl = np.clip(core, 0, 1)[..., None]
    knot = paint((0, 0.50, 0.33, 0.21), (1, 0.27, 0.16, 0.10))(ring_in_knot * 0.6 + 0.4 * np.clip(core - 0.9, 0, 0.35) / 0.35)
    color = color * (1 - 0.86 * burl) + knot * 0.86 * burl
    gap = np.minimum.reduce([
        crack(x, y, [(0, 4), (22, 2.5), (48, 5.2), (70, 3.4)], lambda t: 0.85 * (1 - t) ** 0.8),
        crack(x, y, [(168, -3), (194, -6.5), (220, -4)], lambda t: 0.6 * t ** 0.9),
        crack(x, y, [(112, -12.5), (128, -11.6), (147, -13.4)], lambda t: 0.5 * np.sin(np.pi * t) ** 1.5),
        crack(x, y, [(31, 17.4), (38, 17), (47, 17.8)], lambda t: 0.36 * np.sin(np.pi * t) ** 1.5),
        crack(x, y, [(0, -27), (18, -26)], lambda t: 0.28 * (1 - t)),
        crack(x, y, [(203, 21), (220, 22.5)], lambda t: 0.3 * t),
    ])
    open_ = np.maximum(1 - smooth(0.75, 1.15, gap), 0.85 * star)
    halo = 1 - smooth(0.9, 3.2, gap)
    color *= 1 - 0.22 * halo[..., None]
    color = color * (1 - open_[..., None]) + np.array([0.035, 0.03, 0.028]) * open_[..., None]
    height = 0.05 * (1 - dark) - 0.035 * pores + 0.012 * fiber - 0.45 * open_ - 0.05 * halo + 0.05 * np.clip(core, 0, 1)
    rough = 0.50 + 0.09 * (1 - dark) + 0.10 * pores + 0.03 * fiber - 0.10 * np.clip(core, 0, 1) - 0.28 * open_
    return color, height, rough


def live_edge(rows):
    x, y = field(rows, THICK, LENGTH)
    ridges = noise(x, y + 0.5 * np.sin(x / 7), 11, 0.75, 3)
    lumps = noise(x, y, 7, 3.4, 3)
    bark = smooth(0.02, 0.24, noise(x, y, 21, 5, 3) + 0.10 * np.sin(x / 13))
    color = paint((0, 0.36, 0.26, 0.19), (0.5, 0.66, 0.53, 0.41), (1, 0.95, 0.83, 0.68))(np.clip(0.52 + 0.55 * ridges + 0.22 * lumps, 0, 1))
    rind = paint((0, 0.13, 0.085, 0.06), (1, 0.42, 0.29, 0.20))(np.clip(0.45 + 0.8 * noise(x, y, 3.2, 1.1, 3), 0, 1))
    color = color * (1 - 0.88 * bark[..., None]) + rind * 0.88 * bark[..., None]
    height = 0.32 * ridges + 0.45 * lumps + bark * (0.2 + 0.5 * noise(x, y, 2.6, 0.9, 2))
    return color, height, 0.68 + 0.2 * bark + 0.06 * ridges


def end_grain(rows):
    x, y = field(rows, THICK, WIDTH)
    across, down = x - WIDTH / 2, y + THICK / 2
    angle = np.arctan2(across - heart(0.0), depth(0.0) - down + 9)
    r = np.sqrt((across - heart(0.0)) ** 2 + (depth(0.0) - down + 1.5) ** 2) + 0.5 * noise(x, y, 9, 5, 2)
    dark, _ = rings(r, 0.06 * noise(x, y, 1.2, 1.2))
    grit = noise(x, y, 0.28, 0.28, 2)
    color = GRAIN(np.clip(0.42 + 0.5 * dark + 0.16 * grit, 0, 1)) * (0.82 + 0.08 * noise(x, y, 12, 6))[..., None]
    split = 1 - smooth(0.5, 1.2, np.abs(across - 4 - 0.5 * noise(x * 0, y, 9, 2.2, 3)) / 0.5)
    for a in (-0.55, 0.42, 0.86, -0.98):
        split = np.maximum(split, (1 - smooth(0.5, 1.3, np.abs(angle - a - 0.03 * noise(x * 0 + a * 20, y, 9, 1.6, 2)) * r / 0.16)) * smooth(1, 4, down) * smooth(9, 6, down))
    color = color * (1 - 0.9 * split[..., None])
    return color, 0.05 * (1 - dark) + 0.05 * grit - 0.35 * split, 0.72 + 0.06 * grit


def main(target):
    color, rough, normal = np.zeros((S, S, 3)), np.zeros((S, S)), np.zeros((S, S, 3))
    strips = [(TOP, top, 3.4), (EDGE, live_edge, 4.2), (END, end_grain, 3.0)]
    edges = [0.0, (TOP[1] + EDGE[0]) / 2, (EDGE[1] + END[0]) / 2, 1.0]
    for n, ((a, b), draw, relief) in enumerate(strips):
        first, last = round(a * S), round(b * S)
        c, h, r = draw(last - first)
        dy, dx = np.gradient(h)
        vector = np.stack([-dx * relief * 3, dy * relief * 3, np.ones_like(h)], -1)
        vector /= np.linalg.norm(vector, axis=-1, keepdims=True)
        # Every strip runs on into the gap to the next one, so that small mipmaps do not mix them
        rows = np.clip(np.arange(round(edges[n] * S), round(edges[n + 1] * S)) - first, 0, last - first - 1)
        to = slice(round(edges[n] * S), round(edges[n + 1] * S))
        color[to], rough[to], normal[to] = c[rows], r[rows], vector[rows]
    picture = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    images = {'color': picture(color), 'normal': picture(normal * 0.5 + 0.5), 'rough': picture(np.repeat(rough[..., None], 3, -1))}
    target.mkdir(parents=True, exist_ok=True)
    for kind, image in images.items():
        for size in (512, 1024):
            image.resize((size, size), Image.LANCZOS).save(target / f'{kind}-{size}.webp', quality=88 if kind == 'color' else 82, method=6)


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / 'public/textures/v1/interior/slab')
