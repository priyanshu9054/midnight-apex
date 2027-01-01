"""
Builds the Midnight Apex hero car in Blender and exports it to
public/models/car.glb.

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python art/scripts/build_car.py -- [--preview] [--no-bake]

The car is an original late-1990s Japanese widebody GT coupe. See
body_profile.py for the shape and the note on references.
"""
import os
import sys
import math
import bpy
import bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.dont_write_bytecode = True
sys.path.insert(0, HERE)

import coachwork
import carlib as C  # noqa: E402
import body_profile as P  # noqa: E402
import car_wheel  # noqa: E402
import car_details as D  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = '--preview' in ARGS

# ---------------------------------------------------------------------------
# materials
# ---------------------------------------------------------------------------

def principled(name, base, metallic=0.0, roughness=0.5, **kw):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']

    def put(key, value):
        if key in bsdf.inputs:
            bsdf.inputs[key].default_value = value

    put('Base Color', (*base, 1.0))
    put('Metallic', metallic)
    put('Roughness', roughness)
    for key, value in kw.items():
        put(key.replace('_', ' ').title().replace('Ior', 'IOR'), value)
    return mat


def build_materials():
    """The eight named materials the game's garage and loader expect.

    None of them has lighting baked into the base colour: `paint` in
    particular has to stay recolourable.
    """
    mats = {}
    # Bayside blue metallic, linear RGB.
    mats['paint'] = principled('paint', (.012, .087, .49), metallic=.56, roughness=.23)
    bsdf = mats['paint'].node_tree.nodes['Principled BSDF']
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = 1.0
        bsdf.inputs['Coat Roughness'].default_value = 0.04

    # Tinted, not black: a near-zero base colour with transmission renders as
    # a solid dark canopy once it is in the engine.
    mats['glass'] = principled('glass', (0.13, 0.16, 0.21), metallic=0.0, roughness=0.06)
    gb = mats['glass'].node_tree.nodes['Principled BSDF']
    if 'Transmission Weight' in gb.inputs:
        gb.inputs['Transmission Weight'].default_value = 0.42
    if 'IOR' in gb.inputs:
        gb.inputs['IOR'].default_value = 1.45
    mats['glass'].blend_method = 'BLEND' if hasattr(mats['glass'], 'blend_method') else None

    mats['carbon'] = principled('carbon', (0.035, 0.038, 0.045), metallic=0.45, roughness=0.34)
    mats['rubber'] = principled('rubber', (0.022, 0.024, 0.028), metallic=0.0, roughness=0.72)
    mats['rim'] = principled('rim', (0.52, 0.55, 0.60), metallic=0.85, roughness=0.26)
    mats['interior'] = principled('interior', (0.018, 0.02, 0.026), metallic=0.0, roughness=0.8)

    head = principled('headlight', (0.92, 0.96, 1.0), metallic=0.0, roughness=0.05)
    hb = head.node_tree.nodes['Principled BSDF']
    hb.inputs['Emission Color'].default_value = (0.78, 0.88, 1.0, 1.0)
    hb.inputs['Emission Strength'].default_value = 4.0
    mats['headlight'] = head

    tail = principled('taillight', (0.30, 0.02, 0.04), metallic=0.0, roughness=0.18)
    tb = tail.node_tree.nodes['Principled BSDF']
    tb.inputs['Emission Color'].default_value = (1.0, 0.007, 0.013, 1.0)
    tb.inputs['Emission Strength'].default_value = 1.6
    mats['taillight'] = tail

    mats['chrome'] = principled('chrome', (0.58, 0.60, 0.64), metallic=1.0, roughness=0.14)
    mats['caliper'] = principled('caliper', (0.42, 0.035, 0.055), metallic=0.25, roughness=0.36)
    mats['blue'] = principled('blue', (.009,.049,.26), .42, .21)
    mats['ruby'] = principled('ruby', (.32,.004,.008), .28, .17)
    mats['amber'] = principled('amber', (.92,.19,.008), .3, .22)
    mats['reverse'] = principled('reverse', (.47,.48,.54), .4, .21)
    return mats


def assign(obj, materials, names):
    obj.data.materials.clear()
    for n in names:
        obj.data.materials.append(materials[n])


# ---------------------------------------------------------------------------
# body shell
# ---------------------------------------------------------------------------

def report_materials(obj):
    counts = {}
    for poly in obj.data.polygons:
        idx = poly.material_index
        name = obj.data.materials[idx].name if idx < len(obj.data.materials) else f'?{idx}'
        counts[name] = counts.get(name, 0) + 1
    total = sum(counts.values())
    print('  material split:')
    for name, n in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f'    {name:<12} {n:>7} faces  {100*n/total:5.1f}%')


def place_wheels(master):
    """Four wheels, each a node named exactly as the game loader expects, with
    its origin at the wheel centre and the axle along local X."""
    layout = {
        'wheel_FL': (-P.HALF_TRACK, P.FRONT_AXLE_Z),
        'wheel_FR': (P.HALF_TRACK, P.FRONT_AXLE_Z),
        'wheel_RL': (-P.HALF_TRACK, P.REAR_AXLE_Z),
        'wheel_RR': (P.HALF_TRACK, P.REAR_AXLE_Z),
    }
    out = []
    for name, (x, z) in layout.items():
        # The master is built for the right-hand side; the left pair is
        # mirrored so the rim dish faces outboard on both sides.
        w = C.duplicate(master, name, mirror_x=(x < 0))
        # The master is modelled around the origin with its axle on X, so the
        # object origin is already the wheel centre: just place it.
        w.location = C.to_blender(x, P.WHEEL_RADIUS, z)
        out.append(w)
    bpy.data.objects.remove(master, do_unlink=True)
    return out


def unwrap(obj):
    """UV unwrap so the mesh is a valid, texturable glTF asset."""
    C.select_only(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    try:
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004)
    except RuntimeError as err:
        print(f'  ! unwrap failed on {obj.name}: {err}')
    bpy.ops.object.mode_set(mode='OBJECT')


def make_lod(source, name, ratio):
    lod = C.duplicate(source, name)
    m = lod.modifiers.new('decimate', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = ratio
    C.apply_modifiers(lod)
    return lod


def export_glb(body, wheels, markers, path, draco=True):
    """Write the game-ready GLB.

    Node names and the wheel pivots are the contract src/car/CarVisual.ts
    relies on, so they are asserted before writing rather than hoped for.
    """
    expected = {'body', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR',
                'exhaust_L', 'exhaust_R', 'headlight_L', 'headlight_R', 'underglow'}
    present = {o.name for o in [body] + wheels + markers}
    missing = expected - present
    if missing:
        raise SystemExit(f'refusing to export: missing nodes {sorted(missing)}')

    # Parent the markers to the body so they travel with the chassis attitude.
    for m in markers:
        m.parent = body
        m.matrix_parent_inverse = body.matrix_world.inverted()

    bpy.ops.object.select_all(action='DESELECT')
    for o in [body] + wheels + markers:
        o.select_set(True)
    bpy.context.view_layer.objects.active = body

    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_draco_mesh_compression_enable=draco,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )
    size = os.path.getsize(path)
    print(f'  exported {path} ({size / 1024 / 1024:.2f} MB, draco={draco})')
    return size


# ---------------------------------------------------------------------------
# preview rendering
# ---------------------------------------------------------------------------

def setup_preview_world():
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
    scene.cycles.samples = int(os.environ.get('PREVIEW_SAMPLES', '40'))
    scene.cycles.use_denoising = True
    scene.render.film_transparent = False
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 900
    scene.view_settings.view_transform = 'AgX' if 'AgX' in [
        t.name for t in scene.view_settings.bl_rna.properties['view_transform'].enum_items
    ] else 'AgX'

    world = bpy.data.worlds.new('preview')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.035, 0.04, 0.055, 1.0)
    bg.inputs[1].default_value = 1.0
    scene.world = world

    # Ground so the car has something to sit on and cast onto.
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.name = 'preview_ground'
    gm = principled('preview_ground', (0.045, 0.048, 0.055), roughness=0.35)
    ground.data.materials.append(gm)

    def area(loc, rot, size, energy, colour):
        bpy.ops.object.light_add(type='AREA', location=loc, rotation=rot)
        li = bpy.context.active_object
        li.data.size = size
        li.data.energy = energy
        li.data.color = colour
        return li

    area((4.5, -5.0, 4.2), (math.radians(52), 0, math.radians(42)), 6, 850, (1.0, 0.95, 0.9))
    area((-5.5, -2.0, 3.0), (math.radians(64), 0, math.radians(-62)), 5, 700, (0.45, 0.75, 1.0))
    area((0.0, 6.5, 3.2), (math.radians(-67), 0, 0), 5, 520, (1.0, 0.84, 0.68))
    area((0.0, 0.0, 7.0), (0, 0, 0), 9, 300, (0.8, 0.85, 1.0))


def clay_override():
    """Matte grey on everything, so form is judged by shape and not by the
    way a glossy white paint hides every crease it has."""
    clay = principled('clay_preview', (0.42, 0.43, 0.46), metallic=0.0, roughness=0.62)
    for obj in bpy.data.objects:
        if obj.type != 'MESH' or obj.name == 'preview_ground':
            continue
        obj.data.materials.clear()
        obj.data.materials.append(clay)


def render_views(tag):
    out_dir = os.path.join(ROOT, 'art', 'preview')
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene

    bpy.ops.object.camera_add(location=(0, 0, 0))
    cam = bpy.context.active_object
    cam.data.lens = 70
    scene.camera = cam

    import mathutils
    # Framing is chosen so the whole car fits with a little air around it:
    # a cropped render is useless for judging proportion.
    views = {
        # Blender +Y is the car's TAIL (game +Z forward maps to Blender -Y),
        # so the front views sit on negative Y.
        'front34': ((5.4, -6.9, 2.05), (0, 0.05, 0.70), 55),
        'rear34': ((-5.2, 7.1, 2.15), (0, -0.05, 0.74), 55),
        'side': ((11.2, 0.0, 0.98), (0, 0.0, 0.72), 55),
        'front': ((0.0, -9.6, 1.05), (0, 0, 0.70), 68),
        'rear': ((0.0, 9.6, 1.15), (0, 0, 0.74), 68),
        'top': ((0.05, 0.0, 12.0), (0, 0, 0.6), 55),
        'wheel': ((2.45, -2.15, 0.62), (1.02, -1.32, 0.34), 62),
    }
    only = [a.split('=', 1)[1] for a in ARGS if a.startswith('--views=')]
    if only:
        wanted = set(only[0].split(','))
        views = {k: v for k, v in views.items() if k in wanted}
    ortho = {'side': 5.6, 'front': 3.0, 'rear': 3.0, 'top': 5.6}
    for name, (loc, target, lens) in views.items():
        cam.location = loc
        cam.data.lens = lens
        # Flat views go orthographic: perspective bulges the silhouette and
        # makes it impossible to see whether a body line is actually straight.
        if name in ortho and '--ortho' in ARGS:
            cam.data.type = 'ORTHO'
            cam.data.ortho_scale = ortho[name]
        else:
            cam.data.type = 'PERSP'
        d = mathutils.Vector(target) - mathutils.Vector(loc)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out_dir, f'{tag}-{name}.png')
        bpy.ops.render.render(write_still=True)
        print(f'  rendered {tag}-{name}')


# ---------------------------------------------------------------------------

def main():
    C.clear_scene()
    materials = build_materials()

    shell = coachwork.shell(materials)
    parts = [shell, coachwork.canopy(materials)]
    if '--blockout' not in ARGS:
        parts.extend(coachwork.trim(shell, materials))
        parts.extend(D.build_interior(materials))
    body = C.join(parts, 'body')
    coachwork.fit_ends(body)
    C.shade_smooth(body, 30)
    print('building wheels...')
    master = car_wheel.build_wheel(materials)
    print(f'  one wheel: {C.tri_count(master)} tris')
    wheels = place_wheels(master)
    print(f'  placed {len(wheels)} wheels')
    for marker in D.build_markers():
        x, depth, height = marker.location
        marker.location = C.to_blender(*coachwork.fit_point(x, height, -depth))

    if '--blockout' not in ARGS:
        unwrap(body)
        for w in wheels:
            unwrap(w)
        markers = [o for o in bpy.data.objects if o.type == 'EMPTY']
        if '--no-export' not in ARGS:
            export_glb(body, wheels, markers, os.path.join(ROOT, 'public', 'models', 'car.glb'))
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'art', 'car.blend'))

    if PREVIEW:
        setup_preview_world()
        if '--clay' in ARGS:
            clay_override()
        render_views(os.environ.get('PREVIEW_TAG', 'stage1'))

    report_materials(body)

    total = C.tri_count(body) + sum(C.tri_count(w) for w in wheels)
    print(f'  LOD0 total: {total} tris (body {C.tri_count(body)}, '
          f'wheel {C.tri_count(wheels[0])} x4)')


main()
