import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function setupBloom(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, button: HTMLButtonElement, initiallyOn = true) {
  const supported = renderer.extensions.has('EXT_color_buffer_float');
  let enabled = supported && initiallyOn;
  let slowSeconds = 0;
  let halo: UnrealBloomPass;
  let composer: EffectComposer | undefined;
  function resize() {
    const { x, y } = renderer.getSize(new THREE.Vector2());
    composer?.setSize(Math.round(x * Math.min(1, 1440 / x)), Math.round(y * Math.min(1, 1440 / x)));
  }
  function toggle(on: boolean, reason = '') {
    enabled = on;
    slowSeconds = 0;
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? '✦ ON' : '✧ OFF';
    button.dataset.tipTitle = 'Bloom 輝光' + reason;
    if (enabled && !composer) {
      composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
      composer.setPixelRatio(1);
      composer.addPass(new RenderPass(scene, camera));
      halo = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.28, 1.0);
      composer.addPass(halo);
      composer.addPass(new OutputPass());
      resize();
    }
  }
  button.disabled = !supported;
  toggle(enabled, supported ? '' : '（裝置不支援）');
  button.onclick = () => toggle(!enabled);
  return {
    resize,
    draw(dt: number, interior: boolean) {
      if (enabled && dt > 1 / 25) slowSeconds += Math.min(dt, 0.15);
      else slowSeconds = Math.max(0, slowSeconds - dt);
      if (slowSeconds > 3) toggle(false, '（低幀率自動關閉）');
      if (enabled && composer) {
        // Close interior lamps need less halo to preserve the aisle silhouette.
        halo.strength = interior ? 0.09 : 0.24;
        composer.render(dt);
      } else renderer.render(scene, camera);
    },
  };
}
