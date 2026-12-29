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

  private floorTileSprite: Phaser.GameObjects.TileSprite | null = null;
  private floorGfx!: Phaser.GameObjects.Graphics;
  private buildingGfx!: Phaser.GameObjects.Graphics;
  private overlayGfx!: Phaser.GameObjects.Graphics;
  private itemGfx!: Phaser.GameObjects.Graphics;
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
      [BASE_SPRITE_KEYS.furnace, '/assets/furnace.png'],
      [BASE_SPRITE_KEYS.thawer, '/assets/thawer.png'],
      [BASE_SPRITE_KEYS.splitter, '/assets/sorter.png'],
      [BASE_SPRITE_KEYS.processor, '/assets/processor.png'],
      [BASE_SPRITE_KEYS.unload, '/assets/intake.png'],
      [BASE_SPRITE_KEYS.warehouse, '/assets/warehouse.png'],
      [BASE_SPRITE_KEYS.recycler, '/assets/recycler.png'],
      [BASE_SPRITE_KEYS.vent, '/assets/discharge.png'],
      [BASE_SPRITE_KEYS.floor, '/assets/base-floor.webp'],
      [BASE_SPRITE_KEYS.iconFrozen, '/assets/icon-frozen.png'],
      [BASE_SPRITE_KEYS.iconAlloy, '/assets/icon-alloy.png'],
      [BASE_SPRITE_KEYS.iconHeatExchanger, '/assets/icon-heat-exchanger.png'],
      [BASE_SPRITE_KEYS.iconSlag, '/assets/icon-slag.png'],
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
    if (!this.textures.exists(key)) return false;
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

  public create(): void {
    this.input.addPointer(2); // Enable multi-touch for pinch-zoom

    if (this.hasSprite(BASE_SPRITE_KEYS.floor)) {
      const gridW = this.sim.config.gridCols * TILE_SIZE;
      const gridH = this.sim.config.gridRows * TILE_SIZE;
      this.floorTileSprite = this.add
        .tileSprite(this.gridOriginX, this.gridOriginY, gridW, gridH, BASE_SPRITE_KEYS.floor)
        .setOrigin(0, 0)
        .setTileScale(0.5, 0.5)
        .setDepth(-1)
        .setAlpha(0.95);
    }

    this.floorGfx = this.add.graphics().setDepth(0);
    this.buildingGfx = this.add.graphics().setDepth(2);
    this.overlayGfx = this.add.graphics().setDepth(7);
    this.itemGfx = this.add.graphics().setDepth(8);
    this.ghostGfx = this.add.graphics().setDepth(14);
    this.vignetteGfx = this.add.graphics().setDepth(15);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.floorTileSprite?.destroy();
      this.floorTileSprite = null;
      for (const img of this.buildingSpritePool) img.destroy();
      this.buildingSpritePool = [];
    });

    this.input.mouse?.disableContextMenu();
    this.setupPointerEvents();
    this.setupResizeHandling();

    this.drawFloor();
    this.fitCameraToGrid();
  }

  public fitCameraToGrid(): void {
    const cam = this.cameras?.main;
    if (!cam) return;
    const viewW = Math.max(100, this.scale.width);
    const viewH = Math.max(100, this.scale.height);
    cam.setSize(viewW, viewH);
    this.fitZoom = Math.min(viewW / this.worldWidth, viewH / this.worldHeight);
    cam.setZoom(this.fitZoom);
    cam.centerOn(this.worldWidth / 2, this.worldHeight / 2);
  }

  public zoomBy(factor: number): void {
    const cam = this.cameras?.main;
    if (!cam) return;
    const minZoom = this.fitZoom * 0.72;
    const maxZoom = Math.max(2.2, this.fitZoom * 2.6);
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
    this.animTime += clampedDeltaSec;

    if (!this.externalPaused && this.speedMultiplier > 0) {
      this.sim.step(clampedDeltaSec * this.speedMultiplier);
    }

    this.updateVisualBeltTrackers(clampedDeltaSec);
    if (this.useArtSprites) {
      this.stepSliceVisualFx(clampedDeltaSec);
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

  /** Draw grid + heat zone floor rings (Ring 1 Overheat, Ring 2–5 Golden, Ring 6+ Cold) */
  public drawFloor(): void {
    const g = this.floorGfx;
    g.clear();

    const cols = this.sim.config.gridCols;
    const rows = this.sim.config.gridRows;
    const art = this.useArtSprites;
    const hasFloorTex = art && this.hasSprite(BASE_SPRITE_KEYS.floor);

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = this.gridOriginX + x * TILE_SIZE;
        const py = this.gridOriginY + y * TILE_SIZE;
        const ring = this.sim.getHeatRing(x, y);

        let fill = art ? 0x162433 : 0x0e1928;
        let fillAlpha = hasFloorTex ? 0.14 : 0.96;
        let border = art ? 0x5c7c9c : 0x1e2e45;
        let borderAlpha = hasFloorTex ? 0.24 : 0.6;

        if (ring === 0) {
          fill = art ? 0x451a0a : 0x2b160d;
          fillAlpha = hasFloorTex ? 0.34 : 0.96;
          border = 0xf97316;
          borderAlpha = 0.68;
        } else if (ring === 1) {
          fill = art ? 0x431c0d : 0x241711;
          fillAlpha = hasFloorTex ? 0.24 : 0.96;
          border = 0xf97316;
          borderAlpha = 0.38;
        } else if (ring <= this.sim.config.heatZoneGoldenMaxRing) {
          fill = art ? 0x1d2b38 : 0x16222c;
          fillAlpha = hasFloorTex ? 0.14 : 0.96;
          border = art ? 0xd4b65e : 0xcab151;
          borderAlpha = hasFloorTex ? 0.26 : 0.24;
        } else {
          fill = art ? 0x0e1c2b : 0x0b1524;
          fillAlpha = hasFloorTex ? 0.28 : 0.96;
          border = art ? 0x558ab3 : 0x38bdf8;
          borderAlpha = hasFloorTex ? 0.22 : 0.2;
        }

        g.fillStyle(fill, fillAlpha);
        g.fillRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        g.lineStyle(1, border, borderAlpha);
        g.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
      }
    }

    const fx = this.sim.config.furnaceOriginX;
    const fy = this.sim.config.furnaceOriginY;
    const gLeft = Math.max(0, fx - 5);
    const gTop = Math.max(0, fy - 5);
    const gRight = Math.min(cols - 1, fx + 1 + 5);
    const gBottom = Math.min(rows - 1, fy + 1 + 5);
    g.lineStyle(1.5, 0xeab308, hasFloorTex ? 0.42 : 0.32);
    g.strokeRect(
      this.gridOriginX + gLeft * TILE_SIZE + 1,
      this.gridOriginY + gTop * TILE_SIZE + 1,
      (gRight - gLeft + 1) * TILE_SIZE - 2,
      (gBottom - gTop + 1) * TILE_SIZE - 2,
    );

    g.lineStyle(1.5, 0xf97316, hasFloorTex ? 0.56 : 0.45);
    g.strokeRect(
      this.gridOriginX + (fx - 1) * TILE_SIZE + 1,
      this.gridOriginY + (fy - 1) * TILE_SIZE + 1,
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

  private renderFrame(): void {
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

    // Pass 3: High-contrast moving & stalled items on Belts & Splitters (depth 8/9)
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
        );
      } else {
        const glide = this.visualGlides.get(b.id);
        if (glide) {
          const t = Math.min(1, glide.elapsedRealSec / glide.durationRealSec);
          this.drawTransitItem(
            b,
            glide.state,
            0.2 + t * 0.8,
            glide.fromDir,
            false,
            0.92,
            glide.outputId,
            glide.isWeaponCore,
          );
        }
      }
    }

    // Pass 3.5: v1.2 Slice-Only Base Test Dummy beside Warehouse + Thaw Reveal Moment Bursts
    if (this.useArtSprites) {
      this.drawSliceTestRangeAndBursts();
    }

    // Pass 4: Blueprint / Move / Confirm Highlight Ghost
    this.drawGhost();

    // Pass 5: Base Vignette Atmosphere Overlay (v1.0 parameterized toggle)
    if (this.useArtSprites) {
      const atmo = this.getEffectiveAtmosphere();
      if (atmo.enableVignette) {
        const vg = this.vignetteGfx;
        const gx = this.gridOriginX;
        const gy = this.gridOriginY;
        const gw = this.sim.config.gridCols * TILE_SIZE;
        const gh = this.sim.config.gridRows * TILE_SIZE;
        // Layered dark cold frame around the Base perimeter (subtle, never blocks center visibility)
        const bands: Array<[number, number]> = [
          [42, 0.08],
          [26, 0.11],
          [14, 0.15],
          [6, 0.2],
        ];
        for (const [bw, a] of bands) {
          vg.lineStyle(bw, 0x040b14, a);
          vg.strokeRect(gx + bw * 0.5, gy + bw * 0.5, gw - bw, gh - bw);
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

      // Subtle dashed firing lane beside Warehouse
      ov.lineStyle(1.4, 0xfbbf24, 0.28);
      ov.lineBetween(standX, standY, dummyX, dummyY);

      // Firing stand pedestal (moves back briefly on Recoil Blast!)
      ov.fillStyle(0x0f172a, 0.85);
      ov.fillRoundedRect(sx - 12, standY - 12, 24, 24, 6);
      ov.lineStyle(1.8, 0xf59e0b, 0.85);
      ov.strokeRoundedRect(sx - 12, standY - 12, 24, 24, 6);
      ov.fillStyle(0xfef08a, 0.9);
      ov.fillCircle(sx, standY, 4);

      // Thin wooden test partition behind dummy (visualizes Pierce Through!)
      ov.fillStyle(0x475569, 0.88);
      ov.fillRoundedRect(wallX - 4, dummyY - 22, 8, 44, 3);
      ov.lineStyle(1.5, 0x94a3b8, 0.9);
      ov.strokeRoundedRect(wallX - 4, dummyY - 22, 8, 44, 3);

      // Target Dummy beside Warehouse (inanimate wooden/steel bullseye dummy — never a living enemy!)
      const flash = this.dummyHitFlashSec > 0;
      ov.fillStyle(0x020617, 0.55);
      ov.fillEllipse(dummyX, dummyY + 18, 34, 12);
      // Stand pole + crossbeam
      ov.fillStyle(0x78350f, 1);
      ov.fillRect(dummyX - 3, dummyY - 10, 6, 28);
      ov.fillRect(dummyX - 15, dummyY - 6, 30, 5);
      // Target bullseye torso
      ov.fillStyle(flash ? 0xffffff : 0x1e293b, 1);
      ov.fillCircle(dummyX, dummyY - 4, 14);
      ov.lineStyle(2.5, flash ? 0xfef08a : 0xf43f5e, 0.96);
      ov.strokeCircle(dummyX, dummyY - 4, 14);
      ov.lineStyle(2, 0xfef2f2, 0.9);
      ov.strokeCircle(dummyX, dummyY - 4, 8);
      ov.fillStyle(flash ? 0xfbbf24 : 0xef4444, 1);
      ov.fillCircle(dummyX, dummyY - 4, 3.5);
      // Subtle clickable glow ring
      ov.lineStyle(1.5, 0xfbbf24, 0.25 + pulse * 0.25);
      ov.strokeCircle(dummyX, dummyY - 4, 19 + pulse * 2);

      this.acquireLabel(
        dummyX,
        dummyY - 27,
        '🎯 試射假人靶',
        '#fde68a',
        '10.5px',
        'rgba(8,14,24,0.92)',
      );
      if (this.dummyFeedbackSec > 0 && this.dummyFeedbackText) {
        this.acquireLabel(
          (standX + dummyX) * 0.5,
          dummyY + 25,
          this.dummyFeedbackText,
          '#67e8f9',
          '10.5px',
          'rgba(8,14,24,0.94)',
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

  private drawBuilding(b: Building): void {
    const g = this.buildingGfx;
    const ov = this.overlayGfx;
    const art = this.useArtSprites;
    const isSelected = b.id === this.selectedBuildingId;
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

      // Parameterized Furnace Warm Breathing Glow (radius scales with Lv1->Lv2 progress / level!)
      if (atmo.enableFurnaceGlow) {
        const levelScale = 1.0 + atmo.furnaceProgressFrac * 0.35 + (atmo.furnaceUpgraded ? 0.15 : 0);
        const breath = 1.0 + slowPulse * 0.08;
        const baseR = size * 0.78 * levelScale * breath;
        if (art) {
          g.fillStyle(0xf97316, 0.055 + slowPulse * 0.03);
          g.fillCircle(cx, cy, baseR * 1.85);
          g.fillStyle(auraColor, 0.09 + beaconFrac * 0.06 + slowPulse * 0.045);
          g.fillCircle(cx, cy, baseR * 1.25);
          g.fillStyle(0xfef08a, 0.12 + slowPulse * 0.05);
          g.fillCircle(cx, cy, baseR * 0.72);
        } else {
          g.fillStyle(auraColor, 0.1 + beaconFrac * 0.09 + slowPulse * 0.04);
          g.fillCircle(cx, cy, size * 0.76);
        }
      }

      // Parameterized Beacon Aura Ring
      if (art && atmo.enableBeaconAura) {
        const ringR = size * (0.76 + beaconFrac * 0.24 + slowPulse * 0.04);
        g.lineStyle(2.2, this.sim.isThrottled ? 0xf97316 : 0x38bdf8, 0.24 + beaconFrac * 0.28 + slowPulse * 0.12);
        g.strokeCircle(cx, cy, ringR);
        g.lineStyle(1.4, 0xfde047, 0.2 + slowPulse * 0.18);
        g.strokeCircle(cx, cy, ringR * 0.84);
      }

      if (this.hasSprite(BASE_SPRITE_KEYS.furnace)) {
        const sp = BASE_SPRITE_DISPLAY.furnace;
        g.fillStyle(0x040912, 0.56);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        this.acquireSprite(
          BASE_SPRITE_KEYS.furnace,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (isSelected) {
          ov.lineStyle(3, 0x38bdf8, 1);
          ov.strokeRoundedRect(px + 3, py + 3, size - 6, size - 6, 12);
        } else if (this.sim.isThrottled) {
          ov.lineStyle(2.2, 0xf97316, 0.65 + pulse * 0.35);
          ov.strokeRoundedRect(px + 3, py + 3, size - 6, size - 6, 12);
        }
        const fTitle = atmo.furnaceUpgraded ? '核心爐火 Lv2★' : '核心爐火 Lv1';
        this.acquireLabel(cx, py + 9, fTitle, '#fde68a', titleSize, darkPill);
        this.acquireLabel(
          cx,
          py + size - 10,
          `信標 ${this.sim.beaconKw.toFixed(1)}kW`,
          this.sim.isThrottled ? '#fed7aa' : '#fef08a',
          titleSize,
          this.sim.isThrottled ? '#9a3412' : darkPill,
        );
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

      const bg = stalled ? 0x451a22 : saturated ? 0x352718 : art ? 0x1a2836 : 0x1b293b;
      const borderCol = isSelected
        ? 0x38bdf8
        : stalled
          ? 0xf43f5e
          : saturated
            ? 0xf59e0b
            : art
              ? 0x4c6884
              : 0x3c526e;
      const borderW = isSelected || stalled ? 2.4 : saturated ? 1.8 : 1;

      g.fillStyle(bg, art ? 0.9 : 0.96);
      g.fillRoundedRect(px + 4, py + 4, TILE_SIZE - 8, TILE_SIZE - 8, 6);
      g.lineStyle(borderW, borderCol, stalled ? 0.65 + pulse * 0.35 : 0.95);
      g.strokeRoundedRect(px + 4, py + 4, TILE_SIZE - 8, TILE_SIZE - 8, 6);

      // Animated directional chevrons (freeze when stalled so jam is instantly obvious!)
      const delta = DIR_DELTA[b.dir];
      const animSpeed = stalled ? 0 : Math.max(0.3, Math.min(2.2, this.speedMultiplier));
      const offset = stalled ? 0 : ((this.animTime * 22 * animSpeed) % 14) - 7;
      const chevCol = stalled ? 0xfb7185 : saturated ? 0xfbbf24 : art ? 0x89a6c4 : 0x64748b;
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
        this.acquireLabel(cx, py + 8, '僅成品', '#fecdd3', art ? '10px' : '9px', '#9f1239');
      } else if (stalled) {
        this.acquireLabel(cx, py + 8, '堵塞', '#fecdd3', art ? '10px' : '9px', '#9f1239');
      } else if (saturated) {
        this.acquireLabel(cx, py + 8, '限6/m', '#fde68a', art ? '10px' : '9px', '#78350f');
      }
      return;
    }

    if (b.type === 'splitter') {
      const isPrio = b.splitterMode === 'priority';
      const stalled = (this.stallTimers.get(b.id) ?? 0) > 0.15;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.splitter);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.splitter;
        g.fillStyle(stalled ? 0x451a22 : 0x13202e, 0.72);
        g.fillRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 7);
        g.fillStyle(0x040912, 0.52);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        const img = this.acquireSprite(
          BASE_SPRITE_KEYS.splitter,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (stalled) img.setTint(0xffb4c0);

        if (isSelected || stalled || isPrio) {
          ov.lineStyle(
            isSelected || stalled ? 2.5 : 1.5,
            isSelected ? 0x38bdf8 : stalled ? 0xf43f5e : 0xfbbf24,
            stalled ? 0.65 + pulse * 0.35 : 0.95,
          );
          ov.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        }
      } else {
        g.fillStyle(stalled ? 0x451a22 : isPrio ? 0x2a243b : 0x1e3247, 1);
        g.fillRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
        g.lineStyle(
          isSelected || stalled ? 2.5 : 1.6,
          isSelected ? 0x38bdf8 : stalled ? 0xf43f5e : isPrio ? 0xfbbf24 : 0x60a5fa,
          1,
        );
        g.strokeRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
      }

      const arrowTarget = useSpr ? ov : g;
      const sides: Array<'front' | 'left' | 'right'> = ['front', 'left', 'right'];
      for (const side of sides) {
        const outDir = this.sim.getSplitterOutputDir(b, side);
        const d = DIR_DELTA[outDir];
        const isP = isPrio && b.prioritySide === side;
        this.drawChevron(
          arrowTarget,
          cx + d.dx * 17,
          cy + d.dy * 17,
          outDir,
          isP ? 7 : 5,
          isP ? 0xfbbf24 : useSpr ? 0xcbd5e1 : 0x94a3b8,
        );
      }

      if (stalled) {
        this.acquireLabel(cx, py + 8, '堵塞', '#fecdd3', art ? '10px' : '9px', '#9f1239');
      }
      this.acquireLabel(
        cx,
        py + TILE_SIZE - 8,
        isPrio ? '優先' : '平均',
        isPrio ? '#fde047' : '#bae6fd',
        lblSize,
        useSpr ? darkPill : undefined,
      );
      return;
    }

    if (b.type === 'unload') {
      const congested = b.outputBuffer.length >= 24 && b.status === 'blocked_output';
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.unload);
      const hudG = useSpr ? ov : g;

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.unload;
        g.fillStyle(0x13202e, 0.72);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.fillStyle(0x040912, 0.54);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        this.acquireSprite(
          BASE_SPRITE_KEYS.unload,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (isSelected || congested) {
          ov.lineStyle(2.5, isSelected ? 0xffffff : 0xf59e0b, congested ? 0.65 + pulse * 0.35 : 0.95);
          ov.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        }
      } else {
        g.fillStyle(art ? 0x162d42 : 0x0c344d, 1);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.lineStyle(
          isSelected || congested ? 2.5 : 2,
          isSelected ? 0xffffff : congested ? 0xf59e0b : art ? 0x60a5c8 : 0x38bdf8,
          1,
        );
        g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      }

      const fillRatio = b.outputBuffer.length / this.sim.config.unloadStagingCapacity;
      hudG.fillStyle(0x0b1a29, 0.95);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, TILE_SIZE - 12, 5);
      hudG.fillStyle(congested ? 0xf59e0b : 0x38bdf8, 1);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, (TILE_SIZE - 12) * fillRatio, 5);

      this.acquireLabel(
        cx,
        useSpr ? py + 9 : cy - 9,
        '卸貨口',
        '#bae6fd',
        titleSize,
        useSpr ? darkPill : undefined,
      );
      this.acquireLabel(
        cx,
        useSpr ? py + TILE_SIZE - 18 : cy + 5,
        `${b.outputBuffer.length}/48`,
        '#ffffff',
        '11px',
        useSpr ? (congested ? '#92400e' : darkPill) : undefined,
      );
      return;
    }

    if (b.type === 'warehouse') {
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.warehouse);

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.warehouse;
        g.fillStyle(0x13202e, 0.72);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.fillStyle(0x040912, 0.54);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        this.acquireSprite(
          BASE_SPRITE_KEYS.warehouse,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (isSelected) {
          ov.lineStyle(2.5, 0xffffff, 0.95);
          ov.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        }
      } else {
        g.fillStyle(art ? 0x262a31 : 0x3b2c0d, 1);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.lineStyle(isSelected ? 2.5 : 2, isSelected ? 0xffffff : art ? 0xd9a84e : 0xfbbf24, 1);
        g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      }

      this.acquireLabel(
        cx,
        useSpr ? py + 9 : cy - 9,
        '倉庫口',
        '#fde68a',
        titleSize,
        useSpr ? darkPill : undefined,
      );
      this.acquireLabel(
        cx,
        useSpr ? py + TILE_SIZE - 10 : cy + 7,
        `${this.sim.finishedStoredCount}`,
        '#fef08a',
        '13px',
        useSpr ? darkPill : undefined,
      );
      return;
    }

    if (b.type === 'thawer') {
      const isFast = b.thawMode === 'fast';
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const outFull = b.outputBuffer.length >= this.sim.config.machineOutputBuffer;
      const alertBorder = outFull ? 0xf43f5e : inFull ? 0xf59e0b : isFast ? 0xfb7185 : 0x22d3ee;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.thawer);
      const hudG = useSpr ? ov : g;

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.thawer;
        g.fillStyle(isFast ? 0x2d1d24 : 0x13202e, 0.72);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.fillStyle(0x040912, 0.54);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        const img = this.acquireSprite(
          BASE_SPRITE_KEYS.thawer,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (isFast) img.setTint(0xffd0d6);

        if (isSelected || inFull || outFull || isFast) {
          ov.lineStyle(
            isSelected || inFull || outFull ? 2.5 : 1.5,
            isSelected ? 0xffffff : alertBorder,
            inFull || outFull ? 0.65 + pulse * 0.35 : 0.9,
          );
          ov.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        }
      } else {
        g.fillStyle(isFast ? 0x3a1c28 : 0x123244, 1);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.lineStyle(
          isSelected || inFull || outFull ? 2.5 : 1.8,
          isSelected ? 0xffffff : alertBorder,
          inFull || outFull ? 0.65 + pulse * 0.35 : 1,
        );
        g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      }

      this.drawPortTriangle(hudG, cx, cy, b.dir, 0x22d3ee);

      // Progress bar with 50% reveal tick
      const barW = TILE_SIZE - 12;
      hudG.fillStyle(0x0b121c, 0.95);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, barW, 5);
      hudG.fillStyle(isFast ? 0xfb7185 : 0x38bdf8, 1);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, barW * b.progress, 5);
      hudG.lineStyle(1.5, 0xfef08a, 0.95);
      hudG.lineBetween(
        px + 6 + barW * 0.5,
        py + TILE_SIZE - 10,
        px + 6 + barW * 0.5,
        py + TILE_SIZE - 3,
      );

      // Visual mini buffer trays (input left, output right) with full highlight!
      this.drawBufferTray(hudG, px + 5, py + 4, b.inputBuffer, inFull, 0x7dd3fc);
      this.drawBufferTray(hudG, px + TILE_SIZE - 26, py + 4, b.outputBuffer, outFull, 0x22d3ee);

      const revealTag = b.activeItem?.revealed ? '★' : '';
      this.acquireLabel(
        cx,
        useSpr ? py + TILE_SIZE - 17 : cy + 1,
        `解凍${isFast ? '快' : '慢'}${revealTag}`,
        isFast ? '#fecdd3' : '#cffafe',
        lblSize,
        useSpr ? (isFast ? 'rgba(136,19,55,0.92)' : darkPill) : undefined,
      );
      this.drawStatusPill(cx, py + 17, b.status, inFull);
      return;
    }

    if (b.type === 'processor') {
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const outFull = b.outputBuffer.length >= this.sim.config.machineOutputBuffer;
      const slagFull = b.slagBuffer.length >= this.sim.config.machineOutputBuffer;
      const alertBorder = slagFull || outFull ? 0xf43f5e : inFull ? 0xf59e0b : 0xa78bfa;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.processor);
      const hudG = useSpr ? ov : g;

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.processor;
        g.fillStyle(0x13202e, 0.72);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.fillStyle(0x040912, 0.54);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        this.acquireSprite(
          BASE_SPRITE_KEYS.processor,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (isSelected || inFull || outFull || slagFull) {
          ov.lineStyle(
            2.5,
            isSelected ? 0xffffff : alertBorder,
            inFull || outFull || slagFull ? 0.65 + pulse * 0.35 : 0.95,
          );
          ov.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        }
      } else {
        g.fillStyle(0x28213d, 1);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.lineStyle(
          isSelected || inFull || outFull || slagFull ? 2.5 : 1.8,
          isSelected ? 0xffffff : alertBorder,
          inFull || outFull || slagFull ? 0.65 + pulse * 0.35 : 1,
        );
        g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      }

      // Product output port (Gold) + Dedicated Slag output port (Orange)
      this.drawPortTriangle(hudG, cx, cy, b.dir, 0xfbbf24);
      this.drawPortTriangle(hudG, cx, cy, this.sim.getProcessorSlagDir(b), 0xea580c);

      const barW = TILE_SIZE - 12;
      hudG.fillStyle(0x0b121c, 0.95);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, barW, 5);
      hudG.fillStyle(0xf59e0b, 1);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, barW * b.progress, 5);

      // Input tray (left), Product out tray (top-right), Slag out tray (mid-right)
      this.drawBufferTray(hudG, px + 5, py + 4, b.inputBuffer, inFull, 0x22d3ee);
      this.drawBufferTray(hudG, px + TILE_SIZE - 26, py + 4, b.outputBuffer, outFull, 0xfbbf24);
      this.drawBufferTray(hudG, px + TILE_SIZE - 26, py + 12, b.slagBuffer, slagFull, 0xea580c);

      const routeKind = this.useArtSprites ? this.sim.detectProcessorCraftRoute(b.id) : null;
      this.acquireLabel(
        cx,
        useSpr ? py + TILE_SIZE - 17 : cy + 2,
        routeKind === 'recycler_line' ? '加工·回收' : routeKind === 'coolant_line' ? '加工·冷媒' : '加工機',
        routeKind === 'recycler_line' ? '#6ee7b7' : '#fef3c7',
        lblSize,
        useSpr ? darkPill : undefined,
      );
      this.drawStatusPill(cx, py + 18, b.status, inFull);
      return;
    }

    if (b.type === 'recycler') {
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.recycler);
      const hudG = useSpr ? ov : g;

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.recycler;
        g.fillStyle(0x13202e, 0.72);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.fillStyle(0x040912, 0.54);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        this.acquireSprite(
          BASE_SPRITE_KEYS.recycler,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (isSelected || inFull) {
          ov.lineStyle(2.5, isSelected ? 0xffffff : 0xf59e0b, inFull ? 0.65 + pulse * 0.35 : 0.95);
          ov.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        }
      } else {
        g.fillStyle(art ? 0x162b30 : 0x0f3229, 1);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.lineStyle(
          isSelected || inFull ? 2.5 : 1.8,
          isSelected ? 0xffffff : inFull ? 0xf59e0b : art ? 0x4b9e8e : 0x34d399,
          1,
        );
        g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      }

      const barW = TILE_SIZE - 12;
      hudG.fillStyle(0x0b121c, 0.95);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, barW, 5);
      hudG.fillStyle(0x34d399, 1);
      hudG.fillRect(px + 6, py + TILE_SIZE - 9, barW * b.progress, 5);

      this.drawBufferTray(hudG, px + 5, py + 4, b.inputBuffer, inFull, 0xea580c);

      this.acquireLabel(
        cx,
        useSpr ? py + TILE_SIZE - 17 : cy - 3,
        useSpr ? (b.activeItem ? '回收-6kW' : '回收機') : '回收機',
        '#a7f3d0',
        lblSize,
        useSpr ? darkPill : undefined,
      );
      if (!useSpr) {
        this.acquireLabel(
          cx,
          cy + 9,
          b.activeItem ? '-6kW' : '待命',
          b.activeItem ? '#6ee7b7' : '#94a3b8',
          '9px',
        );
      }
      if (inFull) {
        this.acquireLabel(cx, py + 17, '入滿3/3', '#fde68a', art ? '10px' : '8px', '#78350f');
      }
      return;
    }

    if (b.type === 'vent') {
      const inFull = b.inputBuffer.length >= this.sim.config.machineInputBuffer;
      const heavyDraw = b.activePowerKw >= 7.5;
      const useSpr = this.hasSprite(BASE_SPRITE_KEYS.vent);
      const hudG = useSpr ? ov : g;

      if (useSpr) {
        const sp = BASE_SPRITE_DISPLAY.vent;
        g.fillStyle(heavyDraw ? 0x451a14 : 0x13202e, 0.72);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.fillStyle(0x040912, 0.54);
        g.fillEllipse(cx, cy + sp.shadowOffsetY, sp.shadowW, sp.shadowH);
        const img = this.acquireSprite(
          BASE_SPRITE_KEYS.vent,
          cx,
          cy + sp.offsetY,
          sp.width,
          sp.height,
          4 + b.y * 0.05,
        );
        if (heavyDraw) img.setTint(0xffc0b0);
        if (isSelected || inFull || heavyDraw) {
          ov.lineStyle(
            2.5,
            isSelected ? 0xffffff : heavyDraw ? 0xf43f5e : 0xf59e0b,
            heavyDraw || inFull ? 0.65 + pulse * 0.35 : 0.95,
          );
          ov.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        }
      } else {
        g.fillStyle(heavyDraw ? 0x4c1d13 : art ? 0x292425 : 0x3a2013, 1);
        g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
        g.lineStyle(
          isSelected || inFull || heavyDraw ? 2.5 : 1.8,
          isSelected ? 0xffffff : heavyDraw ? 0xf43f5e : art ? 0xb8744b : 0xf97316,
          1,
        );
        g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      }

      this.drawBufferTray(hudG, px + 5, py + 4, b.inputBuffer, inFull, 0xea580c);

      const kwText = b.activeItem ? `${b.activePowerKw.toFixed(1)}kW` : '保底';
      this.acquireLabel(
        cx,
        useSpr ? py + TILE_SIZE - 10 : cy - 3,
        useSpr ? (b.activeItem ? `排${b.activePowerKw.toFixed(0)}kW` : '排放口') : '排放口',
        heavyDraw ? '#fecdd3' : '#fed7aa',
        lblSize,
        useSpr ? (heavyDraw ? '#9f1239' : darkPill) : undefined,
      );
      if (!useSpr) {
        this.acquireLabel(
          cx,
          cy + 9,
          kwText,
          heavyDraw ? '#fecdd3' : b.activeItem ? '#fdba74' : '#94a3b8',
          '9px',
        );
      }
      if (useSpr && inFull) {
        this.acquireLabel(cx, py + 17, '入滿3/3', '#fde68a', '10px', '#78350f');
      }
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
  ): void {
    const g = this.itemGfx;
    const { cx, cy } = this.tileCenter(b.x, b.y);
    const d = DIR_DELTA[b.dir];
    const fromD = fromDir !== null ? DIR_DELTA[fromDir] : { dx: -d.dx, dy: -d.dy };

    const startX = cx + fromD.dx * (TILE_SIZE * 0.42);
    const startY = cy + fromD.dy * (TILE_SIZE * 0.42);
    const endX = cx + d.dx * (TILE_SIZE * 0.34);
    const endY = cy + d.dy * (TILE_SIZE * 0.34);

    const t = Phaser.Math.Clamp(progress, 0, 1);
    const ix = Phaser.Math.Linear(startX, endX, t);
    const iy = Phaser.Math.Linear(startY, endY, t);

    // Pulsing jam halo if stalled
    if (stalled) {
      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 8);
      g.fillStyle(0xf43f5e, 0.28 + pulse * 0.25);
      g.fillCircle(ix, iy, 15 + pulse * 2);
      g.lineStyle(2.2, 0xfb7185, 0.98);
      g.strokeCircle(ix, iy, 14);
    }

    // v1.2 Glowing Unidentified / Processed Weapon Core crystal on belt!
    if (this.useArtSprites && isWeaponCore) {
      const corePulse = 0.5 + 0.5 * Math.sin(this.animTime * 6.5);
      const col = state === 'finished' ? 0xfbbf24 : state === 'frozen' ? 0xe879f9 : 0x38bdf8;
      g.fillStyle(col, (0.22 + corePulse * 0.14) * alpha);
      g.fillCircle(ix, iy, 14 + corePulse * 2);
      g.fillStyle(0x050a12, 0.82 * alpha);
      g.fillCircle(ix, iy + 1, 10);
      g.fillStyle(col, 0.96 * alpha);
      g.beginPath();
      g.moveTo(ix, iy - 9);
      g.lineTo(ix + 8, iy);
      g.lineTo(ix, iy + 9);
      g.lineTo(ix - 8, iy);
      g.closePath();
      g.fillPath();
      g.lineStyle(1.8, 0xffffff, 0.96 * alpha);
      g.strokePath();
      g.fillStyle(0xfef9c3, alpha);
      g.fillCircle(ix, iy, 2.8);
      return;
    }

    // Dark high-contrast shadow disc so every item pops even when zoomed out on mobile
    g.fillStyle(0x050a12, 0.78 * alpha);
    g.fillCircle(ix, iy + 1.5, 11);

    // v1.0 Sliced Item Icon Sprites on Belts (with automatic fallback to legacy shapes)
    if (this.useArtSprites) {
      let iconKey: string | null = null;
      let ringCol: number | null = null;
      let tintCol: number | null = null;
      let sizePx = 22;

      if (state === 'frozen') {
        iconKey = BASE_SPRITE_KEYS.iconFrozen;
        ringCol = 0x7dd3fc;
      } else if (state === 'thawed_intact') {
        iconKey = BASE_SPRITE_KEYS.iconFrozen;
        ringCol = 0x22d3ee;
        tintCol = 0xbef8ff;
        sizePx = 21;
      } else if (state === 'thawed_damaged') {
        iconKey = BASE_SPRITE_KEYS.iconFrozen;
        ringCol = 0xf43f5e;
        tintCol = 0xff8da1;
        sizePx = 21;
      } else if (state === 'finished') {
        iconKey =
          outputId === 'heat_exchanger' || outputId === 'energy_core'
            ? BASE_SPRITE_KEYS.iconHeatExchanger
            : BASE_SPRITE_KEYS.iconAlloy;
        ringCol = 0xfbbf24;
        sizePx = 23;
      } else if (state === 'slag') {
        iconKey = BASE_SPRITE_KEYS.iconSlag;
        ringCol = 0xf97316;
        sizePx = 22;
      }

      if (iconKey && this.hasSprite(iconKey)) {
        if (ringCol !== null) {
          g.lineStyle(1.8, ringCol, 0.9 * alpha);
          g.strokeCircle(ix, iy, 11.2);
        }
        const spr = this.acquireSprite(iconKey, ix, iy, sizePx, sizePx, 9);
        spr.setAlpha(alpha);
        if (tintCol !== null) spr.setTint(tintCol);
        if (state === 'thawed_damaged') {
          g.lineStyle(2, 0xfef08a, alpha);
          g.lineBetween(ix - 5, iy - 5, ix + 5, iy + 5);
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
      g.lineStyle(1.5, 0x38bdf8, 0.45);
      g.strokeRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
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
