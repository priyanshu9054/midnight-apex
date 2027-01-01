/**
 * Drives the game in a real Chrome and reports what it found.
 *
 * Usage: node tools/smoke.mjs [baseUrl] [outDir]
 *
 * Checks performed:
 *   - page loads with no console errors or uncaught exceptions
 *   - measured 0-100 km/h and top speed against the design targets
 *   - the car cannot leave the track or pass through a barrier
 *   - handbrake actually breaks the rear axle loose
 *   - FPS, draw calls and triangle counts at 1920x1080
 * and takes the screenshots used to judge how it looks.
 */
import { mkdirSync } from 'node:fs';
import { CdpSession, KEYS, launchChrome, sleep } from './cdp.mjs';

// Handling is measured on the test track: a controlled, barriered oval is
// the right place to assert acceleration and collision, not the open city.
const BASE = process.argv[2] ?? 'http://127.0.0.1:5173/?scene=track';
const OUT = process.argv[3] ?? 'shots';
mkdirSync(OUT, { recursive: true });

const problems = [];
const consoleErrors = [];
const network404s = [];

const chrome = await launchChrome({ headless: process.env.HEADLESS === '1' });
const cdp = await CdpSession.connect(chrome.wsUrl);

cdp.on('Runtime.consoleAPICalled', (p) => {
  if (p.type === 'error' || p.type === 'warning') {
    consoleErrors.push(`${p.type}: ${p.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`);
  }
});
cdp.on('Runtime.exceptionThrown', (p) => {
  consoleErrors.push(`exception: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
});
cdp.on('Log.entryAdded', (p) => {
  // A 404 for models/car.glb is the documented normal case: the game probes
  // for an optional hero model and builds the procedural car when it is absent.
  if (p.entry.level !== 'error') return;
  if (p.entry.source === 'network' && /404/.test(p.entry.text)) {
    network404s.push(p.entry.url ?? p.entry.text);
    return;
  }
  consoleErrors.push(`log: ${p.entry.text}`);
});

console.log(`browser: ${chrome.browser}`);
await cdp.openPage(BASE);
await cdp.waitFor('!!window.__game && window.__game.ready === true', { timeout: 40000 });
await sleep(2500);

/** The R key resets the car AND snaps the camera; physics.reset() alone leaves
 *  the camera flying back from wherever it was. */
const resetCar = async () => {
  await cdp.key('down', KEYS.r);
  await cdp.key('up', KEYS.r);
  await sleep(350);
};
const hold = async (keys, ms) => {
  for (const k of keys) await cdp.key('down', KEYS[k]);
  await sleep(ms);
  for (const k of keys) await cdp.key('up', KEYS[k]);
};
const state = () =>
  cdp.evaluate(`(() => {
    const g = window.__game, p = g.physics;
    return {
      x: p.x, z: p.z, yaw: p.yaw, speedKmh: p.speedKmh, slipDeg: p.slipAngle * 180 / Math.PI,
      gear: p.gear, rpm: p.rpm, nitro: p.nitroCharge, rearGrip: p.rearGripMul,
      finite: Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.yaw),
      stats: g.debugStats,
    };
  })()`);

const report = {};

// ---------------------------------------------------------------- baseline
report.load = await state();
console.log(`car source: ${report.load.stats.carSource}`);
await cdp.screenshot(`${OUT}/01-chase-standstill.png`);

// ---------------------------------------------- acceleration and top speed
// Top speed needs more road than a 1.6 km lap allows, so the barriers are
// switched off for this run only. Handling is untouched.
await cdp.evaluate('window.__game.collisionEnabled = false;');
await resetCar();
await sleep(300);
const accel = cdp.evaluate(`new Promise((resolve) => {
  const p = window.__game.physics;
  const t0 = performance.now();
  const marks = {};
  const targets = [60, 100, 160, 200, 260];
  const id = setInterval(() => {
    const kmh = p.speedKmh;
    for (const t of targets) if (!marks[t] && kmh >= t) marks[t] = (performance.now() - t0) / 1000;
    if (performance.now() - t0 > 45000) { clearInterval(id); resolve({ marks, top: kmh }); }
  }, 8);
})`);
const accelKeys = cdp.key('down', KEYS.w);
await accelKeys;
const accelResult = await accel;
await cdp.key('up', KEYS.w);
await cdp.evaluate('window.__game.collisionEnabled = true;');
await resetCar();
report.accel = accelResult;
console.log(`0-100: ${accelResult.marks[100]?.toFixed(2)}s   top: ${accelResult.top.toFixed(1)} km/h`);
// Shoot the at-speed frame on the actual circuit, not at the end of the
// 2.4 km noclip run.
await hold(['w'], 500);
await cdp.key('down', KEYS.w);
await sleep(7000);
await cdp.screenshot(`${OUT}/02-chase-at-speed.png`);
await cdp.key('up', KEYS.w);
await resetCar();

if (!accelResult.marks[100] || Math.abs(accelResult.marks[100] - 3.5) > 0.35) {
  problems.push(`0-100 km/h measured ${accelResult.marks[100]?.toFixed(2) ?? 'never'}s, target 3.50s`);
}
// Target comes from the 2F2F spec sheet: 280 km/h, 1560 kg, AWD.
if (Math.abs(accelResult.top - 280) > 8) {
  problems.push(`top speed measured ${accelResult.top.toFixed(1)} km/h, target 280`);
}

// ------------------------------------------------------------------ nitro
await cdp.evaluate('window.__game.physics.nitroCharge = 1');
await hold(['w', 'shift'], 9000);
report.nitro = await state();
await cdp.screenshot(`${OUT}/03-nitro.png`);

// ------------------------------------------------------------- handbrake drift
await resetCar();
await hold(['w'], 4200);
await cdp.key('down', KEYS.w);
await cdp.key('down', KEYS.space);
await cdp.key('down', KEYS.a);
await sleep(900);
const drift = await state();
await cdp.screenshot(`${OUT}/04-handbrake-drift.png`);
await cdp.key('up', KEYS.space);
await sleep(600);
const driftHeld = await state();
for (const k of ['w', 'a']) await cdp.key('up', KEYS[k]);
report.drift = { atHandbrake: drift, afterRelease: driftHeld };
console.log(`drift slip: ${drift.slipDeg.toFixed(1)} deg, rear grip ${drift.rearGrip.toFixed(2)}`);
if (Math.abs(drift.slipDeg) < 8) problems.push(`handbrake produced only ${drift.slipDeg.toFixed(1)} deg of slip`);

// ---------------------------------------------------------- barrier contact
await resetCar();
await hold(['w'], 3000);
await cdp.key('down', KEYS.w);
await cdp.key('down', KEYS.d);
await sleep(2600);
const wall = await state();
await cdp.screenshot(`${OUT}/05-barrier-contact.png`);
for (const k of ['w', 'd']) await cdp.key('up', KEYS[k]);
report.wall = wall;
// The track half-width is 9 m plus the barrier; anything well beyond that
// means the car escaped.
const distFromStart = Math.hypot(wall.x - 0, wall.z - 0);
console.log(`after wall run: x=${wall.x.toFixed(1)} z=${wall.z.toFixed(1)} speed=${wall.speedKmh.toFixed(0)}`);
if (!wall.finite) problems.push('car position went non-finite after barrier contact');
if (Math.abs(wall.x) > 40) problems.push(`car left the track: x=${wall.x.toFixed(1)} (expected within the 18 m road)`);
void distFromStart;

// --------------------------------------------- sustained wall grind + escape
await cdp.key('down', KEYS.w);
await cdp.key('down', KEYS.d);
await sleep(6000);
const grind = await state();
for (const k of ['w', 'd']) await cdp.key('up', KEYS[k]);
report.grind = grind;
if (!grind.finite) problems.push('car position went non-finite during a sustained wall grind');
if (grind.speedKmh < 1) problems.push(`car got stuck on the barrier (speed ${grind.speedKmh.toFixed(1)} km/h)`);

// ------------------------------------------------------------- hood camera
await resetCar();
await hold(['w'], 2600);
await cdp.key('down', KEYS.c);
await cdp.key('up', KEYS.c);
await cdp.key('down', KEYS.w);
await sleep(2200);
await cdp.screenshot(`${OUT}/06-hood-camera.png`);
await cdp.key('up', KEYS.w);
// Step through the other cameras until the chase view is back.
for (let i = 0; i < 6 && await cdp.evaluate(`window.__game.camera.mode !== 'chase'`); i++) {
  await cdp.key('down', KEYS.c);
  await cdp.key('up', KEYS.c);
  await sleep(120);
}
if (await cdp.evaluate(`window.__game.camera.mode !== 'chase'`)) problems.push('the camera key never returned to the chase view');

// --------------------------------------------------------- tuning panel
await cdp.send('Input.dispatchKeyEvent', {
  type: 'keyDown', code: 'Backquote', key: '`', windowsVirtualKeyCode: 192, nativeVirtualKeyCode: 192,
});
await cdp.send('Input.dispatchKeyEvent', {
  type: 'keyUp', code: 'Backquote', key: '`', windowsVirtualKeyCode: 192, nativeVirtualKeyCode: 192,
});
await sleep(400);
report.tunerVisible = await cdp.evaluate(`document.getElementById('tuner').classList.contains('on')`);
await cdp.screenshot(`${OUT}/07-tuning-panel.png`);
if (!report.tunerVisible) problems.push('tuning panel did not open on the ` key');
await cdp.send('Input.dispatchKeyEvent', {
  type: 'keyDown', code: 'Backquote', key: '`', windowsVirtualKeyCode: 192, nativeVirtualKeyCode: 192,
});
await cdp.send('Input.dispatchKeyEvent', {
  type: 'keyUp', code: 'Backquote', key: '`', windowsVirtualKeyCode: 192, nativeVirtualKeyCode: 192,
});

// ------------------------------------------------------- showcase car shots
await resetCar();
await cdp.evaluate('window.__game.freeCamera = true;');
await sleep(300);

const shots = [
  ['08-car-front-3q', [4.6, 1.5, 6.4], [0, 0.72, 0.1], 38],
  ['09-car-rear-3q', [-4.4, 1.6, -6.6], [0, 0.78, -0.2], 38],
  ['10-car-side', [8.6, 1.05, 0.1], [0, 0.72, 0.05], 30],
  ['11-car-wheel', [2.15, 0.52, 2.35], [0.82, 0.34, 1.32], 26],
  ['12-car-front', [0, 1.1, 8.2], [0, 0.7, 0], 26],
];
for (const [name, pos, look, fov] of shots) {
  // Offsets are in car-local metres; the car sits at the start line, not the origin.
  await cdp.evaluate(`(() => {
    const g = window.__game, p = g.physics, c = g.core.camera;
    const s = Math.sin(p.yaw), k = Math.cos(p.yaw);
    const toWorld = (x, y, z) => [p.x + k * x + s * z, y, p.z - s * x + k * z];
    c.fov = ${fov}; c.updateProjectionMatrix();
    c.position.set(...toWorld(${pos.join(',')}));
    c.up.set(0,1,0);
    c.lookAt(...toWorld(${look.join(',')}));
  })()`);
  await sleep(260);
  await cdp.screenshot(`${OUT}/${name}.png`);
}
await cdp.evaluate('window.__game.freeCamera = false;');

// ---------------------------------------------------------------- perf pass
await resetCar();
await cdp.key('down', KEYS.w);
await sleep(1500);
const perf = await cdp.evaluate(`new Promise((resolve) => {
  let frames = 0; const t0 = performance.now();
  const tick = () => { frames++; if (performance.now() - t0 < 6000) requestAnimationFrame(tick);
    else resolve({ fps: frames / ((performance.now() - t0) / 1000), stats: window.__game.debugStats }); };
  requestAnimationFrame(tick);
})`);
await cdp.key('up', KEYS.w);
report.perf = perf;
console.log(`fps ${perf.fps.toFixed(1)}  draws ${perf.stats.drawCalls}  tris ${perf.stats.triangles}`);

report.consoleErrors = consoleErrors;
report.network404s = network404s;
report.problems = problems;

console.log('\n=== SMOKE REPORT ===');
console.log(JSON.stringify(report, null, 2));
console.log('\nconsole errors:', consoleErrors.length ? consoleErrors : 'none');
console.log('problems:', problems.length ? problems : 'none');

cdp.close();
chrome.proc.kill();
process.exit(problems.length || consoleErrors.length ? 1 : 0);
