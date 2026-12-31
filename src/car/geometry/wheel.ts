import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface WheelSpec {
  tyreRadius: number;
  tyreWidth: number;
  rimRadius: number;
  spokes: number;
}

export interface WheelMaterials {
  rubber: THREE.Material;
  rim: THREE.Material;
  disc: THREE.Material;
  caliper: THREE.Material;
}

/**
 * One clean wheel built once and reused four times: tyre carcass, dished
 * multi-spoke rim, brake disc and a separate caliper.
 *
 * The wheel is built around the origin with its axle along X, so the node
 * origin sits at the exact wheel centre. That matches the pivot contract the
 * GLB path uses (wheel_FL / wheel_FR / wheel_RL / wheel_RR).
 */
export function buildWheel(spec: WheelSpec, mats: WheelMaterials): THREE.Group {
  const wheel = new THREE.Group();
  const hw = spec.tyreWidth * 0.5;

  // --- tyre: lathed carcass with rounded shoulders, not a flat torus ---
  const bead = spec.rimRadius + 0.004;
  const shoulder = spec.tyreRadius - 0.02;
  const profile = [
    new THREE.Vector2(bead, -hw),
    new THREE.Vector2(bead + 0.05, -hw - 0.004),
    new THREE.Vector2(shoulder - 0.035, -hw),
    new THREE.Vector2(shoulder, -hw + 0.012),
    new THREE.Vector2(spec.tyreRadius, -hw + 0.045),
    new THREE.Vector2(spec.tyreRadius, hw - 0.045),
    new THREE.Vector2(shoulder, hw - 0.012),
    new THREE.Vector2(shoulder - 0.035, hw),
    new THREE.Vector2(bead + 0.05, hw + 0.004),
    new THREE.Vector2(bead, hw),
  ];
  const tyreGeo = new THREE.LatheGeometry(profile, 36);
  tyreGeo.rotateZ(Math.PI * 0.5); // lathe spins about Y; the axle must be X
  const tyre = new THREE.Mesh(tyreGeo, mats.rubber);
  tyre.castShadow = true;
  wheel.add(tyre);

  // --- rim: outer lip, barrel, spoke face and hub ---------------------
  // Built from simple closed solids rather than one lathe. A lathe profile
  // that doubles back on itself (as a real dished rim does) produces open,
  // inside-out faces, which is exactly what a wheel must not have.
  const rimParts: THREE.BufferGeometry[] = [];
  const faceX = hw - 0.018; // outer face plane, just inside the tyre sidewall

  const lip = new THREE.TorusGeometry(spec.rimRadius - 0.012, 0.024, 10, 40);
  lip.rotateY(Math.PI * 0.5);
  lip.translate(faceX, 0, 0);
  rimParts.push(lip.toNonIndexed());

  const barrel = new THREE.CylinderGeometry(
    spec.rimRadius - 0.006,
    spec.rimRadius - 0.006,
    spec.tyreWidth * 0.92,
    36,
    1,
    true,
  );
  barrel.rotateZ(Math.PI * 0.5);
  rimParts.push(barrel.toNonIndexed());

  // Closed inner face so you cannot see through the wheel from behind.
  const inner = new THREE.CircleGeometry(spec.rimRadius - 0.006, 36);
  inner.rotateY(-Math.PI * 0.5);
  inner.translate(-hw + 0.02, 0, 0);
  rimParts.push(inner.toNonIndexed());

  const hub = new THREE.CylinderGeometry(0.058, 0.07, 0.07, 20);
  hub.rotateZ(Math.PI * 0.5);
  hub.translate(faceX - 0.03, 0, 0);
  rimParts.push(hub.toNonIndexed());

  const spokeInner = 0.055;
  const spokeOuter = spec.rimRadius - 0.022;
  const spokeLen = spokeOuter - spokeInner;
  for (let i = 0; i < spec.spokes; i++) {
    const a = (i / spec.spokes) * Math.PI * 2;
    const sp = new THREE.BoxGeometry(0.046, spokeLen, 0.075);
    // Taper: narrow and thin at the hub, wide and flat at the rim.
    const pos = sp.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const t = (pos.getY(v) + spokeLen * 0.5) / spokeLen; // 0 at hub, 1 at rim
      pos.setX(v, pos.getX(v) * (0.72 + t * 0.55));
      pos.setZ(v, pos.getZ(v) * (1.25 - t * 0.5));
    }
    sp.translate(0, spokeInner + spokeLen * 0.5, 0);
    sp.rotateX(a);
    sp.rotateY(Math.PI * 0.5);
    sp.translate(faceX - 0.022, 0, 0);
    rimParts.push(sp.toNonIndexed());
  }

  const rim = new THREE.Mesh(mergeGeometries(rimParts, false)!, mats.rim);
  rim.castShadow = true;
  wheel.add(rim);

  // --- brake disc + caliper ---
  const discGeo = new THREE.CylinderGeometry(spec.rimRadius * 0.78, spec.rimRadius * 0.78, 0.024, 32);
  discGeo.rotateZ(Math.PI * 0.5);
  discGeo.translate(hw - 0.115, 0, 0);
  wheel.add(new THREE.Mesh(discGeo, mats.disc));

  const caliperGeo = new THREE.TorusGeometry(spec.rimRadius * 0.7, 0.034, 8, 12, Math.PI * 0.46);
  caliperGeo.rotateY(Math.PI * 0.5);
  caliperGeo.rotateX(Math.PI * 0.74);
  caliperGeo.scale(0.62, 1, 1);
  caliperGeo.translate(hw - 0.145, 0, 0);
  wheel.add(new THREE.Mesh(caliperGeo, mats.caliper));

  return wheel;
}
