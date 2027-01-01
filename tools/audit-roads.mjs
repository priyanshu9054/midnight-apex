/**
 * Road and ground audit harness.
 *
 * Captures the same six views and the same 10-second 200 km/h drive every
 * time, so phases can be compared like for like.
 *
 *   node tools/audit-roads.mjs [outDir] [baseUrl]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { CdpSession, KEYS, launchChrome, sleep } from './cdp.mjs';

const OUT = process.argv[2] ?? 'shots/phase0';
const BASE = process.argv[3] ?? 'http://127.0.0.1:5173/?scene=street';
mkdirSync(OUT, { recursive: true });

const errors = [];
const chrome = await launchChrome({});
const cdp = await CdpSession.connect(chrome.wsUrl);
cdp.on('Runtime.exceptionThrown', (p) =>
  errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
cdp.on('Runtime.consoleAPICalled', (p) => {
  if (p.type === 'error' || p.type === 'warning') {
    errors.push(`${p.type}: ${p.args.map((a) => a.value ?? a.description).join(' ')}`);
  }
});

await cdp.openPage(BASE);
await cdp.waitFor('!!window.__game && window.__game.ready === true', { timeout: 60000 });
await sleep(3000);

// ---------------------------------------------------------------- inventory
const inventory = await cdp.evaluate(`JSON.stringify((() => {
  const g = window.__game, r = g.core.renderer, sc = g.core.scene;
  const texInfo = (t, slot) => t && ({
    slot,
    image: t.image ? \`\${t.image.width}x\${t.image.height}\` : 'none',
    colorSpace: t.colorSpace || 'NoColorSpace',
    repeat: [ +t.repeat.x.toFixed(2), +t.repeat.y.toFixed(2) ],
    wrap: [ t.wrapS, t.wrapT ],
    anisotropy: t.anisotropy,
    generateMipmaps: t.generateMipmaps,
    minFilter: t.minFilter,
  });
  const matInfo = (m) => ({
    name: m.name || '(unnamed)', type: m.type,
    color: m.color ? '#' + m.color.getHexString() : null,
    roughness: m.roughness, metalness: m.metalness,
    envMapIntensity: m.envMapIntensity,
    transparent: m.transparent, opacity: m.opacity,
    blending: m.blending, depthWrite: m.depthWrite,
    emissiveIntensity: m.emissiveIntensity,
    maps: ['map','normalMap','roughnessMap','aoMap','emissiveMap','metalnessMap','displacementMap']
      .map(k => texInfo(m[k], k)).filter(Boolean),
  });

  const ROAD = ['road','ground','pavement','kerbs','light_pools','wet_decals','road_surface','shoulder'];
  const meshes = [];
  sc.traverse(o => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    const owner = o.parent?.name || '';
    const hit = ROAD.some(n => o.name.includes(n) || owner.includes(n));
    if (!hit) return;
    const geo = o.geometry;
    meshes.push({
      name: o.name || '(unnamed)', parent: owner,
      instanced: !!o.isInstancedMesh, count: o.count ?? 1,
      vertices: geo.attributes.position.count,
      triangles: (geo.index ? geo.index.count : geo.attributes.position.count) / 3,
      attributes: Object.keys(geo.attributes),
      indexed: !!geo.index,
      groups: geo.groups.length,
      castShadow: o.castShadow, receiveShadow: o.receiveShadow,
      renderOrder: o.renderOrder,
      material: Array.isArray(o.material) ? o.material.map(matInfo) : [matInfo(o.material)],
    });
  });

  const lights = [];
  sc.traverse(o => { if (o.isLight) lights.push({
    name: o.name || o.type, type: o.type, intensity: o.intensity,
    color: '#' + o.color.getHexString(), castShadow: !!o.castShadow,
    distance: o.distance, decay: o.decay,
  }); });

  let totalMeshes = 0, totalTris = 0;
  sc.traverse(o => { if (o.isMesh || o.isInstancedMesh) {
    totalMeshes++;
    const geo = o.geometry;
    totalTris += ((geo.index ? geo.index.count : geo.attributes.position.count) / 3) * (o.count ?? 1);
  }});

  return {
    three: window.__THREE_VERSION__ || 'see package.json',
    renderer: r.constructor.name,
    capabilities: {
      maxAnisotropy: r.capabilities.getMaxAnisotropy(),
      maxTextureSize: r.capabilities.maxTextures,
      pixelRatio: r.getPixelRatio(),
      size: [r.domElement.width, r.domElement.height],
    },
    toneMapping: r.toneMapping, toneMappingExposure: r.toneMappingExposure,
    outputColorSpace: r.outputColorSpace,
    shadowMap: { enabled: r.shadowMap.enabled, type: r.shadowMap.type },
    fog: sc.fog ? { type: sc.fog.type || sc.fog.constructor.name,
                    color: '#' + sc.fog.color.getHexString(), density: sc.fog.density } : null,
    environment: sc.environment ? 'PMREM from canvas sky' : 'none',
    environmentIntensity: sc.environmentIntensity,
    background: sc.background ? '#' + sc.background.getHexString() : null,
    lights, roadMeshes: meshes,
    sceneTotals: { meshes: totalMeshes, triangles: Math.round(totalTris) },
    info: { calls: r.info.render.calls, triangles: r.info.render.triangles,
            geometries: r.info.memory.geometries, textures: r.info.memory.textures,
            programs: r.info.programs?.length },
    quality: g.core.quality,
  };
})())`);

// ------------------------------------------------------------------- views
const place = async (x, z, yaw) => {
  await cdp.evaluate(`(()=>{const p=window.__game.physics;p.x=${x};p.z=${z};p.yaw=${yaw};
    p.vx=p.vz=0;p.vLong=p.vLat=0;p.yawRate=0;})()`);
  await sleep(800);
};
const freeCam = async (pos, look, fov) => {
  await cdp.evaluate(`(()=>{const g=window.__game,c=g.core.camera;g.freeCamera=true;
    c.fov=${fov};c.updateProjectionMatrix();
    c.position.set(${pos.join(',')});c.up.set(0,1,0);c.lookAt(${look.join(',')});})()`);
  await sleep(500);
};
const chaseCam = async () => {
  await cdp.evaluate('window.__game.freeCamera = false');
  await sleep(600);
};

const shots = {};
// 1. near ground, boulevard
await place(0, -150, 0);
await freeCam([3.2, 0.45, -143], [0, 0.1, -132], 48);
shots['01-near-ground'] = await cdp.screenshot(`${OUT}/01-near-ground.png`);
// 2. chase camera, boulevard
await chaseCam();
await place(0, -200, 0);
await cdp.key('down', KEYS.w); await sleep(4200);
shots['02-chase-boulevard'] = await cdp.screenshot(`${OUT}/02-chase-boulevard.png`);
await cdp.key('up', KEYS.w);
// 3. hood camera
await sleep(600);
await cdp.key('down', KEYS.c); await cdp.key('up', KEYS.c);
await place(0, -200, 0);
await cdp.key('down', KEYS.w); await sleep(3600);
shots['03-hood'] = await cdp.screenshot(`${OUT}/03-hood.png`);
await cdp.key('up', KEYS.w);
await cdp.key('down', KEYS.c); await cdp.key('up', KEYS.c);
// 4. under the overpass (stands in for the tunnel)
await place(122, 60, Math.PI);
await cdp.key('down', KEYS.w); await sleep(2600);
shots['04-underpass'] = await cdp.screenshot(`${OUT}/04-underpass.png`);
await cdp.key('up', KEYS.w);
// 5. the elevated structure, seen from the road below
await place(122, 5, Math.PI);
await freeCam([150, 3.0, 60], [122, 9.0, 28], 55);
shots['05-elevated'] = await cdp.screenshot(`${OUT}/05-elevated.png`);
// 6. top view, 30 m up
await place(0, -150, 0);
await freeCam([0, 30, -150], [0, 0, -148], 60);
shots['06-top'] = await cdp.screenshot(`${OUT}/06-top.png`);
await chaseCam();

// ------------------------------------------------- repeatable 200 km/h drive
await place(0, -290, 0);
// Not awaited here: the throttle has to go down while this is running.
const drive = cdp.evaluate(`new Promise((resolve) => {
  const g = window.__game, p = g.physics;
  const t0 = performance.now(); let frames = 0; let worst = 0; let last = t0;
  const samples = [];
  const tick = () => {
    const now = performance.now(); const dt = now - last; last = now;
    frames++; if (dt > worst) worst = dt;
    if (frames % 30 === 0) samples.push(+p.speedKmh.toFixed(0));
    if (now - t0 < 10000) requestAnimationFrame(tick);
    else resolve({ seconds: (now - t0) / 1000, frames, worstFrameMs: +worst.toFixed(1),
                   avgFps: +(frames / ((now - t0) / 1000)).toFixed(1), speedSamples: samples,
                   calls: g.core.renderer.info.render.calls,
                   triangles: g.core.renderer.info.render.triangles });
  };
  requestAnimationFrame(tick);
})`);
await cdp.key('down', KEYS.w);
await cdp.key('down', KEYS.shift);
const driveResult = await drive;
await cdp.key('up', KEYS.shift);
await cdp.key('up', KEYS.w);
shots['07-drive-end'] = await cdp.screenshot(`${OUT}/07-drive-end.png`);

const report = { capturedAt: new Date().toISOString(), inventory, drive: driveResult,
                 shots: Object.keys(shots), errors };
writeFileSync(`${OUT}/audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ drive: driveResult, errors: errors.slice(0, 5) }, null, 2));
console.log(`\nwrote ${OUT}/audit.json and ${Object.keys(shots).length} screenshots`);
cdp.close(); chrome.proc.kill();
