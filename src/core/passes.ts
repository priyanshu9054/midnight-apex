import type * as THREE from 'three';

type Pass = (renderer: THREE.WebGLRenderer, camera: THREE.Camera) => void;

/** Pictures the main one needs, such as the wet road's mirror. Each belongs to an object in the scene and is drawn while that can be seen. */
const passes = new Map<THREE.Object3D, Pass>();
export const addPass = (owner: THREE.Object3D, draw: Pass): void => { passes.set(owner, draw); };

/** Draw them ahead of the main picture. Inside it, each would throw three.js off the shaders it has set up, and every material would be looked up again. */
export function drawPasses(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
  camera.updateMatrixWorld();
  for (const [owner, draw] of passes) {
    let top: THREE.Object3D = owner, seen = owner.visible;
    while (top.parent) { top = top.parent; seen &&= top.visible; }
    if (top === scene && seen) draw(renderer, camera);
  }
}

/**
 * Draw without the light of any lamp: only what glows, and what the sky gives.
 * The lamps are still counted, at no strength, because their number is part of every shader:
 * leaving them out means another set of shaders, and changing between the sets for every picture.
 */
export function lampless(scene: THREE.Scene, draw: () => void): void {
  const lamps: THREE.Light[] = [], levels: number[] = [];
  scene.traverseVisible(o => {
    const lamp = o as THREE.Light;
    if (!lamp.isLight) return;
    lamp.layers.enable(1); lamps.push(lamp); levels.push(lamp.intensity); lamp.intensity = 0;
  });
  draw();
  lamps.forEach((lamp, i) => { lamp.intensity = levels[i]; });
}
