"""
Stage A - proportions.

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python art/scripts/hero/stage_a.py

Draws the side, top, front and rear profile curves at the exact size, places
four wheel cylinders, and builds a low-poly quad cage around them. No detail,
no materials beyond clay. Renders the eight fixed views and saves
art/hero_car.blend.

Topology notes, because the old car got these wrong:
  * the cage is one half, mirrored with a live Mirror modifier
  * every face on the curved surface is a quad
  * the nose and tail are closed with a quad ladder, not a triangle fan. The
    fan is what produced the fan-shaped shading artefact on the old car's
    rear: a dozen triangles meeting at one vertex gives that vertex a
    meaningless averaged normal and it smears across the whole panel.
"""
import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, 'art', 'scripts'))

import profiles as P  # noqa: E402
from carlib import catmull_rom, section_segmented  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
COLLECTION = 'HERO_CAR'


# ---------------------------------------------------------------------------
# scene plumbing
# ---------------------------------------------------------------------------

def fresh_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.objects,
                  bpy.data.curves, bpy.data.cameras, bpy.data.lights):
        for item in list(block):
            block.remove(item)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.length_unit = 'METERS'
    scene.unit_settings.scale_length = 1.0
    col = bpy.data.collections.new(COLLECTION)
    scene.collection.children.link(col)
    return col


def link(col, obj):
    for c in obj.users_collection:
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


# ---------------------------------------------------------------------------
# Stage A.1 - profile curves at the exact size
# ---------------------------------------------------------------------------

def sample_stations(count):
    """Interpolate the sparse control rows into `count` smooth stations."""
    ys = [c[0] for c in P.CONTROL]
    keys = [c[1] for c in P.CONTROL]
    n_keys = len(keys[0])
    out = []
    for i in range(count):
        t = i / (count - 1)
        y = catmull_rom(ys, t)
        section = []
        for k in range(n_keys):
            w = catmull_rom([kk[k][0] for kk in keys], t)
            h = catmull_rom([kk[k][1] for kk in keys], t)
            section.append((max(w, 0.0), h))
        out.append((y, section))
    return out


def poly_curve(col, name, points, closed=True):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = 0.006
    spline = curve.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for i, (x, y, z) in enumerate(points):
        spline.points[i].co = (x, y, z, 1.0)
    spline.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    return link(col, obj)


def build_profile_curves(col, stations):
    """Side, top, front and rear outlines, drawn at full size as guides."""
    # Side: the x = 0 silhouette, top line forward then bottom line back.
    top = [(0.0, y, sec[7][1]) for y, sec in stations]
    bottom = [(0.0, y, sec[0][1]) for y, sec in reversed(stations)]
    poly_curve(col, 'profile_side', top + bottom)

    # Top: the plan outline at the widest point of each station.
    widest = [max(sec, key=lambda k: k[0])[0] for _y, sec in stations]
    left = [(w, y, 0.0) for (y, _s), w in zip(stations, widest)]
    right = [(-w, y, 0.0) for (y, _s), w in reversed(list(zip(stations, widest)))]
    poly_curve(col, 'profile_top', left + right)

    # Front and rear: the end sections, mirrored into a closed outline.
    for name, index in (('profile_front', 0), ('profile_rear', len(stations) - 1)):
        y, sec = stations[index]
        pts, _segs = section_segmented(sec, [0.0] * 8, P.SEG_COUNTS)
        half = [(p.x, y, p.y) for p in pts]
        poly_curve(col, name, half + [(-x, yy, z) for x, yy, z in reversed(half[1:-1])])


# ---------------------------------------------------------------------------
# Stage A.2 - wheel cylinders
# ---------------------------------------------------------------------------

def build_wheels(col):
    """Four placeholder cylinders at the real axle positions and track.

    Facing -Y with +Z up, the car's left is +X, so FL and RL are on +X.
    """
    layout = {
        'cage_wheel_FL': (P.HALF_TRACK, P.FRONT_AXLE_Y),
        'cage_wheel_FR': (-P.HALF_TRACK, P.FRONT_AXLE_Y),
        'cage_wheel_RL': (P.HALF_TRACK, P.REAR_AXLE_Y),
        'cage_wheel_RR': (-P.HALF_TRACK, P.REAR_AXLE_Y),
    }
    made = []
    for name, (x, y) in layout.items():
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=32, radius=P.WHEEL_RADIUS, depth=P.TYRE_WIDTH,
            location=(x, y, P.WHEEL_RADIUS), rotation=(0, math.radians(90), 0))
        obj = bpy.context.active_object
        obj.name = name
        made.append(link(col, obj))
    return made


# ---------------------------------------------------------------------------
# Stage A.3 - the body cage
# ---------------------------------------------------------------------------

def build_cage(col, stations):
    """Half body as an all-quad grid, closed with ladders and mirrored."""
    rings = []
    for y, section in stations:
        pts, _segs = section_segmented(section, [0.0] * 8, P.SEG_COUNTS)
        rings.append([(p.x, y, p.y) for p in pts])

    n = len(rings[0])
    bm = bmesh.new()
    verts = [[bm.verts.new(p) for p in ring] for ring in rings]
    bm.verts.ensure_lookup_table()

    # Longitudinal quads.
    for s in range(len(rings) - 1):
        a, b = verts[s], verts[s + 1]
        for i in range(n - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))

    # End caps: a ladder from the section arc to a spine on the mirror plane.
    # Only the two faces that touch the centreline collapse to triangles, and
    # they sit on a flat end panel rather than on curved bodywork.
    for ring_index, flip in ((0, True), (len(rings) - 1, False)):
        arc = verts[ring_index]
        y = rings[ring_index][0][1]
        z0 = rings[ring_index][0][2]
        z1 = rings[ring_index][-1][2]
        inset = 0.035 * (1 if flip else -1)
        spine = [arc[0]]
        for j in range(1, n - 1):
            t = j / (n - 1)
            spine.append(bm.verts.new((0.0, y + inset, z0 + (z1 - z0) * t)))
        spine.append(arc[-1])
        for i in range(n - 1):
            quad = (arc[i], spine[i], spine[i + 1], arc[i + 1])
            unique = []
            for v in quad:
                if v not in unique:
                    unique.append(v)
            if len(unique) < 3:
                continue
            face = bm.faces.new(unique if flip else tuple(reversed(unique)))
            face.smooth = False

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('body_cage')
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new('body_cage', me)
    bpy.context.scene.collection.objects.link(obj)
    link(col, obj)

    # Scale is already 1; the brief asks for it applied before any bevel.
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    mirror = obj.modifiers.new('Mirror', 'MIRROR')
    mirror.use_axis = (True, False, False)
    mirror.use_clip = True
    mirror.use_mirror_merge = True
    mirror.merge_threshold = 0.0008
    return obj


def mesh_report(obj):
    me = obj.data
    tris = quads = ngons = 0
    for poly in me.polygons:
        k = len(poly.vertices)
        if k == 3:
            tris += 1
        elif k == 4:
            quads += 1
        else:
            ngons += 1
    bm = bmesh.new()
    bm.from_mesh(me)
    nonmanifold = sum(1 for e in bm.edges if len(e.link_faces) not in (1, 2))
    poles = sum(1 for v in bm.verts if len(v.link_edges) > 5)
    bm.free()
    return {'verts': len(me.vertices), 'quads': quads, 'tris': tris,
            'ngons': ngons, 'nonmanifold': nonmanifold, 'poles': poles}


# ---------------------------------------------------------------------------
# cameras and clay render
# ---------------------------------------------------------------------------

VIEWS = {
    'front':     ((0.0, -9.5, 0.72), (0, 0, 0.66), 70, 3.1),
    'rear':      ((0.0, 9.5, 0.78), (0, 0, 0.70), 70, 3.1),
    'side':      ((10.5, 0.0, 0.70), (0, 0, 0.66), 70, 5.6),
    'top':       ((0.0, 0.0, 11.0), (0, 0, 0.0), 70, 5.6),
    'front34':   ((4.6, -6.2, 1.95), (0, -0.1, 0.62), 55, None),
    'rear34':    ((-4.5, 6.4, 2.05), (0, 0.1, 0.66), 55, None),
    'wheelclose':((2.35, -2.45, 0.55), (0.80, -1.32, 0.33), 60, None),
    'chase':     ((0.0, 7.4, 2.45), (0, -1.0, 0.70), 60, None),
}


def setup_render(col):
    scene = bpy.context.scene
    try:
        bpy.ops.preferences.addon_enable(module='cycles')
    except Exception:
        pass
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = 'GPU'
    except Exception:
        scene.cycles.device = 'CPU'
    scene.cycles.samples = int(os.environ.get('SAMPLES', '40'))
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1500
    scene.render.resolution_y = 950
    scene.view_settings.view_transform = 'Standard'

    world = bpy.data.worlds.new('clay')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.055, 0.058, 0.066, 1)
    scene.world = world

    clay = bpy.data.materials.new('clay')
    clay.use_nodes = True
    bsdf = clay.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.44, 0.45, 0.47, 1)
    bsdf.inputs['Roughness'].default_value = 0.56
    bsdf.inputs['Metallic'].default_value = 0.0
    for obj in col.objects:
        if obj.type == 'MESH':
            obj.data.materials.clear()
            obj.data.materials.append(clay)

    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.name = 'clay_ground'
    gm = bpy.data.materials.new('clay_ground')
    gm.use_nodes = True
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.08, 0.085, 0.095, 1)
    gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.45
    ground.data.materials.append(gm)

    def area(loc, rot, size, energy, colour):
        bpy.ops.object.light_add(type='AREA', location=loc, rotation=rot)
        li = bpy.context.active_object
        li.data.size = size
        li.data.energy = energy
        li.data.color = colour
        return li

    area((5.0, -5.5, 5.0), (math.radians(48), 0, math.radians(42)), 7, 2600, (1, 0.97, 0.94))
    area((-6.0, -1.5, 3.4), (math.radians(66), 0, math.radians(-62)), 6, 1100, (0.78, 0.86, 1.0))
    area((0.0, 7.0, 3.6), (math.radians(116), 0, 0), 7, 1300, (1, 0.92, 0.86))
    area((0.0, 0.0, 8.0), (0, 0, 0), 10, 500, (0.9, 0.93, 1.0))


def render_views(tag):
    import mathutils
    out_dir = os.path.join(ROOT, 'art', 'preview', 'hero')
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    bpy.ops.object.camera_add(location=(0, 0, 0))
    cam = bpy.context.active_object
    scene.camera = cam

    only = [a.split('=', 1)[1].split(',') for a in ARGS if a.startswith('--views=')]
    wanted = set(only[0]) if only else set(VIEWS)

    for name, (loc, target, lens, ortho) in VIEWS.items():
        if name not in wanted:
            continue
        cam.location = loc
        cam.data.lens = lens
        if ortho:
            cam.data.type = 'ORTHO'
            cam.data.ortho_scale = ortho
        else:
            cam.data.type = 'PERSP'
        d = mathutils.Vector(target) - mathutils.Vector(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out_dir, f'{tag}-{name}.png')
        bpy.ops.render.render(write_still=True)
        print(f'  rendered {tag}-{name}')


def main():
    col = fresh_scene()
    stations = sample_stations(P.STATIONS)
    print(f'stations: {len(stations)}  '
          f'y {stations[0][0]:.2f} .. {stations[-1][0]:.2f}')

    build_profile_curves(col, stations)
    build_wheels(col)
    cage = build_cage(col, stations)

    r = mesh_report(cage)
    print(f'cage (half, pre-mirror): {r["verts"]} verts, {r["quads"]} quads, '
          f'{r["tris"]} tris, {r["ngons"]} n-gons, '
          f'{r["nonmanifold"]} non-manifold edges, {r["poles"]} poles>5')

    bb = [Vector(c) for c in cage.bound_box]
    print(f'cage half bounds: x {min(v.x for v in bb):.3f}..{max(v.x for v in bb):.3f}  '
          f'y {min(v.y for v in bb):.3f}..{max(v.y for v in bb):.3f}  '
          f'z {min(v.z for v in bb):.3f}..{max(v.z for v in bb):.3f}')

    blend = os.path.join(ROOT, 'art', 'hero_car.blend')
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    print(f'saved {blend}')

    if '--no-render' not in ARGS:
        setup_render(col)
        render_views(os.environ.get('TAG', 'stageA'))


main()
