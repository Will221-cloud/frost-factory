/**
 * Centralized parameter table for Snow Train Prototype Pack #1 (`?mode=3d`).
 * Strictly isolated from `?mode=slice` / `?mode=a` / `?mode=b` (`src/slice/config.ts` is NEVER imported).
 * Coordinate convention: Three.js standard Y-Up (XZ ground plane, +Y up, bases seated at Y = 0).
 * Live console tuning: `window.snowTrain.set('fogDensity', 0.04)` or `window.snowTrain.config`.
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
  freezeRateBase: number;       // temp loss / sec right outside light pool
  freezeRatePerMeter: number;   // extra temp loss / sec per meter away from pool edge
  thawRatePerSec: number;       // temp recovery / sec inside train warm light pool

  // Storm Countdown & Launch
  stormDurationSec: number;     // 180s stop timer
  fuelExtendSec: number;        // +30s per burned fuel (key B)
  meltMaterialsRequired: number;// 3 track-melt materials needed to launch
  launchFadeSec: number;        // 1.5s fade to settlement screen

  // Frozen Ice Beasts (2 dormant ice statues, wake on heat source)
  beastMaxHp: number;
  beastSpeed: number;
  beastDamage: number;
  beastAttackCooldownSec: number;
  beastWakeLightDist: number;     // wake distance when flashlight illuminates beast
  beastWakeGunshotDist: number;   // wake distance when player fires weapon
  beastWakeProximityDist: number; // close-proximity stealth wake distance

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

  beastMaxHp: 140,
  beastSpeed: 4.3,
  beastDamage: 22,
  beastAttackCooldownSec: 1.0,
  beastWakeLightDist: 14.5,
  beastWakeGunshotDist: 16.0,
  beastWakeProximityDist: 4.2,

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
  category: '光池與氛圍' | '手電筒' | '體溫凍格與倒數' | '冰封異獸' | '角色與射擊' | '相機與介面';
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
    note: '安全島邊界：範圍內回溫解凍、異獸止步',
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
    note: '按 F 開關；開燈照亮黑暗但吸引異獸',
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
    note: '開燈時可視距離與偵測貨箱距離',
  },
  {
    key: 'stealthLightIntensity',
    category: '手電筒',
    label: '關燈腳下微光強度',
    unit: 'cd',
    kind: 'number',
    min: 1,
    max: 14,
    step: 0.5,
    note: '關燈潛行時僅供辨識腳邊的微弱光暈',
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
    key: 'thawRatePerSec',
    category: '體溫凍格與倒數',
    label: '光池解凍速率',
    unit: '/s',
    kind: 'number',
    min: 8,
    max: 60,
    step: 2,
    note: '回到列車暖橙光池後的回溫與解凍速度',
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
    note: '預設 180 秒；歸零前需集滿 3 份融軌材料回車發車',
  },
  {
    key: 'fuelExtendSec',
    category: '體溫凍格與倒數',
    label: '燒燃料延長秒數',
    unit: '秒',
    kind: 'number',
    min: 10,
    max: 90,
    step: 5,
    note: '按 B 消耗 1 份未結凍燃料延後風暴',
  },
  {
    key: 'beastMaxHp',
    category: '冰封異獸',
    label: '異獸熱核血量',
    unit: 'HP',
    kind: 'number',
    min: 50,
    max: 300,
    step: 10,
    note: '僅命中外露紅色熱核弱點才扣血',
  },
  {
    key: 'beastSpeed',
    category: '冰封異獸',
    label: '異獸追擊移速',
    unit: 'm/s',
    kind: 'number',
    min: 2.0,
    max: 7.5,
    step: 0.2,
    note: '被熱源喚醒後的追擊速度',
  },
  {
    key: 'beastWakeLightDist',
    category: '冰封異獸',
    label: '手電筒喚醒距離',
    unit: 'm',
    kind: 'number',
    min: 6,
    max: 24,
    step: 0.5,
    note: '開燈照射到冰雕異獸時的喚醒距離',
  },
  {
    key: 'beastWakeProximityDist',
    category: '冰封異獸',
    label: '關燈潛行驚動距離',
    unit: 'm',
    kind: 'number',
    min: 2,
    max: 9,
    step: 0.3,
    note: '關燈潛行時過於貼近仍會驚醒異獸',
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
    note: '子彈命中紅色熱核球傷害（冰殼命中一律彈開）',
  },
  {
    key: 'fireRatePerSec',
    category: '角色與射擊',
    label: '步槍射速',
    unit: '發/s',
    kind: 'number',
    min: 3,
    max: 14,
    step: 0.5,
    note: '左鍵連發射速',
  },
  {
    key: 'reloadTimeSec',
    category: '角色與射擊',
    label: '換彈時間',
    unit: '秒',
    kind: 'number',
    min: 0.6,
    max: 3.0,
    step: 0.1,
    note: '按 R 換彈，準星外圈顯示進度環',
  },
  {
    key: 'shadowMapSize',
    category: '相機與介面',
    label: '陰影貼圖解析度',
    unit: '',
    kind: 'select',
    options: [512, 1024, 2048],
    note: '預設 1024 兼顧陰影銳利與 60 FPS',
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
