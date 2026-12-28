/**
 * Centralized tunable parameters & feature toggles for Prototype B v0.1
 * Source: SPEC_PROTOTYPE_B v0.1 (自動化鏈修正版) & 開工單 v0.1
 *
 * All rates are unified in items/minute (件/分); power in kW; time in seconds.
 * Do NOT hardcode simulation constants elsewhere.
 */

export interface FeatureFlags {
  /** 距離衰減（貼爐過熱 / 第 6 格起 +8%/格）— v0.1 關閉 */
  enableDistanceDecay: boolean;
  /** 超頻（Satisfactory 指數曲線）— v0.1 關閉 */
  enableOverclock: boolean;
  /** 高壓訂單 — v0.1 關閉 */
  enableHighPressureOrders: boolean;
  /** 爐火 Lv3 — v0.1 關閉 */
  enableFurnaceLv3: boolean;
  /** 條件感測器 — v0.1 關閉 */
  enableConditionSensors: boolean;
  /** 模式藍圖 — v0.1 關閉 */
  enableModeBlueprints: boolean;
  /** 分揀器篩選模式（Lv2 解鎖）— v0.1 關閉 */
  enableFilterSplitter: boolean;
}

export const FEATURE_FLAGS: FeatureFlags = {
  enableDistanceDecay: false,
  enableOverclock: false,
  enableHighPressureOrders: false,
  enableFurnaceLv3: false,
  enableConditionSensors: false,
  enableModeBlueprints: false,
  enableFilterSplitter: false,
};

export interface SimConfig {
  // Grid dimensions
  gridCols: number;
  gridRows: number;
  furnaceOriginX: number;
  furnaceOriginY: number;

  // Fixed simulation timestep (seconds)
  fixedDtSec: number;

  // Expedition / Drop anchors
  expeditionDurationMin: number;
  coldFrontStartMin: number;
  unloadStagingCapacity: number; // 共用 48 件
  defaultSeed: number;

  // Port rates (items / min)
  unloadRateLv1: number;    // 8.0 件/分
  unloadRateLv2: number;    // 20.0 件/分 (Lv2 reference)
  warehouseRateLv1: number; // 10.0 件/分
  warehouseRateLv2: number; // 25.0 件/分 (Lv2 reference)

  // Belt rates (items / min) & visual travel latency
  beltMk1Rate: number;      // 6.0 件/分
  beltMk2Rate: number;      // 15.0 件/分 (Lv2 reference)
  beltTravelSecPerTile: number; // 1.0 秒/格 (visual transport latency)

  // Splitter throughput (items / min)
  splitterRate: number;     // 12.0 件/分 (non-bottlenecking)
  splitterTravelSec: number;

  // Machine buffers (slots)
  machineInputBuffer: number;  // 3 格
  machineOutputBuffer: number; // 3 格

  // Thawer parameters (解凍機)
  thawSlowRate: number;        // 2.5 件/分 (24s/件)
  thawSlowKw: number;          // 10 kW
  thawSlowDamageRate: number;  // 0.0 (0%)
  thawFastRate: number;        // 6.0 件/分 (10s/件)
  thawFastKw: number;          // 28 kW
  thawFastDamageRate: number;  // 0.35 (35%)
  thawRevealProgress: number;  // 0.50 (50% 揭露)
  damagedValueRatio: number;   // 0.40 (破損價值約完整品 40%)
  meltwaterPerThaw: number;    // 1.0 流體單位/件 (v0.1 自動排入熱回收槽)

  // Processor parameters (加工機: 2 進 1 出 + 1 廢渣)
  processorInputCount: number; // 2 件/循環
  processorCycleSec: number;   // 30 秒/循環 (吃 4.0 件/分, 產成品 2.0 + 廢渣 2.0 件/分)
  processorSlagPerCycle: number; // 1 份/循環 (= 2.0 件/分)
  processorKw: number;         // 20 kW

  // Byproduct handling (副產物：回收機 & 排放口)
  recyclerRate: number;        // 3.0 件/分 (60s 吃 3 份 = 20s/份)
  recyclerDriveKw: number;     // 6 kW 驅動
  recyclerRegenKw: number;     // 12 kW 回生 (滿載淨 -6 kW)
  ventMaxRate: number;         // 12.0 件/分 保底吞吐
  ventKwPerItemPerMin: number; // 2.5 kW per (件/分)

  // Furnace & Thermal Beacon (熱能保底)
  furnaceSupplyLv1: number;    // 80 kW
  furnaceSupplyLv2: number;    // 160 kW (reference)
  furnaceSupplyLv3: number;    // 280 kW (disabled in v0.1)
  beaconMinKw: number;         // 15 kW 保底，永不低於此值
  beaconMaxKw: number;         // 25 kW 滿功率上限

  // Heat zones (Chebyshev rings from 2x2 furnace edge)
  heatZoneOverheatRing: number; // Ring 1
  heatZoneGoldenMaxRing: number; // Rings 2..5
  heatDecayPerRingPct: number;  // +8% per ring from ring 6+ (disabled in v0.1)

  // Overclock reference constant (Satisfactory curve, disabled in v0.1)
  overclockPowerExponent: number; // 1.321928

  // Spec acceptance anchors (minutes) for telemetry comparison
  anchorStarter24Min: number;  // 6.6 分鐘 ±10%
  anchorStarter48Min: number;  // 12.6 分鐘 ±10%
  anchorParallel24Min: number; // 4.0 分鐘 ±10%
  anchorTolerancePct: number;  // 0.10 (±10%)
}

export const DEFAULT_SIM_CONFIG: SimConfig = {
  gridCols: 16,
  gridRows: 12,
  furnaceOriginX: 7,
  furnaceOriginY: 5,

  fixedDtSec: 0.05,

  expeditionDurationMin: 8,
  coldFrontStartMin: 10,
  unloadStagingCapacity: 48,
  defaultSeed: 20261228,

  unloadRateLv1: 8.0,
  unloadRateLv2: 20.0,
  warehouseRateLv1: 10.0,
  warehouseRateLv2: 25.0,

  beltMk1Rate: 6.0,
  beltMk2Rate: 15.0,
  beltTravelSecPerTile: 1.0,

  splitterRate: 12.0,
  splitterTravelSec: 0.25,

  machineInputBuffer: 3,
  machineOutputBuffer: 3,

  thawSlowRate: 2.5,
  thawSlowKw: 10,
  thawSlowDamageRate: 0.0,
  thawFastRate: 6.0,
  thawFastKw: 28,
  thawFastDamageRate: 0.35,
  thawRevealProgress: 0.5,
  damagedValueRatio: 0.4,
  meltwaterPerThaw: 1.0,

  processorInputCount: 2,
  processorCycleSec: 30.0,
  processorSlagPerCycle: 1,
  processorKw: 20,

  recyclerRate: 3.0,
  recyclerDriveKw: 6,
  recyclerRegenKw: 12,
  ventMaxRate: 12.0,
  ventKwPerItemPerMin: 2.5,

  furnaceSupplyLv1: 80,
  furnaceSupplyLv2: 160,
  furnaceSupplyLv3: 280,
  beaconMinKw: 15,
  beaconMaxKw: 25,

  heatZoneOverheatRing: 1,
  heatZoneGoldenMaxRing: 5,
  heatDecayPerRingPct: 0.08,

  overclockPowerExponent: 1.321928,

  anchorStarter24Min: 6.6,
  anchorStarter48Min: 12.6,
  anchorParallel24Min: 4.0,
  anchorTolerancePct: 0.1,
};

export interface ScrapDefinition {
  id: string;
  name: string;
  outputId: string;
  outputName: string;
  weight: number;
  color: number;
}

/** 8 種凍結垃圾 → 6 種產出（固定種子分布） */
export const SCRAP_CATALOG: ScrapDefinition[] = [
  { id: 'frozen_alloy', name: '凍結合金塊', outputId: 'alloy_ingot', outputName: '基礎合金錠', weight: 22, color: 0x7dd3fc },
  { id: 'frozen_pipe', name: '冰封管線件', outputId: 'alloy_ingot', outputName: '基礎合金錠', weight: 18, color: 0x93c5fd },
  { id: 'frozen_hx_fin', name: '霜蝕熱交換片', outputId: 'heat_exchanger', outputName: '精密熱交換芯', weight: 14, color: 0x38bdf8 },
  { id: 'frozen_coolant', name: '凍裂冷媒芯', outputId: 'heat_exchanger', outputName: '精密熱交換芯', weight: 10, color: 0x22d3ee },
  { id: 'frozen_cap', name: '冰殼電容組', outputId: 'energy_core', outputName: '穩定能源核心', weight: 10, color: 0x67e8f9 },
  { id: 'frozen_copper', name: '結晶銅線束', outputId: 'conductive_coil', outputName: '導電線圈', weight: 10, color: 0x60a5fa },
  { id: 'frozen_polymer', name: '凍凝高分子片', outputId: 'thermal_seal', outputName: '保溫密封件', weight: 9, color: 0xa5f3fc },
  { id: 'frozen_optic', name: '封存光學元件', outputId: 'sensor_crystal', outputName: '感測晶體', weight: 7, color: 0xc4b5fd },
];

export function cloneConfig(base: SimConfig = DEFAULT_SIM_CONFIG): SimConfig {
  return { ...base };
}
