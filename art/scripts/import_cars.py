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
import bpy, math, os, re, sys
import numpy as np
from mathutils import Matrix, Vector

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
        plate=(0, 0.40), driver=(-0.33, 0.02, 0.36),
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
        plate=(0, 0.52), driver=(-0.36, 0.0, 0.42),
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
        wheelbase=2.55, yaw=-90, lods=(52000, 14000, 3400), wheel_tris=(5200, 900), loose_wheels=r'Roues',
        plate=(0, 0.50), driver=(-0.36, 0.02, 0.38),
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
        plate=(0, 0.47), driver=(-0.35, 0.0, 0.38),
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
    'r32': dict(
        wheelbase=2.615, yaw=0, lods=(50000, 14000, 3400), wheel_tris=(5200, 900),
        plate=(0, 0.44), driver=(-0.36, 0.04, 0.38),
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
    e = bpy.data.objects.new(name, None); e.location = loc; bpy.context.collection.objects.link(e); return e


# Written into every exported file. CC BY 4.0 asks for this to stay with the model.
CREDIT = {
    'r34': '"GTR-r34" by ARjun.JS (https://sketchfab.com/3d-models/f040d64eefbb41fc9766aef2fd1f0f0a)',
    'rx7': '"Mazda RX-7" by wallon (https://sketchfab.com/3d-models/45cb02e634ed477a9a04bb19813443f2)',
    'evo': '"Mitsubishi Lancer Evolution IX" by Benit Kibabu (https://sketchfab.com/3d-models/ee88ad9414884bdabaf0658943ac339b)',
    'supra': '"Toyota Supra" by Willy Decarpentrie (https://sketchfab.com/3d-models/d316c7fee53d42208c391ea5693ae252)',
    's15': '"Nissan Silvia S15" by LePoint_BAT (https://sketchfab.com/3d-models/303d09ecd51643dda8512a9d55e4271e)',
    'r32': '"Nissan Skyline R32 GT-R" by Lexyc16 (https://sketchfab.com/3d-models/8810e677eca543a6b840cf67dd064aa4)',
}


def driver(at):
    """A helmeted driver, so no car on the grid looks abandoned."""
    x, y, z = at; made = []
    def ball(p, r, s=(1, 1, 1), opt=None, rot=0.0):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=r, location=(x + p[0], y + p[1], z + p[2]), rotation=(rot, 0, 0))
        o = bpy.context.object; o.scale = s; only([o]); bpy.ops.object.transform_apply(); tag(o, 'solid', 'body', dict(weight=0.6, far=False, **opt)); made.append(o)
    suit = dict(color=(0.03, 0.035, 0.05), rough=0.85, metal=0); shell = dict(color=(0.55, 0.56, 0.6), rough=0.18, metal=0.1)
    ball((0, 0, 0.60), 0.135, (0.93, 1.08, 1.0), shell)
    ball((0, -0.045, 0.605), 0.118, (0.98, 1.05, 0.55), dict(color=(0.01, 0.012, 0.02), rough=0.05, metal=0.6))
    ball((0, 0.03, 0.27), 0.2, (1.05, 0.62, 1.25), suit, -0.18)
    for s in (-1, 1):
        ball((s * 0.2, 0.0, 0.36), 0.085, (1, 1, 1.1), suit)
        ball((s * 0.21, -0.14, 0.27), 0.06, (0.9, 2.3, 0.9), suit, 0.35)
        ball((s * 0.15, -0.34, 0.31), 0.05, (0.9, 2.0, 0.9), suit, -0.2)
        ball((s * 0.13, -0.42, 0.34), 0.045, (1, 1, 1), dict(color=(0.02, 0.02, 0.02), rough=0.7, metal=0))
    return made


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
                if name == 'evo': red = rear and avg is not None and not (c[:, 2].mean() < 0.72)
                p['role'] = ('taillight' if red else 'reverse') if rear else 'headlight'
                if rear and red and avg[1] > 0.3: buf[:, :3] = RED; p.data.color_attributes['Col'].data.foreach_set('color', buf.ravel())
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
                        tag(p, 'solid', 'wheel', dict(color=(0.07, 0.065, 0.055), rough=0.24, metal=1.0))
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
    rim = max(np.hypot(coords(o)[:, 1], coords(o)[:, 2]).max() for o in hub); rim = min(rim, r * 0.80)
    log('tyre x', {k_: (round(float(v[0]), 3), round(float(width[k_]), 3)) for k_, v in centre.items()}, 'body half', round(float(max(np.abs(coords(o)[:, 0]).max() for o in body if o['role'] == 'paint')), 3))
    log('tyre', round(float(r), 3), 'rim', round(float(rim), 3), 'half width', round(float(half), 3), 'hub reaches', round(float(max(coords(o)[:, 0].max() for o in hub)), 3))
    for o in old: bpy.data.objects.remove(o)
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
            tag(o, 'solid', 'body', dict(weight=0.4, far=False, **(CLOTH if seat else dict(color=(0.028, 0.028, 0.032), rough=0.75, metal=0))))
            o.data.transform(Matrix.Translation((dx, dy, dz)) @ Matrix.Diagonal((sx, sy, sz, 1))); weld(o); body.append(o)
    if cfg.get('driver'): body += driver(cfg['driver'])
    if cfg.get('cooler'): body += intercooler(cfg['cooler'])
    # Bulkheads: nothing should be visible through a bumper opening but darkness.
    skin = np.concatenate([coords(o) for o in body if o['role'] == 'paint']); front, back = skin[:, 1].min(), skin[:, 1].max()
    inner = float(centre['FL'][0]) - float(width['RL']) - 0.05
    for y0, y1, z0, z1 in ((front + 0.24, yf_ + 0.50, 0.19, 0.54), (yf_ + 0.3, yr_ - 0.2, 0.17, 0.22), (yr_ - 0.42, back - 0.24, 0.24, 0.56)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, (y0 + y1) / 2, (z0 + z1) / 2)); o = bpy.context.object
        o.scale = (inner * 2, y1 - y0, z1 - z0); only([o]); bpy.ops.object.transform_apply(); tag(o, 'solid', 'body', dict(color=(0.004, 0.004, 0.005), rough=0.95, metal=0)); body.append(o)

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
            p = role_pts(role, side, rear)
            if p is not None: marks.append(empty(f'{node}_{s}', [float(v) for v in p]))
    allp = np.concatenate([coords(o) for o in body]); lo, hi = allp.min(0), allp.max(0)
    pipes = [coords(o) for o in body if o['exhaust']]
    if pipes:
        p = np.concatenate(pipes); p = p[(p[:, 2] < 0.45) & (p[:, 1] > hi[1] - 0.55)]
        if len(p):
            tip = p[p[:, 1] > p[:, 1].max() - 0.04]; tl, th = tip.min(0), tip.max(0)
            xs = [(tl[0] * 3 + th[0]) / 4, (tl[0] + th[0] * 3) / 4] if th[0] - tl[0] > 0.13 else [(tl[0] + th[0]) / 2] * 2
            for i, x in enumerate(xs): marks.append(empty(f'exhaust_{i}', (float(x), float(th[1]), float((tl[2] + th[2]) / 2))))
    if not any(m.name.startswith('exhaust') for m in marks):
        for i, x in enumerate((0.42, 0.50)): marks.append(empty(f'exhaust_{i}', (x, float(hi[1]) - 0.04, 0.27)))
    marks.append(empty('plate', (cfg['plate'][0], float(hi[1]), cfg['plate'][1])))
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
        if o.get('native'): o['shaded'] = False; weld(o)
    w1s = copies(small(wheel, 0.003))
    b2 = copies(small([o for o in body if o['far']], 0.03)); w2s = []
    for o in b2:
        if o.get('native'): o['shaded'] = False; weld(o)
    for q in ('FL', 'FR', 'RL', 'RR'):
        for o in copies(small(wheel, 0.02)) + [tyre(14)]:
            if 'R' == q[1]: o.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
            o.data.transform(Matrix.Translation([float(v) for v in centre[q]])); w2s.append(o)
    finish(body, 'LOD0_body', l0, True, False)
    decimate(wheel, w0 - 1400); finish(wheel + [tyre(52)], 'LOD0_wheel', 1e9, False, False)
    if caliper: finish(caliper, 'LOD0_caliper', max(700, w0 // 5), False, False)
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
