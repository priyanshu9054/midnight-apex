import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export type QualityPreset = 'low' | 'medium' | 'high';

export interface QualitySettings {
  pixelRatio: number;
  bloom: boolean;
  bloomStrength: number;
  shadows: boolean;
  anisotropy: number;
}

export const QUALITY: Record<QualityPreset, QualitySettings> = {
  low: { pixelRatio: 1.0, bloom: false, bloomStrength: 0, shadows: false, anisotropy: 2 },
  medium: { pixelRatio: 1.25, bloom: true, bloomStrength: 0.3, shadows: true, anisotropy: 4 },
  high: { pixelRatio: 1.75, bloom: true, bloomStrength: 0.38, shadows: true, anisotropy: 8 },
};

export class RendererCore {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private preset: QualityPreset = 'high';

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // With a composer, each pass resets the counters. Accumulate across the
    // whole frame instead so the draw-call readout means something.
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.2, 2600);

    this.setQuality('high');
    window.addEventListener('resize', this.onResize);
  }

  setQuality(preset: QualityPreset): void {
    this.preset = preset;
    const q = QUALITY[preset];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    this.renderer.shadowMap.enabled = q.shadows;

    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;

    if (q.bloom) {
      const size = this.renderer.getSize(new THREE.Vector2());
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(size.x, size.y);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      // Restrained: a high threshold means only genuine light sources bloom,
      // so the road stays readable instead of washing out.
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), q.bloomStrength, 0.4, 0.85);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
  }

  get quality(): QualityPreset {
    return this.preset;
  }

  render(): void {
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  get info() {
    return this.renderer.info;
  }

  private onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
  };

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
