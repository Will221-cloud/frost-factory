import { SCRAP_CATALOG } from '../prototype-b/config.ts';
import { PRESET_LAYOUTS } from '../prototype-b/presets.ts';
import { PrototypeBSim } from '../prototype-b/sim.ts';
import { Building, SimItem } from '../prototype-b/types.ts';
import { DEFAULT_PROTOTYPE_A_CONFIG, PrototypeAConfig, WeaponId, clonePrototypeAConfig } from '../prototype-a/config.ts';
import {
  AFFIX_CATALOG,
  AFFIX_CATEGORY_LABEL,
  AffixCategory,
  AffixId,
  CRAFT_ROUTE_LABEL,
  CraftRouteKind,
  CraftedWeapon,
  ThawRevealEvent,
  buildCraftedWeaponName,
  pickWeightedAffix,
} from './affix.ts';
import {
  DEFAULT_SLICE_CONFIG,
  DifficultyPresetConfig,
  DifficultyTier,
  LootSizeClass,
  PRODUCT_CATALOG,
  SliceConfig,
  cloneSliceConfig,
  getEffectiveDifficultyPreset,
  getProductMeta,
} from './config.ts';

export interface LootCargoItem {
  uid: number;
  scrapId: string;
  scrapName: string;
  outputId: string;
  outputName: string;
  size: LootSizeClass;
  /** Slot cost: small = 0.5 (2/slot), medium = 1.0, large = 2.0 */
  slotCost: number;
  priorityValue: number;
  /** v1.2 Unidentified Frozen Weapon Core metadata */
  isWeaponCore?: boolean;
  coreTier?: 'standard' | 'high';
}

export interface ExpeditionRunRecord {
  tripNumber: number;
  difficulty: DifficultyTier;
  outcome: 'extracted' | 'died';
  deviceMode: 'desktop' | 'touch' | 'mixed';
  durationSec: number;
  reached8MinWarning: boolean;
  reachedColdFront: boolean;
  coldFrontSurvivedSec: number;
  itemsLooted: number;
  coresLooted: number;
  itemsDeliveredToUnload: number;
  itemsLostOnDeath: number;
  safePouchSaved: number;
  unloadQueueAfterReturn: number;
  warehouseProductsAfterReturn: number;
  killsTotal: number;
  damageTaken: number;
}

export interface ExchangeTelemetry {
  ammoExchanges: number;
  medkitExchanges: number;
  furnaceAlloyContributed: number;
  furnaceHeatExchangerContributed: number;
}

export interface LiveSynergyBonus {
  beaconKw: number;
  totalStoredProducts: number;
  radarRangePx: number;
  coldMitigationPct: number;
  effectiveColdDps: number;
  productsFinishedThisTrip: number;
}

export const SLICE_SAVE_VERSION = 1;
export const SLICE_SAVE_STORAGE_KEY = 'frost_factory_slice_save_v1';

export type TutorialStep = 1 | 2 | 3 | 4 | 5 | 6;

export interface TutorialState {
  status: 'active' | 'skipped' | 'completed';
  step: TutorialStep;
  collapsed: boolean;
}

/**
 * Serializable Command union for SliceWorldState.
 * All gameplay mutations pass through dispatch() to keep a clean boundary for future 2P sync.
 */
export type SliceCommand =
  | { type: 'SET_DIFFICULTY'; difficulty: DifficultyTier }
  | { type: 'START_EXPEDITION' }
  | { type: 'LOOT_ITEM'; item: LootCargoItem }
  | { type: 'LOOT_CRATE'; items: LootCargoItem[] }
  | { type: 'RELOAD_WEAPON'; weapon: 'rifle' | 'shotgun' }
  | { type: 'SWAP_SAFE_POUCH' }
  | { type: 'USE_MEDKIT' }
  | { type: 'DUMP_REMAINING_CARGO' }
  | {
      type: 'EXTRACT_TO_BASE';
      durationSec: number;
      coldFrontSurvivedSec: number;
      killsTotal: number;
      damageTaken: number;
      deviceMode: 'desktop' | 'touch' | 'mixed';
    }
  | {
      type: 'HANDLE_DEATH';
      durationSec: number;
      coldFrontSurvivedSec: number;
      killsTotal: number;
      damageTaken: number;
      deviceMode: 'desktop' | 'touch' | 'mixed';
    }
  | { type: 'EXCHANGE_AMMO' }
  | { type: 'EXCHANGE_MEDKIT' }
  | { type: 'CONTRIBUTE_FURNACE_UPGRADE' }
  | { type: 'EQUIP_WEAPON'; weaponUid: number | null }
  | { type: 'RESMELT_WEAPON'; weaponUid: number; keepAffix: AffixId }
  | { type: 'DEBUG_INJECT_CORES'; count?: number; coreTier?: 'standard' | 'high' }
  | {
      type: 'DEBUG_GRANT_WEAPON';
      affixes: AffixId[];
      baseWeapon?: WeaponId;
      routeUsed?: CraftRouteKind;
      thawModeUsed?: 'slow' | 'fast';
      coreTier?: 'standard' | 'high';
    }
  | { type: 'SKIP_TUTORIAL' }
  | { type: 'COMPLETE_TUTORIAL' }
  | { type: 'RESTART_TUTORIAL' }
  | { type: 'TOGGLE_TUTORIAL_COLLAPSED'; collapsed?: boolean };

export interface SliceCommandResult {
  ok: boolean;
  message: string;
  placedInSafe?: boolean;
  delivered?: number;
  lost?: number;
  saved?: number;
  contributed?: number;
  taken?: number;
  remainingItems?: LootCargoItem[];
  roundsLoaded?: number;
  craftedWeapon?: CraftedWeapon;
  weaponDegraded?: boolean;
}

export interface SliceWorldSnapshot {
  version: 'v1.2';
  difficulty: DifficultyTier;
  mode: 'base' | 'expedition';
  tripCount: number;
  playerHp: number;
  playerMaxHp: number;
  rifleMag: number;
  rifleReserve: number;
  shotgunMag: number;
  shotgunReserve: number;
  medkits: number;
  backpackUsedSlots: number;
  backpackMaxSlots: number;
  backpackCount: number;
  safeUsedSlots: number;
  safeMaxSlots: number;
  safeCount: number;
  warehouseProducts: Record<string, number>;
  totalWarehouseProducts: number;
  craftedWeapons: CraftedWeapon[];
  equippedWeaponUid: number | null;
  inheritedAffix: AffixId | null;
  furnaceUpgrade: {
    heatExchanger: number;
    heatExchangerNeed: number;
    alloyIngot: number;
    alloyIngotNeed: number;
    completed: boolean;
  };
  synergy: LiveSynergyBonus;
  exchanges: ExchangeTelemetry;
  tutorial: TutorialState;
  recentTrips: ExpeditionRunRecord[];
}

export function slotCostForSize(size: LootSizeClass): number {
  if (size === 'small') return 0.5;
  if (size === 'medium') return 1.0;
  return 2.0;
}

export function sizeLabel(size: LootSizeClass): string {
  if (size === 'small') return '小';
  if (size === 'medium') return '中';
  return '大';
}

export class SliceWorldState {
  public sliceCfg: SliceConfig;
  public combatCfg: PrototypeAConfig;
  public sim: PrototypeBSim;

  public mode: 'base' | 'expedition' = 'base';
  public tripCount = 0;

  // Player persistent loadout across Base <-> Expedition
  public playerHp: number;
  public rifleMag: number;
  public rifleReserve: number;
  public shotgunMag: number;
  public shotgunReserve: number;
  public medkits: number;

  // Cargo: Backpack (16 slots, dropped on death) + Safe Pouch (2 slots, preserved on death)
  public backpack: LootCargoItem[] = [];
  public safePouch: LootCargoItem[] = [];
  private nextLootUid = 1;
  private tripItemsLooted = 0;
  private tripCoresLooted = 0;
  public productsFinishedThisTrip = 0;

  // Warehouse finished product stock (6 product IDs)
  public warehouseProducts: Record<string, number> = {};

  // v1.2 Craft-Affix Foundry armory & re-smelt transfer slot
  public craftedWeapons: CraftedWeapon[] = [];
  public equippedWeaponUid: number | null = null;
  public inheritedAffix: AffixId | null = null;
  public lastThawReveal: ThawRevealEvent | null = null;
  public recentThawReveals: ThawRevealEvent[] = [];
  private nextWeaponUid = 1;
  private nextRevealId = 1;
  private craftBaseToggle = 0;

  // Furnace Lv1 -> Lv2 Upgrade Progress ONLY (修正一：不解鎖 Lv2 功能)
  public furnaceAlloyContributed = 0;
  public furnaceHeatExchangerContributed = 0;
  public furnaceUpgradeCompleted = false;

  // Telemetry & logs
  public exchanges: ExchangeTelemetry = {
    ammoExchanges: 0,
    medkitExchanges: 0,
    furnaceAlloyContributed: 0,
    furnaceHeatExchangerContributed: 0,
  };
  public tripHistory: ExpeditionRunRecord[] = [];
  public commandLogCount = 0;

  // Progressive Furnace Tutorial state (v0.7, state-driven, persisted with save)
  public tutorial: TutorialState = {
    status: 'active',
    step: 1,
    collapsed: false,
  };

  // Optional listeners for live UI notifications (e.g., product finished while outside!)
  public onProductArrivedWhileOutside?: (productName: string, totalStored: number) => void;
  public onThawReveal?: (ev: ThawRevealEvent) => void;
  public onWeaponCrafted?: (weapon: CraftedWeapon) => void;
  public onStateChanged?: () => void;

  constructor(sliceCfg?: Partial<SliceConfig>, combatCfg?: Partial<PrototypeAConfig>) {
    this.sliceCfg = cloneSliceConfig({ ...cloneSliceConfig(DEFAULT_SLICE_CONFIG), ...sliceCfg });
    this.combatCfg = { ...clonePrototypeAConfig(DEFAULT_PROTOTYPE_A_CONFIG), ...combatCfg };

    this.playerHp = this.combatCfg.playerMaxHp;
    this.rifleMag = this.combatCfg.weapons.rifle.magSize;
    this.rifleReserve = this.sliceCfg.startingRifleReserve;
    this.shotgunMag = this.combatCfg.weapons.shotgun.magSize;
    this.shotgunReserve = this.sliceCfg.startingShotgunReserve;
    this.medkits = this.sliceCfg.startingMedkits;

    for (const p of PRODUCT_CATALOG) {
      this.warehouseProducts[p.id] = 0;
    }

    this.sim = new PrototypeBSim();
    this.sim.loadPreset(PRESET_LAYOUTS[0], this.sim.config.defaultSeed);
    this.sim.onThawComplete = (item: SimItem, b: Building) => this.handleSimThawComplete(item, b);
    this.sim.onProductStored = (item: SimItem) => this.handleSimProductStored(item);
  }

  /** Effective difficulty preset for current expedition (normal / hard [default] / hell) */
  public getEffectiveDifficulty(): DifficultyPresetConfig {
    return getEffectiveDifficultyPreset(this.sliceCfg);
  }

  /** Returns a cloned PrototypeAConfig scaled by the selected difficulty without mutating shared defaults */
  public getEffectiveCombatConfig(): PrototypeAConfig {
    const base = clonePrototypeAConfig(this.combatCfg);
    const diff = this.getEffectiveDifficulty();
    base.crawlerHp = diff.crawlerHp;
    base.crawlerDamage = diff.crawlerDamage;
    base.shooterHp = diff.shooterHp;
    base.shooterDamage = diff.shooterDamage;
    return base;
  }

  /** Active (non-degraded) equipped experimental weapon, or null if using standard issue */
  public getEquippedWeapon(): CraftedWeapon | null {
    if (this.equippedWeaponUid === null) return null;
    const w = this.craftedWeapons.find((x) => x.uid === this.equippedWeaponUid) ?? null;
    if (!w || w.degraded) return null;
    return w;
  }

  /** Equipped weapon even if crystallized/degraded (for UI display & re-smelt prompt) */
  public getEquippedWeaponRaw(): CraftedWeapon | null {
    if (this.equippedWeaponUid === null) return null;
    return this.craftedWeapons.find((x) => x.uid === this.equippedWeaponUid) ?? null;
  }

  public getActiveAffixes(): AffixId[] {
    const w = this.getEquippedWeapon();
    return w ? [...w.affixes] : [];
  }

  public hasActiveAffix(affix: AffixId): boolean {
    const w = this.getEquippedWeapon();
    return Boolean(w && w.affixes.includes(affix));
  }

  /** Effective expedition countdown thresholds (Greed Cold Front speeds up cold front countdown by 20%) */
  public getEffectiveColdFrontTiming(): {
    warnMin: number;
    coldStartMin: number;
    countdownSpeedMult: number;
  } {
    const greed = this.hasActiveAffix('greed_coldfront');
    const mult = greed ? 1 + this.sliceCfg.affixFoundry.greedColdfrontSpeedup : 1;
    return {
      warnMin: this.sliceCfg.expeditionTargetMin / mult,
      coldStartMin: this.sliceCfg.coldFrontStartMin / mult,
      countdownSpeedMult: mult,
    };
  }

  /** Create a glowing Unidentified Frozen Weapon Core cargo item (occupies 1 slot, auto-protected in Safe Pouch) */
  public createUnidentifiedCoreItem(coreTier: 'standard' | 'high' = 'standard'): LootCargoItem {
    return {
      uid: this.nextLootUid++,
      scrapId: coreTier === 'high' ? 'weapon_core_high' : 'weapon_core_std',
      scrapName: coreTier === 'high' ? '高階未鑑定武裝核' : '未鑑定凍結武裝核',
      outputId: 'energy_core',
      outputName: coreTier === 'high' ? '高階武裝鑄胚' : '武裝鑄胚',
      size: 'medium',
      slotCost: 1.0,
      priorityValue: coreTier === 'high' ? 145 : 130,
      isWeaponCore: true,
      coreTier,
    };
  }

  private handleSimThawComplete(item: SimItem, building: Building, rng: () => number = Math.random): void {
    if (!item.isWeaponCore) return;
    const isFast = item.fastWorkFraction >= 0.5;
    const tier = item.coreTier ?? 'standard';
    item.coreThawMode = isFast ? 'fast' : 'slow';

    let slots = 2;
    let mutationAffix: AffixId | null = null;
    let salvageBonus = 0;
    let headline = '';
    let detail = '';

    if (!isFast) {
      // Slow thaw: preserves 2 affix slots (1 behavior slot + 1 interaction slot)
      slots = 2;
      item.coreAffixSlots = 2;
      item.coreMutationAffix = null;
      headline = `✨ 慢檔解凍開獎 · ${tier === 'high' ? '高階' : ''}武裝核完整現形！`;
      detail = '保留 2 詞綴槽（1 射擊行為槽＋1 系統咬合槽），進入加工機依路線鎖定類別鑄造。';
    } else {
      // Fast thaw: salvages into material + high chance of 1 high-risk mutation affix
      salvageBonus = 1;
      this.warehouseProducts['alloy_ingot'] = (this.warehouseProducts['alloy_ingot'] ?? 0) + salvageBonus;
      const mutChance = this.sliceCfg.affixFoundry.fastThawMutationChance;
      if (rng() < mutChance) {
        mutationAffix = pickWeightedAffix('mutation', this.sliceCfg.affixFoundry.affixWeights, rng);
        slots = 1;
        item.coreAffixSlots = 1;
        item.coreMutationAffix = mutationAffix;
        const def = AFFIX_CATALOG[mutationAffix];
        headline = `⚡ 快檔急凍變異開獎！【${def.name}】`;
        detail = `拆解出合金錠 +1 並觸發高風險變異詞綴：${def.description}`;
      } else {
        slots = 0;
        item.coreAffixSlots = 0;
        item.coreMutationAffix = null;
        headline = '⚡ 快檔拆解完成（純材料）';
        detail = '急凍拆解為基礎合金錠 +1，未觸發高風險變異詞綴。';
      }
    }

    const ev: ThawRevealEvent = {
      id: this.nextRevealId++,
      x: building.x,
      y: building.y,
      thawMode: isFast ? 'fast' : 'slow',
      coreTier: tier,
      slots,
      mutationAffix,
      salvageAlloyBonus: salvageBonus,
      headline,
      detail,
      createdAtMs: Date.now(),
    };
    this.lastThawReveal = ev;
    this.recentThawReveals.unshift(ev);
    if (this.recentThawReveals.length > 10) this.recentThawReveals.length = 10;
    this.onThawReveal?.(ev);
    this.onStateChanged?.();
  }

  /** Forge an experimental affix weapon when a processed Weapon Core arrives at Warehouse */
  private forgeWeaponFromCoreItem(item: SimItem, rng: () => number = Math.random): CraftedWeapon | null {
    const thawMode = item.coreThawMode ?? 'slow';
    const tier = item.coreTier ?? 'standard';
    const route: CraftRouteKind = item.coreRouteKind ?? 'coolant_line';
    const afCfg = this.sliceCfg.affixFoundry;

    // Fast-thawed core with no mutation -> pure salvage bonus, no weapon created
    if (thawMode === 'fast' && !item.coreMutationAffix && !this.inheritedAffix) {
      this.warehouseProducts['alloy_ingot'] = (this.warehouseProducts['alloy_ingot'] ?? 0) + 1;
      return null;
    }

    const affixes: AffixId[] = [];
    const used = new Set<AffixId>();
    let inheritedUsed = false;

    if (this.inheritedAffix) {
      affixes.push(this.inheritedAffix);
      used.add(this.inheritedAffix);
      this.inheritedAffix = null;
      inheritedUsed = true;
    }

    if (thawMode === 'fast') {
      if (item.coreMutationAffix && !used.has(item.coreMutationAffix as AffixId)) {
        affixes.push(item.coreMutationAffix as AffixId);
        used.add(item.coreMutationAffix as AffixId);
      }
    } else {
      // Slow thaw (2 slots): Slot 1 locked by processing route, Slot 2 fills complementary behavior/interaction slot
      const lockedCat: AffixCategory = afCfg.routeCategoryMap[route] ?? 'shooting';
      const secondCat: AffixCategory = lockedCat === 'shooting' ? 'system' : 'shooting';

      const hasLocked = affixes.some((id) => AFFIX_CATALOG[id].category === lockedCat);
      if (!hasLocked) {
        const picked = pickWeightedAffix(lockedCat, afCfg.affixWeights, rng, used);
        affixes.push(picked);
        used.add(picked);
      }
      if (affixes.length < 2) {
        const picked2 = pickWeightedAffix(secondCat, afCfg.affixWeights, rng, used);
        affixes.push(picked2);
        used.add(picked2);
      }
    }

    const baseWeapon: WeaponId = this.craftBaseToggle % 2 === 0 ? 'rifle' : 'shotgun';
    this.craftBaseToggle++;

    const weapon: CraftedWeapon = {
      uid: this.nextWeaponUid++,
      name: buildCraftedWeaponName(baseWeapon, affixes, tier),
      baseWeapon,
      affixes,
      routeUsed: route,
      thawModeUsed: thawMode,
      coreTier: tier,
      tripsUsed: 0,
      maxTrips: Math.max(1, Math.round(afCfg.weaponMaxTrips)),
      degraded: false,
      ...(inheritedUsed ? { inheritedFromUid: 1 } : {}),
    };

    this.craftedWeapons.unshift(weapon);
    if (!this.getEquippedWeapon()) {
      this.equippedWeaponUid = weapon.uid;
    }
    this.onWeaponCrafted?.(weapon);
    return weapon;
  }

  private handleSimProductStored(item: SimItem): void {
    const id = item.outputId || 'alloy_ingot';
    this.warehouseProducts[id] = (this.warehouseProducts[id] ?? 0) + 1;

    if (item.isWeaponCore) {
      this.forgeWeaponFromCoreItem(item);
    }

    // Tutorial Step 4 -> 5: first finished product enters warehouse
    if (this.tutorial.status === 'active' && this.tutorial.step <= 4 && this.getTotalWarehouseProducts() > 0) {
      this.tutorial.step = 5;
      this.tutorial.collapsed = false;
    }
    if (this.mode === 'expedition') {
      this.productsFinishedThisTrip++;
      this.onProductArrivedWhileOutside?.(item.outputName, this.getTotalWarehouseProducts());
    }
    this.onStateChanged?.();
  }

  public getTotalWarehouseProducts(): number {
    return Object.values(this.warehouseProducts).reduce((a, b) => a + b, 0);
  }

  public getUsedSlots(list: LootCargoItem[]): number {
    return list.reduce((sum, it) => sum + it.slotCost, 0);
  }

  public getTotalCargoCount(): number {
    return this.backpack.length + this.safePouch.length;
  }

  public rollRandomLootItem(rng: () => number = Math.random, qualityBoost = false): LootCargoItem {
    // Pick scrap type using catalog weights (8 frozen scrap -> 6 outputs). Greed Cold Front biases toward high-value items!
    const weighted = SCRAP_CATALOG.map((s) => {
      const meta = getProductMeta(s.outputId);
      const boost = qualityBoost && meta.priorityValue >= 85 ? 2.4 : 1.0;
      return { scrap: s, w: s.weight * boost };
    });
    const totalW = weighted.reduce((s, x) => s + x.w, 0);
    let r = rng() * totalW;
    let scrap = SCRAP_CATALOG[0];
    for (const entry of weighted) {
      r -= entry.w;
      if (r <= 0) {
        scrap = entry.scrap;
        break;
      }
    }

    // Roll size class: 60% small (0.5 slot), 30% medium (1.0 slot), 10% large (2.0 slots)
    const sr = rng();
    let size: LootSizeClass = 'small';
    if (sr < this.sliceCfg.sizeWeightSmall) {
      size = 'small';
    } else if (sr < this.sliceCfg.sizeWeightSmall + this.sliceCfg.sizeWeightMedium) {
      size = 'medium';
    } else {
      size = 'large';
    }

    const meta = getProductMeta(scrap.outputId);
    // Larger/rarer pieces get higher priority value for Safe Pouch auto-protect
    const sizeBonus = size === 'large' ? 15 : size === 'medium' ? 5 : 0;

    return {
      uid: this.nextLootUid++,
      scrapId: scrap.id,
      scrapName: scrap.name,
      outputId: scrap.outputId,
      outputName: scrap.outputName,
      size,
      slotCost: slotCostForSize(size),
      priorityValue: meta.priorityValue + sizeBonus,
    };
  }

  /** Step factory continuously in the background during Expedition (base always safe!) */
  public stepBackgroundFactory(dtSec: number): void {
    if (dtSec > 0) {
      this.sim.step(dtSec);
    }
  }

  /** Compute live pure-bonus synergy from Base Beacon (15-25 kW) & Warehouse Products */
  public getLiveSynergy(): LiveSynergyBonus {
    const beaconKw = this.sim.beaconKw;
    const totalStored = this.getTotalWarehouseProducts();
    const beaconFrac = Math.max(0, Math.min(1, (beaconKw - 15) / 10));
    const prodFrac = Math.max(0, Math.min(1, totalStored / Math.max(1, this.sliceCfg.radarProductCapCount)));

    const radarRangePx =
      this.sliceCfg.radarBaseRangePx +
      beaconFrac * this.sliceCfg.radarBeaconMaxBonusPx +
      prodFrac * this.sliceCfg.radarProductMaxBonusPx;

    // Pure bonus mitigation: 0% at floor (never penalizes!), up to 45% at full beacon + products
    const combinedBonus = beaconFrac * 0.65 + prodFrac * 0.35;
    const coldMitigationPct = combinedBonus * this.sliceCfg.beaconMaxColdMitigationPct;
    const baseColdDps = this.getEffectiveDifficulty().coldFrontBaseDps;
    const effectiveColdDps = baseColdDps * (1 - coldMitigationPct);

    return {
      beaconKw,
      totalStoredProducts: totalStored,
      radarRangePx,
      coldMitigationPct,
      effectiveColdDps,
      productsFinishedThisTrip: this.productsFinishedThisTrip,
    };
  }

  /** Advance equipped experimental weapon wear by 1 trip; returns notice if crystallized/degraded */
  private recordEquippedWeaponTripWear(): { degradedNow: boolean; notice: string } {
    const w = this.getEquippedWeapon();
    if (!w) return { degradedNow: false, notice: '' };
    w.tripsUsed++;
    if (w.tripsUsed >= w.maxTrips) {
      w.degraded = true;
      return {
        degradedNow: true,
        notice: ` ｜ ❄ 實驗武器「${w.name}」已滿 ${w.maxTrips} 趟結晶退化，可於基地回爐保留 1 詞綴轉移！`,
      };
    }
    return { degradedNow: false, notice: '' };
  }

  /** Unified command dispatcher (serializable sync boundary) */
  public dispatch(cmd: SliceCommand): SliceCommandResult {
    this.commandLogCount++;
    let result: SliceCommandResult;

    switch (cmd.type) {
      case 'SET_DIFFICULTY': {
        this.sliceCfg.difficulty = cmd.difficulty;
        const diff = this.getEffectiveDifficulty();
        // Keep mirror fields aligned for any legacy readers
        this.sliceCfg.crateCount = diff.crateCount;
        this.sliceCfg.enemyDropChance = diff.enemyDropChance;
        this.sliceCfg.coldFrontBaseDps = diff.coldFrontBaseDps;
        this.sliceCfg.coldFrontReinforceIntervalSec = diff.coldFrontReinforceIntervalSec;
        this.sliceCfg.normalReinforceIntervalSec = diff.normalReinforceIntervalSec;
        this.sliceCfg.maxConcurrentEnemies = diff.maxConcurrentEnemies;
        result = {
          ok: true,
          message: `搜打撤難度切換為：${diff.label}（${diff.badge} · 初始 ${diff.initialCrawlers + diff.initialShooters} 敵 / 上限 ${diff.maxConcurrentEnemies}）`,
        };
        break;
      }

      case 'START_EXPEDITION': {
        this.mode = 'expedition';
        this.tripCount++;
        this.tripItemsLooted = 0;
        this.tripCoresLooted = 0;
        this.productsFinishedThisTrip = 0;
        if (this.playerHp <= 0) this.playerHp = this.combatCfg.playerMaxHp;
        if (this.tutorial.status === 'active') {
          if (this.tutorial.step === 1) {
            this.tutorial.step = 2;
            this.tutorial.collapsed = false;
          } else if (this.tutorial.step === 6) {
            this.tutorial.status = 'completed';
          }
        }
        const diff = this.getEffectiveDifficulty();
        result = {
          ok: true,
          message: `第 ${this.tripCount} 趟出門搜打撤開始［${diff.label}］（基地產線於背景持續運作）`,
        };
        break;
      }

      case 'LOOT_ITEM': {
        result = this.handleLootItem(cmd.item);
        if (result.ok && this.tutorial.status === 'active' && this.tutorial.step === 2) {
          this.tutorial.step = 3;
          this.tutorial.collapsed = false;
        }
        break;
      }

      case 'SWAP_SAFE_POUCH': {
        result = this.handleManualSafeSwap();
        break;
      }

      case 'USE_MEDKIT': {
        if (this.medkits <= 0) {
          result = { ok: false, message: '沒有回血包（可在基地用 1 件成品兌換）' };
        } else if (this.playerHp >= this.combatCfg.playerMaxHp) {
          result = { ok: false, message: '目前血量已滿，無需使用回血包' };
        } else {
          this.medkits--;
          const before = this.playerHp;
          this.playerHp = Math.min(this.combatCfg.playerMaxHp, this.playerHp + this.sliceCfg.medkitHealHp);
          result = { ok: true, message: `使用回血包 +${Math.round(this.playerHp - before)} HP` };
        }
        break;
      }

      case 'EXTRACT_TO_BASE': {
        const allItems = [...this.safePouch, ...this.backpack];
        const coreCount = allItems.filter((it) => it.isWeaponCore).length;
        const dump = this.sim.enqueueFrozenItems(allItems);
        // Remove dumped items from cargo; keep any overflow if Unload buffer (48) was completely full
        const remaining = allItems.slice(dump.accepted);
        this.safePouch = [];
        this.backpack = [];
        for (const rem of remaining) {
          this.handleLootItem(rem, false);
        }

        const timing = this.getEffectiveColdFrontTiming();
        const wear = this.recordEquippedWeaponTripWear();
        const tel = this.sim.getTelemetry();
        this.tripHistory.unshift({
          tripNumber: this.tripCount,
          difficulty: this.sliceCfg.difficulty,
          outcome: 'extracted',
          deviceMode: cmd.deviceMode,
          durationSec: cmd.durationSec,
          reached8MinWarning: cmd.durationSec >= timing.warnMin * 60,
          reachedColdFront: cmd.durationSec >= timing.coldStartMin * 60,
          coldFrontSurvivedSec: cmd.coldFrontSurvivedSec,
          itemsLooted: this.tripItemsLooted,
          coresLooted: this.tripCoresLooted,
          itemsDeliveredToUnload: dump.accepted,
          itemsLostOnDeath: 0,
          safePouchSaved: 0,
          unloadQueueAfterReturn: tel.unloadStagingCount,
          warehouseProductsAfterReturn: this.getTotalWarehouseProducts(),
          killsTotal: cmd.killsTotal,
          damageTaken: cmd.damageTaken,
        });
        this.mode = 'base';
        if (
          this.tutorial.status === 'active' &&
          this.tutorial.step <= 3 &&
          (dump.accepted > 0 || tel.unloadStagingCount > 0)
        ) {
          this.tutorial.step = this.getTotalWarehouseProducts() > 0 ? 5 : 4;
          this.tutorial.collapsed = false;
        }
        const coreTag = coreCount > 0 ? `（含 ${coreCount} 顆未鑑定武裝核）` : '';
        result = {
          ok: true,
          delivered: dump.accepted,
          weaponDegraded: wear.degradedNow,
          message:
            (dump.overflow > 0
              ? `撤離成功！已自動倒貨 ${dump.accepted} 件進卸貨口${coreTag}（${dump.overflow} 件因暫存 48 格滿留於揹包）`
              : `撤離成功！${dump.accepted} 件凍結料${coreTag}已自動倒進卸貨口暫存`) + wear.notice,
        };
        break;
      }

      case 'HANDLE_DEATH': {
        // Death rule: Backpack dropped (lost), Safe Pouch PRESERVED (incl. Weapon Cores!) & auto-dumped at base, Base factory unaffected!
        const lostCount = this.backpack.length;
        const savedItems = [...this.safePouch];
        const savedCores = savedItems.filter((it) => it.isWeaponCore).length;
        this.backpack = [];
        this.safePouch = [];

        const dump = this.sim.enqueueFrozenItems(savedItems);
        const remaining = savedItems.slice(dump.accepted);
        for (const rem of remaining) {
          this.safePouch.push(rem);
        }

        const timing = this.getEffectiveColdFrontTiming();
        const wear = this.recordEquippedWeaponTripWear();

        // Respawn at Base with full HP
        this.playerHp = this.combatCfg.playerMaxHp;
        const tel = this.sim.getTelemetry();
        this.tripHistory.unshift({
          tripNumber: this.tripCount,
          difficulty: this.sliceCfg.difficulty,
          outcome: 'died',
          deviceMode: cmd.deviceMode,
          durationSec: cmd.durationSec,
          reached8MinWarning: cmd.durationSec >= timing.warnMin * 60,
          reachedColdFront: cmd.durationSec >= timing.coldStartMin * 60,
          coldFrontSurvivedSec: cmd.coldFrontSurvivedSec,
          itemsLooted: this.tripItemsLooted,
          coresLooted: this.tripCoresLooted,
          itemsDeliveredToUnload: dump.accepted,
          itemsLostOnDeath: lostCount,
          safePouchSaved: savedItems.length,
          unloadQueueAfterReturn: tel.unloadStagingCount,
          warehouseProductsAfterReturn: this.getTotalWarehouseProducts(),
          killsTotal: cmd.killsTotal,
          damageTaken: cmd.damageTaken,
        });
        this.mode = 'base';
        const coreNote = savedCores > 0 ? `含 ${savedCores} 顆武裝核` : '已倒進卸貨口';
        result = {
          ok: true,
          lost: lostCount,
          saved: savedItems.length,
          delivered: dump.accepted,
          weaponDegraded: wear.degradedNow,
          message: `陣亡重生回基地：揹包掉落 ${lostCount} 件；安全格保住 ${savedItems.length} 件（${coreNote}）；產線未受影響${wear.notice}`,
        };
        break;
      }

      case 'EXCHANGE_AMMO': {
        const consumed = this.consumeAnyProducts(this.sliceCfg.exchangeAmmoCostProducts);
        if (!consumed) {
          result = { ok: false, message: '倉庫成品不足（需要 1 件成品）' };
        } else {
          this.rifleReserve += this.sliceCfg.exchangeAmmoRifleGain;
          this.shotgunReserve += this.sliceCfg.exchangeAmmoShotgunGain;
          this.exchanges.ammoExchanges++;
          if (this.tutorial.status === 'active' && this.tutorial.step <= 5) {
            this.tutorial.step = 6;
            this.tutorial.collapsed = false;
          }
          result = {
            ok: true,
            message: `已用 1 成品換取彈藥包：步槍 +${this.sliceCfg.exchangeAmmoRifleGain} / 霰彈 +${this.sliceCfg.exchangeAmmoShotgunGain}`,
          };
        }
        break;
      }

      case 'EXCHANGE_MEDKIT': {
        const consumed = this.consumeAnyProducts(this.sliceCfg.exchangeMedkitCostProducts);
        if (!consumed) {
          result = { ok: false, message: '倉庫成品不足（需要 1 件成品）' };
        } else {
          this.medkits += this.sliceCfg.exchangeMedkitGain;
          this.exchanges.medkitExchanges++;
          if (this.tutorial.status === 'active' && this.tutorial.step <= 5) {
            this.tutorial.step = 6;
            this.tutorial.collapsed = false;
          }
          result = {
            ok: true,
            message: `已用 1 成品換取回血包 +${this.sliceCfg.exchangeMedkitGain}（目前持有 ${this.medkits} 個）`,
          };
        }
        break;
      }

      case 'CONTRIBUTE_FURNACE_UPGRADE': {
        if (this.furnaceUpgradeCompleted) {
          result = { ok: false, message: '爐火 Lv2 升級材料已備齊（20/20，本切片不解鎖 Lv2 功能）' };
          break;
        }
        const needHx = Math.max(
          0,
          this.sliceCfg.furnaceUpgradeNeedHeatExchanger - this.furnaceHeatExchangerContributed,
        );
        const needAlloy = Math.max(
          0,
          this.sliceCfg.furnaceUpgradeNeedAlloyIngot - this.furnaceAlloyContributed,
        );

        const giveHx = Math.min(needHx, this.warehouseProducts['heat_exchanger'] ?? 0);
        const giveAlloy = Math.min(needAlloy, this.warehouseProducts['alloy_ingot'] ?? 0);
        const totalGive = giveHx + giveAlloy;

        if (totalGive <= 0) {
          result = {
            ok: false,
            message: `倉庫目前無可投入的爐火升級料（尚缺 熱交換芯 ×${needHx}、合金錠 ×${needAlloy}）`,
          };
        } else {
          this.warehouseProducts['heat_exchanger'] -= giveHx;
          this.warehouseProducts['alloy_ingot'] -= giveAlloy;
          this.furnaceHeatExchangerContributed += giveHx;
          this.furnaceAlloyContributed += giveAlloy;
          this.exchanges.furnaceHeatExchangerContributed = this.furnaceHeatExchangerContributed;
          this.exchanges.furnaceAlloyContributed = this.furnaceAlloyContributed;

          const doneNow =
            this.furnaceHeatExchangerContributed >= this.sliceCfg.furnaceUpgradeNeedHeatExchanger &&
            this.furnaceAlloyContributed >= this.sliceCfg.furnaceUpgradeNeedAlloyIngot;
          if (doneNow) this.furnaceUpgradeCompleted = true;

          if (this.tutorial.status === 'active' && this.tutorial.step <= 5) {
            this.tutorial.step = 6;
            this.tutorial.collapsed = false;
          }

          result = {
            ok: true,
            contributed: totalGive,
            message: doneNow
              ? `🎉 已投入 ${totalGive} 件，爐火 Lv2 升級材料 20/20 備齊！（本切片驗證材料進度，Lv2 功能留待下一階段）`
              : `已投入爐火升級料：熱交換芯 +${giveHx}、合金錠 +${giveAlloy}`,
          };
        }
        break;
      }

      case 'LOOT_CRATE': {
        let taken = 0;
        let safePlaced = 0;
        const remainingItems: LootCargoItem[] = [];
        for (const it of cmd.items) {
          const r = this.handleLootItem(it, true);
          if (r.ok) {
            taken++;
            if (r.placedInSafe) safePlaced++;
          } else {
            remainingItems.push(it);
          }
        }
        if (taken > 0 && this.tutorial.status === 'active' && this.tutorial.step === 2) {
          this.tutorial.step = 3;
          this.tutorial.collapsed = false;
        }
        result = {
          ok: taken > 0,
          taken,
          remainingItems,
          placedInSafe: safePlaced > 0,
          message:
            taken > 0
              ? remainingItems.length > 0
                ? `已採集 ${taken} 件凍結料（揹包已滿，箱內尚餘 ${remainingItems.length} 件）`
                : `已採集 ${taken} 件凍結料${safePlaced > 0 ? '（含自動進安全格）' : ''}`
              : '揹包 16 格已滿！請前往撤離點回基地倒貨',
        };
        break;
      }

      case 'RELOAD_WEAPON': {
        const wCfg = this.combatCfg.weapons[cmd.weapon];
        const curMag = cmd.weapon === 'rifle' ? this.rifleMag : this.shotgunMag;
        const curRes = cmd.weapon === 'rifle' ? this.rifleReserve : this.shotgunReserve;
        const needed = Math.max(0, wCfg.magSize - curMag);
        if (needed <= 0) {
          result = { ok: false, roundsLoaded: 0, message: `${wCfg.name} 彈匣已滿` };
        } else if (curRes <= 0) {
          result = { ok: false, roundsLoaded: 0, message: `${wCfg.name} 備彈已空` };
        } else {
          const loaded = Math.min(needed, curRes);
          if (cmd.weapon === 'rifle') {
            this.rifleMag += loaded;
            this.rifleReserve -= loaded;
          } else {
            this.shotgunMag += loaded;
            this.shotgunReserve -= loaded;
          }
          result = {
            ok: true,
            roundsLoaded: loaded,
            message: `${wCfg.name} 已換彈 +${loaded} 發（剩餘備彈 ${curRes - loaded}）`,
          };
        }
        break;
      }

      case 'DUMP_REMAINING_CARGO': {
        const allItems = [...this.safePouch, ...this.backpack];
        if (allItems.length === 0) {
          result = { ok: false, delivered: 0, message: '目前沒有待補倒貨的凍結料' };
          break;
        }
        const dump = this.sim.enqueueFrozenItems(allItems);
        const remaining = allItems.slice(dump.accepted);
        this.safePouch = [];
        this.backpack = [];
        for (const rem of remaining) {
          this.handleLootItem(rem, false);
        }
        result = {
          ok: dump.accepted > 0,
          delivered: dump.accepted,
          message:
            dump.accepted > 0
              ? dump.overflow > 0
                ? `已手動補倒貨 ${dump.accepted} 件（尚餘 ${dump.overflow} 件待卸貨口騰出空位）`
                : `已手動補倒貨 ${dump.accepted} 件，揹包全數清空進卸貨口`
              : '卸貨口暫存仍滿（48/48），請稍待產線消化後再試',
        };
        break;
      }

      case 'EQUIP_WEAPON': {
        if (cmd.weaponUid === null) {
          this.equippedWeaponUid = null;
          result = { ok: true, message: '已切換回制式武器（無詞綴，不退化）' };
          break;
        }
        const target = this.craftedWeapons.find((w) => w.uid === cmd.weaponUid);
        if (!target) {
          result = { ok: false, message: '找不到指定的實驗武器' };
        } else if (target.degraded) {
          result = {
            ok: false,
            message: `「${target.name}」已結晶退化，請點「回爐保留 1 詞綴」轉移至下一把武器`,
          };
        } else {
          this.equippedWeaponUid = target.uid;
          result = { ok: true, message: `已裝備實驗武器：${target.name}（剩餘 ${target.maxTrips - target.tripsUsed}/${target.maxTrips} 趟）` };
        }
        break;
      }

      case 'RESMELT_WEAPON': {
        const idx = this.craftedWeapons.findIndex((w) => w.uid === cmd.weaponUid);
        if (idx < 0) {
          result = { ok: false, message: '找不到可回爐的實驗武器' };
          break;
        }
        const target = this.craftedWeapons[idx];
        if (!target.affixes.includes(cmd.keepAffix)) {
          result = { ok: false, message: '指定的保留詞綴不存在於該把武器上' };
          break;
        }
        this.craftedWeapons.splice(idx, 1);
        if (this.equippedWeaponUid === target.uid) {
          const nextActive = this.craftedWeapons.find((w) => !w.degraded) ?? null;
          this.equippedWeaponUid = nextActive ? nextActive.uid : null;
        }
        this.inheritedAffix = cmd.keepAffix;
        this.warehouseProducts['alloy_ingot'] = (this.warehouseProducts['alloy_ingot'] ?? 0) + 1;
        const keptDef = AFFIX_CATALOG[cmd.keepAffix];
        result = {
          ok: true,
          message: `♻ 已回爐「${target.name}」！保留詞綴【${keptDef.name}】存入爐火繼承槽（下把鑄造必定繼承），並回收合金錠 +1`,
        };
        break;
      }

      case 'DEBUG_INJECT_CORES': {
        const cnt = Math.max(1, Math.min(6, Math.round(cmd.count ?? 2)));
        const tier = cmd.coreTier ?? 'standard';
        const items: LootCargoItem[] = [];
        for (let i = 0; i < cnt; i++) {
          items.push(this.createUnidentifiedCoreItem(tier));
        }
        // Pair with matching frozen scrap so processors always have a pair to finish immediately
        for (let i = 0; i < cnt; i++) {
          items.push(this.rollRandomLootItem());
        }
        const dump = this.sim.enqueueFrozenItems(items);
        result = {
          ok: dump.accepted > 0,
          delivered: dump.accepted,
          message: `已投入 ${cnt} 顆${tier === 'high' ? '高階' : ''}未鑑定武裝核（含配對凍結料，共 ${dump.accepted} 件）進卸貨口`,
        };
        break;
      }

      case 'DEBUG_GRANT_WEAPON': {
        const baseWeapon: WeaponId = cmd.baseWeapon ?? 'rifle';
        const routeUsed: CraftRouteKind = cmd.routeUsed ?? 'coolant_line';
        const thawModeUsed: 'slow' | 'fast' = cmd.thawModeUsed ?? 'slow';
        const coreTier: 'standard' | 'high' = cmd.coreTier ?? 'standard';
        const affixes = cmd.affixes.slice(0, 2);
        const w: CraftedWeapon = {
          uid: this.nextWeaponUid++,
          name: buildCraftedWeaponName(baseWeapon, affixes, coreTier),
          baseWeapon,
          affixes,
          routeUsed,
          thawModeUsed,
          coreTier,
          tripsUsed: 0,
          maxTrips: Math.max(1, Math.round(this.sliceCfg.affixFoundry.weaponMaxTrips)),
          degraded: false,
        };
        this.craftedWeapons.unshift(w);
        this.equippedWeaponUid = w.uid;
        this.onWeaponCrafted?.(w);
        result = {
          ok: true,
          craftedWeapon: w,
          message: `已鑄造並裝備實驗武器：${w.name}（${CRAFT_ROUTE_LABEL[routeUsed]} · ${AFFIX_CATEGORY_LABEL[AFFIX_CATALOG[affixes[0]]?.category ?? 'shooting']}）`,
        };
        break;
      }

      case 'SKIP_TUTORIAL': {
        this.tutorial.status = 'skipped';
        this.tutorial.collapsed = false;
        result = { ok: true, message: '已跳過爐火教學（可於參數表隨時重開教學）' };
        break;
      }

      case 'COMPLETE_TUTORIAL': {
        this.tutorial.status = 'completed';
        this.tutorial.step = 6;
        this.tutorial.collapsed = false;
        result = { ok: true, message: '爐火教學完成！祝你搜打撤順利' };
        break;
      }

      case 'RESTART_TUTORIAL': {
        this.tutorial = { status: 'active', step: 1, collapsed: false };
        result = { ok: true, message: '已重新開啟爐火教學（步驟 1/6）' };
        break;
      }

      case 'TOGGLE_TUTORIAL_COLLAPSED': {
        this.tutorial.collapsed =
          typeof cmd.collapsed === 'boolean' ? cmd.collapsed : !this.tutorial.collapsed;
        result = { ok: true, message: this.tutorial.collapsed ? '已收合教學卡' : '已展開教學卡' };
        break;
      }
    }

    this.onStateChanged?.();
    return result;
  }

  /**
   * Auto-protect highest-value items in the 2-slot Safe Pouch; overflow to 16-slot Backpack.
   */
  private handleLootItem(item: LootCargoItem, countForTrip = true): SliceCommandResult {
    const safeUsed = this.getUsedSlots(this.safePouch);
    const bpUsed = this.getUsedSlots(this.backpack);

    const recordCount = () => {
      if (!countForTrip) return;
      this.tripItemsLooted++;
      if (item.isWeaponCore) this.tripCoresLooted++;
    };

    // 1. Direct fit in Safe Pouch
    if (safeUsed + item.slotCost <= this.sliceCfg.safePouchSlots + 1e-6) {
      this.safePouch.push(item);
      recordCount();
      return { ok: true, placedInSafe: true, message: `已拾取 ${item.scrapName}（${sizeLabel(item.size)}）→ 安全格` };
    }

    // 2. If higher priority than lower-value item(s) in Safe Pouch and displacing them fits both containers, auto-promote!
    if (this.safePouch.length > 0 && item.slotCost <= this.sliceCfg.safePouchSlots + 1e-6) {
      const sortedSafeIndices = this.safePouch
        .map((_, idx) => idx)
        .filter((idx) => this.safePouch[idx].priorityValue < item.priorityValue)
        .sort((a, b) => this.safePouch[a].priorityValue - this.safePouch[b].priorityValue);

      const toDisplace: number[] = [];
      let freedSlots = 0;
      for (const idx of sortedSafeIndices) {
        toDisplace.push(idx);
        freedSlots += this.safePouch[idx].slotCost;
        if (safeUsed - freedSlots + item.slotCost <= this.sliceCfg.safePouchSlots + 1e-6) {
          break;
        }
      }

      if (
        toDisplace.length > 0 &&
        safeUsed - freedSlots + item.slotCost <= this.sliceCfg.safePouchSlots + 1e-6 &&
        bpUsed + freedSlots <= this.sliceCfg.backpackSlots + 1e-6
      ) {
        const displaceSet = new Set(toDisplace);
        const displacedItems: LootCargoItem[] = [];
        this.safePouch = this.safePouch.filter((it, idx) => {
          if (displaceSet.has(idx)) {
            displacedItems.push(it);
            return false;
          }
          return true;
        });
        this.safePouch.push(item);
        this.backpack.push(...displacedItems);
        recordCount();
        const displacedNames = displacedItems.map((d) => d.scrapName).join('、');
        return {
          ok: true,
          placedInSafe: true,
          message: `高價值 ${item.scrapName} 自動移入安全格（${displacedNames} 移至揹包）`,
        };
      }
    }

    // 3. Otherwise place into 16-slot Backpack
    if (bpUsed + item.slotCost <= this.sliceCfg.backpackSlots + 1e-6) {
      this.backpack.push(item);
      recordCount();
      return { ok: true, placedInSafe: false, message: `已拾取 ${item.scrapName}（${sizeLabel(item.size)}）→ 揹包` };
    }

    return { ok: false, message: '揹包 16 格已滿！請前往撤離點回基地倒貨' };
  }

  /**
   * 1-tap Safe Pouch swap: swaps the highest-value item in Backpack with the lowest-value item
   * in Safe Pouch (or rotates items between them if equal priority) so player always has manual control.
   */
  private handleManualSafeSwap(): SliceCommandResult {
    if (this.backpack.length === 0) {
      return { ok: false, message: '揹包為空，無可互換料件' };
    }

    const bpIndices = this.backpack
      .map((_, idx) => idx)
      .sort((a, b) => this.backpack[b].priorityValue - this.backpack[a].priorityValue);
    const safeUsed = this.getUsedSlots(this.safePouch);
    const bpUsed = this.getUsedSlots(this.backpack);

    // 1. Direct fit of highest-priority backpack item into free safe slot
    for (const bIdx of bpIndices) {
      const candidate = this.backpack[bIdx];
      if (safeUsed + candidate.slotCost <= this.sliceCfg.safePouchSlots + 1e-6) {
        this.backpack.splice(bIdx, 1);
        this.safePouch.push(candidate);
        return { ok: true, message: `已將 ${candidate.scrapName} 移入安全格` };
      }
    }

    // 2. Find highest-priority compatible (backpackItem <-> safeItem) swap
    const safeIndices = this.safePouch
      .map((_, idx) => idx)
      .sort((a, b) => this.safePouch[a].priorityValue - this.safePouch[b].priorityValue);

    for (const bIdx of bpIndices) {
      const candidate = this.backpack[bIdx];
      for (const sIdx of safeIndices) {
        const safeItem = this.safePouch[sIdx];
        const nextSafe = safeUsed - safeItem.slotCost + candidate.slotCost;
        const nextBp = bpUsed - candidate.slotCost + safeItem.slotCost;
        if (
          nextSafe <= this.sliceCfg.safePouchSlots + 1e-6 &&
          nextBp <= this.sliceCfg.backpackSlots + 1e-6
        ) {
          this.safePouch.splice(sIdx, 1, candidate);
          this.backpack.splice(bIdx, 1, safeItem);
          return {
            ok: true,
            message: `已互換安全格：${candidate.scrapName} ↔ ${safeItem.scrapName}`,
          };
        }
      }
    }

    return { ok: false, message: '安全格與揹包體積不匹配，無法互換' };
  }

  /** Consume N finished products for Ammo/Medkit exchange, preferring non-upgrade items first */
  private consumeAnyProducts(count: number): boolean {
    if (this.getTotalWarehouseProducts() < count) return false;
    // Prefer non-Furnace-Lv2 items first so we don't eat needed alloy/heat_exchanger unnecessarily
    const order = [
      'thermal_seal',
      'conductive_coil',
      'sensor_crystal',
      'energy_core',
      'alloy_ingot',
      'heat_exchanger',
    ];
    let left = count;
    for (const id of order) {
      if (left <= 0) break;
      const avail = this.warehouseProducts[id] ?? 0;
      const take = Math.min(avail, left);
      if (take > 0) {
        this.warehouseProducts[id] -= take;
        left -= take;
      }
    }
    return left === 0;
  }

  public getSnapshot(): SliceWorldSnapshot {
    return {
      version: 'v1.2',
      difficulty: this.sliceCfg.difficulty,
      mode: this.mode,
      tripCount: this.tripCount,
      playerHp: Math.ceil(this.playerHp),
      playerMaxHp: this.combatCfg.playerMaxHp,
      rifleMag: this.rifleMag,
      rifleReserve: this.rifleReserve,
      shotgunMag: this.shotgunMag,
      shotgunReserve: this.shotgunReserve,
      medkits: this.medkits,
      backpackUsedSlots: this.getUsedSlots(this.backpack),
      backpackMaxSlots: this.sliceCfg.backpackSlots,
      backpackCount: this.backpack.length,
      safeUsedSlots: this.getUsedSlots(this.safePouch),
      safeMaxSlots: this.sliceCfg.safePouchSlots,
      safeCount: this.safePouch.length,
      warehouseProducts: { ...this.warehouseProducts },
      totalWarehouseProducts: this.getTotalWarehouseProducts(),
      craftedWeapons: this.craftedWeapons.map((w) => ({ ...w, affixes: [...w.affixes] })),
      equippedWeaponUid: this.equippedWeaponUid,
      inheritedAffix: this.inheritedAffix,
      furnaceUpgrade: {
        heatExchanger: this.furnaceHeatExchangerContributed,
        heatExchangerNeed: this.sliceCfg.furnaceUpgradeNeedHeatExchanger,
        alloyIngot: this.furnaceAlloyContributed,
        alloyIngotNeed: this.sliceCfg.furnaceUpgradeNeedAlloyIngot,
        completed: this.furnaceUpgradeCompleted,
      },
      synergy: this.getLiveSynergy(),
      exchanges: { ...this.exchanges },
      tutorial: { ...this.tutorial },
      recentTrips: this.tripHistory.slice(0, 12),
    };
  }

  /** Export complete versioned save data for localStorage persistence */
  public exportSaveData(): {
    saveVersion: number;
    savedAtIso: string;
    sliceCfg: SliceConfig;
    tripCount: number;
    playerHp: number;
    rifleMag: number;
    rifleReserve: number;
    shotgunMag: number;
    shotgunReserve: number;
    medkits: number;
    backpack: LootCargoItem[];
    safePouch: LootCargoItem[];
    warehouseProducts: Record<string, number>;
    craftedWeapons: CraftedWeapon[];
    equippedWeaponUid: number | null;
    inheritedAffix: AffixId | null;
    furnaceAlloyContributed: number;
    furnaceHeatExchangerContributed: number;
    furnaceUpgradeCompleted: boolean;
    exchanges: ExchangeTelemetry;
    tutorial: TutorialState;
    tripHistory: ExpeditionRunRecord[];
    factory: ReturnType<PrototypeBSim['exportSerializedState']>;
  } {
    return {
      saveVersion: SLICE_SAVE_VERSION,
      savedAtIso: new Date().toISOString(),
      sliceCfg: cloneSliceConfig(this.sliceCfg),
      tripCount: this.tripCount,
      playerHp: this.playerHp,
      rifleMag: this.rifleMag,
      rifleReserve: this.rifleReserve,
      shotgunMag: this.shotgunMag,
      shotgunReserve: this.shotgunReserve,
      medkits: this.medkits,
      backpack: this.backpack.map((it) => ({ ...it })),
      safePouch: this.safePouch.map((it) => ({ ...it })),
      warehouseProducts: { ...this.warehouseProducts },
      craftedWeapons: this.craftedWeapons.map((w) => ({ ...w, affixes: [...w.affixes] })),
      equippedWeaponUid: this.equippedWeaponUid,
      inheritedAffix: this.inheritedAffix,
      furnaceAlloyContributed: this.furnaceAlloyContributed,
      furnaceHeatExchangerContributed: this.furnaceHeatExchangerContributed,
      furnaceUpgradeCompleted: this.furnaceUpgradeCompleted,
      exchanges: { ...this.exchanges },
      tutorial: { ...this.tutorial },
      tripHistory: this.tripHistory.slice(0, 30).map((t) => ({ ...t })),
      factory: this.sim.exportSerializedState(),
    };
  }

  /** Import and validate versioned save data; returns true if restored cleanly */
  public importSaveData(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const data = raw as Partial<ReturnType<SliceWorldState['exportSaveData']>>;
    if (data.saveVersion !== SLICE_SAVE_VERSION) return false;
    if (!data.factory || !Array.isArray(data.factory.buildings)) return false;

    const mergedCfg = cloneSliceConfig({
      ...cloneSliceConfig(DEFAULT_SLICE_CONFIG),
      ...(data.sliceCfg ?? {}),
    });
    if (
      mergedCfg.difficulty !== 'normal' &&
      mergedCfg.difficulty !== 'hard' &&
      mergedCfg.difficulty !== 'hell'
    ) {
      mergedCfg.difficulty = 'hard';
    }
    // Always keep latest visual outdoor snow palette defaults so old saves receive v0.6 palette fix
    mergedCfg.outdoorFloorColor = DEFAULT_SLICE_CONFIG.outdoorFloorColor;
    mergedCfg.outdoorGridColor = DEFAULT_SLICE_CONFIG.outdoorGridColor;
    mergedCfg.outdoorWallColor = DEFAULT_SLICE_CONFIG.outdoorWallColor;
    mergedCfg.outdoorCoverShadowColor = DEFAULT_SLICE_CONFIG.outdoorCoverShadowColor;
    mergedCfg.outdoorCoverBaseColor = DEFAULT_SLICE_CONFIG.outdoorCoverBaseColor;
    mergedCfg.outdoorCoverTopColor = DEFAULT_SLICE_CONFIG.outdoorCoverTopColor;
    mergedCfg.outdoorCoverRimColor = DEFAULT_SLICE_CONFIG.outdoorCoverRimColor;
    this.sliceCfg = mergedCfg;

    this.tripCount = Number.isFinite(data.tripCount) ? Number(data.tripCount) : 0;
    this.playerHp = Number.isFinite(data.playerHp) ? Number(data.playerHp) : this.combatCfg.playerMaxHp;
    this.rifleMag = Number.isFinite(data.rifleMag) ? Number(data.rifleMag) : this.combatCfg.weapons.rifle.magSize;
    this.rifleReserve = Number.isFinite(data.rifleReserve) ? Number(data.rifleReserve) : this.sliceCfg.startingRifleReserve;
    this.shotgunMag = Number.isFinite(data.shotgunMag) ? Number(data.shotgunMag) : this.combatCfg.weapons.shotgun.magSize;
    this.shotgunReserve = Number.isFinite(data.shotgunReserve) ? Number(data.shotgunReserve) : this.sliceCfg.startingShotgunReserve;
    this.medkits = Number.isFinite(data.medkits) ? Number(data.medkits) : this.sliceCfg.startingMedkits;

    this.backpack = Array.isArray(data.backpack) ? data.backpack.map((it) => ({ ...it })) : [];
    this.safePouch = Array.isArray(data.safePouch) ? data.safePouch.map((it) => ({ ...it })) : [];
    let maxUid = 1;
    for (const it of [...this.backpack, ...this.safePouch]) {
      if (typeof it.uid === 'number') maxUid = Math.max(maxUid, it.uid + 1);
    }
    this.nextLootUid = Math.max(this.nextLootUid, maxUid);

    for (const p of PRODUCT_CATALOG) {
      this.warehouseProducts[p.id] = Number(data.warehouseProducts?.[p.id] ?? 0);
    }

    // Restore v1.2 Craft-Affix Foundry armory cleanly (old saves default to empty)
    this.craftedWeapons = Array.isArray(data.craftedWeapons)
      ? data.craftedWeapons
          .filter((w) => w && typeof w.uid === 'number' && Array.isArray(w.affixes))
          .map((w) => ({
            ...w,
            affixes: w.affixes.filter((id): id is AffixId => Boolean(AFFIX_CATALOG[id as AffixId])),
          }))
      : [];
    let maxWUid = 1;
    for (const w of this.craftedWeapons) {
      maxWUid = Math.max(maxWUid, w.uid + 1);
    }
    this.nextWeaponUid = Math.max(this.nextWeaponUid, maxWUid);
    this.equippedWeaponUid =
      typeof data.equippedWeaponUid === 'number' &&
      this.craftedWeapons.some((w) => w.uid === data.equippedWeaponUid)
        ? data.equippedWeaponUid
        : null;
    this.inheritedAffix =
      typeof data.inheritedAffix === 'string' && AFFIX_CATALOG[data.inheritedAffix as AffixId]
        ? (data.inheritedAffix as AffixId)
        : null;

    this.furnaceAlloyContributed = Number(data.furnaceAlloyContributed ?? 0);
    this.furnaceHeatExchangerContributed = Number(data.furnaceHeatExchangerContributed ?? 0);
    this.furnaceUpgradeCompleted = Boolean(data.furnaceUpgradeCompleted);

    if (data.exchanges) {
      this.exchanges = {
        ammoExchanges: Number(data.exchanges.ammoExchanges ?? 0),
        medkitExchanges: Number(data.exchanges.medkitExchanges ?? 0),
        furnaceAlloyContributed: this.furnaceAlloyContributed,
        furnaceHeatExchangerContributed: this.furnaceHeatExchangerContributed,
      };
    }
    this.tripHistory = Array.isArray(data.tripHistory)
      ? data.tripHistory.map((t) => ({
          ...t,
          difficulty: t.difficulty ?? 'normal',
          coresLooted: Number(t.coresLooted ?? 0),
        }))
      : [];

    this.sim.importSerializedState(data.factory);

    // Tutorial restore: old saves with existing progress (tripCount > 0 or warehouse products > 0) are NEVER interrupted
    const hasProgress =
      this.tripCount > 0 ||
      this.getTotalWarehouseProducts() > 0 ||
      this.sim.finishedStoredCount > 0 ||
      this.furnaceAlloyContributed > 0 ||
      this.furnaceHeatExchangerContributed > 0;

    if (
      data.tutorial &&
      (data.tutorial.status === 'active' ||
        data.tutorial.status === 'skipped' ||
        data.tutorial.status === 'completed') &&
      typeof data.tutorial.step === 'number' &&
      data.tutorial.step >= 1 &&
      data.tutorial.step <= 6
    ) {
      this.tutorial = {
        status: data.tutorial.status,
        step: data.tutorial.step as TutorialStep,
        collapsed: Boolean(data.tutorial.collapsed),
      };
    } else if (hasProgress) {
      this.tutorial = { status: 'completed', step: 6, collapsed: false };
    } else {
      this.tutorial = { status: 'active', step: 1, collapsed: false };
    }

    this.mode = 'base';
    return true;
  }

  public saveToLocalStorage(): boolean {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      window.localStorage.setItem(SLICE_SAVE_STORAGE_KEY, JSON.stringify(this.exportSaveData()));
      return true;
    } catch {
      return false;
    }
  }

  public loadFromLocalStorage(): boolean {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      const raw = window.localStorage.getItem(SLICE_SAVE_STORAGE_KEY);
      if (!raw) return false;
      return this.importSaveData(JSON.parse(raw));
    } catch {
      return false;
    }
  }

  public static clearLocalStorageSave(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(SLICE_SAVE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
}
