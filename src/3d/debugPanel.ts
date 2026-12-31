/**
 * Pack 7 Fix #0: Lazy-loaded Tweakpane Debug Panel (loaded ONLY when `?debug=1` is present).
 * Imports vendored single-file `vendor/tweakpane-lite.js` (zero CDN, zero load in production).
 */

import type { SnowTrainConfig } from './config.ts';

export interface DebugPanelBridge {
  cfg: SnowTrainConfig;
  getLiveTrainState: () => { thermalHeat: number; engineRunning: boolean };
  setLiveTrainState: (patch: { thermalHeat?: number; engineRunning?: boolean }) => void;
  applyLiveConfig: () => void;
  exportState: () => Record<string, unknown>;
  triggerDebugAction: (action: 'drop_pack' | 'overload_light' | 'low_heat' | 'black_zone' | 'give_salvage') => void;
}

export async function mountDebugTweakpane(container: HTMLElement, bridge: DebugPanelBridge): Promise<{ dispose: () => void; refresh: () => void }> {
  // Dynamic import of vendored single-file library
  // @ts-expect-error vendored plain ESM module without .d.ts
  const { Pane } = await import('../../vendor/tweakpane-lite.js');

  const pane = new Pane({
    title: '🛠 Tweakpane Debug (?debug=1)',
    container,
  });

  const liveTrain = bridge.getLiveTrainState();

  // 1) 雪 (Snow)
  const fSnow = pane.addFolder({ title: '❄ 雪 (Snow)', expanded: true });
  fSnow.addBinding(bridge.cfg, 'snowEnabled', { label: '飄雪開關' }).on('change', () => bridge.applyLiveConfig());
  fSnow.addBinding(bridge.cfg, 'snowCount', { label: '飄雪數量', min: 40, max: 320, step: 10 }).on('change', () => bridge.applyLiveConfig());

  // 2) 霧 (Fog)
  const fFog = pane.addFolder({ title: '🌫 霧 (Fog)', expanded: true });
  fFog.addBinding(bridge.cfg, 'fogDensity', { label: '暗霧濃度', min: 0.005, max: 0.08, step: 0.002 }).on('change', () => bridge.applyLiveConfig());

  // 3) 列車 (Train)
  const fTrain = pane.addFolder({ title: '🚂 列車 (Train)', expanded: true });
  fTrain.addBinding(bridge.cfg, 'antiHugMeters', { label: '防貼臉圈(m)', min: 0.8, max: 3.5, step: 0.1 }).on('change', () => bridge.applyLiveConfig());
  fTrain.addBinding(bridge.cfg, 'searchlightDistance', { label: '探照燈距離', min: 14, max: 44, step: 1 }).on('change', () => bridge.applyLiveConfig());
  fTrain.addBinding(liveTrain, 'thermalHeat', { label: '熱能池', min: 0, max: 150, step: 1 }).on('change', () => {
    bridge.setLiveTrainState({ thermalHeat: liveTrain.thermalHeat });
  });
  fTrain.addBinding(liveTrain, 'engineRunning', { label: '引擎運轉' }).on('change', () => {
    bridge.setLiveTrainState({ engineRunning: liveTrain.engineRunning });
  });

  // 4) 光照 (Lighting)
  const fLight = pane.addFolder({ title: '☀ 光照 (Lighting)', expanded: true });
  fLight.addBinding(bridge.cfg, 'lightIntensity', { label: '列車暖光', min: 20, max: 150, step: 2 }).on('change', () => bridge.applyLiveConfig());
  fLight.addBinding(bridge.cfg, 'ambientIntensity', { label: '環境光', min: 0.05, max: 0.9, step: 0.02 }).on('change', () => bridge.applyLiveConfig());
  fLight.addBinding(bridge.cfg, 'dirLightIntensity', { label: '主方向光', min: 0.05, max: 1.0, step: 0.02 }).on('change', () => bridge.applyLiveConfig());
  fLight.addBinding(bridge.cfg, 'flashlightIntensity', { label: '手電筒亮度', min: 30, max: 180, step: 5 }).on('change', () => bridge.applyLiveConfig());

  // 5) Export State JSON + Verification Helpers
  const fTools = pane.addFolder({ title: '📦 Export & 驗證快捷', expanded: true });
  const exportOut = fTools.addTextarea('p3d-debug-export-json', '// 點擊 exportState 輸出 JSON');
  fTools.addButton({ title: '📋 exportState (JSON)', id: 'p3d-debug-export-btn' }).on('click', () => {
    const json = JSON.stringify(bridge.exportState(), null, 2);
    exportOut.value = json;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(json).catch(() => {});
    }
  });
  fTools.addButton({ title: '🧊 測試遺落包＋守屍', id: 'p3d-debug-drop-pack' }).on('click', () => bridge.triggerDebugAction('drop_pack'));
  fTools.addButton({ title: '⚡ 觸發探照燈過載', id: 'p3d-debug-overload' }).on('click', () => bridge.triggerDebugAction('overload_light'));
  fTools.addButton({ title: '❄ 降熱能觸發風險+1', id: 'p3d-debug-low-heat' }).on('click', () => bridge.triggerDebugAction('low_heat'));
  fTools.addButton({ title: '☠ 切換黑區＋新怪', id: 'p3d-debug-black-zone' }).on('click', () => bridge.triggerDebugAction('black_zone'));
  fTools.addButton({ title: '⚙ +20 共享回收物資', id: 'p3d-debug-salvage' }).on('click', () => bridge.triggerDebugAction('give_salvage'));

  return {
    dispose: () => pane.dispose(),
    refresh: () => {
      const next = bridge.getLiveTrainState();
      liveTrain.thermalHeat = next.thermalHeat;
      liveTrain.engineRunning = next.engineRunning;
      pane.refresh();
    },
  };
}
