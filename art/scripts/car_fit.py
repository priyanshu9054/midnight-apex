"""
What every car gets on top of its source model: a steering wheel that turns, dials, pedals, levers, seats with belts,
brakes, suspension, driveline, exhaust, window seals, wipers and a fuel door. Each part is laid on the car by
casting rays at the car's own panels, so one recipe fits all twelve. Blender axes as in import_cars.py:
-Y is forward, +X is the car's left, Z is up, metres.
"""
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import car_parts as kit
from car_parts import bar, block, loft, mesh, pipe, plate

STEEL = dict(color=(0.30, 0.31, 0.33), rough=0.38, metal=0.95)
PIPE = dict(color=(0.44, 0.42, 0.40), rough=0.30, metal=1.0)
BLUED = dict(color=(0.30, 0.27, 0.42), rough=0.26, metal=1.0)
CAST = dict(color=(0.20, 0.205, 0.215), rough=0.52, metal=0.8)
IRON = dict(color=(0.050, 0.050, 0.055), rough=0.6, metal=0.5)
ALLOY = dict(color=(0.62, 0.64, 0.68), rough=0.25, metal=1.0)
RUBBER = dict(color=(0.010, 0.010, 0.011), rough=0.72, metal=0.0)
CARPET = dict(color=(0.022, 0.022, 0.026), rough=1.0, metal=0.0)
LEATHER = dict(color=(0.028, 0.028, 0.032), rough=0.76, metal=0.0)
PLASTIC = dict(color=(0.022, 0.022, 0.026), rough=0.74, metal=0.0)
DISC = dict(color=(0.42, 0.42, 0.44), rough=0.32, metal=1.0)


def points(o):
    a = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)


class Skin:
    """Rays against the panels of a car."""
    def __init__(self, body, *roles, keep=lambda o: True):
        self.trees = [BVHTree.FromPolygons([tuple(v.co) for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons]) for o in body if o['role'] in roles and keep(o) and len(o.data.polygons)]
    def hit(self, a, d, far=9.0):
        a, d = Vector(a), Vector(d).normalized(); best = None
        for t in self.trees:
            p, n, _, r = t.ray_cast(a, d, far)
            if p is not None and (best is None or r < best[2]): best = (p, n if n.dot(d) < 0 else -n, r)
        return best


def pieces(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
    return list(bpy.context.selected_objects)


def join(obs):
    if len(obs) < 2: return obs[0] if obs else None
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); return obs[0]


def take_wheel(body, seat, side, own=None):
    """Lift the steering wheel out of the cabin. Gives the rest, the wheel, its middle, its axis towards the driver and its radius.
    `own` names a second wheel the source model left behind, which goes."""
    sx, sy, sz = seat; sx = abs(sx) * side; rest, near = [], []
    for o in body:
        c = points(o) if o['role'] == 'solid' else None
        if c is None or not len(c) or not ((np.abs(c[:, 0] - sx) < .2) & (np.abs(c[:, 1] - sy + .42) < .25) & (np.abs(c[:, 2] - sz - .4) < .2)).any(): rest.append(o); continue
        near.append((o['role'], dict(o.items()), pieces(o)))
    rims = []
    for _, _, ps in near:
        for p in ps:
            c = points(p); lo, hi = c.min(0), c.max(0); m, d = (lo + hi) / 2, hi - lo
            if abs(m[0] - sx) < .1 and .30 < d[0] < .43 and .24 < d[2] < .43 and d[1] < .21 and -.66 < m[1] - sy < -.15 and .25 < m[2] - sz < .6: rims.append((own is not None and own in p.name, -len(p.data.polygons), p.name, p))
    if not rims:
        for _, _, ps in near:
            for p in ps:
                c = points(p); lo, hi = c.min(0), c.max(0); m, d = (lo + hi) / 2, hi - lo
                if d[0] > .2 and abs(m[0] - sx) < .2: print('[car] not a wheel', p.name, m.round(3) - np.array([sx, sy, sz]), d.round(3), len(p.data.polygons))
        raise SystemExit('[car] no steering wheel found')
    rims.sort(key=lambda r: r[:3]); rim = rims[0][3]; c = points(rim)
    # The rim alone: what lies furthest out. Its flattest direction is the axis.
    m = (c.min(0) + c.max(0)) / 2; r = np.linalg.norm(c - m, axis=1); ring = c[r > r.max() * .88]; m = (ring.min(0) + ring.max(0)) / 2
    _, _, v = np.linalg.svd(ring - ring.mean(0)); n = v[2]; n = n if n[1] > 0 else -n; R = float(np.linalg.norm(ring - m, axis=1).max())
    steer = []
    for role, props, ps in near:
        back = []
        for p in ps:
            c = points(p) - m; along = c @ n; out = np.linalg.norm(c - np.outer(along, n), axis=1)
            inside = p is rim or out.max() < R + .012 and abs(along.mean()) < .055 and np.abs(along).max() < .11
            if inside and own is not None and own in p.name: bpy.data.objects.remove(p); continue
            (steer if inside else back).append(p)
        j = join(back)
        if j: rest.append(j)
    return rest, steer, m, n, R


def spokes(tag, rim, m, n, R):
    """Three drilled spokes and a horn button for a wheel whose source is only a rim."""
    c = np.concatenate([points(o) for o in rim]) - m; out = np.linalg.norm(c - np.outer(c @ n, n), axis=1)
    if (out < R * .45).sum() > 12: return []
    x = np.array([1., 0, 0]); y = np.cross(n, x); y = y * np.sign(y[2]); made = []; inner = float(np.percentile(out, 1)) + .008
    def add(o, opt): tag(o, 'solid', 'body', opt); made.append(o)
    for a in (-.12, math.pi + .12, -math.pi / 2):
        d = x * math.cos(a) + y * math.sin(a); e = np.cross(n, d); rows = []
        for r, w, lift in ((.03, .021, -.016), (inner * .55, .015, -.010), (inner, .019, .0)): rows.append([m + d * r + e * u * w + n * (lift + v) for u, v in ((-1, -.002), (1, -.002), (1, .002), (-1, .002))])
        add(loft('spoke', rows), dict(ALLOY, rough=.35))
    add(bar(m - n * .050, m - n * .012, .040, 24), IRON); add(bar(m - n * .013, m + n * .004, .030, 24, .026), PLASTIC)
    for k in range(6): t = math.pi * k / 3 + .3; q = m + (x * math.cos(t) + y * math.sin(t)) * .0345 - n * .012; add(bar(q, q + n * .005, .0032, 6), STEEL)
    return made


def dash(tag, body, seat, side, eye, m, n, R):
    """Where the dials go: on whatever the driver sees through the upper half of the wheel. Adds a hood round them."""
    sx = abs(seat[0]) * side; up = np.cross(np.array([1., 0, 0]), n); up = up if up[2] > 0 else -up
    skin = Skin(body, 'solid'); look = m + up * R * .40; d = look - eye; d /= np.linalg.norm(d)
    h = skin.hit(eye + d * (np.linalg.norm(look - eye) + .03), d, .5); far = min(h[2] if h else .24, .24); at = look + d * (.03 + far - .012)
    across = .31 * np.linalg.norm(at - eye) / .78; made = []
    def add(o, opt): tag(o, 'solid', 'body', dict(opt, far=False)); made.append(o)
    lean = math.asin(max(-1, min(1, -d[2]))); f = np.array([0, d[1], d[2]]); f /= np.linalg.norm(f); u = np.array([0, -f[2], f[1]]); u = u if u[2] > 0 else -u
    w, t = across / 2 + .012, across * .17 + .012
    def outline(k, back): return [tuple(np.array([at[0] + w * k * math.cos(a), at[1], at[2]]) + u * (t * k * (1.15 if math.sin(a) > 0 else 1) * math.copysign(abs(math.sin(a)) ** .6, math.sin(a))) - f * back) for a in np.linspace(0, 2 * math.pi, 28, endpoint=False)]
    add(loft('binnacle', [outline(1.10, -.05), outline(1.10, .035), outline(1.04, .040), outline(1.0, .03), outline(1.0, -.006)]), PLASTIC)
    return made, at, u * across


def cabin(tag, body, seat, side, yf, sill, has):
    """Floor, tunnel, levers, pedals, door cards, and seats where the source has none."""
    made = []; sx, sy, sz = seat; sx = abs(sx) * side; floor = max(sill + .055, sz - .235)
    def add(o, opt): tag(o, 'solid', 'body', dict(opt, far=False)); made.append(o)
    paint = Skin(body, 'paint'); inside = Skin(body, 'solid')
    def wall(y, z, s):
        h = paint.hit((0, y, z), (s, 0, 0), 1.1); return s * min(abs(h[0].x) - .045, .76) if h else s * .66
    y0, y1 = yf + .50, sy + .62
    ys = np.linspace(y0, y1, 9); rows = []
    for y in ys:
        toe = max(0., (yf + .78 - y) / .28)
        rows.append([(x, y, floor + .18 * toe ** 1.5) for x in np.linspace(wall(y, floor + .12, -1), wall(y, floor + .12, 1), 9)])
    add(mesh('floor', [p for r in rows for p in r], [(j * 9 + i, j * 9 + i + 1, j * 9 + i + 10, j * 9 + i + 9) for j in range(8) for i in range(8)]), CARPET)
    top = floor + .215
    if 'tunnel' not in has:
        add(loft('tunnel', [[(-.115, y, floor - .01), (-.085, y, z - .03), (-.06, y, z), (.06, y, z), (.085, y, z - .03), (.115, y, floor - .01)] for y, z in ((sy - .86, top + .13), (sy - .60, top + .10), (sy - .42, top + .02), (sy - .2, top), (sy + .42, top - .01))]), PLASTIC)
    h = inside.hit((0, sy - .32, sz + .5), (0, 0, -1), .7) if 'tunnel' in has else None; deck = h[0].z if h else top + .012
    if 'shifter' not in has:
        g = (-.004, sy - .33, deck); add(block(-.05, .05, g[1] - .06, g[1] + .06, deck - .012, deck + .006, .004), ALLOY)
        ring = lambda r, z, dy: [(g[0] + r * math.cos(a) * 1.0, g[1] + dy + r * math.sin(a), z) for a in np.linspace(0, 2 * math.pi, 14, endpoint=False)]
        add(loft('boot', [ring(.042, deck + .004, 0), ring(.036, deck + .022, .002), ring(.039, deck + .028, .003), ring(.024, deck + .048, .006), ring(.026, deck + .053, .007), ring(.011, deck + .078, .010)]), LEATHER)
        add(bar((g[0], g[1] + .008, deck + .07), (g[0], g[1] + .020, deck + .145), .0055, 10), ALLOY)
        add(loft('knob', [[(g[0] + r * math.cos(a), g[1] + .020 + .0016 * k + r * math.sin(a), deck + .14 + z) for a in np.linspace(0, 2 * math.pi, 14, endpoint=False)] for k, (r, z) in enumerate(((.010, 0), (.019, .008), (.0235, .020), (.0235, .032), (.017, .044), (.006, .049)))]), dict(color=(.55, .012, .012) if side > 0 else (.62, .63, .66), rough=.22, metal=.2 if side > 0 else 1.0))
    if 'brake' not in has:
        x = -.055 * side * -1; a, b = Vector((x, sy + .09, deck + .004)), Vector((x, sy - .17, deck + .085)); add(bar(a, a.lerp(b, .5), .009, 10), IRON); add(bar(a.lerp(b, .42), b, .0145, 12), LEATHER); add(bar(b, b + (b - a).normalized() * .014, .006, 8), ALLOY)
        add(block(x - .02, x + .02, sy + .04, sy + .13, deck - .01, deck + .018, .005), PLASTIC)
    for dx, w, tall in ((.115, .032, .05), (.01, .036, .05), (-.105, .026, .085)):
        x = sx + dx; y = sy - .875; z = floor + .13
        add(block(x - w, x + w, y - .006, y + .004, z - tall * .5, z + tall * .5, .004), ALLOY)
        for k in range(4): add(block(x - w * .8, x + w * .8, y + .004, y + .008, z - tall * .36 + k * tall * .24 - .003, z - tall * .36 + k * tall * .24 + .003, .001), RUBBER)
        add(bar((x, y - .004, z), (x, y - .07, z + .20), .007, 8), IRON)
    if 'cards' not in has:
        for s in (-1, 1):
            n, m = 11, 7; grid = []; belt = []
            for y in np.linspace(yf + .74, sy + .30, n):
                top_ = next((z for z in np.linspace(sz + .62, sz + .10, 27) if (q := paint.hit((0, y, z), (s, 0, 0), 1.1)) and abs(q[0].x) > .55), sz + .36)
                belt.append(top_)
            belt = np.minimum(np.convolve(np.pad(belt, 1, 'edge'), [1 / 3] * 3, 'valid'), np.median(belt) + .03)
            for y, b in zip(np.linspace(yf + .74, sy + .30, n), belt):
                for k in range(m):
                    z = floor + (b - .012 - floor) * k / (m - 1); x = abs(wall(y, z, s)) - (.02 if .35 < k / (m - 1) < .75 else 0); grid.append((s * x, y, z))
            add(mesh('card', grid, [(i * m + k, i * m + k + 1, (i + 1) * m + k + 1, (i + 1) * m + k) for i in range(n - 1) for k in range(m - 1)]), LEATHER)
            z = sz + .20; x = abs(wall(sy - .12, z, s)); add(block(s * x - .035, s * x + .035, sy - .34, sy + .10, z - .02, z + .018, .012), PLASTIC)
            add(pipe([(s * (x - .02), sy - .36, z + .07), (s * (x - .055), sy - .34, z + .07), (s * (x - .055), sy - .26, z + .075), (s * (x - .02), sy - .24, z + .075)], .007, 8), ALLOY)
    return made, floor


def bucket(tag, at, colour, thread):
    """A racing seat with a four-point harness lying on it. `at` is the seat point the driver sits on."""
    made = []; x0, y0, z0 = at
    def add(o, opt): tag(o, 'solid', 'body', dict(opt, far=False)); made.append(o)
    shell, cloth = dict(PLASTIC, rough=.35), dict(color=colour, rough=.92, metal=0)
    # Cushion, then back: cross-sections walked from the front edge up to the head.
    def section(c, n, w, bolster, thick):
        c, n = Vector(c), Vector(n).normalized(); xs = (-1, -.93, -.72, -.5, 0, .5, .72, .93, 1); lift = (.55, 1, .75, .1, 0, .1, .75, 1, .55)
        return [(x0 + w * u, *(c + n * (bolster * l))[1:]) for u, l in zip(xs, lift)] + [(x0 + w * u, *(c - n * thick)[1:]) for u in (1, .6, -.6, -1)]
    cushion = [section((0, y, z), (0, .12, 1), w, b, .05) for y, z, w, b in ((y0 - .36, z0 - .06, .215, .03), (y0 - .32, z0 - .045, .225, .055), (y0 - .1, z0 - .075, .23, .07), (y0 + .06, z0 - .085, .225, .075), (y0 + .12, z0 - .05, .21, .07))]
    back = [section((0, y, z), (0, -1, .28), w, b, .045) for y, z, w, b in ((y0 + .05, z0 - .06, .20, .06), (y0 + .09, z0 + .06, .215, .085), (y0 + .14, z0 + .22, .235, .10), (y0 + .185, z0 + .36, .25, .095), (y0 + .215, z0 + .46, .215, .05), (y0 + .235, z0 + .52, .15, .03), (y0 + .255, z0 + .60, .135, .045), (y0 + .275, z0 + .69, .12, .04), (y0 + .28, z0 + .715, .09, .0))]
    add(loft('cushion', cushion), cloth); add(loft('back', back), cloth)
    add(block(x0 - .19, x0 + .19, y0 - .30, y0 + .08, z0 - .17, z0 - .115, .01), shell)
    for s in (-1, 1):
        # Stitching along the bolsters, and the harness over the shoulders.
        add(pipe([(x0 + s * .5 * w_, y_ - .012, z_ + .003) for y_, z_, w_ in ((y0 + .075, z0 + .0, .21), (y0 + .135, z0 + .2, .233), (y0 + .18, z0 + .36, .25), (y0 + .21, z0 + .46, .215))], .0022, 5), dict(color=thread, rough=.6, metal=0))
        strap = [(y0 + .235, z0 + .53), (y0 + .195, z0 + .485), (y0 + .165, z0 + .40), (y0 + .115, z0 + .22), (y0 + .06, z0 + .06), (y0 + .0, z0 - .045)]
        add(ribbon([(x0 + s * (.085 - .010 * i), y - .014, z + .004) for i, (y, z) in enumerate(strap)], .024), dict(color=(.42, .010, .012), rough=.7, metal=0))
        add(ribbon([(x0 + s * .21, y0 + .05, z0 - .02), (x0 + s * .15, y0 - .02, z0 - .028), (x0 + s * .05, y0 - .03, z0 - .048), (x0, y0 - .02, z0 - .05)], .024, up=(0, -.9, .4)), dict(color=(.42, .010, .012), rough=.7, metal=0))
    add(bar((x0, y0 - .012, z0 - .050), (x0, y0 - .018, z0 - .028), .024, 16), ALLOY)
    return made


def ribbon(path, half, up=None, thick=.0022):
    """A flat strap along a path, lying across the car unless `up` says which way its edge runs."""
    rings = []
    for i, p in enumerate(path):
        d = Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(i - 1, 0)]); w = Vector((1, 0, 0)) if up is None else Vector(up); w = (w - d.normalized() * w.dot(d.normalized())).normalized(); n = d.normalized().cross(w)
        p = Vector(p); rings.append([p + w * half + n * thick, p - w * half + n * thick, p - w * half - n * thick, p + w * half - n * thick])
    return loft('strap', rings)


def underneath(tag, centre, yf, yr, sill, tips, seat_y, mid=False, spring=(.55, .012, .012)):
    """Sump, gearbox, propeller shaft, final drive, exhaust from the engine to its tips, and the suspension at each corner."""
    made = []; z = sill - .012
    def add(o, opt): tag(o, 'solid', 'body', dict(opt, far=False)); made.append(o)
    ey = yr - .75 if mid else yf + .05
    add(block(-.17, .17, ey - .12, ey + .30, z - .055, z + .05, .018), CAST)
    for i in range(6): add(bar((-.14 + .056 * i, ey - .127, z - .02), (-.14 + .056 * i, ey - .117, z - .02), .008, 6), STEEL)
    if not mid:
        round_ = lambda y, r, h: [(r * math.cos(a), y, h + r * .8 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 16, endpoint=False)]
        add(loft('gearbox', [round_(y, r, z + .04) for y, r in ((ey + .30, .165), (ey + .36, .16), (ey + .44, .125), (ey + .80, .105), (ey + .84, .118), (ey + .88, .09), (ey + 1.10, .062))]), CAST)
        for k in range(4): add(bar((0, ey + .50 + k * .07, z + .04), (0, ey + .512 + k * .07, z + .04), .121, 16), CAST)
        add(bar((0, ey + 1.08, z + .035), (0, yr - .20, z + .035), .032, 12), STEEL)
        for y in (ey + 1.12, (ey + 1.1 + yr) / 2, yr - .24): add(bar((0, y, z + .035), (0, y + .045, z + .035), .045, 12), IRON)
    # Final drive with its cooling fins, and a shaft out to each hub.
    zd = float(centre['RL'][2]) - .045; add(block(-.125, .125, yr - .16, yr + .15, zd - .085, zd + .085, .03), CAST)
    for k in range(7): add(block(-.10 + k * .030, -.092 + k * .030, yr + .13, yr + .175, zd - .06, zd + .06, .002), CAST)
    for q in ('RL', 'RR') if not mid else ('RL', 'RR'):
        c = centre[q]; s = 1 if c[0] > 0 else -1; add(bar((s * .12, yr, zd), (c[0] - s * .10, yr, c[2]), .017, 10), STEEL)
        for a, r in ((.16, .042), (.36, .038)): add(bar((s * (.12 + a * .5), yr, zd + .02 * a), (s * (.17 + a * .5), yr, zd + .03 * a), r, 12, r * .6), RUBBER)
    # Exhaust.
    tip = sorted(set(tips), key=lambda p: -p[0]); y0 = ey + .22
    def run(x, ends):
        ze = z - .012; res = max(y0 + .55, seat_y - .1); back = min(p[1] for p in ends)
        box = min(back - .18, yr + .62); start = max(yr + .20, box - .34)
        side_exit = ends[0][1] < yr - .3
        if side_exit:
            for p in ends: sx = 1 if p[0] > 0 else -1; add(pipe([(sx * .15, y0, z), (sx * .22, y0 + .25, ze), (sx * .34, p[1] - .45, ze), (sx * .5, p[1] - .15, ze), (sx * (abs(p[0]) - .05), p[1], p[2])], .030, 12), PIPE)
            return
        route = [(x * .8, y0, z + .01), (x, y0 + .18, ze), (x, res, ze), (x, yr - .32, ze), (x * .9 + .1 * math.copysign(1, x), yr - .05, ze - .0), (sum(p[0] for p in ends) / len(ends) * .7, start, max(ze, ends[0][2] - .03))]
        add(pipe(route, .033, 12), PIPE); add(bar((x, y0 + .22, ze), (x, y0 + .36, ze), .055, 14), BLUED); add(bar((x, res, ze), (x, res + .36, ze), .062, 16), STEEL)
        for y in (y0 + .20, res - .03, res + .39): add(bar((x, y, ze), (x, y + .014, ze), .052, 8), IRON)
        mx = float(np.clip(sum(p[0] for p in ends) / len(ends), -.42, .42)); zb = max(ze + .01, ends[0][2])
        oval = lambda y, k: [(mx + .20 * k * math.cos(a), y, zb + .085 * k * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 20, endpoint=False)]
        if box > start + .1:
            add(loft('silencer', [oval(start, .9), oval(start + .02, 1), oval(box - .02, 1), oval(box, .9)]), STEEL)
            for p in ends: add(pipe([(mx + (p[0] - mx) * .6, box - .02, zb), (p[0], box + .05, p[2]), (p[0], p[1] - .03, p[2])], .030, 12), PIPE)
    left, right = [p for p in tip if p[0] > .12], [p for p in tip if p[0] < -.12]
    if left and right and abs(left[0][0] + right[0][0]) < .1: run(.13, left[:1]); run(-.13, right[:1])
    elif tip: run(.14 if tip[0][0] >= 0 else -.14, tip)
    # Four corners: arms, damper and spring, anti-roll bar.
    for q, c in centre.items():
        s = 1 if c[0] > 0 else -1; cx, cy, cz = (float(v) for v in c); x = lambda v: s * v; out = abs(cx) - .105; inn = .34
        for dy in (-.17, .15): add(bar((x(inn), cy + dy, cz - .115), (x(out), cy, cz - .125), .016, 8, .013), IRON); add(bar((x(inn + .03), cy + dy * .7, cz + .115), (x(out - .01), cy, cz + .105), .012, 8), IRON)
        for dy in (-.17, .15): add(bar((x(inn - .012), cy + dy - .022, cz - .115), (x(inn - .012), cy + dy + .022, cz - .115), .024, 10), RUBBER)
        add(bar((x(inn), cy + (.11 if q[0] == 'F' else -.12), cz - .05), (x(out), cy + (.12 if q[0] == 'F' else -.13), cz - .045), .009, 8), STEEL)
        add(block(min(x(out), x(out + .05)), max(x(out), x(out + .05)), cy - .035, cy + .035, cz - .14, cz + .12, .012), CAST)
        foot, head = Vector((x(out - .10), cy + .02, cz - .11)), Vector((x(out - .15), cy + .02, cz + .31)); d = (head - foot).normalized()
        add(bar(foot, foot + d * .20, .024, 12), dict(color=(.55, .42, .06), rough=.35, metal=.7)); add(bar(foot + d * .18, head, .010, 8), ALLOY)
        u = d.orthogonal().normalized(); v = d.cross(u); turns, n = 5, 11
        add(pipe([foot + d * (.13 + .24 * i / (turns * n)) + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * .048 for i in range(turns * n + 1)], .0065, 5), dict(color=spring, rough=.35, metal=.1))
        for k in (.12, .385): add(bar(foot + d * k, foot + d * (k + .010), .055, 14), ALLOY)
    for y, zz in ((yf + .26, sill + .02), (yr + .24, sill + .06)): add(pipe([(-.52, y - .10, zz), (-.44, y, zz), (.44, y, zz), (.52, y - .10, zz)], .010, 8), dict(color=(.10, .13, .42), rough=.4, metal=.2))
    return made


def brakes(tag, hub, rim, half, colour, disc=True, caliper=True):
    """A ventilated disc on its bell behind the spokes, and a six-pot caliper. +X is the outside. Gives wheel parts and caliper parts."""
    turn, still = [], []; r = min(.200, rim * .80)
    pts = np.concatenate([points(o) for o in hub]); d = np.hypot(pts[:, 1], pts[:, 2]); face = pts[(d < r) & (d > r * .3)]
    # As far out as the spokes leave room for.
    back = float(np.percentile(face[:, 0], 2)) if len(face) else half * .3; x = min(back - .020, .045); x = max(x, -half * .25)
    if disc:
        for a in (0, -.021): o = bar((x + a - .008, 0, 0), (x + a, 0, 0), r, 44); tag(o, 'solid', 'wheel', DISC); turn.append(o)
        for k in range(22): t = 2 * math.pi * k / 22; o = plate([(r * .55 * math.cos(t), r * .55 * math.sin(t)), (r * .97 * math.cos(t + .14), r * .97 * math.sin(t + .14)), (r * .97 * math.cos(t + .17), r * .97 * math.sin(t + .17)), (r * .55 * math.cos(t + .04), r * .55 * math.sin(t + .04))], x - .021, x - .008); tag(o, 'solid', 'wheel', IRON); turn.append(o)
        o = bar((x - .004, 0, 0), (x + .022, 0, 0), r * .50, 24, r * .46); tag(o, 'solid', 'wheel', dict(color=(.06, .06, .065), rough=.45, metal=.7)); turn.append(o)
        for k in range(10): t = 2 * math.pi * k / 10; o = bar((x, r * .47 * math.cos(t), r * .47 * math.sin(t)), (x + .004, r * .47 * math.cos(t), r * .47 * math.sin(t)), .006, 6); tag(o, 'solid', 'wheel', STEEL); turn.append(o)
    if caliper:
        paint_ = dict(color=colour, rough=.28, metal=.25); a0, a1 = -.62, .62; rings = []
        for t in np.linspace(a0, a1, 13):
            k = 1 - abs(t / a1) ** 6 * .35; c, s = math.cos(t), math.sin(t); inn, out = r * (.60 + .06 * (1 - k)), min(r + .022, rim * .93); xo, xi = x + .030 * k, x - .052 * k
            rings.append([(px, -pr * c, pr * s) for px, pr in ((xo, inn), (xo + .006, (inn + out) / 2), (xo - .002, out - .006), (xo - .012, out), (xi + .01, out), (xi, out - .008), (xi, inn), (x - .030, inn), (x - .030, r + .004), (x + .006, r + .004), (x + .006, inn))])
        o = loft('caliper', rings); tag(o, 'solid', 'caliper', paint_); still.append(o)
        for t in (-.36, 0, .36): o = bar((x + .030, -r * .80 * math.cos(t), r * .80 * math.sin(t)), (x + .0375, -r * .80 * math.cos(t), r * .80 * math.sin(t)), .019, 14); tag(o, 'solid', 'caliper', paint_); still.append(o)
        for t in (-.5, .5): o = bar((x + .02, -(r + .012) * math.cos(t), (r + .012) * math.sin(t)), (x + .034, -(r + .012) * math.cos(t), (r + .012) * math.sin(t)), .006, 6); tag(o, 'solid', 'caliper', STEEL); still.append(o)
    return turn, still, (x + .003, r)


def valve(tag, rim, half):
    """The valve that sticks out of the rim, with its cap, and the balance weights stuck inside."""
    a = bar((half * .70, rim * .875, 0), (half * .70 + .012, rim * .855, 0), .0045, 8); b = bar((half * .70 + .012, rim * .855, 0), (half * .70 + .026, rim * .832, 0), .0052, 8)
    tag(a, 'solid', 'wheel', RUBBER); tag(b, 'solid', 'wheel', ALLOY); made = [a, b]
    for k in range(5): t = 2.2 + k * .055; o = block(-.01, .01, -.006, .006, -.002, .002, .0008); o.data.transform(Matrix.Translation((half * .2, rim * .845 * math.cos(t), rim * .845 * math.sin(t))) @ Matrix.Rotation(t - math.pi / 2, 4, 'X')); tag(o, 'solid', 'wheel', STEEL); made.append(o)
    return made


def nuts(tag, hub, count, pitch=.057):
    """Wheel nuts for a source wheel that has none, standing on the face of its hub."""
    skin = Skin(hub, 'solid', 'wheel'); made = []
    for k in range(count):
        t = 2 * math.pi * (k + .5) / count; y, z = pitch * math.cos(t), pitch * math.sin(t); h = skin.hit((.4, y, z), (-1, 0, 0), .6)
        if h: o = bar((h[0].x - .004, y, z), (h[0].x + .013, y, z), .0095, 6, .0085); tag(o, 'solid', 'wheel', STEEL); made.append(o)
    return made


def seals(tag, body, most=7):
    """A rubber strip round every window."""
    made = []
    for o in [o for o in body if o['role'] == 'glass']:
        b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=.0015); seen = set()
        for e in [e for e in b.edges if e.is_boundary]:
            if e in seen: continue
            loop, v, cur = [e.verts[0]], e.verts[1], e; seen.add(e)
            while v is not loop[0] and len(loop) < 4000:
                loop.append(v); nxt = next((f for f in v.link_edges if f.is_boundary and f not in seen), None)
                if nxt is None: break
                seen.add(nxt); v = nxt.other_vert(v)
            p = [q.co.copy() for q in loop]; long = sum((p[i] - p[i - 1]).length for i in range(1, len(p)))
            if long < .9 or (p[-1] - p[0]).length > .08: continue
            step = max(.035, long / 90); kept = [p[0]]
            for q in p[1:]:
                if (q - kept[-1]).length >= step: kept.append(q)
            kept.append(p[0]); mid = sum(kept, Vector()) / len(kept); made.append((long, mid, kept))
        b.free()
    # Glass is often modelled twice, inside and out. One strip is enough.
    out, mids = [], []
    for long, mid, kept in sorted(made, key=lambda m: -m[0]):
        if any((mid - q).length < .09 for q in mids) or len(out) >= most: continue
        mids.append(mid); o = pipe(kept, .0065, 5); tag(o, 'solid', 'body', dict(RUBBER, far=False)); out.append(o)
    return out


def wipers(tag, body, seat_y):
    """Two wipers at rest along the foot of the windscreen."""
    front = lambda o: points(o)[:, 1].mean() < seat_y - .1 and abs(points(o)[:, 0].mean()) < .15
    glass = Skin(body, 'glass', keep=front); made = []
    def foot(x):
        for z in np.linspace(.70, 1.35, 131):
            h = glass.hit((x, -3.2, z), (0, 1, 0), 6)
            if h: return z, h
        return None
    for x0, x1 in ((-.02, .56), (-.58, .0)):
        path = []
        for i, x in enumerate(np.linspace(x0, x1, 9)):
            f = foot(x)
            if not f: continue
            z = f[0] + .035 + .03 * (1 - i / 8); h = glass.hit((x, -3.2, z), (0, 1, 0), 6)
            if h: path.append(h[0] + h[1] * .010)
        if len(path) < 6: continue
        o = pipe(path, .0055, 6); tag(o, 'solid', 'body', dict(RUBBER, far=False)); made.append(o)
        o = pipe([p + Vector((0, -.006, .006)) for p in path[1:-1]], .0035, 5); tag(o, 'solid', 'body', dict(IRON, far=False)); made.append(o)
        f = foot(x0 + .02)
        if f: pivot = f[1][0] + Vector((0, -.05, -.02)); middle = path[len(path) // 2] + Vector((0, -.012, .012)); o = pipe([pivot, pivot.lerp(middle, .25) + Vector((0, -.012, .018)), middle], .0065, 7); tag(o, 'solid', 'body', dict(IRON, far=False)); made.append(o); o = bar(pivot - Vector((0, 0, .02)), pivot + Vector((0, -.004, .012)), .013, 12); tag(o, 'solid', 'body', dict(IRON, far=False)); made.append(o)
    return made


def fuel_door(tag, body, yr, side, z, square=True):
    """The gap round the fuel door and its little hinge, pressed into the rear wing."""
    skin = Skin(body, 'paint'); path = []; r = .068
    for t in np.linspace(0, 2 * math.pi, 41):
        c, s = math.cos(t), math.sin(t); k = (abs(c) ** 5 + abs(s) ** 5) ** (-1 / 5) if square else 1
        h = skin.hit((side * 1.4, yr - .06 + r * k * c, z + r * k * s), (-side, 0, 0), 1.2)
        if h: path.append(h[0] + h[1] * .0004)
    if len(path) < 36 or max((path[i] - path[i - 1]).length for i in range(1, len(path))) > .04: return []
    o = pipe(path, .0024, 5); tag(o, 'solid', 'body', dict(color=(.004, .004, .004), rough=.9, metal=0, far=False)); return [o]


def tow_strap(tag, body, x, z, colour=(.70, .012, .012)):
    """A webbing tow loop under the front bumper."""
    h = Skin(body, 'paint', 'solid').hit((x, -3.4, z), (0, 1, 0), 3)
    if not h: return []
    p = h[0]; o = ribbon([p + Vector((0, .04, .0)), p + Vector((0, -.03, -.004)), p + Vector((0, -.065, -.025)), p + Vector((0, -.05, -.055)), p + Vector((0, -.01, -.05))], .016); tag(o, 'solid', 'body', dict(color=colour, rough=.75, metal=0, far=False)); return [o]


def bonnet_pins(tag, body, y, xs):
    """Pins and plates that hold a bonnet down."""
    skin = Skin(body, 'paint'); made = []
    for x in xs:
        for s in (-1, 1):
            h = skin.hit((s * x, y, 2), (0, 0, -1), 2)
            if not h: continue
            p, n = h[0], h[1]
            for a, b, r, k, opt in ((-.001, .0025, .020, 18, ALLOY), (.0, .020, .004, 8, STEEL)): o = bar(p + n * a, p + n * b, r, k); tag(o, 'solid', 'body', dict(opt, far=False)); made.append(o)
            o = bar(p + n * .014 + Vector((-.014, 0, 0)), p + n * .014 + Vector((.014, 0, 0)), .0016, 5); tag(o, 'solid', 'body', dict(STEEL, far=False)); made.append(o)
    return made


def upholster(body, seat):
    """Black trim inside the cabin becomes cloth and soft plastic, which the game lights as an interior."""
    _, sy, sz = seat
    for o in [o for o in body if o['role'] == 'solid']:
        me = o.data; n = len(me.loops); col = np.empty(n * 4, np.float32); me.color_attributes['Col'].data.foreach_get('color', col); col = col.reshape(-1, 4)
        uv = np.empty(n * 2, np.float32); me.uv_layers['pack'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
        li = np.empty(n, np.int32); me.loops.foreach_get('vertex_index', li); c = points(o)[li]
        m = (np.abs(c[:, 0]) < .70) & (c[:, 1] > sy - .78) & (c[:, 1] < sy + .75) & (c[:, 2] > sz - .2) & (c[:, 2] < sz + .62) & (uv[:, 1] < .1) & (col[:, :3].max(1) < .02)
        if not m.any(): continue
        col[m, :3] = (.024, .024, .028); uv[m, 0] = .82
        me.color_attributes['Col'].data.foreach_set('color', col.ravel()); me.uv_layers['pack'].data.foreach_set('uv', uv.ravel())


def headlining(tag, body, seat, half=.52):
    """The cloth under the roof, and a lamp in the middle of it."""
    _, sy, sz = seat; skin = Skin(body, 'paint'); rows = []
    def roof(x, y):
        h = skin.hit((x, y, sz + .42), (0, 0, 1), .8); return h[0].z if h and h[1].z < -.86 else None
    for y in np.linspace(sy - .46, sy + .80, 22):
        w = 0.
        for x in np.linspace(0, half, 27):
            if roof(x, y) is None or roof(-x, y) is None: break
            w = x
        rows.append((y, w))
    # The longest run of rows that reach most of the way across, with its edge smoothed inwards.
    good = [k for k, (_, w) in enumerate(rows) if w > .28]
    if len(good) < 6: return []
    run = max((g for g in np.split(np.array(good), np.where(np.diff(good) > 1)[0] + 1)), key=len); w = np.array([rows[k][1] for k in run])
    for _ in range(12): w = np.minimum(w, np.convolve(np.pad(w, 1, 'edge'), [1 / 3] * 3, 'valid'))
    verts = []
    for k, v in zip(run, w):
        y = rows[k][0]
        for x in np.linspace(-v, v, 11): verts.append((x, y, (roof(x, y) or roof(x * .98, y) or roof(0, y)) - .022))
    n = len(run); o = mesh('lining', verts, [(j * 11 + i, j * 11 + i + 1, j * 11 + i + 12, j * 11 + i + 11) for j in range(n - 1) for i in range(10)])
    tag(o, 'solid', 'body', dict(color=(.030, .030, .034), rough=.95, metal=0, far=False)); made = [o]; z = roof(0, sy - .18)
    if z: o = block(-.05, .05, sy - .21, sy - .15, z - .036, z - .020, .005); tag(o, 'solid', 'body', dict(PLASTIC, far=False)); made.append(o)
    return made


def spots(mask, cell, most):
    """The biggest circles that fit side by side in a mask: (column, row, radius) in cells."""
    got = []; free = mask.copy()
    yes = np.argwhere(mask)
    for _ in range(most):
        pad = np.pad(free, 1); edge = np.argwhere(~pad & (np.roll(pad, 1, 0) | np.roll(pad, -1, 0) | np.roll(pad, 1, 1) | np.roll(pad, -1, 1))) - 1
        p = np.argwhere(free)
        if not len(p) or not len(edge): break
        d = np.sqrt(((p[:, None] - edge[None]) ** 2).sum(2)).min(1); k = int(d.argmax()); r = d[k]
        if r * cell < .019 or got and r < got[0][2] * .45: break
        got.append((p[k][0], p[k][1], r)); q = np.argwhere(free); free[tuple(q[((q - p[k]) ** 2).sum(1) < (r * 1.12) ** 2].T)] = False
    return got


def headlamps(tag, body, most=2, biggest=.085, deep=.055):
    """Turns a flat glowing panel into a lamp: clear cover, dark housing, and a chromed bowl with a projector for every round that fits."""
    made, gone = [], []
    for o in [o for o in body if o['role'] == 'headlight' and points(o)[:, 1].mean() < -1]:
        col = np.empty(len(o.data.loops) * 4, np.float32); o.data.color_attributes['Col'].data.foreach_get('color', col)
        if col.reshape(-1, 4)[:, 2].mean() < .4: continue
        for p in pieces(o):
            c = points(p); lo, hi = c.min(0), c.max(0); w, t = hi[0] - lo[0], hi[2] - lo[2]
            if w < .07 or t < .045 or abs((lo[0] + hi[0]) / 2) < .2: continue
            step = .005; skin = Skin([p], 'headlight'); nx, nz = int(w / step) + 1, int(t / step) + 1; depth = np.full((nx, nz), np.nan)
            for i in range(nx):
                for k in range(nz):
                    h = skin.hit((lo[0] + i * step, lo[1] - .5, lo[2] + k * step), (0, 1, 0), 2)
                    if h: depth[i, k] = h[0].y
            found = spots(~np.isnan(depth), step, most)
            if not found: continue
            # The housing is the same panel pushed back into the wing.
            back = p.copy(); back.data = p.data.copy(); bpy.context.collection.objects.link(back)
            back.data.transform(Matrix.Translation((0, deep, 0))); tag(back, 'solid', 'body', dict(color=(.018, .019, .022), rough=.28, metal=.7, far=False)); back['native'] = back['shaded'] = False; made.append(back)
            rounds = [(lo[0] + i * step, lo[2] + k * step, min(r * step * .93, biggest) * 1.04) for i, k, r in found]; b = bmesh.new(); b.from_mesh(back.data)
            while max((e.calc_length() for e in b.edges), default=0) > .02 and len(b.faces) < 9000: bmesh.ops.subdivide_edges(b, edges=[e for e in b.edges if e.calc_length() > .02], cuts=1, use_grid_fill=True)
            bmesh.ops.delete(b, geom=[f for f in b.faces if any((f.calc_center_median().x - x) ** 2 + (f.calc_center_median().z - z) ** 2 < q * q for x, z, q in rounds)], context='FACES'); b.to_mesh(back.data); b.free(); tag(back, 'solid', 'body', dict(color=(.018, .019, .022), rough=.28, metal=.7, far=False))
            for i, k, r in found:
                R = min(r * step * .93, biggest); x, z = lo[0] + i * step, lo[2] + k * step; near = depth[max(0, int(i - R / step)):int(i + R / step) + 1, max(0, int(k - R / step)):int(k + R / step) + 1]; y = float(np.nanmax(near)) + .006
                ring = lambda q, d, n=28: [(x + q * math.cos(a), y + d, z + q * math.sin(a)) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]
                def add(rings, role, opt):
                    v = [p_ for r_ in rings for p_ in r_]; n = len(rings[0]); m = mesh('lamp', v, [(j * n + a, j * n + (a + 1) % n, (j + 1) * n + (a + 1) % n, (j + 1) * n + a) for j in range(len(rings) - 1) for a in range(n)] + ([tuple(range((len(rings) - 1) * n, len(rings) * n))] if opt.get('cap') else [])); tag(m, role, 'body', {**opt, 'far': False}); made.append(m)
                add([ring(R * 1.06, .002), ring(R, -.003), ring(R * .95, .004), ring(R * .74, R * .42), ring(R * .50, R * .62)], 'solid', dict(color=(.74, .75, .78), rough=.10, metal=1.0))
                add([ring(R * .54, R * .34), ring(R * .50, R * .24), ring(R * .45, R * .28), ring(R * .46, R * .70)], 'solid', dict(color=(.10, .10, .11), rough=.25, metal=1.0))
                add([ring(R * .455, R * .44), ring(R * .36, R * .33), ring(R * .2, R * .27), ring(R * .02, R * .25)], 'headlight', dict(color=(1, 1, 1), cap=True))
                add([ring(R * 1.02, .0015, 40), ring(R * .955, -.0035, 40)], 'headlight', dict(color=(.55, .62, .72)))
            p['role'] = 'lens'; made.append(p); gone.append(o)
    return made, gone


def fan(tag, body, y, z0, z1):
    """A radiator fan behind the widest opening in the nose. None if the nose is closed."""
    skin = Skin(body, 'paint', 'solid', 'glass', 'headlight'); best = None
    roof = Skin(body, 'paint')
    for z in np.linspace(z0, z1, 9):
        h = roof.hit((0, y, z), (0, 0, 1), 1.5)
        if not h or h[0].z < z + .135: continue
        for x in (0, .2, -.2):
            open_ = [skin.hit((x + .1 * u, y - 1.2, z + .1 * v), (0, 1, 0), 1.2) is None for u in np.linspace(-1, 1, 7) for v in np.linspace(-1, 1, 7)]
            if best is None or np.mean(open_) > best[0] + .02: best = (float(np.mean(open_)), x, z)
    if best is None or best[0] < .25: return None
    made = []
    for k in range(7):
        t = 2 * math.pi * k / 7; c, s = math.cos(t), math.sin(t); rows = []
        for r in (.032, .075, .118): w = .26 * (1 - r); tilt = .016; rows.append([(r * math.cos(t + a), b, r * math.sin(t + a)) for a, b in ((-.30, tilt), (.30, -tilt), (.30, -tilt + .004), (-.30, tilt + .004))])
        o = loft('blade', rows); tag(o, 'solid', 'body', IRON); made.append(o)
    o = bar((0, -.02, 0), (0, .02, 0), .034, 18); tag(o, 'solid', 'body', IRON); made.append(o)
    return made, (best[1], y, best[2])


def rim_lip(tag, rim, half):
    """A clean turned edge between the tyre and the wheel, rounder than the source's."""
    out = []; n = 72; prof = ((half * .58, rim * .955), (half * .74, rim * .962), (half * .81, rim * .972), (half * .835, rim * .990), (half * .825, rim * 1.006), (half * .77, rim * 1.008))
    v = [(x, r * math.cos(t), r * math.sin(t)) for x, r in prof for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
    o = mesh('lip', v, [(j * n + a, j * n + (a + 1) % n, (j + 1) * n + (a + 1) % n, (j + 1) * n + a) for j in range(len(prof) - 1) for a in range(n)])
    return o


def tips(tag, at, r=.044):
    """Rolled and polished ends for exhausts the source model never had."""
    made = []
    for x, y, z in set(at):
        ring = lambda q, d: [(x + q * math.cos(a), y + d, z + q * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 26, endpoint=False)]; rows = [ring(r * .8, -.16), ring(r, -.13), ring(r, -.006), ring(r * .97, .002), ring(r * .90, -.003), ring(r * .88, -.11)]
        v = [p for q in rows for p in q]; n = 26; o = mesh('tip', v, [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(rows) - 1) for i in range(n)] + [tuple(range(5 * n, 6 * n))])
        tag(o, 'solid', 'body', dict(ALLOY, rough=.14, far=False)); made.append(o)
    return made
