"""People for the grid, the roadside and the cars, from the Microsoft Rocketbox library (MIT).

    blender --background --factory-startup --python art/scripts/import_people.py
    python3 -I art/scripts/people_skins.py

After a car's cabin changed, its drivers need new poses:

    blender --background --factory-startup --python art/scripts/import_people.py -- --seats

Writes public/models/people.glb (sixteen bodies at three detail levels), people.bin
(every joint of every clip as turns) and people.json (what is where in it).
"""
import sys, os, json, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from peoplelib import *
import bmesh

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'models')
CACHE = os.path.join(ROOT, 'motion'); os.makedirs(CACHE, exist_ok=True)
NAMES = [f'Male_Adult_{n}' for n in ('04', '06', '07', '09', '10', '11', '12', '16', '17', '18')] + [f'Female_Adult_{n}' for n in ('03', '05', '07', '08', '12', '17')]
FRAMES = 48
LEVELS = (1, .24, .055)
# Parts of the sheet: left, top, width, height, out of 1024. people_skins.py fills them.
SHEET = dict(body=(0, 0, 1024, 640), head=(0, 640, 640, 384), opacity=(640, 640, 384, 192))
# Slot: recording, first and last frame of the loop. The same slots for both, so anyone can play any.
CLIPS = ['idle', 'look', 'text', 'cheer', 'arms', 'dance', 'clap', 'wave', 'film', 'high', 'flag']
TAKES = dict(
    m=dict(idle=('m_idle_neutral_01', 20, 320), look=('m_idle_look_around_01', 0, 139), text=('m_cell_phone_textmessage', 200, 420), cheer=('m_cheer_01', 395, 540),
           arms=('m_cheer_04', 30, 112), dance=('m_cheer_05', 14, 172), clap=('m_claphands_01', 18, 128), wave=('m_wave_01', 26, 58)),
    f=dict(idle=('f_idle_neutral_02', 20, 320), look=('f_idle_look_around_01', 0, 134), text=('f_cell_phone_textmessage', 120, 420), cheer=('f_cheer_01', 24, 165),
           arms=('f_cheer_04', 88, 136), dance=('f_cheer_01', 165, 300), clap=('f_claphands_01', 60, 190), wave=('f_wave_01', 40, 72)))


def recording(name):
    p = os.path.join(CACHE, name + '.npy')
    if not os.path.exists(p): np.save(p, load_motion(glob.glob(f'{ROOT}/Animations/**/{name}.max.fbx', recursive=True)[0]))
    return np.load(p)


def loop(motion, a, b):
    """Cut a loop: the last quarter leans over into what came before the first frame, or into the first frame itself."""
    n = b - a; fade = max(6, n // 4); t = a + np.arange(FRAMES) * n / FRAMES; L = []
    lo = np.stack([local(m) for m in motion]); Q, P = quat(lo), lo[:, 0, :3, 3]
    def at(t):
        t = min(max(t, 0), len(motion) - 1.001); i = int(t); return nlerp(Q[i], Q[i + 1], t - i), P[i] + (P[i + 1] - P[i]) * (t - i)
    q, p = np.empty((FRAMES, len(BONES), 4)), np.empty((FRAMES, 3))
    for k, x in enumerate(t):
        q[k], p[k] = at(x); e = (x - (b - fade)) / fade
        if e > 0: e = e * e * (3 - 2 * e); q1, p1 = at(x - n); q[k] = nlerp(q[k], q1, e); p[k] = p[k] + (p1 - p[k]) * e
    return q, p, n / 30


def rebuild(rest, q, p, tall):
    """World matrices of a body from local turns and hips."""
    mine = local(rest); R = matrix(q); out = np.tile(np.eye(4), (len(q), len(BONES), 1, 1))
    for i, pa in enumerate(PARENT):
        m = np.tile(np.eye(4), (len(q), 1, 1)); m[:, :3, :3] = R[:, i]; m[:, :3, 3] = p * tall if pa < 0 else mine[i][:3, 3]
        out[:, i] = m if pa < 0 else out[:, pa] @ m
    return out


def grip(pose, side, at, fingers, palm, pole, curl, thumb=0.):
    """A hand closed on something: the palm's middle goes to `at`."""
    fingers, palm = unit(fingers), unit(palm)
    pose.reach(side, 'arm', np.asarray(at) - fingers * .085 - palm * .028, pole); pose.hand(side, fingers, palm, curl, thumb)


def rig(at, right, up):
    """A matrix from a place and two directions. The phone's own axes: x across, y along, z out of the screen."""
    m = np.eye(4); r = unit(right); u = np.asarray(up, float); u = unit(u - r * (u @ r)); m[:3, :3] = np.stack([r, u, np.cross(r, u)], 1); m[:3, 3] = at; return m


def filming(rest, world, high):
    """Holding a phone up at the road, on top of whatever the body is doing."""
    out, phones = [], []
    for k, w in enumerate(world):
        P = Pose(rest, w); a = k / len(world) * 2 * math.pi; tall = rest[INDEX['Head']][1, 3] / 1.6; sway = np.array([.012 * math.sin(a), .008 * math.sin(2 * a), 0])
        if high:
            at = np.array([-.13, 1.93 * tall, .25]) + sway; ph = rig(at, [-1, 0, 0], [0, .97, .24])
            grip(P, 'R', at + [0, -.035, .012], [.15, .98, .1], [0, .05, -1], [-.8, -.3, .1], .30, -.25)
        else:
            at = np.array([0, 1.52 * tall, .40]) + sway; ph = rig(at, [0, 1, 0], [1, 0, 0])
            for s, d in (('R', -1), ('L', 1)): grip(P, s, at + [d * .072, -.02, .012], [-d * .55, .8, .2], [-d * .2, .1, -1], [d * .5, -.9, -.1], .45, -.2)
        # Looking at the screen.
        out.append(P.w); phones.append(np.linalg.inv(P.w[INDEX['R Hand']]) @ ph)
    return np.stack(out), phones[0]


def flagging(rest, world):
    """The starter: one arm straight up with the flag, the other hand on the hip."""
    out = []
    for k, w in enumerate(world):
        P = Pose(rest, w); a = k / len(world) * 2 * math.pi; tall = rest[INDEX['Head']][1, 3] / 1.5
        grip(P, 'R', np.array([-.20 + .05 * math.sin(a), 1.93 * tall, .10 + .03 * math.cos(a)]), [.25, .9, .35], [.9, -.2, .1], [-.9, 0, -.2], 1.1, -.5)
        hip = P.at('L Thigh') + [.10, .10, .03]; grip(P, 'L', hip, [-.45, -.45, .75], [-.9, .1, -.2], [.9, .1, -.4], .25)
        out.append(P.w)
    return np.stack(out)


CARS = ['r34', 'supra', 'rx7', 'evo', 's15', 'r32', 'charger', 'mustang', 'lykan', 'daytona', 's2000', 'eclipse']
LOCK = 1.15


def cockpit(car):
    """Middle, axis and radius of a car's steering wheel, seen from its seat, out of the finished model."""
    blob = open(os.path.join(OUT, 'cars', car + '.glb'), 'rb').read(); n = int.from_bytes(blob[12:16], 'little'); at = {q['name']: np.array(q.get('translation', [0, 0, 0]), float) for q in json.loads(blob[20:20 + n])['nodes'] if q.get('name') in ('seat', 'steer', 'steer_to')}
    d = at['steer_to'] - at['steer']; return at['steer'] - at['seat'], unit(d), float(np.linalg.norm(d))


def driving(rest, wheel):
    """Seated in one car: full left lock, straight, full right. Hands stay at nine and three."""
    out = []; centre, n, R = wheel
    for lock in (-1, 0, 1):
        P = Pose(rest, rest)
        P.move(np.array([0, -.075, .17]) - P.at('Pelvis'))
        def nod(n, a): P.turn(n, matrix([math.sin(a / 2), 0, 0, math.cos(a / 2)]))
        # A wheel further away is reached for with the back as well as the arms.
        far = float(np.clip((centre[2] - .34) * 1.5, -.06, .22)); nod('Pelvis', -.34 + far * .4); nod('Spine1', .06 + far * .3); nod('Spine2', .10 + far * .3); nod('Neck', .10 - far * .5); nod('Head', .10 - far * .5)
        for s, d in (('L', 1), ('R', -1)):
            P.reach(s, 'leg', [d * .13, -.15, .86], [d * .35, 1, .1]); toe = P.at(f'{s} Toe0') - P.at(f'{s} Foot'); P.turn(f'{s} Foot', arc(toe, [d * .1, .45, .85]))
        x = np.array([1., 0, 0]); y = np.cross(n, x); y = y * np.sign(y[1])
        for s, d in (('L', 1), ('R', -1)):
            a = lock * LOCK; r = x * (d * math.cos(a)) + y * (d * math.sin(a)); up = -x * (d * math.sin(a)) + y * math.cos(a)
            grip(P, s, centre + r * (R - .004) + n * .012, -n * .75 + up * .35 - r * .25, -r * .9 - n * .15, [d * .75, -.8, -.1], 1.05, -.35)
        out.append(P.w)
    return np.stack(out)


def seated(rests):
    """Local turns of everybody in every car, and where their hips are."""
    wheels = [cockpit(c) for c in CARS]; q = [[driving(r, w) for r in rests] for w in wheels]
    return np.array([[[quat(local(x)) for x in w] for w in row] for row in q]), np.array([[w[1][0, :3, 3] for w in row] for row in q])


def again():
    """Only the seated poses, after a car's cabin changed."""
    info = json.load(open(os.path.join(OUT, 'people.json'))); blob = bytearray(open(os.path.join(OUT, 'people.bin'), 'rb').read()); o, n = info['rest']
    rests = np.frombuffer(bytes(blob[o:o + n * 4]), '<f4').reshape(-1, len(BONES), 4, 4).transpose(0, 1, 3, 2).astype(float); del blob[info.get('sit2', info['drive'])[0]:]
    for key, a in zip(('drive', 'sit'), seated(rests)):
        a = np.round(a * 32767).astype('<i2') if key == 'drive' else a.astype('<f4'); info[key] = [len(blob), int(np.prod(a.shape))]; blob.extend(a.tobytes()); blob.extend(b'\0' * (-len(blob) % 4))
    info['cars'] = CARS; info['lock'] = LOCK
    open(os.path.join(OUT, 'people.bin'), 'wb').write(blob); json.dump(info, open(os.path.join(OUT, 'people.json'), 'w'), separators=(',', ':')); print('SEATED', len(blob), {c: [np.round(v, 3).tolist() for v in cockpit(c)] for c in CARS})


PHONE_TEXT = None


def texting(world, side='R'):
    """Where the phone lies in the hand of somebody typing."""
    P = Pose(None, world); f, n = P.palm(side); h = P.at(f'{side} Hand'); eye = unit(P.at('Head') + [0, .08, .1] - h)
    m = rig(h + f * .10 + n * .035, np.cross(f, eye), f); return np.linalg.inv(P.w[INDEX[f'{side} Hand']]) @ m


def phone_mesh():
    """A phone 76 by 156 mm with a lit face. Texture places past 1 name its parts for the shader."""
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = (.076, .156, .009); bpy.ops.object.transform_apply()
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.bevel(b, geom=[e for e in b.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > .001], offset=.012, segments=2, affect='EDGES')
    top = max(b.faces, key=lambda f: f.calc_center_median().z * 100 + f.calc_area()); bmesh.ops.inset_region(b, faces=[top], thickness=.004)
    b.to_mesh(o.data); b.free(); return o


def atlas(me, parts):
    """Texture places moved into the part of the sheet their material has."""
    uv = me.uv_layers[0].data; n = np.empty(len(uv) * 2); uv.foreach_get('uv', n); n = n.reshape(-1, 2)
    for p in me.polygons:
        x, y, w, h = SHEET[parts[p.material_index]]
        for l in p.loop_indices:
            u, v = n[l]; u, v = min(max(u % 1 if not 0 <= u <= 1 else u, .002), .998), min(max(v % 1 if not 0 <= v <= 1 else v, .002), .998)
            n[l] = ((x + u * w) / 1024, 1 - (y + (1 - v) * h) / 1024)
    uv.foreach_set('uv', n.ravel())


def build(name):
    """Three detail levels of one body, ready to be moved by the game."""
    person = load_person(name); o = person['mesh']; parts = [m.name.split('.')[0].split('_')[-1] for m in o.data.materials]
    o.parent = None; o.modifiers.clear(); rest = person['rest']; place = person['place']
    fix = np.linalg.inv(TURN) @ place; o.data.transform([list(r) for r in fix.T.T]); o.matrix_world = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
    person['place'] = TURN; atlas(o.data, parts); made = []
    for level, share in enumerate(LEVELS):
        c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c); bpy.ops.object.select_all(action='DESELECT'); c.select_set(True); bpy.context.view_layer.objects.active = c
        if share < 1:
            d = c.modifiers.new('less', 'DECIMATE'); d.ratio = share; d.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='less')
        pts, j, w = body(dict(person, mesh=c), 3 if level < 2 else 2)
        if j.shape[1] < 3: j = np.c_[j, j[:, :1]]; w = np.c_[w, np.zeros(len(w))]
        w[w < .02] = 0; w /= w.sum(1, keepdims=True)
        made.append((c, j, w))
    return person, made


def save_mesh(person, made):
    """Leave only what the file needs: places, normals, texture places, joints and weights."""
    ready = []
    for level, (c, j, w) in enumerate(made):
        c.vertex_groups.clear(); me = c.data; me.materials.clear()
        if me.color_attributes: [me.color_attributes.remove(a) for a in list(me.color_attributes)]
        if level < 2:
            ph = phone_mesh(); uv = ph.data.uv_layers[0].data
            for p in ph.data.polygons:
                face = p.normal.z > .9 and p.area > .008
                for l in p.loop_indices:
                    v = ph.data.vertices[ph.data.loops[l].vertex_index].co; uv[l].uv = (1.5 + (v.x / .076) * .2, .5 + v.y / .156 * .9) if face else (1.9, .5)
            ph.data.uv_layers[0].name = me.uv_layers[0].name; k = len(ph.data.vertices)
            # Out of the way until somebody holds it: the joint puts it where it belongs.
            bpy.ops.object.select_all(action='DESELECT'); ph.select_set(True); c.select_set(True); bpy.context.view_layer.objects.active = c; bpy.ops.object.join(); me = c.data
            turn = np.array([v.co for v in me.vertices][-k:]); j = np.r_[j, np.full((k, 3), PHONE)]; w = np.r_[w, np.tile([1., 0, 0], (k, 1))]
            # The joint's own axes are the game's; the file turns everything from z up, so turn it back first.
            for v, p in zip(list(me.vertices)[-k:], turn): v.co = (p[0], -p[2], p[1])
        for n, d in (('_bones', j), ('_weights', w)):
            a = me.attributes.new(n, 'FLOAT_VECTOR', 'POINT'); a.data.foreach_set('vector', np.asarray(d, float).ravel())
        me.shade_smooth(); c.name = f'p{NAMES.index(person["name"])}_{level}'; me.name = c.name; ready.append(c)
    return ready


def main():
    bodies, clips, info = [], {}, dict(bones=len(BONES), parents=PARENT, names=NAMES, frames=FRAMES, clips=CLIPS, hand=INDEX['R Hand'], head=INDEX['Head'], men=10)
    made, people = [], []
    store = os.path.join(CACHE, 'bodies'); os.makedirs(store, exist_ok=True)
    first = {}
    for n in NAMES:
        person, parts = build(n); ready = save_mesh(person, parts); people.append(dict(name=n, rest=person['rest']))
        g = 'm' if n.startswith('Male') else 'f'
        if g not in first: first[g] = person['rest']
        path = f'{store}/{n}.blend'; bpy.data.libraries.write(path, set(ready), fake_user=True); made.append((path, [o.name for o in ready]))
        print('BODY', n, [len(o.data.polygons) for o in ready], 'tall', round(float(person['rest'][INDEX['Head']][1, 3]), 3), flush=True)
    # ---- clips, per kind of body
    seconds, phones, turns, hips = {}, {}, {}, {}
    for g in 'mf':
        rest = first[g]
        for c, (take, a, b) in TAKES[g].items():
            m = recording(take); q, p, s = loop(m, a, b); tall = 1 / np.median(m[:, 0, 1, 3]); turns[g, c], hips[g, c], seconds[g, c] = q, p * tall, s
        base = rebuild(rest, turns[g, 'idle'], hips[g, 'idle'], rest[0][1, 3])
        for c, w in (('film', filming(rest, base, False)), ('high', filming(rest, base, True)), ('flag', (flagging(rest, base), None))):
            w, ph = w; turns[g, c] = np.stack([quat(local(x)) for x in w]); hips[g, c] = w[:, 0, :3, 3] / rest[0][1, 3]; seconds[g, c] = 8 if c != 'flag' else 2.4; phones[g, c] = ph
        t = rebuild(rest, turns[g, 'text'], hips[g, 'text'], rest[0][1, 3]); phones[g, 'text'] = texting(t[FRAMES // 2])
    drive, sit = seated([p['rest'] for p in people])
    # ---- one binary: rest (bones × 16), clips (turns as int16, hips as float32), drive
    blob = bytearray()
    def put(key, a): info[key] = [len(blob), int(np.prod(a.shape))]; blob.extend(a.tobytes()); blob.extend(b'\0' * (-len(blob) % 4))
    put('rest', np.stack([p['rest'] for p in people]).transpose(0, 1, 3, 2).astype('<f4'))
    put('hips', np.stack([[hips[g, c] for c in CLIPS] for g in 'mf']).astype('<f4'))
    put('turns', np.round(np.stack([[turns[g, c] for c in CLIPS] for g in 'mf']) * 32767).astype('<i2')); put('drive', np.round(drive * 32767).astype('<i2')); put('sit', sit.astype('<f4')); info['cars'] = CARS; info['lock'] = LOCK
    info['seconds'] = [[round(float(seconds[g, c]), 3) for c in CLIPS] for g in 'mf']
    info['phones'] = [[None if phones.get((g, c)) is None else [round(float(v), 5) for v in phones[g, c].T.ravel()] for c in CLIPS] for g in 'mf']
    open(os.path.join(OUT, 'people.bin'), 'wb').write(blob); json.dump(info, open(os.path.join(OUT, 'people.json'), 'w'), separators=(',', ':'))
    # ---- all bodies into one file
    clear()
    for path, names in made:
        with bpy.data.libraries.load(path) as (src, dst): dst.objects = names
        for o in dst.objects: bpy.context.scene.collection.objects.link(o)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'people.glb'), export_format='GLB', export_attributes=True, export_materials='NONE', export_animations=False, export_skins=False, export_morph=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=8, export_draco_position_quantization=13, export_draco_normal_quantization=9, export_draco_texcoord_quantization=14, export_draco_generic_quantization=10)
    print('WROTE', {f: os.path.getsize(os.path.join(OUT, f)) for f in ('people.glb', 'people.bin', 'people.json')})


if __name__ == '__main__': again() if '--seats' in sys.argv else main()
