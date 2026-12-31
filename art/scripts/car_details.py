"""
Everything bolted to, cut into, or hung off the body shell.

Lamps, grilles and vents are recessed into the bodywork with booleans rather
than stuck on top of it, because a surface-mounted lamp always reads as a
decal. Panel gaps follow the real surface via carlib.surface_band.
"""
import math
import bpy
import carlib as C
import body_profile as P
from mathutils import Vector


# ---------------------------------------------------------------------------
# panel gaps
# ---------------------------------------------------------------------------

def _section_at(z):
    """Outline of the body half-section at an arbitrary z."""
    from carlib import catmull_rom
    zs = [c[0] for c in P.CONTROL]
    keys = [c[1] for c in P.CONTROL]
    # Invert the z spline by sampling: the table is monotonic in z.
    best_t, best_err = 0.0, 1e9
    for i in range(801):
        t = i / 800
        err = abs(catmull_rom(zs, t) - z)
        if err < best_err:
            best_t, best_err = t, err
    section_keys = []
    for k in range(len(keys[0])):
        w = catmull_rom([kk[k][0] for kk in keys], best_t)
        h = catmull_rom([kk[k][1] for kk in keys], best_t)
        section_keys.append((max(w, 0.0), h))
    pts, segs = C.section_segmented(section_keys, P.RADII, P.SEG_COUNTS)
    return pts, segs


def _seg_slice(segs, lo, hi):
    idx = [i for i, s in enumerate(segs) if lo <= s <= hi]
    return min(idx), max(idx)


def transverse_gap(name, z, seg_lo, seg_hi, width=0.0032, depth=0.011):
    """A shut line running across the body at a fixed z (bonnet, boot, doors).

    When the run reaches the centreline (a bonnet or boot gap does), the strip
    is built as one continuous outline across both halves. Building a half and
    mirroring it leaves two coincident faces meeting at x = 0, which makes the
    cutter non-manifold — and a non-manifold cutter quietly corrupts the shell
    so that every later boolean stops working.
    """
    spans_centre = seg_hi >= P.SEG_ROOF
    rings = []
    for dz in (-width, width):
        pts, segs = _section_at(z + dz)
        a, b = _seg_slice(segs, seg_lo, seg_hi)
        strip = pts[a:b + 1]
        if spans_centre:
            mirrored = [Vector((-q.x, q.y)) for q in reversed(strip[:-1])]
            strip = strip + mirrored
        rings.append((z + dz, strip))
    band = C.surface_band(name, rings, depth=depth)
    if spans_centre:
        return [band]
    # Two separate shells, applied as two booleans: see carlib.boolean_each.
    return [band, C.duplicate(band, name + '_m', mirror_x=True)]


def longitudinal_gap(name, seg_pos, z0, z1, steps=18, width=0.0032,
                     depth=0.011, mirror=True):
    """A shut line running along the body at a fixed position around the
    section (the bonnet's side edges, the boot's side edges)."""
    rings = []
    for s in range(steps):
        z = z0 + (z1 - z0) * s / (steps - 1)
        pts, segs = _section_at(z)
        a, b = _seg_slice(segs, seg_pos, seg_pos)
        mid = (a + b) // 2
        lo = max(mid - 1, 0)
        hi = min(mid + 1, len(pts) - 1)
        rings.append((z, pts[lo:hi + 1]))
    # Narrow the band to a true gap by shrinking the ring slice to two points.
    rings = [(z, [pts[0], pts[-1]]) for z, pts in rings]
    band = C.surface_band(name, rings, depth=depth, bulge=0.004)
    _ = width, mirror
    return [band, C.duplicate(band, name + '_m', mirror_x=True)]


def cut_panel_gaps(shell):
    groups = [
        # bonnet: cowl shut line and the leading edge
        transverse_gap('gap_bonnet_rear', 0.905, P.SEG_FENDER, P.SEG_ROOF),
        transverse_gap('gap_bonnet_front', 1.965, P.SEG_FENDER, P.SEG_ROOF),
        # doors
        transverse_gap('gap_door_front', 0.870, P.SEG_SILL, P.SEG_GLASS),
        transverse_gap('gap_door_rear', -0.700, P.SEG_SILL, P.SEG_GLASS),
        # boot lid
        transverse_gap('gap_boot_front', -1.520, P.SEG_FENDER, P.SEG_ROOF),
        transverse_gap('gap_boot_rear', -2.045, P.SEG_FENDER, P.SEG_ROOF),
        # No longitudinal shut lines: a band only two points wide has no
        # reliable outward normal, so the cutter ends up enclosing the car.
        # The shoulder crease already reads as the bonnet and boot side line.
    ]
    C.boolean_each(shell, [band for group in groups for band in group])


# ---------------------------------------------------------------------------
# front end
# ---------------------------------------------------------------------------

def build_front(shell, mats):
    """Grille, lower intake, quad projector lamps and the splitter."""
    made = []

    # --- recesses cut into the nose ---------------------------------------
    cutters = [
        C.bevel_box('cut_grille', -0.470, 0.470, 0.396, 0.556, 2.020, 2.36, 0.022),
        C.bevel_box('cut_intake', -0.700, 0.700, 0.168, 0.350, 2.000, 2.36, 0.018),
    ]
    for side in (-1, 1):
        # The cutter reaches well past the bodywork. A cutter face that lands
        # almost exactly on the surface makes the exact solver degenerate and
        # delete the whole shell, so only the BACK face sets the pocket depth.
        x0, x1, y0, y1, zb, _zf = _lamp_box(side)
        lamp = C.bevel_box(f'cut_lamp{side}', x0, x1, y0, y1, zb, 2.44, 0.020)
        C.rotate_local(lamp, (0, 0, -3.0 * side), (side * 0.68, 0.620, 2.09))
        cutters.append(lamp)
    C.boolean_each(shell, cutters)

    # --- grille mesh and intercooler --------------------------------------
    slats = []
    for i in range(4):
        y = 0.414 + i * 0.038
        slats.append(C.bevel_box(f'slat{i}', -0.440, 0.440, y, y + 0.017, 2.034, 2.082, 0.004))
    grille = C.join(slats, 'grille')
    C.set_material(grille, mats['carbon'])
    made.append(grille)

    cooler = _mesh_panel('intercooler', -0.41, 0.41, 0.412, 0.540, 2.042, 9, 3)
    C.set_material(cooler, mats['chrome'])
    made.append(cooler)

    lower = _mesh_panel('intake_mesh', -0.665, 0.665, 0.184, 0.336, 2.028, 14, 4)
    C.set_material(lower, mats['carbon'])
    made.append(lower)

    # --- headlights: housing, two projector bowls, one clear lens ----------
    for side in (-1, 1):
        x0, x1, y0, y1, z0, z1 = _lamp_box(side)
        housing = C.bevel_box(f'lamp_housing{side}', x0 + 0.008, x1 - 0.008,
                              y0 + 0.006, y1 - 0.006, z0 + 0.004, z1 - 0.118, 0.008)
        C.set_material(housing, mats['interior'])
        made.append(housing)

        cx = (x0 + x1) * 0.5
        cy = (y0 + y1) * 0.5
        # Two deep reflector bowls per side, each with its own emissive lens.
        # A single flat panel always reads as a sticker; projectors read as a
        # headlight even at a distance.
        bowls, lenses = [], []
        for k, off in enumerate((-0.122, 0.116)):
            r = 0.080 if k == 0 else 0.068
            bowls.append(C.revolve(f'bowl{side}{k}', [
                (z1 - 0.126, 0.0008), (z1 - 0.034, 0.0008),
                (z1 - 0.034, r), (z1 - 0.074, r * 0.84), (z1 - 0.126, r * 0.30),
            ], segments=30, offset=(cx + off * side, cy, 0.0), axis='Z'))
            lenses.append(C.revolve(f'proj{side}{k}', [
                (z1 - 0.060, 0.0008), (z1 - 0.040, 0.0008),
                (z1 - 0.040, r * 0.82), (z1 - 0.060, r * 0.82),
            ], segments=30, offset=(cx + off * side, cy, 0.0), axis='Z'))
        bowl = C.join(bowls, f'lamp_bowls{side}')
        C.set_material(bowl, mats['chrome'])
        made.append(bowl)
        proj = C.join(lenses, f'lamp_projectors{side}')
        C.set_material(proj, mats['headlight'])
        made.append(proj)
        _ = z0

        # Nothing covers the aperture. A transmissive pane in front of an
        # emissive lens dims it, and a solid bezel box is simply a lid — both
        # were tried and both put the headlights out.

    # --- splitter and canards ---------------------------------------------
    splitter = C.bevel_box('splitter', -0.985, 0.985, 0.104, 0.134, 1.98, 2.300, 0.009)
    C.set_material(splitter, mats['carbon'])
    made.append(splitter)
    for side in (-1, 1):
        fin = C.bevel_box(f'splitter_fin{side}', min(side * 0.715, side * 0.745),
                          max(side * 0.715, side * 0.745),
                          0.128, 0.200, 2.07, 2.272, 0.006)
        C.set_material(fin, mats['carbon'])
        made.append(fin)
        canard = C.bevel_box(f'canard{side}', min(side * 0.805, side * 1.005),
                             max(side * 0.805, side * 1.005),
                             0.300, 0.320, 2.06, 2.212, 0.006)
        C.rotate_local(canard, (-7, 0, 0), (side * 0.905, 0.310, 2.14))
        C.set_material(canard, mats['carbon'])
        made.append(canard)

    return made


def _lamp_box(side):
    """Headlight cluster box: x/y extents, pocket back wall, and the plane the
    lens sits on. The cutter extends past the last value; see build_front."""
    inner, outer = 0.420, 0.895
    x0 = min(side * inner, side * outer)
    x1 = max(side * inner, side * outer)
    return (x0, x1, 0.544, 0.700, 1.990, 2.196)


def _mesh_panel(name, x0, x1, y0, y1, z, cols, rows, bar=0.010):
    """A honeycomb-ish grid panel: horizontal and vertical bars."""
    parts = []
    for i in range(cols + 1):
        x = x0 + (x1 - x0) * i / cols
        parts.append(C.box_cutter(f'{name}_v{i}', x - bar / 2, x + bar / 2,
                                  y0, y1, z - 0.012, z))
    for j in range(rows + 1):
        y = y0 + (y1 - y0) * j / rows
        parts.append(C.box_cutter(f'{name}_h{j}', x0, x1, y - bar / 2, y + bar / 2,
                                  z - 0.012, z))
    return C.join(parts, name)


# ---------------------------------------------------------------------------
# rear end
# ---------------------------------------------------------------------------

def build_rear(shell, mats):
    made = []

    # Round quad tail lamps, recessed.
    centres = [(0.352, 0.720), (0.620, 0.720)]
    cutters = []
    for side in (-1, 1):
        for k, (cx, cy) in enumerate(centres):
            cutters.append(C.revolve(f'cut_tail{side}{k}', [
                (-2.32, 0.0008), (-2.175, 0.0008), (-2.175, 0.094), (-2.32, 0.094),
            ], segments=28, offset=(side * cx, cy, 0.0), axis='Z'))
    cutters.append(C.bevel_box('cut_rear_intake', -0.78, 0.78, 0.160, 0.330,
                               -2.34, -2.060, 0.018))
    C.boolean_each(shell, cutters)

    for side in (-1, 1):
        for k, (cx, cy) in enumerate(centres):
            ring = C.revolve(f'tail_ring{side}{k}', [
                (-2.186, 0.078), (-2.186, 0.096), (-2.300, 0.096), (-2.300, 0.078),
            ], segments=28, offset=(side * cx, cy, 0.0), axis='Z')
            C.set_material(ring, mats['carbon'])
            made.append(ring)
            lens = C.revolve(f'tail_lens{side}{k}', [
                (-2.300, 0.0008), (-2.196, 0.0008), (-2.196, 0.082), (-2.288, 0.078),
            ], segments=28, offset=(side * cx, cy, 0.0), axis='Z')
            C.set_material(lens, mats['taillight'])
            made.append(lens)

    diffuser = C.bevel_box('diffuser', -0.775, 0.775, 0.122, 0.176, -2.28, -1.97, 0.011)
    C.set_material(diffuser, mats['carbon'])
    made.append(diffuser)
    fins = []
    for i in range(-3, 4):
        fins.append(C.bevel_box(f'fin{i}', i * 0.185 - 0.013, i * 0.185 + 0.013,
                                0.170, 0.296, -2.265, -2.00, 0.005))
    fin_mesh = C.join(fins, 'diffuser_fins')
    C.set_material(fin_mesh, mats['carbon'])
    made.append(fin_mesh)

    # Twin exhaust tips, angle-cut.
    for side in (-1, 1):
        tip = C.revolve(f'exhaust{side}', [
            (-2.235, 0.0008), (-2.288, 0.0008), (-2.288, 0.060), (-2.268, 0.068),
            (-2.130, 0.068), (-2.130, 0.054), (-2.235, 0.054),
        ], segments=24, offset=(side * 0.550, 0.250, 0.0), axis='Z')
        C.set_material(tip, mats['chrome'])
        made.append(tip)

    # Swan-neck wing.
    blade = C.bevel_box('wing_blade', -0.875, 0.875, 1.252, 1.288, -2.14, -1.78, 0.010)
    C.rotate_local(blade, (9, 0, 0), (0.0, 1.270, -1.96))
    C.set_material(blade, mats['carbon'])
    made.append(blade)
    for side in (-1, 1):
        for part in (
            C.bevel_box(f'wing_post{side}', min(side * 0.555, side * 0.595), max(side * 0.555, side * 0.595),
                        0.990, 1.268, -1.96, -1.84, 0.008),
            C.bevel_box(f'wing_plate{side}', min(side * 0.880, side * 0.906), max(side * 0.880, side * 0.906),
                        1.176, 1.330, -2.18, -1.76, 0.008),
        ):
            C.set_material(part, mats['carbon'])
            made.append(part)

    return made


# ---------------------------------------------------------------------------
# sides, vents, interior
# ---------------------------------------------------------------------------

def build_sides(shell, mats):
    made = []

    # Bonnet vents and front-wing gills, recessed.
    cutters = []
    for side in (-1, 1):
        cutters.append(C.bevel_box(f'cut_hoodvent{side}',
                                   min(side * 0.185, side * 0.495),
                                   max(side * 0.185, side * 0.495),
                                   0.790, 0.920, 1.300, 1.660, 0.012))
        cutters.append(C.bevel_box(f'cut_gill{side}',
                                   min(side * 0.930, side * 1.060),
                                   max(side * 0.930, side * 1.060),
                                   0.470, 0.610, 0.930, 1.110, 0.013))
    C.boolean_each(shell, cutters)

    for side in (-1, 1):
        louvres = []
        for i in range(4):
            z = 1.326 + i * 0.080
            louvres.append(C.bevel_box(f'lv{side}{i}',
                                       min(side * 0.192, side * 0.488),
                                       max(side * 0.192, side * 0.488),
                                       0.830, 0.852, z, z + 0.044, 0.005))
        lv = C.join(louvres, f'hood_louvres{side}')
        C.set_material(lv, mats['carbon'])
        made.append(lv)

        gills = []
        for i in range(3):
            y = 0.488 + i * 0.038
            gills.append(C.bevel_box(f'gl{side}{i}',
                                     min(side * 0.940, side * 1.000),
                                     max(side * 0.940, side * 1.000),
                                     y, y + 0.020, 0.945, 1.095, 0.005))
        gl = C.join(gills, f'wing_gills{side}')
        C.set_material(gl, mats['carbon'])
        made.append(gl)

        skirt = C.bevel_box(f'skirt{side}', min(side * 0.935, side * 0.988),
                            max(side * 0.935, side * 0.988),
                            0.118, 0.238, -1.28, 1.16, 0.010)
        C.set_material(skirt, mats['carbon'])
        made.append(skirt)

        # Mirror: stalk plus a teardrop-ish shell.
        stalk = C.bevel_box(f'mirror_stalk{side}', min(side * 0.955, side * 1.045), max(side * 0.955, side * 1.045),
                            0.836, 0.878, 0.690, 0.752, 0.011)
        C.set_material(stalk, mats['carbon'])
        made.append(stalk)
        shell_m = C.bevel_box(f'mirror{side}', min(side * 1.020, side * 1.145), max(side * 1.020, side * 1.145),
                              0.858, 0.938, 0.645, 0.822, 0.024)
        C.set_material(shell_m, mats['paint'])
        made.append(shell_m)

        handle = C.bevel_box(f'handle{side}', min(side * 0.955, side * 0.990), max(side * 0.955, side * 0.990),
                             0.760, 0.796, -0.300, -0.150, 0.009)
        C.set_material(handle, mats['carbon'])
        made.append(handle)

    return made


def build_interior(mats):
    """Enough cabin that the glass has something behind it: floor, buckets,
    dash, wheel and a half cage."""
    made = []
    floor = C.bevel_box('cabin_floor', -0.76, 0.76, 0.276, 0.314, -1.20, 0.80, 0.01)
    C.set_material(floor, mats['interior'])
    made.append(floor)

    dash = C.bevel_box('dash', -0.78, 0.78, 0.700, 0.842, 0.540, 0.820, 0.028)
    C.set_material(dash, mats['interior'])
    made.append(dash)

    tunnel = C.bevel_box('tunnel', -0.11, 0.11, 0.330, 0.520, -0.70, 0.60, 0.02)
    C.set_material(tunnel, mats['interior'])
    made.append(tunnel)

    for side in (-1, 1):
        base = C.bevel_box(f'seat_base{side}', min(side * 0.165, side * 0.600), max(side * 0.165, side * 0.600),
                           0.340, 0.455, -0.520, -0.055, 0.035)
        back = C.bevel_box(f'seat_back{side}', min(side * 0.175, side * 0.590),
                           max(side * 0.175, side * 0.590),
                           0.410, 0.880, -0.640, -0.510, 0.033)
        C.rotate_local(back, (-9, 0, 0), (side * 0.38, 0.69, -0.565))
        for s in (base, back):
            C.set_material(s, mats['interior'])
            made.append(s)

    wheel_rim = C.revolve('steering_wheel', [
        (-0.018, 0.142), (0.018, 0.142), (0.018, 0.160), (-0.018, 0.160),
    ], segments=28)
    C.select_only(wheel_rim)
    for v in wheel_rim.data.vertices:
        v.co.x += -0.38
    wheel_rim.data.update()
    _tilt_wheel(wheel_rim)
    C.set_material(wheel_rim, mats['interior'])
    made.append(wheel_rim)

    # Half cage behind the seats: reads clearly through the rear screen.
    bar = C.bevel_box('cage_main', -0.72, 0.72, 0.310, 1.060, -0.710, -0.666, 0.017)
    C.set_material(bar, mats['carbon'])
    made.append(bar)
    for side in (-1, 1):
        diag = C.bevel_box(f'cage_diag{side}', min(side * 0.700, side * 0.742), max(side * 0.700, side * 0.742),
                           0.310, 1.020, -1.180, -0.700, 0.013)
        C.set_material(diag, mats['carbon'])
        made.append(diag)
    return made


def _tilt_wheel(obj):
    import mathutils
    rot = mathutils.Euler((0, math.radians(68), 0)).to_matrix()
    centre = Vector(C.to_blender(-0.38, 0.830, 0.620))
    for v in obj.data.vertices:
        v.co = centre + rot @ (v.co - Vector(C.to_blender(-0.38, 0.0, 0.0)))
    obj.data.update()


# ---------------------------------------------------------------------------

def build_markers():
    """Empties the game binds effects to."""
    spec = {
        'exhaust_L': (-0.550, 0.250, -2.280),
        'exhaust_R': (0.550, 0.250, -2.280),
        'headlight_L': (-0.680, 0.620, 2.150),
        'headlight_R': (0.680, 0.620, 2.150),
        'underglow': (0.0, 0.120, 0.0),
    }
    out = []
    for name, (x, y, z) in spec.items():
        e = bpy.data.objects.new(name, None)
        e.empty_display_type = 'PLAIN_AXES'
        e.empty_display_size = 0.12
        e.location = C.to_blender(x, y, z)
        bpy.context.collection.objects.link(e)
        out.append(e)
    return out
