/**
 * Pure TypeScript simulation & physics collision helpers for Snow Train `?mode=3d` (Pack 2A/2B + 3A/3B/3C).
 * Zero DOM / WebGL dependency so `scripts/verify-3d.ts` deterministically verifies every gameplay rule:
 *  - 2A: Swept raycast charge anti-tunneling, flashlight enrage -> wall stun, mutual blocking, KO & 3x restart
 *  - 2B: Thermal pool safe/warn/danger + engine cutoff cooling
 *  - 3B: Moths (light attracts, dark scatters, 0 dmg), Frost Wolves (flanking + scent mask dispel),
 *        Stalker (frozen in vision cone, rushes when unseen, proximity ice-crack warning, 0.5s pounce windup)
 *  - 3C: Front / Mid / Rear carriage zone bonuses & wrong-zone discounts (never forbidden!)
 */

import { SnowTrainConfig } from './config.ts';

export interface BoxColliderXZ {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocksBullets: boolean;
}

export interface WorldBoundsXZ {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SweptHitXZ {
  t: number;
  x: number;
  z: number;
  colliderId: string;
}

export type BeastBehaviorState =
  | 'dormant'
  | 'chase'
  | 'melee_windup'
  | 'charge_windup'
  | 'charging'
  | 'stunned'
  | 'dead';

export interface BeastLogicState {
  id: string;
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  hp: number;
  maxHp: number;
  state: BeastBehaviorState;
  stateTimer: number;
  attackCooldown: number;
  chargeCooldown: number;
  eyeLitAccum: number;
  hitFlashSec: number;
  chargeHitPlayer: boolean;
  lastStunObstacle: string | null;
}

/** 2D ray vs AABB slab intersection on XZ plane */
export function rayIntersectBoxXZ(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  box: BoxColliderXZ,
): number | null {
  let tmin = 0;
  let tmax = 1e9;
  if (Math.abs(dx) < 1e-6) {
    if (ox < box.minX || ox > box.maxX) return null;
  } else {
    let t1 = (box.minX - ox) / dx;
    let t2 = (box.maxX - ox) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (Math.abs(dz) < 1e-6) {
    if (oz < box.minZ || oz > box.maxZ) return null;
  } else {
    let t1 = (box.minZ - oz) / dz;
    let t2 = (box.maxZ - oz) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin >= 0 ? tmin : null;
}

/** Swept circle-vs-AABB & world-boundary lookahead raycast (prevents charge tunneling) */
export function sweptCircleRaycastXZ(
  ox: number,
  oz: number,
  dirX: number,
  dirZ: number,
  maxDist: number,
  radius: number,
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
): SweptHitXZ | null {
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-6 || maxDist <= 0) return null;
  const nx = dirX / len;
  const nz = dirZ / len;

  let bestT = maxDist + 1e-4;
  let bestId: string | null = null;

  for (const c of colliders) {
    const expanded: BoxColliderXZ = {
      id: c.id,
      minX: c.minX - radius,
      maxX: c.maxX + radius,
      minZ: c.minZ - radius,
      maxZ: c.maxZ + radius,
      blocksBullets: c.blocksBullets,
    };
    const t = rayIntersectBoxXZ(ox, oz, nx, nz, expanded);
    if (t !== null && t <= maxDist && t < bestT) {
      bestT = t;
      bestId = c.id;
    }
  }

  const checkPlane = (t: number, id: string) => {
    if (t >= 0 && t <= maxDist && t < bestT) {
      bestT = t;
      bestId = id;
    }
  };
  if (nx < -1e-6) checkPlane((bounds.minX + radius - ox) / nx, 'wall_west');
  if (nx > 1e-6) checkPlane((bounds.maxX - radius - ox) / nx, 'wall_east');
  if (nz < -1e-6) checkPlane((bounds.minZ + radius - oz) / nz, 'wall_north');
  if (nz > 1e-6) checkPlane((bounds.maxZ - radius - oz) / nz, 'wall_south');

  if (bestId === null) return null;
  const safeT = Math.max(0, bestT - 0.03);
  return { t: bestT, x: ox + nx * safeT, z: oz + nz * safeT, colliderId: bestId };
}

export function resolveCircleCollidersXZ(
  x: number,
  z: number,
  radius: number,
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
): { x: number; z: number } {
  let rx = Math.max(bounds.minX + radius * 0.2, Math.min(bounds.maxX - radius * 0.2, x));
  let rz = Math.max(bounds.minZ + radius * 0.2, Math.min(bounds.maxZ - radius * 0.2, z));

  for (let pass = 0; pass < 3; pass++) {
    for (const c of colliders) {
      const nearestX = Math.max(c.minX, Math.min(c.maxX, rx));
      const nearestZ = Math.max(c.minZ, Math.min(c.maxZ, rz));
      const dx = rx - nearestX;
      const dz = rz - nearestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          const push = radius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          const leftPen = Math.abs(rx - c.minX);
          const rightPen = Math.abs(c.maxX - rx);
          const topPen = Math.abs(rz - c.minZ);
          const botPen = Math.abs(c.maxZ - rz);
          const minPen = Math.min(leftPen, rightPen, topPen, botPen);
          if (minPen === leftPen) rx = c.minX - radius;
          else if (minPen === rightPen) rx = c.maxX + radius;
          else if (minPen === topPen) rz = c.minZ - radius;
          else rz = c.maxZ + radius;
        }
      }
    }
    rx = Math.max(bounds.minX + radius * 0.2, Math.min(bounds.maxX - radius * 0.2, rx));
    rz = Math.max(bounds.minZ + radius * 0.2, Math.min(bounds.maxZ - radius * 0.2, rz));
  }
  return { x: rx, z: rz };
}

export function resolveCirclePairXZ(
  ax: number,
  az: number,
  ar: number,
  bx: number,
  bz: number,
  br: number,
  weightA = 0.5,
): { ax: number; az: number; bx: number; bz: number; collided: boolean } {
  const dx = ax - bx;
  const dz = az - bz;
  const minDist = ar + br;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) return { ax, az, bx, bz, collided: false };
  const dist = Math.sqrt(distSq);
  const nx = dist > 1e-5 ? dx / dist : 1;
  const nz = dist > 1e-5 ? dz / dist : 0;
  const overlap = minDist - dist;
  const weightB = 1 - weightA;
  return {
    ax: ax + nx * overlap * weightA,
    az: az + nz * overlap * weightA,
    bx: bx - nx * overlap * weightB,
    bz: bz - nz * overlap * weightB,
    collided: true,
  };
}

export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let diff = (toRad - fromRad) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function isFlashlightIlluminatingBeast(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  flashlightOn: boolean,
  beast: Pick<BeastLogicState, 'x' | 'z' | 'yaw'>,
  cfg: SnowTrainConfig,
): { inBeam: boolean; hitEyes: boolean; dist: number } {
  const dx = beast.x - playerX;
  const dz = beast.z - playerZ;
  const dist = Math.hypot(dx, dz);
  if (!flashlightOn || dist > cfg.beastWakeLightDist || dist < 0.01) {
    return { inBeam: false, hitEyes: false, dist };
  }
  const fDirX = Math.sin(playerYaw);
  const fDirZ = Math.cos(playerYaw);
  const toBeastX = dx / dist;
  const toBeastZ = dz / dist;
  const dotBeam = fDirX * toBeastX + fDirZ * toBeastZ;
  const halfBeamCos = Math.cos(((cfg.flashlightAngleDeg * 1.05) * Math.PI) / 180);
  const inBeam = dotBeam >= halfBeamCos;
  if (!inBeam) return { inBeam: false, hitEyes: false, dist };

  const bFrontX = Math.sin(beast.yaw);
  const bFrontZ = Math.cos(beast.yaw);
  const eyeDot = bFrontX * -toBeastX + bFrontZ * -toBeastZ;
  return { inBeam, hitEyes: eyeDot >= 0.12, dist };
}

export interface BeastStepEvent {
  type: 'wake' | 'charge_start' | 'wall_stun' | 'melee_hit' | 'charge_hit';
  beastId: string;
  reason?: string;
  obstacleId?: string;
  damage?: number;
}

export function stepBeastLogic(
  b: BeastLogicState,
  dt: number,
  playerX: number,
  playerZ: number,
  playerYaw: number,
  playerRadius: number,
  flashlightOn: boolean,
  inLightPool: boolean,
  poolCenter: { x: number; z: number },
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
  cfg: SnowTrainConfig,
): BeastStepEvent[] {
  const events: BeastStepEvent[] = [];
  if (b.state === 'dead') return events;

  if (b.attackCooldown > 0) b.attackCooldown = Math.max(0, b.attackCooldown - dt);
  if (b.chargeCooldown > 0) b.chargeCooldown = Math.max(0, b.chargeCooldown - dt);
  if (b.hitFlashSec > 0) b.hitFlashSec = Math.max(0, b.hitFlashSec - dt);

  const dxToPlayer = playerX - b.x;
  const dzToPlayer = playerZ - b.z;
  const distPlayer = Math.hypot(dxToPlayer, dzToPlayer);
  const lightCheck = isFlashlightIlluminatingBeast(playerX, playerZ, playerYaw, flashlightOn, b, cfg);

  if (b.state === 'dormant') {
    if (distPlayer <= cfg.beastWakeProximityDist) {
      b.state = 'chase';
      b.stateTimer = 0;
      events.push({ type: 'wake', beastId: b.id, reason: 'proximity' });
    } else if (lightCheck.inBeam) {
      b.state = 'charge_windup';
      b.stateTimer = cfg.beastChargeWindupSec;
      b.yaw = Math.atan2(dxToPlayer, dzToPlayer);
      b.chargeHitPlayer = false;
      events.push({ type: 'wake', beastId: b.id, reason: 'flashlight' });
      events.push({ type: 'charge_start', beastId: b.id });
    }
    return events;
  }

  if (b.state === 'stunned') {
    b.stateTimer -= dt;
    if (b.stateTimer <= 0) {
      b.state = 'chase';
      b.stateTimer = 0;
      b.chargeCooldown = cfg.beastChargeCooldownSec;
      b.eyeLitAccum = 0;
      b.lastStunObstacle = null;
    }
    return events;
  }

  if (b.state === 'charge_windup') {
    const targetYaw = Math.atan2(dxToPlayer, dzToPlayer);
    const delta = shortestAngleDelta(b.yaw, targetYaw);
    b.yaw += Math.max(-3.0 * dt, Math.min(3.0 * dt, delta));
    b.stateTimer -= dt;
    if (b.stateTimer <= 0) {
      b.state = 'charging';
      b.stateTimer = cfg.beastChargeMaxSec;
      b.chargeHitPlayer = false;
    }
    return events;
  }

  if (b.state === 'charging') {
    b.stateTimer -= dt;
    const targetYaw = Math.atan2(dxToPlayer, dzToPlayer);
    const turnDelta = shortestAngleDelta(b.yaw, targetYaw);
    const maxTurn = cfg.beastChargeTurnRate * dt;
    b.yaw += Math.max(-maxTurn, Math.min(maxTurn, turnDelta));

    const dirX = Math.sin(b.yaw);
    const dirZ = Math.cos(b.yaw);
    const stepDist = cfg.beastChargeSpeed * dt;

    const hit = sweptCircleRaycastXZ(b.x, b.z, dirX, dirZ, stepDist + 0.08, b.radius, colliders, bounds);
    if (hit) {
      b.x = hit.x;
      b.z = hit.z;
      b.state = 'stunned';
      b.stateTimer = cfg.beastStunDurationSec;
      b.lastStunObstacle = hit.colliderId;
      b.chargeCooldown = cfg.beastChargeCooldownSec;
      events.push({ type: 'wall_stun', beastId: b.id, obstacleId: hit.colliderId });
      return events;
    }

    b.x += dirX * stepDist;
    b.z += dirZ * stepDist;

    const pDistAfter = Math.hypot(playerX - b.x, playerZ - b.z);
    if (!b.chargeHitPlayer && pDistAfter <= b.radius + playerRadius + 0.18) {
      b.chargeHitPlayer = true;
      events.push({ type: 'charge_hit', beastId: b.id, damage: cfg.beastChargeDamage });
    }

    if (b.stateTimer <= 0) {
      b.state = 'chase';
      b.stateTimer = 0;
      b.chargeCooldown = cfg.beastChargeCooldownSec;
    }
    return events;
  }

  if (b.state === 'melee_windup') {
    b.yaw = Math.atan2(dxToPlayer, dzToPlayer);
    b.stateTimer -= dt;
    if (b.stateTimer <= 0) {
      if (distPlayer <= b.radius + playerRadius + 0.85 && !inLightPool) {
        events.push({ type: 'melee_hit', beastId: b.id, damage: cfg.beastDamage });
      }
      b.attackCooldown = cfg.beastAttackCooldownSec;
      b.state = 'chase';
      b.stateTimer = 0;
    }
    return events;
  }

  if (b.chargeCooldown <= 0 && lightCheck.inBeam && lightCheck.hitEyes && distPlayer >= 3.2) {
    b.eyeLitAccum += dt;
    if (b.eyeLitAccum >= cfg.beastEyeEnrageSec) {
      b.eyeLitAccum = 0;
      b.state = 'charge_windup';
      b.stateTimer = cfg.beastChargeWindupSec;
      b.yaw = Math.atan2(dxToPlayer, dzToPlayer);
      events.push({ type: 'charge_start', beastId: b.id });
      return events;
    }
  } else {
    b.eyeLitAccum = Math.max(0, b.eyeLitAccum - dt * 1.4);
  }

  if (distPlayer > b.radius + playerRadius + 0.25) {
    let nx = b.x + (dxToPlayer / distPlayer) * cfg.beastSpeed * dt;
    let nz = b.z + (dzToPlayer / distPlayer) * cfg.beastSpeed * dt;
    const pdx = nx - poolCenter.x;
    const pdz = nz - poolCenter.z;
    const pDist = Math.hypot(pdx, pdz);
    const minSafeDist = cfg.lightPoolRadius + 0.35;
    if (pDist < minSafeDist && pDist > 0.01) {
      nx = poolCenter.x + (pdx / pDist) * minSafeDist;
      nz = poolCenter.z + (pdz / pDist) * minSafeDist;
    }
    const res = resolveCircleCollidersXZ(nx, nz, b.radius, colliders, bounds);
    b.x = res.x;
    b.z = res.z;
  }

  const desiredYaw = Math.atan2(dxToPlayer, dzToPlayer);
  const yawDiff = shortestAngleDelta(b.yaw, desiredYaw);
  b.yaw += Math.max(-4.5 * dt, Math.min(4.5 * dt, yawDiff));

  if (distPlayer <= b.radius + playerRadius + 0.55 && !inLightPool && b.attackCooldown <= 0) {
    b.state = 'melee_windup';
    b.stateTimer = cfg.beastMeleeWindupSec;
  }

  return events;
}

// =========================================================================
// 2B: Thermal Pool Helpers
// =========================================================================
export type ThermalZone = 'safe' | 'warn' | 'danger';

export function getThermalZone(heat: number, cfg: SnowTrainConfig): ThermalZone {
  if (heat >= cfg.heatDangerThreshold) return 'danger';
  if (heat >= cfg.heatWarnThreshold) return 'warn';
  return 'safe';
}

export function stepThermalPool(
  currentHeat: number,
  activeMachinesCount: number,
  engineRunning: boolean,
  dt: number,
  cfg: SnowTrainConfig,
): number {
  if (!engineRunning) {
    return Math.max(0, currentHeat - cfg.engineOffCoolRate * dt);
  }
  const targetHeat = Math.min(100, cfg.heatBaseEngine + activeMachinesCount * cfg.heatPerMachine);
  if (currentHeat < targetHeat) {
    return Math.min(targetHeat, currentHeat + cfg.heatRiseRate * dt);
  }
  return Math.max(targetHeat, currentHeat - cfg.heatPassiveCoolRate * dt);
}

// =========================================================================
// 3B: Ecological Trio Logic — Moths, Flanking Frost Wolves, Vision-Frozen Stalker
// =========================================================================

/**
 * Moths are attracted to flashlight / heat outside the train, obscuring player vision (0 damage),
 * and scatter cleanly when flashlight is turned OFF (`F`) or player enters the train interior!
 */
export function stepMothOcclusion(
  currentOcclusion: number,
  flashlightOn: boolean,
  inLightPool: boolean,
  inInterior: boolean,
  dt: number,
  cfg: SnowTrainConfig,
): number {
  if (inInterior || !flashlightOn) {
    return Math.max(0, currentOcclusion - cfg.mothScatterRate * dt);
  }
  // Outside the train with flashlight ON attracts dense vision-obscuring moth swarm; light pool has mild stray attraction
  const target = inLightPool ? 0.12 : 0.92;
  if (currentOcclusion < target) {
    return Math.min(target, currentOcclusion + cfg.mothAttractRate * dt);
  }
  return Math.max(target, currentOcclusion - cfg.mothScatterRate * 0.65 * dt);
}

export interface WolfLogicState {
  id: string;
  flankAngleOffset: number; // +65deg left, -65deg right, +165deg rear
  spawnX: number;
  spawnZ: number;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  hp: number;
  maxHp: number;
  state: 'prowl' | 'flank' | 'flee' | 'dead';
  attackCooldown: number;
  hitFlashSec: number;
}

export function stepWolfLogic(
  w: WolfLogicState,
  dt: number,
  playerX: number,
  playerZ: number,
  playerYaw: number,
  playerRadius: number,
  inLightPool: boolean,
  inInterior: boolean,
  scentMaskActive: boolean,
  poolCenter: { x: number; z: number },
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
  cfg: SnowTrainConfig,
): { biteDamage: number } {
  if (w.state === 'dead') return { biteDamage: 0 };
  if (w.attackCooldown > 0) w.attackCooldown = Math.max(0, w.attackCooldown - dt);
  if (w.hitFlashSec > 0) w.hitFlashSec = Math.max(0, w.hitFlashSec - dt);

  const dxP = playerX - w.x;
  const dzP = playerZ - w.z;
  const distP = Math.hypot(dxP, dzP);

  // Scent Mask dispels wolves immediately -> flee outward away from player!
  if (scentMaskActive) {
    w.state = 'flee';
    const awayDist = Math.max(0.01, distP);
    const nx = w.x - (dxP / awayDist) * cfg.wolfSpeed * 1.25 * dt;
    const nz = w.z - (dzP / awayDist) * cfg.wolfSpeed * 1.25 * dt;
    const res = resolveCircleCollidersXZ(nx, nz, w.radius, colliders, bounds);
    w.x = res.x;
    w.z = res.z;
    w.yaw = Math.atan2(-dxP, -dzP);
    return { biteDamage: 0 };
  }

  // If player is inside train or safe pool, prowl outside safe ring
  if (inInterior || inLightPool || distP > 19.5) {
    w.state = 'prowl';
    const pdx = w.x - poolCenter.x;
    const pdz = w.z - poolCenter.z;
    const pDist = Math.hypot(pdx, pdz);
    if (pDist < cfg.lightPoolRadius + 2.5 && pDist > 0.01) {
      const nx = poolCenter.x + (pdx / pDist) * (cfg.lightPoolRadius + 2.5);
      const nz = poolCenter.z + (pdz / pDist) * (cfg.lightPoolRadius + 2.5);
      const res = resolveCircleCollidersXZ(nx, nz, w.radius, colliders, bounds);
      w.x = res.x;
      w.z = res.z;
    }
    w.yaw = Math.atan2(dxP, dzP);
    return { biteDamage: 0 };
  }

  // Active pack flanking: approach flank offset angle around player's side/back before darting in!
  w.state = 'flank';
  const flankYaw = playerYaw + w.flankAngleOffset;
  const useFlankPoint = distP > cfg.wolfFlankRadius * 0.72;
  const targetX = useFlankPoint ? playerX + Math.sin(flankYaw) * cfg.wolfFlankRadius * 0.6 : playerX;
  const targetZ = useFlankPoint ? playerZ + Math.cos(flankYaw) * cfg.wolfFlankRadius * 0.6 : playerZ;
  const tx = targetX - w.x;
  const tz = targetZ - w.z;
  const tDist = Math.max(0.01, Math.hypot(tx, tz));

  let nx = w.x + (tx / tDist) * cfg.wolfSpeed * dt;
  let nz = w.z + (tz / tDist) * cfg.wolfSpeed * dt;

  // Respect warm light pool safe boundary
  const pdx = nx - poolCenter.x;
  const pdz = nz - poolCenter.z;
  const pDist = Math.hypot(pdx, pdz);
  const minSafe = cfg.lightPoolRadius + 0.4;
  if (pDist < minSafe && pDist > 0.01) {
    nx = poolCenter.x + (pdx / pDist) * minSafe;
    nz = poolCenter.z + (pdz / pDist) * minSafe;
  }

  const res = resolveCircleCollidersXZ(nx, nz, w.radius, colliders, bounds);
  w.x = res.x;
  w.z = res.z;
  w.yaw = Math.atan2(dxP, dzP);

  if (distP <= w.radius + playerRadius + 0.55 && w.attackCooldown <= 0) {
    w.attackCooldown = 1.35;
    return { biteDamage: cfg.wolfDamage };
  }
  return { biteDamage: 0 };
}

export type StalkerState = 'lurk' | 'frozen' | 'rush' | 'pounce_windup' | 'dead';

export interface StalkerLogicState {
  id: string;
  spawnX: number;
  spawnZ: number;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  hp: number;
  maxHp: number;
  state: StalkerState;
  windupTimer: number;
  attackCooldown: number;
  warnPlayed: boolean;
  hitFlashSec: number;
}

export interface StalkerStepResult {
  inSightFrozen: boolean;
  warnIceCrack: boolean;
  pounceDamage: number;
}

/**
 * 3B Stalker (Weeping Angel):
 * - Illuminated by player's flashlight SpotLight cone (or manual train searchlight beam!) -> INSTANTLY FREEZES!
 * - Unseen (player looks away OR turns flashlight OFF to shake moths) -> RUSHES at high speed!
 * - Plays ice-crack warning when closing within `stalkerWarnDist`.
 * - 0.5s pounce windup telegraph before dealing damage!
 */
export function stepStalkerLogic(
  s: StalkerLogicState,
  dt: number,
  playerX: number,
  playerZ: number,
  playerYaw: number,
  playerRadius: number,
  flashlightOn: boolean,
  inLightPool: boolean,
  inInterior: boolean,
  searchlightFreezeCheck: boolean,
  poolCenter: { x: number; z: number },
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
  cfg: SnowTrainConfig,
): StalkerStepResult {
  if (s.state === 'dead') return { inSightFrozen: false, warnIceCrack: false, pounceDamage: 0 };
  if (s.attackCooldown > 0) s.attackCooldown = Math.max(0, s.attackCooldown - dt);
  if (s.hitFlashSec > 0) s.hitFlashSec = Math.max(0, s.hitFlashSec - dt);

  const dxToStalker = s.x - playerX;
  const dzToStalker = s.z - playerZ;
  const distPlayer = Math.hypot(dxToStalker, dzToStalker);

  // Check if player's active vision cone (SpotLight ON) OR manned Searchlight illuminates the Stalker!
  let inSight = searchlightFreezeCheck;
  if (!inInterior && flashlightOn && distPlayer <= cfg.flashlightDistance && distPlayer > 0.01) {
    const fDirX = Math.sin(playerYaw);
    const fDirZ = Math.cos(playerYaw);
    const dot = fDirX * (dxToStalker / distPlayer) + fDirZ * (dzToStalker / distPlayer);
    const halfCos = Math.cos(((cfg.flashlightAngleDeg * 1.08) * Math.PI) / 180);
    if (dot >= halfCos) inSight = true;
  }

  // FREEZE IMMEDIATELY when looked at inside the vision cone!
  if (inSight) {
    s.state = 'frozen';
    s.windupTimer = 0;
    return { inSightFrozen: true, warnIceCrack: false, pounceDamage: 0 };
  }

  // If player is safely inside the train or warm light pool, stalker lurks outside safe border
  if (inInterior || inLightPool) {
    s.state = 'lurk';
    s.windupTimer = 0;
    s.warnPlayed = false;
    return { inSightFrozen: false, warnIceCrack: false, pounceDamage: 0 };
  }

  // 0.5s Pounce Windup (only fires if still unseen when timer completes!)
  if (s.state === 'pounce_windup') {
    s.yaw = Math.atan2(-dxToStalker, -dzToStalker);
    s.windupTimer -= dt;
    if (s.windupTimer <= 0) {
      s.state = 'rush';
      s.attackCooldown = 1.6;
      if (distPlayer <= cfg.stalkerPounceRange + 0.55) {
        return { inSightFrozen: false, warnIceCrack: false, pounceDamage: cfg.stalkerDamage };
      }
    }
    return { inSightFrozen: false, warnIceCrack: false, pounceDamage: 0 };
  }

  // Unseen outside safe pool -> RUSH toward player at high speed!
  s.state = 'rush';
  let warnIceCrack = false;
  if (distPlayer <= cfg.stalkerWarnDist && !s.warnPlayed) {
    s.warnPlayed = true;
    warnIceCrack = true;
  } else if (distPlayer > cfg.stalkerWarnDist + 3.5) {
    s.warnPlayed = false;
  }

  if (distPlayer <= cfg.stalkerPounceRange && s.attackCooldown <= 0) {
    s.state = 'pounce_windup';
    s.windupTimer = cfg.stalkerPounceWindupSec; // 0.5s windup!
    return { inSightFrozen: false, warnIceCrack, pounceDamage: 0 };
  }

  if (distPlayer > 0.2) {
    const dirX = -dxToStalker / distPlayer;
    const dirZ = -dzToStalker / distPlayer;
    let nx = s.x + dirX * cfg.stalkerRushSpeed * dt;
    let nz = s.z + dirZ * cfg.stalkerRushSpeed * dt;

    // Never enter the warm light pool safe island
    const pdx = nx - poolCenter.x;
    const pdz = nz - poolCenter.z;
    const pDist = Math.hypot(pdx, pdz);
    const minSafe = cfg.lightPoolRadius + 0.35;
    if (pDist < minSafe && pDist > 0.01) {
      nx = poolCenter.x + (pdx / pDist) * minSafe;
      nz = poolCenter.z + (pdz / pDist) * minSafe;
    }

    const res = resolveCircleCollidersXZ(nx, nz, s.radius, colliders, bounds);
    s.x = res.x;
    s.z = res.z;
    s.yaw = Math.atan2(dirX, dirZ);
  }

  return { inSightFrozen: false, warnIceCrack, pounceDamage: 0 };
}

// =========================================================================
// 3C: Carriage Front / Mid / Rear Zone Bonus & Discount Rules (Never Forbidden!)
// =========================================================================
export type CarriageZone = 'front' | 'mid' | 'rear';
export type InteriorDeviceType = 'empty' | 'thaw' | 'processor' | 'turret' | 'medbay' | 'searchlight' | 'storage' | 'heater';

export interface ZoneEvaluation {
  matched: boolean;
  multiplier: number; // e.g. 1.30 (+30%), 1.25 (+25%), 1.35 (+35%), 2.00 (+100%), or 0.80 (-20%)
  badgeText: string;  // icon + compact % badge, no sentence!
}

export function evaluateDeviceZone(device: InteriorDeviceType, zone: CarriageZone): ZoneEvaluation {
  if (device === 'empty') return { matched: true, multiplier: 1.0, badgeText: '—' };
  switch (device) {
    case 'searchlight':
      return zone === 'front'
        ? { matched: true, multiplier: 1.3, badgeText: '▲ +30%' }
        : { matched: false, multiplier: 0.8, badgeText: '▼ -20%' };
    case 'thaw':
    case 'processor':
      return zone === 'mid'
        ? { matched: true, multiplier: 1.25, badgeText: '▲ +25%' }
        : { matched: false, multiplier: 0.8, badgeText: '▼ -20%' };
    case 'medbay':
      return zone === 'mid'
        ? { matched: true, multiplier: 1.3, badgeText: '▲ +30%' }
        : { matched: false, multiplier: 0.8, badgeText: '▼ -20%' };
    case 'heater':
      return zone === 'mid'
        ? { matched: true, multiplier: 1.35, badgeText: '▲ 全車覆蓋' }
        : { matched: false, multiplier: 0.8, badgeText: '▼ 單區 -20%' };
    case 'turret':
      return zone === 'rear'
        ? { matched: true, multiplier: 1.35, badgeText: '▲ +35%' }
        : { matched: false, multiplier: 0.8, badgeText: '▼ -20%' };
    case 'storage':
      return zone === 'rear'
        ? { matched: true, multiplier: 2.0, badgeText: '▲ +100%' }
        : { matched: false, multiplier: 0.8, badgeText: '▼ -20%' };
  }
}
