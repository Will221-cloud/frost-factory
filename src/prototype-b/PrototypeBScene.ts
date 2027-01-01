import Phaser from 'phaser';
import { PrototypeBSim } from './sim.ts';
import {
  Building,
  BuildingBlueprint,
  BuildingType,
  DIR_DELTA,
  Direction,
  ItemState,
  SimItem,
  rotateDirCW,
} from './types.ts';

export type ToolMode =
  | 'select'
  | 'belt'
  | 'splitter'
  | 'thawer'
  | 'processor'
  | 'recycler'
  | 'vent'
  | 'move'
  | 'demolish';

export interface PendingConfirmAction {
  kind: 'demolish' | 'move_place';
  x: number;
  y: number;
  label: string;
}

export interface SceneCallbacks {
  onSelectBuilding: (buildingId: number | null) => void;
  onToolChange: (tool: ToolMode) => void;
  onDirChange: (dir: Direction) => void;
  onToast: (message: string, kind?: 'info' | 'warn' | 'err') => void;
  onTelemetryTick: () => void;
  onPendingConfirmChange?: (pending: PendingConfirmAction | null) => void;
}

export interface BaseAtmosphereState {
  enableVignette: boolean;
  enableFurnaceGlow: boolean;
  enableBeaconAura: boolean;
  furnaceProgressFrac: number;
  furnaceUpgraded: boolean;
}

interface VisualGlide {
  state: ItemState;
  outputId?: string;
  fromDir: Direction;
  toDir: Direction;
  elapsedRealSec: number;
  durationRealSec: number;
}

const TILE_SIZE = 54;
const GRID_PAD = 20;

const BASE_SPRITE_KEYS = {
  furnace: 'base_furnace',
  thawer: 'base_thawer',
  splitter: 'base_sorter',
  processor: 'base_processor',
  unload: 'base_intake',
  warehouse: 'base_warehouse',
  recycler: 'base_recycler',
  vent: 'base_discharge',
  floor: 'base_floor',
  iconFrozen: 'base_icon_frozen',
  iconAlloy: 'base_icon_alloy',
  iconHeatExchanger: 'base_icon_heat_exchanger',
  iconSlag: 'base_icon_slag',
} as const;

/** Exact aspect-ratio display sizes inside 54px tiles (exported PNGs are <= 2.0x these values) */
const BASE_SPRITE_DISPLAY = {
  furnace: { width: 82, height: 106, offsetY: -3, shadowW: 86, shadowH: 26, shadowOffsetY: 36 },
  thawer: { width: 52, height: 52, offsetY: -1, shadowW: 46, shadowH: 16, shadowOffsetY: 16 },
  splitter: { width: 51, height: 52, offsetY: -1, shadowW: 46, shadowH: 16, shadowOffsetY: 16 },
  processor: { width: 44, height: 52, offsetY: -2, shadowW: 44, shadowH: 16, shadowOffsetY: 16 },
  unload: { width: 52, height: 46, offsetY: -1, shadowW: 48, shadowH: 16, shadowOffsetY: 16 },
  warehouse: { width: 48, height: 54, offsetY: -2, shadowW: 46, shadowH: 16, shadowOffsetY: 17 },
  recycler: { width: 52, height: 52, offsetY: -1, shadowW: 46, shadowH: 16, shadowOffsetY: 16 },
  vent: { width: 52, height: 52, offsetY: -1, shadowW: 46, shadowH: 16, shadowOffsetY: 16 },
} as const;

const BUILDING_SHORT_NAME: Record<BuildingType, string> = {
  furnace: '核心爐火',
  unload: '卸貨口',
  warehouse: '倉庫口',
  belt: 'Mk1 輸送帶',
  splitter: '分揀器',
  thawer: '解凍機',
  processor: '加工機',
  recycler: '回收機',
  vent: '排放口',
};

export class PrototypeBScene extends Phaser.Scene {
  public sim!: PrototypeBSim;
  private callbacks!: SceneCallbacks;
  public useArtSprites = false;
  private getAtmosphere?: () => BaseAtmosphereState;
  private onTestDummyClick?: () => void;

  public speedMultiplier = 1;
  public activeTool: ToolMode = 'select';
  public buildDir: Direction = 1; // East
  public selectedBuildingId: number | null = null;
  public movingBlueprint: { blueprint: BuildingBlueprint; originX: number; originY: number } | null =
    null;
  public pendingConfirm: PendingConfirmAction | null = null;

  private externalPaused = false;

  private gridOriginX = GRID_PAD;
  private gridOriginY = GRID_PAD;
  private worldWidth = 16 * TILE_SIZE + GRID_PAD * 2;
  private worldHeight = 12 * TILE_SIZE + GRID_PAD * 2;
  private fitZoom = 1;

  private tundraBgGfx!: Phaser.GameObjects.Graphics;
  private floorTileSprite: Phaser.GameObjects.TileSprite | null = null;
  private floorWeatherGfx!: Phaser.GameObjects.Graphics;
  private floorGfx!: Phaser.GameObjects.Graphics;
  private furnaceLightFloor: Phaser.GameObjects.Image | null = null;
  private furnaceLightTop: Phaser.GameObjects.Image | null = null;
  private buildingGfx!: Phaser.GameObjects.Graphics;
  private overlayGfx!: Phaser.GameObjects.Graphics;
  private itemGfx!: Phaser.GameObjects.Graphics;
  private ambientFxGfx!: Phaser.GameObjects.Graphics;
  private ghostGfx!: Phaser.GameObjects.Graphics;
  private vignetteGfx!: Phaser.GameObjects.Graphics;

  private failedTextures = new Set<string>();
  private buildingSpritePool: Phaser.GameObjects.Image[] = [];
  private activeSpriteCount = 0;

  private labelPool: Phaser.GameObjects.Text[] = [];
  private activeLabelCount = 0;

  // Visual belt item tracking (purely visual — never alters simulation timing!)
  private prevTransitMap = new Map<
    number,
    { id: number; state: ItemState; outputId?: string; isWeaponCore?: boolean; fromDir: Direction; toDir: Direction }
  >();
  private visualGlides = new Map<number, VisualGlide & { isWeaponCore?: boolean }>();
  private stallTimers = new Map<number, number>();
  private itemSmoothPos = new Map<number, { x: number; y: number; seenTick: number }>();
  private renderTickCounter = 0;

  // v1.3 Base atmosphere: blueprint overlay fade (hidden by default in select mode unless Alt held),
  // diagonal snow particles, and procedural machine particles (steam / forge sparks / embers)
  private altKeyDown = false;
  private blueprintOverlayAlpha = 0;
  private lastDeltaSec = 0.016;
  private snowflakes: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    alpha: number;
    phase: number;
    layer: 0 | 1;
  }> = [];
  private machineParticles: Array<{
    kind: 'steam' | 'spark' | 'ember';
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    life: number;
    maxLife: number;
    color: number;
  }> = [];
  private particleSpawnAccum = 0;
  private altKeyDownListener?: (e: KeyboardEvent) => void;
  private altKeyUpListener?: (e: KeyboardEvent) => void;
  private windowBlurListener?: () => void;

  // v1.2 Slice-Only Base Test Dummy & Thaw Reveal FX (strictly visual, zero impact on PrototypeBSim!)
  private testShots: Array<{
    x: number;
    y: number;
    prevX: number;
    prevY: number;
    vx: number;
    vy: number;
    color: number;
    radius: number;
    life: number;
    maxLife: number;
    hitDummy: boolean;
    affixes: string[];
    isSplit?: boolean;
  }> = [];
  private testRings: Array<{ x: number; y: number; r: number; maxR: number; color: number; life: number; maxLife: number }> = [];
  private testSparks: Array<{ x: number; y: number; vx: number; vy: number; color: number; life: number; maxLife: number; size: number }> = [];
  private testMagnetCubes: Array<{ x: number; y: number; tx: number; ty: number; life: number; maxLife: number }> = [];
  private thawRevealBursts: Array<{ tx: number; ty: number; label: string; color: number; life: number; maxLife: number }> = [];
  private dummyHitFlashSec = 0;
  private dummyRecoilOffset = 0;
  private dummyFeedbackText = '';
  private dummyFeedbackSec = 0;

  // Pointer, pan & pinch-zoom state
  private hoverTile: { x: number; y: number } | null = null;
  private isDraggingBelt = false;
  private lastDragTile: { x: number; y: number } | null = null;
  private isPanning = false;
  private panStartScreen = { x: 0, y: 0 };
  private panStartScroll = { x: 0, y: 0 };
  private panMovedDist = 0;
  private pinchActive = false;
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private pinchLastMid = { x: 0, y: 0 };

  private uiSyncAccum = 0;
  private animTime = 0;

  constructor() {
    super({ key: 'PrototypeBScene' });
  }

  public initData(
    sim: PrototypeBSim,
    callbacks: SceneCallbacks,
    opts?: {
      useArtSprites?: boolean;
      getAtmosphere?: () => BaseAtmosphereState;
      onTestDummyClick?: () => void;
    },
  ): void {
    this.sim = sim;
    this.callbacks = callbacks;
    this.useArtSprites = Boolean(opts?.useArtSprites);
    this.getAtmosphere = opts?.getAtmosphere;
    this.onTestDummyClick = opts?.onTestDummyClick;
    this.worldWidth = this.sim.config.gridCols * TILE_SIZE + GRID_PAD * 2;
    this.worldHeight = this.sim.config.gridRows * TILE_SIZE + GRID_PAD * 2;
  }

  public preload(): void {
    if (!this.useArtSprites) return;
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      this.failedTextures.add(file.key);
    });
    const manifest: Array<[string, string]> = [
      [BASE_SPRITE_KEYS.furnace, './assets/furnace.png'],
      [BASE_SPRITE_KEYS.thawer, './assets/thawer.png'],
      [BASE_SPRITE_KEYS.splitter, './assets/sorter.png'],
      [BASE_SPRITE_KEYS.processor, './assets/processor.png'],
      [BASE_SPRITE_KEYS.unload, './assets/intake.png'],
      [BASE_SPRITE_KEYS.warehouse, './assets/warehouse.png'],
      [BASE_SPRITE_KEYS.recycler, './assets/recycler.png'],
      [BASE_SPRITE_KEYS.vent, './assets/discharge.png'],
      [BASE_SPRITE_KEYS.floor, './assets/base-floor.webp'],
      [BASE_SPRITE_KEYS.iconFrozen, './assets/icon-frozen.png'],
      [BASE_SPRITE_KEYS.iconAlloy, './assets/icon-alloy.png'],
      [BASE_SPRITE_KEYS.iconHeatExchanger, './assets/icon-heat-exchanger.png'],
      [BASE_SPRITE_KEYS.iconSlag, './assets/icon-slag.png'],
    ];
    for (const [key, url] of manifest) {
      if (!this.textures.exists(key)) {
        this.load.image(key, url);
      }
    }
  }

  private hasSprite(key: string): boolean {
    if (!this.useArtSprites) return false;
    if (this.failedTextures.has(key)) return false;
    if (!this.textures?.exists(key)) return false;
    const tex = this.textures.get(key);
    return Boolean(tex && tex.key !== '__MISSING');
  }

  public getBaseArtDebugState(): { useArtSprites: boolean; loaded: string[] } {
    const loaded: string[] = [];
    const checks: Array<[string, string]> = [
      ['furnace', BASE_SPRITE_KEYS.furnace],
      ['thawer', BASE_SPRITE_KEYS.thawer],
      ['sorter', BASE_SPRITE_KEYS.splitter],
      ['processor', BASE_SPRITE_KEYS.processor],
      ['intake', BASE_SPRITE_KEYS.unload],
      ['warehouse', BASE_SPRITE_KEYS.warehouse],
      ['recycler', BASE_SPRITE_KEYS.recycler],
      ['discharge', BASE_SPRITE_KEYS.vent],
      ['base-floor', BASE_SPRITE_KEYS.floor],
      ['icon-frozen', BASE_SPRITE_KEYS.iconFrozen],
      ['icon-alloy', BASE_SPRITE_KEYS.iconAlloy],
      ['icon-heat-exchanger', BASE_SPRITE_KEYS.iconHeatExchanger],
      ['icon-slag', BASE_SPRITE_KEYS.iconSlag],
    ];
    for (const [name, key] of checks) {
      if (this.hasSprite(key)) loaded.push(name);
    }
    return { useArtSprites: this.useArtSprites, loaded };
  }

  public setExternalPaused(paused: boolean): void {
    this.externalPaused = paused;
  }

  private ensureProceduralLightTextures(): void {
    const glowKey = 'base_furnace_radial_glow';
    if (!this.textures.exists(glowKey)) {
      const size = 512;
      const ct = this.textures.createCanvas(glowKey, size, size);
      if (ct) {
        const ctx = ct.getContext();
        const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
        grad.addColorStop(0.0, 'rgba(255, 224, 150, 0.92)');
        grad.addColorStop(0.22, 'rgba(251, 146, 60, 0.56)');
        grad.addColorStop(0.52, 'rgba(234, 88, 12, 0.20)');
        grad.addColorStop(0.80, 'rgba(180, 56, 12, 0.05)');
        grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        ct.refresh();
      }
    }

    // v1.3 Baked soft-feathered arctic snow-buried perimeter + floor frost/soot weathering texture
    const envKey = 'base_snow_env_baked_v13';
    if (!this.textures.exists(envKey)) {
      const gw = this.sim.config.gridCols * TILE_SIZE;
      const gh = this.sim.config.gridRows * TILE_SIZE;
      const margin = 160;
      const W = gw + margin * 2;
      const H = gh + margin * 2;
      const ct = this.textures.createCanvas(envKey, W, H);
      if (ct) {
        const ctx = ct.getContext();
        ctx.clearRect(0, 0, W, H);

        // 1. Soft feathered soot scuffs & frost rime patches across steel deck (NO hard ovals!)
        for (let i = 0; i < 48; i++) {
          const h1 = this.staticHash(i * 41 + 7);
          const h2 = this.staticHash(i * 67 + 13);
          const h3 = this.staticHash(i * 97 + 29);
          const px = margin + h1 * gw;
          const py = margin + h2 * gh;
          const distEdge = Math.min(px - margin, margin + gw - px, py - margin, margin + gh - py);
          const rad = 36 + h3 * 72;
          const rg = ctx.createRadialGradient(px, py, 2, px, py, rad);
          if (distEdge < 130) {
            // Frost mist creeping in from snowy edges
            rg.addColorStop(0, `rgba(148, 194, 228, ${0.1 + h3 * 0.09})`);
            rg.addColorStop(0.55, `rgba(74, 114, 150, ${0.05 + h3 * 0.05})`);
            rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
          } else {
            // Subtle dark industrial weathering smudge in center work zone
            rg.addColorStop(0, `rgba(4, 9, 17, ${0.18 + h3 * 0.14})`);
            rg.addColorStop(0.6, 'rgba(8, 16, 26, 0.06)');
            rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
          }
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }

        // 2. Organic continuous wind-carved snowbanks half-burying the 4 steel platform edges
        // Draw outer snow surround with an organic irregular inner opening cut smoothly over the steel deck
        const wave = (u: number, phase: number, amp: number) =>
          (Math.sin(u * Math.PI * 5 + phase) * 0.52 +
            Math.sin(u * Math.PI * 11 + phase * 1.7) * 0.3 +
            Math.cos(u * Math.PI * 19 + phase * 0.6) * 0.18) *
          amp;

        const buildInnerDeckPath = (inset: number, amp: number, startNewPath = false) => {
          const stepsX = 64;
          const stepsY = 48;
          if (startNewPath) ctx.beginPath();
          // Top edge (left -> right)
          for (let i = 0; i <= stepsX; i++) {
            const u = i / stepsX;
            const corner = Math.pow(Math.abs(u - 0.5) * 2, 3.2) * 26;
            const x = margin + u * gw;
            const y = margin + inset + corner + wave(u, 0.4, amp);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          // Right edge (top -> bottom)
          for (let i = 1; i <= stepsY; i++) {
            const u = i / stepsY;
            const corner = Math.pow(Math.abs(u - 0.5) * 2, 3.2) * 26;
            const x = margin + gw - inset - corner + wave(u, 2.1, amp);
            const y = margin + u * gh;
            ctx.lineTo(x, y);
          }
          // Bottom edge (right -> left)
          for (let i = 1; i <= stepsX; i++) {
            const u = 1 - i / stepsX;
            const corner = Math.pow(Math.abs(u - 0.5) * 2, 3.2) * 26;
            const x = margin + u * gw;
            const y = margin + gh - inset - corner + wave(u, 4.3, amp);
            ctx.lineTo(x, y);
          }
          // Left edge (bottom -> top)
          for (let i = 1; i <= stepsY; i++) {
            const u = 1 - i / stepsY;
            const corner = Math.pow(Math.abs(u - 0.5) * 2, 3.2) * 26;
            const x = margin + inset + corner + wave(u, 5.8, amp);
            const y = margin + u * gh;
            ctx.lineTo(x, y);
          }
          ctx.closePath();
        };

        // Layer A: Soft feathered frost powder fringe encroaching smoothly onto steel deck
        ctx.save();
        ctx.filter = 'blur(12px)';
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        buildInnerDeckPath(22, 16, false);
        ctx.fillStyle = 'rgba(72, 108, 142, 0.42)';
        ctx.fill('evenodd');
        ctx.restore();

        // Layer B: Soft wind-carved snowbank body with frost rim highlight
        ctx.save();
        ctx.filter = 'blur(5px)';
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        buildInnerDeckPath(10, 14, false);
        const snowGrad = ctx.createRadialGradient(W * 0.5, H * 0.48, Math.min(gw, gh) * 0.36, W * 0.5, H * 0.5, Math.max(W, H) * 0.62);
        snowGrad.addColorStop(0.0, 'rgba(130, 168, 200, 0.78)');
        snowGrad.addColorStop(0.45, 'rgba(42, 68, 96, 0.90)');
        snowGrad.addColorStop(0.78, 'rgba(14, 28, 46, 0.96)');
        snowGrad.addColorStop(1.0, 'rgba(6, 14, 26, 0.99)');
        ctx.fillStyle = snowGrad;
        ctx.fill('evenodd');
        ctx.restore();

        // Layer C: Crisp delicate wind-blown snow lip along the steel edge (softened so zero hard sticker lines!)
        ctx.save();
        ctx.filter = 'blur(2.5px)';
        buildInnerDeckPath(11, 14, true);
        ctx.strokeStyle = 'rgba(176, 212, 240, 0.34)';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.restore();

        // Layer D: Deep arctic storm vignette blending outer snow cleanly into dark sub-zero tundra
        const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, Math.min(gw, gh) * 0.34, W * 0.5, H * 0.5, Math.max(W, H) * 0.66);
        vig.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
        vig.addColorStop(0.62, 'rgba(5, 13, 24, 0.16)');
        vig.addColorStop(0.86, 'rgba(4, 10, 20, 0.68)');
        vig.addColorStop(1.0, 'rgba(3, 8, 16, 0.95)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);

        ct.refresh();
      }
    }
  }

  private initSnowflakes(): void {
    this.snowflakes = [];
    const padX = 280;
    const padY = 220;
    const minX = -padX;
    const maxX = this.worldWidth + padX;
    const minY = -padY;
    const maxY = this.worldHeight + padY;
    for (let i = 0; i < 88; i++) {
      const layer: 0 | 1 = i < 56 ? 0 : 1;
      this.snowflakes.push({
        x: minX + Math.random() * (maxX - minX),
        y: minY + Math.random() * (maxY - minY),
        vx: layer === 1 ? -34 - Math.random() * 24 : -18 - Math.random() * 14,
        vy: layer === 1 ? 42 + Math.random() * 28 : 22 + Math.random() * 18,
        r: layer === 1 ? 1.8 + Math.random() * 1.6 : 1.0 + Math.random() * 0.9,
        alpha: layer === 1 ? 0.34 + Math.random() * 0.28 : 0.16 + Math.random() * 0.18,
        phase: Math.random() * Math.PI * 2,
        layer,
      });
    }
  }

  public create(): void {
    this.input.addPointer(2); // Enable multi-touch for pinch-zoom

    this.tundraBgGfx = this.add.graphics().setDepth(-3);

    if (this.hasSprite(BASE_SPRITE_KEYS.floor)) {
      const gridW = this.sim.config.gridCols * TILE_SIZE;
      const gridH = this.sim.config.gridRows * TILE_SIZE;
      // v1.3 De-noised steel deck: darkened, muted slate tint & lower alpha to suppress repeating mirror-cross lines
      this.floorTileSprite = this.add
        .tileSprite(this.gridOriginX, this.gridOriginY, gridW, gridH, BASE_SPRITE_KEYS.floor)
        .setOrigin(0, 0)
        .setTileScale(0.72, 0.72)
        .setTint(0x526b85)
        .setDepth(-2)
        .setAlpha(0.24);
    }

    this.floorWeatherGfx = this.add.graphics().setDepth(-1);
    this.floorGfx = this.add.graphics().setDepth(0);
    this.buildingGfx = this.add.graphics().setDepth(2);
    this.overlayGfx = this.add.graphics().setDepth(7);
    this.itemGfx = this.add.graphics().setDepth(8);
    this.ambientFxGfx = this.add.graphics().setDepth(11);
    this.ghostGfx = this.add.graphics().setDepth(14);
    this.vignetteGfx = this.add.graphics().setDepth(15);

    if (this.useArtSprites) {
      this.ensureProceduralLightTextures();
      const gw = this.sim.config.gridCols * TILE_SIZE;
      const gh = this.sim.config.gridRows * TILE_SIZE;
      const snowImg = this.add
        .image(this.gridOriginX + gw * 0.5, this.gridOriginY + gh * 0.5, 'base_snow_env_baked_v13')
        .setDepth(-0.5)
        .setOrigin(0.5, 0.5);
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => snowImg.destroy());

      const fx = this.gridOriginX + (this.sim.config.furnaceOriginX + 1) * TILE_SIZE;
      const fy = this.gridOriginY + (this.sim.config.furnaceOriginY + 1) * TILE_SIZE;
      // Warm radial floor illumination (ADD blend)
      this.furnaceLightFloor = this.add
        .image(fx, fy, 'base_furnace_radial_glow')
        .setDepth(0.8)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDisplaySize(540, 540)
        .setAlpha(0.76);
      // Secondary softer warm spill over neighboring machines & belts
      this.furnaceLightTop = this.add
        .image(fx, fy, 'base_furnace_radial_glow')
        .setDepth(9.5)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDisplaySize(440, 440)
        .setAlpha(0.26);
      this.initSnowflakes();
      this.blueprintOverlayAlpha = 0;
      this.floorGfx.setAlpha(0);
    } else {
      this.blueprintOverlayAlpha = 1;
      this.floorGfx.setAlpha(1);
    }

    this.altKeyDownListener = (e: KeyboardEvent) => {
      if (e.key === 'Alt') this.altKeyDown = true;
    };
    this.altKeyUpListener = (e: KeyboardEvent) => {
      if (e.key === 'Alt') this.altKeyDown = false;
    };
    this.windowBlurListener = () => {
      this.altKeyDown = false;
    };
    window.addEventListener('keydown', this.altKeyDownListener);
    window.addEventListener('keyup', this.altKeyUpListener);
    window.addEventListener('blur', this.windowBlurListener);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.floorTileSprite?.destroy();
      this.floorTileSprite = null;
      this.furnaceLightFloor?.destroy();
      this.furnaceLightFloor = null;
      this.furnaceLightTop?.destroy();
      this.furnaceLightTop = null;
      for (const img of this.buildingSpritePool) img.destroy();
      this.buildingSpritePool = [];
      if (this.altKeyDownListener) window.removeEventListener('keydown', this.altKeyDownListener);
      if (this.altKeyUpListener) window.removeEventListener('keyup', this.altKeyUpListener);
      if (this.windowBlurListener) window.removeEventListener('blur', this.windowBlurListener);
    });

    this.input.mouse?.disableContextMenu();
    this.setupPointerEvents();
    this.setupResizeHandling();

    this.drawFloor();
    this.fitCameraToGrid();
  }

  /** Compute focal point framing Core Furnace + Unload-to-Warehouse production heart */
  private getCoreFocusPoint(): { x: number; y: number } {
    const fCx = this.gridOriginX + (this.sim.config.furnaceOriginX + 1) * TILE_SIZE;
    const fCy = this.gridOriginY + (this.sim.config.furnaceOriginY + 1) * TILE_SIZE;
    const unload = this.sim.getUnloadPort();
    const wh = this.sim.getWarehousePort();
    if (!unload || !wh) {
      return { x: fCx, y: fCy - TILE_SIZE * 0.6 };
    }
    const u = this.tileCenter(unload.x, unload.y);
    const w = this.tileCenter(wh.x, wh.y);
    const lineMidX = (u.cx + w.cx) * 0.5;
    const lineMidY = (u.cy + w.cy) * 0.5;
    // Weighted blend: centers nicely on Core Furnace + main production line + Test Dummy
    return {
      x: fCx * 0.52 + lineMidX * 0.48 + TILE_SIZE * 0.35,
      y: fCy * 0.48 + lineMidY * 0.52,
    };
  }

  public fitCameraToGrid(fullGrid = false): void {
    const cam = this.cameras?.main;
    if (!cam) return;
    const viewW = Math.max(100, this.scale.width);
    const viewH = Math.max(100, this.scale.height);
    cam.setSize(viewW, viewH);
    this.fitZoom = Math.min(viewW / this.worldWidth, viewH / this.worldHeight);
    if (this.useArtSprites && !fullGrid) {
      // v1.3 Default 1.35x close-up focused on Core Furnace + Unload-to-Warehouse heart
      const targetZoom = this.fitZoom * 1.35;
      const focus = this.getCoreFocusPoint();
      cam.setZoom(targetZoom);
      cam.centerOn(focus.x, focus.y);
    } else {
      cam.setZoom(this.fitZoom);
      cam.centerOn(this.worldWidth / 2, this.worldHeight / 2);
    }
  }

  public zoomBy(factor: number): void {
    const cam = this.cameras?.main;
    if (!cam) return;
    const minZoom = this.fitZoom * 0.68;
    const maxZoom = Math.max(2.6, this.fitZoom * 2.8);
    cam.setZoom(Phaser.Math.Clamp(cam.zoom * factor, minZoom, maxZoom));
  }

  private setupResizeHandling(): void {
    this.scale.on('resize', () => {
      this.fitCameraToGrid();
      window.requestAnimationFrame(() => this.fitCameraToGrid());
    });
  }

  private worldToTile(wx: number, wy: number): { x: number; y: number } | null {
    const tx = Math.floor((wx - this.gridOriginX) / TILE_SIZE);
    const ty = Math.floor((wy - this.gridOriginY) / TILE_SIZE);
    if (!this.sim.inBounds(tx, ty)) return null;
    return { x: tx, y: ty };
  }

  private tileCenter(tx: number, ty: number): { cx: number; cy: number } {
    return {
      cx: this.gridOriginX + tx * TILE_SIZE + TILE_SIZE / 2,
      cy: this.gridOriginY + ty * TILE_SIZE + TILE_SIZE / 2,
    };
  }

  public clearVisualTrackers(): void {
    this.prevTransitMap.clear();
    this.visualGlides.clear();
    this.stallTimers.clear();
    this.itemSmoothPos.clear();
    this.machineParticles = [];
  }

  private setPendingConfirm(next: PendingConfirmAction | null): void {
    this.pendingConfirm = next;
    this.callbacks.onPendingConfirmChange?.(next);
  }

  public confirmPendingAction(): void {
    const p = this.pendingConfirm;
    if (!p) return;
    this.setPendingConfirm(null);
    if (p.kind === 'demolish') {
      this.executeDemolish(p.x, p.y);
    } else if (p.kind === 'move_place' && this.movingBlueprint) {
      this.executeMovePlace(p.x, p.y);
    }
  }

  public cancelPendingAction(): void {
    const p = this.pendingConfirm;
    this.setPendingConfirm(null);
    if (p?.kind === 'move_place' && this.movingBlueprint) {
      this.cancelMoveRestore();
    }
  }

  public setTool(tool: ToolMode): void {
    this.setPendingConfirm(null);
    if (this.movingBlueprint && tool !== 'move') {
      this.cancelMoveRestore();
    }
    this.activeTool = tool;
    this.callbacks.onToolChange(tool);
  }

  public rotateBuildOrSelection(): void {
    if (this.activeTool === 'select' && this.selectedBuildingId !== null) {
      const b = this.sim.getBuildingById(this.selectedBuildingId);
      if (b && b.type !== 'furnace') {
        const next = this.sim.rotateBuilding(b.id);
        if (next !== null) {
          this.callbacks.onToast('已旋轉建築方向');
          this.callbacks.onTelemetryTick();
        }
        return;
      }
    }
    this.buildDir = rotateDirCW(this.buildDir);
    this.callbacks.onDirChange(this.buildDir);
  }

  public cancelMoveRestore(): void {
    if (!this.movingBlueprint) return;
    const { blueprint, originX, originY } = this.movingBlueprint;
    this.sim.placeMovedBlueprint(blueprint, originX, originY, blueprint.dir);
    this.movingBlueprint = null;
    this.setPendingConfirm(null);
    this.callbacks.onToast('已取消搬移，建築無損歸位');
  }

  private isTouchConfirmNeeded(p: Phaser.Input.Pointer): boolean {
    return (
      p.wasTouch ||
      window.matchMedia?.('(pointer: coarse)').matches ||
      window.innerWidth < 1024
    );
  }

  private getActiveTouchPointers(): Phaser.Input.Pointer[] {
    const out: Phaser.Input.Pointer[] = [];
    const candidates = [this.input.pointer1, this.input.pointer2, this.input.pointer3];
    for (const pt of candidates) {
      if (pt && pt.isDown) out.push(pt);
    }
    return out;
  }

  private setupPointerEvents(): void {
    // Mouse wheel zoom on desktop
    this.input.on(
      'wheel',
      (
        _p: Phaser.Input.Pointer,
        _gos: Phaser.GameObjects.GameObject[],
        _dx: number,
        dy: number,
      ) => {
        if (Math.abs(dy) < 1) return;
        this.zoomBy(dy > 0 ? 0.9 : 1.11);
      },
    );

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      // Check two-finger pinch start
      const activePts = this.getActiveTouchPointers();
      if (activePts.length >= 2) {
        this.isDraggingBelt = false;
        this.isPanning = false;
        this.pinchActive = true;
        const [p1, p2] = activePts;
        this.pinchStartDist = Math.max(10, Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y));
        this.pinchStartZoom = this.cameras.main.zoom;
        this.pinchLastMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        return;
      }

      // Middle mouse button pans camera directly
      if (p.middleButtonDown()) {
        this.isPanning = true;
        this.panMovedDist = 0;
        this.panStartScreen = { x: p.x, y: p.y };
        this.panStartScroll = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
        return;
      }

      // Right-click (desktop): cancel move / return to select / quick demolish in select mode
      if (p.rightButtonDown()) {
        this.setPendingConfirm(null);
        if (this.movingBlueprint) {
          this.cancelMoveRestore();
          this.setTool('select');
          return;
        }
        if (this.activeTool !== 'select') {
          this.setTool('select');
          return;
        }
        const tile = this.worldToTile(p.worldX, p.worldY);
        if (tile) this.executeDemolish(tile.x, tile.y);
        return;
      }

      // Select mode supports single-finger drag-to-pan; tap (<10px movement) selects tile on pointerup!
      if (this.activeTool === 'select') {
        this.isPanning = true;
        this.panMovedDist = 0;
        this.panStartScreen = { x: p.x, y: p.y };
        this.panStartScroll = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
        return;
      }

      const tile = this.worldToTile(p.worldX, p.worldY);
      if (!tile) return;

      if (this.activeTool === 'demolish') {
        this.handleDemolishTap(tile.x, tile.y, p);
        return;
      }

      if (this.activeTool === 'move') {
        this.handleMoveClick(tile.x, tile.y, p);
        return;
      }

      if (this.activeTool === 'belt') {
        this.isDraggingBelt = true;
        this.lastDragTile = tile;
        this.tryPlaceBuilding('belt', tile.x, tile.y, this.buildDir);
        return;
      }

      this.tryPlaceBuilding(this.activeTool, tile.x, tile.y, this.buildDir);
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      // Two-finger pinch-zoom & pan
      if (this.pinchActive) {
        const activePts = this.getActiveTouchPointers();
        if (activePts.length >= 2) {
          const [p1, p2] = activePts;
          const dist = Math.max(10, Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y));
          const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
          const cam = this.cameras.main;
          const minZoom = this.fitZoom * 0.72;
          const maxZoom = Math.max(2.2, this.fitZoom * 2.6);
          cam.setZoom(Phaser.Math.Clamp(this.pinchStartZoom * (dist / this.pinchStartDist), minZoom, maxZoom));
          cam.scrollX -= (mid.x - this.pinchLastMid.x) / cam.zoom;
          cam.scrollY -= (mid.y - this.pinchLastMid.y) / cam.zoom;
          this.pinchLastMid = mid;
        }
        return;
      }

      if (this.isPanning && p.isDown) {
        const dx = p.x - this.panStartScreen.x;
        const dy = p.y - this.panStartScreen.y;
        this.panMovedDist = Math.max(this.panMovedDist, Math.hypot(dx, dy));
        if (this.panMovedDist > 6) {
          const cam = this.cameras.main;
          cam.scrollX = this.panStartScroll.x - dx / cam.zoom;
          cam.scrollY = this.panStartScroll.y - dy / cam.zoom;
        }
        return;
      }

      const tile = this.worldToTile(p.worldX, p.worldY);
      this.hoverTile = tile;

      if (this.isDraggingBelt && tile && this.activeTool === 'belt') {
        this.handleBeltDrag(tile);
      }
    });

    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (this.pinchActive) {
        if (this.getActiveTouchPointers().length < 2) {
          this.pinchActive = false;
        }
        return;
      }

      if (this.isPanning) {
        const wasTap = this.panMovedDist < 10 && !p.middleButtonReleased();
        this.isPanning = false;
        if (wasTap && this.activeTool === 'select') {
          if (this.useArtSprites && this.onTestDummyClick) {
            const anchors = this.getTestRangeAnchors();
            if (anchors && Math.hypot(p.worldX - anchors.dummyX, p.worldY - anchors.dummyY) <= 34) {
              this.onTestDummyClick();
              this.isDraggingBelt = false;
              this.lastDragTile = null;
              return;
            }
          }
          const tile = this.worldToTile(p.worldX, p.worldY);
          if (tile) {
            const b = this.sim.getBuildingAt(tile.x, tile.y);
            this.selectedBuildingId = b ? b.id : null;
            this.callbacks.onSelectBuilding(this.selectedBuildingId);
          } else {
            this.selectedBuildingId = null;
            this.callbacks.onSelectBuilding(null);
          }
        }
      }

      this.isDraggingBelt = false;
      this.lastDragTile = null;
    });
  }

  private handleBeltDrag(tile: { x: number; y: number }): void {
    if (!this.lastDragTile) {
      this.lastDragTile = tile;
      return;
    }
    if (tile.x === this.lastDragTile.x && tile.y === this.lastDragTile.y) return;

    const dx = tile.x - this.lastDragTile.x;
    const dy = tile.y - this.lastDragTile.y;
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      let dir: Direction = this.buildDir;
      if (dx === 1) dir = 1;
      else if (dx === -1) dir = 3;
      else if (dy === 1) dir = 2;
      else if (dy === -1) dir = 0;

      const prevB = this.sim.getBuildingAt(this.lastDragTile.x, this.lastDragTile.y);
      if (prevB && prevB.type === 'belt') {
        prevB.dir = dir;
      }

      this.buildDir = dir;
      this.callbacks.onDirChange(dir);

      if (!this.sim.getBuildingAt(tile.x, tile.y)) {
        this.sim.placeBuilding('belt', tile.x, tile.y, dir);
      }
      this.lastDragTile = tile;
    }
  }

  private tryPlaceBuilding(
    type: Exclude<BuildingType, 'furnace' | 'unload' | 'warehouse'>,
    x: number,
    y: number,
    dir: Direction,
  ): void {
    const existing = this.sim.getBuildingAt(x, y);
    if (existing && existing.type === 'belt' && type === 'belt') {
      existing.dir = dir;
      return;
    }
    const res = this.sim.placeBuilding(type, x, y, dir);
    if (!res.ok) {
      this.callbacks.onToast(res.reason || '無法放置', 'warn');
      return;
    }
    if (res.building) {
      this.selectedBuildingId = res.building.id;
      this.callbacks.onSelectBuilding(res.building.id);
    }
  }

  private handleDemolishTap(x: number, y: number, p: Phaser.Input.Pointer): void {
    const b = this.sim.getBuildingAt(x, y);
    if (!b) {
      this.setPendingConfirm(null);
      return;
    }
    if (b.type === 'furnace') {
      this.callbacks.onToast('爐火不可拆除或搬移', 'err');
      return;
    }
    if (b.type === 'unload' || b.type === 'warehouse') {
      this.callbacks.onToast('卸貨口與倉庫口不可刪除，請使用「搬移」無損換位', 'warn');
      return;
    }

    if (this.isTouchConfirmNeeded(p)) {
      this.setPendingConfirm({
        kind: 'demolish',
        x,
        y,
        label: `確認拆除「${BUILDING_SHORT_NAME[b.type]}」(${x},${y})？`,
      });
      return;
    }
    this.executeDemolish(x, y);
  }

  private executeDemolish(x: number, y: number): void {
    const b = this.sim.getBuildingAt(x, y);
    if (!b) return;
    const wasSelected = b.id === this.selectedBuildingId;
    const res = this.sim.demolishAt(x, y);
    if (!res.ok) {
      this.callbacks.onToast(res.reason || '無法拆除', 'err');
      return;
    }
    if (wasSelected) {
      this.selectedBuildingId = null;
      this.callbacks.onSelectBuilding(null);
    }
    const extra = res.returnedItems > 0 ? `（${res.returnedItems} 件料件已退回卸貨暫存）` : '';
    this.callbacks.onToast(`已無損拆除${extra}`);
  }

  private handleMoveClick(x: number, y: number, p: Phaser.Input.Pointer): void {
    if (!this.movingBlueprint) {
      const res = this.sim.pickUpForMove(x, y);
      if (!res.ok || !res.blueprint) {
        this.callbacks.onToast(res.reason || '無法搬移', 'err');
        return;
      }
      this.movingBlueprint = { blueprint: res.blueprint, originX: x, originY: y };
      this.buildDir = res.blueprint.dir;
      this.callbacks.onDirChange(this.buildDir);
      this.callbacks.onToast(
        `已拾取「${BUILDING_SHORT_NAME[res.blueprint.type]}」（設定與緩衝保留），請點空地放置`,
      );
      return;
    }

    const canPlace = this.sim.canPlaceAt(this.movingBlueprint.blueprint.type, x, y);
    if (!canPlace.ok) {
      this.callbacks.onToast(canPlace.reason || '無法放於此處', 'warn');
      return;
    }

    if (this.isTouchConfirmNeeded(p)) {
      this.setPendingConfirm({
        kind: 'move_place',
        x,
        y,
        label: `放置「${BUILDING_SHORT_NAME[this.movingBlueprint.blueprint.type]}」於 (${x},${y})？`,
      });
      return;
    }

    this.executeMovePlace(x, y);
  }

  private executeMovePlace(x: number, y: number): void {
    if (!this.movingBlueprint) return;
    const placed = this.sim.placeMovedBlueprint(
      this.movingBlueprint.blueprint,
      x,
      y,
      this.buildDir,
    );
    if (!placed.ok || !placed.building) {
      this.callbacks.onToast(placed.reason || '無法放於此處', 'warn');
      return;
    }
    this.movingBlueprint = null;
    this.selectedBuildingId = placed.building.id;
    this.callbacks.onSelectBuilding(placed.building.id);
    this.callbacks.onToast('已無損搬移建築（設定與緩衝保留）');
  }

  public update(_time: number, deltaMs: number): void {
    const clampedDeltaSec = Math.min(deltaMs / 1000, 0.1);
    this.lastDeltaSec = clampedDeltaSec;
    this.animTime += clampedDeltaSec;

    if (!this.externalPaused && this.speedMultiplier > 0) {
      this.sim.step(clampedDeltaSec * this.speedMultiplier);
    }

    this.updateVisualBeltTrackers(clampedDeltaSec);
    if (this.useArtSprites) {
      const targetOverlay = this.activeTool !== 'select' || this.altKeyDown ? 1 : 0;
      const step = Math.min(1, clampedDeltaSec * 7.5);
      this.blueprintOverlayAlpha += (targetOverlay - this.blueprintOverlayAlpha) * step;
      if (Math.abs(targetOverlay - this.blueprintOverlayAlpha) < 0.01) {
        this.blueprintOverlayAlpha = targetOverlay;
      }
      this.floorGfx.setAlpha(this.blueprintOverlayAlpha);
      this.stepSliceVisualFx(clampedDeltaSec);
      this.stepBaseAtmosphereFx(clampedDeltaSec);
    }
    this.renderFrame();

    this.uiSyncAccum += clampedDeltaSec;
    if (this.uiSyncAccum >= 0.1) {
      this.uiSyncAccum = 0;
      this.callbacks.onTelemetryTick();
    }
  }

  /** Compute Test Range stand + dummy anchor coordinates right beside Warehouse Port */
  private getTestRangeAnchors(): {
    standX: number;
    standY: number;
    dummyX: number;
    dummyY: number;
    wallX: number;
  } | null {
    const wh = this.sim.getWarehousePort();
    if (!wh) return null;
    const cols = this.sim.config.gridCols;
    const dirSign = wh.x + 3 < cols ? 1 : -1;
    const standTileX = wh.x + dirSign * 1.1;
    const dummyTileX = wh.x + dirSign * 3.1;
    const wallTileX = wh.x + dirSign * 3.75;
    const standY = this.gridOriginY + (wh.y + 0.5) * TILE_SIZE;
    return {
      standX: this.gridOriginX + (standTileX + 0.5) * TILE_SIZE,
      standY,
      dummyX: this.gridOriginX + (dummyTileX + 0.5) * TILE_SIZE,
      dummyY: standY,
      wallX: this.gridOriginX + (wallTileX + 0.5) * TILE_SIZE,
    };
  }

  /** Trigger a visual-only Thaw Reveal celebration burst above the Thawer at grid (tx, ty) */
  public triggerThawRevealFx(tx: number, ty: number, label: string, color = 0xfbbf24): void {
    this.thawRevealBursts.push({
      tx,
      ty,
      label,
      color,
      life: 3.4,
      maxLife: 3.4,
    });
    const { cx, cy } = this.tileCenter(tx, ty);
    this.testRings.push({ x: cx, y: cy, r: 8, maxR: 54, color, life: 0.65, maxLife: 0.65 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.testSparks.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * (70 + Math.random() * 80),
        vy: Math.sin(a) * (70 + Math.random() * 80),
        color,
        life: 0.5,
        maxLife: 0.5,
        size: 3.4,
      });
    }
  }

  /** Fire a visual-only test volley at the Base Test Dummy beside Warehouse to preview affix projectiles */
  public fireTestDummy(
    affixes: string[],
    baseWeapon: 'rifle' | 'shotgun' = 'rifle',
    label = '制式步槍',
  ): boolean {
    const anchors = this.getTestRangeAnchors();
    if (!anchors) return false;

    const dirSign = anchors.dummyX >= anchors.standX ? 1 : -1;
    const hasRicochet = affixes.includes('ricochet_prism');
    const hasPierce = affixes.includes('pierce_through');
    const hasRecoil = affixes.includes('recoil_blast');
    const hasMagnet = affixes.includes('magnet_scavenge');
    const hasDeepfreeze = affixes.includes('perfect_deepfreeze');
    const hasGreed = affixes.includes('greed_coldfront');

    let color = 0xfbbf24;
    if (hasRecoil) color = 0xf97316;
    else if (hasPierce) color = 0xc084fc;
    else if (hasRicochet) color = 0x67e8f9;
    else if (hasDeepfreeze) color = 0x2dd4bf;
    else if (hasGreed) color = 0xe879f9;
    else if (hasMagnet) color = 0xfde047;

    const pellets = baseWeapon === 'shotgun' ? 5 : 3;
    const speed = 380;
    for (let i = 0; i < pellets; i++) {
      const spread = baseWeapon === 'shotgun' ? (i - 2) * 0.08 : (i - 1) * 0.03;
      const startX = anchors.standX - i * dirSign * 14;
      const startY = anchors.standY + (i - Math.floor(pellets / 2)) * 3;
      this.testShots.push({
        x: startX,
        y: startY,
        prevX: startX,
        prevY: startY,
        vx: Math.cos(spread) * speed * dirSign,
        vy: Math.sin(spread) * speed,
        color,
        radius: hasRecoil ? 5.2 : 3.6,
        life: 0.9,
        maxLife: 0.9,
        hitDummy: false,
        affixes: [...affixes],
      });
    }

    if (hasRecoil) {
      this.dummyRecoilOffset = -dirSign * 22;
      this.testRings.push({
        x: anchors.standX,
        y: anchors.standY,
        r: 6,
        maxR: 34,
        color: 0xf97316,
        life: 0.35,
        maxLife: 0.35,
      });
    }
    this.dummyFeedbackText = `試射：${label}`;
    this.dummyFeedbackSec = 2.4;
    return true;
  }

  private stepSliceVisualFx(dt: number): void {
    if (this.dummyHitFlashSec > 0) this.dummyHitFlashSec = Math.max(0, this.dummyHitFlashSec - dt);
    if (this.dummyFeedbackSec > 0) this.dummyFeedbackSec = Math.max(0, this.dummyFeedbackSec - dt);
    if (Math.abs(this.dummyRecoilOffset) > 0.2) {
      this.dummyRecoilOffset *= Math.pow(0.08, dt);
    } else {
      this.dummyRecoilOffset = 0;
    }

    const anchors = this.getTestRangeAnchors();
    const newSplits: typeof this.testShots = [];
    this.testShots = this.testShots.filter((s) => {
      s.prevX = s.x;
      s.prevY = s.y;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0) return false;

      if (anchors && !s.isSplit && !s.hitDummy && Math.hypot(s.x - anchors.dummyX, s.y - anchors.dummyY) <= 20) {
        s.hitDummy = true;
        this.dummyHitFlashSec = 0.2;
        const hasRicochet = s.affixes.includes('ricochet_prism');
        const hasPierce = s.affixes.includes('pierce_through');
        const hasRecoil = s.affixes.includes('recoil_blast');
        const hasMagnet = s.affixes.includes('magnet_scavenge');
        const hasDeepfreeze = s.affixes.includes('perfect_deepfreeze');
        const hasGreed = s.affixes.includes('greed_coldfront');

        for (let k = 0; k < 6; k++) {
          const a = Math.random() * Math.PI * 2;
          this.testSparks.push({
            x: anchors.dummyX,
            y: anchors.dummyY,
            vx: Math.cos(a) * (60 + Math.random() * 110),
            vy: Math.sin(a) * (60 + Math.random() * 110),
            color: s.color,
            life: 0.35,
            maxLife: 0.35,
            size: 3.0,
          });
        }

        if (hasRicochet) {
          const baseAng = Math.atan2(s.vy, s.vx);
          for (const off of [-0.72, 0.72]) {
            const ang = baseAng + off;
            newSplits.push({
              x: anchors.dummyX,
              y: anchors.dummyY,
              prevX: anchors.dummyX,
              prevY: anchors.dummyY,
              vx: Math.cos(ang) * 320,
              vy: Math.sin(ang) * 320,
              color: 0xa5f3fc,
              radius: 3.0,
              life: 0.38,
              maxLife: 0.38,
              hitDummy: true,
              affixes: [],
              isSplit: true,
            });
          }
          this.testRings.push({ x: anchors.dummyX, y: anchors.dummyY, r: 6, maxR: 32, color: 0x67e8f9, life: 0.28, maxLife: 0.28 });
        }
        if (hasRecoil) {
          this.testRings.push({ x: anchors.dummyX, y: anchors.dummyY, r: 8, maxR: 54, color: 0xf97316, life: 0.36, maxLife: 0.36 });
        }
        if (hasDeepfreeze) {
          this.testRings.push({ x: anchors.dummyX, y: anchors.dummyY, r: 6, maxR: 44, color: 0x2dd4bf, life: 0.42, maxLife: 0.42 });
        }
        if (hasGreed) {
          this.testRings.push({ x: anchors.dummyX, y: anchors.dummyY, r: 6, maxR: 42, color: 0xe879f9, life: 0.4, maxLife: 0.4 });
        }
        if (hasMagnet) {
          this.testRings.push({ x: anchors.standX, y: anchors.standY, r: 8, maxR: 46, color: 0xfbbf24, life: 0.36, maxLife: 0.36 });
          for (let m = 0; m < 3; m++) {
            this.testMagnetCubes.push({
              x: anchors.dummyX + (Math.random() - 0.5) * 34,
              y: anchors.dummyY + (m - 1) * 18,
              tx: anchors.standX,
              ty: anchors.standY,
              life: 0.45,
              maxLife: 0.45,
            });
          }
        }

        // Pierce Through continues right through the dummy AND through the thin test wall!
        if (hasPierce) {
          this.testRings.push({ x: anchors.wallX, y: anchors.dummyY, r: 4, maxR: 26, color: 0xc084fc, life: 0.3, maxLife: 0.3 });
          return true;
        }
        return false;
      }
      return true;
    });
    if (newSplits.length > 0) this.testShots.push(...newSplits);

    this.testRings = this.testRings.filter((rg) => {
      rg.life -= dt;
      const t = 1 - Math.max(0, rg.life / rg.maxLife);
      rg.r = Phaser.Math.Linear(6, rg.maxR, t);
      return rg.life > 0;
    });

    this.testSparks = this.testSparks.filter((pt) => {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.9;
      pt.vy *= 0.9;
      pt.life -= dt;
      return pt.life > 0;
    });

    this.testMagnetCubes = this.testMagnetCubes.filter((c) => {
      c.life -= dt;
      c.x = Phaser.Math.Linear(c.x, c.tx, Math.min(1, dt * 8));
      c.y = Phaser.Math.Linear(c.y, c.ty, Math.min(1, dt * 8));
      return c.life > 0;
    });

    this.thawRevealBursts = this.thawRevealBursts.filter((b) => {
      b.life -= dt;
      return b.life > 0;
    });
  }

  /** v1.3 Ambient blizzard snow, warm Furnace radial breathing light, and running machine steam/sparks/embers */
  private stepBaseAtmosphereFx(dt: number): void {
    const padX = 280;
    const padY = 220;
    const minX = -padX;
    const maxX = this.worldWidth + padX;
    const minY = -padY;
    const maxY = this.worldHeight + padY;

    for (const s of this.snowflakes) {
      const sway = Math.sin(this.animTime * 1.35 + s.phase) * (s.layer === 1 ? 14 : 7);
      s.x += (s.vx + sway) * dt;
      s.y += s.vy * dt;
      if (s.x < minX) s.x = maxX;
      if (s.x > maxX) s.x = minX;
      if (s.y > maxY) {
        s.y = minY;
        s.x = minX + Math.random() * (maxX - minX);
      }
    }

    // Update Furnace ADD radial warm lights (organic flickering hearth warmth illuminating floor & nearby machines)
    const atmo = this.getEffectiveAtmosphere();
    if (this.furnaceLightFloor && this.furnaceLightTop) {
      const showGlow = atmo.enableFurnaceGlow;
      this.furnaceLightFloor.setVisible(showGlow);
      this.furnaceLightTop.setVisible(showGlow);
      if (showGlow) {
        const breath =
          0.5 +
          0.35 * Math.sin(this.animTime * 2.15) +
          0.15 * Math.sin(this.animTime * 5.8 + 0.7);
        const lvlScale = 1.0 + atmo.furnaceProgressFrac * 0.25 + (atmo.furnaceUpgraded ? 0.14 : 0);
        const floorDiam = (510 + breath * 46) * lvlScale;
        const topDiam = (420 + breath * 36) * lvlScale;
        const tint = this.sim.isThrottled ? 0xff9a5c : 0xffc778;
        this.furnaceLightFloor
          .setDisplaySize(floorDiam, floorDiam)
          .setAlpha(0.62 + breath * 0.16)
          .setTint(tint);
        this.furnaceLightTop
          .setDisplaySize(topDiam, topDiam)
          .setAlpha(0.2 + breath * 0.08)
          .setTint(tint);
      }
    }

    // Emit procedural machine work particles (capped for steady 60 FPS)
    this.particleSpawnAccum += dt;
    if (this.particleSpawnAccum >= 0.075 && this.machineParticles.length < 72) {
      this.particleSpawnAccum = 0;
      const buildings = this.sim.getAllBuildings();
      for (const b of buildings) {
        if (this.machineParticles.length >= 72) break;
        if (b.type === 'furnace') {
          // Warm rising furnace embers
          if (Math.random() < 0.42) {
            const fx = this.gridOriginX + (b.x + 1) * TILE_SIZE + (Math.random() - 0.5) * 34;
            const fy = this.gridOriginY + (b.y + 0.75) * TILE_SIZE + (Math.random() - 0.5) * 18;
            this.machineParticles.push({
              kind: 'ember',
              x: fx,
              y: fy,
              vx: -10 + Math.random() * 14,
              vy: -24 - Math.random() * 20,
              r: 1.5 + Math.random() * 1.4,
              life: 0.9 + Math.random() * 0.65,
              maxLife: 1.55,
              color: Math.random() < 0.5 ? 0xfbbf24 : 0xf97316,
            });
          }
        } else if (b.type === 'thawer' && (b.activeItem !== null || b.progress > 0.01)) {
          // Rising white/icy steam puffs when thawing
          const isFast = b.thawMode === 'fast';
          if (Math.random() < (isFast ? 0.68 : 0.42)) {
            const { cx, cy } = this.tileCenter(b.x, b.y);
            this.machineParticles.push({
              kind: 'steam',
              x: cx + (Math.random() - 0.5) * 16,
              y: cy - 10 + (Math.random() - 0.5) * 6,
              vx: -8 + (Math.random() - 0.5) * 10,
              vy: -(16 + Math.random() * (isFast ? 18 : 10)),
              r: isFast ? 4.4 : 3.5,
              life: 0.75 + Math.random() * 0.45,
              maxLife: 1.2,
              color: isFast ? 0xffe4e6 : 0xe0f2fe,
            });
          }
        } else if (b.type === 'processor' && (b.activeItem !== null || b.progress > 0.01)) {
          // Bright orange forge sparks during machining
          if (Math.random() < 0.58) {
            const { cx, cy } = this.tileCenter(b.x, b.y);
            const ang = -Math.PI * 0.5 + (Math.random() - 0.5) * 2.2;
            const spd = 28 + Math.random() * 44;
            this.machineParticles.push({
              kind: 'spark',
              x: cx + (Math.random() - 0.5) * 12,
              y: cy - 4 + (Math.random() - 0.5) * 8,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 8,
              r: 1.4 + Math.random() * 1.1,
              life: 0.28 + Math.random() * 0.22,
              maxLife: 0.5,
              color: Math.random() < 0.4 ? 0xfef08a : 0xf97316,
            });
          }
        }
      }
    }

    // Advance & prune machine particles
    this.machineParticles = this.machineParticles.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) return false;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'steam') {
        p.r += dt * 5.2;
        p.vx *= 0.96;
      } else if (p.kind === 'spark') {
        p.vy += 88 * dt;
        p.vx *= 0.95;
      } else if (p.kind === 'ember') {
        p.x += Math.sin(this.animTime * 5 + p.y * 0.1) * 8 * dt;
      }
      return true;
    });
  }

  /**
   * Purely visual tracker so items remain unmistakable on conveyor belts even at 10x speed,
   * and stalled/jammed tiles pulse clearly so bottlenecks are readable without telemetry.
   */
  private updateVisualBeltTrackers(dtReal: number): void {
    const activeIds = new Set<number>();
    const all = this.sim.getAllBuildings();

    for (const b of all) {
      if (b.type !== 'belt' && b.type !== 'splitter') continue;
      activeIds.add(b.id);

      const prev = this.prevTransitMap.get(b.id);
      const curr = b.transitItem;

      // Detect an item just exited this tile (or cycled through within a single 10x frame!)
      if (prev && (!curr || curr.id !== prev.id)) {
        // Keep a brief real-time glide trail at accelerated speeds so eyes track flow easily
        const glideDur = this.speedMultiplier >= 4 ? 0.36 : 0.14;
        this.visualGlides.set(b.id, {
          state: prev.state,
          outputId: prev.outputId,
          isWeaponCore: prev.isWeaponCore,
          fromDir: prev.fromDir,
          toDir: prev.toDir,
          elapsedRealSec: 0,
          durationRealSec: glideDur,
        });
      }

      if (curr) {
        const fromD: Direction =
          b.transitFromDir !== null ? b.transitFromDir : (((b.dir + 2) % 4) as Direction);
        this.prevTransitMap.set(b.id, {
          id: curr.id,
          state: curr.state,
          outputId: curr.outputId,
          isWeaponCore: curr.isWeaponCore,
          fromDir: fromD,
          toDir: b.dir,
        });
      } else {
        this.prevTransitMap.delete(b.id);
      }

      // Stall detector: item sitting at end of belt/splitter waiting for downstream
      const isStalled = curr !== null && b.transitProgress >= 0.97;
      if (isStalled) {
        this.stallTimers.set(b.id, (this.stallTimers.get(b.id) ?? 0) + dtReal);
      } else {
        this.stallTimers.set(b.id, 0);
      }
    }

    // Advance & prune visual glides
    for (const [id, g] of this.visualGlides.entries()) {
      g.elapsedRealSec += dtReal;
      if (!activeIds.has(id) || g.elapsedRealSec >= g.durationRealSec) {
        this.visualGlides.delete(id);
      }
    }
  }

  private acquireLabel(
    x: number,
    y: number,
    text: string,
    color = '#e2ecf8',
    fontSize = '11px',
    bgColor?: string,
  ): Phaser.GameObjects.Text {
    let lbl: Phaser.GameObjects.Text;
    if (this.activeLabelCount < this.labelPool.length) {
      lbl = this.labelPool[this.activeLabelCount];
      lbl.setVisible(true);
    } else {
      lbl = this.add
        .text(x, y, text, {
          fontFamily: 'JetBrains Mono, Noto Sans TC, sans-serif',
          fontSize,
          fontStyle: 'bold',
          color,
        })
        .setOrigin(0.5)
        .setDepth(12);
      this.labelPool.push(lbl);
    }
    this.activeLabelCount++;
    lbl.setPosition(x, y);
    lbl.setText(text);
    lbl.setStyle({
      fontFamily: 'JetBrains Mono, Noto Sans TC, sans-serif',
      fontSize,
      fontStyle: 'bold',
      color,
      backgroundColor: bgColor ?? '',
      padding: bgColor ? { x: 3, y: 1 } : { x: 0, y: 0 },
    });
    return lbl;
  }

  private hideUnusedLabels(): void {
    for (let i = this.activeLabelCount; i < this.labelPool.length; i++) {
      this.labelPool[i].setVisible(false);
    }
  }

  private acquireSprite(
    key: string,
    x: number,
    y: number,
    width: number,
    height: number,
    depth: number,
  ): Phaser.GameObjects.Image {
    let img: Phaser.GameObjects.Image;
    if (this.activeSpriteCount < this.buildingSpritePool.length) {
      img = this.buildingSpritePool[this.activeSpriteCount];
      if (img.texture.key !== key) img.setTexture(key);
      img.setVisible(true);
    } else {
      img = this.add.image(x, y, key).setOrigin(0.5, 0.5);
      this.buildingSpritePool.push(img);
    }
    this.activeSpriteCount++;
    img.setPosition(x, y).setDisplaySize(width, height).setDepth(depth).clearTint().setAlpha(1);
    return img;
  }

  private hideUnusedSprites(): void {
    for (let i = this.activeSpriteCount; i < this.buildingSpritePool.length; i++) {
      this.buildingSpritePool[i].setVisible(false);
    }
  }

  /** Deterministic pseudo-random helper [0, 1) for static floor weathering & snowdrifts */
  private staticHash(seed: number): number {
    const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  /** Draw de-noised steel deck + snow-buried tundra perimeter (Art Mode) + blueprint heat-zone overlay */
  public drawFloor(): void {
    const g = this.floorGfx;
    g.clear();

    const cols = this.sim.config.gridCols;
    const rows = this.sim.config.gridRows;
    const art = this.useArtSprites;
    const hasFloorTex = art && this.hasSprite(BASE_SPRITE_KEYS.floor);
    const gx = this.gridOriginX;
    const gy = this.gridOriginY;
    const gw = cols * TILE_SIZE;
    const gh = rows * TILE_SIZE;
    const fx = this.sim.config.furnaceOriginX;
    const fy = this.sim.config.furnaceOriginY;

    // v1.3 Art Mode static environment: arctic tundra backdrop + de-noised weathered deck + snow-buried edges
    if (art && this.tundraBgGfx && this.floorWeatherGfx) {
      const tb = this.tundraBgGfx;
      const fw = this.floorWeatherGfx;
      tb.clear();
      fw.clear();

      // 1. Vast surrounding arctic snowfield (extends far outside outpost so zoom/pan never shows empty void)
      const pad = 460;
      tb.fillStyle(0x07101c, 1);
      tb.fillRect(gx - pad, gy - pad, gw + pad * 2, gh + pad * 2);

      // Base dark brushed-steel deck slab underneath the muted floorTileSprite
      tb.fillStyle(0x101a26, 1);
      tb.fillRect(gx, gy, gw, gh);

      // 2. De-noising weathered steel plate variation (breaks up tile repetition without harsh ovals!)
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const px = gx + x * TILE_SIZE;
          const py = gy + y * TILE_SIZE;
          const h1 = this.staticHash(x * 37 + y * 97 + 11);
          const h2 = this.staticHash(x * 53 + y * 131 + 29);

          // Soft alternating weathered steel deck plate tone
          const plateCol = h1 < 0.36 ? 0x0c1520 : h1 < 0.72 ? 0x131f2e : 0x182636;
          fw.fillStyle(plateCol, 0.32 + h2 * 0.16);
          fw.fillRect(px, py, TILE_SIZE, TILE_SIZE);

          // Very faint recessed welded-plate seam (almost invisible unless zoomed in)
          fw.lineStyle(1, 0x070d16, 0.2);
          fw.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
        }
      }

      // 3. Grounded circular iron hearth pad beneath the 2x2 Core Furnace
      const fCx = gx + (fx + 1) * TILE_SIZE;
      const fCy = gy + (fy + 1) * TILE_SIZE;
      fw.fillStyle(0x0b121b, 0.56);
      fw.fillCircle(fCx, fCy, TILE_SIZE * 1.56);
      fw.lineStyle(1.6, 0x3b2c24, 0.45);
      fw.strokeCircle(fCx, fCy, TILE_SIZE * 1.5);
      fw.fillStyle(0x2a180d, 0.3);
      fw.fillCircle(fCx, fCy, TILE_SIZE * 1.14);
    }

    // 5. Blueprint grid + heat-zone rings (in Art Mode, faded to 0 in default select mode & revealed on Build/Alt!)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = gx + x * TILE_SIZE;
        const py = gy + y * TILE_SIZE;
        const ring = this.sim.getHeatRing(x, y);

        let fill = art ? 0x162433 : 0x0e1928;
        let fillAlpha = art ? 0.08 : 0.96;
        let border = art ? 0x6488ad : 0x1e2e45;
        let borderAlpha = art ? 0.28 : 0.6;

        if (ring === 0) {
          fill = art ? 0x451a0a : 0x2b160d;
          fillAlpha = art ? 0.22 : 0.96;
          border = 0xf97316;
          borderAlpha = 0.65;
        } else if (ring === 1) {
          fill = art ? 0x431c0d : 0x241711;
          fillAlpha = art ? 0.16 : 0.96;
          border = 0xf97316;
          borderAlpha = 0.4;
        } else if (ring <= this.sim.config.heatZoneGoldenMaxRing) {
          fill = art ? 0x1d2b38 : 0x16222c;
          fillAlpha = art ? 0.07 : 0.96;
          border = art ? 0xd4b65e : 0xcab151;
          borderAlpha = art ? 0.24 : 0.24;
        } else {
          fill = art ? 0x0e1c2b : 0x0b1524;
          fillAlpha = art ? 0.14 : 0.96;
          border = art ? 0x558ab3 : 0x38bdf8;
          borderAlpha = art ? 0.22 : 0.2;
        }

        g.fillStyle(fill, fillAlpha);
        g.fillRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        g.lineStyle(1, border, borderAlpha);
        g.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
      }
    }

    const gLeft = Math.max(0, fx - 5);
    const gTop = Math.max(0, fy - 5);
    const gRight = Math.min(cols - 1, fx + 1 + 5);
    const gBottom = Math.min(rows - 1, fy + 1 + 5);
    g.lineStyle(1.5, 0xeab308, hasFloorTex ? 0.45 : 0.32);
    g.strokeRect(
      gx + gLeft * TILE_SIZE + 1,
      gy + gTop * TILE_SIZE + 1,
      (gRight - gLeft + 1) * TILE_SIZE - 2,
      (gBottom - gTop + 1) * TILE_SIZE - 2,
    );

    g.lineStyle(1.5, 0xf97316, hasFloorTex ? 0.6 : 0.45);
    g.strokeRect(
      gx + (fx - 1) * TILE_SIZE + 1,
      gy + (fy - 1) * TILE_SIZE + 1,
      4 * TILE_SIZE - 2,
      4 * TILE_SIZE - 2,
    );
  }

  /** Detect whether a belt tile is rate-limiting an upstream Unload/Splitter that still has cargo */
  private isBeltSaturated(b: Building): boolean {
    if (b.type !== 'belt' || b.acceptCooldownSec <= 0.1) return false;
    const dirs: Direction[] = [0, 1, 2, 3];
    for (const d of dirs) {
      if (d === b.dir) continue;
      const delta = DIR_DELTA[d];
      const neighbor = this.sim.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
      if (!neighbor) continue;
      if (neighbor.type === 'unload' && neighbor.outputBuffer.length > 0) return true;
      if (neighbor.type === 'splitter' && neighbor.transitItem !== null) return true;
      if (neighbor.type === 'belt' && neighbor.transitItem !== null && neighbor.transitProgress >= 0.95) {
        return true;
      }
    }
    return false;
  }

  private getEffectiveAtmosphere(): BaseAtmosphereState {
    if (this.getAtmosphere) return this.getAtmosphere();
    return {
      enableVignette: this.useArtSprites,
      enableFurnaceGlow: true,
      enableBeaconAura: this.useArtSprites,
      furnaceProgressFrac: 0,
      furnaceUpgraded: false,
    };
  }

  private isBuildingHovered(b: Building): boolean {
    if (!this.hoverTile) return false;
    if (b.type === 'furnace') {
      return (
        this.hoverTile.x >= b.x &&
        this.hoverTile.x <= b.x + 1 &&
        this.hoverTile.y >= b.y &&
        this.hoverTile.y <= b.y + 1
      );
    }
    return this.hoverTile.x === b.x && this.hoverTile.y === b.y;
  }

  /** Render ambient blizzard snow particles + machine steam/sparks/embers (Art Mode) */
  private drawBaseAtmosphereFx(): void {
    const g = this.ambientFxGfx;
    g.clear();

    const fCx = this.gridOriginX + (this.sim.config.furnaceOriginX + 1) * TILE_SIZE;
    const fCy = this.gridOriginY + (this.sim.config.furnaceOriginY + 1) * TILE_SIZE;

    // 1. Machine procedural steam puffs, forge sparks & rising furnace embers
    for (const p of this.machineParticles) {
      const ratio = Math.max(0, Math.min(1, p.life / p.maxLife));
      if (p.kind === 'steam') {
        const a = Math.sin(ratio * Math.PI) * 0.36;
        g.fillStyle(p.color, a);
        g.fillCircle(p.x, p.y, p.r);
      } else if (p.kind === 'spark') {
        g.fillStyle(p.color, ratio * 0.95);
        g.fillCircle(p.x, p.y, p.r);
        g.lineStyle(1.2, 0xfef08a, ratio * 0.7);
        g.lineBetween(p.x, p.y, p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      } else {
        g.fillStyle(p.color, ratio * 0.85);
        g.fillCircle(p.x, p.y, p.r);
      }
    }

    // 2. Diagonal drifting snowflakes (subtly tinted warm amber inside the Furnace light cone!)
    for (const s of this.snowflakes) {
      const dist = Math.hypot(s.x - fCx, s.y - fCy);
      const col = dist < 210 ? 0xffedd5 : s.layer === 1 ? 0xe0f2fe : 0xbae6fd;
      g.fillStyle(col, s.alpha);
      g.fillCircle(s.x, s.y, s.r);
      if (s.layer === 1) {
        g.lineStyle(0.9, col, s.alpha * 0.45);
        g.lineBetween(s.x, s.y, s.x - s.vx * 0.06, s.y - s.vy * 0.06);
      }
    }
  }

  private renderFrame(): void {
    this.renderTickCounter++;
    this.activeLabelCount = 0;
    this.activeSpriteCount = 0;
    this.buildingGfx.clear();
    this.overlayGfx.clear();
    this.itemGfx.clear();
    this.ghostGfx.clear();
    this.vignetteGfx.clear();

    const buildings = this.sim.getAllBuildings();

    // Pass 1: Belts & Splitters
    for (const b of buildings) {
      if (b.type === 'belt' || b.type === 'splitter') {
        this.drawBuilding(b);
      }
    }

    // Pass 2: Machines, Furnace, Ports
    for (const b of buildings) {
      if (b.type !== 'belt' && b.type !== 'splitter') {
        this.drawBuilding(b);
      }
    }

    // Pass 3: Smoothly interpolated moving & stalled items on Belts & Splitters (depth 8/9)
    for (const b of buildings) {
      if (b.type !== 'belt' && b.type !== 'splitter') continue;
      if (b.transitItem) {
        const stalled = (this.stallTimers.get(b.id) ?? 0) > 0.15;
        this.drawTransitItem(
          b,
          b.transitItem.state,
          b.transitProgress,
          b.transitFromDir,
          stalled,
          1,
          b.transitItem.outputId,
          b.transitItem.isWeaponCore,
          b.transitItem.id,
        );
      } else {
        const glide = this.visualGlides.get(b.id);
        if (glide) {
          const t = Math.min(1, glide.elapsedRealSec / glide.durationRealSec);
          this.drawTransitItem(
            b,
            glide.state,
            0.25 + t * 0.75,
            glide.fromDir,
            false,
            0.9 * (1 - t * 0.35),
            glide.outputId,
            glide.isWeaponCore,
          );
        }
      }
    }

    // Prune stale smooth item positions (items that entered machines/warehouse)
    if (this.itemSmoothPos.size > 0) {
      for (const [id, entry] of this.itemSmoothPos.entries()) {
        if (this.renderTickCounter - entry.seenTick > 3) {
          this.itemSmoothPos.delete(id);
        }
      }
    }

    // Pass 3.5: v1.2 Slice-Only Base Test Dummy beside Warehouse + Thaw Reveal Moment Bursts
    if (this.useArtSprites) {
      this.drawSliceTestRangeAndBursts();
      this.drawBaseAtmosphereFx();
    }

    // Pass 4: Blueprint / Move / Confirm Highlight Ghost
    this.drawGhost();

    // Pass 5: Deep cold-blue blizzard storm perimeter vignette (v1.3 natural warm-core vs cold-tundra framing)
    if (this.useArtSprites) {
      const atmo = this.getEffectiveAtmosphere();
      if (atmo.enableVignette) {
        const vg = this.vignetteGfx;
        const gx = this.gridOriginX;
        const gy = this.gridOriginY;
        const gw = this.sim.config.gridCols * TILE_SIZE;
        const gh = this.sim.config.gridRows * TILE_SIZE;
        // Soft cold-blue storm edge framing the snow-buried outpost perimeter
        const bands: Array<[number, number, number]> = [
          [96, 0x06101d, 0.14],
          [56, 0x050e1a, 0.18],
          [28, 0x040b16, 0.24],
          [12, 0x030811, 0.32],
        ];
        for (const [bw, col, a] of bands) {
          vg.lineStyle(bw, col, a);
          vg.strokeRoundedRect(gx - 28 + bw * 0.5, gy - 28 + bw * 0.5, gw + 56 - bw, gh + 56 - bw, 28);
        }
      }
    }

    this.hideUnusedSprites();
    this.hideUnusedLabels();
  }

  /** Draw the Base Test Dummy beside the Warehouse Port, live test-fire affix FX, and Thaw Reveal bursts */
  private drawSliceTestRangeAndBursts(): void {
    const g = this.itemGfx;
    const ov = this.overlayGfx;
    const anchors = this.getTestRangeAnchors();

    if (anchors) {
      const { standX, standY, dummyX, dummyY, wallX } = anchors;
      const sx = standX + this.dummyRecoilOffset;
      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 4.2);

      // Subtle dashed firing lane beside Warehouse (stronger only when firing or in blueprint mode)
      const laneAlpha = this.dummyFeedbackSec > 0 ? 0.35 : 0.12 + this.blueprintOverlayAlpha * 0.2;
      ov.lineStyle(1.2, 0xfbbf24, laneAlpha);
      ov.lineBetween(standX, standY, dummyX, dummyY);

      // Firing stand pedestal (moves back briefly on Recoil Blast!)
      ov.fillStyle(0x030712, 0.48);
      ov.fillEllipse(sx, standY + 11, 28, 10);
      ov.fillStyle(0x0f172a, 0.88);
      ov.fillRoundedRect(sx - 10, standY - 10, 20, 20, 5);
      ov.lineStyle(1.5, 0xf59e0b, 0.72);
      ov.strokeRoundedRect(sx - 10, standY - 10, 20, 20, 5);
      ov.fillStyle(0xfef08a, 0.88);
      ov.fillCircle(sx, standY, 3.4);

      // Thin steel/wood test partition behind dummy (visualizes Pierce Through!)
      ov.fillStyle(0x030712, 0.42);
      ov.fillEllipse(wallX + 1, dummyY + 21, 16, 7);
      ov.fillStyle(0x475569, 0.88);
      ov.fillRoundedRect(wallX - 3.5, dummyY - 20, 7, 40, 3);
      ov.lineStyle(1.2, 0x94a3b8, 0.8);
      ov.strokeRoundedRect(wallX - 3.5, dummyY - 20, 7, 40, 3);

      // Target Dummy beside Warehouse (inanimate wooden/steel bullseye dummy — never a living enemy!)
      const flash = this.dummyHitFlashSec > 0;
      ov.fillStyle(0x020617, 0.32);
      ov.fillEllipse(dummyX + 1, dummyY + 18, 38, 14);
      ov.fillStyle(0x020617, 0.62);
      ov.fillEllipse(dummyX, dummyY + 17, 26, 9);
      // Stand pole + crossbeam
      ov.fillStyle(0x78350f, 1);
      ov.fillRect(dummyX - 2.5, dummyY - 10, 5, 27);
      ov.fillRect(dummyX - 13, dummyY - 6, 26, 4.5);
      // Target bullseye torso
      ov.fillStyle(flash ? 0xffffff : 0x1e293b, 1);
      ov.fillCircle(dummyX, dummyY - 4, 13);
      ov.lineStyle(2.2, flash ? 0xfef08a : 0xf43f5e, 0.94);
      ov.strokeCircle(dummyX, dummyY - 4, 13);
      ov.lineStyle(1.8, 0xfef2f2, 0.88);
      ov.strokeCircle(dummyX, dummyY - 4, 7.5);
      ov.fillStyle(flash ? 0xfbbf24 : 0xef4444, 1);
      ov.fillCircle(dummyX, dummyY - 4, 3.2);
      // Subtle warm clickable halo
      ov.lineStyle(1.2, 0xfbbf24, 0.16 + pulse * 0.18);
      ov.strokeCircle(dummyX, dummyY - 4, 17.5 + pulse * 1.6);

      // Show Test Dummy label only on hover, while test-firing, or in blueprint mode (zero idle clutter)
      const dummyTile = this.worldToTile(dummyX, dummyY);
      const dummyHovered =
        this.hoverTile !== null &&
        dummyTile !== null &&
        Math.abs(this.hoverTile.x - dummyTile.x) <= 1 &&
        this.hoverTile.y === dummyTile.y;
      if (dummyHovered || this.dummyFeedbackSec > 0 || this.blueprintOverlayAlpha > 0.25) {
        this.acquireLabel(
          dummyX,
          dummyY - 26,
          '🎯 試射假人靶',
          '#fde68a',
          '10px',
          'rgba(8,14,24,0.88)',
        );
      }
      if (this.dummyFeedbackSec > 0 && this.dummyFeedbackText) {
        this.acquireLabel(
          (standX + dummyX) * 0.5,
          dummyY + 25,
          this.dummyFeedbackText,
          '#67e8f9',
          '10px',
          'rgba(8,14,24,0.92)',
        );
      }
    }

    // Render live test-fire trajectories, rings, sparks & magnet demo cubes
    for (const c of this.testMagnetCubes) {
      g.fillStyle(0xfde047, Math.min(1, c.life / c.maxLife));
      g.fillRoundedRect(c.x - 5, c.y - 5, 10, 10, 2);
      g.lineStyle(1.2, 0xffffff, 0.9);
      g.strokeRoundedRect(c.x - 5, c.y - 5, 10, 10, 2);
    }
    for (const s of this.testShots) {
      g.lineStyle(s.radius * 1.1, s.color, 0.95);
      g.lineBetween(s.prevX, s.prevY, s.x, s.y);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(s.x, s.y, s.radius);
    }
    for (const rg of this.testRings) {
      const a = Math.max(0, rg.life / rg.maxLife);
      g.lineStyle(3 * a + 1, rg.color, a * 0.95);
      g.strokeCircle(rg.x, rg.y, rg.r);
      g.fillStyle(rg.color, a * 0.16);
      g.fillCircle(rg.x, rg.y, rg.r);
    }
    for (const pt of this.testSparks) {
      g.fillStyle(pt.color, Math.max(0, pt.life / pt.maxLife));
      g.fillCircle(pt.x, pt.y, pt.size);
    }

    // Render Thaw Reveal celebration beam & floating banner over Thawer
    for (const burst of this.thawRevealBursts) {
      const a = Math.min(1, burst.life / 0.8);
      const { cx, cy } = this.tileCenter(burst.tx, burst.ty);
      const rise = (1 - burst.life / burst.maxLife) * 20;
      g.fillStyle(burst.color, 0.22 * a);
      g.fillRect(cx - 18, cy - 64, 36, 64);
      g.lineStyle(2.5, burst.color, 0.92 * a);
      g.strokeCircle(cx, cy, 24 + Math.sin(this.animTime * 9) * 4);
      this.acquireLabel(
        cx,
        cy - 34 - rise,
        burst.label,
        '#fef08a',
        '11.5px',
        'rgba(15,23,42,0.95)',
      );
    }
  }

  /** Two-layer grounded contact shadow under machines (eliminates floating sticker feel) */
  private drawContactShadow(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    w: number,
    h: number,
  ): void {
    g.fillStyle(0x02060e, 0.3);
    g.fillEllipse(cx + 1.5, cy + 2, w * 1.18, h * 1.32);
    g.fillStyle(0x02060e, 0.62);
    g.fillEllipse(cx, cy, w * 0.92, h * 0.84);
  }

  /** Compact corner status LED indicator (replaces large blocking text boxes on machines) */
  private drawCornerLed(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    color: number,
    blinking: boolean,
    pulse: number,
    radius = 3.4,
  ): void {
    const intensity = blinking ? 0.35 + pulse * 0.65 : 0.92;
    g.fillStyle(color, 0.24 * intensity);
    g.fillCircle(x, y, radius * 2.1);
    g.fillStyle(0x060b14, 0.88);
    g.fillCircle(x, y, radius + 1.1);
    g.fillStyle(color, intensity);
    g.fillCircle(x, y, radius);
    g.fillStyle(0xffffff, 0.72 * intensity);
    g.fillCircle(x - radius * 0.28, y - radius * 0.28, Math.max(1, radius * 0.36));
  }

  /** Subtle corner-bracket selection/hover frame (lets machine sprite breathe!) */
  private drawFocusBrackets(
    ov: Phaser.GameObjects.Graphics,
    px: number,
    py: number,
    w: number,
    h: number,
    color: number,
    alpha = 0.92,
  ): void {
    const arm = Math.min(11, w * 0.22);
    const pad = 2;
    ov.lineStyle(2, color, alpha);
    // Top-left
    ov.lineBetween(px + pad, py + pad + arm, px + pad, py + pad);
    ov.lineBetween(px + pad, py + pad, px + pad + arm, py + pad);
    // Top-right
    ov.lineBetween(px + w - pad - arm, py + pad, px + w - pad, py + pad);
    ov.lineBetween(px + w - pad, py + pad, px + w - pad, py + pad + arm);
    // Bottom-left
    ov.lineBetween(px + pad, py + h - pad - arm, px + pad, py + h - pad);
    ov.lineBetween(px + pad, py + h - pad, px + pad + arm, py + h - pad);
    // Bottom-right
    ov.lineBetween(px + w - pad - arm, py + h - pad, px + w - pad, py + h - pad);
    ov.lineBetween(px + w - pad, py + h - pad, px + w - pad, py + h - pad - arm);
  }

  /** Ultra-slim discreet progress bar at the bottom rim of an active machine */
  private drawSlimProgress(
    ov: Phaser.GameObjects.Graphics,
    px: number,
    py: number,
    progress: number,
    color: number,
    showHalfTick = false,
  ): void {
    const barW = TILE_SIZE - 14;
    const bx = px + 7;
    const by = py + TILE_SIZE - 5;
    ov.fillStyle(0x050a12, 0.78);
    ov.fillRoundedRect(bx, by, barW, 3, 1.5);
    if (progress > 0.01) {
      ov.fillStyle(color, 0.95);
      ov.fillRoundedRect(bx, by, Math.max(3, barW * Math.min(1, progress)), 3, 1.5);
    }
    if (showHalfTick) {
      ov.lineStyle(1, 0xfef08a, 0.85);
      ov.lineBetween(bx + barW * 0.5, by - 1, bx + barW * 0.5, by + 4);
    }
  }

  /** v1.3 Sleek industrial conveyor belt: low metallic double guardrails + dark rubber track + smooth scrolling luminous slats */
  private drawArtBelt(
    b: Building,
    px: number,
    py: number,
    cx: number,
    cy: number,
    stalled: boolean,
    saturated: boolean,
    isSelected: boolean,
    isHovered: boolean,
    pulse: number,
  ): void {
    const g = this.buildingGfx;
    const ov = this.overlayGfx;
    const isHoriz = b.dir === 1 || b.dir === 3;
    const delta = DIR_DELTA[b.dir];

    const outerW = 32;
    const trackW = 22;
    const halfOuter = outerW / 2;
    const halfTrack = trackW / 2;

    // Grounded soft shadow underneath belt segment
    g.fillStyle(0x030811, 0.44);
    if (isHoriz) {
      g.fillRect(px, cy - halfOuter + 2, TILE_SIZE, outerW + 2);
    } else {
      g.fillRect(cx - halfOuter + 2, py, outerW + 2, TILE_SIZE);
    }

    // Check perpendicular feeder neighbor to render a clean corner junction plate
    const leftD = DIR_DELTA[((b.dir + 3) % 4) as Direction];
    const rightD = DIR_DELTA[((b.dir + 1) % 4) as Direction];
    const hasSideFeed = [leftD, rightD].some((sd) => {
      const nb = this.sim.getBuildingAt(b.x + sd.dx, b.y + sd.dy);
      if (!nb) return false;
      if (nb.type === 'belt') {
        const nd = DIR_DELTA[nb.dir];
        return nb.x + nd.dx === b.x && nb.y + nd.dy === b.y;
      }
      return nb.type === 'splitter' || nb.type === 'unload' || nb.type === 'thawer' || nb.type === 'processor';
    });

    const railOuterCol = stalled ? 0x5c2432 : saturated ? 0x4d3a1f : 0x2c3f54;
    const railHiCol = stalled ? 0xfb7185 : saturated ? 0xf59e0b : 0x567494;
    const rubberCol = stalled ? 0x261118 : 0x0e151f;

    // Metallic housing + dual side guardrails spanning full tile length for seamless chaining
    if (isHoriz) {
      g.fillStyle(railOuterCol, 0.96);
      g.fillRect(px, cy - halfOuter, TILE_SIZE, outerW);
      // Dark vulcanized rubber conveyor belt bed
      g.fillStyle(rubberCol, 0.98);
      g.fillRect(px, cy - halfTrack, TILE_SIZE, trackW);
      // Top & bottom metallic guardrail metallic bevel highlights
      g.lineStyle(1.4, railHiCol, stalled ? 0.55 + pulse * 0.4 : 0.72);
      g.lineBetween(px, cy - halfOuter + 1.5, px + TILE_SIZE, cy - halfOuter + 1.5);
      g.lineBetween(px, cy + halfOuter - 1.5, px + TILE_SIZE, cy + halfOuter - 1.5);
      // Subtle recessed inner lip shadow
      g.lineStyle(1, 0x050910, 0.85);
      g.lineBetween(px, cy - halfTrack, px + TILE_SIZE, cy - halfTrack);
      g.lineBetween(px, cy + halfTrack, px + TILE_SIZE, cy + halfTrack);
      // Tiny mechanical rail bolts
      g.fillStyle(0x7c9ab8, 0.45);
      for (const bx of [px + 9, px + TILE_SIZE - 9]) {
        g.fillCircle(bx, cy - halfOuter + 2.6, 1.1);
        g.fillCircle(bx, cy + halfOuter - 2.6, 1.1);
      }
    } else {
      g.fillStyle(railOuterCol, 0.96);
      g.fillRect(cx - halfOuter, py, outerW, TILE_SIZE);
      g.fillStyle(rubberCol, 0.98);
      g.fillRect(cx - halfTrack, py, trackW, TILE_SIZE);
      g.lineStyle(1.4, railHiCol, stalled ? 0.55 + pulse * 0.4 : 0.72);
      g.lineBetween(cx - halfOuter + 1.5, py, cx - halfOuter + 1.5, py + TILE_SIZE);
      g.lineBetween(cx + halfOuter - 1.5, py, cx + halfOuter - 1.5, py + TILE_SIZE);
      g.lineStyle(1, 0x050910, 0.85);
      g.lineBetween(cx - halfTrack, py, cx - halfTrack, py + TILE_SIZE);
      g.lineBetween(cx + halfTrack, py, cx + halfTrack, py + TILE_SIZE);
      g.fillStyle(0x7c9ab8, 0.45);
      for (const by of [py + 9, py + TILE_SIZE - 9]) {
        g.fillCircle(cx - halfOuter + 2.6, by, 1.1);
        g.fillCircle(cx + halfOuter - 2.6, by, 1.1);
      }
    }

    if (hasSideFeed) {
      // Neat chamfered junction hub where a side line merges onto this belt
      g.fillStyle(0x162230, 0.92);
      g.fillRoundedRect(cx - halfTrack - 1, cy - halfTrack - 1, trackW + 2, trackW + 2, 5);
    }

    // Continuously scrolling luminous industrial guide bars (smooth speed-linked motion; freezes & pulses red on stall!)
    const animSpeed = stalled ? 0 : Math.max(0.35, Math.min(2.6, this.speedMultiplier));
    const spacing = 14;
    const phase = stalled ? 0 : (this.animTime * 26 * animSpeed) % spacing;
    const slatGlow = stalled ? 0xfb7185 : saturated ? 0xfbbf24 : 0x38bdf8;
    const slatAlpha = stalled ? 0.5 + pulse * 0.42 : saturated ? 0.72 : 0.48;

    for (let k = -1; k <= 3; k++) {
      const along = -TILE_SIZE / 2 + k * spacing + phase;
      const dist = along * (delta.dx + delta.dy);
      if (dist < -TILE_SIZE / 2 + 2 || dist > TILE_SIZE / 2 - 2) continue;

      if (isHoriz) {
        const sx = cx + delta.dx * along;
        if (sx < px + 2 || sx > px + TILE_SIZE - 2) continue;
        // Raised rubber conveyor tread slat
        g.fillStyle(0x1b2938, 0.85);
        g.fillRect(sx - 1.4, cy - halfTrack + 2, 2.8, trackW - 4);
        // Soft glowing center guide bar + tiny directional arrowhead pip
        g.fillStyle(slatGlow, slatAlpha * 0.35);
        g.fillRect(sx - 2.6, cy - 6.5, 5.2, 13);
        g.fillStyle(slatGlow, slatAlpha);
        g.fillRect(sx - 1.0, cy - 5.5, 2.0, 11);
        g.fillStyle(0xe0f2fe, slatAlpha * 0.85);
        g.fillCircle(sx + delta.dx * 2.2, cy, 1.4);
      } else {
        const sy = cy + delta.dy * along;
        if (sy < py + 2 || sy > py + TILE_SIZE - 2) continue;
        g.fillStyle(0x1b2938, 0.85);
        g.fillRect(cx - halfTrack + 2, sy - 1.4, trackW - 4, 2.8);
        g.fillStyle(slatGlow, slatAlpha * 0.35);
        g.fillRect(cx - 6.5, sy - 2.6, 13, 5.2);
        g.fillStyle(slatGlow, slatAlpha);
        g.fillRect(cx - 5.5, sy - 1.0, 11, 2.0);
        g.fillStyle(0xe0f2fe, slatAlpha * 0.85);
        g.fillCircle(cx, sy + delta.dy * 2.2, 1.4);
      }
    }

    // Minimalist status LED on belt only if jammed, wrong-item, or rate-limited
    if (b.warningText || stalled) {
      this.drawCornerLed(ov, px + TILE_SIZE - 8, py + 8, 0xf43f5e, true, pulse, 3.0);
    } else if (saturated) {
      this.drawCornerLed(ov, px + TILE_SIZE - 8, py + 8, 0xf59e0b, false, pulse, 2.7);
    }

    if (isSelected || isHovered) {
      this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0x38bdf8 : 0x94a3b8, isSelected ? 0.95 : 0.55);
      const statusTxt = b.warningText ? ' · 僅接受成品' : stalled ? ' · 堵塞' : saturated ? ' · 限速 6/m' : '';
      this.acquireLabel(
        cx,
        py - 6,
        `Mk1 輸送帶${statusTxt}`,
        b.warningText || stalled ? '#fecdd3' : saturated ? '#fde68a' : '#e2ecf8',
        '10px',
        'rgba(8,14,24,0.9)',
      );
    }
  }

  private drawBuilding(b: Building): void {
    const g = this.buildingGfx;
    const ov = this.overlayGfx;
    const art = this.useArtSprites;
    const isSelected = b.id === this.selectedBuildingId;
    const isHovered = art && this.isBuildingHovered(b);
    const showDetail = isSelected || isHovered;
    const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 6.0);
    const lblSize = art ? '10.5px' : '9px';
    const titleSize = art ? '11px' : '10px';
    const darkPill = 'rgba(8,14,24,0.92)';

    if (b.type === 'furnace') {
      const px = this.gridOriginX + b.x * TILE_SIZE;
      const py = this.gridOriginY + b.y * TILE_SIZE;
      const size = TILE_SIZE * 2;
      const cx = px + size / 2;
      const cy = py + size / 2;

      const slowPulse = 0.5 + 0.5 * Math.sin(this.animTime * 2.4);
      const beaconFrac = Math.max(0, Math.min(1, (this.sim.beaconKw - 15) / 10));
      const auraColor = this.sim.isThrottled ? 0xf97316 : 0xfbbf24;
      const atmo = this.getEffectiveAtmosphere();

      // Parameterized Furnace Warm Breathing Glow (in Art Mode, main warm light is ADD radial sprite; keep subtle core flicker!)
      if (!art && atmo.enableFurnaceGlow) {
        g.fillStyle(auraColor, 0.1 + beaconFrac * 0.09 + slowPulse * 0.04);
        g.fillCircle(cx, cy, size * 0.76);
      }

      // Beacon Aura Ring: in Art Mode, show crisp technical ring ONLY in blueprint/hover/selected mode so default view stays pure firelight!
      if (art && atmo.enableBeaconAura) {
        const ringAlphaFactor = Math.max(this.blueprintOverlayAlpha, showDetail ? 0.85 : 0);
        if (ringAlphaFactor > 0.02) {
          const ringR = size * (0.76 + beaconFrac * 0.2 + slowPulse * 0.03);
          g.lineStyle(
            1.6,
            this.sim.isThrottled ? 0xf97316 : 0x38bdf8,
            (0.2 + beaconFrac * 0.24 + slowPulse * 0.08) * ringAlphaFactor,
          );
          g.strokeCircle(cx, cy, ringR);
        }
      }

      if (this.hasSprite(BASE_SPRITE_KEYS.furnace)) {
        const sp = BASE_SPRITE_DISPLAY.furnace;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        const hearthBreath = 1 + Math.sin(this.animTime * 3.1) * 0.008;
        this.acquireSprite(
          BASE_SPRITE_KEYS.furnace,
          cx,
          cy + sp.offsetY,
          sp.width * hearthBreath,
          sp.height * hearthBreath,
          4 + b.y * 0.05,
        );
        if (this.sim.isThrottled) {
          this.drawCornerLed(ov, px + size - 10, py + 10, 0xf97316, true, pulse, 4.0);
        } else if (showDetail) {
          this.drawCornerLed(ov, px + size - 10, py + 10, 0xfbbf24, false, pulse, 3.2);
        }
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, size, size, isSelected ? 0x38bdf8 : 0xfbbf24, isSelected ? 0.96 : 0.7);
          const fTitle = atmo.furnaceUpgraded ? '核心爐火 Lv2★' : '核心爐火 Lv1';
          this.acquireLabel(
            cx,
            py - 8,
            `${fTitle} · 信標 ${this.sim.beaconKw.toFixed(1)}kW${this.sim.isThrottled ? ' (降速)' : ''}`,
            this.sim.isThrottled ? '#fed7aa' : '#fde68a',
            '10.5px',
            this.sim.isThrottled ? 'rgba(154,52,18,0.92)' : darkPill,
          );
        }
        return;
      }

      g.fillStyle(0x2a1810, 1);
      g.fillRoundedRect(px + 4, py + 4, size - 8, size - 8, 12);
      g.lineStyle(isSelected ? 3 : 2.2, isSelected ? 0x38bdf8 : 0xf97316, 1);
      g.strokeRoundedRect(px + 4, py + 4, size - 8, size - 8, 12);

      g.fillStyle(0xea580c, 0.9);
      g.fillCircle(cx, cy - 4, 24 + slowPulse * 2);
      g.fillStyle(0xfef08a, 0.92);
      g.fillCircle(cx, cy - 4, 13 + slowPulse * 1.5);

      this.acquireLabel(cx, cy - 28, '核心爐火 Lv1', '#fde68a', '11px');
      this.acquireLabel(
        cx,
        cy + 26,
        `信標 ${this.sim.beaconKw.toFixed(1)}kW`,
        this.sim.isThrottled ? '#fed7aa' : '#fef08a',
        '11px',
        this.sim.isThrottled ? '#9a3412' : 'rgba(11,18,28,0.85)',
      );
      return;
    }

    const px = this.gridOriginX + b.x * TILE_SIZE;
    const py = this.gridOriginY + b.y * TILE_SIZE;
    const cx = px + TILE_SIZE / 2;
    const cy = py + TILE_SIZE / 2;

    if (b.type === 'belt') {
      const stalled = (this.stallTimers.get(b.id) ?? 0) > 0.15;
      const saturated = !stalled && this.isBeltSaturated(b);

      if (art) {
        this.drawArtBelt(b, px, py, cx, cy, stalled, saturated, isSelected, isHovered, pulse);
        return;
      }

      const bg = stalled ? 0x451a22 : saturated ? 0x352718 : 0x1b293b;
      const borderCol = isSelected ? 0x38bdf8 : stalled ? 0xf43f5e : saturated ? 0xf59e0b : 0x3c526e;
      const borderW = isSelected || stalled ? 2.4 : saturated ? 1.8 : 1;

      g.fillStyle(bg, 0.96);
      g.fillRoundedRect(px + 4, py + 4, TILE_SIZE - 8, TILE_SIZE - 8, 6);
      g.lineStyle(borderW, borderCol, stalled ? 0.65 + pulse * 0.35 : 0.95);
      g.strokeRoundedRect(px + 4, py + 4, TILE_SIZE - 8, TILE_SIZE - 8, 6);

      const delta = DIR_DELTA[b.dir];
      const animSpeed = stalled ? 0 : Math.max(0.3, Math.min(2.2, this.speedMultiplier));
      const offset = stalled ? 0 : ((this.animTime * 22 * animSpeed) % 14) - 7;
      const chevCol = stalled ? 0xfb7185 : saturated ? 0xfbbf24 : 0x64748b;
      this.drawChevron(g, cx + delta.dx * offset, cy + delta.dy * offset, b.dir, 7, chevCol);
      this.drawChevron(
        g,
        cx + delta.dx * (offset - 12),
        cy + delta.dy * (offset - 12),
        b.dir,
        5,
        stalled ? 0xbe123c : 0x475569,
      );

      if (b.warningText) {
        this.acquireLabel(cx, py + 8, '僅成品', '#fecdd3', '9px', '#9f1239');
      } else if (stalled) {
        this.acquireLabel(cx, py + 8, '堵塞', '#fecdd3', '9px', '#9f1239');
      } else if (saturated) {
        this.acquireLabel(cx, py + 8, '限6/m', '#fde68a', '9px', '#78350f');
      }
      return;
    }

    if (b.type === 'splitter') {
      const isPrio = b.splitterMode === 'priority';
      const stalled = (this.stallTimers.get(b.id) ?? 0) > 0.15;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.splitter);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.splitter;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        const img = this.acquireSprite(
          BASE_SPRITE_KEYS.splitter,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (stalled) img.setTint(0xffb4c0);

        // Minimal corner LEDs (red blinking = jam, gold = priority, cyan = balanced)
        this.drawCornerLed(
          ov,
          px + TILE_SIZE - 8,
          py + 8,
          stalled ? 0xf43f5e : isPrio ? 0xfbbf24 : 0x38bdf8,
          stalled,
          pulse,
          3.1,
        );
        // Show subtle output chevrons on hover/select or blueprint overlay
        if (showDetail || this.blueprintOverlayAlpha > 0.2) {
          const sides: Array<'front' | 'left' | 'right'> = ['front', 'left', 'right'];
          for (const side of sides) {
            const outDir = this.sim.getSplitterOutputDir(b, side);
            const d = DIR_DELTA[outDir];
            const isP = isPrio && b.prioritySide === side;
            this.drawChevron(
              ov,
              cx + d.dx * 17,
              cy + d.dy * 17,
              outDir,
              isP ? 6.5 : 4.8,
              isP ? 0xfbbf24 : 0xcbd5e1,
            );
          }
        }
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0x38bdf8 : 0x94a3b8);
          this.acquireLabel(
            cx,
            py - 7,
            `分揀器 · ${isPrio ? '優先' : '平均'}${stalled ? ' | 堵塞' : ''}`,
            stalled ? '#fecdd3' : isPrio ? '#fde047' : '#bae6fd',
            '10px',
            stalled ? 'rgba(159,18,57,0.92)' : darkPill,
          );
        }
        return;
      }

      g.fillStyle(stalled ? 0x451a22 : isPrio ? 0x2a243b : 0x1e3247, 1);
      g.fillRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
      g.lineStyle(
        isSelected || stalled ? 2.5 : 1.6,
        isSelected ? 0x38bdf8 : stalled ? 0xf43f5e : isPrio ? 0xfbbf24 : 0x60a5fa,
        1,
      );
      g.strokeRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);

      const sides: Array<'front' | 'left' | 'right'> = ['front', 'left', 'right'];
      for (const side of sides) {
        const outDir = this.sim.getSplitterOutputDir(b, side);
        const d = DIR_DELTA[outDir];
        const isP = isPrio && b.prioritySide === side;
        this.drawChevron(g, cx + d.dx * 17, cy + d.dy * 17, outDir, isP ? 7 : 5, isP ? 0xfbbf24 : 0x94a3b8);
      }
      if (stalled) this.acquireLabel(cx, py + 8, '堵塞', '#fecdd3', '9px', '#9f1239');
      this.acquireLabel(cx, py + TILE_SIZE - 8, isPrio ? '優先' : '平均', isPrio ? '#fde047' : '#bae6fd', lblSize);
      return;
    }

    if (b.type === 'unload') {
      const congested = b.outputBuffer.length >= 24 && b.status === 'blocked_output';
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.unload);
      const fillRatio = b.outputBuffer.length / this.sim.config.unloadStagingCapacity;

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.unload;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        this.acquireSprite(
          BASE_SPRITE_KEYS.unload,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (b.outputBuffer.length > 0) {
          this.drawSlimProgress(ov, px, py, fillRatio, congested ? 0xf59e0b : 0x38bdf8);
        }
        this.drawCornerLed(
          ov,
          px + TILE_SIZE - 8,
          py + 8,
          congested ? 0xf59e0b : b.outputBuffer.length > 0 ? 0x38bdf8 : 0x475569,
          congested,
          pulse,
          3.2,
        );
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0xffffff : 0x38bdf8);
          this.acquireLabel(
            cx,
            py - 7,
            `卸貨口 ${b.outputBuffer.length}/48${congested ? ' · 滿載' : ''}`,
            congested ? '#fde68a' : '#bae6fd',
            '10px',
            congested ? 'rgba(146,64,14,0.92)' : darkPill,
          );
        }
        return;
      }

      g.fillStyle(0x0c344d, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected || congested ? 2.5 : 2, isSelected ? 0xffffff : congested ? 0xf59e0b : 0x38bdf8, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.fillStyle(0x0b1a29, 0.95);
      g.fillRect(px + 6, py + TILE_SIZE - 9, TILE_SIZE - 12, 5);
      g.fillStyle(congested ? 0xf59e0b : 0x38bdf8, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 9, (TILE_SIZE - 12) * fillRatio, 5);
      this.acquireLabel(cx, cy - 9, '卸貨口', '#bae6fd', titleSize);
      this.acquireLabel(cx, cy + 5, `${b.outputBuffer.length}/48`, '#ffffff', '11px');
      return;
    }

    if (b.type === 'warehouse') {
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.warehouse);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.warehouse;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        this.acquireSprite(
          BASE_SPRITE_KEYS.warehouse,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        this.drawCornerLed(
          ov,
          px + TILE_SIZE - 8,
          py + 8,
          this.sim.finishedStoredCount > 0 ? 0xfbbf24 : 0x475569,
          false,
          pulse,
          3.2,
        );
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0xffffff : 0xfbbf24);
          this.acquireLabel(
            cx,
            py - 7,
            `倉庫口 · 成品 ${this.sim.finishedStoredCount}`,
            '#fde68a',
            '10px',
            darkPill,
          );
        }
        return;
      }

      g.fillStyle(0x3b2c0d, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected ? 2.5 : 2, isSelected ? 0xffffff : 0xfbbf24, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      this.acquireLabel(cx, cy - 9, '倉庫口', '#fde68a', titleSize);
      this.acquireLabel(cx, cy + 7, `${this.sim.finishedStoredCount}`, '#fef08a', '13px');
      return;
    }

    if (b.type === 'thawer') {
      const isFast = b.thawMode === 'fast';
      const isWorking = b.activeItem !== null || b.progress > 0.01;
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const outFull = b.outputBuffer.length >= this.sim.config.machineOutputBuffer;
      const isBlocked = b.status === 'blocked_output' || outFull;
      const alertBorder = outFull ? 0xf43f5e : inFull ? 0xf59e0b : isFast ? 0xfb7185 : 0x22d3ee;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.thawer);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.thawer;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        // Subtle procedural breathing hum while actively thawing
        const hum = isWorking ? Math.sin(this.animTime * (isFast ? 11 : 6.5) + b.id) : 0;
        const img = this.acquireSprite(
          BASE_SPRITE_KEYS.thawer,
          cx,
          cy + sp.offsetY + hum * 0.55,
          sp.width * (1 - hum * 0.012),
          sp.height * (1 + hum * 0.016),
          4 + b.y * 0.05,
        );
        if (isFast) img.setTint(0xffdce2);

        // Top-right status LED: blinking red = blocked/backpressure, amber = throttled/inFull, cyan/rose = active, slate = idle
        const ledCol = isBlocked
          ? 0xf43f5e
          : b.status === 'throttled' || inFull
            ? 0xf59e0b
            : isWorking
              ? isFast
                ? 0xfb7185
                : 0x22d3ee
              : 0x475569;
        this.drawCornerLed(ov, px + TILE_SIZE - 8, py + 8, ledCol, isBlocked || b.status === 'throttled', pulse, 3.5);
        // Top-left mode micro-jewel (fast = coral, slow = ice-cyan; gold glint if revealed!)
        this.drawCornerLed(ov, px + 8, py + 8, b.activeItem?.revealed ? 0xfde047 : isFast ? 0xfb7185 : 0x38bdf8, false, pulse, 2.3);

        if (isWorking) {
          this.drawSlimProgress(ov, px, py, b.progress, isFast ? 0xfb7185 : 0x38bdf8, true);
        }
        if (this.blueprintOverlayAlpha > 0.25 || showDetail) {
          this.drawPortTriangle(ov, cx, cy, b.dir, 0x22d3ee);
        }
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0xffffff : alertBorder);
          const stTxt =
            b.status === 'blocked_output'
              ? ' | 出滿回壓'
              : b.status === 'throttled'
                ? ` | 降速${Math.round(this.sim.powerScale * 100)}%`
                : inFull
                  ? ' | 入滿3/3'
                  : '';
          this.acquireLabel(
            cx,
            py - 7,
            `解凍機·${isFast ? '快檔' : '慢檔'}${b.activeItem?.revealed ? '★' : ''}${stTxt}`,
            isBlocked ? '#fecdd3' : isFast ? '#fda4af' : '#cffafe',
            '10px',
            isBlocked ? 'rgba(159,18,57,0.92)' : darkPill,
          );
        }
        return;
      }

      g.fillStyle(isFast ? 0x3a1c28 : 0x123244, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(
        isSelected || inFull || outFull ? 2.5 : 1.8,
        isSelected ? 0xffffff : alertBorder,
        inFull || outFull ? 0.65 + pulse * 0.35 : 1,
      );
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      this.drawPortTriangle(g, cx, cy, b.dir, 0x22d3ee);
      const barW = TILE_SIZE - 12;
      g.fillStyle(0x0b121c, 0.95);
      g.fillRect(px + 6, py + TILE_SIZE - 9, barW, 5);
      g.fillStyle(isFast ? 0xfb7185 : 0x38bdf8, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 9, barW * b.progress, 5);
      g.lineStyle(1.5, 0xfef08a, 0.95);
      g.lineBetween(px + 6 + barW * 0.5, py + TILE_SIZE - 10, px + 6 + barW * 0.5, py + TILE_SIZE - 3);
      this.drawBufferTray(g, px + 5, py + 4, b.inputBuffer, inFull, 0x7dd3fc);
      this.drawBufferTray(g, px + TILE_SIZE - 26, py + 4, b.outputBuffer, outFull, 0x22d3ee);
      const revealTag = b.activeItem?.revealed ? '★' : '';
      this.acquireLabel(cx, cy + 1, `解凍${isFast ? '快' : '慢'}${revealTag}`, isFast ? '#fecdd3' : '#cffafe', lblSize);
      this.drawStatusPill(cx, py + 17, b.status, inFull);
      return;
    }

    if (b.type === 'processor') {
      const isWorking = b.activeItem !== null || b.progress > 0.01;
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const outFull = b.outputBuffer.length >= this.sim.config.machineOutputBuffer;
      const slagFull = b.slagBuffer.length >= this.sim.config.machineOutputBuffer;
      const isBlocked = b.status === 'blocked_output' || b.status === 'blocked_slag' || outFull || slagFull;
      const alertBorder = slagFull || outFull ? 0xf43f5e : inFull ? 0xf59e0b : 0xa78bfa;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.processor);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.processor;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        // Subtle rhythmic mechanical vibration when forging
        const vib = isWorking ? Math.sin(this.animTime * 28 + b.id * 1.7) * 0.7 : 0;
        this.acquireSprite(
          BASE_SPRITE_KEYS.processor,
          cx + vib,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );

        const routeKind = this.sim.detectProcessorCraftRoute(b.id);
        // Top-right status LED: blinking red = blocked, amber = throttled/inFull, orange = forging, slate = idle
        const ledCol = isBlocked
          ? 0xf43f5e
          : b.status === 'throttled' || inFull
            ? 0xf59e0b
            : isWorking
              ? 0xf97316
              : 0x475569;
        this.drawCornerLed(ov, px + TILE_SIZE - 8, py + 8, ledCol, isBlocked || b.status === 'throttled', pulse, 3.5);
        // Top-left craft route jewel: magenta-purple = Coolant Line, emerald = Recycler Line
        this.drawCornerLed(
          ov,
          px + 8,
          py + 8,
          routeKind === 'recycler_line' ? 0x34d399 : 0xd946ef,
          false,
          pulse,
          2.5,
        );

        if (isWorking) {
          this.drawSlimProgress(ov, px, py, b.progress, 0xf59e0b);
        }
        if (this.blueprintOverlayAlpha > 0.25 || showDetail) {
          this.drawPortTriangle(ov, cx, cy, b.dir, 0xfbbf24);
          this.drawPortTriangle(ov, cx, cy, this.sim.getProcessorSlagDir(b), 0xea580c);
        }
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0xffffff : alertBorder);
          const routeTxt = routeKind === 'recycler_line' ? '回收線' : '冷媒線';
          const stTxt =
            b.status === 'blocked_slag'
              ? ' | 廢渣滿'
              : b.status === 'blocked_output'
                ? ' | 出滿回壓'
                : b.status === 'throttled'
                  ? ` | 降速${Math.round(this.sim.powerScale * 100)}%`
                  : inFull
                    ? ' | 入滿3/3'
                    : '';
          this.acquireLabel(
            cx,
            py - 7,
            `加工機·${routeTxt}${stTxt}`,
            isBlocked ? '#fecdd3' : routeKind === 'recycler_line' ? '#6ee7b7' : '#f5d0fe',
            '10px',
            isBlocked ? 'rgba(159,18,57,0.92)' : darkPill,
          );
        }
        return;
      }

      g.fillStyle(0x28213d, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(
        isSelected || inFull || outFull || slagFull ? 2.5 : 1.8,
        isSelected ? 0xffffff : alertBorder,
        inFull || outFull || slagFull ? 0.65 + pulse * 0.35 : 1,
      );
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      this.drawPortTriangle(g, cx, cy, b.dir, 0xfbbf24);
      this.drawPortTriangle(g, cx, cy, this.sim.getProcessorSlagDir(b), 0xea580c);
      const barW = TILE_SIZE - 12;
      g.fillStyle(0x0b121c, 0.95);
      g.fillRect(px + 6, py + TILE_SIZE - 9, barW, 5);
      g.fillStyle(0xf59e0b, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 9, barW * b.progress, 5);
      this.drawBufferTray(g, px + 5, py + 4, b.inputBuffer, inFull, 0x22d3ee);
      this.drawBufferTray(g, px + TILE_SIZE - 26, py + 4, b.outputBuffer, outFull, 0xfbbf24);
      this.drawBufferTray(g, px + TILE_SIZE - 26, py + 12, b.slagBuffer, slagFull, 0xea580c);
      this.acquireLabel(cx, cy + 2, '加工機', '#fef3c7', lblSize);
      this.drawStatusPill(cx, py + 18, b.status, inFull);
      return;
    }

    if (b.type === 'recycler') {
      const isWorking = b.activeItem !== null || b.progress > 0.01;
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.recycler);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.recycler;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        // Micro-vibration + alternating green/cyan LED when recycling slag!
        const jx = isWorking ? Math.sin(this.animTime * 40 + b.id) * 0.75 : 0;
        const jy = isWorking ? Math.cos(this.animTime * 34 + b.id) * 0.45 : 0;
        this.acquireSprite(
          BASE_SPRITE_KEYS.recycler,
          cx + jx,
          cy + sp.offsetY + jy,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        const recLed = inFull
          ? 0xf59e0b
          : isWorking
            ? Math.sin(this.animTime * 9) > 0
              ? 0x34d399
              : 0x22d3ee
            : 0x475569;
        this.drawCornerLed(ov, px + TILE_SIZE - 8, py + 8, recLed, isWorking || inFull, pulse, 3.5);
        if (isWorking) {
          this.drawSlimProgress(ov, px, py, b.progress, 0x34d399);
        }
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0xffffff : 0x34d399);
          this.acquireLabel(
            cx,
            py - 7,
            `回收機 · ${isWorking ? '運轉 -6kW' : '待命'}${inFull ? ' | 入滿3/3' : ''}`,
            '#a7f3d0',
            '10px',
            darkPill,
          );
        }
        return;
      }

      g.fillStyle(0x0f3229, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected || inFull ? 2.5 : 1.8, isSelected ? 0xffffff : inFull ? 0xf59e0b : 0x34d399, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      const barW = TILE_SIZE - 12;
      g.fillStyle(0x0b121c, 0.95);
      g.fillRect(px + 6, py + TILE_SIZE - 9, barW, 5);
      g.fillStyle(0x34d399, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 9, barW * b.progress, 5);
      this.drawBufferTray(g, px + 5, py + 4, b.inputBuffer, inFull, 0xea580c);
      this.acquireLabel(cx, cy - 3, '回收機', '#a7f3d0', lblSize);
      this.acquireLabel(cx, cy + 9, b.activeItem ? '-6kW' : '待命', b.activeItem ? '#6ee7b7' : '#94a3b8', '9px');
      if (inFull) this.acquireLabel(cx, py + 17, '入滿3/3', '#fde68a', '8px', '#78350f');
      return;
    }

    if (b.type === 'vent') {
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const heavyDraw = b.activePowerKw >= 7.5;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.vent);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.vent;
        this.drawContactShadow(g, cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        const img = this.acquireSprite(
          BASE_SPRITE_KEYS.vent,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (heavyDraw) img.setTint(0xffc9bc);
        this.drawCornerLed(
          ov,
          px + TILE_SIZE - 8,
          py + 8,
          heavyDraw ? 0xf43f5e : b.activeItem ? 0xf97316 : 0x475569,
          heavyDraw || inFull,
          pulse,
          3.4,
        );
        if (showDetail) {
          this.drawFocusBrackets(ov, px, py, TILE_SIZE, TILE_SIZE, isSelected ? 0xffffff : heavyDraw ? 0xf43f5e : 0xf97316);
          this.acquireLabel(
            cx,
            py - 7,
            `排放口 · ${b.activeItem ? `${b.activePowerKw.toFixed(1)}kW` : '保底待命'}${inFull ? ' | 入滿3/3' : ''}`,
            heavyDraw ? '#fecdd3' : '#fed7aa',
            '10px',
            heavyDraw ? 'rgba(159,18,57,0.92)' : darkPill,
          );
        }
        return;
      }

      g.fillStyle(heavyDraw ? 0x4c1d13 : 0x3a2013, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected || inFull || heavyDraw ? 2.5 : 1.8, isSelected ? 0xffffff : heavyDraw ? 0xf43f5e : 0xf97316, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      this.drawBufferTray(g, px + 5, py + 4, b.inputBuffer, inFull, 0xea580c);
      const kwText = b.activeItem ? `${b.activePowerKw.toFixed(1)}kW` : '保底';
      this.acquireLabel(cx, cy - 3, '排放口', heavyDraw ? '#fecdd3' : '#fed7aa', lblSize);
      this.acquireLabel(cx, cy + 9, kwText, heavyDraw ? '#fecdd3' : b.activeItem ? '#fdba74' : '#94a3b8', '9px');
    }
  }

  /** Draw 3 readable buffer slots showing actual queued item colors + full warning highlight */
  private drawBufferTray(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    items: SimItem[],
    isFull: boolean,
    fallbackColor: number,
  ): void {
    // Tray backdrop when full
    if (isFull) {
      g.fillStyle(0xf43f5e, 0.35);
      g.fillRoundedRect(x - 1.5, y - 1.5, 22, 9, 2);
      g.lineStyle(1, 0xfb7185, 0.95);
      g.strokeRoundedRect(x - 1.5, y - 1.5, 22, 9, 2);
    }
    for (let i = 0; i < 3; i++) {
      const item = items[i];
      if (item) {
        const col = this.getItemFillColor(item.state) ?? fallbackColor;
        g.fillStyle(col, 1);
        g.fillRect(x + i * 6.5, y, 5.5, 5.5);
        g.lineStyle(1, 0x060b14, 0.9);
        g.strokeRect(x + i * 6.5, y, 5.5, 5.5);
      } else {
        g.fillStyle(0x0b121c, 0.85);
        g.fillRect(x + i * 6.5, y, 5.5, 5.5);
      }
    }
  }

  private getItemFillColor(state: ItemState): number {
    switch (state) {
      case 'frozen':
        return 0x7dd3fc;
      case 'thawed_intact':
        return 0x22d3ee;
      case 'thawed_damaged':
        return 0xfb7185;
      case 'finished':
        return 0xfbbf24;
      case 'slag':
        return 0xf97316;
    }
  }

  private drawStatusPill(
    cx: number,
    y: number,
    status: Building['status'],
    inFull = false,
  ): void {
    const fsz = this.useArtSprites ? '10px' : '9px';
    if (status === 'blocked_slag') {
      this.acquireLabel(cx, y, '廢渣滿', '#fed7aa', fsz, '#9a3412');
    } else if (status === 'blocked_output') {
      this.acquireLabel(cx, y, '出滿回壓', '#fecdd3', fsz, '#9f1239');
    } else if (status === 'throttled') {
      this.acquireLabel(
        cx,
        y,
        `降速${Math.round(this.sim.powerScale * 100)}%`,
        '#fef08a',
        fsz,
        '#854d0e',
      );
    } else if (inFull) {
      this.acquireLabel(cx, y, '入滿3/3', '#fde68a', fsz, '#92400e');
    }
  }

  private drawPortTriangle(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    dir: Direction,
    color: number,
  ): void {
    const d = DIR_DELTA[dir];
    const px = cx + d.dx * (TILE_SIZE / 2 - 3);
    const py = cy + d.dy * (TILE_SIZE / 2 - 3);
    g.fillStyle(color, 1);
    g.fillCircle(px, py, 4.2);
  }

  private drawChevron(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    dir: Direction,
    size: number,
    color: number,
  ): void {
    const d = DIR_DELTA[dir];
    const px = -d.dy;
    const py = d.dx;
    const tipX = cx + d.dx * (size * 0.55);
    const tipY = cy + d.dy * (size * 0.55);
    const backX = cx - d.dx * (size * 0.45);
    const backY = cy - d.dy * (size * 0.45);

    g.lineStyle(2, color, 0.95);
    g.beginPath();
    g.moveTo(backX + px * size * 0.65, backY + py * size * 0.65);
    g.lineTo(tipX, tipY);
    g.lineTo(backX - px * size * 0.65, backY - py * size * 0.65);
    g.strokePath();
  }

  /**
   * High-contrast 5-type item rendering on belts & splitters.
   * In v1.0 Art Mode (useArtSprites=true), renders sliced transparent item icons with dark contrast
   * disc + state ring + pulsing jam halo (automatic fallback to legacy vector shapes if missing).
   */
  private drawTransitItem(
    b: Building,
    state: ItemState,
    progress: number,
    fromDir: Direction | null,
    stalled: boolean,
    alpha = 1,
    outputId?: string,
    isWeaponCore?: boolean,
    itemId?: number,
  ): void {
    const g = this.itemGfx;
    const { cx, cy } = this.tileCenter(b.x, b.y);
    const d = DIR_DELTA[b.dir];
    const fromD = fromDir !== null ? DIR_DELTA[fromDir] : { dx: -d.dx, dy: -d.dy };

    const t = Phaser.Math.Clamp(progress, 0, 1);
    let ix: number;
    let iy: number;
    let scale = 1;

    if (this.useArtSprites) {
      // Seamless edge-to-edge quadratic Bezier across tile (zero tile-boundary jumps, smooth 90° turns!)
      const p0x = cx + fromD.dx * (TILE_SIZE * 0.5);
      const p0y = cy + fromD.dy * (TILE_SIZE * 0.5);
      const p2x = cx + d.dx * (TILE_SIZE * 0.5);
      const p2y = cy + d.dy * (TILE_SIZE * 0.5);
      const inv = 1 - t;
      const targetX = inv * inv * p0x + 2 * inv * t * cx + t * t * p2x;
      const targetY = inv * inv * p0y + 2 * inv * t * cy + t * t * p2y;

      // Smooth per-item chase interpolation so tile handoffs never snap
      if (itemId !== undefined) {
        const prev = this.itemSmoothPos.get(itemId);
        if (prev && Math.hypot(targetX - prev.x, targetY - prev.y) <= TILE_SIZE * 1.35) {
          const follow = Math.min(1, this.lastDeltaSec * (this.speedMultiplier >= 4 ? 28 : 18));
          prev.x = Phaser.Math.Linear(prev.x, targetX, follow);
          prev.y = Phaser.Math.Linear(prev.y, targetY, follow);
          prev.seenTick = this.renderTickCounter;
          ix = prev.x;
          iy = prev.y;
        } else {
          this.itemSmoothPos.set(itemId, { x: targetX, y: targetY, seenTick: this.renderTickCounter });
          ix = targetX;
          iy = targetY;
        }
      } else {
        ix = targetX;
        iy = targetY;
      }

      // Pop-out easing when ejected from a machine/unload port; suck-in shrink when entering a machine/warehouse!
      const upNb = this.sim.getBuildingAt(b.x + fromD.dx, b.y + fromD.dy);
      const downNb = this.sim.getBuildingAt(b.x + d.dx, b.y + d.dy);
      const fromMachine =
        upNb !== null && (upNb.type === 'unload' || upNb.type === 'thawer' || upNb.type === 'processor');
      const toMachine =
        downNb !== null &&
        (downNb.type === 'thawer' ||
          downNb.type === 'processor' ||
          downNb.type === 'recycler' ||
          downNb.type === 'vent' ||
          downNb.type === 'warehouse');

      if (fromMachine && t < 0.24) {
        const u = t / 0.24;
        // Slight overshoot pop-out: 0.52 -> 1.08 -> 1.0
        scale = u < 0.65 ? 0.52 + (u / 0.65) * 0.56 : 1.08 - ((u - 0.65) / 0.35) * 0.08;
      } else if (toMachine && t > 0.76) {
        const u = (t - 0.76) / 0.24;
        scale = 1.0 - u * 0.52;
        alpha *= 1.0 - u * 0.25;
      }
    } else {
      const startX = cx + fromD.dx * (TILE_SIZE * 0.42);
      const startY = cy + fromD.dy * (TILE_SIZE * 0.42);
      const endX = cx + d.dx * (TILE_SIZE * 0.34);
      const endY = cy + d.dy * (TILE_SIZE * 0.34);
      ix = Phaser.Math.Linear(startX, endX, t);
      iy = Phaser.Math.Linear(startY, endY, t);
    }

    // Pulsing jam halo if stalled
    if (stalled) {
      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 8);
      g.fillStyle(0xf43f5e, 0.26 + pulse * 0.22);
      g.fillCircle(ix, iy, (14 + pulse * 2) * scale);
      g.lineStyle(2, 0xfb7185, 0.95);
      g.strokeCircle(ix, iy, 13 * scale);
    }

    // v1.2 Glowing Unidentified / Processed Weapon Core crystal on belt!
    if (this.useArtSprites && isWeaponCore) {
      const corePulse = 0.5 + 0.5 * Math.sin(this.animTime * 6.5);
      const col = state === 'finished' ? 0xfbbf24 : state === 'frozen' ? 0xe879f9 : 0x38bdf8;
      g.fillStyle(col, (0.22 + corePulse * 0.14) * alpha);
      g.fillCircle(ix, iy, (13 + corePulse * 2) * scale);
      g.fillStyle(0x050a12, 0.75 * alpha);
      g.fillCircle(ix, iy + 1.5, 9 * scale);
      g.fillStyle(col, 0.96 * alpha);
      const rY = 8.5 * scale;
      const rX = 7.5 * scale;
      g.beginPath();
      g.moveTo(ix, iy - rY);
      g.lineTo(ix + rX, iy);
      g.lineTo(ix, iy + rY);
      g.lineTo(ix - rX, iy);
      g.closePath();
      g.fillPath();
      g.lineStyle(1.6, 0xffffff, 0.96 * alpha);
      g.strokePath();
      g.fillStyle(0xfef9c3, alpha);
      g.fillCircle(ix, iy, 2.6 * scale);
      return;
    }

    // Grounded soft shadow disc beneath moving cargo
    g.fillStyle(0x040810, 0.65 * alpha);
    g.fillEllipse(ix, iy + 2.5 * scale, 18 * scale, 12 * scale);

    // v1.0 Sliced Item Icon Sprites on Belts (with automatic fallback to legacy shapes)
    if (this.useArtSprites) {
      let iconKey: string | null = null;
      let ringCol: number | null = null;
      let tintCol: number | null = null;
      let sizePx = 21;

      if (state === 'frozen') {
        iconKey = BASE_SPRITE_KEYS.iconFrozen;
        ringCol = 0x7dd3fc;
      } else if (state === 'thawed_intact') {
        iconKey = BASE_SPRITE_KEYS.iconFrozen;
        ringCol = 0x22d3ee;
        tintCol = 0xbef8ff;
        sizePx = 20;
      } else if (state === 'thawed_damaged') {
        iconKey = BASE_SPRITE_KEYS.iconFrozen;
        ringCol = 0xf43f5e;
        tintCol = 0xff8da1;
        sizePx = 20;
      } else if (state === 'finished') {
        iconKey =
          outputId === 'heat_exchanger' || outputId === 'energy_core'
            ? BASE_SPRITE_KEYS.iconHeatExchanger
            : BASE_SPRITE_KEYS.iconAlloy;
        ringCol = 0xfbbf24;
        sizePx = 22;
      } else if (state === 'slag') {
        iconKey = BASE_SPRITE_KEYS.iconSlag;
        ringCol = 0xf97316;
        sizePx = 21;
      }

      if (iconKey && this.hasSprite(iconKey)) {
        if (ringCol !== null) {
          g.lineStyle(1.4, ringCol, 0.72 * alpha);
          g.strokeCircle(ix, iy, 10.2 * scale);
        }
        const scaledSize = Math.max(8, sizePx * scale);
        const spr = this.acquireSprite(iconKey, ix, iy, scaledSize, scaledSize, 9);
        spr.setAlpha(alpha);
        if (tintCol !== null) spr.setTint(tintCol);
        if (state === 'thawed_damaged') {
          g.lineStyle(1.8, 0xfef08a, alpha);
          g.lineBetween(ix - 4.5 * scale, iy - 4.5 * scale, ix + 4.5 * scale, iy + 4.5 * scale);
        }
        return;
      }
    }

    if (state === 'frozen') {
      // Icy blue crystal square + white frost cross
      g.fillStyle(0x38bdf8, alpha);
      g.fillRoundedRect(ix - 8.5, iy - 8.5, 17, 17, 3);
      g.lineStyle(2, 0xe0f2fe, alpha);
      g.strokeRoundedRect(ix - 8.5, iy - 8.5, 17, 17, 3);
      g.lineStyle(2, 0xffffff, 0.9 * alpha);
      g.lineBetween(ix - 4, iy, ix + 4, iy);
      g.lineBetween(ix, iy - 4, ix, iy + 4);
    } else if (state === 'thawed_intact') {
      // Bright cyan diamond + white inner core
      const pts = [
        new Phaser.Geom.Point(ix, iy - 10),
        new Phaser.Geom.Point(ix + 10, iy),
        new Phaser.Geom.Point(ix, iy + 10),
        new Phaser.Geom.Point(ix - 10, iy),
      ];
      g.fillStyle(0x06b6d4, alpha);
      g.fillPoints(pts, true);
      g.lineStyle(2, 0xa5f3fc, alpha);
      g.strokePoints(pts, true, true);
      g.fillStyle(0xffffff, 0.9 * alpha);
      g.fillCircle(ix, iy, 3);
    } else if (state === 'thawed_damaged') {
      // Coral-rose diamond + yellow crack slash
      const pts = [
        new Phaser.Geom.Point(ix, iy - 10),
        new Phaser.Geom.Point(ix + 10, iy),
        new Phaser.Geom.Point(ix, iy + 10),
        new Phaser.Geom.Point(ix - 10, iy),
      ];
      g.fillStyle(0xf43f5e, alpha);
      g.fillPoints(pts, true);
      g.lineStyle(2, 0xfecdd3, alpha);
      g.strokePoints(pts, true, true);
      g.lineStyle(2.2, 0xfef08a, alpha);
      g.lineBetween(ix - 4, iy - 4, ix + 4, iy + 4);
    } else if (state === 'finished') {
      // Radiant gold hexagon + bright star core
      const hex: Phaser.Geom.Point[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        hex.push(new Phaser.Geom.Point(ix + Math.cos(a) * 10, iy + Math.sin(a) * 10));
      }
      g.fillStyle(0xf59e0b, alpha);
      g.fillPoints(hex, true);
      g.lineStyle(2.2, 0xfef08a, alpha);
      g.strokePoints(hex, true, true);
      g.fillStyle(0xffffff, 0.95 * alpha);
      g.fillCircle(ix, iy, 3.2);
    } else if (state === 'slag') {
      // Volcanic orange-charcoal orb + glowing ember core
      g.fillStyle(0x9a3412, alpha);
      g.fillCircle(ix, iy, 8.5);
      g.lineStyle(2, 0xf97316, alpha);
      g.strokeCircle(ix, iy, 8.5);
      g.fillStyle(0xfdba74, 0.95 * alpha);
      g.fillCircle(ix - 1.5, iy - 1.5, 3.2);
    }
  }

  private drawGhost(): void {
    const g = this.ghostGfx;

    // Highlight pending confirmation tile (mobile anti-misclick)
    if (this.pendingConfirm) {
      const { x, y, kind } = this.pendingConfirm;
      const px = this.gridOriginX + x * TILE_SIZE;
      const py = this.gridOriginY + y * TILE_SIZE;
      const cx = px + TILE_SIZE / 2;
      const cy = py + TILE_SIZE / 2;
      const col = kind === 'demolish' ? 0xf43f5e : 0x34d399;
      g.fillStyle(col, 0.34);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(3, col, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      if (kind === 'move_place') {
        this.drawChevron(g, cx, cy, this.buildDir, 10, 0xffffff);
      }
      return;
    }

    if (!this.hoverTile) return;
    const { x, y } = this.hoverTile;
    const px = this.gridOriginX + x * TILE_SIZE;
    const py = this.gridOriginY + y * TILE_SIZE;
    const cx = px + TILE_SIZE / 2;
    const cy = py + TILE_SIZE / 2;

    if (this.activeTool === 'select') {
      if (!this.useArtSprites || this.altKeyDown) {
        g.lineStyle(1.5, 0x38bdf8, 0.4);
        g.strokeRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
      }
      return;
    }

    if (this.activeTool === 'demolish') {
      const b = this.sim.getBuildingAt(x, y);
      const canDel =
        b !== null && b.type !== 'furnace' && b.type !== 'unload' && b.type !== 'warehouse';
      g.fillStyle(canDel ? 0xf43f5e : 0x64748b, 0.28);
      g.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
      g.lineStyle(2, canDel ? 0xfb7185 : 0x94a3b8, 0.9);
      g.strokeRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
      return;
    }

    if (this.activeTool === 'move') {
      if (!this.movingBlueprint) {
        const b = this.sim.getBuildingAt(x, y);
        const canPick = b !== null && b.type !== 'furnace';
        g.fillStyle(canPick ? 0x38bdf8 : 0xf43f5e, 0.22);
        g.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        g.lineStyle(2, canPick ? 0x38bdf8 : 0xfb7185, 0.9);
        g.strokeRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
      } else {
        const valid = this.sim.canPlaceAt(this.movingBlueprint.blueprint.type, x, y).ok;
        g.fillStyle(valid ? 0x34d399 : 0xf43f5e, 0.28);
        g.fillRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
        g.lineStyle(2, valid ? 0x34d399 : 0xfb7185, 0.95);
        g.strokeRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
        this.drawChevron(g, cx, cy, this.buildDir, 10, 0xffffff);
        this.acquireLabel(cx, py - 8, '搬移放置 (R 旋轉)', '#6ee7b7', '10px', 'rgba(11,18,28,0.85)');
      }
      return;
    }

    const valid =
      this.sim.canPlaceAt(this.activeTool, x, y).ok ||
      (this.activeTool === 'belt' && this.sim.getBuildingAt(x, y)?.type === 'belt');
    g.fillStyle(valid ? 0x34d399 : 0xf43f5e, 0.26);
    g.fillRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
    g.lineStyle(2, valid ? 0x34d399 : 0xfb7185, 0.95);
    g.strokeRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);

    this.drawChevron(g, cx, cy, this.buildDir, 9, 0xffffff);
    if (this.activeTool === 'processor') {
      this.drawPortTriangle(g, cx, cy, this.buildDir, 0xfbbf24);
      this.drawPortTriangle(g, cx, cy, rotateDirCW(this.buildDir), 0xea580c);
    }
  }
}
