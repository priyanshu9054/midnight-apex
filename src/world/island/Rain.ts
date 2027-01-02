import * as THREE from 'three';
import { air } from './air';
import { dice } from './dice';
import { ROOFS_GLSL, roofs } from '../roofs';

/** Falling rain: streaks in a box that travels with the camera, slanted by the speed you drive at. */
export class Rain {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly before = new THREE.Vector3();
  private readonly drift = new THREE.Vector3();
  private time = 0;

  constructor(count = 3600, colour = new THREE.Color(.62, .69, .75)) {
    const rng = dice(33), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rng), 4));
    g.instanceCount = count;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: air.uTime, uEye: air.uEye, uDrift: { value: this.drift }, uAmount: { value: 0 }, uColour: { value: colour }, ...roofs },
      vertexShader: `
        attribute vec4 seed; uniform float uTime, uAmount; uniform vec3 uEye, uDrift; varying float vFade; varying vec2 q;
        ${ROOFS_GLSL}
        void main() {
          vec3 box = vec3(34., 17., 34.);
          float fall = 15. + 5. * seed.w;
          vec3 p = seed.xyz * box; p.y -= uTime * fall; p.x += uTime * 2.2;
          p = uEye + mod(p - uEye + .5 * box, box) - .5 * box;
          // A drop is drawn along the path it takes across the view while the shutter is open.
          vec3 path = (vec3(2.2, -fall, 0.) - uDrift) * .024;
          vec4 a = viewMatrix * vec4(p, 1.), b = viewMatrix * vec4(p + path, 1.);
          vec4 at = mix(a, b, position.y);
          vec2 way = normalize(b.xy / -b.z - a.xy / -a.z + vec2(1e-5));
          at.xy += vec2(-way.y, way.x) * position.x * (.0032 + .0010 * -at.z);
          float d = -at.z;
          vFade = smoothstep(.9, 2.6, d) * (1. - smoothstep(9., 17., d)) * uAmount * step(seed.w, uAmount + .02);
          if (vFade > 0. && sheltered(p)) vFade = 0.;
          q = vec2(position.x, position.y);
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: `
        varying float vFade; varying vec2 q; uniform vec3 uColour;
        void main() { gl_FragColor = vec4(uColour, (1. - abs(q.x)) * sin(q.y * 3.1416) * .34 * vFade); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
  }

  update(amount: number): void {
    this.mesh.visible = amount > .02;
    this.mesh.material.uniforms.uAmount.value = amount;
    const now = air.uTime.value, dt = now - this.time, eye = air.uEye.value;
    this.time = now;
    if (dt > 1e-4 && dt < .3) this.drift.lerp(eye.clone().sub(this.before).divideScalar(dt).clampLength(0, 75), .2);
    this.before.copy(eye);
  }
}
