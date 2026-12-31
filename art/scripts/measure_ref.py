"""
Measure a reference car body and emit a CONTROL table for body_profile.py.

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python art/scripts/measure_ref.py

The reference mesh itself is never shipped: it lives in git-ignored
references/ and only the numbers it yields end up in the repository. The
exported car is our own geometry, built by build_car.py from this table.

Method: isolate the body shell from its sprue, scale it to real metres, stand
it on the ground, then raycast a grid of horizontal rays at it to recover the
half-width of the body at every height of every station along its length.
The eight key points each station needs are then fitted to that profile.
"""
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
REF = os.path.join(ROOT, 'references', 'r34-kit',
                   'nissan-skyline-gtr-r34-kit-card-v2-body.stl')

# Targets from the supplied 2F2F spec sheet.
TARGET_LENGTH = 4.60     # metres, nose to tail
TARGET_WIDTH = 1.78
TARGET_ROOF = 1.36       # highest point of the roof above the ground
STATIONS = 21            # control sections written out
HEIGHT_SAMPLES = 180
EPS = 0.004

# Clipping thresholds, in the STL's own millimetres. Measured from a vertex
# occupancy scan: the sprue rail is everything under 4.5 mm and the parts row
# is everything past x = 350.
SPRUE_TOP = 4.5
PARTS_X = 350.0

# The shell has no underbody — it stops at the sills, which is correct for a
# body shell. The floor and rocker are synthesised at the game's ride height.
RIDE_HEIGHT = 0.118
FLOOR_HALF_WIDTH = 0.80
SILL_GROUND = 0.150


def import_body():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.wm.stl_import(filepath=REF)
    except Exception:
        bpy.ops.import_mesh.stl(filepath=REF)

    body = bpy.context.selected_objects[0]
    bpy.context.view_layer.objects.active = body

    # The print is a body shell moulded onto a sprue frame, with the small
    # parts in a row beside it. Separating by loose parts does not help: the
    # gates make it one connected shell. Clip it geometrically instead — the
    # frame is a flat rail below SPRUE_TOP, and the parts row sits beyond
    # PARTS_X. What is left is the car.
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(body.data)
    doomed = [f for f in bm.faces
              if all(v.co.z < SPRUE_TOP for v in f.verts)
              or all(v.co.x > PARTS_X for v in f.verts)]
    bmesh.ops.delete(bm, geom=doomed, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()

    print(f'kept shell with {len(body.data.vertices)} verts, '
          f'dims {tuple(round(v, 1) for v in body.dimensions)}')
    return body


def orient_and_scale(body):
    """Put the body in game space: +Z forward, +Y up, origin on the ground."""
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
    body.location = (0, 0, 0)
    bpy.context.view_layer.update()

    d = body.dimensions
    # The longest axis is the car's length; the shortest is its height.
    axes = sorted(((d.x, 'X'), (d.y, 'Y'), (d.z, 'Z')), reverse=True)
    length_axis = axes[0][1]
    height_axis = axes[2][1]
    print(f'length axis {length_axis} ({axes[0][0]:.1f}), height axis {height_axis} ({axes[2][0]:.1f})')

    scale = TARGET_LENGTH / axes[0][0]
    body.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(scale=True)

    # Rotate so length runs along Blender Y and height along Blender Z.
    if length_axis == 'X':
        body.rotation_euler = (0, 0, 1.5707963)
    elif length_axis == 'Z':
        body.rotation_euler = (1.5707963, 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    bpy.context.view_layer.update()
    if height_axis == 'Y' and length_axis != 'Z':
        body.rotation_euler = (1.5707963, 0, 0)
        bpy.ops.object.transform_apply(rotation=True)
        bpy.context.view_layer.update()

    # Stand it at the right ride height and centre it.
    bb = [body.matrix_world @ Vector(c) for c in body.bound_box]
    minz = min(v.z for v in bb) - SILL_GROUND
    cx = (min(v.x for v in bb) + max(v.x for v in bb)) / 2
    cy = (min(v.y for v in bb) + max(v.y for v in bb)) / 2
    for v in body.data.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= minz
    body.data.update()
    bpy.context.view_layer.update()
    print(f'scaled to {tuple(round(v, 3) for v in body.dimensions)} m')
    return body


def nose_is_plus_y(body):
    """A car's bonnet end is markedly lower than its cabin end."""
    bb = [Vector(c) for c in body.bound_box]
    ymin = min(v.y for v in bb)
    ymax = max(v.y for v in bb)
    span = ymax - ymin

    def mean_top(y0, y1):
        tops = [v.co.z for v in body.data.vertices if y0 <= v.co.y <= y1]
        return sum(tops) / len(tops) if tops else 0.0

    front = mean_top(ymax - span * 0.3, ymax)
    back = mean_top(ymin, ymin + span * 0.3)
    print(f'mean top: +Y end {front:.3f}, -Y end {back:.3f}')
    return front < back


def half_width_profile(body, y, heights):
    """Half-width of the body at one station, sampled up its height."""
    widths = []
    far = 3.0
    direction = Vector((-1.0, 0.0, 0.0))
    for h in heights:
        origin = Vector((far, y, h))
        hit, loc, _, _ = body.ray_cast(origin, direction)
        widths.append(loc.x if hit and loc.x > 0 else 0.0)
    return widths


def fit_keys(heights, widths):
    """Reduce a measured height/width profile to the eight key points.

    The two lowest keys are synthesised: the reference is a body shell with no
    underbody, so there is nothing to measure below the sills.
    """
    live = [(h, w) for h, w in zip(heights, widths) if w > EPS]
    if len(live) < 8:
        return None
    bottom_y = live[0][0]
    top_y = live[-1][0]
    max_w = max(w for _h, w in live)
    hip_y = next(h for h, w in live if w >= max_w - 1e-6)

    def width_at(target):
        return min(live, key=lambda hw: abs(hw[0] - target))[1]

    # Feature detection was tried and abandoned: the sharpest narrowing in a
    # measured profile is the roof crown, not the beltline, so it put the
    # whole glasshouse in the top 10 cm. Sampling the real profile at fixed
    # fractions of the body's height is less clever and far more reliable —
    # the loft still follows the reference exactly, it just does not try to
    # name the crease.
    span = max(top_y - hip_y, 0.05)
    shoulder_y = hip_y + span * 0.52
    belt_y = hip_y + span * 0.68
    roof_y = top_y - 0.05
    sill_y = max(bottom_y + 0.012, RIDE_HEIGHT + 0.055)

    # Keys must climb monotonically or the section self-intersects.
    hip_y = min(max(hip_y, sill_y + 0.05), shoulder_y - 0.04)
    roof_y = max(roof_y, belt_y + 0.02)
    top_y = max(top_y, roof_y + 0.012)

    # At a wheel-arch station the sill height is inside the cutout, so the ray
    # misses the body entirely and width_at() grabs whatever is nearest. The
    # sill is always close to full width on a real car, so clamp it there.
    sill_w = min(max(width_at(sill_y), max_w * 0.84), max_w * 1.02)

    tip = max_w < 0.46
    floor_w = max_w * 0.70 if tip else FLOOR_HALF_WIDTH

    return (
        (0.0, RIDE_HEIGHT),
        (floor_w, RIDE_HEIGHT - 0.003),
        (sill_w, sill_y),
        (max_w, hip_y),
        (width_at(shoulder_y), shoulder_y),
        (width_at(belt_y), belt_y),
        (width_at(roof_y), roof_y),
        (0.0, top_y),
    )


def main():
    if not os.path.exists(REF):
        raise SystemExit(f'reference not found: {REF}')
    body = orient_and_scale(import_body())
    flip = not nose_is_plus_y(body)
    if flip:
        for v in body.data.vertices:
            v.co.y = -v.co.y
        body.data.update()
        bpy.context.view_layer.update()
        print('flipped: nose was on -Y')

    bb = [Vector(c) for c in body.bound_box]
    ymin = min(v.y for v in bb)
    ymax = max(v.y for v in bb)
    zmax = max(v.z for v in bb)
    heights = [zmax * i / (HEIGHT_SAMPLES - 1) for i in range(HEIGHT_SAMPLES)]

    rows = []
    inset = (ymax - ymin) * 0.022
    for i in range(STATIONS):
        t = i / (STATIONS - 1)
        y = ymin + inset + (ymax - ymin - inset * 2) * t
        keys = fit_keys(heights, half_width_profile(body, y, heights))
        if keys is None:
            continue
        # Blender +Y is the nose here; the game's forward is +Z.
        rows.append((y, keys))

    write_profile(rows)


def write_profile(rows):
    """Normalise the measurement to the spec's bounding box and write it
    straight into body_profile.py, so the shape is never hand-edited."""
    measured_top = max(h for _z, ks in rows for _w, h in ks)
    measured_half = max(w for _z, ks in rows for w, _h in ks)

    # The printed kit is squashed vertically and a shade narrow; stretch it
    # about the floor onto the spec's 1.36 m roof and 1.78 m width.
    y_scale = (TARGET_ROOF - RIDE_HEIGHT) / (measured_top - RIDE_HEIGHT)
    x_scale = (TARGET_WIDTH / 2) / measured_half

    def norm(keys):
        return [(round(w * x_scale, 3),
                 round(RIDE_HEIGHT + (h - RIDE_HEIGHT) * y_scale, 3))
                for w, h in keys]

    out = [(round(z, 3), norm(ks)) for z, ks in rows]

    # Tip sections so the nose and tail close rather than ending on a wall.
    def tip(src, z, shrink, drop):
        return (z, [(round(w * shrink, 3),
                     round(RIDE_HEIGHT + (h - RIDE_HEIGHT) * drop, 3))
                    for w, h in src])
    half_len = TARGET_LENGTH / 2
    out.insert(0, tip(out[0][1], -half_len, 0.70, 0.86))
    out.append(tip(out[-1][1], half_len, 0.66, 0.84))

    lines = [
        '# fmt: off',
        '# Generated by art/scripts/measure_ref.py from the reference body',
        '# shell, normalised to the spec box (4.60 x 1.78 x 1.36 m). The kit is',
        '# squashed vertically, so it is stretched about the floor. Re-run that',
        '# script to regenerate; do not hand-edit these numbers.',
        'CONTROL = [',
        '    # z,      floor,         floor_edge,     sill,           hip,'
        '            shoulder,       belt,           roof,           top',
    ]
    for z, keys in out:
        cells = ', '.join(f'({w:.3f}, {h:.3f})' for w, h in keys)
        lines.append(f'    ({z:6.3f}, ({cells})),')
    lines += [']', '# fmt: on']
    table = '\n'.join(lines)

    target = os.path.join(HERE, 'body_profile.py')
    src = open(target).read()
    start = src.index('# fmt: off')
    end = src.index('# fmt: on') + len('# fmt: on')
    open(target, 'w').write(src[:start] + table + src[end:])

    print(f'wrote {len(out)} control sections to body_profile.py')
    print(f'  roof {max(h for _z, ks in out for _w, h in ks):.3f} m, '
          f'half-width {max(w for _z, ks in out for w, _h in ks):.3f} m')
    sys.stdout.flush()


main()
