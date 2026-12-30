/**
 * Standalone centralized parameter table for Three.js `?mode=3d` visual & combat-feel prototype.
 * Strictly isolated: NEVER imports `src/slice/config.ts` or any Prototype A/B modules.
 * Coordinate convention: Three.js standard Y-Up (XZ ground plane, +Y up, base seated at Y = 0).
 */

export type ShadowMapSizeOption = 512 | 1024 | 2048;

export interface Prototype3DConfig {
  // Camera
  cameraTiltDeg: number;
  cameraZoomDefault: number;
  cameraZoomMin: number;
  cameraZoomMax: number;
  cameraFollowLerp: number;

  // Lighting & Shadows
  shadowMapSize: ShadowMapSizeOption;
  dirLightIntensity: number;
  furnaceLightIntensity: number;
  furnaceFlickerAmp: number;
  furnaceLightDistance: number;

  // Atmosphere
  fogDensity: number;
  snowEnabled: boolean;
  snowCount: number;

  // Vision Cone
  visionAngleDeg: number;
  visionRadius: number;
  visionDimAlpha: number;

  // Player & Combat Feel
  playerSpeed: number;
  fireRatePerSec: number;
  magazineSize: number;
  reloadTimeSec: number;
  bulletDamage: number;
  crawlerMaxHp: number;
  crawlerSpeed: number;
  crawlerAggroRadius: number;

  // HUD / Debug
  showStatsHud: boolean;
  showGridDefault: boolean;
}

export const DEFAULT_3D_CONFIG: Prototype3DConfig = {
  cameraTiltDeg: 45,
  cameraZoomDefault: 1.0,
  cameraZoomMin: 0.65,
  cameraZoomMax: 1.85,
  cameraFollowLerp: 6.5,

  shadowMapSize: 1024,
  dirLightIntensity: 1.5,
  furnaceLightIntensity: 36,
  furnaceFlickerAmp: 0.16,
  furnaceLightDistance: 17,

  fogDensity: 0.014,
  snowEnabled: true,
  snowCount: 140,

  visionAngleDeg: 68,
  visionRadius: 11.5,
  visionDimAlpha: 0.24,

  playerSpeed: 6.2,
  fireRatePerSec: 7.5,
  magazineSize: 24,
  reloadTimeSec: 1.5,
  bulletDamage: 24,
  crawlerMaxHp: 90,
  crawlerSpeed: 2.8,
  crawlerAggroRadius: 8.5,

  showStatsHud: true,
  showGridDefault: false,
};

export function clone3DConfig(src: Prototype3DConfig = DEFAULT_3D_CONFIG): Prototype3DConfig {
  return { ...src };
}

export interface Param3DRow {
  key: keyof Prototype3DConfig;
  category: '相機與陰影' | '爐火與氛圍' | '視野錐' | '角色與射擊手感' | '介面顯示';
  label: string;
  unit: string;
  kind: 'number' | 'boolean' | 'select';
  min?: number;
  max?: number;
  step?: number;
  options?: number[];
  note: string;
}

export const PARAM_3D_ROWS: Param3DRow[] = [
  {
    key: 'cameraTiltDeg',
    category: '相機與陰影',
    label: '正交相機俯角',
    unit: '°',
    kind: 'number',
    min: 30,
    max: 65,
    step: 1,
    note: '45° 為等角微縮沙盤俯視基準',
  },
  {
    key: 'cameraZoomMin',
    category: '相機與陰影',
    label: '滾輪縮放最小值',
    unit: '×',
    kind: 'number',
    min: 0.4,
    max: 1.0,
    step: 0.05,
    note: '往外拉遠的最大視野下限',
  },
  {
    key: 'cameraZoomMax',
    category: '相機與陰影',
    label: '滾輪縮放最大值',
    unit: '×',
    kind: 'number',
    min: 1.2,
    max: 2.6,
    step: 0.05,
    note: '拉近欣賞積木細節上限',
  },
  {
    key: 'shadowMapSize',
    category: '相機與陰影',
    label: '陰影貼圖解析度',
    unit: 'px',
    kind: 'select',
    options: [512, 1024, 2048],
    note: '預設 1024 兼顧陰影銳利度與手機效能',
  },
  {
    key: 'furnaceLightIntensity',
    category: '爐火與氛圍',
    label: '爐火暖橘光強度',
    unit: 'cd',
    kind: 'number',
    min: 10,
    max: 110,
    step: 2,
    note: '隨距離平方衰減照亮周圍地磚與機台',
  },
  {
    key: 'furnaceFlickerAmp',
    category: '爐火與氛圍',
    label: '爐火呼吸閃爍幅度',
    unit: '倍',
    kind: 'number',
    min: 0,
    max: 0.45,
    step: 0.02,
    note: '爐火暖光的有機呼吸波動幅度',
  },
  {
    key: 'fogDensity',
    category: '爐火與氛圍',
    label: '場景霧濃度',
    unit: '',
    kind: 'number',
    min: 0,
    max: 0.05,
    step: 0.002,
    note: '冷藍灰地下掩體的距離霧化氛圍',
  },
  {
    key: 'snowEnabled',
    category: '爐火與氛圍',
    label: '飄雪粒子開關',
    unit: '',
    kind: 'boolean',
    note: '開啟或關閉緩慢斜飛的少量飄雪粒子',
  },
  {
    key: 'visionAngleDeg',
    category: '視野錐',
    label: '扇形視野錐張角',
    unit: '°',
    kind: 'number',
    min: 30,
    max: 130,
    step: 2,
    note: '跟隨角色瞄準方向旋轉的扇形可視角',
  },
  {
    key: 'visionRadius',
    category: '視野錐',
    label: '視野錐半徑',
    unit: 'm',
    kind: 'number',
    min: 5,
    max: 20,
    step: 0.5,
    note: '視野錐向前延伸距離（世界公尺）',
  },
  {
    key: 'visionDimAlpha',
    category: '視野錐',
    label: '視野外壓暗強度',
    unit: '',
    kind: 'number',
    min: 0,
    max: 0.65,
    step: 0.02,
    note: '角色扇形視野以外的環境壓暗程度',
  },
  {
    key: 'playerSpeed',
    category: '角色與射擊手感',
    label: '角色移動速度',
    unit: 'm/s',
    kind: 'number',
    min: 3,
    max: 12,
    step: 0.2,
    note: 'WASD 等角方向移動速率',
  },
  {
    key: 'fireRatePerSec',
    category: '角色與射擊手感',
    label: '射速',
    unit: '發/s',
    kind: 'number',
    min: 2,
    max: 15,
    step: 0.5,
    note: '左鍵連發射擊速率',
  },
  {
    key: 'magazineSize',
    category: '角色與射擊手感',
    label: '彈匣容量',
    unit: '發',
    kind: 'number',
    min: 6,
    max: 60,
    step: 1,
    note: '單彈匣發數（顯示於準星旁）',
  },
  {
    key: 'reloadTimeSec',
    category: '角色與射擊手感',
    label: '換彈時間',
    unit: 's',
    kind: 'number',
    min: 0.5,
    max: 4,
    step: 0.1,
    note: '按 R 換彈時的圓圈進度條時長',
  },
  {
    key: 'showStatsHud',
    category: '介面顯示',
    label: '左上 FPS 與物件數',
    unit: '',
    kind: 'boolean',
    note: '顯示即時 FPS、場景物件數與面數驗證資訊',
  },
];
