"""
Turns the plain coupe shell into the Eclipse on the design sheets: a deep front bumper over an intercooler, flared
skirts, a rear bumper with side spats, one lamp right across the tail, a roof scoop, a two-deck wing, seven-spoke
wheels, a roll cage and two bottles behind the seats.

Blender axes as in import_cars.py: -Y is forward, +X is the car's left, Z is up, metres, origin on the ground between
the axles. Sizes come from the sheets (4.38 long, 1.74 wide, 2.51 wheelbase) unless a line says otherwise.
"""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
import car_parts as kit
import car_fit as fitting
from car_parts import bar, block, loft, mesh, pipe, plate

NOSE, TAIL = 0.53, 0.625          # where the old bumpers are cut off
SILVER = dict(color=(0.50, 0.51, 0.54), rough=0.22, metal=1.0)
ALLOY = dict(color=(0.60, 0.62, 0.66), rough=0.24, metal=1.0)
CHROME = dict(color=(0.78, 0.79, 0.82), rough=0.12, metal=1.0)
GLOSS = dict(color=(0.012, 0.012, 0.014), rough=0.22, metal=0.0)
DARK = dict(color=(0.006, 0.006, 0.007), rough=0.85, metal=0.0)
CARBON = dict(color=(0.016, 0.017, 0.020), rough=0.34, metal=0.35)
BLADE = dict(color=(0.60, 0.62, 0.65), rough=0.40, metal=0.10)
TUBE = dict(color=(0.46, 0.47, 0.50), rough=0.34, metal=0.9)
AMBER = (1.0, 0.20, 0.015)

ease = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))


# --- flat shapes -----------------------------------------------------------

def rounded(points, r, n=7):
    """A closed outline with its corners rounded. `r` is one radius or one for each corner."""
    p = np.array(points, float); m = len(p); r = np.broadcast_to(r, m); out = []
    for i in range(m):
        a, b, c = p[i - 1] - p[i], p[i], p[(i + 1) % m] - p[i]; la, lc = np.linalg.norm(a), np.linalg.norm(c); a, c = a / la, c / lc
        half = math.acos(np.clip(a @ c, -1, 1)) / 2; cut = min(r[i] / math.tan(half), la * .48, lc * .48); R = cut * math.tan(half)
        mid = (a + c) / np.linalg.norm(a + c); at = b + mid * R / math.sin(half); s, e = b + a * cut - at, b + c * cut - at
        t0 = math.atan2(s[1], s[0]); d = (math.atan2(e[1], e[0]) - t0 + math.pi) % (2 * math.pi) - math.pi
        out += [at + R * np.array((math.cos(t0 + d * k / n), math.sin(t0 + d * k / n))) for k in range(n + 1)]
    return np.array(out)


def turned_left(p):
    x, y = p[:, 0], p[:, 1]
    return p if (x * np.roll(y, -1) - np.roll(x, -1) * y).sum() > 0 else p[::-1]


def evenly(p, step, closed=True):
    """Extra points along the long sides of an outline, or of an open line."""
    out = []
    for a, b in zip(p, np.roll(p, -1, 0)) if closed else zip(p[:-1], p[1:]):
        n = max(1, int(math.ceil(np.linalg.norm(b - a) / step))); out += [a + (b - a) * k / n for k in range(n)]
    return np.array(out if closed else out + [p[-1]])


def grown(p, d):
    """The outline moved outwards by `d`."""
    a, b = p - np.roll(p, 1, 0), np.roll(p, -1, 0) - p
    na, nb = (np.stack([v[:, 1], -v[:, 0]], 1) / np.maximum(np.linalg.norm(v, axis=1), 1e-9)[:, None] for v in (a, b))
    n = na + nb; n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
    return p + n * d / np.clip((n * na).sum(1), .5, 1)[:, None]


def within(p, q):
    """Which of the points `q` lie inside the outline `p`."""
    got = np.zeros(len(q), bool)
    for (x0, y0), (x1, y1) in zip(p, np.roll(p, -1, 0)):
        cross = (y0 > q[:, 1]) != (y1 > q[:, 1])
        got ^= cross & (q[:, 0] < (x1 - x0) * (q[:, 1] - y0) / (y1 - y0 if y1 != y0 else 1e-12) + x0)
    return got


def away(p, q, closed=True):
    """How far each of the points `q` is from the outline `p`, or from an open line."""
    a, b = (p, np.roll(p, -1, 0)) if closed else (p[:-1], p[1:]); ab = b - a; best = np.full(len(q), 1e9)
    for o, d in zip(a, ab):
        t = np.clip(((q - o) @ d) / max(d @ d, 1e-12), 0, 1); best = np.minimum(best, np.linalg.norm(q - o - t[:, None] * d, axis=1))
    return best


def panel(outline, holes, place, into, step=.016, rolls=(), guides=()):
    """
    A pressed panel. `outline` and each hole are flat shapes, `place` lays flat points on the car and `into` is the way
    in from there. The edge of a hole is rolled over a radius `lip` and carried in through `walls`, a list of
    (depth, shrink). `rolls` turn part of the outline under: (from, to, [(x, y, z) per point] per ring). `guides` are lines
    that the mesh has to follow, for a step or a crease.
    Gives the points, the faces and the innermost ring of each hole as lists of point numbers.
    """
    outline = np.asarray(outline, float); flat = [*outline]; cons = [(i, (i + 1) % len(outline)) for i in range(len(outline))]
    lips = []; clear = [(outline, .5)]
    for h in holes:
        line = turned_left(evenly(np.asarray(h['line'], float), h.get('step', step * .8))); lip = h.get('lip', .006); rings = []
        for d in (0., lip * .12, lip * .45, lip):
            ring = grown(line, d) if d else line; a = len(flat); flat += [*ring]; rings.append(a); cons += [(a + i, a + (i + 1) % len(ring)) for i in range(len(ring))]
        lips.append((line, lip, rings, len(line), h)); clear.append((grown(line, lip), .5))
    ways = []
    for g in guides:
        g = evenly(np.asarray(g, float), .009, False); a = len(flat); flat += [*g]; cons += [(a + i, a + i + 1) for i in range(len(g) - 1)]; ways.append(g)
    lo, hi = outline.min(0), outline.max(0); rows = np.arange(lo[1], hi[1], step * .866); grid = np.concatenate([np.stack([np.arange(lo[0] + (k % 2) * step / 2, hi[0], step), np.full(len(np.arange(lo[0] + (k % 2) * step / 2, hi[0], step)), y)], 1) for k, y in enumerate(rows)])
    ok = within(outline, grid)
    for p, k in clear: ok &= away(p, grid) > step * k
    for g in ways: ok &= away(g, grid, False) > step * .45
    for line, lip, *_ in lips: ok &= ~within(grown(line, lip), grid)
    flat = np.concatenate([np.array(flat), grid[ok]]); v, _, f, orig, *_ = delaunay_2d_cdt([Vector(p) for p in flat], cons, [], 0, 1e-7)
    assert len(v) == len(flat), f'panel lines cross: {len(v)} {len(flat)}'
    back = [o[0] for o in orig]; f = np.array([[back[i] for i in t] for t in f]); mid = flat[f].mean(1); good = within(outline, mid)
    for line, *_ in lips: good &= ~within(line, mid)
    f = f[good]; P = np.asarray(place(flat), float); N = np.asarray(into(flat), float)
    sink = np.zeros(len(flat))
    for line, lip, *_ in lips:
        d = away(line, flat); near = d < lip; sink[near] = np.maximum(sink[near], lip - np.sqrt(np.maximum(0, lip ** 2 - (lip - d[near]) ** 2)))
    P = P + N * sink[:, None]; verts = [*P]; faces = [tuple(int(i) for i in t) for t in f]; inner = []
    for line, lip, rings, n, h in lips:
        ring = [rings[0] + i for i in range(n)]; way = np.asarray(h['way'], float) if 'way' in h else None
        base, inward = P[ring], N[ring] if way is None else way; centre = base.mean(0)
        for depth, shrink in h.get('walls', ()):
            a = len(verts); q = base + inward * depth; verts += [*(q + (centre - base) * shrink)]
            new = [a + i for i in range(n)]; faces += [(ring[i], ring[(i + 1) % n], new[(i + 1) % n], new[i]) for i in range(n)]; ring = new
        inner.append(ring)
    for start, end, turns in rolls:
        ring = list(range(start, end + 1))
        for t in turns:
            a = len(verts); verts += [*t]; new = list(range(a, a + len(ring))); faces += [(ring[i + 1], ring[i], new[i], new[i + 1]) for i in range(len(ring) - 1)]; ring = new
    return np.array(verts), faces, inner


def made(name, verts, faces, towards):
    """A mesh whose first face looks along `towards`, and the rest with it."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in verts], [], faces); me.update()
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.faces.ensure_lookup_table()
    vote = sum(f.normal.dot(towards(f.calc_center_median())) * f.calc_area() for f in b.faces[:len(b.faces) // 2])
    if vote < 0: bmesh.ops.reverse_faces(b, faces=b.faces)
    b.to_mesh(me); b.free(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o


def tint(o, colour):
    """Colour a part point by point: `colour` takes an array of points and gives one (r, g, b) for each."""
    me = o.data; li = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', li); c = np.ones((len(li), 4), np.float32)
    c[:, :3] = np.asarray(colour(fitting.points(o)))[li]; me.color_attributes['Col'].data.foreach_set('color', c.ravel())


# --- the shell -------------------------------------------------------------

class Curve:
    """A smooth line seen from above through the edge of the cut. Distance along it is 0 in the middle and grows to the car's left."""
    def __init__(self, chain, heart):
        p = np.array(chain, float)[:, :2]; p = p if p[0][0] < p[-1][0] else p[::-1]
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); k = int(np.argmax(p[:, 0] > 0)); s0 = s[k - 1] + (s[k] - s[k - 1]) * (-p[k - 1, 0]) / (p[k, 0] - p[k - 1, 0])
        self.s, self.p, self.heart = s - s0, p, np.array(heart, float); self.m = np.gradient(p, self.s, axis=0)
    def at(self, u):
        u = np.clip(u, self.s[0], self.s[-1]); i = np.clip(np.searchsorted(self.s, u) - 1, 0, len(self.s) - 2); h = self.s[i + 1] - self.s[i]; t = (u - self.s[i]) / h
        a, b, c, d = 2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, -2 * t ** 3 + 3 * t ** 2, t ** 3 - t ** 2
        return a[:, None] * self.p[i] + (b * h)[:, None] * self.m[i] + c[:, None] * self.p[i + 1] + (d * h)[:, None] * self.m[i + 1]
    def out(self, u):
        e = .035; a, b = self.at(np.clip(u - e, self.s[0], self.s[-1])), self.at(np.clip(u + e, self.s[0], self.s[-1])); t = b - a; n = np.stack([t[:, 1], -t[:, 0]], 1); n /= np.linalg.norm(n, axis=1)[:, None]
        return n * np.sign((n * (self.at(u) - self.heart)).sum(1))[:, None]
    def find(self, want, axis, side):
        """How far along the line reaches a given x or y on one side of the car."""
        u = np.linspace(0, self.s[-1] if side > 0 else self.s[0], 800); return float(u[np.argmin(np.abs(self.at(u)[:, axis] - want))])


def tree(o): return BVHTree.FromPolygons([tuple(v.co) for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])


def cut_below(o, z, where):
    """Take everything below a height off one end of the shell. Gives the points along the new edge, from side to side."""
    b = bmesh.new(); b.from_mesh(o.data); near = [f for f in b.faces if where(f.calc_center_median().y) and min(v.co.z for v in f.verts) < z + .01]
    bmesh.ops.bisect_plane(b, geom=list({g for f in near for g in (f, *f.edges, *f.verts)}), plane_co=(0, 0, z), plane_no=(0, 0, 1), dist=1e-5)
    bmesh.ops.delete(b, geom=[f for f in b.faces if where(f.calc_center_median().y) and f.calc_center_median().z < z], context='FACES')
    bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS')
    edges = {e for e in b.edges if e.is_boundary and all(abs(v.co.z - z) < 2e-4 and where(v.co.y) for v in e.verts)}; runs = []
    while edges:
        e = edges.pop(); run = list(e.verts)
        for end in (0, -1):
            while True:
                n = next((g for g in run[end].link_edges if g in edges), None)
                if not n: break
                edges.discard(n); w = n.other_vert(run[end]); run.insert(0, w) if end == 0 else run.append(w)
        runs.append([v.co.copy() for v in run])
    b.to_mesh(o.data); b.free(); o.data.update()
    return max(runs, key=len)


def skinned(chain, far):
    """The part of the cut that lies on the outside: up to the wheel arch on each side, without the lip that turns in."""
    p = np.array(chain); p = p if p[0, 0] < p[-1, 0] else p[::-1]; left, right = (np.where(p[:, 0] * s > .6)[0] for s in (1, -1))
    a, b = right[np.argmin(np.abs(p[right, 1] - far(p[right, 1])))], left[np.argmin(np.abs(p[left, 1] - far(p[left, 1])))]
    return p[a:b + 1]


def arch(skin, z, y, way, least=.70):
    """Where the flank ends at a wheel arch, going along from `y`."""
    got = y
    for k in range(260):
        h = skin.ray_cast(Vector((2, y + way * k * .002, z)), Vector((-1, 0, 0)))[0]
        if not h or h.x < least: break
        got = y + way * k * .002
    return got


# --- bumpers ---------------------------------------------------------------

def front_bumper(tag, shell, was):
    chain = skinned(cut_below(shell, NOSE, lambda y: y < -1.255), np.max); line = Curve(chain, (0, -1.1)); u0, u1 = line.s[0], line.s[-1]
    # The old nose leaned out a little below the cut. Carry on the same way.
    us = np.linspace(0, u1, 40); at, out = line.at(us), line.out(us); lean = []
    for p, n in zip(at, out):
        h = was.ray_cast(Vector((*(p + n * .3), .462)), Vector((*-n, 0)))[0]; lean.append((Vector((h.x, h.y)) - Vector(p)).dot(Vector(n)) if h else np.nan)
    lean = np.array(lean); bad = ~((lean > 0) & (lean < .045)); lean[bad] = np.interp(us[bad], us[~bad], lean[~bad])
    for _ in range(6): lean = np.convolve(np.pad(lean, 1, 'edge'), (.25, .5, .25), 'valid')
    corner = line.find(.47, 0, 1)                                        # where the deep corners begin
    crease = lambda a: np.interp(a, (corner, corner + .16, corner + .40, u1), (.235, .265, .375, .475))
    def off(u, z):
        a = np.abs(u); d = np.interp(a, us, lean) * np.interp(z, (.40, .46, .48, .50, .515, .53), (1., 1., .94, .83, .55, 0.))
        middle = 1 - ease((a - corner + .035) / .03); d += middle * (.030 * ease((.212 - z) / .035) - .006 * ease((z - .40) / .03) * ease((.47 - z) / .03))
        # The corners sweep down and out from a crease that climbs to the wheel arch.
        t = np.clip((crease(a) - z) / (crease(a) - .118), 0, 1); reach = np.interp(a, (corner - .005, corner + .02, corner + .28, u1), (0., .078, .082, .052))
        return d + reach * t ** 1.45 * ease((a - corner + .022) / .024)
    low = lambda u: np.interp(np.abs(u), (corner - .02, corner + .012, corner + .30, u1), (.160, .116, .120, .138))
    def place(q): return np.column_stack([line.at(q[:, 0]) + line.out(q[:, 0]) * off(q[:, 0], q[:, 1])[:, None], q[:, 1]])
    def into(q): return np.column_stack([-line.out(q[:, 0]), np.zeros(len(q))])

    edge = []
    for s, u_end in ((1, u1), (-1, u0)):
        corner_y = line.at(np.array([u_end]))[0, 1]; zs = np.linspace(NOSE, .138, 26)[1:]; ys = np.array([arch(was, max(z, .17), -1.685, 1) for z in zs]); shift = corner_y - arch(was, NOSE, -1.685, 1)
        ys = np.minimum.accumulate(ys + shift * np.linspace(1, .2, len(zs))); ys = np.convolve(np.pad(ys, 2, 'edge'), [.2] * 5, 'valid'); edge.append([(line.find(y, 1, s), z) for y, z in zip(ys, zs)])
    top = [(float(u), NOSE) for u in line.s][::-1]                       # from the left arch to the right
    foot_r, foot_l = edge[1][-1][0], edge[0][-1][0]; lows = np.linspace(foot_r, foot_l, 150)[1:-1]
    for c in (-corner, corner): lows = np.sort(np.concatenate([lows[np.abs(lows - c) > .03], np.linspace(c - .028, c + .028, 15)]))
    outline = np.array(top + edge[1] + [(u, float(low(u))) for u in lows] + edge[0][::-1]); n0 = len(top) - 1; n1 = n0 + len(edge[1]); n2 = n1 + len(lows) + 1; total = len(outline)

    X = lambda x: line.find(x, 0, 1 if x >= 0 else -1); Y = lambda y, s: line.find(y, 1, s); holes = []
    holes.append(dict(line=rounded([(X(-.385), .214), (X(.385), .214), (X(.408), .424), (X(-.408), .424)], (.034, .034, .045, .045)), lip=.012, walls=((.02, 0), (.055, .01), (.10, .02)), way=(0, 1, 0)))
    for s in (1, -1):
        holes.append(dict(line=rounded([(X(s * .515), .300), (X(s * .690), .318), (X(s * .705), .462), (X(s * .525), .470)], (.030, .040, .035, .030)), lip=.010, walls=((.015, .02), (.06, .10), (.085, .16)), way=(-s * .25, .97, 0)))
        holes.append(dict(line=rounded([(Y(-1.845, s), .168), (Y(-1.712, s), .176), (Y(-1.706, s), .352)], (.010, .012, .012), 5), lip=.005, step=.010, walls=((.01, .03), (.05, .08))))
    far_in = lambda q, d, drop: [(*(p[:2] + n[:2] * d), p[2] + drop) for p, n in zip(place(q), into(q))]
    under = outline[n0:total]; under = np.concatenate([under, outline[:1]]); ring = list(range(n0, total)) + [0]
    steps = [[(s * (corner + d), float(low(corner + d)) + .010), (s * (corner + d), .268)] for s in (1, -1) for d in (-.0225, -.014, -.0055, .003)]
    v, f, inner = panel(outline, holes, place, into, .0165, guides=steps)
    # Turn the arches and the bottom edge under.
    last = ring; flatq = outline[ring]
    for d, drop in ((.004, -.003), (.030, -.001)):
        a = len(v); v = np.concatenate([v, np.array(far_in(flatq, d, drop))]); new = list(range(a, a + len(ring))); f += [(last[i + 1], last[i], new[i], new[i + 1]) for i in range(len(ring) - 1)]; last = new
    o = made('front bumper', v, f, lambda c: Vector((c.x, c.y + 1.1, 0)))
    parts = []
    def add(m, opt, role='solid'): tag(m, role, 'body', dict(opt)); parts.append(m); return m
    for k, r in enumerate(inner):
        if k: add(mesh('dark', v[r] + np.array((0, .001, 0)), [tuple(range(len(r)))]), DARK)
    # A tray closes the bumper from below.
    q = np.array([(u, .0) for u in np.linspace(foot_r, foot_l, 60)]); rim = [(*(line.at(np.array([u]))[0] - line.out(np.array([u]))[0] * .015), float(low(u)) + .012) for u, _ in q]
    add(mesh('tray', rim, [tuple(range(len(rim)))]), DARK)
    # Cooler: end tanks, and a core of bars with fins between.
    y = -2.085; z0, z1, w = .214, .426, .345
    add(block(-w, w, y, y + .045, z0, z1, .002), dict(color=(.10, .10, .105), rough=.6, metal=.8))
    for k in range(11): z = z0 + .010 + (z1 - z0 - .02) * k / 10; add(bar((-w, y - .002, z), (w, y - .002, z), .0052, 6), dict(color=(.48, .49, .51), rough=.32, metal=.95))
    for k in range(58): x = -w + 2 * w * (k + .5) / 58; add(plate([(y - .001, z0 + .006), (y + .004, z0 + .006), (y + .004, z1 - .006), (y - .001, z1 - .006)], x - .0008, x + .0008), dict(color=(.30, .31, .33), rough=.45, metal=.9))
    for s in (-1, 1): add(loft('tank', [[(s * (w + d), y + a, z) for a, z in ((-.012, z0 - .004 + c), (.05, z0 + c), (.05, z1 - c), (-.012, z1 + .004 - c), (-.026, z1 - .03 - c), (-.026, z0 + .03 + c))] for d, c in ((-.002, 0), (.030, .004), (.062, .030), (.072, .050))]), dict(color=(.42, .43, .45), rough=.38, metal=.9))
    # Fog lamps, set to the inside of their openings.
    for s in (-1, 1):
        c = Vector((s * .600, line.at(np.array([X(s * .6)]))[0, 1] + .026, .392)); add(bar(c + Vector((0, .05, 0)), c, .040, 22, .043), dict(color=(.03, .03, .033), rough=.4, metal=.3)); add(bar(c, c + Vector((0, -.004, 0)), .041, 24, .038), CHROME)
        add(bar(c + Vector((0, -.004, 0)), c + Vector((0, -.0075, 0)), .0345, 24, .030), dict(color=(.62, .60, .34)), 'headlight')
    # Amber markers on the flanks.
    for s in (-1, 1):
        mid = np.array((Y(-1.775, s), .463)); ring = lambda k: place(mid + k * np.array([(.046 * abs(math.cos(t)) ** .8 * np.sign(math.cos(t)), .017 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 28, endpoint=False)])); n = np.array([*line.out(mid[:1])[0], 0])
        rings = [ring(1.0), ring(1.0) + n * .004, ring(.86) + n * .007, ring(.45) + n * .0085]; vv = np.concatenate(rings); add(mesh('marker', vv, [(j * 28 + i, j * 28 + (i + 1) % 28, (j + 1) * 28 + (i + 1) % 28, (j + 1) * 28 + i) for j in range(3) for i in range(28)] + [tuple(range(84, 112))]), dict(color=(.80, .15, .012), rough=.14, metal=0))
        add(mesh('marker seat', ring(1.13) + n * .0008, [tuple(range(28))]), DARK)
    return o, parts


def rear_bumper(tag, shell, was):
    chain = skinned(cut_below(shell, TAIL, lambda y: y > 1.255), np.min); line = Curve(chain, (0, 1.1)); u0, u1 = line.s[0], line.s[-1]
    us = np.linspace(0, u1, 40); at, out = line.at(us), line.out(us); rows = []
    for z in (.50, .40):
        lean = []
        for p, n in zip(at, out):
            h = was.ray_cast(Vector((*(p + n * .3), z)), Vector((*-n, 0)))[0]; lean.append((Vector((h.x, h.y)) - Vector(p)).dot(Vector(n)) if h else np.nan)
        lean = np.array(lean); bad = ~(np.abs(lean) < .03); lean[bad] = np.interp(us[bad], us[~bad], lean[~bad])
        for _ in range(8): lean = np.convolve(np.pad(lean, 1, 'edge'), (.25, .5, .25), 'valid')
        rows.append(lean)
    spat = line.find(.635, 0, 1); pipe_x = .48
    def off(u, z):
        a = np.abs(u); r = [np.interp(a, us, q) for q in rows]; t = np.clip((TAIL - z) / .125, 0, 1); d = r[0] * (2 * t - t * t); d = np.where(z < .50, r[0] + (r[1] - r[0]) * ease((.50 - z) / .10), d)
        side = ease((a - spat + .012) / .014); d -= (1 - side) * .030 * ease((.335 - z) / .15)
        # Spats wrap the corners and stand proud of them.
        return d + side * (.027 * ease((.372 - z) / .013) - .010 * ease((z - .135) / .22) * (z < .372) + .010 * ease((.20 - z) / .05))
    def low(u):
        x = line.at(np.atleast_1d(u))[:, 0]; a = np.abs(u); z = np.interp(a, (spat - .014, spat + .004, u1), (.218, .150, .150)); ring = .084 ** 2 - (x - pipe_x) ** 2; return np.where(ring > 0, np.maximum(z, .224 + np.sqrt(np.maximum(0, ring))), z)
    def place(q): return np.column_stack([line.at(q[:, 0]) + line.out(q[:, 0]) * off(q[:, 0], q[:, 1])[:, None], q[:, 1]])
    def into(q): return np.column_stack([-line.out(q[:, 0]), np.zeros(len(q))])
    edge = []
    for s, u_end in ((1, u1), (-1, u0)):
        corner_y = line.at(np.array([u_end]))[0, 1]; zs = np.linspace(TAIL, .150, 30)[1:]; ys = np.array([arch(was, max(z, .33), 1.78, -1) for z in zs]); shift = corner_y - arch(was, TAIL, 1.78, -1)
        ys = np.maximum.accumulate(ys + shift * np.linspace(1, .2, len(zs))); ys = np.convolve(np.pad(ys, 2, 'edge'), [.2] * 5, 'valid'); edge.append([(line.find(y, 1, s), z) for y, z in zip(ys, zs)])
    top = [(float(u), TAIL) for u in line.s][::-1]; foot_r, foot_l = edge[1][-1][0], edge[0][-1][0]; lows = np.linspace(foot_r, foot_l, 130)[1:-1]
    for c in (-spat, spat): lows = np.sort(np.concatenate([lows[np.abs(lows - c) > .02], np.linspace(c - .018, c + .018, 11)]))
    px = line.find(pipe_x, 0, 1); lows = np.sort(np.concatenate([lows[np.abs(lows - px) > .092], px + np.linspace(-.09, .09, 31)]))
    outline = np.array(top + edge[1] + [(u, float(low(u)[0])) for u in lows] + edge[0][::-1]); n0 = len(top) - 1; total = len(outline)
    X = lambda x: line.find(x, 0, 1 if x >= 0 else -1); Y = lambda y, s: line.find(y, 1, s); holes = []
    holes.append(dict(line=rounded([(X(-.345), .415), (X(.345), .415), (X(.385), .600), (X(-.385), .600)], (.05, .05, .035, .035)), lip=.012, walls=((.012, .01), (.026, .03)), way=(0, -1, 0)))
    for s in (1, -1):
        c = X(s * .545); holes.append(dict(line=np.array([(c + .040 * math.cos(t), .540 + .040 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 28, endpoint=False)]), lip=.006, walls=((.008, 0), (.022, .06))))
        holes.append(dict(line=rounded([(Y(1.765, s), .215), (Y(1.895, s), .215), (Y(1.895, s), .318), (Y(1.765, s), .318)], .014, 5), lip=.006, step=.011, walls=((.01, .02), (.032, .05))))
    steps = [[(s * (spat + d), float(low(s * (spat + d))[0]) + .010), (s * (spat + d), .356)] for s in (1, -1) for d in (-.0125, -.0055, .0025)]
    for s, e in ((1, edge[0]), (-1, edge[1])):
        for z in (.3585, .3655, .3725): steps.append([(s * (spat + .010), z), (float(np.interp(-z, [-q[1] for q in e], [q[0] for q in e])) - s * .012, z)])
    v, f, inner = panel(outline, holes, place, into, .0165, guides=steps)
    ring = list(range(n0, total)) + [0]; flatq = outline[ring]; last = ring
    for d, drop in ((.004, -.003), (.030, -.001)):
        q = place(flatq) + into(flatq) * d + np.array((0, 0, drop)); a = len(v); v = np.concatenate([v, q]); new = list(range(a, a + len(ring))); f += [(last[i + 1], last[i], new[i], new[i + 1]) for i in range(len(ring) - 1)]; last = new
    # The well for the number plate is part of the bumper.
    f.append(tuple(inner[0])); o = made('rear bumper', v, f, lambda c: Vector((c.x, c.y - 1.1, 0))); parts = []
    def add(m, opt, role='solid'): tag(m, role, 'body', dict(opt)); parts.append(m); return m
    for k in (2, 4): add(mesh('dark', v[inner[k]], [tuple(range(len(inner[k])))]), DARK)
    # Round reversing lamps.
    for k, s in ((1, 1), (3, -1)):
        r = v[inner[k]]; c = r.mean(0); n = np.array([*line.out(np.array([X(s * .545)]))[0], 0]); add(mesh('bowl', r, [tuple(range(len(r)))]), dict(color=(.30, .31, .33), rough=.2, metal=1)); add(bar(c + n * .001, c + n * .012, .032, 24, .027), {}, 'reverse')
    add(mesh('tray', [(*(line.at(np.array([u]))[0] - line.out(np.array([u]))[0] * .035), float(low(u)[0]) + .014) for u in np.linspace(foot_r, foot_l, 90)], [tuple(range(90))]), DARK)
    # One wide pipe with a rolled end.
    turn = np.linspace(0, 2 * math.pi, 32, endpoint=False); prof = ((1.86, .040), (1.90, .056), (2.128, .057), (2.142, .0600), (2.150, .0575), (2.146, .0525), (2.06, .050), (1.95, .046)); vv = [(pipe_x + r * math.cos(t), y, .218 + r * math.sin(t)) for y, r in prof for t in turn]
    add(mesh('tip', vv, [(j * 32 + i, j * 32 + (i + 1) % 32, (j + 1) * 32 + (i + 1) % 32, (j + 1) * 32 + i) for j in range(len(prof) - 1) for i in range(32)]), dict(CHROME, rough=.16)); add(bar((pipe_x, 1.955, .218), (pipe_x, 1.95, .218), .047, 24), DARK)
    return o, parts, v[inner[0]][:, 1].mean()


# --- flanks ----------------------------------------------------------------

def skirts(tag, was):
    """Flared skirts, each rising into a hollowed block ahead of the back wheel."""
    parts = []
    for s in (1, -1):
        ys = np.linspace(-.90, .90, 61); flank = np.array([max((lambda h: h.x if h and h.x > .7 else 0)(was.ray_cast(Vector((2, float(y), z)), Vector((-1, 0, 0)))[0]) for z in (.28, .30, .32, .345)) for y in ys]); good = flank > 0; flank = np.interp(ys, ys[good], flank[good])
        flank = np.max([np.roll(np.pad(flank, 3, 'edge'), k) for k in range(-3, 4)], 0)[3:-3]; flank = np.convolve(np.pad(flank, 3, 'edge'), [1 / 7] * 7, 'valid')
        top = lambda y: np.interp(y, (-.9, .44, .60, .95), (.302, .302, .505, .505)) - .012 * np.exp(-((y - .44) / .05) ** 2)
        def off(q):
            d = top(q[:, 0]) - q[:, 1]; rise = ease((q[:, 0] - .42) / .16); return .004 + .038 * ease((d - .006) / .070) * (1 - rise) + rise * (.036 * ease(d / .030)) + .008 * ease((.20 - q[:, 1]) / .05)
        def place(q): return np.column_stack([s * (np.interp(q[:, 0], ys, flank) + off(q)), q[:, 0], q[:, 1]])
        def into(q): return np.tile((-s * 1., 0., 0.), (len(q), 1))
        zs = np.linspace(.138, .302, 9); ahead = max(arch(was, z, -.5, -1) for z in (.20, .25, .30)); front = [(ahead + .030 * (.302 - float(z)) / .164, float(z)) for z in zs]; zr = np.linspace(.505, .138, 20); back = [(arch(was, max(float(z), .18), .5, 1) + .004, float(z)) for z in zr]
        ridge = [(float(y), float(top(y))) for y in np.linspace(front[-1][0], back[0][0], 90)[1:-1]]; floor = [(float(y), .138) for y in np.linspace(back[-1][0], front[0][0], 90)[1:-1]]
        outline = np.array(front + ridge + back + floor)[::-1]; hollow = dict(line=rounded([(.565, .262), (.800, .262), (.815, .452), (.650, .452)], (.030, .035, .030, .030)), lip=.009, walls=((.012, .02), (.034, .06)))
        v, f, inner = panel(outline, [hollow], place, into, .0165); f.append(tuple(inner[0]))
        # The edge turns in all the way round, so the skirt sits on the body like a bolted panel.
        ring = [*range(len(outline)), 0]; last = ring
        for d, drop in ((.004, -.003), (.075, -.001)):
            q = place(outline[ring]); q[:, 0] -= s * d; q[:, 2] += drop * (q[:, 2] < .16); a = len(v); v = np.concatenate([v, q]); new = list(range(a, a + len(ring))); f += [(last[i + 1], last[i], new[i], new[i + 1]) for i in range(len(ring) - 1)]; last = new
        o = made('skirt', v, f, lambda c, s=s: Vector((s, 0, 0))); tag(o, 'paint', 'body', dict(weight=2)); parts.append(o)
    return parts


def scoop(tag, was):
    """A wide scoop in the body colour that grows out of the roof behind the windscreen."""
    y0, y1 = -.172, .56; wide = lambda y: np.interp(y, (y0, 0, .25, y1), (.232, .222, .190, .135)); rows, cols = 34, 45; verts = []
    roof = lambda x, y: (lambda h: h.z if h else 1.2)(was.ray_cast(Vector((x, y, 3)), Vector((0, 0, -1)))[0])
    def crest(u, y):
        t = (y - y0) / (y1 - y0); side = np.clip(1 - np.abs(u) ** 7, 0, 1) ** .6; return (.056 * (1 - ease(t * 1.02)) ** .85 + .002) * side
    ys = y0 + (y1 - y0) * np.linspace(0, 1, rows) ** 1.25; us = np.sin(np.linspace(-1, 1, cols) * math.pi / 2)
    for y in ys:
        for u in us: x = u * wide(y); verts.append((x, y, roof(x, y) - .004 * abs(u) ** 20 + crest(u, y)))
    faces = [(j * cols + i, j * cols + i + 1, (j + 1) * cols + i + 1, (j + 1) * cols + i) for j in range(rows - 1) for i in range(cols - 1)]
    # The front edge rolls over and goes back in as a mouth.
    for dy, dz in ((-.004, -.0035), (-.003, -.0085), (.004, -.0115), (.055, -.0125)):
        a = len(verts) - (cols if len(verts) > rows * cols else len(verts)); new = len(verts)
        for i, u in enumerate(us): x = u * wide(y0) * (1 - .02 * (dy > 0)); z = roof(x, y0) + crest(u, y0); verts.append((x, y0 + dy, max(z + dz * min(1, crest(u, y0) / .03), roof(x, y0) - .004)))
        faces += [(a + i + 1, a + i, new + i, new + i + 1) for i in range(cols - 1)]
    o = made('scoop', verts, faces, lambda c: Vector((0, -.15, 1))); tag(o, 'paint', 'body', dict(weight=3)); parts = [o]
    back = [(u * wide(y0) * .97, y0 + .050, z) for u in us[2:-2] for z in (roof(u * wide(y0), y0 + .05) - .004, roof(u * wide(y0), y0) + crest(u, y0) - .010)]; m = mesh('mouth', back, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(len(us) - 5)]); tag(m, 'solid', 'body', dict(DARK)); parts.append(m)
    flo = [(u * wide(y0) * .97, y, roof(u * wide(y0), y) + .0015) for y in (y0 + .006, y0 + .051) for u in us]; m = mesh('mouth floor', flo, [(i, i + 1, cols + i + 1, cols + i) for i in range(cols - 1)]); tag(m, 'solid', 'body', dict(GLOSS)); parts.append(m)
    return parts


# --- lamps -----------------------------------------------------------------

def opening(shell, lo, hi):
    """The edge of a hole in the shell that lies between two corners, as a closed line of points."""
    b = bmesh.new(); b.from_mesh(shell.data); edges = {e for e in b.edges if e.is_boundary and all(all(lo[i] <= v.co[i] <= hi[i] for i in range(3)) for v in e.verts)}; loops = []
    while edges:
        e = edges.pop(); run = list(e.verts)
        while True:
            n = next((g for g in run[-1].link_edges if g in edges), None)
            if not n: break
            edges.discard(n); run.append(n.other_vert(run[-1]))
        loops.append(np.array([v.co for v in run]))
    b.free(); return max(loops, key=len)


def tail_lamps(tag, shell):
    """One band of red plastic right across the tail: a lamp at each end and a darker panel between them."""
    loop = opening(shell, (-.80, 1.70, .735), (.80, 2.06, .895)); parts = []
    def add(m, opt, role='solid'): tag(m, role, 'body', dict(opt)); parts.append(m); return m
    tip = np.abs(loop[:, 0]).max(); xs = np.linspace(0, tip - .003, 120); level = {}
    q = np.concatenate([loop, loop[:1]]); cut = {}
    for x in xs:
        got = []
        for s in (1, -1):
            for a, b in zip(q[:-1], q[1:]):
                if (a[0] - s * x) * (b[0] - s * x) <= 0 and a[0] != b[0]: t = (s * x - a[0]) / (b[0] - a[0]); got.append(a + (b - a) * t)
        got = np.array(got); mid = (got[:, 2].min() + got[:, 2].max()) / 2; level[x] = [got[got[:, 2] <= mid][:, 1:].mean(0), got[got[:, 2] >= mid][:, 1:].mean(0)]
    low, high = (np.array([level[x][k] for x in xs]) for k in (0, 1)); mean = (low[:, 0] + high[:, 0]) / 2; slope = np.gradient(mean, xs)
    def spot(x, t, sink):
        """`t` runs from the bottom edge of the opening to its top."""
        a = np.abs(x); y = np.interp(a, xs, low[:, 0]) * (1 - t) + np.interp(a, xs, high[:, 0]) * t; z = np.interp(a, xs, low[:, 1]) * (1 - t) + np.interp(a, xs, high[:, 1]) * t
        k = np.interp(a, xs, slope); n = np.stack([-k * np.sign(x), np.ones_like(a)], 1) / np.hypot(k, 1)[:, None]; return np.stack([x - n[:, 0] * sink, y - n[:, 1] * sink, z], 1)
    def patch(x0, x1, t0, t1, sink, nx, nz, bow=.003):
        """`bow` rounds the edges over. Insets are kept in metres, so the gap is the same all the way along."""
        u = np.linspace(x0, x1, nx); w = np.linspace(0, 1, nz); rows = []
        for k in w:
            tall = np.maximum(np.interp(np.abs(u), xs, high[:, 1] - low[:, 1]), .004); gap = np.minimum(.0045 / tall, .45); a, b = np.maximum(t0, gap), np.minimum(t1, 1 - gap); t = a + (b - a) * k
            edge = np.minimum(np.minimum(np.abs(u - x0), np.abs(u - x1)), np.minimum(k, 1 - k) * (b - a) * tall); rows.append(spot(u, t, sink + bow * (1 - np.clip(edge / .008, 0, 1)) ** 2))
        v = np.concatenate(rows); return made('pane', v, [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(nz - 1) for i in range(nx - 1)], lambda c: Vector((c.x * .6, 1, 0)))
    # A black well behind it all, closed round the edge.
    add(patch(-tip + .004, tip - .004, 0, 1, .020, 90, 5, 0), DARK)
    well = np.concatenate([loop, loop - np.stack([np.zeros(len(loop)), np.ones(len(loop)), np.zeros(len(loop))], 1) * .03]); n = len(loop); add(mesh('well', well, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]), GLOSS)
    glow = lambda p, spots, base: np.stack([np.clip(base + sum(k * np.exp(-((np.abs(p[:, 0]) - x) / a) ** 2 - ((p[:, 2] - z) / b) ** 2) for x, z, a, b, k in spots), 0, .95), np.full(len(p), .0), np.full(len(p), .004)], 1)
    for s in (-1, 1):
        a, b = sorted((s * .318, s * (tip - .010))); o = add(patch(a, b, 0, 1, .001, 64, 17), dict(rough=.1), 'taillight'); tint(o, lambda p: glow(p, ((.395, .818, .050, .030, .9), (.600, .806, .075, .024, .9)), .030))
        # The indicator stands in the lower half, an unlit amber block.
        a, b = sorted((s * .475, s * .640)); add(patch(a, b, .07, .43, -.0012, 26, 9, .002), dict(color=AMBER), 'headlight')
    o = add(patch(-.309, .309, 0, 1, .001, 60, 13), {}, 'taillight'); tint(o, lambda p: np.tile((.020, .0005, .001), (len(p), 1)))
    return parts


def head_lamps(tag, body):
    """Behind each clear cover: a dark surround, a bright reflector with two round lamps, and an amber end."""
    gone, parts = [], []
    def add(m, opt, role='solid'): tag(m, role, 'body', dict(opt)); parts.append(m); return m
    for o in [o for o in body if o['role'] == 'lens' and fitting.points(o)[:, 1].mean() < -1.5]:
        p = fitting.points(o); s = 1 if p[:, 0].mean() > 0 else -1; skin = tree(o)
        def face(x, z): h = skin.ray_cast(Vector((x, -4, z)), Vector((0, 1, 0)))[0]; return h.y if h else None
        loop = opening(o, (-9, -9, -9), (9, 9, 9)); loop = loop[:-1] if np.linalg.norm(loop[0] - loop[-1]) < 1e-6 else loop; n = len(loop); c = loop.mean(0)
        inner = c + (loop - c) * (.95, .95, .90) + (0, .012, 0); deep = c + (loop - c) * (.90, .90, .82) + (0, .055, 0)
        add(mesh('bezel', np.concatenate([loop + (0, .002, 0), inner, deep]), [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(2) for i in range(n)]), dict(color=(.020, .020, .023), rough=.3, metal=.4))
        # The reflector is the cover's own shape pushed back, so nothing pokes through.
        back = o.copy(); back.data = o.data.copy(); bpy.context.collection.objects.link(back); q = (p - c) * (.91, .91, .84) + c + (0, .050, 0); back.data.vertices.foreach_set('co', q.astype(np.float32).ravel()); add(back, dict(color=(.46, .47, .50), rough=.20, metal=1.0))
        hinge = s * .688; end = back.copy(); end.data = back.data.copy(); bpy.context.collection.objects.link(end)
        for m, keep in ((back, lambda x: x * s < hinge * s), (end, lambda x: x * s >= hinge * s)):
            b = bmesh.new(); b.from_mesh(m.data); bmesh.ops.bisect_plane(b, geom=[*b.verts, *b.edges, *b.faces], plane_co=(hinge, 0, 0), plane_no=(1, 0, 0), dist=1e-5)
            bmesh.ops.delete(b, geom=[f for f in b.faces if not keep(f.calc_center_median().x)], context='FACES'); b.to_mesh(m.data); b.free()
        tag(back, 'solid', 'body', dict(color=(.46, .47, .50), rough=.20, metal=1.0)); add(end, dict(color=(.85, .20, .012), rough=.22, metal=.25))
        for x, r in ((.455, .040), (.575, .043)):
            zs = [z for z in np.linspace(p[:, 2].min(), p[:, 2].max(), 60) if face(s * x, z) is not None]
            if not zs: continue
            z = (min(zs) + max(zs)) / 2; r = min(r, (max(zs) - min(zs)) * .46); y = max(face(s * x + dx * r, z) or -9 for dx in (-.9, 0, .9)) + .018
            ring = lambda q, d, n=30: [(s * x + q * math.cos(a), y + d, z + q * math.sin(a)) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]
            def turned(rings, role, opt, cap=False): m = len(rings[0]); add(mesh('lamp', [v for g in rings for v in g], [(j * m + a, j * m + (a + 1) % m, (j + 1) * m + (a + 1) % m, (j + 1) * m + a) for j in range(len(rings) - 1) for a in range(m)] + ([tuple(range((len(rings) - 1) * m, len(rings) * m))] if cap else [])), opt, role)
            turned([ring(r * 1.10, .020), ring(r * 1.08, .000), ring(r, -.003), ring(r * .94, .004), ring(r * .72, r * .40), ring(r * .45, r * .60)], 'solid', CHROME)
            turned([ring(r * .52, r * .56), ring(r * .46, r * .34), ring(r * .30, r * .24), ring(r * .05, r * .20)], 'headlight', dict(color=(1, 1, 1)), True)
            turned([ring(r * .93, .0045, 40), ring(r * .80, r * .22, 40)], 'headlight', dict(color=(.52, .54, .58)))
    return parts


# --- on top, outside and inside --------------------------------------------

def double_wing(tag, deck, half=.725):
    """Two blades between tall end plates, on a pair of open frames. `deck` gives the height of the boot lid."""
    parts = []; y = 1.815
    def add(o, opt): tag(o, 'solid', 'body', dict(opt)); parts.append(o)
    add(kit.blade(half, y, 1.108, .235, tilt=.10, thick=.022, camber=.016, steps=20), dict(BLADE, weight=3)); add(kit.blade(half, y + .175, 1.202, .135, tilt=.30, thick=.022, camber=.012, steps=20), dict(BLADE, weight=3))
    shape = rounded([(y - .035, 1.025), (y + .255, 1.045), (y + .345, 1.130), (y + .355, 1.285), (y + .225, 1.285), (y - .030, 1.155)], (.03, .05, .05, .035, .06, .05), 5)
    for s in (-1, 1):
        add(plate([tuple(p) for p in shape], s * half, s * (half + .007)), dict(CARBON, weight=3))
        for a, b in ((y + .05, 1.105), (y + .17, 1.120), (y + .235, 1.230)): add(bar((s * (half + .006), a, b), (s * (half + .012), a, b), .0075, 10), dict(CHROME, weight=2))
        word = bpy.data.curves.new('plate', 'FONT'); word.body = 'APEX'; word.size = .072; word.shear = .25; word.align_x = word.align_y = 'CENTER'; t = bpy.data.objects.new('plate', word); bpy.context.collection.objects.link(t)
        bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t)
        add(made('word', [(s * (half + .0078), y + .215 + s * v.co.x, 1.160 + v.co.y) for v in me.vertices], [tuple(p.vertices) for p in me.polygons], lambda c, s=s: Vector((s, 0, 0))), dict(color=(.72, .73, .74), rough=.5, metal=0, weight=3))
        # A frame of flat bars: two legs, a foot, a head and a brace between them.
        x = s * .335; foot = [(1.765, deck(x, 1.765)), (1.945, deck(x, 1.945))]; head = [(1.845, 1.098), (1.955, 1.106)]
        def strut(a, b, w=.012):
            a, b = np.array(a), np.array(b); d = (b - a) / np.linalg.norm(b - a); n = np.array((-d[1], d[0])) * w; add(plate([tuple(a - n), tuple(b - n), tuple(b + n), tuple(a + n)], x - .004, x + .004), dict(BLADE, weight=3))
        strut(foot[0], head[0]); strut(foot[1], head[1]); strut((foot[0][0] + .03, foot[0][1] + .062), (foot[1][0] - .002, foot[1][1] + .055), .008); strut((foot[0][0] + .03, foot[0][1] + .062), head[1], .007); strut(foot[1], (foot[0][0] + .034, foot[0][1] + .066), .007); strut((head[0][0] - .016, head[0][1]), (head[1][0] + .016, head[1][1]), .010)
        for a, b in foot: add(block(x - .026, x + .026, a - .024, a + .024, b - .012, b + .007, .003), dict(BLADE, weight=2)); add(bar((x + .014, a, b + .005), (x + .014, a, b + .013), .006, 6), CHROME); add(bar((x - .014, a, b + .005), (x - .014, a, b + .013), .006, 6), CHROME)
    return parts


def seven_spoke(tag, rim, half, count=7):
    """A cast wheel with seven flat spokes that widen into the rim. +X is the outside. Made as one face with seven windows in it."""
    parts = []; R = rim * .935; ri, ro = rim * .345, rim * .885; half_width = lambda r: np.interp(r / rim, (.34, .45, .62, .76, .84, .89), (.0235, .0170, .0148, .0162, .0210, .0310)) * rim / .255
    def add(o, opt): tag(o, 'solid', 'wheel', dict(opt)); parts.append(o)
    windows = []
    for k in range(count):
        a0, a1 = 2 * math.pi * k / count, 2 * math.pi * (k + 1) / count; rs = np.linspace(ri, ro, 14); up = [(r, a0 + math.asin(half_width(r) / r)) for r in rs]; down = [(r, a1 - math.asin(half_width(r) / r)) for r in rs[::-1]]
        span = np.linspace(up[-1][1], down[0][1], 12)[1:-1]; root = np.linspace(down[-1][1], up[0][1], 6)[1:-1]; line = np.array([(r * math.cos(a), r * math.sin(a)) for r, a in up + [(ro, a) for a in span] + down + [(ri, a) for a in root]])
        # Soften the corners.
        line = evenly(line, .006)
        for _ in range(10): line = (np.roll(line, 1, 0) + 2 * line + np.roll(line, -1, 0)) / 4
        windows.append(dict(line=line, lip=.0045, step=.0075, walls=((.012, .012), (.030, .035))))
    studs = [dict(line=np.array([(.0125 * math.cos(t) + .057 * math.cos(a), .0125 * math.sin(t) + .057 * math.sin(a)) for t in np.linspace(0, 2 * math.pi, 14, endpoint=False)]), lip=.0022, step=.01, walls=((.014, .02),)) for a in [2 * math.pi * (k + .5) / 5 for k in range(5)]]
    edge = np.array([(R * math.cos(t), R * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 112, endpoint=False)])
    def place(q):
        r = np.hypot(q[:, 0], q[:, 1]) / R; x = half * (.50 + .27 * r ** 1.7); x = x - .006 * ease((.19 - r) / .05); return np.column_stack([x, q])
    v, f, inner = panel(edge, windows + studs, place, lambda q: np.tile((-1., 0., 0.), (len(q), 1)), .0105); f += [tuple(r) for r in inner[count:]]; add(made('face', v, f, lambda c: Vector((1, 0, 0))), dict(SILVER, weight=6))
    n = 112; x0 = half * .77; prof = ((x0, R), (x0 + .002, R + .002), (half * .80, rim * .952), (half * .80, rim * .958)); ring = lambda line: ([(x, r * math.cos(t), r * math.sin(t)) for x, r in line for t in np.linspace(0, 2 * math.pi, n, endpoint=False)], [(j * n + a, j * n + (a + 1) % n, (j + 1) * n + (a + 1) % n, (j + 1) * n + a) for j in range(len(line) - 1) for a in range(n)])
    add(mesh('step', *ring(prof)), dict(SILVER, weight=5)); add(mesh('barrel', *ring(((half * .74, R - .001), (half * .40, rim * .90), (-half * .55, rim * .87), (-half * .86, rim * .90), (-half * .90, rim * .985)))), dict(color=(.34, .35, .37), rough=.34, metal=1.0, weight=2))
    # The cap in the middle, with a dark face.
    hub = half * .50; add(bar((hub - .012, 0, 0), (hub + .002, 0, 0), .0325, 30, .0305), SILVER); add(bar((hub + .002, 0, 0), (hub + .0035, 0, 0), .0245, 26, .0235), GLOSS)
    for k in range(3): a = 2 * math.pi * k / 3 + math.pi / 2; c, s = math.cos(a), math.sin(a); add(mesh('mark', [(hub + .0042, r * c - u * s, r * s + u * c) for r, u in ((.0045, .0030), (.0110, .0052), (.0190, .0105), (.0130, .0010), (.0045, -.0030))], [(0, 1, 2, 3, 4)]), CHROME)
    for k in range(5): a = 2 * math.pi * (k + .5) / 5; c, s = .057 * math.cos(a), .057 * math.sin(a); add(bar((half * .50 - .016, c, s), (half * .50 - .002, c, s), .0088, 6, .0078), dict(color=(.25, .26, .28), rough=.3, metal=1))
    return parts


def cage(tag, was, seat):
    """A hoop behind the seats with a brace and a shoulder bar, stays to the back, rails along the roof, and a bar across each door."""
    parts = []; r = .0205
    def add(points, r=r):
        # Round the bends.
        p = [Vector(q) for q in points]; out = [p[0]]
        for a, b, c in zip(p, p[1:], p[2:]):
            d = min(.09, (a - b).length * .4, (c - b).length * .4); s, e = b + (a - b).normalized() * d, b + (c - b).normalized() * d; out += [(1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e for t in np.linspace(0, 1, 7)]
        o = pipe(out + [p[-1]], r, 12); tag(o, 'solid', 'body', dict(TUBE, far=False)); parts.append(o)
    roof = lambda x, y: (lambda h: h.z if h else 1.2)(was.ray_cast(Vector((x, y, 3)), Vector((0, 0, -1)))[0]) - .062
    back = .665; top = .405; h = roof(top, back); add([(.635, back + .02, .26), (.640, back + .01, .82), (top, back, h), (-top, back, h), (-.640, back + .01, .82), (-.635, back + .02, .26)])
    add([(.615, back + .01, .84), (-.60, back + .02, .30)], .018); add([(.637, back + .01, .78), (-.637, back + .01, .78)], .018)
    for s in (-1, 1):
        add([(s * top, back + .01, h - .005), (s * .50, 1.42, .66)], .018)
        add([(s * (top + .03), back - .01, h - .008), (s * .482, .30, roof(.482, .30) - .004), (s * .500, -.10, roof(.50, -.10) - .002), (s * .578, -.40, 1.044), (s * .664, -.72, .812), (s * .664, -.74, .30)], .015)
        add([(s * .668, back, .66), (s * .668, -.70, .335)], .018)
    return parts


def bottles(tag):
    """Two blue bottles strapped down behind the seats, leaning back."""
    parts = []
    def add(o, opt): tag(o, 'solid', 'body', dict(opt, far=False)); parts.append(o)
    for x in (-.115, .115):
        a = Vector((x, .80, .42)); d = Vector((0, .30, .954)).normalized(); u = Vector((1, 0, 0)); v = d.cross(u); n = 26
        ring = lambda t, r: [a + d * t + (u * math.cos(q) + v * math.sin(q)) * r for q in np.linspace(0, 2 * math.pi, n, endpoint=False)]
        add(loft('bottle', [ring(t, r) for t, r in ((.0, .060), (.008, .072), (.020, .078), (.330, .078), (.365, .072), (.390, .054), (.405, .032), (.425, .026))]), dict(color=(.008, .070, .46), rough=.20, metal=.35))
        add(loft('label', [ring(t, .0788) for t in (.10, .25)]), dict(color=(.80, .79, .74), rough=.5, metal=0)); add(loft('stripe', [ring(t, .0792) for t in (.155, .195)]), dict(color=(.78, .16, .02), rough=.5, metal=0))
        add(bar(a + d * .425, a + d * .465, .017, 8), dict(color=(.62, .44, .16), rough=.3, metal=1)); add(bar(a + d * .445 + Vector((-.035, 0, 0)), a + d * .445 + Vector((.035, 0, 0)), .010, 8), dict(color=(.62, .44, .16), rough=.3, metal=1)); add(bar(a + d * .465, a + d * .485, .022, 12), dict(color=(.02, .02, .02), rough=.6, metal=0))
        for t in (.060, .290): add(loft('strap', [ring(t + e, .0815) for e in (0, .024)]), dict(color=(.55, .56, .58), rough=.3, metal=1))
        add(pipe([a + d * .445 + Vector((.035, 0, 0)), a + d * .46 + Vector((.07, -.02, 0)), Vector((x * .5 + .05, .70, .60)), Vector((.06, .50, .36))], .006, 6), dict(color=(.40, .41, .44), rough=.35, metal=1))
    return parts


def hold(tag):
    """The back is stripped: where the bench was there is a raised floor in carpet, with plain sides up to the windows."""
    parts = []; f, t, a, b, w = .405, .845, .70, 1.68, .600
    def add(o): tag(o, 'solid', 'body', dict(color=(.024, .024, .028), rough=.88, metal=0, far=False)); parts.append(o)
    add(block(-w - .02, w + .02, a, b, f - .02, f, .006)); add(block(-w - .02, w + .02, a - .012, a + .008, .215, f, .004)); add(block(-w - .02, w + .02, b - .012, b, f - .01, t, .004))
    for s in (-1, 1):
        x0, x1 = sorted((s * w, s * (w + .02))); add(block(x0, x1, a, b, f - .01, t, .004)); x0, x1 = sorted((s * w, s * .700)); add(block(x0, x1, a + .02, 1.42, t - .012, t, .004))
    # Ribs pressed into the floor.
    for x in (-.40, -.28, .28, .40): add(block(x - .018, x + .018, a + .10, b - .12, f - .002, f + .008, .006))
    return parts


def pods(tag, side):
    """Three white gauges climbing the windscreen pillar on the driver's side."""
    parts = []; eye = Vector((side * .36, .24, .96))
    def add(o, opt, role='solid'): tag(o, role, 'body', dict(opt, far=False)); parts.append(o)
    for k in range(3):
        t = k / 2; c = Vector((side * (.598 - .052 * t), -.535 + .205 * t, .940 + .095 * t)); d = (eye - c).normalized(); u = d.orthogonal().normalized(); v = d.cross(u)
        add(bar(c - d * .030, c + d * .004, .024, 20, .030), GLOSS); add(bar(c + d * .004, c + d * .0065, .030, 24, .029), dict(ALLOY)); add(bar(c + d * .0055, c + d * .0070, .0255, 24), dict(color=(.16, .17, .16)), 'headlight'); up = Vector((0, 0, 1)) - d * d.z; up.normalize(); w = d.cross(up); q = (up * .8 + w * (.6 - .5 * t)).normalized()
        p = c + d * .0076; e = q.cross(d) * .0016; add(mesh('needle', [p - q * .005 - e, p - q * .005 + e, p + q * .019 + e * .4, p + q * .019 - e * .4], [(0, 1, 2, 3)]), dict(color=(.60, .02, .01), rough=.5, metal=0))
    return parts


def emblem(tag, was):
    """A small red three-bladed badge of our own on the nose."""
    c = was.ray_cast(Vector((0, -4, .580)), Vector((0, 1, 0))); p, n = c[0], c[1]; n = n if n.y < 0 else -n; u = Vector((1, 0, 0)); v = n.cross(u).normalized(); v = v if v.z > 0 else -v; parts = []
    for k in range(3):
        a = math.pi / 2 + 2 * math.pi * k / 3; at = lambda r, t: u * (r * math.cos(a + t)) + v * (r * math.sin(a + t))
        # Each blade bends one way, thick at the root and drawn out to a point.
        q = [at(r, .75 * (r / .040) ** 1.5 + w) for r, w in ((.0085, .42), (.016, .40), (.025, .28), (.033, .12), (.041, 0), (.032, -.16), (.024, -.24), (.016, -.34), (.0085, -.42))]
        o = loft('badge', [[p + w * k_ + n * h for w in q] for k_, h in ((1.0, -.006), (1.0, .0025), (.90, .0045))]); tag(o, 'solid', 'body', dict(color=(.58, .010, .012), rough=.16, metal=.4)); parts.append(o)
    return parts


def rebuild(tag, body, seat):
    """Gives the car's parts again with the kit on, and the small things that only show from close by."""
    side = 1 if seat[0] > 0 else -1; out, paint = [], []
    for o in body:
        if o['role'] in ('glass', 'lens'): out.append(o); continue
        for p in fitting.pieces(o):
            c = fitting.points(p); lo, hi = c.min(0), c.max(0)
            old = (hi[1] < -1.55 and hi[2] < NOSE + .002) or (lo[1] > 1.72 and hi[2] < .60) or (lo[1] > 1.70 and lo[2] > .73 and hi[2] < .895)
            old |= (hi[1] < -1.74 and lo[2] > .55 and hi[2] < .67 and p['role'] != 'paint') or (lo[0] > .55 and lo[1] > 1.63 and hi[1] < 1.74 and lo[2] > .90) or (lo[1] > 1.3 and hi[2] < .36 and p['role'] != 'paint')
            # The bench that came with the cabin.
            if p['role'] == 'solid' and lo[1] > .52 and hi[1] < 1.40:
                k = np.empty(len(p.data.loops) * 4, np.float32); p.data.color_attributes['Col'].data.foreach_get('color', k); k = k.reshape(-1, 4).mean(0); old |= bool(k[2] > .15 and k[0] < .05)
            old |= p['role'] == 'solid' and lo[1] > 1.80 and lo[2] > .90 and np.abs(c[:, 0]).min() > .38 and np.abs(c[:, 0]).max() < .50
            if old and len(c) < 4000: bpy.data.objects.remove(p); continue
            if p['role'] == 'paint' and lo[1] > -.64 and hi[1] < -.37 and lo[2] > .87: tag(p, 'solid', 'body', dict(GLOSS, weight=2)); out.append(p); continue
            (paint if p['role'] == 'paint' else out).append(p)
    shell = max(paint, key=lambda o: len(o.data.polygons)); out += [o for o in paint if o is not shell]; was = tree(shell)
    # Liners and ducts that belonged to the old bumpers.
    for o in [o for o in out if o['role'] == 'solid']:
        b = bmesh.new(); b.from_mesh(o.data); doomed = [f for f in b.faces if (lambda m: (m.y < -1.66 and m.z < NOSE) or (m.y > 1.66 and m.z < .60))(f.calc_center_median())]
        if doomed: bmesh.ops.delete(b, geom=doomed, context='FACES'); b.to_mesh(o.data)
        empty = not len(b.faces); b.free()
        if empty: out.remove(o); bpy.data.objects.remove(o)
    front, a = front_bumper(tag, shell, was); rear, b, well = rear_bumper(tag, shell, was)
    for o in (front, rear): tag(o, 'paint', 'body', dict(weight=2))
    lamps = tail_lamps(tag, shell)
    bpy.ops.object.select_all(action='DESELECT')
    for o in (shell, front, rear): o.select_set(True)
    bpy.context.view_layer.objects.active = shell; bpy.ops.object.join(); before = len(shell.data.vertices)
    bm = bmesh.new(); bm.from_mesh(shell.data); seam = [v for v in bm.verts if abs(v.co.z - NOSE) < 1e-3 and v.co.y < -1.2 or abs(v.co.z - TAIL) < 1e-3 and v.co.y > 1.2]; bmesh.ops.remove_doubles(bm, verts=seam, dist=.0002); bm.to_mesh(shell.data); bm.free()
    print('[car] seams welded', before - len(shell.data.vertices), flush=True)
    panels = [shell] + skirts(tag, was) + scoop(tag, was)
    for o in panels: o['keep'] = True
    top = lambda x, y: (lambda h: h.z if h else .93)(was.ray_cast(Vector((x, y, 3)), Vector((0, 0, -1)))[0])
    wing = double_wing(tag, top); heads = head_lamps(tag, out)
    for o in a + b + lamps + wing + heads: o['keep'] = True
    near = emblem(tag, was) + cage(tag, was, seat) + hold(tag) + bottles(tag) + pods(tag, side) + fitting.bonnet_pins(tag, [shell], -1.905, (.335,))
    return out + panels + a + b + lamps + wing + heads, near
