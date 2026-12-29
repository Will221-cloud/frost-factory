export type Direction = 0 | 1 | 2 | 3; // 0: N, 1: E, 2: S, 3: W

export const DIR_DELTA: Record<Direction, { dx: number; dy: number }> = {
  0: { dx: 0, dy: -1 },
  1: { dx: 1, dy: 0 },
  2: { dx: 0, dy: 1 },
  3: { dx: -1, dy: 0 },
};

export const DIR_LABEL: Record<Direction, string> = {
  0: '北 (↑)',
  1: '東 (→)',
  2: '南 (↓)',
  3: '西 (←)',
};

export function oppositeDir(d: Direction): Direction {
  return ((d + 2) % 4) as Direction;
}

export function rotateDirCW(d: Direction): Direction {
  return ((d + 1) % 4) as Direction;
}

export function rotateDirCCW(d: Direction): Direction {
  return ((d + 3) % 4) as Direction;
}

export type BuildingType =
  | 'furnace'
  | 'unload'
  | 'warehouse'
  | 'belt'
  | 'splitter'
  | 'thawer'
  | 'processor'
  | 'recycler'
  | 'vent';

export type ThawMode = 'slow' | 'fast';
export type SplitterMode = 'even' | 'priority';
export type SplitterSide = 'front' | 'left' | 'right';
export type SlagPortSide = 'right' | 'left';

export type ItemState =
  | 'frozen'
  | 'thawed_intact'
  | 'thawed_damaged'
  | 'finished'
  | 'slag';

export interface SimItem {
  id: number;
  scrapId: string;
  scrapName: string;
  outputId: string;
  outputName: string;
  state: ItemState;
  revealed: boolean;
  /** Share of thaw progress executed in fast mode (0..1) */
  fastWorkFraction: number;
  /** Product value: 1.0 intact, 0.4 damaged salvage, 0.7 mixed */
  value: number;
  createdAtSec: number;
  /** Optional v1.2 Craft-Affix Foundry metadata (strictly unused in ?mode=b) */
  isWeaponCore?: boolean;
  coreTier?: 'standard' | 'high';
  coreThawMode?: ThawMode;
  coreAffixSlots?: number;
  coreMutationAffix?: string | null;
  coreRouteKind?: 'coolant_line' | 'recycler_line';
}

export type MachineStatus =
  | 'idle'
  | 'working'
  | 'starved'
  | 'blocked_output'
  | 'blocked_slag'
  | 'throttled';

export interface Building {
  id: number;
  type: BuildingType;
  x: number;
  y: number;
  dir: Direction;

  // Settings preserved on lossless move
  thawMode: ThawMode;
  splitterMode: SplitterMode;
  prioritySide: SplitterSide;
  slagSide: SlagPortSide;

  // Runtime buffers
  inputBuffer: SimItem[];
  outputBuffer: SimItem[];
  slagBuffer: SimItem[];

  // Belt / Splitter single-slot transit
  transitItem: SimItem | null;
  transitProgress: number; // 0..1
  transitFromDir: Direction | null;
  acceptCooldownSec: number;
  portCooldownSec: number;

  // Active processing state
  activeItem: SimItem | null;
  activePair: SimItem[] | null;
  progress: number; // 0..1
  halfSlagToggle: boolean;
  rrIndex: number;

  // Vent adaptive smooth burn tracking
  ventAvgIntervalSec: number;
  ventLastArrivalSec: number | null;
  ventCurrentRate: number; // items/min

  // Telemetry counters
  status: MachineStatus;
  activePowerKw: number; // positive = consume, negative = net regen
  workingTimeSec: number;
  starvedTimeSec: number;
  blockedTimeSec: number;
  processedCount: number;
  warningText: string | null;
}

export interface BuildingBlueprint {
  type: BuildingType;
  dir: Direction;
  thawMode: ThawMode;
  splitterMode: SplitterMode;
  prioritySide: SplitterSide;
  slagSide: SlagPortSide;
  /** Preserved items when moving losslessly */
  savedItems?: SimItem[];
  savedInputBuffer?: SimItem[];
  savedOutputBuffer?: SimItem[];
  savedSlagBuffer?: SimItem[];
}

export interface DropBatchRecord {
  dropId: number;
  seed: number;
  droppedItems: number;
  expectedProducts: number;
  startSec: number;
  finishedAtStart: number;
  completedSec: number | null;
  productsAt8Min: number | null;
}

export interface TelemetrySnapshot {
  simTimeSec: number;
  // Power & Thermal
  furnaceSupplyKw: number;
  lineBudgetKw: number;
  grossDemandKw: number;
  recyclerRegenKw: number;
  netLineDemandKw: number;
  beaconKw: number;
  minBeaconKw: number;
  powerScale: number;
  isThrottled: boolean;
  thermalThrottleCount: number;
  thermalThrottleDurationSec: number;

  // Throughput & Items
  unloadStagingCount: number;
  unloadStagingCapacity: number;
  itemsOnBelts: number;
  itemsInMachines: number;
  maxInputQueue: number;
  maxOutputQueue: number;
  thawedIntactCount: number;
  thawedDamagedCount: number;
  finishedStoredCount: number;
  finishedIntactCount: number;
  finishedSalvageCount: number;
  finishedTotalValue: number;
  slagProducedCount: number;
  slagRecycledCount: number;
  slagVentedCount: number;
  meltwaterTotalUnits: number;

  // Machine Utilization (0..100%)
  thawerUtilPct: number;
  processorUtilPct: number;
  recyclerUtilPct: number;
  activeThawers: number;
  activeProcessors: number;
  activeRecyclers: number;
  activeVents: number;

  // Clear-time tracking
  activeDrop: DropBatchRecord | null;
  lastCompletedDrop: DropBatchRecord | null;
}

export interface PresetLayout {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  buildings: Array<{
    type: Exclude<BuildingType, 'furnace'>;
    x: number;
    y: number;
    dir: Direction;
    thawMode?: ThawMode;
    splitterMode?: SplitterMode;
    prioritySide?: SplitterSide;
    slagSide?: SlagPortSide;
  }>;
}
