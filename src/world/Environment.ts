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
  scene.fog = new THREE.FogExp2(0x0a0e1c, 0.0022);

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

  const ambient = new THREE.HemisphereLight(0x3a5ba8, 0x191c24, 1.25);
  scene.add(ambient);

  // One soft directional light stands in for city spill. No shadow map on it:
  // on the night track it would be almost invisible and costs a full pass.
  const key = new THREE.DirectionalLight(0x7f94ff, 0.8);
  key.position.set(-120, 180, 90);
  scene.add(key);

  const rim = new THREE.DirectionalLight(0xff4fa6, 0.22);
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
  grad.addColorStop(0.56, '#1d2a5e');
  grad.addColorStop(0.64, '#5b3a7a');
  grad.addColorStop(0.7, '#2a1430');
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
    [0.08, 'rgba(255,90,170,0.5)', 150],
    [0.26, 'rgba(60,220,255,0.45)', 190],
    [0.47, 'rgba(255,150,60,0.4)', 130],
    [0.63, 'rgba(90,120,255,0.42)', 210],
    [0.81, 'rgba(255,70,140,0.38)', 160],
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
