import { FEATURE_FLAGS } from '../src/prototype-b/config.ts';
import { SeededRng } from '../src/prototype-b/sim.ts';
import { DEFAULT_SLICE_CONFIG } from '../src/slice/config.ts';
import { SLICE_SAVE_VERSION, SliceWorldState } from '../src/slice/state.ts';

let allOk = true;
let passCount = 0;
let totalCount = 0;
function check(name: string, pass: boolean, detail: string) {
  totalCount++;
  if (pass) passCount++;
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
  if (!pass) allOk = false;
}

console.log('=== Vertical Slice v0.3 Full-Loop Verification ===\n');

// 1. Seeded 16+2 Backpack/Safe Pouch fill test (60% small / 30% med / 10% large -> ~22-26 items)
{
  const rng = new SeededRng(20261228);
  let totalItemsAcross10Trips = 0;
  for (let trial = 0; trial < 10; trial++) {
    const s = new SliceWorldState();
    s.dispatch({ type: 'START_EXPEDITION' });
    for (let k = 0; k < 40; k++) {
      const it = s.rollRandomLootItem(() => rng.next());
      s.dispatch({ type: 'LOOT_ITEM', item: it });
    }
    totalItemsAcross10Trips += s.getTotalCargoCount();
  }
  const avgItems = totalItemsAcross10Trips / 10;
  check(
    '16+2 Backpack/Safe Pouch Fill Count (60/30/10 weights)',
    avgItems >= 20 && avgItems <= 27,
    `avgFullLoad=${avgItems.toFixed(1)} items across 10 seeded trials (target ~22-26)`,
  );
}

// 2. Crate Looting (E -> LOOT_CRATE) + Overflow Left in Crate when 16+2 Full
{
  const s = new SliceWorldState();
  const rng = new SeededRng(20261228);
  s.dispatch({ type: 'START_EXPEDITION' });
  const crate1 = [
    s.rollRandomLootItem(() => rng.next()),
    s.rollRandomLootItem(() => rng.next()),
    s.rollRandomLootItem(() => rng.next()),
    s.rollRandomLootItem(() => rng.next()),
  ];
  const r1 = s.dispatch({ type: 'LOOT_CRATE', items: crate1 });

  // Fill remaining space until full, then attempt another crate and verify overflow remains
  for (let k = 0; k < 40; k++) {
    s.dispatch({ type: 'LOOT_ITEM', item: s.rollRandomLootItem(() => rng.next()) });
  }
  const extraCrate = [
    { ...s.rollRandomLootItem(() => rng.next()), size: 'large' as const, slotCost: 2.0 },
    { ...s.rollRandomLootItem(() => rng.next()), size: 'large' as const, slotCost: 2.0 },
  ];
  const rOverflow = s.dispatch({ type: 'LOOT_CRATE', items: extraCrate });

  check(
    'Crate Looting (E / LOOT_CRATE) + Full-Bag Overflow Retention',
    r1.ok &&
      r1.taken === 4 &&
      (r1.remainingItems?.length ?? 0) === 0 &&
      !rOverflow.ok &&
      (rOverflow.remainingItems?.length ?? 0) === 2,
    `crate1Taken=${r1.taken}/4, fullBagLeftInCrate=${rOverflow.remainingItems?.length ?? 0}/2`,
  );
}

// 3. Reload Reserve Deduction (R / RELOAD_WEAPON: Rifle + Shotgun + Partial + Empty)
{
  const s = new SliceWorldState();
  s.dispatch({ type: 'START_EXPEDITION' });

  // Rifle normal reload: mag 24 -> 10, reload +14 from 96 reserve -> mag 24, reserve 82
  s.rifleMag = 10;
  const rNormal = s.dispatch({ type: 'RELOAD_WEAPON', weapon: 'rifle' });

  // Shotgun partial reload: mag 1, reserve 3 -> reload +3 -> mag 4, reserve 0
  s.shotgunMag = 1;
  s.shotgunReserve = 3;
  const sgPartial = s.dispatch({ type: 'RELOAD_WEAPON', weapon: 'shotgun' });

  // Shotgun empty reserve reload -> fails cleanly
  const sgEmpty = s.dispatch({ type: 'RELOAD_WEAPON', weapon: 'shotgun' });

  check(
    'Finite Reserve Reload (R / RELOAD_WEAPON: Normal + Partial + Empty Guard)',
    rNormal.ok &&
      rNormal.roundsLoaded === 14 &&
      s.rifleMag === 24 &&
      s.rifleReserve === 82 &&
      sgPartial.ok &&
      sgPartial.roundsLoaded === 3 &&
      s.shotgunMag === 4 &&
      s.shotgunReserve === 0 &&
      !sgEmpty.ok,
    `rifle=24/82(+${rNormal.roundsLoaded}), shotgunPartial=4/0(+${sgPartial.roundsLoaded}), emptyRejected=${!sgEmpty.ok}`,
  );
}

// 4. Full Single-Player Core Loop: Safe Pouch Swap + Extract Auto-Dump + Background Factory + Death + 3-Way Exchange
{
  const s = new SliceWorldState();
  const rng = new SeededRng(20261228);

  // Trip 1: Deploy -> Loot 24 items -> Swap Safe Pouch -> Extract -> Auto-dump to Unload Port
  s.dispatch({ type: 'START_EXPEDITION' });
  let looted = 0;
  for (let i = 0; i < 35 && looted < 24; i++) {
    const res = s.dispatch({ type: 'LOOT_ITEM', item: s.rollRandomLootItem(() => rng.next()) });
    if (res.ok) looted++;
  }
  const safeUidsBefore = s.safePouch.map((it) => it.uid).join(',');
  const swapRes = s.dispatch({ type: 'SWAP_SAFE_POUCH' });
  const safeUidsAfter = s.safePouch.map((it) => it.uid).join(',');

  const ext = s.dispatch({
    type: 'EXTRACT_TO_BASE',
    durationSec: 460,
    coldFrontSurvivedSec: 0,
    killsTotal: 9,
    damageTaken: 36,
    deviceMode: 'desktop',
  });
  const telAfterExt = s.sim.getTelemetry();

  check(
    'Trip #1 Safe Pouch Swap + Extract & Auto-Dump to Unload Staging',
    swapRes.ok &&
      safeUidsBefore !== safeUidsAfter &&
      ext.ok &&
      ext.delivered === looted &&
      telAfterExt.unloadStagingCount === looted,
    `looted=${looted}, delivered=${ext.delivered}, unloadQueue=${telAfterExt.unloadStagingCount}/48, safeSwapChanged=${safeUidsBefore !== safeUidsAfter}`,
  );

  // Trip 2: Re-deploy immediately BEFORE clearing finishes -> Background factory finishes all 12 products while outside!
  s.dispatch({ type: 'START_EXPEDITION' });
  const synBefore = s.getLiveSynergy();
  s.stepBackgroundFactory(420); // 7.0 min (> 6.64 min clear time)
  const synAfter = s.getLiveSynergy();

  check(
    'Background Factory Runs While Outside + Pure Beacon/Product Synergy Boost',
    s.productsFinishedThisTrip === Math.floor(looted / 2) &&
      synAfter.radarRangePx > synBefore.radarRangePx &&
      synAfter.coldMitigationPct > synBefore.coldMitigationPct &&
      s.sim.minBeaconKw >= 15.0,
    `finishedWhileOutside=${s.productsFinishedThisTrip}, radar ${synBefore.radarRangePx.toFixed(0)}->${synAfter.radarRangePx.toFixed(0)}px, coldMit ${(synBefore.coldMitigationPct * 100).toFixed(1)}%->${(synAfter.coldMitigationPct * 100).toFixed(1)}%, minBeacon=${s.sim.minBeaconKw.toFixed(1)}kW`,
  );

  // Death test during Trip #2: Loot items -> Die -> Backpack dropped, Safe Pouch preserved, Base factory untouched!
  for (let i = 0; i < 12; i++) {
    s.dispatch({ type: 'LOOT_ITEM', item: s.rollRandomLootItem(() => rng.next()) });
  }
  const bpBeforeDeath = s.backpack.length;
  const safeBeforeDeath = s.safePouch.length;
  s.playerHp = 0;
  const death = s.dispatch({
    type: 'HANDLE_DEATH',
    durationSec: 630,
    coldFrontSurvivedSec: 30,
    killsTotal: 5,
    damageTaken: 120,
    deviceMode: 'touch',
  });
  check(
    'Death Rule: Backpack Dropped, Safe Pouch Preserved, Respawn Full HP, Factory Intact',
    death.ok &&
      death.lost === bpBeforeDeath &&
      death.saved === safeBeforeDeath &&
      safeBeforeDeath > 0 &&
      bpBeforeDeath > 0 &&
      s.playerHp === s.combatCfg.playerMaxHp &&
      s.mode === 'base',
    `dropped=${death.lost}, safeSaved=${death.saved}, respawnHp=${s.playerHp}/${s.combatCfg.playerMaxHp}, mode=${s.mode}`,
  );

  // 5. Three-Way Product Exchange (Ammo + Medkit + Furnace Lv2 Progress ONLY, NO Lv2 unlock)
  const rBefore = s.rifleReserve;
  const sgBefore = s.shotgunReserve;
  const exAmmo = s.dispatch({ type: 'EXCHANGE_AMMO' });
  const medBefore = s.medkits;
  const exMed = s.dispatch({ type: 'EXCHANGE_MEDKIT' });
  s.playerHp = 50;
  const useMed = s.dispatch({ type: 'USE_MEDKIT' });

  // Top up exact furnace upgrade stocks to verify 20/20 completion progress without unlocking Lv2 features
  s.warehouseProducts['heat_exchanger'] = 4;
  s.warehouseProducts['alloy_ingot'] = 16;
  const exUpg = s.dispatch({ type: 'CONTRIBUTE_FURNACE_UPGRADE' });
  const snap = s.getSnapshot();
  const serialized = JSON.stringify(snap);

  check(
    '3-Way Product Exchange + Furnace Lv2 Progress (No Lv2 Unlock) + JSON Snapshot',
    exAmmo.ok &&
      s.rifleReserve === rBefore + 96 &&
      s.shotgunReserve === sgBefore + 18 &&
      exMed.ok &&
      useMed.ok &&
      s.playerHp === 110 &&
      exUpg.ok &&
      snap.furnaceUpgrade.completed &&
      !FEATURE_FLAGS.enableFilterSplitter &&
      s.sim.config.beltMk1Rate === 6.0 &&
      serialized.length > 100 &&
      medBefore >= 0,
    `ammo=+96/+18, medkitHeal=50->${s.playerHp}, furnaceProgress=20/20(completed=${snap.furnaceUpgrade.completed}, filterSplitterUnlocked=${FEATURE_FLAGS.enableFilterSplitter}), snapshotBytes=${serialized.length}`,
  );
}

// 6. Unload 48-Slot Overflow -> Base Manual Secondary Dump (DUMP_REMAINING_CARGO)
{
  const s = new SliceWorldState();
  const rng = new SeededRng(20261228);

  // Fill Unload staging to 44/48 first
  s.sim.triggerDrop(44);
  s.dispatch({ type: 'START_EXPEDITION' });
  for (let i = 0; i < 10; i++) {
    s.dispatch({ type: 'LOOT_ITEM', item: { ...s.rollRandomLootItem(() => rng.next()), size: 'small', slotCost: 0.5 } });
  }
  const ext = s.dispatch({
    type: 'EXTRACT_TO_BASE',
    durationSec: 120,
    coldFrontSurvivedSec: 0,
    killsTotal: 2,
    damageTaken: 0,
    deviceMode: 'desktop',
  });
  const overflowCount = s.getTotalCargoCount();

  // Attempting manual dump while still 48/48 must reject cleanly without losing items
  const dumpWhileFull = s.dispatch({ type: 'DUMP_REMAINING_CARGO' });

  // Step factory for 120s so unload staging drains slots, then manual secondary dump clears remaining cargo
  s.sim.step(120);
  const dumpAfterDrain = s.dispatch({ type: 'DUMP_REMAINING_CARGO' });

  check(
    'Unload 48-Slot Overflow + Base Manual Secondary Dump (DUMP_REMAINING_CARGO)',
    ext.ok &&
      ext.delivered === 4 &&
      overflowCount === 6 &&
      !dumpWhileFull.ok &&
      s.getTotalCargoCount() === 0 &&
      dumpAfterDrain.ok &&
      dumpAfterDrain.delivered === 6,
    `initialDump=${ext.delivered}/10, overflowHeld=${overflowCount}, fullRejected=${!dumpWhileFull.ok}, manualSecondaryDump=${dumpAfterDrain.delivered}/6, remaining=${s.getTotalCargoCount()}`,
  );
}

// 7. Versioned Persistence Round-Trip (exportSaveData -> JSON -> importSaveData) + Schema Version Guard
{
  const s1 = new SliceWorldState();
  const rng = new SeededRng(20261228);
  s1.dispatch({ type: 'START_EXPEDITION' });
  s1.rifleMag = 17;
  s1.rifleReserve = 72;
  s1.shotgunMag = 4;
  s1.shotgunReserve = 12;
  s1.playerHp = 88;
  for (let i = 0; i < 6; i++) {
    s1.dispatch({ type: 'LOOT_ITEM', item: s1.rollRandomLootItem(() => rng.next()) });
  }
  s1.warehouseProducts['alloy_ingot'] = 5;
  s1.warehouseProducts['heat_exchanger'] = 2;
  s1.dispatch({ type: 'CONTRIBUTE_FURNACE_UPGRADE' });
  s1.sim.placeBuilding('belt', 2, 2, 1);
  const buildingCountBefore = s1.sim.getAllBuildings().length;

  const rawJson = JSON.stringify(s1.exportSaveData());
  const parsed = JSON.parse(rawJson);

  const s2 = new SliceWorldState();
  const restored = s2.importSaveData(parsed);
  const badVersionRejected = !s2.importSaveData({ ...parsed, saveVersion: 999 });

  check(
    'Versioned Save/Load Persistence Round-Trip (SLICE_SAVE_VERSION = 1)',
    parsed.saveVersion === SLICE_SAVE_VERSION &&
      restored &&
      badVersionRejected &&
      s2.tripCount === s1.tripCount &&
      s2.playerHp === 88 &&
      s2.rifleMag === 17 &&
      s2.rifleReserve === 72 &&
      s2.shotgunMag === 4 &&
      s2.shotgunReserve === 12 &&
      s2.getTotalCargoCount() === 6 &&
      s2.furnaceAlloyContributed === 5 &&
      s2.furnaceHeatExchangerContributed === 2 &&
      s2.sim.getAllBuildings().length === buildingCountBefore,
    `saveVersion=${parsed.saveVersion}, bytes=${rawJson.length}, buildings=${s2.sim.getAllBuildings().length}, cargo=${s2.getTotalCargoCount()}, furnace=${s2.furnaceAlloyContributed}+${s2.furnaceHeatExchangerContributed}, badVersionRejected=${badVersionRejected}`,
  );
}

// 8. Debug Fast-Forward Button Hidden by Default (Parameter Table Toggle)
{
  check(
    'Outdoor Debug Fast-Forward (+2m) Hidden by Default',
    DEFAULT_SLICE_CONFIG.showDebugFastForward === false,
    `DEFAULT_SLICE_CONFIG.showDebugFastForward=${DEFAULT_SLICE_CONFIG.showDebugFastForward}`,
  );
}

// 9. Progressive Furnace Tutorial (v0.7): 6-Step State Machine + Skip + Restart + Old-Save Suppression
{
  const s = new SliceWorldState();
  const rng = new SeededRng(20261228);
  const st1 = s.tutorial.status === 'active' && s.tutorial.step === 1;

  // Step 1 -> 2: Deploy
  s.dispatch({ type: 'START_EXPEDITION' });
  const st2 = s.tutorial.step === 2;

  // Step 2 -> 3: Loot first crate
  s.dispatch({
    type: 'LOOT_CRATE',
    items: [
      s.rollRandomLootItem(() => rng.next()),
      s.rollRandomLootItem(() => rng.next()),
      s.rollRandomLootItem(() => rng.next()),
    ],
  });
  const st3 = s.tutorial.step === 3;

  // Step 3 -> 4: Extract to Base with cargo in Unload staging
  s.dispatch({
    type: 'EXTRACT_TO_BASE',
    durationSec: 60,
    coldFrontSurvivedSec: 0,
    killsTotal: 1,
    damageTaken: 0,
    deviceMode: 'desktop',
  });
  const st4 = s.tutorial.step === 4;

  // Step 4 -> 5: First finished product arrives in warehouse
  s.sim.step(120);
  const st5 = s.tutorial.step === 5 && s.getTotalWarehouseProducts() >= 1;

  // Step 5 -> 6: Complete any exchange (ammo)
  const ex = s.dispatch({ type: 'EXCHANGE_AMMO' });
  const st6 = ex.ok && s.tutorial.step === 6;

  // Step 6 -> completed
  s.dispatch({ type: 'COMPLETE_TUTORIAL' });
  const stDone = s.tutorial.status === 'completed';

  // Restart -> active step 1 -> Skip -> skipped (persists across save/load)
  s.dispatch({ type: 'RESTART_TUTORIAL' });
  const restarted = s.tutorial.status === 'active' && s.tutorial.step === 1;
  s.dispatch({ type: 'SKIP_TUTORIAL' });
  const skippedSave = JSON.parse(JSON.stringify(s.exportSaveData()));
  const sLoadedSkip = new SliceWorldState();
  sLoadedSkip.importSaveData(skippedSave);
  const skipPersisted = sLoadedSkip.tutorial.status === 'skipped';

  // Legacy/Old save without `tutorial` field but with tripCount > 0 must NOT trigger tutorial!
  const legacyRaw = JSON.parse(JSON.stringify(s.exportSaveData()));
  delete legacyRaw.tutorial;
  const sLegacy = new SliceWorldState();
  sLegacy.importSaveData(legacyRaw);
  const legacySuppressed = sLegacy.tutorial.status === 'completed';

  check(
    'Furnace Tutorial v0.7 (6 Steps + Skip/Restart + Legacy-Save Quiet Load)',
    st1 && st2 && st3 && st4 && st5 && st6 && stDone && restarted && skipPersisted && legacySuppressed,
    `steps(1..6)=${st1}/${st2}/${st3}/${st4}/${st5}/${st6}, done=${stDone}, restart=${restarted}, skipPersisted=${skipPersisted}, legacySuppressed=${legacySuppressed}`,
  );
}

console.log(`\nOverall Vertical Slice v0.7 Verification: ${allOk ? `ALL ${passCount}/${totalCount} CHECKS PASSED` : `FAILED (${passCount}/${totalCount})`}`);
if (!allOk) throw new Error('Slice v0.7 verification failed');

