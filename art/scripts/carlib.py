"""
Shared geometry helpers for the Midnight Apex hero car.

Nothing in here is specific to one panel: it is the profile maths, the lofting
and the Blender plumbing that build_car.py composes into a car.
"""
import math
import bmesh
import bpy
from mathutils import Vector


# --------------------------------------------------------------------------
# profile maths
# --------------------------------------------------------------------------

def fillet_polyline(keys, radii, arc_segments=10):
    """Round the corners of an open polyline.

    `keys` are the hard corner points of a cross-section; `radii` is the
    fillet radius at each one (ends are always sharp). A car section is mostly
    straight runs meeting at creases, so describing it this way and rounding
    afterwards gives crisp body lines that still catch a highlight — which is
    what a pure superellipse cannot do.
    """
    pts = [Vector(keys[0])]
    for i in range(1, len(keys) - 1):
        a = Vector(keys[i - 1])
        b = Vector(keys[i])
        c = Vector(keys[i + 1])
        r = radii[i]
        va = (a - b)
        vc = (c - b)
        la, lc = va.length, vc.length
        if r <= 1e-6 or la < 1e-6 or lc < 1e-6:
            pts.append(b)
            continue
        va /= la
        vc /= lc
        cosang = max(-0.9999, min(0.9999, va.dot(vc)))
        ang = math.acos(cosang)
        if ang < 1e-4 or abs(math.pi - ang) < 1e-4:
            pts.append(b)
            continue
        # Distance from the corner to each tangent point.
        t = r / math.tan(ang / 2)
        t = min(t, la * 0.48, lc * 0.48)
        r_eff = t * math.tan(ang / 2)
        pa = b + va * t
        pc = b + vc * t
        # Arc centre lies along the angle bisector.
        bisect = (va + vc)
        if bisect.length < 1e-6:
            pts.append(b)
            continue
        bisect.normalize()
        d = r_eff / math.sin(ang / 2)
        centre = b + bisect * d
        a0 = math.atan2((pa - centre).y, (pa - centre).x)
        a1 = math.atan2((pc - centre).y, (pc - centre).x)
        # Shortest sweep.
        da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        for s in range(arc_segments + 1):
            ta = a0 + da * (s / arc_segments)
            pts.append(centre + Vector((math.cos(ta), math.sin(ta))) * r_eff)
    pts.append(Vector(keys[-1]))
    return pts


def resample(points, n):
    """Resample a polyline to exactly n points at equal arc length."""
    lengths = [0.0]
    for i in range(1, len(points)):
        lengths.append(lengths[-1] + (points[i] - points[i - 1]).length)
    total = lengths[-1]
    if total < 1e-9:
        return [points[0].copy() for _ in range(n)]
    out = []
    j = 0
    for i in range(n):
        target = total * i / (n - 1)
        while j < len(lengths) - 2 and lengths[j + 1] < target:
            j += 1
        span = lengths[j + 1] - lengths[j]
        t = 0.0 if span < 1e-9 else (target - lengths[j]) / span
        out.append(points[j].lerp(points[j + 1], t))
    return out


def section(keys, radii, n):
    """A half cross-section: filleted, then resampled to n points."""
    return resample(fillet_polyline(keys, radii), n)


def _arc(a, b, c, r, segments=10):
    """Fillet arc at corner b, plus the tangent points on each side."""
    va = (Vector(a) - Vector(b))
    vc = (Vector(c) - Vector(b))
    la, lc = va.length, vc.length
    if r <= 1e-6 or la < 1e-6 or lc < 1e-6:
        return Vector(b), Vector(b), []
    va /= la
    vc /= lc
    cosang = max(-0.9999, min(0.9999, va.dot(vc)))
    ang = math.acos(cosang)
    if ang < 1e-4 or abs(math.pi - ang) < 1e-4:
        return Vector(b), Vector(b), []
    t = min(r / math.tan(ang / 2), la * 0.48, lc * 0.48)
    r_eff = t * math.tan(ang / 2)
    pa = Vector(b) + va * t
    pc = Vector(b) + vc * t
    bisect = (va + vc)
    if bisect.length < 1e-6:
        return Vector(b), Vector(b), []
    bisect.normalize()
    centre = Vector(b) + bisect * (r_eff / math.sin(ang / 2))
    a0 = math.atan2((pa - centre).y, (pa - centre).x)
    a1 = math.atan2((pc - centre).y, (pc - centre).x)
    da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
    pts = [centre + Vector((math.cos(a0 + da * (s / segments)),
                            math.sin(a0 + da * (s / segments)))) * r_eff
           for s in range(segments + 1)]
    return pa, pc, pts


def section_segmented(keys, radii, counts):
    """Half cross-section with a fixed point budget per keyed segment.

    Resampling the whole outline by arc length would shift point indices from
    station to station, which makes it impossible to say "these faces are the
    side glass". Giving each segment a fixed count keeps the indices aligned
    all the way down the car, so creases, glass and roof can be addressed by
    index instead of guessed at from positions.

    Returns (points, segment_id_per_point).
    """
    n = len(keys)
    tangents = [None] * n
    arcs = [None] * n
    for i in range(1, n - 1):
        pa, pc, arc = _arc(keys[i - 1], keys[i], keys[i + 1], radii[i])
        tangents[i] = (pa, pc)
        arcs[i] = arc

    pts, segs = [], []
    for i in range(n - 1):
        start = Vector(keys[i]) if tangents[i] is None else tangents[i][1]
        end = Vector(keys[i + 1]) if tangents[i + 1] is None else tangents[i + 1][0]
        poly = []
        if i > 0 and arcs[i]:
            poly.extend(arcs[i])
        poly.append(start)
        poly.append(end)
        # Drop duplicates the arc may have introduced.
        clean = [poly[0]]
        for q in poly[1:]:
            if (q - clean[-1]).length > 1e-7:
                clean.append(q)
        sampled = resample(clean, counts[i])
        if i > 0:
            sampled = sampled[1:]
        pts.extend(sampled)
        segs.extend([i] * len(sampled))
    return pts, segs


def loft_segmented(name, stations, seg_ids, material_for, cap_material=0):
    """Loft mirrored half-sections and assign a material index per face.

    `material_for(seg_id, z, y)` decides the slot for each quad, which is how
    glass, roof and underbody end up as separate materials without any
    after-the-fact guessing.
    """
    bm = bmesh.new()
    rings = []
    for z, half in stations:
        ring = [bm.verts.new(to_blender(p.x, p.y, z)) for p in half]
        for p in reversed(half[1:-1]):
            ring.append(bm.verts.new(to_blender(-p.x, p.y, z)))
        rings.append(ring)
    bm.verts.ensure_lookup_table()

    half_n = len(stations[0][1])
    count = len(rings[0])
    ring_seg = list(seg_ids) + list(reversed(seg_ids[1:-1]))

    face_mats = []
    for s in range(len(rings) - 1):
        r0, r1 = rings[s], rings[s + 1]
        z_mid = (stations[s][0] + stations[s + 1][0]) * 0.5
        for i in range(count):
            j = (i + 1) % count
            f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            y_mid = (r0[i].co.z + r1[j].co.z) * 0.5
            face_mats.append((f, material_for(ring_seg[i], z_mid, y_mid)))

    cap_back = bm.faces.new(list(reversed(rings[0])))
    cap_front = bm.faces.new(rings[-1])
    face_mats.append((cap_back, cap_material))
    face_mats.append((cap_front, cap_material))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    _ = half_n
    # Writing material indices through bmesh would clamp them all to zero,
    # because the mesh has no material slots yet. The caller assigns the
    # materials first and then calls apply_face_materials() with this list.
    return obj, [m for _f, m in face_mats]


def apply_face_materials(obj, indices):
    for poly, idx in zip(obj.data.polygons, indices):
        poly.material_index = idx
    obj.data.update()


def smoothstep(a, b, t):
    t = max(0.0, min(1.0, (t - a) / (b - a))) if b != a else 0.0
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def blend_keys(ka, kb, t):
    """Interpolate two key-point lists, so stations can be described sparsely."""
    return [(lerp(a[0], b[0], t), lerp(a[1], b[1], t)) for a, b in zip(ka, kb)]


# --------------------------------------------------------------------------
# mesh building
# --------------------------------------------------------------------------

# The car is authored in game space (X lateral, Y up, Z forward) because every
# dimension in the brief and in src/config/tuning.ts is expressed that way.
# Blender is Z-up and its Front view looks down +Y, so a car facing -Y is the
# native convention — and that is exactly what the glTF exporter turns into
# +Z forward, which is what the game expects.
def to_blender(x, y, z):
    return (x, -z, y)


def loft(name, stations, cap_front=True, cap_back=True):
    """Loft half-sections into a closed, mirrored, all-quad hull.

    `stations` is a list of (z, [half-section points]) in game space. Every
    section must have the same point count. Points are given for x >= 0 and
    mirrored, so the car is symmetrical by construction.
    """
    bm = bmesh.new()
    rings = []
    for z, half in stations:
        ring = []
        for p in half:
            ring.append(bm.verts.new(to_blender(p.x, p.y, z)))
        # Mirror back down the other side, skipping the two centreline points.
        for p in reversed(half[1:-1]):
            ring.append(bm.verts.new(to_blender(-p.x, p.y, z)))
        rings.append(ring)
    bm.verts.ensure_lookup_table()

    count = len(rings[0])
    for s in range(len(rings) - 1):
        r0, r1 = rings[s], rings[s + 1]
        for i in range(count):
            j = (i + 1) % count
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))

    if cap_back:
        bm.faces.new(list(reversed(rings[0])))
    if cap_front:
        bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def catmull_rom(values, t):
    """Sample a Catmull-Rom spline through `values` at t in [0, 1].

    Used to interpolate the sparse control sections into a dense set of
    stations, so the bodywork flows instead of faceting between them.
    """
    n = len(values)
    if n == 1:
        return values[0]
    x = t * (n - 1)
    i = min(int(x), n - 2)
    f = x - i
    p0 = values[max(i - 1, 0)]
    p1 = values[i]
    p2 = values[i + 1]
    p3 = values[min(i + 2, n - 1)]
    return 0.5 * (
        (2 * p1)
        + (-p0 + p2) * f
        + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f
        + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f
    )


def cylinder_cutter(name, radius, x_from, x_to, y, z, segments=64):
    """Capped cylinder with its axle along X, in game space.

    This is what opens a real wheel arch in the bodywork. The inboard cap
    becomes the inner wall of the wheel well, so the hull stays closed.
    """
    verts = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        cy = y + math.sin(a) * radius
        cz = z + math.cos(a) * radius
        verts.append(to_blender(x_from, cy, cz))
        verts.append(to_blender(x_to, cy, cz))
    faces = []
    for i in range(segments):
        j = (i + 1) % segments
        faces.append((i * 2, j * 2, j * 2 + 1, i * 2 + 1))
    faces.append(tuple(range(0, segments * 2, 2)))
    faces.append(tuple(reversed(range(1, segments * 2, 2))))
    return new_object(name, verts, faces)


def box_cutter(name, x0, x1, y0, y1, z0, z1):
    """Axis-aligned box in game space, used to carve panel gaps and vents."""
    corners = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
               (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    verts = [to_blender(*c) for c in corners]
    faces = [(0, 1, 2, 3), (7, 6, 5, 4), (4, 5, 1, 0),
             (6, 7, 3, 2), (5, 6, 2, 1), (7, 4, 0, 3)]
    return new_object(name, verts, faces)


def new_object(name, verts, faces, recalc=True):
    """Build a mesh and, by default, point every normal outward.

    This matters more than it looks: an inside-out cutter turns a boolean
    DIFFERENCE into nonsense, and the failure is silent — the modifier
    applies cleanly and simply does not remove anything.
    """
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    me.update()
    if recalc:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


# --------------------------------------------------------------------------
# Blender plumbing
# --------------------------------------------------------------------------

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images,
                  bpy.data.objects, bpy.data.node_groups):
        for item in list(block):
            block.remove(item)


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_modifiers(obj):
    select_only(obj)
    for m in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except RuntimeError as err:
            print(f"  ! could not apply {m.name} on {obj.name}: {err}")


def add_subsurf(obj, levels, render=None):
    m = obj.modifiers.new('subsurf', 'SUBSURF')
    m.levels = levels
    m.render_levels = render if render is not None else levels
    m.use_limit_surface = False
    return m


def _tris(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def _apply_boolean(obj, cutter, operation, solver):
    m = obj.modifiers.new(f'bool_{cutter.name}', 'BOOLEAN')
    m.object = cutter
    m.operation = operation
    try:
        m.solver = solver
    except TypeError:
        m.solver = 'EXACT'
    select_only(obj)
    try:
        bpy.ops.object.modifier_apply(modifier=m.name)
        return True
    except RuntimeError as err:
        print(f'  ! boolean {cutter.name} [{solver}] raised: {err}')
        if m.name in obj.modifiers:
            obj.modifiers.remove(m)
        return False


def boolean(obj, cutter, operation='DIFFERENCE', apply_now=True):
    """Boolean with collapse detection.

    Blender's EXACT solver can consume a mesh entirely and still report
    success: the modifier applies, no error is raised, and the target is left
    with a handful of faces. That happened repeatedly here and each time it
    cost an hour to find, because the failure is downstream and silent. So the
    triangle count is checked across the operation, and a collapse is rolled
    back and retried on the other solver before giving up.
    """
    if not apply_now:
        m = obj.modifiers.new(f'bool_{cutter.name}', 'BOOLEAN')
        m.object = cutter
        m.operation = operation
        m.solver = 'EXACT'
        return True

    before = _tris(obj)
    backup = obj.data.copy()

    solvers = ['EXACT', 'FAST']
    try:
        if 'MANIFOLD' in {i.identifier for i in
                          bpy.types.BooleanModifier.bl_rna.properties['solver'].enum_items}:
            solvers.insert(1, 'MANIFOLD')
    except Exception:
        pass

    for solver in solvers:
        ok = _apply_boolean(obj, cutter, operation, solver)
        after = _tris(obj)
        # A difference should never remove most of the model.
        collapsed = after < before * 0.5
        if ok and not collapsed:
            bpy.data.meshes.remove(backup)
            return True
        if collapsed:
            print(f'  ! boolean {cutter.name} [{solver}] collapsed '
                  f'{before} -> {after} tris; rolling back')
        old_mesh = obj.data
        obj.data = backup.copy()
        bpy.data.meshes.remove(old_mesh)

    print(f'  ! boolean {cutter.name} skipped: no solver survived')
    old_mesh = obj.data
    obj.data = backup
    bpy.data.meshes.remove(old_mesh)
    return False


def shade_smooth(obj, angle_deg=38.0):
    select_only(obj)
    bpy.ops.object.shade_smooth()
    try:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle_deg))
    except Exception:
        pass


def join(objects, name):
    objects = [o for o in objects if o is not None]
    if not objects:
        return None
    if len(objects) == 1:
        objects[0].name = name
        return objects[0]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = name
    return out


def tri_count(obj):
    me = obj.data
    return sum(len(p.vertices) - 2 for p in me.polygons)


def revolve(name, profile, segments=48, offset=(0.0, 0.0, 0.0), axis='X'):
    """Revolve a closed (axial, radial) profile about an axis, in game space.

    Everything round on this car — tyre, rim barrel, lamp lenses, exhaust
    tips — comes from here, so they all share the same smooth topology.
    `axis` is the axis the profile spins about: 'X' for wheels (axle sideways),
    'Z' for anything facing fore or aft, such as a lamp or an exhaust tip.
    """
    ox, oy, oz = offset
    n = len(profile)
    verts = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        sa, ca = math.sin(a), math.cos(a)
        for (ax, r) in profile:
            if axis == 'X':
                verts.append(to_blender(ox + ax, oy + r * sa, oz + r * ca))
            else:
                verts.append(to_blender(ox + r * sa, oy + r * ca, oz + ax))
    faces = []
    for i in range(segments):
        j = (i + 1) % segments
        for k in range(n):
            k2 = (k + 1) % n
            faces.append((i * n + k, j * n + k, j * n + k2, i * n + k2))
    return new_object(name, verts, faces)


def tube(name, r_outer, r_inner, x0, x1, segments=40, offset=(0.0, 0.0, 0.0)):
    """Closed annular tube (a washer extruded along X), in game space."""
    profile = [(x0, r_inner), (x1, r_inner), (x1, r_outer), (x0, r_outer)]
    return revolve(name, profile, segments, offset)


def disc_solid(name, radius, x0, x1, segments=40, offset=(0.0, 0.0, 0.0)):
    profile = [(x0, 0.0005), (x1, 0.0005), (x1, radius), (x0, radius)]
    return revolve(name, profile, segments, offset)


def boolean_each(target, cutters, operation='DIFFERENCE'):
    """Apply cutters one at a time, then delete them.

    Merging them into a single operand first is tempting and much faster, but
    Blender's EXACT solver mishandles an operand made of several disjoint
    closed shells: the modifier applies without error and deletes the entire
    target. One boolean per cutter is slower and correct.
    """
    for cutter in cutters:
        if cutter is None:
            continue
        boolean(target, cutter, operation)
        bpy.data.objects.remove(cutter, do_unlink=True)


def bevel(obj, width, segments=2, angle_deg=35.0, limit='ANGLE'):
    m = obj.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = limit
    m.angle_limit = math.radians(angle_deg)
    m.harden_normals = False
    return m


def solidify(obj, thickness, offset=-1.0):
    m = obj.modifiers.new('solidify', 'SOLIDIFY')
    m.thickness = thickness
    m.offset = offset
    return m


def set_material(obj, material):
    obj.data.materials.clear()
    obj.data.materials.append(material)
    return obj


def duplicate(obj, name, mirror_x=False):
    new = obj.copy()
    new.data = obj.data.copy()
    new.name = name
    bpy.context.collection.objects.link(new)
    if mirror_x:
        new.scale.x = -1
        select_only(new)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        # Mirroring flips winding; put the normals back.
        bm = bmesh.new()
        bm.from_mesh(new.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(new.data)
        bm.free()
    return new


def set_origin(obj, location):
    """Move an object's origin without moving its geometry."""
    loc = Vector(location)
    delta = obj.matrix_world.translation - loc
    me = obj.data
    for v in me.vertices:
        v.co += delta
    obj.matrix_world.translation = loc


def bevel_box(name, x0, x1, y0, y1, z0, z1, b=0.010, segments=2, angle=60.0):
    """Box with its edges chamfered. Nothing near the road gets a razor edge:
    a bevel is what catches a neon highlight and makes a shape read at night."""
    obj = box_cutter(name, x0, x1, y0, y1, z0, z1)
    if b > 0:
        bevel(obj, b, segments, angle)
        apply_modifiers(obj)
    return obj


def outline_normals(points):
    """2D outward normals for an open outline, from neighbour differences."""
    out = []
    n = len(points)
    for i in range(n):
        a = points[max(i - 1, 0)]
        b = points[min(i + 1, n - 1)]
        t = (b - a)
        if t.length < 1e-9:
            out.append(Vector((1.0, 0.0)))
            continue
        t.normalize()
        out.append(Vector((t.y, -t.x)))
    # Point them away from the section's interior.
    centre = sum(points, Vector((0, 0))) / n
    for i, p in enumerate(points):
        if (p - centre).dot(out[i]) < 0:
            out[i] = -out[i]
    return out


def surface_band(name, rings, depth=0.010, bulge=0.004):
    """Solid band that hugs the body surface.

    `rings` is a list of (z, [outline points]) describing a strip of the body.
    The band runs from slightly proud of the surface to `depth` beneath it, so
    cutting with it leaves a groove that follows the panel instead of a
    straight slot that breaks through where the surface curves away.
    """
    verts, faces = [], []
    ring_len = len(rings[0][1])

    def push_ring(z, pts, signed):
        normals = outline_normals(pts)
        base = len(verts)
        for p, nvec in zip(pts, normals):
            q = p + nvec * signed
            verts.append(to_blender(q.x, q.y, z))
        return base

    outer_bases, inner_bases = [], []
    for z, pts in rings:
        outer_bases.append(push_ring(z, pts, bulge))
    for z, pts in rings:
        inner_bases.append(push_ring(z, pts, -depth))

    for s in range(len(rings) - 1):
        o0, o1 = outer_bases[s], outer_bases[s + 1]
        i0, i1 = inner_bases[s], inner_bases[s + 1]
        for k in range(ring_len - 1):
            faces.append((o0 + k, o0 + k + 1, o1 + k + 1, o1 + k))
            faces.append((i0 + k + 1, i0 + k, i1 + k, i1 + k + 1))
    # Close the four sides of the band.
    for s in range(len(rings) - 1):
        o0, o1 = outer_bases[s], outer_bases[s + 1]
        i0, i1 = inner_bases[s], inner_bases[s + 1]
        faces.append((o0, o1, i1, i0))
        e = ring_len - 1
        faces.append((o0 + e, i0 + e, i1 + e, o1 + e))
    first_o, first_i = outer_bases[0], inner_bases[0]
    last_o, last_i = outer_bases[-1], inner_bases[-1]
    for k in range(ring_len - 1):
        faces.append((first_o + k, first_i + k, first_i + k + 1, first_o + k + 1))
        faces.append((last_o + k + 1, last_i + k + 1, last_i + k, last_o + k))
    return new_object(name, verts, faces)


def rotate_local(obj, degrees_xyz, pivot_game):
    """Rotate geometry about a pivot given in game space.

    Setting obj.rotation_euler rotates about the object origin, which for
    everything built here sits at the world origin — so a part two metres
    from centre swings way out of place. This rotates the vertices instead.
    """
    import mathutils
    rot = mathutils.Euler([math.radians(d) for d in degrees_xyz], 'XYZ').to_matrix()
    pivot = Vector(to_blender(*pivot_game))
    for v in obj.data.vertices:
        v.co = pivot + rot @ (v.co - pivot)
    obj.data.update()
    return obj


def translate(obj, dx=0.0, dy=0.0, dz=0.0):
    """Shift geometry by a game-space delta."""
    bx, by, bz = to_blender(dx, dy, dz)
    for v in obj.data.vertices:
        v.co.x += bx
        v.co.y += by
        v.co.z += bz
    obj.data.update()
    return obj
