import {
  DEFAULT_SIM_CONFIG,
  FEATURE_FLAGS,
  SCRAP_CATALOG,
  SimConfig,
  cloneConfig,
} from './config.ts';
import {
  Building,
  BuildingBlueprint,
  BuildingType,
  DIR_DELTA,
  Direction,
  DropBatchRecord,
  PresetLayout,
  SimItem,
  SlagPortSide,
  SplitterMode,
  SplitterSide,
  TelemetrySnapshot,
  ThawMode,
  oppositeDir,
  rotateDirCCW,
  rotateDirCW,
} from './types.ts';

/** Deterministic Mulberry32 PRNG for reproducible fixed-seed drops & damage rolls */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export class PrototypeBSim {
  public config: SimConfig;
  public readonly flags = FEATURE_FLAGS;

  private grid: (Building | null)[][];
  private buildings: Map<number, Building> = new Map();
  private nextBuildingId = 1;
  private nextItemId = 1;
  private nextDropId = 1;

  public simTimeSec = 0;
  private rng: SeededRng;

  // Power state
  public grossDemandKw = 0;
  public recyclerRegenKw = 0;
  public netLineDemandKw = 0;
  public beaconKw = 25;
  public minBeaconKw = 25;
  public powerScale = 1;
  public isThrottled = false;
  public thermalThrottleCount = 0;
  public thermalThrottleDurationSec = 0;
  private wasThrottled = false;

  // Totals
  public thawedIntactCount = 0;
  public thawedDamagedCount = 0;
  public finishedStoredCount = 0;
  public finishedIntactCount = 0;
  public finishedSalvageCount = 0;
  public finishedTotalValue = 0;
  public slagProducedCount = 0;
  public slagRecycledCount = 0;
  public slagVentedCount = 0;
  public meltwaterTotalUnits = 0;

  // Drop batch telemetry
  public activeDrop: DropBatchRecord | null = null;
  public lastCompletedDrop: DropBatchRecord | null = null;

  /** Optional read-only hook fired whenever a finished product enters Warehouse */
  public onProductStored?: (item: SimItem) => void;
  /** Optional v1.2 hook fired when a Thawer completes thawing an item */
  public onThawComplete?: (item: SimItem, building: Building) => void;
  /** Optional v1.2 hook fired when a Processor finishes a pair */
  public onProcessorComplete?: (product: SimItem, pair: [SimItem, SimItem], building: Building) => void;

  constructor(config?: Partial<SimConfig>) {
    this.config = { ...cloneConfig(DEFAULT_SIM_CONFIG), ...config };
    this.rng = new SeededRng(this.config.defaultSeed);
    this.grid = this.createEmptyGrid();
    this.placeFurnace();
  }

  private createEmptyGrid(): (Building | null)[][] {
    return Array.from({ length: this.config.gridRows }, () =>
      Array.from({ length: this.config.gridCols }, () => null),
    );
  }

  private placeFurnace(): void {
    const fx = this.config.furnaceOriginX;
    const fy = this.config.furnaceOriginY;
    const furnace = this.createBuildingObject('furnace', fx, fy, 1);
    this.buildings.set(furnace.id, furnace);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        this.grid[fy + dy][fx + dx] = furnace;
      }
    }
  }

  public getHeatRing(x: number, y: number): number {
    const fx = this.config.furnaceOriginX;
    const fy = this.config.furnaceOriginY;
    const dx = x < fx ? fx - x : x > fx + 1 ? x - (fx + 1) : 0;
    const dy = y < fy ? fy - y : y > fy + 1 ? y - (fy + 1) : 0;
    return Math.max(dx, dy);
  }

  public inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.config.gridCols && y < this.config.gridRows;
  }

  public getBuildingAt(x: number, y: number): Building | null {
    if (!this.inBounds(x, y)) return null;
    return this.grid[y][x];
  }

  public getBuildingById(id: number): Building | null {
    return this.buildings.get(id) ?? null;
  }

  public getAllBuildings(): Building[] {
    return Array.from(this.buildings.values());
  }

  public getUnloadPort(): Building | null {
    for (const b of this.buildings.values()) {
      if (b.type === 'unload') return b;
    }
    return null;
  }

  public getWarehousePort(): Building | null {
    for (const b of this.buildings.values()) {
      if (b.type === 'warehouse') return b;
    }
    return null;
  }

  private createBuildingObject(
    type: BuildingType,
    x: number,
    y: number,
    dir: Direction,
    opts?: {
      thawMode?: ThawMode;
      splitterMode?: SplitterMode;
      prioritySide?: SplitterSide;
      slagSide?: SlagPortSide;
    },
  ): Building {
    return {
      id: this.nextBuildingId++,
      type,
      x,
      y,
      dir,
      thawMode: opts?.thawMode ?? 'slow',
      splitterMode: opts?.splitterMode ?? 'even',
      prioritySide: opts?.prioritySide ?? 'front',
      slagSide: opts?.slagSide ?? 'right',
      inputBuffer: [],
      outputBuffer: [],
      slagBuffer: [],
      transitItem: null,
      transitProgress: 0,
      transitFromDir: null,
      acceptCooldownSec: 0,
      portCooldownSec: 0,
      activeItem: null,
      activePair: null,
      progress: 0,
      halfSlagToggle: false,
      rrIndex: 0,
      ventAvgIntervalSec: 30, // default 2.0 items/min baseline
      ventLastArrivalSec: null,
      ventCurrentRate: 2.0,
      status: 'idle',
      activePowerKw: 0,
      workingTimeSec: 0,
      starvedTimeSec: 0,
      blockedTimeSec: 0,
      processedCount: 0,
      warningText: null,
    };
  }

  public canPlaceAt(type: BuildingType, x: number, y: number): { ok: boolean; reason?: string } {
    if (type === 'furnace') {
      return { ok: false, reason: '爐火為固定建築，無法新建或移動' };
    }
    if (!this.inBounds(x, y)) {
      return { ok: false, reason: '超出場地範圍' };
    }
    if (this.grid[y][x] !== null) {
      return { ok: false, reason: '該格已有建築' };
    }
    return { ok: true };
  }

  public placeBuilding(
    type: Exclude<BuildingType, 'furnace'>,
    x: number,
    y: number,
    dir: Direction = 1,
    opts?: {
      thawMode?: ThawMode;
      splitterMode?: SplitterMode;
      prioritySide?: SplitterSide;
      slagSide?: SlagPortSide;
    },
  ): { ok: boolean; building?: Building; reason?: string } {
    const check = this.canPlaceAt(type, x, y);
    if (!check.ok) return { ok: false, reason: check.reason };

    if (type === 'unload' && this.getUnloadPort()) {
      return { ok: false, reason: '場上已有卸貨口（請使用搬移功能）' };
    }
    if (type === 'warehouse' && this.getWarehousePort()) {
      return { ok: false, reason: '場上已有倉庫口（請使用搬移功能）' };
    }

    const b = this.createBuildingObject(type, x, y, dir, opts);
    this.buildings.set(b.id, b);
    this.grid[y][x] = b;
    return { ok: true, building: b };
  }

  /**
   * Lossless pickup for moving (搬移): preserves settings AND buffered items.
   * Furnace cannot be picked up. Unload & Warehouse CAN be moved losslessly!
   */
  public pickUpForMove(x: number, y: number): { ok: boolean; blueprint?: BuildingBlueprint; reason?: string } {
    const b = this.getBuildingAt(x, y);
    if (!b) return { ok: false, reason: '此格沒有建築' };
    if (b.type === 'furnace') {
      return { ok: false, reason: '爐火不可拆除或搬移' };
    }

    const savedItems: SimItem[] = [];
    if (b.transitItem) savedItems.push(b.transitItem);
    if (b.activeItem) savedItems.push(b.activeItem);
    if (b.activePair) savedItems.push(...b.activePair);

    const blueprint: BuildingBlueprint = {
      type: b.type,
      dir: b.dir,
      thawMode: b.thawMode,
      splitterMode: b.splitterMode,
      prioritySide: b.prioritySide,
      slagSide: b.slagSide,
      savedItems,
      savedInputBuffer: [...b.inputBuffer],
      savedOutputBuffer: [...b.outputBuffer],
      savedSlagBuffer: [...b.slagBuffer],
    };

    this.grid[b.y][b.x] = null;
    this.buildings.delete(b.id);
    return { ok: true, blueprint };
  }

  /** Place back a moved building blueprint preserving all settings & buffered items */
  public placeMovedBlueprint(
    blueprint: BuildingBlueprint,
    x: number,
    y: number,
    dir: Direction,
  ): { ok: boolean; building?: Building; reason?: string } {
    if (blueprint.type === 'furnace') {
      return { ok: false, reason: '爐火不可搬移' };
    }
    const res = this.placeBuilding(blueprint.type, x, y, dir, {
      thawMode: blueprint.thawMode,
      splitterMode: blueprint.splitterMode,
      prioritySide: blueprint.prioritySide,
      slagSide: blueprint.slagSide,
    });
    if (!res.ok || !res.building) return res;

    const b = res.building;
    if (blueprint.savedInputBuffer) b.inputBuffer.push(...blueprint.savedInputBuffer);
    if (blueprint.savedOutputBuffer) b.outputBuffer.push(...blueprint.savedOutputBuffer);
    if (blueprint.savedSlagBuffer) b.slagBuffer.push(...blueprint.savedSlagBuffer);
    if (blueprint.savedItems && blueprint.savedItems.length > 0) {
      if (b.type === 'belt' || b.type === 'splitter') {
        b.transitItem = blueprint.savedItems[0];
        b.transitProgress = 0.5;
      } else if (b.type === 'unload') {
        b.outputBuffer.push(...blueprint.savedItems);
      } else {
        b.inputBuffer.unshift(...blueprint.savedItems);
      }
    }
    return { ok: true, building: b };
  }

  /**
   * Lossless demolish (無損拆除):
   * - Furnace cannot be demolished.
   * - Unload & Warehouse cannot be demolished (must be moved).
   * - Any frozen items inside demolished buildings safely return to Unload staging buffer (lossless).
   */
  public demolishAt(x: number, y: number): { ok: boolean; returnedItems: number; reason?: string } {
    const b = this.getBuildingAt(x, y);
    if (!b) return { ok: false, returnedItems: 0, reason: '此格沒有建築' };
    if (b.type === 'furnace') {
      return { ok: false, returnedItems: 0, reason: '爐火不可拆除或搬移' };
    }
    if (b.type === 'unload' || b.type === 'warehouse') {
      return { ok: false, returnedItems: 0, reason: '卸貨口與倉庫口不可刪除，請使用「搬移」無損換位' };
    }

    const rescued: SimItem[] = [];
    if (b.transitItem) rescued.push(b.transitItem);
    if (b.activeItem) rescued.push(b.activeItem);
    if (b.activePair) rescued.push(...b.activePair);
    rescued.push(...b.inputBuffer, ...b.outputBuffer);

    let returned = 0;
    const unload = this.getUnloadPort();
    if (unload) {
      for (const item of rescued) {
        if (item.state === 'frozen' && unload.outputBuffer.length < this.config.unloadStagingCapacity) {
          unload.outputBuffer.push(item);
          returned++;
        }
      }
    }

    this.grid[b.y][b.x] = null;
    this.buildings.delete(b.id);
    return { ok: true, returnedItems: returned };
  }

  public toggleThawMode(buildingId: number): ThawMode | null {
    const b = this.buildings.get(buildingId);
    if (!b || b.type !== 'thawer') return null;
    b.thawMode = b.thawMode === 'slow' ? 'fast' : 'slow';
    return b.thawMode;
  }

  public toggleSplitterMode(buildingId: number): SplitterMode | null {
    const b = this.buildings.get(buildingId);
    if (!b || b.type !== 'splitter') return null;
    b.splitterMode = b.splitterMode === 'even' ? 'priority' : 'even';
    return b.splitterMode;
  }

  public cycleSplitterPrioritySide(buildingId: number): SplitterSide | null {
    const b = this.buildings.get(buildingId);
    if (!b || b.type !== 'splitter') return null;
    const order: SplitterSide[] = ['front', 'right', 'left'];
    const idx = order.indexOf(b.prioritySide);
    b.prioritySide = order[(idx + 1) % order.length];
    return b.prioritySide;
  }

  public flipProcessorSlagSide(buildingId: number): SlagPortSide | null {
    const b = this.buildings.get(buildingId);
    if (!b || b.type !== 'processor') return null;
    b.slagSide = b.slagSide === 'right' ? 'left' : 'right';
    return b.slagSide;
  }

  public rotateBuilding(buildingId: number): Direction | null {
    const b = this.buildings.get(buildingId);
    if (!b || b.type === 'furnace') return null;
    b.dir = rotateDirCW(b.dir);
    return b.dir;
  }

  public resetTelemetryAndItems(seed = this.config.defaultSeed): void {
    this.simTimeSec = 0;
    this.rng = new SeededRng(seed);
    this.grossDemandKw = 0;
    this.recyclerRegenKw = 0;
    this.netLineDemandKw = 0;
    this.beaconKw = this.config.beaconMaxKw;
    this.minBeaconKw = this.config.beaconMaxKw;
    this.powerScale = 1;
    this.isThrottled = false;
    this.wasThrottled = false;
    this.thermalThrottleCount = 0;
    this.thermalThrottleDurationSec = 0;

    this.thawedIntactCount = 0;
    this.thawedDamagedCount = 0;
    this.finishedStoredCount = 0;
    this.finishedIntactCount = 0;
    this.finishedSalvageCount = 0;
    this.finishedTotalValue = 0;
    this.slagProducedCount = 0;
    this.slagRecycledCount = 0;
    this.slagVentedCount = 0;
    this.meltwaterTotalUnits = 0;
    this.activeDrop = null;
    this.lastCompletedDrop = null;

    for (const b of this.buildings.values()) {
      b.inputBuffer = [];
      b.outputBuffer = [];
      b.slagBuffer = [];
      b.transitItem = null;
      b.transitProgress = 0;
      b.transitFromDir = null;
      b.acceptCooldownSec = 0;
      b.portCooldownSec = 0;
      b.activeItem = null;
      b.activePair = null;
      b.progress = 0;
      b.halfSlagToggle = false;
      b.rrIndex = 0;
      b.ventAvgIntervalSec = 30;
      b.ventLastArrivalSec = null;
      b.ventCurrentRate = 2.0;
      b.status = 'idle';
      b.activePowerKw = 0;
      b.workingTimeSec = 0;
      b.starvedTimeSec = 0;
      b.blockedTimeSec = 0;
      b.processedCount = 0;
      b.warningText = null;
    }
  }

  public loadPreset(preset: PresetLayout, seed = this.config.defaultSeed): void {
    this.grid = this.createEmptyGrid();
    this.buildings.clear();
    this.nextBuildingId = 1;
    this.nextItemId = 1;
    this.placeFurnace();

    for (const item of preset.buildings) {
      this.placeBuilding(item.type, item.x, item.y, item.dir, {
        thawMode: item.thawMode,
        splitterMode: item.splitterMode,
        prioritySide: item.prioritySide,
        slagSide: item.slagSide,
      });
    }
    this.resetTelemetryAndItems(seed);
  }

  /**
   * Drop N frozen items into the shared 48-slot Unload staging buffer using a fixed seed.
   * Starts a Clear Time batch tracker (清貨 = 成品入倉).
   */
  public triggerDrop(
    count: number,
    seed = this.config.defaultSeed,
    resetBeforeDrop = false,
  ): { ok: boolean; dropped: number; reason?: string } {
    if (resetBeforeDrop) {
      this.resetTelemetryAndItems(seed);
    }
    const unload = this.getUnloadPort();
    if (!unload) {
      return { ok: false, dropped: 0, reason: '場上沒有卸貨口' };
    }

    const availableSpace = this.config.unloadStagingCapacity - unload.outputBuffer.length;
    if (availableSpace <= 0) {
      return { ok: false, dropped: 0, reason: '卸貨暫存區已滿（48/48）' };
    }

    const actualDrop = Math.min(count, availableSpace);
    const dropRng = new SeededRng(seed + this.nextDropId * 9973);
    const totalWeight = SCRAP_CATALOG.reduce((sum, s) => sum + s.weight, 0);

    for (let i = 0; i < actualDrop; i++) {
      let roll = dropRng.next() * totalWeight;
      let chosen = SCRAP_CATALOG[0];
      for (const s of SCRAP_CATALOG) {
        roll -= s.weight;
        if (roll <= 0) {
          chosen = s;
          break;
        }
      }
      unload.outputBuffer.push({
        id: this.nextItemId++,
        scrapId: chosen.id,
        scrapName: chosen.name,
        outputId: chosen.outputId,
        outputName: chosen.outputName,
        state: 'frozen',
        revealed: false,
        fastWorkFraction: 0,
        value: 1.0,
        createdAtSec: this.simTimeSec,
      });
    }

    const expectedProducts = Math.floor(actualDrop / this.config.processorInputCount);
    if (!this.activeDrop) {
      this.activeDrop = {
        dropId: this.nextDropId++,
        seed,
        droppedItems: actualDrop,
        expectedProducts,
        startSec: this.simTimeSec,
        finishedAtStart: this.finishedStoredCount,
        completedSec: null,
        productsAt8Min: null,
      };
    } else {
      // Adding another drop into an active run extends expected total products
      this.activeDrop.droppedItems += actualDrop;
      this.activeDrop.expectedProducts = Math.floor(
        this.activeDrop.droppedItems / this.config.processorInputCount,
      );
    }

    return { ok: true, dropped: actualDrop };
  }

  /**
   * Enqueue specific frozen scrap items (from Slice expedition backpack/safe pouch)
   * into the 48-slot Unload staging buffer. Returns how many fit vs overflowed.
   */
  public enqueueFrozenItems(
    items: Array<{
      scrapId: string;
      scrapName: string;
      outputId: string;
      outputName: string;
      isWeaponCore?: boolean;
      coreTier?: 'standard' | 'high';
    }>,
    seed = this.config.defaultSeed,
  ): { ok: boolean; accepted: number; overflow: number; reason?: string } {
    const unload = this.getUnloadPort();
    if (!unload) {
      return { ok: false, accepted: 0, overflow: items.length, reason: '場上沒有卸貨口' };
    }
    const availableSpace = this.config.unloadStagingCapacity - unload.outputBuffer.length;
    const accepted = Math.min(items.length, Math.max(0, availableSpace));
    for (let i = 0; i < accepted; i++) {
      const src = items[i];
      unload.outputBuffer.push({
        id: this.nextItemId++,
        scrapId: src.scrapId,
        scrapName: src.scrapName,
        outputId: src.outputId,
        outputName: src.outputName,
        state: 'frozen',
        revealed: false,
        fastWorkFraction: 0,
        value: 1.0,
        createdAtSec: this.simTimeSec,
        ...(src.isWeaponCore ? { isWeaponCore: true, coreTier: src.coreTier ?? 'standard' } : {}),
      });
    }

    if (accepted > 0) {
      const expectedProducts = Math.floor(accepted / this.config.processorInputCount);
      if (!this.activeDrop) {
        this.activeDrop = {
          dropId: this.nextDropId++,
          seed,
          droppedItems: accepted,
          expectedProducts,
          startSec: this.simTimeSec,
          finishedAtStart: this.finishedStoredCount,
          completedSec: null,
          productsAt8Min: null,
        };
      } else {
        this.activeDrop.droppedItems += accepted;
        this.activeDrop.expectedProducts = Math.floor(
          this.activeDrop.droppedItems / this.config.processorInputCount,
        );
      }
    }

    return { ok: true, accepted, overflow: items.length - accepted };
  }

  public getProcessorSlagDir(b: Building): Direction {
    return b.slagSide === 'right' ? rotateDirCW(b.dir) : rotateDirCCW(b.dir);
  }

  /**
   * Read-only route inspector for v1.2 semi-deterministic crafting.
   * Follows belts/splitters from a Processor's slag output port:
   * - reaches a Recycler -> 'recycler_line'
   * - otherwise (Vent / coolant path) -> 'coolant_line'
   */
  public detectProcessorCraftRoute(processorId: number): 'coolant_line' | 'recycler_line' {
    const proc = this.buildings.get(processorId);
    if (!proc || proc.type !== 'processor') return 'coolant_line';
    const slagDir = this.getProcessorSlagDir(proc);
    const startDelta = DIR_DELTA[slagDir];
    const startB = this.getBuildingAt(proc.x + startDelta.dx, proc.y + startDelta.dy);
    if (!startB) return 'coolant_line';

    const visited = new Set<number>([proc.id]);
    const queue: Building[] = [startB];
    let steps = 0;

    while (queue.length > 0 && steps < 40) {
      steps++;
      const cur = queue.shift()!;
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);

      if (cur.type === 'recycler') return 'recycler_line';
      if (cur.type === 'belt') {
        const d = DIR_DELTA[cur.dir];
        const next = this.getBuildingAt(cur.x + d.dx, cur.y + d.dy);
        if (next && !visited.has(next.id)) queue.push(next);
      } else if (cur.type === 'splitter') {
        const sides: SplitterSide[] = ['front', 'left', 'right'];
        for (const s of sides) {
          const outDir = this.getSplitterOutputDir(cur, s);
          const d = DIR_DELTA[outDir];
          const next = this.getBuildingAt(cur.x + d.dx, cur.y + d.dy);
          if (next && !visited.has(next.id)) queue.push(next);
        }
      }
    }
    return 'coolant_line';
  }

  public getSplitterOutputDir(b: Building, side: SplitterSide): Direction {
    if (side === 'front') return b.dir;
    if (side === 'right') return rotateDirCW(b.dir);
    return rotateDirCCW(b.dir);
  }

  /**
   * Check whether `target` can accept `item` moving in direction `moveDir` (sender -> target).
   */
  public canAcceptItem(target: Building, item: SimItem, moveDir: Direction): boolean {
    const incomingFromFace = oppositeDir(moveDir);

    switch (target.type) {
      case 'furnace':
      case 'unload':
        return false;

      case 'belt': {
        // Cannot enter a belt head-on against its flow direction
        if (target.dir === incomingFromFace) return false;
        return target.transitItem === null && target.acceptCooldownSec <= 0;
      }

      case 'splitter': {
        // Splitter accepts from back (normal) or sides NOT outputting; never head-on from front
        if (target.dir === incomingFromFace) return false;
        return target.transitItem === null && target.acceptCooldownSec <= 0;
      }

      case 'thawer': {
        if (item.state !== 'frozen') return false;
        // Do not accept from output face
        if (target.dir === incomingFromFace) return false;
        return target.inputBuffer.length < this.config.machineInputBuffer;
      }

      case 'processor': {
        if (item.state !== 'thawed_intact' && item.state !== 'thawed_damaged') return false;
        // Do not accept from product output face or slag output face
        if (target.dir === incomingFromFace) return false;
        if (this.getProcessorSlagDir(target) === incomingFromFace) return false;
        return target.inputBuffer.length < this.config.machineInputBuffer;
      }

      case 'recycler': {
        if (item.state !== 'slag') return false;
        return target.inputBuffer.length < this.config.machineInputBuffer;
      }

      case 'vent': {
        if (item.state !== 'slag') return false;
        return target.inputBuffer.length < this.config.machineInputBuffer;
      }

      case 'warehouse': {
        if (item.state !== 'finished') return false;
        return target.portCooldownSec <= 0;
      }
    }
  }

  private deliverItem(target: Building, item: SimItem, moveDir: Direction): boolean {
    if (!this.canAcceptItem(target, item, moveDir)) return false;

    switch (target.type) {
      case 'belt': {
        target.transitItem = item;
        target.transitProgress = 0;
        target.transitFromDir = oppositeDir(moveDir);
        target.acceptCooldownSec = 60 / this.config.beltMk1Rate; // 10.0s for Mk1
        return true;
      }
      case 'splitter': {
        target.transitItem = item;
        target.transitProgress = 0;
        target.transitFromDir = oppositeDir(moveDir);
        target.acceptCooldownSec = 60 / this.config.splitterRate; // 5.0s
        return true;
      }
      case 'thawer':
      case 'processor':
      case 'recycler': {
        target.inputBuffer.push(item);
        return true;
      }
      case 'vent': {
        // Track smoothed inter-arrival interval for accurate kW draw (2.5 kW per item/min)
        if (target.ventLastArrivalSec !== null) {
          const dtArrival = this.simTimeSec - target.ventLastArrivalSec;
          if (dtArrival > 0.1) {
            const clamped = Math.max(5, Math.min(120, dtArrival));
            target.ventAvgIntervalSec = target.ventAvgIntervalSec * 0.45 + clamped * 0.55;
          }
        }
        target.ventLastArrivalSec = this.simTimeSec;
        target.inputBuffer.push(item);
        return true;
      }
      case 'warehouse': {
        target.portCooldownSec = 60 / this.config.warehouseRateLv1; // 6.0s
        target.processedCount++;
        this.finishedStoredCount++;
        if (item.value >= 0.99) {
          this.finishedIntactCount++;
        } else {
          this.finishedSalvageCount++;
        }
        this.finishedTotalValue += item.value;
        this.onProductStored?.(item);
        return true;
      }
      default:
        return false;
    }
  }

  /** Advance simulation by `totalSec` using deterministic fixed substeps (`fixedDtSec`). */
  public step(totalSec: number): void {
    const dt = this.config.fixedDtSec;
    let remaining = totalSec;
    while (remaining > 1e-9) {
      const h = Math.min(dt, remaining);
      this.stepFixed(h);
      remaining -= h;
    }
  }

  private stepFixed(dt: number): void {
    const all = Array.from(this.buildings.values());

    // 1. Pull items into idle machine slots & compute active power demand BEFORE advancing work
    let grossDemand = 0;
    let recyclerNetRegen = 0;

    for (const b of all) {
      b.warningText = null;
      b.activePowerKw = 0;

      if (b.acceptCooldownSec > 0) b.acceptCooldownSec = Math.max(0, b.acceptCooldownSec - dt);
      if (b.portCooldownSec > 0) b.portCooldownSec = Math.max(0, b.portCooldownSec - dt);

      if (b.type === 'thawer') {
        if (!b.activeItem && b.inputBuffer.length > 0) {
          b.activeItem = b.inputBuffer.shift()!;
          b.progress = 0;
        }
        if (b.activeItem && b.progress < 1) {
          const kw = b.thawMode === 'fast' ? this.config.thawFastKw : this.config.thawSlowKw;
          b.activePowerKw = kw;
          grossDemand += kw;
        }
      } else if (b.type === 'processor') {
        if (!b.activePair && b.inputBuffer.length >= this.config.processorInputCount) {
          b.activePair = [b.inputBuffer.shift()!, b.inputBuffer.shift()!];
          b.progress = 0;
        }
        if (b.activePair && b.progress < 1) {
          b.activePowerKw = this.config.processorKw;
          grossDemand += this.config.processorKw;
        }
      } else if (b.type === 'recycler') {
        if (!b.activeItem && b.inputBuffer.length > 0) {
          b.activeItem = b.inputBuffer.shift()!;
          b.progress = 0;
        }
        if (b.activeItem && b.progress < 1) {
          const net = this.config.recyclerDriveKw - this.config.recyclerRegenKw; // -6 kW
          b.activePowerKw = net;
          recyclerNetRegen += Math.max(0, -net);
        }
      } else if (b.type === 'vent') {
        if (!b.activeItem && b.inputBuffer.length > 0) {
          b.activeItem = b.inputBuffer.shift()!;
          b.progress = 0;
        }
        if (b.activeItem && b.progress < 1) {
          // Adaptive burn rate matching arrival cadence; ramps up to 12/min under queue pressure
          let rate = 60 / Math.max(5, b.ventAvgIntervalSec);
          if (b.inputBuffer.length >= 2) {
            rate = this.config.ventMaxRate;
          } else if (b.inputBuffer.length === 1) {
            rate = Math.max(rate, 6.0);
          }
          rate = Math.max(1.0, Math.min(this.config.ventMaxRate, rate));
          b.ventCurrentRate = rate;
          const kw = rate * this.config.ventKwPerItemPerMin;
          b.activePowerKw = kw;
          grossDemand += kw;
        } else {
          b.ventCurrentRate = 0;
        }
      }
    }

    // 2. Solve thermal grid (Mandatory Rule 1: Beacon NEVER < 15 kW)
    const furnaceSupply = this.config.furnaceSupplyLv1;
    const beaconMin = this.config.beaconMinKw;
    const beaconMax = this.config.beaconMaxKw;
    const lineBudget = Math.max(0, furnaceSupply - beaconMin);

    const netLineDemand = Math.max(0, grossDemand - recyclerNetRegen);
    let powerScale = 1.0;
    let beaconKw = beaconMin;
    let isThrottled = false;

    if (netLineDemand > lineBudget + 1e-6) {
      powerScale = lineBudget / netLineDemand;
      beaconKw = beaconMin;
      isThrottled = true;
    } else {
      powerScale = 1.0;
      beaconKw = Math.max(beaconMin, Math.min(beaconMax, furnaceSupply - netLineDemand));
    }

    this.grossDemandKw = grossDemand;
    this.recyclerRegenKw = recyclerNetRegen;
    this.netLineDemandKw = netLineDemand;
    this.powerScale = powerScale;
    this.beaconKw = beaconKw;
    this.minBeaconKw = Math.min(this.minBeaconKw, beaconKw);
    this.isThrottled = isThrottled;

    if (isThrottled) {
      this.thermalThrottleDurationSec += dt;
      if (!this.wasThrottled) {
        this.thermalThrottleCount++;
      }
    }
    this.wasThrottled = isThrottled;

    // 3. Advance active machine work
    for (const b of all) {
      if (b.type === 'thawer') {
        if (b.activeItem) {
          if (b.progress < 1) {
            const cycleSec =
              60 / (b.thawMode === 'fast' ? this.config.thawFastRate : this.config.thawSlowRate);
            const dp = (dt * powerScale) / cycleSec;
            const applied = Math.min(dp, 1 - b.progress);
            if (b.thawMode === 'fast') {
              b.activeItem.fastWorkFraction = Math.min(
                1,
                b.activeItem.fastWorkFraction + applied,
              );
            }
            b.progress = Math.min(1, b.progress + applied);
            if (!b.activeItem.revealed && b.progress >= this.config.thawRevealProgress) {
              b.activeItem.revealed = true;
            }
            b.status = isThrottled ? 'throttled' : 'working';
            b.workingTimeSec += dt;
          }

          if (b.progress >= 1 - 1e-9) {
            if (b.outputBuffer.length < this.config.machineOutputBuffer) {
              const item = b.activeItem;
              const damageProb =
                this.config.thawFastDamageRate * Math.max(0, Math.min(1, item.fastWorkFraction));
              const isDamaged = damageProb > 0 && this.rng.next() < damageProb;
              item.state = isDamaged ? 'thawed_damaged' : 'thawed_intact';
              item.value = isDamaged ? this.config.damagedValueRatio : 1.0;
              item.revealed = true;
              if (isDamaged) {
                this.thawedDamagedCount++;
              } else {
                this.thawedIntactCount++;
              }
              this.meltwaterTotalUnits += this.config.meltwaterPerThaw;
              b.outputBuffer.push(item);
              this.onThawComplete?.(item, b);
              b.activeItem = null;
              b.progress = 0;
              b.processedCount++;
            } else {
              b.status = 'blocked_output';
              b.blockedTimeSec += dt;
            }
          }
        } else {
          b.status = b.outputBuffer.length >= this.config.machineOutputBuffer ? 'blocked_output' : 'starved';
          if (b.status === 'blocked_output') b.blockedTimeSec += dt;
          else b.starvedTimeSec += dt;
        }
      } else if (b.type === 'processor') {
        if (b.activePair) {
          if (b.progress < 1) {
            const dp = (dt * powerScale) / this.config.processorCycleSec;
            b.progress = Math.min(1, b.progress + dp);
            b.status = isThrottled ? 'throttled' : 'working';
            b.workingTimeSec += dt;
          }

          if (b.progress >= 1 - 1e-9) {
            const outFull = b.outputBuffer.length >= this.config.machineOutputBuffer;
            const slagFull = b.slagBuffer.length >= this.config.machineOutputBuffer;
            if (!outFull && !slagFull) {
              const [a, c] = b.activePair;
              const intactCount =
                (a.state === 'thawed_intact' ? 1 : 0) + (c.state === 'thawed_intact' ? 1 : 0);
              const prodValue =
                intactCount === 2
                  ? 1.0
                  : intactCount === 1
                    ? (1.0 + this.config.damagedValueRatio) / 2
                    : this.config.damagedValueRatio;

              const coreSrc = a.isWeaponCore ? a : c.isWeaponCore ? c : null;
              const product: SimItem = {
                id: this.nextItemId++,
                scrapId: a.scrapId,
                scrapName: a.scrapName,
                outputId: a.outputId,
                outputName: a.outputName,
                state: 'finished',
                revealed: true,
                fastWorkFraction: 0,
                value: prodValue,
                createdAtSec: this.simTimeSec,
                ...(coreSrc
                  ? {
                      isWeaponCore: true,
                      coreTier: coreSrc.coreTier ?? 'standard',
                      coreThawMode: coreSrc.coreThawMode ?? 'slow',
                      coreAffixSlots: coreSrc.coreAffixSlots ?? 2,
                      coreMutationAffix: coreSrc.coreMutationAffix ?? null,
                      coreRouteKind: this.detectProcessorCraftRoute(b.id),
                    }
                  : {}),
              };
              b.outputBuffer.push(product);
              this.onProcessorComplete?.(product, [a, c], b);

              // Slag closed mass balance: 1 slag per normal cycle; damaged salvage avoids double-counting slag
              let emitSlag = 0;
              if (intactCount === 2) {
                emitSlag = this.config.processorSlagPerCycle;
              } else if (intactCount === 1) {
                b.halfSlagToggle = !b.halfSlagToggle;
                emitSlag = b.halfSlagToggle ? this.config.processorSlagPerCycle : 0;
              }

              for (let s = 0; s < emitSlag; s++) {
                b.slagBuffer.push({
                  id: this.nextItemId++,
                  scrapId: 'slag',
                  scrapName: '加工廢渣',
                  outputId: 'slag',
                  outputName: '加工廢渣',
                  state: 'slag',
                  revealed: true,
                  fastWorkFraction: 0,
                  value: 0,
                  createdAtSec: this.simTimeSec,
                });
                this.slagProducedCount++;
              }

              b.activePair = null;
              b.progress = 0;
              b.processedCount++;
            } else {
              b.status = slagFull ? 'blocked_slag' : 'blocked_output';
              b.blockedTimeSec += dt;
            }
          }
        } else {
          const outFull = b.outputBuffer.length >= this.config.machineOutputBuffer;
          const slagFull = b.slagBuffer.length >= this.config.machineOutputBuffer;
          if (slagFull) {
            b.status = 'blocked_slag';
            b.blockedTimeSec += dt;
          } else if (outFull) {
            b.status = 'blocked_output';
            b.blockedTimeSec += dt;
          } else {
            b.status = 'starved';
            b.starvedTimeSec += dt;
          }
        }
      } else if (b.type === 'recycler') {
        if (b.activeItem) {
          const cycleSec = 60 / this.config.recyclerRate; // 20s per slag
          b.progress = Math.min(1, b.progress + dt / cycleSec);
          b.status = 'working';
          b.workingTimeSec += dt;
          if (b.progress >= 1 - 1e-9) {
            b.activeItem = null;
            b.progress = 0;
            b.processedCount++;
            this.slagRecycledCount++;
          }
        } else {
          b.status = 'idle';
          b.starvedTimeSec += dt;
        }
      } else if (b.type === 'vent') {
        if (b.activeItem) {
          const cycleSec = 60 / Math.max(1.0, b.ventCurrentRate);
          b.progress = Math.min(1, b.progress + (dt * powerScale) / cycleSec);
          b.status = isThrottled ? 'throttled' : 'working';
          b.workingTimeSec += dt;
          if (b.progress >= 1 - 1e-9) {
            b.activeItem = null;
            b.progress = 0;
            b.processedCount++;
            this.slagVentedCount++;
          }
        } else {
          b.status = 'idle';
          b.starvedTimeSec += dt;
        }
      }
    }

    // 4. Advance belt & splitter transit and perform item transfers
    // Order: belts & splitters advance/eject first so downstream opens cleanly, then machines & unload eject
    for (const b of all) {
      if (b.type === 'belt' && b.transitItem) {
        b.transitProgress = Math.min(1, b.transitProgress + dt / this.config.beltTravelSecPerTile);
      } else if (b.type === 'splitter' && b.transitItem) {
        b.transitProgress = Math.min(1, b.transitProgress + dt / this.config.splitterTravelSec);
      }
    }

    // Transfer from belts & splitters
    for (const b of all) {
      if (b.type === 'belt' && b.transitItem && b.transitProgress >= 1 - 1e-9) {
        const delta = DIR_DELTA[b.dir];
        const target = this.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
        if (target) {
          if (this.deliverItem(target, b.transitItem, b.dir)) {
            b.transitItem = null;
            b.transitProgress = 0;
            b.transitFromDir = null;
          } else if (target.type === 'warehouse' && b.transitItem.state !== 'finished') {
            b.warningText = '倉庫僅收成品';
          }
        }
      } else if (b.type === 'splitter' && b.transitItem && b.transitProgress >= 1 - 1e-9) {
        this.tryEjectSplitter(b);
      }
    }

    // Transfer from machine outputs (thawer, processor)
    for (const b of all) {
      if (b.type === 'thawer' && b.outputBuffer.length > 0) {
        const delta = DIR_DELTA[b.dir];
        const target = this.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
        if (target && this.deliverItem(target, b.outputBuffer[0], b.dir)) {
          b.outputBuffer.shift();
        }
      } else if (b.type === 'processor') {
        if (b.outputBuffer.length > 0) {
          const delta = DIR_DELTA[b.dir];
          const target = this.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
          if (target && this.deliverItem(target, b.outputBuffer[0], b.dir)) {
            b.outputBuffer.shift();
          }
        }
        if (b.slagBuffer.length > 0) {
          const sDir = this.getProcessorSlagDir(b);
          const delta = DIR_DELTA[sDir];
          const target = this.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
          if (target && this.deliverItem(target, b.slagBuffer[0], sDir)) {
            b.slagBuffer.shift();
          }
        }
      }
    }

    // Transfer from Unload Port (round-robin across connected adjacent outputs, honoring Lv1 8.0/min)
    for (const b of all) {
      if (b.type === 'unload' && b.outputBuffer.length > 0 && b.portCooldownSec <= 0) {
        const dirs: Direction[] = [0, 1, 2, 3];
        const item = b.outputBuffer[0];
        let delivered = false;
        for (let offset = 0; offset < 4; offset++) {
          const idx = (b.rrIndex + offset) % 4;
          const d = dirs[idx];
          const delta = DIR_DELTA[d];
          const target = this.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
          if (target && this.deliverItem(target, item, d)) {
            b.outputBuffer.shift();
            b.portCooldownSec = 60 / this.config.unloadRateLv1; // 7.5s
            b.rrIndex = (idx + 1) % 4;
            b.processedCount++;
            delivered = true;
            break;
          }
        }
        b.status = delivered ? 'working' : 'blocked_output';
      } else if (b.type === 'unload') {
        b.status = b.outputBuffer.length > 0 ? 'working' : 'idle';
      }
    }

    this.simTimeSec += dt;

    // 5. Update active drop batch telemetry (Clear Time & 8-minute milestone)
    if (this.activeDrop) {
      const elapsed = this.simTimeSec - this.activeDrop.startSec;
      const producedInBatch = this.finishedStoredCount - this.activeDrop.finishedAtStart;
      if (
        this.activeDrop.productsAt8Min === null &&
        elapsed >= this.config.expeditionDurationMin * 60
      ) {
        this.activeDrop.productsAt8Min = producedInBatch;
      }
      if (
        this.activeDrop.completedSec === null &&
        this.activeDrop.expectedProducts > 0 &&
        producedInBatch >= this.activeDrop.expectedProducts
      ) {
        this.activeDrop.completedSec = elapsed;
        this.lastCompletedDrop = { ...this.activeDrop };
        this.activeDrop = null;
      }
    }
  }

  private tryEjectSplitter(b: Building): void {
    const item = b.transitItem;
    if (!item) return;

    const allSides: SplitterSide[] = ['front', 'right', 'left'];
    // Exclude the side the item came from so it doesn't bounce back
    const validSides = allSides.filter((side) => {
      const outDir = this.getSplitterOutputDir(b, side);
      return outDir !== b.transitFromDir;
    });

    if (b.splitterMode === 'priority') {
      // Priority side first, then overflow to others in round-robin
      const ordered: SplitterSide[] = [];
      if (validSides.includes(b.prioritySide)) {
        ordered.push(b.prioritySide);
      }
      const others = validSides.filter((s) => s !== b.prioritySide);
      for (let i = 0; i < others.length; i++) {
        ordered.push(others[(b.rrIndex + i) % others.length]);
      }

      for (const side of ordered) {
        const outDir = this.getSplitterOutputDir(b, side);
        const delta = DIR_DELTA[outDir];
        const target = this.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
        if (target && this.deliverItem(target, item, outDir)) {
          b.transitItem = null;
          b.transitProgress = 0;
          b.transitFromDir = null;
          if (side !== b.prioritySide && others.length > 0) {
            b.rrIndex = (b.rrIndex + 1) % others.length;
          }
          b.processedCount++;
          return;
        }
      }
    } else {
      // Even (round-robin across connected outputs)
      const n = validSides.length;
      if (n === 0) return;
      for (let i = 0; i < n; i++) {
        const idx = (b.rrIndex + i) % n;
        const side = validSides[idx];
        const outDir = this.getSplitterOutputDir(b, side);
        const delta = DIR_DELTA[outDir];
        const target = this.getBuildingAt(b.x + delta.dx, b.y + delta.dy);
        if (target && this.deliverItem(target, item, outDir)) {
          b.transitItem = null;
          b.transitProgress = 0;
          b.transitFromDir = null;
          b.rrIndex = (idx + 1) % n;
          b.processedCount++;
          return;
        }
      }
    }
  }

  public getTelemetry(): TelemetrySnapshot {
    let itemsOnBelts = 0;
    let itemsInMachines = 0;
    let maxInputQueue = 0;
    let maxOutputQueue = 0;

    let thawerWork = 0;
    let thawerTotal = 0;
    let procWork = 0;
    let procTotal = 0;
    let recWork = 0;
    let recTotal = 0;

    let activeThawers = 0;
    let activeProcessors = 0;
    let activeRecyclers = 0;
    let activeVents = 0;

    const unload = this.getUnloadPort();

    for (const b of this.buildings.values()) {
      if (b.type === 'belt' || b.type === 'splitter') {
        if (b.transitItem) itemsOnBelts++;
      } else if (b.type === 'thawer') {
        activeThawers++;
        itemsInMachines += b.inputBuffer.length + b.outputBuffer.length + (b.activeItem ? 1 : 0);
        maxInputQueue = Math.max(maxInputQueue, b.inputBuffer.length);
        maxOutputQueue = Math.max(maxOutputQueue, b.outputBuffer.length);
        thawerWork += b.workingTimeSec;
        thawerTotal += b.workingTimeSec + b.starvedTimeSec + b.blockedTimeSec;
      } else if (b.type === 'processor') {
        activeProcessors++;
        itemsInMachines +=
          b.inputBuffer.length +
          b.outputBuffer.length +
          b.slagBuffer.length +
          (b.activePair ? b.activePair.length : 0);
        maxInputQueue = Math.max(maxInputQueue, b.inputBuffer.length);
        maxOutputQueue = Math.max(maxOutputQueue, b.outputBuffer.length, b.slagBuffer.length);
        procWork += b.workingTimeSec;
        procTotal += b.workingTimeSec + b.starvedTimeSec + b.blockedTimeSec;
      } else if (b.type === 'recycler') {
        activeRecyclers++;
        itemsInMachines += b.inputBuffer.length + (b.activeItem ? 1 : 0);
        maxInputQueue = Math.max(maxInputQueue, b.inputBuffer.length);
        recWork += b.workingTimeSec;
        recTotal += b.workingTimeSec + b.starvedTimeSec + b.blockedTimeSec;
      } else if (b.type === 'vent') {
        activeVents++;
        itemsInMachines += b.inputBuffer.length + (b.activeItem ? 1 : 0);
        maxInputQueue = Math.max(maxInputQueue, b.inputBuffer.length);
      }
    }

    return {
      simTimeSec: this.simTimeSec,
      furnaceSupplyKw: this.config.furnaceSupplyLv1,
      lineBudgetKw: this.config.furnaceSupplyLv1 - this.config.beaconMinKw,
      grossDemandKw: this.grossDemandKw,
      recyclerRegenKw: this.recyclerRegenKw,
      netLineDemandKw: this.netLineDemandKw,
      beaconKw: this.beaconKw,
      minBeaconKw: this.minBeaconKw,
      powerScale: this.powerScale,
      isThrottled: this.isThrottled,
      thermalThrottleCount: this.thermalThrottleCount,
      thermalThrottleDurationSec: this.thermalThrottleDurationSec,

      unloadStagingCount: unload ? unload.outputBuffer.length : 0,
      unloadStagingCapacity: this.config.unloadStagingCapacity,
      itemsOnBelts,
      itemsInMachines,
      maxInputQueue,
      maxOutputQueue,
      thawedIntactCount: this.thawedIntactCount,
      thawedDamagedCount: this.thawedDamagedCount,
      finishedStoredCount: this.finishedStoredCount,
      finishedIntactCount: this.finishedIntactCount,
      finishedSalvageCount: this.finishedSalvageCount,
      finishedTotalValue: this.finishedTotalValue,
      slagProducedCount: this.slagProducedCount,
      slagRecycledCount: this.slagRecycledCount,
      slagVentedCount: this.slagVentedCount,
      meltwaterTotalUnits: this.meltwaterTotalUnits,

      thawerUtilPct: thawerTotal > 0 ? (thawerWork / thawerTotal) * 100 : 0,
      processorUtilPct: procTotal > 0 ? (procWork / procTotal) * 100 : 0,
      recyclerUtilPct: recTotal > 0 ? (recWork / recTotal) * 100 : 0,
      activeThawers,
      activeProcessors,
      activeRecyclers,
      activeVents,

      activeDrop: this.activeDrop ? { ...this.activeDrop } : null,
      lastCompletedDrop: this.lastCompletedDrop ? { ...this.lastCompletedDrop } : null,
    };
  }

  /** Export full factory layout, machine buffers, and counters as JSON-serializable data */
  public exportSerializedState(): {
    simTimeSec: number;
    minBeaconKw: number;
    thermalThrottleCount: number;
    thermalThrottleDurationSec: number;
    finishedStoredCount: number;
    finishedIntactCount: number;
    finishedSalvageCount: number;
    finishedTotalValue: number;
    slagProducedCount: number;
    slagRecycledCount: number;
    slagVentedCount: number;
    meltwaterTotalUnits: number;
    buildings: Array<{
      type: Exclude<BuildingType, 'furnace'>;
      x: number;
      y: number;
      dir: Direction;
      thawMode: ThawMode;
      splitterMode: SplitterMode;
      prioritySide: SplitterSide;
      slagSide: SlagPortSide;
      inputBuffer: SimItem[];
      outputBuffer: SimItem[];
      slagBuffer: SimItem[];
      transitItem: SimItem | null;
      activeItem: SimItem | null;
      activePair: SimItem[] | null;
      progress: number;
    }>;
  } {
    const list: Array<{
      type: Exclude<BuildingType, 'furnace'>;
      x: number;
      y: number;
      dir: Direction;
      thawMode: ThawMode;
      splitterMode: SplitterMode;
      prioritySide: SplitterSide;
      slagSide: SlagPortSide;
      inputBuffer: SimItem[];
      outputBuffer: SimItem[];
      slagBuffer: SimItem[];
      transitItem: SimItem | null;
      activeItem: SimItem | null;
      activePair: SimItem[] | null;
      progress: number;
    }> = [];

    for (const b of this.buildings.values()) {
      if (b.type === 'furnace') continue;
      list.push({
        type: b.type,
        x: b.x,
        y: b.y,
        dir: b.dir,
        thawMode: b.thawMode,
        splitterMode: b.splitterMode,
        prioritySide: b.prioritySide,
        slagSide: b.slagSide,
        inputBuffer: b.inputBuffer.map((it) => ({ ...it })),
        outputBuffer: b.outputBuffer.map((it) => ({ ...it })),
        slagBuffer: b.slagBuffer.map((it) => ({ ...it })),
        transitItem: b.transitItem ? { ...b.transitItem } : null,
        activeItem: b.activeItem ? { ...b.activeItem } : null,
        activePair: b.activePair ? b.activePair.map((it) => ({ ...it })) : null,
        progress: b.progress,
      });
    }

    return {
      simTimeSec: this.simTimeSec,
      minBeaconKw: this.minBeaconKw,
      thermalThrottleCount: this.thermalThrottleCount,
      thermalThrottleDurationSec: this.thermalThrottleDurationSec,
      finishedStoredCount: this.finishedStoredCount,
      finishedIntactCount: this.finishedIntactCount,
      finishedSalvageCount: this.finishedSalvageCount,
      finishedTotalValue: this.finishedTotalValue,
      slagProducedCount: this.slagProducedCount,
      slagRecycledCount: this.slagRecycledCount,
      slagVentedCount: this.slagVentedCount,
      meltwaterTotalUnits: this.meltwaterTotalUnits,
      buildings: list,
    };
  }

  /** Restore serialized factory layout, buffers, and counters */
  public importSerializedState(
    data: ReturnType<PrototypeBSim['exportSerializedState']>,
  ): void {
    this.grid = this.createEmptyGrid();
    this.buildings.clear();
    this.nextBuildingId = 1;
    this.placeFurnace();

    let maxItemId = 1;
    const trackIds = (items: Array<SimItem | null>) => {
      for (const it of items) {
        if (it && typeof it.id === 'number') maxItemId = Math.max(maxItemId, it.id + 1);
      }
    };

    for (const sb of data.buildings) {
      const placed = this.placeBuilding(sb.type, sb.x, sb.y, sb.dir, {
        thawMode: sb.thawMode,
        splitterMode: sb.splitterMode,
        prioritySide: sb.prioritySide,
        slagSide: sb.slagSide,
      });
      if (!placed.ok || !placed.building) continue;
      const b = placed.building;
      b.inputBuffer = (sb.inputBuffer ?? []).map((it) => ({ ...it }));
      b.outputBuffer = (sb.outputBuffer ?? []).map((it) => ({ ...it }));
      b.slagBuffer = (sb.slagBuffer ?? []).map((it) => ({ ...it }));
      b.transitItem = sb.transitItem ? { ...sb.transitItem } : null;
      b.activeItem = sb.activeItem ? { ...sb.activeItem } : null;
      b.activePair = sb.activePair ? sb.activePair.map((it) => ({ ...it })) : null;
      b.progress = Number.isFinite(sb.progress) ? sb.progress : 0;
      trackIds([...b.inputBuffer, ...b.outputBuffer, ...b.slagBuffer, b.transitItem, b.activeItem, ...(b.activePair ?? [])]);
    }

    this.nextItemId = Math.max(this.nextItemId, maxItemId);
    this.simTimeSec = data.simTimeSec ?? 0;
    this.minBeaconKw = data.minBeaconKw ?? this.config.beaconMaxKw;
    this.thermalThrottleCount = data.thermalThrottleCount ?? 0;
    this.thermalThrottleDurationSec = data.thermalThrottleDurationSec ?? 0;
    this.finishedStoredCount = data.finishedStoredCount ?? 0;
    this.finishedIntactCount = data.finishedIntactCount ?? 0;
    this.finishedSalvageCount = data.finishedSalvageCount ?? 0;
    this.finishedTotalValue = data.finishedTotalValue ?? 0;
    this.slagProducedCount = data.slagProducedCount ?? 0;
    this.slagRecycledCount = data.slagRecycledCount ?? 0;
    this.slagVentedCount = data.slagVentedCount ?? 0;
    this.meltwaterTotalUnits = data.meltwaterTotalUnits ?? 0;
  }
}
