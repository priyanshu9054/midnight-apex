"""Sculpts the spectators and the flag starter.

    blender -b --python art/scripts/build_crowd.py -- public/models/crowd.glb

Each figure is a set of tapered, slightly squashed limbs fused by a voxel remesh,
smoothed, creased with a little cloth noise and reduced to a game budget, with the
sculpt's normals kept. Garments are separate pieces, so hems stay crisp.

Nodes: <pose>_LOD0, <pose>_LOD1. Vertex colour `Col`: red is the garment index / 8
(0 skin, 1 top, 2 bottom, 3 hair, 4 shoes, 5 phone, 6 phone screen, 7 trim),
green is occlusion. Figures face +Z in glTF with their feet on the ground.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

OUT = sys.argv[sys.argv.index('--') + 1]
SKIN, TOP, BOTTOM, HAIR, SHOES, PHONE, SCREEN, TRIM = range(8)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def V(x, f, z):
    """Side, forward, up in metres."""
    return Vector((x, -f, z))


def ball(bm, at, radii, turn=None, seg=20):
    m = Matrix.Translation(at) @ (turn or Matrix()) @ Matrix.Diagonal((*radii, 1))
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2 + 2, radius=1, matrix=m)


def limb(bm, a, b, ra, rb, flat=1.0):
    """A tapered capsule. `flat` squashes it front to back."""
    d = b - a
    q = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    steps = max(3, int(d.length / .03))
    squash = Matrix.Diagonal((1, flat, 1, 1))
    for i in range(steps + 1):
        t = i / steps
        r = ra + (rb - ra) * t
        m = Matrix.Translation(a.lerp(b, t)) @ squash @ q
        bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=r, matrix=m)


def cube(bm, at, size, turn=None):
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at) @ (turn or Matrix()) @ Matrix.Diagonal((*size, 1)))


class Figure:
    def __init__(self, name):
        self.name = name
        self.parts = []

    def piece(self, region, build, voxel=.012, smooth=6, cloth=0.0, tris=300, raw=False):
        bm = bmesh.new()
        build(bm)
        me = bpy.data.meshes.new(f'{self.name}_{region}')
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(me.name, me)
        scene.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        if not raw:
            r = o.modifiers.new('fuse', 'REMESH')
            r.mode, r.voxel_size, r.use_smooth_shade = 'VOXEL', voxel, True
            s = o.modifiers.new('soften', 'SMOOTH')
            s.factor, s.iterations = .6, smooth
            bpy.ops.object.modifier_apply(modifier='fuse')
            bpy.ops.object.modifier_apply(modifier='soften')
            if cloth:
                me = o.data
                normals = [v.normal.copy() for v in me.vertices]
                for v, n in zip(me.vertices, normals):
                    p = v.co
                    # Folds run round the limbs and gather towards the joints.
                    w = noise.noise(Vector((p.x * 9, p.y * 9, p.z * 23))) + .5 * noise.noise(Vector((p.x * 21, p.y * 21, p.z * 44)))
                    v.co = p + n * w * cloth
                me.update()
        self.parts.append((region, o, tris, raw))
        return o


def build(name, female=False, pose=None, hair='short', hood=False, sleeves='short', legs='jeans', phone=None, height=1.76, cap=False, flagless=True):
    """`pose` maps joint names to (side, forward, up); left is +x."""
    k = height / 1.76
    j = dict(
        pelvis=(0, 0, .96), waist=(0, .01, 1.10), chest=(0, .01, 1.30), neck=(0, -.005, 1.475), head=(0, .025, 1.625),
        shL=(.185, 0, 1.425), elL=(.25, -.02, 1.15), haL=(.24, .10, .92),
        shR=(-.185, 0, 1.425), elR=(-.25, -.02, 1.15), haR=(-.24, .10, .92),
        hipL=(.092, 0, .93), knL=(.115, .03, .50), anL=(.13, -.02, .09),
        hipR=(-.092, 0, .93), knR=(-.115, .03, .50), anR=(-.13, -.02, .09),
    )
    j.update(pose or {})
    p = {n: V(*c) * k for n, c in j.items()}
    slim = .86 if female else 1.0
    f = Figure(name)

    def skin(bm):
        h, n = p['head'], p['neck']
        limb(bm, n - Vector((0, 0, .05)) * k, h - Vector((0, 0, .05)) * k, .056 * slim * k, .050 * slim * k)
        ball(bm, h + V(0, -.012, .028) * k, Vector((.076, .094, .098)) * k)              # skull
        ball(bm, h + V(0, .022, -.032) * k, Vector((.060, .068, .082)) * k)              # face
        ball(bm, h + V(0, .046, -.082) * k, Vector((.034, .034, .030)) * k)              # chin
        ball(bm, h + V(0, .098, -.022) * k, Vector((.013, .022, .026)) * k)              # nose
        ball(bm, h + V(0, .074, .024) * k, Vector((.050, .022, .012)) * k)               # brow
        for s in (1, -1):
            ball(bm, h + V(.078 * s, -.006, -.012) * k, Vector((.012, .022, .032)) * k)  # ear
            side = 'L' if s > 0 else 'R'
            e, w = p['el' + side], p['ha' + side]
            if sleeves == 'short':
                limb(bm, p['sh' + side].lerp(e, .45), e, .044 * slim * k, .038 * slim * k)
            start = e if sleeves == 'short' else e.lerp(w, .78)
            limb(bm, start, w, .039 * slim * k if sleeves == 'short' else .029 * k, .026 * slim * k)
            d = (w - e).normalized()
            limb(bm, w, w + d * .085 * k, .031 * slim * k, .026 * slim * k, .78)          # palm
            limb(bm, w + d * .085 * k, w + d * .15 * k + V(0, .02, 0) * k, .021 * k, .013 * k)
            limb(bm, w + d * .03 * k, w + d * .08 * k + V(-.035 * s, .02, 0) * k, .015 * k, .011 * k)
        if legs == 'shorts':
            for side in 'LR':
                limb(bm, p['hip' + side].lerp(p['kn' + side], .35), p['kn' + side], .068 * slim * k, .049 * slim * k)
                limb(bm, p['kn' + side], p['an' + side], .050 * slim * k, .036 * slim * k)
    f.piece(SKIN, skin, voxel=.0095, smooth=4, tris=460)

    def top(bm):
        w = .98 if female else 1.12
        limb(bm, p['waist'] - V(0, 0, .07) * k, p['chest'], .118 * w * k * slim, .150 * w * k, .74)
        limb(bm, p['chest'], p['neck'] - V(0, 0, .055) * k, .150 * w * k, .088 * k, .74)
        for s, side in ((1, 'L'), (-1, 'R')):
            sh, e, h = p['sh' + side], p['el' + side], p['ha' + side]
            limb(bm, p['chest'] + V(.075 * s, 0, .06) * k, sh, .098 * k * slim, .068 * slim * k, .86)
            if female:
                ball(bm, p['chest'] + V(.062 * s, .070, .012) * k, Vector((.060, .050, .058)) * k)
            if sleeves == 'short':
                limb(bm, sh, sh.lerp(e, .62), .068 * slim * k, .061 * slim * k)
            else:
                limb(bm, sh, e, .069 * slim * k, .056 * slim * k)
                limb(bm, e, e.lerp(h, .88), .056 * slim * k, .043 * slim * k)
        if hood:
            if hood == 'up':
                h = p['head']
                ball(bm, h + V(0, -.028, .022) * k, Vector((.108, .110, .135)) * k)
            else:
                for a in range(9):
                    t = math.radians(-20 + a * 27.5)
                    ball(bm, p['neck'] + V(math.cos(t) * .092, -math.sin(t) * .082 - .01, .0) * k, Vector((.036, .036, .034)) * k)
    f.piece(TOP, top, smooth=7, cloth=.0052, tris=430)

    if hood == 'up':
        # Hollow the hood so the face shows.
        o = f.parts[-1][1]
        bm = bmesh.new()
        bm.from_mesh(o.data)
        h = p['head']
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < h.y - .048 * k and abs(v.co.x) < .070 * k and -.115 * k < v.co.z - h.z < .092 * k], context='VERTS')
        bm.to_mesh(o.data)
        bm.free()

    def bottom(bm):
        limb(bm, p['waist'] - V(0, 0, .10) * k, p['pelvis'], .124 * slim * k, .142 * k, .80)
        for s, side in ((1, 'L'), (-1, 'R')):
            hip, kn, an = p['hip' + side], p['kn' + side], p['an' + side]
            if legs == 'shorts':
                limb(bm, hip, hip.lerp(kn, .36), .092 * k, .086 * k)
            else:
                loose = 1.0 if legs == 'jeans' else .86
                limb(bm, hip, kn, .090 * k * (slim + 1) / 2, .061 * loose * k)
                limb(bm, kn, an + V(0, 0, .03) * k, .060 * loose * k, .053 * loose * k)
    f.piece(BOTTOM, bottom, smooth=6, cloth=.0045, tris=330)

    def shoes(bm):
        for side in 'LR':
            a = p['an' + side]
            limb(bm, a + V(0, -.035, -.045) * k, a + V(0, .13, -.058) * k, .046 * k, .038 * k, 1)
            limb(bm, a, a + V(0, 0, .02 if legs != 'shorts' else .15) * k, .046 * k, .049 * k)
    f.piece(SHOES, shoes, smooth=3, tris=130)

    def locks(bm):
        h = p['head']
        if cap:
            ball(bm, h + V(0, -.012, .052) * k, Vector((.092, .106, .080)) * k)
            cube(bm, h + V(0, .115, .048) * k, Vector((.135, .115, .014)) * k)
            return
        ball(bm, h + V(0, -.028, .046) * k, Vector((.090, .100, .092)) * k)
        ball(bm, h + V(0, .040, .098) * k, Vector((.066, .052, .030)) * k)
        for s in (1, -1):
            ball(bm, h + V(.070 * s, -.020, .008) * k, Vector((.024, .046, .056)) * k)
        if hair == 'long':
            for i in range(10):
                t = i / 9
                ball(bm, h + V(0, -.066 - .030 * math.sin(t * 3), .04 - .33 * t) * k, Vector((.096 - .022 * t, .040, .052)) * k)
            for s in (1, -1):
                for i in range(6):
                    ball(bm, h + V(.078 * s, -.030, .01 - .045 * i) * k, Vector((.020, .030, .036)) * k)
        elif hair == 'pony':
            for i in range(8):
                t = i / 7
                ball(bm, h + V(0, -.115 - .045 * math.sin(t * 2.6), .055 - .24 * t) * k, Vector((.030 - .012 * t,) * 2 + (.036,)) * k)
        elif hair == 'messy':
            for i in range(16):
                a = i * 2.4
                ball(bm, h + V(math.cos(a) * .058, math.sin(a) * .060 - .01, .112 + .016 * math.sin(i * 1.7)) * k, Vector((.024, .024, .030)) * k)
    if hood != 'up':
        f.piece(HAIR, locks, voxel=.0095, smooth=3, cloth=.004, tris=230 if hair != 'long' else 300)

    if phone:
        hands = [p['ha' + s] + (p['ha' + s] - p['el' + s]).normalized() * .105 * k for s in phone]
        at = sum(hands, Vector()) / len(hands) + V(0, .012, .03) * k
        wide = len(phone) == 2
        size = Vector((.150, .010, .074)) if wide else Vector((.074, .010, .150))
        f.piece(PHONE, lambda bm: cube(bm, at, size), raw=True)
        # The screen faces its owner; the lens lamp faces the road.
        f.piece(SCREEN, lambda bm: (cube(bm, at + V(0, -.0065, 0), Vector((size.x * .9, .002, size.z * .92))),
                                    cube(bm, at + V(size.x * .3, .0065, size.z * .34), Vector((.012, .003, .012)))), raw=True)
    return f


UP_PHONE = dict(elR=(-.27, .20, 1.50), haR=(-.17, .30, 1.78))
figures = [
    build('filmHigh', pose=dict(UP_PHONE), phone='R', hair='messy'),
    build('filmTwo', pose=dict(elL=(.25, .20, 1.24), haL=(.085, .36, 1.50), elR=(-.25, .20, 1.24), haR=(-.085, .36, 1.50)), phone='LR', sleeves='long', hood='down', height=1.80),
    build('cheer', pose=dict(elL=(.36, .04, 1.62), haL=(.30, .08, 1.90), elR=(-.38, .02, 1.58), haR=(-.36, .10, 1.86), head=(0, .035, 1.635)), hair='short', height=1.78),
    build('fist', pose=dict(elR=(-.33, .08, 1.62), haR=(-.24, .12, 1.90), elL=(.27, .02, 1.16), haL=(.20, .22, 1.08), chest=(.015, .02, 1.30)), cap=True, height=1.74),
    build('crossed', pose=dict(elL=(.25, .10, 1.17), haL=(-.09, .20, 1.22), elR=(-.25, .10, 1.16), haR=(.09, .22, 1.16), knL=(.13, .06, .50)), sleeves='long', cap=True, height=1.83),
    build('clap', pose=dict(elL=(.27, .14, 1.20), haL=(.055, .33, 1.33), elR=(-.27, .14, 1.20), haR=(-.055, .33, 1.33)), hair='messy', height=1.72),
    build('hooded', pose=dict(elL=(.28, -.04, 1.17), haL=(.13, .13, 1.03), elR=(-.28, -.04, 1.17), haR=(-.13, .13, 1.03), head=(0, .05, 1.615)), hood='up', sleeves='long', height=1.79),
    build('womanFilm', True, pose=dict(elR=(-.24, .20, 1.44), haR=(-.13, .30, 1.70), elL=(.23, .02, 1.17), haL=(.17, .16, 1.04), pelvis=(.02, 0, .96)), phone='R', hair='long', legs='slim', height=1.66),
    build('womanCheer', True, pose=dict(elL=(.30, .05, 1.64), haL=(.24, .10, 1.91), elR=(-.31, .03, 1.62), haR=(-.28, .08, 1.89), pelvis=(-.02, 0, .96)), hair='long', sleeves='long', legs='slim', height=1.67),
    build('womanWatch', True, pose=dict(elL=(.33, -.03, 1.20), haL=(.16, .04, 1.05), elR=(-.23, .06, 1.17), haR=(-.10, .24, 1.33), pelvis=(.025, 0, .96), knR=(-.12, .07, .5)), hair='pony', legs='slim', hood='down', sleeves='long', height=1.65),
    build('starter', True, pose=dict(elL=(.34, .03, 1.66), haL=(.42, .04, 1.94), elR=(-.34, .03, 1.66), haR=(-.42, .04, 1.94),
                                     knL=(.12, .02, .5), anL=(.15, -.02, .09), anR=(-.15, -.02, .09)), hair='long', legs='shorts', sleeves='long', height=1.74),
]


def select(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def finish(fig, level):
    """Reduce every piece, keep the sculpt's shading, and join them."""
    made = []
    share = 1.0 if level == 0 else .24
    for region, source, tris, raw in fig.parts:
        if level == 1 and region == PHONE:
            continue
        o = source.copy()
        o.data = source.data.copy()
        scene.collection.objects.link(o)
        select(o)
        o.data.polygons.foreach_set('use_smooth', [not raw] * len(o.data.polygons))
        if not raw:
            count = sum(len(q.vertices) - 2 for q in o.data.polygons)
            d = o.modifiers.new('reduce', 'DECIMATE')
            d.ratio = min(1, tris * share / count)
            bpy.ops.object.modifier_apply(modifier='reduce')
            t = o.modifiers.new('shade', 'DATA_TRANSFER')
            t.object, t.use_loop_data, t.data_types_loops, t.loop_mapping = source, True, {'CUSTOM_NORMAL'}, 'POLYINTERP_NEAREST'
            bpy.ops.object.modifier_apply(modifier='shade')
        col = o.data.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
        for c in col.data:
            c.color_srgb = ((region + .5) / 8, 1, 0, 1)
        made.append(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in made:
        o.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = f'{fig.name}_LOD{level}'
    return o


def occlude(o, tree_from):
    """Cheap hemisphere occlusion: how much of the sky each vertex can see past the figure itself."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(tree_from, bpy.context.evaluated_depsgraph_get())
    rays = []
    for i in range(28):
        z = 1 - (i + .5) / 28
        a = i * 2.39996
        r = math.sqrt(1 - z * z)
        rays.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    col = o.data.color_attributes['Col']
    for v in o.data.vertices:
        n = v.normal
        q = Vector((0, 0, 1)).rotation_difference(n)
        free = 0
        for d in rays:
            w = q @ d
            if tree.ray_cast(v.co + n * .012, w, .5)[0] is None:
                free += .55 + .45 * max(0, w.z)
        c = col.data[v.index].color_srgb
        col.data[v.index].color_srgb = (c[0], min(1, free / 28 * 1.35), 0, 1)


mat = bpy.data.materials.new('crowd')
mat.use_nodes = True
out = []
for fig in figures:
    full = finish(fig, 0)
    small = finish(fig, 1)
    bpy.context.view_layer.update()
    for o in (full, small):
        occlude(o, full)
        o.data.materials.clear()
        o.data.materials.append(mat)
        o.data.color_attributes.active_color = o.data.color_attributes['Col']
        o.data.color_attributes.render_color_index = o.data.color_attributes.find('Col')
        out.append(o)
    print('FIGURE', fig.name, *(sum(len(q.vertices) - 2 for q in o.data.polygons) for o in (full, small)))

bpy.ops.object.select_all(action='DESELECT')
for o in out:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_materials='NONE',
                          export_vertex_color='NAME', export_vertex_color_name='Col', export_texcoords=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
