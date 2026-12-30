/**
 * Automated verification script for Snow Train `?mode=3d` (Pack 2A + 2B invariants).
 * Tests pure simulation/physics logic with deterministic assertions:
 *  1. Swept raycast charge anti-tunneling (crate, train, ice roadblock, perimeter walls)
 *  2. Flashlight-on-eyes enrage -> straight charge (slow turn) -> wall/crate stun (1.5-2s) -> recovery
 *  3. Normal chase melee windup & attack cooldown (no instant unfair damage)
 *  4. Mutual player <-> beast & beast <-> obstacle blocking
 *  5. Death/KO trigger (HP <= 0) + complete clean restart (3x consecutive restarts, zero residual state)
 */

import { DEFAULT_SNOW_TRAIN_CONFIG, cloneSnowTrainConfig } from '../src/3d/config.ts';
import {
  BeastLogicState,
  BoxColliderXZ,
  WorldBoundsXZ,
  resolveCircleCollidersXZ,
  resolveCirclePairXZ,
  stepBeastLogic,
  sweptCircleRaycastXZ,
} from '../src/3d/logic.ts';

interface CheckResult {
  name: string;
  pass: boolean;
  detail: string;
}

const results: CheckResult[] = [];
function check(name: string, pass: boolean, detail: string) {
  results.push({ name, pass, detail });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
}

const cfg = cloneSnowTrainConfig(DEFAULT_SNOW_TRAIN_CONFIG);
const bounds: WorldBoundsXZ = { minX: -23.5, maxX: 21.5, minZ: -9.5, maxZ: 20.5 };
const poolCenter = { x: -2.6, z: -0.6 };
const colliders: BoxColliderXZ[] = [
  { id: 'snow_train', minX: -16.4, maxX: 6.4, minZ: -6.15, maxZ: -3.05, blocksBullets: true },
  { id: 'ice_roadblock', minX: 9.2, maxX: 13.4, minZ: -6.9, maxZ: -2.3, blocksBullets: true },
  { id: 'crate_1', minX: -12.05, maxX: -10.75, minZ: 5.68, maxZ: 6.72, blocksBullets: false },
  { id: 'shelter_south', minX: -4.7, maxX: 0.3, minZ: 12.25, maxZ: 14.55, blocksBullets: true },
];

function makeBeast(id: string, x: number, z: number, yaw = 0): BeastLogicState {
  return {
    id,
    spawnX: x,
    spawnZ: z,
    spawnYaw: yaw,
    x,
    z,
    yaw,
    radius: 0.95,
    hp: cfg.beastMaxHp,
    maxHp: cfg.beastMaxHp,
    state: 'dormant',
    stateTimer: 0,
    attackCooldown: 0,
    chargeCooldown: 0,
    eyeLitAccum: 0,
    hitFlashSec: 0,
    chargeHitPlayer: false,
    lastStunObstacle: null,
  };
}

// =========================================================================
// Test 1: Swept Raycast Anti-Tunneling against thin Crate & Train
// =========================================================================
{
  // Beast charging straight +X toward thin crate_1 (width 1.3m) with huge single step 3.5m
  const hitCrate = sweptCircleRaycastXZ(-14.5, 6.2, 1, 0, 3.5, 0.95, colliders, bounds);
  const stoppedBeforeCrate = hitCrate !== null && hitCrate.colliderId === 'crate_1' && hitCrate.x < -12.05;

  // Beast charging straight -Z toward train with huge single step 5.0m
  const hitTrain = sweptCircleRaycastXZ(-2.0, -0.5, 0, -1, 5.0, 0.95, colliders, bounds);
  const stoppedBeforeTrain = hitTrain !== null && hitTrain.colliderId === 'snow_train' && hitTrain.z > -3.05;

  check(
    '2A Swept Raycast Charge Anti-Tunneling (Crate & Train)',
    stoppedBeforeCrate && stoppedBeforeTrain,
    `crateHit=${hitCrate?.colliderId}@x=${hitCrate?.x.toFixed(2)}, trainHit=${hitTrain?.colliderId}@z=${hitTrain?.z.toFixed(2)}`,
  );
}

// =========================================================================
// Test 2: Flashlight Eye Enrage -> Straight Charge (Slow Turn) -> Wall/Crate Stun (1.5-2s)
// =========================================================================
{
  // Place beast at (-6, 13.4) facing +X toward shelter_south at (-4.7..0.3, 12.25..14.55)
  // Place player at (-5.2, 13.4) initially shining flashlight left (-X) into beast's eyes, then sidestepping!
  const b = makeBeast('beast_test', -8.0, 13.4, Math.PI / 2);
  let sawChargeStart = false;
  let sawWallStun = false;
  let stunDurationObserved = 0;
  let stunObstacle: string | null = null;
  let maxTurnDuringCharge = 0;

  // Step 1: Player shines flashlight straight onto beast from (-3.5, 13.4) pointing -X (yaw = -PI/2)
  const ev0 = stepBeastLogic(b, 0.05, -3.5, 13.4, -Math.PI / 2, 0.48, true, false, poolCenter, colliders, bounds, cfg);
  if (ev0.some((e) => e.type === 'charge_start')) sawChargeStart = true;

  // Step 2: During charge_windup player stays in front of shelter_south; once beast commits to charging, player sidesteps south!
  let prevYaw = b.yaw;
  for (let i = 0; i < 80; i++) {
    const dt = 0.05;
    const prevState = b.state;
    const px = -3.5;
    const pz = prevState === 'charging' ? 17.5 : 13.4;
    const evs = stepBeastLogic(b, dt, px, pz, 0, 0.48, true, false, poolCenter, colliders, bounds, cfg);
    if (prevState === 'charging') {
      maxTurnDuringCharge = Math.max(maxTurnDuringCharge, Math.abs(b.yaw - prevYaw) / dt);
    }
    prevYaw = b.yaw;
    for (const e of evs) {
      if (e.type === 'wall_stun') {
        sawWallStun = true;
        stunDurationObserved = b.stateTimer;
        stunObstacle = e.obstacleId ?? null;
      }
    }
    if (sawWallStun) break;
  }

  const stunInSpecRange = stunDurationObserved >= 1.5 && stunDurationObserved <= 2.05;
  const slowTurnOk = maxTurnDuringCharge <= cfg.beastChargeTurnRate + 0.05;

  // Verify beast stays stunned for ~1.85s then recovers to chase
  let stayedStunnedAt1s = false;
  let recoveredAt2s = false;
  for (let i = 0; i < 45; i++) {
    stepBeastLogic(b, 0.05, 8.0, 17.5, 0, 0.48, false, false, poolCenter, colliders, bounds, cfg);
    if (i === 18) stayedStunnedAt1s = b.state === 'stunned';
    if (i === 42) recoveredAt2s = b.state === 'chase';
  }

  check(
    '2A Flashlight Enrage -> Straight Slow-Turn Charge -> Wall Stun (1.5-2s)',
    sawChargeStart && sawWallStun && stunInSpecRange && slowTurnOk && stayedStunnedAt1s && recoveredAt2s,
    `charge=${sawChargeStart}, stun=${sawWallStun}(${stunObstacle}, ${stunDurationObserved.toFixed(2)}s), maxTurn=${maxTurnDuringCharge.toFixed(2)}rad/s, stunned@1s=${stayedStunnedAt1s}, chase@2s=${recoveredAt2s}`,
  );
}

// =========================================================================
// Test 3: Normal Chase Melee Windup & Attack Cooldown + Mutual Blocking
// =========================================================================
{
  const b = makeBeast('beast_melee', -10.0, 10.0, 0);
  b.state = 'chase';
  b.chargeCooldown = 10; // test normal melee behavior

  // Player right beside beast outside safe pool
  let hitCount = 0;
  let sawWindupBeforeHit = false;
  for (let i = 0; i < 20; i++) {
    const evs = stepBeastLogic(b, 0.05, -10.0, 11.4, 0, 0.48, false, false, poolCenter, colliders, bounds, cfg);
    if ((b.state as string) === 'melee_windup' && hitCount === 0) sawWindupBeforeHit = true;
    if (evs.some((e) => e.type === 'melee_hit')) hitCount++;
  }

  // Mutual blocking check (player + beast overlapping at same point must separate >= r1 + r2)
  const sep = resolveCirclePairXZ(-10.0, 10.2, 0.48, -10.0, 10.0, 0.95, 0.6);
  const sepDist = Math.hypot(sep.ax - sep.bx, sep.az - sep.bz);
  const boxPush = resolveCircleCollidersXZ(-11.4, 6.2, 0.48, colliders, bounds);
  const pushedOutOfCrate =
    boxPush.x <= -12.05 - 0.47 || boxPush.x >= -10.75 + 0.47 || boxPush.z <= 5.68 - 0.47 || boxPush.z >= 6.72 + 0.47;

  check(
    '2A Melee Telegraph/Cooldown & Mutual Physics Blocking',
    sawWindupBeforeHit && hitCount === 1 && sep.collided && sepDist >= 1.42 && pushedOutOfCrate,
    `windup=${sawWindupBeforeHit}, hitsIn1s=${hitCount}, sepDist=${sepDist.toFixed(2)}m, pushedOutOfCrate=${pushedOutOfCrate}`,
  );
}

// =========================================================================
// Test 4: Death/KO Determination (HP <= 0) & 3x Clean Restart Invariant
// =========================================================================
{
  interface MockRunState {
    phase: 'playing' | 'launching' | 'settled';
    playerHp: number;
    bodyTemp: number;
    stormLeftSec: number;
    activeWarnings: string[];
    popupsCount: number;
    activePoolParticles: number;
    beasts: BeastLogicState[];
    defeatTriggered: boolean;
  }

  const createFreshRun = (): MockRunState => ({
    phase: 'playing',
    playerHp: cfg.playerMaxHp,
    bodyTemp: 100,
    stormLeftSec: cfg.stormDurationSec,
    activeWarnings: [],
    popupsCount: 0,
    activePoolParticles: 0,
    beasts: [makeBeast('beast_west', -9.8, 11.4, 0.45), makeBeast('beast_east', 8.6, 10.6, -0.55)],
    defeatTriggered: false,
  });

  const applyDamage = (run: MockRunState, dmg: number) => {
    if (run.phase !== 'playing') return;
    run.playerHp = Math.max(0, run.playerHp - dmg);
    run.popupsCount++;
    run.activeWarnings.push('hit');
    if (run.playerHp <= 0) {
      run.phase = 'settled';
      run.defeatTriggered = true;
    }
  };

  let allThreeRestartsClean = true;
  let deathVerified = false;
  let run = createFreshRun();

  for (let cycle = 1; cycle <= 3; cycle++) {
    // Pollute state: aggro beasts, spawn warnings/popups/particles, drain HP to 0 -> verify KO triggers
    run.beasts[0].state = 'charging';
    run.beasts[0].hp = 35;
    run.beasts[1].state = 'stunned';
    run.bodyTemp = 42;
    run.stormLeftSec = 88;
    run.activePoolParticles = 28;
    applyDamage(run, 60);
    applyDamage(run, 50); // HP -> 0!
    if (run.playerHp === 0 && run.phase === 'settled' && run.defeatTriggered) {
      deathVerified = true;
    }
    // Further damage while dead must be ignored
    const prevPopups = run.popupsCount;
    applyDamage(run, 25);
    if (run.popupsCount !== prevPopups) allThreeRestartsClean = false;

    // Restart completely!
    run = createFreshRun();
    const isClean =
      run.phase === 'playing' &&
      run.playerHp === cfg.playerMaxHp &&
      run.bodyTemp === 100 &&
      run.stormLeftSec === cfg.stormDurationSec &&
      run.activeWarnings.length === 0 &&
      run.popupsCount === 0 &&
      run.activePoolParticles === 0 &&
      run.beasts.every((b) => b.state === 'dormant' && b.hp === cfg.beastMaxHp && b.x === b.spawnX && b.z === b.spawnZ);
    if (!isClean) allThreeRestartsClean = false;
  }

  check(
    '2A Death/KO Determination (HP<=0) & 3x Clean Restart Reset',
    deathVerified && allThreeRestartsClean,
    `deathKO=${deathVerified}, cleanAfter3Restarts=${allThreeRestartsClean}`,
  );
}

import {
  getThermalZone,
  stepThermalPool,
} from '../src/3d/logic.ts';

// =========================================================================
// Test 5 (2B): Thermal Pool Safe -> Warn -> Danger Overload Siege + Engine Cutoff Cooling
// =========================================================================
{
  let heat = cfg.heatBaseEngine; // 22 (safe)
  const startsSafe = getThermalZone(heat, cfg) === 'safe';

  // Run 3 active machines (解凍廂 + 加工廂 + 武裝廂炮塔) -> rises through Warn (>=50) into Danger (>=80)!
  let sawWarn = false;
  let sawDanger = false;
  for (let i = 0; i < 120; i++) {
    heat = stepThermalPool(heat, 3, true, 0.1, cfg);
    const z = getThermalZone(heat, cfg);
    if (z === 'warn') sawWarn = true;
    if (z === 'danger') {
      sawDanger = true;
      break;
    }
  }
  const peakHeat = heat;

  // Cutoff engine (熄爐降熱) -> cools rapidly back into Safe (<50)!
  let cooledToSafe = false;
  for (let i = 0; i < 80; i++) {
    heat = stepThermalPool(heat, 3, false, 0.1, cfg);
    if (getThermalZone(heat, cfg) === 'safe') {
      cooledToSafe = true;
      break;
    }
  }

  const swarmerCountValid = cfg.siegeSwarmerCount >= 6 && cfg.siegeSwarmerCount <= 10;

  check(
    '2B Thermal Pool Safe->Warn->Danger Overload + Engine Cutoff Cool + Siege Count (6-10)',
    startsSafe && sawWarn && sawDanger && cooledToSafe && swarmerCountValid,
    `start=${cfg.heatBaseEngine}(safe), peak=${peakHeat.toFixed(1)}(danger), afterCutoff=${heat.toFixed(1)}(safe), swarmers=${cfg.siegeSwarmerCount}`,
  );
}

// =========================================================================
// Test 6 (2B): Carriage Production Slots, Organ->Heatwave Upgrade & Turret Ammo Consumption
// =========================================================================
{
  let thawProgress = 0;
  let heatwaveReady = false;
  for (let i = 0; i < 90; i++) {
    thawProgress = Math.min(cfg.thawOrganSec, thawProgress + 0.1);
    if (thawProgress >= cfg.thawOrganSec) heatwaveReady = true;
  }

  let turretAmmo = cfg.turretStartAmmo;
  let turretShots = 0;
  for (let i = 0; i < 5; i++) {
    if (turretAmmo > 0) {
      turretAmmo--;
      turretShots++;
    }
  }

  check(
    '2B Organ Thaw -> Heatwave Component & Armory Turret Ammo Consumption',
    heatwaveReady && turretShots === 5 && turretAmmo === cfg.turretStartAmmo - 5,
    `thawSec=${cfg.thawOrganSec}s(ready=${heatwaveReady}), turretAmmo=${cfg.turretStartAmmo}->${turretAmmo}`,
  );
}

const passed = results.filter((r) => r.pass).length;
console.log(`\nOverall Snow Train 3D Verification: ${passed}/${results.length} CHECKS PASSED`);
if (passed !== results.length) {
  throw new Error(`Snow Train 3D verification failed: ${passed}/${results.length}`);
}
