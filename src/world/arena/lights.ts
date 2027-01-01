import * as THREE from 'three';
import { smoothstep } from '../../util/math';
import type { Lamp, Lamps } from './kit';

/** Halos, light shafts, and the handful of real lights that follow the player from lamp to lamp. */

export interface Halo { x: number; y: number; z: number; color: THREE.Color; size: number }
export interface Shaft { from: THREE.Vector3; to: THREE.Vector3; radius: number; color: THREE.Color; level: number }

export class Glows {
  readonly halos: Halo[] = [];
  readonly shafts: Shaft[] = [];

  halo(x: number, y: number, z: number, color: THREE.ColorRepresentation, size: number, level = 1): void {
    this.halos.push({ x, y, z, color: new THREE.Color(color).multiplyScalar(level), size });
  }
  shaft(from: THREE.Vector3, to: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, level: number): void {
    this.shafts.push({ from, to, radius, color: new THREE.Color(color), level });
  }

  finish(): THREE.Object3D[] {
    const g = new THREE.BufferGeometry(), n = this.halos.length, at = new Float32Array(n * 3), rgb = new Float32Array(n * 3), size = new Float32Array(n);
    this.halos.forEach((h, i) => { at.set([h.x, h.y, h.z], i * 3); h.color.toArray(rgb, i * 3); size[i] = h.size; });
    g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.setAttribute('tint', new THREE.BufferAttribute(rgb, 3)); g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTall: { value: 900 } },
      vertexShader: `attribute vec3 tint; attribute float size; uniform float uTall; varying vec3 vTint;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.); float away = -view.z;
          // Lamps shine through the haze, and swell a little in it as they get further off.
          vTint = tint * exp(-pow(away * .0021, 2.)) * smoothstep(1.5, 7., away);
          gl_PointSize = min(size * (1. + away * .0028) * uTall * projectionMatrix[1][1] * .5 / away, 320.);
          gl_Position = projectionMatrix * view;
        }`,
      // Bright at the lamp and long in the tail, as light is in damp air.
      fragmentShader: `varying vec3 vTint;
        void main() { float r = min(1., length(gl_PointCoord - .5) * 2.), a = pow(1. - r, 2.) * (.35 + .65 / (1. + 40. * r * r)); gl_FragColor = vec4(vTint * a * 1.5, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    points.name = 'halos';
    points.frustumCulled = false;
    points.onBeforeRender = renderer => { (points.material as THREE.ShaderMaterial).uniforms.uTall.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height; };
    const cone = new THREE.CylinderGeometry(.06, 1, 1, 20, 1, true).translate(0, -.5, 0);
    const shafts = new THREE.InstancedMesh(cone, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `varying vec3 vN, vV, vTint; varying float vDown;
        void main() {
          vec4 view = modelViewMatrix * instanceMatrix * vec4(position, 1.); vDown = -position.y; vV = -view.xyz; vTint = instanceColor;
          vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vN = normalMatrix * (mat3(instanceMatrix) * (normal / (s * s)));
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `varying vec3 vN, vV, vTint; varying float vDown;
        void main() {
          float facing = abs(dot(normalize(vN), normalize(vV)));
          float a = pow(facing, 2.2) * pow(max(0., 1. - vDown), 1.35) * smoothstep(0., .03, vDown) * smoothstep(2., 14., length(vV)) * exp(-pow(length(vV) * .0030, 2.));
          gl_FragColor = vec4(vTint * a, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), Math.max(1, this.shafts.length));
    const down = new THREE.Vector3(0, -1, 0), q = new THREE.Quaternion(), d = new THREE.Vector3(), m = new THREE.Matrix4();
    this.shafts.forEach((s, i) => {
      d.subVectors(s.to, s.from); const long = d.length();
      shafts.setMatrixAt(i, m.compose(s.from, q.setFromUnitVectors(down, d.normalize()), new THREE.Vector3(s.radius, long, s.radius)));
      shafts.setColorAt(i, s.color.clone().multiplyScalar(s.level));
    });
    shafts.name = 'shafts';
    shafts.frustumCulled = false;
    shafts.renderOrder = 3;
    points.renderOrder = 4;
    return [points, shafts];
  }
}

/** The moon with its shadow, and a few lamps that are really lit: the ones nearest the player. */
export class NearLights {
  readonly group = new THREE.Group();
  private readonly moon = new THREE.DirectionalLight(0x9db6e6, .42);
  private readonly sky = new THREE.HemisphereLight(0x5f7fc4, 0x2a1c10, .55);
  private readonly lights = Array.from({ length: 4 }, () => new THREE.PointLight(0xffa95c, 0, 30, 2));
  private readonly real: Lamp[];
  private readonly nearest: { lamp: Lamp; d: number }[] = [];

  constructor(lamps: Lamps) {
    this.group.name = 'near_lights';
    this.real = lamps.list.filter(l => l.real);
    const { moon } = this;
    moon.castShadow = true;
    Object.assign(moon.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: .5, far: 60 });
    moon.shadow.camera.updateProjectionMatrix();
    moon.shadow.normalBias = .028;
    moon.shadow.mapSize.set(1024, 1024);
    // The glow of a whole city, off the low cloud.
    this.group.add(moon, moon.target, ...this.lights, this.sky);
  }

  /** `inside` is how far under the roof of the garage the player is, where neither moon nor sky can reach. */
  update(at: THREE.Vector3, inside = 0): void {
    this.moon.intensity = .42 * (1 - .92 * inside);
    this.sky.intensity = .55 * (1 - .8 * inside);
    this.moon.target.position.copy(at);
    this.moon.position.set(at.x - 14, at.y + 27, at.z + 11);
    const near = this.nearest;
    near.length = 0;
    for (const lamp of this.real) {
      const d = Math.hypot(lamp.x - at.x, lamp.y - at.y, lamp.z - at.z);
      if (d > 34) continue;
      let i = near.length;
      while (i > 0 && near[i - 1].d > d) i--;
      if (i < this.lights.length) { near.splice(i, 0, { lamp, d }); near.length = Math.min(near.length, this.lights.length); }
    }
    this.lights.forEach((light, i) => {
      const n = near[i];
      if (!n) { light.intensity = 0; return; }
      light.position.set(n.lamp.x, n.lamp.y - .2, n.lamp.z);
      light.color.copy(n.lamp.color);
      // Gone before another lamp could take its place, so that none of them ever pops.
      const last = near.length === this.lights.length ? near[this.lights.length - 1].d : 34;
      light.intensity = n.lamp.power * .55 * (1 - smoothstep(.62, 1, n.d / Math.min(34, Math.max(last, 12))));
    });
  }
}
