/**
 * Centralized tunable parameter table for Vertical Slice v1.2 (?mode=slice)
 * Source: 開工單 v0.3 + v1.2 總包（搜打撤難度三檔＋工藝詞綴鑄造）
 *
 * All integration, difficulty, and affix-foundry parameters live here;
 * combat anchors remain in src/prototype-a/config.ts and factory anchors in src/prototype-b/config.ts.
 */

import { AFFIX_CATEGORY_LABEL, AffixCategory, AffixId, CraftRouteKind } from './affix.ts';

export type LootSizeClass = 'small' | 'medium' | 'large';
export type DifficultyTier = 'normal' | 'hard' | 'hell';

export interface DifficultyPresetConfig {
  id: DifficultyTier;
  label: string;
  badge: string;
  initialCrawlers: number;
  initialShooters: number;
  maxConcurrentEnemies: number;
  coldFrontReinforceIntervalSec: number;
  normalReinforceIntervalSec: number;
  crawlerHp: number;
  crawlerDamage: number;
  shooterHp: number;
  shooterDamage: number;
  enemySenseRadiusPx: number;
  gunshotAlertRadiusPx: number;
  coldFrontBaseDps: number;
  coldFrontEnemySpeedMult: number;
  crateCount: number;
  enemyDropChance: number;
  coreGuaranteeMin: number;
  coreGuaranteeMax: number;
  highTierCoreChance: number;
}

export interface AffixFoundryConfig {
  /** Guaranteed unidentified weapon cores per expedition (enemies/crates combined) */
  coreGuaranteeMin: number;
  coreGuaranteeMax: number;
  /** Probability that a Fast-thawed weapon core gains a high-risk mutation affix (otherwise pure salvage material) */
  fastThawMutationChance: number;
  /** Probability that Perfect Deep Freeze kill drops an extra high-tier unidentified core */
  perfectDeepfreezeCoreChance: number;
  /** Route -> Affix Category lock mapping (semi-deterministic crafting) */
  routeCategoryMap: Record<CraftRouteKind, AffixCategory>;
  /** Number of expeditions before an experimental weapon crystallizes/degrades */
  weaponMaxTrips: number;
  /** Max thickness (min(w,h)) of a cover considered "thin" for Pierce Through */
  thinCoverMaxThicknessPx: number;
  /** Greed Cold Front countdown speedup ratio (0.20 = 20% faster) */
  greedColdfrontSpeedup: number;
  /** Recoil Blast self-knockback distance in px */
  recoilBlastKnockbackPx: number;
  /** Recoil Blast explosion radius in px */
  recoilBlastRadiusPx: number;
  /** Magnet Scavenge pull radius in px & speed boost duration */
  magnetPullRadiusPx: number;
  magnetBoostSec: number;
  /** Relative roll weights for each affix inside its category */
  affixWeights: Record<AffixId, number>;
}

export const DEFAULT_DIFFICULTY_PRESETS: Record<DifficultyTier, DifficultyPresetConfig> = {
  normal: {
    id: 'normal',
    label: '普通',
    badge: '現行數值',
    initialCrawlers: 4,
    initialShooters: 2, // 6 total
    maxConcurrentEnemies: 10,
    coldFrontReinforceIntervalSec: 18,
    normalReinforceIntervalSec: 38,
    crawlerHp: 90,
    crawlerDamage: 22,
    shooterHp: 140,
    shooterDamage: 18,
    enemySenseRadiusPx: 520,
    gunshotAlertRadiusPx: 700,
    coldFrontBaseDps: 4.0,
    coldFrontEnemySpeedMult: 1.0,
    crateCount: 9,
    enemyDropChance: 0.55,
    coreGuaranteeMin: 2,
    coreGuaranteeMax: 3,
    highTierCoreChance: 0.15,
  },
  hard: {
    id: 'hard',
    label: '困難',
    badge: '預設推薦',
    initialCrawlers: 6,
    initialShooters: 3, // 9 total (6 -> 9)
    maxConcurrentEnemies: 12, // 10 -> 12
    coldFrontReinforceIntervalSec: 14, // 18 -> 14s
    normalReinforceIntervalSec: 28, // 38 -> 28s
    crawlerHp: 120, // 90 -> 120
    crawlerDamage: 26, // 22 -> 26
    shooterHp: 170, // 140 -> 170
    shooterDamage: 22, // 18 -> 22
    enemySenseRadiusPx: 520,
    gunshotAlertRadiusPx: 700,
    coldFrontBaseDps: 5.0, // 4.0 -> 5.0 HP/s
    coldFrontEnemySpeedMult: 1.1, // +10%
    crateCount: 11, // 9 -> 11
    enemyDropChance: 0.65, // 55% -> 65%
    coreGuaranteeMin: 2,
    coreGuaranteeMax: 3,
    highTierCoreChance: 0.25,
  },
  hell: {
    id: 'hell',
    label: '地獄',
    badge: '+30% 敵量傷害·高掉落',
    initialCrawlers: 8,
    initialShooters: 4, // 12 total (~9 × 1.3)
    maxConcurrentEnemies: 16, // ~12 × 1.3
    coldFrontReinforceIntervalSec: 11,
    normalReinforceIntervalSec: 22,
    crawlerHp: 156, // 120 × 1.3
    crawlerDamage: 34, // 26 × 1.3
    shooterHp: 221, // 170 × 1.3
    shooterDamage: 29, // 22 × 1.3
    enemySenseRadiusPx: 580,
    gunshotAlertRadiusPx: 760,
    coldFrontBaseDps: 6.5, // 5.0 × 1.3
    coldFrontEnemySpeedMult: 1.18,
    crateCount: 13,
    enemyDropChance: 0.78,
    coreGuaranteeMin: 3,
    coreGuaranteeMax: 4,
    highTierCoreChance: 0.45,
  },
};

export const DEFAULT_AFFIX_FOUNDRY_CONFIG: AffixFoundryConfig = {
  coreGuaranteeMin: 2,
  coreGuaranteeMax: 3,
  fastThawMutationChance: 0.75,
  perfectDeepfreezeCoreChance: 0.35,
  routeCategoryMap: {
    coolant_line: 'shooting',
    recycler_line: 'system',
  },
  weaponMaxTrips: 3,
  thinCoverMaxThicknessPx: 64,
  greedColdfrontSpeedup: 0.2,
  recoilBlastKnockbackPx: 54,
  recoilBlastRadiusPx: 78,
  magnetPullRadiusPx: 360,
  magnetBoostSec: 2.5,
  affixWeights: {
    ricochet_prism: 1.0,
    pierce_through: 1.0,
    magnet_scavenge: 1.0,
    perfect_deepfreeze: 1.0,
    recoil_blast: 1.0,
    greed_coldfront: 1.0,
  },
};

export interface SliceConfig {
  // v1.2 Difficulty Selection (persisted; default = 'hard')
  difficulty: DifficultyTier;
  difficultyPresets: Record<DifficultyTier, DifficultyPresetConfig>;

  // v1.2 Craft-Affix Foundry (all tunable here)
  affixFoundry: AffixFoundryConfig;

  // Backpack & Safe Pouch (SPEC anchors + signed-off weights)
  backpackSlots: number; // 16 格
  safePouchSlots: number; // 2 安全格
  sizeWeightSmall: number; // 0.60 (2 件/格)
  sizeWeightMedium: number; // 0.30 (1 件/格)
  sizeWeightLarge: number; // 0.10 (佔 2 格)

  // Expedition Map & Scavenging (legacy base fields kept for compatibility; difficulty preset overrides active trip)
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
  difficulty: 'hard',
  difficultyPresets: {
    normal: { ...DEFAULT_DIFFICULTY_PRESETS.normal },
    hard: { ...DEFAULT_DIFFICULTY_PRESETS.hard },
    hell: { ...DEFAULT_DIFFICULTY_PRESETS.hell },
  },
  affixFoundry: {
    ...DEFAULT_AFFIX_FOUNDRY_CONFIG,
    routeCategoryMap: { ...DEFAULT_AFFIX_FOUNDRY_CONFIG.routeCategoryMap },
    affixWeights: { ...DEFAULT_AFFIX_FOUNDRY_CONFIG.affixWeights },
  },

  backpackSlots: 16,
  safePouchSlots: 2,
  sizeWeightSmall: 0.6,
  sizeWeightMedium: 0.3,
  sizeWeightLarge: 0.1,

  mapWidth: 1600,
  mapHeight: 960,
  crateCount: 11,
  crateMinItems: 3,
  crateMaxItems: 4,
  crateInteractRangePx: 76,
  enemyDropChance: 0.65,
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
  coldFrontBaseDps: 5.0,
  coldFrontReinforceIntervalSec: 14,
  normalReinforceIntervalSec: 28,
  maxConcurrentEnemies: 12,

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

export function getEffectiveDifficultyPreset(cfg: SliceConfig): DifficultyPresetConfig {
  return cfg.difficultyPresets[cfg.difficulty] ?? cfg.difficultyPresets.hard;
}

export function cloneSliceConfig(src: SliceConfig = DEFAULT_SLICE_CONFIG): SliceConfig {
  return {
    ...src,
    difficultyPresets: {
      normal: { ...DEFAULT_DIFFICULTY_PRESETS.normal, ...(src.difficultyPresets?.normal ?? {}) },
      hard: { ...DEFAULT_DIFFICULTY_PRESETS.hard, ...(src.difficultyPresets?.hard ?? {}) },
      hell: { ...DEFAULT_DIFFICULTY_PRESETS.hell, ...(src.difficultyPresets?.hell ?? {}) },
    },
    affixFoundry: {
      ...DEFAULT_AFFIX_FOUNDRY_CONFIG,
      ...(src.affixFoundry ?? {}),
      routeCategoryMap: {
        ...DEFAULT_AFFIX_FOUNDRY_CONFIG.routeCategoryMap,
        ...(src.affixFoundry?.routeCategoryMap ?? {}),
      },
      affixWeights: {
        ...DEFAULT_AFFIX_FOUNDRY_CONFIG.affixWeights,
        ...(src.affixFoundry?.affixWeights ?? {}),
      },
    },
  };
}

export interface SliceParamRow {
  group: string;
  label: string;
  value: string;
}

export function getSliceParamRows(cfg: SliceConfig): SliceParamRow[] {
  const diff = getEffectiveDifficultyPreset(cfg);
  const af = cfg.affixFoundry;
  const initTotal = diff.initialCrawlers + diff.initialShooters;
  return [
    {
      group: '難度三檔 (v1.2)',
      label: '目前難度 / 初始敵人 / 同場上限',
      value: `${diff.label}（${diff.badge}）｜初始 ${initTotal}（爬${diff.initialCrawlers}+射${diff.initialShooters}）/ 上限 ${diff.maxConcurrentEnemies}`,
    },
    {
      group: '難度三檔 (v1.2)',
      label: '爬行者 / 射手血量與傷害',
      value: `爬行者 ${diff.crawlerHp} HP · ${diff.crawlerDamage} 傷｜射手 ${diff.shooterHp} HP · ${diff.shooterDamage} 傷`,
    },
    {
      group: '難度三檔 (v1.2)',
      label: '感知半徑 / 槍聲吸引 / 增援間隔',
      value: `感知 ${diff.enemySenseRadiusPx}px · 槍聲 ${diff.gunshotAlertRadiusPx}px｜一般 ${diff.normalReinforceIntervalSec}s / 寒潮 ${diff.coldFrontReinforceIntervalSec}s`,
    },
    {
      group: '難度三檔 (v1.2)',
      label: '寒潮扣血 / 敵移速 / 掉落補償',
      value: `${diff.coldFrontBaseDps.toFixed(1)} HP/s · 寒潮移速 ×${diff.coldFrontEnemySpeedMult.toFixed(2)}｜料箱 ${diff.crateCount} 箱 · 敵掉率 ${Math.round(diff.enemyDropChance * 100)}%`,
    },
    {
      group: '工藝詞綴鑄造 (v1.2)',
      label: '每趟未鑑定武裝核保底 / 快檔變異機率',
      value: `${diff.coreGuaranteeMin}–${diff.coreGuaranteeMax} 顆/趟｜快檔變異 ${Math.round(af.fastThawMutationChance * 100)}%｜完美深凍高核 ${Math.round(af.perfectDeepfreezeCoreChance * 100)}%`,
    },
    {
      group: '工藝詞綴鑄造 (v1.2)',
      label: '半確定路線鎖定（冷媒線 / 回收線）',
      value: `冷媒線 → ${AFFIX_CATEGORY_LABEL[af.routeCategoryMap.coolant_line]}｜回收線 → ${AFFIX_CATEGORY_LABEL[af.routeCategoryMap.recycler_line]}`,
    },
    {
      group: '工藝詞綴鑄造 (v1.2)',
      label: '實驗武器退化 / 回爐轉移',
      value: `使用 ${af.weaponMaxTrips} 趟後結晶退化，可回爐保留 1 個詞綴轉移至下一把`,
    },
    { group: '揹包／安全格', label: '揹包／安全格容量', value: `${cfg.backpackSlots} 格 ＋ ${cfg.safePouchSlots} 安全格` },
    { group: '揹包／安全格', label: '體積權重 (小/中/大)', value: `${Math.round(cfg.sizeWeightSmall * 100)}% (2/格) / ${Math.round(cfg.sizeWeightMedium * 100)}% (1/格) / ${Math.round(cfg.sizeWeightLarge * 100)}% (佔2格)` },
    { group: '有限備彈', label: '出門初始備彈', value: `步槍 ${cfg.startingRifleReserve} 發 ＋ 霰彈 ${cfg.startingShotgunReserve} 發` },
    { group: '成品三選一', label: '換彈藥包 / 回血包 / 爐火 Lv2', value: `1 成品→步+${cfg.exchangeAmmoRifleGain}/霰+${cfg.exchangeAmmoShotgunGain}｜1 成品→+${cfg.medkitHealHp}HP｜芯×${cfg.furnaceUpgradeNeedHeatExchanger}+錠×${cfg.furnaceUpgradeNeedAlloyIngot}` },
    { group: '基地信標加成', label: '雷達半徑 / 寒潮減免（純加成）', value: `基礎 ${cfg.radarBaseRangePx}px（信標+${cfg.radarBeaconMaxBonusPx} / 成品+${cfg.radarProductMaxBonusPx}）｜最高抗寒 -${Math.round(cfg.beaconMaxColdMitigationPct * 100)}%` },
    {
      group: '氛圍層開關 (v1.0)',
      label: '暗角 / 寒潮霧 / 爐火暖光 / 信標光圈',
      value: `${cfg.enableVignette ? '開' : '關'} / ${cfg.enableColdFrontFog ? '開' : '關'} / ${cfg.enableFurnaceGlow ? '開' : '關'} / ${cfg.enableBeaconAura ? '開' : '關'}`,
    },
  ];
}

