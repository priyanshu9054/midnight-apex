"""
One clean wheel, built once and reused four times.

Tyre carcass with a real sidewall bulge and shoulder, a deep-dish five
twin-spoke rim, a drilled and vaned brake disc, and a separate caliper.
The origin ends up at the exact wheel centre with the axle along X, which is
the pivot contract the game relies on.
"""
import math
import bpy
import carlib as C

TYRE_R = 0.345
HALF_W = 0.1475
BEAD_R = 0.250
RIM_R = 0.238
FACE_X = 0.118          # plane of the spoke face
SPOKE_PAIRS = 5


def build_wheel(materials, name='wheel_master'):
    parts = []

    # ---- tyre -------------------------------------------------------------
    # Sidewalls bulge very slightly and the shoulder is rounded, so the tyre
    # catches a highlight along its edge instead of reading as a flat disc.
    tyre_profile = [
        (-HALF_W, 0.232), (-HALF_W, BEAD_R),
        (-HALF_W - 0.006, 0.288), (-HALF_W - 0.002, 0.322),
        (-HALF_W + 0.014, TYRE_R - 0.008), (-HALF_W + 0.040, TYRE_R),
        (HALF_W - 0.040, TYRE_R), (HALF_W - 0.014, TYRE_R - 0.008),
        (HALF_W + 0.002, 0.322), (HALF_W + 0.006, 0.288),
        (HALF_W, BEAD_R), (HALF_W, 0.232),
    ]
    tyre = C.revolve('tyre', tyre_profile, segments=56)
    C.set_material(tyre, materials['rubber'])

    # Circumferential tread grooves, cut in one pass.
    grooves = []
    for i, gz in enumerate((-0.085, -0.028, 0.028, 0.085)):
        w = 0.013 if i in (0, 3) else 0.016
        grooves.append(C.tube(f'groove{i}', TYRE_R + 0.01, TYRE_R - 0.012,
                              gz - w / 2, gz + w / 2, segments=56))
    C.boolean_each(tyre, grooves)
    parts.append(tyre)

    # ---- rim barrel and lip ----------------------------------------------
    barrel_profile = [
        (-HALF_W + 0.004, 0.225), (-HALF_W + 0.004, RIM_R),
        (HALF_W - 0.002, RIM_R), (HALF_W - 0.002, 0.244),
        (FACE_X + 0.020, 0.246), (FACE_X + 0.020, 0.228),
        (FACE_X - 0.004, 0.226), (FACE_X - 0.004, 0.222),
    ]
    barrel = C.revolve('rim_barrel', barrel_profile, segments=48)
    C.set_material(barrel, materials['rim'])
    parts.append(barrel)

    lip = C.revolve('polished_lip', [
        (.14,.231),(.153,.232),(.155,.238),(.152,.246),(.14,.245),
    ], segments=64)
    C.set_material(lip, materials['chrome'])
    parts.append(lip)

    # ---- five twin spokes -------------------------------------------------
    spokes = []
    for p in range(SPOKE_PAIRS):
        base = 2 * math.pi * p / SPOKE_PAIRS
        for lean in (-1, 1):
            spokes.append(_spoke(base, lean, f'spoke_{p}_{lean}'))
    spoke_mesh = C.join(spokes, 'spokes')
    C.set_material(spoke_mesh, materials['rim'])
    parts.append(spoke_mesh)

    # ---- hub and lug nuts -------------------------------------------------
    hub = C.revolve('hub', [
        (FACE_X - 0.030, 0.0005), (FACE_X + 0.016, 0.0005),
        (FACE_X + 0.016, 0.048), (FACE_X + 0.008, 0.062),
        (FACE_X - 0.030, 0.070),
    ], segments=32)
    C.set_material(hub, materials['rim'])
    parts.append(hub)

    nuts = []
    for i in range(SPOKE_PAIRS):
        a = 2 * math.pi * (i + 0.5) / SPOKE_PAIRS
        nuts.append(C.revolve(f'nut{i}', [
            (FACE_X + 0.004, 0.0005), (FACE_X + 0.019, 0.0005),
            (FACE_X + 0.019, 0.0105), (FACE_X + 0.004, 0.013),
        ], segments=6, offset=(0.0, 0.052 * math.sin(a), 0.052 * math.cos(a))))
    nut_mesh = C.join(nuts, 'lug_nuts')
    C.set_material(nut_mesh, materials['chrome'])
    parts.append(nut_mesh)

    # ---- brake disc: vented, drilled, with a hat -------------------------
    disc = C.tube('brake_disc', 0.214, 0.072, 0.040, 0.068, segments=44)
    C.set_material(disc, materials['chrome'])
    holes = []
    for ring_r, count in ((0.118, 10), (0.162, 14), (0.198, 16)):
        for i in range(count):
            a = 2 * math.pi * (i + 0.3) / count
            holes.append(C.revolve(f'h{ring_r}{i}', [
                (0.030, 0.0005), (0.078, 0.0005), (0.078, 0.0062), (0.030, 0.0062),
            ], segments=8, offset=(0.0, ring_r * math.sin(a), ring_r * math.cos(a))))
    C.boolean_each(disc, holes)
    parts.append(disc)

    hat = C.revolve('disc_hat', [
        (0.040, 0.060), (0.040, 0.076), (0.096, 0.076), (0.096, 0.060),
    ], segments=32)
    C.set_material(hat, materials['rim'])
    parts.append(hat)

    # ---- caliper ----------------------------------------------------------
    caliper = _caliper()
    C.set_material(caliper, materials['caliper'])
    parts.append(caliper)

    wheel = C.join(parts, name)
    C.shade_smooth(wheel, 32)
    return wheel


def _spoke(angle, lean, name):
    """One blade of a twin spoke: narrow at the hub, wide and flat at the rim."""
    r0, r1 = 0.058, 0.228
    verts = []
    faces = []
    steps = 5
    for s in range(steps):
        t = s / (steps - 1)
        r = r0 + (r1 - r0) * t
        # Blades splay apart toward the rim.
        a = angle + lean * math.radians(6.0 + 4.0 * t)
        half = 0.008 + 0.007 * t          # tangential half-width
        depth_front = FACE_X + 0.014 - 0.004 * t
        depth_back = FACE_X - 0.030 - 0.028 * t
        sa, ca = math.sin(a), math.cos(a)
        ta, tc = math.cos(a), -math.sin(a)   # tangential unit vector
        for dx in (depth_back, depth_front):
            for side in (-1, 1):
                y = r * sa + ta * half * side
                z = r * ca + tc * half * side
                verts.append(C.to_blender(dx, y, z))
    # Vertices per step: [back-, back+, front-, front+]
    for s in range(steps - 1):
        b = s * 4
        n = b + 4
        quads = [(0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
        for q in quads:
            faces.append(tuple(b + i if i < 4 else n + (i - 4) for i in q))
    faces.append((0, 2, 3, 1))
    last = (steps - 1) * 4
    faces.append((last + 1, last + 3, last + 2, last))
    return C.new_object(name, verts, faces)


def _caliper():
    """Radial-mount caliper straddling the disc at the trailing edge."""
    inner_r, outer_r = 0.142, 0.205
    a0, a1 = math.radians(118), math.radians(182)
    steps = 10
    verts, faces = [], []
    for s in range(steps):
        a = a0 + (a1 - a0) * s / (steps - 1)
        sa, ca = math.sin(a), math.cos(a)
        for r in (inner_r, outer_r):
            for x in (0.022, 0.092):
                verts.append(C.to_blender(x, r * sa, r * ca))
    for s in range(steps - 1):
        b, n = s * 4, (s + 1) * 4
        faces.append((b + 0, b + 1, n + 1, n + 0))
        faces.append((b + 2, n + 2, n + 3, b + 3))
        faces.append((b + 0, n + 0, n + 2, b + 2))
        faces.append((b + 1, b + 3, n + 3, n + 1))
    faces.append((0, 2, 3, 1))
    last = (steps - 1) * 4
    faces.append((last + 1, last + 3, last + 2, last + 0))
    obj = C.new_object('caliper', verts, faces)
    C.bevel(obj, 0.006, 2, 40)
    C.apply_modifiers(obj)
    return obj
