#!/usr/bin/env python3
"""Solves the Harbor Eight circuit and writes src/world/arena/arena_layout.json.

The lap is described the way a road engineer would: straights and arcs, with the curvature eased in and out of
every arc. A solver then picks the few free lengths and angles so that the loop closes exactly, is about 3 km
long, and carries the bridge over the drag straight. The game only reads the JSON; run this again (needs numpy
and scipy, takes a few seconds) after changing a corner here.

Plan coordinates are X right and Y up, seen from above. In the game x = X and z = -Y, so left stays left.
"""
import json
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

DEG = np.pi / 180
OUT = Path(__file__).resolve().parents[2] / 'src/world/arena/arena_layout.json'
NODES, WEIGHTS = np.polynomial.legendre.leggauss(12)
GARAGE_HEADING = -30
SHIFT = (-318, 0)          # puts the middle of the map near the origin
SPACING = (24, 11)         # metres between waypoints, on a straight and in the tightest bends


class Road:
    """Pieces of road whose curvature runs in a straight line from k0 to k1 (1/m, positive to the left)."""

    def __init__(self):
        self.pieces, self.marks, self.length = [], {}, 0.0

    def piece(self, length, k0, k1):
        self.pieces.append((self.length, self.length + length, k0, k1))
        self.length += length

    def line(self, length):
        self.piece(length, 0, 0)

    def arc(self, radius, degrees, ease=14, ease_out=None):
        ease_out = ease if ease_out is None else ease_out
        k = np.sign(degrees) / radius
        hold = radius * abs(degrees) * DEG - (ease + ease_out) / 2
        assert hold > 0, f'{degrees} degrees at {radius} m is too short for its easing'
        self.piece(ease, 0, k)
        self.piece(hold, k, k)
        self.piece(ease_out, k, 0)

    def mark(self, name):
        self.marks[name] = self.length

    def ends(self, heading, at=(0, 0)):
        x, y = at
        out = [(x, y, heading)]
        for a, c, k0, k1 in self.pieces:
            length = (c - a) / 3
            for q in range(3):
                ka, kb = k0 + (k1 - k0) * q / 3, k0 + (k1 - k0) * (q + 1) / 3
                u = (NODES + 1) / 2 * length
                th = heading + ka * u + (kb - ka) * u * u / (2 * length)
                x += np.sum(WEIGHTS * np.cos(th)) * length / 2
                y += np.sum(WEIGHTS * np.sin(th)) * length / 2
                heading += (ka + kb) / 2 * length
            out.append((x, y, heading))
        return out

    def trace(self, heading, at=(0, 0), step=.5):
        """Distance, x, y, heading along the road."""
        rows = []
        for (a, c, k0, k1), (x, y, h) in zip(self.pieces, self.ends(heading, at)):
            length = c - a
            n = max(1, int(np.ceil(length / step)))
            f = np.linspace(0, length, n * 4 + 1)
            th = h + k0 * f + (k1 - k0) * f * f / (2 * length)
            gap = f[1] - f[0]
            px = x + np.concatenate([[0], np.cumsum((np.cos(th)[1:] + np.cos(th)[:-1]) / 2 * gap)])
            py = y + np.concatenate([[0], np.cumsum((np.sin(th)[1:] + np.sin(th)[:-1]) / 2 * gap)])
            rows.append(np.stack([a + f[:-1:4], px[:-1:4], py[:-1:4], th[:-1:4]], 1))
        x, y, h = self.ends(heading, at)[-1]
        rows.append(np.array([[self.length, x, y, h]]))
        return np.concatenate(rows)


NAMES = ['climb', 'crossing', 'run', 'sweep_radius', 'between', 'garage', 'over', 'first_radius', 'flick', 'hairpin']
START = [4, 296, 4, 188, 45, 123, 29, 112, 38, 142]
LOW = [4, 0, 4, 60, 5, 105, 5, 95, 25, 140]
HIGH = [200, 400, 400, 190, 90, 170, 55, 170, 80, 168]


def circuit(values):
    p = dict(zip(NAMES, values))
    r = Road()
    r.mark('garage'); r.line(p['garage']); r.arc(85, -GARAGE_HEADING, 16)
    r.mark('straight'); r.line(550)
    r.mark('hairpin'); r.arc(30, -p['hairpin'], 17, 19)
    r.mark('chicane'); r.line(14)
    r.arc(38, 56, 12); r.arc(36, -112, 12); r.arc(37, 56, 12)
    r.mark('branch'); r.line(4)
    r.arc(36, 72, 12); r.line(20); r.arc(38, -144, 13); r.line(20); r.arc(36, 72, 12)
    r.mark('merge'); r.line(12)
    r.mark('bridge'); r.line(p['climb'])
    r.arc(105, -(270 - p['hairpin'] + p['over']), 34)
    r.line(p['crossing']); r.arc(p['first_radius'], 70 + p['over'], 34)
    r.arc(160, -p['flick'], 34); r.arc(135, 20 + p['flick'], 34); r.line(p['run'])
    # Two apexes with a breath between them.
    r.mark('sweeper'); r.arc(p['sweep_radius'], 64, 30, 24); r.line(p['between'])
    r.arc(p['sweep_radius'] * .8, 180 + GARAGE_HEADING - 64, 24, 30)
    r.mark('close'); r.line(30)
    return r


def crossing(r, path):
    """How far down the straight the bridge passes over it, and where along the lap that is."""
    i = np.argmin(abs(path[:, 0] - r.marks['straight']))
    later = np.where(path[:, 0] > r.marks['bridge'] + 5)[0]
    j = later[np.argmax(path[later, 2] >= path[i, 2])]
    f = (path[i, 2] - path[j - 1, 2]) / (path[j, 2] - path[j - 1, 2])
    return path[j - 1, 1] + f * (path[j, 1] - path[j - 1, 1]) - path[i, 1], path[j - 1, 0] + f * (path[j, 0] - path[j - 1, 0])


def miss(values):
    r = circuit(values)
    path, end = r.trace(GARAGE_HEADING * DEG, step=4), r.ends(GARAGE_HEADING * DEG)[-1]
    p = dict(zip(NAMES, values))
    return [end[0] * 20, end[1] * 20, (r.length - 3020) * .2, (crossing(r, path)[0] - 215) * .06, (p['between'] - 22) * .02,
            (p['garage'] - 120) * .1, (p['over'] - 26) * .35, (p['sweep_radius'] - 130) * .02, (p['climb'] - 20) * .01,
            (p['first_radius'] - 125) * .05, (p['flick'] - 50) * .1, (p['hairpin'] - 155) * .2]


def shortcut(r, path):
    """Goes straight on where the circuit bends left, and only then swings round through the warehouse, so that a
    missed turn ends along a wall rather than against the end of one."""
    i, j = (np.argmin(abs(path[:, 0] - r.marks[m])) for m in ('branch', 'merge'))
    BEND = 49              # tight enough that the short way has to be earned
    heading, a, b = path[i, 3], path[i, 1:3], path[j, 1:3]
    chord = np.hypot(*(b - a))

    def road(middle):
        s = Road()
        s.line(36); s.arc(24, -BEND, 9); s.arc(24, BEND, 9)
        s.mark('door'); s.line(middle); s.mark('exit')
        s.arc(24, BEND, 9); s.arc(24, -BEND, 9); s.line(12)
        return s
    def reach(s):
        x, y, _ = s.ends(0)[-1]
        return x
    s = road(60)
    s = road(60 + chord - reach(s))
    return s, s.trace(heading, tuple(a)), (float(path[i, 0]), float(path[j, 0]))


def waypoints(path, closed):
    """Points for the spline: few on the straights, closer together where the road bends."""
    d, h = path[:, 0], path[:, 3]
    bend = abs(np.gradient(h, d))
    # Look a little either side, so that the points are already close where a bend begins.
    near = np.array([bend[np.searchsorted(d, v - 14):np.searchsorted(d, v + 14) + 1].max() for v in d])
    gap = np.interp(near, [1 / 220, 1 / 60], SPACING)
    count = np.concatenate([[0], np.cumsum(np.diff(d) * (1 / gap[1:] + 1 / gap[:-1]) / 2)])
    n = round(count[-1])
    at = np.interp(np.linspace(0, count[-1], n + 1), count, d)
    if closed:
        at = at[:-1]
    x, y = np.interp(at, d, path[:, 1]), np.interp(at, d, path[:, 2])
    return [[round(float(a + SHIFT[0]), 3), round(float(-b + SHIFT[1]), 3)] for a, b in zip(x, y)]


def main():
    best = least_squares(miss, START, bounds=(LOW, HIGH))
    r = circuit(best.x)
    path = r.trace(GARAGE_HEADING * DEG)
    m, total = r.marks, r.length
    into, over = crossing(r, path)
    s, branch, (leave, join) = shortcut(r, path)
    R = lambda v: round(float(v), 1)
    start = 58.0
    k = np.argmin(abs(path[:, 0] - start))
    spawn = [round(float(path[k, 1] + SHIFT[0]), 3), 0, round(float(-path[k, 2] + SHIFT[1]), 3), round(float(path[k, 3] + np.pi / 2), 4)]
    island = m['straight'] + 350
    layout = {
        'name': 'Harbor Eight',
        'units': '1 unit = 1 metre, y up, ground at y = 0. Distances are metres along the spline from the first waypoint.',
        'spawn': spawn,
        'start': start,
        'main': {
            'closed': True,
            'waypoints': waypoints(path, True),
            # [distance, height, grade]. Between two keys the height follows a quintic, so grade and curvature never jump.
            'elevation': [
                [0, 0, 0], [R(m['bridge'] + 6), 0, 0], [R(m['bridge'] + 318), 12, 0], [R(m['sweeper'] - 215), 12, 0],
                [R(m['sweeper']), 6, -.042], [R(m['sweeper'] + 232), 0, 0], [R(total), 0, 0]],
            # [distance, full road width]
            'widths': [
                [0, 18], [R(m['garage'] + 118), 18], [R(m['straight']), 16], [R(m['hairpin'] - 95), 16], [R(m['hairpin'] - 12), 26],
                [R(m['chicane'] + 4), 26], [R(m['chicane'] + 40), 22], [R(m['merge'] + 6), 22], [R(m['bridge'] + 62), 14],
                [R(m['sweeper'] - 70), 14], [R(m['sweeper'] + 10), 18], [R(total), 18]],
            # Extra paved room between the edge line and the wall: [distance, metres on the left, metres on the right]
            'runoff': [
                [0, 0, 0], [R(m['hairpin'] - 30), 0, 0], [R(m['hairpin'] + 20), 2.5, 0], [R(m['chicane'] - 20), 2.5, 0], [R(m['chicane'] + 20), 0, 0],
                [R(m['sweeper'] - 10), 0, 0], [R(m['sweeper'] + 70), 0, 7], [R(m['close'] - 90), 0, 7], [R(m['close'] - 10), 0, 0], [R(total), 0, 0]],
        },
        'zones': [
            {'id': 1, 'tag': 'garage', 'name': 'Underground Garage', 'from': 0, 'to': R(m['straight'])},
            {'id': 2, 'tag': 'drag_straight', 'name': 'Drag Straight', 'from': R(m['straight']), 'to': R(m['hairpin'])},
            {'id': 3, 'tag': 'dockyard', 'name': 'Dockyard', 'from': R(m['hairpin']), 'to': R(m['bridge'])},
            {'id': 4, 'tag': 'warehouse_shortcut', 'name': 'Warehouse', 'branch': True},
            {'id': 5, 'tag': 'bridge', 'name': 'Suspension Bridge', 'from': R(m['bridge']), 'to': R(m['sweeper'])},
            {'id': 6, 'tag': 'sweeper', 'name': 'Downhill Sweeper', 'from': R(m['sweeper']), 'to': R(total)}],
        'island': {'from': R(island - 24), 'to': R(island + 24), 'width': 2},
        'braking': {'at': R(m['hairpin'] + 4), 'marks': [150, 100, 50]},
        'shortcut': {
            'closed': False, 'width': 8.5, 'leaves': R(leave), 'rejoins': R(join),
            'waypoints': waypoints(branch, False),
            'warehouse': {'from': R(s.marks['door'] - 3), 'to': R(s.marks['exit'] + 3)}},
        'crossing': {'straight': R(m['straight'] + into), 'bridge': R(over), 'clearance': 7.5},
    }
    text = json.dumps(layout, indent=2, ensure_ascii=False)
    # One waypoint or key per line reads better than one number per line.
    import re
    text = re.sub(r'\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)*)\s+\]', lambda q: '[' + re.sub(r'\s+', ' ', q.group(1)) + ']', text)
    OUT.write_text(text + '\n')
    end = r.ends(GARAGE_HEADING * DEG)[-1]
    print(f'{total:.1f} m, closes within {np.hypot(end[0], end[1]) * 1000:.1f} mm; shortcut {s.length:.1f} m in place of {join - leave:.1f} m; '
          f'bridge crosses {into:.0f} m down the straight; {len(layout["main"]["waypoints"])} waypoints')
    print({k: round(float(v), 1) for k, v in zip(NAMES, best.x)}, {k: round(v, 1) for k, v in m.items()})


if __name__ == '__main__':
    main()
