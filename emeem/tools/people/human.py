"""
tools/people/human.py  -  reads MakeHuman's data and stands a body in it.

MakeHuman's core assets (base mesh, shapes, skins, the team's own clothes) are
CC0: https://static.makehumancommunity.org/about/license.html. What is read here
is the copy of them in the npm package `makehuman-data` 0.0.2.

Out of this comes a body in METRES, feet near y = 0, facing +Z, its left hand at
+x, arms brought down and forward to the pose the game binds its skeleton in.
Nothing in this file is ever drawn or written out: it is what clothes are put on.
"""
import json
import numpy as np
from .mesh import frame, axis_angle, half

ARM_OUT = 0.50        # the arms' angle off vertical in the bind pose, radians
FLEX = 0.34           # how much the elbows are bent in it
NB = 19158

# The skeleton the game uses. Parents first, left before right.
BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'eyeL', 'eyeR', 'clavL', 'clavR', 'armL', 'armR', 'sholL', 'sholR',
         'foreL', 'foreR', 'elbL', 'elbR', 'twistL', 'twistR', 'handL', 'handR', 'thumbL', 'thumbR', 'idxL', 'idxR', 'idyL', 'idyR',
         'fingL', 'fingR', 'tipL', 'tipR', 'thighL', 'thighR', 'hipL', 'hipR', 'shinL', 'shinR', 'kneeL', 'kneeR', 'footL', 'footR', 'toeL', 'toeR',
         'swing', 'swingL', 'swingR']
B = {n: i for i, n in enumerate(BONES)}
MAP = [('spine05', 'pelvis'), ('root', 'pelvis'), ('pelvis', 'pelvis'), ('spine04', 'spine'), ('spine03', 'spine'), ('spine02', 'chest'), ('spine01', 'chest'), ('breast', 'chest'),
       ('neck', 'neck'), ('clavicle', 'clav'), ('shoulder01', 'clav'), ('upperarm', 'arm'), ('lowerarm01', 'fore'), ('lowerarm02', 'twist'), ('wrist', 'hand'), ('metacarpal', 'hand'),
       ('finger1', 'thumb'), ('finger2-1', 'idx'), ('finger2', 'idy'), ('finger3-1', 'fing'), ('finger4-1', 'fing'), ('finger5-1', 'fing'), ('finger', 'tip'),
       ('upperleg', 'thigh'), ('lowerleg', 'shin'), ('foot', 'foot'), ('toe', 'toe')]


def ours(name):
    """Which of our bones carries what this one of MakeHuman's carried."""
    side = name[-1] if name[-2:] in ('.L', '.R') else ''
    for k, v in MAP:
        if name.startswith(k): return B[v + side] if v + side in B else B[v]
    return B['head']      # every bone of the face: what the face does is done with shapes


def faces(d):
    """three.js's old JSON face stream: quads, their texture corners, their material."""
    F, i, V, U, M = d['faces'], 0, [], [], []
    while i < len(F):
        t = F[i]; i += 1; n = 4 if t & 1 else 3
        V.append(F[i:i + n] + [-1] * (4 - n)); i += n
        M.append(F[i] if t & 2 else 0); i += 1 if t & 2 else 0
        i += 1 if t & 4 else 0
        U.append(F[i:i + n] + [-1] * (4 - n)) if t & 8 else U.append([-1] * 4); i += n if t & 8 else 0
        i += (1 if t & 16 else 0) + (n if t & 32 else 0) + (1 if t & 64 else 0) + (n if t & 128 else 0)
    return np.array(V), np.array(U), np.array(M)


def sided(name, lib): return [name] if name in lib.index else [name.replace('*', s, 1) for s in ('left', 'right')]


class Library:
    def __init__(self, root):
        self.root = root; self.data = root + '/public/data/'
        self.names = [t[len('data/targets/'):-len('.target')] for t in sorted(json.load(open(root + '/src/json/targets/target-list.json'))['targets'])]
        self.index = {n: i for i, n in enumerate(self.names)}
        self.bin = np.memmap(self.data + 'targets/targets.bin', dtype=np.int16, mode='r', shape=(len(self.names), NB * 3))
        d = json.load(open(self.data + 'models/human_full_size.json')); self.base = np.array(d['vertices']).reshape(-1, 3)
        self.quads, self.uvq, self.mat = faces(d); self.uv = np.array(d['uvs'][0]).reshape(-1, 2)
        self.matname = [m['DbgName'] for m in d['materials']]
        self.joint = {k: np.array(v) for k, v in d['metadata']['joint_pos_idxs'].items()}
        self.bones = [b['name'].replace('____head', '') for b in d['bones']]
        rig = json.load(open(root + '/src/json/rigs/default.json'))['bones']; self.parent = {k: v['parent'] for k, v in rig.items()}
        self.W = self.weights(d, NB)

    def weights(self, d, n):
        """(n, 163 or so) weights on MakeHuman's own bones."""
        k = d['influencesPerVertex']; I = np.array(d['skinIndices']).reshape(-1, k); W = np.array(d['skinWeights'], float).reshape(-1, k)
        names = sorted(self.parent); at = {m: i for i, m in enumerate(names)}; self.names163 = names
        remap = np.array([at.get(b, at['root']) for b in self.bones]); out = np.zeros((n, len(names)))
        for c in range(k): np.add.at(out, (np.arange(len(I)), remap[I[:, c]]), W[:, c])
        return out / np.maximum(out.sum(1, keepdims=True), 1e-9)

    def target(self, name):
        return self.bin[self.index[name]].reshape(-1, 3) * 1e-3

    def proxy(self, kind, name):
        d = json.load(open(f'{self.data}proxies/{kind}/{name}/{name}.json')); V, U, _ = faces(d)
        n = len(d['ref_vIdxs'])
        return {'name': name, 'quads': V, 'uvq': U, 'uv': np.array(d['uvs'][0]).reshape(-1, 2), 'ref': np.array(d['ref_vIdxs']), 'w': np.array(d['weights'], float), 'off': np.array(d['offsets'], float), 'n': n, 'W': self.weights(d, n)}


class Human:
    """One body: the base mesh with its shapes added, scaled, and posed."""
    def __init__(self, lib, sex, years, height, muscle=0.5, weight=0.5, face=(), rest=()):
        self.lib = lib; V = lib.base.copy()
        a = (years - 1) / 48 if years < 25 else 0.5 + (years - 25) / 130       # MakeHuman's own slider
        young = 1 - (a - 0.5) * 2 if a >= 0.5 else max(0, (a - 0.1875) * 3.2); old = max(0, (a - 0.5) * 2)
        baby = max(0, 1 - a * 5.333); child = max(0, min(1, 5.333 * a) - (young if a < 0.5 else 1))
        ages = {'baby': baby, 'child': child, 'young': young, 'old': old}
        tri = lambda x: {'min': max(0, 1 - 2 * x), 'average': 1 - abs(2 * x - 1), 'max': max(0, 2 * x - 1)}
        for age, wa in ages.items():
            if wa <= 0: continue
            V = V + wa * lib.target(f'macrodetails/caucasian-{sex}-{age}')
            for m, wm in tri(muscle).items():
                for g, wg in tri(weight).items():
                    if wm * wg > 0: V = V + wa * wm * wg * lib.target(f'macrodetails/universal-{sex}-{age}-{m}muscle-{g}weight')
        self.ages = ages; self.sex = sex
        for name, k in face:
            for n in ([name] if name in lib.index else [name.replace('*', 'l-', 1), name.replace('*', 'r-', 1)]): V = V + k * lib.target(n)
        # What the face does when nobody asks anything of it. It is in the body itself, so lids, lashes, teeth and paint all sit where it puts them.
        for name, k in rest:
            for n in sided('expression/units/caucasian/' + name, lib): V = V + k * lib.target(n)
        self.rest = V; body = V[:13380]; self.scale = height / (np.ptp(body[:, 1]) * 0.1) * 0.1; self.floor = body[:, 1].min()
        self.size = height / 0.1 / 16.66 / 1.0                                  # against the base mesh, for the gap a cloth keeps
        self.pose()

    def metres(self, V): return (V - [0, self.floor, 0]) * self.scale

    def J0(self, n, end='head'): return self.metres(self.rest)[self.lib.joint[f'{n}____{end}']].mean(0)

    def pose(self):
        """Arms down and a little bent, palms in. Legs and back stay as they were made."""
        lib = self.lib; G = {}                                                  # bone -> (rotation, offset)
        turn = {}
        for s, side in ((1, 'L'), (-1, 'R')):
            S, E, H = (self.J0(f'{n}.{side}') for n in ('upperarm01', 'lowerarm01', 'wrist'))
            K1, K4 = self.J0(f'finger2-1.{side}'), self.J0(f'finger5-1.{side}'); K = (self.J0(f'finger3-1.{side}') + self.J0(f'finger4-1.{side}')) / 2
            down = np.array([s * np.sin(ARM_OUT), -np.cos(ARM_OUT), 0]); fore = axis_angle(frame(-down, [0, 0, 1])[:, 0], -FLEX) @ down
            Ra = frame(-down, [0, 0, 1]) @ frame(S - E, H - E).T
            Rf = frame(-fore, [0, 0, 1]) @ frame(E - H, S - E).T
            # Thumb side forward and a little in, the way a hand hangs.
            Rh = frame(-fore, [-s * 0.18, 0, 1]) @ frame(H - K, K1 - K4).T
            Rh = axis_angle([0, 0, 1], s * 0.05) @ Rh
            turn[f'upperarm01.{side}'] = Ra; turn[f'lowerarm01.{side}'] = Rf; turn[f'lowerarm02.{side}'] = half(Rh @ Rf.T, 0.5) @ Rf; turn[f'wrist.{side}'] = Rh
        for s, side in ((1, 'L'), (-1, 'R')): turn.setdefault(f'foot.{side}', np.eye(3))
        order = []
        def visit(b):
            if b in order: return
            if self.lib.parent[b]: visit(self.lib.parent[b])
            order.append(b)
        for b in lib.parent: visit(b)
        for b in order:
            p = lib.parent[b]; h = self.J0(b); Rp, op = G[p] if p else (np.eye(3), np.zeros(3))
            at = Rp @ h + op; R = turn.get(b, Rp); G[b] = (R, at - R @ h)
        self.G = G; self.R = np.stack([G[b][0] for b in lib.names163]); self.o = np.stack([G[b][1] for b in lib.names163])
        self.V = self.skin(self.metres(self.rest), lib.W)

    def skin(self, P, W):
        return np.einsum('nb,bij,nj->ni', W, self.R, P, optimize=True) + W @ self.o

    def shape(self, name, k=1.0):
        """What a shape of the face does to the posed body (the head itself is never turned)."""
        d = np.zeros((NB, 3))
        for n in sided(name, self.lib): d = d + self.lib.target(n) * k * self.scale
        return d

    def J(self, n, end='head'):
        return self._joint(n, end)

    def _joint(self, n, end):
        R, o = self.G[n]; return R @ self.J0(n, end) + o

    def fit(self, p, k=1.0):
        """Puts a piece of clothing, hair or a tooth on him: where, and on which bones."""
        P = (self.rest[p['ref']] * p['w'][:, :, None]).sum(1) + p['off'] * k
        return self.skin(self.metres(P), p['W']), p['W']

    def ours(self, W163):
        out = np.zeros((len(W163), len(BONES)))
        for i, n in enumerate(self.lib.names163): out[:, ours(n)] += W163[:, i]
        return halves(out)

    def joints(self):
        """Where each of our bones turns."""
        J = {'pelvis': (self.J('upperleg01.L') + self.J('upperleg01.R')) / 2 * [0, 1, 1], 'spine': self.J('spine04'), 'chest': self.J('spine02'), 'neck': self.J('neck01'), 'head': self.J('head')}
        for s in 'LR':
            m = {'eye': 'eye', 'clav': 'clavicle', 'arm': 'upperarm01', 'fore': 'lowerarm01', 'twist': 'lowerarm02', 'hand': 'wrist', 'thumb': 'finger1-1', 'idx': 'finger2-1', 'idy': 'finger2-2', 'thigh': 'upperleg01', 'shin': 'lowerleg01', 'foot': 'foot'}
            for k, n in m.items(): J[k + s] = self.J(f'{n}.{s}')
            J['fing' + s] = (self.J(f'finger3-1.{s}') + self.J(f'finger4-1.{s}')) / 2; J['tip' + s] = (self.J(f'finger3-2.{s}') + self.J(f'finger4-2.{s}')) / 2
            J['toe' + s] = (self.J(f'toe1-1.{s}') + self.J(f'toe3-1.{s}')) / 2
            J['twist' + s] = (J['fore' + s] * 0.45 + J['hand' + s] * 0.55)
            J['shol' + s] = J['arm' + s]; J['elb' + s] = J['fore' + s]; J['hip' + s] = J['thigh' + s]; J['knee' + s] = J['shin' + s]
        return J


PAIRS = [(a + s, b + s if b + s in B else b, c + s) for s in 'LR' for a, b, c in (('arm', 'clav', 'shol'), ('fore', 'arm', 'elb'), ('thigh', 'pelvis', 'hip'), ('shin', 'thigh', 'knee'))]


def halves(W):
    """
    Skin halfway round a joint is carried by a bone that turns half as far. That
    one idea is what keeps an elbow from folding flat and a raised shoulder from
    wringing like a towel.
    """
    W = W.copy()
    for child, parent, mid in PAIRS:
        a, b = W[:, B[parent]].copy(), W[:, B[child]].copy()
        m = 2 * np.minimum(a, b); W[:, B[mid]] += m; W[:, B[parent]] -= m / 2; W[:, B[child]] -= m / 2
    return W / np.maximum(W.sum(1, keepdims=True), 1e-9)


def four(W):
    """The heaviest four, as bytes that add up to 255."""
    I = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, I, 1); w = w / w.sum(1, keepdims=True); q = np.floor(w * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    return np.where(q > 0, I, 0).astype(np.uint8), q.astype(np.uint8)
