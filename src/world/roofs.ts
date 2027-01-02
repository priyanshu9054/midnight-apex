import * as THREE from 'three';

/** Nothing overhead anywhere, until a place has been looked at from above. */
const open = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
open.needsUpdate = true;

/** What is overhead: a picture of the place from above, in which each point holds how far down the first roof is. */
export const roofs = {
  uRoof: { value: open as THREE.Texture },
  /** Its left and its near edge, and one over its width and length. */
  uRoofAt: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** How high the picture was taken from, and how deep it goes. */
  uRoofFrom: { value: new THREE.Vector2(0, 1000) },
};

/** `sheltered(at)`: is there something over this place that keeps the rain off? */
export const ROOFS_GLSL = `
  uniform sampler2D uRoof; uniform vec4 uRoofAt; uniform vec2 uRoofFrom;
  bool sheltered(vec3 at) {
    vec2 p = vec2(at.x - uRoofAt.x, uRoofAt.y - at.z) * uRoofAt.zw;
    if (min(p.x, p.y) < 0. || max(p.x, p.y) > 1.) return false;
    return uRoofFrom.x - texture2D(uRoof, p).r * uRoofFrom.y > at.y + .6;
  }`;

const HIGH = 130, DEEP = 140, SHARP = 2048;

/** Look at a finished place from above, once. `box` is the part where rain can be seen. */
export function lookFromAbove(renderer: THREE.WebGLRenderer, scene: THREE.Scene, place: THREE.Object3D, box: THREE.Box2): void {
  const size = box.getSize(new THREE.Vector2()), middle = box.getCenter(new THREE.Vector2()), fine = SHARP / Math.max(size.x, size.y);
  const camera = new THREE.OrthographicCamera(-size.x / 2, size.x / 2, size.y / 2, -size.y / 2, 0, DEEP);
  camera.up.set(0, 0, -1);
  camera.position.set(middle.x, HIGH, middle.y);
  camera.lookAt(middle.x, 0, middle.y);
  const target = new THREE.WebGLRenderTarget(Math.ceil(size.x * fine), Math.ceil(size.y * fine), { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  target.depthTexture = new THREE.DepthTexture(target.width, target.height, THREE.UnsignedIntType);

  // Only what is solid and stands still: no light, glass, leaves, people or cars.
  const before: [THREE.Object3D, boolean][] = [];
  const show = (o: THREE.Object3D, visible: boolean) => { before.push([o, o.visible]); o.visible = visible; };
  for (const o of scene.children) if (o !== place) show(o, false);
  place.traverse(o => {
    const { material } = o as THREE.Mesh;
    const solid = (m: THREE.Material) => !m.transparent && !m.alphaTest && !(m as THREE.ShaderMaterial).isShaderMaterial;
    show(o, (o as THREE.Mesh).isMesh ? (Array.isArray(material) ? material.every(solid) : solid(material)) : !(o as THREE.Points).isPoints && !(o as THREE.Line).isLine);
  });
  const plain = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false, colorWrite: false });
  const { overrideMaterial } = scene, { autoUpdate } = renderer.shadowMap, was = renderer.getRenderTarget();
  scene.overrideMaterial = plain;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(was);
  renderer.shadowMap.autoUpdate = autoUpdate;
  scene.overrideMaterial = overrideMaterial;
  for (const [o, visible] of before) o.visible = visible;
  plain.dispose();

  roofs.uRoof.value = target.depthTexture;
  roofs.uRoofAt.value.set(box.min.x, box.max.y, 1 / size.x, 1 / size.y);
  roofs.uRoofFrom.value.set(HIGH, DEEP);
}
