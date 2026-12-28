import Phaser from 'phaser';
import './styles.css';
import { PRESET_LAYOUTS } from './prototype-b/presets.ts';
import { PrototypeBScene } from './prototype-b/PrototypeBScene.ts';
import { PrototypeBSim } from './prototype-b/sim.ts';
import { PrototypeBUI } from './prototype-b/ui.ts';

function bootPrototypeB(): void {
  const container = document.getElementById('phaser-container');
  if (!container) throw new Error('Missing #phaser-container');

  const sim = new PrototypeBSim();
  sim.loadPreset(PRESET_LAYOUTS[0], sim.config.defaultSeed);

  const scene = new PrototypeBScene();
  let ui: PrototypeBUI | null = null;

  scene.initData(sim, {
    onSelectBuilding: (id) => ui?.updateInspector(id),
    onToolChange: (tool) => ui?.syncToolHighlight(tool),
    onDirChange: (dir) => ui?.syncDirectionLabel(dir),
    onToast: (msg, kind) => ui?.showToast(msg, kind),
    onTelemetryTick: () => ui?.updateTelemetry(),
  });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: container,
    width: Math.max(880, container.clientWidth),
    height: Math.max(660, container.clientHeight),
    backgroundColor: '#0b121c',
    antialias: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [scene],
  });

  ui = new PrototypeBUI(sim, scene);

  // Expose debug handle for inspection
  (window as unknown as Record<string, unknown>).__FROST_SIM__ = sim;
  (window as unknown as Record<string, unknown>).__FROST_GAME__ = game;
}

bootPrototypeB();
