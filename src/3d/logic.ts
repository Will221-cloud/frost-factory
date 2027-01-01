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
  inInterior = false,
  flankTarget?: { x: number; z: number },
  speedMul = 1,
): BeastStepEvent[] {
  const events: BeastStepEvent[] = [];
  if (b.state === 'dead') return events;

  if (b.attackCooldown > 0) b.attackCooldown = Math.max(0, b.attackCooldown - dt);
  if (b.chargeCooldown > 0) b.chargeCooldown = Math.max(0, b.chargeCooldown - dt);
  if (b.hitFlashSec > 0) b.hitFlashSec = Math.max(0, b.hitFlashSec - dt);

  // Pack 6 #2: Armored carriage door sealed -> cut off tracking/charging immediately, never clip train hull!
  if (inInterior) {
    if (b.state !== 'stunned') {
      b.state = 'dormant';
      b.stateTimer = 0;
      b.eyeLitAccum = 0;
      b.chargeHitPlayer = false;
    }
    const clamped = resolveCircleCollidersXZ(b.x, b.z, b.radius + 0.15, colliders, bounds);
    b.x = clamped.x;
    b.z = clamped.z;
    return events;
  }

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
    const stepDist = cfg.beastChargeSpeed * speedMul * dt;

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
    // A waypoint steers movement only. Melee and charge checks still target the real player.
    const dx = (flankTarget?.x ?? playerX) - b.x;
    const dz = (flankTarget?.z ?? playerZ) - b.z;
    const targetDist = Math.max(0.01, Math.hypot(dx, dz));
    let nx = b.x + (dx / targetDist) * cfg.beastSpeed * speedMul * dt;
    let nz = b.z + (dz / targetDist) * cfg.beastSpeed * speedMul * dt;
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
// 3B: Ecological Duo Logic — Flanking Frost Wolves & Vision-Frozen Stalker (Moths removed in Pack 6)
// =========================================================================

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
  flankTarget?: { x: number; z: number },
  speedMul = 1,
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
    const nx = w.x - (dxP / awayDist) * cfg.wolfSpeed * 1.25 * speedMul * dt;
    const nz = w.z - (dzP / awayDist) * cfg.wolfSpeed * 1.25 * speedMul * dt;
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
  const targetX = flankTarget?.x ?? (useFlankPoint ? playerX + Math.sin(flankYaw) * cfg.wolfFlankRadius * 0.6 : playerX);
  const targetZ = flankTarget?.z ?? (useFlankPoint ? playerZ + Math.cos(flankYaw) * cfg.wolfFlankRadius * 0.6 : playerZ);
  const tx = targetX - w.x;
  const tz = targetZ - w.z;
  const tDist = Math.max(0.01, Math.hypot(tx, tz));

  let nx = w.x + (tx / tDist) * cfg.wolfSpeed * speedMul * dt;
  let nz = w.z + (tz / tDist) * cfg.wolfSpeed * speedMul * dt;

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

// =========================================================================
// 5A & 5B: Turret Smoothing, Stuck Recovery, Anti-Cheese, LOS Occlusion,
//          2-Stage Sound Alert, Head/Body Part Damage, Silent Melee Backstab
// =========================================================================

/** 5A #1: Smooth Turret / Searchlight Yaw with near-distance deadzone (<= 1.5m holds angle) & max angular speed */
export function stepSmoothTurretYaw(
  currentYaw: number,
  originX: number,
  originZ: number,
  targetX: number,
  targetZ: number,
  dt: number,
  deadzoneMeters = 1.5,
  maxAngSpeed = 4.0,
  smoothLerp = 9.0,
): number {
  const dx = targetX - originX;
  const dz = targetZ - originZ;
  const dist = Math.hypot(dx, dz);
  if (dist <= deadzoneMeters || dist < 1e-4) {
    return currentYaw; // Near deadzone: hold angle cleanly without jitter!
  }
  const desired = Math.atan2(dx, dz);
  const delta = shortestAngleDelta(currentYaw, desired);
  const lerped = delta * Math.min(1, smoothLerp * dt);
  const maxStep = maxAngSpeed * dt;
  const clamped = Math.max(-maxStep, Math.min(maxStep, lerped));
  return currentYaw + clamped;
}

/** 5B: Line-of-Sight ray occlusion check against bullet-blocking covers on XZ plane */
export function hasLineOfSightXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  colliders: BoxColliderXZ[],
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.2) return true;
  const nx = dx / dist;
  const nz = dz / dist;
  for (const c of colliders) {
    if (!c.blocksBullets) continue;
    const t = rayIntersectBoxXZ(ax, az, nx, nz, c);
    if (t !== null && t > 0.08 && t < dist - 0.35) {
      return false; // Blocked by solid cover!
    }
  }
  return true;
}

/** 5B: Two-Stage Sound Alertness (`unaware` -> `suspicious` (?) -> `hostile` (!)) */
export type EnemyAlertStage = 'unaware' | 'suspicious' | 'hostile';

export function evaluateSoundAlert(
  current: EnemyAlertStage,
  distToSound: number,
  soundRadius: number,
): EnemyAlertStage {
  if (distToSound > soundRadius) return current;
  if (current === 'unaware') {
    return distToSound <= soundRadius * 0.42 ? 'hostile' : 'suspicious';
  }
  return 'hostile'; // Second sound within radius escalates suspicious -> hostile!
}

/** 5A #5: Stuck Obstacle Unstuck / Vault Recovery (speed ≈ 0 for >= 1.5s -> forced sidestep/vault) */
export interface StuckTrackable {
  x: number;
  z: number;
  radius: number;
  stuckTimer?: number;
}

export function stepStuckRecovery(
  e: StuckTrackable,
  prevX: number,
  prevZ: number,
  intendedDirX: number,
  intendedDirZ: number,
  isTryingToMove: boolean,
  dt: number,
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
  stuckThresholdSec = 1.5,
): boolean {
  if (!isTryingToMove) {
    e.stuckTimer = 0;
    return false;
  }
  const moved = Math.hypot(e.x - prevX, e.z - prevZ);
  const speed = moved / Math.max(1e-4, dt);
  if (speed < 0.38) {
    e.stuckTimer = (e.stuckTimer ?? 0) + dt;
    if (e.stuckTimer >= stuckThresholdSec) {
      e.stuckTimer = 0;
      const len = Math.max(1e-4, Math.hypot(intendedDirX, intendedDirZ));
      const nx = intendedDirX / len;
      const nz = intendedDirZ / len;
      // Try lateral edge-buffered sidestep (+perp, -perp) then vault forward past thin cover
      const candidates: Array<[number, number]> = [
        [e.x - nz * (e.radius + 1.15) + nx * 0.45, e.z + nx * (e.radius + 1.15) + nz * 0.45],
        [e.x + nz * (e.radius + 1.15) + nx * 0.45, e.z - nx * (e.radius + 1.15) + nz * 0.45],
        [e.x + nx * (e.radius + 1.85), e.z + nz * (e.radius + 1.85)],
      ];
      let best = { x: e.x, z: e.z, gain: -1 };
      for (const [cx, cz] of candidates) {
        const res = resolveCircleCollidersXZ(cx, cz, e.radius + 0.2, colliders, bounds);
        const gain = Math.hypot(res.x - e.x, res.z - e.z);
        if (gain > best.gain) best = { x: res.x, z: res.z, gain };
      }
      e.x = best.x;
      e.z = best.z;
      return true;
    }
  } else {
    e.stuckTimer = Math.max(0, (e.stuckTimer ?? 0) - dt * 1.5);
  }
  return false;
}

/** 5A #4: Safe-Zone Anti-Cheese Behavior — hit enemies retreat/flank to cover; heavy beasts ram pool border draining heat! */
export function computeAntiCheeseEvadeStep(
  ex: number,
  ez: number,
  playerX: number,
  playerZ: number,
  poolCenter: { x: number; z: number },
  poolRadius: number,
  speed: number,
  dt: number,
  isHeavyBeast: boolean,
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
  radius: number,
): { x: number; z: number; slammedPoolBorder: boolean } {
  const dxFromPool = ex - poolCenter.x;
  const dzFromPool = ez - poolCenter.z;
  const distPool = Math.max(0.01, Math.hypot(dxFromPool, dzFromPool));

  // Heavy Ice Beast can slam the light pool perimeter to drain train thermal pool!
  if (isHeavyBeast && distPool <= poolRadius + 1.45) {
    // Bounce back outward slightly after border ram so it doesn't freeze in place
    const nx = poolCenter.x + (dxFromPool / distPool) * (poolRadius + 2.4);
    const nz = poolCenter.z + (dzFromPool / distPool) * (poolRadius + 2.4);
    const res = resolveCircleCollidersXZ(nx, nz, radius + 0.15, colliders, bounds);
    return { x: res.x, z: res.z, slammedPoolBorder: true };
  }

  // Otherwise retreat outward + circle laterally away from player's firing line toward cover!
  const awayX = ex - playerX;
  const awayZ = ez - playerZ;
  const awayLen = Math.max(0.01, Math.hypot(awayX, awayZ));
  const rx = awayX / awayLen;
  const rz = awayZ / awayLen;
  const moveX = (rx * 0.72 - rz * 0.69) * speed * dt;
  const moveZ = (rz * 0.72 + rx * 0.69) * speed * dt;
  const res = resolveCircleCollidersXZ(ex + moveX, ez + moveZ, radius + 0.15, colliders, bounds);
  return { x: res.x, z: res.z, slammedPoolBorder: false };
}

/** 5B: Head vs Body Part Damage Computation */
export function computePartDamage(
  baseDmg: number,
  hitPart: 'head' | 'weakspot' | 'body' | 'shell',
  headshotMul = 1.8,
): { damage: number; isCritical: boolean } {
  if (hitPart === 'head') return { damage: Math.round(baseDmg * headshotMul), isCritical: true };
  if (hitPart === 'weakspot') return { damage: Math.round(baseDmg), isCritical: true };
  if (hitPart === 'body') return { damage: Math.round(baseDmg), isCritical: false };
  return { damage: 0, isCritical: false };
}

/** 5B: Silent Melee & Backstab Execution Evaluation */
export function evaluateMeleeHit(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  enemyX: number,
  enemyZ: number,
  enemyYaw: number,
  range: number,
  baseDmg: number,
  backstabMul = 2.8,
): { hit: boolean; isBackstab: boolean; damage: number } {
  const dx = enemyX - playerX;
  const dz = enemyZ - playerZ;
  const dist = Math.hypot(dx, dz);
  if (dist > range || dist < 1e-4) return { hit: false, isBackstab: false, damage: 0 };
  const pDirX = Math.sin(playerYaw);
  const pDirZ = Math.cos(playerYaw);
  const toEnemyX = dx / dist;
  const toEnemyZ = dz / dist;
  const coneDot = pDirX * toEnemyX + pDirZ * toEnemyZ;
  if (coneDot < 0.32) return { hit: false, isBackstab: false, damage: 0 }; // ~142 deg forward arc

  // Backstab if player is attacking along enemy's facing direction (from behind!)
  const eDirX = Math.sin(enemyYaw);
  const eDirZ = Math.cos(enemyYaw);
  const backDot = toEnemyX * eDirX + toEnemyZ * eDirZ;
  const isBackstab = backDot >= 0.32;
  return {
    hit: true,
    isBackstab,
    damage: Math.round(baseDmg * (isBackstab ? backstabMul : 1.0)),
  };
}

/** 5B: Deterministic 30-50% Random Cover/Crate Subset Selector (Fixed POIs + Non-Dead-End Randomization) */
export function selectRandomizedCoverIndices(totalAnchors: number, seed: number): number[] {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const indices = Array.from({ length: totalAnchors }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const minCount = Math.max(1, Math.ceil(totalAnchors * 0.3));
  const maxCount = Math.max(minCount, Math.floor(totalAnchors * 0.5));
  const count = minCount + Math.floor(nextRand() * (maxCount - minCount + 1));
  return indices.slice(0, count).sort((a, b) => a - b);
}

// =========================================================================
// Pack 6: Spare Device Rack (Zero-Cost Swap), Door-Seal Anti-Clip,
//         Protection Zone A (Thermal Radiation Soft Ring) + B (Searchlight Sweep Slow)
// =========================================================================

export type SpareDeviceType = Exclude<InteriorDeviceType, 'empty'>;

export interface SpareRackSwapResult {
  changed: boolean;
  rawSpent: number;
  slots: Record<string, InteriorDeviceType>;
  spareRack: SpareDeviceType[];
  stowedDevice: SpareDeviceType | null;
}

/**
 * Pack 6 #1: Device Spare Rack — Zero-Cost Swap, No Demolish/Rebuild!
 * - Setting `targetDevice = 'empty'` stows the currently installed device into `spareRack` (0 cost).
 * - Installing a device already in `spareRack` OR already installed on another slot costs 0 raw,
 *   and any device previously occupying `slotId` is automatically moved to `spareRack` (never lost!).
 * - Building a brand-new device spends `rawCost` and still preserves any displaced device in `spareRack`.
 */
export function swapSlotWithSpareRack(
  currentSlots: Record<string, InteriorDeviceType>,
  currentSpareRack: readonly SpareDeviceType[],
  slotId: string,
  targetDevice: InteriorDeviceType,
  rawAvailable: number,
  rawCost: number,
): SpareRackSwapResult {
  const nextSlots: Record<string, InteriorDeviceType> = { ...currentSlots };
  const nextRack: SpareDeviceType[] = [...currentSpareRack];
  const prevDev = nextSlots[slotId] ?? 'empty';

  if (prevDev === targetDevice) {
    return { changed: false, rawSpent: 0, slots: nextSlots, spareRack: nextRack, stowedDevice: null };
  }

  // Stow current slot device into Spare Rack (0 cost!)
  if (targetDevice === 'empty') {
    if (prevDev !== 'empty' && !nextRack.includes(prevDev)) {
      nextRack.push(prevDev);
    }
    nextSlots[slotId] = 'empty';
    return {
      changed: true,
      rawSpent: 0,
      slots: nextSlots,
      spareRack: nextRack,
      stowedDevice: prevDev === 'empty' ? null : prevDev,
    };
  }

  const rackIdx = nextRack.indexOf(targetDevice);
  const otherSlotId = Object.keys(nextSlots).find((id) => id !== slotId && nextSlots[id] === targetDevice) ?? null;
  const isOwned = rackIdx >= 0 || otherSlotId !== null;
  const costToPay = isOwned ? 0 : Math.max(0, rawCost);

  if (costToPay > rawAvailable) {
    return { changed: false, rawSpent: 0, slots: nextSlots, spareRack: nextRack, stowedDevice: null };
  }

  if (rackIdx >= 0) {
    nextRack.splice(rackIdx, 1);
  }
  if (otherSlotId) {
    nextSlots[otherSlotId] = 'empty';
  }

  let stowedDevice: SpareDeviceType | null = null;
  if (prevDev !== 'empty') {
    stowedDevice = prevDev;
    if (!nextRack.includes(prevDev)) nextRack.push(prevDev);
  }

  nextSlots[slotId] = targetDevice;
  return {
    changed: true,
    rawSpent: costToPay,
    slots: nextSlots,
    spareRack: nextRack,
    stowedDevice,
  };
}

/**
 * Pack 6 #4A+B: Thermal Radiation Soft Protection Radius linked to Thermal Pool + Heater + Searchlight Expansion!
 */
export function computeThermalProtectionRadius(
  thermalHeat: number,
  heaterMultiplier: number,
  searchlightActive: boolean,
  searchlightMultiplier: number,
  cfg: SnowTrainConfig,
): number {
  const clampedHeat = Math.max(0, Math.min(100, thermalHeat));
  let radius = cfg.poolRadiusMin + clampedHeat * cfg.poolHeatRadiusScale;
  if (heaterMultiplier > 0) {
    radius *= heaterMultiplier >= 1 ? 1.2 : 1.07;
  }
  if (searchlightActive) {
    radius += cfg.searchlightExpandMeters * Math.max(0.8, searchlightMultiplier || 1);
  }
  return Number(radius.toFixed(2));
}

// Both sweep and overload use this same 30° cone, including the ground mesh.
export const SEARCHLIGHT_HALF_ANGLE = Math.PI / 12;

/**
 * Pack 6 #4B: Checks whether a ground point (ex, ez) lies inside the active Searchlight sweep cone.
 */
export function isPointInSearchlightBeam(
  ex: number,
  ez: number,
  originX: number,
  originZ: number,
  beamYaw: number,
  maxDist: number,
  halfAngleRad = SEARCHLIGHT_HALF_ANGLE,
): boolean {
  const dx = ex - originX;
  const dz = ez - originZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.1 || dist > maxDist) return false;
  const bx = Math.sin(beamYaw);
  const bz = Math.cos(beamYaw);
  const dot = bx * (dx / dist) + bz * (dz / dist);
  return dot >= Math.cos(halfAngleRad);
}

/** Slow locomotion only. Timers, attack windups and collision resolution run at full speed. */
export function searchlightSpeedMultiplier(lit: boolean, overloaded: boolean, guarding: boolean, cfg: SnowTrainConfig): number {
  if (!lit) return 1;
  const slow = (1 - cfg.searchlightSpeedMul) * (overloaded ? 1.75 : 1);
  return Math.max(0.25, 1 - slow * (guarding ? 0.3 : 1));
}

export interface ProtectionZoneResult {
  x: number;
  z: number;
  inThermalRing: boolean;
  inSearchlightBeam: boolean;
  searchlightSpeedMul: number;
  burnDamage: number;
  heatDrained: number;
  repelled: boolean;
}

/**
 * Pack 6 #4A+B: Evaluates Soft Thermal Radiation Ring (burn + repel; heavy beasts hard-ram & drain heat)
 * AND Searchlight Sweep Cone (slows movement without displacement).
 */
export function evaluateProtectionZoneEffect(
  ex: number,
  ez: number,
  radius: number,
  isHeavyBeast: boolean,
  canShockDrain: boolean,
  poolCenter: { x: number; z: number },
  poolRadius: number,
  searchlightActive: boolean,
  searchlightOrigin: { x: number; z: number },
  searchlightYaw: number,
  searchlightRange: number,
  dt: number,
  colliders: BoxColliderXZ[],
  bounds: WorldBoundsXZ,
  cfg: SnowTrainConfig,
): ProtectionZoneResult {
  let nx = ex;
  let nz = ez;
  let burnDamage = 0;
  let heatDrained = 0;
  let repelled = false;

  const pdx = nx - poolCenter.x;
  const pdz = nz - poolCenter.z;
  const pDist = Math.hypot(pdx, pdz);
  const inThermalRing = pDist < poolRadius + radius * 0.35;

  if (inThermalRing) {
    const dirX = pDist > 0.01 ? pdx / pDist : 0;
    const dirZ = pDist > 0.01 ? pdz / pDist : 1;
    burnDamage = cfg.poolBurnDps * dt;
    if (isHeavyBeast && canShockDrain) {
      // Heavy beast hard-rams into the thermal ring -> drains train thermal heat, then recoils!
      heatDrained = cfg.safePoolShockDrain;
      nx += dirX * Math.max(1.35, cfg.poolRepelSpeed * dt * 2.2);
      nz += dirZ * Math.max(1.35, cfg.poolRepelSpeed * dt * 2.2);
      repelled = true;
    } else {
      // Soft thermal radiation pushback: scalds enemy and drives them back out of the ring!
      const pushMul = isHeavyBeast ? 0.65 : 1.0;
      nx += dirX * cfg.poolRepelSpeed * pushMul * dt;
      nz += dirZ * cfg.poolRepelSpeed * pushMul * dt;
      repelled = true;
    }
  }

  const inSearchlightBeam =
    searchlightActive &&
    isPointInSearchlightBeam(nx, nz, searchlightOrigin.x, searchlightOrigin.z, searchlightYaw, searchlightRange);

  const searchlightSpeedMul = searchlightSpeedMultiplier(inSearchlightBeam, false, false, cfg);

  if (repelled) {
    const res = resolveCircleCollidersXZ(nx, nz, radius, colliders, bounds);
    nx = res.x;
    nz = res.z;
  }

  return { x: nx, z: nz, inThermalRing, inSearchlightBeam, searchlightSpeedMul, burnDamage, heatDrained, repelled };
}

/**
 * Pack 6 #2: Guarantees an enemy never clips inside the solid train hull collider (`snow_train`),
 * even after unstuck vaulting or knockback!
 */
export function enforceNoTrainWallClip(
  x: number,
  z: number,
  radius: number,
  trainCollider: BoxColliderXZ,
  bounds: WorldBoundsXZ,
): { x: number; z: number; clipped: boolean } {
  const pad = radius + 0.12;
  const inside =
    x > trainCollider.minX - pad &&
    x < trainCollider.maxX + pad &&
    z > trainCollider.minZ - pad &&
    z < trainCollider.maxZ + pad;
  if (!inside) return { x, z, clipped: false };
  const res = resolveCircleCollidersXZ(x, z, pad, [trainCollider], bounds);
  return { x: res.x, z: res.z, clipped: true };
}


