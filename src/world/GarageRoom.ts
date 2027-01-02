import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { RendererCore } from '../core/Renderer';
import { CarEffects } from '../car/CarEffects';
import { dimHeadlights, type CarModel } from '../car/CarModel';
import { NEON } from '../car/garage';
import { roadGrit } from './roadkit';
import { damp } from '../util/math';

/** The track seen through the open shutter, and the light it throws in. */
export interface Outlook { picture: string; light: number; level: number; picture_level: number }

const WIDE = 6.4, BACK = -5.5, FRONT = 8, TALL = 3.5, DOOR = { half: 3.7, top: 2.75 };
const EYE = new THREE.Vector3(0, 1.05, 7.7);
/** Everything in this layer shows in the polished floor. */
const MIRRORED = 1;
const JP = '"Hiragino Kaku Gothic ProN","Hiragino Sans","Noto Sans CJK JP","Yu Gothic",sans-serif';
const still = { speed: 0, nitro: 0, impact: 0, chase: false };
const parked = { brake: 0, backfire: 0, nitro: 0, reverse: false, speed: 0 };

function drawn(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Painted block wall: dark above, a worn orange band, darker still where tyres get leaned on it. */
const wallTexture = (metres: number) => drawn(Math.round(metres * 128), 448, g => {
  const W = g.canvas.width, H = 448;
  g.fillStyle = '#5b6068'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#343942'; g.fillRect(0, H * .62, W, H * .38);
  g.fillStyle = '#d9571c'; g.fillRect(0, H * .595, W, H * .03);
  for (let i = 0; i < W * 3; i++) { g.fillStyle = `rgba(${Math.random() > .5 ? '255,255,255' : '0,0,0'},.035)`; g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 9, 1 + Math.random() * 3); }
  g.strokeStyle = 'rgba(8,10,14,.38)'; g.lineWidth = 2;
  for (let row = 0, y = 0; y < H; y += 28, row++) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    for (let x = row % 2 ? 28 : 0; x < W; x += 56) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 28); g.stroke(); }
  }
  const grime = g.createLinearGradient(0, H * .7, 0, H); grime.addColorStop(0, 'rgba(5,6,9,0)'); grime.addColorStop(1, 'rgba(5,6,9,.62)');
  g.fillStyle = grime; g.fillRect(0, 0, W, H);
});

/**
 * The workshop behind the garage screen. One car stands on a turntable under
 * honeycomb lights, with the chosen track outside the open shutter. It borrows
 * the game's renderer and scene and leaves both empty behind it.
 */
export class GarageRoom {
  private readonly group = new THREE.Group();
  private readonly stand = new THREE.Group();
  private readonly studio = new THREE.Scene();
  private readonly studioEye = new THREE.PerspectiveCamera(15, 2, .5, 60);
  private readonly trash: { dispose(): void }[] = [];
  private readonly floor: Reflector;
  private env?: THREE.Texture;
  private car?: { model: CarModel; effects: CarEffects };
  private from = new THREE.Color();
  private readonly to = new THREE.Color();
  private tint = 1;
  private frame = 0;
  private last = 0;
  private time = 0;
  /** Which way the car faces, how fast the player has spun it, and how far the idle sway has faded in. */
  private yaw = -.62;
  private spin = 0;
  private sway = 1;
  private held = false;
  private drop = 0;
  private dropSpeed = 0;
  private dim = 1;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly before: { fov: number; night: number; exposure: number; intensity: number };
  /** Share of the screen to the right and at the foot that the controls cover. */
  private cover = { right: 0, foot: 0 };

  constructor(private readonly core: RendererCore, outlook: Outlook) {
    const { scene, camera } = core;
    this.before = { fov: camera.fov, night: core.night, exposure: core.renderer.toneMappingExposure, intensity: scene.environmentIntensity };
    scene.add(this.group);
    this.group.add(this.stand);
    core.night = .55;
    dimHeadlights(true);
    scene.background = new THREE.Color(0x05060a);
    scene.fog = null;
    this.floor = this.build(outlook);
  }

  private keep<T extends { dispose(): void }>(thing: T): T { this.trash.push(thing); return thing; }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, turn = 0): THREE.Mesh {
    const mesh = new THREE.Mesh(this.keep(geometry), this.keep(material));
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    mesh.layers.enable(MIRRORED);
    this.group.add(mesh);
    return mesh;
  }

  private build(outlook: Outlook): Reflector {
    const painted = (map: THREE.Texture, rough = .85) => new THREE.MeshStandardMaterial({ map: this.keep(map), roughness: rough });
    const plain = (color: number, rough = .6, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    const light = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });

    // ---- shell
    const side = WIDE - DOOR.half;
    for (const s of [-1, 1]) {
      this.add(new THREE.PlaneGeometry(side, TALL), painted(wallTexture(side)), s * (DOOR.half + side / 2), TALL / 2, BACK);
      this.add(new THREE.BoxGeometry(.16, DOOR.top, .3), plain(0x20242b, .5, .6), s * (DOOR.half + .04), DOOR.top / 2, BACK);
      this.add(new THREE.PlaneGeometry(FRONT - BACK, TALL), painted(wallTexture(FRONT - BACK)), s * WIDE, TALL / 2, (FRONT + BACK) / 2, -s * Math.PI / 2);
    }
    this.add(new THREE.PlaneGeometry(DOOR.half * 2, TALL - DOOR.top), plain(0x23272e), 0, (TALL + DOOR.top) / 2, BACK);
    this.add(new THREE.PlaneGeometry(WIDE * 2, TALL), plain(0x15171c), 0, TALL / 2, FRONT, Math.PI);
    this.add(new THREE.PlaneGeometry(WIDE * 2, FRONT - BACK).rotateX(Math.PI / 2), plain(0x121419, .9), 0, TALL, (FRONT + BACK) / 2);
    // The shutter, rolled most of the way up.
    const slats = drawn(64, 256, g => { for (let y = 0; y < 256; y += 16) { const f = g.createLinearGradient(0, y, 0, y + 16); f.addColorStop(0, '#3a3f48'); f.addColorStop(.35, '#a9b0ba'); f.addColorStop(.8, '#5d646e'); f.addColorStop(1, '#14161b'); g.fillStyle = f; g.fillRect(0, y, 64, 16); } });
    this.add(new THREE.PlaneGeometry(DOOR.half * 2, .42), painted(slats, .45), 0, DOOR.top - .2, BACK + .06);
    this.add(new THREE.CylinderGeometry(.19, .19, DOOR.half * 2 + .3, 20).rotateZ(Math.PI / 2), plain(0x474d56, .4, .7), 0, DOOR.top + .14, BACK + .16);

    // ---- outside
    const view = this.keep(new THREE.TextureLoader().load(outlook.picture));
    view.colorSpace = THREE.SRGBColorSpace;
    const scenery = new THREE.ShaderMaterial({
      uniforms: { map: { value: view }, level: { value: outlook.picture_level } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      // Slightly out of focus, like anything beyond the car; the curve undoes the film look it was taken with.
      fragmentShader: `uniform sampler2D map; uniform float level; varying vec2 vUv;
        void main() { vec3 c = texture2D(map, vUv, 1.6).rgb; gl_FragColor = vec4(c / (1.22 - c) * level, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.add(new THREE.PlaneGeometry(13.6, 7.18), scenery, 0, EYE.y + .045 * 7.18, BACK - 6);

    // ---- honeycomb of light tubes
    const edges = new Map<string, [number, number, number]>(), size = .98, half = Math.sqrt(3) / 2 * size;
    for (let row = 0; row < 7; row++) for (let col = -3; col <= 3; col++) {
      const cx = (col + (row % 2 ? .5 : 0)) * half * 2, cz = BACK + 1.15 + row * size * 1.5;
      if (Math.abs(cx) > 4.9) continue;
      for (let k = 0; k < 6; k++) {
        const a = (k + .5) * Math.PI / 3, x = cx + Math.cos(a) * half, z = cz + Math.sin(a) * half;
        edges.set(`${x.toFixed(1)},${z.toFixed(1)}`, [x, z, -a + Math.PI / 2]);
      }
    }
    const tubes = new THREE.InstancedMesh(this.keep(new THREE.BoxGeometry(size - .09, .035, .05)), this.keep(light(5.4, 6.1, 7)), edges.size);
    const place = new THREE.Object3D();
    [...edges.values()].forEach(([x, z, turn], i) => { place.position.set(x, TALL - .1, z); place.rotation.y = turn; place.updateMatrix(); tubes.setMatrixAt(i, place.matrix); });
    tubes.layers.enable(MIRRORED);
    this.group.add(tubes);
    // A soft box behind the camera, only ever seen as the shine along the car's nose.
    this.add(new THREE.PlaneGeometry(6.5, .9), light(1.9, 1.75, 1.6), 0, 2.5, FRONT - .05, Math.PI);

    // ---- things left about
    const chest = drawn(256, 192, g => {
      g.fillStyle = '#b3161d'; g.fillRect(0, 0, 256, 192);
      for (let i = 0; i < 5; i++) { const y = 12 + i * 35; g.fillStyle = '#00000038'; g.fillRect(8, y, 240, 30); g.fillStyle = '#cf2028'; g.fillRect(10, y, 236, 27); g.fillStyle = '#c9ced6'; g.fillRect(40, y + 5, 176, 5); }
    });
    this.add(new THREE.BoxGeometry(1.5, .95, .6), painted(chest, .32), -5.15, .6, BACK + .5, .05);
    this.add(new THREE.BoxGeometry(1.54, .06, .64), plain(0x16181d, .4), -5.15, 1.1, BACK + .5, .05);
    this.add(new THREE.BoxGeometry(.46, .2, .3), plain(0xd8a319, .5), -5.5, 1.23, BACK + .5, .3);
    const tyre = [[.2, -.11], [.3, -.12], [.335, -.08], [.34, .08], [.3, .12], [.2, .11]].map(([x, y]) => new THREE.Vector2(x, y));
    for (const [x, z, n] of [[4.55, BACK + .5, 4], [5.45, BACK + .75, 3]]) for (let i = 0; i < n; i++) this.add(new THREE.LatheGeometry(tyre, 28), plain(0x17181b, .8), x + .02 * (i % 2), .12 + i * .235, z);
    const neon = (text: string, x: number, y: number, w: number, h: number, colour: string, font: string, level: number, turn = 0, at = BACK + .05) => {
      const sign = drawn(512, Math.round(512 * h / w), g => {
        g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        const mid = g.canvas.height / 2;
        g.shadowColor = colour; g.shadowBlur = 22; g.strokeStyle = colour; g.lineWidth = 9; g.strokeText(text, 256, mid, 390); g.strokeText(text, 256, mid, 390);
        g.shadowBlur = 0; g.strokeStyle = '#fff'; g.lineWidth = 3.5; g.strokeText(text, 256, mid, 390);
      });
      const material = new THREE.MeshBasicMaterial({ map: this.keep(sign), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(level, level, level) });
      this.add(new THREE.PlaneGeometry(w, h), material, x, y, at, turn);
    };
    neon('整備', -4.95, 1.92, 1.6, .88, '#ff2f86', `900 170px ${JP}`, 2.2);
    neon('APEX', 5.05, 2.3, 2.3, .95, '#ff6a1c', 'italic 900 128px "Arial Black","Helvetica Neue",sans-serif', 2.2);

    // ---- lamps
    const sky = new THREE.HemisphereLight(0xdfe9ff, 0x3a3630, 1.1);
    const front = new THREE.DirectionalLight(0xfff1e2, .9); front.position.set(3, 4, 7);
    const door = new THREE.DirectionalLight(outlook.light, outlook.level); door.position.set(-1.5, 2.2, -8);
    this.group.add(sky, front, front.target, door, door.target);
    this.studio.add(sky.clone(), front.clone());
    this.studio.background = new THREE.Color(0x0c1120);

    return this.pave(outlook);
  }

  /** Sealed concrete with a steel-edged turntable, mirroring whatever stands on it. */
  private pave(outlook: Outlook): Reflector {
    const width = Math.max(512, this.core.settings.mirror);
    const floor = new Reflector(this.keep(new THREE.PlaneGeometry(WIDE * 2, FRONT - BACK)), {
      textureWidth: width, textureHeight: Math.round(width * .6), multisample: 0, clipBias: .0002,
      shader: {
        uniforms: { tDiffuse: { value: null }, textureMatrix: { value: null }, color: { value: null }, grit: { value: null }, spill: { value: null } },
        vertexShader: `uniform mat4 textureMatrix; varying vec4 projected; varying vec3 world;
          void main() { projected = textureMatrix * vec4(position, 1.); vec4 at = modelMatrix * vec4(position, 1.); world = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }`,
        fragmentShader: `uniform sampler2D tDiffuse, grit; uniform vec3 spill; varying vec4 projected; varying vec3 world;
          float line(float d, float w) { float s = fwidth(d); return 1. - smoothstep(w, w + s * 1.5, abs(d)); }
          void main() {
            vec2 p = world.xz;
            float cloud = texture2D(grit, p * .0105).r * .5 + texture2D(grit, p * .031 + .3).r * .3 + texture2D(grit, p * .11).r * .2;
            float fine = texture2D(grit, p * .9).r;
            float r = length(p), plate = 1. - smoothstep(2.66, 2.68, r);
            vec3 stone = mix(vec3(.050, .053, .060), vec3(.105, .108, .115), cloud) * (.86 + .28 * fine);
            stone = mix(stone, vec3(.040, .043, .050) * (.9 + .2 * fine), plate);
            float joint = max(line(mod(p.x + 1.6, 3.2) - 1.6, .008), line(mod(p.y + .4, 3.2) - 1.6, .008)) * (1. - plate);
            stone *= 1. - .65 * joint;
            stone += vec3(.30, .31, .33) * line(r - 2.72, .022);
            stone = mix(stone, vec3(.55, .17, .03), .8 * (line(abs(p.x) - 3.25, .05) * step(abs(p.y), 4.4)));
            // Honeycomb overhead, daylight or neon from the door.
            vec3 lit = vec3(.95, 1., 1.08) * (.25 + .9 * exp(-dot(p, p) * .045)) + spill * exp((${BACK.toFixed(1)} - p.y) * .42) * (1. - smoothstep(3., 5.5, abs(p.x)));
            vec2 uv = projected.xy / projected.w;
            float blur = mix(.026, .011, plate) * (.7 + .8 * cloud);
            // An even dither hides the steps between samples without looking like grain.
            float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
            vec3 seen = vec3(0.); float total = 0.;
            for (int i = 0; i < 14; i++) {
              float t = (float(i) + jitter) / 7. - 1., w = exp(-t * t * 2.);
              seen += min(texture2D(tDiffuse, uv + vec2(t * .25 * sin(float(i) * 2.4), t) * blur).rgb, vec3(2.2)) * w; total += w;
            }
            float facing = clamp(normalize(cameraPosition - world).y, 0., 1.);
            float shine = (.05 + .95 * pow(1. - facing, 4.5)) * mix(.55, .85, plate) * (1. - .7 * joint);
            gl_FragColor = vec4(stone * lit * 1.5 + seen / total * shine, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      },
    });
    const uniforms = (floor.material as THREE.ShaderMaterial).uniforms;
    uniforms.grit.value = roadGrit();
    uniforms.spill.value = new THREE.Color(outlook.light).multiplyScalar(outlook.level * .9);
    const draw = floor.onBeforeRender;
    floor.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      floor.getReflectionCamera(camera).layers.set(MIRRORED);
      draw.call(floor, renderer, scene, camera, geometry, material, group);
    };
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = (FRONT + BACK) / 2;
    this.group.add(floor);
    return floor;
  }

  /** Photograph the empty room for the paint to reflect. Call once the view outside has loaded. */
  private light(): void {
    const { renderer, scene } = this.core;
    const maker = new THREE.PMREMGenerator(renderer);
    const stand = new THREE.Mesh(new THREE.PlaneGeometry(WIDE * 2, FRONT - BACK).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x24262b }));
    stand.position.z = (FRONT + BACK) / 2;
    this.group.add(stand);
    this.floor.visible = this.stand.visible = false;
    this.env?.dispose();
    this.env = maker.fromScene(scene, .008, .1, 60, { position: new THREE.Vector3(0, .8, 0) }).texture;
    this.floor.visible = this.stand.visible = true;
    this.group.remove(stand);
    stand.geometry.dispose(); stand.material.dispose();
    maker.dispose();
    scene.environment = this.studio.environment = this.env;
    scene.environmentIntensity = this.studio.environmentIntensity = 1.05;
  }

  async open(picture: string): Promise<void> {
    await new Promise<void>(done => { const image = new Image(); image.onload = image.onerror = () => done(); image.src = picture; });
    // The texture loader shares the browser's cached copy; give it its turn to hand it over.
    await new Promise(done => setTimeout(done, 30));
    this.light();
    this.arrange(this.cover.right, this.cover.foot);
    addEventListener('resize', this.onResize);
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Put a car on the turntable. `fresh` is a different car, otherwise the same one newly painted. */
  show(model: CarModel, fresh: boolean): void {
    const old = this.car;
    if (old) { this.stand.remove(old.model.group); old.effects.dispose(); }
    model.setLevel(0);
    model.setWheel(0, -.42, .3, 0); model.setWheel(1, -.42, .3, 0);
    model.setWheel(2, 0, .9, 0); model.setWheel(3, 0, .2, 0);
    this.to.copy(model.paint.color);
    if (old && !fresh) { this.from.copy(old.model.paint.color); model.paint.color.copy(this.from); this.tint = 0; } else this.tint = 1;
    this.car = { model, effects: new CarEffects(model, NEON[model.template.id] ?? 0x00a8ff, 0, 1.5) };
    this.stand.add(model.group);
    if (old && fresh && !this.calm) { this.dim = .12; this.drop = .05; this.dropSpeed = 0; }
  }

  /** A small picture of a car, side on, for its button. */
  portrait(model: CarModel, canvas: HTMLCanvasElement): void {
    const { renderer } = this.core, ratio = renderer.getPixelRatio();
    const size = renderer.getSize(new THREE.Vector2());
    const w = Math.min(canvas.width, renderer.domElement.width), h = Math.min(canvas.height, renderer.domElement.height);
    const home = model.group.parent, turn = model.group.rotation.y, tint = model.paint.color.clone();
    if (this.car?.model === model) model.paint.color.copy(this.to);
    this.studio.add(model.group);
    this.car?.effects.hide(true);
    model.group.rotation.y = -1.12;
    this.studioEye.aspect = w / h;
    this.studioEye.position.set(0, 1.5, 17); this.studioEye.lookAt(0, .6, 0);
    this.studioEye.fov = 2 * Math.atan(2.62 / 17 / this.studioEye.aspect) * 180 / Math.PI;
    this.studioEye.updateProjectionMatrix();
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, w / ratio, h / ratio);
    renderer.render(this.studio, this.studioEye);
    const g = canvas.getContext('2d')!;
    g.drawImage(renderer.domElement, 0, renderer.domElement.height - h, w, h, 0, 0, canvas.width, canvas.height);
    renderer.setViewport(0, 0, size.x, size.y);
    this.car?.effects.hide(false);
    model.group.rotation.y = turn;
    model.paint.color.copy(tint);
    if (home) home.add(model.group); else this.studio.remove(model.group);
  }

  /** Keep the car clear of the controls: what share of the screen they take on the right and at the foot. */
  arrange(right: number, foot: number): void {
    this.cover = { right, foot };
    const { camera } = this.core, w = innerWidth, h = innerHeight;
    // Wide enough for the whole car in the part of the screen that is left.
    const free = (1 - right) * w, across = 2 * Math.atan(3.0 / EYE.z * w / free) * 180 / Math.PI;
    const fov = 2 * Math.atan(Math.tan(across * Math.PI / 360) * h / w) * 180 / Math.PI;
    camera.fov = THREE.MathUtils.clamp(fov, 30, 82);
    camera.aspect = w / h;
    camera.position.copy(EYE);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, .74, 0);
    camera.setViewOffset(w, h, right * w * .36, foot * h / 2, w, h);
    camera.updateProjectionMatrix();
  }

  private readonly onResize = () => this.arrange(this.cover.right, this.cover.foot);

  /** Turn the car by hand, in radians. */
  turn(by: number): void { this.yaw += by; this.spin = by * 60; this.held = true; this.sway = 0; }
  release(): void { this.held = false; }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(Math.max((now - this.last) / 1000, 0), .1);
    this.last = now;
    this.time += dt;
    if (!this.held) { this.yaw += this.spin * dt; this.spin = damp(this.spin, 0, 2.6, dt); }
    if (!this.calm) this.sway = damp(this.sway, this.held || Math.abs(this.spin) > .05 ? 0 : 1, .6, dt);
    this.stand.rotation.y = this.yaw + (this.calm ? 0 : Math.sin(this.time * .42) * .10 * this.sway);
    if (this.car) {
      const { model, effects } = this.car;
      if (this.tint < 1) { this.tint = Math.min(1, this.tint + dt * 3.6); model.paint.color.lerpColors(this.from, this.to, this.tint); }
      // A new car settles on its springs.
      this.dropSpeed += (-this.drop * 190 - this.dropSpeed * 11) * dt;
      this.drop += this.dropSpeed * dt;
      model.body.position.y = this.drop;
      effects.update(dt, parked, true);
    }
    this.dim = damp(this.dim, 1, 7, dt);
    this.core.renderer.toneMappingExposure = this.before.exposure * this.dim;
    this.core.render(dt, still);
  };

  dispose(): void {
    cancelAnimationFrame(this.frame);
    dimHeadlights(false);
    removeEventListener('resize', this.onResize);
    const { scene, camera, renderer } = this.core;
    this.car?.effects.dispose();
    scene.remove(this.group);
    this.trash.forEach(t => t.dispose());
    this.floor.dispose();
    this.env?.dispose();
    scene.environment = null;
    scene.background = null;
    scene.environmentIntensity = this.before.intensity;
    renderer.toneMappingExposure = this.before.exposure;
    this.core.night = this.before.night;
    camera.clearViewOffset();
    camera.fov = this.before.fov;
    camera.updateProjectionMatrix();
  }
}
