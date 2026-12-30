/**
 * Centralized parameter table for Snow Train Prototype Pack #2 (`?mode=3d`).
 * Strictly isolated from `?mode=slice` / `?mode=a` / `?mode=b` (`src/slice/config.ts` is NEVER imported).
 * Coordinate convention: Three.js standard Y-Up (XZ ground plane, +Y up, bases seated at Y = 0).
 * Live console tuning: `window.snowTrain.set('fogDensity', 0.03)` or `window.snowTrain.config`.
 */

export type ShadowMapSizeOption = 512 | 1024 | 2048;

export interface SnowTrainConfig {
  // Camera & Shadows
  cameraTiltDeg: number;
  cameraZoomDefault: number;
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

  // 2A: Frozen Ice Beasts — Enrage Charge, Wall-Stun & Melee Telegraph
  beastMaxHp: number;
  beastSpeed: number;
  beastDamage: number;
  beastMeleeWindupSec: number;
  beastAttackCooldownSec: number;
  beastWakeLightDist: number;
  beastWakeGunshotDist: number;
  beastWakeProximityDist: number;
  beastEyeEnrageSec: number;       // seconds of flashlight-on-eyes to trigger charge
  beastChargeWindupSec: number;    // roaring telegraph before straight charge
  beastChargeSpeed: number;        // fast straight bull-rush speed
  beastChargeTurnRate: number;     // very slow turning rad/s during charge
  beastChargeMaxSec: number;       // max straight rush duration
  beastChargeDamage: number;       // impact damage if charge hits player
  beastStunDurationSec: number;    // 1.5–2.0s wall/crate/train collision stun with overheated core
  beastChargeCooldownSec: number;  // cooldown between charges
  beastOverheatDamageMul: number;  // extra weakspot damage multiplier while stunned/overheated

  // 2B: Factory Carriages, Flamethrower & Thermal Pool
  thawOrganSec: number;
  processAmmoSec: number;
  processFuelSec: number;
  turretFireRatePerSec: number;
  turretRange: number;
  turretDamage: number;
  turretStartAmmo: number;
  turretReloadBatch: number;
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

  // Player & Gunplay
  playerSpeed: number;
  playerMaxHp: number;
  safePoolHealPerSec: number;
  fireRatePerSec: number;
  magazineSize: number;
  startingReserveAmmo: number;
  ammoPackAmount: number;
  reloadTimeSec: number;
  weakspotDamage: number;

  // HUD
  showStatsHud: boolean;
}

export const DEFAULT_SNOW_TRAIN_CONFIG: SnowTrainConfig = {
  cameraTiltDeg: 45,
  cameraZoomDefault: 0.96,
  cameraZoomMin: 0.62,
  cameraZoomMax: 1.75,
  cameraFollowLerp: 6.5,
  shadowMapSize: 1024,

  fogDensity: 0.026,
  ambientIntensity: 0.22,
  dirLightIntensity: 0.26,
  lightPoolRadius: 9.5,
  lightIntensity: 68,
  snowEnabled: true,
  snowCount: 180,

  flashlightIntensity: 95,
  flashlightAngleDeg: 34,
  flashlightPenumbra: 0.48,
  flashlightDistance: 20,
  stealthLightIntensity: 4.5,
  stealthLightRadius: 3.4,

  backpackSlots: 8,
  freezeRateBase: 2.2,
  freezeRatePerMeter: 0.36,
  thawRatePerSec: 26,

  stormDurationSec: 180,
  fuelExtendSec: 30,
  meltMaterialsRequired: 3,
  launchFadeSec: 1.5,

  // 2A Beast Attack & Charge-Stun Tuning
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

  // 2B Factory Carriages, Flamethrower & Thermal Pool Tuning
  thawOrganSec: 8.0,
  processAmmoSec: 6.0,
  processFuelSec: 7.0,
  turretFireRatePerSec: 3.2,
  turretRange: 17.5,
  turretDamage: 22,
  turretStartAmmo: 30,
  turretReloadBatch: 24,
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
  playerMaxHp: 100,
  safePoolHealPerSec: 14,
  fireRatePerSec: 7.5,
  magazineSize: 24,
  startingReserveAmmo: 48,
  ammoPackAmount: 24,
  reloadTimeSec: 1.5,
  weakspotDamage: 35,

  showStatsHud: true,
};

export function cloneSnowTrainConfig(src: SnowTrainConfig = DEFAULT_SNOW_TRAIN_CONFIG): SnowTrainConfig {
  return { ...src };
}

export interface SnowTrainParamRow {
  key: keyof SnowTrainConfig;
  category: '光池與氛圍' | '手電筒' | '體溫凍格與倒數' | '冰封異獸衝鋒' | '產線與熱能池' | '角色與射擊' | '相機與介面';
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
  {
    key: 'lightPoolRadius',
    category: '光池與氛圍',
    label: '列車暖光池半徑',
    unit: 'm',
    kind: 'number',
    min: 5,
    max: 16,
    step: 0.5,
    note: '安全島邊界：範圍內回溫解凍、一般異獸止步',
  },
  {
    key: 'lightIntensity',
    category: '光池與氛圍',
    label: '列車暖光強度',
    unit: 'cd',
    kind: 'number',
    min: 20,
    max: 140,
    step: 2,
    note: '車頭與車廂暖橙安全光池亮度',
  },
  {
    key: 'fogDensity',
    category: '光池與氛圍',
    label: '場景暗霧濃度',
    unit: '',
    kind: 'number',
    min: 0.005,
    max: 0.06,
    step: 0.002,
    note: '光池外黑暗與風雪能見度壓迫感',
  },
  {
    key: 'ambientIntensity',
    category: '光池與氛圍',
    label: '環境底光強度',
    unit: '',
    kind: 'number',
    min: 0.05,
    max: 0.8,
    step: 0.02,
    note: '低環境光突顯暖光池與手電筒反差',
  },
  {
    key: 'snowEnabled',
    category: '光池與氛圍',
    label: '飄雪粒子開關',
    unit: '',
    kind: 'boolean',
    note: '關閉可釋放低階裝置算繪效能',
  },
  {
    key: 'flashlightIntensity',
    category: '手電筒',
    label: '手電筒 SpotLight 強度',
    unit: 'cd',
    kind: 'number',
    min: 30,
    max: 180,
    step: 5,
    note: '按 F 開關；照到異獸眼睛會激怒衝鋒',
  },
  {
    key: 'flashlightAngleDeg',
    category: '手電筒',
    label: '手電筒光錐張角',
    unit: '°',
    kind: 'number',
    min: 18,
    max: 60,
    step: 2,
    note: 'SpotLight 光束張角即視野錐範圍',
  },
  {
    key: 'flashlightDistance',
    category: '手電筒',
    label: '手電筒照射距離',
    unit: 'm',
    kind: 'number',
    min: 10,
    max: 32,
    step: 1,
    note: '開燈時可視距離與激怒異獸距離',
  },
  {
    key: 'freezeRateBase',
    category: '體溫凍格與倒數',
    label: '基礎降溫速率',
    unit: '/s',
    kind: 'number',
    min: 0.5,
    max: 8,
    step: 0.2,
    note: '離開光池後的基礎體溫流失速度',
  },
  {
    key: 'freezeRatePerMeter',
    category: '體溫凍格與倒數',
    label: '距離加權降溫',
    unit: '/m·s',
    kind: 'number',
    min: 0.05,
    max: 1.5,
    step: 0.05,
    note: '離列車越遠降溫越快、背包由後往前結凍',
  },
  {
    key: 'stormDurationSec',
    category: '體溫凍格與倒數',
    label: '停站風暴倒數',
    unit: '秒',
    kind: 'number',
    min: 60,
    max: 360,
    step: 10,
    note: '預設 180 秒；按 B 燒燃料延後 +30 秒',
  },
  {
    key: 'beastMaxHp',
    category: '冰封異獸衝鋒',
    label: '異獸熱核血量',
    unit: 'HP',
    kind: 'number',
    min: 50,
    max: 300,
    step: 10,
    note: '僅命中外露紅色熱核弱點才扣血',
  },
  {
    key: 'beastChargeSpeed',
    category: '冰封異獸衝鋒',
    label: '直線衝鋒速度',
    unit: 'm/s',
    kind: 'number',
    min: 6,
    max: 18,
    step: 0.5,
    note: '手電筒照眼激怒後的直線衝鋒速率（轉向極慢）',
  },
  {
    key: 'beastStunDurationSec',
    category: '冰封異獸衝鋒',
    label: '撞牆硬直時間',
    unit: '秒',
    kind: 'number',
    min: 1.5,
    max: 2.5,
    step: 0.05,
    note: '撞牆／貨箱／列車硬直 1.5–2 秒，背部熱核過熱亮起',
  },
  {
    key: 'beastMeleeWindupSec',
    category: '冰封異獸衝鋒',
    label: '平時追擊前搖',
    unit: '秒',
    kind: 'number',
    min: 0.25,
    max: 1.0,
    step: 0.05,
    note: '平時貼身撲擊前搖，讓玩家有走位閃避空間',
  },
  {
    key: 'heatPerMachine',
    category: '產線與熱能池',
    label: '單機台熱能負載',
    unit: '',
    kind: 'number',
    min: 10,
    max: 45,
    step: 2,
    note: '解凍廂／加工廂／武裝廂每多開 1 台增加的熱能目標',
  },
  {
    key: 'heatDangerThreshold',
    category: '產線與熱能池',
    label: '熱能危險超載閾值',
    unit: '',
    kind: 'number',
    min: 60,
    max: 95,
    step: 5,
    note: '超過即冒黑煙並觸發趨熱小怪圍城',
  },
  {
    key: 'siegeSwarmerCount',
    category: '產線與熱能池',
    label: '超載圍城小怪數',
    unit: '隻',
    kind: 'number',
    min: 6,
    max: 10,
    step: 1,
    note: '沿用異獸模型 reskin（6–10 隻）',
  },
  {
    key: 'engineOffCoolRate',
    category: '產線與熱能池',
    label: '切引擎熄爐降熱',
    unit: '/s',
    kind: 'number',
    min: 8,
    max: 35,
    step: 1,
    note: '熄爐後快速降低總熱能解除危險區',
  },
  {
    key: 'playerSpeed',
    category: '角色與射擊',
    label: '角色移動速度',
    unit: 'm/s',
    kind: 'number',
    min: 3.5,
    max: 10,
    step: 0.2,
    note: 'WASD 等角移動速率',
  },
  {
    key: 'weakspotDamage',
    category: '角色與射擊',
    label: '熱核弱點傷害',
    unit: 'HP',
    kind: 'number',
    min: 15,
    max: 80,
    step: 5,
    note: '硬直過熱時再乘以過熱倍率',
  },
  {
    key: 'shadowMapSize',
    category: '相機與介面',
    label: '陰影貼圖解析度',
    unit: '',
    kind: 'select',
    options: [512, 1024, 2048],
    note: '預設 1024 兼顧陰影銳利與桌機 60 FPS',
  },
  {
    key: 'showStatsHud',
    category: '相機與介面',
    label: '顯示左上效能統計',
    unit: '',
    kind: 'boolean',
    note: '顯示 FPS、物件數與三角面',
  },
];
