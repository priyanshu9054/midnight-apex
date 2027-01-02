/**
 * The graphics each car comes with. Every shape here is our own drawing, laid out in metres on the car,
 * with -Z behind the middle of the wheelbase and +Z ahead of it.
 */
export type Signature = 'supra' | 'rx7' | 'eclipse' | 'mustang' | 's15' | 's2000';
export const SIGNATURES: Signature[] = ['supra', 'rx7', 'eclipse', 'mustang', 's15', 's2000'];

/** Width of the car covered by the part of the sheet that is seen from above. */
export const ACROSS = 2.1;
const FLANK = 512, TOP = 1024, WIDE = 2048, SPAN = 4.8;
const JP = '"Hiragino Kaku Gothic ProN","Hiragino Sans","Noto Sans CJK JP","Yu Gothic",sans-serif';
const BLACK = '#090a0d';

type Ctx = CanvasRenderingContext2D;
/** Metres to pixels. `along` is shared by both views; `up` is for a flank, `over` for the view from above. */
const along = (z: number) => WIDE / 2 - z / SPAN * WIDE, up = (y: number) => FLANK * (1 - y / 1.2), over = (x: number) => TOP + (x / ACROSS + .5) * FLANK;

function pen(g: Ctx, across: (v: number) => number) {
  const trace = (p: number[], round: boolean, close: boolean, on = false) => {
    const n = p.length / 2, X = (i: number) => along(p[(i + n) % n * 2]), Y = (i: number) => across(p[(i + n) % n * 2 + 1]);
    if (on) g.lineTo(X(0), Y(0)); else { g.beginPath(); g.moveTo(X(0), Y(0)); }
    for (let i = 0; i < (close ? n : n - 1); i++) {
      if (!round) { g.lineTo(X(i + 1), Y(i + 1)); continue; }
      // A smooth line through every point.
      const a = close || i > 0 ? i - 1 : i, d = close || i + 2 < n ? i + 2 : i + 1;
      g.bezierCurveTo(X(i) + (X(i + 1) - X(a)) / 6, Y(i) + (Y(i + 1) - Y(a)) / 6, X(i + 1) - (X(d) - X(i)) / 6, Y(i + 1) - (Y(d) - Y(i)) / 6, X(i + 1), Y(i + 1));
    }
    if (close) g.closePath();
  };
  return {
    flat(fill: string, ...p: number[]) { trace(p, false, true); g.fillStyle = fill; g.fill(); },
    soft(fill: string, ...p: number[]) { trace(p, true, true); g.fillStyle = fill; g.fill(); },
    line(ink: string, metres: number, ...p: number[]) { trace(p, true, false); g.strokeStyle = ink; g.lineWidth = metres / SPAN * WIDE; g.lineCap = g.lineJoin = 'round'; g.stroke(); },
    /** Smooth curves that meet in sharp points. An `edge` is drawn round it that many metres wide. */
    blade(fill: string, edge: string, metres: number, ...runs: number[][]) {
      runs.forEach((run, i) => trace(run, true, false, i > 0)); g.closePath();
      if (metres) { g.strokeStyle = edge; g.lineWidth = metres * 2 / SPAN * WIDE; g.lineJoin = 'miter'; g.miterLimit = 5; g.stroke(); }
      g.fillStyle = fill; g.fill();
    },
    /** Take away what `draw` covers, so the paint shows through. */
    bare(draw: () => void) { g.save(); g.globalCompositeOperation = 'destination-out'; draw(); g.restore(); },
  };
}

/** One flank, nose to the left. Called inside a mirrored canvas for the right side. */
export function signatureFlank(g: Ctx, car: Signature): void {
  const { flat, soft, line, blade, bare } = pen(g, up);
  if (car === 'supra') {
    flat(BLACK, .42, .97, .10, 1.2, -.98, 1.2, -.98, 1.19, -.66, 1.185, -.66, 1.145, .06, 1.165, .36, .97);
    // A steel wing spread over the door: long feathers sweeping up and back from one shoulder.
    const feathers = [[.30, .700, -.58, .775, .034], [.34, .655, -.66, .700, .036], [.38, .612, -.64, .630, .036], [.42, .570, -.54, .566, .034], [.45, .530, -.40, .508, .030], [.47, .492, -.24, .458, .026], [.48, .458, -.08, .416, .022]];
    for (const [z0, y0, z1, y1, h] of feathers) {
      const m = (k: number) => z0 + (z1 - z0) * k, n = (k: number) => y0 + (y1 - y0) * k + .018 * Math.sin(k * Math.PI);
      flat('#3c444e', z0 + .05, y0, m(.35), n(.35) + h + .010, m(.72), n(.72) + h * .9 + .008, z1 - .05, y1 + .014, m(.74), n(.74) - h * .30, m(.35), n(.35) - h * .45);
      flat('#c6ced7', z0 + .02, y0, m(.35), n(.35) + h, m(.70), n(.70) + h * .86, z1, y1 + .012, m(.72), n(.72) - h * .05, m(.35), n(.35) - h * .18);
      flat('#eef2f6', z0, y0 + .004, m(.35), n(.35) + h * .92, m(.68), n(.68) + h * .78, m(.68), n(.68) + h * .46, m(.35), n(.35) + h * .42);
    }
    // The shoulder it grows from, drawn to a point ahead of the door.
    flat('#3c444e', .86, .520, .56, .665, .30, .745, .24, .715, .40, .600, .46, .430, .60, .440); flat('#c6ced7', .80, .524, .55, .645, .32, .722, .42, .600, .485, .455, .59, .462); flat('#7c8792', .70, .530, .54, .615, .45, .640, .50, .560, .53, .490, .59, .490);
    // Lime splinters thrown up by the back wheel.
    const shards = [[-.74, .30, .86, .05], [-.86, .40, .98, .07], [-1.00, .62, .84, .09], [-1.16, .70, .80, .10], [-1.32, .70, .80, .12], [-1.48, .66, .74, .12], [-1.62, .52, .70, .13], [-1.78, .36, .62, .15], [-1.95, .26, .46, .16]];
    shards.forEach(([z, y, len, w], i) => {
      const lean = .34 + i * .02;
      flat(i % 3 === 1 ? '#4f9f16' : '#a8dc1e', z, y, z - w, y - .02, z - w - lean * len * .9, y + len * .46, z - lean * len * .62, y + len * .30);
    });
    for (let i = 0; i < 26; i++) { const z = -.80 - (i * .377) % 1.3, y = .44 + (i * .213) % .42, s = .010 + (i * 7 % 5) * .006; flat(i % 2 ? '#a8dc1e' : '#cdef5a', z, y, z - s, y + s * .5, z - s * 2.4, y + s * 2.2, z - s * .9, y + s * 1.2); }
  } else if (car === 'rx7') {
    flat(BLACK, .86, .80, .74, .865, .44, 1.04, .08, 1.2, -1.02, 1.2, -1.02, 1.13, -.86, 1.02, -.74, .90, -.62, .842, .40, .815);
    // A dark panel set into the door, pointed where the back wing begins.
    soft('#1b1d22', .66, .735, .40, .762, -.10, .755, -.62, .742, -.70, .715, -.52, .47, -.36, .285, -.16, .262, .36, .262, .58, .30, .665, .46);
    soft(BLACK, .635, .715, .40, .742, -.10, .735, -.60, .722, -.655, .705, -.49, .47, -.345, .305, -.16, .282, .36, .282, .56, .318, .642, .47);
    for (let i = 0; i < 4; i++) flat('#24272e', .50 - i * .012, .66 - i * .085, -.46 + i * .065, .655 - i * .085, -.45 + i * .065, .640 - i * .085, .50 - i * .012, .645 - i * .085);
    flat(BLACK, 2.3, .245, -.9, .245, -.9, 0, 2.3, 0); flat(BLACK, 2.3, .60, 2.005, .60, 2.005, .45, 2.3, .45); flat(BLACK, -1.5, .30, -2.4, .34, -2.4, 0, -1.5, 0);
    // Gills behind the front wheel.
    for (let i = 0; i < 3; i++) soft(BLACK, .815 - i * .012, .60 - i * .105, .745 - i * .006, .615 - i * .105, .735 - i * .006, .545 - i * .105, .800 - i * .012, .525 - i * .105);
  } else if (car === 'eclipse') {
    // A splash thrown back from a white spearhead on the door. It tears into feathers over the tail.
    const blue = '#1746c0', deep = '#0a1c5c', white = '#eef1f5';
    const torn: number[] = [];
    for (let i = 0; i < 15; i++) {
      const k = i / 14, z = -1.20 - .50 * k, y = .902 - .335 * k, len = .20 + .17 * Math.abs(Math.sin(i * 2.4)) + .10 * k;
      torn.push(z, y, z - len, y + len * (.20 - .16 * k) - .006, z - .050 - .03 * (i % 2), y - .010);
    }
    const wave: number[][] = [
      [.33, .575, .22, .640, .125, .706], [.125, .690, .04, .703, -.035, .716, -.058, .734, -.03, .750, .05, .753, .160, .748],
      [.160, .778, .02, .784, -.14, .802, -.28, .812, -.44, .820, -.62, .838, -.80, .876], [-.822, .834, -.92, .872, -1.04, .898, -1.20, .906], torn.slice(0, 2)];
    for (let i = 0; i < torn.length; i += 2) wave.push(torn.slice(i, i + 2));
    wave.push([-1.72, .560, -1.30, .570, -1.02, .566, -.86, .566, -.802, .574], [-.778, .485, -.71, .528, -.625, .578], [-.560, .492, -.47, .535, -.34, .560, -.16, .582, -.02, .590, .12, .587, .33, .575]);
    blade(blue, deep, .004, ...wave);
    // Loose strokes past the feathers, and slits of paint between them.
    for (let i = 0; i < 11; i++) { const k = i / 10, z = -1.50 - .42 * k, y = .885 - .42 * k, l = .11 + .10 * ((i * 7) % 4) / 3; flat(i % 4 === 2 ? white : blue, z, y, z - l * .25, y + l * .05 + .007, z - l * 1.5, y + l * .24, z - l * .3, y + l * .03 - .003); }
    bare(() => {
      for (let i = 0; i < 9; i++) { const k = i / 8, z = -1.34 - .36 * k, y = .872 - .28 * k, l = .15 + .07 * (i % 3); flat('#000', z - .12, y + .020, z + l, y - .022 + .012 * k, z - .12, y + .004); }
      line('#000', .009, -.045, .722, -.18, .738, -.34, .768, -.50, .808, -.60, .832);
      soft('#000', -.405, .776, -.43, .797, -.50, .803, -.575, .798, -.605, .776, -.575, .753, -.50, .747, -.43, .752);
    });
    // The spearhead, the claw above it, and the white tips hanging below.
    blade(white, deep, .005, [.79, .553, .66, .588, .53, .622, .375, .676], [.358, .648, .25, .672, .125, .706], [.125, .706, .22, .640, .33, .575], [.33, .575, .42, .551, .50, .541, .60, .549, .68, .560, .79, .553]);
    blade(white, deep, .004, [.50, .697, .37, .735, .25, .770, .130, .797], [.165, .768, .120, .742], [.120, .742, .25, .727, .38, .709, .50, .697]);
    for (const q of [[-.562, .490, -.552, .566, -.522, .536, -.478, .556, -.505, .518], [-.780, .483, -.800, .560, -.768, .532, -.728, .558, -.740, .510], [.07, .786, .01, .793, -.06, .797, -.01, .783], [-.13, .808, -.18, .815, -.24, .816, -.19, .805], [-.66, .838, -.74, .860, -.796, .872, -.74, .846]]) flat(white, ...q);
    // Scratches across the corner of the front bumper.
    for (let i = 0; i < 9; i++) { const y = .165 + i * .017, l = .10 + .13 * Math.abs(Math.sin(i * 1.9)); flat(blue, 1.60, y, 1.60 + l, y - .012 + i * .003, 1.60 + l * .55, y + .009, 1.60, y + .011); }
  } else if (car === 'mustang') {
    const white = '#eef0ee';
    // Two stripes along the sill.
    flat(white, .90, .385, -.93, .405, -.93, .315, .90, .295); flat(white, .90, .282, -.93, .302, -.93, .280, .90, .260);
  } else if (car === 's15') {
    const orange = '#f2701a', pale = '#f4f5f7', ink = '#0b0d14';
    // One broad sweep from the sill up over the back wheel.
    soft(ink, .93, .225, .58, .420, .10, .640, -.48, .800, -1.10, .880, -1.70, .895, -2.30, .880, -2.30, .600, -1.84, .600, -1.30, .690, -.84, .530, -.44, .290, -.10, .180, .50, .175);
    soft(pale, .86, .225, .54, .405, .08, .618, -.48, .778, -1.10, .858, -1.70, .874, -2.30, .858, -2.30, .622, -1.82, .620, -1.28, .705, -.80, .530, -.40, .290, -.08, .190, .46, .185);
    soft(orange, .78, .228, .50, .385, .06, .592, -.48, .752, -1.10, .834, -1.70, .850, -2.30, .834, -2.30, .648, -1.80, .645, -1.26, .722, -.76, .535, -.36, .300, -.06, .205, .40, .198);
    line(ink, .016, 1.02, .300, .66, .480, .16, .690, -.48, .838, -1.12, .910, -1.72, .922, -2.30, .905);
    line(pale, .008, 1.06, .335, .70, .512, .18, .718, -.48, .862, -1.12, .932, -1.60, .940);
    for (let i = 0; i < 5; i++) line('#c44d0a', .010, .44 - i * .13, .30 + i * .046, .04 - i * .15, .47 + i * .050, -.46 - i * .16, .60 + i * .040);
  } else {
    // Blossom on the wind.
    const pale = '#ffd9ec', deep = '#c3237c';
    for (const [dy, w, ink] of [[0, .012, pale], [-.045, .007, pale], [.050, .006, deep], [-.095, .005, deep]] as const)
      line(ink, w, .86, .30 + dy, .44, .40 + dy, .12, .58 + dy, -.26, .60 + dy, -.56, .50 + dy, -.86, .62 + dy, -1.24, .745 + dy * .6, -1.66, .74 + dy * .6, -2.05, .66 + dy * .6);
    for (const [z, y, r] of [[.30, .62, .11], [-.10, .44, .085], [-.44, .70, .10], [-.74, .42, .06], [.58, .52, .055], [-1.76, .62, .085], [-1.02, .76, .05]]) bloom(g, z, y, r, pale, deep);
    for (let i = 0; i < 30; i++) { const z = .80 - (i * .613) % 2.9, y = .30 + (i * .271) % .48, s = .012 + (i % 4) * .004; soft(i % 3 ? pale : deep, z, y, z - s, y + s * .8, z - s * 2.2, y + s * .6, z - s, y - s * .3); }
  }
}

/** A five-petalled flower, outlined like a transfer. */
function bloom(g: Ctx, z: number, y: number, r: number, fill: string, edge: string) {
  const scale = WIDE / SPAN, tall = FLANK / 1.2 / scale;
  g.save(); g.translate(along(z), up(y)); g.scale(scale, scale * tall); g.rotate(z * 5);
  for (let i = 0; i < 5; i++) {
    g.rotate(Math.PI * .4); g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(r * .62, -r * .35, r * .50, -r * 1.0, r * .12, -r * .96); g.lineTo(0, -r * .84); g.lineTo(-r * .12, -r * .96); g.bezierCurveTo(-r * .50, -r * 1.0, -r * .62, -r * .35, 0, 0);
    g.fillStyle = fill; g.globalAlpha = .9; g.fill(); g.globalAlpha = 1; g.strokeStyle = edge; g.lineWidth = .006; g.stroke();
    g.beginPath(); g.moveTo(0, -r * .1); g.lineTo(0, -r * .42); g.lineWidth = .005; g.stroke();
  }
  g.restore();
}

/** Bonnet, roof and boot from above, nose to the left and the car's right side at the top. */
export function signatureTop(g: Ctx, car: Signature): void {
  const { flat, soft, line } = pen(g, over);
  const both = (draw: (s: 1 | -1) => void) => { draw(1); draw(-1); };
  if (car === 'supra') {
    flat(BLACK, .30, -.62, .30, .62, -1.06, .64, -1.06, -.64);
    both(s => {
      for (const [z, x, w, d] of [[1.28, .34, .30, .085], [1.10, .36, .26, .070], [.98, .18, .15, .050], [.98, .40, .15, .050]]) {
        flat('#c4560a', z + .012, s * (x - .012), z + .012 - d * .2, s * (x + w + .012), z - d - .012, s * (x + w - .008), z - d - .006, s * (x - .004));
        flat(BLACK, z, s * x, z - d * .2, s * (x + w), z - d, s * (x + w - .03), z - d + .01, s * (x + .01));
      }
    });
  } else if (car === 'rx7') {
    // A black tongue from the bumper to the screen, then the roof.
    soft(BLACK, 2.30, -.40, 1.96, -.33, 1.50, -.30, 1.10, -.40, .76, -.60, .55, -.74, .55, .74, .76, .60, 1.10, .40, 1.50, .30, 1.96, .33, 2.30, .40);
    flat(BLACK, 2.40, -.42, 2.02, -.36, 2.02, .36, 2.40, .42); flat(BLACK, .60, -.80, .60, .80, -.95, .80, -.95, -.80);
    both(s => {
      soft('#23262c', 1.22, s * .10, 1.08, s * .16, .92, s * .30, .90, s * .34, 1.06, s * .28, 1.20, s * .18);
      // Smoked covers over where the lamps hide.
      soft('#14161a', 1.93, s * .52, 1.80, s * .44, 1.60, s * .42, 1.45, s * .50, 1.46, s * .62, 1.58, s * .74, 1.76, s * .77, 1.90, s * .70);
      soft('#3b4048', 1.90, s * .55, 1.79, s * .475, 1.62, s * .455, 1.49, s * .52, 1.50, s * .61, 1.60, s * .71, 1.75, s * .735, 1.87, s * .68);
      soft(BLACK, 1.88, s * .56, 1.78, s * .49, 1.63, s * .47, 1.51, s * .53, 1.52, s * .60, 1.61, s * .695, 1.75, s * .72, 1.85, s * .67);
      for (const [z, x, r] of [[1.75, .605, .066], [1.60, .575, .048]]) for (const [ink, k] of [['#3b424d', 1], ['#101319', .86], ['#e6ecf5', .34]] as const)
        soft(ink, ...Array.from({ length: 10 }, (_, i) => [z + r * k * Math.cos(i * Math.PI / 5), s * (x + r * k * Math.sin(i * Math.PI / 5))]).flat());
    });
  } else if (car === 'eclipse') {
    // A brush mark in front of the screen: a loop round four quick letters, to be read from the front.
    const blue = '#1746c0', from = (...p: number[]) => p.map((_, i) => i % 2 ? .01 + p[i - 1] : 1.43 - p[i + 1]);
    const ring = (r: number, a: number, b: number, lift: number) => from(...Array.from({ length: 22 }, (_, i) => { const t = a + (b - a) * i / 21; return [(.375 + r) * Math.cos(t), (.190 + r * .8) * Math.sin(t) + lift]; }).flat());
    line(blue, .026, ...ring(0, 2.0, 5.2, 0)); line(blue, .018, ...ring(.014, 2.3, 6.6, .004)); line(blue, .012, ...ring(-.016, 2.7, 4.6, 0)); line(blue, .015, ...ring(.022, 5.6, 7.15, .012)); line(blue, .007, ...ring(.032, 3.4, 5.9, -.004));
    for (const [w, ...p] of [[.030, -.245, -.105, -.205, .050, -.175, .115, -.150, -.010, -.125, -.110], [.018, -.235, -.030, -.170, -.022, -.105, .000], [.030, -.070, -.145, -.050, .000, -.040, .095], [.022, -.060, .100, .005, .110, .025, .060, -.010, .015, -.055, .005],
      [.024, .125, .095, .070, .080, .058, .000, .068, -.085, .135, -.095], [.016, .060, .005, .115, .018], [.030, .160, .110, .205, .010, .265, -.120], [.022, .275, .135, .215, .020, .140, -.115]]) line(blue, w, ...from(...p));
    // Scratches over the back corner of the roof.
    for (let i = 0; i < 12; i++) { const x = .22 + i * .031, z = -.16 - .05 * Math.abs(Math.sin(i * 2.1)), l = .22 + .20 * Math.abs(Math.sin(i * 1.3)); flat(i % 5 === 3 ? '#eef1f5' : blue, z + l * .35, x + .012, z, x - .010, z - l, x + .030, z - .05, x + .026); }
  } else if (car === 'mustang') {
    both(s => { flat('#eef0ee', 2.5, s * .045, 2.5, s * .275, -2.5, s * .275, -2.5, s * .045); flat('#eef0ee', 2.5, s * .300, 2.5, s * .318, -2.5, s * .318, -2.5, s * .300); });
  } else if (car === 's15') {
    both(s => { soft('#0b0d14', -1.72, s * .86, -1.80, s * .70, -1.95, s * .58, -2.30, s * .54, -2.40, s * .86); soft('#f2701a', -1.76, s * .88, -1.84, s * .73, -1.98, s * .61, -2.30, s * .57, -2.40, s * .88); });
  } else {
    const pale = '#ffd9ec', deep = '#c3237c';
    for (const [dx, w, ink] of [[0, .014, pale], [.05, .007, pale], [-.05, .007, deep], [.10, .005, deep]] as const)
      line(ink, w, 2.1, -.34 + dx, 1.70, -.20 + dx, 1.36, -.30 + dx, 1.02, -.12 + dx, .70, -.22 + dx, .40, -.10 + dx);
    for (let i = 0; i < 16; i++) { const z = 1.8 - (i * .417) % 1.2, x = -.44 + (i * .233) % .62, s = .012 + (i % 4) * .004; soft(i % 3 ? pale : deep, z, x, z - s, x + s * .8, z - s * 2.2, x + s * .6, z - s, x - s * .3); }
  }
}

/** Lettering for one flank, never mirrored. `at` turns a distance along the car into pixels on this side of the sheet. */
export function signatureWords(g: Ctx, car: Signature, at: (x: number) => number): void {
  const word = (text: string, z: number, y: number, tall: number, fill: string, font = '900 italic', edge = '') => {
    g.font = `${font} ${tall / 1.2 * FLANK}px "Arial Black","Helvetica Neue",${JP}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (edge) { g.strokeStyle = edge; g.lineWidth = tall * 70; g.lineJoin = 'round'; g.strokeText(text, at(along(z)), up(y)); }
    g.fillStyle = fill; g.fillText(text, at(along(z)), up(y));
  };
  if (car === 'supra') { ['KAZE OIL', 'TORQ9', 'HIBANA', 'ENDURA', 'APEX'].forEach((name, i) => word(name, .62 - i * .31, .285, .044, '#f3f5f7', '800 italic')); }
  else if (car === 'rx7') word('APEX', -1.80, .385, .060, BLACK);
  else if (car === 'eclipse') {
    word('HIBANA', 1.02, .765, .046, '#16306e', '800 italic'); word('TORQ9', -.690, .357, .050, '#b3231a', '900 italic'); word('APEX', .795, .400, .026, '#b3231a');
    ['KAZE OIL', 'ENDURA', 'HIBANA', 'TORQ9', 'APEX'].forEach((name, i) => word(name, .56 - i * .235, .232, .029, i % 2 ? '#8c2a1c' : '#b3231a', '800 italic'));
  }
  else if (car === 'mustang') { word('APEX 67', .02, .345, .062, '#17472f'); word('V8', 1.02, .62, .060, '#eef0ee', '900'); }
  else if (car === 's15') { word('SIDEWAYS', -.62, .655, .078, '#f4f5f7', '900 italic', '#0b0d14'); word('KAZE OIL', 1.72, .31, .046, '#f4f5f7'); word('TORQ9', -2.02, .48, .046, '#f4f5f7'); }
  else { word('桜吹雪', .02, .245, .070, '#fff4fa', '900'); word('ENDURA  ·  TORQ9', -.52, .245, .040, '#fff4fa'); }
}
