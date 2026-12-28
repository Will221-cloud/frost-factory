import { FEATURE_FLAGS } from '../src/prototype-b/config.ts';
import { SeededRng } from '../src/prototype-b/sim.ts';
import { SliceWorldState } from '../src/slice/state.ts';

let allOk = true;
function check(name: string, pass: boolean, detail: string) {
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
  if (!pass) allOk = false;
}

console.log('=== Vertical Slice v0.3 End-to-End Verification ===\n');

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

// 2. Full Single-Player Core Loop + Background Factory Processing During Trip #2
{
  const s = new SliceWorldState();
  const rng = new SeededRng(20261228);

  // Trip 1: Deploy -> Loot 24 items -> Extract -> Auto-dump to Unload Port
  s.dispatch({ type: 'START_EXPEDITION' });
  let looted = 0;
  for (let i = 0; i < 35 && looted < 24; i++) {
    const res = s.dispatch({ type: 'LOOT_ITEM', item: s.rollRandomLootItem(() => rng.next()) });
    if (res.ok) looted++;
  }
  const swapRes = s.dispatch({ type: 'SWAP_SAFE_POUCH' });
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
    'Trip #1 Extract & Auto-Dump to Unload Staging',
    ext.ok && ext.delivered === looted && telAfterExt.unloadStagingCount === looted && swapRes.ok,
    `looted=${looted}, delivered=${ext.delivered}, unloadQueue=${telAfterExt.unloadStagingCount}/48, manualSafeSwap=${swapRes.ok}`,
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

  // 3. Three-Way Product Exchange (Ammo + Medkit + Furnace Lv2 Progress ONLY, NO Lv2 unlock)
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

console.log(`\nOverall Vertical Slice v0.3 Verification: ${allOk ? 'ALL CHECKS PASSED' : 'FAILED'}`);
if (!allOk) throw new Error('Slice v0.3 verification failed');
