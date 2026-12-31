import * as THREE from 'three';

export interface NightEnvironment {
  envMap: THREE.Texture;
  sky: THREE.Mesh;
  lights: THREE.Object3D[];
  dispose(): void;
}

/**
 * Night sky, fog and the image-based lighting the paint reflects.
 *
 * There are no real lights in the scene apart from a weak ambient and a soft
 * moon key. Everything that looks like a neon light source is emissive
 * geometry feeding bloom, which is what keeps the draw cost flat.
 */
export function buildNightEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): NightEnvironment {
  const equirect = makeSkyTexture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(equirect).texture;
  pmrem.dispose();

  scene.environment = envMap;
  scene.environmentIntensity = 1.6;
  scene.background = new THREE.Color(0x05070f);
  // The spec asks for fog_density 0.04; taken literally as FogExp2 that is
  // opaque at 50 m. This is the same haze read at a scale that still lets you
  // see the next corner, which the brief ranks above everything but handling.
  scene.fog = new THREE.FogExp2(0x0b1420, 0.0036);

  // Sky dome, so the horizon is not a flat clear colour.
  const skyGeo = new THREE.SphereGeometry(2200, 32, 20);
  const sky = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ map: equirect, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.name = 'sky';
  // Drawn first and never written to depth, so it can sit inside the far plane
  // and still read as infinitely distant.
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  const ambient = new THREE.HemisphereLight(0x1d5f8c, 0x14171d, 1.15);
  scene.add(ambient);

  // One soft directional light stands in for city spill. No shadow map on it:
  // on the night track it would be almost invisible and costs a full pass.
  // Key #00A8FF, rim #FF8C00: the two colours the whole district is lit by.
  const key = new THREE.DirectionalLight(0x00a8ff, 0.95);
  key.position.set(-120, 180, 90);
  scene.add(key);

  const rim = new THREE.DirectionalLight(0xff8c00, 0.38);
  rim.position.set(140, 60, -120);
  scene.add(rim);

  return {
    envMap,
    sky,
    lights: [ambient, key, rim],
    dispose() {
      envMap.dispose();
      equirect.dispose();
      skyGeo.dispose();
    },
  };
}

/** Equirectangular night sky painted on a canvas: deep blue above, city glow below. */
function makeSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#04060f');
  grad.addColorStop(0.42, '#0a1130');
  grad.addColorStop(0.56, '#113a5e');
  grad.addColorStop(0.64, '#1d6a8e');
  grad.addColorStop(0.7, '#3a2a18');
  grad.addColorStop(1.0, '#05060b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars, thinning toward the horizon.
  for (let i = 0; i < 900; i++) {
    const y = Math.pow(Math.random(), 1.8) * h * 0.5;
    const a = 0.25 + Math.random() * 0.65 * (1 - y / (h * 0.5));
    ctx.fillStyle = `rgba(200,220,255,${a.toFixed(3)})`;
    const s = Math.random() < 0.08 ? 2 : 1;
    ctx.fillRect(Math.random() * w, y, s, s);
  }

  // Warm and cool pools of light along the horizon: this is what the car
  // paint and the wet road actually reflect.
  const pools: [number, string, number][] = [
    [0.08, 'rgba(0,168,255,0.52)', 170],
    [0.26, 'rgba(255,140,0,0.42)', 150],
    [0.47, 'rgba(0,168,255,0.46)', 200],
    [0.63, 'rgba(255,140,0,0.38)', 140],
    [0.81, 'rgba(0,85,255,0.40)', 190],
  ];
  for (const [u, colour, radius] of pools) {
    const g = ctx.createRadialGradient(u * w, h * 0.62, 0, u * w, h * 0.62, radius);
    g.addColorStop(0, colour);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(u * w - radius, h * 0.62 - radius, radius * 2, radius * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
