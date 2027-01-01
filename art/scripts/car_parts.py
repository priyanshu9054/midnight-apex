"""
Parts we made ourselves and bolt onto the licensed cars: wings, a blower, an open top and a wide body.
Blender axes as in import_cars.py: -Y is forward, +X is the car's left, Z is up, metres, origin on the ground between the axles.
Every maker takes `tag`, which files a mesh under a material role, and returns the objects it made.
"""
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ALLOY = dict(color=(0.62, 0.64, 0.68), rough=0.22, metal=1.0, weight=3)
CAST = dict(color=(0.34, 0.35, 0.37), rough=0.42, metal=0.9, weight=3)
CHROME = dict(color=(0.80, 0.81, 0.84), rough=0.12, metal=1.0, weight=3)
BLACK = dict(color=(0.014, 0.014, 0.016), rough=0.30, metal=0.2, weight=3)
MATT = dict(color=(0.012, 0.012, 0.013), rough=0.85, metal=0.0, weight=2)
RED = dict(color=(0.60, 0.012, 0.010), rough=0.35, metal=0.3, weight=3)


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in verts], [], faces); me.update()
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(me); b.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o


def loft(name, rings):
    """Skin over a row of closed outlines with the same number of points, capped at both ends."""
    n = len(rings[0]); verts = [p for r in rings for p in r]
    faces = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(len(rings) - 1) for i in range(n)]
    return mesh(name, verts, faces + [tuple(range(n)), tuple(range((len(rings) - 1) * n, len(rings) * n))])


def foil(chord, thick, camber, n=9):
    """An upside-down aerofoil as (back, up) pairs, leading edge at 0."""
    t = (1 - np.cos(np.linspace(0, math.pi, n))) / 2; half = thick * 2.6 * (0.2969 * np.sqrt(t) - 0.126 * t - 0.3516 * t ** 2 + 0.2843 * t ** 3 - 0.1015 * t ** 4)
    mean = -camber * 4 * t * (1 - t)
    return [(chord * a, m + h) for a, m, h in zip(t, mean, half)] + [(chord * a, m - h) for a, m, h in zip(t[-2:0:-1], mean[-2:0:-1], half[-2:0:-1])]


def blade(half, y, z, chord, tilt=0.16, thick=0.022, camber=0.022, sag=0.0, tip=1.0, sweep=0.0, steps=14):
    """A wing blade right across the car. `sag` drops the tips, `tip` narrows them and `sweep` carries them back."""
    c, s = math.cos(tilt), math.sin(tilt); rings = []
    for x in np.linspace(-half, half, steps + 1):
        u = abs(x) / half; k = 1 + (tip - 1) * u ** 2
        rings.append([(x, y + sweep * u ** 2 + (a * c - b * s) * k, z - sag * u ** 2 + (a * s + b * c) * k) for a, b in foil(chord, thick, camber)])
    return loft('blade', rings)


def plate(outline, x0, x1):
    """A flat piece cut to a (y, z) outline, between two distances from the middle of the car."""
    return loft('plate', [[(x0, y, z) for y, z in outline], [(x1, y, z) for y, z in outline]])


def bar(a, b, r, segs=12, r2=None):
    a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = d.orthogonal().normalized(); v = d.cross(u); r2 = r if r2 is None else r2
    return loft('bar', [[p + (u * math.cos(t) + v * math.sin(t)) * q for t in np.linspace(0, 2 * math.pi, segs, endpoint=False)] for p, q in ((a, r), (b, r2))])


def pipe(points, r, segs=10):
    """A bent tube through a list of points."""
    p = [Vector(q) for q in points]; rings = []; u = None
    for i, q in enumerate(p):
        d = (p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)]).normalized(); u = (d.orthogonal() if u is None else u - d * u.dot(d)).normalized(); v = d.cross(u)
        rings.append([q + (u * math.cos(t) + v * math.sin(t)) * r for t in np.linspace(0, 2 * math.pi, segs, endpoint=False)])
    return loft('pipe', rings)


def block(x0, x1, y0, y1, z0, z1, round_=0.01, taper=1.0):
    """A cast block with softened edges. `taper` narrows its top."""
    o = mesh('block', [(x, y, z) for z, k in ((z0, 1), (z1, taper)) for x, y in (((x0 + x1) / 2 + (x0 - x1) / 2 * k, y0), ((x0 + x1) / 2 + (x1 - x0) / 2 * k, y0), ((x0 + x1) / 2 + (x1 - x0) / 2 * k, y1), ((x0 + x1) / 2 + (x0 - x1) / 2 * k, y1))],
             [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    m = o.modifiers.new('b', 'BEVEL'); m.width = round_; m.segments = 2
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='b')
    return o


def cut(obs, doomed, slices=()):
    """Delete the faces that `doomed(role, middles, areas)` picks out. Returns what is left.
    `slices` are (axis, place, lo, hi): the paint and glass between two corners are first split there, which leaves a straight edge."""
    left = []
    for o in obs:
        b = bmesh.new(); b.from_mesh(o.data)
        for axis, at, lo, hi in slices if o['role'] in ('paint', 'glass') else ():
            near = [f for f in b.faces if all(max(v.co[i] for v in f.verts) >= lo[i] and min(v.co[i] for v in f.verts) <= hi[i] for i in range(3))]
            if near: bmesh.ops.bisect_plane(b, geom=list({g for f in near for g in (f, *f.edges, *f.verts)}), plane_co=[at if i == axis else 0 for i in range(3)], plane_no=[float(i == axis) for i in range(3)], dist=1e-5)
        b.faces.ensure_lookup_table()
        if len(b.faces):
            hit = doomed(o['role'], np.array([f.calc_center_median() for f in b.faces]), np.array([f.calc_area() for f in b.faces]))
            if hit.any(): bmesh.ops.delete(b, geom=[b.faces[i] for i in np.nonzero(hit)[0]], context='FACES'); b.to_mesh(o.data)
        empty = not len(b.faces); b.free()
        if empty: bpy.data.objects.remove(o)
        else: left.append(o)
    return left


def drop(obs, role, lo, hi):
    """Delete every separate piece of `role` that lies wholly between two corners."""
    lo, hi = Vector(lo), Vector(hi)
    for o in [o for o in obs if o['role'] == role]:
        b = bmesh.new(); b.from_mesh(o.data); seen, doomed = set(), []
        for v in b.verts:
            if v in seen: continue
            piece, todo = [], [v]; seen.add(v)
            while todo:
                w = todo.pop(); piece.append(w)
                for e in w.link_edges:
                    n = e.other_vert(w)
                    if n not in seen: seen.add(n); todo.append(n)
            if all(all(lo[i] <= w.co[i] <= hi[i] for i in range(3)) for w in piece): doomed += piece
        if doomed: bmesh.ops.delete(b, geom=doomed, context='VERTS'); b.to_mesh(o.data)
        b.free()
    return [o for o in obs if len(o.data.polygons)]


def five_spoke(tag, rim, half, spoke=CAST, lip=CHROME, count=5):
    """A deep-dished wheel with tapered spokes. +X is the outside."""
    made = []
    def add(o, opt): tag(o, 'solid', 'wheel', dict(opt)); made.append(o)
    line = [(0.93, 1.0), (0.965, 0.985), (0.965, 0.955), (0.86, 0.935), (0.36, 0.885), (0.30, 0.865), (-0.86, 0.855), (-0.92, 1.0)]; n = 48
    ring = [[(half * x, rim * r * math.cos(t), rim * r * math.sin(t)) for x, r in line] for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]; m = len(line)
    add(mesh('rim', [p for r in ring for p in r], [(i * m + q, ((i + 1) % n) * m + q, ((i + 1) % n) * m + q + 1, i * m + q + 1) for i in range(n) for q in range(m - 1)]), lip)
    for k in range(count):
        a = 2 * math.pi * k / count; c, s = math.cos(a), math.sin(a); rings = []
        for r, w, x, d in ((0.10, 0.125, 0.56, 0.05), (0.30, 0.135, 0.60, 0.05), (0.55, 0.115, 0.55, 0.042), (0.78, 0.105, 0.44, 0.036), (0.90, 0.130, 0.37, 0.034)):
            out = [(-w, -d), (-w, -0.008), (-w * 0.62, 0.0), (0, 0.006), (w * 0.62, 0.0), (w, -0.008), (w, -d)]
            rings.append([(half * x + e, rim * (r * c - u * s), rim * (r * s + u * c)) for u, e in out])
        add(loft('spoke', rings), spoke)
    add(bar((half * 0.10, 0, 0), (half * 0.62, 0, 0), rim * 0.205, 24), spoke); add(bar((half * 0.60, 0, 0), (half * 0.78, 0, 0), rim * 0.105, 20, rim * 0.085), lip)
    for k in range(count):
        a = 2 * math.pi * (k + 0.5) / count; y, z = rim * 0.155 * math.cos(a), rim * 0.155 * math.sin(a); add(bar((half * 0.60, y, z), (half * 0.69, y, z), rim * 0.026, 6), lip)
    add(bar((-half * 0.16, 0, 0), (half * 0.02, 0, 0), rim * 0.70, 36), dict(color=(0.42, 0.42, 0.44), rough=0.32, metal=1.0)); add(bar((-half * 0.40, 0, 0), (-half * 0.36, 0, 0), rim * 0.84, 24), MATT)
    return made


def race_wing(tag, half, y, z, deck, chord=0.27, legs=0.42, finish=ALLOY, role='solid', ends=BLACK, lean=0.10, tilt=0.15):
    """A tall wing on two uprights with end plates. `deck` is how high the boot lid is under it."""
    made = []
    def add(o, r, opt): tag(o, r, 'body', dict(opt)); made.append(o)
    add(blade(half, y, z, chord, tilt=tilt, sag=0.012, thick=0.026), role, finish)
    rise = math.sin(tilt) * chord
    for s in (-1, 1):
        add(plate([(y - 0.035, z - 0.075), (y + 0.02, z - 0.095), (y + chord + 0.01, z - 0.055), (y + chord + 0.035, z + rise + 0.035), (y + chord * 0.45, z + rise * 0.6 + 0.045), (y - 0.03, z + 0.03)], s * half, s * (half + 0.012)), role if ends is None else 'solid', finish if ends is None else ends)
        front, back = y + chord * 0.18, y + chord * 0.62; mid = z + math.sin(tilt) * chord * 0.4 - 0.012
        add(plate([(front - lean, deck - 0.015), (back - lean + 0.05, deck - 0.015), (back - lean * 0.3, deck + (mid - deck) * 0.55), (back, mid + 0.004), (front, mid - 0.010), (front - lean * 0.45, deck + (mid - deck) * 0.5)], s * legs - 0.007, s * legs + 0.007), role, finish)
        add(block(s * legs - 0.03, s * legs + 0.03, front - lean - 0.02, back - lean + 0.07, deck - 0.03, deck + 0.008, 0.005), role, finish)
    return made


def blower(tag, y0, deck):
    """A belt-driven supercharger standing out of the bonnet, with a three-mouthed intake on top. `y0` is the middle of it."""
    made = []
    def add(o, opt): tag(o, 'solid', 'body', dict(opt)); made.append(o)
    add(block(-0.20, 0.20, y0 - 0.27, y0 + 0.27, deck - 0.05, deck + 0.006, 0.012), MATT)
    add(block(-0.15, 0.15, y0 - 0.23, y0 + 0.23, deck - 0.02, deck + 0.065, 0.014, 1.06), CAST)
    # The case, with cooling ribs over its two round rotor housings.
    for s in (-1, 1):
        add(bar((s * 0.066, y0 - 0.245, deck + 0.145), (s * 0.066, y0 + 0.245, deck + 0.145), 0.094, 20), ALLOY)
        for i in range(11): add(bar((s * 0.066, y0 - 0.205 + i * 0.041 - 0.005, deck + 0.145), (s * 0.066, y0 - 0.205 + i * 0.041 + 0.005, deck + 0.145), 0.103, 20), CHROME)
    add(block(-0.145, 0.145, y0 - 0.262, y0 - 0.240, deck + 0.040, deck + 0.245, 0.010), CHROME); add(block(-0.145, 0.145, y0 + 0.240, y0 + 0.262, deck + 0.040, deck + 0.245, 0.010), CHROME)
    add(block(-0.105, 0.105, y0 - 0.19, y0 + 0.19, deck + 0.225, deck + 0.262, 0.008), ALLOY)
    # Drive: a snout, two toothed pulleys and the belt round them.
    front = y0 - 0.262; low, high = (0.0, deck + 0.020, 0.085), (0.0, deck + 0.165, 0.062)
    add(bar((0, front, high[1]), (0, front - 0.055, high[1]), 0.045, 18), ALLOY)
    for x, z, r in (low, high):
        add(bar((x, front - 0.040, z), (x, front - 0.125, z), r, 24), CAST)
        for d in (0.036, 0.122): add(bar((x, front - d, z), (x, front - d - 0.007, z), r + 0.012, 24), CHROME)
        add(bar((x, front - 0.125, z), (x, front - 0.142, z), r * 0.42, 14), CHROME)
    ring = []; n = 15
    for (x, z, r), (a0, a1) in ((high, (0, math.pi)), (low, (math.pi, 2 * math.pi))): ring += [(x + (r + 0.007) * math.cos(t), z + (r + 0.007) * math.sin(t)) for t in np.linspace(a0, a1, n)]
    add(loft('belt', [[(x, front - d, z) for x, z in ring] for d in (0.050, 0.116)]), MATT)
    # Intake: a flared box that narrows backwards, with a butterfly in every mouth.
    z = deck + 0.262; w0, w1 = 0.205, 0.165
    def frame(y, w, lo, hi, r=0.035):
        pts = []
        for cx, cz, a in ((w - r, hi - r, 0), (-w + r, hi - r, 1), (-w + r, lo + r, 2), (w - r, lo + r, 3)): pts += [(cx + r * math.cos(t), y, cz + r * math.sin(t)) for t in np.linspace(a * math.pi / 2, (a + 1) * math.pi / 2, 5)]
        return pts
    add(loft('hat', [frame(y0 - 0.185, w0, z + 0.008, z + 0.128), frame(y0 - 0.165, w0 - 0.006, z + 0.008, z + 0.124), frame(y0 - 0.02, w1, z, z + 0.105), frame(y0 + 0.12, w1 - 0.02, z - 0.004, z + 0.070, 0.028), frame(y0 + 0.165, w1 - 0.05, z - 0.004, z + 0.030, 0.014)]), ALLOY)
    for i in (-1, 0, 1):
        x = i * 0.126; c = z + 0.068
        add(bar((x, y0 - 0.184, c), (x, y0 - 0.194, c), 0.056, 20), CHROME); add(bar((x, y0 - 0.193, c), (x, y0 - 0.1965, c), 0.048, 20), MATT)
        add(block(x - 0.042, x + 0.042, y0 - 0.203, y0 - 0.196, c - 0.011, c + 0.011, 0.003), RED)
    add(bar((-0.19, y0 - 0.199, z + 0.068), (0.19, y0 - 0.199, z + 0.068), 0.0045, 8), CHROME)
    for s in (-1, 1): add(pipe([(s * 0.10, y0 + 0.12, z + 0.02), (s * 0.19, y0 + 0.10, z - 0.02), (s * 0.205, y0 + 0.02, z - 0.10), (s * 0.19, y0 - 0.02, deck + 0.02)], 0.009, 8), RED)
    return made


def roof_scoop(tag, y, z, half=0.17, long=0.30, tall=0.055):
    """A low intake on the front of the roof, open forwards."""
    rings = []
    for v in np.linspace(0, 1, 7):
        h = tall * (1 - v ** 2.2) + 0.004; w = half * (1 - 0.28 * v ** 2)
        rings.append([(w * math.cos(t) * (1.0 if abs(math.cos(t)) < 0.9 else 1.0), y + long * v, z - 0.012 - 0.004 * v + h * max(0.0, math.sin(t)) ** 0.45) for t in np.linspace(0, math.pi, 13)] + [(0, y + long * v, z - 0.03)])
    o = loft('scoop', rings); tag(o, 'solid', 'body', dict(BLACK)); m = mesh('mouth', [(half * 0.86 * math.cos(t), y - 0.003, z - 0.004 + tall * 0.80 * max(0.0, math.sin(t)) ** 0.45) for t in np.linspace(0, math.pi, 13)], [tuple(range(13))]); tag(m, 'solid', 'body', dict(MATT))
    return [o, m]


def open_top(tag, body, y0, y1, rim):
    """Cover the well behind the seats of a car that lost its roof, and put a hoop behind each seat. `rim` is how high the panel sits."""
    made = []
    def add(o, r, opt): tag(o, r, 'body', dict(opt)); made.append(o)
    # Its back edge lies on the front of the boot lid.
    skin = [BVHTree.FromPolygons([tuple(v.co) for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons]) for o in body if o['role'] == 'paint']
    def lid(x, y):
        hits = [t.ray_cast(Vector((x, y, 2)), Vector((0, 0, -1)))[0] for t in skin]
        return max((h.z for h in hits if h), default=rim)
    ys, xs = np.linspace(y0, y1, 13), np.linspace(-1, 1, 15); verts = []
    for y in ys:
        v = (y - y0) / (y1 - y0); half = 0.655 - 0.03 * v
        for u in xs:
            crown = rim + 0.030 * (1 - u ** 4) * math.sin(math.pi * (0.25 + 0.5 * v)); k = max(0, v * 1.8 - 0.8); k = k * k * (3 - 2 * k)
            verts.append((u * half, y, crown + (lid(u * half, y1) + 0.005 - crown) * k))
    add(mesh('tonneau', verts, [(j * 15 + i, j * 15 + i + 1, (j + 1) * 15 + i + 1, (j + 1) * 15 + i) for j in range(12) for i in range(14)]), 'solid', dict(MATT, rough=0.7))
    add(block(-0.64, 0.64, y0 - 0.02, y0 + 0.01, 0.45, rim + 0.012, 0.006), 'solid', MATT)
    for s in (-1, 1):
        c = s * 0.36; add(pipe([(c - 0.155, y0 + 0.05, rim - 0.02), (c - 0.155, y0 + 0.045, rim + 0.10), (c - 0.125, y0 + 0.04, rim + 0.165), (c - 0.06, y0 + 0.04, rim + 0.195), (c + 0.06, y0 + 0.04, rim + 0.195), (c + 0.125, y0 + 0.04, rim + 0.165), (c + 0.155, y0 + 0.045, rim + 0.10), (c + 0.155, y0 + 0.05, rim - 0.02)], 0.019, 12), 'solid', CHROME)
    return made


def widen(body, yf, yr, front, rear, sill):
    """Pull the wings out over wider wheels. The doors, glass and everything above the waist stay where they are."""
    for o in body:
        n = len(o.data.vertices); v = np.empty(n * 3, np.float32); o.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
        out = np.clip((np.abs(v[:, 0]) - 0.60) / 0.24, 0, 1); out = out * out * (3 - 2 * out)
        low = np.clip((0.93 - v[:, 2]) / 0.26, 0, 1); low = low * low * (3 - 2 * low)
        near = lambda c, a, b: np.exp(-np.abs(np.where(v[:, 1] < c, (v[:, 1] - c) / a, (v[:, 1] - c) / b)) ** 2.4)
        grow = np.maximum(np.maximum(front * near(yf, 0.62, 0.50), rear * near(yr, 0.74, 0.72)), sill * np.clip((0.42 - v[:, 2]) / 0.16, 0, 1) * (np.abs(v[:, 1]) < 1.3))
        v[:, 0] += np.sign(v[:, 0]) * out * low * grow
        o.data.vertices.foreach_set('co', v.ravel()); o.data.update()


def wide_kit(tag, yf, yr):
    """What goes with the wide wings: a splitter with winglets, side blades, a diffuser and a low black wing."""
    made = []
    def add(o, opt, role='solid'): tag(o, role, 'body', dict(opt)); made.append(o)
    edge = [(0.0, -2.135), (0.30, -2.125), (0.56, -2.075), (0.76, -1.960), (0.875, -1.79), (0.915, -1.62)]
    line = [(-x, y) for x, y in reversed(edge[1:])] + edge
    add(loft('splitter', [[(x, y, z) for x, y in line] + [(0.86, -1.56, z), (-0.86, -1.56, z)] for z in (0.118, 0.136)]), BLACK)
    for s in (-1, 1):
        add(plate([(-1.80, 0.135), (-1.56, 0.135), (-1.55, 0.235), (-1.66, 0.215)], s * 0.890, s * 0.902), BLACK)
        for z in (0.33, 0.43): add(loft('winglet', [[(s * 0.70, -1.92, z + e), (s * 0.80, -1.86, z + e), (s * 0.89, -1.70, z + 0.05 + e), (s * 0.76, -1.66, z + 0.05 + e)] for e in (0, 0.008)]), BLACK)
        add(loft('skirt', [[(s * 0.74, yf + 0.40, z), (s * 0.915, yf + 0.44, z), (s * 0.935, -0.2, z), (s * 0.975, yr - 0.44, z), (s * 0.74, yr - 0.40, z)] for z in (0.128, 0.148)]), BLACK)
        add(plate([(yf + 0.40, 0.13), (yr - 0.40, 0.13), (yr - 0.40, 0.30), (yf + 0.40, 0.30)], s * 0.775, s * 0.795), BLACK)
        add(plate([(yr - 0.80, 0.14), (yr - 0.42, 0.14), (yr - 0.40, 0.29), (yr - 0.52, 0.25)], s * 0.962, s * 0.974), BLACK)
    for x in (-0.36, -0.18, 0.0, 0.18, 0.36): add(plate([(1.84, 0.20), (2.13, 0.215), (2.15, 0.34), (1.88, 0.28)], x - 0.006, x + 0.006), BLACK)
    add(block(-0.50, 0.50, 1.84, 2.13, 0.212, 0.226, 0.004), BLACK)
    return made + race_wing(tag, 0.74, 1.86, 1.085, 0.905, chord=0.25, legs=0.50, finish=BLACK, lean=0.05, tilt=0.14)
