import { bends, blocked, branch, branchBends, branchLength, braking, crossing, island, leaves, length, rejoins, sectionAt, sections, spawn, spot, start, step, wallAt, warehouse, zones, COUNT, type Section } from '../src/world/arena/layout';
import layout from '../src/world/arena/arena_layout.json';

/** The plan of Harbor Eight as an SVG: seen from straight above, x to the right and z down the page. */
const INK = '#cfd8e6', QUIET = '#7f8ca3', CYAN = '#00A8FF', AMBER = '#FF8C00', BACK = '#0A0E17';
const TINT: Record<string, string> = { garage: '#ffb35c', drag_straight: '#e9edf4', dockyard: '#ff8c00', warehouse_shortcut: CYAN, bridge: '#9d8cff', sweeper: '#37d6a0' };
const W = 1480, PLAN = 1170, H = PLAN + 300;
const xs = sections.map(s => s.pos.x), zs = sections.map(s => s.pos.z);
const scale = 1.36, ox = W / 2 - (Math.min(...xs) + Math.max(...xs)) / 2 * scale, oy = 112 + 20 - Math.min(...zs) * scale;
const X = (x: number) => +(x * scale + ox).toFixed(1), Y = (z: number) => +(z * scale + oy).toFixed(1);
const path = (pts: { x: number; z: number }[], close = false) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x)} ${Y(p.z)}`).join('') + (close ? 'Z' : '');
const text = (x: number, y: number, s: string, fill = INK, size = 15, extra = '') => `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" ${extra}>${s}</text>`;

export function drawMap(): string {
  const out: string[] = [];
  const ribbon = (list: Section[], grow = 0) => path([...list.map(s => spot(s, s.half + grow)), ...[...list].reverse().map(s => spot(s, -s.half - grow))], true);
  const edges = (list: Section[], dir: number) => path(list.map(s => spot(s, wallAt(s, dir) * dir)));
  const part = (from: number, to: number) => sections.slice(Math.max(0, Math.round(from / step)), Math.round(to / step) + 1);
  const tint = (tag: string) => TINT[tag];

  // ---- grid, 100 m squares
  for (let x = -500; x <= 500; x += 100) out.push(`<path d="M${X(x)} 96V${PLAN - 20}" stroke="#16202f"/>`, text(X(x) + 4, PLAN - 26, `x ${x}`, '#44526a', 11));
  for (let z = -400; z <= 400; z += 100) out.push(`<path d="M20 ${Y(z)}H${W - 20}" stroke="#16202f"/>`, text(24, Y(z) - 4, `z ${z}`, '#44526a', 11));

  // ---- the shortcut, then the lap, with the bridge drawn last because it is on top
  out.push(`<path d="${ribbon(branch)}" fill="${CYAN}" fill-opacity=".34" stroke="${CYAN}" stroke-width="1.4"/>`);
  const shed = branch.filter(s => s.distance >= warehouse.from && s.distance <= warehouse.to);
  out.push(`<path d="${path([spot(shed[0], 9), spot(shed.at(-1)!, 9), spot(shed.at(-1)!, -9), spot(shed[0], -9)], true)}" fill="none" stroke="${CYAN}" stroke-dasharray="5 4"/>`);
  for (const z of zones.filter(z => z.from !== undefined && z.tag !== 'bridge')) out.push(`<path d="${ribbon(part(z.from!, z.to! + step))}" fill="${tint(z.tag)}" fill-opacity=".34"/>`);
  out.push(`<path d="${edges(sections, 1)}Z${edges(sections, -1)}Z" fill="none" stroke="#dfe7f3" stroke-opacity=".75" stroke-width="1.1"/>`);
  const deck = zones.find(z => z.tag === 'bridge')!, up = part(deck.from!, deck.to!).filter(s => s.pos.y > 3.5);
  out.push(`<path d="${ribbon(part(deck.from!, deck.to!))}" fill="${tint('bridge')}" fill-opacity=".34"/>`);
  out.push(`<path d="${ribbon(up, 2.4)}" fill="${BACK}"/><path d="${ribbon(up)}" fill="${tint('bridge')}" fill-opacity=".46"/><path d="${edges(up, 1)}${edges(up, -1)}" fill="none" stroke="#e7e2ff" stroke-width="1.6"/>`);
  out.push(`<path d="${path(sections.map(s => s.pos), true)}" fill="none" stroke="#fff" stroke-opacity=".7" stroke-dasharray="7 6"/>`);
  for (const [x, z] of layout.main.waypoints) out.push(`<circle cx="${X(x)}" cy="${Y(z)}" r="1.9" fill="#fff"/>`);
  for (const [x, z] of layout.shortcut.waypoints) out.push(`<circle cx="${X(x)}" cy="${Y(z)}" r="1.9" fill="${CYAN}"/>`);

  // ---- things on the road
  const lens = sections.filter(s => blocked(s.distance) > 0 && s.distance >= island.from && s.distance <= island.to);
  out.push(`<path d="${path(lens.map(s => s.pos))}" stroke="${AMBER}" stroke-width="3.4" fill="none"/>`);
  for (const d of braking.marks) { const s = sectionAt(braking.at - d), a = spot(s, s.half), b = spot(s, -s.half); out.push(`<path d="M${X(a.x)} ${Y(a.z)}L${X(b.x)} ${Y(b.z)}" stroke="${AMBER}" stroke-width="2"/>`, text(X(b.x), Y(b.z) - 9, `${d}`, AMBER, 12, 'text-anchor="middle"')); }
  const line = sectionAt(start), a = spot(line, line.half + 3), b = spot(line, -line.half - 3);
  out.push(`<path d="M${X(a.x)} ${Y(a.z)}L${X(b.x)} ${Y(b.z)}" stroke="#fff" stroke-width="3"/>`);
  const nose = spot(line, 0, 24), l = spot(line, 5, 8), r = spot(line, -5, 8);
  out.push(`<path d="${path([nose, l, r], true)}" fill="#fff"/>`);

  // ---- call-outs: a dot on the road, a line and a label
  const call = (s: Section, aside: number, lines: string[], colour: string, anchor = aside > 0 ? 'end' : 'start', dx = 0, dy = 0) => {
    const at = spot(s, 0), to = spot(s, aside), x = X(to.x) + dx, y = Y(to.z) + dy, side = anchor === 'end' ? -6 : anchor === 'start' ? 6 : 0;
    out.push(`<path d="M${X(at.x)} ${Y(at.z)}L${x} ${y}" stroke="${colour}" stroke-opacity=".8"/><circle cx="${X(at.x)}" cy="${Y(at.z)}" r="3.4" fill="${colour}"/>`);
    const lift = anchor === 'middle' ? -44 : 5;
    lines.forEach((t, i) => out.push(text(x + side, y + lift + i * 16, t, i ? QUIET : colour, i ? 12.5 : 15, `text-anchor="${anchor}" font-weight="${i ? 500 : 700}"`)));
  };
  const inner = (from: number, to: number) => Math.min(...part(from, to).filter(s => Math.abs(s.bend) > 1e-3).map(s => 1 / Math.abs(s.bend) - s.half));
  const range = (from: number, to: number) => { const w = part(from, to).map(s => s.half * 2), lo = Math.min(...w), hi = Math.max(...w); return hi - lo < .2 ? `${hi.toFixed(0)} m wide` : `${lo.toFixed(0)} to ${hi.toFixed(0)} m wide`; };
  const sector = (id: number, at: number, aside: number, anchor: 'start' | 'end' | 'middle', dx = 0, dy = 0) => {
    const z = zones.find(q => q.id === id)!, m = part(z.from!, z.to!), tallest = Math.max(...m.map(s => s.pos.y));
    const rise = tallest < .1 ? 'flat at y 0' : `y ${m[0].pos.y.toFixed(0)} to ${tallest.toFixed(0)} to ${m.at(-1)!.pos.y.toFixed(0)} m`.replace(/y (\d+) to \1 to/, 'y $1 to');
    call(sectionAt(at), aside, [`${id}  ${z.name}`, `${(z.to! - z.from!).toFixed(0)} m, ${range(z.from!, z.to!)}, ${rise}`, `tightest inner radius ${inner(z.from!, z.to!).toFixed(0)} m`], tint(z.tag), anchor, dx, dy);
  };
  sector(1, 100, 62, 'end', 30, 12); sector(2, 262, 62, 'end', 20, 12); sector(3, 786, -46, 'middle', -62, -78); sector(5, 2010, 48, 'start', 6, 0); sector(6, 2800, -44, 'start', 20, 0);
  const mid = branch[Math.round(branch.length / 2)];
  call(mid, 44, ['4  Warehouse Shortcut', `${branchLength.toFixed(0)} m in place of ${(rejoins - leaves).toFixed(0)} m, 8.5 m wide, flat at y 0`, `tightest inner radius ${Math.min(...branchBends.map(q => q.inner)).toFixed(0)} m`], CYAN, 'end', -6, 4);
  call(sectionAt(crossing.bridge), 42, ['Bridge over straight', `deck y ${sectionAt(crossing.bridge).pos.y.toFixed(0)} m, straight y 0`], '#e7e2ff', 'start', 10, 30);

  // ---- radii of the tightest bends and heights along the climb and the descent
  for (const q of bends.filter(q => q.inner < 60)) {
    const s = sectionAt((q.from + q.to) / 2), p = spot(s, -q.side * (s.half + 15));
    out.push(text(X(p.x), Y(p.z) + 4, `R${q.inner.toFixed(0)}`, AMBER, 13, 'text-anchor="middle" font-weight="700"'));
  }
  for (const d of [1380, 1450, 1520, 1620, 1900, 2180, 2330, 2454, 2560]) {
    const s = sectionAt(d), p = spot(s, d > 2400 ? -(s.half + 24) : s.half + 20);
    out.push(`<circle cx="${X(s.pos.x)}" cy="${Y(s.pos.z)}" r="3" fill="#fff"/>`, text(X(p.x), Y(p.z) + 4, `+${s.pos.y.toFixed(1)}`, '#fff', 12.5, 'text-anchor="middle"'));
  }

  // ---- height along the lap
  const gx = (d: number) => 70 + d / length * (W - 120), gy = (y: number) => PLAN + 226 - y * 11;
  for (const z of zones.filter(z => z.from !== undefined)) out.push(`<rect x="${gx(z.from!)}" y="${gy(14)}" width="${gx(z.to!) - gx(z.from!)}" height="${gy(0) - gy(14)}" fill="${tint(z.tag)}" fill-opacity=".10"/>`, text(gx((z.from! + z.to!) / 2), gy(14) - 8, `${z.id}  ${z.name}`, tint(z.tag), 13, 'text-anchor="middle" font-weight="700"'));
  for (const y of [0, 6, 12]) out.push(`<path d="M${gx(0)} ${gy(y)}H${gx(length)}" stroke="#223047"/>`, text(gx(0) - 8, gy(y) + 4, `${y} m`, QUIET, 12, 'text-anchor="end"'));
  for (let d = 0; d <= 3000; d += 500) out.push(text(gx(d), gy(0) + 20, `${d} m`, QUIET, 12, 'text-anchor="middle"'));
  out.push(`<path d="${sections.map((s, i) => `${i ? 'L' : 'M'}${gx(s.distance).toFixed(1)} ${gy(s.pos.y).toFixed(1)}`).join('')}" fill="none" stroke="#fff" stroke-width="2"/>`);
  out.push(`<path d="M${gx(leaves)} ${gy(1)}H${gx(rejoins)}" stroke="${CYAN}" stroke-width="3"/>`, text(gx((leaves + rejoins) / 2), gy(1) - 8, 'shortcut', CYAN, 12, 'text-anchor="middle"'));
  out.push(`<circle cx="${gx(crossing.straight)}" cy="${gy(0)}" r="4" fill="#e7e2ff"/><circle cx="${gx(crossing.bridge)}" cy="${gy(12)}" r="4" fill="#e7e2ff"/>`);

  // ---- title, scale and key
  out.push(text(28, 46, 'Harbor Eight', '#fff', 30, 'font-weight="800"'), text(28, 72, `${length.toFixed(0)} m lap, ${COUNT} slices, one shortcut. Seen from above, 1 unit = 1 m. Spawn x ${spawn.x.toFixed(1)}, y 0, z ${spawn.z.toFixed(1)}, yaw ${spawn.yaw.toFixed(3)}.`, QUIET, 14));
  out.push(`<path d="M${W - 250} 52H${W - 250 + 100 * scale}" stroke="#fff" stroke-width="3"/>`, text(W - 250 + 50 * scale, 42, '100 m', '#fff', 13, 'text-anchor="middle"'));
  out.push(text(W - 28, 78, `<tspan fill="${AMBER}" font-weight="700">R</tspan> inner radius   <tspan fill="#fff">+</tspan> height   <tspan fill="${AMBER}">150 100 50</tspan> braking marks`, QUIET, 13, 'text-anchor="end"'));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif"><rect width="${W}" height="${H}" fill="${BACK}"/>${out.join('\n')}</svg>\n`;
}
