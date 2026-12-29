import { SCRAP_CATALOG } from '../prototype-b/config.ts';
import { PRESET_LAYOUTS } from '../prototype-b/presets.ts';
import { PrototypeBSim } from '../prototype-b/sim.ts';
import { SimItem } from '../prototype-b/types.ts';
import { DEFAULT_PROTOTYPE_A_CONFIG, PrototypeAConfig, clonePrototypeAConfig } from '../prototype-a/config.ts';
import {
  DEFAULT_SLICE_CONFIG,
  LootSizeClass,
  PRODUCT_CATALOG,
  SliceConfig,
  cloneSliceConfig,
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
}

export interface ExpeditionRunRecord {
  tripNumber: number;
  outcome: 'extracted' | 'died';
  deviceMode: 'desktop' | 'touch' | 'mixed';
  durationSec: number;
  reached8MinWarning: boolean;
  reachedColdFront: boolean;
  coldFrontSurvivedSec: number;
  itemsLooted: number;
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
}

export interface SliceWorldSnapshot {
  version: 'v1.0';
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
  public productsFinishedThisTrip = 0;

  // Warehouse finished product stock (6 product IDs)
  public warehouseProducts: Record<string, number> = {};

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
  public onStateChanged?: () => void;

  constructor(sliceCfg?: Partial<SliceConfig>, combatCfg?: Partial<PrototypeAConfig>) {
    this.sliceCfg = { ...cloneSliceConfig(DEFAULT_SLICE_CONFIG), ...sliceCfg };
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
    this.sim.onProductStored = (item: SimItem) => this.handleSimProductStored(item);
  }

  private handleSimProductStored(item: SimItem): void {
    const id = item.outputId || 'alloy_ingot';
    this.warehouseProducts[id] = (this.warehouseProducts[id] ?? 0) + 1;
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

  public rollRandomLootItem(rng: () => number = Math.random): LootCargoItem {
    // Pick scrap type using catalog weights (8 frozen scrap -> 6 outputs)
    const totalW = SCRAP_CATALOG.reduce((s, x) => s + x.weight, 0);
    let r = rng() * totalW;
    let scrap = SCRAP_CATALOG[0];
    for (const s of SCRAP_CATALOG) {
      r -= s.weight;
      if (r <= 0) {
        scrap = s;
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
    const effectiveColdDps = this.sliceCfg.coldFrontBaseDps * (1 - coldMitigationPct);

    return {
      beaconKw,
      totalStoredProducts: totalStored,
      radarRangePx,
      coldMitigationPct,
      effectiveColdDps,
      productsFinishedThisTrip: this.productsFinishedThisTrip,
    };
  }

  /** Unified command dispatcher (serializable sync boundary) */
  public dispatch(cmd: SliceCommand): SliceCommandResult {
    this.commandLogCount++;
    let result: SliceCommandResult;

    switch (cmd.type) {
      case 'START_EXPEDITION': {
        this.mode = 'expedition';
        this.tripCount++;
        this.tripItemsLooted = 0;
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
        result = { ok: true, message: `第 ${this.tripCount} 趟出門搜打撤開始（基地產線於背景持續運作）` };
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
        const dump = this.sim.enqueueFrozenItems(allItems);
        // Remove dumped items from cargo; keep any overflow if Unload buffer (48) was completely full
        const remaining = allItems.slice(dump.accepted);
        this.safePouch = [];
        this.backpack = [];
        for (const rem of remaining) {
          this.handleLootItem(rem, false);
        }

        const tel = this.sim.getTelemetry();
        this.tripHistory.unshift({
          tripNumber: this.tripCount,
          outcome: 'extracted',
          deviceMode: cmd.deviceMode,
          durationSec: cmd.durationSec,
          reached8MinWarning: cmd.durationSec >= this.sliceCfg.expeditionTargetMin * 60,
          reachedColdFront: cmd.durationSec >= this.sliceCfg.coldFrontStartMin * 60,
          coldFrontSurvivedSec: cmd.coldFrontSurvivedSec,
          itemsLooted: this.tripItemsLooted,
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
        result = {
          ok: true,
          delivered: dump.accepted,
          message:
            dump.overflow > 0
              ? `撤離成功！已自動倒貨 ${dump.accepted} 件進卸貨口（${dump.overflow} 件因暫存 48 格滿留於揹包）`
              : `撤離成功！${dump.accepted} 件凍結料已自動倒進卸貨口暫存`,
        };
        break;
      }

      case 'HANDLE_DEATH': {
        // Death rule: Backpack dropped (lost), Safe Pouch PRESERVED & auto-dumped at base, Base factory unaffected!
        const lostCount = this.backpack.length;
        const savedItems = [...this.safePouch];
        this.backpack = [];
        this.safePouch = [];

        const dump = this.sim.enqueueFrozenItems(savedItems);
        const remaining = savedItems.slice(dump.accepted);
        for (const rem of remaining) {
          this.safePouch.push(rem);
        }

        // Respawn at Base with full HP
        this.playerHp = this.combatCfg.playerMaxHp;
        const tel = this.sim.getTelemetry();
        this.tripHistory.unshift({
          tripNumber: this.tripCount,
          outcome: 'died',
          deviceMode: cmd.deviceMode,
          durationSec: cmd.durationSec,
          reached8MinWarning: cmd.durationSec >= this.sliceCfg.expeditionTargetMin * 60,
          reachedColdFront: cmd.durationSec >= this.sliceCfg.coldFrontStartMin * 60,
          coldFrontSurvivedSec: cmd.coldFrontSurvivedSec,
          itemsLooted: this.tripItemsLooted,
          itemsDeliveredToUnload: dump.accepted,
          itemsLostOnDeath: lostCount,
          safePouchSaved: savedItems.length,
          unloadQueueAfterReturn: tel.unloadStagingCount,
          warehouseProductsAfterReturn: this.getTotalWarehouseProducts(),
          killsTotal: cmd.killsTotal,
          damageTaken: cmd.damageTaken,
        });
        this.mode = 'base';
        result = {
          ok: true,
          lost: lostCount,
          saved: savedItems.length,
          delivered: dump.accepted,
          message: `陣亡重生回基地：揹包掉落 ${lostCount} 件；安全格保住 ${savedItems.length} 件（已倒進卸貨口）；產線未受影響`,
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

    // 1. Direct fit in Safe Pouch
    if (safeUsed + item.slotCost <= this.sliceCfg.safePouchSlots + 1e-6) {
      this.safePouch.push(item);
      if (countForTrip) this.tripItemsLooted++;
      return { ok: true, placedInSafe: true, message: `已拾取 ${item.scrapName}（${sizeLabel(item.size)}）→ 安全格` };
    }

    // 2. If higher priority than lowest item in Safe Pouch and swapping fits both containers, auto-promote!
    if (this.safePouch.length > 0) {
      let lowestIdx = 0;
      for (let i = 1; i < this.safePouch.length; i++) {
        if (this.safePouch[i].priorityValue < this.safePouch[lowestIdx].priorityValue) {
          lowestIdx = i;
        }
      }
      const displaced = this.safePouch[lowestIdx];
      if (
        item.priorityValue > displaced.priorityValue &&
        safeUsed - displaced.slotCost + item.slotCost <= this.sliceCfg.safePouchSlots + 1e-6 &&
        bpUsed + displaced.slotCost <= this.sliceCfg.backpackSlots + 1e-6
      ) {
        this.safePouch.splice(lowestIdx, 1, item);
        this.backpack.push(displaced);
        if (countForTrip) this.tripItemsLooted++;
        return {
          ok: true,
          placedInSafe: true,
          message: `高價值 ${item.scrapName} 自動移入安全格（${displaced.scrapName} 移至揹包）`,
        };
      }
    }

    // 3. Otherwise place into 16-slot Backpack
    if (bpUsed + item.slotCost <= this.sliceCfg.backpackSlots + 1e-6) {
      this.backpack.push(item);
      if (countForTrip) this.tripItemsLooted++;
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
      version: 'v1.0',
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

    const mergedCfg = { ...cloneSliceConfig(DEFAULT_SLICE_CONFIG), ...(data.sliceCfg ?? {}) };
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
    this.tripHistory = Array.isArray(data.tripHistory) ? data.tripHistory.map((t) => ({ ...t })) : [];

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
