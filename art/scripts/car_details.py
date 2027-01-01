"""Cabin and engine attachment points for the player coupe."""
import math
import bpy
import carlib as C
from mathutils import Vector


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

    # The roll hoop surrounds the seats and leaves the rear glass clear.
    for side in (-1, 1):
        x = side * .613
        post = C.bevel_box('hoop_post', x-.018, x+.018, .36, 1.2, -.763, -.722, .012)
        C.set_material(post, mats['carbon'])
        made.append(post)
    bar = C.bevel_box('hoop', -.628, .628, 1.176, 1.217, -.763, -.722, .014)
    C.set_material(bar, mats['carbon'])
    made.append(bar)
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
        'exhaust_L': (-0.550, 0.234, -2.32),
        'exhaust_R': (0.550, 0.234, -2.32),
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
