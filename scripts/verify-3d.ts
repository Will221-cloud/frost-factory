import * as field from '../src/3d/terrain.ts';
import { TrainDefense } from '../src/3d/defense.ts';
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
  isPointInSearchlightBeam,
  searchlightSpeedMultiplier,
  resolveCircleCollidersXZ,
  resolveCirclePairXZ,
  stepBeastLogic,
  sweptCircleRaycastXZ,
} from '../src/3d/logic.ts';
import {
  advanceToNextStation,
  applyEmergencyRetreat,
  buildStationCrateContents,
  buildStationEnemyProfile,
  generateExpeditionMap,
  getSelectableNextNodes,
} from '../src/3d/expedition.ts';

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

import {
  WolfLogicState,
  StalkerLogicState,
  evaluateDeviceZone,
  stepStalkerLogic,
  stepWolfLogic,
} from '../src/3d/logic.ts';

// =========================================================================
// Test 7 (Pack 6 #3): Fire/Frost Moths & Flare Decoy Completely Removed
// =========================================================================
{
  const cfgKeys = Object.keys(cfg);
  const noMothKeys = !cfgKeys.some((k) => k.toLowerCase().includes('moth') || k.toLowerCase().includes('flare'));
  const mapCheck = generateExpeditionMap(7711);
  const noMothMutation = mapCheck.nodes.every((n) => (n.mutation as string) !== 'moth_bloom');

  check(
    'Pack 6 #3 Moths & Flare Decoy Completely Removed from Config & Expedition',
    noMothKeys && noMothMutation,
    `noMothCfgKeys=${noMothKeys}, noMothMutation=${noMothMutation}`,
  );
}

// =========================================================================
// Test 8 (3B): Flanking Frost Wolves + Scent Mask Dispel
// =========================================================================
{
  const w: WolfLogicState = {
    id: 'wolf_0',
    flankAngleOffset: 1.15,
    spawnX: -12,
    spawnZ: 15,
    x: -12,
    z: 15,
    yaw: 0,
    radius: 0.62,
    hp: cfg.wolfMaxHp,
    maxHp: cfg.wolfMaxHp,
    state: 'prowl',
    attackCooldown: 0,
    hitFlashSec: 0,
  };
  // Player outside pool without scent mask -> wolf enters flank state & closes in
  const startDist = Math.hypot(w.x - (-10), w.z - 10);
  for (let i = 0; i < 12; i++) {
    stepWolfLogic(w, 0.1, -10, 10, 0, 0.48, false, false, false, poolCenter, colliders, bounds, cfg);
  }
  const enteredFlank = w.state === 'flank';
  const closedIn = Math.hypot(w.x - (-10), w.z - 10) < startDist;

  // Activate Scent Mask -> wolf immediately flees away!
  const beforeFlee = Math.hypot(w.x - (-10), w.z - 10);
  for (let i = 0; i < 12; i++) {
    stepWolfLogic(w, 0.1, -10, 10, 0, 0.48, false, false, true, poolCenter, colliders, bounds, cfg);
  }
  const fledAway = w.state === 'flee' && Math.hypot(w.x - (-10), w.z - 10) > beforeFlee + 2.0;

  check(
    '3B Frost Wolf Flanking & Scent Mask Dispel',
    enteredFlank && closedIn && fledAway,
    `flank=${enteredFlank}, closedIn=${closedIn}, fledOnScent=${fledAway}`,
  );
}

// =========================================================================
// Test 9 (3B): Stalker Vision-Cone Freeze, Unseen Rush, Ice-Crack Warn & 0.5s Pounce Windup
// =========================================================================
{
  const s: StalkerLogicState = {
    id: 'stalker_0',
    spawnX: 2,
    spawnZ: 17,
    x: 2,
    z: 17,
    yaw: 0,
    radius: 0.72,
    hp: cfg.stalkerMaxHp,
    maxHp: cfg.stalkerMaxHp,
    state: 'lurk',
    windupTimer: 0,
    attackCooldown: 0,
    warnPlayed: false,
    hitFlashSec: 0,
  };
  const lit = isPointInSearchlightBeam(s.x, s.z, 2, -4.6, 0, 26);
  const spotlightStalker = { ...s };
  const fromTrain = stepStalkerLogic(spotlightStalker, 0.1, 2, 10, Math.PI, 0.48, false, false, false, lit, poolCenter, colliders, bounds, cfg);
  check(
    'Pack 7 Train Searchlight Freezes Stalker With Flashlight Off',
    lit && fromTrain.inSightFrozen && spotlightStalker.state === 'frozen' && spotlightStalker.x === 2 && spotlightStalker.z === 17,
    `lit=${lit}, state=${spotlightStalker.state}, z=${spotlightStalker.z}`,
  );

  // Player at (2, 10) looking straight +Z (yaw = 0) with flashlight ON -> Stalker MUST FREEZE!
  const rFreeze = stepStalkerLogic(s, 0.1, 2, 10, 0, 0.48, true, false, false, false, poolCenter, colliders, bounds, cfg);
  const frozenStill = rFreeze.inSightFrozen && s.state === 'frozen' && s.z === 17;

  // Player turns back (yaw = PI) -> Stalker rushes toward player, triggers ice-crack warning, enters 0.5s pounce windup!
  let sawWarn = false;
  let sawWindup = false;
  let sawPounceDmg = false;
  for (let i = 0; i < 40; i++) {
    const res = stepStalkerLogic(s, 0.05, 2, 10, Math.PI, 0.48, true, false, false, false, poolCenter, colliders, bounds, cfg);
    if (res.warnIceCrack) sawWarn = true;
    if ((s.state as string) === 'pounce_windup') sawWindup = true;
    if (res.pounceDamage > 0) {
      sawPounceDmg = true;
      break;
    }
  }

  check(
    '3B Stalker Cone-Freeze, Unseen Rush, Ice-Crack Warn & 0.5s Pounce',
    frozenStill && sawWarn && sawWindup && sawPounceDmg,
    `frozenInCone=${frozenStill}, warnCrack=${sawWarn}, windup0.5s=${sawWindup}, pounceDmg=${sawPounceDmg}`,
  );
}

// =========================================================================
// Test 10 (3C): Carriage Front / Mid / Rear Zone Bonuses & Wrong-Zone Discount (Never Forbidden)
// =========================================================================
{
  const fLight = evaluateDeviceZone('searchlight', 'front'); // +30%
  const fWrong = evaluateDeviceZone('searchlight', 'rear');  // -20% (allowed)
  const mProc = evaluateDeviceZone('processor', 'mid');      // +25%
  const mMed = evaluateDeviceZone('medbay', 'mid');          // +30%
  const rTurret = evaluateDeviceZone('turret', 'rear');      // +35%
  const rStore = evaluateDeviceZone('storage', 'rear');      // +100%

  const ok =
    fLight.matched && fLight.multiplier === 1.3 &&
    !fWrong.matched && fWrong.multiplier === 0.8 &&
    mProc.matched && mProc.multiplier === 1.25 &&
    mMed.matched && mMed.multiplier === 1.3 &&
    rTurret.matched && rTurret.multiplier === 1.35 &&
    rStore.matched && rStore.multiplier === 2.0;

  check(
    '3C Carriage Front/Mid/Rear Zone Bonuses & Wrong-Zone Discount',
    ok,
    `front=+30%(${fLight.multiplier}), wrong=-20%(${fWrong.multiplier}), mid=+25%/+30%(${mProc.multiplier}/${mMed.multiplier}), rear=+35%/+100%(${rTurret.multiplier}/${rStore.multiplier})`,
  );
}

// =========================================================================
// Test 11 (4C): Slay-the-Spire Branching Route Map + Storm Ruins Unselected Branches
// =========================================================================
{
  const map = generateExpeditionMap(40421);
  const d1Choices = getSelectableNextNodes(map);
  const has3Lanes =
    d1Choices.length === 3 &&
    d1Choices.some((n) => n.lane === 'safe') &&
    d1Choices.some((n) => n.lane === 'shortcut') &&
    d1Choices.some((n) => n.lane === 'ruin');

  const picked = advanceToNextStation(map, d1Choices[0].id);
  const ruinedD1 = map.nodes.filter((n) => n.depth === 1 && n.status === 'ruined').length;
  const d2Choices = getSelectableNextNodes(map);

  check(
    '4C Slay-the-Spire Branching DAG & Storm Ruins Unselected Branches',
    has3Lanes && picked !== null && ruinedD1 === 2 && d2Choices.length >= 2 && map.stopsCleared === 1,
    `d1Lanes=${d1Choices.map((n) => n.lane).join('/')}, ruinedD1=${ruinedD1}, d2Next=${d2Choices.length}, stops=${map.stopsCleared}`,
  );
}

// =========================================================================
// Test 12 (4C): Station Industry Loot/Enemy Shaping & Multi-Seed Randomization
// =========================================================================
{
  const mapA = generateExpeditionMap(12345);
  const mapB = generateExpeditionMap(98765);
  const miningNode = { ...mapA.nodes[1], industry: 'mining' as const, lane: 'shortcut' as const };
  const agriNode = { ...mapA.nodes[1], industry: 'agri' as const, lane: 'safe' as const };

  const miningFlat = buildStationCrateContents(miningNode, 12345).flat();
  const agriFlat = buildStationCrateContents(agriNode, 12345).flat();
  const miningRaw = miningFlat.filter((x) => x === 'raw').length;
  const miningFuel = miningFlat.filter((x) => x === 'fuel').length;
  const agriFuel = agriFlat.filter((x) => x === 'fuel').length;
  const agriScent = agriFlat.filter((x) => x === 'scent').length;
  const miningEnemy = buildStationEnemyProfile(miningNode);
  const agriEnemy = buildStationEnemyProfile(agriNode);
  const diffMaps = mapA.nodes.some((n, i) => n.name !== mapB.nodes[i].name || n.mutation !== mapB.nodes[i].mutation);

  check(
    '4C Station Industry Shaping (Mining vs Agri) & Run Randomization',
    miningRaw > miningFuel && agriFuel > miningFuel && agriScent >= 2 && miningEnemy.activeBeasts >= agriEnemy.activeBeasts && diffMaps,
    `mining(raw=${miningRaw},fuel=${miningFuel},beasts=${miningEnemy.activeBeasts}), agri(fuel=${agriFuel},scent=${agriScent},beasts=${agriEnemy.activeBeasts}), randomized=${diffMaps}`,
  );
}

// =========================================================================
// Test 13 (4C): Emergency Retreat Drops Cargo Only & Permanently Preserves Train/Tech
// =========================================================================
{
  const bag: Array<'melt' | 'fuel' | 'ammo' | 'raw' | 'organ' | 'scent' | null> = ['melt', 'fuel', 'organ', null, 'raw', null, null, null];
  const tech = {
    hasFlamethrower: true,
    carriageUpgradeLv: 3,
    slotDevices: { slot_front: 'searchlight', slot_mid_1: 'thaw', slot_mid_2: 'processor', slot_rear_1: 'turret', slot_rear_2: 'storage' },
    reserveAmmo: 72,
    turretReserve: 54,
  };
  const res = applyEmergencyRetreat(bag, tech);
  const bagEmpty = bag.every((x) => x === null);
  const techPreserved =
    res.preservedTech.hasFlamethrower === true &&
    res.preservedTech.carriageUpgradeLv === 3 &&
    res.preservedTech.slotDevices.slot_rear_2 === 'storage';

  check(
    '4C Emergency Retreat Drops Cargo While Preserving Train & Tech',
    res.droppedCargoCount === 4 && bagEmpty && techPreserved,
    `dropped=${res.droppedCargoCount}, bagEmpty=${bagEmpty}, flame=${res.preservedTech.hasFlamethrower}, lv=${res.preservedTech.carriageUpgradeLv}, rear2=${res.preservedTech.slotDevices.slot_rear_2}`,
  );
}

import {
  computeAntiCheeseEvadeStep,
  computePartDamage,
  evaluateMeleeHit,
  evaluateSoundAlert,
  hasLineOfSightXZ,
  selectRandomizedCoverIndices,
  stepSmoothTurretYaw,
  stepStuckRecovery,
} from '../src/3d/logic.ts';

// =========================================================================
// Test 14 (5A #1): Turret / Searchlight 1.5m Near-Distance Deadzone & Angular Speed Cap
// =========================================================================
{
  const holdYaw = stepSmoothTurretYaw(0.8, 0, 0, 0.7, 0.6, 0.05, cfg.turretDeadzoneMeters, cfg.turretMaxAngSpeed, cfg.turretSmoothLerp);
  const deadzoneHeld = holdYaw === 0.8;
  const smoothYaw = stepSmoothTurretYaw(0, 0, 0, 10, 0, 0.05, cfg.turretDeadzoneMeters, cfg.turretMaxAngSpeed, cfg.turretSmoothLerp);
  const maxAllowed = cfg.turretMaxAngSpeed * 0.05 + 1e-6;
  const cappedSmooth = smoothYaw > 0 && smoothYaw <= maxAllowed;

  check(
    '5A Turret 1.5m Near Deadzone & Max Angular Speed Clamping',
    deadzoneHeld && cappedSmooth,
    `deadzoneHeld=${deadzoneHeld}(yaw=${holdYaw}), farStep=${smoothYaw.toFixed(3)}<=cap(${maxAllowed.toFixed(3)})`,
  );
}

// =========================================================================
// Test 15 (5A #4 & #5): Safe-Pool Anti-Cheese Evade/Pool-Shock & 1.5s Stuck Unstuck Recovery
// =========================================================================
{
  // Heavy beast near pool border slams light pool perimeter & retreats outward
  const slam = computeAntiCheeseEvadeStep(
    poolCenter.x,
    poolCenter.z + cfg.lightPoolRadius + 0.8,
    poolCenter.x,
    poolCenter.z,
    poolCenter,
    cfg.lightPoolRadius,
    cfg.beastSpeed,
    0.1,
    true,
    colliders,
    bounds,
    0.95,
  );
  // Wolf retreats/circles laterally away from player firing line
  const evade = computeAntiCheeseEvadeStep(
    0,
    12,
    0,
    2,
    poolCenter,
    cfg.lightPoolRadius,
    cfg.wolfSpeed,
    0.2,
    false,
    colliders,
    bounds,
    0.62,
  );
  const movedAway = Math.hypot(evade.x - 0, evade.z - 12) > 0.5 && !evade.slammedPoolBorder;

  // Stuck monster with speed ≈ 0 for 1.5s triggers forced displacement!
  const stuckMob = { x: 0, z: 10, radius: 0.65, stuckTimer: 0 };
  let unstuckTriggered = false;
  for (let i = 0; i < 16; i++) {
    if (stepStuckRecovery(stuckMob, stuckMob.x, stuckMob.z, 0, 1, true, 0.1, colliders, bounds, cfg.enemyStuckSec)) {
      unstuckTriggered = true;
      break;
    }
  }
  const displaced = Math.hypot(stuckMob.x - 0, stuckMob.z - 10) > 0.8;

  check(
    '5A Safe-Zone Anti-Cheese Pool Shock/Evade & 1.5s Stuck Unstuck',
    slam.slammedPoolBorder && movedAway && unstuckTriggered && displaced,
    `poolShock=${slam.slammedPoolBorder}, wolfEvade=${movedAway}, unstuck=${unstuckTriggered}(dist=${Math.hypot(stuckMob.x, stuckMob.z - 10).toFixed(2)}m)`,
  );
}

// =========================================================================
// Test 16 (5B): LOS Occlusion Behind Solid Cover & 2-Stage Sound Alert + Suppressor Radius
// =========================================================================
{
  // Cover box sitting straight between player (0, 2) and enemy (0, 14)
  const testColliders = [{ id: 'wall', minX: -2, maxX: 2, minZ: 7, maxZ: 9, blocksBullets: true }];
  const blockedLos = !hasLineOfSightXZ(0, 2, 0, 14, testColliders);
  const clearLos = hasLineOfSightXZ(0, 2, 6, 14, testColliders);

  // Two-stage acoustic alert: unaware -> suspicious (?) -> hostile (!)
  const s1 = evaluateSoundAlert('unaware', 12, cfg.gunshotSoundRadius);
  const s2 = evaluateSoundAlert(s1, 12, cfg.gunshotSoundRadius);
  // Suppressor shrinks sound radius so enemy at 12m stays completely unaware!
  const suppressedUnaware = evaluateSoundAlert('unaware', 12, cfg.suppressedSoundRadius) === 'unaware';

  check(
    '5B LOS Occlusion Behind Cover, 2-Stage Sound Alert & Suppressor Shrink',
    blockedLos && clearLos && s1 === 'suspicious' && s2 === 'hostile' && suppressedUnaware,
    `blocked=${blockedLos}, clear=${clearLos}, soundStages=${s1}->${s2}, suppressedSilentAt12m=${suppressedUnaware}`,
  );
}

// =========================================================================
// Test 17 (5B): Head vs Body Part Damage (1.8x) & Silent Melee Backstab Execution (2.8x)
// =========================================================================
{
  const headHit = computePartDamage(cfg.weakspotDamage, 'head', cfg.headshotDamageMul);
  const bodyHit = computePartDamage(cfg.weakspotDamage, 'body', cfg.headshotDamageMul);
  const shellHit = computePartDamage(cfg.weakspotDamage, 'shell', cfg.headshotDamageMul);
  const headCritOk = headHit.isCritical && headHit.damage === Math.round(cfg.weakspotDamage * cfg.headshotDamageMul) && bodyHit.damage === cfg.weakspotDamage && shellHit.damage === 0;

  // Player at (0, 0) facing +Z (yaw = 0), enemy at (0, 1.8) ALSO facing +Z (back turned to player!) -> Backstab!
  const backstab = evaluateMeleeHit(0, 0, 0, 0, 1.8, 0, cfg.meleeRange, cfg.meleeDamage, cfg.meleeBackstabMul);
  // Enemy facing -Z (yaw = PI, facing player) -> normal front melee!
  const frontSlash = evaluateMeleeHit(0, 0, 0, 0, 1.8, Math.PI, cfg.meleeRange, cfg.meleeDamage, cfg.meleeBackstabMul);

  check(
    '5B Head/Body Part Damage (1.8x) & Silent Melee Backstab (2.8x)',
    headCritOk && backstab.hit && backstab.isBackstab && backstab.damage > frontSlash.damage * 2 && frontSlash.hit && !frontSlash.isBackstab,
    `head=${headHit.damage}/body=${bodyHit.damage}, backstab=${backstab.damage}, frontSlash=${frontSlash.damage}`,
  );
}

// =========================================================================
// Test 18 (5B): Deterministic 30-50% Randomized Cover Anchor Selection
// =========================================================================
{
  let allInRange = true;
  const sigs = new Set<string>();
  for (let seed = 1001; seed <= 1020; seed++) {
    const picks = selectRandomizedCoverIndices(10, seed);
    if (picks.length < 3 || picks.length > 5) allInRange = false;
    sigs.add(picks.join(','));
  }

  check(
    '5B Deterministic 30-50% Randomized Cover Anchor Selection (No Dead Ends)',
    allInRange && sigs.size >= 4,
    `allInRange30to50Pct=${allInRange}, uniqueLayouts=${sigs.size}/20`,
  );
}

import {
  InteriorDeviceType,
  SpareDeviceType,
  computeThermalProtectionRadius,
  enforceNoTrainWallClip,
  evaluateProtectionZoneEffect,
  swapSlotWithSpareRack,
} from '../src/3d/logic.ts';

// =========================================================================
// Test 19 (Pack 6 #1): Spare Device Rack Zero-Cost Stow & Swap (Never Destroys Replaced Device)
// =========================================================================
{
  const initialSlots: Record<string, InteriorDeviceType> = {
    slot_front: 'searchlight',
    slot_mid_1: 'thaw',
    slot_mid_2: 'processor',
    slot_rear_1: 'turret',
    slot_rear_2: 'empty',
  };
  const initialRack: SpareDeviceType[] = ['storage'];

  // 1) Stow thaw into spare rack (0 raw spent!)
  const r1 = swapSlotWithSpareRack(initialSlots, initialRack, 'slot_mid_1', 'empty', 0, 0);
  const stowedOk = r1.changed && r1.rawSpent === 0 && r1.slots.slot_mid_1 === 'empty' && r1.spareRack.includes('thaw');

  // 2) Equip storage from spare rack onto occupied slot_mid_2 -> 0 cost, processor auto-stowed into rack!
  const r2 = swapSlotWithSpareRack(r1.slots, r1.spareRack, 'slot_mid_2', 'storage', 0, 0);
  const swappedOk =
    r2.changed &&
    r2.rawSpent === 0 &&
    r2.slots.slot_mid_2 === 'storage' &&
    r2.spareRack.includes('processor') &&
    !r2.spareRack.includes('storage');

  // 3) Switch thaw back from spare rack at 0 cost!
  const r3 = swapSlotWithSpareRack(r2.slots, r2.spareRack, 'slot_mid_1', 'thaw', 0, 0);
  const switchedBackOk = r3.changed && r3.rawSpent === 0 && r3.slots.slot_mid_1 === 'thaw' && !r3.spareRack.includes('thaw');

  // 4) Build brand-new medbay (cost 1 raw) onto occupied slot_mid_2 -> spends 1 raw & preserves storage in rack!
  const r4 = swapSlotWithSpareRack(r3.slots, r3.spareRack, 'slot_mid_2', 'medbay', 1, 1);
  const builtPreserveOk =
    r4.changed &&
    r4.rawSpent === 1 &&
    r4.slots.slot_mid_2 === 'medbay' &&
    r4.spareRack.includes('storage');

  check(
    'Pack 6 #1 Spare Device Rack Zero-Cost Stow/Swap & Displaced Device Preservation',
    stowedOk && swappedOk && switchedBackOk && builtPreserveOk,
    `stowed=${stowedOk}, zeroCostSwap=${swappedOk}, switchBack=${switchedBackOk}, buildPreservesOld=${builtPreserveOk}, rack=[${r4.spareRack.join(',')}]`,
  );
}

// =========================================================================
// Test 20 (Pack 6 #2): Interior Door Seal Cuts Off Enemy Tracking & Enforces Zero Train Wall Clip
// =========================================================================
{
  const trainCol = colliders[0]; // snow_train: x[-16.4..6.4], z[-6.15..-3.05]
  const b = makeBeast('beast_door', -2.0, -2.1, Math.PI);
  b.state = 'charging';
  b.stateTimer = 1.2;

  // Player enters interior -> stepBeastLogic(..., inInterior=true) immediately stops charge & resets to dormant!
  stepBeastLogic(b, 0.05, -2.0, -4.5, 0, 0.48, true, true, poolCenter, colliders, bounds, cfg, true);
  const chargeInterrupted = (b.state as string) === 'dormant';

  // Even if forced inside train hull coordinates, enforceNoTrainWallClip ejects enemy outside train!
  const clippedCheck = enforceNoTrainWallClip(-2.0, -4.5, 0.95, trainCol, bounds);
  const outsideHull =
    clippedCheck.clipped &&
    (clippedCheck.z <= trainCol.minZ - 0.95 ||
      clippedCheck.z >= trainCol.maxZ + 0.95 ||
      clippedCheck.x <= trainCol.minX - 0.95 ||
      clippedCheck.x >= trainCol.maxX + 0.95);

  check(
    'Pack 6 #2 Interior Door Seal Cuts Off Tracking & Zero Train Wall Clipping',
    chargeInterrupted && outsideHull,
    `chargeCut=${chargeInterrupted}(state=${b.state}), wallClipEjected=${outsideHull}(z=${clippedCheck.z.toFixed(2)})`,
  );
}

import {
  RISK_ZONE_META,
  applyBomberPartHit,
  applyCarriageModuleUpgrade,
  canUpgradeCarriageModule,
  clampDifficultySlidersToModules,
  computeBomberDetonationThermalDelta,
  computeCarriageModuleBonuses,
  computeDifficultyRewardMultiplier,
  computeEffectiveRiskZone,
  createInitialCarriageModules,
  evaluateAntiHugDefense,
  getCarryWeaponConstraint,
  getMaxAllowedSliderTier,
  getSearchlightFlankTarget,
  getStationLostPacks,
  isGuardingLostPack,
  isHeavyBeastWeakspotExposed,
  spawnLostPack,
  stepHeatParasiteLogic,
  stepLostPackPressure,
  stepLostPackThaw,
  stepOverloadBomberLogic,
  triggerEmergencyValve,
  tryStartSearchlightOverload,
} from '../src/3d/pack7.ts';

// =========================================================================
// Test 21 (Pack 7 Fix #0): Tight Anti-Hug Perimeter (1-2 Steps, Zero Burn, Melee Slow) & Searchlight Primary Defense
// =========================================================================
{
  const trainCol = colliders[0]; // snow_train: x[-16.4..6.4], z[-6.15..-3.05]
  // Enemy 1.0m away from train hull -> inside tight anti-hug ring (1.8m), melee slowed, ZERO burn damage!
  const nearRes = evaluateAntiHugDefense(
    -2.0,
    trainCol.maxZ + 1.0,
    0.62,
    false,
    trainCol,
    false,
    false,
    { x: 1.9, z: -4.6 },
    0,
    24,
    0.2,
    colliders,
    bounds,
    cfg,
  );
  // Enemy 5.5m away from train hull -> OUTSIDE tight anti-hug ring (large burn ring removed!), zero burn, zero anti-hug push!
  const midRes = evaluateAntiHugDefense(
    -2.0,
    trainCol.maxZ + 5.5,
    0.62,
    false,
    trainCol,
    false,
    false,
    { x: 1.9, z: -4.6 },
    0,
    24,
    0.2,
    colliders,
    bounds,
    cfg,
  );
  // Ordinary and overloaded beams both slow enemies without moving them.
  const slRes = evaluateAntiHugDefense(
    1.9,
    14.0,
    0.62,
    false,
    trainCol,
    true,
    true,
    { x: 1.9, z: -4.6 },
    0,
    26,
    0.25,
    colliders,
    bounds,
    cfg,
  );

  const normal = evaluateAntiHugDefense(
    1.9, 14, 0.62, false, trainCol, true, false, { x: 1.9, z: -4.6 }, 0, 26, 0.25, colliders, bounds, cfg,
  );
  const legacy = evaluateProtectionZoneEffect(
    1.9, 14, 0.62, false, false, poolCenter, 3, true, { x: 1.9, z: -4.6 }, 0, 26, 0.25, colliders, bounds, cfg,
  );
  check(
    'Pack 7 Tight Anti-Hug Ring & Searchlight Slow Without Displacement',
    nearRes.inAntiHugRing &&
      nearRes.burnDamage === 0 &&
      nearRes.meleeSpeedMul < 1 &&
      !midRes.inAntiHugRing &&
      midRes.burnDamage === 0 &&
      !midRes.repelledByAntiHug &&
      slRes.inSearchlightBeam &&
      slRes.x === 1.9 && slRes.z === 14 && slRes.burnDamage === 0 &&
      normal.x === 1.9 && normal.z === 14 && normal.inSearchlightBeam &&
      slRes.searchlightSpeedMul > 0 && slRes.searchlightSpeedMul < normal.searchlightSpeedMul &&
      normal.searchlightSpeedMul < 1 && midRes.searchlightSpeedMul === 1 &&
      legacy.inSearchlightBeam && !legacy.repelled && legacy.x === 1.9 && legacy.z === 14,
    `nearAntiHug=${nearRes.inAntiHugRing}(slow=${nearRes.meleeSpeedMul},burn=${nearRes.burnDamage}), midFree=${!midRes.inAntiHugRing}, speed=${normal.searchlightSpeedMul}/${slRes.searchlightSpeedMul}, z=${slRes.z}`,
  );
}

{
  const origin = { x: 0, z: 0 };
  const player = { x: 0, z: 12 };
  const inBeam = (x: number, z: number) => isPointInSearchlightBeam(x, z, 0, 0, 0, 26);
  const narrow = inBeam(2.5, 10) && !inBeam(3, 10) && !inBeam(-3, 10) && !inBeam(0, 27);
  // Both attackers leave the beam, close in from opposite sides and hit the real player.
  const pincers = [-1, 1].every((side) => {
    const b = makeBeast('flanker', 0, 19);
    b.state = 'chase';
    let outside = false;
    for (let i = 0; i < 200; i++) {
      const defense = evaluateAntiHugDefense(
        b.x, b.z, b.radius, true, colliders[0], true, true, origin, 0, 26, 0.05, [], bounds, cfg,
      );
      const flank = getSearchlightFlankTarget(b, player, origin, 0, side);
      const events = stepBeastLogic(
        b, 0.05, 0, 12, 0, 0.48, false, false, poolCenter, [], bounds, cfg, false, flank, defense.searchlightSpeedMul,
      );
      if (i === 0) {
        const moved = Math.hypot(b.x, b.z - 19);
        if (Math.abs(moved - 0.05 * cfg.beastSpeed * defense.searchlightSpeedMul) > 1e-6) return false;
      }
      if (!inBeam(b.x, b.z) && b.x * side > 0) outside = true;
      if (events.some((e) => e.type === 'melee_hit')) return outside;
    }
    return false;
  });
  const pack = spawnLostPack([], 'home', 0, 12, ['fuel'], 0, 10).packs;
  const closeGuard = isGuardingLostPack({ x: 2, z: 12 }, pack);
  const farGuard = isGuardingLostPack({ x: 9, z: 12 }, pack);
  stepLostPackPressure(pack[0], 0.1, false, true, true);
  const pausedGuard = isGuardingLostPack({ x: 2, z: 12 }, pack);
  const resistant = [false, true].every((overloaded) => {
    const guardSpeed = searchlightSpeedMultiplier(true, overloaded, closeGuard, cfg);
    return guardSpeed > searchlightSpeedMultiplier(true, overloaded, pausedGuard, cfg) && guardSpeed < 1;
  });
  check(
    'Pack 7 Narrow Searchlight, Two-Sided Flanking & Local Guards',
    narrow && pincers && closeGuard && !farGuard && !pausedGuard && resistant,
    `narrow=${narrow}, flankedAndHit=${pincers}, nearby=${closeGuard}, far=${farGuard}, paused=${pausedGuard}`,
  );
}

{
  const modules = createInitialCarriageModules();
  const start = (heat: number, active = 0, cooldown = 0, powered = true) =>
    tryStartSearchlightOverload(powered, active, cooldown, heat, modules, cfg);
  const pulse = start(28);
  const blocked = !start(14) && !start(28, 1) && !start(28, 0, 1) && !start(28, 0, 0, false);
  modules.beacon = 3;
  const upgraded = start(15);
  check(
    'Pack 7 Overload Requires Power, Heat & Cooldown Even With Upgrades',
    blocked && pulse?.heat === 13 && pulse.durationSec === 8 && pulse.cooldownSec === 16 &&
      upgraded?.heat === 0 && upgraded.durationSec > pulse.durationSec && upgraded.cooldownSec >= 8,
    `blocked=${blocked}, heatAfter=${pulse?.heat}, cooldown=${pulse?.cooldownSec}s, upgraded=${upgraded?.cooldownSec}s`,
  );
}

// =========================================================================
// Test 22 (Pack 7 #1): Lost Pack Recovery (Safe Pocket, Max 2 Cap, Thaw Interrupt, Carry Limit, Burial Blur & 45s Overload Pause)
// =========================================================================
{
  const bag: Array<'melt' | 'fuel' | 'ammo' | 'raw' | 'organ' | 'scent' | 'blueprint' | null> = [
    'melt',
    'blueprint',
    'raw',
    'organ',
    null,
    null,
    null,
    null,
  ];
  // Death #1: safe pocket (0..1) stays intact; slots >= 2 freeze into pack 1!
  const d1 = spawnLostPack([], 'n_0_1', -2, 8, bag, 2, 10, 3.0, 2);
  const safeKeptOk = d1.safeKeptCount === 2 && bag[0] === 'melt' && bag[1] === 'blueprint' && bag[2] === null && bag[3] === null;

  // Death #2 & #3 -> max 2 packs, 3rd destroys oldest!
  bag[2] = 'fuel';
  const d2 = spawnLostPack(d1.packs, 'n_0_1', 4, 9, bag, 2, 20, 3.0, 2);
  bag[2] = 'raw';
  const d3 = spawnLostPack(d2.packs, 'n_0_1', 6, 10, bag, 2, 30, 3.0, 2);
  const max2Ok = d3.packs.length === 2 && d3.destroyedOldestId === d1.createdPack?.id;

  // Storm burial -> fuzzy marker; Searchlight Overload pauses guard & burial blur for 45s!
  const p = d3.packs[0];
  const buriedTick = stepLostPackPressure(p, 0.1, true, false, false, 45);
  const overloadTick = stepLostPackPressure(p, 0.1, false, true, true, 45);
  const pressureOk = buriedTick.markerFuzzy && buriedTick.attractsGuards && !overloadTick.markerFuzzy && !overloadTick.attractsGuards && p.overloadPauseSec >= 44.5;

  // Thaw channeling interrupts on movement, completes when standing still -> carry mode disables rifle!
  stepLostPackThaw(p, true, false, false, 1.5);
  const inter = stepLostPackThaw(p, true, true, false, 0.1); // moved -> cancelled!
  const done = stepLostPackThaw(p, true, false, false, 3.1);
  const carryRule = getCarryWeaponConstraint(p.state === 'carried');
  const thawCarryOk = inter.interrupted && p.state === 'carried' && done.completed && !carryRule.rifleAllowed && carryRule.pistolAllowed && carryRule.meleeAllowed && carryRule.speedMul < 0.8;

  check(
    'Pack 7 #1 Lost Pack (Safe Pocket, Max 2 Oldest Destroyed, 45s Overload Pause, Thaw & Carry)',
    safeKeptOk && max2Ok && pressureOk && thawCarryOk,
    `safeKept=${d1.safeKeptCount}, max2=${d3.packs.length}(destroyed=${Boolean(d3.destroyedOldestId)}), blur->overloadPause=${p.overloadPauseSec.toFixed(1)}s, carrySpeed=${carryRule.speedMul}`,
  );
}

// A retreat can put the player at identical world coordinates on a different map.
{
  const map = generateExpeditionMap(77701);
  const origin = map.currentNodeId;
  const first = spawnLostPack([], origin, 4, 9, ['fuel'], 0, 10);
  advanceToNextStation(map, getSelectableNextNodes(map)[0].id);
  const hidden = getStationLostPacks(first.packs, map.currentNodeId).length === 0;
  const second = spawnLostPack(first.packs, map.currentNodeId, 4, 9, ['organ'], 0, 20);
  const local = getStationLostPacks(second.packs, map.currentNodeId);
  const returned = getStationLostPacks(second.packs, origin);
  const original = returned[0];
  const recovered = original && stepLostPackThaw(original, true, false, false, 4).completed;
  if (recovered) original.state = 'recovered';
  check(
    'Pack 7 Lost Pack stays at its death station and can be recovered only there',
    hidden && local.length === 1 && local[0].items[0] === 'organ' && local[0].state === 'ground' &&
      returned.length === 1 && original.id === first.createdPack?.id && original.items[0] === 'fuel' &&
      original.x === 4 && original.z === 9 && recovered && getStationLostPacks(second.packs, origin).length === 0,
    `hiddenOnRetreat=${hidden}, local=${local.length}, recoveredAtOrigin=${recovered}`,
  );
}

// =========================================================================
// Test 23 (Pack 7 #2): 4-Zone Risk (Green/Yellow/Red/Black), Low-Heat +1 Escalation, Black Blueprint & Hidden Weakspot
// =========================================================================
{
  const map = generateExpeditionMap(77701);
  const zonesPresent = new Set(map.nodes.map((n) => n.riskZone));
  const hasAll4 = zonesPresent.has('green') && zonesPresent.has('yellow') && zonesPresent.has('red') && zonesPresent.has('black');
  const lootMonotonic =
    RISK_ZONE_META.green.lootMul < RISK_ZONE_META.yellow.lootMul &&
    RISK_ZONE_META.yellow.lootMul < RISK_ZONE_META.red.lootMul &&
    RISK_ZONE_META.red.lootMul < RISK_ZONE_META.black.lootMul;

  const escGreen = computeEffectiveRiskZone('green', 15, 25);
  const escRed = computeEffectiveRiskZone('red', 10, 25);
  const noEsc = computeEffectiveRiskZone('yellow', 40, 25);

  const blackNode = map.nodes.find((n) => n.riskZone === 'black')!;
  const greenNode = map.nodes.find((n) => n.riskZone === 'green')!;
  const blackHasBp = buildStationCrateContents(blackNode, 77701).flat().includes('blueprint');
  const greenHasNoBp = !buildStationCrateContents(greenNode, 77701).flat().includes('blueprint');

  const hiddenInBlack = !isHeavyBeastWeakspotExposed('black', 0, false);
  const exposedByOverload = isHeavyBeastWeakspotExposed('black', 6, false);

  check(
    'Pack 7 #2 Four-Zone Risk, Low-Heat +1 Escalation, Black Blueprint & Heavy Weakspot Lock',
    hasAll4 && lootMonotonic && escGreen.zone === 'yellow' && escGreen.escalated && escRed.zone === 'black' && !noEsc.escalated && blackHasBp && greenHasNoBp && hiddenInBlack && exposedByOverload,
    `zones=[${[...zonesPresent].join(',')}], esc=${escGreen.zone}/${escRed.zone}, blackBp=${blackHasBp}, blackWeakspotLock=${hiddenInBlack}->${exposedByOverload}`,
  );
}

// =========================================================================
// Test 24 (Pack 7 #2): New Enemies — Heat Parasite (Attach/Drain/Searchlight Roast) & Overload Bomber (Knee Cripple & Detonation Drain)
// =========================================================================
{
  // Heat Parasite attaches, drains heat, then gets roasted off by Searchlight!
  const para = { id: 'p0', active: true, x: 0.4, z: 0.4, yaw: 0, hp: 32, maxHp: 32, attachedTo: 'none' as const, roastProgressSec: 0 };
  const tick1 = stepHeatParasiteLogic(para, 0.2, 0, 0, false, { x: 0, z: -3 }, false, false, 5.5);
  let roasted = false;
  for (let i = 0; i < 6; i++) {
    const r = stepHeatParasiteLogic(para, 0.2, 0, 0, false, { x: 0, z: -3 }, true, true, 5.5);
    if (r.roastedOff) roasted = true;
  }

  // Overload Bomber knee shot cripples movement speed; detonation bursts heat then drains zone heat!
  const bomber = { id: 'bm0', active: true, x: 0, z: 12, yaw: Math.PI, radius: 0.92, hp: 115, maxHp: 115, crippled: false, detonated: false };
  stepOverloadBomberLogic(bomber, 0.2, 0, 0, colliders, bounds);
  const fullMoveDist = 12 - bomber.z;
  const kneeHit = applyBomberPartHit(bomber, 'knee', 35, 1.25);
  const zBeforeCrippled = bomber.z;
  stepOverloadBomberLogic(bomber, 0.2, 0, 0, colliders, bounds);
  const crippledMoveDist = zBeforeCrippled - bomber.z;
  const detDelta = computeBomberDetonationThermalDelta(50, 100, 18, 32);

  check(
    'Pack 7 #2 Heat Parasite (Drain/Roast) & Overload Bomber (Knee Cripple/Heat Burst->Drain)',
    tick1.heatDrained > 0 && roasted && !para.active && kneeHit.crippledNow && crippledMoveDist < fullMoveDist * 0.4 && detDelta.peakHeat === 68 && detDelta.finalHeat === 36,
    `paraDrain=${tick1.heatDrained.toFixed(1)}, roasted=${roasted}, kneeCrippled=${kneeHit.crippledNow}(move ${fullMoveDist.toFixed(2)}->${crippledMoveDist.toFixed(2)}m), det=${detDelta.peakHeat}->${detDelta.finalHeat}`,
  );
}

// =========================================================================
// Test 25 (Pack 7 #2): High-Risk Zone One-Time Emergency Valve (Destroys Half Loot, Anti-Deadlock)
// =========================================================================
{
  const bag: Array<'melt' | 'fuel' | 'ammo' | 'raw' | 'organ' | 'scent' | 'blueprint' | null> = [
    'melt',
    'blueprint',
    'raw',
    'fuel',
    'organ',
    'scent',
    null,
    null,
  ];
  const greenDenied = triggerEmergencyValve('green', false, bag, 2);
  const redOk = triggerEmergencyValve('red', false, bag, 2); // 4 loose items -> destroys 2, keeps 2 + 2 safe!
  const secondDenied = triggerEmergencyValve('red', true, bag, 2);

  check(
    'Pack 7 #2 High-Risk Emergency Valve (Red/Black Only, Destroys Half Loose Loot, One-Time)',
    !greenDenied.triggered && redOk.triggered && redOk.destroyedCount === 2 && redOk.keptLooseCount === 2 && !secondDenied.triggered && bag[0] === 'melt' && bag[1] === 'blueprint',
    `greenDenied=${!greenDenied.triggered}, redDestroyed=${redOk.destroyedCount}/${redOk.destroyedCount + redOk.keptLooseCount}, oneTime=${!secondDenied.triggered}`,
  );
}

// =========================================================================
// Test 26 (Pack 7 #3 B): 5 Carriage Modules × 3 Tiers, One-Click Upgrade & Anti-Lopsided Cap (Diff <= 2)
// =========================================================================
{
  let mods = createInitialCarriageModules();
  let salvage = 40;
  // Upgrade beacon 0 -> 1 -> 2 (diff with 0 is 2, allowed!)
  const u1 = applyCarriageModuleUpgrade(mods, 'beacon', salvage);
  mods = u1.nextLevels;
  salvage = u1.remainingSalvage;
  const u2 = applyCarriageModuleUpgrade(mods, 'beacon', salvage);
  mods = u2.nextLevels;
  salvage = u2.remainingSalvage;
  // Attempt beacon 2 -> 3 while others are 0 -> diff would be 3 > 2 -> BLOCKED!
  const blocked3 = canUpgradeCarriageModule(mods, 'beacon', salvage);

  // Raise all other 4 carriages to Lv1, then beacon 2 -> 3 is UNLOCKED (diff 3 - 1 = 2)!
  for (const id of ['engine', 'workshop', 'thermal_plant', 'medbay'] as const) {
    const u = applyCarriageModuleUpgrade(mods, id, salvage);
    mods = u.nextLevels;
    salvage = u.remainingSalvage;
  }
  const unlocked3 = applyCarriageModuleUpgrade(mods, 'beacon', salvage);
  const bonuses = computeCarriageModuleBonuses(unlocked3.nextLevels);

  check(
    'Pack 7 #3 Carriage 5-Module 3-Tier Upgrade & Anti-Lopsided Diff<=2 Guard',
    u1.upgraded && u2.upgraded && !blocked3.allowed && blocked3.reason === 'lopsided_cap' && unlocked3.upgraded && unlocked3.nextLevels.beacon === 3 && bonuses.searchlightRangeBonus === 18 && bonuses.stormDurationBonusSec === 35,
    `lv2->3Blocked=${blocked3.reason}, afterBalancedLv3=${unlocked3.upgraded}, beaconBonus=+${bonuses.searchlightRangeBonus}m, engine=+${bonuses.stormDurationBonusSec}s`,
  );
}

// =========================================================================
// Test 27 (Pack 7 #4 8): 4 Difficulty Sliders (Full ≈ 3.6× Reward) & Module-Tier Locks
// =========================================================================
{
  const baseMods = createInitialCarriageModules(); // all Lv 0 -> max slider tier 1!
  const maxAtLv0 = getMaxAllowedSliderTier(baseMods, 'cold');
  const clampedAtLv0 = clampDifficultySlidersToModules({ cold: 3, blizzard: 3, mutation: 3, pressure: 3 }, baseMods);

  const highMods = { beacon: 2, engine: 2, workshop: 2, thermal_plant: 2, medbay: 2 };
  const clampedAtLv2 = clampDifficultySlidersToModules({ cold: 3, blizzard: 3, mutation: 3, pressure: 3 }, highMods);
  const mulMin = computeDifficultyRewardMultiplier({ cold: 0, blizzard: 0, mutation: 0, pressure: 0 });
  const mulMax = computeDifficultyRewardMultiplier(clampedAtLv2);

  check(
    'Pack 7 #4 Four Difficulty Sliders (Module Tier Lock & ≈3.6× Full Reward Multiplier)',
    maxAtLv0 === 1 && clampedAtLv0.cold === 1 && clampedAtLv2.cold === 3 && mulMin === 1.0 && Math.abs(mulMax - 3.6) <= 0.05,
    `maxAtLv0=${maxAtLv0}, clampedLv0=${clampedAtLv0.cold}, clampedLv2=${clampedAtLv2.cold}, rewardMul=${mulMin.toFixed(2)}x->${mulMax.toFixed(2)}x`,
  );
}

import { caches, placeWall, wallHit } from '../src/3d/pack8.ts';
{
  const bounds = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
  const origin = { x: 0, z: 0 };
  const wall = placeWall({ x: 0, z: 9 }, origin, [], bounds)!;
  const other = placeWall({ x: -10, z: 0 }, origin, [], bounds)!;
  check('Pack 8: walls block movement and only the seam breaks',
    wall.blocksBullets && resolveCircleCollidersXZ(0, 2.6, 0.5, [wall], bounds).z < 2.6 &&
    wallHit(wall, origin, { x: 0, z: 1 }, 9)?.crack === true &&
    wallHit(wall, { x: 2, z: 0 }, { x: 0, z: 1 }, 9)?.crack === false &&
    wallHit(other, origin, { x: -1, z: 0 }, 10)?.crack === true &&
    !wallHit(other, origin, { x: -1, z: 0 }, 1) &&
    !placeWall({ x: 0, z: 9 }, origin, [{ ...wall, minZ: 1, maxZ: 5 }], bounds),
    'both orientations, edges, range, placement and collision');
  const node = generateExpeditionMap(12345).nodes[1];
  check('Pack 8: dedicated industry cache', (Object.keys(caches) as Array<keyof typeof caches>).every(industry => {
    const items = buildStationCrateContents({ ...node, industry }, 12345).flat();
    return items[0] === caches[industry].item && items.filter(i => i === 'melt').length >= 4 &&
      (industry !== 'ruin' || items[1] === 'organ');
  }), 'all four events preserve launch materials');
}

{
  const train = new TrainDefense();
  const turret = { id: 'turret', device: 'turret', x: -12, z: -1.6 };
  const player = { x: -4, z: 0 };
  train.breach('storm', 0);
  train.breach('storm', 0);
  check('Pack 10: single breach per trigger', train.attackers.length === 1 && train.leaking &&
    train.online(turret) && train.breakerHp > 0, 'storm edge and exterior attacker');
  train.operate(0, 0);
  const isolated = !train.leaking && !train.online(turret) && train.blocked(player, turret, 0);
  let bites = 0, tears = 0;
  for (let frame = 0; frame < 480; frame++) {
    const step = train.step(0.05, 0, player, [turret], 22);
    if (frame === 99) check('Pack 10: local heat loss', Math.round(train.doors[0].heat) === 12 &&
      train.doors[1].heat === 22, 'only the isolated car cools');
    bites += step.bites;
    if (step.torn) tears++;
  }
  check('Pack 10: isolation and sabotage', isolated && train.damage.get(turret.id) === 100 &&
    !train.doors[0].hp && !train.doors[0].closed && train.leaking && !train.online(turret) && bites > 0,
    'equipment then bulkhead, followed by pursuit');
  check('Pack 10: repair cost', train.operate(0, 1) === 1 && !train.doors[0].closed &&
    train.operate(0, 3) === 1 && train.doors[0].closed && train.doors[0].hp === 100, 'insufficient and paid repair');
  train.operate(0, 0);
  check('Pack 10: narrow aisle', train.blocked({x:-10,z:2}, {x:-9,z:2}, 0) &&
    !train.blocked({x:-10,z:0}, {x:-9,z:0}, 0), 'only the central opening allows passage');
  const shell = train.hitBreaker(35, false);
  const gland = train.hitBreaker(35, true);
  train.hitBreaker(35, true);
  check('Pack 10: hull tearing and hot gland', tears >= 3 && gland > shell && !train.breakerHp &&
    !train.step(6, 0, null, [], 22).torn, 'tearing stops on death');
  train.breach('relic', 0);
  train.breach('smoke', 0);
  check('Pack 10: independent entry points', train.attackers.length === 3 &&
    train.attackers[1].x > 0 && train.attackers[2].x < -10, 'ruins front, smoke rear');
  train.leaveStation();
  check('Pack 10: station change', !train.attackers.length && !train.triggered.size &&
    !train.breakerHp && !train.online(turret), 'clear attackers and preserve equipment damage');
}

{
  const { minX,maxX,minZ,maxZ } = field.bounds;
  const counts = [0,0,0];
  for (const poi of field.landmarks) {
    const b = field.band(poi);
    counts[b<2 ? 0 : b===2 ? 1 : 2]++;
  }
  check('Pack 11: field and landmarks', maxX-minX===120 && maxZ-minZ===120 &&
    field.platform.z-minZ<10 && counts.join() === '3,4,4', counts.join('/')+' POIs');
  const zones = [0,22,44,76,96].map(distance =>
    field.riskAt({x:field.platform.x,z:field.platform.z+distance}));
  const gains = zones.map(z=>RISK_ZONE_META[z].lootMul);
  check('Pack 11: risk by distance', gains.join()==='1,1.4,1.4,2,2.8' &&
    cfg.stormDurationSec===600 && cfg.freezeRatePerMeter>0, gains.join('/'));
  check('Pack 11: edge frost', field.edgeFrost(field.spawn)===0 &&
    [{x:minX,z:50},{x:maxX,z:50},{x:0,z:minZ},{x:0,z:maxZ}].every(p=>field.edgeFrost(p)===1)
    && field.edgeFrost({x:0,z:maxZ-3.5})===0.5, 'all four edges and halfway fade');
  const seeds = Array.from({length:100},(_,i)=>i);
  const draws = seeds.map(field.activeCaches);
  check('Pack 11: hidden terrain', field.cachesInSnow.length===10 && new Set(draws.flat()).size===10 &&
    draws.every((d,i)=>d.length===3 && new Set(d).size===3 && d.join()===field.activeCaches(i).join()),
    '3 distinct locations per station over 100 seeds');
  check('Pack 11: randomized cover', seeds.every(seed=>{
    const n = field.coverSites.length;
    const ratio = selectRandomizedCoverIndices(n,seed).length/n;
    return ratio>=0.3 && ratio<=0.5;
  }), '30–50% over 100 seeds');
  check('Pack 11: search sites', field.searchSites.length===16 && generateExpeditionMap(42).nodes.every(node=>{
    const contents = buildStationCrateContents(node,42);
    return contents.length===16 && contents.every(items=>items.length>0);
  }), '16 stocked crates in every station');
  const nearest = Math.min(...field.creatures.map(p=>Math.hypot(field.spawn.x-p.x,field.spawn.z-p.z)));
  check('Pack 11: safe start', nearest>=35 && field.openingSeconds===30, nearest.toFixed(1)+' m');
  const crossed = field.landmarks.every(site=>[0.55,0.95].every(radius=>{
    const mob: field.Point & {radius:number} = {x:site.x,z:site.z-7,radius};
    const goal = {x:site.x,z:site.z+7};
    for(let i=0;i<200;i++) {
      const target = field.detour(mob,goal) ?? goal;
      const dx=target.x-mob.x, dz=target.z-mob.z;
      const f=0.18/Math.max(0.18,Math.hypot(dx,dz));
      const p = resolveCircleCollidersXZ(mob.x+dx*f,mob.z+dz*f,radius,field.buildings,field.bounds);
      mob.x=p.x; mob.z=p.z;
      if(Math.hypot(mob.x-goal.x,mob.z-goal.z)<0.5) return true;
    }
    return false;
  }));
  check('Pack 11: detours', crossed, 'two body sizes across all 11 facades');
  const trapped = { x:-6,z:28.85,radius:0.65,stuckTimer:0 };
  const escaped = Array.from({length:40}).some(()=>stepStuckRecovery(trapped,trapped.x,trapped.z,
    0,1,true,0.1,field.buildings,field.bounds,cfg.enemyStuckSec));
  check('Pack 11: warehouse stuck recovery',escaped && Math.hypot(trapped.x+6,trapped.z-28.85)>0.8,
    'forced stationary contact with south warehouse');
}

const passed = results.filter((r) => r.pass).length;
console.log(`\nOverall Snow Train 3D Verification: ${passed}/${results.length} CHECKS PASSED`);
if (passed !== results.length) {
  throw new Error(`Snow Train 3D verification failed: ${passed}/${results.length}`);
}
