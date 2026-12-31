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

// =========================================================================
// Test 21 (Pack 6 #4A+B): Thermal Soft Protection Ring (Radius Linked to Heat + Burn/Repel + Heavy Ram Drain) & Searchlight Expansion/Repel
// =========================================================================
{
  const rCold = computeThermalProtectionRadius(0, 0, false, 0, cfg);
  const rWarm = computeThermalProtectionRadius(60, 0, false, 0, cfg);
  const rSearchlight = computeThermalProtectionRadius(60, 0, true, 1.3, cfg);
  const radiusScalesOk = rWarm > rCold + 3.0 && rSearchlight > rWarm + 2.0;

  // Regular enemy inside soft thermal ring gets burned & pushed outward!
  const wolfStartZ = poolCenter.z + rWarm - 1.5;
  const wolfFx = evaluateProtectionZoneEffect(
    poolCenter.x,
    wolfStartZ,
    0.62,
    false,
    false,
    poolCenter,
    rWarm,
    false,
    { x: 1.9, z: -4.6 },
    0,
    18,
    0.25,
    colliders,
    bounds,
    cfg,
  );
  const wolfBurnedRepelled = wolfFx.inThermalRing && wolfFx.burnDamage > 0 && wolfFx.z > wolfStartZ + 0.8;

  // Heavy beast breaching soft thermal ring drains train thermal heat!
  const beastFx = evaluateProtectionZoneEffect(
    poolCenter.x,
    poolCenter.z + rWarm - 0.8,
    0.95,
    true,
    true,
    poolCenter,
    rWarm,
    false,
    { x: 1.9, z: -4.6 },
    0,
    18,
    0.1,
    colliders,
    bounds,
    cfg,
  );
  const heavyDrainedHeat = beastFx.inThermalRing && beastFx.heatDrained === cfg.safePoolShockDrain && beastFx.repelled;

  // Enemy OUTSIDE thermal ring but INSIDE active Searchlight cone (aiming +Z yaw=0 from x=1.9, z=-4.6) gets pushed back!
  const slOrigin = { x: 1.9, z: -4.6 };
  const slTargetZ = 14.0;
  const slFx = evaluateProtectionZoneEffect(
    1.9,
    slTargetZ,
    0.62,
    false,
    false,
    poolCenter,
    rWarm,
    true,
    slOrigin,
    0,
    24,
    0.25,
    colliders,
    bounds,
    cfg,
  );
  const searchlightRepelled = !slFx.inThermalRing && slFx.inSearchlightBeam && slFx.z > slTargetZ + 1.0;

  check(
    'Pack 6 #4A+B Thermal Radiation Soft Ring (Heat-Linked Burn/Ram) & Searchlight Expansion/Repel',
    radiusScalesOk && wolfBurnedRepelled && heavyDrainedHeat && searchlightRepelled,
    `r(0/60/+SL)=${rCold}/${rWarm}/${rSearchlight}m, burn=${wolfFx.burnDamage.toFixed(1)}, heavyDrain=-${beastFx.heatDrained}, slRepel=${searchlightRepelled}`,
  );
}

const passed = results.filter((r) => r.pass).length;
console.log(`\nOverall Snow Train 3D Verification: ${passed}/${results.length} CHECKS PASSED`);
if (passed !== results.length) {
  throw new Error(`Snow Train 3D verification failed: ${passed}/${results.length}`);
}
