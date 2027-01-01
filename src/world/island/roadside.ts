import * as THREE from 'three';
import type { Spectator } from '../Crowd';
import { mergeAll } from '../roadkit';
import { lerp } from '../../util/math';
import { outdoors } from './air';
import { Faces, WHITE, beside, paint, step, tone } from './build';
import { dice } from './dice';
import { HALF, bends, curvature, frames, islandHeight, length } from './terrain';
import { RAIL_AT, flare, flareAt, rails, type Post } from './stage';
import { Village, houses } from './village';

const railed = (along: number, side: number, slack = 0) => rails.some(r => r.side === side && along > r.from - slack && along < r.to + slack);
/** The start line set has its own furniture. */
const atStart = (along: number) => along < 230 || along > length - 20;

/** Everything people have put beside the road. */
export class Roadside {
  readonly group = new THREE.Group();
  readonly posts: Post[] = [];
  readonly people: Spectator[] = [];
  /** Every power pole, for what gets strapped to them. */
  readonly poles: { x: number; y: number; z: number; yaw: number; town: boolean }[] = [];
  private readonly village = new Village();
  private readonly lamps: THREE.MeshStandardMaterial;
  /** Spots for garden shrubs round the houses. */
  readonly gardens = this.village.gardens;

  constructor() {
    this.group.name = 'roadside';
    this.group.add(this.village.group);
    this.posts.push(...this.village.posts);
    this.lamps = outdoors(new THREE.MeshStandardMaterial({ color: 0xffc27a, emissive: 0xffa04a, roughness: .5 }), 'plain');
    this.power();
    this.guard();
    this.flags();
    this.arrows();
    this.signs();
    this.crowds();
  }

  /** Keep trees off roofs, yards and wires. */
  readonly keepClear = (x: number, z: number): boolean => houses.some(h => (h.x - x) ** 2 + (h.z - z) ** 2 < 150);

  /** Lamps and windows come up as the light goes. */
  light(dark: number): void {
    this.village.light(dark);
    this.lamps.emissiveIntensity = 7 * dark;
  }

  /**
   * Concrete poles and sagging wires along one side: steel cross-arms with white insulators,
   * a transformer on every third, telephone cables lower down, and lamps in the village.
   */
  private power(): void {
    const solid = new Faces(), glow: THREE.BufferGeometry[] = [], wire: number[] = [];
    const CONCRETE = tone(.40, .385, .35), ARM = tone(.34, .35, .35), CHINA = tone(.78, .77, .72), CAN = tone(.44, .45, .44), BLACK = tone(.028, .028, .030), BAND = tone(.22, .22, .21);
    let before: THREE.Vector3[] | undefined, n = 0;
    for (let along = 240; along < length - 40; along += 37) {
      // The line changes sides rather than run through a bend's inside, and leaves out the earth road.
      const offset = HALF + 3.1, p = beside(along, offset);
      if (along > 4040 && along < 4900 || Math.abs(p.y - p.road) > 4.5 || houses.some(h => Math.hypot(h.x - p.x, h.z - p.z) < 6)) { before = undefined; continue; }
      const across = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw)), ahead = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      /** A spot on the pole: height, sideways towards the verge, and along the road. */
      const at = (y: number, side = 0, on = 0) => new THREE.Vector3(p.x, p.y + y, p.z).addScaledVector(across, side).addScaledVector(ahead, on);
      const bar = (a: THREE.Vector3, b: THREE.Vector3, wide: number, tint = ARM) => solid.tube([a, b], wide, tint, 4);
      const town = houses.some(h => Math.hypot(h.x - p.x, h.z - p.z) < 26);
      solid.tube([at(-.6), at(2.5), at(5.8), at(9.1)], [.185, .168, .145, .118], CONCRETE, 10);
      solid.tube([at(9.1), at(9.16)], [.118, .01], CONCRETE, 10);
      for (const y of [4.9, 5.75, 6.5, 7.3]) solid.tube([at(y), at(y + .07)], .172 - y * .0045, BAND, 10);
      // Step bolts up both sides, and a cable pipe strapped to the back.
      for (let y = 2.3, k = 0; y < 8; y += .45, k++) bar(at(y, k % 2 ? .12 : -.12), at(y + .02, k % 2 ? .31 : -.31), .011, BAND);
      solid.tube([at(-.3, .06, .20), at(6.6, .05, .17)], .035, CAN, 5);
      // The guard that keeps posters off, in hazard stripes where people live.
      if (town) for (let k = 0; k < 6; k++) solid.tube([at(.55 + k * .2), at(.75 + k * .2)], .19, k % 2 ? BLACK : tone(.72, .44, .02), 10);
      const ends: THREE.Vector3[] = [];
      for (const [y, half, count] of [[8.75, 1.05, 3], [7.75, .85, 2]] as const) {
        bar(at(y, -half, .15), at(y, half, .15), .052); if (count > 2) bar(at(y, -half, -.15), at(y, half, -.15), .052);
        for (const s of [-1, 1]) bar(at(y - .5, 0, .13), at(y, s * half * .62, .15), .022);
        for (let k = 0; k < count; k++) {
          const side = count > 2 ? [-.95, .42, .98][k] : [-.72, .76][k];
          solid.tube([.03, .09, .13, .17, .21, .26, .29].map(h => at(y + h, side, .15)), [.030, .062, .036, .060, .034, .050, .020], CHINA, 7);
          ends.push(at(y + .29, side, .15));
        }
      }
      if (n % 3 === 1) {
        // A pair of transformers on brackets, with their bushings and leads.
        for (const s of [-1, 1]) {
          solid.tube([[6.02, .20], [6.06, .255], [6.78, .255], [6.84, .27], [6.90, .20]].map(([y]) => at(y, s * .46)), [.20, .255, .255, .27, .20], CAN, 12);
          for (const on of [-.12, .12]) { solid.tube([6.88, 6.95, 7.00, 7.06].map(y => at(y, s * .46, on)), [.045, .050, .030, .022], CHINA, 6); solid.tube([at(7.06, s * .46, on), at(7.42, s * .58, on * 1.4), at(7.78, s * .74, .15)], .012, BLACK, 3); }
          bar(at(6.2, 0), at(6.2, s * .46), .035); bar(at(6.7, 0), at(6.7, s * .46), .035);
        }
      }
      if (town && n % 2 === 0) {
        solid.tube([at(5.35, -.12), at(5.72, -1.05), at(5.80, -1.72)], .030, CAN, 5);
        const e = at(5.77, -1.86);
        solid.tube([at(5.86, -1.55), at(5.86, -2.18)], [.10, .07], CAN, 6);
        glow.push(new THREE.BoxGeometry(.52, .05, .18).rotateY(p.yaw).translate(e.x, e.y, e.z));
      }
      this.posts.push({ x: p.x, z: p.z, r: .2 });
      this.poles.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, town });
      // Telephone cables run lower, and thicker.
      ends.push(at(5.62, .20), at(5.34, .19));
      bar(at(5.62), at(5.62, .2), .02); bar(at(5.34), at(5.34, .2), .02);
      if (before) ends.forEach((b, i) => {
        const a = before![i], S = 8, phone = i > 4, T = phone ? (i === 5 ? .034 : .024) : .013, sag = phone ? .95 : .72;
        for (let k = 0; k < S; k++) {
          const q = (t: number) => { const w = a.clone().lerp(b, t); w.y -= 4 * t * (1 - t) * sag; return w; };
          const u = q(k / S), w = q((k + 1) / S);
          for (const [dx, dy] of [[0, T], [T, 0]]) wire.push(u.x - dx, u.y - dy, u.z, w.x - dx, w.y - dy, w.z, w.x + dx, w.y + dy, w.z, u.x - dx, u.y - dy, u.z, w.x + dx, w.y + dy, w.z, u.x + dx, u.y + dy, u.z);
        }
      });
      before = ends;
      n++;
    }
    const poles = solid.mesh(outdoors(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .72 }), 'plain'));
    poles.layers.disable(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    g.computeVertexNormals();
    this.group.add(poles, new THREE.Mesh(g, outdoors(new THREE.MeshBasicMaterial({ color: 0x0b0b0d, side: THREE.DoubleSide }), 'wire', shader => {
      // Unlit materials do not carry the view position that the haze needs.
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vViewPosition;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvViewPosition = -mvPosition.xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vViewPosition;');
    })), new THREE.Mesh(mergeAll(glow) ?? new THREE.BufferGeometry(), this.lamps));
  }

  /** Steel rail exactly where cars are stopped, and marker posts where there is none. */
  private guard(): void {
    const beam: [number, number][] = [[0, .40], [.05, .46], [.05, .54], [0, .60], [0, .64], [.05, .70], [.05, .78], [0, .84]];
    const position: number[] = [], posts: THREE.BufferGeometry[] = [], studs: THREE.BufferGeometry[] = [], markers: THREE.BufferGeometry[] = [];
    for (const rail of rails) for (let i = Math.round(rail.from / step); i <= Math.round(rail.to / step); i++) {
      const a = frames[i % frames.length], b = frames[(i + 1) % frames.length], yaw = Math.atan2(a.tangent.x, a.tangent.z);
      const at = (f: typeof a, out: number, y: number) => {
        const away = flare(rail, (f === a ? i : i + 1) * step), w = rail.side * (RAIL_AT + .08 - out + away), x = f.pos.x - f.right.x * w, z = f.pos.z - f.right.z * w;
        // Where it leaves the road it follows the ground.
        return [x, lerp(f.pos.y, islandHeight(x, z), Math.min(1, away)) - .03 + y, z];
      };
      if (i < Math.round(rail.to / step)) for (let k = 1; k < beam.length; k++) {
        const p = at(a, ...beam[k - 1]), q = at(b, ...beam[k - 1]), r = at(b, ...beam[k]), s = at(a, ...beam[k]);
        position.push(...(rail.side > 0 ? [...p, ...r, ...q, ...p, ...s, ...r] : [...p, ...q, ...r, ...p, ...r, ...s]));
      }
      const [x, y, z] = at(a, -.08, 0);
      posts.push(new THREE.BoxGeometry(.11, 1.3, .13).rotateY(yaw).translate(x, y + .2, z));
      if (i % 3 === 0) { const [sx, sy, sz] = at(a, .06, .9); studs.push(new THREE.BoxGeometry(.05, .08, .1).rotateY(yaw).translate(sx, sy, sz)); }
    }
    for (let along = 236; along < length - 30; along += 24) for (const side of [1, -1]) {
      if (railed(along, side, 8)) continue;
      const p = beside(along, side * (HALF + .95));
      markers.push(new THREE.BoxGeometry(.11, .95, .05).rotateY(p.yaw).translate(p.x, p.road + .42, p.z));
      studs.push(new THREE.BoxGeometry(.075, .13, .062).rotateY(p.yaw).translate(p.x, p.road + .76, p.z));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.computeVertexNormals();
    const steel = new THREE.Mesh(g, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.52, .54, .56), roughness: .42, metalness: .55, side: THREE.DoubleSide }), 'plain'));
    const legs = new THREE.Mesh(mergeAll(posts)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.30, .31, .32), roughness: .6, metalness: .4 }), 'plain'));
    const white = new THREE.Mesh(mergeAll(markers)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.72, .72, .70), roughness: .6 }), 'plain'));
    const amber = new THREE.Mesh(mergeAll(studs)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.9, .28, .03), emissive: new THREE.Color(.9, .28, .03), emissiveIntensity: .35, roughness: .4 }), 'plain'));
    for (const mesh of [steel, legs, white]) { mesh.castShadow = mesh.receiveShadow = true; mesh.layers.enable(1); }
    this.group.add(steel, legs, white, amber);
  }

  /** Tall event flags in pairs along the course. */
  private flags(): void {
    const map = paint(256, 1024, c => {
      for (const [x, ground, ink] of [[0, '#ee5a16', '#fff7ea'], [128, '#f1efe8', '#14181d']] as const) {
        c.fillStyle = ground; c.fillRect(x, 0, 128, 1024);
        for (let r = 0; r < 5; r++) for (let i = 0; i < 4; i++) { c.fillStyle = (r + i) % 2 ? '#101216' : '#f7f4ec'; c.fillRect(x + i * 32, r * 32, 32, 32); }
        c.save();
        c.translate(x + 64, 610); c.rotate(-Math.PI / 2);
        c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = 'italic 900 118px Rajdhani,"Arial Black",sans-serif'; c.fillText('APEX', 60, 6, 560);
        c.font = '700 34px "Hiragino Sans",sans-serif'; c.fillText('青葉島ラリー', -270, 4, 240);
        c.restore();
        c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(x, 0, 7, 1024);
      }
    }, false);
    const cloth: number[] = [], uv: number[] = [], normal: number[] = [], poles: THREE.BufferGeometry[] = [];
    let n = 0;
    for (let along = 330; along < length - 90; along += length / 24) {
      n++;
      for (const side of [1, -1]) {
        const p = beside(along, side * (RAIL_AT + 1.05 + flareAt(along, side))), y = Math.max(p.y, p.road - 1), W = .92, H = 4.3, foot = 1.15, tone = n % 2 ? 0 : .5;
        poles.push(new THREE.CylinderGeometry(.03, .045, foot + H + (p.road - y) + .3, 6).translate(p.x, (y + p.road + foot + H) / 2, p.z));
        this.posts.push({ x: p.x, z: p.z, r: .12 });
        const ax = Math.cos(p.yaw) * side, az = -Math.sin(p.yaw) * side, S = 8;
        for (let k = 0; k < S; k++) {
          const v0 = k / S, v1 = (k + 1) / S;
          for (const [u, v] of [[0, v0], [1, v0], [1, v1], [0, v0], [1, v1], [0, v1]]) {
            cloth.push(p.x + ax * u * W, p.road + foot + v * H, p.z + az * u * W);
            uv.push(tone + (side > 0 ? 1 - u : u) * .5, v);
            normal.push(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(cloth, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const flag = new THREE.Mesh(g, outdoors(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }), 'flag', shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float loose = abs(fract(uv.x * 2. + .0001) - .5) * uv.y;
        transformed += normal * sin(uTime * 4.2 + position.y * 1.7 + position.x) * .10 * loose;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uSunColour * pow(max(dot(normalize(-vViewPosition), uSunView), 0.), 3.) * .25;');
    }));
    const stick = new THREE.Mesh(mergeAll(poles)!, outdoors(new THREE.MeshStandardMaterial({ color: 0x23252a, roughness: .5 }), 'plain'));
    flag.castShadow = stick.castShadow = true;
    flag.layers.enable(1);
    this.group.add(flag, stick);
  }

  /** Yellow arrow boards on the outside of the tighter bends. */
  private arrows(): void {
    const map = paint(128, 128, c => {
      c.fillStyle = '#f4bd12'; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#17150f'; c.lineWidth = 6; c.strokeRect(5, 5, 118, 118);
      c.lineWidth = 27; c.lineJoin = 'miter'; c.beginPath(); c.moveTo(84, 22); c.lineTo(44, 64); c.lineTo(84, 106); c.stroke();
    }, false);
    const faces = new Faces(), legs: THREE.BufferGeometry[] = [], white = new THREE.Color(1, 1, 1);
    for (const b of bends) {
      if (b.radius > 128) continue;
      for (let along = b.from - 4; along < b.to + 6; along += 13) {
        if (atStart(along)) continue;
        const p = beside(along, -b.side * (RAIL_AT + 1.0 + flareAt(along, -b.side))), yaw = p.yaw + Math.PI + b.side * .38, sin = Math.sin(yaw), cos = Math.cos(yaw);
        const y = p.road + 1.05, S = .56;
        const at = (x: number, h: number) => new THREE.Vector3(p.x + cos * x, y + h, p.z - sin * x);
        // Drawn pointing left; turned over for right-hand bends.
        const q = [at(-S, 0), at(S, 0), at(S, 2 * S), at(-S, 2 * S)];
        faces.quad(q, 1, 1, white);
        if (b.side < 0) for (let i = faces.uv.length - 8; i < faces.uv.length; i += 2) faces.uv[i] = 1 - faces.uv[i];
        legs.push(new THREE.BoxGeometry(.07, 2.4 + Math.max(0, p.road - p.y), .07).translate(p.x - sin * .06, (p.y + y + 1.1) / 2 - .1, p.z - cos * .06));
        this.posts.push({ x: p.x, z: p.z, r: .12 });
      }
    }
    const back = outdoors(new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .10, roughness: .5 }), 'plain');
    this.group.add(faces.mesh(back), new THREE.Mesh(mergeAll(legs)!, outdoors(new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: .6 }), 'plain')));
  }

  /** Curve mirrors on the tightest bends, and the blue shields and speed signs of a country road. */
  private signs(): void {
    const ORANGE = tone(.78, .20, .012), GREY = tone(.40, .41, .41), posts = new Faces(), faces = new Faces(), glass: THREE.BufferGeometry[] = [];
    const map = paint(1024, 512, c => {
      c.textAlign = 'center'; c.textBaseline = 'middle';
      // A shield for the island's own road, number 88.
      const hex = (r: number) => { c.beginPath(); [[-1, 0], [-.58, -.86], [.58, -.86], [1, 0], [.58, .86], [-.58, .86]].forEach(([x, y], i) => i ? c.lineTo(256 + x * r, 226 + y * r) : c.moveTo(256 + x * r, 226 + y * r)); c.closePath(); };
      c.fillStyle = '#f4f6f8'; c.fillRect(0, 0, 512, 512); c.fillStyle = '#1b5fae'; c.fillRect(0, 0, 512, 452); hex(244); c.fillStyle = '#f4f6f8'; c.fill(); hex(228); c.fillStyle = '#1b5fae'; c.fill();
      c.fillStyle = '#f4f6f8'; c.font = '800 56px "Hiragino Sans","Noto Sans JP",sans-serif'; c.fillText('県 道', 256, 88); c.fillText('青 葉', 256, 366); c.font = '800 190px Arial,sans-serif'; c.fillText('88', 256, 232);
      c.fillStyle = '#16181b'; c.font = '800 50px "Hiragino Sans","Noto Sans JP",sans-serif'; c.fillText('青葉島周遊線', 256, 482, 480);
      c.fillStyle = '#c31a1c'; c.fillRect(512, 0, 512, 512); c.fillStyle = '#f4f6f8'; c.beginPath(); c.arc(768, 256, 186, 0, 6.3); c.fill();
      c.fillStyle = '#123f93'; c.font = '800 226px Arial,sans-serif'; c.fillText('50', 768, 268);
    }, false);
    const disc = (centre: THREE.Vector3, across: THREE.Vector3, r: number, corners: number, u: number, v: number, ru: number, rv: number, start = 0) => {
      const up = new THREE.Vector3(0, 1, 0), rim = (i: number) => start + i / corners * Math.PI * 2, tip = (i: number) => centre.clone().addScaledVector(across, Math.cos(rim(i)) * r).addScaledVector(up, Math.sin(rim(i)) * r);
      for (let i = 0; i < corners; i++) {
        const base = faces.position.length / 3;
        for (const [q, x, y] of [[centre, u, v], [tip(i), u + Math.cos(rim(i)) * ru, v + Math.sin(rim(i)) * rv], [tip(i + 1), u + Math.cos(rim(i + 1)) * ru, v + Math.sin(rim(i + 1)) * rv]] as const) { faces.position.push(q.x, q.y, q.z); faces.uv.push(x, y); faces.color.push(1, 1, 1); }
        faces.index.push(base, base + 1, base + 2);
      }
    };
    for (const b of bends) {
      const along = (b.from + b.to) / 2, side = -b.side;
      if (b.radius > 74 || atStart(along)) continue;
      const p = beside(along, side * (RAIL_AT + 1.7 + flareAt(along, side))), yaw = p.yaw + Math.PI + b.side * .30, y = Math.max(p.y, p.road - .6);
      const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), across = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), at = (h: number, a = 0, d = 0) => new THREE.Vector3(p.x, y + h, p.z).addScaledVector(across, a).addScaledVector(dir, d);
      posts.tube([at(-.6), at(1.2), at(3.25)], .046, ORANGE, 8);
      // A convex mirror in an orange rim under a small visor.
      const dome = new THREE.SphereGeometry(1.15, 24, 5, 0, Math.PI * 2, 0, .36).rotateX(Math.PI / 2).translate(0, 0, -1.15 * Math.cos(.36)).rotateY(yaw), c = at(2.75, 0, .09);
      glass.push(dome.translate(c.x, c.y, c.z));
      const ring = Array.from({ length: 19 }, (_, i) => c.clone().addScaledVector(across, Math.cos(i * Math.PI / 9) * .42).add(new THREE.Vector3(0, Math.sin(i * Math.PI / 9) * .42, 0)));
      posts.tube(ring, .026, ORANGE, 5);
      for (let i = 2; i < 7; i++) posts.quad([ring[i], ring[i + 1], ring[i + 1].clone().addScaledVector(dir, .20), ring[i].clone().addScaledVector(dir, .20)], 1, 1, ORANGE);
      const back = Array.from({ length: 12 }, (_, i) => c.clone().addScaledVector(dir, -.03).addScaledVector(across, -Math.cos(i * Math.PI / 6) * .42).add(new THREE.Vector3(0, Math.sin(i * Math.PI / 6) * .42, 0)));
      for (let i = 1; i < 11; i += 2) posts.quad([back[0], back[i], back[i + 1], back[Math.min(11, i + 2)]], 1, 1, ORANGE);
      this.posts.push({ x: p.x, z: p.z, r: .12 });
    }
    for (let along = 420, n = 0; along < length - 200; along += 480, n++) {
      // Left-hand traffic reads signs on its left.
      const p = beside(along, RAIL_AT + 1.5 + flareAt(along, 1)), yaw = p.yaw + Math.PI, y = Math.max(p.y, p.road - .6);
      if (houses.some(h => Math.hypot(h.x - p.x, h.z - p.z) < 9)) continue;
      const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), across = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), at = (h: number, a = 0, d = 0) => new THREE.Vector3(p.x, y + h, p.z).addScaledVector(across, a).addScaledVector(dir, d);
      posts.tube([at(-.6), at(2.95)], .036, GREY, 8); posts.tube([at(2.95), at(2.97)], [.036, .005], GREY, 8);
      if (n % 2) disc(at(2.55, 0, .05), across, .36, 28, .75, .5, .232, .464);
      else {
        disc(at(2.55, 0, .05), across, .44, 6, .25, 1 - 226 / 512, .5 * 244 / 512, 244 / 512);
        faces.picture([at(1.86, -.42, .05), at(1.86, .42, .05), at(2.10, .42, .05), at(2.10, -.42, .05)], [0, 0, .5, 58 / 512], WHITE);
      }
      this.posts.push({ x: p.x, z: p.z, r: .12 });
    }
    const mirrors = new THREE.Mesh(mergeAll(glass)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.86, .89, .92), metalness: 1, roughness: .05 }), 'plain'));
    this.group.add(posts.mesh(outdoors(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, side: THREE.DoubleSide }), 'plain')), mirrors,
      faces.mesh(outdoors(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .08, roughness: .45, side: THREE.DoubleSide }), 'plain')));
  }

  /** People at the start, on the outside of the good corners and in the village. */
  private crowds(): void {
    const rng = dice(616);
    for (const side of [-1, 1]) for (let row = 0; row < 4; row++) for (let z = -18; z < 33; z += .62 + row * .1 + rng() * .3) {
      if (row > 1 && rng() < .3) continue;
      const x = side * (9.05 + row * .68 + rng() * .28);
      this.people.push({ x, y: islandHeight(x, z), z, yaw: -side * Math.PI / 2 + (rng() - .5) * .7, mood: .92 - row * .18 });
    }
    const group = (along: number, offset: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const p = beside(along + (rng() - .5) * n * .9, offset + Math.sign(offset) * rng() * 2.6);
        if (Math.abs(p.y - p.road) > 5 || houses.some(h => Math.hypot(h.x - p.x, h.z - p.z) < 6.6)) continue;
        this.people.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw - Math.sign(offset) * Math.PI / 2 + (rng() - .5) * .8, mood: .4 + rng() * .5 });
      }
    };
    bends.forEach((b, i) => { if (b.radius < 100 && i % 2 === 0) group((b.from + b.to) / 2, -b.side * (HALF + 5.4), 16 + Math.floor(rng() * 14)); });
    const middle = frames.findIndex(f => Math.hypot(f.pos.x - 556, f.pos.z - 952) < 6) * step;
    for (let k = -4; k < 5; k++) for (const side of [-1, 1]) group(middle + k * 21 + rng() * 8, side * (HALF + 3.2), 2 + Math.floor(rng() * 5));
    void curvature;
  }
}
