"""Builds the underground garage of Harbor Eight: one bay, its light and its concrete.

    Blender --background --python art/scripts/build_garage.py -- [--quick] [--textures]

The garage is a straight hall of twelve equal bays, so one bay is modelled, lit and baked here and the game repeats it.
Everything is written in the game's own axes, in metres: x across the road, y up, z along it. A bay runs from z = 0,
where its row of columns stands, to z = PITCH. The side at +x is open to the harbour; the side at -x is a wall.

Written to public/models/garage.glb:
    bay_* and frame_*   concrete (light from the atlas), metal (light in the vertices), decal, glow
Written to public/textures:
    garage-light.jpg    light on the concrete and the decals, square root of it over LIGHT_MAX
    garage-floor.jpg    the same for the floor, looking straight down on one bay
    concrete.jpg, concrete-relief.jpg   colour; slope in red and green, roughness in blue
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MODELS, TEXTURES = os.path.join(ROOT, 'public', 'models'), os.path.join(ROOT, 'public', 'textures')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
QUICK = '--quick' in ARGS

PITCH = 94 / 12          # length of a bay
SIDE = 24.35             # half the width of the hall
TOP = 5.86               # underside of the ceiling
WALL = 9.35              # the barrier beside the road
INNER, OUTER = 10.75, 17.95   # the two rows of columns
LIGHT_MAX = 4.0          # brightest light the textures can hold
TILE = 4.8               # metres of wall that the concrete texture covers

WARM = (1.0, .66, .34)
CYAN = (.02, .42, 1.0)
CONCRETE, METAL, DECAL, GLOW, FLOOR = range(5)
NAMES = ['concrete', 'metal', 'decal', 'glow', 'floor']
PAINTED, RUBBER, GALVANISED = 0.0, .5, 1.0

GALV = (.50, .52, .55)
STEEL = (.20, .21, .23)
RED = (.42, .035, .02)
BLACK = (.012, .012, .014)
YELLOW = (.72, .36, .03)
rng = random.Random(88)


def to_blender(x, y, z):
    return Vector((x, -z, y))


# ------------------------------------------------------------------------------------------------ building parts

class Part:
    """One mesh that grows piece by piece. Faces carry a colour; its fourth number is paint or finish."""

    def __init__(self, name, material):
        self.name, self.material = name, material
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.colour = self.bm.loops.layers.float_color.new('Color')

    def tint(self, faces, colour, alpha):
        for f in faces:
            for loop in f.loops:
                loop[self.colour] = (*colour, alpha)

    def box(self, size, at, colour=(1, 1, 1), alpha=0.0, bevel=0.0, drop='', turn=0.0, cuts=(1, 1, 1)):
        """`size` and `at` in game axes. `drop` leaves out faces nobody sees: any of +x -x +y -y +z -z."""
        sx, sy, sz = size
        made = bmesh.ops.create_cube(self.bm, size=1)
        verts = made['verts']
        for v in verts:
            x, y, z = v.co
            v.co = (x * sx, y * sy, z * sz)
        faces = list({f for v in verts for f in v.link_faces})
        if bevel:
            edges = list({e for f in faces for e in f.edges})
            out = bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, affect='EDGES', profile=.5)
            faces = list({f for v in {v for f in out['faces'] for v in f.verts} for f in v.link_faces})
        for axis, n in enumerate(cuts):
            if n < 2:
                continue
            for k in range(1, n):
                plane = [0, 0, 0]
                plane[axis] = (k / n - .5) * size[axis]
                normal = [0, 0, 0]
                normal[axis] = 1
                geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
                out = bmesh.ops.bisect_plane(self.bm, geom=geom, plane_co=plane, plane_no=normal)
                faces = [g for g in out['geom'] if isinstance(g, bmesh.types.BMFace)]
        gone = []
        for f in faces:
            f.normal_update()
            n = f.normal
            for side in drop.split():
                if n['xyz'.index(side[1])] * (1 if side[0] == '+' else -1) > .99:
                    gone.append(f)
        kept = [f for f in faces if f not in gone]
        verts = list({v for f in faces for v in f.verts})
        spin = Matrix.Rotation(turn, 3, 'Y') if turn else None
        for v in verts:
            c = spin @ v.co if spin else v.co
            v.co = to_blender(c.x + at[0], c.y + at[1], c.z + at[2])
        self.tint(kept, colour, alpha)
        bmesh.ops.delete(self.bm, geom=gone, context='FACES')
        # The change of axes is a turn, not a mirror image, so the faces still look outwards.
        return kept

    def sweep(self, path, ring, colour, alpha, closed=True, smooth=True, caps=False):
        """Carries a cross-section along a path. `ring` is a list of (sideways, upwards)."""
        pts = [Vector(p) for p in path]
        rows = []
        for i, p in enumerate(pts):
            a = (p - pts[i - 1]).normalized() if i else None
            b = (pts[i + 1] - p).normalized() if i + 1 < len(pts) else None
            d = ((a or b) + (b or a)).normalized()
            guide = Vector((0, 1, 0)) if abs(d.y) < .9 else Vector((0, 0, 1))
            side = d.cross(guide).normalized()
            lift = side.cross(d).normalized()
            wide = 1 / max(.4, d.dot(b or a))
            rows.append([self.bm.verts.new(to_blender(*(p + side * s * wide + lift * t))) for s, t in ring])
        faces = []
        n = len(ring)
        for lower, upper in zip(rows, rows[1:]):
            for k in range(n if closed else n - 1):
                j = (k + 1) % n
                faces.append(self.bm.faces.new((lower[k], lower[j], upper[j], upper[k])))
        if caps:
            faces.append(self.bm.faces.new(list(reversed(rows[0]))))
            faces.append(self.bm.faces.new(rows[-1]))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        for f in faces:
            f.smooth = smooth
        self.tint(faces, colour, alpha)
        return faces

    def pipe(self, path, radius, colour, alpha=PAINTED, sides=10, every=1.3, caps=False):
        """A round pipe. Long runs are cut so that the light baked into their corners has something to hold on to."""
        fine = [Vector(path[0])]
        for p in path[1:]:
            a, b = fine[-1].copy(), Vector(p)
            n = max(1, round((b - a).length / every))
            fine += [a.lerp(b, k / n) for k in range(1, n + 1)]
        ring = [(math.cos(k / sides * math.tau) * radius, math.sin(k / sides * math.tau) * radius) for k in range(sides)]
        return self.sweep(fine, ring, colour, alpha, caps=caps)

    def quad(self, corners, uvs, colour=(1, 1, 1), alpha=None):
        """The game picks one of four pictures by the fourth number."""
        alpha = rng.random() if alpha is None else alpha
        f = self.bm.faces.new([self.bm.verts.new(to_blender(*c)) for c in corners])
        for loop, uv in zip(f.loops, uvs):
            loop[self.uv].uv = uv
        self.tint([f], colour, alpha)
        return f

    def finish(self):
        bm = self.bm
        bm.normal_update()
        if self.material in (CONCRETE, FLOOR):
            # Laid on from whichever side a face looks, in metres, upright on walls.
            for f in bm.faces:
                n = f.normal
                for loop in f.loops:
                    x, y, z = loop.vert.co.x, loop.vert.co.z, -loop.vert.co.y
                    if abs(n.z) > .7:
                        uv = (x, z)
                    elif abs(n.x) > abs(n.y):
                        uv = (z, y)
                    else:
                        uv = (x, y)
                    loop[self.uv].uv = (uv[0] / TILE + .31, uv[1] / TILE + .07)
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        ob = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(ob)
        return ob


# The sheet of decals is painted by the game: eight rows of four variants, each twice as wide as tall.
ROWS = ['number', 'notice', 'poster', 'crack', 'drip', 'oil', 'tyre', 'arrow']


def decal_uv(kind, upright=False):
    row = ROWS.index(kind)
    u0, u1, v0, v1 = .002, .248, 1 - (row + 1) / 8 + .002, 1 - row / 8 - .002
    if upright:  # stored lying on its side
        return [(u0, v1), (u0, v0), (u1, v0), (u1, v1)]
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


def on_wall(part, kind, at, across, width, height, upright=False):
    """A print on an upright face. `across` points to the right as one looks at it."""
    c, a = Vector(at), Vector(across) * width / 2
    up = Vector((0, height / 2, 0))
    part.quad([c - a - up, c + a - up, c + a + up, c - a + up], decal_uv(kind, upright))


def on_floor(part, kind, x, z, width, length, turn=0.0):
    a, b = Vector((math.cos(turn), 0, -math.sin(turn))) * width / 2, Vector((math.sin(turn), 0, math.cos(turn))) * length / 2
    c = Vector((x, .006, z))
    part.quad([c - a + b, c + a + b, c + a - b, c - a - b], decal_uv(kind))


def rect(w, h):
    return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]


def build():
    bay = {m: Part(f'bay_{NAMES[m]}', m) for m in range(5)}
    frame = {m: Part(f'frame_{NAMES[m]}', m) for m in (CONCRETE, METAL, DECAL, GLOW)}
    mid, grey = PITCH / 2, (1, 1, 1)

    # ------------------------------------------------ the shell
    c = bay[CONCRETE]
    # Ribs between the beams divide the ceiling into coffers.
    n = 20
    for k in range(n):
        c.box((SIDE * 2 / n, .5, PITCH), (-SIDE + (k + .5) * SIDE * 2 / n, TOP + .25, mid), drop='+y +x -x +z -z')
    for k in range(1, n):
        x = -SIDE + k * SIDE * 2 / n
        c.box((.17, .30, PITCH - .5), (x, TOP - .15, mid), bevel=.018, drop='+y +z -z')
    # The closed side: a wall on a kerb, with a pilaster where each beam comes down.
    c.box((.4, TOP, PITCH), (-SIDE - .2, TOP / 2, mid), drop='-x +y -y +z -z', cuts=(1, 3, 1))
    for f in c.bm.faces:
        centre = f.calc_center_median()
        if abs(centre.x + SIDE) < .02 and centre.z < TOP / 3 + .01:
            c.tint([f], (.34, .13, .025), .8)
    c.box((.34, .22, PITCH), (-SIDE + .17, .11, mid), bevel=.02, drop='-x -y +z -z')
    # The open side: a parapet, and a downstand under the slab, with the night between them.
    c.box((.28, 1.12, PITCH), (SIDE - .14, .56, mid), bevel=.022, drop='-y +z -z')
    c.box((.28, .62, PITCH), (SIDE - .14, TOP - .31, mid), bevel=.022, drop='+y +z -z')
    # Kerbs that the show cars back up to.
    for s in (-1, 1):
        for z in (mid - 1.9, mid + 1.9):
            c.box((.17, .12, 1.7), (s * 22.1, .06, z), (.72, .40, .05), .9, bevel=.03, drop='-y')

    # ------------------------------------------------ beams and columns
    f = frame[CONCRETE]
    joints = (-SIDE, -OUTER, -INNER, 0, INNER, OUTER, SIDE)
    for a, b in zip(joints, joints[1:]):
        f.box((b - a, .56, .58), ((a + b) / 2, TOP - .28, 0), bevel=.03, drop='+y +x -x')
    f.box((.5, TOP, .9), (-SIDE + .25, TOP / 2, 0), bevel=.03, drop='-x +y -y')
    f.box((.62, TOP, .8), (SIDE - .3, TOP / 2, 0), bevel=.03, drop='+y -y')
    for s in (-1, 1):
        for x in (INNER, OUTER):
            before = set(f.bm.faces)
            f.box((.78, TOP - .5, .78), (s * x, (TOP - .5) / 2, 0), bevel=.055, drop='+y -y')
            new = [g for g in f.bm.faces if g not in before]
            for y in (1.5, 1.22):
                geom = list({v for g in new for v in g.verts}) + list({e for g in new for e in g.edges}) + new
                out = bmesh.ops.bisect_plane(f.bm, geom=geom, plane_co=(0, 0, y), plane_no=(0, 0, 1))
                new = [g for g in out['geom'] if isinstance(g, bmesh.types.BMFace)]
            for g in new:
                h = g.calc_center_median().z
                if h < 1.22:
                    f.tint([g], (.76, .36, .02), 1)
                elif h < 1.5:
                    f.tint([g], (.02, .02, .022), 1)
            # A spread head, where the column takes the beam.
            f.box((1.18, .22, .74), (s * x, TOP - .67, 0), bevel=.05, drop='+y')
            f.box((.92, .09, .92), (s * x, .045, 0), bevel=.025, drop='-y')

    metal = bay[METAL]
    fm = frame[METAL]
    # Rubber guards on the corners that cars find first.
    for s in (-1, 1):
        for x in (INNER, OUTER):
            for a in (-1, 1):
                for b in (-1, 1):
                    for k in range(6):
                        fm.box((.10, .165, .10), (s * x + a * .352, .14 + .165 * (k + .5), b * .352), YELLOW if k % 2 else BLACK, RUBBER, bevel=.012, drop='+y -y')

    def hanger(part, x, low, z, spread=.0):
        for o in ((-spread, spread) if spread else (0,)):
            part.pipe([(x + o, low, z), (x + o, TOP, z)], .008, GALV, GALVANISED, sides=4, every=9)

    # ------------------------------------------------ over the road: lights, sprinklers, trays
    glow = bay[GLOW]
    for x in (-4.25, 4.25):
        for o in (-.085, .085):
            glow.pipe([(x + o, TOP - .735, mid - 1.5), (x + o, TOP - .735, mid + 1.5)], .019, WARM, 1, sides=6, every=9, caps=True)
        metal.sweep([(x, TOP - .66, mid - 1.58), (x, TOP - .66, mid - .5), (x, TOP - .66, mid + .5), (x, TOP - .66, mid + 1.58)],
                    [(-.20, -.055), (-.11, .05), (.11, .05), (.20, -.055), (.185, -.055), (.10, .035), (-.10, .035), (-.185, -.055)], (.55, .55, .54), PAINTED, smooth=False, caps=True)
        for z in (mid - 1.56, mid + 1.56):
            metal.box((.30, .10, .05), (x, TOP - .705, z), (.5, .5, .5), PAINTED, bevel=.01)
        for z in (mid - 1.1, mid + 1.1):
            hanger(metal, x, TOP - .62, z, .07)
        # Conduit feeding each fitting.
        metal.pipe([(x, TOP - .62, mid), (x, TOP - .36, mid), (x + 1.0, TOP - .36, mid)], .014, STEEL, GALVANISED, sides=6)
        metal.box((.13, .07, .13), (x, TOP - .60, mid), STEEL, PAINTED, bevel=.012)

    # Sprinklers: a red main beside the road, branches across it.
    main = 7.3
    metal.pipe([(main, TOP - .50, 0), (main, TOP - .50, PITCH)], .062, RED, sides=10)
    for z in (1.15, PITCH - 1.15):
        metal.pipe([(main, TOP - .40, z), (-8.2, TOP - .40, z)], .030, RED, sides=8, every=1.6)
        metal.pipe([(main, TOP - .50, z), (main, TOP - .38, z)], .042, RED, sides=8)
        for x in (5.9, 2.1, -2.1, -5.9):
            metal.pipe([(x, TOP - .40, z), (x, TOP - .55, z)], .014, (.5, .36, .10), GALVANISED, sides=6)
            metal.pipe([(x, TOP - .555, z), (x, TOP - .565, z)], .042, (.5, .36, .10), GALVANISED, sides=8, caps=True)
    for z in (.9, PITCH - 2.1):
        metal.pipe([(main, TOP - .50, z), (main, TOP - .50, z + .10)], .082, (.30, .02, .012), sides=10, caps=True)
        hanger(metal, main, TOP - .44, z + .4)

    # Cable tray with its bundle, on the other side.
    tray = -7.45
    for o in (-.25, .25):
        metal.sweep([(tray + o, TOP - .55, k * PITCH / 6) for k in range(7)], rect(.018, .085), GALV, GALVANISED, smooth=False)
    for k in range(16):
        metal.box((.5, .018, .035), (tray, TOP - .585, (k + .5) * PITCH / 16), GALV, GALVANISED, drop='+y')
    for o, r, tone in ((-.17, .030, BLACK), (-.10, .024, (.03, .03, .035)), (-.04, .034, BLACK), (.04, .022, (.30, .10, .02)), (.095, .026, BLACK), (.155, .030, (.02, .05, .12))):
        a, b = rng.uniform(0, 6), rng.uniform(.006, .016)
        metal.pipe([(tray + o + math.sin(a + k * math.tau / 8) * b, TOP - .57 + r, k * PITCH / 8) for k in range(9)], r, tone, RUBBER, sides=6, every=2)
    for z in (1.0, 3.6, 6.2):
        metal.box((.58, .03, .04), (tray, TOP - .61, z), STEEL, GALVANISED, drop='')
        hanger(metal, tray, TOP - .61, z, .27)

    # ------------------------------------------------ over the stalls: ducts and mains
    duct = -13.9
    metal.sweep([(duct, TOP - .72, k * PITCH / 10) for k in range(11)], [(-.60, -.27), (-.2, -.27), (.2, -.27), (.60, -.27), (.60, 0), (.60, .27), (-.60, .27), (-.60, 0)], GALV, GALVANISED, smooth=False)
    for k in range(4):
        z = (k + .5) * PITCH / 4
        metal.sweep([(duct, TOP - .72, z - .022), (duct, TOP - .72, z + .022)], rect(1.30, .64), (.42, .44, .47), GALVANISED, smooth=False, caps=True)
    for z in (1.6, 5.9):
        metal.box((1.42, .04, .045), (duct, TOP - 1.03, z), STEEL, GALVANISED)
        hanger(metal, duct, TOP - 1.03, z, .68)
    # Its outlet, blowing across the stalls.
    metal.box((.06, .34, 1.25), (duct + .63, TOP - .73, mid), (.48, .50, .53), GALVANISED, bevel=.01)
    metal.box((.02, .27, 1.15), (duct + .665, TOP - .73, mid), BLACK, RUBBER)
    for k in range(7):
        metal.box((.035, .008, 1.14), (duct + .68, TOP - .85 + k * .04, mid), GALV, GALVANISED, drop='')
    # A spiral duct on the harbour side, with its seams.
    spiral = 13.6
    path = [(spiral, TOP - .68, k * PITCH / 14) for k in range(15)]
    metal.pipe(path, .30, GALV, GALVANISED, sides=18, every=.56)
    for k in range(13):
        z = (k + .5) * PITCH / 13
        metal.pipe([(spiral, TOP - .68, z - .012), (spiral, TOP - .68, z + .012)], .309, (.60, .62, .65), GALVANISED, sides=18, every=9)
    for z in (1.3, 6.4):
        metal.pipe([(spiral, TOP - .68, z - .03), (spiral, TOP - .68, z + .03)], .325, STEEL, GALVANISED, sides=18, every=9, caps=True)
        hanger(metal, spiral, TOP - .5, z, .33)
    metal.pipe([(spiral, TOP - .68, mid), (spiral + .9, TOP - .68, mid)], .16, GALV, GALVANISED, sides=12, every=.4)
    metal.pipe([(spiral + .86, TOP - .68, mid), (spiral + .93, TOP - .68, mid)], .21, (.48, .50, .53), GALVANISED, sides=12, every=9, caps=True)
    # Water mains, one in red oxide and one lagged, held in a row of clamps.
    for x, r, tone, kind in ((15.3, .085, (.13, .17, .20), PAINTED), (15.62, .11, (.42, .43, .42), RUBBER), (-16.2, .075, RED, PAINTED), (-16.5, .05, (.10, .20, .11), PAINTED)):
        metal.pipe([(x, TOP - .52, 0), (x, TOP - .52, PITCH)], r, tone, kind, sides=12)
        for z in (1.1, mid + .2, 6.9):
            metal.pipe([(x, TOP - .52, z - .025), (x, TOP - .52, z + .025)], r + .014, STEEL, GALVANISED, sides=12, every=9, caps=True)
            hanger(metal, x, TOP - .52 + r, z)
    # One weaker light over the stalls each side, and a cold one along the foot of the wall.
    for x in (-20.4, 20.0):
        glow.pipe([(x, TOP - .46, mid - .75), (x, TOP - .46, mid + .75)], .019, tuple(v * .55 for v in WARM), 1, sides=6, every=9, caps=True)
        metal.box((.16, .07, 1.62), (x, TOP - .40, mid), (.5, .5, .5), PAINTED, bevel=.012)

    # ------------------------------------------------ on the walls
    wall = -SIDE
    # Two electrical cabinets with their conduits, and a hose reel in a red box.
    for z, h in ((mid + 1.55, 1.25), (mid + 2.35, .95)):
        metal.box((.26, h, .68), (wall + .13, 1.75, z), (.24, .27, .27), PAINTED, bevel=.014, drop='-x')
        metal.box((.02, h - .1, .58), (wall + .268, 1.75, z), (.27, .30, .30), PAINTED, bevel=.006, drop='-x')
        metal.box((.03, .12, .03), (wall + .29, 1.75, z + .22), BLACK, RUBBER, bevel=.006)
        for o in (-.18, 0, .18):
            metal.pipe([(wall + .07, 1.75 + h / 2, z + o), (wall + .07, TOP - .05, z + o)], .019, GALV, GALVANISED, sides=6, every=1.1)
    metal.box((.24, .78, .72), (wall + .12, 1.35, 1.35), RED, PAINTED, bevel=.016, drop='-x')
    metal.box((.02, .62, .56), (wall + .246, 1.35, 1.35), (.30, .30, .30), PAINTED, drop='-x')
    # A louvre, high up, black behind.
    metal.box((.05, .95, 1.9), (wall + .03, 4.25, mid - .6), BLACK, RUBBER, drop='-x')
    for k in range(9):
        metal.box((.10, .016, 1.86), (wall + .09, 3.84 + k * .103, mid - .6), GALV, GALVANISED)
    for a, b in (((.13, .07, 2.02), (4.76, mid - .6)), ((.13, .07, 2.02), (3.74, mid - .6))):
        metal.box(a, (wall + .065, b[0], b[1]), GALV, GALVANISED, bevel=.008, drop='-x')
    for o in (-1, 1):
        metal.box((.13, 1.08, .07), (wall + .065, 4.25, mid - .6 + o * .97), GALV, GALVANISED, bevel=.008, drop='-x')
    # A rail and a run of wire along the open side.
    for y, r in ((1.42, .035), (1.72, .035), (2.02, .045)):
        metal.pipe([(SIDE - .14, y, 0), (SIDE - .14, y, PITCH)], r, (.16, .17, .19), GALVANISED, sides=8, every=1.96)
    for k in range(4):
        z = (k + .5) * PITCH / 4
        metal.box((.05, .95, .05), (SIDE - .14, 1.56, z), (.16, .17, .19), GALVANISED, bevel=.006, drop='-y')

    # ------------------------------------------------ on the columns
    cyan = frame[GLOW]
    for s in (-1, 1):
        face = s * (INNER - .39)
        # A cold line up the face that looks at the road.
        cyan.box((.035, 2.9, .035), (face - s * .035, 3.15, 0), CYAN, 1, drop='')
        fm.box((.03, 3.06, .11), (face - s * .008, 3.15, 0), BLACK, RUBBER, bevel=.006)
        # Conduit, switch box and its cable on the side.
        fm.pipe([(s * INNER + .18, 1.35, -.41), (s * INNER + .18, TOP - .78, -.41)], .016, GALV, GALVANISED, sides=6)
        fm.box((.17, .24, .09), (s * INNER + .18, 1.45, -.43), (.30, .31, .32), PAINTED, bevel=.01, drop='+z')
        for y in (2.2, 3.3, 4.4):
            fm.box((.07, .03, .04), (s * INNER + .18, y, -.405), GALV, GALVANISED, drop='+z')
        on_wall(frame[DECAL], 'number', (s * INNER - .02, 2.45, -.396), (-1, 0, 0), .62, .31)
        on_wall(frame[DECAL], 'number', (s * OUTER, 2.45, -.396), (-1, 0, 0), .62, .31)
        on_wall(frame[DECAL], 'poster', (s * INNER + .06, 2.05, .396), (1, 0, 0), .42, .84, True)
        on_wall(frame[DECAL], 'drip', (s * INNER, 3.9, .395), (1, 0, 0), .62, 1.24, True)
        on_wall(frame[DECAL], 'drip', (s * OUTER - s * .395, 3.7, 0), (0, 0, s), .62, 1.5, True)

    d = bay[DECAL]
    for z, w in ((1.9, 1.3), (6.4, 1.1)):
        on_wall(d, 'drip', (wall + .006, 3.5, z), (0, 0, 1), w, 3.4, True)
    on_wall(d, 'notice', (wall + .007, 2.9, 1.35), (0, 0, 1), .9, .45)
    on_wall(d, 'crack', (wall + .006, 2.9, 5.1), (0, 0, 1), 2.4, 1.2)
    for k, z in enumerate((2.5, 3.25)):
        on_wall(d, 'poster', (wall + .008, 2.05, z), (0, 0, 1), .62, 1.24, True)
    for s in (-1, 1):
        # Oil where the cars stand, cracks where the slab has moved.
        on_floor(d, 'oil', s * 19.4, mid - 1.75, 2.3, 1.15, .4)
        on_floor(d, 'crack', s * 14.5, 5.0, 3.6, 1.8, 1.2 * s)
        on_floor(d, 'tyre', s * 15.6, mid + 1.7, 5.4, 2.0, 0)
        on_floor(d, 'arrow', s * 13.2, mid - 1.7, 2.6, 1.3, math.pi / 2)

    # The ground under all of it, the road as well, which is where the game looks up how bright a place is.
    ground = bay[FLOOR]
    ground.quad([(-SIDE, 0, PITCH), (SIDE, 0, PITCH), (SIDE, 0, 0), (-SIDE, 0, 0)], [(0, 1), (1, 1), (1, 0), (0, 0)])
    return bay, frame


# ------------------------------------------------------------------------------------------------ light

def matt(name, albedo, image=None, tinted=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    nodes.clear()
    d, o = nodes.new('ShaderNodeBsdfDiffuse'), nodes.new('ShaderNodeOutputMaterial')
    d.inputs['Color'].default_value = (albedo, albedo, albedo, 1)
    if tinted:
        a = nodes.new('ShaderNodeVertexColor')
        a.layer_name = 'Color'
        m.node_tree.links.new(a.outputs['Color'], d.inputs['Color'])
    m.node_tree.links.new(d.outputs[0], o.inputs['Surface'])
    if image:
        t = nodes.new('ShaderNodeTexImage')
        t.image = image
        nodes.active = t
    return m


def gpu():
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        bpy.context.scene.cycles.device = 'GPU'
    except Exception as error:  # a machine without Metal still gets there, more slowly
        print('no gpu:', error)


def select(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def smooth_light(image, strength):
    """Takes the last of the grain out without touching edges: a few passes of a small edge-aware blur."""
    w, h = image.size
    px = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    rgb = px[..., :3]
    used = (rgb.sum(-1) > 0).astype(np.float32)
    for step in (1, 2):
        total, weight = np.zeros_like(rgb), np.zeros((h, w), np.float32)
        key = np.log(rgb.sum(-1) + 1e-3)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                s = np.roll(rgb, (dy * step, dx * step), (0, 1))
                k = np.roll(key, (dy * step, dx * step), (0, 1))
                u = np.roll(used, (dy * step, dx * step), (0, 1))
                g = np.exp(-((k - key) / strength) ** 2) * (.5 ** (abs(dx) + abs(dy))) * u
                total += s * g[..., None]
                weight += g
        rgb = np.where(weight[..., None] > 0, total / np.maximum(weight, 1e-6)[..., None], rgb)
    return rgb


def save(rgb, name, quality=92):
    """`rgb` as it should be stored, bottom row first."""
    os.makedirs(TEXTURES, exist_ok=True)
    h, w = rgb.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=False, float_buffer=False)
    image.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)
    image.pixels.foreach_set(px.ravel())
    path = os.path.join(TEXTURES, name)
    image.file_format = 'JPEG'
    image.filepath_raw = path
    bpy.context.scene.render.image_settings.quality = quality
    image.save(filepath=path, quality=quality)
    print('wrote', name, f'{os.path.getsize(path) / 1024:.0f} KB')


def light(bay, frame):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    gpu()
    size = 1024 if QUICK else 2048
    atlas = bpy.data.images.new('atlas', size, size, float_buffer=True, alpha=False)
    below = bpy.data.images.new('below', size // 2 * 2, size // 4, float_buffer=True, alpha=False)
    shade = {CONCRETE: matt('concrete', .34, atlas), DECAL: matt('decal', .3, atlas), METAL: matt('metal', .4, tinted=True),
             GLOW: matt('glow', .02), FLOOR: matt('floor', .10, below)}
    for kit in (bay, frame):
        for m, ob in kit.items():
            ob.data.materials.clear()
            ob.data.materials.append(shade[m])

    # ---- one sheet for the concrete and the prints on it
    flat = [bay[CONCRETE], frame[CONCRETE], bay[DECAL], frame[DECAL]]
    for ob in (*flat, bay[FLOOR]):
        ob.data.uv_layers.new(name='light')
        ob.data.uv_layers.active = ob.data.uv_layers['light']
    for loop, uv in zip(bay[FLOOR].data.loops, [(0, 1), (1, 1), (1, 0), (0, 0)]):
        bay[FLOOR].data.uv_layers['light'].data[loop.index].uv = uv
    select(*flat)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0, area_weight=0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', margin_method='FRACTION', margin=2.5 / size, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')

    # ---- the neighbours, so that light and shade carry on past the ends of the bay
    for k in (-2, -1, 1, 2, 3):
        for kit in (bay, frame):
            if kit is bay and k == 3:
                continue
            for m, ob in kit.items():
                if m in (DECAL, GLOW):
                    continue
                twin = ob.copy()
                twin.location = to_blender(0, 0, k * PITCH)
                scene.collection.objects.link(twin)
                for v in ('visible_camera',):
                    setattr(twin, v, True)
    # Prints must not shade what they are stuck to.
    for ob in (bay[DECAL], frame[DECAL], bay[GLOW], frame[GLOW]):
        for v in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter', 'visible_shadow'):
            setattr(ob, v, False)

    def panel(name, size_, at, turn, colour, watts):
        lamp = bpy.data.lights.new(name, 'AREA')
        lamp.shape, lamp.size, lamp.size_y, lamp.color, lamp.energy = 'RECTANGLE', *size_, colour, watts
        ob = bpy.data.objects.new(name, lamp)
        ob.location, ob.rotation_euler = to_blender(*at), turn
        scene.collection.objects.link(ob)

    # Night through the open side: the glow of the city and the wet quay.
    panel('night', (PITCH * 5, 4), (SIDE + 2.2, 3.4, PITCH / 2), (math.radians(90), 0, math.radians(90)), (.22, .42, 1.0), 620)
    # A tube shines down out of its reflector, and a little to both sides along the ceiling.
    down, half = (0, 0, math.radians(90)), math.radians(90)
    for k in range(-2, 4):
        z = (k + .5) * PITCH
        for x in (-4.25, 4.25):
            panel('tube', (3.0, .24), (x, TOP - .78, z), down, WARM, 210)
            for s in (-1, 1):
                panel('spill', (3.0, .05), (x + s * .17, TOP - .70, z), (half, 0, -s * half), WARM, 30)
        for x in (-20.4, 20.0):
            panel('stall', (1.5, .14), (x, TOP - .50, z), down, WARM, 46)
        for s in (-1, 1):
            panel('strip', (.05, 2.9), (s * (INNER - .47), 3.15, k * PITCH), (half, 0, s * half), CYAN, 70)
            panel('halo', (.05, 2.9), (s * (INNER - .56), 3.15, k * PITCH), (half, 0, -s * half), CYAN, 7)
    # Things on the floor that the bake should know about: the barriers, and the cars in the stalls.
    block = matt('block', .2)
    for s in (-1, 1):
        for size_, at in (((.5, 1.0, PITCH * 5), (s * 9.72, .5, PITCH / 2)),):
            bpy.ops.mesh.primitive_cube_add(size=1, location=to_blender(*at))
            ob = bpy.context.object
            ob.scale = (size_[0], size_[2], size_[1])
            ob.data.materials.append(block)
    world = bpy.data.worlds.new('night')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (.01, .02, .05, 1)
    scene.world = world

    c = scene.cycles
    c.samples = 24 if QUICK else 420
    c.use_adaptive_sampling = False
    c.max_bounces, c.diffuse_bounces = 6, 5
    c.sample_clamp_indirect = 2
    c.use_light_tree = True
    b = scene.render.bake
    b.use_pass_direct = b.use_pass_indirect = True
    b.use_pass_color = False
    b.margin = 6
    b.target = 'IMAGE_TEXTURES'
    for ob in (*flat, bay[FLOOR]):
        select(ob)
        bpy.ops.object.bake(type='DIFFUSE', use_clear=ob is flat[0] or ob is bay[FLOOR])
        print('baked', ob.name, flush=True)
    b.target = 'VERTEX_COLORS'
    for ob in (bay[METAL], frame[METAL]):
        tint = ob.data.color_attributes['Color']
        made = ob.data.color_attributes.new('_light', 'FLOAT_COLOR', 'POINT')
        ob.data.color_attributes.active_color = made
        select(ob)
        bpy.ops.object.bake(type='DIFFUSE')
        ob.data.color_attributes.active_color = tint
        print('baked', ob.name, flush=True)

    for image, name in ((atlas, 'garage-light.jpg'), (below, 'garage-floor.jpg')):
        rgb = smooth_light(image, .35)
        print(name, 'mean', rgb.reshape(-1, 3).mean(0).round(3), '99%', np.percentile(rgb, 99).round(2), 'most', rgb.max().round(1))
        save(np.sqrt(np.clip(rgb / LIGHT_MAX, 0, 1)), name, 93)


# ------------------------------------------------------------------------------------------------ concrete

def clouds(n, cells, seed, octaves=5, fall=.5):
    """Soft noise that repeats, from 0 to 1."""
    r = np.random.default_rng(seed)
    out, share, total = np.zeros((n, n), np.float32), 1.0, 0.0
    for o in range(octaves):
        m = cells * 2 ** o
        if m > n:
            break
        grid = r.random((m, m), np.float32)
        t = np.arange(n) / n * m
        i = t.astype(int)
        f = (t - i).astype(np.float32)
        f = f * f * (3 - 2 * f)
        j = (i + 1) % m
        top = grid[np.ix_(i, i)] * (1 - f) + grid[np.ix_(i, j)] * f
        low = grid[np.ix_(j, i)] * (1 - f) + grid[np.ix_(j, j)] * f
        out += share * (top * (1 - f[:, None]) + low * f[:, None])
        total += share
        share *= fall
    return out / total


def ramp(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def concrete():
    """Concrete as it comes out of the formwork: boards, joints, tie holes, air bubbles, damp and dirt."""
    n = 1024 if QUICK else 2048
    r = np.random.default_rng(5)
    metre = n / TILE
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    height = (clouds(n, 6, 1) - .5) * .9 + (clouds(n, 48, 2, 4) - .5) * .42 + (clouds(n, 256, 3, 3) - .5) * .22
    # Panels 2.4 m by 1.2 m, each a shade of its own and a hair out of line with the next.
    px, py = n // 2, n // 4
    col, row = (xx // px).astype(int), (yy // py).astype(int)
    shade = r.random((4, 2)).astype(np.float32)[row, col]
    height += (r.random((4, 2)).astype(np.float32)[row, col] - .5) * .8
    dx = np.minimum(xx % px, px - xx % px)
    dy = np.minimum(yy % py, py - yy % py)
    joint = np.minimum(dx, dy)
    wander = (clouds(n, 32, 8, 3) - .5) * 3
    height -= 3.2 * np.exp(-((joint + wander * .4) / (.0042 * metre)) ** 2)
    height += .9 * np.exp(-((joint - .016 * metre) / (.008 * metre)) ** 2) * ramp(clouds(n, 20, 9, 3), .42, .6)
    dirt = np.zeros((n, n), np.float32)

    def dab(cx, cy, radius, draw):
        k = int(radius) + 2
        ix, iy = np.arange(int(cx) - k, int(cx) + k + 1), np.arange(int(cy) - k, int(cy) + k + 1)
        d = np.sqrt((ix[None, :] - cx) ** 2 + (iy[:, None] - cy) ** 2) / radius
        draw(np.ix_(iy % n, ix % n), d.astype(np.float32))

    # Holes left by the ties that held the formwork, half of them plugged.
    for j in range(4):
        for i in range(2):
            for ox in (.25, .75):
                for oy in (.25, .75):
                    plug = r.random() < .5

                    def hole(at, d):
                        height[at] -= (1.6 if plug else 5.5) * (1 - ramp(d, .72, 1.0))
                        height[at] += .8 * np.exp(-((d - 1.0) / .12) ** 2)
                        dirt[at] = np.maximum(dirt[at], (1 - ramp(d, .6, 1.1)) * (.35 if plug else 1))
                    dab((i + ox) * px, (j + oy) * py, .017 * metre, hole)
    # Air trapped against the boards, in clusters.
    where = clouds(n, 5, 21, 3)
    count = 2600 if QUICK else 5200
    for _ in range(count):
        x, y = r.random() * n, r.random() * n
        if where[int(y), int(x)] < .44 + r.random() * .2:
            continue
        size = (.0012 + .0052 * r.random() ** 3.2) * metre
        if size < .55:
            continue

        def bubble(at, d):
            height[at] -= 2.2 * (1 - ramp(d, .35, 1.0))
            dirt[at] = np.maximum(dirt[at], .75 * (1 - ramp(d, .5, 1.05)))
        dab(x, y, size, bubble)
    # Hair cracks wandering up from the joints.
    for _ in range(7):
        x, y, a = r.random() * n, r.random() * n, r.random() * math.tau
        for _ in range(int(r.integers(160, 480))):
            a += r.normal(0, .22)
            x, y = x + math.cos(a) * 1.6, y + math.sin(a) * 1.6
            iy, ix = int(y) % n, int(x) % n
            height[iy, ix] -= 1.6
            dirt[iy, ix] = max(dirt[iy, ix], .5)
    # Water has run down it for years. Rows go up the wall, so a streak is long in y.
    streak = np.repeat(clouds(n, 64, 31, 3)[:1], n, 0) * .55 + clouds(n, 16, 32, 3) * .45
    streak = ramp(streak, .50, .78) * ramp(clouds(n, 3, 33, 3), .36, .7)

    tone = .46 + .15 * (clouds(n, 3, 41, 5) - .5) + .10 * (clouds(n, 24, 42, 4) - .5) + .05 * (clouds(n, 256, 43, 2) - .5) + .07 * (shade - .5)
    tone *= 1 - .42 * streak
    tone *= 1 - .72 * np.clip(dirt, 0, 1)
    tone *= 1 - .45 * np.exp(-(joint / (.006 * metre)) ** 2)
    lime = ramp(clouds(n, 7, 51, 4), .60, .74) * .12
    warm = clouds(n, 4, 52, 3)[..., None]
    rgb = (tone + lime)[..., None] * (np.array([1.0, .985, .955]) * warm + np.array([.94, .97, 1.0]) * (1 - warm))
    save(rgb, 'concrete.jpg', 90)

    k = .5 * n / 2048
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * k
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * k
    length = np.sqrt(gx ** 2 + gy ** 2 + 1)
    rough = np.clip(.80 - .30 * streak + .10 * (clouds(n, 40, 61, 3) - .5) - .12 * lime / .12 * .3 + .12 * dirt, 0, 1)
    save(np.stack([-gx / length * .5 + .5, -gy / length * .5 + .5, rough], -1), 'concrete-relief.jpg', 93)


# ------------------------------------------------------------------------------------------------ out

def export(bay, frame):
    wanted = [ob for kit in (bay, frame) for m, ob in kit.items() if m != FLOOR]
    for ob in wanted:
        if ob.data.uv_layers.get('UVMap'):
            ob.data.uv_layers.active = ob.data.uv_layers['UVMap']
            ob.data.uv_layers['UVMap'].active_render = True
    select(*wanted)
    path = os.path.join(MODELS, 'garage.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True, export_apply=True, export_materials='NONE',
                              export_vertex_color='ACTIVE', export_attributes=True, export_animations=False, export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=7, export_draco_position_quantization=15, export_draco_texcoord_quantization=14,
                              export_draco_color_quantization=10, export_draco_generic_quantization=12, export_draco_normal_quantization=10)
    print('wrote garage.glb', f'{os.path.getsize(path) / 1024:.0f} KB')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if '--textures' in ARGS:
        concrete()
        return
    bay, frame = build()
    bay, frame = ({m: p.finish() for m, p in kit.items()} for kit in (bay, frame))
    for kit in (bay, frame):
        for m, ob in kit.items():
            if m not in (CONCRETE, METAL):
                continue
            # Chamfers take their shading from the big faces beside them, which is what makes an edge look solid.
            select(ob)
            if m == CONCRETE:
                bpy.ops.object.shade_smooth()
            else:
                bpy.ops.object.shade_smooth_by_angle(angle=math.radians(42))
            mod = ob.modifiers.new('normals', 'WEIGHTED_NORMAL')
            mod.keep_sharp = True
            mod.weight = 100
            bpy.ops.object.modifier_apply(modifier=mod.name)
    for name, kit in (('bay', bay), ('frame', frame)):
        for m, ob in kit.items():
            ob.data.calc_loop_triangles()
            print(name, NAMES[m], len(ob.data.loop_triangles), 'triangles', len(ob.data.vertices), 'points')
    if '--count' in ARGS:
        return
    light(bay, frame)
    export(bay, frame)
    if '--save' in ARGS:
        bpy.ops.wm.save_as_mainfile(filepath=ARGS[ARGS.index('--save') + 1])


if __name__ == '__main__':
    main()
