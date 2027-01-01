"""Turns four downloaded tree packs into the island's trees.

    Blender --background --factory-startup --python art/scripts/import_trees.py

Reads art/sources (see art/README.md for where each pack comes from), writes public/models/trees.glb with a full and a
light version of every kind, each as `<kind>_<full|light>_<wood|leaves>`, and the leaf and bark pictures they share.
Every corner carries how much sky it sees, so the crowns are dark inside without any shadow having to be drawn.
"""
import math, os, sys
import bpy
import numpy as np
from mathutils import Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'art', 'sources'); PICTURES = os.path.join(ROOT, 'public', 'textures', 'trees'); OUT = os.path.join(ROOT, 'public', 'models', 'trees.glb')
OAK, ACER, PINES, SUGI = 'a5e4e64f.glb', 'b5d2833c.glb', 'e1e9c07b.glb', 'sugi/source/sugi.glb'

# kind: pack, (wood, leaves) for the full tree, (wood, leaves) for the light one, scale across and up
KINDS = {
    'konara':   (OAK, ('Medium_oak_tree__003_LOD1_Bark', 'Medium_oak_tree__003_LOD0_Cluster'), ('Medium_oak_tree__003_LOD2_Bark', 'Medium_oak_tree__003_LOD2_Cluster'), (1.0, .96)),
    'konara_b': (OAK, ('Medium_oak_tree__002_LOD1_Bark', 'Medium_oak_tree__002_LOD0_Cluster'), ('Medium_oak_tree__002_LOD2_Bark', 'Medium_oak_tree__002_LOD2_Cluster'), (1.1, 1.05)),
    'keyaki':   (ACER, ('Acer_medium_2_LOD1_Bark', 'Acer_medium_2_LOD0_Cluster'), ('Acer_medium_2_LOD2_Bark', 'Acer_medium_2_LOD2_Cluster'), (1.0, .95)),
    'keyaki_b': (ACER, ('Acer_medium_3_LOD0_Bark', 'Acer_medium_3_LOD0_Cluster'), ('Acer_medium_3_LOD2_Bark', 'Acer_medium_3_LOD2_Cluster'), (1.15, 1.1)),
    'pine':     (PINES, ('Pine_big_2_LOD1_Bark', 'Pine_big_2_LOD0_Clusters'), ('Pine_big_2_LOD2_Bark', 'Pine_big_2_LOD2_Clusters'), (.86, .78)),
    'pine_b':   (PINES, ('Pine_big_3_LOD1_Bark', 'Pine_big_3_LOD0_Clusters'), ('Pine_big_3_LOD2_Bark', 'Pine_big_3_LOD2_Clusters'), (.84, .72)),
    'sugi':     (SUGI, None, None, (.80, .72)),
    'lone_sugi': (SUGI, None, None, (1.12, .62)),
}
# picture: pack, material, which input it feeds, size, colour (gain, and a pull towards green)
SHEETS = {
    'oak_leaves': (OAK, 'Cluster_Mat', 'colour', 2048, (1.02, 1.06, .82)), 'oak_bark': (OAK, 'Bark_Mat', 'colour', 1024, (1.0, 1.0, 1.0)), 'oak_bark_n': (OAK, 'Bark_Mat', 'normal', 1024, None),
    'acer_leaves': (ACER, 'Cluster_Mat', 'colour', 1024, (1.02, 1.20, .95)), 'acer_bark': (ACER, 'Bark_Mat', 'colour', 512, (1.0, 1.0, 1.0)), 'acer_bark_n': (ACER, 'Bark_Mat', 'normal', 512, None),
    'pine_leaves': (PINES, 'Clusters_Mat', 'colour', 1024, (.80, .92, .74)), 'pine_bark': (PINES, 'Bark_Mat', 'colour', 1024, (.92, .84, .80)), 'pine_bark_n': (PINES, 'Bark_Mat', 'normal', 1024, None),
    'sugi_leaves': (SUGI, 'Material_1', 'colour', 1024, (1.02, 1.08, .86)),
}


def verts(me):
    a = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', a); return a.reshape(-1, 3)


def parts(me, co):
    """A number for each vertex that is the same all over one card or limb."""
    e = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2)
    _, same = np.unique(np.round(co, 4), axis=0, return_inverse=True); same = same.ravel(); label = same.copy()
    while True:
        low = np.minimum(label[e[:, 0]], label[e[:, 1]]); k = label.copy(); np.minimum.at(k, e[:, 0], low); np.minimum.at(k, e[:, 1], low)
        g = np.full(same.max() + 1, 1 << 30); np.minimum.at(g, same, k); k = g[same]
        if (k == label).all(): return np.unique(label, return_inverse=True)[1].ravel()
        label = k


def openness(at, out, cover, reach, weight):
    """How much of the sky a place sees past the twigs round it."""
    shade = np.empty(len(at), np.float32)
    for i in range(0, len(at), 512):
        d = cover[None] - at[i:i + 512, None]; l = np.sqrt((d ** 2).sum(-1)); o = out[i:i + 512, None]
        facing = (d[..., 0] * o[..., 0] * .55 + d[..., 1] * o[..., 1] * .55 + d[..., 2] * (.75 + o[..., 2] * .25)) / np.maximum(l, 1e-4)
        shade[i:i + 512] = np.exp(-np.where((l < reach) & (l > .14) & (facing > 0), facing * (1 - l / reach), 0).sum(1) * weight)
    return shade


def colour(me, rgb):
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([rgb, np.ones((len(rgb), 1), np.float32)], 1).astype(np.float32).ravel()); me.color_attributes.active_color = a


def normals(me, n):
    me.normals_split_custom_set_from_vertices([tuple(float(v) for v in q / max(1e-6, np.linalg.norm(q))) for q in n])


def finish(name, wood, leaves, scale, middle, tall):
    """Put the foot at the origin, shade both parts and name them."""
    squash = np.array([scale[0], scale[0], scale[1]], np.float32)
    for o in (wood, leaves):
        co = (verts(o.data) - middle) * squash; o.data.vertices.foreach_set('co', co.ravel()); o.data.update()
    co = verts(leaves.data); label = parts(leaves.data, co); count = label.max() + 1
    centre = np.stack([np.bincount(label, co[:, k], count) for k in range(3)], 1) / np.bincount(label, minlength=count)[:, None]; centre = centre.astype(np.float32)
    near = (np.linalg.norm(centre[::7, None] - centre[None], axis=-1) < 2.6).sum(1).mean(); weight = 9 / max(8, near)
    heart = centre.mean(0) - np.array([0, 0, .9]); base = np.tile(heart, (len(co), 1))
    if tall: base[:, 2] = centre[label, 2] - .9
    face = np.empty(len(co) * 3, np.float32); leaves.data.vertex_normals.foreach_get('vector', face); face = face.reshape(-1, 3)
    out = co - base; out[:, 2] *= 1.1; out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-5); face *= np.sign((face * out).sum(1, keepdims=True) + 1e-6)
    out = out + face * .24; out[:, 2] += .22; out /= np.linalg.norm(out, axis=1, keepdims=True)
    shade = .20 + .95 * openness(co, out, centre, 2.6, weight); colour(leaves.data, np.repeat(shade[:, None], 3, 1)); normals(leaves.data, out)
    co = verts(wood.data); n = np.empty(len(co) * 3, np.float32); wood.data.vertex_normals.foreach_get('vector', n); n = n.reshape(-1, 3)
    foot = np.clip((co[:, 2] + .1) / .6, 0, 1); shade = (.25 + .75 * openness(co, n, centre, 3.4, weight)) * (.55 + .45 * foot * foot * (3 - 2 * foot))
    moss = (np.exp(-np.maximum(co[:, 2], 0) / .45) * np.clip(.5 + .7 * np.sin(np.arctan2(co[:, 1], co[:, 0]) + 1.3), 0, 1) * .55)[:, None]
    colour(wood.data, shade[:, None] * (np.array([.74, .84, .92] if tall else [1, 1, 1]) * (1 - moss) + np.array([.62, .95, .40]) * moss))
    for o, part in ((wood, 'wood'), (leaves, 'leaves')): o.name = o.data.name = f'{name}_{part}'; o.matrix_world = Matrix(); o.data.materials.clear()
    print('TREE', name, 'wood', sum(len(f.vertices) - 2 for f in wood.data.polygons), 'leaves', sum(len(f.vertices) - 2 for f in leaves.data.polygons), 'cards', count, 'high', round(float(verts(leaves.data)[:, 2].max()), 2))
    return [wood, leaves]


def fresh(o, name):
    """A copy standing by itself, with its place in the scene worked in."""
    me = o.data.copy(); me.transform(o.matrix_world); c = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(c)
    while len(me.uv_layers) > 1: me.uv_layers.remove(me.uv_layers[-1])
    return c


def only(o, keep):
    """Leave just these faces."""
    import bmesh
    b = bmesh.new(); b.from_mesh(o.data); b.faces.ensure_lookup_table(); bmesh.ops.delete(b, geom=[f for f in b.faces if not keep[f.index]], context='FACES'); b.to_mesh(o.data); b.free(); return o


def cedar(name, scale):
    """The cedar comes as one piece with one picture: its bark fills the bottom quarter, twigs the rest. It has no lighter version, so that is made here."""
    src = next(o for o in bpy.data.objects if o.name.startswith('sugi-summer')); made = []
    me = src.data; uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    first = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', first); bark = np.array([uv[f:f + p.loop_total, 1].mean() < .255 for f, p in zip(first, me.polygons)])
    for level in ('full', 'light'):
        wood, leaves = only(fresh(src, 'w'), bark), only(fresh(src, 'l'), ~bark); co = verts(wood.data)
        middle = np.append(co[co[:, 2] < 1][:, :2].mean(0), 0)
        label = parts(wood.data, co); tall = np.array([np.ptp(co[label == k][:, 2]) for k in range(label.max() + 1)]); trunk = tall.argmax()
        lead = np.array([label[p.vertices[0]] for p in wood.data.polygons]); reach = np.array([np.linalg.norm(np.ptp(co[label == k], axis=0)) for k in range(label.max() + 1)])
        only(wood, (lead == trunk) | ((reach[lead] > 1.0) if level == 'full' else False))
        m = wood.modifiers.new('d', 'DECIMATE'); m.ratio = .30 if level == 'full' else .55; bpy.context.view_layer.objects.active = wood; bpy.ops.object.select_all(action='DESELECT'); wood.select_set(True); bpy.ops.object.modifier_apply(modifier='d')
        if level == 'light':
            co = verts(leaves.data); label = parts(leaves.data, co); keep = (np.arange(label.max() + 1) * .618 % 1) < .42; lead = np.array([label[p.vertices[0]] for p in leaves.data.polygons]); only(leaves, keep[lead])
            co = verts(leaves.data); label = parts(leaves.data, co); n = label.max() + 1; c = np.stack([np.bincount(label, co[:, k], n) for k in range(3)], 1) / np.bincount(label, minlength=n)[:, None]
            leaves.data.vertices.foreach_set('co', (c[label] + (co - c[label]) * 1.45).astype(np.float32).ravel())
        made += finish(f'{name}_{level}', wood, leaves, scale, middle, True)
    return made


def picture(name, pack, material, role, size, gain):
    nodes = [n for n in bpy.data.materials[material].node_tree.nodes if n.type == 'TEX_IMAGE']
    base = next(n for n in nodes if any(l.to_node.type == 'BSDF_PRINCIPLED' or l.to_socket.name in ('A', 'Value', 'Base Color') for o in n.outputs for l in o.links))
    if role == 'normal': image = next(n.image for n in nodes if any(l.to_node.type == 'NORMAL_MAP' for o in n.outputs for l in o.links))
    else: image = base.image
    im = image.copy(); w, h = im.size
    if pack == SUGI or max(w, h) != size: im.scale(size * w // max(w, h), size * h // max(w, h))
    w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); p = p.reshape(-1, 4)
    if gain: p[:, :3] = np.clip(p[:, :3] * np.array(gain), 0, 1)
    if name.endswith('leaves'):
        # See-through parts take the average leaf colour, so edges do not turn pale further away.
        solid = p[:, 3] > .8; mean = p[solid, :3].mean(0); bare = p[:, 3] < .03; p[bare, :3] = mean; p[bare, 3] = 1.01 / 255
    new = bpy.data.images.new(name, w, h, alpha=name.endswith('leaves')); new.colorspace_settings.name = im.colorspace_settings.name; new.pixels.foreach_set(p.ravel()); new.update()
    new.filepath_raw = os.path.join(PICTURES, name + '.webp'); new.file_format = 'WEBP'; new.save(quality=82 if name.endswith('_n') else 86)
    print('PICTURE', name, w, h, os.path.getsize(new.filepath_raw) // 1024, 'KB')


def main():
    os.makedirs(PICTURES, exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True); made = []
    for pack in (OAK, ACER, PINES, SUGI):
        before = set(bpy.data.objects); mats = set(bpy.data.materials); bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, pack)); bpy.context.view_layer.update(); new = [o for o in bpy.data.objects if o not in before]
        for name, (p, full, light, scale) in KINDS.items():
            if p != pack: continue
            if p == SUGI: made += cedar(name, scale); continue
            for level, names in (('full', full), ('light', light)):
                find = lambda n: next(o for o in new if o.type == 'MESH' and o.name.startswith(n)); wood, leaves = (fresh(find(n), 't') for n in names)
                # The packs lay their levels out side by side, so each part is centred on the trunk of its own level.
                for o, n in ((wood, names[0]), (leaves, names[1])):
                    trunk = find(n[:n.index('_LOD') + 5] + '_Bark'); co = verts(fresh(trunk, 'x').data); low = co[co[:, 2] < co[:, 2].min() + .8]; o.data.transform(Matrix.Translation((-float(low[:, 0].mean()), -float(low[:, 1].mean()), 0)))
                made += finish(f'{name}_{level}', wood, leaves, scale, np.zeros(3), False)
        for name, (p, material, *rest) in SHEETS.items():
            if p == pack: picture(name, p, material, *rest)
        for o in new: bpy.data.objects.remove(o)
        for m in set(bpy.data.materials) - mats: bpy.data.materials.remove(m)
        for im in list(bpy.data.images): bpy.data.images.remove(im)
    bpy.ops.object.select_all(action='DESELECT')
    for o in made: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_materials='NONE', export_animations=False, export_cameras=False, export_lights=False,
        export_copyright='Adapted from Oak, Maple and Pine trees packs by LOLIPOP and Sugi by LoneFennec, CC BY 4.0', export_vertex_color='NAME', export_vertex_color_name='Col', export_all_vertex_colors=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=13, export_draco_normal_quantization=8, export_draco_texcoord_quantization=12, export_draco_color_quantization=8)
    print('WROTE', os.path.getsize(OUT) // 1024, 'KB')


main()
