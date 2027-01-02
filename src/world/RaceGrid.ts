import * as THREE from 'three';
import { mergeAll, makeRadialGlow, wornPaint } from './roadkit';
import { graffitiSheet } from './shopGlass';
import { hallUniforms } from './arena/hall';
import { Crowd, type Show, type Spectator } from './Crowd';
import { Figure, loadPeople, peopleLight, type PeopleModels } from './People';

type Point = [number, number, number];
const up = new THREE.Vector3(0, 1, 0);

function generator(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** One vertex-coloured draw per finish. */
class Batch {
  private parts: THREE.BufferGeometry[] = [];

  private add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
    const tint = new THREE.Color(color);
    const rgb = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.parts.push(geo);
  }

  box(center: Point, size: Point, color: THREE.ColorRepresentation) {
    this.add(new THREE.BoxGeometry(...size).translate(...center), color);
  }

  oval(center: Point, radii: Point, color: THREE.ColorRepresentation) {
    this.add(new THREE.SphereGeometry(1, 7, 4).scale(...radii).translate(...center), color);
  }

  rod(from: Point, to: Point, radius: number, color: THREE.ColorRepresentation, tapered = false) {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const direction = b.clone().sub(a);
    const mesh = new THREE.CylinderGeometry(tapered ? .73*radius : radius, radius, direction.length(), 6);
    mesh.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.normalize()));
    a.lerp(b, .5);
    this.add(mesh.translate(a.x,a.y,a.z), color);
  }

  draw(parent: THREE.Object3D, material: THREE.Material) {
    const mesh = new THREE.Mesh(mergeAll(this.parts)!, material);
    parent.add(mesh);
    return mesh;
  }
}

function artwork(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function bannerTexture() {
  const random = generator(847);
  return artwork(2048, 320, ctx => {
    ctx.fillStyle = '#0b0913';
    ctx.fillRect(0, 0, 2048, 320);
    ctx.save();
    ctx.transform(1, 0, -.36, 1, 58, 0);
    for (const start of [0, 1728]) {
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          if ((row + col) % 2) continue;
          ctx.fillStyle = col % 2 ? '#af9ca7' : '#776972';
          ctx.fillRect(start + col * 80, row * 80, 80, 80);
        }
      }
    }
    ctx.restore();
    for (let i = 0; i < 120; i++) {
      const x = 280 + random() * 1190;
      const y = 282 - x * .044 + random() * 34;
      ctx.fillStyle = i % 3 ? '#bc001d' : '#ef193c';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 130 + random() * 262, y - 28 - random() * 30);
      ctx.lineTo(x + 132, y - random() * 14);
      ctx.fill();
    }
    ctx.translate(1024, 162);
    ctx.transform(1, -.036, -.32, 1, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 1000 222px "Arial Black", Impact, sans-serif';
    ctx.shadowColor = '#e41332';
    ctx.shadowOffsetX = 7;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#e1cad1';
    ctx.fillText('STREET RACE', 0, 1, 1365);
    ctx.shadowColor = 'transparent';
    for (let i = 0; i < 3800; i++) {
      ctx.fillStyle = i % 6 ? '#0f0b1470' : '#fff4ef62';
      ctx.fillRect(random() * 2048 - 1024, random() * 350 - 175, 1 + random() ** 6 * 48, random() * 3);
    }
  });
}

function printPanel(parent: THREE.Object3D, map: THREE.Texture, size: [number,number], at: Point) {
  const print = new THREE.Mesh(new THREE.PlaneGeometry(...size),
    new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  print.rotation.y = Math.PI;
  print.position.set(...at);
  print.layers.enable(1);
  parent.add(print);
  return print;
}

/** The same print again facing the other way, so that it never reads backwards. */
function bothSides(print: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>, z: number) {
  print.material.side = THREE.FrontSide;
  const rear = print.clone();
  rear.rotation.y = 0;
  rear.position.z = z;
  print.parent!.add(rear);
}

/** Three big lamps in a row, from left to right. */
function startLamps(root: THREE.Group, metal: Batch, front: number, y = 4.56) {
  const lamps: THREE.MeshBasicMaterial[] = [];
  for (let i = -1; i <= 1; i++) {
    const x = i*.81;
    metal.rod([x,y,14], [x,y,front-.1], .324, 0x26202e);
    const material = new THREE.MeshBasicMaterial();
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(.236,32), material);
    lamp.rotation.y = Math.PI;
    lamp.position.set(x,y,front-.115);
    lamp.layers.enable(1);
    root.add(lamp);
    lamps.push(material);
  }
  return lamps;
}

function buildGate(root: THREE.Group, metal: Batch, glow: Batch) {
  const steel = 0xb1a3b0;
  const black = 0x171725;
  const violet = new THREE.Color(1.68, .018, 1.08);
  const front = 13.69;
  for (const side of [-1, 1]) {
    for (const x of [8.24, 8.86, 5.83]) {
      for (const z of [front, 14.31]) {
        metal.rod([side*x, x < 6 ? 4.93 : 0, z], [side*x, 7.21, z], .054, steel);
      }
    }
    for (let i = 0; i < 12; i++) {
      const x1 = side * (i % 2 ? 8.86 : 8.24);
      const x2 = side * (i % 2 ? 8.24 : 8.86);
      const y = i * .6;
      metal.rod([x1, y, front], [x2, y+.6, front], .033, steel);
      metal.rod([side*8.24,y,front], [side*8.24,y+.6,14.31], .034, steel);
      metal.rod([side*8.24,y,front], [side*8.86,y,front], .023, steel);
    }
    glow.rod([side*8.85,.3,front-.05], [side*8.85,7.2,front-.05], .025, violet);
    metal.box([8.55*side,.35,14], [.98,.7,1.07], black);
    metal.box([8.55*side,7.34,14], [.44,.27,.4], black);
    glow.oval([8.55*side,7.36,front], [.175,.097,.11], new THREE.Color(8,1,5));
    const labels = side > 0 ? ['APEX', 'N₂O'] : ['R34', 'SHIFT'];
    const map = artwork(384, 640, ctx => {
      ctx.fillStyle = '#100e1b';
      ctx.fillRect(0, 0, 384, 640);
      ctx.fillStyle = '#cabcc8';
      ctx.textAlign = 'center';
      ctx.font = 'italic 1000 112px "Arial Black", sans-serif';
      ctx.fillText(labels[0], 192, 215, 284);
      ctx.fillText(labels[1], 192, 456, 284);
      ctx.fillStyle = '#ff2657';
      ctx.fillRect(69, 240, 245, 8);
      ctx.fillRect(69, 478, 245, 8);
    });
    printPanel(root, map, [2.19, 3.68], [side*7.04,4.99,13.78]);
  }
  for (const y of [6.83, 7.22, 4.98]) {
    for (const z of [front, 14.31]) metal.rod([-8.86,y,z],[8.86,y,z],.048,steel);
  }
  for (let i = 0; i < 36; i++) {
    const x = -8.86 + i*17.72/36;
    const y = i % 2 ? 6.83 : 7.22;
    metal.rod([x,y,front], [x+.492,14.05-y,front], .03, steel);
    metal.rod([x,6.83,front], [x,6.83,14.31], .029, steel);
  }
  printPanel(root, bannerTexture(), [11.55,1.77], [0,5.907,13.81]);
  metal.box([0,4.57,14], [2.96,.72,.62], black);
  const lamps = startLamps(root, metal, front);
  for (let i = -4; i <= 4; i += 4) {
    glow.box([i,7.285,14], [.29,.085,.17], new THREE.Color(3,4,6));
  }
  return lamps;
}

/** The same gate for a low hall: a black truss under the ceiling with the banner on it and the lights hung below. */
function buildLowGate(root: THREE.Group, metal: Batch, glow: Batch) {
  const black = 0x17181d, front = 13.69, back = 14.31, low = 4.56, high = 5.46, wide = 10.3, violet = new THREE.Color(1.5, .03, 1.3);
  for (const y of [low, high]) for (const z of [front, back]) metal.rod([-wide,y,z], [wide,y,z], .045, black);
  const bays = 26, step = wide*2/bays;
  for (let i = 0; i < bays; i++) {
    const x = -wide + i*step, up = i % 2;
    for (const z of [front, back]) metal.rod([x,up ? high : low,z], [x+step,up ? low : high,z], .024, black);
    metal.rod([x,low,front], [x,low,back], .02, black);
  }
  // Legs stand behind the barriers.
  for (const s of [-1, 1]) {
    for (const x of [wide-.5, wide]) for (const z of [front, back]) metal.rod([s*x,0,z], [s*x,high,z], .045, black);
    for (let i = 0; i < 8; i++) for (const z of [front, back]) metal.rod([s*(i % 2 ? wide : wide-.5),.1+i*.56,z], [s*(i % 2 ? wide-.5 : wide),.66+i*.56,z], .024, black);
    metal.box([s*(wide-.25),.12,14], [1.1,.24,1.1], black);
    glow.rod([s*(wide-.55),1.1,front-.03], [s*(wide-.55),low,front-.03], .02, violet);
    for (const x of [2.2, 6.4]) metal.rod([s*x,high,14], [s*x,5.84,14], .018, 0x6a7180);
    const map = artwork(640,256, ctx => {
      ctx.fillStyle = '#0a0a10'; ctx.fillRect(0,0,640,256);
      for (let x = 0; x < 20; x++) for (const y of [0, 1]) { ctx.fillStyle = (x+y)%2 ? '#0a0a10' : '#b9b3ae'; ctx.fillRect(x*32,y*18,32,18); ctx.fillRect(x*32,220+y*18,32,18); }
      ctx.fillStyle = '#7fdcff'; ctx.shadowColor = '#00a8ff'; ctx.shadowBlur = 20; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'italic 1000 118px "Arial Black", Impact, sans-serif';
      ctx.fillText(s > 0 ? 'HARBOR' : 'EIGHT',320,134,590);
    });
    bothSides(printPanel(root, map, [2.5,1.0], [s*4.72,5.01,front-.06]), back+.06);
  }
  bothSides(printPanel(root, bannerTexture(), [6.5,1.016], [0,5.01,front-.07]), back+.07);
  for (const y of [low-.03, high+.03]) glow.box([0,y,front-.07], [11.9,.035,.035], violet);
  for (const x of [-1.3, 1.3]) metal.rod([x,4.3,14], [x,low,14], .035, 0x6a7180);
  metal.box([0,3.98,14], [3.3,.76,.46], black);
  for (const y of [3.56, 4.40]) glow.box([0,y,13.75], [3.3,.045,.045], new THREE.Color(0,1.5,3.6));
  return startLamps(root, metal, 13.72, 3.98);
}

/** Cast concrete barriers, painted by whoever got there first. */
function barriers(root: THREE.Group, glow: Batch) {
  // Safety-shape section: wide toe, sloping face, flat top. [distance from the wall's centre, height]
  const profile: [number, number][] = [[.33,0],[.33,.09],[.20,.34],[.125,1.02],[.095,1.06]];
  const faces: THREE.BufferGeometry[] = [], ends: THREE.BufferGeometry[] = [];
  const rng = generator(73);
  for (const side of [-1,1]) {
    for (let i = 0; i < 13; i++) {
      const z = -18+i*4, x = side*8.41, half = 1.985;
      const cell = Math.floor(rng()*8), turn = (rng()-.5)*.012;
      const position: number[] = [], uv: number[] = [], index: number[] = [];
      for (const face of [-1,1]) {
        const base = position.length/3;
        profile.forEach(([w,h],k) => {
          for (const e of [-1,1]) {
            position.push(face*w,h,e*half);
            // Lettering must read left to right from whichever side it is seen.
            const along = face*e > 0 ? 0 : 1;
            uv.push((cell%2+.004+along*.992)/2, 1-(Math.floor(cell/2)+1-(.02+h/1.06*.96))/4);
            if (k && e > 0) {
              const q = base+k*2;
              if (face > 0) index.push(q-2,q,q+1,q-2,q+1,q-1); else index.push(q-2,q+1,q,q-2,q-1,q+1);
            }
          }
        });
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
      g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
      g.setIndex(index);
      const cast = g.toNonIndexed();
      cast.computeVertexNormals();
      faces.push(cast.rotateY(turn).translate(x,0,z));
      ends.push(new THREE.BoxGeometry(.19,.02,half*2).translate(x,1.06,z));
      for (const e of [-1,1]) ends.push(new THREE.BoxGeometry(.24,.98,.02).translate(x,.5,z+e*(half-.012)));
      glow.box([side*8.06,.05,z],[.03,.036,3.5], i%2 ? new THREE.Color(2.6,.02,1.25) : new THREE.Color(.36,.46,2.4));
    }
  }
  const map = graffitiSheet();
  const painted = new THREE.Mesh(mergeAll(faces)!, new THREE.MeshStandardMaterial({
    map, emissiveMap:map, emissive:0xffffff, emissiveIntensity:.075, roughness:.82, side:THREE.DoubleSide,
  }));
  painted.receiveShadow = painted.castShadow = true;
  painted.layers.enable(1);
  root.add(painted, new THREE.Mesh(mergeAll(ends)!, new THREE.MeshStandardMaterial({color:0x4a4a50,roughness:.9})));
  gridBoxes(root);
}

/** Painted boxes, one per car. */
function gridBoxes(root: THREE.Group) {
  const boxes: THREE.BufferGeometry[] = [];
  for (const z of [-11,-4,3,10,17]) for (const s of [-1,1]) for (const x of [2.35,5.4]) {
    boxes.push(new THREE.PlaneGeometry(.10,2.8).rotateX(-Math.PI/2).translate(s*x,.027,z));
    boxes.push(new THREE.PlaneGeometry(.62,.10).rotateX(-Math.PI/2).translate(s*(x+.27),.027,z+1.36));
  }
  root.add(new THREE.Mesh(mergeAll(boxes)!, wornPaint(0xd6d1c8)));
}

/** Which of the people starts the races. */
const STARTER = 10;

/** The starter: one of the crew, one arm up with the flag and the other hand on the hip. */
function flagMarshal() {
  const person = new THREE.Group(), flying = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.011,.013,1.25,8), new THREE.MeshStandardMaterial({ color: 0xd9d6d8, roughness: .4, metalness: .5, alphaHash: true }));
  pole.position.y = .42;
  const checker = artwork(512,320,ctx => {
    for (let x = 0; x < 8; x++) for (let y = 0; y < 5; y++) {
      ctx.fillStyle = (x+y)%2 ? '#120e19' : '#e6dcdd';
      ctx.fillRect(x*64,y*64,64,64);
    }
  });
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.04,.65,20,6),
    new THREE.MeshBasicMaterial({map:checker, side:THREE.DoubleSide, color:0xb4b0b6, alphaHash:true}));
  flag.position.set(-.52,.70,0);
  flying.add(pole,flag);
  person.add(flying);
  const vertices = flag.geometry.attributes.position, hand = new THREE.Matrix4(), palm = new THREE.Vector3();
  let figure: Figure | undefined;
  return {
    person,
    dress(models: PeopleModels, hall: boolean) {
      figure = new Figure(models,STARTER,0,'flag',{ hall });
      // Facing the cars.
      figure.mesh.rotation.y = Math.PI;
      person.add(figure.mesh);
    },
    wave(time: number, dt: number, keen: number, here: number) {
      pole.material.opacity = flag.material.opacity = here;
      if (figure) {
        figure.fade = here;
        // Eight pairs of headlights point at whoever stands here.
        figure.light = 1.55-.55*peopleLight.uDay.value;
        figure.update(dt,keen);
        const e = figure.hand(hand).elements;
        // The pole stands in the closed hand and leans with the arm.
        palm.set(e[12],e[13]+.05,e[14]);
        flying.position.set(-palm.x,palm.y,-palm.z);
        flying.rotation.z = .16+.10*Math.sin(time*2.6);
      }
      for (let i = 0; i < vertices.count; i++) {
        const t = .5 - vertices.getX(i);
        const y = (flag.geometry.attributes.uv.getY(i) - .5) * .65;
        vertices.setY(i,y+.084*t*Math.cos(6*t-time*4));
        vertices.setZ(i,.22*t*Math.sin(9*t + 2*y - time*6));
      }
      vertices.needsUpdate = true;
    },
  };
}

/** Two flares and their smoke. In the garage the walls and the road work out their glow for themselves, so no lamps are needed. */
function flares(root: THREE.Group, glow: Batch, indoors = false) {
  const aside = indoors ? 9.66 : 8.85, foot = indoors ? 1.0 : 1.74;
  const map = makeRadialGlow();
  const smoke = artwork(256,256, ctx => {
    const rng = generator(514);
    for (let i = 0; i < 175; i++) {
      const angle = rng()*Math.PI*2;
      const r = rng()*77;
      const x = 128+r*Math.cos(angle);
      const y = 128+r*Math.sin(angle);
      const radius = 13+rng()*36;
      const gradient = ctx.createRadialGradient(x,y,0,x,y,radius);
      gradient.addColorStop(0,'rgba(255,255,255,.17)');
      gradient.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
    }
  });

  const lights: THREE.PointLight[] = [];
  for (const s of [-1,1]) {
    const x = s*aside;
    const z = s > 0 ? 10.7 : 12;
    const color = s > 0 ? 0xff1329 : 0xff158d;
    glow.rod([x,foot,z],[x,foot+.36,z],.05,new THREE.Color(6,.046,.09));
    const lamp = new THREE.PointLight(color, 16, 10, 1.8);
    lamp.position.set(x,foot+.42,z);
    if (!indoors) { lights.push(lamp); root.add(lamp); }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map, color, blending:THREE.AdditiveBlending, depthWrite:false,
    }));
    halo.scale.setScalar(3.4);
    halo.position.copy(lamp.position);
    root.add(halo);
  }
  // Billboard all drifting smoke puffs in a single transparent draw.
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    uniforms: {
      smoke: {value:smoke},
      aside: {value:aside}, foot: {value:foot+.42}, roof: {value:indoors ? 2.9 : 5},
      time: {value:0},
      intensity: {value:1},
    },
    vertexShader: `
      uniform float time, aside, foot, roof;
      varying vec2 tex;
      varying vec4 tint;
      void main() {
        float i = float(gl_InstanceID);
        float age = fract(time*.21+i/11.);
        vec3 center = i < 11. ? vec3(-aside,foot,12.) : vec3(aside,foot,10.7);
        // Under a ceiling it spreads out instead of rising.
        center += age * vec3(sin(i*4.3)+sin(time+age*4.),roof * (roof < 4. ? 1.6 - .6*age : 1.),2.);
        vec4 view = modelViewMatrix * vec4(center,1.);
        float a = i + time*.22;
        view.xy += mat2(cos(a),-sin(a),sin(a),cos(a)) * position.xy * (.63+age*4.7);
        gl_Position = projectionMatrix * view;
        vec3 flame = i < 11. ? vec3(1.,.01,.27) : vec3(1.,.008,.025);
        tint = vec4(mix(flame,vec3(.17,.17,.3),age),(1.-age)*.54);
        tex = uv;
      }
    `,
    fragmentShader: `
      uniform sampler2D smoke;
      uniform float intensity;
      varying vec2 tex;
      varying vec4 tint;
      void main() {
        gl_FragColor = vec4(tint.rgb, tint.a * texture2D(smoke,tex).a * intensity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const puffs = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, 22);
  puffs.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,4,12),15);
  root.add(puffs);
  return (time: number, countdown: number, strength: number) => {
    const intensity = (.22+.78*THREE.MathUtils.smoothstep(countdown,-8,-1))*strength;
    material.uniforms.time.value = time;
    material.uniforms.intensity.value = intensity;
    if (indoors) hallUniforms.uFlare.value = intensity * (1+Math.sin(17*time)*.16);
    lights.forEach((lamp,i) => {
      lamp.intensity = intensity * (16+Math.sin(17*time+i)*3);
    });
  };
}

export class RaceGrid {
  private clock = 0;
  private readonly marshal = flagMarshal();
  private readonly lamps: THREE.MeshBasicMaterial[];
  private readonly smoke: (time: number, countdown: number, strength: number) => void;

  private crowd?: Crowd;
  private readonly neon: THREE.MeshBasicMaterial;

  /** Neon, flares and faces under an open sky. `dark` runs from 0 at noon to 1 at night. */
  daylight(dark: number, sunDir: THREE.Vector3, sun: THREE.Color, sky: THREE.Color, ground: THREE.Color): void {
    this.neon.color.setScalar(.16 + .84 * dark);
    this.strength = .45 + .55 * dark;
    const day = peopleLight;
    day.uDay.value = 1;
    day.uSunDir.value.copy(sunDir);
    day.uSunLight.value.copy(sun).multiplyScalar(1 / Math.PI);
    day.uSkyLight.value.copy(sky);
    day.uGroundLight.value.copy(ground);
  }
  /** Light on the crowd under lamps that are not the city's. */
  lamplight(sky: THREE.Color, ground: THREE.Color): void {
    const day = peopleLight;
    day.uDay.value = .6;
    day.uSkyLight.value.copy(sky);
    day.uGroundLight.value.copy(ground);
  }
  private strength = 1;

  /** Bring on the people. The grid works without them if the models fail to load. */
  async populate(scene: THREE.Scene, people: Spectator[], flat = true): Promise<void> {
    const models = await loadPeople();
    this.marshal.dress(models,this.indoors);
    this.crowd = new Crowd(models,people,{ hall: this.indoors, flat });
    scene.add(this.crowd.group);
  }

  private readonly indoors: boolean;
  constructor(scene: THREE.Scene, start: THREE.Vector3, yaw: number, setting: 'hall' | 'roadside' | 'underpass' | 'open') {
    const indoors = this.indoors = setting === 'hall';
    peopleLight.uDay.value = 0;
    const root = new THREE.Group();
    root.name = 'race_grid';
    root.position.copy(start);
    root.rotation.y = yaw;
    scene.add(root);
    if (setting === 'roadside') {
      this.neon = new THREE.MeshBasicMaterial();
      this.lamps = [];
      this.smoke = () => {};
      root.add(this.marshal.person);
      this.update(0,8,start,undefined,0);
      return;
    }
    const metal = new Batch();
    const glow = new Batch();
    if (setting === 'underpass') {
      // Suspended traffic signals keep the view of the freeway and skyline open.
      for(const s of [-1,1]) {
        metal.rod([s*11,5.1,14],[s*1.1,4.75,14],.035,0x1a1419);
        metal.rod([s*11,5.1,14],[s*1.1,4.24,14],.023,0x151417);
      }
      metal.box([0,4.5,14],[2.65,.83,.42],0x151417);
      this.lamps = startLamps(root,metal,13.73,4.5);
    } else this.lamps = indoors ? buildLowGate(root,metal,glow) : buildGate(root,metal,glow);
    if (indoors) gridBoxes(root); else barriers(root,glow);
    this.smoke = flares(root,glow,indoors);
    metal.draw(root,new THREE.MeshStandardMaterial({
      vertexColors:true, metalness:.46, roughness:.39,
    }));
    this.neon = new THREE.MeshBasicMaterial({vertexColors:true});
    glow.draw(root,this.neon).layers.enable(1);
    root.add(this.marshal.person);
    this.update(0,8,start);
  }

  /** `show` is what the player is doing, for the people who came to see it. */
  update(dt: number, countdown: number, eye: THREE.Vector3, show?: Show, starterX = 2.55) {
    this.clock += dt;
    const time = this.clock;
    // The noise builds with the lights and settles once the field has gone.
    this.crowd?.update(dt,eye,countdown > 3 ? .5 : countdown > -9 ? 1.15 : .62,show);
    this.lamps.forEach((material,i) => {
      if (countdown > 3) material.color.setRGB(2,.001,.004);
      else if (countdown <= 0 && countdown > -5) material.color.setRGB(.05,4,.58);
      else if (countdown > 0 && countdown <= 3-i) material.color.setRGB(3.9,.002,.002);
      else material.color.setHex(0x3e0b18);
    });
    // Withdraw along the gap between lanes before the first row accelerates.
    const retreat = THREE.MathUtils.smoothstep(-countdown,0,.53);
    const exit = THREE.MathUtils.smoothstep(-countdown,.12,.48);
    this.marshal.person.visible = exit < 1;
    this.marshal.person.position.set(starterX,.022+.043*Math.abs(Math.sin(exit*8)),6-retreat*1.5);
    this.marshal.person.rotation.y = exit * -Math.PI/2;
    this.marshal.wave(time,dt,countdown > 3 ? .8 : 0,1-exit);
    this.smoke(time,countdown,this.strength);
  }
}
