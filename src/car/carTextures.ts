import * as THREE from 'three';
import { SIGNATURES, signatureFlank, signatureTop, signatureWords, type Signature } from './signatures';

/** Everything here is drawn at load time: no manufacturer or sponsor artwork ships with the game. */
export type LiveryStyle = 'wangan' | 'volt' | 'drift' | 'rally' | 'pinstripe' | 'split' | 'slash' | Signature;

export const isSignature = (style?: LiveryStyle): style is Signature => SIGNATURES.includes(style as Signature);

const JP = '"Hiragino Kaku Gothic ProN","Hiragino Sans","Noto Sans CJK JP","Yu Gothic",sans-serif';
const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function texture(c: HTMLCanvasElement, colour = true) {
  const t = new THREE.CanvasTexture(c);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A rear plate in the Japanese layout with made-up numbers. */
export function makePlate(text: string): THREE.Texture {
  const key = 'plate:' + text;
  let t = cache.get(key);
  if (t) return t;
  const [c, g] = canvas(256, 128);
  const [area, kana, number] = text.split('|');
  g.fillStyle = '#e9eadf'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#8d9188'; g.lineWidth = 5; g.strokeRect(3, 3, 250, 122);
  g.fillStyle = '#10462e'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `600 27px ${JP}`; g.fillText(area, 128, 25);
  g.font = `600 33px ${JP}`; g.fillText(kana, 27, 80);
  g.font = '700 74px "Helvetica Neue",Arial,sans-serif'; g.fillText(number, 146, 82, 200);
  g.fillStyle = '#b9bcb2'; for (const x of [46, 210]) { g.beginPath(); g.arc(x, 20, 6, 0, 7); g.fill(); }
  t = texture(c); cache.set(key, t);
  return t;
}

/** The colours of a livery that have to change so it still shows on the paint under it. */
interface Inks { slash: string; wangan: string; volt: string; voltEdge: string; gold: string; panel: string; word: string }

export function inksFor(paint: number): Inks {
  const { r, g, b } = new THREE.Color(paint), light = .2126 * r + .7152 * g + .0722 * b;
  const pale = light > .4, deep = light < .15;
  return {
    slash: b > .4 && b > r * 1.6 && b > g * 1.2 ? '#eef2f7' : SLASH_BLUE,
    wangan: pale ? '#12161d' : '#e8edf2',
    volt: deep ? '#eef3f7' : '#11151c', voltEdge: deep ? '#11151c' : '#f5f7fa',
    gold: pale ? '#1b1e25' : '#d9b25a',
    panel: light < .03 ? '#c3c8d0' : '#0d0f14', word: deep ? '#eef3f7' : '#0d0f14',
  };
}

/** Numbers round the speedometer, and where its dial and the rev counter sit on the sheet: middle and radius in pixels. */
export const SPEEDO = [0, 40, 80, 120, 160, 200, 240, 280, 320];
export const DIALS = { width: 1024, height: 576, speed: [350, 172, 158], revs: [686, 172, 158], from: Math.PI * .78, sweep: Math.PI * 1.44 } as const;

/** Backlit dials, the gauge screen and the radio of the R34, on one sheet. */
export function makeDials(): THREE.Texture {
  const key = 'dials', ready = cache.get(key);
  if (ready) return ready;
  const [c, g] = canvas(1024, 576);
  g.fillStyle = '#06070a'; g.fillRect(0, 0, 1024, 576);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const dial = (x: number, y: number, r: number, marks: string[], name: string, needle: number | null, red: number) => {
    const { from, sweep } = DIALS;
    const face = g.createRadialGradient(x, y, r * .1, x, y, r); face.addColorStop(0, '#171b22'); face.addColorStop(1, '#0a0c10');
    g.fillStyle = face; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.strokeStyle = '#59616e'; g.lineWidth = r * .035; g.stroke();
    if (red < 1) { g.strokeStyle = '#ff2a1c'; g.lineWidth = r * .07; g.beginPath(); g.arc(x, y, r * .9, from + sweep * red, from + sweep); g.stroke(); }
    const n = (marks.length - 1) * 5;
    for (let i = 0; i <= n; i++) {
      const a = from + sweep * i / n, big = i % 5 === 0;
      g.strokeStyle = i / n >= red ? '#ff5a48' : '#e9f1ff'; g.lineWidth = r * (big ? .03 : .015);
      g.beginPath(); g.moveTo(x + Math.cos(a) * r * .92, y + Math.sin(a) * r * .92); g.lineTo(x + Math.cos(a) * r * (big ? .78 : .85), y + Math.sin(a) * r * (big ? .78 : .85)); g.stroke();
    }
    g.fillStyle = '#eef4ff'; g.font = `600 ${r * .17}px "Helvetica Neue",Arial,sans-serif`;
    marks.forEach((m, i) => { const a = from + sweep * i / (marks.length - 1); g.fillText(m, x + Math.cos(a) * r * .62, y + Math.sin(a) * r * .62); });
    g.fillStyle = '#9fb4d0'; g.font = `600 ${r * .11}px "Helvetica Neue",Arial,sans-serif`; g.fillText(name, x, y + r * .42);
    // The speed and the revs move, so their needles are parts of the car.
    if (needle === null) return;
    const a = from + sweep * needle;
    g.strokeStyle = '#ff3a22'; g.lineWidth = r * .045; g.beginPath(); g.moveTo(x - Math.cos(a) * r * .14, y - Math.sin(a) * r * .14); g.lineTo(x + Math.cos(a) * r * .84, y + Math.sin(a) * r * .84); g.stroke();
    g.fillStyle = '#20242b'; g.beginPath(); g.arc(x, y, r * .11, 0, 7); g.fill();
  };
  dial(118, 190, 92, ['C', '', 'H'], 'WATER', .48, .86);
  dial(350, 172, 158, SPEEDO.map(String), 'km/h', null, 2);
  dial(686, 172, 158, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], 'x1000 r/min', null, .8);
  dial(912, 190, 92, ['E', '', 'F'], 'FUEL', .72, 2);
  g.fillStyle = '#ffb040'; g.font = '600 20px Menlo,monospace'; g.fillText('034 200', 350, 284);
  // The screen: a trace of boost and a row of bars.
  g.fillStyle = '#041327'; g.fillRect(0, 358, 532, 218);
  g.strokeStyle = '#0f4a7c'; g.lineWidth = 2;
  for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(16 + i * 36, 400); g.lineTo(16 + i * 36, 556); g.stroke(); }
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(16, 404 + i * 38); g.lineTo(304, 404 + i * 38); g.stroke(); }
  g.strokeStyle = '#4fe3ff'; g.lineWidth = 5; g.beginPath();
  for (let i = 0; i <= 96; i++) g.lineTo(16 + i * 3, 540 - 120 * Math.min(1, Math.max(0, (i - 20) / 22)) * (1 - .35 * Math.max(0, Math.sin(i * .21 + 1))));
  g.stroke();
  g.textAlign = 'left'; g.font = '700 22px "Helvetica Neue",Arial,sans-serif';
  ['BOOST', 'OIL', 'EGT', 'TORQ'].forEach((name, i) => {
    const y = 404 + i * 44; g.fillStyle = '#bfe8ff'; g.fillText(name, 322, y);
    g.fillStyle = '#12395c'; g.fillRect(408, y - 9, 108, 18); g.fillStyle = ['#4fe3ff', '#57e08c', '#ffb040', '#4fe3ff'][i]; g.fillRect(408, y - 9, [64, 58, 81, 40][i], 18);
  });
  g.fillStyle = '#dff4ff'; g.fillText('BOOST  kg/cm²', 18, 380);
  g.fillStyle = '#1b0d02'; g.fillRect(552, 356, 472, 94);
  g.fillStyle = '#ffa234'; g.font = '700 54px Menlo,monospace'; g.fillText('FM 88.8  ▮▮▮▯', 574, 405);
  const t = texture(c); cache.set(key, t);
  return t;
}

/** Both flanks of the car: the upper half is the left side, the lower half the right. A signature adds the car from above under those. */
export function makeLivery(style: LiveryStyle, paint: number): THREE.Texture {
  const inks = inksFor(paint);
  const key = `livery:${style}:${Object.values(inks).join()}`;
  let t = cache.get(key);
  if (t) return t;
  const W = 2048, H = 1024, own = isSignature(style);
  const [c, g] = canvas(W, own ? H * 1.5 : H);
  if (own) { g.save(); g.beginPath(); g.rect(0, H, W, H / 2); g.clip(); signatureTop(g, style); g.restore(); }
  for (const left of [true, false]) {
    g.save();
    g.beginPath(); g.rect(0, left ? 0 : H / 2, W, H / 2); g.clip();
    g.translate(0, left ? 0 : H / 2);
    // Shapes are drawn nose to the left, then mirrored for the right flank. Lettering never is.
    g.save();
    if (!left) { g.translate(W, 0); g.scale(-1, 1); }
    if (own) signatureFlank(g, style);
    else if (style === 'slash') {
      // Only the soft shadow of the blades lands on the sheet; the paint shader cuts it to a clean edge.
      g.shadowColor = inks.slash; g.shadowBlur = 2.4; g.shadowOffsetX = left ? 6000 : -6000; g.translate(-6000, 0);
      shapes(g, style, inks);
    } else shapes(g, style, inks);
    g.restore();
    const at = left ? (x: number) => x : (x: number) => W - x;
    if (own) signatureWords(g, style, at); else letters(g, style, inks, at);
    g.restore();
  }
  t = texture(c); cache.set(key, t);
  return t;
}

const poly = (g: CanvasRenderingContext2D, fill: string, ...p: number[]) => {
  g.fillStyle = fill; g.beginPath(); g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.closePath(); g.fill();
};

// The car runs from about x=60 to x=1990; the sill sits near y=430 and the window line near y=150.
function shapes(g: CanvasRenderingContext2D, style: LiveryStyle, inks: Inks) {
  const blade = (fill: string, x: number, y: number, len: number, h: number, lean = 60) =>
    poly(g, fill, x, y + h, x + lean, y, x + len, y - h * .4, x + len - lean, y + h * .6);
  if (style === 'slash') { slashes(g, inks.slash); return; }
  if (style === 'wangan') {
    for (let i = 0; i < 7; i++) blade(i % 3 === 1 ? '#19d3b4' : inks.wangan, 700 + i * 165, 372 - i * 34, 520 - i * 30, 34 - i * 2, 90);
    blade('#19d3b4', 480, 405, 900, 12, 30);
    for (let i = 0; i < 16; i++) poly(g, inks.wangan, 1380 + i * 34, 250 - i * 5, 1400 + i * 34, 210 - i * 6, 1412 + i * 34, 210 - i * 6, 1392 + i * 34, 250 - i * 5);
  } else if (style === 'volt') {
    poly(g, inks.volt, 60, 470, 60, 352, 720, 372, 1240, 318, 2048, 196, 2048, 262, 1300, 402, 760, 470);
    poly(g, '#1c8fe6', 420, 372, 1210, 296, 2048, 150, 2048, 190, 1240, 326, 720, 380);
    poly(g, '#35d07a', 760, 326, 1260, 262, 1900, 140, 1900, 156, 1270, 288, 800, 338);
    for (let i = 0; i < 9; i++) blade(inks.volt, 1330 + i * 62, 232 - i * 8, 58, 20, 24);
  } else if (style === 'drift') {
    poly(g, '#f2f4f7', 0, 512, 0, 390, 640, 420, 1120, 300, 2048, 236, 2048, 512);
    poly(g, '#ff2f77', 0, 372, 660, 402, 1120, 282, 2048, 214, 2048, 236, 1130, 306, 650, 424, 0, 396);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = i % 2 ? '#ff2f77' : '#2a2f3a';
      g.globalAlpha = .85; g.beginPath(); g.arc(1080 + (i * 97) % 760, 330 + (i * 53) % 130, 4 + (i * 7) % 15, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  } else if (style === 'rally') {
    for (const [y, f, h] of [[318, '#f5f6f8', 26], [352, '#e02330', 26], [386, '#1d2a6b', 26]] as const) poly(g, f, 0, y + h, 0, y, 2048, y - 70, 2048, y - 70 + h);
  } else if (style === 'pinstripe') {
    g.lineWidth = 5; g.strokeStyle = inks.gold;
    for (const y of [300, 314]) { g.beginPath(); g.moveTo(40, y + 26); g.bezierCurveTo(700, y + 30, 1200, y - 10, 2010, y - 52); g.stroke(); }
  } else {
    poly(g, inks.panel, 1010, 512, 1230, 0, 2048, 0, 2048, 512);
    poly(g, '#f1a31c', 960, 512, 1180, 0, 1212, 0, 992, 512);
  }
}

export const SLASH_BLUE = '#2a6cf0';

/** Height of a curve given as x, y pairs. */
const curve = (points: number[]) => (x: number) => {
  for (let i = 2; i < points.length; i += 2) if (x <= points[i]) {
    const t = Math.max(0, (x - points[i - 2]) / (points[i] - points[i - 2]));
    return points[i - 1] + (points[i + 1] - points[i - 1]) * t;
  }
  return points[points.length - 1];
};

/** Two bands of blue cut into leaning slats: one climbs from the door to the tail, one runs along the sill. */
function slashes(g: CanvasRenderingContext2D, ink: string) {
  const slats = (cuts: number[], top: (x: number) => number, bottom: (x: number) => number, lean: number, gap: number) => {
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1] - gap, p = [a, bottom(a)];
      for (let k = 0; k <= 4; k++) { const x = a + lean + (b - a) * k / 4; p.push(x, top(x)); }
      for (let k = 4; k >= 1; k--) { const x = a + (b - a) * k / 4; p.push(x, bottom(x)); }
      poly(g, ink, ...p);
    }
  };
  slats([720, 772, 836, 908, 988, 1074, 1172, 1284, 1408, 1544, 1690, 1846, 2030],
    curve([720, 372, 850, 336, 1010, 290, 1200, 247, 1380, 201, 1570, 164, 1760, 141, 2048, 124]),
    curve([720, 374, 850, 365, 1010, 336, 1200, 297, 1380, 270, 1570, 238, 1760, 220, 2048, 212]), 44, 15);
  slats([742, 800, 858, 922, 994, 1074, 1164, 1264, 1376, 1470],
    curve([742, 398, 880, 378, 1080, 346, 1290, 312, 1520, 290]), () => 456, 58, 15);
  // Behind the rear wheel the blades open out towards the bumper.
  poly(g, ink, 1786, 396, 1822, 330, 1930, 262, 2048, 240, 2048, 300, 1900, 350);
  poly(g, ink, 1786, 440, 1806, 408, 1920, 350, 2048, 322, 2048, 372, 1900, 420);
  // Fine slats on the corner of the front bumper.
  for (let i = 0; i < 6; i++) poly(g, ink, 168 + i * 19, 450, 196 + i * 19, 372 + (5 - i) * 9, 207 + i * 19, 368 + (5 - i) * 9, 180 + i * 19, 450);
}

/**
 * Small print for the bonnet, kept in a corner of the sheet that no flank uses.
 * It lands on a patch .42 m wide and .30 m deep, so it is drawn stretched.
 */
function bonnetPrint(g: CanvasRenderingContext2D, ink: string) {
  g.save();
  g.scale(3.57, 1);
  g.fillStyle = ink; g.textAlign = 'left'; g.textBaseline = 'middle';
  ['KAZE OIL', 'HIBANA', 'TORQ9', 'ENDURA'].forEach((name, i) => {
    g.font = `italic 800 ${[19, 16, 20, 16][i]}px "Helvetica Neue",Arial,sans-serif`; g.fillText(name, 6 + (i % 2) * 9, 13 + i * 24, 126);
  });
  g.restore();
}

function letters(g: CanvasRenderingContext2D, style: LiveryStyle, inks: Inks, at: (x: number) => number) {
  const word = (text: string, x: number, y: number, px: number, fill: string, font = '900 italic', edge = '') => {
    g.font = `${font} ${px}px "Arial Black","Helvetica Neue",${JP}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (edge) { g.strokeStyle = edge; g.lineWidth = px * .12; g.lineJoin = 'round'; g.strokeText(text, at(x), y); }
    g.fillStyle = fill; g.fillText(text, at(x), y);
  };
  const stack = (names: string[], x: number, y: number, fill: string) => names.forEach((n, i) => word(n, x, y + i * 26, 19, fill, '800'));
  if (style === 'slash') {
    word('KAZE', 212, 303, 25, inks.slash, '900 italic'); word('TORQ9', 212, 336, 21, inks.slash, '900 italic');
    bonnetPrint(g, inks.slash);
  } else if (style === 'wangan') {
    word('湾岸', 1010, 300, 104, inks.wangan, '900'); word('NIGHT RUNNERS', 1010, 382, 34, '#19d3b4');
    stack(['KAZE OIL', 'TORQ9', 'HIBANA'], 560, 340, inks.wangan);
  } else if (style === 'volt') {
    word('VOLTEX 9', 1030, 262, 78, inks.volt); word('雷', 1580, 300, 96, inks.voltEdge, '900', inks.volt);
    stack(['ENDURA', 'KAZE OIL', 'TORQ9', 'R-LINE'], 600, 262, inks.volt);
  } else if (style === 'drift') {
    word('ドリフト', 1010, 366, 92, '#20242e', '900'); word('SIDEWAYS CLUB', 1010, 440, 34, '#ff2f77');
    stack(['HIBANA', 'KAZE OIL', 'TORQ9'], 560, 300, '#f4f6f8');
  } else if (style === 'rally') {
    word('24', 1010, 268, 150, '#f5f6f8', '900 italic', '#1d2a6b'); stack(['TORQ9', 'ENDURA'], 1500, 246, '#f5f6f8');
  } else if (style === 'pinstripe') {
    word('MIDNIGHT APEX', 1030, 392, 44, inks.gold, '700 italic');
  } else {
    word('夜', 1560, 280, 170, '#f1a31c', '900'); word('KUROGANE', 640, 372, 58, inks.word);
  }
}

/** Lettering across the tail, projected from behind. Covers x from .8 to -.8 m and y from .42 to 1.22 m. */
export function makeBadge(id: string): THREE.Texture | null {
  if (!['r34', 'evo', 'supra', 's15', 'rx7', 'r32'].includes(id)) return null;
  const key = 'badge:' + id;
  let t = cache.get(key);
  if (t) return t;
  const [c, g] = canvas(1024, 512);
  // Metres on the car to pixels on the canvas.
  const X = (x: number) => (.8 - x) * 640, Y = (y: number) => (1.22 - y) * 640;
  const say = (text: string, x: number, y: number, size: number, fill: string, font: string, spacing = 0, align: CanvasTextAlign = 'center') => {
    g.font = font.replace('$', `${size * 640}px`); g.textAlign = align; g.textBaseline = 'middle';
    g.letterSpacing = `${spacing}px`; g.fillStyle = fill; g.fillText(text, X(x), Y(y));
  };
  const plain = '800 $ "Helvetica Neue",Arial,sans-serif', slant = 'italic 800 $ "Helvetica Neue",Arial,sans-serif', heavy = '900 $ "Arial Black","Helvetica Neue",sans-serif';
  if (id === 'r34' || id === 'r32') {
    const y = id === 'r34' ? .8 : .8;
    // Chrome letters: a dark seat, a bright rim, then the face.
    const chrome = (text: string, at: number, size: number, face: string, wide: number) => {
      g.save();
      g.translate(X(-.265), Y(at)); g.scale(wide, 1);
      g.font = heavy.replace('$', `${size * 640}px`); g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = '0px'; g.lineJoin = 'miter';
      for (const [ink, line] of [['#05070c', 9], ['#f3f6fb', 5]] as const) { g.strokeStyle = ink; g.lineWidth = line; g.strokeText(text, 0, 0); }
      g.fillStyle = face; g.fillText(text, 0, 0);
      g.restore();
    };
    chrome('GT', y + .038, .046, '#d5dbe6', 1.18);
    chrome('R', y - .020, .066, '#e5141f', 1.5);
    say(id === 'r34' ? 'NISSAN' : 'SKYLINE', .60, .664, .046, id === 'r34' ? '#14171d' : '#f4f7fb', plain, 1);
    if (id === 'r34') {
      // Pressed into the panel: lit on the lower lip, dark above.
      say('SKYLINE', 0, .713, .058, 'rgba(250,252,255,.5)', heavy, 17);
      say('SKYLINE', 0, .716, .058, 'rgba(52,56,64,.72)', heavy, 17);
      say('V-spec', -.54, .60, .046, '#14171d', slant, 0);
      say('II', -.655, .60, .050, '#ff2430', slant, -1);
    }
  } else if (id === 'evo') {
    say('EVOLUTION', -.08, .80, .064, '#14161b', slant, 2);
  } else if (id === 'supra') {
    say('SUPRA', -.13, .87, .046, '#c9ced6', slant, 3);
  } else if (id === 'rx7') {
    say('RX-7', -.34, .79, .052, '#dfe4ec', slant, 1);
  } else {
    say('Silvia', -.05, .80, .058, '#e6e9ef', slant, 0);
  }
  t = texture(c); cache.set(key, t);
  return t;
}

/** Tread blocks and raised sidewall lettering, matched to the lathe UVs in import_cars.py. */
export function tyreTextures() {
  const W = 2048, H = 512;
  const [c, g] = canvas(W, H);
  const [b, h] = canvas(W, H);
  g.fillStyle = '#15161a'; g.fillRect(0, 0, W, H);
  h.fillStyle = '#808080'; h.fillRect(0, 0, W, H);
  // Tread occupies the middle band.
  const top = H * .29, bottom = H * .71;
  g.fillStyle = '#1b1c20'; g.fillRect(0, top, W, bottom - top);
  h.strokeStyle = '#101010'; h.lineWidth = 9;
  for (const v of [.38, .46, .54, .62]) { h.beginPath(); h.moveTo(0, H * v); h.lineTo(W, H * v); h.stroke(); }
  h.lineWidth = 6;
  for (let x = -60; x < W + 60; x += 32) {
    h.beginPath(); h.moveTo(x, top); h.lineTo(x + 26, H * .38); h.moveTo(x + 14, H * .47); h.lineTo(x - 6, H * .53);
    h.moveTo(x + 26, H * .62); h.lineTo(x, bottom); h.stroke();
  }
  // The outer wall runs from the shoulder at .71 down to the bead at the bottom edge, and is read from its other side.
  const wall = (y: number) => H * (.71 + .29 * y);
  g.fillStyle = '#121317'; g.fillRect(0, wall(0), W, H); g.fillRect(0, 0, W, top);
  for (const [ctx, ink] of [[g, '#aeb2b8'], [h, '#f4f4f4']] as const) {
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const write = (text: string, x: number, y: number, font: string) => { ctx.save(); ctx.translate(W * x, wall(y)); ctx.scale(-1, 1); ctx.font = font; ctx.fillText(text, 0, 0); ctx.restore(); };
    for (const half of [0, .5]) {
      write('MIDNIGHT  R', .25 + half, .47, '900 italic 74px "Arial Black","Helvetica Neue",sans-serif');
      ctx.globalAlpha = .6;
      write('265/35 ZR18  97Y', half + .03, .36, '700 25px "Helvetica Neue",sans-serif');
      write('TUBELESS · STEEL BELTED', half + .03, .62, '600 17px "Helvetica Neue",sans-serif');
      ctx.globalAlpha = 1;
    }
  }
  // Fine ribs round the shoulder and a ridge that guards the rim.
  h.strokeStyle = '#a0a0a0'; h.lineWidth = 3;
  for (let x = 0; x < W; x += 12) { h.beginPath(); h.moveTo(x, wall(.02)); h.lineTo(x + 5, wall(.13)); h.stroke(); }
  for (const y of [wall(.16), wall(.80), wall(.90), H * .03, H * .24]) { h.beginPath(); h.moveTo(0, y); h.lineTo(W, y); h.stroke(); }
  const map = texture(c), bump = texture(b, false);
  for (const t of [map, bump]) t.wrapS = THREE.RepeatWrapping;
  return { map, bump };
}
