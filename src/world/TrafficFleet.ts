import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { fleetMaterials, loadCarTemplate, type CarId } from '../car/CarModel';
import type { Civilian, Kind } from '../core/Traffic';
import { angleDelta, lerp, smoothstep } from '../util/math';
import { streetHeight, streetPitch, streetRoll } from './height';
import { mergeAll } from './roadkit';

/** Beyond `NEAR` the coarse model is used; beyond `FAR` nothing is drawn. */
const NEAR = 26, FAR = 340;
/** The rows of the patch of road a car lights up, in metres ahead of its middle. */
const ROWS = [-7.5, -2.6, 3, 9, 15, 21];

/** What each kind is made from. A family saloon is the Evo without the wing it was given for rallying. */
const MODEL: Partial<Record<Kind, { car: CarId; wing?: { z: number; y: number } }>> = {
  saloon: { car: 'evo', wing: { z: -1.85, y: 1.125 } }, taxi: { car: 'evo', wing: { z: -1.85, y: 1.125 } }, coupe: { car: 's15', wing: { z: -1.85, y: .93 } },
};
const PAINTS: Record<Kind, number[]> = {
  saloon: [0xb9bec6, 0xe4e4e0, 0x23262d, 0x1d2c4d, 0x6d6a62], coupe: [0xd8d9dc, 0x551620, 0x3a4048, 0x24423a],
  taxi: [0xf0a81c, 0x17191f, 0x1f7a4c], van: [0xe6e6e2, 0xaeb4bb, 0x2c3a52], truck: [0xe9ebec, 0x2c5f9e, 0xd6d9dc],
};

type Lamps = { head: THREE.Vector3; tail: THREE.Vector3 };
type Shape = { geometry: THREE.BufferGeometry; kinds: Kind[]; level: 'near' | 'far' | 'both'; hub?: THREE.Vector3; radius?: number };
type Use = { mesh: THREE.BatchedMesh; id: number; level: Shape['level']; hub?: THREE.Vector3; radius: number; lamp?: 'head' | 'tail' };

type Point = [z: number, y: number, round?: number];

/** A side view, as [metres forward, metres up, radius of the corner], pulled out to a width. The sides lean in above the belt line. */
function pull(outline: Point[], width: number, round = 0, lean = .10): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [], n = outline.length, at2 = ([z, y]: Point) => new THREE.Vector2(z, y);
  outline.forEach((corner, i) => {
    const p = at2(corner), r = corner[2];
    if (!r) { points.push(p); return; }
    const before = at2(outline[(i + n - 1) % n]), after = at2(outline[(i + 1) % n]);
    const a = p.clone().lerp(before, Math.min(.49, r / p.distanceTo(before))), b = p.clone().lerp(after, Math.min(.49, r / p.distanceTo(after)));
    for (let k = 0; k <= 5; k++) { const t = k / 5; points.push(a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(p, 2 * t * (1 - t)).addScaledVector(b, t * t)); }
  });
  let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: width - round * 2, bevelEnabled: round > 0, bevelSize: round * .8, bevelThickness: round, bevelOffset: -round * .8, bevelSegments: 4, steps: 1, curveSegments: 1 });
  g.rotateY(-Math.PI / 2).translate(width / 2 - round, 0, 0);
  const at = g.getAttribute('position');
  if (lean) for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) * (1 - lean * smoothstep(1.02, 1.95, at.getY(i))));
  g.deleteAttribute('uv');
  if (round) g = toCreasedNormals(g, .62);
  return g;
}
/** The way over a wheel for an outline that runs forward to back along its lower edge. */
const arch = (z: number, radius: number, bottom: number, wheel: number): Point[] => {
  const from = Math.asin((bottom - wheel) / radius);
  return Array.from({ length: 13 }, (_, i) => { const a = from + (Math.PI - 2 * from) * i / 12; return [z + Math.cos(a) * radius, wheel + Math.sin(a) * radius]; });
};
/** A pane lying on a slope seen from the side, `out` metres off its surface. */
function pane(from: Point, to: Point, width: number, out: number, lean = .10): THREE.BufferGeometry {
  const dz = to[0] - from[0], dy = to[1] - from[1], size = Math.hypot(dz, dy), nz = dy / size, ny = -dz / size;
  const off = ([z, y]: Point, by: number): Point => [z + nz * by, y + ny * by];
  return pull([off(from, out - .03), off(to, out - .03), off(to, out), off(from, out)], width, 0, lean);
}
const box = (x: number, y: number, z: number, w: number, h: number, d: number) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z); g.deleteAttribute('uv'); return g; };
const tinted = (g: THREE.BufferGeometry, hex: number) => {
  const c = new THREE.Color(hex), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
const wheels = (radius: number, x: number, at: number[], into: THREE.BufferGeometry[]) => {
  for (const z of at) for (const s of [-1, 1]) {
    for (const [r, w, off, hex] of [[radius, .22, 0, 0x0c0c0e], [radius * .64, .02, .112, 0x9aa0a8], [radius * .44, .02, .117, 0x4a4e55], [radius * .2, .03, .125, 0xa2a7ae]] as const) {
      const g = new THREE.CylinderGeometry(r, r, w, 22).rotateZ(Math.PI / 2).translate(s * (x + off), radius, z);
      g.deleteAttribute('uv');
      into.push(tinted(g, hex));
    }
    // The dark inside the arch, set back from the bodywork.
    into.push(tinted(box(s * (x - .16), radius + .10, z, .30, radius * 1.9, radius * 2.5), 0x050506));
  }
};

interface Carriage { paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry; lit: THREE.BufferGeometry; lamps: Lamps }

/** The sort of van every plumber has. */
function van(): Carriage {
  const w = 1.74, trim: THREE.BufferGeometry[] = [], lit: THREE.BufferGeometry[] = [];
  const paint = [pull([
    [-2.28, .36, .06], [-2.30, 1.02, .2], [-2.23, 1.94, .17], [1.16, 1.96, .34], [1.98, 1.09, .22], [2.27, .90, .14], [2.29, .36, .08],
    ...arch(1.42, .385, .36, .32), ...arch(-1.36, .385, .36, .32),
  ], w, .09)];
  // Shut lines: two doors in front, a sliding one behind.
  for (const s of [-1, 1]) {
    for (const z of [1.66, .61, -.58]) { const line = pull([[z, .44], [z, 1.06], [z - .014, 1.06], [z - .014, .44]], w + .012); trim.push(tinted(line, 0x2b2d31)); }
    for (const z of [.72, -.46]) trim.push(tinted(box(s * .872, .98, z, .03, .035, .15), 0x1b1d21));
  }
  const glass = [
    pull([[.66, 1.12, .05], [.66, 1.70, .05], [1.10, 1.70, .1], [1.62, 1.12, .05]], w + .02), pull([[-.53, 1.12, .06], [-.53, 1.70, .06], [.57, 1.70, .06], [.57, 1.12, .06]], w + .02),
    pull([[-1.98, 1.12, .06], [-1.94, 1.70, .1], [-.64, 1.70, .06], [-.64, 1.12, .06]], w + .02),
    // Each pane is laid so that its outside is on the right hand of the way from one end to the other.
    pane([1.89, 1.185], [1.33, 1.78], 1.50, .012), pane([-2.246, 1.74], [-2.292, 1.12], 1.34, .012),
  ];
  for (const [z, y, h] of [[2.245, .48, .20], [-2.255, .46, .20]] as const) trim.push(tinted(box(0, y, z, 1.64, h, .12), 0x1b1d21));
  trim.push(tinted(box(0, .76, 2.285, .90, .10, .03), 0x15171b), tinted(box(0, .48, 2.315, .36, .13, .02), 0xd8d8d0), tinted(box(0, .78, -2.305, .36, .13, .02), 0xd8d8d0));
  for (const s of [-1, 1]) {
    trim.push(tinted(box(s * .96, 1.22, 1.50, .15, .21, .07), 0x17181b), tinted(box(s * .868, .70, .03, .02, .05, 1.9), 0x1b1d21));
    lit.push(tinted(box(s * .64, .76, 2.272, .29, .15, .05), 0xfff0d2), tinted(box(s * .74, .98, -2.292, .11, .40, .03), 0xe01408));
  }
  wheels(.32, .745, [1.42, -1.36], trim);
  return { paint: mergeAll(paint)!, glass: mergeAll(glass)!, trim: mergeAll(trim)!, lit: mergeAll(lit)!, lamps: { head: new THREE.Vector3(.64, .76, 2.32), tail: new THREE.Vector3(.74, .98, -2.33) } };
}

/** Two tonnes of somebody's parcels. */
function truck(): Carriage {
  const trim: THREE.BufferGeometry[] = [], lit: THREE.BufferGeometry[] = [];
  const paint = [pull([[1.28, .56, .05], [1.28, 2.14, .16], [2.60, 2.16, .24], [2.89, 1.24, .2], [2.93, .46, .1], ...arch(2.06, .455, .46, .38), [1.5, .56]], 1.86, .09, .05)];
  for (const s of [-1, 1]) trim.push(tinted(box(s * .925, 1.13, 1.62, .03, .04, .16), 0x1b1d21));
  trim.push(tinted(pull([[1.50, .62], [1.50, 1.24], [1.486, 1.24], [1.486, .62]], 1.872, 0, .05), 0x2b2d31));
  const glass = [pane([2.865, 1.34], [2.655, 2.00], 1.60, .012, .05), pull([[1.60, 1.27, .05], [1.60, 1.92, .07], [2.40, 1.92, .1], [2.60, 1.27, .05]], 1.88, 0, .05)];
  const load = pull([[-2.94, .96, .05], [-2.94, 2.90, .07], [1.18, 2.90, .09], [1.18, .96, .05]], 1.98, .05, 0);
  trim.push(tinted(load, 0xd3d6d9));
  // Corner rails and a stripe, so that the box does not read as a wall.
  for (const s of [-1, 1]) {
    trim.push(tinted(box(s * .995, 1.02, -.87, .03, .10, 4.1), 0x7d838b), tinted(box(s * .995, 2.83, -.87, .03, .09, 4.1), 0x7d838b), tinted(box(s * .994, 1.62, -.87, .02, .30, 4.02), 0x27508c));
    trim.push(tinted(box(s * .96, 1.92, -2.955, .06, 1.86, .03), 0x7d838b), tinted(box(s * 1.05, 1.62, 2.62, .16, .36, .07), 0x17181b), tinted(box(s * .62, .62, -2.30, .46, .50, .03), 0x0b0b0d));
    lit.push(tinted(box(s * .68, .80, 2.915, .30, .17, .05), 0xfff0d2), tinted(box(s * .74, .80, -2.955, .40, .13, .04), 0xff1a10), tinted(box(s * .88, 2.90, 1.10, .08, .05, .05), 0xffa028));
  }
  trim.push(tinted(box(0, 1.92, -2.96, .03, 1.86, .03), 0x6d737b), tinted(box(0, .72, -.8, .86, .26, 4.2), 0x17181b), tinted(box(0, .70, -2.92, 1.84, .10, .07), 0x33363c),
    tinted(box(0, .54, 2.90, 1.80, .22, .12), 0x2a2d32), tinted(box(0, 1.02, 2.912, 1.06, .14, .03), 0x15171b), tinted(box(0, .56, 2.975, .36, .14, .02), 0x1f7a4c), tinted(box(0, .56, -2.97, .36, .14, .02), 0x1f7a4c));
  wheels(.38, .79, [2.06, -1.72], trim);
  // The rear axle carries twins.
  wheels(.38, .55, [-1.72], trim);
  return { paint: mergeAll(paint)!, glass: mergeAll(glass)!, trim: mergeAll(trim)!, lit: mergeAll(lit)!, lamps: { head: new THREE.Vector3(.68, .80, 2.97), tail: new THREE.Vector3(.74, .80, -2.99) } };
}

/** The same shape without whatever stands up behind `z` and above `y`. */
function without(geometry: THREE.BufferGeometry, cut?: { z: number; y: number }): THREE.BufferGeometry {
  if (!cut) return geometry;
  const at = geometry.getAttribute('position'), index = geometry.index!, keep: number[] = [];
  const mean = (of: 'getZ' | 'getY', a: number, b: number, c: number) => (at[of](a) + at[of](b) + at[of](c)) / 3;
  for (let i = 0; i < index.count; i += 3) { const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2); if (mean('getZ', a, b, c) > cut.z || mean('getY', a, b, c) < cut.y) keep.push(a, b, c); }
  const g = new THREE.BufferGeometry().setIndex(keep);
  for (const [name, attribute] of Object.entries(geometry.attributes)) g.setAttribute(name, attribute);
  return g;
}

const SMALL = new THREE.Matrix4().makeScale(0, 0, 0);

/** Draws the ordinary cars: one batch for each finish, one draw for all their lamps and one for the road under them. */
export class TrafficFleet {
  readonly group = new THREE.Group();
  private readonly uses: Use[][];
  private readonly lamps: Lamps[] = [];
  private readonly shown: ('near' | 'far' | undefined)[];
  private glare!: THREE.InstancedBufferGeometry;
  private road!: THREE.InstancedBufferGeometry;
  private readonly pose = new THREE.Matrix4();
  private readonly turn = new THREE.Euler(0, 0, 0, 'YXZ');
  private time = 0;

  private constructor(private readonly cars: readonly Civilian[]) {
    this.group.name = 'traffic';
    this.group.visible = false;
    this.uses = cars.map(() => []);
    this.shown = cars.map(() => undefined);
  }

  static async create(cars: readonly Civilian[]): Promise<TrafficFleet> {
    const fleet = new TrafficFleet(cars), kinds = Object.keys(MODEL) as Kind[];
    const templates = new Map(await Promise.all([...new Set(kinds.map(k => MODEL[k]!.car))].map(async id => [id, await loadCarTemplate(id)] as const)));
    const materials = fleetMaterials();
    for (const role of Object.keys(materials) as (keyof typeof materials)[]) {
      const shapes: Shape[] = [];
      for (const [id, t] of templates) {
        const mine = kinds.filter(k => MODEL[k]!.car === id), { wing } = MODEL[mine[0]]!;
        for (const p of t.body[1]) if (p.role === role) shapes.push({ geometry: without(p.geometry, wing), kinds: mine, level: 'near' });
        for (const p of t.body[2]) if (p.role === role) shapes.push({ geometry: without(p.geometry, wing), kinds: mine, level: 'far' });
        for (const p of t.wheel[1]) if (p.role === role) for (const hub of t.hubs) shapes.push({ geometry: p.geometry, kinds: mine, level: 'near', hub, radius: t.radius });
      }
      fleet.batch(shapes, materials[role], role === 'paint', role === 'headlight' ? 'head' : role === 'taillight' ? 'tail' : undefined, role === 'glass' || role === 'lens' ? 4 : 0);
    }
    const made: [Kind, Carriage][] = [['van', van()], ['truck', truck()]];
    const all = (part: 'paint' | 'glass' | 'trim' | 'lit'): Shape[] => made.map(([kind, c]) => ({ geometry: c[part], kinds: [kind], level: 'both' }));
    fleet.batch(all('paint'), new THREE.MeshPhysicalMaterial({ metalness: .2, roughness: .38, clearcoat: .7, clearcoatRoughness: .12 }), true);
    fleet.batch(all('glass'), new THREE.MeshStandardMaterial({ color: 0x0b1019, metalness: .5, roughness: .08 }));
    fleet.batch(all('trim'), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .15, roughness: .55 }));
    fleet.batch(all('lit'), new THREE.MeshBasicMaterial({ vertexColors: true }));
    // The sign on a taxi's roof.
    const sign = mergeAll([tinted(pull([[-.14, 1.37], [-.10, 1.60], [.05, 1.60], [.10, 1.37]], .52, .03, 0), 0xffdf9a)])!;
    fleet.batch([{ geometry: sign, kinds: ['taxi'], level: 'both' }], new THREE.MeshBasicMaterial({ vertexColors: true }));

    for (const car of cars) {
      const model = MODEL[car.kind], t = model && templates.get(model.car)!, own = made.find(([kind]) => kind === car.kind)?.[1];
      // Not every model says where its lamps are.
      const spot = (found: THREE.Vector3 | undefined, otherwise: number[]) => { const p = found?.clone() ?? new THREE.Vector3(...otherwise); return p.setX(Math.abs(p.x)); };
      fleet.lamps.push(own?.lamps ?? { head: spot(t!.headlights[0], [.62, .66, 2.05]), tail: spot(t!.taillights[0], [.66, .86, -2.12]) });
    }
    fleet.addGlare();
    fleet.addRoad();
    return fleet;
  }

  private batch(shapes: Shape[], material: THREE.Material, paint = false, lamp?: 'head' | 'tail', order = 0): void {
    const owners = shapes.map(s => this.cars.filter(c => s.kinds.includes(c.kind))), total = owners.reduce((n, o) => n + o.length, 0);
    if (!total) return;
    // Batches need matching attributes; keep only what every shape carries, and give each an index.
    const names = Object.keys(shapes[0].geometry.attributes).filter(n => shapes.every(s => s.geometry.attributes[n]));
    const packed = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    for (const { geometry } of shapes) {
      if (packed.has(geometry)) continue;
      const g = new THREE.BufferGeometry().setIndex(geometry.index ?? [...Array(geometry.getAttribute('position').count).keys()]);
      for (const n of names) g.setAttribute(n, geometry.attributes[n]);
      packed.set(geometry, g);
    }
    const sum = (of: (g: THREE.BufferGeometry) => number) => [...packed.values()].reduce((n, g) => n + of(g), 0);
    const mesh = new THREE.BatchedMesh(total, sum(g => g.attributes.position.count), sum(g => g.index!.count), material);
    mesh.sortObjects = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.layers.enable(1);
    const ids = new Map([...packed].map(([from, g]) => [from, mesh.addGeometry(g)]));
    const white = new THREE.Color(1, 1, 1);
    shapes.forEach((s, k) => owners[k].forEach(car => {
      const id = mesh.addInstance(ids.get(s.geometry)!), i = this.cars.indexOf(car);
      const nth = this.cars.filter(c => c.kind === car.kind).indexOf(car);
      mesh.setMatrixAt(id, SMALL);
      mesh.setColorAt(id, paint ? new THREE.Color(PAINTS[car.kind][nth % PAINTS[car.kind].length]) : white);
      mesh.setVisibleAt(id, false);
      this.uses[i].push({ mesh, id, level: s.level, hub: s.hub, radius: s.radius ?? 1, lamp });
    }));
    this.group.add(mesh);
  }

  /** Halos round the lamps, which is all there is to see of a car far down the road. Ordinary bulbs are yellower than a racer's. */
  private addGlare(): void {
    const g = this.glare = new THREE.InstancedBufferGeometry(), n = this.cars.length * 8;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, size] of [['aAt', 3], ['aAim', 3], ['aTint', 4]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: `
        attribute vec3 aAt, aAim; attribute vec4 aTint;
        varying vec2 q; varying vec3 tint;
        void main() {
          vec4 view = viewMatrix * vec4(aAt, 1.);
          float aim = max(dot(normalize((viewMatrix * vec4(aAim, 0.)).xyz), normalize(-view.xyz)), 0.);
          float distance = -view.z, head = step(aTint.w, 1.5) * step(.5, aTint.w);
          float size = head > .5 ? .34 + distance * .019 : .26 + distance * .0105;
          float level = (head > .5 ? pow(aim, 5.) * .8 : pow(aim, 1.4)) * step(.5, aTint.w) * (1. - smoothstep(250., 340., distance));
          tint = aTint.rgb * level;
          view.xyz *= 1. - min(.35, distance * .05) / max(distance, .5);
          view.xy += position.xy * size * step(.01, level);
          q = position.xy;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec2 q; varying vec3 tint;
        void main() {
          float r = length(q);
          float glow = exp(-r * r * 9.) * .7 + exp(-r * 4.2) * .5;
          float streak = exp(-abs(q.y) * 26.) * exp(-abs(q.x) * 2.6) * .35;
          gl_FragColor = vec4(tint * (glow + streak) * (1. - smoothstep(.75, 1., r)), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    mesh.layers.enable(1);
    this.group.add(mesh);
  }

  /** What each car does to the road: the shadow under it, two pools of light in front and a red one behind. Follows the slope. */
  private addRoad(): void {
    const g = this.road = new THREE.InstancedBufferGeometry(), at: number[] = [], index: number[] = [];
    ROWS.forEach((z, r) => { for (const x of [-4, 4]) at.push(x, r, z); });
    for (let r = 0; r + 1 < ROWS.length; r++) { const k = r * 2; index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setIndex(index);
    const n = this.cars.length;
    for (const [name, size] of [['aSpot', 4], ['aLow', 3], ['aHigh', 3], ['aLamp', 4]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: `
        attribute vec4 aSpot, aLamp; attribute vec3 aLow, aHigh;
        varying vec2 p, w, eye; varying vec4 lamp; varying float rise;
        void main() {
          // aSpot: x, z, sine and cosine of the heading. Each row of the patch has its own height.
          vec2 ahead = aSpot.zw, left = vec2(ahead.y, -ahead.x);
          int row = int(position.y + .5);
          float y = row < 3 ? aLow[row] : aHigh[row - 3];
          p = position.xz; lamp = aLamp;
          w = aSpot.xy + ahead * p.y + left * p.x;
          vec2 to = cameraPosition.xz - aSpot.xy;
          eye = vec2(dot(to, left), dot(to, ahead));
          rise = cameraPosition.y - aLow.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(w.x, y + .03, w.y, 1.);
        }`,
      fragmentShader: `
        varying vec2 p, w, eye; varying vec4 lamp; varying float rise;
        float hash(vec2 q) { q = fract(q * vec2(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
        float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
        void main() {
          // lamp: brightness of the tail lamps, how far out they sit, half the length, and how much the car is drawn.
          vec2 q = abs(p) - vec2(.66, lamp.z - .42);
          float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
          float shadow = 1. - smoothstep(-.12, .56, d);
          float grit = .34 + 1.25 * noise(w * 13.) * (.45 + .75 * noise(w * 47.));
          vec3 light = vec3(0.), toEye = normalize(vec3(eye.x - p.x, rise, eye.y - p.y));
          vec2 sight = normalize(toEye.xz);
          for (float s = -1.; s < 2.; s += 2.) {
            vec2 h = p - vec2(s * .62, lamp.z - .2);
            float width = .42 + h.y * .17;
            light += vec3(1., .86, .62) * .030 * exp(-pow((h.x - s * h.y * .03) / width, 2.)) * smoothstep(.5, 4.5, h.y) / (1. + h.y * h.y * .014) * (1. - smoothstep(11., 18., h.y));
            vec2 r = p - vec2(s * lamp.y, .1 - lamp.z);
            light += vec3(1., .018, .012) * lamp.x * (.05 + .12 * step(1., lamp.x)) * exp(-abs(r.x) * 2.6) * smoothstep(.1, -.5, r.y) * exp(r.y * .5);
            // The lamp mirrored in the wet, smeared towards whoever is looking.
            vec3 halfway = normalize(toEye + normalize(vec3(s * lamp.y, .85, -lamp.z) - vec3(p.x, 0., p.y)));
            vec2 slope = halfway.xz / halfway.y;
            float across = dot(slope, vec2(-sight.y, sight.x)), down = dot(slope, sight);
            light += vec3(1., .035, .018) * lamp.x * exp(-across * across * 330. - down * down * 17.) * step(p.y, -lamp.z) * (.35 + .9 * grit) * (.15 + .85 * pow(1. - toEye.y, 3.)) * .6;
          }
          light *= (1. - smoothstep(3.1, 4., abs(p.x))) * smoothstep(-7.5, -6.2, p.y);
          gl_FragColor = vec4(light * grit, shadow * .93) * lamp.w;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  /** `alpha` is how far the picture is between the last two ticks of the simulation. */
  update(dt: number, alpha: number, eye: THREE.Vector3, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    this.time += dt;
    const { pose, turn } = this, part = new THREE.Matrix4(), spin = new THREE.Matrix4(), tint = new THREE.Color(), point = new THREE.Vector3(), aim = new THREE.Vector3();
    const at = this.glare.getAttribute('aAt') as THREE.InstancedBufferAttribute, aims = this.glare.getAttribute('aAim') as THREE.InstancedBufferAttribute, tints = this.glare.getAttribute('aTint') as THREE.InstancedBufferAttribute;
    const spots = this.road.getAttribute('aSpot') as THREE.InstancedBufferAttribute, low = this.road.getAttribute('aLow') as THREE.InstancedBufferAttribute, high = this.road.getAttribute('aHigh') as THREE.InstancedBufferAttribute, lit = this.road.getAttribute('aLamp') as THREE.InstancedBufferAttribute;
    const blink = this.time * 1.5 % 1 < .5;
    this.cars.forEach((car, i) => {
      const x = lerp(car.was.x, car.x, alpha), z = lerp(car.was.z, car.z, alpha), yaw = car.was.yaw + angleDelta(car.was.yaw, car.yaw) * alpha;
      const away = Math.hypot(x - eye.x, z - eye.z), level = away < NEAR ? 'near' : away < FAR ? 'far' : undefined;
      const tail = .5 + .75 * car.braking;
      turn.set(streetPitch(x, z, yaw), yaw, streetRoll(x, z, yaw));
      pose.makeRotationFromEuler(turn).setPosition(x, streetHeight(x, z), z);
      for (const use of this.uses[i]) {
        const on = !!level && (use.level === 'both' || use.level === level);
        if (this.shown[i] !== level) use.mesh.setVisibleAt(use.id, on);
        if (!on) continue;
        if (use.hub) {
          part.makeRotationX(car.rolled / use.radius % (Math.PI * 2));
          if (use.hub.x < 0) part.multiply(spin.makeRotationY(Math.PI));
          use.mesh.setMatrixAt(use.id, part.setPosition(use.hub).premultiply(pose));
        } else use.mesh.setMatrixAt(use.id, pose);
        if (use.lamp === 'tail') use.mesh.setColorAt(use.id, tint.setScalar(tail));
      }
      this.shown[i] = level;
      const { head, tail: back } = this.lamps[i];
      for (let k = 0; k < 8; k++) {
        const side = k % 2 ? -1 : 1, front = k < 2 || k === 4 || k === 5, n = i * 8 + k;
        point.copy(front ? head : back).setX(side * (front ? head : back).x);
        if (k > 3) { point.x += side * .16; point.y -= .05; }
        point.applyMatrix4(pose);
        aim.set(k > 3 ? side * .35 : 0, 0, front ? 1 : -1).transformDirection(pose);
        at.setXYZ(n, point.x, point.y, point.z);
        aims.setXYZ(n, aim.x, aim.y, aim.z);
        // Kind: 0 is out, 1 a headlight, 2 anything that is seen from the side as well.
        if (!level) tints.setXYZW(n, 0, 0, 0, 0);
        else if (k < 2) tints.setXYZW(n, 1, .88, .66, 1);
        else if (k < 4) tints.setXYZW(n, .30 * tail, .009 * tail, .005 * tail, 2);
        else tints.setXYZW(n, 1, .48, .05, car.loose && blink ? 2 : 0);
      }
      const sin = Math.sin(yaw), cos = Math.cos(yaw), y = (row: number) => level ? streetHeight(x + sin * ROWS[row], z + cos * ROWS[row]) : 0;
      spots.setXYZW(i, x, z, sin, cos);
      low.setXYZ(i, y(0), y(1), y(2));
      high.setXYZ(i, y(3), y(4), y(5));
      lit.setXYZW(i, tail, back.x, car.half, level ? 1 : 0);
    });
    for (const a of [at, aims, tints, spots, low, high, lit]) a.needsUpdate = true;
  }
}
