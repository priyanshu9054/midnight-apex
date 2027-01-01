import * as THREE from 'three';
import { clouds, dice } from './arena/kit';
import { mergeAll } from './roadkit';

/**
 * Paint on walls: six large pieces and eight quick tags, all drawn here with names made up for this game, and the dark
 * runs that water leaves. A wall takes them as flat prints that are lit like the wall itself.
 */

export type Print = { piece: number } | { tag: number };
const SIZE = 2048, WILD = ['LOWTIDE', 'KAZE 88', 'REDLINE', 'NITE OWL', 'SLYDE', 'HARBOR'], QUICK = ['zeke', 'MOTH', 'kilo8', 'RAIN', 'dusk!', 'OTTO', 'N8', 'vex'];
const INKS: [string, string, string, string, string][] = [
  // top of the letters, foot of the letters, outline, the cloud behind, a hard accent
  ['#36e0ff', '#1438c8', '#06070f', '#ff3d9a', '#f4fbff'], ['#ffd83a', '#ff5a1c', '#15080a', '#3a1d8a', '#fff3cf'], ['#ff4a4a', '#8d0d2c', '#f2efe6', '#15161c', '#ffc8c0'],
  ['#9cff6a', '#0c8a62', '#07120e', '#c7f23a', '#f4ffe6'], ['#ff9ae6', '#7a28e0', '#0b0716', '#24d0ff', '#fff0fc'], ['#f4f4ee', '#9fb2c4', '#0d1220', '#ff7a1c', '#ffffff'],
];

/** One word the way it is done at night: a cloud, a deep shadow, the letters leaning on each other, then light and drips. */
function wildstyle(c: CanvasRenderingContext2D, word: string, [top, foot, line, cloud, shine]: string[], rng: () => number): void {
  const W = 1024, H = 512, layer = (draw: (k: CanvasRenderingContext2D) => void) => { const s = document.createElement('canvas'); s.width = W; s.height = H; const k = s.getContext('2d')!; draw(k); return s; };
  const size = Math.min(330, 1180 / (word.length * .74)), font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  const place: { ch: string; x: number; y: number; turn: number; wide: number; tall: number; lean: number }[] = [];
  const ruler = c; ruler.font = font;
  let x = 0;
  for (const ch of word) { const w = ruler.measureText(ch).width * .83, wide = .92 + rng() * .26; place.push({ ch, x: x + w * wide / 2, y: (rng() - .5) * 34, turn: (rng() - .5) * .20, wide, tall: 1.05 + rng() * .34, lean: -.10 + (rng() - .5) * .22 }); x += w * wide; }
  const fit = Math.min(1, 860 / x), each = (k: CanvasRenderingContext2D, draw: (ch: string) => void, dx = 0, dy = 0) => {
    k.font = font; k.textAlign = 'center'; k.textBaseline = 'middle'; k.lineJoin = 'round';
    for (const p of place) { k.save(); k.translate(W / 2 + (p.x - x / 2) * fit + dx, H / 2 + p.y * fit + dy); k.rotate(p.turn); k.transform(1, 0, p.lean, 1, 0, 0); k.scale(p.wide * fit, p.tall * fit); draw(p.ch); k.restore(); }
  };
  // The cloud: fat soft-edged blobs, then a spatter of fine drops round it.
  for (let k = 0; k < 26; k++) { const a = rng() * 6.3, r = 60 + rng() * 74, px = W / 2 + Math.cos(a) * (W * .33) * Math.sqrt(rng()), py = H / 2 + Math.sin(a) * H * .20, g = c.createRadialGradient(px, py, r * .7, px, py, r); g.addColorStop(0, cloud); g.addColorStop(1, `${cloud}00`); c.globalAlpha = .8; c.fillStyle = g; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill(); }
  c.fillStyle = cloud; for (let k = 0; k < 420; k++) { c.globalAlpha = .2 + rng() * .5; const a = rng() * 6.3, s = .8 + rng() * .35; c.beginPath(); c.arc(W / 2 + Math.cos(a) * W * .43 * s, H / 2 + Math.sin(a) * H * .36 * s, .6 + rng() * 2.4, 0, 7); c.fill(); }
  c.globalAlpha = 1;
  const letters = layer(k => {
    k.strokeStyle = line; k.fillStyle = line;
    for (let d = 20; d >= 0; d -= 2) each(k, ch => { k.lineWidth = 30; k.strokeText(ch, 0, 0); }, d, d * .8);
    const inner = layer(f => {
      const g = f.createLinearGradient(0, H * .22, 0, H * .80); g.addColorStop(0, top); g.addColorStop(.45, top); g.addColorStop(1, foot); f.fillStyle = g;
      // One gradient across all the letters, so it is laid on afterwards through their shapes.
      each(f, ch => f.fillText(ch, 0, 0)); f.globalCompositeOperation = 'source-in'; f.fillRect(0, 0, W, H); f.globalCompositeOperation = 'source-atop';
      for (let b = 0; b < 34; b++) { f.globalAlpha = .16 + rng() * .3; f.fillStyle = rng() < .5 ? shine : foot; f.beginPath(); f.arc(rng() * W, H * (.45 + rng() * .4), 4 + rng() * 24, 0, 7); f.fill(); }
      f.globalAlpha = .9; f.strokeStyle = shine; each(f, ch => { f.lineWidth = 8; f.strokeText(ch, 0, 0); }, 7, 8);
      f.globalAlpha = 1; f.globalCompositeOperation = 'destination-over'; f.globalCompositeOperation = 'source-over';
    });
    k.drawImage(inner, 0, 0);
    k.strokeStyle = line; each(k, ch => { k.lineWidth = 5; k.strokeText(ch, 0, 0); });
    // Sparks of light where a can was held still.
    for (let b = 0; b < 4; b++) { const px = W * (.18 + rng() * .64), py = H * (.28 + rng() * .18), r = 15 + rng() * 15, g = k.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, '#fff'); g.addColorStop(1, '#ffffff00'); k.fillStyle = g; k.fillRect(px - r, py - r, r * 2, r * 2); k.fillStyle = '#fff'; k.fillRect(px - r * 1.5, py - 1, r * 3, 2); k.fillRect(px - 1, py - r * 1.5, 2, r * 3); }
  });
  // Bent along a wave, column by column, so that no two letters sit on one line.
  const bend = 16 + rng() * 16, phase = rng() * 6.3, arch = (rng() - .5) * 60;
  for (let i = 0; i < W; i += 2) { const u = i / W - .5, s = 1 + .12 * Math.sin(u * 7 + phase * 2), dy = Math.sin(u * 8 + phase) * bend + arch * (u * u * 4 - .4); c.drawImage(letters, i, 0, 2, H, i, H / 2 - H * s / 2 + dy, 2, H * s); }
  c.lineCap = 'round';
  for (let k = 0; k < 13; k++) { const px = W * (.14 + rng() * .72), y0 = H * (.66 + rng() * .06), far = 20 + rng() * 96; c.strokeStyle = rng() < .6 ? line : foot; c.globalAlpha = .85; c.lineWidth = 2 + rng() * 4; c.beginPath(); c.moveTo(px, y0); c.lineTo(px + rng() * 2, y0 + far); c.stroke(); }
  c.globalAlpha = 1;
}

let sheet: THREE.CanvasTexture | undefined;
/** Three rows of two pieces, then two rows of four tags. */
function paint(): THREE.CanvasTexture {
  if (sheet) return sheet;
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!, rng = dice(90210);
  canvas.width = canvas.height = SIZE;
  const wear = (w: number, h: number, n: number, most: number) => {
    c.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < n; k++) { c.globalAlpha = .15 + rng() * .6; c.beginPath(); c.ellipse(rng() * w, rng() * h, rng() * most, rng() * most * .5, rng() * 3, 0, 7); c.fill(); }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  };
  WILD.forEach((word, i) => { c.save(); c.translate(i % 2 * 1024, Math.floor(i / 2) * 512); c.beginPath(); c.rect(3, 3, 1018, 506); c.clip(); wildstyle(c, word, INKS[i], rng); wear(1024, 512, 420, 7); c.restore(); });
  QUICK.forEach((word, i) => {
    c.save(); c.translate(i % 4 * 512, 1536 + Math.floor(i / 4) * 256); c.beginPath(); c.rect(3, 3, 506, 250); c.clip();
    const ink = ['#0b0b0d', '#e9e7df', '#b3131c', '#0b0b0d', '#1f6fd0', '#0b0b0d', '#e9e7df', '#d6a514'][i];
    c.translate(256, 132); c.rotate(-.07 + (rng() - .5) * .14); c.transform(1, 0, -.22, 1, 0, 0); c.font = `italic 700 ${word.length < 3 ? 190 : word.length > 4 ? 128 : 150}px "Marker Felt", "Comic Sans MS", "Segoe Print", cursive`;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.fillStyle = c.strokeStyle = ink; c.lineWidth = 7; c.fillText(word, 0, 0, 430); c.strokeText(word, 0, 0, 430);
    // One sweep below the name, and what ran down from it.
    c.lineCap = 'round'; c.lineWidth = 9; c.beginPath(); c.moveTo(-180, 74); c.quadraticCurveTo(20, 48 + rng() * 40, 196, 66 + rng() * 18); c.stroke();
    for (let k = 0; k < 6; k++) { const x = -150 + rng() * 300; c.lineWidth = 2 + rng() * 3; c.beginPath(); c.moveTo(x, 34); c.lineTo(x, 50 + rng() * 74); c.stroke(); }
    c.setTransform(1, 0, 0, 1, i % 4 * 512, 1536 + Math.floor(i / 4) * 256); wear(512, 256, 150, 5); c.restore();
  });
  sheet = new THREE.CanvasTexture(canvas);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = 8;
  return sheet;
}

/** Somewhere flat that can be painted: its middle, the way it looks, and its size in metres. */
export interface Wall { x: number; y: number; z: number; yaw: number; w: number; h: number }

export class Graffiti {
  private readonly parts: THREE.BufferGeometry[] = [];
  get count(): number { return this.parts.length; }

  /** `off` lifts it clear of the wall, in metres. A piece is twice as wide as it is tall. */
  add(print: Print, { x, y, z, yaw }: Omit<Wall, 'w' | 'h'>, wide: number, roll = 0, off = .004): void {
    const g = new THREE.PlaneGeometry(wide, wide / 2), uv = g.attributes.uv, big = 'piece' in print, i = big ? print.piece % 6 : print.tag % 8;
    const u0 = big ? i % 2 / 2 : i % 4 / 4, u1 = u0 + (big ? .5 : .25), v1 = big ? 1 - Math.floor(i / 2) / 4 : .25 - Math.floor(i / 4) / 8, v0 = v1 - (big ? .25 : .125), e = .002;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 - e : u0 + e, uv.getY(k) ? v1 - e : v0 + e);
    this.parts.push(g.rotateZ(roll).rotateY(yaw).translate(x + Math.sin(yaw) * off, y, z + Math.cos(yaw) * off));
  }

  finish(light: (material: THREE.MeshStandardMaterial, patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void, key: string) => THREE.Material): THREE.Mesh | undefined {
    if (!this.parts.length) return undefined;
    const material = light(new THREE.MeshStandardMaterial({ map: paint(), transparent: true, depthWrite: false, roughness: .55, envMapIntensity: .5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }), shader => {
      shader.uniforms.uClouds = { value: clouds() };
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uClouds; ')
        // The wall shows through where it is rough, and dirt lies over paint as it does over everything else.
        .replace('#include <map_fragment>', '#include <map_fragment>\nfloat wall = texture2D(uClouds, vMapUv * 9.).r; diffuseColor.a *= .93 * smoothstep(.16, .40, wall + .12); diffuseColor.rgb *= .50 + .55 * texture2D(uClouds, vMapUv * 2.3).r;');
    }, 'graffiti');
    const mesh = new THREE.Mesh(mergeAll(this.parts)!, material);
    mesh.name = 'graffiti';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    return mesh;
  }
}
