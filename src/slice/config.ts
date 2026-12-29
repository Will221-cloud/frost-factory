/**
 * Centralized tunable parameter table for Vertical Slice v0.3 (?mode=slice)
 * Source: 開工單 v0.3 (Will signed off 2026-12-28)
 *
 * All v0.3 integration parameters live here; combat anchors remain in src/prototype-a/config.ts
 * and factory anchors remain in src/prototype-b/config.ts.
 */

export type LootSizeClass = 'small' | 'medium' | 'large';

export interface SliceConfig {
  // Backpack & Safe Pouch (SPEC anchors + signed-off weights)
  backpackSlots: number; // 16 格
  safePouchSlots: number; // 2 安全格
  sizeWeightSmall: number; // 0.60 (2 件/格)
  sizeWeightMedium: number; // 0.30 (1 件/格)
  sizeWeightLarge: number; // 0.10 (佔 2 格)

  // Expedition Map & Scavenging
  mapWidth: number;
  mapHeight: number;
  crateCount: number;
  crateMinItems: number;
  crateMaxItems: number;
  crateInteractRangePx: number;
  enemyDropChance: number; // 敵人死亡機率掉落凍結料
  extractHoldSec: number; // 撤離點停留秒數（或按 E 立即撤離）
  extractRadiusPx: number;

  // Finite Reserve Ammo & Medkits (signed-off initial values)
  startingRifleReserve: number; // 96 發（外加彈匣 24 發）
  startingShotgunReserve: number; // 18 發（外加彈匣 6 發）
  startingMedkits: number; // 初始攜帶 1 個
  medkitHealHp: number; // +60 HP

  // 3-Way Product Exchange (不做商店系統)
  exchangeAmmoCostProducts: number; // 1 任意成品
  exchangeAmmoRifleGain: number; // +96 發
  exchangeAmmoShotgunGain: number; // +18 發
  exchangeMedkitCostProducts: number; // 1 任意成品
  exchangeMedkitGain: number; // +1 回血包

  // Furnace Lv1 -> Lv2 Upgrade Progress ONLY (修正一：只做進度條＋達成回饋，不解鎖功能)
  furnaceUpgradeNeedHeatExchanger: number; // 精密熱交換芯 ×4
  furnaceUpgradeNeedAlloyIngot: number; // 基礎合金錠 ×16 (合計 20 件)

  // Cold Front Rhythm Pressure (修正二：出門節奏壓力，基地永遠安全)
  expeditionTargetMin: number; // 8 分鐘撤離提醒
  coldFrontStartMin: number; // 10 分鐘起寒潮扣血＋增援
  coldFrontBaseDps: number; // 寒潮基礎扣血 (HP/s)
  coldFrontReinforceIntervalSec: number; // 寒潮期間增援間隔
  normalReinforceIntervalSec: number; // 平時巡邏補充間隔
  maxConcurrentEnemies: number;

  // Real-Time Base -> Expedition Pure Bonus (信標 15-25kW + 倉儲成品，純加成、零懲罰)
  radarBaseRangePx: number; // 基礎雷達半徑
  radarBeaconMaxBonusPx: number; // 信標 15->25 kW 額外雷達半徑
  radarProductMaxBonusPx: number; // 倉儲成品額外雷達半徑（滿 12 件達上限）
  radarProductCapCount: number;
  beaconMaxColdMitigationPct: number; // 信標＋成品最多減免寒潮扣血比例（純加成）

  // Debug UI Toggle (default OFF in v0.3.1+)
  showDebugFastForward: boolean;

  // Outdoor Art & Palette Parameters (v0.5–v1.0 visual-only, zero gameplay effect)
  outdoorFloorColor: number; // 冷灰藍雪地底色
  outdoorGridColor: number;
  outdoorWallColor: number;
  outdoorCoverShadowColor: number;
  outdoorCoverBaseColor: number;
  outdoorCoverTopColor: number;
  outdoorCoverRimColor: number;
  outdoorSnowParticleCount: number;

  // Parameterized Atmosphere Layer Toggles (v1.0 visual-only, all toggleable in Parameter Table)
  enableVignette: boolean; // 暗角 vignette（基地＋戶外）
  enableColdFrontFog: boolean; // 戶外寒潮霧漸濃＋色調轉冷
  enableFurnaceGlow: boolean; // 基地爐火暖光呼吸（半徑隨升級進度／等級）
  enableBeaconAura: boolean; // 撤離點信標暖光圈＋基地信標光暈
}

export const DEFAULT_SLICE_CONFIG: SliceConfig = {
  backpackSlots: 16,
  safePouchSlots: 2,
  sizeWeightSmall: 0.6,
  sizeWeightMedium: 0.3,
  sizeWeightLarge: 0.1,

  mapWidth: 1600,
  mapHeight: 960,
  crateCount: 9,
  crateMinItems: 3,
  crateMaxItems: 4,
  crateInteractRangePx: 76,
  enemyDropChance: 0.55,
  extractHoldSec: 1.5,
  extractRadiusPx: 68,

  startingRifleReserve: 96,
  startingShotgunReserve: 18,
  startingMedkits: 1,
  medkitHealHp: 60,

  exchangeAmmoCostProducts: 1,
  exchangeAmmoRifleGain: 96,
  exchangeAmmoShotgunGain: 18,
  exchangeMedkitCostProducts: 1,
  exchangeMedkitGain: 1,

  furnaceUpgradeNeedHeatExchanger: 4,
  furnaceUpgradeNeedAlloyIngot: 16,

  expeditionTargetMin: 8,
  coldFrontStartMin: 10,
  coldFrontBaseDps: 4.0,
  coldFrontReinforceIntervalSec: 18,
  normalReinforceIntervalSec: 38,
  maxConcurrentEnemies: 10,

  radarBaseRangePx: 280,
  radarBeaconMaxBonusPx: 240,
  radarProductMaxBonusPx: 140,
  radarProductCapCount: 12,
  beaconMaxColdMitigationPct: 0.45,

  showDebugFastForward: false,

  // Parameterized cold gray-blue snowy apocalyptic tone (v0.6 brightened one step so units pop)
  outdoorFloorColor: 0x1b2c3e,
  outdoorGridColor: 0x283e54,
  outdoorWallColor: 0x142231,
  outdoorCoverShadowColor: 0x09131f,
  outdoorCoverBaseColor: 0x24384e,
  outdoorCoverTopColor: 0x36506b,
  outdoorCoverRimColor: 0x93c5fd,
  outdoorSnowParticleCount: 44,

  // v1.0 Atmosphere Layer defaults (all ON, individually toggleable)
  enableVignette: true,
  enableColdFrontFog: true,
  enableFurnaceGlow: true,
  enableBeaconAura: true,
};

/** 6 Finished Product Definitions (from 8 Frozen Scrap types in SCRAP_CATALOG) */
export interface ProductMeta {
  id: string;
  name: string;
  shortName: string;
  priorityValue: number; // Used by Safe Pouch auto-protect
  usedForFurnaceLv2?: boolean;
}

export const PRODUCT_CATALOG: ProductMeta[] = [
  { id: 'energy_core', name: '穩定能源核心', shortName: '能源核心', priorityValue: 100 },
  { id: 'heat_exchanger', name: '精密熱交換芯', shortName: '熱交換芯', priorityValue: 95, usedForFurnaceLv2: true },
  { id: 'sensor_crystal', name: '感測晶體', shortName: '感測晶體', priorityValue: 85 },
  { id: 'conductive_coil', name: '導電線圈', shortName: '導電線圈', priorityValue: 70 },
  { id: 'thermal_seal', name: '保溫密封件', shortName: '保溫密封', priorityValue: 65 },
  { id: 'alloy_ingot', name: '基礎合金錠', shortName: '合金錠', priorityValue: 60, usedForFurnaceLv2: true },
];

export function getProductMeta(outputId: string): ProductMeta {
  return PRODUCT_CATALOG.find((p) => p.id === outputId) ?? PRODUCT_CATALOG[PRODUCT_CATALOG.length - 1];
}

export function cloneSliceConfig(src: SliceConfig = DEFAULT_SLICE_CONFIG): SliceConfig {
  return { ...src };
}

export interface SliceParamRow {
  group: string;
  label: string;
  value: string;
}

export function getSliceParamRows(cfg: SliceConfig): SliceParamRow[] {
  return [
    { group: '揹包／安全格', label: '揹包／安全格容量', value: `${cfg.backpackSlots} 格 ＋ ${cfg.safePouchSlots} 安全格` },
    { group: '揹包／安全格', label: '體積權重 (小/中/大)', value: `${Math.round(cfg.sizeWeightSmall * 100)}% (2/格) / ${Math.round(cfg.sizeWeightMedium * 100)}% (1/格) / ${Math.round(cfg.sizeWeightLarge * 100)}% (佔2格)` },
    { group: '採集與掉落', label: '地圖採集箱數 / 每箱件數', value: `${cfg.crateCount} 箱（每箱 ${cfg.crateMinItems}–${cfg.crateMaxItems} 件）` },
    { group: '採集與掉落', label: '敵人死亡掉料機率', value: `${Math.round(cfg.enemyDropChance * 100)}%` },
    { group: '有限備彈', label: '出門初始備彈', value: `步槍 ${cfg.startingRifleReserve} 發 ＋ 霰彈 ${cfg.startingShotgunReserve} 發` },
    { group: '成品三選一', label: '換彈藥包', value: `${cfg.exchangeAmmoCostProducts} 成品 → 步槍 +${cfg.exchangeAmmoRifleGain} / 霰彈 +${cfg.exchangeAmmoShotgunGain}` },
    { group: '成品三選一', label: '換回血包', value: `${cfg.exchangeMedkitCostProducts} 成品 → 回血包 +${cfg.exchangeMedkitGain}（+${cfg.medkitHealHp} HP）` },
    { group: '成品三選一', label: '爐火 Lv2 升級進度（不解鎖功能）', value: `精密熱交換芯 ×${cfg.furnaceUpgradeNeedHeatExchanger} ＋ 基礎合金錠 ×${cfg.furnaceUpgradeNeedAlloyIngot} ＝ ${cfg.furnaceUpgradeNeedHeatExchanger + cfg.furnaceUpgradeNeedAlloyIngot} 件` },
    { group: '寒潮壓力', label: '撤離提醒 / 寒潮開始', value: `第 ${cfg.expeditionTargetMin} 分鐘提醒 / 第 ${cfg.coldFrontStartMin} 分鐘扣血 ${cfg.coldFrontBaseDps} HP/s ＋ 每 ${cfg.coldFrontReinforceIntervalSec}s 增援` },
    { group: '基地信標加成', label: '雷達半徑（純加成）', value: `基礎 ${cfg.radarBaseRangePx}px ＋ 信標最高 +${cfg.radarBeaconMaxBonusPx}px ＋ 成品最高 +${cfg.radarProductMaxBonusPx}px` },
    { group: '基地信標加成', label: '寒潮傷害減免（純加成）', value: `最高減免 ${Math.round(cfg.beaconMaxColdMitigationPct * 100)}%（信標 15 kW 時無懲罰）` },
    {
      group: '氛圍層開關 (v1.0)',
      label: '暗角 / 寒潮霧 / 爐火暖光 / 信標光圈',
      value: `${cfg.enableVignette ? '開' : '關'} / ${cfg.enableColdFrontFog ? '開' : '關'} / ${cfg.enableFurnaceGlow ? '開' : '關'} / ${cfg.enableBeaconAura ? '開' : '關'}`,
    },
  ];
}
