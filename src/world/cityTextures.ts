import * as THREE from 'three';

/**
 * Procedural city textures. Everything is drawn to a canvas at load time so
 * the game still ships with no downloaded assets.
 */

const NEON_WORDS = [
  'KASUMI', 'NOODLE BAR', 'OPEN 24H', 'LIQUOR', 'TUNE WORKS', 'MOTEL',
  'KARAOKE', 'TACOS', 'LAUNDRY', 'PAWN', 'DIM SUM', 'NAILS', 'BILLIARDS',
  'AUTO PARTS', 'DONUTS', 'ARCADE', 'HOTEL ORO', 'CHECKS CASHED',
];

const NEON_COLOURS = ['#2ff3ff', '#ff2fa0', '#ffa330', '#8cff5a', '#ff5a5a', '#c08cff'];

/**
 * Facade atlas: four columns of building wall, each with its own window grid
 * and a different share of lit rooms. Buildings pick a column by UV offset, so
 * a whole street block is one material and one draw call.
 */
export function makeFacadeTexture(size = 1024): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cols = 4;
  const colW = size / cols;

  const wallTints = ['#2b2e38', '#363130', '#272b34', '#332f3a'];

  for (let c = 0; c < cols; c++) {
    const x0 = c * colW;
    ctx.fillStyle = wallTints[c];
    ctx.fillRect(x0, 0, colW, size);

    // Concrete mottling.
    for (let i = 0; i < 2600; i++) {
      const v = 18 + Math.random() * 26;
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.5)`;
      ctx.fillRect(x0 + Math.random() * colW, Math.random() * size, 3, 3);
    }

    const perRow = 4 + c;
    const rows = 11 + c * 2;
    const winW = (colW / perRow) * 0.56;
    const winH = (size / rows) * 0.52;
    const litShare = 0.3 + c * 0.1;

    for (let r = 0; r < rows; r++) {
      for (let w = 0; w < perRow; w++) {
        const wx = x0 + (w + 0.5) * (colW / perRow) - winW / 2;
        const wy = (r + 0.5) * (size / rows) - winH / 2;

        // Recess: a dark frame behind every window gives the facade depth.
        ctx.fillStyle = '#07080c';
        ctx.fillRect(wx - 3, wy - 3, winW + 6, winH + 6);

        if (Math.random() < litShare) {
          const warm = Math.random();
          const col = warm < 0.62
            ? `rgb(255,${200 + Math.random() * 40 | 0},${130 + Math.random() * 60 | 0})`
            : warm < 0.85
              ? `rgb(${160 + Math.random() * 40 | 0},${210 + Math.random() * 40 | 0},255)`
              : `rgb(${130 + Math.random() * 50 | 0},255,${190 + Math.random() * 50 | 0})`;
          const g = ctx.createLinearGradient(wx, wy, wx, wy + winH);
          g.addColorStop(0, col);
          g.addColorStop(1, 'rgba(20,16,10,0.85)');
          ctx.fillStyle = g;
          ctx.fillRect(wx, wy, winW, winH);
          // A silhouette in some windows: suggests depth behind the glass.
          if (Math.random() < 0.22) {
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            const bw = winW * (0.2 + Math.random() * 0.3);
            ctx.fillRect(wx + Math.random() * (winW - bw), wy + winH * 0.35, bw, winH * 0.65);
          }
        } else {
          ctx.fillStyle = `rgba(${12 + Math.random() * 14 | 0},${14 + Math.random() * 16 | 0},22,1)`;
          ctx.fillRect(wx, wy, winW, winH);
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Emissive companion to the facade: only the lit windows glow. */
export function makeFacadeEmissive(source: THREE.CanvasTexture): THREE.CanvasTexture {
  const src = source.image as HTMLCanvasElement;
  const canvas = document.createElement('canvas');
  canvas.width = src.width;
  canvas.height = src.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    // Only genuinely bright pixels emit; the wall stays dark.
    const k = lum < 0.42 ? 0 : (lum - 0.42) / 0.58;
    d[i] *= k;
    d[i + 1] *= k;
    d[i + 2] *= k;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Atlas of original neon signs, 4x6 cells. Names are invented; nothing here
 * references a real business or brand.
 */
export function makeNeonAtlas(size = 1024): { texture: THREE.CanvasTexture; cells: number } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#05060a';
  ctx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 6;
  const cw = size / cols;
  const ch = size / rows;

  for (let i = 0; i < cols * rows; i++) {
    const cx = (i % cols) * cw;
    const cy = Math.floor(i / cols) * ch;
    const word = NEON_WORDS[i % NEON_WORDS.length];
    const colour = NEON_COLOURS[i % NEON_COLOURS.length];

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx, cy, cw, ch);
    ctx.clip();

    ctx.fillStyle = '#080a10';
    ctx.fillRect(cx + 4, cy + 4, cw - 8, ch - 8);

    // Tube border.
    ctx.strokeStyle = colour;
    ctx.lineWidth = 4;
    ctx.shadowColor = colour;
    ctx.shadowBlur = 26;
    ctx.strokeRect(cx + 14, cy + 12, cw - 28, ch - 24);

    const fontSize = Math.min(ch * 0.36, (cw * 1.5) / Math.max(word.length, 6));
    ctx.font = `700 ${fontSize}px Rajdhani, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.shadowBlur = 30;
    ctx.fillText(word, cx + cw / 2, cy + ch / 2);
    ctx.fillStyle = colour;
    ctx.shadowBlur = 16;
    ctx.fillText(word, cx + cw / 2, cy + ch / 2);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { texture: tex, cells: cols * rows };
}

/** Lit shopfront strip: glass, awning stripes and a warm interior. */
export function makeShopfrontTexture(size = 1024): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size / 4;
  const ctx = canvas.getContext('2d')!;
  const h = canvas.height;

  ctx.fillStyle = '#0a0c12';
  ctx.fillRect(0, 0, size, h);

  const bays = 14;
  const bw = size / bays;
  for (let i = 0; i < bays; i++) {
    const x = i * bw;
    const lit = Math.random() < 0.75;
    if (lit) {
      const warm = Math.random() < 0.6;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, warm ? '#ffd9a0' : '#bfe9ff');
      g.addColorStop(0.65, warm ? '#c88a3a' : '#4f8fb8');
      g.addColorStop(1, '#14100c');
      ctx.fillStyle = g;
      ctx.fillRect(x + 6, h * 0.18, bw - 12, h * 0.74);
      // Shelving and shadows inside.
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      for (let s = 0; s < 3; s++) ctx.fillRect(x + 8, h * (0.34 + s * 0.17), bw - 16, h * 0.05);
      if (Math.random() < 0.4) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x + bw * 0.3, h * 0.45, bw * 0.16, h * 0.47);
      }
    } else {
      // Roller shutter.
      ctx.fillStyle = '#20222a';
      ctx.fillRect(x + 6, h * 0.18, bw - 12, h * 0.74);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      for (let s = 0; s < 14; s++) {
        const y = h * 0.18 + (s / 14) * h * 0.74;
        ctx.beginPath();
        ctx.moveTo(x + 6, y);
        ctx.lineTo(x + bw - 6, y);
        ctx.stroke();
      }
    }
    // Pillar between bays.
    ctx.fillStyle = '#15171d';
    ctx.fillRect(x, 0, 6, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
