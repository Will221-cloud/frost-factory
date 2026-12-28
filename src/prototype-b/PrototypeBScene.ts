import Phaser from 'phaser';
import { PrototypeBSim } from './sim.ts';
import {
  Building,
  BuildingBlueprint,
  BuildingType,
  DIR_DELTA,
  Direction,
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

export interface SceneCallbacks {
  onSelectBuilding: (buildingId: number | null) => void;
  onToolChange: (tool: ToolMode) => void;
  onDirChange: (dir: Direction) => void;
  onToast: (message: string, kind?: 'info' | 'warn' | 'err') => void;
  onTelemetryTick: () => void;
}

const TILE_SIZE = 54;

export class PrototypeBScene extends Phaser.Scene {
  public sim!: PrototypeBSim;
  private callbacks!: SceneCallbacks;

  public speedMultiplier = 1;
  public activeTool: ToolMode = 'select';
  public buildDir: Direction = 1; // East
  public selectedBuildingId: number | null = null;
  public movingBlueprint: { blueprint: BuildingBlueprint; originX: number; originY: number } | null =
    null;

  private gridOriginX = 24;
  private gridOriginY = 48;

  private floorGfx!: Phaser.GameObjects.Graphics;
  private buildingGfx!: Phaser.GameObjects.Graphics;
  private itemGfx!: Phaser.GameObjects.Graphics;
  private ghostGfx!: Phaser.GameObjects.Graphics;

  private labelPool: Phaser.GameObjects.Text[] = [];
  private activeLabelCount = 0;

  private hoverTile: { x: number; y: number } | null = null;
  private isDraggingBelt = false;
  private lastDragTile: { x: number; y: number } | null = null;
  private uiSyncAccum = 0;
  private animTime = 0;

  constructor() {
    super({ key: 'PrototypeBScene' });
  }

  public initData(sim: PrototypeBSim, callbacks: SceneCallbacks): void {
    this.sim = sim;
    this.callbacks = callbacks;
  }

  public create(): void {
    this.computeGridOrigin();

    this.floorGfx = this.add.graphics();
    this.buildingGfx = this.add.graphics();
    this.itemGfx = this.add.graphics();
    this.ghostGfx = this.add.graphics();

    this.input.mouse?.disableContextMenu();
    this.setupPointerEvents();
    this.setupResizeHandling();

    this.drawFloor();
  }

  private computeGridOrigin(): void {
    const gridW = this.sim.config.gridCols * TILE_SIZE;
    const gridH = this.sim.config.gridRows * TILE_SIZE;
    this.gridOriginX = Math.floor((this.scale.width - gridW) / 2);
    this.gridOriginY = Math.floor((this.scale.height - gridH) / 2) + 12;
  }

  private setupResizeHandling(): void {
    this.scale.on('resize', () => {
      this.computeGridOrigin();
      this.drawFloor();
    });
  }

  private worldToTile(px: number, py: number): { x: number; y: number } | null {
    const tx = Math.floor((px - this.gridOriginX) / TILE_SIZE);
    const ty = Math.floor((py - this.gridOriginY) / TILE_SIZE);
    if (!this.sim.inBounds(tx, ty)) return null;
    return { x: tx, y: ty };
  }

  private tileCenter(tx: number, ty: number): { cx: number; cy: number } {
    return {
      cx: this.gridOriginX + tx * TILE_SIZE + TILE_SIZE / 2,
      cy: this.gridOriginY + ty * TILE_SIZE + TILE_SIZE / 2,
    };
  }

  public setTool(tool: ToolMode): void {
    // If cancelling mid-move, restore blueprint to original tile safely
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
          this.callbacks.onToast(`已旋轉建築方向`);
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
    this.callbacks.onToast('已取消搬移，建築無損歸位');
  }

  private setupPointerEvents(): void {
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const tile = this.worldToTile(p.x, p.y);
      this.hoverTile = tile;

      if (this.isDraggingBelt && tile && this.activeTool === 'belt') {
        this.handleBeltDrag(tile);
      }
    });

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const tile = this.worldToTile(p.x, p.y);

      // Right-click: cancel move / return to select / quick demolish in select mode
      if (p.rightButtonDown()) {
        if (this.movingBlueprint) {
          this.cancelMoveRestore();
          this.setTool('select');
          return;
        }
        if (this.activeTool !== 'select') {
          this.setTool('select');
          return;
        }
        if (tile) {
          this.tryDemolish(tile.x, tile.y);
        }
        return;
      }

      if (!tile) return;

      if (this.activeTool === 'select') {
        const b = this.sim.getBuildingAt(tile.x, tile.y);
        this.selectedBuildingId = b ? b.id : null;
        this.callbacks.onSelectBuilding(this.selectedBuildingId);
        return;
      }

      if (this.activeTool === 'demolish') {
        this.tryDemolish(tile.x, tile.y);
        return;
      }

      if (this.activeTool === 'move') {
        this.handleMoveClick(tile.x, tile.y);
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

    this.input.on('pointerup', () => {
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

      // Orient previous belt tile smoothly toward this new tile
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

  private tryDemolish(x: number, y: number): void {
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

  private handleMoveClick(x: number, y: number): void {
    if (!this.movingBlueprint) {
      const res = this.sim.pickUpForMove(x, y);
      if (!res.ok || !res.blueprint) {
        this.callbacks.onToast(res.reason || '無法搬移', 'err');
        return;
      }
      this.movingBlueprint = { blueprint: res.blueprint, originX: x, originY: y };
      this.buildDir = res.blueprint.dir;
      this.callbacks.onDirChange(this.buildDir);
      this.callbacks.onToast('已拾取建築（設定與緩衝完整保留），點選空地放下或按 R 旋轉');
      return;
    }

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

    if (this.speedMultiplier > 0) {
      this.sim.step(clampedDeltaSec * this.speedMultiplier);
    }

    this.renderFrame();

    this.uiSyncAccum += clampedDeltaSec;
    if (this.uiSyncAccum >= 0.1) {
      this.uiSyncAccum = 0;
      this.callbacks.onTelemetryTick();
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
        .setDepth(10);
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

  /** Draw grid + heat zone floor rings (Ring 1 Overheat, Ring 2–5 Golden, Ring 6+ Cold) */
  public drawFloor(): void {
    const g = this.floorGfx;
    g.clear();

    const cols = this.sim.config.gridCols;
    const rows = this.sim.config.gridRows;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = this.gridOriginX + x * TILE_SIZE;
        const py = this.gridOriginY + y * TILE_SIZE;
        const ring = this.sim.getHeatRing(x, y);

        let fill = 0x0e1928;
        let fillAlpha = 0.92;
        let border = 0x1e2e45;
        let borderAlpha = 0.6;

        if (ring === 0) {
          fill = 0x2b160d;
          border = 0xf97316;
          borderAlpha = 0.7;
        } else if (ring === 1) {
          // Ring 1: Overheat zone (v0.1 off, shown visually on floor)
          fill = 0x241711;
          border = 0xf97316;
          borderAlpha = 0.35;
        } else if (ring <= this.sim.config.heatZoneGoldenMaxRing) {
          // Rings 2..5: Golden zone
          fill = 0x16222c;
          border = 0xcab151;
          borderAlpha = 0.22;
        } else {
          // Ring 6+: Cold outer zone
          fill = 0x0b1524;
          border = 0x38bdf8;
          borderAlpha = 0.16;
        }

        g.fillStyle(fill, fillAlpha);
        g.fillRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        g.lineStyle(1, border, borderAlpha);
        g.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
      }
    }

    // Highlight Golden Heat Zone outer border
    const fx = this.sim.config.furnaceOriginX;
    const fy = this.sim.config.furnaceOriginY;
    const gLeft = Math.max(0, fx - 5);
    const gTop = Math.max(0, fy - 5);
    const gRight = Math.min(cols - 1, fx + 1 + 5);
    const gBottom = Math.min(rows - 1, fy + 1 + 5);
    g.lineStyle(1.5, 0xeab308, 0.32);
    g.strokeRect(
      this.gridOriginX + gLeft * TILE_SIZE + 1,
      this.gridOriginY + gTop * TILE_SIZE + 1,
      (gRight - gLeft + 1) * TILE_SIZE - 2,
      (gBottom - gTop + 1) * TILE_SIZE - 2,
    );

    // Highlight Overheat ring 1 outline around 2x2 furnace
    g.lineStyle(1.5, 0xf97316, 0.45);
    g.strokeRect(
      this.gridOriginX + (fx - 1) * TILE_SIZE + 1,
      this.gridOriginY + (fy - 1) * TILE_SIZE + 1,
      4 * TILE_SIZE - 2,
      4 * TILE_SIZE - 2,
    );
  }

  private renderFrame(): void {
    this.activeLabelCount = 0;
    this.buildingGfx.clear();
    this.itemGfx.clear();
    this.ghostGfx.clear();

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

    // Pass 3: Moving Items on Belts & Splitters
    for (const b of buildings) {
      if ((b.type === 'belt' || b.type === 'splitter') && b.transitItem) {
        this.drawTransitItem(b, b.transitItem);
      }
    }

    // Pass 4: Blueprint / Move / Hover Ghost
    this.drawGhost();

    this.hideUnusedLabels();
  }

  private drawBuilding(b: Building): void {
    const g = this.buildingGfx;
    const isSelected = b.id === this.selectedBuildingId;

    if (b.type === 'furnace') {
      const px = this.gridOriginX + b.x * TILE_SIZE;
      const py = this.gridOriginY + b.y * TILE_SIZE;
      const size = TILE_SIZE * 2;
      const cx = px + size / 2;
      const cy = py + size / 2;

      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 3.2);
      const beaconFrac = (this.sim.beaconKw - 15) / 10; // 0..1
      const auraColor = this.sim.isThrottled ? 0xf97316 : 0xfbbf24;

      // Warm thermal aura
      g.fillStyle(auraColor, 0.08 + beaconFrac * 0.08 + pulse * 0.04);
      g.fillCircle(cx, cy, size * 0.72);

      // Steel housing
      g.fillStyle(0x2a1810, 1);
      g.fillRoundedRect(px + 4, py + 4, size - 8, size - 8, 12);
      g.lineStyle(isSelected ? 3 : 2, isSelected ? 0x38bdf8 : 0xf97316, 1);
      g.strokeRoundedRect(px + 4, py + 4, size - 8, size - 8, 12);

      // Molten reactor core
      g.fillStyle(0xea580c, 0.9);
      g.fillCircle(cx, cy - 4, 24 + pulse * 2);
      g.fillStyle(0xfef08a, 0.92);
      g.fillCircle(cx, cy - 4, 13 + pulse * 1.5);

      this.acquireLabel(cx, cy - 28, '核心爐火 Lv1', '#fde68a', '11px');
      this.acquireLabel(
        cx,
        cy + 26,
        `信標 ${this.sim.beaconKw.toFixed(1)}kW`,
        this.sim.isThrottled ? '#fed7aa' : '#fef08a',
        '11px',
        'rgba(11,18,28,0.8)',
      );
      return;
    }

    const px = this.gridOriginX + b.x * TILE_SIZE;
    const py = this.gridOriginY + b.y * TILE_SIZE;
    const cx = px + TILE_SIZE / 2;
    const cy = py + TILE_SIZE / 2;

    if (b.type === 'belt') {
      g.fillStyle(0x1e2c3e, 0.95);
      g.fillRoundedRect(px + 5, py + 5, TILE_SIZE - 10, TILE_SIZE - 10, 6);
      g.lineStyle(isSelected ? 2 : 1, isSelected ? 0x38bdf8 : 0x3c526e, 0.95);
      g.strokeRoundedRect(px + 5, py + 5, TILE_SIZE - 10, TILE_SIZE - 10, 6);

      // Animated directional chevrons
      const delta = DIR_DELTA[b.dir];
      const offset = ((this.animTime * 22 * Math.max(0.25, Math.min(2, this.speedMultiplier))) % 14) - 7;
      this.drawChevron(g, cx + delta.dx * offset, cy + delta.dy * offset, b.dir, 7, 0x64748b);
      this.drawChevron(
        g,
        cx + delta.dx * (offset - 12),
        cy + delta.dy * (offset - 12),
        b.dir,
        5,
        0x475569,
      );

      if (b.warningText) {
        this.acquireLabel(cx, py + 8, '!', '#fecdd3', '11px', '#9f1239');
      }
      return;
    }

    if (b.type === 'splitter') {
      const isPrio = b.splitterMode === 'priority';
      g.fillStyle(isPrio ? 0x2a243b : 0x1e3247, 1);
      g.fillRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
      g.lineStyle(isSelected ? 2.5 : 1.5, isSelected ? 0x38bdf8 : isPrio ? 0xfbbf24 : 0x60a5fa, 1);
      g.strokeRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);

      // Draw arrows for outputs; highlight priority output in bright gold
      const sides: Array<'front' | 'left' | 'right'> = ['front', 'left', 'right'];
      for (const side of sides) {
        const outDir = this.sim.getSplitterOutputDir(b, side);
        const d = DIR_DELTA[outDir];
        const isP = isPrio && b.prioritySide === side;
        this.drawChevron(
          g,
          cx + d.dx * 16,
          cy + d.dy * 16,
          outDir,
          isP ? 7 : 5,
          isP ? 0xfbbf24 : 0x94a3b8,
        );
      }

      this.acquireLabel(cx, cy, isPrio ? '優' : '平', isPrio ? '#fde047' : '#bae6fd', '12px');
      return;
    }

    if (b.type === 'unload') {
      g.fillStyle(0x0c344d, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected ? 2.5 : 2, isSelected ? 0xffffff : 0x38bdf8, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      // Capacity bar
      const fillRatio = b.outputBuffer.length / this.sim.config.unloadStagingCapacity;
      g.fillStyle(0x082f49, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 10, TILE_SIZE - 12, 5);
      g.fillStyle(0x38bdf8, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 10, (TILE_SIZE - 12) * fillRatio, 5);

      this.acquireLabel(cx, cy - 9, '卸貨口', '#bae6fd', '10px');
      this.acquireLabel(cx, cy + 5, `${b.outputBuffer.length}/48`, '#ffffff', '11px');
      return;
    }

    if (b.type === 'warehouse') {
      g.fillStyle(0x3b2c0d, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected ? 2.5 : 2, isSelected ? 0xffffff : 0xfbbf24, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      this.acquireLabel(cx, cy - 9, '倉庫口', '#fde68a', '10px');
      this.acquireLabel(cx, cy + 7, `${this.sim.finishedStoredCount}`, '#fef08a', '13px');
      return;
    }

    if (b.type === 'thawer') {
      const isFast = b.thawMode === 'fast';
      g.fillStyle(isFast ? 0x3a1c28 : 0x123244, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(
        isSelected ? 2.5 : 1.8,
        isSelected ? 0xffffff : isFast ? 0xfb7185 : 0x22d3ee,
        1,
      );
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      // Output direction notch
      this.drawPortTriangle(g, cx, cy, b.dir, 0x22d3ee);

      // Progress bar with 50% reveal tick!
      const barW = TILE_SIZE - 12;
      g.fillStyle(0x0b121c, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 11, barW, 6);
      g.fillStyle(isFast ? 0xfb7185 : 0x38bdf8, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 11, barW * b.progress, 6);
      // 50% reveal marker line
      g.lineStyle(1.5, 0xfef08a, 0.9);
      g.lineBetween(
        px + 6 + barW * 0.5,
        py + TILE_SIZE - 12,
        px + 6 + barW * 0.5,
        py + TILE_SIZE - 4,
      );

      // Buffer pips (top-left input 3, top-right output 3)
      this.drawBufferPips(g, px + 6, py + 6, b.inputBuffer.length, 0x7dd3fc);
      this.drawBufferPips(g, px + TILE_SIZE - 18, py + 6, b.outputBuffer.length, 0x34d399);

      const revealTag = b.activeItem?.revealed ? '★' : '';
      this.acquireLabel(
        cx,
        cy - 2,
        `解凍${isFast ? '快' : '慢'}${revealTag}`,
        isFast ? '#fecdd3' : '#cffafe',
        '10px',
      );
      this.drawStatusPill(cx, py + 15, b.status);
      return;
    }

    if (b.type === 'processor') {
      g.fillStyle(0x28213d, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected ? 2.5 : 1.8, isSelected ? 0xffffff : 0xa78bfa, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      // Product output port (Gold) + Dedicated Slag output port (Orange)
      this.drawPortTriangle(g, cx, cy, b.dir, 0xfbbf24);
      this.drawPortTriangle(g, cx, cy, this.sim.getProcessorSlagDir(b), 0xea580c);

      // Progress bar
      const barW = TILE_SIZE - 12;
      g.fillStyle(0x0b121c, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 11, barW, 6);
      g.fillStyle(0xc084fc, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 11, barW * b.progress, 6);

      // Input pips (cyan), Product out pips (gold), Slag out pips (orange)
      this.drawBufferPips(g, px + 6, py + 6, b.inputBuffer.length, 0x22d3ee);
      this.drawBufferPips(g, px + TILE_SIZE - 18, py + 6, b.outputBuffer.length, 0xfbbf24);
      this.drawBufferPips(g, px + TILE_SIZE - 18, py + 12, b.slagBuffer.length, 0xea580c);

      this.acquireLabel(cx, cy - 2, '加工機', '#ede9fe', '10px');
      this.drawStatusPill(cx, py + 16, b.status);
      return;
    }

    if (b.type === 'recycler') {
      g.fillStyle(0x0f3229, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected ? 2.5 : 1.8, isSelected ? 0xffffff : 0x34d399, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      const barW = TILE_SIZE - 12;
      g.fillStyle(0x0b121c, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 11, barW, 6);
      g.fillStyle(0x34d399, 1);
      g.fillRect(px + 6, py + TILE_SIZE - 11, barW * b.progress, 6);

      this.drawBufferPips(g, px + 6, py + 6, b.inputBuffer.length, 0xea580c);

      this.acquireLabel(cx, cy - 5, '回收機', '#a7f3d0', '10px');
      this.acquireLabel(
        cx,
        cy + 7,
        b.activeItem ? '-6kW' : '待命',
        b.activeItem ? '#6ee7b7' : '#94a3b8',
        '9px',
      );
      return;
    }

    if (b.type === 'vent') {
      g.fillStyle(0x3a2013, 1);
      g.fillRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);
      g.lineStyle(isSelected ? 2.5 : 1.8, isSelected ? 0xffffff : 0xf97316, 1);
      g.strokeRoundedRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 8);

      this.drawBufferPips(g, px + 6, py + 6, b.inputBuffer.length, 0xea580c);

      const kwText = b.activeItem ? `${b.activePowerKw.toFixed(1)}kW` : '保底';
      this.acquireLabel(cx, cy - 5, '排放口', '#fed7aa', '10px');
      this.acquireLabel(cx, cy + 7, kwText, b.activeItem ? '#fdba74' : '#94a3b8', '9px');
    }
  }

  private drawBufferPips(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    count: number,
    color: number,
  ): void {
    for (let i = 0; i < 3; i++) {
      g.fillStyle(i < count ? color : 0x1e293b, i < count ? 1 : 0.7);
      g.fillRect(x + i * 4.5, y, 3.2, 3.2);
    }
  }

  private drawStatusPill(cx: number, y: number, status: Building['status']): void {
    if (status === 'blocked_slag') {
      this.acquireLabel(cx, y, '廢渣滿', '#fed7aa', '9px', '#9a3412');
    } else if (status === 'blocked_output') {
      this.acquireLabel(cx, y, '回壓', '#fecdd3', '9px', '#9f1239');
    } else if (status === 'throttled') {
      this.acquireLabel(cx, y, '降速', '#fef08a', '9px', '#854d0e');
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
    g.fillCircle(px, py, 4);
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

  private drawTransitItem(b: Building, item: SimItem): void {
    const g = this.itemGfx;
    const { cx, cy } = this.tileCenter(b.x, b.y);
    const d = DIR_DELTA[b.dir];
    const fromD = b.transitFromDir !== null ? DIR_DELTA[b.transitFromDir] : { dx: -d.dx, dy: -d.dy };

    const startX = cx + fromD.dx * (TILE_SIZE * 0.42);
    const startY = cy + fromD.dy * (TILE_SIZE * 0.42);
    const endX = cx + d.dx * (TILE_SIZE * 0.42);
    const endY = cy + d.dy * (TILE_SIZE * 0.42);

    const t = b.transitProgress;
    const ix = Phaser.Math.Linear(startX, endX, t);
    const iy = Phaser.Math.Linear(startY, endY, t);

    if (item.state === 'frozen') {
      g.fillStyle(0x7dd3fc, 1);
      g.fillRoundedRect(ix - 6, iy - 6, 12, 12, 2);
      g.lineStyle(1.5, 0xe0f2fe, 1);
      g.strokeRoundedRect(ix - 6, iy - 6, 12, 12, 2);
    } else if (item.state === 'thawed_intact') {
      g.fillStyle(0x22d3ee, 1);
      g.fillPoints(
        [
          new Phaser.Geom.Point(ix, iy - 7),
          new Phaser.Geom.Point(ix + 7, iy),
          new Phaser.Geom.Point(ix, iy + 7),
          new Phaser.Geom.Point(ix - 7, iy),
        ],
        true,
      );
    } else if (item.state === 'thawed_damaged') {
      g.fillStyle(0xfb7185, 1);
      g.fillPoints(
        [
          new Phaser.Geom.Point(ix, iy - 7),
          new Phaser.Geom.Point(ix + 7, iy),
          new Phaser.Geom.Point(ix, iy + 7),
          new Phaser.Geom.Point(ix - 7, iy),
        ],
        true,
      );
    } else if (item.state === 'finished') {
      g.fillStyle(0xfbbf24, 1);
      g.fillCircle(ix, iy, 7);
      g.lineStyle(1.5, 0xfef9c3, 1);
      g.strokeCircle(ix, iy, 7);
    } else if (item.state === 'slag') {
      g.fillStyle(0xea580c, 1);
      g.fillCircle(ix, iy, 5.5);
      g.lineStyle(1.2, 0xfdba74, 0.9);
      g.strokeCircle(ix, iy, 5.5);
    }
  }

  private drawGhost(): void {
    if (!this.hoverTile) return;
    const { x, y } = this.hoverTile;
    const px = this.gridOriginX + x * TILE_SIZE;
    const py = this.gridOriginY + y * TILE_SIZE;
    const cx = px + TILE_SIZE / 2;
    const cy = py + TILE_SIZE / 2;
    const g = this.ghostGfx;

    if (this.activeTool === 'select') {
      g.lineStyle(1.5, 0x38bdf8, 0.45);
      g.strokeRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
      return;
    }

    if (this.activeTool === 'demolish') {
      const b = this.sim.getBuildingAt(x, y);
      const canDel = b !== null && b.type !== 'furnace' && b.type !== 'unload' && b.type !== 'warehouse';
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

    // Build tool blueprint preview
    const valid =
      this.sim.canPlaceAt(this.activeTool, x, y).ok ||
      (this.activeTool === 'belt' && this.sim.getBuildingAt(x, y)?.type === 'belt');
    g.fillStyle(valid ? 0x34d399 : 0xf43f5e, 0.26);
    g.fillRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);
    g.lineStyle(2, valid ? 0x34d399 : 0xfb7185, 0.95);
    g.strokeRoundedRect(px + 3, py + 3, TILE_SIZE - 6, TILE_SIZE - 6, 8);

    this.drawChevron(g, cx, cy, this.buildDir, 9, 0xffffff);
    if (this.activeTool === 'processor') {
      // Preview both Product (gold) and Slag (orange) ports on blueprint!
      this.drawPortTriangle(g, cx, cy, this.buildDir, 0xfbbf24);
      this.drawPortTriangle(g, cx, cy, rotateDirCW(this.buildDir), 0xea580c);
    }
  }
}
