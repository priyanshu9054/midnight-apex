import * as THREE from 'three';

/** City artwork. Everything here is drawn at load time; every shop and brand is invented. */

export const JP = '"Hiragino Kaku Gothic StdN","Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif';
const LATIN = '"Arial Black","Helvetica Neue",Impact,sans-serif';

type Ctx = CanvasRenderingContext2D;

export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sheet(width: number, height: number, draw: (ctx: Ctx) => void, colour = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function within(ctx: Ctx, x: number, y: number, w: number, h: number, draw: () => void): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  draw();
  ctx.restore();
}

/** Glass tubing: a wide halo, the coloured gas, and a hot thread down the middle. */
function tube(ctx: Ctx, colour: string, width: number, path: () => void): void {
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.shadowColor = colour;
  ctx.strokeStyle = colour;
  ctx.globalAlpha = .5;
  ctx.shadowBlur = width * 7;
  ctx.lineWidth = width * 1.5;
  path();
  ctx.globalAlpha = 1;
  ctx.shadowBlur = width * 2.5;
  ctx.lineWidth = width;
  path();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,.82)';
  ctx.lineWidth = width * .36;
  path();
}

// ---------------------------------------------------------------------------
// facades
// ---------------------------------------------------------------------------

export interface FacadeMaps { map: THREE.Texture; emissive: THREE.Texture; roughness: THREE.Texture }

/**
 * Four columns of wall, each 9 m wide and ten floors tall: ribbon offices,
 * balconied flats, tiled mid-rise and curtain wall. Buildings pick a column by
 * UV offset, so a whole street is one material.
 */
export function makeFacade(size = 2048): FacadeMaps {
  const rng = seeded(4021);
  const col = size / 4, floor = size / 10;
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return c.getContext('2d')!;
  };
  const wall = layer(), glow = layer(), rough = layer();
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, size, size);
  rough.fillStyle = '#dcdcdc';
  rough.fillRect(0, 0, size, size);

  const lamp = () => {
    const t = rng(), v = .28 + .72 * rng() ** 1.6;
    const [r, g, b] = t < .5 ? [255, 196, 124] : t < .74 ? [255, 222, 176] : t < .92 ? [206, 226, 255] : [150, 196, 255];
    return [r * v, g * v, b * v].map(Math.round);
  };
  const pane = (x: number, y: number, w: number, h: number, share: number) => {
    wall.fillStyle = '#04050a';
    wall.fillRect(x - 3, y - 3, w + 6, h + 6);
    const shade = 8 + rng() * 12;
    wall.fillStyle = `rgb(${shade},${shade + 3},${shade + 10})`;
    wall.fillRect(x, y, w, h);
    rough.fillStyle = '#1c1c1c';
    rough.fillRect(x, y, w, h);
    if (rng() > share) return;
    const [r, g, b] = lamp();
    const wash = glow.createLinearGradient(0, y, 0, y + h);
    wash.addColorStop(0, `rgb(${r},${g},${b})`);
    wash.addColorStop(.12, `rgb(${r * .74 | 0},${g * .72 | 0},${b * .70 | 0})`);
    wash.addColorStop(1, `rgb(${r * .22 | 0},${g * .19 | 0},${b * .17 | 0})`);
    glow.fillStyle = wash;
    glow.fillRect(x, y, w, h);
    const style = rng();
    if (style < .34) {
      // Curtains drawn most of the way.
      const open = w * (.1 + rng() * .4);
      glow.fillStyle = `rgba(${r * .34 | 0},${g * .27 | 0},${b * .24 | 0},.86)`;
      glow.fillRect(x, y, (w - open) / 2, h);
      glow.fillRect(x + (w + open) / 2, y, (w - open) / 2, h);
    } else if (style < .58) {
      glow.fillStyle = 'rgba(0,0,0,.5)';
      const drop = h * (.3 + rng() * .6);
      for (let k = 0; k < drop; k += 5) glow.fillRect(x, y + k, w, 2);
    } else {
      // Furniture and the odd person against the back wall.
      glow.fillStyle = 'rgba(0,0,0,.62)';
      for (let k = 0; k < 3; k++) {
        const fw = w * (.12 + rng() * .3), fh = h * (.15 + rng() * .4);
        glow.fillRect(x + rng() * (w - fw), y + h - fh, fw, fh);
      }
    }
    glow.fillStyle = 'rgba(0,0,0,.8)';
    glow.fillRect(x + w / 2 - 1.5, y, 3, h);
  };

  ['#2a2c35', '#3a332e', '#252a35', '#1b2029'].forEach((tint, c) => {
    const x0 = c * col;
    wall.fillStyle = tint;
    wall.fillRect(x0, 0, col, size);
    for (let i = 0; i < 5200; i++) {
      const v = 16 + rng() * 34;
      wall.fillStyle = `rgba(${v},${v},${v + 5},.28)`;
      wall.fillRect(x0 + rng() * col, rng() * size, 2 + rng() * 3, 2 + rng() * 9);
    }
    if (c === 2) {
      wall.strokeStyle = 'rgba(0,0,0,.26)';
      wall.lineWidth = 1;
      for (let y = 0; y < size; y += 9) { wall.beginPath(); wall.moveTo(x0, y); wall.lineTo(x0 + col, y); wall.stroke(); }
      for (let x = 0; x < col; x += 16) { wall.beginPath(); wall.moveTo(x0 + x, 0); wall.lineTo(x0 + x, size); wall.stroke(); }
    }
    for (let r = 0; r < 10; r++) {
      const y = r * floor;
      if (c === 0) {
        const share = rng() < .3 ? .78 : .1;
        for (let k = 0; k < 6; k++) pane(x0 + 8 + k * (col - 12) / 6, y + floor * .24, (col - 12) / 6 - 8, floor * .46, share);
        wall.fillStyle = 'rgba(255,255,255,.05)';
        wall.fillRect(x0, y + floor * .8, col, 5);
      } else if (c === 1) {
        for (let k = 0; k < 2; k++) {
          const x = x0 + 22 + k * col / 2;
          pane(x, y + floor * .16, col * .27, floor * .70, .34);
          pane(x + col * .33, y + floor * .22, col * .09, floor * .3, .18);
          // Balcony slab, rail and an air conditioner.
          wall.fillStyle = '#17151a';
          wall.fillRect(x - 14, y + floor * .86, col * .46, 9);
          glow.fillStyle = 'rgba(0,0,0,.78)';
          for (let q = 0; q < col * .30; q += 9) glow.fillRect(x - 4 + q, y + floor * .58, 3.5, floor * .3);
          glow.fillRect(x - 6, y + floor * .57, col * .30, 4);
          wall.fillStyle = '#83817f';
          wall.fillRect(x + col * .32, y + floor * .64, 40, 34);
          wall.fillStyle = '#2b2b2d';
          wall.beginPath();
          wall.arc(x + col * .32 + 16, y + floor * .64 + 17, 12, 0, 7);
          wall.fill();
        }
      } else if (c === 2) {
        for (let k = 0; k < 5; k++) pane(x0 + 20 + k * (col - 24) / 5, y + floor * .22, (col - 24) / 5 - 30, floor * .52, .24);
      } else {
        const share = rng() < .36 ? .66 : .07;
        for (let k = 0; k < 7; k++) pane(x0 + 3 + k * col / 7, y + 4, col / 7 - 6, floor - 8, share);
      }
    }
    // Rain streaks below the sills.
    for (let i = 0; i < 90; i++) {
      const x = x0 + rng() * col, y = rng() * size;
      const g = wall.createLinearGradient(0, y, 0, y + 150);
      g.addColorStop(0, 'rgba(3,3,6,.34)');
      g.addColorStop(1, 'rgba(3,3,6,0)');
      wall.fillStyle = g;
      wall.fillRect(x, y, 2 + rng() * 6, 150);
    }
  });
  const finish = (ctx: Ctx, colour: boolean) => {
    const t = new THREE.CanvasTexture(ctx.canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: finish(wall, true), emissive: finish(glow, true), roughness: finish(rough, false) };
}

/** Tower blocks seen from below and far away: 64 by 128 tiny windows. */
export function makeTowerTexture(): THREE.CanvasTexture {
  const t = sheet(1024, 2048, ctx => {
    const rng = seeded(77);
    ctx.fillStyle = '#04060c';
    ctx.fillRect(0, 0, 1024, 2048);
    for (let r = 0; r < 128; r++) {
      // Whole floors go dark together, with a few cleaners working late.
      const busy = rng() < .24 ? .74 : rng() < .5 ? .24 : .07;
      const cool = rng() < .4;
      for (let c = 0; c < 64; c++) {
        if (rng() > busy) continue;
        const v = .25 + .75 * rng() ** 2;
        const [R, G, B] = cool ? [184, 214, 255] : rng() < .8 ? [255, 206, 140] : [255, 236, 206];
        ctx.fillStyle = `rgb(${R * v | 0},${G * v | 0},${B * v | 0})`;
        ctx.fillRect(c * 16 + 2, r * 16 + 4, 12, 8);
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// signs
// ---------------------------------------------------------------------------

const NEON: [string, string, string][] = [
  ['ラーメン', 'NOODLE BAR', '#ff4b3a'], ['酒場', 'KASUMI', '#ff2f8e'], ['TUNE', 'WORKS 改', '#2fd9ff'], ['カラオケ', '24H', '#c26bff'],
  ['夜', 'MIDNIGHT', '#ff2fa0'], ['OPEN', '営業中', '#5cff8a'], ['寿司', 'SUSHI TORA', '#ff5a4a'], ['湾岸', 'BAYSIDE', '#38b6ff'],
  ['喫茶', 'COFFEE', '#ffb648'], ['ARCADE', 'ゲーム', '#38f0ff'], ['居酒屋', 'IZAKAYA', '#ff7a2f'], ['TAXI', '乗り場', '#ffd23f'],
  ['薬', 'PHARMACY', '#54ff9a'], ['HOTEL', 'オロ', '#ff4fb0'], ['焼肉', 'YAKINIKU', '#ff4430'], ['タイヤ', 'TYRES', '#ffc037'],
  ['麻雀', 'MAHJONG', '#4dff9d'], ['BAR', '月光', '#6f8cff'], ['餃子', 'GYOZA', '#ff8a30'], ['TURBO', '過給機', '#35c8ff'],
  ['質', 'PAWN', '#ffd84a'], ['R34', 'スカイ', '#ff2f9e'], ['DRIFT', '走り屋', '#ff3f6e'], ['銭湯', 'SENTO', '#47d7ff'],
];

/** Neon lettering, 4 by 6 cells. */
export function makeNeonAtlas(size = 2048): THREE.CanvasTexture {
  const cw = size / 4, ch = size / 6;
  return sheet(size, size, ctx => {
    ctx.fillStyle = '#04050a';
    ctx.fillRect(0, 0, size, size);
    NEON.forEach(([big, small, colour], i) => within(ctx, (i % 4) * cw, Math.floor(i / 4) * ch, cw, ch, () => {
      const accent = NEON[(i * 7 + 5) % NEON.length][2];
      ctx.fillStyle = '#080913';
      ctx.fillRect(6, 6, cw - 12, ch - 12);
      tube(ctx, accent, 6, () => { ctx.beginPath(); ctx.roundRect(24, 22, cw - 48, ch - 44, i % 3 ? 12 : 58); ctx.stroke(); });
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const wide = Math.min(168, 400 / Math.max(2, big.length) * (/[A-Z]/.test(big) ? 1.32 : 1));
      ctx.font = `800 ${wide}px ${JP}`;
      tube(ctx, colour, 7, () => ctx.strokeText(big, cw / 2, ch * .42, cw - 90));
      ctx.font = `700 46px ${JP}`;
      tube(ctx, accent, 3.4, () => ctx.strokeText(small, cw / 2, ch * .80, cw - 110));
    }));
  });
}

const KANBAN = [
  'ラーメン', '居酒屋', 'カラオケ', '焼肉', '薬局', '寿司', '喫茶店', '麻雀荘', '駐車場', '質屋', '深夜営業', '整備工場', '中古車', 'ホテル', '餃子', '電気街',
  'タイヤ館', '酒場', '歯科', '湾岸線', '走り屋', '銭湯', '古着', '改造車', 'ゲーム', '不動産', '音楽館', '月光', '書店', '美容室', '夜市', '大衆食堂',
];
const BOXES: [string, string][] = [['#f2ead8', '#c5162a'], ['#d3182c', '#fff4e2'], ['#f3c22b', '#16120d'], ['#1650b4', '#f4f8ff'], ['#0d8a55', '#f6fff8'], ['#0a0b12', '#ff3d92'], ['#0a0b12', '#39d2ff'], ['#f4f4f0', '#10141c']];

/** Vertical lightboxes, 16 by 2 cells, with 4 by 6 shop fascias in the bottom third. */
export function makeKanbanAtlas(): THREE.CanvasTexture {
  return sheet(2048, 1536, ctx => {
    ctx.fillStyle = '#07080c';
    ctx.fillRect(0, 0, 2048, 1536);
    for (let i = 0; i < 24; i++) within(ctx, (i % 4) * 512, 1024 + Math.floor(i / 4) * 85, 512, 84, () => {
      const [back, ink] = BOXES[(i * 3 + 1) % BOXES.length], word = KANBAN[(i * 7 + 3) % KANBAN.length];
      ctx.fillStyle = back;
      ctx.fillRect(2, 3, 508, 78);
      ctx.fillStyle = ink;
      ctx.fillRect(2, 72, 508, 5);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = `900 56px ${JP}`;
      ctx.fillText(word, 200, 40, 270);
      ctx.font = `800 24px ${JP}`;
      ctx.fillText(['営業中', '24時間', 'OPEN', '二階へ'][i % 4], 430, 40, 110);
    });
    KANBAN.forEach((word, i) => within(ctx, (i % 16) * 128, Math.floor(i / 16) * 512, 128, 508, () => {
      const [back, ink] = BOXES[(i * 5 + (i >> 3)) % BOXES.length];
      const dark = back === '#0a0b12';
      const g = ctx.createLinearGradient(0, 0, 128, 0);
      g.addColorStop(0, 'rgba(0,0,0,.34)');
      g.addColorStop(.3, 'rgba(0,0,0,0)');
      g.addColorStop(.7, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,.34)');
      ctx.fillStyle = back;
      ctx.fillRect(4, 4, 120, 500);
      ctx.fillStyle = g;
      ctx.fillRect(4, 4, 120, 500);
      const chars = [...word], pitch = Math.min(118, 440 / chars.length);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${pitch * .86}px ${JP}`;
      chars.forEach((c, k) => {
        const y = 256 + (k - (chars.length - 1) / 2) * pitch;
        ctx.save();
        ctx.translate(64, y);
        if (c === 'ー') ctx.rotate(Math.PI / 2);
        if (dark) tube(ctx, ink, 5, () => ctx.strokeText(c, 0, 0));
        else { ctx.fillStyle = ink; ctx.fillText(c, 0, 0); }
        ctx.restore();
      });
      ctx.strokeStyle = dark ? ink : 'rgba(0,0,0,.4)';
      ctx.lineWidth = 4;
      ctx.strokeRect(9, 9, 110, 490);
    }));
  });
}

function coupe(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(-222, 34);
  ctx.bezierCurveTo(-226, 6, -206, -10, -170, -16);
  ctx.bezierCurveTo(-112, -26, -88, -30, -62, -36);
  ctx.bezierCurveTo(-26, -70, 6, -82, 66, -82);
  ctx.bezierCurveTo(112, -80, 134, -58, 160, -40);
  ctx.lineTo(206, -36);
  ctx.bezierCurveTo(222, -28, 224, 6, 216, 34);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(166, -66, 52, 7);
  ctx.fillRect(190, -64, 6, 30);
  ctx.restore();
}

/** Backlit hoardings, 2 by 4 cells of 1024 by 512. */
export function makeBillboards(): THREE.CanvasTexture {
  return sheet(2048, 2048, ctx => {
    const rng = seeded(91);
    const centre = () => { ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; };
    const wash = (a: string, b: string, vertical = true) => {
      const g = ctx.createLinearGradient(0, 0, vertical ? 0 : 1024, vertical ? 512 : 0);
      g.addColorStop(0, a);
      g.addColorStop(1, b);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 512);
    };
    const art: (() => void)[] = [
      () => { // Bay route
        wash('#2a0f4e', '#ff5a3c');
        ctx.fillStyle = '#ffd6a0';
        ctx.beginPath(); ctx.arc(700, 300, 140, 0, 7); ctx.fill();
        ctx.fillStyle = '#ff5a3c';
        for (let i = 0; i < 6; i++) ctx.fillRect(540, 300 + i * 24, 330, 4 + i * 2.4);
        ctx.fillStyle = '#12081f';
        for (let i = 0; i < 26; i++) { const h = 30 + rng() * 120; ctx.fillRect(i * 42, 400 - h, 36, h + 120); }
        ctx.fillRect(0, 398, 1024, 114);
        ctx.fillStyle = '#05030b';
        coupe(ctx, 640, 424, 1.35);
        ctx.fillStyle = '#fff3e4';
        ctx.font = `900 178px ${JP}`;
        ctx.fillText('湾岸', 44, 196);
        ctx.font = `italic 900 50px ${LATIN}`;
        ctx.fillText('MIDNIGHT ROUTE', 50, 264);
      },
      () => { // Ramen
        wash('#c0141f', '#7a0a14');
        ctx.fillStyle = '#fbeede';
        ctx.beginPath(); ctx.arc(300, 262, 206, 0, 7); ctx.fill();
        ctx.fillStyle = '#b5521c';
        ctx.beginPath(); ctx.arc(300, 262, 176, 0, 7); ctx.fill();
        ctx.strokeStyle = '#f4cf7c'; ctx.lineWidth = 9;
        for (let i = 0; i < 17; i++) { ctx.beginPath(); ctx.arc(250 + rng() * 100, 220 + rng() * 90, 50 + rng() * 74, rng() * 6, rng() * 6 + 2.4); ctx.stroke(); }
        ctx.fillStyle = '#fff8ea'; ctx.beginPath(); ctx.ellipse(236, 206, 56, 44, .5, 0, 7); ctx.fill();
        ctx.fillStyle = '#ff9d1f'; ctx.beginPath(); ctx.arc(236, 206, 25, 0, 7); ctx.fill();
        ctx.fillStyle = '#17231a'; ctx.fillRect(356, 116, 96, 118);
        ctx.fillStyle = '#fff4de';
        ctx.font = `900 142px ${JP}`;
        ctx.fillText('夜鳴き', 550, 214, 440);
        ctx.fillText('らーめん', 550, 372, 440);
        ctx.font = `800 42px ${JP}`;
        ctx.fillText('深夜二時まで', 556, 446);
      },
      () => { // Turbo
        wash('#050a16', '#0b2c55', false);
        ctx.strokeStyle = '#dff2ff'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(770, 262, 180, 2.3, 7.1); ctx.stroke();
        for (let i = 0; i <= 30; i++) {
          const a = 2.3 + i * .16, r = i % 5 ? 160 : 142;
          ctx.strokeStyle = i > 23 ? '#ff2f3c' : '#dff2ff';
          ctx.beginPath(); ctx.moveTo(770 + Math.cos(a) * r, 262 + Math.sin(a) * r); ctx.lineTo(770 + Math.cos(a) * 176, 262 + Math.sin(a) * 176); ctx.stroke();
        }
        ctx.strokeStyle = '#ff2f3c'; ctx.lineWidth = 11;
        ctx.beginPath(); ctx.moveTo(770, 262); ctx.lineTo(770 + Math.cos(6.4) * 150, 262 + Math.sin(6.4) * 150); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `italic 900 128px ${LATIN}`;
        ctx.fillText('BOOST', 40, 232, 500);
        ctx.fillStyle = '#35c4ff';
        ctx.font = `900 92px ${JP}`;
        ctx.fillText('過給の衝撃', 44, 356, 500);
      },
      () => { // Drink
        wash('#c8f03a', '#2fa24e');
        ctx.save();
        ctx.translate(228, 262); ctx.rotate(-.16);
        ctx.fillStyle = '#10151b'; ctx.beginPath(); ctx.roundRect(-92, -216, 184, 432, 30); ctx.fill();
        ctx.fillStyle = '#c7ccd2'; ctx.fillRect(-80, -222, 160, 22); ctx.fillRect(-80, 202, 160, 20);
        ctx.fillStyle = '#d8ff3a';
        ctx.beginPath(); ctx.moveTo(24, -150); ctx.lineTo(-58, 24); ctx.lineTo(-4, 24); ctx.lineTo(-30, 156); ctx.lineTo(62, -38); ctx.lineTo(4, -38); ctx.closePath(); ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#0c1410';
        ctx.font = `italic 900 190px ${LATIN}`;
        ctx.fillText('VOLT', 400, 278, 580);
        ctx.font = `900 70px ${JP}`;
        ctx.fillText('眠らない街へ', 408, 384, 560);
      },
      () => { // R34 outline
        wash('#0a0512', '#1c0726');
        centre();
        ctx.font = `italic 900 330px ${LATIN}`;
        tube(ctx, '#ff2fa0', 11, () => ctx.strokeText('R34', 500, 238, 900));
        ctx.font = `800 58px ${JP}`;
        tube(ctx, '#3dc8ff', 4, () => ctx.strokeText('スピードショップ', 512, 446, 860));
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      },
      () => { // Film
        wash('#04060c', '#28303e');
        ctx.fillStyle = '#e4dccb';
        ctx.beginPath(); ctx.arc(780, 210, 120, 0, 7); ctx.fill();
        ctx.fillStyle = '#04060c';
        ctx.beginPath(); ctx.ellipse(790, 500, 170, 190, 0, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(790, 262, 66, 0, 7); ctx.fill();
        ctx.fillStyle = '#f0322c';
        ctx.font = `900 230px ${JP}`;
        ctx.fillText('夜の王', 36, 292, 600);
        ctx.fillStyle = '#e4dccb';
        ctx.font = `700 44px ${JP}`;
        ctx.fillText('十二月 全国公開', 46, 382);
      },
      () => { // Tyres
        wash('#f2b01c', '#e0761a', false);
        ctx.fillStyle = '#121216';
        ctx.beginPath(); ctx.arc(800, 262, 214, 0, 7); ctx.fill();
        ctx.fillStyle = '#c9ccd2'; ctx.beginPath(); ctx.arc(800, 262, 140, 0, 7); ctx.fill();
        ctx.fillStyle = '#26282e'; ctx.beginPath(); ctx.arc(800, 262, 126, 0, 7); ctx.fill();
        ctx.strokeStyle = '#d9dce1'; ctx.lineWidth = 25;
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.moveTo(800, 262); ctx.lineTo(800 + Math.cos(a) * 130, 262 + Math.sin(a) * 130); ctx.stroke(); }
        ctx.fillStyle = '#121216';
        ctx.font = `900 150px ${JP}`;
        ctx.fillText('雨に勝つ', 34, 234, 540);
        ctx.font = `italic 900 84px ${LATIN}`;
        ctx.fillText('KAZE GRIP', 38, 352, 530);
      },
      () => { // City
        wash('#071b3f', '#0f5e9c');
        for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(255,255,255,${.1 + rng() * .5})`; ctx.fillRect(rng() * 1024, rng() * 300, 3, 3); }
        ctx.fillStyle = '#e9f6ff';
        centre();
        ctx.font = `900 150px ${JP}`;
        ctx.fillText('海ノ手ホテル', 512, 218, 930);
        ctx.font = `700 60px ${JP}`;
        ctx.fillText('展望風呂 ・ 駐車場完備', 512, 356, 900);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      },
    ];
    art.forEach((draw, i) => within(ctx, (i % 2) * 1024, Math.floor(i / 2) * 512, 1024, 512, () => {
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
      draw();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#07080c';
      ctx.lineWidth = 14;
      ctx.strokeRect(0, 0, 1024, 512);
    }));
  });
}

/** Painted concrete, 2 by 4 panels of 1024 by 256. Used on the barriers and the roller shutters. */
export function makeGraffiti(): THREE.CanvasTexture {
  return sheet(2048, 1024, ctx => {
    const rng = seeded(1987);
    const tags: [string, string, string, string][] = [
      ['APEX', '#ff2a6d', '#ffffff', '#1b1024'], ['湾岸', '#2fc3ff', '#ffffff', '#0b1a33'], ['NITRO', '#ff7a1f', '#ffe14a', '#2b0f06'], ['暴走', '#ff2738', '#ffd9d2', '#210509'],
      ['SHIFT', '#9b5cff', '#f1e6ff', '#170b2c'], ['MIDNIGHT', '#27e0b4', '#eafff8', '#06231d'], ['GRIP', '#ffd23a', '#fff6d6', '#2c2205'], ['夜走', '#ff48b4', '#ffe6f5', '#2a0a1e'],
    ];
    tags.forEach(([word, colour, light, dark], i) => within(ctx, (i % 2) * 1024, Math.floor(i / 2) * 256, 1024, 256, () => {
      ctx.fillStyle = '#74747a';
      ctx.fillRect(0, 0, 1024, 256);
      for (let k = 0; k < 2600; k++) {
        const v = 70 + rng() * 90;
        ctx.fillStyle = `rgba(${v},${v},${v + 4},.25)`;
        ctx.fillRect(rng() * 1024, rng() * 256, 2 + rng() * 7, 1 + rng() * 5);
      }
      // Sprayed cloud behind the lettering.
      for (let k = 0; k < 34; k++) {
        const x = 170 + rng() * 684, y = 60 + rng() * 140, r = 40 + rng() * 74;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `${k % 3 ? colour : dark}66`);
        g.addColorStop(1, `${k % 3 ? colour : dark}00`);
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.save();
      ctx.translate(512, 134);
      ctx.transform(1, -.05 + rng() * .06, -.2, 1, 0, 0);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.font = `900 ${word.length < 3 ? 214 : 186}px ${/[A-Z]/.test(word) ? LATIN : JP}`;
      ctx.strokeStyle = dark; ctx.lineWidth = 40; ctx.strokeText(word, 9, 9, 800);
      ctx.strokeStyle = light; ctx.lineWidth = 20; ctx.strokeText(word, 0, 0, 800);
      const fill = ctx.createLinearGradient(0, -90, 0, 90);
      fill.addColorStop(0, light); fill.addColorStop(.45, colour); fill.addColorStop(1, dark);
      ctx.fillStyle = fill; ctx.fillText(word, 0, 0, 800);
      ctx.restore();
      ctx.strokeStyle = '#15121a'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (const x of [70, 930]) {
        ctx.beginPath(); ctx.moveTo(x - 40, 150 + rng() * 60);
        for (let k = 0; k < 6; k++) ctx.quadraticCurveTo(x - 60 + rng() * 120, 40 + rng() * 190, x - 50 + rng() * 100, 70 + rng() * 140);
        ctx.stroke();
      }
      // Grime, tyre scuffs and the joint between castings.
      const grime = ctx.createLinearGradient(0, 120, 0, 256);
      grime.addColorStop(0, 'rgba(10,9,12,0)'); grime.addColorStop(1, 'rgba(10,9,12,.72)');
      ctx.fillStyle = grime; ctx.fillRect(0, 0, 1024, 256);
      for (let k = 0; k < 16; k++) { ctx.fillStyle = `rgba(8,8,10,${.14 + rng() * .3})`; ctx.fillRect(rng() * 900, 150 + rng() * 90, 60 + rng() * 260, 2 + rng() * 5); }
      ctx.fillStyle = '#0a0a0d'; ctx.fillRect(0, 0, 7, 256); ctx.fillRect(1017, 0, 7, 256);
    }));
  });
}

// ---------------------------------------------------------------------------
// shops
// ---------------------------------------------------------------------------

/**
 * Four by three cells of 512. The first eight are the back walls of shops; the
 * last four are cut-outs that stand between them and the glass.
 */
export function makeInteriors(): THREE.CanvasTexture {
  const bright = ['#e8453c', '#f0b429', '#3fa0e8', '#54b86a', '#f2f0e8', '#d86ab0', '#f08030', '#7a5bd0'];
  return sheet(2048, 1536, ctx => {
    const rng = seeded(512);
    const pick = <T,>(list: T[]) => list[Math.floor(rng() * list.length)];
    const fill = (c: string, x: number, y: number, w: number, h: number) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
    const shelves = (x: number, y: number, w: number, rows: number, pitch: number, colours: string[], bottle = false) => {
      for (let r = 0; r < rows; r++) {
        for (let q = x; q < x + w - 8;) {
          const pw = bottle ? 8 + rng() * 5 : 9 + rng() * 17, ph = pitch * (.42 + rng() * .34);
          fill(pick(colours), q, y + (r + 1) * pitch - ph - 5, pw, ph);
          if (bottle) fill('rgba(255,255,255,.45)', q + 2, y + (r + 1) * pitch - ph, 2, ph * .7);
          q += pw + 2 + rng() * 3;
        }
        fill('#c9c4ba', x, y + (r + 1) * pitch - 5, w, 5);
      }
    };
    const rooms: (() => void)[] = [
      () => { // Convenience store
        fill('#dfe6ea', 0, 0, 512, 512);
        fill('#2f7f5a', 0, 56, 512, 26); fill('#f07a28', 0, 82, 512, 10);
        shelves(14, 118, 300, 5, 66, bright);
        fill('#16324a', 330, 108, 170, 350);
        for (let i = 0; i < 2; i++) { fill('#a7dcff', 338 + i * 82, 116, 72, 334); shelves(340 + i * 82, 120, 68, 6, 54, ['#e8453c', '#2f8f4c', '#f2f0e8', '#d89a2a', '#3f6fd8'], true); }
      },
      () => { // Ramen counter
        fill('#6b3b1f', 0, 0, 512, 512);
        for (let i = 0; i < 26; i++) fill(i % 2 ? '#7d4826' : '#5a3019', i * 20, 0, 18, 512);
        for (let i = 0; i < 11; i++) {
          fill('#f3e6c8', 26 + i * 43, 92, 30, 150);
          ctx.fillStyle = '#9b1a1a'; ctx.font = `900 24px ${JP}`; ctx.textAlign = 'center';
          [...pick(['醤油麺', '味噌麺', '塩麺', '餃子', '炒飯', '麦酒'])].forEach((c, k) => ctx.fillText(c, 41 + i * 43, 126 + k * 34));
        }
        shelves(20, 254, 472, 2, 66, ['#3b5a2a', '#7a2a1a', '#d8c79a', '#2a3a5a'], true);
        fill('#3a1c0e', 0, 400, 512, 112); fill('#a8683a', 0, 392, 512, 14);
      },
      () => { // Speed shop
        fill('#2c313a', 0, 0, 512, 512);
        for (let y = 24; y < 400; y += 15) for (let x = 12; x < 512; x += 15) fill('#1c2027', x, y, 3, 3);
        for (let i = 0; i < 8; i++) {
          const x = 70 + (i % 4) * 124, y = 116 + Math.floor(i / 4) * 130, rim = pick(['#d8dce2', '#c9a14a', '#8f98a6', '#e9e9ea']);
          ctx.fillStyle = '#0b0c0f'; ctx.beginPath(); ctx.arc(x, y, 56, 0, 7); ctx.fill();
          ctx.strokeStyle = rim; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x, y, 41, 0, 7); ctx.stroke();
          ctx.lineWidth = 8;
          for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 40 * Math.cos(k * 1.047), y + 40 * Math.sin(k * 1.047)); ctx.stroke(); }
        }
        for (let i = 0; i < 4; i++) { fill('#b01f24', 12 + i * 126, 352, 116, 160); for (let k = 0; k < 6; k++) fill('#e6e8ea', 26 + i * 126, 368 + k * 23, 88, 4); }
      },
      () => { // Arcade
        fill('#150a2a', 0, 0, 512, 512);
        for (let i = 0; i < 6; i++) {
          const x = 6 + i * 85, c = pick(bright);
          fill('#07060c', x, 130, 76, 382); fill(c, x + 5, 136, 66, 34);
          fill(pick(['#2ad3ff', '#ff4fa8', '#ffe05a', '#6bff8a']), x + 9, 186, 58, 74);
          for (let k = 0; k < 14; k++) fill(pick(bright), x + 10 + rng() * 50, 190 + rng() * 60, 6, 6);
          fill('#e9e9f2', x + 12, 286, 8, 8); fill('#ff3a3a', x + 40, 288, 8, 8);
        }
        fill('#ff3aa0', 0, 88, 512, 8); fill('#33c8ff', 0, 104, 512, 5);
      },
      () => { // Clothes
        fill('#cfc6ba', 0, 0, 512, 512);
        for (let r = 0; r < 2; r++) {
          fill('#3a3634', 14, 98 + r * 194, 484, 5);
          for (let x = 24; x < 480; x += 15 + rng() * 8) fill(pick(['#26282f', '#7a2430', '#e9e4da', '#3a5472', '#565a4a', '#b5793a', '#101114']), x, 104 + r * 194, 14, 108 + rng() * 34);
        }
        fill('#8d7a66', 0, 484, 512, 28);
      },
      () => { // Bar
        fill('#1c0f0a', 0, 0, 512, 512);
        for (let r = 0; r < 3; r++) {
          const g = ctx.createLinearGradient(0, 70 + r * 96, 0, 166 + r * 96);
          g.addColorStop(0, '#6e3410'); g.addColorStop(1, '#ffb45c');
          ctx.fillStyle = g; ctx.fillRect(28, 70 + r * 96, 456, 92);
        }
        shelves(32, 70, 448, 3, 96, ['#3c1606', '#0f2a18', '#7a3a0e', '#141014', '#c98a3a'], true);
        fill('#0c0705', 0, 384, 512, 128); fill('#8a4c22', 0, 376, 512, 12);
      },
      () => { // Launderette
        fill('#d5e4ea', 0, 0, 512, 512);
        fill('#3a86c8', 0, 70, 512, 20);
        for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) {
          const x = 8 + i * 101, y = 118 + r * 172;
          fill('#f6f8f9', x, y, 94, 164); fill('#b9c5cc', x, y + 160, 94, 4); fill('#4b5862', x + 10, y + 10, 40, 14);
          ctx.fillStyle = '#93a2ab'; ctx.beginPath(); ctx.arc(x + 47, y + 92, 37, 0, 7); ctx.fill();
          ctx.fillStyle = '#1b2a36'; ctx.beginPath(); ctx.arc(x + 47, y + 92, 29, 0, 7); ctx.fill();
        }
      },
      () => { // Electronics
        fill('#10141c', 0, 0, 512, 512);
        for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) {
          const x = 8 + i * 101, y = 74 + r * 88;
          fill('#030406', x, y, 94, 78);
          const g = ctx.createLinearGradient(x, y, x + 90, y + 70);
          g.addColorStop(0, pick(bright)); g.addColorStop(.6, pick(['#1a4f9a', '#0e8f8a', '#7a2a9a', '#e08a2a'])); g.addColorStop(1, '#0a0e18');
          ctx.fillStyle = g; ctx.fillRect(x + 5, y + 5, 84, 60);
        }
        fill('#e6433a', 0, 40, 512, 22);
      },
    ];
    rooms.forEach((draw, i) => within(ctx, (i % 4) * 512, Math.floor(i / 4) * 512, 512, 512, draw));

    const person = (x: number, s: number, c: string) => {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.ellipse(x, 512 - 258 * s, 17 * s, 21 * s, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.roundRect(x - 34 * s, 512 - 234 * s, 68 * s, 118 * s, 20 * s); ctx.fill();
      ctx.fillRect(x - 26 * s, 512 - 124 * s, 22 * s, 124 * s); ctx.fillRect(x + 4 * s, 512 - 124 * s, 22 * s, 124 * s);
    };
    const cut: (() => void)[] = [
      () => { person(120, 1, '#1a1512'); person(196, .95, '#211a1c'); person(404, 1.03, '#14161c'); },
      () => {
        for (const x of [96, 256, 416]) { person(x, 1.02, pick(['#5a1f2a', '#24324a', '#4a4438'])); fill('#171718', x - 4, 480, 8, 32); }
        fill('#3a322c', 30, 492, 452, 20);
      },
      () => {
        fill('#3b2216', 0, 334, 512, 26); fill('#24130b', 0, 360, 512, 152);
        for (let i = 0; i < 6; i++) { fill('#111', 40 + i * 84, 420, 6, 92); ctx.fillStyle = '#8b1f1f'; ctx.beginPath(); ctx.ellipse(43 + i * 84, 416, 27, 10, 0, 0, 7); ctx.fill(); }
        person(210, .98, '#17110f');
      },
      () => {
        for (let s = 0; s < 2; s++) {
          const x = 70 + s * 372;
          fill('#4a3a30', x - 26, 452, 52, 60);
          ctx.strokeStyle = '#23402a'; ctx.lineWidth = 8;
          for (let k = 0; k < 18; k++) { ctx.beginPath(); ctx.moveTo(x, 456); ctx.quadraticCurveTo(x + (rng() - .5) * 90, 370, x + (rng() - .5) * 150, 300 + rng() * 110); ctx.stroke(); }
        }
        fill('#2a2622', 176, 424, 164, 10); fill('#1d1a18', 190, 434, 8, 78); fill('#1d1a18', 318, 434, 8, 78);
        for (let k = 0; k < 8; k++) fill(pick(bright), 184 + k * 19, 398, 14, 26);
      },
    ];
    cut.forEach((draw, i) => within(ctx, i * 512, 1024, 512, 512, draw));
  });
}

/** Drinks machines: two fronts side by side, with a dark strip for the cabinet. */
export function makeVending(): THREE.CanvasTexture {
  return sheet(512, 512, ctx => {
    const rng = seeded(3);
    ctx.fillStyle = '#0b0c10';
    ctx.fillRect(0, 0, 512, 512);
    [['#d81f2c', '#fff'], ['#1c62c8', '#fff']].forEach(([body, ink], i) => within(ctx, i * 240, 0, 236, 512, () => {
      ctx.fillStyle = body; ctx.fillRect(0, 0, 236, 512);
      ctx.fillStyle = '#eaf6ff'; ctx.fillRect(14, 52, 208, 214);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) {
        ctx.fillStyle = ['#c8202a', '#1f7a3a', '#d8a020', '#26407a', '#5a2a1a', '#e8e8e8', '#e0662a'][Math.floor(rng() * 7)];
        ctx.beginPath(); ctx.roundRect(20 + c * 25, 62 + r * 70, 19, 46, 4); ctx.fill();
        ctx.fillStyle = r === 2 ? '#d8202a' : '#2468c8'; ctx.fillRect(20 + c * 25, 112 + r * 70, 19, 7);
      }
      ctx.fillStyle = ink; ctx.font = `900 34px ${JP}`; ctx.textAlign = 'center';
      ctx.fillText(i ? 'つめた〜い' : 'あったか〜い', 118, 38, 208);
      ctx.fillStyle = '#17181c'; ctx.fillRect(26, 420, 184, 56); ctx.fillRect(168, 290, 40, 70);
      ctx.fillStyle = '#8dff9a'; ctx.fillRect(174, 298, 28, 12);
    }));
  });
}

/** Road paint: stop lettering and a straight-ahead arrow, white on clear. */
export function makeRoadPaint(): THREE.CanvasTexture {
  return sheet(512, 1024, ctx => {
    ctx.fillStyle = '#e8e6e0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 236px ${JP}`;
    ['止', 'ま', 'れ'].forEach((c, i) => { ctx.save(); ctx.translate(128, 180 + i * 330); ctx.scale(.94, 1.5); ctx.fillText(c, 0, 0); ctx.restore(); });
    ctx.fillRect(366, 330, 36, 620);
    ctx.beginPath(); ctx.moveTo(384, 40); ctx.lineTo(468, 360); ctx.lineTo(300, 360); ctx.closePath(); ctx.fill();
    // Years of tyres.
    const rng = seeded(8);
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) { ctx.fillStyle = `rgba(0,0,0,${rng() * .7})`; ctx.fillRect(rng() * 512, rng() * 1024, 1 + rng() * 5, 2 + rng() * 16); }
  });
}
