import * as THREE from 'three';
import { mergeAll } from '../roadkit';

/** Every sign in the arena, painted once on one sheet. All names are made up for this game. */

const SIZE = 2048;
/** Left, top, width and height on the sheet, in pixels. */
const CELLS = {
  title: [0, 0, 2048, 256], amber: [0, 256, 256, 256], cyan: [256, 256, 256, 256], keep: [512, 256, 256, 256],
  m150: [768, 256, 256, 256], m100: [1024, 256, 256, 256], m50: [1280, 256, 256, 256], height: [1536, 256, 512, 256],
  ad0: [0, 512, 1024, 512], ad1: [1024, 512, 1024, 512], ad2: [0, 1024, 1024, 512], ad3: [1024, 1024, 1024, 512],
  ad4: [0, 1536, 1024, 512], warehouse: [1024, 1536, 1024, 256], garage: [1024, 1792, 1024, 256],
} as const;
export type Sign = keyof typeof CELLS;

function paintSheet(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext('2d')!;
  const heavy = (px: number, slant = true) => `${slant ? 'italic ' : ''}900 ${px}px "Arial Black", Impact, sans-serif`;
  const on = (sign: Sign, draw: (w: number, h: number) => void, ground = '#05070c') => {
    const [x, y, w, h] = CELLS[sign];
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.translate(x, y);
    c.fillStyle = ground; c.fillRect(0, 0, w, h);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    draw(w, h); c.restore();
  };
  const glow = (text: string, x: number, y: number, font: string, color: string, most: number, halo = 26) => {
    c.font = font; c.fillStyle = color; c.shadowColor = color; c.shadowBlur = halo; c.fillText(text, x, y, most); c.shadowBlur = 0;
  };
  on('title', (w, h) => {
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
      c.strokeStyle = i % 2 ? '#00A8FF' : '#FF8C00'; c.lineWidth = 20; c.globalAlpha = 1 - i * .12; c.beginPath();
      const x = w / 2 + s * (610 + i * 52); c.moveTo(x - s * 24, 56); c.lineTo(x + s * 24, h / 2); c.lineTo(x - s * 24, h - 56); c.stroke();
    }
    c.globalAlpha = 1;
    glow('HARBOR EIGHT', w / 2, h / 2 + 6, heavy(172), '#fff1dc', 1120);
  });
  const arrow = (sign: Sign, color: string, back: string) => on(sign, () => {
    c.strokeStyle = color; c.lineWidth = 44; c.lineJoin = 'miter'; c.shadowColor = color; c.shadowBlur = 16;
    for (const x of [96, 184]) { c.beginPath(); c.moveTo(x + 40, 34); c.lineTo(x - 44, 128); c.lineTo(x + 40, 222); c.stroke(); }
  }, back);
  arrow('amber', '#ff9a1a', '#150c02'); arrow('cyan', '#16b4ff', '#020c16');
  on('keep', () => {
    c.strokeStyle = '#ffa020'; c.lineWidth = 40; c.shadowColor = '#ff8c00'; c.shadowBlur = 14;
    c.beginPath(); c.moveTo(206, 50); c.lineTo(70, 192); c.moveTo(60, 92); c.lineTo(60, 204); c.lineTo(172, 204); c.stroke();
  }, '#120a02');
  for (const [sign, text] of [['m150', '150'], ['m100', '100'], ['m50', '50']] as const) on(sign, () => glow(text, 126, 134, heavy(118, false), '#ffb050', 226, 12), '#140b02');
  on('height', (w, h) => { c.strokeStyle = '#ffae3c'; c.lineWidth = 12; c.strokeRect(14, 14, w - 28, h - 28); glow('MAX 5.9 m', w / 2, h / 2 + 4, heavy(92, false), '#ffc06a', w - 70, 8); }, '#1a0f02');
  on('warehouse', (w, h) => { c.strokeStyle = '#00A8FF'; c.lineWidth = 9; c.strokeRect(16, 16, w - 32, h - 32); glow('WAREHOUSE 08', w / 2, h / 2 + 4, heavy(116), '#aee6ff', w - 100, 30); }, '#01070d');
  on('garage', (w, h) => { glow('UNDERGROUND', w / 2, h / 2 + 4, heavy(132), '#ffc77d', w - 70, 30); c.fillStyle = '#FF8C00'; c.fillRect(40, h - 34, w - 80, 9); }, '#0d0702');
  // ---- advertising: cool and bright, the one cold light among the amber
  const ad = (sign: Sign, top: string, bottom: string, hues: [string, string], art: (w: number, h: number) => void) => on(sign, (w, h) => {
    const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, hues[0]); g.addColorStop(1, hues[1]); c.fillStyle = g; c.fillRect(0, 0, w, h);
    art(w, h);
    c.textAlign = 'left'; glow(top, 56, h * .58, heavy(136), '#ffffff', w - 110, 18); c.font = '700 46px "Helvetica Neue", Arial, sans-serif'; c.fillStyle = '#d6f1ff'; c.fillText(bottom, 62, h * .82, w - 130);
  });
  ad('ad0', 'TIDEWATER', 'Synthetic oil for engines with a past', ['#00243d', '#0094e0'], (w, h) => { c.fillStyle = '#ffffff22'; for (let i = 0; i < 9; i++) { c.beginPath(); c.ellipse(w * .8, h * (.1 + i * .1), 340 - i * 24, 34, -.2, 0, 7); c.fill(); } });
  ad('ad1', 'GRIPWORKS', 'Semi-slick tyres. Street legal. Just.', ['#020a16', '#0b56b4'], (w, h) => { c.strokeStyle = '#3fb7ff'; c.lineWidth = 46; c.beginPath(); c.arc(w * .86, h * .3, 150, 0, 7); c.stroke(); c.setLineDash([24, 18]); c.lineWidth = 12; c.beginPath(); c.arc(w * .86, h * .3, 186, 0, 7); c.stroke(); c.setLineDash([]); });
  ad('ad2', 'RADIO 88.8', 'Harbor nights, all night', ['#001a2b', '#00b7d8'], (_, h) => { c.fillStyle = '#bff3ff'; for (let i = 0; i < 40; i++) { const t = Math.abs(Math.sin(i * 1.7) * Math.cos(i * .43)) * 170 + 12; c.fillRect(40 + i * 24.5, h * .26 - t / 2, 13, t); } });
  ad('ad3', 'OVERBOOST', 'Turbos rebuilt while you wait', ['#04101f', '#0072c6'], (w, h) => { c.strokeStyle = '#7fd6ff'; c.lineWidth = 16; c.beginPath(); for (let a = 0; a < 22; a += .1) { const r = 10 + a * 8; c.lineTo(w * .83 + Math.cos(a) * r, h * .36 + Math.sin(a) * r); } c.stroke(); });
  ad('ad4', 'PIER 8 DINER', 'Open until the last car leaves', ['#02131f', '#1482c8'], (w, h) => { c.fillStyle = '#ffae3c'; c.beginPath(); c.arc(w * .87, h * .27, 82, 0, 7); c.fill(); c.fillStyle = '#04263c'; c.beginPath(); c.arc(w * .905, h * .22, 74, 0, 7); c.fill(); });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Collects glowing panels from the sheet into one mesh. A panel looks the way `yaw` points. */
export class Signs {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(sign: Sign, w: number, h: number, x: number, y: number, z: number, yaw: number, { gain = 1, flip = false, tilt = 0 } = {}): void {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, [l, t, cw, ch] = CELLS[sign];
    for (let i = 0; i < 4; i++) { const u = flip ? 1 - uv.getX(i) : uv.getX(i); uv.setXY(i, (l + 2 + u * (cw - 4)) / SIZE, 1 - (t + 2 + (1 - uv.getY(i)) * (ch - 4)) / SIZE); }
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(gain), 3));
    this.parts.push(g.rotateX(tilt).rotateY(yaw).translate(x, y, z));
  }

  finish(): THREE.Mesh {
    const mesh = new THREE.Mesh(mergeAll(this.parts)!, new THREE.MeshBasicMaterial({ map: paintSheet(), vertexColors: true }));
    mesh.name = 'signs';
    mesh.layers.enable(1);
    return mesh;
  }
}

/** White lettering on black, for paint that is laid on the road. */
export function stencil(texts: string[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256 * texts.length;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000'; c.fillRect(0, 0, 512, canvas.height);
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '900 236px "Arial Narrow", Impact, Arial, sans-serif';
  texts.forEach((t, i) => c.fillText(t, 256, 256 * i + 138, 480));
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 8;
  return t;
}
