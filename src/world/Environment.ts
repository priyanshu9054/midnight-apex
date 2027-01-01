import * as THREE from 'three';
import { lampless } from '../core/passes';
import { liveReflection } from '../car/CarModel';

export interface NightEnvironment {
  envMap: THREE.Texture;
  sky: THREE.Mesh;
  lights: THREE.Object3D[];
  dispose(): void;
}

/** The sky and broad fill lights are shared by the circuit and the city. */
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
  scene.environmentIntensity = .85;
  scene.background = new THREE.Color(0x05070f);
  scene.fog = new THREE.FogExp2(0x0b0e1a, 0.0056);

  // Sky dome, so the horizon is not a flat clear colour.
  const skyGeo = new THREE.SphereGeometry(2200, 32, 20);
  const sky = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ map: equirect, side: THREE.BackSide, fog: false, depthWrite: false, color: 0x8c8c94 }),
  );
  sky.name = 'sky';
  // Drawn first and never written to depth, so it can sit inside the far plane
  // and still read as infinitely distant.
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  const ambient = new THREE.HemisphereLight(0x6a7894, 0x2a2422, 0.26);
  scene.add(ambient);

  const key = new THREE.DirectionalLight(0x7f9ce0, 0.20);
  key.position.set(-120, 180, 90);
  scene.add(key);

  return {
    envMap,
    sky,
    lights: [ambient, key],
    dispose() {
      envMap.dispose();
      equirect.dispose();
      skyGeo.dispose();
    },
  };
}

/**
 * What nearby surfaces reflect. Two kinds:
 *  - baked: the real street captured once from a few spots around the lap, used
 *    by every material and swapped as the player moves between districts;
 *  - live: a small cube refreshed one face per frame from the player's car, so
 *    lamps, signs and rivals slide across the bodywork as you drive.
 */
export class Reflections {
  private readonly baked: { at: THREE.Vector3; map: THREE.Texture }[] = [];
  private readonly target = new THREE.WebGLCubeRenderTarget(160, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  private readonly cube: THREE.CubeCamera;
  /** Stands in while the probe is being drawn, since a texture cannot be read and written at once. */
  private readonly blank = new THREE.WebGLCubeRenderTarget(1, { type: THREE.HalfFloatType });
  private face = 0;
  private filled = 0;
  private current = -1;
  enabled = true;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, reach = 420) {
    this.cube = new THREE.CubeCamera(.6, reach, this.target);
    // Only scenery marked as worth reflecting, the same set the wet road uses.
    this.cube.layers.set(1);
    this.cube.children.forEach(camera => camera.layers.set(1));
    scene.add(this.cube);
    liveReflection.uProbe.value = this.target.texture;
  }

  /** Capture the finished street. `hide` lists moving things that must not be baked in. */
  bake(spots: THREE.Vector3[], hide: THREE.Object3D[]): void {
    const shown = hide.map(o => o.visible);
    hide.forEach(o => { o.visible = false; });
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const tone = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;
    for (const at of spots) this.baked.push({ at, map: pmrem.fromScene(this.scene, .012, .5, 900, { position: at }).texture });
    this.renderer.toneMapping = tone;
    pmrem.dispose();
    hide.forEach((o, i) => { o.visible = shown[i]; });
  }

  update(position: THREE.Vector3, dt: number): void {
    let best = 0;
    this.baked.forEach((b, i) => { if (b.at.distanceToSquared(position) < this.baked[best].at.distanceToSquared(position)) best = i; });
    if (this.baked.length && best !== this.current) {
      this.current = best;
      this.scene.environment = this.baked[best].map;
      this.scene.environmentIntensity = 1;
    }
    if (!this.enabled) { liveReflection.uProbeMix.value = 0; return; }

    this.cube.position.set(position.x, position.y + .95, position.z);
    if (this.cube.coordinateSystem !== this.renderer.coordinateSystem) {
      this.cube.coordinateSystem = this.renderer.coordinateSystem;
      this.cube.updateCoordinateSystem();
    }
    this.cube.updateMatrixWorld();
    const before = this.renderer.getRenderTarget(), shadows = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    const mix = liveReflection.uProbeMix.value;
    liveReflection.uProbe.value = this.blank.texture;
    liveReflection.uProbeMix.value = 0;
    // The first cycle fills the whole cube so nothing flashes black.
    const count = this.filled < 6 ? 6 : 1;
    lampless(this.scene, () => {
      for (let n = 0; n < count; n++) {
        this.target.texture.generateMipmaps = this.face === 5;
        this.renderer.setRenderTarget(this.target, this.face);
        this.renderer.render(this.scene, this.cube.children[this.face] as THREE.PerspectiveCamera);
        this.face = (this.face + 1) % 6;
        this.filled++;
      }
    });
    this.renderer.setRenderTarget(before);
    this.renderer.shadowMap.autoUpdate = shadows;
    liveReflection.uProbe.value = this.target.texture;
    liveReflection.uProbeMix.value = Math.min(1, mix + dt * 2);
  }
}

/** Equirectangular night sky painted on a canvas: near black above, city glow and low cloud at the horizon. */
function makeSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#02030a');
  grad.addColorStop(0.34, '#050917');
  grad.addColorStop(0.46, '#0e1630');
  grad.addColorStop(0.50, '#232849');
  grad.addColorStop(0.54, '#1b1626');
  grad.addColorStop(1.0, '#040509');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars, thinning toward the horizon.
  for (let i = 0; i < 500; i++) {
    const y = Math.pow(Math.random(), 1.5) * h * 0.42;
    const a = 0.06 + Math.random() * 0.22 * (1 - y / (h * 0.45));
    ctx.fillStyle = `rgba(200,220,255,${a.toFixed(3)})`;
    const s = Math.random() < 0.08 ? 1 : 0.6;
    ctx.fillRect(Math.random() * w, y, s, s);
  }

  // Low cloud lit from beneath by the city.
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * w, y = h * (.33 + Math.random() * .16), r = 40 + Math.random() * 120;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, ['rgba(74,62,96,.10)', 'rgba(44,62,112,.10)', 'rgba(110,64,52,.08)'][i % 3]);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.save(); ctx.translate(0, y * .72); ctx.scale(1, .28); ctx.translate(0, 0); ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore();
  }

  // Warm and cool pools of light along the horizon.
  const pools: [number, string, number][] = [
    [0.08, 'rgba(36,96,220,0.34)', 150],
    [0.26, 'rgba(255,140,40,0.30)', 130],
    [0.47, 'rgba(120,60,200,0.28)', 170],
    [0.63, 'rgba(255,120,40,0.26)', 130],
    [0.81, 'rgba(20,90,230,0.32)', 170],
  ];
  for (const [u, colour, radius] of pools) {
    const g = ctx.createRadialGradient(u * w, h * 0.52, 0, u * w, h * 0.52, radius);
    g.addColorStop(0, colour);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(u * w - radius, h * 0.52 - radius, radius * 2, radius * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
