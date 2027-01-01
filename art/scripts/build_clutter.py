"""Builds everything people leave lying about: the boxes, cans, tools, bikes and fittings that make a place look used.

    Blender --background --factory-startup --python art/scripts/build_clutter.py -- [--only name,name] [--sheet picture.png]

One mesh for each thing, written to public/models/clutter.glb. They share one material, so colour lives in the vertices
and the fourth number says what a face is made of (see FINISH). Shade between parts is worked out here and multiplied in.

Axes are the game's: x to the side, y up, z to the front. Things that stand are measured from the floor under them;
things on a wall from the spot where they touch it, with the wall at z = 0; things overhead from the ceiling at y = 0.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_garage import MODELS, Part, to_blender  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
TAU = math.tau

# What a face is made of: cardboard and wood, rubber, paint and plastic, paint in the colour of each copy, bare metal, light.
MATT, RUBBER, PAINT, TINTED, METAL, GLOW = 0.0, .2, .4, .6, .8, 1.0

BLACK, TAR, GREY = (.014, .014, .016), (.028, .028, .030), (.20, .21, .22)
ZINC, STEEL, CHROME = (.52, .54, .56), (.30, .31, .33), (.72, .73, .75)
RED, YELLOW, WHITE = (.50, .022, .014), (.80, .42, .03), (.72, .72, .70)
CARD, TAPE, WOOD = (.40, .25, .125), (.50, .37, .20), (.34, .215, .11)
BLUE, GREEN, ORANGE = (.03, .12, .42), (.04, .24, .09), (.78, .18, .02)
COPPER = (.60, .26, .10)
rng = random.Random(4711)


class Prop(Part):
    """One thing. `hangs` says which way it is held, which decides where the shade comes from: floor, wall or ceiling."""

    def __init__(self, name, held='floor'):
        super().__init__(name, 9)
        self.held = held

    def moved(self, matrix, build):
        """Runs `build`, then turns and shifts all that it made. `matrix` is in the game's axes."""
        before = set(self.bm.verts)
        build()
        swap = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        m = swap @ matrix @ swap.inverted()
        for v in self.bm.verts:
            if v not in before:
                v.co = m @ v.co

    def block(self, size, at, colour, finish=PAINT, bevel=.006, segments=1, turn=(0, 0, 0), taper=(1, 1)):
        """A box with its edges broken. `taper` narrows the top, `turn` is in radians about x, y and z."""
        made = bmesh.ops.create_cube(self.bm, size=1)['verts']
        for v in made:
            x, y, z = v.co
            k = (1, 1) if y < 0 else taper
            v.co = (x * size[0] * k[0], y * size[1], z * size[2] * k[1])
        faces = list({f for v in made for f in v.link_faces})
        if bevel:
            edges = list({e for f in faces for e in f.edges})
            out = bmesh.ops.bevel(self.bm, geom=edges, offset=min(bevel, min(size) * .45), segments=segments, affect='EDGES', profile=.5)
            faces = list({f for v in {v for f in out['faces'] for v in f.verts} for f in v.link_faces})
        spin = Matrix.Rotation(turn[1], 3, 'Y') @ Matrix.Rotation(turn[0], 3, 'X') @ Matrix.Rotation(turn[2], 3, 'Z')
        for v in {v for f in faces for v in f.verts}:
            c = spin @ v.co
            v.co = to_blender(c.x + at[0], c.y + at[1], c.z + at[2])
        for f in faces:
            f.smooth = True
        self.tint(faces, colour, finish)
        return faces

    def lathe(self, outline, at=(0, 0, 0), axis=(0, 1, 0), sides=20, colour=GREY, finish=PAINT, squash=1.0, half=None):
        """Spins an outline of (radius, height[, colour, finish]) round an axis. What a point carries paints the ring up to the next one."""
        up = Vector(axis).normalized()
        across = up.cross(Vector((0, 0, 1)) if abs(up.z) < .9 else Vector((1, 0, 0))).normalized()
        deep = across.cross(up)
        rows = []
        for p in outline:
            row = []
            for k in range(sides):
                a = k / sides * TAU
                c = Vector(at) + up * p[1] + across * math.cos(a) * p[0] + deep * math.sin(a) * p[0] * squash
                row.append(self.bm.verts.new(to_blender(*c)))
                if p[0] < 1e-5:
                    break
            rows.append(row)
        made = []
        for p, low, high in zip(outline, rows, rows[1:]):
            tone, kind = (p[2], p[3]) if len(p) > 3 else (colour, finish)
            ring = []
            for k in range(sides):
                j = (k + 1) % sides
                corners = [low[k % len(low)], low[j % len(low)], high[j % len(high)], high[k % len(high)]]
                corners = [c for i, c in enumerate(corners) if c not in corners[:i]]
                if len(corners) > 2:
                    f = self.bm.faces.new(corners)
                    f.smooth = True
                    ring.append(f)
            self.tint(ring, tone, kind)
            made += ring
        bmesh.ops.recalc_face_normals(self.bm, faces=made)
        return made

    def rod(self, a, b, radius, colour, finish=METAL, sides=8, end=None):
        """A round bar from one place to another, closed at both ends. `end` is the radius at the far one."""
        a, b = Vector(a), Vector(b)
        long = (b - a).length
        return self.lathe([(0, 0), (radius, 0), (end if end is not None else radius, long), (0, long)], a, b - a, sides, colour, finish)

    def hose(self, points, radius, colour, finish=RUBBER, sides=6, every=.03):
        """A cable or hose that bends smoothly through its points."""
        pts = [Vector(p) for p in points]
        path = []
        for i in range(len(pts) - 1):
            p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
            n = max(2, round((p2 - p1).length / every))
            for k in range(n):
                t = k / n
                path.append(.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        path.append(pts[-1])
        return self.sweep(path, [(math.cos(k / sides * TAU) * radius, math.sin(k / sides * TAU) * radius) for k in range(sides)], colour, finish, caps=True)

    def loft(self, rings, colour, finish=PAINT, ends=True):
        """Skins a row of closed rings, each a list of points."""
        rows = [[self.bm.verts.new(to_blender(*p)) for p in ring] for ring in rings]
        made, n = [], len(rings[0])
        for low, high in zip(rows, rows[1:]):
            for k in range(n):
                made.append(self.bm.faces.new((low[k], low[(k + 1) % n], high[(k + 1) % n], high[k])))
        if ends:
            made += [self.bm.faces.new(rows[0]), self.bm.faces.new(list(reversed(rows[-1])))]
        bmesh.ops.recalc_face_normals(self.bm, faces=made)
        for f in made:
            f.smooth = True
        self.tint(made, colour, finish)
        return made

    def plate(self, corners, colour, finish=PAINT):
        f = self.bm.faces.new([self.bm.verts.new(to_blender(*c)) for c in corners])
        self.tint([f], colour, finish)
        return f

    def bolt(self, at, axis=(0, 0, 1), r=.007):
        self.lathe([(r, 0), (r, r * .8), (0, r)], at, axis, 6, STEEL, METAL)


def shift(tone, low, high):
    """The same colour, a little lighter or darker."""
    k = rng.uniform(low, high)
    return tuple(c * k for c in tone)


def squircle(cx, cy, z, w, h, n=16, power=3.2, low=None):
    """A rounded cross-section standing across z. `low` flattens the lower half to that share of its height."""
    out = []
    for k in range(n):
        a = k / n * TAU
        c, s = math.cos(a), math.sin(a)
        x, y = abs(c) ** (2 / power) * math.copysign(1, c), abs(s) ** (2 / power) * math.copysign(1, s)
        out.append((cx + x * w / 2, cy + y * h / 2 * (low if low and y < 0 else 1), z))
    return out


# ------------------------------------------------------------------------------------------------ fittings on walls

def junction(p, open_=False):
    grey = (.27, .30, .30)
    p.block((.32, .42, .018), (0, 0, .009), STEEL, METAL, .003)
    if not open_:
        p.block((.30, .40, .13), (0, 0, .080), grey, PAINT, .012, 2)
        p.block((.29, .39, .016), (0, 0, .152), (.30, .33, .33), PAINT, .005)
    else:
        for x in (-.144, .144):
            p.block((.012, .40, .13), (x, 0, .080), grey, PAINT, .003)
        for y in (-.194, .194):
            p.block((.30, .012, .13), (0, y, .080), grey, PAINT, .003)
        p.block((.27, .37, .004), (0, 0, .022), (.45, .44, .40), PAINT, .001)
        # Two rows of breakers, one of them tripped, and the wires that somebody never put back.
        for row, y in enumerate((.085, -.055)):
            p.block((.24, .012, .01), (0, y, .032), ZINC, METAL, .002)
            for k in range(7):
                x = -.096 + k * .032
                p.block((.028, .078, .045), (x, y, .052), (.58, .58, .55), PAINT, .003)
                down = (row, k) in ((0, 4), (1, 1))
                p.block((.012, .022, .016), (x, y + (-.012 if down else .010), .080), ORANGE if down else BLACK, PAINT, .002)
        for k, tone in enumerate((RED, BLUE, YELLOW, GREEN, BLACK, RED, WHITE)):
            x = -.10 + k * .032 + rng.uniform(-.006, .006)
            p.hose([(x, .045, .060), (x + rng.uniform(-.02, .02), .02, .095), (x + rng.uniform(-.03, .03), -.10 - rng.random() * .05, .12 + rng.random() * .05),
                    (x * .6 + rng.uniform(-.03, .03), -.21 - rng.random() * .09, .10 + rng.random() * .05)], .0042, tone, RUBBER, 5)
        door = lambda: (p.block((.29, .39, .012), (.145, 0, 0), (.30, .33, .33), PAINT, .004), p.block((.20, .13, .003), (.145, .05, -.007), (.66, .64, .55), MATT, .001))
        p.moved(Matrix.Translation((-.150, 0, .150)) @ Matrix.Rotation(-1.95, 4, 'Y'), door)
    z = .162 if not open_ else None
    if z:
        p.block((.035, .018, .012), (.115, -.01, z), BLACK, PAINT, .003)
        for y in (-.13, .13):
            p.rod((-.151, y - .025, .150), (-.151, y + .025, .150), .007, ZINC)
        # A yellow triangle with a bolt of lightning in it.
        t = .0745
        p.plate([(-.058, .045, z - .0015), (.058, .045, z - .0015), (0, .045 + .10, z - .0015)], BLACK)
        p.plate([(-.046, .052, z - .0007), (.046, .052, z - .0007), (0, .052 + .080, z - .0007)], YELLOW)
        p.plate([(.006, .115, z), (-.012, .084, z), (.002, .086, z)], BLACK)
        p.plate([(-.006, .060, z), (.012, .091, z), (-.002, .089, z)], BLACK)
        for x in (-.135, .135):
            for y in (-.185, .185):
                p.bolt((x, y, .158), r=.005)
    for x in (-.09, 0, .09):
        p.lathe([(.019, 0), (.019, .020), (.013, .024), (.013, .05)], (x, -.20, .07), (0, -1, 0), 10, BLACK, PAINT)
        p.rod((x, .20, .07), (x, .27, .07), .0125, ZINC)


def camera(p):
    """A bullet camera on an arm, looking down and along the wall's front."""
    pale = (.55, .56, .56)
    p.lathe([(0, .018), (.052, .018), (.058, .010), (.058, 0)], (0, 0, 0), (0, 0, 1), 18, pale)
    p.rod((0, 0, .01), (0, -.02, .15), .016, pale, PAINT, 10)
    p.lathe([(0, -.024), (.018, -.018), (.025, 0), (.018, .018), (0, .024)], (0, -.02, .155), (1, 0, 0), 12, STEEL, PAINT)

    def body():
        p.lathe([(0, -.13), (.036, -.13), (.042, -.12), (.042, .12), (.040, .13, BLACK, PAINT), (.034, .128, BLACK, PAINT), (.030, .108, (.006, .007, .01), PAINT), (0, .108)], (0, 0, 0), (0, 0, 1), 20, pale)
        p.lathe([(0, .012), (.012, .008), (.018, 0)], (0, 0, .110), (0, 0, 1), 12, (.02, .03, .06), PAINT)
        for k in range(8):
            a = k / 8 * TAU
            p.lathe([(.0035, 0), (0, .002)], (math.cos(a) * .024, math.sin(a) * .024, .109), (0, 0, 1), 6, (.16, .02, .02), PAINT)
        p.block((.092, .004, .30), (0, .050, .012), pale, PAINT, .0015)
        for x in (-.045, .045):
            p.block((.004, .024, .29), (x, .040, .012), pale, PAINT, .0015)
        p.block((.006, .006, .002), (.020, -.030, .131), (1, .02, .01), GLOW, 0)
    p.moved(Matrix.Translation((0, -.055, .22)) @ Matrix.Rotation(.36, 4, 'X'), body)
    p.hose([(0, .04, .012), (.03, .03, .06), (.022, -.02, .11), (0, -.06, .10)], .0045, BLACK)


def dome(p):
    """A ceiling camera under a dark half-sphere."""
    p.lathe([(.085, 0), (.085, -.030), (.080, -.038), (.066, -.040)], sides=24, colour=(.60, .60, .58))
    p.lathe([(.066, -.038), (.064, -.060), (.050, -.086), (.028, -.100), (0, -.105)], sides=20, colour=(.010, .011, .014))
    p.block((.005, .004, .005), (.074, -.040, 0), (1, .02, .01), GLOW, 0)


def extinguisher(p):
    p.block((.07, .30, .010), (0, .36, .005), STEEL, METAL, .003)
    z = .095
    p.lathe([(0, 0), (.058, 0), (.070, .010), (.072, .025), (.072, .36), (.069, .395), (.056, .425), (.030, .442), (.024, .450), (.024, .468), (0, .468)], (0, .05, z), sides=24, colour=RED)
    p.lathe([(.0735, 0), (.0735, .012)], (0, .30, z), sides=24, colour=ZINC, finish=METAL)
    p.lathe([(.0735, 0), (.0735, .012)], (0, .16, z), sides=24, colour=ZINC, finish=METAL)
    # The paper label goes half way round.
    for k in range(8):
        a, b = (-.9 + k * .225), (-.9 + (k + 1) * .225)
        r = .0727
        for y0, y1, tone in ((.19, .292, (.70, .68, .60)), (.215, .24, (.06, .10, .30)), (.262, .280, RED)):
            q = r + (.0004 if tone != (.70, .68, .60) else 0)
            p.plate([(math.sin(a) * q, y0, z + math.cos(a) * q), (math.sin(b) * q, y0, z + math.cos(b) * q), (math.sin(b) * q, y1, z + math.cos(b) * q), (math.sin(a) * q, y1, z + math.cos(a) * q)], tone, PAINT)
    p.block((.040, .034, .040), (0, .530, z), ZINC, METAL, .004)
    p.block((.022, .010, .150), (0, .562, z + .045), BLACK, PAINT, .004, turn=(-.16, 0, 0))
    p.block((.020, .009, .135), (0, .530, z + .060), BLACK, PAINT, .004, turn=(.12, 0, 0))
    p.lathe([(0, .012), (.017, .012), (.019, .009), (.019, 0)], (.020, .532, z + .012), (1, 0, 0), 14, WHITE)
    p.lathe([(.011, .0), (.011, .002), (0, .002)], (.032, .532, z + .012), (1, 0, 0), 10, GREEN)
    p.rod((-.03, .550, z), (.03, .550, z), .003, CHROME)
    p.hose([(-.018, .530, z), (-.085, .525, z + .02), (-.104, .40, z + .035), (-.088, .24, z + .03), (-.082, .17, z + .025)], .009, BLACK, RUBBER, 8)
    p.lathe([(.011, 0), (.012, .05), (.019, .11), (.016, .11), (0, .09)], (-.082, .175, z + .025), (0, -1, 0), 12, BLACK, PAINT)


def sign_extinguisher(p):
    """The red board above it, with a cylinder and flames drawn on it."""
    p.block((.20, .20, .004), (0, 0, .002), (.55, .02, .015), PAINT, .001)
    w, z = (.74, .73, .70), .0052
    for box in (((-.045, -.06), (-.005, .035)), ((-.034, .035), (-.016, .05)), ((-.05, .05), (.012, .06))):
        (x0, y0), (x1, y1) = box
        p.plate([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], w)
    p.plate([(.025, -.06, z), (.070, -.06, z), (.072, -.02, z), (.055, .03, z), (.040, -.01, z), (.030, .005, z), (.020, -.03, z)], w)
    for x in (-.09, .09):
        for y in (-.09, .09):
            p.bolt((x, y, .004), r=.004)


def fan(p):
    """A square extractor: frame, guard and motor. Its blades are a piece of their own, so that they can turn."""
    w, deep = .46, .20
    for s in (-1, 1):
        p.block((.05, w * 2, deep), (s * (w - .025), 0, deep / 2), ZINC, METAL, .006)
        p.block((w * 2, .05, deep), (0, s * (w - .025), deep / 2), ZINC, METAL, .006)
    # Corners filled in, so that the opening is round.
    n, r = 40, .395
    ring = [(math.cos(k / n * TAU), math.sin(k / n * TAU)) for k in range(n)]
    for k in range(n):
        (a, b), (c, d) = ring[k], ring[(k + 1) % n]
        m = max(abs(a), abs(b)), max(abs(c), abs(d))
        q = w - .04
        out = [(a / m[0] * q, b / m[0] * q), (c / m[1] * q, d / m[1] * q)]
        p.plate([(a * r, b * r, .17), (out[0][0], out[0][1], .17), (out[1][0], out[1][1], .17), (c * r, d * r, .17)], (.44, .46, .48), METAL)
        p.plate([(c * r, d * r, .17), (c * r, d * r, .02), (a * r, b * r, .02), (a * r, b * r, .17)], (.24, .25, .26), METAL)
        p.plate([(a * r, b * r, .012), (c * r, d * r, .012), (0, 0, .012)], (.006, .006, .007), MATT)
    p.lathe([(0, .11), (.075, .105), (.085, .09), (.085, .02)], (0, 0, 0), (0, 0, 1), 18, (.05, .09, .16), PAINT)
    for radius in (.10, .19, .28, .37):
        pts = [(math.cos(k / 28 * TAU) * radius, math.sin(k / 28 * TAU) * radius, .205 + .012 * (1 - radius / .37)) for k in range(29)]
        p.sweep(pts, [(.0035 * math.cos(a), .0035 * math.sin(a)) for a in (0, TAU / 3, TAU * 2 / 3)], STEEL, METAL)
    for k in range(6):
        a = k / 6 * TAU + .26
        p.rod((math.cos(a) * .06, math.sin(a) * .06, .217), (math.cos(a) * .41, math.sin(a) * .41, .196), .005, STEEL, sides=5)
    p.lathe([(.06, .0), (.06, .006), (0, .008)], (0, 0, .214), (0, 0, 1), 16, RED)
    for x in (-.43, .43):
        for y in (-.43, .43):
            p.bolt((x, y, .20), r=.010)


def fan_blades(p):
    for k in range(5):
        a0 = k / 5 * TAU
        rows = []
        for r in (.07, .18, .29, .375):
            wide, pitch = .055 + r * .30, .95 - r * 1.2
            row = []
            for s in (-1, 0, 1):
                a = a0 + s * wide / r * .5
                row.append((math.cos(a) * r, math.sin(a) * r, .145 + s * wide * .5 * math.tan(pitch) * .55 + (1 - abs(s)) * .008))
            rows.append(row)
        for low, high in zip(rows, rows[1:]):
            for i in range(2):
                f = p.plate([low[i], low[i + 1], high[i + 1], high[i]], (.10, .105, .115), METAL)
                f.smooth = True
                g = p.plate([tuple(c - (.003 if j == 2 else 0) for j, c in enumerate(q)) for q in (high[i], high[i + 1], low[i + 1], low[i])], (.07, .075, .08), METAL)
                g.smooth = True
    p.lathe([(0, .18), (.05, .175), (.075, .155), (.075, .12)], (0, 0, 0), (0, 0, 1), 16, STEEL, METAL)


def vent(p):
    """A small grille with a stain's worth of bent slats."""
    for s in (-1, 1):
        p.block((.03, .42, .05), (s * .285, 0, .025), ZINC, METAL, .004)
        p.block((.60, .03, .05), (0, s * .195, .025), ZINC, METAL, .004)
    p.plate([(-.27, -.18, .004), (.27, -.18, .004), (.27, .18, .004), (-.27, .18, .004)], (.004, .004, .005), MATT)
    for k in range(9):
        bent = .25 if k == 5 else 0
        p.block((.54, .004, .042), (0, -.16 + k * .04, .026), ZINC, METAL, 0, turn=(.62 + bent, 0, bent * .12))


# ------------------------------------------------------------------------------------------------ set into floors

def drain(p):
    """A gully with its grating, level with the floor."""
    dark = (.060, .058, .056)
    p.plate([(-.25, .001, .25), (.25, .001, .25), (.25, .001, -.25), (-.25, .001, -.25)], (.002, .002, .002), MATT)
    for s in (-1, 1):
        p.block((.035, .010, .53), (s * .2475, .005, 0), dark, METAL, .003)
        p.block((.46, .010, .035), (0, .005, s * .2475), dark, METAL, .003)
    for k in range(9):
        p.block((.022, .009, .46), (-.2 + k * .05, .0055, 0), (.075, .072, .070), METAL, .002)
    for z in (-.115, .115):
        p.block((.46, .006, .022), (0, .004, z), dark, METAL, .002)


def channel(p):
    """A metre of the gutter that runs the length of a hall."""
    p.plate([(-.10, .001, .5), (.10, .001, .5), (.10, .001, -.5), (-.10, .001, -.5)], (.002, .002, .002), MATT)
    for s in (-1, 1):
        p.block((.022, .010, 1.0), (s * .111, .005, 0), (.10, .10, .10), METAL, .002)
    for k in range(20):
        p.block((.20, .008, .022), (0, .005, -.475 + k * .05), (.085, .083, .080), METAL, .0015)
    p.block((.018, .009, 1.0), (0, .0052, 0), (.085, .083, .080), METAL, .0015)


# ------------------------------------------------------------------------------------------------ tyres and tools

def tyre_outline(radius, wide, rim):
    """Bead to bead over the tread, with the grooves cut in."""
    h = wide / 2
    out = [(rim, -h * .78), (rim + .012, -h * .92), ((rim + radius) / 2, -h), (radius - .030, -h * .97), (radius - .008, -h * .84)]
    for a, b in ((-.62, -.50), (-.22, -.12), (.12, .22), (.50, .62)):
        out += [(radius, a * h), (radius - .009, a * h + .002), (radius - .009, b * h - .002), (radius, b * h)]
    out += [(radius - .008, h * .84), (radius - .030, h * .97), ((rim + radius) / 2, h), (rim + .012, h * .92), (rim, h * .78)]
    return out


def tyre(p, y=0.0, x=0.0, z=0.0, tone=TAR, radius=.33, wide=.24, rim=.225, tilt=(0, 1, 0), chalk=None):
    shape = tyre_outline(radius, wide, rim)
    at = Vector((x, y, z)) + Vector(tilt).normalized() * wide / 2
    p.lathe(shape + [(rim - .012, wide * .3), (rim - .012, -wide * .3), shape[0]], at, tilt, 26, tone, RUBBER)
    if chalk:
        p.lathe([((rim + radius) / 2 + .018, wide * .5 + .0012), ((rim + radius) / 2 + .002, wide * .5 + .0014)], at, tilt, 32, chalk, PAINT)


def tyres(p):
    for k in range(4):
        tyre(p, k * .228, rng.uniform(-.035, .035), rng.uniform(-.035, .035), shift(TAR, .8, 1.25), chalk=YELLOW if k == 3 else None)


def wheel(p):
    """One wheel that leans on whatever is behind it."""
    def build():
        tyre(p, -.12)
        metal = (.42, .43, .45)
        p.lathe([(.222, -.09), (.214, -.095), (.205, .075), (.216, .098), (.224, .098)], (0, 0, 0), (0, 1, 0), 32, metal, METAL)
        p.lathe([(0, .050), (.030, .050), (.034, .044), (.050, .040), (.058, .020), (.058, -.02)], (0, 0, 0), (0, 1, 0), 20, metal, METAL)
        for k in range(6):
            a = k / 6 * TAU
            for s in (-1, 1):
                b = a + s * .17
                p.loft([[(math.cos(a + o * .16) * .05, y, math.sin(a + o * .16) * .05) for o, y in ((-1, .012), (1, .012), (1, .036), (-1, .036))],
                        [(math.cos(b + o * .050) * .208, y, math.sin(b + o * .050) * .208) for o, y in ((-1, .044), (1, .044), (1, .070), (-1, .070))]], metal, METAL)
        for k in range(5):
            a = k / 5 * TAU
            p.lathe([(.007, 0), (.007, .012), (0, .014)], (math.cos(a) * .040, .036, math.sin(a) * .040), (0, 1, 0), 6, CHROME, METAL)
    p.moved(Matrix.Translation((0, .318, .20)) @ Matrix.Rotation(math.pi / 2 - .22, 4, 'X'), build)


def toolbox(p):
    p.block((.46, .17, .20), (0, .090, 0), (.46, .020, .014), PAINT, .010, 2)
    p.block((.47, .045, .21), (0, .190, 0), (.46, .020, .014), PAINT, .012, 2, taper=(.96, .80))
    p.block((.475, .006, .214), (0, .168, 0), BLACK, PAINT, .002)
    for x in (-.14, .14):
        p.block((.032, .055, .010), (x, .165, .106), CHROME, METAL, .003)
    for x in (-.11, .11):
        p.block((.014, .040, .018), (x, .225, 0), STEEL, METAL, .003)
    p.hose([(-.11, .235, 0), (-.09, .262, 0), (0, .268, 0), (.09, .262, 0), (.11, .235, 0)], .009, BLACK, RUBBER, 8)
    for s in (-1, 1):
        p.block((.02, .02, .206), (s * .222, .016, 0), STEEL, METAL, .003)


def spanner(p, x, y, z, turn, long=.24):
    def build():
        p.block((.014, .006, long), (0, 0, 0), CHROME, METAL, .002)
        p.lathe([(.018, -.004), (.018, .004), (.009, .004), (.009, -.004), (.018, -.004)], (0, 0, long / 2 + .010), (0, 1, 0), 14, CHROME, METAL)
        for s in (-1, 1):
            p.block((.009, .008, .026), (s * .011, 0, -long / 2 - .012), CHROME, METAL, .002, turn=(0, s * .25, 0))
    p.moved(Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Y'), build)


def chest(p):
    """A roller cabinet with seven drawers, the third of them left open, and what was in use on top."""
    body, w, d = (.44, .018, .012), .70, .46
    p.block((w, .74, d), (0, .53, 0), body, PAINT, .010, 2)
    p.block((w + .012, .022, d + .012), (0, .912, 0), BLACK, RUBBER, .005)
    y = .865
    for k, h in enumerate((.07, .07, .07, .10, .10, .13, .13)):
        out = .20 if k == 2 else 0
        p.block((w - .06, h - .010, .018), (0, y - h / 2, d / 2 + .006 + out), (.50, .024, .016), PAINT, .003)
        p.block((w - .10, .010, .016), (0, y - .016, d / 2 + .020 + out), CHROME, METAL, .003)
        if out:
            for s in (-1, 1):
                p.block((.004, h - .02, out), (s * (w / 2 - .04), y - h / 2, d / 2 + out / 2), STEEL, METAL, 0)
            p.block((w - .08, .003, out), (0, y - h + .016, d / 2 + out / 2), BLACK, RUBBER, 0)
            for j in range(9):
                p.rod((-.27 + j * .066, y - h + .026, d / 2 + .04), (-.27 + j * .066, y - h + .026, d / 2 + .15), .008, CHROME if j % 3 else RED, sides=8)
        y -= h
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * (w / 2 - .07), sz * (d / 2 - .06)
            p.block((.05, .05, .05), (x, .135, z), STEEL, METAL, .004)
            p.lathe([(0, -.016), (.046, -.016), (.050, -.010), (.050, .010), (.046, .016), (0, .016)], (x, .050, z), (1, 0, 0), 16, BLACK, RUBBER)
    for s in (-1, 1):
        p.hose([(w / 2 + .002, .80, s * .15), (w / 2 + .045, .81, s * .15), (w / 2 + .048, .81, 0)], .009, CHROME, METAL, 8)
    spanner(p, -.20, .928, .06, .5)
    spanner(p, -.10, .928, -.02, -.35, .20)
    spanner(p, .03, .928, .10, 1.2, .17)
    p.lathe([(0, 0), (.032, 0), (.032, .11), (.026, .125), (.012, .13), (.012, .15), (0, .15)], (.22, .923, -.08), sides=16, colour=(.05, .16, .50))
    p.lathe([(0, 0), (.040, 0), (.044, .10), (.041, .10), (.037, .01), (0, .01)], (.27, .923, .08), sides=16, colour=(.70, .70, .66))
    p.block((.15, .028, .10), (-.02, .937, -.14), (.30, .05, .05), MATT, .012, 2, turn=(0, .4, .05))


def jack(p):
    """A low trolley jack with its handle up."""
    tone = (.50, .03, .02)
    for s in (-1, 1):
        p.loft([[(s * .115 + o, y, z) for o, y in ((-.005, lo), (.005, lo), (.005, hi), (-.005, hi))] for z, lo, hi in ((-.30, .05, .17), (-.05, .04, .15), (.30, .04, .09))], tone)
        for z, r in ((-.28, .048), (.28, .036)):
            p.lathe([(0, -.018), (r, -.018), (r, .018), (0, .018)], (s * .145, r, z), (1, 0, 0), 16, STEEL, METAL)
    p.rod((-.16, .048, -.28), (.16, .048, -.28), .010, STEEL)
    p.rod((-.16, .036, .28), (.16, .036, .28), .010, STEEL)
    p.block((.21, .08, .16), (0, .10, -.20), tone, PAINT, .010)
    p.rod((0, .10, -.12), (0, .11, .05), .026, CHROME)
    p.loft([[(x, y, z) for x, y in ((-.05, lo), (.05, lo), (.05, hi), (-.05, hi))] for z, lo, hi in ((-.08, .08, .14), (.12, .12, .17), (.26, .16, .195))], tone)
    p.lathe([(.040, 0), (.052, .008), (.052, .020), (.040, .022), (0, .014)], (0, .195, .255), sides=16, colour=STEEL, finish=METAL)
    p.rod((0, .15, -.24), (0, .98, -.58), .015, STEEL)
    p.rod((0, .78, -.498), (0, 1.0, -.588), .021, BLACK, RUBBER, 10)


def stands(p):
    """A pair of axle stands."""
    for x, turn in ((-.16, .2), (.17, -.5)):
        def build():
            tone = (.62, .33, .02)
            for a in range(4):
                b = a * TAU / 4 + TAU / 8
                p.loft([[(math.cos(b) * r + o, y, math.sin(b) * r + q) for o, q in ((-.014, -.014), (.014, -.014), (.014, .014), (-.014, .014))] for r, y in ((.145, 0), (.045, .25))], tone)
                c = b + TAU / 4
                p.rod((math.cos(b) * .12, .06, math.sin(b) * .12), (math.cos(c) * .12, .06, math.sin(c) * .12), .006, tone, PAINT, 6)
            p.lathe([(.040, .23), (.040, .28), (.026, .28)], sides=14, colour=tone)
            p.rod((0, .26, 0), (0, .36, 0), .022, STEEL)
            p.block((.10, .022, .04), (0, .368, 0), STEEL, METAL, .004)
            for s in (-1, 1):
                p.block((.02, .03, .04), (s * .042, .388, 0), STEEL, METAL, .004)
        p.moved(Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(turn, 4, 'Y'), build)


def drum(p):
    out, y = [(0, .006), (.272, .006), (.290, 0), (.290, .012), (.284, .016)], .016
    for rib in (.29, .58):
        out += [(.284, rib - .02), (.291, rib), (.284, rib + .02)]
    out += [(.284, .864), (.290, .868), (.290, .880), (.283, .880), (.276, .862), (0, .862)]
    p.lathe(out, sides=36, colour=(1, 1, 1), finish=TINTED)
    p.lathe([(.032, 0), (.032, .012), (0, .012)], (.17, .862, .06), sides=14, colour=STEEL, finish=METAL)
    p.lathe([(.018, 0), (.018, .010), (0, .010)], (-.18, .862, -.05), sides=10, colour=STEEL, finish=METAL)
    for k in range(6):
        a, b = -.42 + k * .14, -.42 + (k + 1) * .14
        r = .2855
        p.plate([(math.sin(a) * r, .36, math.cos(a) * r), (math.sin(b) * r, .36, math.cos(b) * r), (math.sin(b) * r, .52, math.cos(b) * r), (math.sin(a) * r, .52, math.cos(a) * r)], (.60, .58, .50), PAINT)


def jerry(p):
    """A flat steel can for petrol."""
    p.block((.33, .40, .15), (0, .205, 0), (1, 1, 1), TINTED, .030, 3)
    for s in (-1, 1):
        for a in (-.5, .5):
            p.block((.26, .016, .008), (0, .20, s * .076), (.55, .55, .55), TINTED, .003, turn=(0, 0, a * 1.5))
    for z in (-.045, 0, .045):
        p.hose([(-.11, .395, z), (-.08, .450, z), (.05, .450, z), (.08, .405, z)], .009, (1, 1, 1), TINTED, 8)
    p.rod((.10, .39, 0), (.155, .47, 0), .026, (.8, .8, .8), TINTED, 12)
    p.rod((.152, .462, 0), (.172, .490, 0), .030, STEEL, METAL, 12)


# ------------------------------------------------------------------------------------------------ packing and rubbish

def carton(p):
    p.block((.44, .32, .36), (0, .16, 0), CARD, MATT, .004)
    p.block((.446, .002, .055), (0, .3205, 0), TAPE, PAINT, 0)
    for s in (-1, 1):
        p.block((.002, .09, .055), (s * .2205, .277, 0), TAPE, PAINT, 0)
    p.plate([(-.15, .10, .1812), (.02, .10, .1812), (.02, .22, .1812), (-.15, .22, .1812)], (.62, .60, .54), MATT)
    for k in range(3):
        p.plate([(-.14, .195 - k * .028, .1816), (.0 - k * .03, .195 - k * .028, .1816), (.0 - k * .03, .205 - k * .028, .1816), (-.14, .205 - k * .028, .1816)], (.05, .05, .06), MATT)


def carton_open(p):
    w, h, d, t = .50, .34, .40, .005
    p.block((w, t, d), (0, t, 0), CARD, MATT, 0)
    for s in (-1, 1):
        p.block((t, h, d), (s * w / 2, h / 2, 0), CARD, MATT, 0)
        p.block((w, h, t), (0, h / 2, s * d / 2), CARD, MATT, 0)
        p.moved(Matrix.Translation((s * w / 2, h, 0)) @ Matrix.Rotation(-s * (.5 + .3 * s), 4, 'Z'), lambda: p.block((.18, t, d - .01), (s * .09, 0, 0), tuple(c * 1.1 for c in CARD), MATT, 0))
        p.moved(Matrix.Translation((0, h, s * d / 2)) @ Matrix.Rotation(s * (.9 - .5 * s), 4, 'X'), lambda: p.block((w - .01, t, .18), (0, 0, s * .09), tuple(c * 1.1 for c in CARD), MATT, 0))
    for k in range(7):
        x, z = rng.uniform(-.17, .17), rng.uniform(-.12, .12)
        p.lathe([(0, 0), (.033, 0), (.033, .17), (.020, .19), (.013, .20), (.013, .215), (0, .215)], (x, .01, z), sides=10, colour=rng.choice((BLUE, RED, (.45, .45, .42), BLACK)))


def pallet(p):
    for k in range(7):
        p.block((1.18, .020, .095), (0, .134, -.36 + k * .12), shift(WOOD, .7, 1.2), MATT, .003, turn=(0, rng.uniform(-.01, .01), 0))
    for x in (-.54, 0, .54):
        p.block((.10, .020, .80), (x, .114, 0), tuple(c * .85 for c in WOOD), MATT, .003)
        for z in (-.35, 0, .35):
            p.block((.10, .084, .10), (x, .062, z), tuple(c * .8 for c in WOOD), MATT, .004)
        p.block((.10, .018, .80), (x, .011, 0), tuple(c * .7 for c in WOOD), MATT, .003)


def sack(p):
    """A tied rubbish bag that has settled."""
    rows = []
    lumps = [(rng.uniform(0, TAU), rng.randint(3, 7), rng.uniform(.012, .030)) for _ in range(5)]
    for r, y in ((.14, .0), (.26, .02), (.31, .10), (.32, .22), (.27, .34), (.18, .43), (.07, .50), (.035, .53), (.06, .57), (.085, .62)):
        ring = []
        for k in range(20):
            a = k / 20 * TAU
            q = r * (1 + sum(math.sin(a * n + o + y * 9) * s for o, n, s in lumps) * (1.0 if y < .5 else 2.2))
            ring.append((math.cos(a) * q, y + (.02 * math.sin(a * 3) if y > .5 else 0), math.sin(a) * q * .92))
        rows.append(ring)
    p.loft(rows, (.020, .021, .023), PAINT)
    p.lathe([(.040, .520), (.044, .527), (.040, .534)], sides=12, colour=YELLOW)


def cup(p, lying=False):
    def build():
        red = (.62, .030, .022)
        p.lathe([(0, .004), (.029, .004), (.030, 0), (.040, .088), (.041, .090), (.0385, .089), (.029, .006), (0, .006, (.10, .045, .015), PAINT)], sides=16, colour=(1, 1, 1), finish=TINTED)
        void = red
        p.lathe([(.0425, .088), (.0425, .096), (.034, .099), (0, .097)], sides=16, colour=(.70, .70, .68))
        p.rod((.008, .09, 0), (.020, .165, .006), .003, (.70, .70, .68), PAINT, 6)
        return void
    if lying:
        p.moved(Matrix.Translation((0, .041, -.05)) @ Matrix.Rotation(math.pi / 2 + .13, 4, 'X'), build)
    else:
        build()


def can(p):
    p.lathe([(0, .010, CHROME, METAL), (.022, .002, CHROME, METAL), (.026, .006, CHROME, METAL), (.033, .014, (1, 1, 1), TINTED), (.033, .100, (1, 1, 1), TINTED), (.027, .112, CHROME, METAL), (.027, .116, CHROME, METAL), (.024, .112, CHROME, METAL), (0, .112, CHROME, METAL)], sides=16)
    p.lathe([(.0333, .040), (.0333, .070)], sides=16, colour=(.72, .72, .70))


def can_crushed(p):
    """Trodden on and lying on its side."""
    rows = []
    for z, r, flat in ((-.050, .024, .8), (-.044, .032, .7), (-.02, .036, .42), (0, .038, .30), (.02, .036, .40), (.042, .033, .62), (.050, .026, .7)):
        rows.append([(math.cos(k / 14 * TAU) * r * (1.25 - flat * .25), .014 + r * flat * .5 + math.sin(k / 14 * TAU) * r * flat * .8, z) for k in range(14)])
    p.loft(rows, (1, 1, 1), TINTED)


def bottle(p):
    def build():
        p.lathe([(0, .004), (.030, .004), (.033, .010), (.033, .140), (.028, .165), (.015, .192), (.013, .205), (.016, .206), (.016, .222), (0, .222)], sides=16, colour=(.10, .16, .17))
        p.lathe([(.0333, .06), (.0333, .11)], sides=16, colour=(1, 1, 1), finish=TINTED)
        p.lathe([(.0165, .204), (.0165, .223), (0, .223)], sides=12, colour=(.05, .18, .50))
    p.moved(Matrix.Translation((0, .033, -.11)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), build)


def bag(p):
    """A paper bag from a late burger, screwed up."""
    rows = []
    for y, w, d in ((0, .15, .09), (.05, .16, .10), (.11, .15, .09), (.16, .12, .07), (.19, .09, .05)):
        rows.append([(x * w / 2 + rng.uniform(-.012, .012), y * (1 + rng.uniform(-.06, .06)), z * d / 2 + rng.uniform(-.012, .012)) for x, z in ((-1, -1), (0, -1.15), (1, -1), (1.1, 0), (1, 1), (0, 1.15), (-1, 1), (-1.1, 0))])
    p.loft(rows, (.50, .33, .17), MATT)
    for f in p.bm.faces:
        f.smooth = False


def papers(p):
    """Three flyers that have been walked over."""
    for k, tone in enumerate(((.66, .64, .58), (.62, .10, .16), (.10, .30, .44))):
        a, cx, cz = rng.uniform(0, 6), rng.uniform(-.16, .16), rng.uniform(-.16, .16)
        c, s = math.cos(a), math.sin(a)
        grid = [[(cx + (x * c - z * s), .004 + k * .002 + .010 * math.sin(x * 21 + k) * math.cos(z * 17 + k * 2) + .006, cz + (x * s + z * c)) for x in (-.074, -.025, .025, .074)] for z in (-.105, -.035, .035, .105)]
        for i in range(3):
            for j in range(3):
                p.plate([grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1], grid[i][j]], tone, MATT).smooth = True


def bucket(p):
    """Put under a leak some time ago, and full."""
    p.lathe([(0, .004), (.100, .004), (.104, 0), (.138, .262), (.146, .264), (.146, .272), (.136, .272), (.128, .20, (.03, .04, .045), PAINT), (0, .20)], sides=24, colour=(.02, .11, .30))
    p.hose([(-.145, .258, 0), (-.13, .20, .09), (0, .165, .148), (.13, .20, .09), (.145, .258, 0)], .0035, ZINC, METAL, 6)


# ------------------------------------------------------------------------------------------------ brought along for the night

def chair(p):
    """A folding camping chair with a drink in its arm."""
    tube, cloth = (.06, .06, .065), (1, 1, 1)
    for s in (-1, 1):
        p.rod((s * .25, .02, .22), (s * .22, .42, -.20), .009, tube, PAINT, 7)
        p.rod((s * .25, .02, -.22), (s * .27, .60, .20), .009, tube, PAINT, 7)
        p.rod((s * .22, .40, -.18), (s * .25, .90, -.30), .009, tube, PAINT, 7)
        p.block((.07, .012, .40), (s * .275, .61, .0), cloth, TINTED, .005)
        p.rod((s * .25, .02, -.22), (s * .255, .05, -.22), .016, BLACK, RUBBER, 8)
        p.rod((s * .25, .0, .22), (s * .25, .03, .22), .016, BLACK, RUBBER, 8)
    for z in (-.21, .21):
        p.rod((-.25, .05, z), (.24, .40, z), .008, tube, PAINT, 7)
        p.rod((.25, .05, z), (-.24, .40, z), .008, tube, PAINT, 7)

    def sheet(rows):
        for low, high in zip(rows, rows[1:]):
            for k in range(len(low) - 1):
                for flip in (0, 1):
                    q = [low[k], low[k + 1], high[k + 1], high[k]]
                    f = p.plate([(x, y - flip * .004, z) for x, y, z in (reversed(q) if flip else q)], cloth, TINTED)
                    f.smooth = True
    xs = [-.25 + k * .0625 for k in range(9)]
    sheet([[(x, .42 - .05 * (1 - (x / .25) ** 2) - .02 * math.sin((z + .2) / .42 * math.pi), z) for x in xs] for z in (.21, .10, 0, -.10, -.19)])
    sheet([[(x, y, -.19 - (y - .40) * .22 - .03 * (1 - (x / .25) ** 2)) for x in xs] for y in (.38, .50, .63, .76, .89)])
    p.lathe([(0, 0), (.033, 0), (.033, .115), (.026, .12), (0, .118)], (.275, .60, .14), sides=14, colour=(.06, .30, .44))


def cooler(p):
    p.block((.56, .30, .34), (0, .165, 0), (1, 1, 1), TINTED, .022, 2, taper=(1.03, 1.03))
    p.block((.60, .060, .375), (0, .345, 0), (.72, .72, .70), PAINT, .018, 2)
    for s in (-1, 1):
        p.block((.03, .05, .18), (s * .300, .24, 0), (.62, .62, .60), PAINT, .010)
        p.block((.06, .02, .30), (s * .2, .01, 0), BLACK, RUBBER, .004)
    p.block((.07, .05, .012), (0, .315, .188), (.55, .55, .53), PAINT, .005)


def generator(p):
    """A petrol generator in its tube frame, running the lights and the music."""
    tube = (.05, .05, .055)
    for s in (-1, 1):
        x = s * .24
        p.hose([(x, .03, -.33), (x, .06, -.35), (x, .40, -.35), (x, .46, -.30), (x, .46, .30), (x, .40, .35), (x, .06, .35), (x, .03, .33), (x, .03, 0), (x, .03, -.33)], .014, tube, PAINT, 8, .06)
    for z in (-.35, .35):
        for y in (.10, .38):
            p.rod((-.24, y, z), (.24, y, z), .012, tube, PAINT, 8)
    p.block((.42, .15, .56), (0, .40, 0), (1, 1, 1), TINTED, .035, 3)
    p.lathe([(.034, 0), (.036, .02), (.028, .028), (0, .030)], (.05, .474, .08), sides=16, colour=BLACK)
    p.lathe([(.014, 0), (.014, .006), (0, .007)], (-.10, .474, -.10), sides=12, colour=WHITE)
    p.block((.26, .20, .24), (-.03, .17, -.13), (.11, .11, .12), METAL, .012)
    for k in range(7):
        p.block((.27, .006, .20), (-.03, .11 + k * .022, -.13), (.20, .20, .21), METAL, 0)
    p.lathe([(0, .0), (.095, .0), (.105, .012), (.105, .05), (0, .05)], (-.16, .17, -.13), (-1, 0, 0), 20, (.55, .55, .53), PAINT)
    p.block((.20, .22, .24), (.02, .17, .16), (.16, .165, .17), METAL, .014)
    p.block((.012, .20, .26), (.235, .18, .14), (.08, .08, .09), PAINT, .004)
    for k, tone in enumerate((BLUE, BLUE, ORANGE)):
        p.lathe([(.024, 0), (.024, .012), (.018, .014), (0, .008, BLACK, PAINT)], (.241, .22, .06 + k * .065), (1, 0, 0), 14, tone)
    p.block((.004, .012, .020), (.243, .13, .05), (.1, 1, .2), GLOW, 0)
    p.block((.13, .11, .22), (.13, .18, -.14), STEEL, METAL, .012)
    p.rod((.13, .18, -.25), (.13, .18, -.30), .018, STEEL)
    for x in (-.18, .18):
        for z in (-.28, .28):
            p.rod((x, 0, z), (x, .03, z), .020, BLACK, RUBBER, 8)


def worklight(p):
    """Two lamps on a tripod, aimed a little down and forward."""
    yellow = (.72, .33, .015)
    for k in range(3):
        a = k / 3 * TAU + .5
        foot = (math.sin(a) * .42, .015, math.cos(a) * .42)
        p.rod((math.sin(a) * .03, .62, math.cos(a) * .03), foot, .011, yellow, PAINT, 7)
        p.rod((0, .30, 0), (math.sin(a) * .24, .28, math.cos(a) * .24), .006, STEEL, METAL, 6)
        p.rod((foot[0], 0, foot[2]), (foot[0], .03, foot[2]), .016, BLACK, RUBBER, 8)
    p.rod((0, .28, 0), (0, 1.10, 0), .016, yellow, PAINT, 10)
    p.rod((0, 1.05, 0), (0, 1.72, 0), .012, STEEL, METAL, 10)
    p.block((.05, .05, .05), (0, 1.08, 0), BLACK, PAINT, .008)
    p.block((.62, .024, .024), (0, 1.72, 0), BLACK, PAINT, .004)
    for s in (-1, 1):
        def lamp():
            p.block((.25, .19, .055), (0, 0, 0), yellow, PAINT, .014, 2)
            for j in range(8):
                p.block((.22, .005, .030), (0, -.07 + j * .02, -.040), BLACK, METAL, 0)
            p.block((.215, .155, .004), (0, 0, .0285), (1, .86, .62), GLOW, 0)
            for x in (-.072, 0, .072):
                p.rod((x, -.09, .038), (x, .09, .038), .0028, STEEL, METAL, 5)
            for e in (-1, 1):
                p.block((.008, .13, .024), (e * .130, -.05, 0), BLACK, PAINT, .002)
            p.block((.27, .008, .024), (0, -.115, 0), BLACK, PAINT, .002)
        p.moved(Matrix.Translation((s * .17, 1.85, .0)) @ Matrix.Rotation(s * .22, 4, 'Y') @ Matrix.Rotation(.20, 4, 'X'), lamp)
    p.hose([(0, 1.66, -.02), (-.05, 1.2, -.06), (.03, .7, -.05), (-.06, .25, -.06), (-.16, .010, -.16), (-.30, .010, -.46), (-.18, .010, -.70)], .006, ORANGE, RUBBER, 6, .06)


def speaker(p):
    """A bass bin with a top on it."""
    black = (.022, .022, .024)
    p.block((.60, .72, .62), (0, .40, 0), black, PAINT, .018, 2)
    p.block((.46, .66, .40), (0, 1.11, -.06), black, PAINT, .018, 2, taper=(1, .92))
    for y, z, w, h in ((.40, .312, .54, .64), (1.11, .135, .40, .58)):
        p.block((w, h, .012), (0, y, z), (.045, .045, .048), METAL, .004)
    for r, y, z in ((.21, .40, .322), (.15, .99, .144)):
        p.lathe([(r, 0), (r - .012, .008), (r - .03, .006), (r * .45, -.02), (r * .36, .004), (0, .016)], (0, y, z), (0, 0, 1), 28, (.06, .06, .064), RUBBER)
    p.lathe([(.090, .006), (.05, -.01), (.014, -.02), (0, -.02)], (0, 1.29, .146), (0, 0, 1), 18, (.05, .05, .054), PAINT, .6)
    for s in (-1, 1):
        for y, z in ((.5, 0), (1.15, -.06)):
            p.block((.012, .10, .17), (s * (.302 if y < 1 else .232), y, z), (.10, .10, .105), METAL, .006)
        for z in (-.27, .27):
            p.rod((s * .25, 0, z), (s * .25, .05, z), .030, BLACK, RUBBER, 10)
    p.block((.07, .014, .004), (-.17, .13, .320), (.1, .55, 1), GLOW, 0)
    p.hose([(.20, .18, -.31), (.26, .10, -.36), (.30, .01, -.46), (.42, .01, -.50)], .007, BLACK, RUBBER, 6, .05)


def desk(p):
    """Where the times are kept: a folding table, a laptop, a cash box, a radio and cold coffee."""
    p.block((1.30, .032, .62), (0, .735, 0), (.50, .50, .48), PAINT, .010, 2)
    for s in (-1, 1):
        for z in (-.24, .24):
            p.rod((s * .52, .72, z), (s * .58, .0, z), .012, STEEL, METAL, 8)
        p.rod((s * .566, .16, -.24), (s * .566, .16, .24), .009, STEEL, METAL, 8)
        p.rod((s * .525, .68, 0), (s * .24, .72, 0), .007, STEEL, METAL, 6)

    def laptop():
        p.block((.34, .018, .235), (0, .009, 0), (.10, .10, .11), METAL, .004)
        p.block((.30, .002, .10), (0, .019, -.035), (.02, .02, .022), PAINT, 0)
        p.block((.10, .002, .06), (0, .019, .065), (.07, .07, .075), PAINT, 0)

        def lid():
            p.block((.34, .225, .008), (0, .112, 0), (.10, .10, .11), METAL, .003)
            p.plate([(-.16, .012, .0046), (.16, .012, .0046), (.16, .212, .0046), (-.16, .212, .0046)], (.05, .17, .34), GLOW)
            for k in range(6):
                w = .11 + .02 * ((k * 7) % 5)
                p.plate([(-.145, .175 - k * .026, .0052), (-.145 + w, .175 - k * .026, .0052), (-.145 + w, .187 - k * .026, .0052), (-.145, .187 - k * .026, .0052)], (.55, .80, 1) if k else (1, .55, .12), GLOW)
        p.moved(Matrix.Translation((0, .018, -.115)) @ Matrix.Rotation(-.30, 4, 'X'), lid)
    p.moved(Matrix.Translation((-.16, .752, .02)) @ Matrix.Rotation(.12, 4, 'Y'), laptop)
    p.block((.24, .10, .17), (.30, .802, -.06), (.07, .12, .09), PAINT, .010, 2)
    p.block((.07, .010, .02), (.30, .858, -.06), CHROME, METAL, .004)
    p.block((.21, .004, .297), (.47, .754, .10), (.30, .19, .09), MATT, .001, turn=(0, .3, 0))
    p.block((.19, .002, .26), (.47, .758, .10), (.66, .65, .60), MATT, 0, turn=(0, .3, 0))
    p.block((.055, .012, .018), (.512, .763, -.022), CHROME, METAL, .003, turn=(0, .3, 0))
    p.block((.055, .12, .034), (-.47, .811, -.10), (.03, .03, .032), PAINT, .008, 2)
    p.rod((-.485, .87, -.105), (-.485, .99, -.105), .0045, BLACK, RUBBER, 6)
    p.moved(Matrix.Translation((-.42, .751, .12)), lambda: p.lathe([(0, 0), (.030, 0), (.040, .092), (.037, .092), (.030, .02), (0, .02)], sides=16, colour=(.66, .65, .62)))
    p.block((.16, .10, .09), (.05, .802, -.20), ORANGE, PAINT, .012, 2)


def bin_(p):
    """A wheelie bin that does not close any more."""
    tone = (1, 1, 1)
    rows = [[(x * w, y, z * d + o) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for y, w, d, o in ((.05, .22, .24, 0), (.94, .28, .34, .03), (.99, .295, .36, .03), (1.0, .295, .36, .03))]
    p.loft(rows, tone, TINTED)
    for f in list(p.bm.faces):
        f.smooth = False
    for k in range(3):
        p.block((.012, .60, .012), (-.14 + k * .14, .50, .302), (.8, .8, .8), TINTED, .003, turn=(.11, 0, 0))

    def lid():
        p.block((.60, .030, .76), (0, .0, .37), tone, TINTED, .012, 2)
        p.block((.50, .020, .60), (0, .020, .37), tone, TINTED, .010)
    p.moved(Matrix.Translation((0, 1.02, -.33)) @ Matrix.Rotation(-.20, 4, 'X'), lid)
    p.rod((-.27, 1.02, -.36), (.27, 1.02, -.36), .016, (.7, .7, .7), TINTED, 10)
    for s in (-1, 1):
        p.lathe([(0, -.022), (.09, -.022), (.10, -.014), (.10, .014), (.09, .022), (0, .022)], (s * .25, .10, -.24), (1, 0, 0), 18, BLACK, RUBBER)
    for k in range(4):
        p.lathe([(0, .0), (.07, .02), (.09, .07), (.06, .12), (0, .14)], (-.16 + k * .10, .96 + (k % 2) * .03, .18 + .06 * (k % 3)), sides=10, colour=(.03, .03, .034) if k % 2 else (.55, .36, .2))


def barrow(p):
    """A cable drum laid flat, used as a table."""
    for y in (.03, .55):
        p.lathe([(0, 0), (.44, 0), (.445, .006), (.445, .034), (.44, .04), (0, .04)], (0, y - .02, 0), sides=32, colour=WOOD, finish=MATT)
    p.lathe([(.20, .02), (.20, .55)], sides=20, colour=tuple(c * .8 for c in WOOD), finish=MATT)
    for k in range(9):
        p.lathe([(.205, 0), (.222, .013), (.205, .026)], (0, .06 + k * .030, 0), sides=24, colour=BLACK, finish=RUBBER)
    for k in range(6):
        a = k / 6 * TAU
        p.bolt((math.cos(a) * .30, .57, math.sin(a) * .30), (0, 1, 0), .012)
    p.lathe([(.05, .571), (.045, .572)], sides=14, colour=BLACK, finish=MATT)
    for x, z, tone in ((.18, .10, RED), (-.10, .22, BLUE), (-.16, -.18, (.5, .5, .5))):
        p.lathe([(0, 0), (.033, 0), (.033, .112), (.027, .118), (0, .115)], (x, .570, z), sides=14, colour=tone)


# ------------------------------------------------------------------------------------------------ motorcycles

def bike_wheel(p, z, radius, wide, discs):
    h, rim = wide / 2, radius - .105
    def put():
        p.lathe([(rim + .014, -h * .72), (rim + .030, -h * .94), (radius - .050, -h), (radius - .016, -h * .78), (radius - .003, -h * .40), (radius, 0), (radius - .003, h * .40), (radius - .016, h * .78), (radius - .050, h), (rim + .030, h * .94), (rim + .014, h * .72)], (0, radius, z), (1, 0, 0), 36, TAR, RUBBER)
        p.lathe([(rim + .018, -h * .74), (rim + .006, -h * .78), (rim - .010, -h * .5), (rim - .012, h * .5), (rim + .006, h * .78), (rim + .018, h * .74)], (0, radius, z), (1, 0, 0), 36, (.10, .085, .05), METAL)
        p.lathe([(0, -.055), (.035, -.055), (.042, -.03), (.042, .03), (.035, .055), (0, .055)], (0, radius, z), (1, 0, 0), 16, (.14, .12, .08), METAL)
        for k in range(5):
            a = k / 5 * TAU + .3
            for o in (-.20, .20):
                c, s, c2, s2 = math.cos(a + o * .9), math.sin(a + o * .9), math.cos(a + o * .55), math.sin(a + o * .55)
                p.rod((0, radius + s * .030, z + c * .030), (0, radius + s2 * (rim - .004), z + c2 * (rim - .004)), .011, (.10, .085, .05), METAL, 6)
        for s in discs:
            x = s * .075
            p.lathe([(.150, -.0025), (.150, .0025), (.095, .0025), (.095, -.0025), (.150, -.0025)], (x, radius, z), (1, 0, 0), 32, CHROME, METAL)
            for k in range(6):
                a = k / 6 * TAU
                p.rod((x, radius + math.sin(a) * .035, z + math.cos(a) * .035), (x, radius + math.sin(a) * .098, z + math.cos(a) * .098), .006, BLACK, METAL, 5)
    put()


def motorbike(p, faired=True):
    """Parked on its stand, leaning to its left. Modelled upright and tipped at the end."""
    coat, dark = (1, 1, 1), (.035, .035, .038)

    def build():
        back, front = (.0, .318, -.70), (.0, .300, .71)
        bike_wheel(p, back[2], .318, .185, (1,))
        bike_wheel(p, front[2], .300, .120, (-1, 1))
        # Fork, yokes and bars. The steering head leans back by 25 degrees.
        for s in (-1, 1):
            x = s * .102
            p.rod((x, .300, .71), (x, .62, .555), .027, dark, METAL, 12)
            p.rod((x, .60, .565), (x, .955, .395), .022, (.55, .42, .15), METAL, 12)
            p.block((.030, .085, .050), (s * .098, .345, .655), (.50, .38, .10), METAL, .008, turn=(.42, 0, 0))
            p.rod((s * .11, .945, .385), (s * .36, .915, .285), .012, dark, PAINT, 8)
            p.rod((s * .24, .930, .333), (s * .37, .913, .281), .018, BLACK, RUBBER, 10)
            p.hose([(s * .24, .935, .355), (s * .31, .925, .350), (s * .37, .905, .315)], .006, CHROME, METAL, 6)
            p.hose([(s * .20, .94, .36), (s * .16, .86, .46), (s * .11, .62, .62), (s * .09, .40, .68)], .005, BLACK, RUBBER, 5)
            # Mirrors.
            p.hose([(s * .20, .95, .34), (s * .26, 1.06, .37), (s * .30, 1.10, .36)], .006, BLACK, PAINT, 6)
            p.block((.10, .060, .020), (s * .325, 1.115, .355), BLACK, PAINT, .010, 2, turn=(0, -s * .15, 0))
            p.plate([(s * .325 + a * .043, 1.115 + b * .022, .3445) for a, b in ((1, -1), (-1, -1), (-1, 1), (1, 1))], (.30, .34, .40), METAL)
            # Twin spars from the head to the pivot, the swing arm, and the foot rests.
            p.loft([[(s * xx + o, y + u, z) for o, u in ((-.016, -h), (.016, -h), (.016, h), (-.016, h))] for xx, y, z, h in ((.045, .82, .37, .045), (.120, .76, .22, .050), (.150, .66, .02, .052), (.135, .50, -.16, .060), (.125, .36, -.19, .035))], (.20, .205, .21), METAL)
            p.loft([[(s * xx + o, y + u, z) for o, u in ((-.014, -h), (.014, -h), (.014, h), (-.014, h))] for xx, y, z, h in ((.110, .420, -.18, .040), (.122, .390, -.42, .042), (.122, .318, -.74, .026))], (.17, .175, .18), METAL)
            p.rod((s * .10, .318, -.70), (s * .145, .318, -.70), .020, STEEL, METAL, 10)
            p.rod((s * .15, .330, -.16), (s * .245, .335, -.17), .011, BLACK, RUBBER, 8)
            p.block((.012, .10, .09), (s * .150, .36, -.19), dark, METAL, .006)
        p.block((.24, .026, .075), (0, .955, .385), dark, METAL, .008, turn=(.42, 0, 0))
        p.block((.24, .030, .080), (0, .790, .465), dark, METAL, .008, turn=(.42, 0, 0))
        p.block((.13, .065, .030), (0, .990, .42), BLACK, PAINT, .010, turn=(-.7, 0, 0))
        # Engine: cases, a slanting block with its fins, covers on both sides and the sump.
        p.block((.30, .22, .36), (0, .36, .02), (.11, .11, .115), METAL, .030, 2)
        p.block((.33, .22, .20), (0, .54, .16), (.13, .13, .135), METAL, .012, turn=(.42, 0, 0))
        for k in range(6):
            p.block((.345, .007, .215), (0, .50 + k * .020, .14 + k * .009), (.20, .20, .205), METAL, 0, turn=(.42, 0, 0))
        p.block((.31, .07, .18), (0, .665, .215), (.06, .06, .064), METAL, .018, 2, turn=(.42, 0, 0))
        p.block((.16, .10, .24), (0, .225, .05), (.09, .09, .095), METAL, .020)
        for s, r in ((1, .085), (-1, .100)):
            p.lathe([(r, 0), (r, .020), (r - .018, .034), (0, .036)], (s * .15, .36, .10 if s > 0 else -.04), (s, 0, 0), 20, (.15, .15, .155), METAL)
            for k in range(6):
                a = k / 6 * TAU
                p.bolt((s * .170, .36 + math.sin(a) * (r - .010), (.10 if s > 0 else -.04) + math.cos(a) * (r - .010)), (s, 0, 0), .006)
        # Radiator, four header pipes into one, and a silencer up the right side.
        p.block((.34, .20, .035), (0, .55, .335), (.05, .05, .054), METAL, .006, turn=(.28, 0, 0))
        for k in range(4):
            x = -.108 + k * .072
            p.hose([(x, .54, .255), (x, .47, .345), (x * .9, .30, .345), (x * .5, .175, .20), (-.02 + x * .2, .160, .0)], .0155, (.34, .25, .17), METAL, 8, .05)
        p.hose([(-.02, .160, .02), (-.06, .160, -.16), (-.15, .24, -.30), (-.19, .40, -.44)], .025, (.34, .25, .17), METAL, 10, .05)
        p.lathe([(.024, -.02), (.050, .02), (.054, .05), (.054, .36), (.048, .39), (.030, .395), (.026, .36, BLACK, MATT), (0, .36)], (-.195, .41, -.45), (-.05, .42, -.72), 20, (.16, .165, .17), METAL)
        p.lathe([(.056, .30), (.056, .33)], (-.195, .41, -.45), (-.05, .42, -.72), 20, CHROME, METAL)
        # Chain and its guard, spring, side stand.
        for y in (.385, .300):
            p.rod((.082, y, -.16), (.082, y - .03, -.70), .006, (.25, .20, .10), METAL, 5)
        p.lathe([(.100, -.003), (.100, .003), (.060, .003), (.060, -.003), (.100, -.003)], (.082, .318, -.70), (1, 0, 0), 24, STEEL, METAL)
        pts = [(.0 + math.cos(k * .8) * .032, .38 + k * .0046, -.24 + math.sin(k * .8) * .032) for k in range(56)]
        p.sweep(pts, [(.0055 * math.cos(a), .0055 * math.sin(a)) for a in (0, TAU / 4, TAU / 2, TAU * 3 / 4)], (.60, .42, .02), PAINT)
        p.rod((.11, .24, .02), (.265, .012, -.055), .011, dark, METAL, 8)
        p.block((.060, .010, .045), (.272, .010, -.055), dark, METAL, .004)
        # Tank.
        rings = []
        for z, w, low, high in ((.325, .10, .83, .895), (.28, .23, .80, .945), (.18, .315, .775, .980), (.06, .325, .765, .982), (-.05, .285, .765, .955), (-.14, .205, .775, .905), (-.20, .150, .785, .860)):
            rings.append(squircle(0, (low + high) / 2, z, w, high - low, 18, 2.9))
        p.loft(rings, coat, TINTED)
        p.lathe([(.042, 0), (.042, .006), (.034, .009), (0, .009)], (0, .978, .15), (0, 1, -.10), 20, CHROME, METAL)
        # Seat and the tail that rises behind it.
        rings = [squircle(0, y, z, w, h, 14, 2.8) for z, w, y, h in ((-.17, .15, .800, .07), (-.26, .24, .792, .08), (-.38, .27, .805, .085), (-.50, .235, .842, .075), (-.56, .17, .865, .05))]
        p.loft(rings, (.020, .020, .021), RUBBER)
        rings = [squircle(0, y, z, w, h, 16, 2.6) for z, w, y, h in ((-.28, .21, .745, .06), (-.44, .25, .785, .10), (-.58, .225, .855, .115), (-.72, .165, .905, .080), (-.86, .085, .945, .038))]
        p.loft(rings, coat, TINTED)
        p.block((.095, .022, .012), (0, .935, -.866), (.50, .012, .010), PAINT, .002, turn=(.3, 0, 0))
        p.block((.018, .24, .10), (0, .74, -.80), dark, PAINT, .006, turn=(-.55, 0, 0))
        p.block((.18, .12, .004), (0, .655, -.885), (.66, .66, .62), PAINT, .001, turn=(.22, 0, 0))
        for s in (-1, 1):
            p.rod((s * .03, .77, -.80), (s * .12, .78, -.82), .012, (.60, .22, .02), PAINT, 8)
        # Front mudguard.
        arcs = []
        for k in range(9):
            a = math.radians(38 + k * 15)
            r = .318
            z, y = front[2] + math.cos(a) * r, front[1] + math.sin(a) * r
            dz, dy = math.cos(a) * .010, math.sin(a) * .010
            arcs.append([(-.070, y - math.sin(a) * .030, z - math.cos(a) * .030), (-.050, y + dy, z + dz), (0, y + dy * 1.8, z + dz * 1.8), (.050, y + dy, z + dz), (.070, y - math.sin(a) * .030, z - math.cos(a) * .030), (.045, y, z), (0, y + dy * .5, z + dz * .5), (-.045, y, z)])
        p.loft(arcs, coat, TINTED)
        if faired:
            # Nose, screen and the flanks that wrap the engine.
            rings = [squircle(0, y, z, w, h, 18, 2.5) for z, w, y, h in ((.36, .36, .915, .20), (.48, .37, .890, .25), (.60, .33, .850, .24), (.72, .25, .805, .18), (.81, .13, .775, .09), (.835, .05, .768, .035))]
            p.loft(rings, coat, TINTED)
            p.loft([[(x * w, y + (1 - x * x) * lift, z - x * x * back_) for x in (-1, -.6, -.2, .2, .6, 1)] + [(x * w, y + (1 - x * x) * lift - .006, z - x * x * back_ - .004) for x in (1, .6, .2, -.2, -.6, -1)]
                    for y, z, w, lift, back_ in ((.960, .585, .135, .040, .06), (1.030, .495, .130, .045, .06), (1.090, .405, .105, .045, .05))], (.05, .06, .075), PAINT)
            def skin(x, z):
                """How high the nose is at a place, from the sections it was skinned over."""
                keys = ((.48, .37, .890, .25), (.60, .33, .850, .24), (.72, .25, .805, .18), (.81, .13, .775, .09))
                for a, b in zip(keys, keys[1:]):
                    if z <= b[0]:
                        t = (z - a[0]) / (b[0] - a[0])
                        w, y, h = (a[i] + (b[i] - a[i]) * t for i in (1, 2, 3))
                        return y + h / 2 * max(0, 1 - min(1, abs(x) / (w / 2)) ** 2.5) ** .4
                return .78
            for s in (-1, 1):
                rows = []
                for k in range(6):
                    z = .600 + k * .030
                    a, b = .030 + k * .002, (.136, .132, .124, .112, .094, .066)[k]
                    rows.append([(s * (a + (b - a) * j / 4), skin(a + (b - a) * j / 4, z) + .0035, z) for j in range(5)])
                for low, high in zip(rows, rows[1:]):
                    for j in range(4):
                        edge = j in (0, 3) or low is rows[0] or high is rows[-1]
                        f = p.plate([low[j], high[j], high[j + 1], low[j + 1]][::s], (.03, .032, .036) if edge else (.62, .68, .76), PAINT)
                        f.smooth = True
                outline = ((.42, .80, .165), (.52, .66, .175), (.45, .44, .175), (.34, .27, .150), (.10, .20, .125), (-.10, .235, .135), (-.02, .42, .178), (.12, .56, .182), (.27, .74, .172))
                outer, inner = [(s * x, y, z) for z, y, x in outline], [(s * (x - .012), y, z) for z, y, x in outline]
                p.loft([inner, outer], coat, TINTED)
                # A cut through the flank, where hot air leaves.
                p.plate([(s * .1835, .50, .22), (s * .1835, .40, .16), (s * .1835, .36, .22), (s * .1835, .46, .29)][::s], BLACK, MATT)
                p.plate([(s * .1838, .585, .36), (s * .1838, .565, .36), (s * .1838, .50, .10), (s * .1838, .52, .10)][::-s], (.80, .80, .78), PAINT)
        else:
            p.lathe([(0, -.10), (.055, -.095), (.085, -.05), (.092, 0), (.096, .004, CHROME, METAL), (.096, .018, CHROME, METAL), (.086, .020, (.62, .68, .76), PAINT), (.05, .032, (.62, .68, .76), PAINT), (0, .036)], (0, .845, .545), (0, 0, 1), 26, BLACK, PAINT)
            for s in (-1, 1):
                p.lathe([(0, -.03), (.036, -.03), (.040, .0), (.036, .012), (0, .014)], (s * .055, 1.005, .40), (0, .55, -.85), 16, BLACK, PAINT)
                p.rod((s * .10, .83, .52), (s * .19, .84, .52), .012, (.60, .22, .02), PAINT, 8)
    p.moved(Matrix.Rotation(-.17, 4, 'Z'), build)


# ------------------------------------------------------------------------------------------------ all of them

THINGS = {
    'junction': ('wall', junction), 'junction_open': ('wall', lambda p: junction(p, True)), 'camera': ('wall', camera), 'dome': ('ceiling', dome),
    'extinguisher': ('wall', extinguisher), 'extinguisher_sign': ('wall', sign_extinguisher), 'fan': ('wall', fan), 'fan_blades': ('wall', fan_blades), 'vent': ('wall', vent),
    'drain': ('floor', drain), 'channel': ('floor', channel),
    'tyre': ('floor', tyre), 'tyres': ('floor', tyres), 'wheel': ('floor', wheel), 'toolbox': ('floor', toolbox), 'chest': ('floor', chest), 'jack': ('floor', jack), 'stands': ('floor', stands),
    'drum': ('floor', drum), 'jerry': ('floor', jerry), 'carton': ('floor', carton), 'carton_open': ('floor', carton_open), 'pallet': ('floor', pallet), 'sack': ('floor', sack),
    'cup': ('floor', cup), 'cup_fallen': ('floor', lambda p: cup(p, True)), 'can': ('floor', can), 'can_crushed': ('floor', can_crushed), 'bottle': ('floor', bottle), 'bag': ('floor', bag), 'papers': ('floor', papers),
    'bucket': ('floor', bucket), 'chair': ('floor', chair), 'cooler': ('floor', cooler), 'generator': ('floor', generator), 'worklight': ('floor', worklight), 'speaker': ('floor', speaker), 'desk': ('floor', desk),
    'bin': ('floor', bin_), 'cable_drum': ('floor', barrow), 'sportbike': ('floor', motorbike), 'roadster': ('floor', lambda p: motorbike(p, False)),
}


def shade(ob, held):
    """How much of the room each point sees, from rays that stop at the thing itself and at whatever it is fixed to."""
    mesh = ob.data
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons])
    size = max(ob.dimensions)
    reach = min(.7, max(.12, size * .5))
    golden, rays = math.pi * (3 - math.sqrt(5)), []
    for k in range(28):
        z = 1 - (k + .5) / 28
        r = math.sqrt(1 - z * z)
        rays.append(Vector((math.cos(k * golden) * r, math.sin(k * golden) * r, z)))
    seen = []
    for v in mesh.vertices:
        n = v.normal
        turn = Vector((0, 0, 1)).rotation_difference(n)
        start = v.co + n * max(.0006, size * .002)
        light = total = 0.0
        for ray in rays:
            d = turn @ ray
            w = ray.z
            total += w
            hit = tree.ray_cast(start, d, reach)
            near = hit[3] / reach if hit[0] is not None else 1
            # The floor under it, or the wall behind it. Blender's z is up, and its y runs away from the front.
            gap = start.z / -d.z if held == 'floor' and d.z < -.01 else (-start.y) / d.y if held == 'wall' and d.y > .01 else None
            if gap is not None and gap < reach:
                near = min(near, .35 + .65 * max(0, gap) / reach)
            light += w * min(1, near)
        seen.append(.22 + .78 * (light / total) ** 1.15)
    layer = mesh.color_attributes['Color']
    for loop, item in zip(mesh.loops, layer.data):
        c = item.color
        k = 1 if c[3] > .9 else seen[loop.vertex_index]
        item.color = (c[0] * k, c[1] * k, c[2] * k, c[3])


def sheet(things, path):
    """A picture of everything in rows, to judge shapes by."""
    scene = bpy.context.scene
    mat = bpy.data.materials.new('look')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Color'
    shader = nodes['Principled BSDF']
    links.new(attr.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = .45
    x = z = tall = 0.0
    for ob in things:
        ob.data.materials.append(mat)
        w = ob.dimensions.x + .22
        if x + w > 7.6:
            x, z, tall = 0.0, z - tall - .25, 0.0
        low = min(v.co.x for v in ob.data.vertices)
        base = min(v.co.z for v in ob.data.vertices)
        ob.location = (x - low, 0, z - base - ob.dimensions.z)
        ob.rotation_euler = (0, 0, math.radians(-24))
        x, tall = x + w, max(tall, ob.dimensions.z)
    camera_ = bpy.data.objects.new('eye', bpy.data.cameras.new('eye'))
    scene.collection.objects.link(camera_)
    camera_.data.type = 'ORTHO'
    camera_.data.ortho_scale = max(8.2, -(z - tall) * 1.05 * 1.5)
    middle = (z - tall) / 2
    tilt = math.radians(72)
    camera_.location = (3.8, -math.sin(tilt) * 20, middle + math.cos(tilt) * 20)
    camera_.rotation_euler = (tilt, 0, 0)
    scene.camera = camera_
    for angle, power in (((.7, .2, .5), 3.2), ((1.2, 0, -1.2), 1.4)):
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
        sun.data.energy, sun.rotation_euler = power, angle
        scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new('w')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.5, .55, .62, 1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = .7
    scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in {e.identifier for e in scene.render.bl_rna.properties['engine'].enum_items} else 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x, scene.render.resolution_y = 2100, 1400
    scene.view_settings.view_transform = 'AgX'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for ob in things:
        ob.location, ob.rotation_euler = (0, 0, 0), (0, 0, 0)
        ob.data.materials.clear()


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    only = ARGS[ARGS.index('--only') + 1].split(',') if '--only' in ARGS else None
    made, total = [], 0
    for name, (held, build) in THINGS.items():
        if only and name not in only:
            continue
        rng.seed(name)
        p = Prop(name, held)
        build(p)
        bmesh.ops.triangulate(p.bm, faces=p.bm.faces[:])
        ob = p.finish()
        while ob.data.uv_layers:
            ob.data.uv_layers.remove(ob.data.uv_layers[0])
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
        mod = ob.modifiers.new('normals', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.context.view_layer.update()
        shade(ob, held)
        made.append(ob)
        total += len(ob.data.polygons)
        print(f'  {name:18} {len(ob.data.polygons):6} triangles')
    print('THINGS', len(made), 'TRIANGLES', total)
    if '--sheet' in ARGS:
        sheet(made, ARGS[ARGS.index('--sheet') + 1])
    if only:
        return
    bpy.ops.object.select_all(action='DESELECT')
    for ob in made:
        ob.select_set(True)
    path = os.path.join(MODELS, 'clutter.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True, export_apply=True, export_materials='NONE',
                              export_vertex_color='ACTIVE', export_attributes=False, export_animations=False, export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_color_quantization=10, export_draco_normal_quantization=9)
    print('wrote clutter.glb', f'{os.path.getsize(path) / 1024:.0f} KB')


if __name__ == '__main__':
    main()
