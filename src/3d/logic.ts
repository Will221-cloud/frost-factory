/**
 * Pure TypeScript simulation & physics collision helpers for Snow Train `?mode=3d` (Pack 2A + 2B).
 * Zero DOM / WebGL dependency so `scripts/verify-3d.ts` can unit-test swept charge collisions,
 * beast state transitions (flashlight eye enrage -> straight charge -> wall stun -> overheated core),
 * death/KO & 3x clean restart invariants deterministically.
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
  t: number; // distance along ray [0..maxDist]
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

/**
 * Swept circle-vs-AABB & world-boundary lookahead raycast (Minkowski-expanded boxes).
 * Prevents high-speed charging beasts from tunneling through thin crates, walls, train, or ice roadblocks.
 */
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

  // 1. Check all Minkowski-expanded AABB obstacles (train, ice roadblock, crates, containers, snowdrifts)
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

  // 2. Check outer station perimeter boundary walls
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
  return {
    t: bestT,
    x: ox + nx * safeT,
    z: oz + nz * safeT,
    colliderId: bestId,
  };
}

/** Resolve circle-vs-AABB collisions on XZ ground plane (no external physics engine) */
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

/** Resolve mutual circle-vs-circle blocking (Player <-> Beast, Beast <-> Beast) */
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
  if (distSq >= minDist * minDist) {
    return { ax, az, bx, bz, collided: false };
  }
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

/** Shortest signed angle delta from angle `a` to angle `b` in [-PI, PI] */
export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let diff = (toRad - fromRad) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/** Check if player's flashlight SpotLight is shining onto a beast (and optionally directly into its eyes/front) */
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

  // Eyes face local +Z (sin(beast.yaw), cos(beast.yaw)); check if beast front faces generally toward player
  const bFrontX = Math.sin(beast.yaw);
  const bFrontZ = Math.cos(beast.yaw);
  const toPlayerX = -toBeastX;
  const toPlayerZ = -toBeastZ;
  const eyeDot = bFrontX * toPlayerX + bFrontZ * toPlayerZ;
  const hitEyes = eyeDot >= 0.12; // ~83° frontal vision arc of the beast's eyes
  return { inBeam, hitEyes, dist };
}

export interface BeastStepEvent {
  type: 'wake' | 'charge_start' | 'wall_stun' | 'melee_hit' | 'charge_hit';
  beastId: string;
  reason?: string;
  obstacleId?: string;
  damage?: number;
}

/**
 * Step a single Ice Beast's 2A behavior state machine + swept charge anti-tunneling collision.
 * Pure & deterministic — shared by runtime `src/3d/app.ts` and automated verification `scripts/verify-3d.ts`.
 */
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

  // 1. Dormant ice statue
  if (b.state === 'dormant') {
    if (distPlayer <= cfg.beastWakeProximityDist) {
      b.state = 'chase';
      b.stateTimer = 0;
      events.push({ type: 'wake', beastId: b.id, reason: '過於靠近' });
    } else if (lightCheck.inBeam) {
      b.state = 'charge_windup';
      b.stateTimer = cfg.beastChargeWindupSec;
      b.yaw = Math.atan2(dxToPlayer, dzToPlayer);
      b.chargeHitPlayer = false;
      events.push({ type: 'wake', beastId: b.id, reason: '手電筒照眼激怒' });
      events.push({ type: 'charge_start', beastId: b.id });
    }
    return events;
  }

  // 2. Stunned after crashing into wall/crate/train (1.5–2s overheated dorsal core window!)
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

  // 3. Charge windup telegraph (locks charge vector before bull-rush)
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

  // 4. Straight-line Charge with ultra-slow turning + SWEPT RAYCAST forward collision check!
  if (b.state === 'charging') {
    b.stateTimer -= dt;
    // Extremely slow turning during charge so player can sidestep & bait into walls/crates/train
    const targetYaw = Math.atan2(dxToPlayer, dzToPlayer);
    const turnDelta = shortestAngleDelta(b.yaw, targetYaw);
    const maxTurn = cfg.beastChargeTurnRate * dt;
    b.yaw += Math.max(-maxTurn, Math.min(maxTurn, turnDelta));

    const dirX = Math.sin(b.yaw);
    const dirZ = Math.cos(b.yaw);
    const stepDist = cfg.beastChargeSpeed * dt;

    // Swept lookahead raycast against ALL solid obstacles (train, ice roadblock, crates, shelters, perimeter)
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

    // Advance cleanly along charge vector
    b.x += dirX * stepDist;
    b.z += dirZ * stepDist;

    // Check impact against player during rush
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

  // 5. Normal melee windup telegraph (prevents instant unfair chip damage)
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

  // 6. Standard Chase state
  // Flashlight shining into beast's eyes builds enrage quickly -> triggers straight bull-rush charge!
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

  // Move toward player while respecting warm light pool safe boundary & solid colliders
  if (distPlayer > b.radius + playerRadius + 0.25) {
    const nxStep = (dxToPlayer / distPlayer) * cfg.beastSpeed * dt;
    const nzStep = (dzToPlayer / distPlayer) * cfg.beastSpeed * dt;
    let nx = b.x + nxStep;
    let nz = b.z + nzStep;

    // Respect warm orange safe island border during normal chase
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

  // Trigger melee windup when close & off cooldown
  if (distPlayer <= b.radius + playerRadius + 0.55 && !inLightPool && b.attackCooldown <= 0) {
    b.state = 'melee_windup';
    b.stateTimer = cfg.beastMeleeWindupSec;
  }

  return events;
}

/** Pure thermal pool zone helper (used by 2B runtime & verification tests) */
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
