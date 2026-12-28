/**
 * Centralized tunable parameter table for Prototype A v0.1 (單人射擊手感)
 * Source: 開工單 v0.2
 *
 * Every anchor AND every previously-unspecified gap parameter lives here.
 * Do NOT scatter hardcoded gameplay numbers inside PrototypeAScene.
 */

export type WeaponId = 'rifle' | 'shotgun';

export interface WeaponConfig {
  id: WeaponId;
  name: string;
  shortName: string;
  /** Spec anchor: total damage per shot (rifle=18, shotgun=96 across pellets) */
  totalDamage: number;
  pellets: number;
  /** Spec anchor: shots per second (rifle=7.0, shotgun=1.2) */
  fireRatePerSec: number;
  /** Spec anchor: magazine capacity (rifle=24, shotgun=6) */
  magSize: number;
  /** Rifle=1.6s (anchor); Shotgun=2.1s (gap initial value) */
  reloadSec: number;
  projectileSpeedPx: number;
  spreadDeg: number;
  rangePx: number;
  cameraKickPx: number;
  tracerColor: number;
}

export interface PrototypeAConfig {
  // Arena design resolution (Phaser Scale.FIT + CENTER_BOTH)
  arenaWidth: number;
  arenaHeight: number;
  wallThicknessPx: number;

  // Player (gap initial values — all tunable here)
  playerMaxHp: number;
  playerMoveSpeedPx: number;
  sprintSpeedMultiplier: number;
  playerRadiusPx: number;
  playerInvulnSec: number;

  // Weapons
  weapons: Record<WeaponId, WeaponConfig>;

  // Enemy 1: 近戰凍結爬行者 (Melee Frost Crawler)
  crawlerHp: number; // Spec anchor: 90 (5 rifle / 1 shotgun)
  crawlerMoveSpeedPx: number; // Gap initial value
  crawlerLungeSpeedPx: number; // Gap initial value
  crawlerDamage: number; // Gap initial value
  crawlerAttackRangePx: number; // Gap initial value
  crawlerAttackWindupSec: number; // Gap initial value
  crawlerAttackCooldownSec: number; // Gap initial value
  crawlerRadiusPx: number;

  // Enemy 2: 遠程冰霜射手 (Ranged Frost Shooter)
  shooterHp: number; // Spec anchor: 140 (8 rifle / 2 shotgun)
  shooterMoveSpeedPx: number; // Gap initial value
  shooterDamage: number; // Gap initial value
  shooterRangePx: number; // Gap initial value
  shooterPreferredRangePx: number; // Gap initial value
  shooterWindupSec: number; // Gap initial value
  shooterAttackCooldownSec: number; // Gap initial value
  shooterProjectileSpeedPx: number; // Gap initial value
  shooterRadiusPx: number;

  // Interactive Thermal Supply Crate (tests E / Interact button)
  supplyHealHp: number;
  supplyInteractRangePx: number;
  supplyCooldownSec: number;

  // Touch Dual-Stick Controls (CSS px & normalized thresholds)
  touchMoveMaxRadiusPx: number;
  touchSprintThreshold: number; // Spec anchor: > 0.92 (92%)
  touchAimMaxRadiusPx: number;
  touchAimDeadzone: number; // Spec anchor: 0.12 (12%)
}

export const DEFAULT_PROTOTYPE_A_CONFIG: PrototypeAConfig = {
  arenaWidth: 1280,
  arenaHeight: 720,
  wallThicknessPx: 28,

  // Player (Gap parameters — clearly marked in delivery table)
  playerMaxHp: 120,
  playerMoveSpeedPx: 250,
  sprintSpeedMultiplier: 1.55,
  playerRadiusPx: 18,
  playerInvulnSec: 0.35,

  weapons: {
    rifle: {
      id: 'rifle',
      name: '突擊步槍',
      shortName: '步槍',
      totalDamage: 18, // Anchor: 18 × 7/s, 24 mag, 1.6s reload
      pellets: 1,
      fireRatePerSec: 7.0,
      magSize: 24,
      reloadSec: 1.6,
      projectileSpeedPx: 1080,
      spreadDeg: 2.5,
      rangePx: 760,
      cameraKickPx: 2.2,
      tracerColor: 0xfbbf24,
    },
    shotgun: {
      id: 'shotgun',
      name: '霰彈槍',
      shortName: '霰彈',
      totalDamage: 96, // Anchor: 96 (8×12) × 1.2/s, 6 mag; reload 2.1s (gap)
      pellets: 8,
      fireRatePerSec: 1.2,
      magSize: 6,
      reloadSec: 2.1,
      projectileSpeedPx: 920,
      spreadDeg: 16,
      rangePx: 370,
      cameraKickPx: 7.5,
      tracerColor: 0xfb923c,
    },
  },

  // 近戰凍結爬行者
  crawlerHp: 90, // Anchor
  crawlerMoveSpeedPx: 195, // Gap
  crawlerLungeSpeedPx: 330, // Gap
  crawlerDamage: 22, // Gap
  crawlerAttackRangePx: 48, // Gap
  crawlerAttackWindupSec: 0.32, // Gap
  crawlerAttackCooldownSec: 0.95, // Gap
  crawlerRadiusPx: 17,

  // 遠程冰霜射手
  shooterHp: 140, // Anchor
  shooterMoveSpeedPx: 125, // Gap
  shooterDamage: 18, // Gap
  shooterRangePx: 490, // Gap
  shooterPreferredRangePx: 310, // Gap
  shooterWindupSec: 0.48, // Gap
  shooterAttackCooldownSec: 1.65, // Gap
  shooterProjectileSpeedPx: 450, // Gap
  shooterRadiusPx: 20,

  // Interactive Supply Crate
  supplyHealHp: 35,
  supplyInteractRangePx: 76,
  supplyCooldownSec: 16,

  // Dual-Stick Touch Parameters
  touchMoveMaxRadiusPx: 66,
  touchSprintThreshold: 0.92,
  touchAimMaxRadiusPx: 66,
  touchAimDeadzone: 0.12,
};

export interface WaveDefinition {
  waveNumber: number;
  crawlers: number;
  shooters: number;
}

/** Compact 3-wave combat run (~45–75s) designed for rapid feel iteration */
export const PROTOTYPE_A_WAVES: WaveDefinition[] = [
  { waveNumber: 1, crawlers: 3, shooters: 1 },
  { waveNumber: 2, crawlers: 4, shooters: 2 },
  { waveNumber: 3, crawlers: 5, shooters: 3 },
];

export interface CoverRect {
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

/** 1 small arena (1280×720) with tactical 3/4-view cover blocks */
export const ARENA_COVERS: CoverRect[] = [
  { x: 250, y: 170, w: 128, h: 64 },
  { x: 902, y: 170, w: 128, h: 64 },
  { x: 250, y: 486, w: 128, h: 64 },
  { x: 902, y: 486, w: 128, h: 64 },
  { x: 560, y: 205, w: 160, h: 46 },
  { x: 560, y: 469, w: 160, h: 46 },
  { x: 405, y: 315, w: 58, h: 90 },
  { x: 817, y: 315, w: 58, h: 90 },
];

export interface ParameterDocRow {
  group: string;
  key: string;
  label: string;
  value: string;
  source: '規格錨點' | '補齊初值';
}

export function getParameterTableRows(cfg: PrototypeAConfig): ParameterDocRow[] {
  return [
    { group: '玩家', key: 'playerMaxHp', label: '玩家最大 HP', value: `${cfg.playerMaxHp}`, source: '補齊初值' },
    { group: '玩家', key: 'playerMoveSpeedPx', label: '玩家基礎移速', value: `${cfg.playerMoveSpeedPx} px/s`, source: '補齊初值' },
    { group: '玩家', key: 'sprintSpeedMultiplier', label: '衝刺速度倍率', value: `${cfg.sprintSpeedMultiplier}× (${Math.round(cfg.playerMoveSpeedPx * cfg.sprintSpeedMultiplier)} px/s)`, source: '補齊初值' },
    { group: '玩家', key: 'playerInvulnSec', label: '受擊無敵幀', value: `${cfg.playerInvulnSec} s`, source: '補齊初值' },
    { group: '突擊步槍', key: 'weapons.rifle.totalDamage', label: '步槍單發傷害', value: `${cfg.weapons.rifle.totalDamage}`, source: '規格錨點' },
    { group: '突擊步槍', key: 'weapons.rifle.fireRatePerSec', label: '步槍射速', value: `${cfg.weapons.rifle.fireRatePerSec} 發/秒`, source: '規格錨點' },
    { group: '突擊步槍', key: 'weapons.rifle.magSize', label: '步槍彈匣', value: `${cfg.weapons.rifle.magSize} 發`, source: '規格錨點' },
    { group: '突擊步槍', key: 'weapons.rifle.reloadSec', label: '步槍換彈時間', value: `${cfg.weapons.rifle.reloadSec} s`, source: '規格錨點' },
    { group: '突擊步槍', key: 'weapons.rifle.rangePx', label: '步槍射程 / 彈速', value: `${cfg.weapons.rifle.rangePx} px / ${cfg.weapons.rifle.projectileSpeedPx} px/s`, source: '補齊初值' },
    { group: '霰彈槍', key: 'weapons.shotgun.totalDamage', label: '霰彈單發總傷', value: `${cfg.weapons.shotgun.totalDamage} (${cfg.weapons.shotgun.pellets} 彈丸 × ${cfg.weapons.shotgun.totalDamage / cfg.weapons.shotgun.pellets})`, source: '規格錨點' },
    { group: '霰彈槍', key: 'weapons.shotgun.fireRatePerSec', label: '霰彈射速', value: `${cfg.weapons.shotgun.fireRatePerSec} 發/秒`, source: '規格錨點' },
    { group: '霰彈槍', key: 'weapons.shotgun.magSize', label: '霰彈彈匣', value: `${cfg.weapons.shotgun.magSize} 發`, source: '規格錨點' },
    { group: '霰彈槍', key: 'weapons.shotgun.reloadSec', label: '霰彈換彈時間', value: `${cfg.weapons.shotgun.reloadSec} s`, source: '補齊初值' },
    { group: '霰彈槍', key: 'weapons.shotgun.rangePx', label: '霰彈射程 / 散布', value: `${cfg.weapons.shotgun.rangePx} px / ${cfg.weapons.shotgun.spreadDeg}°`, source: '補齊初值' },
    { group: '凍結爬行者', key: 'crawlerHp', label: '爬行者 HP', value: `${cfg.crawlerHp} (步槍5發 / 霰彈1發)`, source: '規格錨點' },
    { group: '凍結爬行者', key: 'crawlerMoveSpeedPx', label: '爬行者移速 / 突進', value: `${cfg.crawlerMoveSpeedPx} / ${cfg.crawlerLungeSpeedPx} px/s`, source: '補齊初值' },
    { group: '凍結爬行者', key: 'crawlerDamage', label: '爬行者近戰傷害', value: `${cfg.crawlerDamage}`, source: '補齊初值' },
    { group: '凍結爬行者', key: 'crawlerAttackRangePx', label: '爬行者攻擊距離 / 冷卻', value: `${cfg.crawlerAttackRangePx} px / 前搖 ${cfg.crawlerAttackWindupSec}s / 冷卻 ${cfg.crawlerAttackCooldownSec}s`, source: '補齊初值' },
    { group: '冰霜射手', key: 'shooterHp', label: '冰霜射手 HP', value: `${cfg.shooterHp} (步槍8發 / 霰彈2發)`, source: '規格錨點' },
    { group: '冰霜射手', key: 'shooterMoveSpeedPx', label: '冰霜射手移速', value: `${cfg.shooterMoveSpeedPx} px/s`, source: '補齊初值' },
    { group: '冰霜射手', key: 'shooterDamage', label: '冰霜射手傷害', value: `${cfg.shooterDamage}`, source: '補齊初值' },
    { group: '冰霜射手', key: 'shooterRangePx', label: '冰霜射手射程 / 彈速', value: `${cfg.shooterRangePx} px / ${cfg.shooterProjectileSpeedPx} px/s (前搖 ${cfg.shooterWindupSec}s / 冷卻 ${cfg.shooterAttackCooldownSec}s)`, source: '補齊初值' },
    { group: '觸控搖桿', key: 'touchSprintThreshold', label: '左搖桿衝刺閾值', value: `> ${Math.round(cfg.touchSprintThreshold * 100)}% 外圈`, source: '規格錨點' },
    { group: '觸控搖桿', key: 'touchAimDeadzone', label: '右搖桿瞄準開火死區', value: `${Math.round(cfg.touchAimDeadzone * 100)}%（無自動瞄準）`, source: '規格錨點' },
  ];
}

export function clonePrototypeAConfig(
  src: PrototypeAConfig = DEFAULT_PROTOTYPE_A_CONFIG,
): PrototypeAConfig {
  return {
    ...src,
    weapons: {
      rifle: { ...src.weapons.rifle },
      shotgun: { ...src.weapons.shotgun },
    },
  };
}
