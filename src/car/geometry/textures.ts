import * as THREE from 'three';

/**
 * Fine metallic-flake normal map. Procedural so the game ships with no assets.
 * Very high frequency, very low amplitude — it should only be visible as a
 * sparkle when neon rakes across the paint.
 */
export function makeFlakeNormal(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    // Mostly flat (128,128,255) with occasional tilted facets.
    const flake = Math.random() < 0.18;
    const nx = flake ? (Math.random() - 0.5) * 0.55 : (Math.random() - 0.5) * 0.06;
    const ny = flake ? (Math.random() - 0.5) * 0.55 : (Math.random() - 0.5) * 0.06;
    const nz = Math.sqrt(Math.max(0.0001, 1 - nx * nx - ny * ny));
    data[i * 4 + 0] = Math.round((nx * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(26, 26);
  tex.needsUpdate = true;
  return tex;
}

/** Simple value-noise canvas, used for asphalt roughness variation. */
export function makeNoiseTexture(size: number, octaves: number, contrast = 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  const grids: number[][] = [];
  for (let o = 0; o < octaves; o++) {
    const n = 4 << o;
    const g: number[] = new Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = Math.random();
    grids.push(g);
  }

  const sample = (g: number[], n: number, x: number, y: number) => {
    const fx = x * n;
    const fy = y * n;
    const x0 = Math.floor(fx) % n;
    const y0 = Math.floor(fy) % n;
    const x1 = (x0 + 1) % n;
    const y1 = (y0 + 1) % n;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = g[y0 * n + x0] * (1 - sx) + g[y0 * n + x1] * sx;
    const b = g[y1 * n + x0] * (1 - sx) + g[y1 * n + x1] * sx;
    return a * (1 - sy) + b * sy;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 1;
      let total = 0;
      for (let o = 0; o < octaves; o++) {
        v += sample(grids[o], 4 << o, x / size, y / size) * amp;
        total += amp;
        amp *= 0.5;
      }
      v = Math.pow(v / total, contrast);
      const c = Math.round(v * 255);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = c;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Soft elliptical falloff for the underglow pool. */
export function makeGlowSprite(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
