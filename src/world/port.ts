import * as THREE from 'three';
import { seeded } from './cityTextures';
import { modelFleet, type ParkingSpot } from './parked';
import { makeRadialGlow } from './roadkit';
import { Air, DAYS } from './island/air';
import type { Spectator } from './Crowd';
import { LONG, containerGeometry, containerPaint } from './dockyard';
import { clamp, lerp, smoothstep } from '../util/math';
import { BRIDGE, QUARTER_MILE, RAIL, RAMP, SPLIT, portStage, rampHeight } from './portStage';

const pale = 0xd3ccba, rust = 0x75432b, steel = 0x545655, black = 0x252425, amber = 0xf4b52a, red = 0xbb2820;
type XYZ = [number, number, number];
const CELL = 230, SEEN = 980;

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const a = document.createElement('canvas');
  a.width = w; a.height = h;
  draw(a.getContext('2d')!);
  const tex = new THREE.CanvasTexture(a);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Worn tyre paths, tar snakes, cut-and-fill repairs and scuffed paint. The strip has lanes and a double line, the rest of the road a dashed one. */
function pavement(rng: () => number, strip: boolean) {
  const W = 1024, H = 2048;
  const map = paint(W, H, c => {
    c.fillStyle = strip ? '#6a6663' : '#5d5b5a'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 85; i++) {
      c.fillStyle = rng() > .5 ? '#392f2826' : '#d5c3a413';
      c.fillRect(rng() * W, rng() * H, rng() * 105, 12 + rng() * 180);
    }
    for (let i = 0; i < 110; i++) {
      let x = rng() * W, y = rng() * H;
      const dx = (rng() - .5) * 13;
      c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 10 + rng() * 32; j++) c.lineTo(x += dx + rng() * 10 - 5, y += rng() * 9 - 2);
      c.strokeStyle = '#19141072'; c.lineWidth = .4 + rng() * 1.8; c.stroke();
    }
    // Where everybody drives the stone is polished and dark with rubber.
    for (let i = 0; i < 1500; i++) {
      const lane = strip ? (i % 2 ? 1 : -1) * (75 + Math.floor(rng() * 4) * 104) : (rng() - .5) * 560;
      c.fillStyle = rng() > .4 ? '#2219100d' : '#ab907408';
      c.fillRect(W / 2 + lane + (rng() - .5) * 43, rng() * H, 1 + rng() * 5, 10 + rng() * 460);
    }
    for (const side of [-1, 1]) {
      c.fillStyle = '#d4cfc0'; c.fillRect(W / 2 + side * 470 - 4, 0, 9, H);
      if (strip) {
        c.fillStyle = '#e2a431'; c.fillRect(W / 2 - 4 + side * 9, 0, 8, H);
        c.fillStyle = '#d4cfc0';
        for (let i = 0; i < 4; i++) c.fillRect(W / 2 + side * 236, i * 512, 8, 147);
      } else for (let i = 0; i < 4; i++) if (side > 0) c.fillRect(W / 2 - 5, i * 512, 10, 150);
      for (let i = 0; i < 2800; i++) {
        c.fillStyle = '#443f39aa'; c.fillRect(W / 2 + side * (strip ? [8, 232, 468] : [0, 468, 468])[i % 3] + rng() * 14 - 7, rng() * H, 1 + rng() * 3, rng() * 5);
      }
    }
    const image = c.getImageData(0, 0, W, H), a = image.data;
    for (let i = 0; i < a.length; i += 4) {
      const n = (rng() - .5) * 72 + (rng() - .5) * 38;
      a[i] += n; a[i + 1] += n; a[i + 2] += n;
    }
    c.putImageData(image, 0, 0);
  });
  return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: .016, roughness: .83, side: THREE.DoubleSide });
}

/** The crown of a palm: fronds that rise a little and hang down. */
function crown() {
  const at: number[] = [];
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * Math.PI * 2 + (i % 2) * .2, droop = .55 + (i % 3) * .28, sin = Math.sin(a), cos = Math.cos(a);
    const rib = (t: number): XYZ => [cos * t, .32 * t * 2.2 - droop * t * t, sin * t], wide = [.05, .17, .13, .01];
    for (let k = 0; k < 3; k++) {
      const p = rib(k / 3), q = rib((k + 1) / 3), side = (c: XYZ, w: number): XYZ => [c[0] - sin * w, c[1] - Math.abs(w) * .5, c[2] + cos * w];
      for (const s of [-1, 1]) at.push(...p, ...side(p, wide[k] * s), ...side(q, wide[k + 1] * s), ...p, ...side(q, wide[k + 1] * s), ...q);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(at.length / 3 * 2), 2));
  geo.computeVertexNormals();
  return geo;
}

/** Batches the repeated steelwork, wires and timber into a few instanced draws for every part of the harbour. */
function kit(group: THREE.Group, cell = Infinity) {
  const shapes = [new THREE.BoxGeometry(), new THREE.CylinderGeometry(.5, .5, 1, 12), new THREE.CylinderGeometry(.5, .5, 1, 5),
    new THREE.CylinderGeometry(0, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), crown()];
  const cells = new Map<string, { at: THREE.Vector2; batches: { matrix: THREE.Matrix4; color: number }[][] }>();
  const temp = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0);
  function add(index: number, color: number) {
    temp.updateMatrix();
    const i = cell === Infinity ? 0 : Math.round(temp.position.x / cell), j = cell === Infinity ? 0 : Math.round(temp.position.z / cell), key = i + ',' + j;
    let here = cells.get(key);
    if (!here) cells.set(key, here = { at: new THREE.Vector2(i, j).multiplyScalar(cell === Infinity ? 0 : cell), batches: shapes.map(() => []) });
    here.batches[index].push({ matrix: temp.matrix.clone(), color });
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, yaw = 0, roll = 0) {
    temp.position.set(x, y, z); temp.scale.set(w, h, d); temp.rotation.set(0, yaw, roll);
    add(0, color);
  }
  function rod(a: XYZ, b: XYZ, r: number, color: number) {
    const dir = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
    temp.position.fromArray(a).addScaledVector(dir, .5);
    temp.scale.set(r * 2, dir.length(), r * 2);
    temp.quaternion.setFromUnitVectors(up, dir.normalize());
    add(r < .08 ? 2 : 1, color);
  }
  /** A pointed roof, or a crown of leaves. */
  function cap(x: number, y: number, z: number, w: number, h: number, d: number, color: number, yaw = 0, leaves = false) {
    temp.position.set(x, y, z); temp.scale.set(w, h, d); temp.rotation.set(0, yaw, 0);
    add(leaves ? 4 : 3, color);
  }
  const parts: { at: THREE.Vector2; group: THREE.Group }[] = [];
  function draw() {
    const plain = new THREE.MeshStandardMaterial({ roughness: .74 }), leaf = new THREE.MeshStandardMaterial({ roughness: .8, side: THREE.DoubleSide });
    for (const { at, batches } of cells.values()) {
      const part = new THREE.Group();
      batches.forEach((batch, i) => {
        if (!batch.length) return;
        const mesh = new THREE.InstancedMesh(shapes[i], i === 4 ? leaf : plain, batch.length), tint = new THREE.Color();
        batch.forEach(({ matrix, color }, n) => { mesh.setMatrixAt(n, matrix); mesh.setColorAt(n, tint.set(color)); });
        mesh.castShadow = i !== 2; mesh.receiveShadow = true;
        part.add(mesh);
      });
      group.add(part);
      parts.push({ at, group: part });
    }
  }
  return { box, rod, cap, draw, parts };
}

/** What stands where, seen from the road: a name for every stretch of a lap. */
const SECTORS: [number, string][] = [[0, 'Drag strip'], [RAIL - 190, 'Railroad crossing'], [RAIL + 40, 'Crossing chicane'], [930, 'Grandstand straight'], [1150, 'Port gantry turn'],
  [1300, 'Quayside'], [1560, 'Turn 4'], [1690, 'Container yard'], [2010, 'Dock road'], [2260, 'Tank farm'], [2430, 'Rail overpass'], [2680, 'Return road'], [3090, 'Prep area']];

export function buildPort(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const circuit = portStage(), { frames, frameAt, bends, rail, length, place, crossing } = circuit, { train } = crossing, { line } = train;
  const air = new Air(renderer, scene, 0, [{
    ...DAYS[0], name: 'Golden hour', bearing: -16, height: 13, cover: .46, haze: .0028,
    sun: new THREE.Color(5.1,3.44,2.03), horizon: new THREE.Color(1.04,.78,.57),
    middle: new THREE.Color(.62,.57,.54), glow: new THREE.Color(2.15,1.44,.84),
    fillSky: new THREE.Color(.54,.54,.60), fillGround: new THREE.Color(.28,.22,.17),
  }]);
  const group = new THREE.Group(), people: Spectator[] = [], rng = seeded(4736);
  const { box, rod, cap, draw, parts } = kit(group, CELL);
  const gap = length / frames.length, count = frames.length;
  const px = (x: number, y: number) => place([x, y]);

  // ---- land and water
  /** The quay, as it runs on the map: along the gantry turn, round the container yard and away to the south. */
  const shore = ([[820, -420], [985, -40], [1046, 46], [1099, 88], [1212, 384], [1219, 448], [1052, 480], [1030, 562], [858, 652], [815, 740], [790, 1150]] as const).map(([x, y]) => px(x, y));
  const inland = ([[-700, 1150], [-700, -420]] as const).map(([x, y]) => px(x, y));
  const outline = [...shore, ...inland];
  const onLand = (x: number, z: number) => {
    let inside = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const a = outline[i], b = outline[j];
      if (a.z > z !== b.z > z && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  };
  const offShore = (x: number, z: number) => shore.reduce((n, a, i) => {
    const b = shore[i + 1];
    if (!b) return n;
    const ux = b.x - a.x, uz = b.z - a.z, t = clamp(((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz), 0, 1);
    return Math.min(n, Math.hypot(x - a.x - t * ux, z - a.z - t * uz));
  }, Infinity);
  const offRail = (x: number, z: number) => Math.abs((x - line.x) * line.dz - (z - line.z) * line.dx);
  const offRoad = (x: number, z: number) => { let best = Infinity; for (let i = 0; i < count; i += 3) { const p = frames[i].pos, n = (p.x - x) ** 2 + (p.z - z) ** 2; if (n < best) best = n; } return Math.sqrt(best); };
  /** Room for something with this reach, away from the road, the rails and the edge. */
  const free = (x: number, z: number, reach: number, edge = 4) => onLand(x, z) && offRail(x, z) > reach + 4.5 && offShore(x, z) > reach + edge && offRoad(x, z) > reach + 15;

  const grit = new THREE.TextureLoader().load('textures/concrete.jpg');
  grit.colorSpace = THREE.SRGBColorSpace; grit.wrapS = grit.wrapT = THREE.RepeatWrapping; grit.repeat.set(.1, .1);
  const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(p.x, -p.z)));
  const ground = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grit, color: new THREE.Color(1.55, 1.3, 1.02), roughness: .95, side: THREE.DoubleSide }));
  ground.position.y = -.03; ground.receiveShadow = true; group.add(ground);
  const ripple = paint(256, 256, c => {
    const image = c.createImageData(256, 256), wave = (x: number, y: number) => [[3, 2, .5], [-2, 5, .35], [7, -3, .22], [5, 9, .15], [-13, 6, .1]].reduce((n, [a, b, k]) => n + k * Math.sin((a * x + b * y) / 256 * Math.PI * 2 + a), 0);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4, u = wave(x + 1, y) - wave(x - 1, y), v = wave(x, y + 1) - wave(x, y - 1);
      image.data.set([128 - u * 420, 128 - v * 420, 240, 255], i);
    }
    c.putImageData(image, 0, 0);
  });
  ripple.colorSpace = THREE.NoColorSpace; ripple.repeat.set(260, 260);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1b3d46, roughness: .16, metalness: .1, normalMap: ripple, normalScale: new THREE.Vector2(.55, .55), envMapIntensity: 1.5 }));
  water.position.set(-400, -2.7, 900); group.add(water);
  for (let i = 0; i < shore.length - 1; i++) {
    const a = shore[i], b = shore[i + 1], far = a.distanceTo(b), yaw = Math.atan2(b.x - a.x, b.z - a.z), n = Math.round(far / 12);
    box((a.x + b.x) / 2, -1.45, (a.z + b.z) / 2, .8, 3, far, 0x8b8376, yaw);
    box((a.x + b.x) / 2, .12, (a.z + b.z) / 2, .55, .3, far, 0xd9a62c, yaw);
    if (far < 400) for (let k = 0; k <= n; k++) {
      const p = a.clone().lerp(b, k / n);
      box(p.x, -1.2, p.z, 1.2, 2.2, .5, 0x1c1c1d, yaw);
      if (k % 2) { rod([p.x, 0, p.z], [p.x, .62, p.z], .24, 0x2b2c2e); rod([p.x, .56, p.z], [p.x, .72, p.z], .36, 0x2b2c2e); }
    }
  }

  // ---- the road
  type Frame = typeof frames[number];
  /** A skin over the frames from one distance to another, through the points a profile gives at each. */
  function skin(from: number, to: number, profile: (f: Frame, d: number) => [number, number][], material: THREE.Material, tile = 10, shadow = false) {
    const a = Math.round(from / gap), n = Math.round((to - from) / gap), at: number[] = [], uv: number[] = [], index: number[] = [];
    let across = 0;
    for (let i = 0; i <= n; i++) {
      const f = frames[((a + i) % count + count) % count], points = profile(f, (a + i) * gap);
      across = points.length;
      points.forEach(([off, y], k) => { const p = f.at(off); at.push(p.x, p.y + y, p.z); uv.push(k / (across - 1), (a + i) * gap / tile); });
      if (i < n) for (let k = 0; k < across - 1; k++) { const p = i * across + k; index.push(p, p + across, p + 1, p + 1, p + across, p + across + 1); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true; mesh.castShadow = shadow; group.add(mesh);
    return mesh;
  }
  const change = RAIL + 84, tarmac = pavement(rng, false);
  skin(-58, change, f => [[f.w, 0], [-f.w, 0]], pavement(rng, true), 38);
  for (let d = change; d < length - 58; d += 420) skin(d, Math.min(length - 58, d + 420), f => [[f.w, 0], [-f.w, 0]], tarmac, 32);
  // Gravel and dust between the painted edge and the wall.
  const verge = new THREE.MeshStandardMaterial({ map: grit, color: new THREE.Color(1.15, .94, .72), side: THREE.DoubleSide });
  for (const k of [-1, 1]) skin(0, length, (f, d) => [[k * f.w, -.006], [k * (rail(d, k) + .4), -.006]], verge, 1);
  const kerb = paint(64, 128, c => { c.fillStyle = '#d8d2c6'; c.fillRect(0, 0, 64, 128); c.fillStyle = '#b3271c'; c.fillRect(0, 0, 64, 64); for (let i = 0; i < 260; i++) { c.fillStyle = '#2a211c44'; c.fillRect(rng() * 64, rng() * 128, 2 + rng() * 9, 1 + rng() * 12); } });
  const kerbs = new THREE.MeshStandardMaterial({ map: kerb, roughness: .7, side: THREE.DoubleSide });
  for (const b of bends) {
    skin(b.from - 9, b.to + 10, f => [[b.side * (f.w - .95), .012], [b.side * (f.w + .1), .055]], kerbs, 2.6);
    skin(b.to - 14, b.to + 26, f => [[-b.side * (f.w - .95), .012], [-b.side * (f.w + .1), .055]], kerbs, 2.6);
  }

  // ---- walls: concrete blocks, weathered and chipped, with a joint every four metres
  const concrete = paint(256, 1024, c => {
    const r = seeded(780);
    c.fillStyle = '#b0a899'; c.fillRect(0, 0, 256, 1024);
    for (let i = 0; i < 9000; i++) { c.fillStyle = i % 5 ? '#4a382a30' : '#fff4e24d'; c.fillRect(r() * 256, r() * 1024, r() * 4, r() * 4); }
    for (let i = 0; i < 90; i++) { c.fillStyle = '#49332830'; c.fillRect(r() * 60, r() * 1024, 30 + r() * 70, 2 + r() * 7); c.fillRect(196 - r() * 60, r() * 1024, 30 + r() * 70, 2 + r() * 7); }
    for (const x of [0, 226]) { const g = c.createLinearGradient(x, 0, x + 30, 0); g.addColorStop(x ? 1 : 0, '#1c140ecc'); g.addColorStop(x ? 0 : 1, '#1c140e00'); c.fillStyle = g; c.fillRect(x, 0, 30, 1024); }
    for (let i = 0; i < 4; i++) { c.fillStyle = '#16110d'; c.fillRect(0, i * 256, 256, 7); }
    // Black rubber from everybody who leaned on them.
    for (let i = 0; i < 16; i++) { c.fillStyle = '#12100f55'; c.fillRect(60 + r() * 14, r() * 1024, 7 + r() * 9, 60 + r() * 240); c.fillRect(176 + r() * 14, r() * 1024, 7 + r() * 9, 60 + r() * 240); }
  });
  const block = new THREE.MeshStandardMaterial({ map: concrete, roughness: .86, side: THREE.DoubleSide });
  const wall = (o: number): [number, number][] => [[o - .34, 0], [o - .31, .2], [o - .14, .42], [o - .1, .84], [o + .1, .84], [o + .14, .42], [o + .31, .2], [o + .34, 0]];
  for (const k of [-1, 1]) {
    // A clear opening for the diagonal freight line at each shoulder.
    const cut = RAIL + k * (rail(RAIL,k)+.3) * line.dz / line.dx;
    for (const [start, end] of [[0,cut-4],[cut+4,length]]) {
      for (let d = start; d < end-1; d += 380) skin(d, Math.min(end, d + 380), (_, at) => wall(k * (rail(at, k) + .3)), block, 16, true);
    }
  }
  // Amber reflectors and, on the outside of every bend, boards that say which way.
  for (let i = 0; i < count; i += 8) { const f = frames[i], yaw = Math.atan2(f.tangent.x, f.tangent.z); for (const k of [-1, 1]) { const p = f.at(k * (rail(f.d, k) + .17), .62); box(p.x, p.y, p.z, .05, .12, .2, 0xff9d1f, yaw); } }
  const arrow = paint(256, 256, c => { c.fillStyle = '#f6c12c'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#15130f'; c.beginPath(); c.moveTo(40, 20); c.lineTo(136, 20); c.lineTo(226, 128); c.lineTo(136, 236); c.lineTo(40, 236); c.lineTo(130, 128); c.fill(); });
  const arrows = [1, -1].map(k => { const map = arrow.clone(); map.repeat.x = k; return new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .12 }); });
  const board = new THREE.PlaneGeometry(1.5, 1.5);
  for (const b of bends) for (let d = b.from + 4; d < b.to + 4; d += 11) {
    const f = frameAt(d), mesh = new THREE.Mesh(board, arrows[b.side < 0 ? 0 : 1]);
    mesh.position.copy(f.at(-b.side * (rail(d, -b.side) + .75), 1.75));
    mesh.lookAt(frameAt(d - 26).at(0, 1.4)); group.add(mesh);
    const p = mesh.position; rod([p.x, 0, p.z], [p.x, 1.2, p.z], .07, steel);
  }

  // ---- the return road climbs over the railway
  const { over } = circuit, open = 13, side = new THREE.MeshStandardMaterial({ map: grit, color: 0xb3a692, side: THREE.DoubleSide });
  for (const k of [-1, 1]) {
    const face = (f: Frame, d: number): [number, number][] => { const o = k * (rail(d, k) + .7); return [[o, .02], [o, -Math.max(.02, f.pos.y)]]; };
    skin(over - BRIDGE.reach, over - open, face, side, .6, true);
    skin(over + open, over + BRIDGE.reach, face, side, .6, true);
    skin(over - open, over + open, (_, d) => [[k * (rail(d, k) + .7), .02], [k * (rail(d, k) + .7), -1.1]], new THREE.MeshStandardMaterial({ color: 0x3d5a4c, side: THREE.DoubleSide }), 1, true);
  }
  skin(over - open, over + open, (_, d) => [[rail(d, 1) + .7, -1.1], [-rail(d, -1) - .7, -1.1]], new THREE.MeshStandardMaterial({ color: 0x4a4640, side: THREE.DoubleSide }), 1);
  for (const e of [-open, open]) {
    const f = frameAt(over + e), yaw = Math.atan2(f.tangent.x, f.tangent.z), p = f.at(0);
    box(p.x, p.y / 2 - .5, p.z, 20, p.y - .9, .7, 0xa89c89, yaw);
    for (const k of [-1, 1]) { const q = f.at(k * 9.6); box(q.x, (q.y + 1) / 2, q.z, 1.1, q.y + 1, 1.3, 0x97907f, yaw); }
  }

  // ---- paint on the road: burnouts, the lines, and a warning before the rails
  function decal(map: THREE.Texture, w: number, d: number, at: number, x = 0) {
    const f = frameAt(at), m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: .86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.rotation.y = Math.atan2(f.tangent.x, f.tangent.z) + Math.PI; m.position.copy(f.at(x, .012)); m.receiveShadow = true; group.add(m);
  }
  for(const lane of [2.2,6.6]) decal(paint(256,1024,c=>{
    const r=seeded(953);
    for (let i=0;i<85;i++) {
      const x=128+(i%2?1:-1)*58+(r()-.5)*23;
      c.strokeStyle='#100c0a36'; c.lineWidth=2+r()*5;
      c.beginPath(); c.moveTo(x,995); c.quadraticCurveTo(x+r()*10,760,x+(r()-.5)*58,80+r()*740); c.stroke();
    }
  }),3.5,34,12,lane);
  decal(paint(1024, 2048, c => {
    for (let i = 0; i < 120; i++) {
      const x = 512 + (i % 2 ? 1 : -1) * (150 + (i % 4 < 2 ? 58 : -58)) + (rng() - .5) * 67, s = 1750 + rng() * 170;
      c.strokeStyle = '#0e0c0b58'; c.lineWidth = 10 + 14 * rng(); c.beginPath(); c.moveTo(x, s);
      c.quadraticCurveTo(x + (rng() - .5) * 40, s - 470, x + (rng() - .5) * 114, s - rng() * 1570); c.stroke();
    }
  }), 17, 35, 11);
  const words = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => paint(w, h, c => { c.fillStyle = c.strokeStyle = '#e3dfca'; c.textAlign = 'center'; draw(c); c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2600; i++) { c.fillStyle = '#000000aa'; c.fillRect(rng() * w, rng() * h, rng() * 4, rng() * 12); } });
  const crossbuck = words(512, 512, c => { c.font = 'bold 152px sans-serif'; c.fillText('R    R', 256, 303); c.translate(256, 256); for (const a of [-.53, .53]) { c.rotate(a); c.fillRect(-13, -230, 26, 460); c.rotate(-a); } });
  for (const x of [2.2, 6.6]) { decal(crossbuck, 3.6, 8, RAIL - 62, x); decal(crossbuck, 3.6, 8, RAIL - 150, x); }
  decal(words(512, 1024, c => { c.font = '900 250px sans-serif'; c.save(); c.scale(.72, 1); c.fillText('JUMP', 356, 980); c.restore(); for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(256, 60 + i * 210); c.lineTo(420, 200 + i * 210); c.lineTo(420, 260 + i * 210); c.lineTo(256, 130 + i * 210); c.lineTo(92, 260 + i * 210); c.lineTo(92, 200 + i * 210); c.fill(); } }), 6.4, 20, RAMP.foot - 46, crossing.ramp);
  const stopAt = frameAt(crossing.gate - 1.6).at(0).z;
  box((rail(stopAt, 1) + SPLIT) / 2, .012, stopAt, rail(stopAt, 1) - SPLIT - .6, .015, .55, pale);
  box(0, .012, 0, 20, .015, .42, pale);
  const checks = (d: number) => { const f = frameAt(d), yaw = Math.atan2(f.tangent.x, f.tangent.z), n = Math.round(f.w * 2 / .5); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const p = f.at(f.w - .25 - i * .5, .014).addScaledVector(f.tangent, j * .5 - .5); box(p.x, p.y, p.z, .5, .02, .5, (i + j) % 2 ? black : pale, yaw); } };
  checks(QUARTER_MILE); checks(length - circuit.finishLead);

  // ---- railway: ballast, sleepers and two worn rails, straight through everything
  const turned = Math.atan2(line.dx, line.dz), along = (s: number, off = 0, y = 0): XYZ => [line.x + line.dx * s + line.dz * off, y, line.z + line.dz * s - line.dx * off];
  for (let s = -780; s < 560; s += 20) {
    const near = Math.abs(s + 10) < 16, p = along(s + 10);
    if (!onLand(p[0], p[2])) continue;
    if (!near) { const b = along(s + 10, 0, .02); box(...b, 3.6, .1, 20, 0x6c6257, turned); }
    for (const r of [-.74, .74]) {
      const at = along(s + 10, r, near ? .012 : .16); box(...at, .16, near ? .05 : .15, 20, rust, turned);
      const top = along(s + 10, r, near ? .036 : .238); box(...top, .07, .012, 20, 0xe0d6c6, turned);
    }
    for (let k = .4; k < 20; k += .8) { if (near) continue; const t = along(s + k, 0, .09); box(...t, 2.5, .1, .26, 0x40342a, turned); }
  }
  // Rubber panels carry the road over the rails.
  for (const off of [-1.45, 0, 1.45]) box(...along(0, off, .008), off ? .9 : 1.2, .03, 25, 0x2c2a29, turned);

  // ---- ramp
  const { foot, lip, high } = RAMP, long = lip - foot, left = SPLIT - .12, right = -11.55;
  {
    const map = paint(512, 1024, c => {
      c.fillStyle = '#3d3f42'; c.fillRect(0, 0, 512, 1024);
      for (let i = 0; i < 1900; i++) { c.fillStyle = i % 2 ? '#5b5d6155' : '#1e1f2155'; c.fillRect(rng() * 512, rng() * 1024, 2 + rng() * 12, 1 + rng() * 3); }
      c.fillStyle = '#f2b420';
      for (let i = 0; i < 6; i++) { const y = 70 + i * 160; c.beginPath(); c.moveTo(256, y); c.lineTo(420, y + 92); c.lineTo(420, y + 142); c.lineTo(256, y + 50); c.lineTo(92, y + 142); c.lineTo(92, y + 92); c.fill(); }
      for (let i = 0; i < 26; i++) { c.fillStyle = i % 2 ? '#c5291d' : '#e8e3d6'; c.fillRect(0, i * 40, 26, 40); c.fillRect(486, i * 40, 26, 40); }
      c.fillStyle = '#e8e3d6'; c.fillRect(0, 0, 512, 16);
      for (const x of [176, 330]) for (let i = 0; i < 90; i++) { c.fillStyle = '#0c0b0b3a'; c.fillRect(x + (rng() - .5) * 46, rng() * 1024, 6 + rng() * 10, 60 + rng() * 300); }
      for (let i = 0; i < 9; i++) { c.fillStyle = '#16171899'; c.fillRect(0, i * 114, 512, 3); }
    });
    const N = 30, at: number[] = [], uv: number[] = [], walls: number[] = [], wuv: number[] = [];
    for (let i = 0; i < N; i++) {
      const a = foot + long * i / N, b = foot + long * (i + 1) / N, p = rampHeight(a), q = rampHeight(b);
      at.push(left, p, a, left, q, b, right, p, a, right, p, a, left, q, b, right, q, b);
      uv.push(0, i / N, 0, (i + 1) / N, 1, i / N, 1, i / N, 0, (i + 1) / N, 1, (i + 1) / N);
      for (const x of [left, right]) { walls.push(x, 0, a, x, 0, b, x, p, a, x, p, a, x, 0, b, x, q, b); wuv.push(a, 0, b, 0, a, p, a, p, b, 0, b, q); }
    }
    walls.push(left, 0, lip, right, 0, lip, left, high, lip, left, high, lip, right, 0, lip, right, high, lip); wuv.push(0, 0, 9, 0, 0, 3.9, 0, 3.9, 9, 0, 9, 3.9);
    const mesh = (p: number[], t: number[], material: THREE.Material) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2)); g.computeVertexNormals(); const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = true; group.add(m); };
    mesh(at, uv, new THREE.MeshStandardMaterial({ map, roughness: .62, metalness: .25, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .1 }));
    const sheets = paint(128, 128, c => { c.fillStyle = '#7d4a31'; c.fillRect(0, 0, 128, 128); for (let x = 0; x < 128; x += 16) { c.fillStyle = '#9b6041'; c.fillRect(x, 0, 7, 128); c.fillStyle = '#43291d'; c.fillRect(x + 12, 0, 3, 128); } });
    sheets.repeat.set(.5, .5);
    mesh(walls, wuv, new THREE.MeshStandardMaterial({ map: sheets, roughness: .8, side: THREE.DoubleSide }));
    // Flags and lamps along its edge, so that it shows from the far end of the strip.
    for (let i = 0; i <= 5; i++) { const z = foot + long * i / 5, y = rampHeight(z), x = right + .12; rod([x, y, z], [x, y + 3.2, z], .05, pale); box(x - .02, y + 2.75, z + .55, .03, .7, 1.1, i % 2 ? red : amber); }
  }
  // The wall between ramp and road, and barrels of sand before its point.
  for (let z = foot - 6; z < lip; z += 4) { const y = .5; box(SPLIT + .1, y, z + 2, .42, 1, 3.96, (z / 4 | 0) % 2 ? 0xc9c2b4 : red); }
  for (const k of [0, 1]) { const a = [-2, foot - 14], b = [k ? SPLIT + .1 : RAMP.to, foot - 6]; box((a[0] + b[0]) / 2, .5, (a[1] + b[1]) / 2, .3, 1, 8, k ? 0xc9c2b4 : amber, Math.atan2(b[0] - a[0], b[1] - a[1])); }
  for (let i = 0; i < 5; i++) for (const x of i ? [-.42, .42] : [0]) { const z = foot - 14.6 - (4 - i) * .95; rod([-2 + x, 0, z], [-2 + x, .95, z], .42, amber); rod([-2 + x, .5, z], [-2 + x, .66, z], .435, black); }

  // ---- signals at the crossing
  const flash = [0, 1].map(() => new THREE.MeshBasicMaterial()), tree = [0, 1, 2].map(() => new THREE.MeshBasicMaterial());
  const glowMap = makeRadialGlow();
  const signalGlow = [0,1].map(()=>new THREE.SpriteMaterial({map:glowMap,depthWrite:false,blending:THREE.AdditiveBlending,color:0xff2504}));
  const lens = new THREE.CylinderGeometry(.19, .19, .09, 16).rotateX(Math.PI / 2);
  function lamp(x: number, y: number, z: number, material: THREE.Material, toward = -1, size = 1) {
    rod([x, y, z], [x, y, z - .13 * toward], .28 * size, black);
    const index = flash.indexOf(material as THREE.MeshBasicMaterial);
    if(index>=0){
      // Visors, mounting collars and red bloom, all following the real crossing relay.
      rod([x,y,z-.14*toward],[x,y,z-.32*toward],.2,steel);
      box(x,y+.26*size,z+.14*toward,.53*size,.05,.41,black);
      const halo = new THREE.Sprite(signalGlow[index]);
      halo.position.set(x,y,z+.22*toward); halo.scale.setScalar(2.8); group.add(halo);
    }
    const m = new THREE.Mesh(lens, material); m.position.set(x, y, z + .025 * toward); m.scale.setScalar(size); group.add(m);
  }
  const gate = crossing.gate, post = (x: number, z: number, toward: number, arm = 0) => {
    rod([x, 0, z], [x, 6.3, z], .125, steel); box(x, .6, z, .75, 1.2, .75, 0xb9b3a6);
    box(x, 4.3, z + .14 * toward, 1.95, .24, .06, pale, 0, .6); box(x, 4.3, z + .14 * toward, 1.95, .24, .06, pale, 0, -.6);
    for (const j of [-1, 1]) lamp(x + j * .38, 3.2, z + .2 * toward, flash[(j + 1) / 2], toward, 1.35);
    if (!arm) return;
    const end = x + arm;
    for (const y of [5.5, 6.2]) box((x + end) / 2, y, z, Math.abs(arm), .12, .12, steel);
    for (let i = 0; i < 6; i++) rod([x + arm * i / 6, 5.5, z], [x + arm * (i + 1) / 6, 6.2, z], .05, steel);
    for (const t of [.55, .95]) for (const j of [-1, 1]) lamp(x + arm * t + j * .38, 5.84, z + .22 * toward, flash[(j + 1) / 2], toward, 1.35);
  };
  post(rail(gate, 1) + 1, gate, -1, -7.5); post(SPLIT - .1, gate + .9, -1); post(rail(RAIL + 12, 1) + 1, RAIL + 15, 1); post(right - .8, RAIL + 9, 1);
  {
    const x = rail(gate, 1) + 5.5, z = gate - 8;
    box(x, 1.5, z, 3.2, 3, 4, 0x8d9a92); cap(x, 3.5, z, 4, 1, 4.8, 0x54392c); box(x - 1.62, 1.8, z, .05, 1, 1.6, 0x1d2a30); box(x + .3, 1.1, z - 2.02, .9, 2.1, .05, 0x4b3a2e);
  }
  // The two arms. Each hangs on a pivot at its side of the road.
  const stripes = paint(256, 32, c => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ece7dc' : '#c3281d'; c.fillRect(i * 32, 0, 32, 32); } });
  const arms = [{ x: SPLIT + .1, reach: 5.8 }, { x: rail(gate, 1) + .5, reach: -7.6 }].map(({ x, reach }) => {
    const pivot = new THREE.Group(), map = stripes.clone(); map.repeat.x = Math.abs(reach) / 4;
    const pole = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(reach), .2, .09), new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .15 }));
    pole.position.x = reach / 2; pole.castShadow = true;
    const weight = new THREE.Mesh(new THREE.BoxGeometry(.8, .5, .3), new THREE.MeshStandardMaterial({ color: black })); weight.position.x = -Math.sign(reach) * .55;
    const beads = [.35, .68, .98].map((t, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(.1, 8, 6), flash[i % 2]); m.position.set(reach * t, .18, 0); return m; });
    pivot.add(pole, weight, ...beads); pivot.position.set(x, 1.08, gate); group.add(pivot);
    // Where it lies once somebody has driven through it.
    const piece = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(reach) * .7, .2, .09), pole.material); piece.visible = false; piece.position.set(x + reach * .55, .1, gate + 5.5); piece.rotation.y = .7 * Math.sign(reach); group.add(piece);
    return { pivot, pole, beads, piece, reach };
  });

  // ---- boards over the road
  function gantry(d: number, panels: { x: number; w: number; h: number; map: THREE.Texture }[], y = 7.2, lit = .25) {
    const f = frameAt(d), yaw = Math.atan2(f.tangent.x, f.tangent.z), edge = [rail(d, 1) + 1.3, rail(d, -1) + 1.3];
    [1, -1].forEach((k, i) => { const p = f.at(k * edge[i], 0); rod([p.x, 0, p.z], [p.x, p.y + y + 1.1, p.z], .22, steel); });
    for (const h of [y - .7, y + .9]) { const a = f.at(edge[0], h), b = f.at(-edge[1], h); rod([a.x, a.y, a.z], [b.x, b.y, b.z], .09, steel); }
    for (let i = 0; i < 12; i++) { const t = (n: number) => lerp(edge[0], -edge[1], n / 12), a = f.at(t(i), y + (i % 2 ? .9 : -.7)), b = f.at(t(i + 1), y + (i % 2 ? -.7 : .9)); rod([a.x, a.y, a.z], [b.x, b.y, b.z], .05, steel); }
    for (const { x, w, h, map } of panels) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: lit }));
      m.position.copy(f.at(x, y)).addScaledVector(f.tangent, -.2); m.rotation.y = yaw + Math.PI; group.add(m);
      const p = f.at(x, y); box(p.x, p.y, p.z, w + .12, h + .12, .2, black, yaw);
    }
  }
  const sign = (w: number, h: number, back: string, draw: (c: CanvasRenderingContext2D) => void) => paint(w, h, c => { c.fillStyle = back; c.fillRect(0, 0, w, h); c.strokeStyle = '#f3ede0'; c.lineWidth = 8; c.strokeRect(12, 12, w - 24, h - 24); c.textAlign = 'center'; c.fillStyle = '#f6f1e6'; draw(c); });
  const slow = sign(768, 320, '#7c1d16', c => { c.font = '900 84px sans-serif'; c.fillText('RAIL CROSSING', 384, 128); c.font = '700 62px sans-serif'; c.fillText('STOP ON RED', 384, 236); });
  const fast = sign(768, 320, '#14130f', c => { c.fillStyle = '#f4b52a'; c.font = '900 110px sans-serif'; c.fillText('JUMP  ➔', 384, 142); c.font = '700 62px sans-serif'; c.fillText('90 KM/H OR MORE', 384, 244); });
  gantry(RAIL - 240, [{ x: 5, w: 7.4, h: 3.1, map: slow }, { x: -5, w: 7.4, h: 3.1, map: fast }]);
  gantry(QUARTER_MILE - 7, [{ x: 0, w: 15, h: 1.9, map: sign(1024, 128, '#25221f', c => { c.font = '900 68px sans-serif'; c.fillText('PIER  09    /    ¼  MILE', 512, 88); }) }], 7.6);
  gantry(length - circuit.finishLead, [{ x: 0, w: 13, h: 2, map: paint(1024, 160, c => { c.fillStyle = '#f0ebdf'; c.fillRect(0, 0, 1024, 160); c.fillStyle = '#151413'; for (const at of [0, 824]) for (let i = 0; i < 10; i++) for (let j = 0; j < 8; j++) if ((i + j) % 2) c.fillRect(at + i * 20, j * 20, 20, 20); c.textAlign = 'center'; c.font = '900 112px sans-serif'; c.fillText('FINISH', 512, 120); }) }], 6.6, .35);
  const giant = sign(1024, 200, '#12324a', c => { c.font = '900 92px sans-serif'; c.fillText('TERMINAL 47', 512, 104); c.font = '700 44px sans-serif'; c.fillText('LOS ANGELES HARBOR  ·  2.1 MILES', 512, 166); });
  gantry(22, [{ x: 0, w: 13, h: 2.5, map: giant }], 8.4);
  gantry(length - 760, [{ x: 0, w: 8, h: 1.7, map: sign(768, 160, '#154a2f', c => { c.font = '800 84px sans-serif'; c.fillText('FINISH  ↑  200 m', 384, 110); }) }], 6.4);
  for (const k of [-1, 1]) { rod([k * 1.2, 7.3, 21.9], [k * 1.2, 6.9, 21.9], .04, black); box(k * 1.2, 5.9, 22, .72, 2.1, .47, 0xdd8d19); for (let i = 0; i < 3; i++) lamp(k * 1.2, 6.5 - i * .61, 21.72, tree[i]); }

  // ---- fences and wires along the strip, lamp masts along the rest
  const fence = paint(128, 128, c => { c.strokeStyle = '#8a847a'; c.lineWidth = 5; c.beginPath(); c.moveTo(0, 0); c.lineTo(128, 128); c.moveTo(128, 0); c.lineTo(0, 128); c.stroke(); });
  fence.repeat.set(14, 1);
  const wire = new THREE.MeshStandardMaterial({ map: fence, alphaTest: .025, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const fenced: [number, number, number][] = [[1, 58, RAIL - 16], [1, RAIL + 28, 700], [-1, 60, RAIL - 22], [-1, 2000, 2400], [1, 2010, 2130], [-1, 2690, length - 130], [1, 2700, 3090]];
  for (const [k, a, b] of fenced) {
    skin(a, b, (_, d) => [[k * (rail(d, k) + 2.9), .05], [k * (rail(d, k) + 2.9), 2.6]], wire, .2);
    for (let d = a; d <= b; d += 4) { const p = frameAt(d).at(k * (rail(d, k) + 2.9)); if (p.y < .1) { box(p.x, 1.34, p.z, .08, 2.7, .08, steel);
      if(d<700 && d+4<=b){
        rod([p.x,2.6,p.z],[p.x+k*.32,3.12,p.z],.035,steel);
        for(const t of [0,.5,1]) rod([p.x+k*.32*t,2.6+.52*t,p.z],[p.x+k*.32*t,2.6+.52*t,p.z+4],.018,steel);
      } } }
  }
  for (let z = -48; z < 690; z += 32) {
    // Span the entire crossing instead of ending the cables above the rails.
    if (Math.abs(z - RAIL - 7) < 16) continue;
    const step = Math.abs(z + 32 - RAIL - 7) < 16 ? 8 : 4;
    const x = 15.6; rod([x, 0, z], [x, 11, z], .145, 0x513923);
    for (const y of [8.7, 10.5]) box(x, y, z, 2.87, .13, .14, 0x483524);
    for (const offset of [-1.2, 0, 1.2]) {
      const h = offset ? 10.75 : 8.95, sag = (j: number) => h - .76 * Math.sin(Math.PI * j / 8);
      rod([x + offset, h - .29, z], [x + offset, h, z], .063, black);
      if (z + 32 < 690) for (let i=0; i<8; i++) rod([x+offset,sag(i),z+step*i],[x+offset,sag(i+1),z+step*(i+1)],.022,black);
    }
  }
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 1.2) }), heads: THREE.Matrix4[] = [];
  for (let d = 740; d < length - 90; d += 52) {
    const k = d < 1700 ? 1 : -1, f = frameAt(d), p = f.at(k * (rail(d, k) + 1.5)), q = f.at(k * (rail(d, k) - 2.4)), yaw = Math.atan2(f.tangent.x, f.tangent.z);
    if (Math.abs(d - over) < open + 3) continue;
    rod([p.x, 0, p.z], [p.x, p.y + 10.5, p.z], .13, 0x5f666a); rod([p.x, p.y + 10.4, p.z], [q.x, q.y + 10.9, q.z], .08, 0x5f666a); box(q.x, q.y + 10.86, q.z, 1.3, .16, .5, 0x3f4549, yaw);
    heads.push(new THREE.Matrix4().makeRotationY(yaw).setPosition(q.x, q.y + 10.77, q.z));
  }
  const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, .04, .38), glow, heads.length); heads.forEach((m, i) => lights.setMatrixAt(i, m)); group.add(lights);

  // Pipe racks interrupt the long vanishing point and throw bands of shade over the launch lanes.
  for(const z of [76,183,347,465,659]){
    for(const s of [-1,1]) {
      const x=s*13.45;
      for(const k of [-1,1]) {
        rod([x,0,z+k],[x,8.2,z+k],.16,steel);
        rod([x,5,z+k],[x-s*2.5,7.45,z+k],.11,steel);
        rod([x,7.45,z+k],[-x,7.45,z+k],.11,steel);
        rod([x,8.25,z+k],[-x,8.25,z+k],.08,rust);
        for(let j=0;j<8;j++) rod([x*j/8,j%2?7.45:8.25,z+k],[x*(j+1)/8,j%2?8.25:7.45,z+k],.055,steel);
      }
      for(let j=0;j<3;j++) box(x,1+j*.31,z,.21,.16,2.2,j%2?black:amber);
    }
    for (const k of [-1,0,1]) {
      const h=8.62+k*.06, a=z+k*.61;
      rod([-19,h,a],[19,h,a],.24,k===1?rust:0x92877b);
      for(const x of [-18,-12,-6,0,6,12,18]) rod([x-.08,h,a],[x+.08,h,a],.285,steel);
      for(const s of [-1,1]) rod([19*s,0,a],[19*s,h,a],.24,k===1?rust:0x92877b);
    }
  }

  // Boom cranes on the rail sidings. Cables stand out against the sun, over the low container stacks.
  for (const [x,z] of [[-56,151],[-42,308],[-59,437],[-53,642]]) {
    const tint = z===308 ? 0xaa5833 : 0x46616a;
    for(const s of [-1,1]){
      const b=z+s*4;
      for(const e of [-1,1]){
        rod([x+e*11,0,b],[x+e*6,26,b],.66,tint);
        rod([x+e*6,26,b],[x-4,40,b],.5,tint);
        rod([x-4,40,b],[x+e*23,26,b],.095,steel);
        rod([x-4,40,b],[x+e*14,26,b],.075,steel);
      }
      for (const y of [24.7,26]) box(x,y,b,51,.46,.48,tint);
      for(let j=-24;j<24;j+=2) rod([x+j,24.7,b],[x+j+2,26,b],.09,tint);
      rod([x-9,10,b],[x+9,10,b],.38,tint);
      rod([x+16,24.7,b],[x+16,14,b],.055,black);
    }
    for(let j=-24;j<=24;j+=4) box(x+j,25,z,.28,.3,8,tint);
    box(x-17,27,z,7,2.6,8.6,pale);
    box(x+16,14,z,3,.54,9,amber);
    box(x+13,23.55,z-3,2.6,2.1,2.8,0x303a42);
  }

  // ---- warehouses
  const siding = paint(256, 512, c => {
    c.fillStyle = '#9b8f7b'; c.fillRect(0, 0, 256, 512);
    const r = seeded(980);
    for (let x = 0; x < 256; x += 8) { c.fillStyle = '#b7afa3'; c.fillRect(x, 0, 4, 512); c.fillStyle = '#544538'; c.fillRect(x + 4, 0, 1, 512); }
    for (let i = 0; i < 450; i++) { c.fillStyle = '#562e203c'; c.fillRect(r() * 256, r() * 512, r() * 4, r() * 42); }
  });
  siding.repeat.set(5, 1);
  const tints = [0xffffff, 0xb9c6c4, 0xd9b49a, 0xc9c6a8];
  const sidingPanels: {pose: THREE.Matrix4; tint:number}[] = [];
  /** A shed with its doors to the road: `yaw` is the way the front looks. */
  const built: [number, number, number][] = [];
  function shed(x: number, z: number, yaw: number, wide: number, deep: number, h: number, name?: string) {
    built.push([x, z, wide * .6]);
    const sin = Math.sin(yaw), cos = Math.cos(yaw), at = (a: number, y: number, out: number): XYZ => [x + cos * a + sin * out, y, z - sin * a + cos * out], front = deep / 2;
    box(x, h / 2, z, wide, h, deep, 0xa79a88, yaw);
    const skinned = tints[Math.floor(rng() * tints.length)];
    for (const [turn, w, out] of [[0, wide, front], [Math.PI, wide, front], [Math.PI / 2, deep, wide / 2], [-Math.PI / 2, deep, wide / 2]] as const) {
      const pose=new THREE.Matrix4().makeRotationY(yaw+turn).scale(new THREE.Vector3(w,h,1));
      pose.setPosition(x+Math.sin(yaw+turn)*(out+.02),h/2,z+Math.cos(yaw+turn)*(out+.02));
      sidingPanels.push({pose,tint:skinned});
    }
    // Half of the freight sheds have a ventilated ridge with a rust-stained standing seam roof.
    const gable = built.length % 3 !== 0;
    if (gable) {
      const rise = 2.85, half = wide/2;
      for (const k of [-1,1]) {
        const angle=-k*Math.atan2(rise,half);
        box(...at(k*half/2,h+rise/2,0),Math.hypot(half,rise)+.9,.28,deep+1,0x786556,yaw,angle);
        for(let j=-front;j<=front;j+=2.2) box(...at(k*half/2,h+rise/2+.15,j),Math.hypot(half,rise)+.8,.09,.09,0x4b443f,yaw,angle);
        for(let j=0;j<20;j++) {
          const up = rise*(1-j/20);
          box(...at(k*half*(j+.5)/20,h+up/2,0),half/20+.01,up,deep,0x988570,yaw);
        }
        for(let j=-front+3;j<front;j+=7) {
          rod(at(0,h+rise,j),at(0,h+rise+.85,j),.48,steel);
          rod(at(0,h+rise+.8,j),at(0,h+rise+.95,j),.66,pale);
        }
      }
    } else box(x, h + .1, z, wide + .8, .35, deep + .8, 0x584d43, yaw);
    for (let a = -wide / 2 + 6; a < wide / 2 - 3; a += 10) {
      box(...at(a, 2.75, front + .1), 6.1, 5.5, .13, 0x776e63, yaw); for (let i = 0; i < 14; i++) box(...at(a, .4 * i, front + .18), 6.2, .04, .03, 0x584f46, yaw);
      box(...at(a, 6, front + .7), 7.2, .13, 1.4, rust, yaw); box(...at(a, h - .9, front + .07), 7.2, .95, .12, 0x35444a, yaw); box(...at(a, h + .6, 0), 2, 1, 3, 0x8a8276, yaw);
      for(const s of [-1,1]){
        box(...at(a+s*3.2,2.76,front+.22),.19,5.55,.3,0x473d32,yaw);
        box(...at(a+s*3.45,.62,front+1),.19,1.25,.19,amber,yaw);
        box(...at(a+s*3.45,.94,front+1),.2,.18,.2,black,yaw);
        rod(at(a+2.6*s,6,front+1.4),at(a+2.6*s,7,front+.1),.042,steel);
      }
      for(let j=-3;j<=3;j++) box(...at(a+j,h-.9,front+.15),.075,1,.05,steel,yaw);
      box(...at(a,5.89,front+.85),2,.11,.21,0xffefc9,yaw);
      rod(at(a + 5, 0, front + .12), at(a + 5, h, front + .12), .095, rust);
    }
    if (!name) return;
    const map = paint(1024, 160, c => { c.fillStyle = '#e9e1cf'; c.font = '900 120px sans-serif'; c.textAlign = 'center'; c.fillText(name, 512, 122); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(13, 2), new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false })); m.rotation.y = yaw; m.position.set(...at(0, h - 2.2, front + .28)); group.add(m);
  }
  const names = ['PACIFIC COLD', 'PIER 09', 'HARBOR FREIGHT', 'SAN PEDRO ICE', 'BERTH 47', 'WEST COAST STEEL', 'TERMINAL ST.', 'LONG BEACH CO.'];
  let named = 0;
  for (let z = -32; z < 700; z += 46) { const h = 8 + rng() * 5; for (const x of [33, 76]) if ((x===33 && offRoad(x,z)>31 && offRail(x,z)>28) || (x > 60 && offRail(x, z) > 26)) { const ok = [-20, 20].every(b => [-12, 12].every(a => offRail(x + a, z + b) > 7)) && offRoad(x, z) > 27; if (ok) shed(x, z, -Math.PI / 2, 40, 24, h + (x > 60 ? 4 : 0), x < 60 ? names[named++ % names.length] : undefined); } }
  for (let d = 2710; d < 3080; d += 58) { const f = frameAt(d), p = f.at(36), yaw = Math.atan2(-f.side.x, -f.side.z); if (free(p.x, p.z, 18)) shed(p.x, p.z, yaw, 46, 26, 8 + rng() * 4, names[named++ % names.length]); }
  for (let d = 930; d < 1150; d += 56) { const f = frameAt(d), p = f.at(48), yaw = Math.atan2(-f.side.x, -f.side.z); if (onLand(p.x, p.z) && offShore(p.x, p.z) > 28) shed(p.x, p.z, yaw, 44, 26, 10 + rng() * 4, names[named++ % names.length]); }

  const facades = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({
    map:siding, bumpMap:siding, bumpScale:.026, roughness:.78,
  }),sidingPanels.length);
  sidingPanels.forEach(({pose,tint},i)=>{facades.setMatrixAt(i,pose);facades.setColorAt(i,new THREE.Color(tint));});
  facades.receiveShadow=true;
  group.add(facades);

  // ---- containers: rows inside the loop by the quay, and a few between the strip and the return road
  const boxes: { x: number; y: number; z: number; yaw: number; color: number }[] = [], colors = [0x9c4935, 0x90432c, 0x335965, 0x405871, 0x984020, 0x8c896f, 0x2f6b55, 0xb9782a, 0x7d2f35];
  const stack = (x: number, z: number, yaw: number, most: number) => { const n = 1 + Math.floor(rng() * most); for (let k = 0; k < n; k++) boxes.push({ x, y: k * 2.59, z, yaw, color: colors[Math.floor(rng() * colors.length)] }); };
  const inYard = (x: number, z: number) => x < -24 && z > 640 && z < 1190;
  for (let x = -24; x > -392; x -= 2.9) {
    const lane = Math.floor(-x / 2.9) % 9;
    if (lane > 5) continue;
    for (let z = 640; z < 1190; z += 13.4) {
      if (Math.floor(z / 13.4) % 6 === 5 || !inYard(x, z) || !free(x, z, 3)) continue;
      // Low by the road, where there is something to see past them.
      stack(x, z, Math.PI / 2, offRoad(x, z) < 34 ? 2 : 4);
    }
  }
  for (let z = 40; z < 640; z += 13.4) for (let x = -27; x > -106; x -= 2.9) { const lane = Math.floor(-x / 2.9) % 11; if (lane > 6 || Math.floor(z / 13.4) % 5 === 0 || !free(x, z, 3)) continue; stack(x, z, Math.PI / 2, 3); }
  // Cranes on rubber tyres stand over the rows.
  for (const [x, z] of [[-110, 1010], [-214, 890], [-262, 1060], [-66, 250], [-84, 380]]) {
    const wide = 13.5, h = 17, color = 0xd9a227;
    for (const a of [-1, 1]) { for (const b of [-1, 1]) { box(x + a * wide, h / 2, z + b * 4, .8, h, .8, color); rod([x + a * wide - .4, .7, z + b * 4.6], [x + a * wide + .4, .7, z + b * 4.6], .7, black); } box(x + a * wide, 1.7, z, .7, .8, 10, color); box(x + a * wide, h * .6, z, .5, .5, 8, color); }
    for (const b of [-1, 1]) box(x, h, z + b * 4, wide * 2 + 2, 1.3, .9, color);
    box(x + 4, h + .8, z, 3.6, 1.6, 7, 0x3b4347); box(x + 1.4, h - 2, z, 1.9, 2, 2, 0x2b3a42); for (const b of [-1, 1]) rod([x + 4, h, z + b * 2], [x + 4, 9, z + b * 2], .05, black); box(x + 4, 9, z, 2.5, .5, 12, 0xbe5f22);
  }

  // ---- everything else that stands about in a port: trailers in rows, a few with their tractor, and light masts
  const trailer = (x: number, z: number, yaw: number, color: number, cab: boolean) => {
    const sin = Math.sin(yaw), cos = Math.cos(yaw), at = (a: number, y: number, b: number): XYZ => [x + cos * a + sin * b, y, z - sin * a + cos * b];
    box(...at(0, 2.5, 0), 2.5, 2.7, 12.6, color, yaw); box(...at(0, 1, -.4), 1.2, .3, 12, black, yaw);
    for (const b of [-4.9, -3.7]) for (const a of [-1, 1]) rod(at(a * 1.2, .5, b), at(a * .8, .5, b), .5, black);
    if (!cab) { for (const a of [-.7, .7]) rod(at(a, 0, 3.6), at(a, 1, 3.6), .09, steel); return; }
    const tint = [0xa83226, 0xe5e0d4, 0x2c5484, 0x30343a][Math.floor(rng() * 4)];
    box(...at(0, 2.05, 8.3), 2.4, 2.5, 2.2, tint, yaw); box(...at(0, 1.45, 10), 2.1, 1.3, 1.5, tint, yaw); box(...at(0, 2.65, 9.42), 2.1, .8, .06, 0x1a252b, yaw);
    for (const b of [5.2, 6.4, 10]) for (const a of [-1, 1]) rod(at(a * 1.2, .5, b), at(a * .8, .5, b), .5, black);
  };
  const filled: [number, number, number][] = [];
  const clear = (x: number, z: number, r: number) => free(x, z, r, 3) && !filled.some(([a, b, c]) => Math.hypot(a - x, b - z) < c + r) && !boxes.some(b => Math.abs(b.x - x) < r + 7 && Math.abs(b.z - z) < r + 7) && !built.some(([a, b, c]) => Math.hypot(a - x, b - z) < c + r);
  for (let n = 0, tries = 0; n < 74 && tries < 2600; tries++) {
    // Most of them within sight of the road.
    const f = frames[Math.floor(rng() * count)], far = (rng() < .5 ? -1 : 1) * (30 + rng() * rng() * 190), p = f.at(far), many = 3 + Math.floor(rng() * 6), yaw = Math.floor(rng() * 4) * Math.PI / 2 + Math.atan2(f.tangent.x, f.tangent.z), r = Math.max(8, many * 1.9);
    if (f.pos.y > 1 || !clear(p.x, p.z, r)) continue;
    filled.push([p.x, p.z, r]); n++;
    const body = [0xe6e1d5, 0xd9d4c8, 0xb9bdb9, 0xa8503a, 0x49637a][Math.floor(rng() * 5)];
    for (let i = 0; i < many; i++) if (rng() > .16) { const a = (i - (many - 1) / 2) * 3.6; trailer(p.x + Math.cos(yaw) * a, p.z - Math.sin(yaw) * a, yaw, rng() > .3 ? body : 0xe6e1d5, rng() > .66); }
    if (n % 3 === 0) { const x = p.x + Math.sin(yaw) * (r > 9 ? 8 : 10), z = p.z + Math.cos(yaw) * (r > 9 ? 8 : 10); if (free(x, z, 1)) { rod([x, 0, z], [x, 24, z], .2, 0x777d80); box(x, 24, z, 3.4, .5, .6, 0x3b4043, rng() * 3); } }
  }
  // The prep area inside the last bend: tents in the colours of their crews, vans behind them.
  for (const [x, z, color] of [[-44, -46, 0xc2402e], [-58, -46, 0x2f5f94], [-72, -46, 0xe8b233], [-86, -46, 0x3b7f5c], [-44, -12, 0x2b2d33], [-58, -12, 0xd8d2c4], [-72, -12, 0xa53e5c], [-86, -12, 0x3c8f99]] as const) {
    if (offRoad(x, z) < 15) continue;
    for (const a of [-4.4, 4.4]) for (const b of [-4, 4]) rod([x + a, 0, z + b], [x + a, 2.9, z + b], .07, pale);
    cap(x, 3.7, z, 9.6, 1.8, 8.8, color); box(x, 2.72, z, 9.3, .34, 8.5, color); box(x - 2, .5, z + 2, 2.6, 1, .9, 0x8c2f24); for (let i = 0; i < 4; i++) rod([x + 2.6, i * .26, z + 2.4], [x + 2.6, i * .26 + .25, z + 2.4], .36, black);
    trailer(x, z - 11, Math.PI / 2, 0xe6e1d5, false);
  }

  // ---- ship-to-shore cranes along the quay, and what they unload
  const quay = [shore[3], shore[4]], run = quay[1].clone().sub(quay[0]), reach = run.length(), to = run.clone().normalize(), out = new THREE.Vector3(to.z, 0, -to.x);
  if (!onLand(quay[0].x - out.x * 20, quay[0].z - out.z * 20)) out.negate();
  for (const t of [.16, .36, .56, .78, .97]) {
    const c = quay[0].clone().addScaledVector(to, reach * t).addScaledVector(out, -9), blue = 0x2e5f93, yaw = Math.atan2(to.x, to.z);
    // a: towards the water, b: along the quay.
    const at = (a: number, y: number, b: number): XYZ => [c.x + out.x * a + to.x * b, y, c.z + out.z * a + to.z * b], beam = (p: XYZ, q: XYZ, r: number, color = blue) => rod(at(...p), at(...q), r, color);
    for (const b of [-9, 9]) {
      beam([-7, 0, b], [-5, 31, b * .6], .85); beam([6, 0, b], [6, 31, b * .6], .85); beam([-7, 9, b], [6, 9, b], .5); beam([-7, 9, b], [6, 24, b * .7], .3);
      beam([6, 31, b * .5], [3, 49, b * .25], .6); beam([-5, 31, b * .5], [3, 49, b * .25], .5);
      for (const far of [44, 26, -17]) beam([3, 49, b * .25], [far, 32.5, b * .3], .12, black);
      beam([-20, 32, b * .36], [46, 32, b * .36], .55);
    }
    for (const a of [-7, 6]) beam([a, 1.6, -9], [a, 1.6, 9], .6);
    for (let a = -18; a < 46; a += 4) beam([a, 32, -3.2], [a, 32, 3.2], .16, steel);
    box(...at(-13, 34.4, 0), 6, 4.4, 9, 0xd9d4c6, yaw + Math.PI / 2);
    const trolley = 16 + 14 * Math.sin(t * 40); box(...at(trolley, 31, 0), 4, 1.4, 5, 0xd07029, yaw + Math.PI / 2); box(...at(trolley, 28.8, 3.4), 2.4, 2.6, 2.4, 0x35444b, yaw);
    for (const b of [-1.6, 1.6]) beam([trolley, 31, b], [trolley, 17, b], .06, black);
    const load = at(trolley, 13.6, 0); boxes.push({ x: load[0], y: load[1], z: load[2], yaw: yaw + Math.PI / 2, color: colors[Math.round(t * 20) % colors.length] });
  }
  function ship(at: THREE.Vector3, yaw: number, long: number, wide: number, hull: number) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw), spot = (a: number, y: number, b: number): XYZ => [at.x + cos * a + sin * b, y, at.z - sin * a + cos * b], deck = 7.5;
    const form = new THREE.Shape(); form.moveTo(-wide / 2, -long / 2); form.lineTo(wide / 2, -long / 2); form.lineTo(wide / 2, long * .36); form.quadraticCurveTo(wide * .42, long * .46, 0, long / 2); form.quadraticCurveTo(-wide * .42, long * .46, -wide / 2, long * .36);
    for (const [low, h, color, grow] of [[-3.4, 3.2, 0x7b2a22, .97], [-.2, deck + .2, hull, 1]] as const) {
      const body = new THREE.Mesh(new THREE.ExtrudeGeometry(form, { depth: h, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, h, 0), new THREE.MeshStandardMaterial({ color, roughness: .55 }));
      body.scale.set(grow, 1, -1); body.rotation.y = yaw + Math.PI; body.position.set(at.x, low, at.z); body.material.side = THREE.DoubleSide; body.castShadow = true; group.add(body);
    }
    const back = -long * .33; box(...spot(0, deck + 11, back), wide * .86, 22, 9, 0xe8e4da, yaw); for (let i = 0; i < 6; i++) box(...spot(0, deck + 3.2 + i * 3.1, back + 4.55), wide * .8, 1, .1, 0x22313a, yaw);
    box(...spot(0, deck + 22.6, back), wide * 1.02, 2, 5, 0xe8e4da, yaw); rod(spot(0, deck + 21, back - 7), spot(0, deck + 28, back - 7), 2.2, 0x1f4f83);
    for (let b = -long * .22; b < long * .36; b += 13.6) for (let a = -wide / 2 + 2.4; a < wide / 2 - 1; a += 2.75) { const n = 2 + Math.floor(rng() * 4); for (let k = 0; k < n; k++) { const p = spot(a, deck + k * 2.59, b); boxes.push({ x: p[0], y: p[1], z: p[2], yaw: yaw + Math.PI / 2, color: colors[Math.floor(rng() * colors.length)] }); } }
  }
  const berth = quay[0].clone().addScaledVector(to, reach * .55).addScaledVector(out, 21);
  ship(berth, Math.atan2(to.x, to.z), 290, 34, 0x1d3550);
  ship(quay[0].clone().addScaledVector(to, reach * 1.6).addScaledVector(out, 330), Math.atan2(to.x, to.z) + .9, 220, 30, 0x2b2b2e);

  const painted = new THREE.MeshStandardMaterial({ map: containerPaint(), roughness: .67 }), body = containerGeometry(LONG), cells = new Map<string, typeof boxes>();
  for (const b of boxes) { const key = Math.round(b.x / CELL) + ',' + Math.round(b.z / CELL); cells.get(key)?.push(b) ?? cells.set(key, [b]); }
  for (const [key, list] of cells) {
    const mesh = new THREE.InstancedMesh(body, painted, list.length), tint = new THREE.Color(), part = new THREE.Group(), [i, j] = key.split(',').map(Number);
    list.forEach(({ x, y, z, yaw, color }, n) => { mesh.setMatrixAt(n, new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z)); mesh.setColorAt(n, tint.set(color)); });
    mesh.castShadow = mesh.receiveShadow = true; part.add(mesh); group.add(part); parts.push({ at: new THREE.Vector2(i * CELL, j * CELL), group: part });
  }

  // ---- tank farm
  for (const [mx, my, r, h] of [[735, 560, 12, 14], [690, 540, 14, 17], [745, 625, 15, 15], [650, 590, 12, 13], [690, 625, 14, 18], [610, 620, 11, 12], [640, 660, 13, 15], [800, 655, 11, 13]]) {
    const { x, z } = px(mx, my);
    if (!onLand(x, z) || offRoad(x, z) < r + 14 || offRail(x, z) < r + 5) continue;
    rod([x, 0, z], [x, h, z], r, 0xc4bbab); for (let y = 2.4; y < h; y += 3.2) rod([x, y, z], [x, y + .16, z], r + .12, 0x8d877d); rod([x, h, z], [x, h + .35, z], r + .2, steel);
    for (let j = 0; j < 28; j++) { const edge = (n: number, y: number): XYZ => [x + r * Math.cos(n * Math.PI / 14), y, z + r * Math.sin(n * Math.PI / 14)]; rod(edge(j, h), edge(j, h + 1.4), .04, steel); rod(edge(j, h + 1.4), edge(j + 1, h + 1.4), .04, steel); }
    for (let j = 0; j < 22; j++) { const a = j * .09, b = (j + 1) * .09, y = h * j / 22; rod([x + (r + .6) * Math.cos(a), y, z + (r + .6) * Math.sin(a)], [x + (r + .6) * Math.cos(b), y + h / 22, z + (r + .6) * Math.sin(b)], .16, rust); }
    rod([x, 1.4, z], [x + r + 9, 1.4, z], .3, rust); rod([x + r + 9, 1.4, z], [x + r + 9, 0, z], .3, rust);
  }

  // ---- grandstands
  const shirts = [0x3d6ea8, 0xc14b36, 0xd9cfb8, 0x36424c, 0x6e8b4f];
  function stand(d: number, k: number, away: number, wide: number, seats: number) {
    const f = frameAt(d), yaw = Math.atan2(f.tangent.x, f.tangent.z), spot = (a: number, y: number, o: number): XYZ => { const p = f.at(k * (rail(d, k) + away + o)).addScaledVector(f.tangent, a); return [p.x, y, p.z]; };
    for (let row = 0; row < 7; row++) {
      box(...spot(0, .3 + row * .24, row * 1.05), 1.1, .6 + row * .48, wide, 0x8f9496, yaw); box(...spot(0, .68 + row * .48, row * 1.05 + .2), .45, .1, wide - .6, shirts[row % 2 ? 0 : 1], yaw);
      if (row % 2 === 0) for (let i = 0; i < seats; i++) { const p = spot((i + .2 + rng() * .6) / seats * wide - wide / 2, 0, row * 1.05 - .2); people.push({ x: p[0], y: .6 + row * .48, z: p[2], yaw: Math.atan2(-f.side.x * k, -f.side.z * k) + rng() * .5 - .25, mood: .7 + rng() * .3 }); }
    }
    for (let a = -wide / 2; a <= wide / 2; a += wide / 4) { rod(spot(a, 0, 7.8), spot(a, 8.6, 7.8), .14, steel); rod(spot(a, 8.6, 7.8), spot(a, 7.5, -1), .1, steel); }
    const roof = spot(0, 8.15, 3.3), m = new THREE.Mesh(new THREE.BoxGeometry(9.6, .16, wide + 1), new THREE.MeshStandardMaterial({ color: 0xdcd6c8 })); m.position.set(...roof); m.rotation.set(0, yaw, -k * .125, 'YXZ'); m.castShadow = true; group.add(m);
  }
  stand(34, -1, 4, 34, 11); stand(-22, -1, 4, 26, 8); stand(1030, -1, 4, 40, 12); stand(length - circuit.finishLead + 4, -1, 4, 34, 10); stand(RAIL + 62, 1, 5, 30, 11);
  const watch = (d: number, k: number, n: number) => { for (let i = 0; i < n; i++) { const f = frameAt(d + i * .9), p = f.at(k * (rail(f.d, k) + 1.3 + rng() * 1.1)); people.push({ x: p.x, y: p.y, z: p.z, yaw: Math.atan2(-f.side.x * k, -f.side.z * k) + rng() * .5 - .25, mood: .75 + rng() * .25 }); } };
  watch(-12, 1, 26); watch(QUARTER_MILE - 8, 1, 14); watch(RAIL - 40, 1, 20); watch(1232, 1, 18); watch(length - circuit.finishLead - 8, 1, 14);

  // Crew cars line the strip, facing the opening between the two spectator stands.
  const parking: ParkingSpot[]=[];
  const paints=[0x2d343c,0xe16717,0x984047,0xe5e1d6,0x274fa1,0x242327,0xefba29];
  for (const s of [-1,1]) {
    for (let z=-22;z<44;z+=3.65){
      if(Math.abs(z-22)<2 || Math.abs(z-16)<2 || Math.abs(z+16)<2 || (s<0 && (z< -6 || z>13))) continue;
      parking.push({x:s*16.95,z,yaw:-s*1.3,tint:new THREE.Color(paints[parking.length%paints.length])});
    }
    if (s<0) watch(-9,s,22);
    watch(24,s,24);
  }
  let fleet: Awaited<ReturnType<typeof modelFleet>> | undefined;
  // ---- palms along the roads, houses behind the prep area and the big bridge far out
  const palm = (x: number, z: number) => { const h = 9 + rng() * 6, lean = (rng() - .5) * 1.4; rod([x, 0, z], [x + lean * .4, h * .55, z], .24, 0x7c6650); rod([x + lean * .4, h * .55, z], [x + lean, h, z], .19, 0x86705a); const r = 2.9 + rng() * .9; cap(x + lean, h - .1, z, r, r, r, rng() > .5 ? 0x5d7434 : 0x6f7c39, rng() * 6, true); cap(x + lean, h - .5, z, r * .7, r * .8, r * .7, 0x8a7442, rng() * 6, true); };
  for (const z of [53,103,145,220,263,321,370,440,515,609]) palm(17.8,z);
  for (const z of [66,124,190,291,387,473]) palm(-19.7,z);
  for (const [from, upto, k] of [[2700, 3100, 1], [3090, 3330, 1], [940, 1170, 1], [2030, 2400, 1], [3000, 3110, -1]] as const) for (let d = from; d < upto; d += 17) { const f = frameAt(d), p = f.at(k * (rail(d, k) + 7.5)); if (offRoad(p.x, p.z) > 13 && offRail(p.x, p.z) > 6 && onLand(p.x, p.z) && offShore(p.x, p.z) > 4) palm(p.x, p.z); }
  for (let x = -210; x < 130; x += 21) for (let z = -182; z > -420; z -= 30) {
    const u = x + rng() * 5, v = z - rng() * 6, w = 9 + rng() * 4, h = 3.2 + (rng() > .7 ? 2.8 : 0), turn = rng() > .5 ? 0 : Math.PI / 2;
    if (!free(u, v, 8)) continue;
    box(u, h / 2, v, w, h, 9, [0xd8c8ac, 0xc9b79f, 0xe2d8c6, 0xb9c2bd, 0xd6ab8b][Math.floor(rng() * 5)], turn); cap(u, h + 1.1, v, w + 1.2, 2.2, 10.2, [0x8a4a33, 0x6e4435, 0x5c5650][Math.floor(rng() * 3)], turn);
    for (const a of [-2.4, 2.2]) box(u + a, 1.7, v + (turn ? w / 2 : 4.52), 1.3, 1.2, .06, 0x2b3940); if (rng() > .45) palm(u + 8, v + 9);
  }
  {
    // Seen through a lot of evening air, so it has the colour of the haze already.
    const far = new THREE.Group(), pieces = kit(far), green = 0x8f9c8f, a = quay[1].clone().addScaledVector(out, 560).addScaledVector(to, 420), way = new THREE.Vector3(-to.x * .9 + out.x * .2, 0, -to.z * .9 + out.z * .2).normalize();
    const spot = (s: number, y: number, o = 0): XYZ => [a.x + way.x * s + way.z * o, y, a.z + way.z * s - way.x * o], yaw = Math.atan2(way.x, way.z);
    for (let s = -700; s < 1100; s += 60) { const y = 52 - Math.max(0, Math.abs(s + 30 - 220) - 330) * .09; pieces.box(...spot(s + 30, y), 16, 3, 61, green, yaw); if (Math.abs(s - 220) > 330) pieces.box(...spot(s, y / 2), 12, y, 3, green, yaw); }
    for (const s of [0, 440]) for (const o of [-8, 8]) { pieces.box(...spot(s, 55, o), 3, 112, 5, green, yaw); for (const y of [70, 88, 107]) pieces.box(...spot(s, y), 16, 3, 3, green, yaw); }
    for (const o of [-8, 8]) for (let i = 0; i < 24; i++) { const c = (t: number) => 56 + 54 * ((t - .5) * 2) ** 2; pieces.rod(spot(440 * i / 24, c(i / 24), o), spot(440 * (i + 1) / 24, c((i + 1) / 24), o), .6, green); if (i % 2) pieces.rod(spot(440 * i / 24, c(i / 24), o), spot(440 * i / 24, 52, o), .22, green); }
    for (const o of [-8, 8]) for (const [s, e] of [[0, -200], [440, 640]]) pieces.rod(spot(s, 110, o), spot(e, 52, o), .6, green);
    pieces.draw(); far.traverse(m => { if (m instanceof THREE.InstancedMesh) { m.material = new THREE.MeshBasicMaterial({ color: 0xc9c2bb, fog: false }); m.castShadow = m.receiveShadow = false; } }); group.add(far);
  }
  draw();

  // ---- the freight train. One comes, and the one before it is still on its way out.
  const beam = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6, 4.4) });
  function consist() {
    const set = new THREE.Group(), freight = kit(set), loads: { z: number; color: number }[] = [];
    let z = 0;
    for (let i = 0; i < 2; i++) {
      const m = z - 8.5;
      freight.box(0, 1.02, m, 2.8, .5, 16.6, black); freight.box(0, 2.35, m - 1.6, 2, 2.3, 12.6, 0xbf5123); freight.box(0, 2.62, m + 5.4, 2.9, 2.75, 3.2, 0xdf7527); freight.box(0, 1.9, m + 7.5, 2.2, 1.35, 1.4, 0xdf7527);
      freight.box(0, 3.35, m + 5.4, 2.94, .75, 3.24, 0x1d2428); freight.box(0, 3.98, m + 5.4, 3, .16, 3.5, black); freight.box(0, 3.6, m - 1.6, 1.7, .3, 11, black); freight.box(0, 1.42, m, 2.94, .3, 16.5, 0xfeb322); freight.box(0, .62, m + 8.35, 2.7, .8, .35, 0xd8d2c4);
      for (const s of [-1, 1]) { for (let k = -7; k < 7; k += 1.4) freight.box(1.4 * s, 1.95, m + k, .05, .85, .05, pale); freight.box(1.4 * s, 2.36, m - .4, .05, .06, 14, pale); }
      // Diesel louvers, cab pillars, couplers, handrails and bogies.
      for(const k of [-1,1]){
        for(let j=0;j<27;j++) freight.box(k*1.02,2.98,m-7+j*.27,.07,.97,.15,0x302e29);
        freight.box(k*1.04,2.19,m-1.68,.06,.21,12,amber);
        freight.box(k*1.07,2.34,m-1.68,.03,.052,12,black);
        for(const a of [3.86,4.85,6.1,6.95]) freight.box(k*1.485,3.36,m+a,.075,.83,.1,0xc96425);
        freight.box(k*.95,3.4,m+7.04,.085,.94,.09,rust);
        for(const a of [-5,5]) {
          freight.box(k*1.16,.65,m+a,.23,.44,3.6,0x38322e);
          for(const b of [-.8,.8]) freight.rod([k*1.19,.52,m+a+b],[k*1.33,.52,m+a+b],.23,steel);
        }
        freight.box(k*1.39,2.84,m+5.43,.16,.17,3.33,amber);
      }
      freight.rod([0,3.65,m-1],[0,4.06,m-1],.32,black);
      freight.box(0,.55,m+8.52,.46,.39,.74,0x36312d);
      for (const a of [-5.6, -4, 4, 5.6]) freight.rod([-1.2, .5, m + a], [1.2, .5, m + a], .5, black);
      z -= 17;
    }
    for (let i = 0; i < 5; i++) {
      const m = z - 7; freight.box(0, 1, m, 2.7, .42, 13.3, 0x3c3d3e); for (const a of [-5, -3.6, 3.6, 5]) freight.rod([-1.2, .46, m + a], [1.2, .46, m + a], .46, black);
      if (i % 2) { freight.box(0, 2.6, m, 2.8, 2.75, 13, colors[i * 2]); for (let k = -6.5; k <= 6.5; k++) freight.box(0, 2.6, m + k, 2.92, 2.8, .12, colors[i * 2]); freight.box(0, 4, m, 2.94, .12, 13.1, steel); } else loads.push({ z: m, color: colors[(i * 3 + 2) % colors.length] });
      z -= 14;
    }
    freight.draw();
    const mesh = new THREE.InstancedMesh(body, painted, loads.length); loads.forEach(({ z: at, color }, i) => { mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 1.22, at)); mesh.setColorAt(i, new THREE.Color(color)); }); mesh.castShadow = mesh.receiveShadow = true;
    for (const [x, y] of [[-.35, 3.0], [.35, 3.0], [-.9, 1.5], [.9, 1.5]]) { const m = new THREE.Mesh(new THREE.SphereGeometry(.17, 8, 6), beam); m.position.set(x, y, y > 2 ? -1.42 : -.28); set.add(m); }
    set.add(mesh); set.rotation.y = turned; group.add(set);
    set.traverse(m => { if (m instanceof THREE.InstancedMesh) m.frustumCulled = false; });
    return set;
  }
  const trains = [consist(), consist()];
  // Small plumes drift downwind behind each diesel. Only the nearest train needs them.
  const smoke = Array.from({length:18},()=> {
    const puff = new THREE.Sprite(new THREE.SpriteMaterial({map:glowMap,color:0x594e43,transparent:true,depthWrite:false}));
    group.add(puff);
    return puff;
  });
  function exhaust(head:number, camera:THREE.Camera) {
    const nearby=Math.abs(head)<155 && Math.abs(camera.position.z-RAIL)<170;
    smoke.forEach((puff,i)=>{
      puff.visible=nearby;
      if (!nearby) return;
      const age=(time*.72+i/18)%1;
      puff.position.set(...along(head-9.5-(i%2)*17-age*23,age*2.6,4.1+age*4.6));
      puff.material.opacity=.45*(1-age);
      puff.scale.setScalar(1.35+age*8);
    });
  }

  const chart = {
    land: outline.map(p => [clamp(p.x, -900, 620), clamp(p.z, -460, 1420)] as [number, number]),
    places: [['Drag strip', 200, 26], ['Rail crossing', RAIL, 30], ['Grandstand', 1030, 30], ['Port gantry turn', 1240, 24], ['Container yard', 1860, -46], ['Tank farm', 2320, 34], ['Overpass', over, 34], ['Finish', length - circuit.finishLead, 34], ['Prep area', 3215, 24]]
      .map(([name, d, off]) => { const p = frameAt(d as number).at(off as number); return { name: name as string, x: p.x, z: p.z }; }),
  };
  let time = 0;
  return {
    group, circuit, people, air, chart,
    crowdCenters: [QUARTER_MILE,RAIL-26,RAIL+62,1030,1232,length-circuit.finishLead].map(d=>frameAt(d).at(0,1.4)),
    async load() { fleet=await modelFleet(parking); group.add(fleet.group); },
    /** What this part of the lap is called. */
    sectorAt: (d: number) => SECTORS.reduce((name, [from, to]) => d >= from ? to : name, SECTORS[0][1]),
    update(dt: number, camera: THREE.Camera, countdown = 8, drag = false) {
      time += dt;
      air.update(dt, camera);
      fleet?.update(camera.position);
      ripple.offset.set(time * .012, time * .007);
      for (const { at, group: part } of parts) part.visible = Math.hypot(at.x - camera.position.x, at.y - camera.position.z) < SEEN;
      const departing = train.departing(countdown);
      exhaust(Math.abs(train.head)<Math.abs(departing)?train.head:departing,camera);
      [train.head, departing].forEach((head, i) => { const set = trains[i]; set.visible = head > -760 && head < 640; if (set.visible) set.position.set(...along(head)); });
      for (let i = 0; i < 2; i++) {
        const on = (train.closing || countdown > .45) && Math.floor(time * 2.4) % 2 === i;
        flash[i].color.setRGB(on ? 8 : .07,on ? .06 : .006,.003);
        signalGlow[i].opacity = on ? .84 : 0;
      }
      arms.forEach(({ pivot, pole, beads, piece, reach }, i) => {
        const gone = train.broken[i];
        pivot.rotation.z = Math.sign(reach) * (1 - smoothstep(0, 1, Math.max(train.arms, countdown-.35))) * 1.42; pivot.visible = !drag || countdown > 0 || i > 0;
        pole.scale.x = gone ? .26 : 1; pole.position.x = reach / 2 * pole.scale.x; beads.forEach(b => b.visible = !gone); piece.visible = gone;
      });
      const phase = countdown <= 0 ? 2 : countdown <= 1 ? 1 : 0;
      tree.forEach((light, i) => light.color.set(i === phase ? [0xff1804, 0xffb509, 0x00ff56][i] : 0x291b12).multiplyScalar(i === phase ? 4 : 1));
    },
  };
}
