"""
The shape of the car, as a table of control cross-sections.

Design brief: an original late-1990s Japanese widebody GT coupe. Squared-off
nose, flat slab sides with a hard shoulder crease, upright glasshouse, short
notchback deck and a tall rear wing. It is drawn from the archetype the
reference photographs belong to, not from any one car: proportions, lamp
shapes, vents, arch geometry and graphics are all original.

Axle positions and track come straight from src/config/tuning.ts, so the
exported model drops onto the physics without any fudge factors.

Game space: X lateral, Y up, Z forward. Ground is Y = 0.
"""

# Matches tuning.ts: frontAxle 1.32, rearAxle 1.42, trackWidth 1.80.
FRONT_AXLE_Z = 1.32
REAR_AXLE_Z = -1.42
HALF_TRACK = 0.90
WHEEL_RADIUS = 0.345
TYRE_WIDTH = 0.295

NOSE_Z = 2.26
TAIL_Z = -2.26

# Key points of a half section, bottom centre to roof centre.
#   0 floor centre   1 floor edge   2 sill   3 widest (lower crease)
#   4 shoulder crease   5 beltline   6 roof edge   7 roof centre
KEY_NAMES = ('floor', 'floor_edge', 'sill', 'hip', 'shoulder', 'belt', 'roof', 'top')

# Fillet radius at each key. The shoulder and belt are deliberately tight:
# those are the character lines that have to catch a neon highlight. The sill
# and roof edge are softer because they read as form, not as a crease.
RADII = (0.0, 0.055, 0.070, 0.090, 0.028, 0.030, 0.080, 0.0)

# Points per segment between keys. Fixed, so face indices line up along the
# whole car and glass/roof can be addressed by segment id.
SEG_COUNTS = (5, 5, 7, 9, 5, 9, 7)

SEG_FLOOR, SEG_UNDER, SEG_SILL, SEG_FLANK, SEG_FENDER, SEG_GLASS, SEG_ROOF = range(7)

# Each control station: z, then the eight key points as (half-width, height).
# fmt: off
# Proportions follow the late-90s Japanese GT coupe archetype: a long flat
# bonnet, a boxy upright glasshouse with a steep rear screen and a short
# notchback deck, slab sides with a hard shoulder crease, and arch flares that
# sit outboard of the slab only at the axles.
CONTROL = [
    # z,      floor,         floor_edge,     sill,           hip,            shoulder,       belt,           roof,           top
    (-2.26, ((0, 0.320), (0.34, 0.315), (0.655, 0.408), (0.770, 0.560), (0.770, 0.852), (0.680, 0.918), (0.440, 0.946), (0, 0.956))),
    (-2.19, ((0, 0.255), (0.52, 0.250), (0.792, 0.338), (0.888, 0.545), (0.888, 0.878), (0.790, 0.948), (0.600, 0.978), (0, 0.988))),
    (-2.06, ((0, 0.195), (0.69, 0.190), (0.888, 0.292), (0.958, 0.528), (0.958, 0.896), (0.862, 0.972), (0.700, 1.004), (0, 1.014))),
    (-1.88, ((0, 0.150), (0.77, 0.146), (0.942, 0.242), (1.005, 0.512), (1.005, 0.904), (0.900, 0.992), (0.772, 1.026), (0, 1.036))),
    (-1.62, ((0, 0.128), (0.79, 0.124), (0.968, 0.208), (1.038, 0.500), (1.032, 0.908), (0.915, 1.002), (0.805, 1.038), (0, 1.048))),
    (-1.42, ((0, 0.120), (0.80, 0.117), (0.978, 0.192), (1.058, 0.500), (1.048, 0.910), (0.922, 1.006), (0.818, 1.044), (0, 1.054))),
    # Rear screen: steep and short, giving a notchback rather than a fastback.
    (-1.26, ((0, 0.118), (0.80, 0.115), (0.966, 0.190), (1.022, 0.500), (1.020, 0.906), (0.924, 1.004), (0.806, 1.098), (0, 1.118))),
    (-1.06, ((0, 0.116), (0.80, 0.113), (0.958, 0.188), (0.998, 0.500), (1.006, 0.902), (0.926, 1.000), (0.820, 1.262), (0, 1.292))),
    (-0.88, ((0, 0.115), (0.80, 0.112), (0.954, 0.187), (0.990, 0.500), (0.998, 0.900), (0.925, 0.998), (0.838, 1.330), (0, 1.356))),
    # Long flat roof.
    (-0.46, ((0, 0.115), (0.80, 0.112), (0.950, 0.186), (0.982, 0.500), (0.988, 0.898), (0.922, 0.996), (0.846, 1.348), (0, 1.372))),
    ( 0.02, ((0, 0.115), (0.80, 0.112), (0.950, 0.186), (0.980, 0.500), (0.984, 0.898), (0.918, 0.994), (0.844, 1.348), (0, 1.372))),
    ( 0.34, ((0, 0.115), (0.80, 0.112), (0.950, 0.186), (0.980, 0.500), (0.984, 0.898), (0.915, 0.992), (0.836, 1.330), (0, 1.356))),
    # Windscreen.
    ( 0.62, ((0, 0.115), (0.80, 0.112), (0.952, 0.186), (0.982, 0.500), (0.986, 0.898), (0.910, 0.988), (0.812, 1.196), (0, 1.218))),
    ( 0.88, ((0, 0.115), (0.80, 0.112), (0.956, 0.186), (0.986, 0.500), (0.990, 0.896), (0.902, 0.980), (0.790, 1.008), (0, 1.018))),
    # Long, flat bonnet.
    ( 1.10, ((0, 0.115), (0.80, 0.112), (0.962, 0.186), (1.012, 0.500), (1.006, 0.890), (0.880, 0.972), (0.660, 0.994), (0, 1.002))),
    ( 1.32, ((0, 0.115), (0.80, 0.112), (0.972, 0.186), (1.052, 0.500), (1.040, 0.884), (0.872, 0.964), (0.620, 0.986), (0, 0.994))),
    ( 1.60, ((0, 0.115), (0.80, 0.112), (0.962, 0.186), (1.008, 0.500), (1.008, 0.876), (0.876, 0.956), (0.610, 0.978), (0, 0.986))),
    ( 1.88, ((0, 0.120), (0.79, 0.117), (0.950, 0.192), (0.982, 0.500), (0.992, 0.864), (0.878, 0.944), (0.606, 0.966), (0, 0.974))),
    # Upright blunt nose with a wrapped bumper, not a point.
    ( 2.10, ((0, 0.135), (0.76, 0.131), (0.938, 0.210), (0.968, 0.500), (0.974, 0.848), (0.868, 0.928), (0.590, 0.950), (0, 0.958))),
    ( 2.21, ((0, 0.165), (0.66, 0.161), (0.898, 0.248), (0.930, 0.500), (0.932, 0.818), (0.828, 0.900), (0.536, 0.922), (0, 0.930))),
    ( 2.26, ((0, 0.235), (0.46, 0.231), (0.790, 0.330), (0.838, 0.510), (0.838, 0.760), (0.736, 0.840), (0.420, 0.864), (0, 0.872))),
]
# fmt: on

# How many stations the control sections are resampled into. More stations
# means a smoother roofline and a cleaner subdivision cage.
STATIONS = 44


def sample_stations():
    """Interpolate CONTROL into STATIONS smooth cross-sections."""
    from carlib import catmull_rom

    zs = [c[0] for c in CONTROL]
    keys = [c[1] for c in CONTROL]
    n_keys = len(keys[0])

    out = []
    for i in range(STATIONS):
        t = i / (STATIONS - 1)
        z = catmull_rom(zs, t)
        section_keys = []
        for k in range(n_keys):
            w = catmull_rom([kk[k][0] for kk in keys], t)
            h = catmull_rom([kk[k][1] for kk in keys], t)
            section_keys.append((max(w, 0.0), h))
        out.append((z, section_keys))
    return out
