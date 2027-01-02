"""
Turns the licensed source models listed in CREDITS.md into game-ready cars.

    blender -b --python art/scripts/import_cars.py -- <car> <source.glb> <out.glb> [donor.glb]

Every source model arrives with its own scale, axes, part names and materials.
This gives them all one shape so the game can treat them alike:

  * metres, +Z forward, origin on the ground midway between the axles
  * nodes  LOD0_body LOD0_wheel LOD0_caliper LOD1_body LOD1_wheel LOD2_body
  * empties wheel_FL..RR, exhaust_*, headlight_*, tail_*, plate, driver
  * materials paint, solid, glass, lens, headlight, taillight, reverse, rubber

`solid` covers everything opaque that is not paint. Its colour is in the vertex
colours and its roughness and metalness are in the first UV set, so a whole car
is a handful of draw calls. The second UV set carries baked ambient occlusion.
"""
import bpy, bmesh, math, os, re, sys
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import car_parts as kit
import car_fit as fitting
import eclipse_kit

BLACK = (0.012, 0.012, 0.014)
CARBON = dict(color=(0.016, 0.017, 0.020), rough=0.34, metal=0.35)
TRIM = dict(color=(0.014, 0.014, 0.016), rough=0.55, metal=0.0)
CHROME = dict(color=(0.78, 0.79, 0.82), rough=0.14, metal=1.0)
DISC = dict(color=(0.42, 0.42, 0.44), rough=0.32, metal=1.0)
CLOTH = dict(color=(0.022, 0.022, 0.026), rough=0.9, metal=0.0)
RED = (0.92, 0.0, 0.022)
AMBER = (1.0, 0.20, 0.015)

# (pattern on "object|parent|material", role, options). First match wins.
CARS = {
    'r34': dict(
        wheelbase=2.665, yaw=0, cabin=(0.92, 0.86, 0.88, 0, 0.12, 0.02), lods=(118000, 30000, 4200), wheel_tris=(9000, 1500),
        plate=(0, 0.505), driver=(-0.36, 0.10, 0.43), cooler=(-2.11, 0.352, 0.34, 0.10),
        rules=[
            # Without its mesh the lower opening shows the intercooler.
            (r'Plane_17|Cube\.00|keyhole|Grill_3', None, {}),
            (r'Front lip', 'paint', dict(weight=1.2)),
            (r'Tyre connector|Tyre connector', None, {}),
            (r'Tyre \d', 'rubber', dict(group='wheel')),
            (r'Disc plate', 'solid', dict(group='wheel', **DISC)),
            (r'WHEEL18.*\|material$', 'solid', dict(group='wheel', color=(0.8, 0.01, 0.01), rough=0.4, metal=0)),
            (r'WHEEL18.*\|material01', 'solid', dict(group='wheel', color=(0.75, 0.75, 0.75), rough=0.4, metal=0)),
            (r'WHEEL18|Bolt|Cylinder', 'solid', dict(group='wheel', color=(0.055, 0.056, 0.062), rough=0.24, metal=1.0)),
            (r'body_0.*\|material\.001', 'solid', dict(group='caliper', color=(0.62, 0.012, 0.008), rough=0.32, metal=0.1)),
            (r'Brembo|body_0.*\|Material\.021', 'solid', dict(group='caliper', color=(0.85, 0.85, 0.85), rough=0.5, metal=0)),
            (r'body_0', 'solid', dict(group='caliper', color=(0.1, 0.1, 0.1), rough=0.5, metal=0.6)),
            (r'Main_head_light_glass|Main\.002', 'lens', {}),
            (r'Main\.001.*\|Material\.011', 'headlight', {}),
            (r'Main\.001.*\|Tranparent\.002', 'headlight', {}),
            (r'Main\.001', 'solid', dict(color=(0.09, 0.09, 0.10), rough=0.25, metal=0.8)),
            (r'\|Material\.002', 'taillight', dict(color=RED, weight=1.6)),
            (r'\|Material\.001', 'taillight', dict(color=AMBER, weight=1.6)),
            (r'Tranparent\.004', 'taillight', dict(color=RED)),
            (r'Tranparent\.005', 'reverse', {}),
            (r'Tranparent\._orange|SIDE_INDIC', 'headlight', dict(color=AMBER)),
            (r'Tranparent', 'taillight', dict(color=RED)),
            (r'Windshield', 'glass', {}),
            (r'Glass connecting', 'solid', TRIM),
            (r'Hood|Main$|Main\|?$', 'paint', dict(weight=1.35)),
            (r'\|Main', 'paint', dict(weight=1.8)),
            (r'Mirror_26|mirror attach|Door  handle', 'paint', {}),
            (r'Mirror glass', 'solid', dict(color=(0.6, 0.62, 0.66), rough=0.04, metal=1)),
            (r'Crabon', 'solid', dict(weight=1.3, **CARBON)),
            (r'Exhaust', 'solid', dict(color=(0.55, 0.55, 0.58), rough=0.2, metal=1.0, exhaust=True)),
            (r'Boot lock|GTR LOGO.*Material\.012|Emblem', 'solid', CHROME),
            (r'GTR LOGO.*Material\.015', 'solid', dict(color=(0.7, 0.01, 0.01), rough=0.3, metal=0.2)),
            (r'GTR LOGO', 'solid', TRIM),
            (r'Radiator', None, {}),
            (r'grills', 'solid', dict(weight=0.75, far=False, **TRIM)),
            (r'.', 'solid', TRIM),
        ]),
    'rx7': dict(
        wheelbase=2.425, yaw=0, lods=(66000, 15000, 3600), wheel_tris=(5200, 900), loose_wheels=r'wheel',
        plate=(0, 0.40), driver=(-0.33, 0.02, 0.36), pipes=((-0.571, 2.119, 0.26), (-0.476, 2.119, 0.26)), wide=dict(front=0.050, rear=0.080, sill=0.040, tyre=1.12), drop=('paint', (-0.68, 1.62, 0.81), (0.68, 2.08, 1.06)),
        parts=lambda body, yf, yr: kit.wide_kit(tag, yf, yr),
        rules=[
            (r'\|Car_body', 'paint', dict(weight=2.0)),
            (r'Headlight Glass', 'lamps', dict(sample=True)),
            (r'\|Glasswindow', 'glass', {}),
            (r'\|Chrome', 'solid', dict(exhaust=True, **CHROME)),
            (r'intercooler', 'solid', dict(color=(0.3, 0.3, 0.32), rough=0.35, metal=0.9)),
            (r'\|wheel$', 'wheel', dict(sample=True)),
            (r'.', 'solid', TRIM),
        ]),
    'evo': dict(
        wheelbase=2.625, yaw=0, lods=(56000, 14000, 3400), wheel_tris=(4600, 900),
        plate=(0, 0.52), driver=(-0.36, 0.0, 0.42), pipes=((-0.508, 2.206, 0.334), (-0.508, 2.206, 0.334)),
        rules=[
            (r'_Brake|Rear_Breaks', 'solid', dict(group='caliper', color=(0.55, 0.02, 0.012), rough=0.4, metal=0.2)),
            (r'[FR][LR]_Wheel.*Tyres', 'rubber', dict(group='wheel')),
            (r'\|Tyres', 'solid', dict(group='wheel', **TRIM)),
            (r'\|Rims', 'solid', dict(group='wheel', color=(0.30, 0.31, 0.33), rough=0.25, metal=1.0)),
            (r'Body_Paint', 'paint', dict(weight=2.4)),
            (r'Glass_Material', 'glass', {}),
            (r'Lights_Material', 'lamps', dict(color=(0.9, 0.9, 0.9))),
            (r'Mirror_Material', 'solid', dict(color=(0.6, 0.62, 0.66), rough=0.05, metal=1)),
            (r'Silver_Paint', 'solid', dict(color=(0.5, 0.5, 0.53), rough=0.22, metal=0.9)),
            (r'Seats', 'solid', dict(weight=0.45, far=False, **CLOTH)),
            (r'Interior|Dashboard|Gearbox|SteeringWheel', 'solid', dict(weight=0.45, far=False, color=(0.03, 0.03, 0.034), rough=0.8, metal=0)),
            (r'Red_Paint', 'solid', dict(color=(0.7, 0.01, 0.01), rough=0.3, metal=0.1)),
            (r'.', 'solid', TRIM),
        ]),
    'supra': dict(
        wheelbase=2.55, yaw=-90, lods=(52000, 14000, 3400), wheel_tris=(5200, 900), loose_wheels=r'Roues', five_spoke=dict(spoke=dict(color=(0.60, 0.61, 0.64), rough=0.24, metal=1.0, weight=3)),
        plate=(0, 0.50), driver=(0.36, 0.22, 0.38),
        cut=lambda role, p, a: (role == 'paint') & (p[:, 1] > 1.56) & (p[:, 2] > np.where(np.abs(p[:, 0]) < 0.58, 1.10, np.interp(p[:, 1], (1.56, 1.80, 2.25), (1.085, 0.965, 0.945)))),
        parts=lambda body, yf, yr: kit.race_wing(tag, 0.76, 1.84, 1.345, 0.925, chord=0.28, legs=0.43),
        rules=[
            (r'CarPaint', 'paint', dict(weight=1.6)),
            (r'Roues', 'wheel', dict(color=(0.42, 0.43, 0.46), rough=0.22, metal=1.0)),
            (r'GlassK', 'glass', {}),
            (r'GlassAdd', 'lens', {}),
            (r'GlowAvant', 'headlight', {}),
            (r'GlowBack', 'lamps', dict(sample=True)),
            (r'Interior', 'solid', dict(weight=0.6, far=False, **CLOTH)),
            (r'\|White', 'solid', dict(color=(0.03, 0.03, 0.03), rough=0.6, metal=0)),
            (r'\|Grey', 'solid', dict(color=(0.32, 0.33, 0.35), rough=0.3, metal=0.9)),
            (r'.', 'solid', TRIM),
        ]),
    's15': dict(
        wheelbase=2.525, yaw=180, native=True, cabin=(0.92, 0.80, 0.82, 0, 0.16, 0.02), lods=(34000, 11000, 3200), wheel_tris=(4000, 900),
        plate=(0, 0.47), driver=(-0.35, 0.0, 0.38), pipes=((0.376, 2.231, 0.271), (0.444, 2.231, 0.271)),
        parts=lambda body, yf, yr: kit.race_wing(tag, 0.69, 1.90, 1.045, 0.90, chord=0.22, legs=0.52, finish={}, role='paint', ends=None, lean=0.02, tilt=0.12),
        rules=[
            (r'Tires', 'rubber', dict(group='wheel')),
            (r'Rimes', 'solid', dict(group='wheel', color=(0.62, 0.63, 0.66), rough=0.2, metal=1.0)),
            (r'\|Paint', 'paint', {}),
            (r'Windows', 'glass', {}),
            (r'Front_W', 'headlight', {}),
            (r'Rear_W', 'reverse', {}),
            (r'Rear_R', 'taillight', dict(color=RED)),
            (r'Rear_Y', 'taillight', dict(color=AMBER)),
            (r'\|Grey', 'solid', dict(color=(0.35, 0.35, 0.37), rough=0.3, metal=0.9)),
            (r'.', 'solid', TRIM),
        ]),
    's2000': dict(
        wheelbase=2.400, yaw=180, lods=(40000, 13000, 3400), wheel_tris=(4600, 900),
        plate=(0, 0.47), driver=(0.35, 0.30, 0.33), pipes=((0.52, 2.04, 0.27), (-0.52, 2.04, 0.27)),
        # The hard top comes off at the top of the windscreen and along the waist. The seats stay.
        cut=lambda role, p, a: ((p[:, 1] > 0.045) & (p[:, 1] < 1.46) & (p[:, 2] > np.where(role == 'glass', 0.80, 0.925)) & ~((np.abs(p[:, 0]) < np.where(p[:, 2] > 1.0, 0.50, 0.61)) & (p[:, 1] > 0.50) & (p[:, 1] < 0.86) & (p[:, 2] < 1.14) & (a < 0.004)))
            | ((role == 'solid') & (p[:, 1] > 0.88) & (p[:, 1] < 1.47) & (p[:, 2] > 0.84)) | ((role != 'rubber') & (p[:, 1] > 0.90) & (p[:, 1] < 1.46) & (np.abs(p[:, 0]) < 0.64) & (p[:, 2] > 0.80)),
        slices=[(1, 1.46, (-0.8, 1.2, 0.8), (0.8, 1.7, 1.4)), (2, 0.925, (-0.8, 0.0, 0.8), (0.8, 1.46, 1.1)), (0, 0.64, (0.5, 0.9, 0.8), (0.8, 1.46, 1.1)), (0, -0.64, (-0.8, 0.9, 0.8), (-0.5, 1.46, 1.1))],
        parts=lambda body, yf, yr: kit.open_top(tag, body, 0.90, 1.475, 0.905) + kit.race_wing(tag, 0.72, 1.74, 1.10, 0.90, chord=0.23, legs=0.46, finish={}, role='paint', ends=None, lean=0.04),
        rules=[
            (r'Licence', None, {}),
            (r'\|Tire', 'rubber', dict(group='wheel')),
            (r'\|Rims', 'solid', dict(group='wheel', color=(0.62, 0.63, 0.66), rough=0.2, metal=1.0)),
            (r'\|Disk', 'solid', dict(group='wheel', **DISC)),
            (r'\|Paint', 'paint', dict(weight=1.4)),
            (r'Windows', 'glass', {}),
            (r'Red_Lights', 'taillight', dict(color=RED)),
            (r'White_Lights', 'lamps', {}),
            (r'\|Chrome', 'solid', CHROME),
            (r'\|Interior', 'solid', dict(weight=0.5, far=False, **CLOTH)),
            (r'.', 'solid', TRIM),
        ]),
    # Lamps, brakes and the number plate share one texture. `pieces` names them by where and how big they are in the source.
    # Only its roof, glass, doors and wings are used: `eclipse_kit` builds the rest.
    'eclipse': dict(
        wheelbase=2.510, yaw=0, lods=(20000, 17000, 3800), wheel_tris=(5200, 1000), rim=0.255, wheel=lambda rim, half: eclipse_kit.seven_spoke(tag, rim, half),
        cabin=(-0.94, 0.92, 0.88, 0, 0.10, 0.00), seats=dict(color=(0.011, 0.042, 0.235), rough=0.9, metal=0.0), plate=(0, 0.508), driver=(0.36, 0.22, 0.34), pipes=((0.48, 2.15, 0.218), (0.48, 2.15, 0.218)),
        cut=lambda role, p, a: (role == 'solid') & (p[:, 1] > 1.82) & (p[:, 2] > 0.935),
        rebuild=lambda body, seat: eclipse_kit.rebuild(tag, body, seat), lamps_at=dict(headlight=(0.58, -2.02, 0.60), tail=(0.60, 1.99, 0.81)),
        boxes=((0.712, 0.722, -0.80, 0.84, 0.20, 0.864), (-0.722, -0.712, -0.80, 0.84, 0.20, 0.864),
               (0.58, 0.75, -0.80, 0.86, 0.19, 0.21), (-0.75, -0.58, -0.80, 0.86, 0.19, 0.21)),
        pieces=(
            (r'^WH_.*Textures', lambda lo, hi, n: 'disc' if hi[1] - lo[1] > 0.25 else 'caliper'),
            (r'^Details.*Textures', lambda lo, hi, n: 'under' if hi[1] - lo[1] > 2 else 'rear' if lo[1] > 1.3 else 'fog' if 0.03 < lo[2] and hi[2] < 0.10 and hi[0] - lo[0] < 0.06
                else ('bowl' if hi[0] - lo[0] > 0.2 else 'led') if lo[2] > 0.25 else 'cooler' if n < 20 else 'mesh'),
            (r'^Details.*Chrome', lambda lo, hi, n: 'bolt' if n == 126 else 'mirror' if hi[1] < 0 else 'pipe'),
            (r'^(Details|Glass)_Azura_Glass_0', lambda lo, hi, n: 'window' if hi[2] > 0.6 else 'cover' if hi[1] < 0 else 'reverse' if hi[0] - lo[0] < 0.12 else 'rear'),
        ),
        rules=[
            (r'Shadow|Body_Azura_Textures|\|Azura_Interior|^Interior|^bolt|^rear', None, {}),
            (r'\|Azura_Tire', 'rubber', dict(group='wheel')),
            (r'^disc', 'solid', dict(group='wheel', **DISC)),
            (r'^caliper', 'solid', dict(group='caliper', color=(0.62, 0.012, 0.008), rough=0.32, metal=0.1)),
            (r'WH_.*\|Azura_Plastic', 'solid', dict(group='wheel', **TRIM)),
            (r'WH_', 'solid', dict(group='wheel', color=(0.50, 0.51, 0.54), rough=0.2, metal=1.0)),
            (r'\|Azura_Body', 'paint', dict(weight=1.8)),
            (r'^bowl', 'solid', dict(color=(0.42, 0.43, 0.46), rough=0.16, metal=1.0, weight=1.4)),
            (r'^(led|fog)', 'headlight', {}),
            (r'^cover', 'lens', {}),
            (r'^reverse', 'reverse', {}),
            (r'Glass_Orange', 'headlight', dict(color=AMBER)),
            (r'Glass_Red', 'taillight', dict(color=RED, weight=1.4)),
            (r'^window', 'glass', {}),
            (r'^cooler', 'solid', dict(color=(0.36, 0.37, 0.39), rough=0.4, metal=0.9)),
            (r'^mirror', 'solid', dict(color=(0.6, 0.62, 0.66), rough=0.05, metal=1)),
            (r'^pipe', 'solid', CHROME),
            (r'.', 'solid', TRIM),
        ]),
    'r32': dict(
        wheelbase=2.615, yaw=0, lods=(50000, 14000, 3400), wheel_tris=(5200, 900),
        plate=(0, 0.44), driver=(-0.36, 0.04, 0.38), pipes=((0.509, 2.199, 0.303), (0.509, 2.199, 0.303)),
        rules=[
            (r'numberplate|nothing', None, {}),
            (r'\|rubber', 'rubber', dict(group='wheel')),
            (r'\|wheel_metal', 'solid', dict(group='wheel', color=(0.30, 0.20, 0.10), rough=0.32, metal=1.0)),
            (r'\|brake_disc1', 'solid', dict(group='caliper', color=(0.5, 0.012, 0.01), rough=0.4, metal=0.2)),
            (r'\|brake_disc', 'solid', dict(group='wheel', **DISC)),
            (r'car_paint', 'paint', dict(weight=1.6)),
            (r'clear_glass', 'glass', {}),
            (r'red_glass', 'taillight', dict(color=RED, weight=2)),
            (r'orange_glass', 'headlight', dict(color=AMBER)),
            (r'\|backlight$', 'taillight', dict(color=RED, weight=2)),
            (r'chrome|\|logo1|\|metal', 'solid', CHROME),
            (r'mirror', 'solid', dict(color=(0.6, 0.62, 0.66), rough=0.05, metal=1)),
            (r'logo2|logo3', 'solid', dict(color=(0.6, 0.01, 0.01), rough=0.3, metal=0.3)),
            (r'interior', 'solid', CLOTH),
            (r'.', 'solid', TRIM),
        ]),
    # One mesh with one texture. `by_texture` sorts its faces into the names used here.
    'charger': dict(
        wheelbase=2.93, yaw=0, by_texture=dict(axles=(-1.64, 1.29), drop=((-0.32, -2.06, 0.78), (0.32, -1.27, 1.4)), nose=-2.35, lamps=((0.51, 0.63), (0.70, 0.63)), unlit=(0.30, 2.2, 0.78)),
        slats=(0.80, -2.36, 0.565, 0.715, 6), floor=(0.34, 0.24, 0.42), bulge=(0.27, -1.98, -1.20, 0.004), parts=lambda body, yf, yr: kit.blower(tag, -1.52, 0.935),
        cabin=(-0.98, 0.98, 0.98, 0, 0.34, 0.06), cabin_end=0.92, firewall=(0.94, 0.30, 0.96, 0.66), lods=(66000, 16000, 3800), wheel_tris=(6400, 1100), five_spoke=dict(),
        plate=(0, 0.665, 2.79), boxes=((-0.15, 0.15, 2.70, 2.784, 0.60, 0.735),), driver=(0.40, 0.30, 0.47), pipes=((0.40, 2.70, 0.48), (-0.40, 2.70, 0.48)),
        rules=[
            (r'\|wheel_black', 'rubber', dict(group='wheel')),
            (r'\|wheel_', 'solid', dict(group='wheel', color=(0.60, 0.61, 0.64), rough=0.2, metal=1.0)),
            (r'\|paint', 'paint', dict(weight=2.4)),
            (r'\|glass', 'glass', {}),
            (r'\|head', 'headlight', {}),
            (r'\|amber', 'headlight', dict(color=AMBER)),
            (r'\|tail', 'taillight', dict(color=RED)),
            (r'\|chrome', 'solid', CHROME),
            (r'.', 'solid', TRIM),
        ]),
    'mustang': dict(
        wheelbase=2.743, yaw=0, lods=(72000, 17000, 3800), wheel_tris=(6400, 1100), five_spoke=dict(),
        plate=(0, 0.53), driver=(0.38, 0.22, 0.41), floor=(0.22, 0.21, 0.42), pipes=((0.86, 0.62, 0.24), (-0.86, 0.62, 0.24)),
        rules=[
            (r'NumberPlate|Radiator.*ChromeFlat|Headligh_Spo', None, {}),
            (r'Tyre_low', 'rubber', dict(group='wheel')),
            (r'BrakeCaliber', 'solid', dict(group='caliper', color=(0.62, 0.012, 0.008), rough=0.32, metal=0.1)),
            (r'^BrakeDisc|^AxleRear', 'solid', dict(group='wheel', **DISC)),
            (r'\|Wheel$', 'solid', dict(group='wheel', color=(0.56, 0.57, 0.60), rough=0.2, metal=1.0)),
            (r'\|Paint', 'paint', dict(weight=1.6)),
            (r'Glass_TailLight', 'taillight', dict(color=RED)),
            (r'(Headlight|HeadlightSmall|Headligh_Spot)\.00\d_GlassHeadlight', 'lens', {}),
            (r'GlassHeadlight|GlassYellow|GlassBlue|Emissive01|Material\.005', 'headlight', {}),
            (r'\|Glass$', 'glass', {}),
            (r'WingmirrorGlass', 'solid', dict(color=(0.6, 0.62, 0.66), rough=0.05, metal=1)),
            (r'\|Interior', 'solid', dict(weight=0.45, far=False, **CLOTH)),
            (r'\|Chrome', 'solid', CHROME),
            (r'GrillTop|GrillBottom', 'solid', dict(weight=0.8, far=False, **TRIM)),
            (r'.', 'solid', TRIM),
        ]),
    # A barn find with its bonnet up. `barn_find` shuts the bonnet, takes the engine out and names the pieces used here.
    'daytona': dict(
        wheelbase=2.972, yaw=180, barn_find=True, lods=(64000, 16000, 3700), wheel_tris=(6000, 1000),
        plate=(0, 0.50), driver=(0.40, 0.30, 0.44), floor=(0.507, 0.22, 0.40), boxes=((-0.40, 0.40, -2.655, -2.64, 0.60, 0.73),), slats=(0.30, -2.69, 0.622, 0.714, 4), popups=(0.62, -2.46), tailbars=(0.16, 0.80, 0.735, 0.80), pipes=((0.42, 2.62, 0.30), (-0.42, 2.62, 0.30)),
        rules=[
            (r'\|drop', None, {}),
            (r'\|tyre', 'rubber', dict(group='wheel')),
            (r'\|rim', 'solid', dict(group='wheel', color=(0.55, 0.56, 0.59), rough=0.22, metal=1.0)),
            (r'\|paint', 'paint', dict(weight=2)),
            (r'\|glass', 'glass', {}),
            (r'\|chrome', 'solid', CHROME),
            (r'\|cabin', 'solid', dict(weight=0.45, far=False, **CLOTH)),
            (r'.', 'solid', TRIM),
        ]),
    'lykan': dict(
        wheelbase=2.625, yaw=-90, cabin=(-0.96, 0.92, 0.80, 0, -0.30, -0.02), lods=(76000, 17000, 3800), wheel_tris=(7000, 1100),
        plate=(0, 0.42), driver=(0.37, -0.28, 0.30), cabin_end=0.40, firewall=(0.42, 0.30, 0.98, 0.62), scuttle=(-1.47, 0.80, 0.25), pipes=((0.16, 2.14, 0.36), (-0.16, 2.14, 0.36)),
        rules=[
            (r'Object_14\||Icosphere', None, {}),
            (r'Circle.*\|Material$', 'rubber', dict(group='wheel')),
            (r'Circle.*\|Material\.012', 'solid', dict(group='wheel', **DISC)),
            (r'Circle', 'solid', dict(group='wheel', color=(0.10, 0.10, 0.11), rough=0.24, metal=1.0)),
            (r'Object_24\|', 'solid', dict(sheet=0.03, weight=3, **TRIM)),
            (r'\|Material\.001', 'paint', dict(weight=1.5)),
            (r'Object_(40|54)\|', 'solid', dict(color=(0.6, 0.62, 0.66), rough=0.05, metal=1)),
            (r'\|Material\.004', 'glass', {}),
            (r'\|Material\.002', 'headlight', {}),
            (r'\|Material\.008', 'lamps', dict(tail=RED)),
            (r'\|Material\.009', 'solid', dict(color=(0.03, 0.012, 0.014), rough=0.2, metal=0.3)),
            (r'\|Material$', 'solid', dict(weight=0.7, **CARBON)),
            (r'.', 'solid', TRIM),
        ]),
}

INTERIOR_DONOR = r'Seats|SteeringWheel|Dashboard|GearBox|Interior_Part2'


def log(*a): print('[car]', *a, flush=True)


def tris(o): 
    n = np.empty(len(o.data.polygons), np.int32); o.data.polygons.foreach_get('loop_total', n); return int((n - 2).sum())


def coords(o):
    a = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)


def area(o):
    a = np.empty(len(o.data.polygons), np.float32); o.data.polygons.foreach_get('area', a); return float(a.sum())


def only(obs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = active or obs[0]


def sampled(o, mat_name):
    """Per-corner colour looked up in whatever texture the source used."""
    mat = bpy.data.materials.get(mat_name)
    img = None
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image:
            for out in n.outputs:
                for l in out.links:
                    if l.to_socket.name in ('Base Color', 'Color', 'Color1', 'A', 'B') and n.image.colorspace_settings.name == 'sRGB': img = img or n.image
    if not img:
        imgs = [n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
        img = next((i for i in imgs if i.colorspace_settings.name == 'sRGB'), imgs[0] if imgs else None)
    if not img or not o.data.uv_layers: return None
    w, h = img.size
    px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
    uv = np.empty(len(o.data.loops) * 2, np.float32); o.data.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2) % 1.0
    c = px[np.minimum((uv[:, 1] * h).astype(int), h - 1), np.minimum((uv[:, 0] * w).astype(int), w - 1), :3]
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def by_texture(o, axles, drop, nose=None, lamps=(), unlit=None):
    """Cut a one-material car into paint, chrome, glass, black and lamps by what its texture shows on each face."""
    def image(k, key):
        i = next(i for i in bpy.data.images if i.name.startswith(f'Image_{k}')); w, h = i.size
        px = np.empty(w * h * 4, np.float32); i.pixels.foreach_get(px); px = px.reshape(h, w, 4)
        return px[np.minimum((key[:, 1] * h).astype(int), h - 1), np.minimum((key[:, 0] * w).astype(int), w - 1), :3]
    names = ['paint', 'chrome', 'glass', 'black', 'head', 'amber', 'tail', 'spare', 'wheel_black', 'wheel_rim', 'gone']; made = []
    mats = {n: bpy.data.materials.get(n) or bpy.data.materials.new(n) for n in names}
    weld(o)
    pieces = split_loose(o); bpy.context.view_layer.update()
    for p in pieces:
        me = p.data; n = len(me.polygons); v = coords(p); M = np.array(p.matrix_world); v = v @ M[:3, :3].T + M[:3, 3]; lo, hi = v.min(0), v.max(0)
        if (lo > drop[0]).all() and (hi < drop[1]).all(): bpy.data.objects.remove(p); continue
        uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2) % 1
        start = np.empty(n, np.int32); me.polygons.foreach_get('loop_start', start); count = np.empty(n, np.int32); me.polygons.foreach_get('loop_total', count)
        mid = np.add.reduceat(uv, start) / count[:, None]
        li = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', li); at = np.add.reduceat(v[li], start) / count[:, None]
        c, e = image(0, mid), image(2, mid); r, g, b = c.T; kind = np.full(n, 3)
        kind[(b > 0.05) & (c.max(1) < 0.16)] = 0
        kind[c.min(1) > 0.6] = 1
        kind[(b - r > 0.045) & (b > 0.17)] = 2
        kind[((r > 0.5) & (g < 0.2)) | ((e[:, 0] > 0.4) & (e[:, 1] < 0.3))] = 6
        kind[(e[:, 0] > 0.4) & (e[:, 1] > 0.4)] = 5
        kind[e.min(1) > 0.4] = 4
        # The red recess for the number plate is not a lamp.
        if unlit is not None: kind[(kind == 6) & (np.abs(at[:, 0]) < unlit[0]) & (at[:, 1] > unlit[1]) & (at[:, 2] < unlit[2])] = 3
        if nose is not None and hi[1] < nose:
            kind[kind == 0] = 3; m = (lo + hi) / 2
            if any(np.hypot(abs(m[0]) - x, m[2] - z) < 0.03 for x, z in lamps) and hi[0] - lo[0] < 0.2: kind[kind == 3] = 4
            elif hi[1] - lo[1] < 0.03 and c.max() > 0.16: kind[:] = 10
        if any((np.hypot(v[:, 1] - a, v[:, 2] - 0.35) < 0.37).all() for a in axles):
            kind = np.where(kind == 1, 9, 8); kind[np.abs(at[:, 0]) < 0.55] = 10
        me.materials.clear()
        for k in names: me.materials.append(mats[k])
        me.polygons.foreach_set('material_index', kind.astype(np.int32)); me.update()
        only([p]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='MATERIAL'); bpy.ops.object.mode_set(mode='OBJECT')
        for q in list(bpy.context.selected_objects):
            if not len(q.data.polygons): bpy.data.objects.remove(q); continue
            k = q.data.materials[q.data.polygons[0].material_index].name
            if k == 'gone': bpy.data.objects.remove(q); continue
            q.data.materials.clear(); q.data.materials.append(mats[k]); q.data.polygons.foreach_set('material_index', np.zeros(len(q.data.polygons), np.int32)); made.append(q)
    return made


def sheet(o, step):
    """A mesh grille with thousands of holes becomes one dark panel with the same outline and depth."""
    v = coords(o); lo = v.min(0); cell = np.floor((v[:, (0, 2)] - lo[[0, 2]]) / step).astype(int); nx, nz = cell.max(0) + 1
    total, count = np.zeros((nx + 1, nz + 1)), np.zeros((nx + 1, nz + 1)); full = np.zeros((nx, nz), bool); full[cell[:, 0], cell[:, 1]] = True
    for a in (0, 1):
        for b in (0, 1): np.add.at(total, (cell[:, 0] + a, cell[:, 1] + b), v[:, 1]); np.add.at(count, (cell[:, 0] + a, cell[:, 1] + b), 1)
    depth = total / np.maximum(count, 1) + 0.008
    index, verts, faces = {}, [], []
    def at(i, k):
        if (i, k) not in index: index[i, k] = len(verts); verts.append((lo[0] + i * step, depth[i, k], lo[2] + k * step))
        return index[i, k]
    for i, k in zip(*np.nonzero(full)): faces.append((at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)))
    me = bpy.data.meshes.new('sheet'); me.from_pydata([tuple(map(float, p)) for p in verts], [], faces); me.update()
    if me.polygons[0].normal.y > 0: me.flip_normals()
    n = bpy.data.objects.new('sheet', me); bpy.context.collection.objects.link(n); bpy.data.objects.remove(o)
    return n


def box(x0, x1, y0, y1, z0, z1, opt):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); o = bpy.context.object
    o.scale = (x1 - x0, y1 - y0, z1 - z0); only([o]); bpy.ops.object.transform_apply(); tag(o, 'solid', 'body', opt)
    return o


def slats(half, y, z0, z1, n):
    step = (z1 - z0) / n
    return [box(-half, half, y, y + 0.02, z0 + step * (i + 0.35), z0 + step * (i + 0.65), dict(color=(0.20, 0.20, 0.21), rough=0.3, metal=0.9, weight=6)) for i in range(n)]


def bulge(skin, half, y0, y1, height):
    """A low power bulge that grows out of the bonnet and closes the hole an exposed engine left."""
    trees = [BVHTree.FromPolygons([tuple(v) for v in coords(o)], [tuple(p.vertices) for p in o.data.polygons]) for o in skin]
    def top(x, y):
        hits = [t.ray_cast(Vector((x, y, 2)), Vector((0, 0, -1)))[0] for t in trees]
        return max((h.z for h in hits if h), default=None)
    nx, ny = 24, 40; verts, faces = [], []
    edge = [max(z for z in (top(half, y), top(-half, y)) if z is not None) for y in np.linspace(y0, y1, ny + 1)]
    for j, y in enumerate(np.linspace(y0, y1, ny + 1)):
        v = 2 * j / ny - 1
        for i in range(nx + 1):
            u = 2 * i / nx - 1
            rise = (1 - abs(u) ** 5) * (1 - abs(v) ** 5)
            verts.append((u * half, float(y), edge[j] - 0.004 + (height + 0.012) * rise ** 0.8))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i; faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    me = bpy.data.meshes.new('bulge'); me.from_pydata(verts, [], faces); me.update()
    if me.polygons[len(faces) // 2].normal.z < 0: me.flip_normals()
    o = bpy.data.objects.new('bulge', me); bpy.context.collection.objects.link(o); tag(o, 'paint', 'body', {})
    return o


def scuttle(skin, y, half, z0, opt):
    """A dark panel under the bonnet, cut to its curve, so the driver does not see the back of the headlamps."""
    trees = [BVHTree.FromPolygons([tuple(v) for v in coords(o)], [tuple(p.vertices) for p in o.data.polygons]) for o in skin]
    tops = []
    for x in np.linspace(-half, half, 25):
        hits = [t.ray_cast(Vector((float(x), y, 2)), Vector((0, 0, -1)))[0] for t in trees]
        tops.append(max((h.z for h in hits if h), default=z0) - 0.018)
    xs = np.linspace(-half, half, 25); verts = [(float(x), y, z0) for x in xs] + [(float(x), y, max(z0 + 0.01, float(z))) for x, z in zip(xs, tops)]
    me = bpy.data.meshes.new('scuttle'); me.from_pydata(verts, [], [(i, i + 1, i + 26, i + 25) for i in range(24)]); me.update()
    o = bpy.data.objects.new('scuttle', me); bpy.context.collection.objects.link(o); tag(o, 'solid', 'body', opt)
    log('scuttle', [round(float(z), 2) for z in tops[::4]])
    return o


def popups(skin, x, y):
    """Raised headlamp pods with two round lamps each, for a nose that hides its lights."""
    trees = [BVHTree.FromPolygons([tuple(v) for v in coords(o)], [tuple(p.vertices) for p in o.data.polygons]) for o in skin]; made = []
    z = max(h.z for h in (t.ray_cast(Vector((s * x, y, 2)), Vector((0, 0, -1)))[0] for t in trees for s in (-1, 1)) if h)
    for s in (-1, 1):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(s * x, y + 0.11, z + 0.045)); o = bpy.context.object; o.scale = (0.40, 0.24, 0.155); only([o]); bpy.ops.object.transform_apply()
        # The lid slopes back down into the bonnet.
        for v in o.data.vertices:
            if v.co.y > y + 0.1 and v.co.z > z: v.co.z -= 0.07
        m = o.modifiers.new('b', 'BEVEL'); m.width = 0.018; m.segments = 3; bpy.ops.object.modifier_apply(modifier='b'); tag(o, 'paint', 'body', {}); made.append(o)
        for d in (-0.095, 0.095):
            for r, depth, role, opt in ((0.072, 0.02, 'solid', CHROME), (0.060, 0.03, 'headlight', {})):
                bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=r, depth=depth, location=(s * x + d, y - 0.012, z + 0.048), rotation=(math.pi / 2, 0, 0)); o = bpy.context.object
                only([o]); bpy.ops.object.transform_apply(); tag(o, role, 'body', dict(opt)); made.append(o)
    return made


def tailbars(skin, x0, x1, z0, z1):
    """Long red lamps laid into the tail panel."""
    trees = [BVHTree.FromPolygons([tuple(v) for v in coords(o)], [tuple(p.vertices) for p in o.data.polygons]) for o in skin]; made = []
    for s in (-1, 1):
        hits = [t.ray_cast(Vector((s * float(x), 5, (z0 + z1) / 2)), Vector((0, -1, 0)))[0] for x in np.linspace(x0, x1, 7) for t in trees]
        by = {}
        for h in hits:
            if h: by[round(h.x, 3)] = max(by.get(round(h.x, 3), -9), h.y)
        y = float(np.median(list(by.values()))); log('tail panel', [round(v, 3) for v in by.values()])
        a, b = sorted((s * x0, s * x1)); o = box(a, b, y - 0.01, y + 0.02, z0, z1, {}); m = o.modifiers.new('b', 'BEVEL'); m.width = 0.008; m.segments = 2; bpy.ops.object.modifier_apply(modifier='b')
        tag(o, 'taillight', 'body', dict(color=RED, weight=3)); made.append(o)
    return made


def barn_find(objects):
    """Sort the Daytona's pieces by where they sit, in its own units: y runs from the tail to the nose, x = 61.9 is the middle."""
    hood, made, full, seen, lining = [], [], [], {}, []
    SKIN, PANE = 'material_88$|metal_200159|1RUST|1OLD_PAINT|weathered_metal', 'Pwnd_Glass|Translucent_Glass'
    for o in objects:
        mw = o.matrix_world.copy(); o.parent = None; o.data.transform(mw); o.matrix_world = Matrix()
        if not len(o.data.polygons): bpy.data.objects.remove(o); continue
        b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=0.02); b.to_mesh(o.data); b.free(); full.append(o)
    # Every panel was exported twice, front and back in the same place. Keep the better side. Over the cabin the other becomes the headlining.
    rank = lambda m: 0 if re.search(SKIN, m) else 1 if re.search(PANE, m) else 9 if re.search('Charcoal|Color_000|DimGray', m) else 5
    full.sort(key=lambda o: rank(o.data.materials[0].name if o.data.materials else ''))
    for o in full:
        b = bmesh.new(); b.from_mesh(o.data); twin = []
        for f in b.faces:
            key = frozenset((round(v.co.x, 1), round(v.co.y, 1), round(v.co.z, 1)) for v in f.verts)
            if key not in seen: seen[key] = (o, f.normal.copy()); continue
            twin.append(f); first, n = seen[key]; m = f.calc_center_median()
            if rank(first.data.materials[0].name) == 0 and 70 < m.y < 210 and m.z > 56: lining.append([v.co - n * 0.9 for v in f.verts])
        bmesh.ops.delete(b, geom=twin, context='FACES'); b.to_mesh(o.data); b.free()
    if lining:
        me = bpy.data.meshes.new('lining'); me.from_pydata([tuple(v) for t in lining for v in t], [], [tuple(range(3 * i, 3 * i + 3)) for i in range(len(lining))]); me.update()
        o = bpy.data.objects.new('|under', me); bpy.context.collection.objects.link(o); me.materials.append(bpy.data.materials.new('bf_under')); made.append(o)
    log('doubled faces', len(seen), 'lining', len(lining))
    for o in full:
        mat = o.data.materials[0].name if o.data.materials else ''
        if not len(o.data.polygons): bpy.data.objects.remove(o); continue
        for p in split_loose(o):
            c = coords(p); l, h = c.min(0), c.max(0); m = (l + h) / 2; size = h - l; n = len(p.data.polygons)
            inside = lambda x0, x1, y0, y1, z0, z1: l[0] >= x0 and h[0] <= x1 and l[1] >= y0 and h[1] <= y1 and l[2] >= z0 and h[2] <= z1
            name = 'trim'
            if any(inside(x0, x1, y - 21, y + 21, -1, 41) for x0, x1 in ((0, 24), (100, 124)) for y in (83, 266)) and max(size[1], size[2]) < 41:
                name = 'tyre' if 'material_87' in mat and size[2] > 36 else 'drop' if size[2] > 33 else 'rim'
            elif inside(18, 105, 225, 299, 59, 110) and n > 200 and re.search(SKIN, mat): name = 'paint'; hood.append(p)
            elif inside(18, 105, 225, 299, 59, 110) and h[2] > 64: name = 'drop'
            elif inside(17, 107, 225, 312, 8, 96): name = 'drop'
            elif inside(0, 124, 150, 158, 23, 27) or (h[2] < 29 and size[1] < 60): name = 'drop'
            elif re.search(PANE, mat): name = 'glass'
            elif re.search(SKIN, mat) and n > 1 and max(size) > 12 or (re.search('Fencing_Picket|material_88_2', mat) and inside(10, 114, 0, 75, 50, 64)): name = 'paint'
            elif re.search('material_17|0131_Silver|Color_B01', mat): name = 'chrome'
            elif inside(8, 116, 70, 236, 15, 84): name = 'cabin'
            p.data.materials.clear(); p.data.materials.append(bpy.data.materials.get('bf_' + name) or bpy.data.materials.new('bf_' + name)); p.name = '|' + name; made.append(p)
    # Shut the bonnet: turn it about its hinge until its edges meet the tops of the wings.
    wings = np.concatenate([coords(p) for p in made if p.name.startswith('|paint') and p not in hood]); skin = np.concatenate([coords(p) for p in hood if p.name.startswith('|paint')])
    hinge = skin[np.argmin(skin[:, 1])]; best = None; ys = np.linspace(240, 298, 9)
    rail = wings[(np.abs(np.abs(wings[:, 0] - 61.9) - 43) < 4) & (wings[:, 1] > 228) & (wings[:, 2] > 40)]; edge = skin[np.abs(np.abs(skin[:, 0] - 61.9) - 41) < 2]
    top = [rail[np.abs(rail[:, 1] - y) < 7][:, 2].max() if (np.abs(rail[:, 1] - y) < 7).any() else np.nan for y in ys]
    middle = wings[np.abs(wings[:, 0] - 61.9) < 25]; lip = middle[middle[:, 1] > 300][:, 1].min(); cowl = middle[middle[:, 1] < 245][:, 1].max()
    def shut(pts, deg):
        t = -math.radians(deg); d = pts - hinge
        return np.stack([pts[:, 0], hinge[1] + d[:, 1] * math.cos(t) - d[:, 2] * math.sin(t), hinge[2] + d[:, 1] * math.sin(t) + d[:, 2] * math.cos(t)], 1)
    for deg in np.arange(25, 55, 0.25):
        q = shut(edge, deg); dy = lip - 0.4 - shut(skin, deg)[:, 1].max(); q[:, 1] += dy
        off = np.array([q[np.abs(q[:, 1] - a) < 7][:, 2].max() - b for a, b in zip(ys, top) if b == b and (np.abs(q[:, 1] - a) < 7).any()])
        if len(off) > 4 and (best is None or off.std() < best[0]): best = (float(off.std()), float(deg), float(dy), float(-off.mean()))
    log('bonnet', [round(v, 2) for v in best], 'hinge', hinge.round(1).tolist(), 'opening', round(float(cowl), 1), round(float(lip), 1))
    at = Vector([float(v) for v in hinge]); spin = Matrix.Translation(Vector((0, best[2], best[3] + 0.2))) @ Matrix.Translation(at) @ Matrix.Rotation(-math.radians(best[1]), 4, 'X') @ Matrix.Translation(-at)
    for p in hood: p.data.transform(spin)
    # It was left standing crooked as well. Square it up with the wings either side.
    skin = np.concatenate([coords(p) for p in hood]); side = [skin[np.abs(skin[:, 0] - 61.9 - 41 * k) < 2] for k in (-1, 1)]; rails = [rail[(rail[:, 0] - 61.9) * k > 0] for k in (-1, 1)]
    yaw = math.atan(((side[1][:, 1].min() - side[0][:, 1].min()) + (side[1][:, 1].max() - side[0][:, 1].max())) / 2 / 82)
    lift = [np.mean([q[np.abs(q[:, 1] - a) < 7][:, 2].max() - r[np.abs(r[:, 1] - a) < 7][:, 2].max() for a in ys if (np.abs(q[:, 1] - a) < 7).any() and (np.abs(r[:, 1] - a) < 7).any()]) for q, r in zip(side, rails)]
    roll = math.atan((lift[1] - lift[0]) / 82); at = Vector((61.9, float(skin[:, 1].mean()), float(skin[:, 2].mean())))
    log('bonnet turned', round(math.degrees(yaw), 2), 'tilted', round(math.degrees(roll), 2), 'off', [round(float(v), 2) for v in lift])
    spin = Matrix.Translation(at) @ Matrix.Rotation(-yaw, 4, 'Z') @ Matrix.Rotation(roll, 4, 'Y') @ Matrix.Translation(-at)
    for p in hood: p.data.transform(spin)
    # A touch of stretch closes the gaps all round.
    skin = np.concatenate([coords(p) for p in hood]); y0, y1 = float(skin[:, 1].min()), float(skin[:, 1].max())
    sy = (lip - cowl + 2.4) / (y1 - y0); fit = Matrix.Translation(Vector((61.9, float(lip) - 0.4, 0))) @ Matrix.Diagonal((1.035, sy, 1, 1)) @ Matrix.Translation(Vector((-61.9, -y1, 0)))
    for p in hood: p.data.transform(fit)
    return made


def tag(o, role, group, opt, colour=None):
    o['role'], o['group'], o['weight'] = role, group, float(opt.get('weight', 1))
    o['exhaust'] = bool(opt.get('exhaust')); o['far'] = bool(opt.get('far', True))
    me = o.data
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    n = len(me.loops)
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    c = np.ones((n, 4), np.float32); c[:, :3] = opt.get('color', (1, 1, 1)) if colour is None else colour
    col.data.foreach_set('color', c.ravel())
    p = me.uv_layers.new(name='pack')
    v = np.empty((n, 2), np.float32); v[:, 0] = opt.get('rough', 0.5); v[:, 1] = opt.get('metal', 0)
    p.data.foreach_set('uv', v.ravel())
    me.materials.clear()


def weld(o, dist=0.0002):
    only([o]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=dist); bpy.ops.object.mode_set(mode='OBJECT')
    if o.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()


def split_loose(o):
    only([o]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
    return list(bpy.context.selected_objects)


def sort_pieces(objects, pieces):
    """Take parts that share a material apart and put what each piece is in front of its name."""
    for o in objects:
        what = next((f for pattern, f in pieces if re.search(pattern, o.name)), None)
        if not what: continue
        weld(o, 1e-5); bpy.context.view_layer.update(); base = o.name
        for p in split_loose(o):
            M = np.array(p.matrix_world); v = coords(p) @ M[:3, :3].T + M[:3, 3]
            p.name = f'{what(v.min(0), v.max(0), len(p.data.polygons))} {base}'


def allocate(obs, budget):
    """Share a triangle budget by surface area and by how detailed a part was."""
    t = np.array([tris(o) for o in obs], float); a = np.array([area(o) for o in obs]); w = np.array([o['weight'] for o in obs])
    want = w * np.sqrt(np.maximum(a, 1e-7) * t)
    lo, hi = 0.0, 1e9
    for _ in range(80):
        k = (lo + hi) / 2
        if np.minimum(t, want * k).sum() > budget: hi = k
        else: lo = k
    return np.minimum(t, want * lo) / np.maximum(t, 1)


def corner_normals(o):
    n = np.empty(len(o.data.loops) * 3, np.float32); o.data.corner_normals.foreach_get('vector', n)
    return n.reshape(-1, 3)


def decimate(obs, budget):
    if not obs: return
    # Parts marked `keep` were built at the size they should be.
    obs = [o for o in obs if not o.get('keep')]
    if not obs: return
    for o, r in zip(obs, allocate(obs, budget)):
        if r > 0.985 or (o.get('native') and o['shaded']): continue
        panel = o['role'] == 'paint'
        if panel:
            # Panels keep the shading of the full model, so a simplified door still looks pressed from one sheet.
            fine = o.copy(); fine.data = o.data.copy(); bpy.context.collection.objects.link(fine); smooth(fine)
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = float(max(r, 0.004)); m.use_collapse_triangulate = True
        only([o]); bpy.ops.object.modifier_apply(modifier='d')
        if panel:
            smooth(o, 50)
            t = o.modifiers.new('n', 'DATA_TRANSFER'); t.object = fine; t.use_loop_data = True
            t.data_types_loops = {'CUSTOM_NORMAL'}; t.loop_mapping = 'POLYINTERP_LNORPROJ'
            own = corner_normals(o)
            only([o]); bpy.ops.object.modifier_apply(modifier='n'); o['shaded'] = True
            # Beside a small lid or a panel gap the nearest detail faces sideways; such corners keep their own shading.
            moved = corner_normals(o)
            stray = (own * moved).sum(1) < math.cos(math.radians(16))
            moved[stray] = own[stray]
            o.data.normals_split_custom_set(moved.tolist())
            bpy.data.objects.remove(fine)


def copies(obs):
    out = []
    for o in obs:
        c = o.copy(); c.data = o.data.copy(); bpy.context.collection.objects.link(c); out.append(c)
    return out


def smooth(o, angle=38):
    o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool)); o.data.set_sharp_from_angle(angle=math.radians(angle))


def joined(obs, name):
    obs = [o for o in obs if len(o.data.polygons)]
    if not obs: return None
    for o in obs:
        if not o.get('shaded'): smooth(o)
    if len(obs) > 1: only(obs); bpy.ops.object.join()
    o = obs[0]; o.name = o.data.name = name
    return o


def lathe_tyre(radius, rim, half, segs):
    """One clean tyre for every car. u runs round it, v across: inner wall, tread, outer wall."""
    d = radius - rim
    side = [(0.80, rim - 0.006, 1.0), (0.93, rim + 0.10 * d, 0.965), (1.0, rim + 0.42 * d, 0.875), (0.985, rim + 0.72 * d, 0.80), (0.935, radius - 0.10 * d, 0.735), (0.86, radius - 0.03 * d, 0.70)]
    prof = [(half * x, r, v) for x, r, v in side] + [(half * x, radius - 0.004 * abs(x) ** 2 * d * 8, 0.5 + 0.2 * x / 0.8) for x in (0.7, 0.25, -0.25, -0.7)]
    prof += [(-half * x, r, 1 - v) for x, r, v in reversed(side)]
    verts, faces, uvs = [], [], []; m = len(prof)
    for i in range(segs):
        t = 2 * math.pi * i / segs
        verts += [(x, r * math.cos(t), r * math.sin(t)) for x, r, _ in prof]
    for i in range(segs):
        j = (i + 1) % segs
        for q in range(m - 1):
            faces.append((i * m + q, j * m + q, j * m + q + 1, i * m + q + 1))
            uvs += [(i / segs, prof[q][2]), ((i + 1) / segs, prof[q][2]), ((i + 1) / segs, prof[q + 1][2]), (i / segs, prof[q + 1][2])]
    me = bpy.data.meshes.new('tyre'); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new('tyre', me); bpy.context.collection.objects.link(o)
    tag(o, 'rubber', 'wheel', dict(color=(1, 1, 1))); me.uv_layers['pack'].data.foreach_set('uv', np.array(uvs, np.float32).ravel())
    # Face outwards whichever way the profile was walked.
    p = me.polygons[m // 2]
    if Vector(p.normal).dot(Vector((0, p.center.y, p.center.z))) < 0: me.flip_normals()
    return o


def bake_ao(obs, distance=0.9, samples=48, ground=True):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = distance
    sc.render.bake.target = 'VERTEX_COLORS'
    plane = None
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=9, location=(0, 0, -0.002)); plane = bpy.context.object
    shown = set(obs) | {plane}
    for o in bpy.context.scene.objects:
        if o.type == 'MESH': o.hide_render = o not in shown
    for o in obs:
        if o.data.materials and o.data.materials[0].name in ('glass', 'lens'): o.hide_render = True
    for o in obs:
        me = o.data
        if 'AO' in me.color_attributes: me.color_attributes.remove(me.color_attributes['AO'])
        a = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
        if o.hide_render:
            a.data.foreach_set('color', np.ones(len(me.vertices) * 4, np.float32)); continue
        me.color_attributes.active_color = a
        only([o]); bpy.ops.object.bake(type='AO')
    if plane: bpy.data.objects.remove(plane)
    for o in obs:
        me = o.data; a = me.color_attributes['AO']
        c = np.empty(len(me.vertices) * 4, np.float32); a.data.foreach_get('color', c); ao = np.clip(c.reshape(-1, 4)[:, 0], 0, 1)
        li = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', li)
        l = me.uv_layers.new(name='ao'); v = np.zeros((len(li), 2), np.float32); v[:, 0] = ao[li]; l.data.foreach_set('uv', v.ravel())
        me.color_attributes.remove(me.color_attributes['AO']); i = me.color_attributes.find('Col'); me.color_attributes.active_color_index = i; me.color_attributes.render_color_index = i


def material(name):
    m = bpy.data.materials.get('G_' + name)
    if not m:
        m = bpy.data.materials.new('G_' + name); m.use_nodes = True
    return m


def empty(name, loc):
    # The game finds markers by name, so a part that already has this name gives it up.
    if name in bpy.data.objects: bpy.data.objects[name].name = name + '_part'
    e = bpy.data.objects.new(name, None); assert e.name == name, e.name
    e.location = loc; bpy.context.collection.objects.link(e); return e


# What art/scripts/car_fit.py adds. `has` is what the source cabin already has; `disc` and `caliper` replace what it came with.
ALL = 'tunnel shifter brake cards'
FIT = {
    'r34': dict(own='Object_111', has=ALL, lip=(0.055, 0.056, 0.062)),
    'rx7': dict(has=ALL, disc=True, caliper=(0.72, 0.42, 0.02), lip=(0.52, 0.53, 0.56)),
    'evo': dict(has=ALL, disc=True, caliper=(0.60, 0.012, 0.010), lip=(0.30, 0.31, 0.33), lamps=2),
    'supra': dict(has='tunnel shifter cards', caliper=(0.62, 0.05, 0.01), lip=(0.60, 0.61, 0.64)),
    's15': dict(has='tunnel shifter brake', disc=True, caliper=(0.02, 0.10, 0.42), nuts=5, lip=(0.62, 0.63, 0.66), lamps=2),
    'r32': dict(has='cards', disc=True, caliper=(0.50, 0.012, 0.010), lip=(0.30, 0.20, 0.10)),
    'charger': dict(has='tunnel shifter brake', caliper=(0.55, 0.012, 0.010), lip=(0.60, 0.61, 0.64)),
    'mustang': dict(has='', caliper=(0.60, 0.40, 0.02), lip=(0.56, 0.57, 0.60)),
    'lykan': dict(has='tunnel shifter brake', mid=True, disc=True, caliper=(0.62, 0.012, 0.008), lip=(0.10, 0.10, 0.11), lamps=3),
    'daytona': dict(has=ALL, disc=True, caliper=(0.10, 0.10, 0.11), lip=(0.55, 0.56, 0.59)),
    's2000': dict(has='tunnel shifter cards', open=True, caliper=(0.60, 0.30, 0.02), nuts=5, lip=(0.62, 0.63, 0.66), lamps=2),
    'eclipse': dict(has='tunnel shifter brake', disc=True, caliper=(0.60, 0.012, 0.010), lip=(0.50, 0.51, 0.54)),
}


# Written into every exported file. CC BY 4.0 asks for this to stay with the model.
CREDIT = {
    'r34': '"GTR-r34" by ARjun.JS (https://sketchfab.com/3d-models/f040d64eefbb41fc9766aef2fd1f0f0a)',
    'rx7': '"Mazda RX-7" by wallon (https://sketchfab.com/3d-models/45cb02e634ed477a9a04bb19813443f2)',
    'evo': '"Mitsubishi Lancer Evolution IX" by Benit Kibabu (https://sketchfab.com/3d-models/ee88ad9414884bdabaf0658943ac339b)',
    'supra': '"Toyota Supra" by Willy Decarpentrie (https://sketchfab.com/3d-models/d316c7fee53d42208c391ea5693ae252)',
    's15': '"Nissan Silvia S15" by LePoint_BAT (https://sketchfab.com/3d-models/303d09ecd51643dda8512a9d55e4271e)',
    'r32': '"Nissan Skyline R32 GT-R" by Lexyc16 (https://sketchfab.com/3d-models/8810e677eca543a6b840cf67dd064aa4)',
    'charger': '"Dodge Charger RT_Low Poly" by BedoyaCamilo (https://sketchfab.com/3d-models/2f2d42abdc424940aef478e62933b7a4)',
    's2000': '"TOON Japan : Honda S2000" by LePoint_BAT (https://sketchfab.com/3d-models/f1a1ee2e7b7648e6bea693434333370c)',
    'eclipse': '"Generic Coupe Azura" by mk2design (https://sketchfab.com/3d-models/2e1a3699de7e4f688d328dc005ef1aac)',
    'daytona': '"1969 Dodge Charger Daytona Barn Find" by Emmanual Robinson, Jr. (https://sketchfab.com/3d-models/05b3cdd5c4ef4446a88345f622a4e1db)',
    'mustang': '"\'67 Mustang (High poly)" by Nick Broad (https://sketchfab.com/3d-models/4223fcc87baa4ac58be2910a5367d7d0)',
    'lykan': '"lykan hypersports car" by shindedhirendra780 (https://sketchfab.com/3d-models/231de71589a04c3387eb99d8284b1609)',
}


def intercooler(at):
    """A solid core with round end tanks; the game draws the fins on it."""
    y, z, half, tall = at; made = []; alloy = dict(color=(0.42, 0.43, 0.45), rough=0.42, metal=0.7, weight=3)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, y, z)); o = bpy.context.object; o.scale = (half * 1.76, 0.05, tall * 2)
    only([o]); bpy.ops.object.transform_apply(); tag(o, 'solid', 'body', alloy); made.append(o)
    for s in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.042, depth=tall * 2.05, location=(s * half * 0.94, y, z)); o = bpy.context.object
        tag(o, 'solid', 'body', dict(alloy, rough=0.3)); made.append(o)
    return made


def main():
    name, src, out = sys.argv[sys.argv.index('--') + 1:][:3]
    donor = (sys.argv[sys.argv.index('--') + 1:] + [None])[3] if len(sys.argv[sys.argv.index('--') + 1:]) > 3 else None
    cfg = CARS[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module='cycles')
    bpy.ops.import_scene.gltf(filepath=src)

    if cfg.get('by_texture'):
        for o in [o for o in bpy.data.objects if o.type == 'MESH']: by_texture(o, **cfg['by_texture'])

    if cfg.get('barn_find'): barn_find([o for o in bpy.data.objects if o.type == 'MESH'])

    if cfg.get('pieces'): sort_pieces([o for o in bpy.data.objects if o.type == 'MESH'], cfg['pieces'])

    # --- classify every part and bake its transform down -------------------
    parts = []
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        mat = o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''
        key = f"{o.name}|{o.parent.name if o.parent else ''}|{mat}"
        role, opt = next((r, op) for pat, r, op in cfg['rules'] if re.search(pat, key))
        if role is None: continue
        parts.append((o, role, opt, mat, key))
    keep = {p[0] for p in parts}
    for o, *_ in parts:
        if o.data.users > 1: o.data = o.data.copy()
        mw = o.matrix_world.copy(); o.parent = None; o.data.transform(mw); o.matrix_world = Matrix()
        if mw.determinant() < 0: o.data.flip_normals()
    for o in [o for o in bpy.data.objects if o not in keep]: bpy.data.objects.remove(o)

    # --- scale and axes from the tyres --------------------------------------
    turn = Matrix.Rotation(math.radians(cfg['yaw']), 4, 'Z')
    for o, *_ in parts: o.data.transform(turn)
    round_parts = [p[0] for p in parts if p[1] in ('rubber', 'wheel')]
    pts = np.concatenate([coords(o) for o in round_parts]); mid = (pts.min(0) + pts.max(0)) / 2
    fr, rr = pts[pts[:, 1] < mid[1]], pts[pts[:, 1] >= mid[1]]
    yf, yr = (fr[:, 1].min() + fr[:, 1].max()) / 2, (rr[:, 1].min() + rr[:, 1].max()) / 2
    k = cfg['wheelbase'] / (yr - yf)
    fit = Matrix.Scale(k, 4) @ Matrix.Translation((-mid[0], -(yf + yr) / 2, -pts[:, 2].min()))
    for o, *_ in parts: o.data.transform(fit)
    log(name, 'scale', round(k, 4))

    yf_, yr_ = -cfg['wheelbase'] / 2, cfg['wheelbase'] / 2
    centre, radius, width = {}, {}, {}
    pts = np.concatenate([coords(o) for o in round_parts])
    for tag_, sx, sy in (('FL', 1, -1), ('FR', -1, -1), ('RL', 1, 1), ('RR', -1, 1)):
        q = pts[(pts[:, 0] * sx > 0) & (pts[:, 1] * sy > 0)]; lo, hi = q.min(0), q.max(0)
        c = (lo + hi) / 2; r = (hi[2] - lo[2]) / 2
        tread = q[np.hypot(q[:, 1] - c[1], q[:, 2] - c[2]) > r * 0.86]
        c[0] = (tread[:, 0].min() + tread[:, 0].max()) / 2; centre[tag_] = c; radius[tag_] = r; width[tag_] = (tread[:, 0].max() - tread[:, 0].min()) / 2
    log('wheels', {k_: (v.round(3).tolist(), round(float(radius[k_]), 3)) for k_, v in centre.items()})

    def corner(o):
        c = coords(o); m = (c.min(0) + c.max(0)) / 2
        return ('F' if m[1] < 0 else 'R') + ('L' if m[0] > 0 else 'R')

    # --- turn source materials into packed attributes -----------------------
    body, wheel, caliper = [], [], []
    for o, role, opt, mat, key in parts:
        colour = sampled(o, mat) if opt.get('sample') else None
        opt = dict(opt)
        tag(o, role, opt.get('group', 'body'), opt, colour)
        native = cfg.get('native') and role in ('paint', 'solid', 'glass') and opt.get('group', 'body') == 'body'
        o['native'] = bool(native); o['shaded'] = bool(native)
        if not native: weld(o)
        if opt.get('sheet'): o = sheet(o, opt['sheet']); tag(o, role, 'body', opt); o['native'] = o['shaded'] = False
        group = opt.get('group', 'body')
        if role == 'glass':
            # Light covers share the window material in some sources.
            for p in split_loose(o):
                c = coords(p); m = (c.min(0) + c.max(0)) / 2
                if abs(m[1]) > 1.62 and m[2] < 0.95: p['role'] = 'lens'
                body.append(p)
            continue
        if role == 'lamps':
            for p in split_loose(o):
                c = coords(p); rear = c[:, 1].mean() > 0
                n = len(p.data.loops); buf = np.empty(n * 4, np.float32); p.data.color_attributes['Col'].data.foreach_get('color', buf); buf = buf.reshape(-1, 4)
                avg = buf[:, :3].mean(0); red = avg[0] > 0.25 and avg[1] < 0.45 * avg[0]
                if opt.get('tail'): red = rear; buf[:, :3] = opt['tail'] if rear else (1, 1, 1); p.data.color_attributes['Col'].data.foreach_set('color', buf.ravel())
                if name == 'evo': red = rear and avg is not None and not (c[:, 2].mean() < 0.72)
                p['role'] = ('taillight' if red else 'reverse') if rear else 'headlight'
                if rear and red and avg[1] > 0.3 and not opt.get('tail'): buf[:, :3] = RED; p.data.color_attributes['Col'].data.foreach_set('color', buf.ravel())
                body.append(p)
            continue
        if role == 'wheel':
            for p in split_loose(o):
                q = corner(p); c = coords(p) - centre[q]; r = np.hypot(c[:, 1], c[:, 2]); off = np.hypot(*(((c.min(0) + c.max(0)) / 2)[1:]))
                n = len(p.data.loops); buf = np.empty(n * 4, np.float32); p.data.color_attributes['Col'].data.foreach_get('color', buf); avg = buf.reshape(-1, 4)[:, :3].mean(0)
                if r.max() > radius[q] * 0.94: p['role'] = 'rubber'
                elif name == 'rx7' and avg[0] > 0.25 and avg[2] < 0.12: p['role'] = 'solid'; p['group'] = 'caliper'
                else:
                    p['role'] = 'solid'
                    if name == 'rx7':
                        tag(p, 'solid', 'wheel', dict(color=(0.52, 0.53, 0.56), rough=0.2, metal=1.0))
                    elif r.max() < radius[q] * 0.62 and len(p.data.polygons) < 250: tag(p, 'solid', 'wheel', DISC)
                (caliper if p['group'] == 'caliper' else wheel).append(p)
            continue
        if group in ('wheel', 'caliper'):
            # Some sources merge all four corners into one mesh.
            c = coords(o); spread = (c.max(0) - c.min(0))[1] > 1.2 or (c.max(0) - c.min(0))[0] > 1.0
            for p in (split_loose(o) if spread else [o]): (wheel if group == 'wheel' else caliper).append(p)
        else: body.append(o)

    # One wheel is kept and the game places four of it. Rears, because some sources have the fronts steered.
    def pick(group):
        for q in ('RL', 'RR'):
            got = [o for o in group if corner(o) == q]
            if got: break
        for o in got:
            o.data.transform(Matrix.Translation([-v for v in centre[q]]))
            if q == 'RR': o.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
        for o in group:
            if o not in got: bpy.data.objects.remove(o)
        return got
    wheel, caliper = pick(wheel), pick(caliper)
    old = [o for o in wheel if o['role'] == 'rubber']; hub = [o for o in wheel if o['role'] != 'rubber']
    half = width['RL'] * 1.04; r = radius['RL']
    if cfg.get('wide'):
        w = cfg['wide']; half *= w['tyre']
        for o in hub + caliper: o.data.transform(Matrix.Diagonal((w['tyre'], 1, 1, 1)))
        for q, c in centre.items(): c[0] += math.copysign(w['front' if q[0] == 'F' else 'rear'], c[0])
        kit.widen(body, yf_, yr_, w['front'] + 0.012, w['rear'] + 0.012, w['sill'])
    rim = max(np.hypot(coords(o)[:, 1], coords(o)[:, 2]).max() for o in hub); rim = min(rim, r * 0.80)
    log('tyre x', {k_: (round(float(v[0]), 3), round(float(width[k_]), 3)) for k_, v in centre.items()}, 'body half', round(float(max(np.abs(coords(o)[:, 0]).max() for o in body if o['role'] == 'paint')), 3))
    log('tyre', round(float(r), 3), 'rim', round(float(rim), 3), 'half width', round(float(half), 3), 'hub reaches', round(float(max(coords(o)[:, 0].max() for o in hub)), 3))
    for o in old: bpy.data.objects.remove(o)
    if cfg.get('wheel'):
        for o in hub: bpy.data.objects.remove(o)
        rim = cfg['rim']; hub = cfg['wheel'](rim, float(half))
        for o in hub: o['keep'] = True
    if 'five_spoke' in cfg:
        for o in hub: bpy.data.objects.remove(o)
        hub = kit.five_spoke(tag, float(rim), float(half), **cfg['five_spoke'])
    extra = FIT[name]; brake_at = (0.037, 0.205)
    def finish_of(o):
        c = np.empty(len(o.data.loops) * 4, np.float32); o.data.color_attributes['Col'].data.foreach_get('color', c); return c.reshape(-1, 4)[:, :3].mean(0)
    if extra.get('disc'):
        for o in [o for o in hub if np.abs(finish_of(o) - DISC['color']).max() < 0.01]: hub.remove(o); bpy.data.objects.remove(o)
    if extra.get('caliper'):
        for o in caliper: bpy.data.objects.remove(o)
        turning, caliper, brake_at = fitting.brakes(tag, hub, float(rim), float(half), extra['caliper'], bool(extra.get('disc')))
    else: turning = []
    turning += fitting.valve(tag, float(rim), float(half))
    if extra.get('nuts'): turning += fitting.nuts(tag, hub, extra['nuts'])
    lip = fitting.rim_lip(tag, float(rim), float(half)); tag(lip, 'solid', 'wheel', dict(color=extra['lip'], rough=0.2, metal=1.0)); turning.append(lip)
    log('brake', [round(float(v), 3) for v in brake_at])
    wheel = hub
    tyre = lambda segs: lathe_tyre(float(r), float(rim), float(half), segs)

    if donor:
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=donor)
        got = [o for o in bpy.data.objects if o not in before and o.type == 'MESH' and re.search(INTERIOR_DONOR, o.name + '|' + (o.data.materials[0].name if o.data.materials else ''))]
        for o in got:
            mw = o.matrix_world.copy(); o.parent = None; o.data.transform(mw); o.matrix_world = Matrix()
        for o in [o for o in bpy.data.objects if o not in before and o not in got]: bpy.data.objects.remove(o)
        sx, sy, sz, dx, dy, dz = cfg.get('cabin', (0.94, 0.94, 0.94, 0, 0.0, 0.0))
        for o in got:
            seat = 'Seats' in (o.data.materials[0].name if o.data.materials else '')
            tag(o, 'solid', 'body', dict(weight=0.4, far=False, **(cfg.get('seats', CLOTH) if seat else dict(color=(0.028, 0.028, 0.032), rough=0.75, metal=0))))
            o.data.transform(Matrix.Translation((dx, dy, dz)) @ Matrix.Diagonal((sx, sy, sz, 1)))
            # A negative width puts the wheel on the left.
            if sx < 0: o.data.flip_normals()
            if cfg.get('cabin_end'):
                b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.y > cfg['cabin_end']], context='VERTS'); b.to_mesh(o.data); b.free()
                if not len(o.data.polygons): bpy.data.objects.remove(o); continue
            weld(o); body.append(o)
    if cfg.get('cut'): body = kit.cut(body, cfg['cut'], cfg.get('slices', ()))
    if cfg.get('drop'): body = kit.drop(body, *cfg['drop'])
    near = []
    if cfg.get('rebuild'): body, near = cfg['rebuild'](body, cfg['driver'])
    if cfg.get('cooler'): body += intercooler(cfg['cooler'])
    if cfg.get('bulge'): body.append(bulge([o for o in body if o['role'] == 'paint'], *cfg['bulge']))
    # Bulkheads: nothing should be visible through a bumper opening but darkness.
    skin = np.concatenate([coords(o) for o in body if o['role'] == 'paint']); front, back = skin[:, 1].min(), skin[:, 1].max()
    inner = float(centre['FL'][0]) - float(width['RL']) - 0.05
    dark = dict(color=(0.004, 0.004, 0.005), rough=0.95, metal=0); nose, sill, tail = cfg.get('floor', (0.19, 0.17, 0.24))
    for y0, y1, z0, z1 in ((front + 0.24, yf_ + 0.50, nose, 0.54), (yf_ + 0.3, yr_ - 0.2, sill, sill + 0.05), (yr_ - 0.42, back - 0.24, tail, max(0.56, tail + 0.1))):
        body.append(box(-inner, inner, y0, y1, z0, z1, dark))
    if cfg.get('firewall'): y, z0, z1, half_ = cfg['firewall']; body.append(box(-half_, half_, y, y + 0.03, z0, z1, dark))
    if cfg.get('popups'): body += popups([o for o in body if o['role'] in ('paint', 'solid')], *cfg['popups'])
    if cfg.get('tailbars'): body += tailbars([o for o in body if o['role'] in ('paint', 'solid')], *cfg['tailbars'])
    body += [box(*b, dark) for b in cfg.get('boxes', ())]
    if cfg.get('scuttle'): body.append(scuttle([o for o in body if o['role'] == 'paint'], *cfg['scuttle'], dark))
    if cfg.get('slats'): body += slats(*cfg['slats'])
    tail = max(float(coords(o)[:, 1].max()) for o in body)
    if cfg.get('parts'): body += cfg['parts'](body, yf_, yr_)

    # --- the cabin, the underside and the small things -----------------------
    sx, sy, sz = cfg['driver']; side = wheel_side = 1 if sx > 0 else -1; fitted = near; has = extra['has'].split()
    fitting.upholster(body, cfg['driver'])
    body, steer, hub_at, axis, turn_r = fitting.take_wheel(body, cfg['driver'], side, extra.get('own'))
    steer += fitting.spokes(tag, steer, hub_at, axis, turn_r)
    log('steering wheel', hub_at.round(3).tolist(), 'axis', axis.round(3).tolist(), 'radius', round(turn_r, 3), 'pieces', len(steer))
    eye = np.array([abs(sx) * side, sy + 0.02, sz + (0.588 if name == 'r34' else 0.62)])
    if name == 'r34': dials = None
    else: hood_, *dials = fitting.dash(tag, body, cfg['driver'], side, eye, hub_at, axis, turn_r); fitted += hood_; log('dials', [np.round(v, 3).tolist() for v in dials])
    fitted += fitting.cabin(tag, body, cfg['driver'], side, yf_, sill, has)[0]
    if not extra.get('open'): fitted += fitting.headlining(tag, body, cfg['driver'])
    if extra.get('lamps'):
        new, old = fitting.headlamps(tag, body, extra['lamps']); log('lamps', len(new))
        names = {o.name for o in bpy.data.objects}; body = [o for o in body if o.name in names and o not in new and len(o.data.polygons)]
        body += [o for o in new if o['role'] == 'lens']; fitted += [o for o in new if o['role'] != 'lens']
    fitted += fitting.seals(tag, body); fitted += fitting.fuel_door(tag, body, yr_, -side, 0.80 if name != 'lykan' else 0.74)
    if name in ('s15', 'charger', 's2000', 'daytona', 'rx7'): fitted += fitting.wipers(tag, body, sy)
    if name in ('rx7', 's15', 's2000'): fitted += fitting.tow_strap(tag, body, -0.42, 0.33)
    if name in ('charger', 'daytona', 'mustang', 'rx7'): fitted += fitting.bonnet_pins(tag, body, yf_ - 0.45, (0.55,))
    blades = None if cfg.get('cooler') or extra.get('mid') else fitting.fan(tag, body + fitted, front + 0.225, nose + 0.14, 0.62)
    log('fan', blades and [round(float(v), 3) for v in blades[1]])

    # --- markers -------------------------------------------------------------
    marks = [empty('wheel_' + q, [float(v) for v in c]) for q, c in centre.items()]
    def role_pts(role, side, rear=None):
        ps = [coords(o) for o in body if o['role'] == role]
        if not ps: return None
        p = np.concatenate(ps); p = p[p[:, 0] * side > 0.1]
        if rear is not None: p = p[(p[:, 1] > 0) == rear]
        return (p.min(0) + p.max(0)) / 2 if len(p) else None
    for role, node, rear in (('headlight', 'headlight', False), ('taillight', 'tail', True)):
        for s, side in (('L', 1), ('R', -1)):
            p = role_pts(role, side, rear); x = cfg.get('lamps_at', {}).get(node)
            if x: p = np.array((x[0] * side, x[1], x[2]))
            if p is not None: marks.append(empty(f'{node}_{s}', [float(v) for v in p]))
    allp = np.concatenate([coords(o) for o in body]); lo, hi = allp.min(0), allp.max(0)
    pipes = [coords(o) for o in body if o['exhaust']]
    if cfg.get('pipes'): marks += [empty(f'exhaust_{i}', p) for i, p in enumerate(cfg['pipes'])]
    elif pipes:
        p = np.concatenate(pipes); p = p[(p[:, 2] < 0.45) & (p[:, 1] > tail - 0.55)]
        if len(p):
            tip = p[p[:, 1] > p[:, 1].max() - 0.04]; tl, th = tip.min(0), tip.max(0)
            xs = [(tl[0] * 3 + th[0]) / 4, (tl[0] + th[0] * 3) / 4] if th[0] - tl[0] > 0.13 else [(tl[0] + th[0]) / 2] * 2
            for i, x in enumerate(xs): marks.append(empty(f'exhaust_{i}', (float(x), float(th[1]), float((tl[2] + th[2]) / 2))))
    if not any(m.name.startswith('exhaust') for m in marks):
        for i, x in enumerate((0.42, 0.50)): marks.append(empty(f'exhaust_{i}', (x, tail - 0.04, 0.27)))
    fitted += fitting.underneath(tag, centre, yf_, yr_, sill, [tuple(m.location) for m in marks if m.name.startswith('exhaust')], sy, bool(extra.get('mid')), extra.get('caliper') or (0.55, 0.012, 0.012))
    if name == 'supra': fitted += fitting.tips(tag, [tuple(m.location) for m in marks if m.name.startswith('exhaust')])
    # A point and a second one along from it give the game a place, a direction and a size.
    for label, a, b in (('steer', hub_at, axis * turn_r), ('brake', (brake_at[0], 0, 0), (0, 0, brake_at[1]))) + ((('dials', dials[0], dials[1]),) if dials else ()):
        marks += [empty(label, [float(v) for v in a]), empty(label + '_to', [float(u + v) for u, v in zip(a, b)])]
    marks.append(empty('seat', (abs(sx) * wheel_side, sy, sz)))
    if blades: marks.append(empty('fan', [float(v) for v in blades[1]]))
    # The number plate hangs just clear of whatever sticks out furthest behind it.
    px, pz, *py = cfg['plate']
    if not py:
        skin = [BVHTree.FromPolygons([tuple(v) for v in coords(o)], [tuple(p.vertices) for p in o.data.polygons]) for o in body]
        hits = [t.ray_cast(Vector((px + x, 4, pz + z)), Vector((0, -1, 0)))[0] for t in skin for x in np.linspace(-0.165, 0.165, 9) for z in np.linspace(-0.082, 0.082, 7)]
        py = [max((h.y for h in hits if h), default=tail) + 0.005]; log('plate', round(py[0], 3), 'tail', round(tail, 3))
    marks.append(empty('plate', (px, py[0], pz)))
    marks.append(empty('bounds', (float(hi[0]), float(-lo[1]), float(hi[2]))))
    log('size', (hi - lo).round(3).tolist(), 'min', lo.round(3).tolist())

    # --- levels of detail ------------------------------------------------------
    exported = list(marks)
    order = ('paint', 'solid', 'glass', 'lens', 'headlight', 'taillight', 'reverse', 'rubber')
    def finish(obs, label, budget, ground, simple):
        decimate(obs, budget)
        if simple:
            for o in obs:
                if o['role'] == 'glass':
                    tag(o, 'solid', 'body', dict(color=(0.008, 0.009, 0.012), rough=0.06, metal=0.0))
                elif o['role'] == 'lens': o['role'] = 'headlight'
                elif o['role'] in ('rubber', 'reverse'): tag(o, 'solid', o['group'], dict(color=(0.018, 0.018, 0.02) if o['role'] == 'rubber' else (0.5, 0.5, 0.5), rough=0.85 if o['role'] == 'rubber' else 0.3, metal=0))
        res = []; sets = {role: [o for o in obs if o['role'] == role] for role in order}
        for role in order:
            j = joined(sets[role], f'{label}_{role}')
            if not j: continue
            j.data.materials.clear(); m = material(role); m.name = 'G_' + role; j.data.materials.append(m); res.append(j)
        bake_ao(res, ground=ground, distance=0.9 if ground else 0.2)
        node = empty(label, (0, 0, 0))
        for o in res: o.parent = node
        for o in res: o.hide_render = True
        log(label, sum(tris(o) for o in res), 'tris', {o.name.split('_')[-1]: tris(o) for o in res})
        exported.extend([node] + res)

    l0, l1, l2 = cfg['lods']; w0, w1 = cfg['wheel_tris']
    lights = ('headlight', 'taillight', 'reverse')
    for o in body:
        if o['role'] in lights: o['weight'] = 4.0
    small = lambda obs, a: [o for o in obs if area(o) > a or o['role'] in lights]
    b1 = copies(small(body, 0.004))
    for o in b1:
        o['keep'] = False
        if o.get('native'): o['shaded'] = False; weld(o)
    w1s = copies(small(wheel, 0.003))
    for o in w1s: o['keep'] = False
    b2 = copies(small([o for o in body if o['far']], 0.03)); w2s = []
    for o in b2:
        o['keep'] = False
        if o.get('native'): o['shaded'] = False; weld(o)
    for q in ('FL', 'FR', 'RL', 'RR'):
        for o in copies(small(wheel, 0.02)) + [tyre(14)]:
            o['keep'] = False
            if 'R' == q[1]: o.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
            o.data.transform(Matrix.Translation([float(v) for v in centre[q]])); w2s.append(o)
    log('fitted', sum(tris(o) for o in fitted), 'body', sum(tris(o) for o in body))
    if extra.get('open'): b1 += copies(steer)
    decimate(body, l0); finish(body + fitted, 'LOD0_body', 1e9, True, False)
    decimate(wheel, w0); finish(wheel + turning + [tyre(72)], 'LOD0_wheel', 1e9, False, False)
    if caliper: finish(caliper, 'LOD0_caliper', max(2600, w0 // 5), False, False)
    for o in steer: o.data.transform(Matrix.Translation([-float(v) for v in hub_at]))
    finish(steer, 'LOD0_steer', 5000, False, False)
    if blades: finish(blades[0], 'LOD0_fan', 1e9, False, False)
    finish(b1, 'LOD1_body', l1, True, True)
    decimate(w1s, w1 - 500); finish(w1s + [tyre(20)], 'LOD1_wheel', 1e9, False, True)
    decimate([o for o in w2s if o['role'] != 'rubber'], 500); decimate(b2, l2 * 2 // 3)
    finish(b2 + w2s, 'LOD2_body', 1e9, True, True)

    only(exported)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(export_copyright=f'Adapted from {CREDIT[name]}, CC BY 4.0', 
        filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_materials='EXPORT', export_image_format='NONE', export_cameras=False, export_lights=False, export_animations=False,
        export_vertex_color='NAME', export_vertex_color_name='Col', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=10, export_draco_color_quantization=8, export_draco_generic_quantization=10)
    log('wrote', out, os.path.getsize(out) // 1000, 'KB')


main()
