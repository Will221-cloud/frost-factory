/**
 * Pack 7 Pure Simulation Module — 搜打撤骨架 (Fix #0 + #1 遺落包 + #2 分區風險與新異獸 + #3 車廂模組養成 + #4 難度滑桿)
 * Zero DOM / WebGL dependencies so `scripts/verify-3d.ts` can verify every invariant deterministically.
 */

import type { SnowTrainConfig } from './config.ts';
import {
  BoxColliderXZ,
  SEARCHLIGHT_HALF_ANGLE,
  WorldBoundsXZ,
  isPointInSearchlightBeam,
  resolveCircleCollidersXZ,
  searchlightSpeedMultiplier,
} from './logic.ts';
import type { LootItemKind } from './sceneBuilder.ts';

// =========================================================================
// 0. 附帶修復：防貼臉緊貼保護圈（1-2 步）＋探照燈主防禦（取消大圈燒怪驅退）
// =========================================================================

export function distancePointToBoxXZ(x: number, z: number, box: BoxColliderXZ): number {
  const cx = Math.max(box.minX, Math.min(box.maxX, x));
  const cz = Math.max(box.minZ, Math.min(box.maxZ, z));
  return Math.hypot(x - cx, z - cz);
}

/** Only a powered, ready light can spend heat. Cooldown starts after the pulse. */
export function tryStartSearchlightOverload(
  lightActive: boolean,
  remainingSec: number,
  cooldownSec: number,
  heat: number,
  modules: CarriageModuleLevels,
  cfg: SnowTrainConfig,
) {
  if (!lightActive || remainingSec > 0 || cooldownSec > 0 || heat < cfg.searchlightOverloadHeatCost) return null;
  return {
    heat: heat - cfg.searchlightOverloadHeatCost,
    durationSec: cfg.searchlightOverloadSec + computeCarriageModuleBonuses(modules).searchlightOverloadBonusSec,
    cooldownSec: Math.max(8, cfg.searchlightOverloadCooldownSec - modules.beacon * 2.5),
  };
}

/** Approach an illuminated player just outside either edge, then cut in to attack. */
export function getSearchlightFlankTarget(
  enemy: { x: number; z: number },
  player: { x: number; z: number },
  origin: { x: number; z: number },
  yaw: number,
  preferredSide: number,
) {
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  const depthGap = (player.x - enemy.x) * dx + (player.z - enemy.z) * dz;
  if (Math.abs(depthGap) <= 0.6 || Math.hypot(player.x - enemy.x, player.z - enemy.z) <= 3) return player;

  const depth = (player.x - origin.x) * dx + (player.z - origin.z) * dz;
  const lateral = (enemy.x - origin.x) * dz - (enemy.z - origin.z) * dx;
  // Keep an existing flank. Enemies on the centerline split by their pack assignments.
  const side = Math.abs(lateral) > 1 ? Math.sign(lateral) : Math.sign(preferredSide);
  const offset = side * (depth * Math.tan(SEARCHLIGHT_HALF_ANGLE) + 1.2);
  return {
    x: origin.x + depth * dx + offset * dz,
    z: origin.z + depth * dz - offset * dx,
  };
}

export function isGuardingLostPack(enemy: { x: number; z: number }, packs: readonly LostPackRecord[]): boolean {
  return packs.some((p) =>
    (p.state === 'ground' || p.state === 'thawing') && p.overloadPauseSec <= 0 &&
    Math.hypot(p.x - enemy.x, p.z - enemy.z) <= 5,
  );
}

export interface AntiHugDefenseResult {
  x: number;
  z: number;
  inAntiHugRing: boolean;
  inSearchlightBeam: boolean;
  meleeSpeedMul: number; // < 1 when enemy tries to hug train hull
  burnDamage: number;    // ALWAYS 0 (large-ring burn removed in Pack 7!)
  searchlightSpeedMul: number;
  repelledByAntiHug: boolean;
}

/**
 * Evaluates Pack 7 defense:
 * - Tight 1-2 step anti-hug perimeter around the train hull (`cfg.antiHugMeters`):
 *   monsters avoid hugging the train & suffer slower melee attacks (`cfg.antiHugMeleeSlowMul`),
 *   with ZERO large-ring burn or large-ring repel.
 * - The searchlight affects speed only. The hull remains the sole source of displacement.
 */
export function evaluateAntiHugDefense(
  ex: number,
  ez: number,
  radius: number,
  isHeavyBeast: boolean,
  trainCollider: BoxColliderXZ,
  searchlightActive: boolean,
  searchlightOverload: boolean,
  searchlightOrigin: { x: number; z: number },
  searchlightYaw: number,
  searchlightRange: number,
  dt: number,
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
  cfg: SnowTrainConfig,
  guarding = false,
): AntiHugDefenseResult {
  let nx = ex;
  let nz = ez;
  let repelledByAntiHug = false;

  const distToTrain = distancePointToBoxXZ(nx, nz, trainCollider);
  const inAntiHugRing = distToTrain < cfg.antiHugMeters + radius * 0.35;
  const meleeSpeedMul = inAntiHugRing ? cfg.antiHugMeleeSlowMul : 1.0;

  // Tight anti-hug nudge only within 1-2 steps of train body (never burns!)
  if (inAntiHugRing) {
    const cx = Math.max(trainCollider.minX, Math.min(trainCollider.maxX, nx));
    const cz = Math.max(trainCollider.minZ, Math.min(trainCollider.maxZ, nz));
    const dx = nx - cx;
    const dz = nz - cz;
    const len = Math.hypot(dx, dz);
    const dirX = len > 1e-4 ? dx / len : 0;
    const dirZ = len > 1e-4 ? dz / len : 1;
    const pushSpeed = (isHeavyBeast ? 1.8 : 3.2) * dt;
    nx += dirX * pushSpeed;
    nz += dirZ * pushSpeed;
    repelledByAntiHug = true;
  }

  // Sweep and overload share the same narrow cone.
  const inSearchlightBeam =
    searchlightActive &&
    isPointInSearchlightBeam(nx, nz, searchlightOrigin.x, searchlightOrigin.z, searchlightYaw, searchlightRange);

  if (repelledByAntiHug) {
    const res = resolveCircleCollidersXZ(nx, nz, radius, colliders, bounds);
    nx = res.x;
    nz = res.z;
  }

  return {
    x: nx,
    z: nz,
    inAntiHugRing,
    inSearchlightBeam,
    meleeSpeedMul,
    burnDamage: 0,
    searchlightSpeedMul: searchlightSpeedMultiplier(inSearchlightBeam, searchlightOverload, guarding, cfg),
    repelledByAntiHug,
  };
}

// =========================================================================
// 1. 遺落包回收（死亡凝結、安全口袋不掉、融冰引導、搬運限手槍/近戰、守屍/埋雪、上限 2、過載暫停 45s）
// =========================================================================

export type LostPackState = 'ground' | 'thawing' | 'carried' | 'recovered';

export interface LostPackRecord {
  id: string;
  stationId: string;
  x: number;
  z: number;
  items: LootItemKind[];
  createdAtSec: number;
  buried: boolean;
  revealedBySearchlight: boolean;
  overloadPauseSec: number;
  thawProgressSec: number;
  thawDurationSec: number;
  state: LostPackState;
}

export interface SpawnLostPackResult {
  packs: LostPackRecord[];
  createdPack: LostPackRecord | null;
  destroyedOldestId: string | null;
  safeKeptCount: number;
}

/**
 * Freezes all non-safe-pocket items (indices >= safePocketSlots) into an ice LostPack at (x, z).
 * Enforces max 2 packs simultaneously: spawning a 3rd destroys the oldest pack via storm.
 */
export function spawnLostPack(
  existingPacks: readonly LostPackRecord[],
  stationId: string,
  x: number,
  z: number,
  backpack: Array<LootItemKind | null>,
  safePocketSlots: number,
  nowSec: number,
  thawDurationSec = 3.2,
  maxPacks = 2,
): SpawnLostPackResult {
  const dropped: LootItemKind[] = [];
  let safeKeptCount = 0;

  for (let i = 0; i < backpack.length; i++) {
    const item = backpack[i];
    if (item === null) continue;
    if (i < safePocketSlots) {
      safeKeptCount++;
    } else {
      dropped.push(item);
      backpack[i] = null;
    }
  }

  // Always drop at least a salvage scrap bundle if player had no loose items so death recovery loop is playable
  if (dropped.length === 0) {
    dropped.push('raw');
  }

  const nextPacks = existingPacks.filter((p) => p.state !== 'recovered').map((p) => ({ ...p, items: [...p.items] }));
  let destroyedOldestId: string | null = null;

  while (nextPacks.length >= maxPacks) {
    const oldest = nextPacks.shift();
    if (oldest) destroyedOldestId = oldest.id;
  }

  const createdPack: LostPackRecord = {
    id: `pack_${Math.round(nowSec * 1000)}_${nextPacks.length + 1}`,
    stationId,
    x,
    z,
    items: dropped,
    createdAtSec: nowSec,
    buried: false,
    revealedBySearchlight: false,
    overloadPauseSec: 0,
    thawProgressSec: 0,
    thawDurationSec,
    state: 'ground',
  };
  nextPacks.push(createdPack);

  return {
    packs: nextPacks,
    createdPack,
    destroyedOldestId,
    safeKeptCount,
  };
}

/** Only this station's packs participate in rendering, AI, searchlight and pickup. */
export function getStationLostPacks(packs: readonly LostPackRecord[], stationId: string): LostPackRecord[] {
  return packs.filter((p) => p.stationId === stationId && p.state !== 'recovered');
}

export interface LostPackPressureTick {
  attractsGuards: boolean;
  markerFuzzy: boolean;
  overloadPaused: boolean;
}

/**
 * Steps lost pack environmental pressure:
 * - Searchlight Overload shining on pack pauses guard attraction & snow-burial blur for 45s.
 * - Storm passing buries pack in snow -> marker becomes fuzzy area until searchlight sweeps over it.
 * - Residual heat otherwise attracts nearby beasts/wolves to guard the corpse!
 */
export function stepLostPackPressure(
  pack: LostPackRecord,
  dt: number,
  stormPassed: boolean,
  inSearchlightBeam: boolean,
  searchlightOverloadActive: boolean,
  overloadPauseDurationSec = 45,
): LostPackPressureTick {
  if (pack.state === 'carried' || pack.state === 'recovered') {
    return { attractsGuards: false, markerFuzzy: false, overloadPaused: false };
  }

  if (inSearchlightBeam) {
    pack.revealedBySearchlight = true;
    if (searchlightOverloadActive) {
      pack.overloadPauseSec = overloadPauseDurationSec;
      pack.buried = false;
    }
  }

  if (pack.overloadPauseSec > 0) {
    pack.overloadPauseSec = Math.max(0, pack.overloadPauseSec - dt);
    return { attractsGuards: false, markerFuzzy: false, overloadPaused: true };
  }

  if (stormPassed && !inSearchlightBeam) {
    pack.buried = true;
    pack.revealedBySearchlight = false;
  }

  const markerFuzzy = pack.buried && !pack.revealedBySearchlight;
  return {
    attractsGuards: true,
    markerFuzzy,
    overloadPaused: false,
  };
}

/**
 * Steps thaw channeling when player interacts with a lost pack:
 * - Must stand still and not attack during thaw channeling; moving/attacking cancels progress.
 * - Completing thaw transitions pack to 'carried' (both hands occupied -> slower move, melee/pistol only).
 */
export function stepLostPackThaw(
  pack: LostPackRecord,
  holdingInteract: boolean,
  isMoving: boolean,
  isAttacking: boolean,
  dt: number,
): { completed: boolean; interrupted: boolean } {
  if (pack.state !== 'ground' && pack.state !== 'thawing') {
    return { completed: false, interrupted: false };
  }
  if (!holdingInteract || isMoving || isAttacking) {
    const wasThawing = pack.thawProgressSec > 0;
    pack.thawProgressSec = 0;
    pack.state = 'ground';
    return { completed: false, interrupted: wasThawing };
  }
  pack.state = 'thawing';
  pack.thawProgressSec = Math.min(pack.thawDurationSec, pack.thawProgressSec + dt);
  if (pack.thawProgressSec >= pack.thawDurationSec) {
    pack.state = 'carried';
    return { completed: true, interrupted: false };
  }
  return { completed: false, interrupted: false };
}

export function getCarryWeaponConstraint(isCarryingPack: boolean): {
  speedMul: number;
  rifleAllowed: boolean;
  pistolAllowed: boolean;
  meleeAllowed: boolean;
} {
  if (!isCarryingPack) {
    return { speedMul: 1.0, rifleAllowed: true, pistolAllowed: true, meleeAllowed: true };
  }
  return { speedMul: 0.66, rifleAllowed: false, pistolAllowed: true, meleeAllowed: true };
}

// =========================================================================
// 2. 分區風險（綠黃紅黑、熱能過低升一級、分區異獸行為、熱能寄生蚤、過載自爆獸、緊急閥）
// =========================================================================

export type RiskZone = 'green' | 'yellow' | 'red' | 'black';

export interface RiskZoneMeta {
  zone: RiskZone;
  label: string;
  badge: string;
  color: string;
  lootMul: number;
  stormSpeedMul: number;
  behaviorTitle: string;
  behaviorDesc: string;
  exclusiveBlueprint: boolean;
  highRiskValveEnabled: boolean;
}

export const RISK_ZONE_ORDER: readonly RiskZone[] = ['green', 'yellow', 'red', 'black'];

export const RISK_ZONE_META: Record<RiskZone, RiskZoneMeta> = {
  green: {
    zone: 'green',
    label: '綠區·外圍安全帶',
    badge: '🟢 綠區',
    color: '#22c55e',
    lootMul: 1.0,
    stormSpeedMul: 1.0,
    behaviorTitle: '冰封獸巡邏',
    behaviorDesc: '標準冰封獸守衛，適合基礎搜刮與熟悉節奏。',
    exclusiveBlueprint: false,
    highRiskValveEnabled: false,
  },
  yellow: {
    zone: 'yellow',
    label: '黃區·警戒暗區',
    badge: '🟡 黃區',
    color: '#eab308',
    lootMul: 1.4,
    stormSpeedMul: 1.2,
    behaviorTitle: '潛伏獸伏擊',
    behaviorDesc: '潛伏追獵獸高度活躍，並出現熱能寄生蚤吸熱。',
    exclusiveBlueprint: false,
    highRiskValveEnabled: false,
  },
  red: {
    zone: 'red',
    label: '紅區·高危獵場',
    badge: '🔴 紅區',
    color: '#ef4444',
    lootMul: 2.0,
    stormSpeedMul: 1.45,
    behaviorTitle: '冰狼包夾＋守屍',
    behaviorDesc: '霜狼主動包抄並集結守屍，過載自爆獸出沒；可用緊急閥逃生。',
    exclusiveBlueprint: false,
    highRiskValveEnabled: true,
  },
  black: {
    zone: 'black',
    label: '黑區·極寒禁區',
    badge: '⚫ 黑區',
    color: '#a855f7',
    lootMul: 2.8,
    stormSpeedMul: 1.75,
    behaviorTitle: '重甲獸（過載照弱點）',
    behaviorDesc: '重甲異獸弱點隱蔽需探照燈過載照出；獨佔「黑區藍圖」掉落！',
    exclusiveBlueprint: true,
    highRiskValveEnabled: true,
  },
};

export function deriveBaseRiskZone(depth: number, lane: 'safe' | 'shortcut' | 'ruin'): RiskZone {
  if (depth === 0) return 'green';
  if (depth === 1) {
    if (lane === 'safe') return 'green';
    if (lane === 'shortcut') return 'yellow';
    return 'red';
  }
  if (depth === 2) {
    if (lane === 'safe') return 'yellow';
    if (lane === 'shortcut') return 'red';
    return 'black';
  }
  return lane === 'ruin' ? 'black' : 'red';
}

/**
 * Thermal Pool Low Risk Escalation:
 * When train thermal pool drops below `lowHeatThreshold` (default 25),
 * surrounding risk zone escalates by +1 tier (green -> yellow -> red -> black).
 */
export function computeEffectiveRiskZone(
  baseZone: RiskZone,
  thermalHeat: number,
  lowHeatThreshold = 25,
): { zone: RiskZone; escalated: boolean } {
  if (thermalHeat >= lowHeatThreshold) {
    return { zone: baseZone, escalated: false };
  }
  const idx = RISK_ZONE_ORDER.indexOf(baseZone);
  const nextIdx = Math.min(RISK_ZONE_ORDER.length - 1, idx + 1);
  return {
    zone: RISK_ZONE_ORDER[nextIdx],
    escalated: nextIdx > idx,
  };
}

/**
 * Checks whether a Black-zone Heavy Armored Beast's weakspot is currently exposed.
 * Outside Black zone (or once exposed by Searchlight Overload / wall stun), weakspot is open!
 */
export function isHeavyBeastWeakspotExposed(
  effectiveZone: RiskZone,
  overloadExposedTimer: number,
  isStunned: boolean,
): boolean {
  if (effectiveZone !== 'black') return true;
  return overloadExposedTimer > 0 || isStunned;
}

/** New Enemy #1: 熱能寄生蚤 (Heat Parasite — attaches to player/train & drains heat; Searchlight roasts it off!) */
export interface HeatParasiteLogicState {
  id: string;
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  attachedTo: 'none' | 'player' | 'train';
  roastProgressSec: number;
}

export function stepHeatParasiteLogic(
  p: HeatParasiteLogicState,
  dt: number,
  playerX: number,
  playerZ: number,
  inInterior: boolean,
  trainAttachPoint: { x: number; z: number },
  inSearchlightBeam: boolean,
  searchlightOverload: boolean,
  drainPerSec = 5.5,
): { heatDrained: number; roastedOff: boolean } {
  if (!p.active) return { heatDrained: 0, roastedOff: false };

  // Searchlight beam roasts attached or approaching parasites!
  if (inSearchlightBeam) {
    p.roastProgressSec += dt * (searchlightOverload ? 3.2 : 1.5);
    if (p.roastProgressSec >= 0.9) {
      p.active = false;
      p.attachedTo = 'none';
      p.hp = 0;
      return { heatDrained: 0, roastedOff: true };
    }
  } else {
    p.roastProgressSec = Math.max(0, p.roastProgressSec - dt * 0.4);
  }

  if (p.attachedTo === 'player') {
    if (inInterior) {
      // Door seal shakes off player-attached parasite onto train hull
      p.attachedTo = 'train';
      p.x = trainAttachPoint.x;
      p.z = trainAttachPoint.z;
    } else {
      p.x = playerX;
      p.z = playerZ;
    }
    return { heatDrained: drainPerSec * dt, roastedOff: false };
  }

  if (p.attachedTo === 'train') {
    p.x = trainAttachPoint.x;
    p.z = trainAttachPoint.z;
    return { heatDrained: drainPerSec * dt, roastedOff: false };
  }

  // Approach nearest target (player if exterior, otherwise train hull)
  const tx = inInterior ? trainAttachPoint.x : playerX;
  const tz = inInterior ? trainAttachPoint.z : playerZ;
  const dx = tx - p.x;
  const dz = tz - p.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1.1) {
    p.attachedTo = inInterior ? 'train' : 'player';
    return { heatDrained: drainPerSec * dt, roastedOff: false };
  }
  const speed = 5.8;
  p.x += (dx / Math.max(0.01, dist)) * speed * dt;
  p.z += (dz / Math.max(0.01, dist)) * speed * dt;
  p.yaw = Math.atan2(dx, dz);
  return { heatDrained: 0, roastedOff: false };
}

/** New Enemy #2: 過載自爆獸 (Overload Bomber — charges; shoot knees to cripple; explodes heat then drains zone heat on death!) */
export interface OverloadBomberLogicState {
  id: string;
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  hp: number;
  maxHp: number;
  crippled: boolean;
  detonated: boolean;
}

export function applyBomberPartHit(
  bomber: OverloadBomberLogicState,
  hitPart: 'knee' | 'head' | 'body' | 'weakspot',
  baseDamage: number,
  weakspotBonusMul = 1.0,
): { damage: number; crippledNow: boolean; detonatedNow: boolean } {
  if (!bomber.active) return { damage: 0, crippledNow: false, detonatedNow: false };
  let crippledNow = false;
  let dmg = baseDamage;
  if (hitPart === 'knee') {
    dmg = Math.round(baseDamage * 1.15 * weakspotBonusMul);
    if (!bomber.crippled) {
      bomber.crippled = true;
      crippledNow = true;
    }
  } else if (hitPart === 'head' || hitPart === 'weakspot') {
    dmg = Math.round(baseDamage * 1.5 * weakspotBonusMul);
  }
  bomber.hp = Math.max(0, bomber.hp - dmg);
  let detonatedNow = false;
  if (bomber.hp <= 0) {
    bomber.active = false;
    bomber.detonated = true;
    detonatedNow = true;
  }
  return { damage: dmg, crippledNow, detonatedNow };
}

export function stepOverloadBomberLogic(
  bomber: OverloadBomberLogicState,
  dt: number,
  targetX: number,
  targetZ: number,
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
): { detonatedOnContact: boolean } {
  if (!bomber.active) return { detonatedOnContact: false };
  const dx = targetX - bomber.x;
  const dz = targetZ - bomber.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= bomber.radius + 1.15) {
    bomber.active = false;
    bomber.hp = 0;
    bomber.detonated = true;
    return { detonatedOnContact: true };
  }
  const speed = bomber.crippled ? 1.55 : 6.4;
  const nx = bomber.x + (dx / Math.max(0.01, dist)) * speed * dt;
  const nz = bomber.z + (dz / Math.max(0.01, dist)) * speed * dt;
  const res = resolveCircleCollidersXZ(nx, nz, bomber.radius, colliders, bounds);
  bomber.x = res.x;
  bomber.z = res.z;
  bomber.yaw = Math.atan2(dx, dz);
  return { detonatedOnContact: false };
}

/**
 * Computes net thermal effect of Overload Bomber detonation:
 * brief heat burst (+burst), followed by rapid zone heat drain (-drain).
 */
export function computeBomberDetonationThermalDelta(
  currentHeat: number,
  maxHeat: number,
  heatBurst = 18,
  heatDrain = 32,
): { peakHeat: number; finalHeat: number; netDrain: number } {
  const peakHeat = Math.min(maxHeat, currentHeat + heatBurst);
  const finalHeat = Math.max(0, peakHeat - heatDrain);
  return {
    peakHeat,
    finalHeat,
    netDrain: Math.max(0, currentHeat - finalHeat),
  };
}

/**
 * Anti-Deadlock One-Time Emergency Valve (Red / Black high-risk zones):
 * Destroys HALF of non-safe-pocket backpack loot (rounded up) to force doors open & escape immediately!
 */
export function triggerEmergencyValve(
  effectiveZone: RiskZone,
  alreadyUsedThisStop: boolean,
  backpack: Array<LootItemKind | null>,
  safePocketSlots: number,
): { triggered: boolean; destroyedCount: number; keptLooseCount: number } {
  if (!RISK_ZONE_META[effectiveZone].highRiskValveEnabled || alreadyUsedThisStop) {
    return { triggered: false, destroyedCount: 0, keptLooseCount: 0 };
  }
  const looseIndices: number[] = [];
  for (let i = safePocketSlots; i < backpack.length; i++) {
    if (backpack[i] !== null) looseIndices.push(i);
  }
  const toDestroy = Math.ceil(looseIndices.length / 2);
  for (let k = 0; k < toDestroy; k++) {
    const idx = looseIndices[looseIndices.length - 1 - k];
    backpack[idx] = null;
  }
  return {
    triggered: true,
    destroyedCount: toDestroy,
    keptLooseCount: looseIndices.length - toDestroy,
  };
}

// =========================================================================
// 3. 車廂模組養成（B：5 節功能車廂各 3 階、一鍵升級不擺格子、防偏科等級差 <= 2、共享回收資源）
// =========================================================================

export type CarriageModuleId = 'beacon' | 'engine' | 'workshop' | 'thermal_plant' | 'medbay';

export type CarriageModuleLevels = Record<CarriageModuleId, number>; // 0 (base) -> 1 -> 2 -> 3 (3 upgrade tiers)

export interface CarriageModuleMeta {
  id: CarriageModuleId;
  icon: string;
  name: string;
  shortRole: string;
  tierEffects: [string, string, string, string];
  linkedSlider: DifficultySliderKey | null;
}

export const CARRIAGE_MODULE_ORDER: readonly CarriageModuleId[] = [
  'beacon',
  'engine',
  'workshop',
  'thermal_plant',
  'medbay',
];

export const CARRIAGE_MODULE_META: Record<CarriageModuleId, CarriageModuleMeta> = {
  beacon: {
    id: 'beacon',
    icon: '🔦',
    name: '燈塔車廂',
    shortRole: '探照燈範圍與過載',
    tierEffects: ['基礎探照 26m', '範圍 +6m · 冷卻 −2.5s', '範圍 +12m · 冷卻 −5s', '範圍 +18m · 冷卻 −7.5s'],
    linkedSlider: 'blizzard',
  },
  engine: {
    id: 'engine',
    icon: '🚂',
    name: '引擎車廂',
    shortRole: '延長風暴倒數',
    tierEffects: ['標準倒數 180s', '倒數 +35s · 燃料 +10s', '倒數 +70s · 燃料 +20s', '倒數 +110s · 極寒破冰'],
    linkedSlider: 'pressure',
  },
  workshop: {
    id: 'workshop',
    icon: '🔧',
    name: '工作坊車廂',
    shortRole: '弱點穿甲彈藥',
    tierEffects: ['標準彈藥 1.0×', '弱點彈 1.25× 傷害', '穿甲弱點 1.50× 傷害', '極熱穿甲 1.80× 傷害'],
    linkedSlider: 'mutation',
  },
  thermal_plant: {
    id: 'thermal_plant',
    icon: '🔥',
    name: '熱能廠車廂',
    shortRole: '熱能上限與穩定',
    tierEffects: ['熱能上限 100', '上限 120 · 低熱抗性', '上限 140 · 危區閾值 +20', '上限 165 · 過載穩壓'],
    linkedSlider: 'cold',
  },
  medbay: {
    id: 'medbay',
    icon: '🏥',
    name: '醫療車廂',
    shortRole: '回血速率與生命上限',
    tierEffects: ['生命 100 · 基礎治療', '生命 120 · 治療 1.5×', '生命 140 · 治療 2.0×', '生命 165 · 戰地急救'],
    linkedSlider: null,
  },
};

export function createInitialCarriageModules(): CarriageModuleLevels {
  return {
    beacon: 0,
    engine: 0,
    workshop: 0,
    thermal_plant: 0,
    medbay: 0,
  };
}

export function getModuleUpgradeCost(currentTier: number): number {
  if (currentTier <= 0) return 3;
  if (currentTier === 1) return 6;
  if (currentTier === 2) return 10;
  return 0;
}

export interface ModuleUpgradeCheck {
  allowed: boolean;
  reason: 'ok' | 'max_tier' | 'lopsided_cap' | 'insufficient_salvage';
  cost: number;
  minOtherTier: number;
}

/**
 * Validates one-click carriage upgrade:
 * - Max tier is 3 (0 -> 1 -> 2 -> 3).
 * - Anti-lopsided constraint: after upgrade, `max(levels) - min(levels) <= 2`!
 * - Consumes shared recovered salvage pool.
 */
export function canUpgradeCarriageModule(
  levels: CarriageModuleLevels,
  id: CarriageModuleId,
  sharedSalvage: number,
): ModuleUpgradeCheck {
  const cur = levels[id];
  const minOtherTier = Math.min(...CARRIAGE_MODULE_ORDER.map((k) => levels[k]));
  if (cur >= 3) {
    return { allowed: false, reason: 'max_tier', cost: 0, minOtherTier };
  }
  const nextLv = cur + 1;
  const nextMin = Math.min(...CARRIAGE_MODULE_ORDER.map((k) => (k === id ? nextLv : levels[k])));
  const nextMax = Math.max(...CARRIAGE_MODULE_ORDER.map((k) => (k === id ? nextLv : levels[k])));
  const cost = getModuleUpgradeCost(cur);

  if (nextMax - nextMin > 2) {
    return { allowed: false, reason: 'lopsided_cap', cost, minOtherTier };
  }
  if (sharedSalvage < cost) {
    return { allowed: false, reason: 'insufficient_salvage', cost, minOtherTier };
  }
  return { allowed: true, reason: 'ok', cost, minOtherTier };
}

export function applyCarriageModuleUpgrade(
  levels: CarriageModuleLevels,
  id: CarriageModuleId,
  sharedSalvage: number,
): { upgraded: boolean; nextLevels: CarriageModuleLevels; remainingSalvage: number; reason: ModuleUpgradeCheck['reason'] } {
  const check = canUpgradeCarriageModule(levels, id, sharedSalvage);
  if (!check.allowed) {
    return { upgraded: false, nextLevels: { ...levels }, remainingSalvage: sharedSalvage, reason: check.reason };
  }
  const nextLevels = { ...levels, [id]: levels[id] + 1 };
  return {
    upgraded: true,
    nextLevels,
    remainingSalvage: sharedSalvage - check.cost,
    reason: 'ok',
  };
}

export interface CarriageModuleBonuses {
  searchlightRangeBonus: number;
  searchlightOverloadBonusSec: number;
  stormDurationBonusSec: number;
  fuelExtendBonusSec: number;
  weakspotDamageMul: number;
  thermalCap: number;
  heatDangerBonus: number;
  playerMaxHp: number;
  healRateMul: number;
}

export function computeCarriageModuleBonuses(levels: CarriageModuleLevels): CarriageModuleBonuses {
  const b = levels.beacon;
  const e = levels.engine;
  const w = levels.workshop;
  const t = levels.thermal_plant;
  const m = levels.medbay;
  return {
    searchlightRangeBonus: b * 6,
    searchlightOverloadBonusSec: b * 2,
    stormDurationBonusSec: [0, 35, 70, 110][e] ?? 0,
    fuelExtendBonusSec: e * 10,
    weakspotDamageMul: [1.0, 1.25, 1.5, 1.8][w] ?? 1.0,
    thermalCap: [100, 120, 140, 165][t] ?? 100,
    heatDangerBonus: [0, 10, 20, 35][t] ?? 0,
    playerMaxHp: [100, 120, 140, 165][m] ?? 100,
    healRateMul: [1.0, 1.5, 2.0, 2.6][m] ?? 1.0,
  };
}

// =========================================================================
// 4. 難度滑桿（8：四滑桿、獎勵倍率滿階 ≈ 3.6×、模組未達階鎖住高階防自殺）
// =========================================================================

export type DifficultySliderKey = 'cold' | 'blizzard' | 'mutation' | 'pressure';

export type DifficultySliders = Record<DifficultySliderKey, number>; // 0..3 each

export interface DifficultySliderMeta {
  key: DifficultySliderKey;
  icon: string;
  label: string;
  effectDesc: string;
  requiredModule: CarriageModuleId;
}

export const DIFFICULTY_SLIDER_META: readonly DifficultySliderMeta[] = [
  {
    key: 'cold',
    icon: '🥶',
    label: '嚴寒',
    effectDesc: '加速熱能流逝與體溫凍結',
    requiredModule: 'thermal_plant',
  },
  {
    key: 'blizzard',
    icon: '🌨',
    label: '暴雪盲區',
    effectDesc: '濃霧壓迫、大幅縮減視野距離',
    requiredModule: 'beacon',
  },
  {
    key: 'mutation',
    icon: '🧬',
    label: '異獸變異',
    effectDesc: '異獸強化並提升新變異體出沒率',
    requiredModule: 'workshop',
  },
  {
    key: 'pressure',
    icon: '⏳',
    label: '極限壓迫',
    effectDesc: '大幅加快風暴倒數流逝速度',
    requiredModule: 'engine',
  },
];

export function createDefaultDifficultySliders(): DifficultySliders {
  return { cold: 0, blizzard: 0, mutation: 0, pressure: 0 };
}

/**
 * Prevents suicidal maxing: high slider tiers require the corresponding carriage module tier.
 * Module Lv 0 -> max slider 1; Lv 1 -> max 2; Lv 2..3 -> max 3.
 */
export function getMaxAllowedSliderTier(levels: CarriageModuleLevels, key: DifficultySliderKey): number {
  const meta = DIFFICULTY_SLIDER_META.find((m) => m.key === key)!;
  const modLv = levels[meta.requiredModule] ?? 0;
  return Math.min(3, modLv + 1);
}

export function clampDifficultySlidersToModules(
  sliders: DifficultySliders,
  levels: CarriageModuleLevels,
): DifficultySliders {
  return {
    cold: Math.max(0, Math.min(getMaxAllowedSliderTier(levels, 'cold'), Math.round(sliders.cold))),
    blizzard: Math.max(0, Math.min(getMaxAllowedSliderTier(levels, 'blizzard'), Math.round(sliders.blizzard))),
    mutation: Math.max(0, Math.min(getMaxAllowedSliderTier(levels, 'mutation'), Math.round(sliders.mutation))),
    pressure: Math.max(0, Math.min(getMaxAllowedSliderTier(levels, 'pressure'), Math.round(sliders.pressure))),
  };
}

const SLIDER_TIER_MUL = [1.0, 1.12, 1.25, 1.3775] as const;

/**
 * Reward multiplier bound to the 4 difficulty sliders.
 * All 0 = 1.00×; all 3 (max) = 1.3775^4 = 3.60×!
 */
export function computeDifficultyRewardMultiplier(sliders: DifficultySliders): number {
  const prod =
    SLIDER_TIER_MUL[Math.max(0, Math.min(3, sliders.cold))] *
    SLIDER_TIER_MUL[Math.max(0, Math.min(3, sliders.blizzard))] *
    SLIDER_TIER_MUL[Math.max(0, Math.min(3, sliders.mutation))] *
    SLIDER_TIER_MUL[Math.max(0, Math.min(3, sliders.pressure))];
  return Number(prod.toFixed(2));
}

export interface DifficultyGameplayEffects {
  heatDrainPerSecBonus: number;
  freezeRateMul: number;
  fogDensityMul: number;
  enemyHpMul: number;
  stormCountdownSpeedMul: number;
  rewardMul: number;
}

export function computeDifficultyGameplayEffects(sliders: DifficultySliders): DifficultyGameplayEffects {
  return {
    heatDrainPerSecBonus: sliders.cold * 1.4,
    freezeRateMul: 1 + sliders.cold * 0.25,
    fogDensityMul: 1 + sliders.blizzard * 0.28,
    enemyHpMul: 1 + sliders.mutation * 0.24,
    stormCountdownSpeedMul: 1 + sliders.pressure * 0.22,
    rewardMul: computeDifficultyRewardMultiplier(sliders),
  };
}
