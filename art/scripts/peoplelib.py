"""People from the Microsoft Rocketbox library (MIT): reading bodies and motion, posing, skinning.

Everything here works in the game's axes: y up, a person faces +z, metres.
Bodies and recordings share one skeleton. A pose is the turn of every joint from
the recording put on the bone lengths of the person who wears it.
"""
import bpy, glob, os
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'sources', 'people')
B = 'Bip01 '
# The joints the game moves. Faces stay still, four fingers bend as one.
BONES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] + [f'{s} {b}' for s in 'LR' for b in (
    'Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger0', 'Finger01', 'Finger2', 'Finger21', 'Thigh', 'Calf', 'Foot', 'Toe0')]
PHONE = len(BONES)          # one more, for the phone in a hand
INDEX = {n: i for i, n in enumerate(BONES)}
PARENT = [-1, 0, 1, 2, 3, 4] + sum(([INDEX['Spine2'] if 'Neck' not in BONES else INDEX['Neck'], o, o + 1, o + 2, o + 3, o + 4, o + 3, o + 6, 0, o + 8, o + 9, o + 10] for o in (6, 18)), [])
TURN = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], float)   # Blender z up, facing -y, to the game


def stands_for(name):
    """The joint that carries what this bone of the full skeleton carries."""
    n = name.replace(B, '').strip()
    if n in INDEX: return INDEX[n]
    for s in 'LR':
        if n.startswith(f'{s} Finger'):
            f = n.split('Finger')[1]
            if f[0] == '0': return INDEX[f'{s} Finger0' if f == '0' else f'{s} Finger01']
            return INDEX[f'{s} Finger2' if len(f) == 1 else f'{s} Finger21']
    return INDEX['Head']


def rigid(m):
    """The same place and turn with any scale taken out."""
    m = np.array(m, float); r = m[:3, :3]; u, _, v = np.linalg.svd(r); m[:3, :3] = u @ v; return m


def clear(): bpy.ops.wm.read_factory_settings(use_empty=True)


def load_person(name):
    clear()
    bpy.ops.import_scene.fbx(filepath=glob.glob(f'{ROOT}/{name}/Export/*.fbx')[0])
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
    arm.animation_data_clear(); bpy.context.view_layer.update()
    mw = TURN @ np.array(arm.matrix_world)
    rest = np.stack([rigid(mw @ np.array(arm.data.bones[B + n].matrix_local)) for n in BONES])
    mid = rest[0][:3, 3] * [1, 0, 1]
    rest[:, :3, 3] -= mid
    return dict(name=name, arm=arm, mesh=mesh, rest=rest, place=np.array([[1, 0, 0, -mid[0]], [0, 1, 0, 0], [0, 0, 1, -mid[2]], [0, 0, 0, 1]]) @ TURN @ np.array(mesh.matrix_world))


def local(world):
    """Each joint as its parent sees it."""
    return np.stack([world[i] if p < 0 else np.linalg.inv(world[p]) @ world[i] for i, p in enumerate(PARENT)])


def load_motion(path):
    """World matrices of every joint for each frame of a recording."""
    clear()
    bpy.ops.import_scene.fbx(filepath=path)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); sc = bpy.context.scene
    first, last = (int(round(v)) for v in max((a.frame_range for a in bpy.data.actions), key=lambda r: r[1] - r[0]))
    frames = []
    for f in range(first, last + 1):
        sc.frame_set(f); mw = TURN @ np.array(arm.matrix_world)
        frames.append(np.stack([rigid(mw @ np.array(arm.pose.bones[B + n].matrix)) for n in BONES]))
    return np.stack(frames)


def wear(rest, motion):
    """A recording on another body: its turns, this body's bone lengths, hips as high as its own legs make them."""
    mine, out = local(rest), np.empty_like(motion)
    tall = rest[0][1, 3] / np.median(motion[:, 0, 1, 3])
    for i, p in enumerate(PARENT):
        if p < 0: out[:, i] = motion[:, i]; out[:, i, :3, 3] *= tall; continue
        turn = np.linalg.inv(motion[:, p]) @ motion[:, i]
        turn[:, :3, 3] = mine[i][:3, 3]
        out[:, i] = out[:, p] @ turn
    return out


def quat(m):
    """Unit quaternions (x, y, z, w) of a stack of matrices."""
    m = np.asarray(m)[..., :3, :3]; t = np.trace(m, axis1=-2, axis2=-1)
    q = np.stack([1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2], 1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2], 1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2], 1 + t], -1)
    k = q.argmax(-1); out = np.empty(m.shape[:-2] + (4,))
    a, b, c = m[..., 2, 1] - m[..., 1, 2], m[..., 0, 2] - m[..., 2, 0], m[..., 1, 0] - m[..., 0, 1]
    d, e, f = m[..., 0, 1] + m[..., 1, 0], m[..., 0, 2] + m[..., 2, 0], m[..., 1, 2] + m[..., 2, 1]
    rows = [np.stack(r, -1) for r in ((q[..., 0], d, e, a), (d, q[..., 1], f, b), (e, f, q[..., 2], c), (a, b, c, q[..., 3]))]
    for i in range(4): out[k == i] = rows[i][k == i]
    return out / np.linalg.norm(out, axis=-1, keepdims=True)


def matrix(q):
    x, y, z, w = np.moveaxis(np.asarray(q), -1, 0); m = np.zeros(x.shape + (3, 3))
    m[..., 0, 0] = 1 - 2 * (y * y + z * z); m[..., 0, 1] = 2 * (x * y - z * w); m[..., 0, 2] = 2 * (x * z + y * w)
    m[..., 1, 0] = 2 * (x * y + z * w); m[..., 1, 1] = 1 - 2 * (x * x + z * z); m[..., 1, 2] = 2 * (y * z - x * w)
    m[..., 2, 0] = 2 * (x * z - y * w); m[..., 2, 1] = 2 * (y * z + x * w); m[..., 2, 2] = 1 - 2 * (x * x + y * y)
    return m


def nlerp(a, b, t):
    b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b); q = a + (b - a) * t
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def unit(v): v = np.asarray(v, float); return v / np.linalg.norm(v)


def arc(a, b):
    """The shortest turn from one direction to another."""
    a, b = unit(a), unit(b); q = np.append(np.cross(a, b), 1 + a @ b)
    return matrix(q / np.linalg.norm(q)) if np.linalg.norm(q) > 1e-6 else np.diag([-1., 1., -1.])


def frame(f, n):
    f = unit(f); n = unit(np.asarray(n, float) - f * (f @ np.asarray(n, float))); return np.stack([f, n, np.cross(f, n)], 1)


class Pose:
    """One pose of one body, for putting hands and feet where they belong."""
    def __init__(self, rest, world): self.rest, self.w = rest, world.copy()
    def at(self, n): return self.w[INDEX[n]][:3, 3]
    def below(self, i): return [j for j in range(len(BONES)) if self._under(j, i)]
    def _under(self, j, i):
        while j >= 0:
            if j == i: return True
            j = PARENT[j]
        return False
    def turn(self, n, r):
        """Turn a joint, and all that hangs on it, about itself."""
        i = INDEX[n]; c = self.w[i][:3, 3].copy()
        for j in self.below(i):
            self.w[j][:3, :3] = r @ self.w[j][:3, :3]; self.w[j][:3, 3] = c + r @ (self.w[j][:3, 3] - c)
    def move(self, d): self.w[:, :3, 3] += np.asarray(d)
    def reach(self, side, limb, target, pole):
        """Two-bone reach: a hand or foot to a place, elbow or knee towards `pole`."""
        a, b, c = [f'{side} {n}' for n in (('UpperArm', 'Forearm', 'Hand') if limb == 'arm' else ('Thigh', 'Calf', 'Foot'))]
        A, l1, l2 = self.at(a), np.linalg.norm(self.at(b) - self.at(a)), np.linalg.norm(self.at(c) - self.at(b))
        d = np.asarray(target, float) - A; L = min(np.linalg.norm(d), (l1 + l2) * .995); d = unit(d)
        k = (l1 * l1 - l2 * l2 + L * L) / (2 * L); p = np.asarray(pole, float); p = unit(p - d * (p @ d))
        elbow = A + d * k + p * np.sqrt(max(l1 * l1 - k * k, 0))
        self.turn(a, arc(self.at(b) - A, elbow - A)); self.turn(b, arc(self.at(c) - self.at(b), A + d * L - self.at(b)))
    def palm(self, side):
        """Where the fingers point and where the palm faces, now."""
        h, i = INDEX[f'{side} Hand'], INDEX[f'{side} Finger2']; f = self.w[i][:3, 3] - self.w[h][:3, 3]
        t = self.at(f'{side} Finger0') - self.w[h][:3, 3]; n = np.cross(f, t) * (1 if side == 'L' else -1)
        return unit(f), unit(n)
    def hand(self, side, fingers, palm, curl=0., thumb=0.):
        """Point the fingers one way with the palm facing another, and close them by `curl`."""
        self.turn(f'{side} Hand', frame(fingers, palm) @ frame(*self.palm(side)).T)
        f, n = self.palm(side); axis = np.cross(f, n)
        def bend(joint, a, ax): s = np.sin(a / 2); self.turn(joint, matrix(np.append(unit(ax) * s, np.cos(a / 2))))
        for j in ('Finger2', 'Finger21'): bend(f'{side} {j}', curl, axis)
        if thumb: bend(f'{side} Finger0', thumb, axis)


def skin(person, world, points, joints, weights):
    """Where a body's points go in a pose."""
    inv = np.linalg.inv(person['rest']); m = world @ inv; out = np.zeros_like(points)
    h = np.c_[points, np.ones(len(points))]
    for k in range(joints.shape[1]): out += weights[:, k:k + 1] * np.einsum('nij,nj->ni', m[joints[:, k]], h)[:, :3]
    return out


def body(person, keep=3):
    """Points, and the joints and weights that move them (the strongest `keep`)."""
    me = person['mesh'].data; n = len(me.vertices); co = np.empty(n * 3); me.vertices.foreach_get('co', co)
    pts = (np.c_[co.reshape(-1, 3), np.ones(n)] @ person['place'].T)[:, :3]
    table = np.zeros((n, len(BONES))); to = [stands_for(g.name) for g in person['mesh'].vertex_groups]
    for v in me.vertices:
        for g in v.groups: table[v.index, to[g.group]] += g.weight
    j = np.argsort(-table, 1)[:, :keep]; w = np.take_along_axis(table, j, 1); w /= np.maximum(w.sum(1, keepdims=True), 1e-6)
    return pts, j, w
