/**
 * Centralized parameter table for Snow Train Prototype Pack #3 (`?mode=3d`).
 * Covers 3A (Icon HUD / Frost Border / Hold-0.5s / Auto-Hide Hints),
 * 3B (Frost Moths / Flanking Frost Wolves + Scent Mask / Vision-Frozen Stalker),
 * and 3C (45° Cutaway Train Interior / Front-Mid-Rear Zone Bonuses / Manual Turret & Searchlight).
 * Strictly isolated from `?mode=slice` / `?mode=a` / `?mode=b`.
 */

export type ShadowMapSizeOption = 512 | 1024 | 2048;

export interface SnowTrainConfig {
  // Camera & Shadows (4B: pulled back 10-15% exterior, spacious decoupled interior, interact micro zoom-in)
  cameraTiltDeg: number;
  cameraZoomDefault: number;
  cameraZoomInterior: number;
  cameraZoomInteractBoost: number;
  cameraZoomMin: number;
  cameraZoomMax: number;
  cameraFollowLerp: number;
  shadowMapSize: ShadowMapSizeOption;

  // Train Safe Light Pool & Atmosphere Darkness
  fogDensity: number;
  ambientIntensity: number;
  dirLightIntensity: number;
  lightPoolRadius: number;
  lightIntensity: number;
  snowEnabled: boolean;
  snowCount: number;

  // Flashlight SpotLight (THE vision cone — no 2D fan overlay)
  flashlightIntensity: number;
  flashlightAngleDeg: number;
  flashlightPenumbra: number;
  flashlightDistance: number;
  stealthLightIntensity: number;
  stealthLightRadius: number;

  // 3A UI / Hold / Hint Proficiency
  holdConfirmMs: number;
  hintAutoHideUses: number;

  // Temperature & Back-to-Front Backpack Freezing
  backpackSlots: number;
  freezeRateBase: number;
  freezeRatePerMeter: number;
  thawRatePerSec: number;

  // Storm Countdown & Launch
  stormDurationSec: number;
  fuelExtendSec: number;
  meltMaterialsRequired: number;
  launchFadeSec: number;

  // 2A: Frozen Ice Beasts
  beastMaxHp: number;
  beastSpeed: number;
  beastDamage: number;
  beastMeleeWindupSec: number;
  beastAttackCooldownSec: number;
  beastWakeLightDist: number;
  beastWakeGunshotDist: number;
  beastWakeProximityDist: number;
  beastEyeEnrageSec: number;
  beastChargeWindupSec: number;
  beastChargeSpeed: number;
  beastChargeTurnRate: number;
  beastChargeMaxSec: number;
  beastChargeDamage: number;
  beastStunDurationSec: number;
  beastChargeCooldownSec: number;
  beastOverheatDamageMul: number;

  // 3B: Ecological Duo — Flanking Frost Wolves + Scent Mask, Vision-Frozen Stalker (Moths removed in Pack 6)
  wolfCount: number;
  wolfMaxHp: number;
  wolfSpeed: number;
  wolfDamage: number;
  wolfFlankRadius: number;
  scentMaskDurationSec: number;
  processScentSec: number;
  stalkerMaxHp: number;
  stalkerRushSpeed: number;
  stalkerWarnDist: number;
  stalkerPounceRange: number;
  stalkerPounceWindupSec: number;
  stalkerDamage: number;

  // 2B + 3C: Interior Slots, Zone Bonuses, Manual Turret & Searchlight, Thermal Pool
  thawOrganSec: number;
  processAmmoSec: number;
  processFuelSec: number;
  turretFireRatePerSec: number;
  turretRange: number;
  turretDamage: number;
  turretMagSize: number;
  turretReloadSec: number;
  turretStartAmmo: number;
  searchlightIntensity: number;
  searchlightDistance: number;
  flameDamage: number;
  flameRange: number;
  flameConeDeg: number;
  heatBaseEngine: number;
  heatPerMachine: number;
  heatRiseRate: number;
  heatPassiveCoolRate: number;
  engineOffCoolRate: number;
  heatWarnThreshold: number;
  heatDangerThreshold: number;
  siegeSwarmerCount: number;
  swarmerMaxHp: number;
  swarmerSpeed: number;
  swarmerDamage: number;

  // Player & Realistic Manual Gunplay
  playerSpeed: number;
  playerInteriorSpeed: number;
  playerMaxHp: number;
  safePoolHealPerSec: number;
  fireRatePerSec: number;
  magazineSize: number;
  startingReserveAmmo: number;
  ammoPackAmount: number;
  reloadTimeSec: number;
  weakspotDamage: number;
  rifleRecoilKick: number;

  // 5A & 5B + Pack 6: Turret Smoothing, Hit Feel, Protection Zone A+B, Stamina/Dodge/Melee, Sound/Suppressor, Gibs
  turretDeadzoneMeters: number;
  turretMaxAngSpeed: number;
  turretSmoothLerp: number;
  screenShakeEnabled: boolean;
  hitStaggerSec: number;
  headshotDamageMul: number;
  enemyStuckSec: number;
  safePoolShockDrain: number;
  poolRadiusMin: number;
  poolHeatRadiusScale: number;
  poolBurnDps: number;
  poolRepelSpeed: number;
  searchlightExpandMeters: number;
  searchlightSpeedMul: number;
  searchlightSweepSpeed: number;
  searchlightSweepArcDeg: number;
  playerMaxStamina: number;
  staminaRegenPerSec: number;
  dodgeCost: number;
  dodgeDurationSec: number;
  dodgeIFrameSec: number;
  dodgeCooldownSec: number;
  dodgeSpeedMul: number;
  meleeCost: number;
  meleeDamage: number;
  meleeBackstabMul: number;
  meleeRange: number;
  meleeCooldownSec: number;
  gunshotSoundRadius: number;
  suppressedSoundRadius: number;
  footstepSoundRadius: number;
  meleeSoundRadius: number;
  gibPoolMax: number;
  bloodDecalPoolMax: number;

  // Pack 7: Anti-Hug Ring, Searchlight Overload, Lost Pack, Zone Risk & New Enemies
  antiHugMeters: number;
  antiHugMeleeSlowMul: number;
  searchlightOverloadSec: number;
  searchlightOverloadCooldownSec: number;
  searchlightOverloadHeatCost: number;
  lostPackMaxCount: number;
  lostPackThawSec: number;
  lostPackCarrySpeedMul: number;
  lostPackOverloadPauseSec: number;
  safePocketSlots: number;
  lowHeatRiskThreshold: number;
  parasiteDrainPerSec: number;
  bomberHeatBurst: number;
  bomberHeatDrain: number;

  // HUD
  showStatsHud: boolean;
}

export const DEFAULT_SNOW_TRAIN_CONFIG: SnowTrainConfig = {
  cameraTiltDeg: 45,
  cameraZoomDefault: 0.78,
  cameraZoomInterior: 1.02,
  cameraZoomInteractBoost: 0.14,
  cameraZoomMin: 0.56,
  cameraZoomMax: 1.9,
  cameraFollowLerp: 6.8,
  shadowMapSize: 1024,

  fogDensity: 0.014,
  ambientIntensity: 1.5,
  dirLightIntensity: 1.15,
  lightPoolRadius: 9.5,
  lightIntensity: 34,
  snowEnabled: true,
  snowCount: 160,

  flashlightIntensity: 58,
  flashlightAngleDeg: 35,
  flashlightPenumbra: 0.46,
  flashlightDistance: 20,
  stealthLightIntensity: 4.5,
  stealthLightRadius: 3.4,

  holdConfirmMs: 500,
  hintAutoHideUses: 3,

  backpackSlots: 8,
  freezeRateBase: 0.12,
  freezeRatePerMeter: 0.004,
  thawRatePerSec: 26,

  stormDurationSec: 600,
  fuelExtendSec: 30,
  meltMaterialsRequired: 3,
  launchFadeSec: 1.5,

  // 2A Beasts
  beastMaxHp: 140,
  beastSpeed: 4.0,
  beastDamage: 22,
  beastMeleeWindupSec: 0.5,
  beastAttackCooldownSec: 1.25,
  beastWakeLightDist: 14.5,
  beastWakeGunshotDist: 16.0,
  beastWakeProximityDist: 4.2,
  beastEyeEnrageSec: 0.35,
  beastChargeWindupSec: 0.58,
  beastChargeSpeed: 11.8,
  beastChargeTurnRate: 0.36,
  beastChargeMaxSec: 1.65,
  beastChargeDamage: 28,
  beastStunDurationSec: 1.85,
  beastChargeCooldownSec: 4.2,
  beastOverheatDamageMul: 1.4,

  // 3B Ecology (Moths removed in Pack 6)
  wolfCount: 3,
  wolfMaxHp: 56,
  wolfSpeed: 5.2,
  wolfDamage: 14,
  wolfFlankRadius: 4.6,
  scentMaskDurationSec: 14.0,
  processScentSec: 5.0,
  stalkerMaxHp: 115,
  stalkerRushSpeed: 8.4,
  stalkerWarnDist: 9.0,
  stalkerPounceRange: 2.15,
  stalkerPounceWindupSec: 0.5,
  stalkerDamage: 30,

  // 2B + 3C Interior & Thermal
  thawOrganSec: 8.0,
  processAmmoSec: 6.0,
  processFuelSec: 7.0,
  turretFireRatePerSec: 4.2,
  turretRange: 22.0,
  turretDamage: 28,
  turretMagSize: 18,
  turretReloadSec: 1.8,
  turretStartAmmo: 36,
  searchlightIntensity: 145,
  searchlightDistance: 26,
  flameDamage: 28,
  flameRange: 9.2,
  flameConeDeg: 34,
  heatBaseEngine: 22,
  heatPerMachine: 26,
  heatRiseRate: 9.5,
  heatPassiveCoolRate: 5.5,
  engineOffCoolRate: 18.0,
  heatWarnThreshold: 50,
  heatDangerThreshold: 80,
  siegeSwarmerCount: 8,
  swarmerMaxHp: 42,
  swarmerSpeed: 5.1,
  swarmerDamage: 10,

  playerSpeed: 6.4,
  playerInteriorSpeed: 4.8,
  playerMaxHp: 100,
  safePoolHealPerSec: 14,
  fireRatePerSec: 7.5,
  magazineSize: 24,
  startingReserveAmmo: 48,
  ammoPackAmount: 24,
  reloadTimeSec: 1.5,
  weakspotDamage: 35,
  rifleRecoilKick: 0.22,

  // 5A & 5B + Pack 6
  turretDeadzoneMeters: 1.5,
  turretMaxAngSpeed: 4.0,
  turretSmoothLerp: 9.0,
  screenShakeEnabled: true,
  hitStaggerSec: 0.16,
  headshotDamageMul: 1.8,
  enemyStuckSec: 1.5,
  safePoolShockDrain: 12,
  poolRadiusMin: 6.2,
  poolHeatRadiusScale: 0.08,
  poolBurnDps: 0,
  poolRepelSpeed: 0,
  searchlightExpandMeters: 2.2,
  searchlightSpeedMul: 0.65,
  searchlightSweepSpeed: 0.62,
  searchlightSweepArcDeg: 62,
  playerMaxStamina: 100,
  staminaRegenPerSec: 22,
  dodgeCost: 28,
  dodgeDurationSec: 0.36,
  dodgeIFrameSec: 0.28,
  dodgeCooldownSec: 0.9,
  dodgeSpeedMul: 2.35,
  meleeCost: 22,
  meleeDamage: 42,
  meleeBackstabMul: 2.8,
  meleeRange: 2.65,
  meleeCooldownSec: 0.48,
  gunshotSoundRadius: 16.5,
  suppressedSoundRadius: 7.2,
  footstepSoundRadius: 4.6,
  meleeSoundRadius: 1.8,
  gibPoolMax: 24,
  bloodDecalPoolMax: 32,

  // Pack 7
  antiHugMeters: 1.8,
  antiHugMeleeSlowMul: 0.55,
  searchlightOverloadSec: 8.0,
  searchlightOverloadCooldownSec: 16.0,
  searchlightOverloadHeatCost: 15,
  lostPackMaxCount: 2,
  lostPackThawSec: 3.2,
  lostPackCarrySpeedMul: 0.66,
  lostPackOverloadPauseSec: 45.0,
  safePocketSlots: 2,
  lowHeatRiskThreshold: 22, // Safe at idle. Cooling below engine baseline raises the threat.
  parasiteDrainPerSec: 5.5,
  bomberHeatBurst: 18,
  bomberHeatDrain: 32,

  showStatsHud: false,
};

export function cloneSnowTrainConfig(src: SnowTrainConfig = DEFAULT_SNOW_TRAIN_CONFIG): SnowTrainConfig {
  return { ...src };
}

export interface SnowTrainParamRow {
  key: keyof SnowTrainConfig;
  category: '光池與氛圍' | '手電筒與生態' | '體溫與倒數' | '車廂與熱能池' | '射擊與相機';
  label: string;
  unit: string;
  kind: 'number' | 'boolean' | 'select';
  min?: number;
  max?: number;
  step?: number;
  options?: number[];
  note: string;
}

export const SNOW_TRAIN_PARAM_ROWS: SnowTrainParamRow[] = [
  { key: 'antiHugMeters', category: '光池與氛圍', label: '貼身防貼臉圈', unit: 'm', kind: 'number', min: 0.8, max: 3.5, step: 0.1, note: '1–2 步緊貼車體防貼臉（不燒怪）' },
  { key: 'antiHugMeleeSlowMul', category: '光池與氛圍', label: '貼身攻速減緩', unit: '×', kind: 'number', min: 0.3, max: 1.0, step: 0.05, note: '怪靠近車體貼身攻擊變慢' },
  { key: 'searchlightSpeedMul', category: '光池與氛圍', label: '探照燈下敵人移速', unit: '×', kind: 'number', min: 0.4, max: 0.95, step: 0.05, note: '過載時減速更強，守屍怪有抗性' },
  { key: 'searchlightOverloadSec', category: '光池與氛圍', label: '探照燈過載秒數', unit: 's', kind: 'number', min: 4, max: 16, step: 1, note: '照包暫停守屍/埋雪 45s、照出黑區弱點' },
  { key: 'lightIntensity', category: '光池與氛圍', label: '暖光強度', unit: 'cd', kind: 'number', min: 20, max: 140, step: 2, note: '列車光池亮度' },
  { key: 'fogDensity', category: '光池與氛圍', label: '暗霧濃度', unit: '', kind: 'number', min: 0.005, max: 0.06, step: 0.002, note: '光池外壓迫感' },
  { key: 'snowEnabled', category: '光池與氛圍', label: '飄雪粒子', unit: '', kind: 'boolean', note: '效能開關' },
  { key: 'flashlightIntensity', category: '手電筒與生態', label: '手電筒強度', unit: 'cd', kind: 'number', min: 30, max: 180, step: 5, note: 'SpotLight 光錐' },
  { key: 'flashlightAngleDeg', category: '手電筒與生態', label: '光錐張角', unit: '°', kind: 'number', min: 18, max: 60, step: 2, note: '照到追獵者即凍結' },
  { key: 'wolfSpeed', category: '手電筒與生態', label: '冰原狼移速', unit: 'm/s', kind: 'number', min: 3, max: 8, step: 0.2, note: '紅區包抄側翼＋守屍' },
  { key: 'parasiteDrainPerSec', category: '手電筒與生態', label: '寄生蚤吸熱速率', unit: '/s', kind: 'number', min: 2, max: 15, step: 0.5, note: '附著吸熱，探照燈烤除' },
  { key: 'bomberHeatDrain', category: '手電筒與生態', label: '自爆獸抽熱量', unit: '', kind: 'number', min: 10, max: 60, step: 2, note: '死時爆熱後吸乾區域熱量，打膝蓋癱瘓' },
  { key: 'stalkerRushSpeed', category: '手電筒與生態', label: '追獵者背襲移速', unit: 'm/s', kind: 'number', min: 4, max: 12, step: 0.2, note: '背對/關燈高速逼近' },
  { key: 'lostPackThawSec', category: '體溫與倒數', label: '遺落包融冰引導', unit: 's', kind: 'number', min: 1.5, max: 6.0, step: 0.2, note: '引導期間不可移動或攻擊' },
  { key: 'lostPackOverloadPauseSec', category: '體溫與倒數', label: '過載照包暫停窗', unit: 's', kind: 'number', min: 15, max: 60, step: 5, note: '暫停守屍與埋雪模糊（預設 45s）' },
  { key: 'freezeRateBase', category: '體溫與倒數', label: '基礎降溫', unit: '/s', kind: 'number', min: 0.02, max: 8, step: 0.02, note: '體溫邊框結霜與凍格' },
  { key: 'stormDurationSec', category: '體溫與倒數', label: '風暴倒數', unit: 's', kind: 'number', min: 60, max: 900, step: 10, note: '預設 600s' },
  { key: 'lowHeatRiskThreshold', category: '車廂與熱能池', label: '低熱升危閾值', unit: '', kind: 'number', min: 10, max: 45, step: 1, note: '低於此值周邊分區風險 +1 級' },
  { key: 'heatPerMachine', category: '車廂與熱能池', label: '單機熱能負載', unit: '', kind: 'number', min: 10, max: 45, step: 2, note: '機台熱能增量' },
  { key: 'heatDangerThreshold', category: '車廂與熱能池', label: '危險圍城閾值', unit: '', kind: 'number', min: 60, max: 95, step: 5, note: '冒黑煙＋紅警＋圍城' },
  { key: 'siegeSwarmerCount', category: '車廂與熱能池', label: '圍城小怪數', unit: '隻', kind: 'number', min: 6, max: 10, step: 1, note: '優先圍攻後區車廂' },
  { key: 'engineOffCoolRate', category: '車廂與熱能池', label: '熄爐降熱', unit: '/s', kind: 'number', min: 8, max: 35, step: 1, note: '切引擎降溫速率' },
  { key: 'turretDamage', category: '車廂與熱能池', label: '手動炮塔傷害', unit: 'HP', kind: 'number', min: 12, max: 60, step: 2, note: '後區放對 +35%' },
  { key: 'turretDeadzoneMeters', category: '射擊與相機', label: '炮塔近距死區', unit: 'm', kind: 'number', min: 0.5, max: 3.5, step: 0.25, note: '死區內停止追蹤防晃動' },
  { key: 'weakspotDamage', category: '射擊與相機', label: '弱點基礎傷害', unit: 'HP', kind: 'number', min: 15, max: 80, step: 5, note: '爆頭再 ×1.8' },
  { key: 'rifleRecoilKick', category: '射擊與相機', label: '射擊後座力', unit: '', kind: 'number', min: 0.05, max: 0.5, step: 0.02, note: '真實鏡頭與槍口後座' },
  { key: 'screenShakeEnabled', category: '射擊與相機', label: '命中微震屏', unit: '', kind: 'boolean', note: '打擊感震屏開關（可關）' },
  { key: 'shadowMapSize', category: '射擊與相機', label: '陰影解析度', unit: '', kind: 'select', options: [512, 1024, 2048], note: '預設 1024 兼顧 60FPS' },
  { key: 'showStatsHud', category: '射擊與相機', label: '左上效能統計', unit: '', kind: 'boolean', note: 'FPS／物件／面數' },
];
