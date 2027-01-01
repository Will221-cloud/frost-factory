import { detour, band, edgeFrost, openingSeconds, platform, riskAt, spawn } from './terrain.ts';
import { buildTerrain } from './terrainView.ts';
import { navigation } from './navigation.ts';
import { TrainDefense, breakerPos, repairCost, type Breach } from './defense.ts';
import { buildDefenseView } from './defenseView.ts';
import { setupBloom } from './bloom.ts';
import { caches, placeWall, wallHit, type IceWall } from './pack8.ts';
import * as THREE from 'three';
import './styles3d.css';
import {
  SnowTrainConfig,
  DEFAULT_SNOW_TRAIN_CONFIG,
  SNOW_TRAIN_PARAM_ROWS,
  ShadowMapSizeOption,
  cloneSnowTrainConfig,
} from './config.ts';
import {
  CarriageZone,
  InteriorDeviceType,
  SpareDeviceType,
  ThermalZone,
  computeAntiCheeseEvadeStep,
  computePartDamage,
  computeThermalProtectionRadius,
  enforceNoTrainWallClip,
  evaluateDeviceZone,
  evaluateMeleeHit,
  evaluateProtectionZoneEffect,
  evaluateSoundAlert,
  getThermalZone,
  hasLineOfSightXZ,
  isPointInSearchlightBeam,
  rayIntersectBoxXZ,
  resolveCircleCollidersXZ,
  resolveCirclePairXZ,
  searchlightSpeedMultiplier,
  selectRandomizedCoverIndices,
  shortestAngleDelta,
  stepBeastLogic,
  stepSmoothTurretYaw,
  stepStalkerLogic,
  stepStuckRecovery,
  stepThermalPool,
  stepWolfLogic,
  swapSlotWithSpareRack,
} from './logic.ts';
import {
  IceBeast3D,
  InteriorSlot3D,
  LootCrate3D,
  LootItemKind,
  OrganDrop3D,
  SiegeSwarmer3D,
  buildSnowTrainWorld,
} from './sceneBuilder.ts';
import {
  ExpeditionMap,
  INDUSTRY_META,
  LANE_META,
  MUTATION_META,
  RouteNode,
  StationEnemyProfile,
  WEATHER_META,
  advanceToNextStation,
  applyEmergencyRetreat,
  buildStationCrateContents,
  buildStationEnemyProfile,
  generateExpeditionMap,
  getCurrentNode,
  getSelectableNextNodes,
} from './expedition.ts';

import {
  CARRIAGE_MODULE_META,
  CARRIAGE_MODULE_ORDER,
  CarriageModuleId,
  CarriageModuleLevels,
  DIFFICULTY_SLIDER_META,
  DifficultySliderKey,
  DifficultySliders,
  LostPackRecord,
  RISK_ZONE_META,
  RiskZone,
  applyBomberPartHit,
  applyCarriageModuleUpgrade,
  canUpgradeCarriageModule,
  clampDifficultySlidersToModules,
  computeBomberDetonationThermalDelta,
  computeCarriageModuleBonuses,
  computeDifficultyGameplayEffects,
  computeDifficultyRewardMultiplier,
  computeEffectiveRiskZone,
  createDefaultDifficultySliders,
  createInitialCarriageModules,
  distancePointToBoxXZ,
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
} from './pack7.ts';

interface TracerVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface ParticleVisual {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rotSpd: number;
  life: number;
  maxLife: number;
  scaleStart: number;
  scaleEnd: number;
  gravity: number;
}

interface SoundRingVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface DamagePopup {
  el: HTMLDivElement;
  wx: number;
  wy: number;
  wz: number;
  life: number;
  maxLife: number;
}

type RunPhase = 'playing' | 'launching' | 'settled';
type ViewMode = 'exterior' | 'interior';
type MannedStation = 'none' | 'turret' | 'searchlight';
type ProcRecipe = 'ammo' | 'fuel' | 'scent';
type HintKind = 'loot' | 'board' | 'exit' | 'organ' | 'launch';

const ITEM_META: Record<LootItemKind, { icon: string; name: string; desc: string; cls: string }> = {
  melt: { icon: '🔷', name: '融軌材料', desc: '集滿 3 份可在車廂破冰發車前往下一站。', cls: 'has-melt' },
  fuel: { icon: '🛢', name: '高熱燃料', desc: '按 B 或點擊燃燒，可延後風暴倒數 +30 秒。', cls: 'has-fuel' },
  ammo: { icon: '🔫', name: '步槍彈藥', desc: '拾取時自動拆開直接入庫 +24 發備彈。', cls: 'has-ammo' },
  raw: { icon: '⚙', name: '加工原料', desc: '投入車廂加工機製造物資，或作為車廂模組升級資源。', cls: 'has-raw' },
  ore: { icon: '⛏', name: caches.mining.name, desc: caches.mining.effect, cls: 'has-organ' },
  seed: { icon: '🌱', name: caches.agri.name, desc: caches.agri.effect, cls: 'has-organ' },
  gear: { icon: '⚙', name: caches.processing.name, desc: caches.processing.effect, cls: 'has-organ' },
  relic: { icon: '📡', name: caches.ruin.name, desc: caches.ruin.effect, cls: 'has-organ' },
  silk: { icon: '❄', name: '織冰囊', desc: '解凍製成霜脈環，翻滾時震暈附近敵人。', cls: 'has-organ' },
  organ: { icon: '🧬', name: '熔核腺', desc: '解凍製成熱浪噴射，步槍改為扇形噴火。', cls: 'has-organ' },
  scent: { icon: '💨', name: '氣味遮蔽劑', desc: '按 V 或點擊施放，立即驅散包抄的冰原狼群。', cls: 'has-scent' },
  blueprint: { icon: '📜', name: '黑區獨佔藍圖', desc: '黑區專屬稀有藍圖，可大幅補充共享升級物資！', cls: 'has-organ' },
};

const DEVICE_META: Record<InteriorDeviceType, { icon: string; label: string; desc: string; rawCost: number }> = {
  empty: { icon: '＋', label: '空槽', desc: '從備用架零成本切入，或消耗原料建造新設備。', rawCost: 0 },
  searchlight: { icon: '🔦', label: '探照燈', desc: '光束減慢敵人、凍結追獵者。守屍怪抗光，留意兩側包抄（前區射程 +30%）。', rawCost: 0 },
  thaw: { icon: '🧪', label: '解凍機', desc: '熔核腺 → 熱浪噴射｜織冰囊 → 霜脈環', rawCost: 0 },
  processor: { icon: '⚙', label: '加工機', desc: '將原料加工成彈藥、燃料或氣味劑（中區 +25%）。', rawCost: 0 },
  turret: { icon: '🎯', label: '手動炮塔', desc: '手動操縱雙聯重火炮防禦圍城（後區 +35%）。', rawCost: 0 },
  medbay: { icon: '🩺', label: '醫療床', desc: '車內大幅加速回血（中區 +30%）。', rawCost: 1 },
  storage: { icon: '📦', label: '磁吸倉', desc: '擴大車外掉落物自動磁吸範圍（後區 +100%）。', rawCost: 0 },
  heater: { icon: '🔥', label: '暖爐', desc: '放大熱能輻射保護圈半徑（中區全車覆蓋）。', rawCost: 2 },
};

const ZONE_LABEL: Record<CarriageZone, string> = {
  front: '前',
  mid: '中',
  rear: '後',
};

const DEFAULT_SLOT_DEVICES: Record<string, InteriorDeviceType> = {
  slot_front: 'searchlight',
  slot_mid_1: 'thaw',
  slot_mid_2: 'processor',
  slot_rear_1: 'turret',
  slot_rear_2: 'empty',
};

const DEFAULT_SPARE_RACK: SpareDeviceType[] = ['storage'];

const PLAYER_RADIUS = 0.48;
const RING_CIRC = 87.96;

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function playAudioAsset(audio: HTMLAudioElement): void {
  try {
    audio.currentTime = 0;
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        /* ignore browser autoplay restriction gracefully */
      });
    }
  } catch {
    /* ignore */
  }
}

function stopAudioAsset(audio: HTMLAudioElement): void {
  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    /* ignore */
  }
}

/**
 * 3A Hold-to-Act helper (0.5s hold with live `.p3d-hold-fill` progress bar).
 * Prevents accidental clicks on high-stakes carriage actions while feeling crisp & tactile.
 */
function attachHoldAction(
  btn: HTMLButtonElement,
  getDurationMs: () => number,
  onConfirm: () => void,
): void {
  let holding = false;
  let startTs = 0;
  let rafId = 0;

  let fillEl = btn.querySelector<HTMLDivElement>('.p3d-hold-fill');
  if (!fillEl) {
    fillEl = document.createElement('div');
    fillEl.className = 'p3d-hold-fill';
    btn.prepend(fillEl);
  }

  const cancelHold = () => {
    if (!holding) return;
    holding = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    if (fillEl) fillEl.style.width = '0%';
  };

  const stepHold = () => {
    if (!holding) return;
    const dur = Math.max(120, getDurationMs());
    const elapsed = performance.now() - startTs;
    const pct = Math.min(1, elapsed / dur);
    if (fillEl) fillEl.style.width = `${(pct * 100).toFixed(1)}%`;
    if (pct >= 1) {
      cancelHold();
      if (!btn.disabled) onConfirm();
      return;
    }
    rafId = requestAnimationFrame(stepHold);
  };

  const startHold = (e: PointerEvent) => {
    if (btn.disabled || e.button !== 0) return;
    e.preventDefault();
    holding = true;
    startTs = performance.now();
    rafId = requestAnimationFrame(stepHold);
  };

  btn.addEventListener('pointerdown', startHold);
  btn.addEventListener('pointerup', cancelHold);
  btn.addEventListener('pointerleave', cancelHold);
  btn.addEventListener('pointercancel', cancelHold);
}

export function mountPrototype3D(rootEl: HTMLElement): void {
  document.title = 'Frost Factory · 裝甲雪國列車 7（?mode=3d）';
  let cfg: SnowTrainConfig = cloneSnowTrainConfig(DEFAULT_SNOW_TRAIN_CONFIG);
  let paramsOpen = false;
  let routeModalOpen = false;
  let diffModalOpen = false;

  // Static pre-baked royalty-free audio assets (ZERO runtime Web Audio API synthesis!)
  const iceCrackAudio = new Audio('./audio/ice-crack.mp3');
  iceCrackAudio.preload = 'auto';
  iceCrackAudio.volume = 0.72;

  const iceMeltAudio = new Audio('./audio/ice-melt.mp3');
  iceMeltAudio.preload = 'auto';
  iceMeltAudio.volume = 0.78;

  const hitImpactAudio = new Audio('./audio/hit-impact.wav');
  hitImpactAudio.preload = 'auto';
  hitImpactAudio.volume = 0.62;

  rootEl.innerHTML = `
    <div id="p3d-root" class="p3d-root"
      data-fps="0" data-objects="0" data-ammo="${cfg.magazineSize}"
      data-flashlight="on" data-temp="100" data-frozen="0"
      data-melt="0" data-phase="playing" data-kills="0" data-hp="${cfg.playerMaxHp}"
      data-stamina="${cfg.playerMaxStamina}" data-suppressor="off" data-dodge="0"
      data-gibs="0" data-decals="0" data-ghost="" data-feed-bubbles="0" data-random-covers="0"
      data-stunned="0" data-heat="28" data-heat-zone="safe" data-siege="0"
      data-pool-radius="${cfg.antiHugMeters.toFixed(1)}" data-searchlight="auto" data-door-sealed="false" data-spare-rack="storage"
      data-flame="false" data-engine="on" data-view="exterior" data-station="none"
      data-stalker="lurk" data-wolves-flee="0" data-scent="0"
      data-front-hull="100" data-slot-selected="slot_mid_1"
      data-station-id="n_0_1" data-industry="mining" data-weather="clear_night"
      data-mutation="normal" data-upgrade-lv="1" data-stops-cleared="0"
      data-ruined-nodes="0" data-route-open="false"
      data-debug="off" data-risk-zone="green" data-risk-escalated="false"
      data-lost-packs="0" data-carrying-pack="false" data-overload="0"
      data-salvage="6" data-blueprints="0" data-diff-mul="1.00" data-diff-open="false"
      data-valve-used="false" data-dock-tab="modules">
      <div id="p3d-canvas-host" class="p3d-canvas-host"></div>

      <!-- 3A Diegetic Frost Border (Body Temperature = Screen Border Frosting!) -->
      <div id="p3d-frost-border" class="p3d-frost-border"></div>

      <!-- 5A Floating Hover Tooltip (Icon + Name + 1-Line Function) -->
      <div id="p3d-tooltip" class="p3d-tooltip hidden" role="tooltip">
        <div id="p3d-tooltip-title" class="p3d-tooltip-title"></div>
        <div id="p3d-tooltip-desc" class="p3d-tooltip-desc"></div>
      </div>

      <!-- Hit damage flash vignette -->
      <div id="p3d-hit-vignette" class="p3d-hit-vignette"></div>

      <!-- World-projected damage popups, creature alert badges, lost-pack markers & machine feed bubbles -->
      <div id="p3d-world-fx" class="p3d-world-fx">
        <div id="p3d-alert-beast_west" class="p3d-alert-bubble hidden">!</div>
        <div id="p3d-alert-beast_east" class="p3d-alert-bubble hidden">!</div>
        <div id="p3d-alert-beast_alpha" class="p3d-alert-bubble hidden">!</div>
        <div id="p3d-alert-stalker_0" class="p3d-alert-bubble hidden">👁</div>
        <div id="p3d-alert-wolf_0" class="p3d-alert-bubble hidden">?</div>
        <div id="p3d-alert-wolf_1" class="p3d-alert-bubble hidden">?</div>
        <div id="p3d-alert-wolf_2" class="p3d-alert-bubble hidden">?</div>
        <div id="p3d-alert-bomber_0" class="p3d-alert-bubble hidden">💥</div>
        <div id="p3d-alert-bomber_1" class="p3d-alert-bubble hidden">💥</div>
        <div id="p3d-pack-marker-0" class="p3d-pack-marker hidden">🧊 遺落包</div>
        <div id="p3d-pack-marker-1" class="p3d-pack-marker hidden">🧊 遺落包</div>
        <div id="p3d-feed-thaw" class="p3d-feed-bubble hidden"><span class="p3d-feed-icon">🧬</span><span>可投器官！</span></div>
        <div id="p3d-feed-processor" class="p3d-feed-bubble hidden"><span class="p3d-feed-icon">⚙</span><span>可投原料！</span></div>
        <div id="p3d-feed-turret" class="p3d-feed-bubble hidden"><span class="p3d-feed-icon">🔫</span><span>可補炮彈！</span></div>
      </div>

      <!-- Pack 7: Lost Pack Thaw Channeling Progress Bar -->
      <div id="p3d-thaw-bar-wrap" class="p3d-thaw-bar-wrap hidden">
        <div id="p3d-thaw-bar-label">🔥 融冰回收中（不可移動或攻擊）</div>
        <div class="p3d-thaw-bar-track"><div id="p3d-thaw-bar-fill" class="p3d-thaw-bar-fill"></div></div>
      </div>

      <!-- Top-Left HUD (v7) -->
      <div class="p3d-top-left">
        <div id="p3d-stats-hud" class="p3d-stats-pill">
          <span>3D·v10</span>
          <span>FPS <strong id="p3d-fps-val">--</strong></span>
          <span>OBJ <strong id="p3d-obj-val">--</strong></span>
          <span>TRI <strong id="p3d-tri-val">--</strong></span>
        </div>
        <div class="p3d-hud-row">
          <div class="p3d-metric-pill" data-tip-title="❤ 生命值" data-tip-desc="歸零時非安全口袋物資凝結為遺落包；醫療車廂可提高上限與回血。">
            <span>❤</span>
            <div class="p3d-mini-bar is-hp"><div id="p3d-hp-fill" style="width:100%"></div></div>
            <span id="p3d-hp-val">${cfg.playerMaxHp}</span>
          </div>
          <div class="p3d-metric-pill" data-tip-title="☀ 體溫值" data-tip-desc="離開車邊降溫並凍結非安全口袋；回車旁迅速解凍。">
            <span id="p3d-temp-icon">☀</span>
            <div class="p3d-mini-bar is-temp"><div id="p3d-temp-fill" style="width:100%"></div></div>
            <span id="p3d-temp-val">100</span>
          </div>
          <div class="p3d-metric-pill" data-tip-title="⚡ 體力條" data-tip-desc="用於空格翻滾（帶無敵幀）與 C／右鍵靜音近戰背刺。">
            <span>⚡</span>
            <div class="p3d-mini-bar is-stamina"><div id="p3d-stamina-fill" style="width:100%"></div></div>
            <span id="p3d-stamina-val">${cfg.playerMaxStamina}</span>
          </div>
          <div id="p3d-scent-pill" class="p3d-metric-pill" style="display:none;border-color:rgba(45,212,191,0.8);color:#99f6e4;" data-tip-title="💨 氣味遮蔽中" data-tip-desc="持續期間冰原狼會立刻撤離無法近身包抄。">
            <span>💨</span>
            <span id="p3d-scent-val">0s</span>
          </div>
        </div>
        <!-- Compact Thermal Needle Gauge + Tight Anti-Hug Ring Pill + Engine Cutoff -->
        <div id="p3d-thermal-pill" class="p3d-thermal-pill" data-tip-title="🔥 熱能池與防貼臉圈" data-tip-desc="車體周圍 1–2 步內，怪物近戰攻速降低。熱能過低時，周邊風險上升一級。">
          <svg class="p3d-gauge-svg" viewBox="0 0 80 46" aria-label="熱能儀表">
            <path d="M 10 40 A 30 30 0 0 1 40 10" fill="none" stroke="#22c55e" stroke-width="6" stroke-linecap="round" />
            <path d="M 40 10 A 30 30 0 0 1 64 22" fill="none" stroke="#f59e0b" stroke-width="6" />
            <path d="M 64 22 A 30 30 0 0 1 70 40" fill="none" stroke="#ef4444" stroke-width="6" stroke-linecap="round" />
            <g id="p3d-heat-needle" transform="rotate(-50 40 40)">
              <line x1="40" y1="40" x2="40" y2="14" stroke="#f8fafc" stroke-width="2.6" stroke-linecap="round" />
              <circle cx="40" cy="40" r="4" fill="#fb923c" />
            </g>
          </svg>
          <span id="p3d-heat-led" class="p3d-led is-green"></span>
          <strong id="p3d-heat-val" style="font-size:14px;font-variant-numeric:tabular-nums;">28</strong>
          <span id="p3d-pool-radius-val" class="p3d-pool-radius-chip" data-tip-title="🛡 防貼臉圈＋探照燈防禦" data-tip-desc="車體周圍 1–2 步減緩近戰攻擊。探照燈會減速敵人，按 Q 過載可加強效果。">🛡 ${cfg.antiHugMeters.toFixed(1)}m</span>
          <button id="p3d-btn-engine" class="p3d-btn" style="min-height:44px;min-width:44px;padding:0 7px;font-size:12px;" type="button" data-tip-title="🔥 引擎熄爐 [K]" data-tip-desc="長按 0.5 秒或按 K 關閉引擎降溫（低於引擎基準時會觸發周邊風險升一級）。"><span>🔥K</span></button>
        </div>
      </div>

      <!-- Top-Center Storm Clock + Melt Goal + Pack 7 Risk Zone Pill + Station Pill -->
      <div id="p3d-storm-banner" class="p3d-storm-banner" style="pointer-events:auto;" data-tip-title="⛈ 風暴倒數・分區風險・融軌目標" data-tip-desc="越深入，回收收益越高，體溫下降越快。熱能過低時周邊風險提升一級。">
        <span>⛈</span>
        <span id="p3d-storm-time" class="p3d-storm-time">10:00</span>
        <span id="p3d-melt-pill" class="p3d-melt-pill">🔷 0/3</span>
        <span id="p3d-risk-pill" class="p3d-risk-pill is-green">🟢 綠區 1.0×</span>
        <span id="p3d-station-pill" class="p3d-station-pill">⛏ 礦業 · 🌌 · ⚙6</span>
      </div>

      <!-- 3A Triple-Encoded Warning Tray -->
      <div id="p3d-warn-tray" class="p3d-warn-tray"></div>

      <div class="p3d-controls">
        <button class="p3d-btn" id="car-panel" aria-label="車廂管理">⚙ 車廂</button>
        <button class="p3d-btn" id="more" aria-expanded="false" aria-label="更多操作">☰</button>
      </div>
      <div id="airlocks"></div>
      <button class="p3d-btn" id="pickup" hidden>拾取 G</button>
      <!-- Top-Right Action Bar (>= 44x44px) -->
      <div class="p3d-topbar-right">
        <button class="p3d-btn" id="bloom" data-tip-desc="熱核、冰晶與探照燈輝光。低幀率自動關閉。">✦</button>
        <button id="p3d-btn-route" class="p3d-btn is-first-guide" type="button" data-tip-title="🗺 分區路線圖 [M]" data-tip-desc="檢視綠黃紅黑四區風險、產出倍率與黑區獨佔藍圖。"><span>🗺 M</span></button>
        <button id="p3d-btn-diff" class="p3d-btn" type="button" data-tip-title="🎚 難度滑桿 (最高 3.6×)" data-tip-desc="調整嚴寒／暴雪／變異／壓迫四滑桿，高階受車廂模組階數鎖定。"><span>🎚 1.0×</span></button>
        <button id="p3d-btn-overload" class="p3d-btn is-warm" type="button" data-tip-title="⚡ 探照燈過載 [Q]" data-tip-desc="消耗 ${cfg.searchlightOverloadHeatCost} 熱能。基礎持續 ${cfg.searchlightOverloadSec} 秒，結束後冷卻 ${cfg.searchlightOverloadCooldownSec} 秒。強光加重減速、烤除寄生蚤並照出重甲弱點。照到遺落包可暫停守屍與埋雪 ${cfg.lostPackOverloadPauseSec} 秒。"><span>⚡ Q</span></button>
        <button id="p3d-btn-valve" class="p3d-btn is-danger hidden" type="button" data-tip-title="🚨 一次性緊急閥（高危區防死鎖）" data-tip-desc="紅/黑區專用：銷毀一半非安全口袋掉落，強制開啟車門立即逃往下一站！"><span>🚨 閥</span></button>
        <button id="p3d-btn-view" class="p3d-btn is-accent is-first-guide" type="button" data-tip-title="🚂 車廂養成與配置 [E]" data-tip-desc="進車廂防禦破殼異獸，升級 5 節功能車廂或管理插槽備用架。"><span>🚂 E</span></button>
        <button id="p3d-btn-flash" class="p3d-btn is-warm is-first-guide" type="button" data-tip-title="🔦 手電筒 [F]" data-tip-desc="開燈照明並凍結追獵者；關燈潛行避免驚醒冰封異獸。"><span>🔦 F</span></button>
        <button id="p3d-btn-suppressor" class="p3d-btn" type="button" data-tip-title="🔇 消音器 [T]" data-tip-desc="裝卸消音器，縮小開火聲波警戒半徑。"><span>🔊 T</span></button>
        <button id="p3d-btn-burn" class="p3d-btn" type="button" data-tip-title="🛢 燃燒燃料 [B]" data-tip-desc="消耗 1 桶燃料延長風暴倒數（引擎車廂可強化延時）。"><span>🛢 B</span></button>
        <button id="p3d-btn-scent" class="p3d-btn" type="button" data-tip-title="💨 氣味遮蔽 [V]" data-tip-desc="施放遮蔽霧氣驅散包抄的冰原狼群。"><span>💨 V</span></button>
        <button id="p3d-btn-params" class="p3d-btn" type="button" data-tip-title="⚙ 參數表" data-tip-desc="檢視並即時調整 3D 參數。"><span>⚙</span></button>
        <a class="p3d-btn" href="./" data-tip-title="↩ 返回入口" data-tip-desc="離開 3D 裝甲雪國列車原型並返回模式入口頁。"><span>↩</span></a>
      </div>

      <!-- Contextual Key Hint Chip -->
      <button id="p3d-prompt-chip" class="p3d-prompt-chip hidden" type="button">
        <kbd id="p3d-prompt-key">E</kbd><span id="p3d-prompt-text">📦</span>
      </button>

      <!-- Pack 7: Carriage Dock (Tab 1: 5 Functional Carriage 3-Tier Upgrades | Tab 2: Pack 6 Floorplan & Spare Rack) -->
      <div id="p3d-interior-dock" class="p3d-interior-dock hidden" role="region" aria-label="車廂模組養成與配置">
        <div class="p3d-dock-head">
          <div class="p3d-dock-tabs">
            <button id="p3d-tab-modules" class="p3d-dock-tab-btn is-active" type="button"><span>🚂 5節模組</span></button>
            <button id="p3d-tab-slots" class="p3d-dock-tab-btn" type="button"><span>⚙ 插槽備用架</span></button>
            <span id="p3d-dock-hull" class="p3d-mat-chip">🛡 100%</span>
            <span id="p3d-dock-door-chip" class="p3d-zone-bonus is-good">🔒 鎖門</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button id="p3d-act-launch-top" class="p3d-btn is-warm p3d-launch-hero" type="button" data-tip-title="🚂 破冰發車（放大高亮）" data-tip-desc="集滿 3 份融軌材料即脈動高亮，長按 0.5 秒開啟分區路線圖破冰發車！"><span>🚂 發車 0/3</span></button>
            <button id="p3d-btn-exit-train" class="p3d-btn" style="min-height:44px;padding:0 9px;" type="button" data-tip-title="🚪 離開車廂" data-tip-desc="開門回到月台繼續搜刮與回收遺落包。"><span>🚪 下車</span></button>
          </div>
        </div>

        <!-- Tab 1 (Pack 7 #3 B): 5 Functional Carriages × 3 Tiers One-Click Upgrade -->
        <div id="p3d-modules-panel" class="p3d-modules-wrap">
          <div class="p3d-modules-header">
            <span>共享回收物資：<strong id="p3d-salvage-val" style="color:#fde047;">⚙ 6</strong> · 黑區藍圖：<strong id="p3d-blueprint-val" style="color:#d8b4fe;">📜 0</strong></span>
            <span>⚖ 防偏科規則：5 節模組等級差不可超過 2 級</span>
          </div>
          <div id="p3d-modules-grid" class="p3d-modules-grid"></div>
        </div>

        <!-- Tab 2 (Pack 6 A+D): 5-Slot Floorplan + Spare Rack -->
        <div id="p3d-dock-ad-grid" class="p3d-dock-ad-grid hidden">
          <div class="p3d-floorplan-col">
            <div id="p3d-zone-tabs" class="p3d-train-map"></div>
            <div id="p3d-spare-rack-box" class="p3d-spare-rack-box">
              <div class="p3d-spare-rack-head">
                <span>📦 備用架</span>
                <span id="p3d-spare-rack-count" class="p3d-spare-free-tag">0⚙ 免費切換</span>
              </div>
              <div id="p3d-spare-rack-list" class="p3d-spare-rack-list"></div>
            </div>
          </div>
          <div id="p3d-device-card" class="p3d-device-card">
            <div class="p3d-card-head">
              <div class="p3d-card-id">
                <span id="p3d-card-icon" class="p3d-card-icon">🧪</span>
                <span id="p3d-dock-slot-title">中·解凍機</span>
              </div>
              <span id="p3d-dock-zone-badge" class="p3d-zone-bonus is-good">▲ +25%</span>
            </div>
            <div id="p3d-card-desc" class="p3d-card-desc">解凍異獸器官產出噴火組件（中區 +25%）。</div>
            <div id="p3d-card-mats" class="p3d-card-mats"></div>
            <div id="p3d-dock-actions" class="p3d-dock-actions"></div>
          </div>
        </div>
      </div>

      <!-- Bottom-Center 8-slot Icon Backpack (Slots 0-1 = Safe Pocket!) + Enlarged Exterior Launch Shortcut -->
      <div class="p3d-bottom-hud" style="gap:8px;">
        <div id="item-actions">
          <button class="p3d-btn" id="use-item">使用</button>
          <button class="p3d-btn" id="discard">丟棄 X</button>
        </div>
        <div id="p3d-backpack-bar" class="p3d-backpack-bar"></div>
        <button id="p3d-btn-launch-ext" class="p3d-btn is-warm p3d-launch-hero" type="button" data-tip-title="🚂 破冰發車（快速鍵）" data-tip-desc="集滿 3 份融軌材料即發光脈動，長按 0.5 秒開啟路線圖發車！"><span>🚂 0/3</span></button>
      </div>

      <!-- Bottom-Right Weapon / Manual Station Ammo Box -->
      <div id="p3d-ammo-box" class="p3d-ammo-box" data-tip-title="🔫 武器與彈藥" data-tip-desc="左鍵射擊、R 換彈、C／右鍵靜音近戰；搬運遺落包時僅能使用手槍與近戰。">
        <span id="p3d-weapon-icon">🔫</span>
        <strong id="p3d-ammo-mag">${cfg.magazineSize}</strong>
        <span id="p3d-ammo-res-wrap">/ <span id="p3d-ammo-res">${cfg.startingReserveAmmo}</span></span>
        <button id="p3d-turret-resupply" class="p3d-btn is-accent" type="button" aria-label="長按補充 18 發炮塔備彈" data-tip-title="炮塔補彈" data-tip-desc="長按轉移 18 發備彈至炮塔彈庫。"><span>+18</span></button>
      </div>

      <!-- Custom Mouse Crosshair with Ammo Pill & SVG Reload Ring -->
      <div id="p3d-reticle" class="p3d-reticle hidden">
        <svg class="p3d-reticle-svg" viewBox="0 0 38 38">
          <circle cx="19" cy="19" r="14" fill="none" stroke="rgba(148,163,184,0.35)" stroke-width="1.5" />
          <circle id="p3d-reload-ring" cx="19" cy="19" r="14" fill="none" stroke="#fbbf24" stroke-width="2.6"
            stroke-dasharray="87.96" stroke-dashoffset="87.96" stroke-linecap="round"
            transform="rotate(-90 19 19)" />
          <line x1="19" y1="7" x2="19" y2="13" stroke="#e0f2fe" stroke-width="1.8" />
          <line x1="19" y1="25" x2="19" y2="31" stroke="#e0f2fe" stroke-width="1.8" />
          <line x1="7" y1="19" x2="13" y2="19" stroke="#e0f2fe" stroke-width="1.8" />
          <line x1="25" y1="19" x2="31" y2="19" stroke="#e0f2fe" stroke-width="1.8" />
          <circle cx="19" cy="19" r="2" fill="#38bdf8" />
        </svg>
        <span id="p3d-reticle-ammo" class="p3d-reticle-ammo">${cfg.magazineSize}</span>
      </div>

      <!-- 1.5s Fade-to-dark curtain during ice-breaking launch -->
      <div id="p3d-fade-curtain" class="p3d-fade-curtain"></div>

      <!-- 4C + Pack 7 Four-Zone Risk Branching Route Map Modal -->
      <div id="p3d-route-modal" class="p3d-modal hidden" role="dialog" aria-label="分區風險路線圖">
        <div class="p3d-route-card">
          <div class="p3d-modal-head">
            <h3 id="p3d-route-title">🗺 分區遠征路線圖（綠・黃・紅・黑）</h3>
            <button id="p3d-route-close" class="p3d-btn" style="min-height:36px;" type="button"><span>✕</span></button>
          </div>
          <div class="p3d-route-body">
            <div id="p3d-route-canvas" class="p3d-route-svg-wrap"></div>
            <div id="p3d-route-legend" class="p3d-route-legend"></div>
          </div>
          <div class="p3d-modal-foot">
            <button id="p3d-route-open-diff" class="p3d-btn is-accent" type="button"><span>🎚 難度滑桿</span></button>
            <button id="p3d-route-new-seed" class="p3d-btn" type="button"><span>🎲 新遠征路線</span></button>
          </div>
        </div>
      </div>

      <!-- Pack 7 #4 (8): Four Difficulty Sliders Modal (Up to 3.6× Reward, Locked by Carriage Modules) -->
      <div id="p3d-diff-modal" class="p3d-modal hidden" role="dialog" aria-label="難度滑桿">
        <div class="p3d-diff-card">
          <div class="p3d-modal-head">
            <h3>🎚 遠征難度滑桿（滿階 3.60× 獎勵）</h3>
            <button id="p3d-diff-close" class="p3d-btn" style="min-height:36px;" type="button"><span>✕</span></button>
          </div>
          <div class="p3d-diff-body">
            <div class="p3d-diff-reward-banner">
              <span>🏆 當前遠征產出獎勵倍率（連動共享物資回收）</span>
              <span id="p3d-diff-reward-val" class="p3d-diff-reward-num">1.00×</span>
            </div>
            <div id="p3d-diff-rows" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>
          <div class="p3d-modal-foot">
            <button id="p3d-diff-reset" class="p3d-btn" type="button"><span>歸零 (1.00×)</span></button>
            <button id="p3d-diff-apply" class="p3d-btn is-warm" type="button"><span>確認套用</span></button>
          </div>
        </div>
      </div>

      <!-- Settlement / Lost-Pack Respawn / Emergency Retreat Modal -->
      <div id="p3d-settle-modal" class="p3d-modal hidden" role="dialog" aria-label="結算">
        <div id="p3d-settle-card" class="p3d-settle-card">
          <h2 id="p3d-settle-title" class="p3d-settle-title">🚂 遠征通關</h2>
          <div class="p3d-settle-grid">
            <div class="p3d-settle-stat"><span>📦 搜刮</span><strong id="p3d-settle-loot">0</strong></div>
            <div class="p3d-settle-stat"><span>💀 擊殺</span><strong id="p3d-settle-kills">0</strong></div>
            <div class="p3d-settle-stat"><span>⏱ 用時</span><strong id="p3d-settle-time">00:00</strong></div>
          </div>
          <div id="p3d-settle-detail" class="p3d-settle-detail"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
            <a class="p3d-btn" href="./"><span>↩ 入口</span></a>
            <button id="p3d-btn-respawn-recover" class="p3d-btn is-warm hidden" type="button"><span>🧊 回車重生·回收遺落包</span></button>
            <button id="p3d-btn-retreat" class="p3d-btn is-accent hidden" type="button"><span>🚨 緊急撤退→下一站</span></button>
            <button id="p3d-btn-restart" class="p3d-btn is-warm" type="button"><span>↻ 全新遠征</span></button>
          </div>
        </div>
      </div>

      <!-- Centralized Parameter Table Modal -->
      <div id="p3d-params-modal" class="p3d-modal hidden" role="dialog" aria-label="參數表">
        <div class="p3d-modal-card">
          <div class="p3d-modal-head">
            <h3>⚙ 雪國列車 3D 參數表（src/3d/config.ts）</h3>
            <button id="p3d-params-close" class="p3d-btn" style="min-height:36px;" type="button"><span>✕</span></button>
          </div>
          <div id="p3d-params-body" class="p3d-modal-body"></div>
          <div class="p3d-modal-foot">
            <button id="p3d-params-reset" class="p3d-btn" type="button"><span>還原</span></button>
            <button id="p3d-params-apply" class="p3d-btn is-accent" type="button"><span>套用</span></button>
          </div>
        </div>
      </div>
    </div>
  `;

  // DOM References
  const p3dRoot = rootEl.querySelector<HTMLDivElement>('#p3d-root')!;
  const canvasHost = rootEl.querySelector<HTMLDivElement>('#p3d-canvas-host')!;
  const frostBorderEl = rootEl.querySelector<HTMLDivElement>('#p3d-frost-border')!;
  const tooltipEl = rootEl.querySelector<HTMLDivElement>('#p3d-tooltip')!;
  const tooltipTitleEl = rootEl.querySelector<HTMLDivElement>('#p3d-tooltip-title')!;
  const tooltipDescEl = rootEl.querySelector<HTMLDivElement>('#p3d-tooltip-desc')!;
  const hitVignetteEl = rootEl.querySelector<HTMLDivElement>('#p3d-hit-vignette')!;
  const worldFxEl = rootEl.querySelector<HTMLDivElement>('#p3d-world-fx')!;
  const statsHudEl = rootEl.querySelector<HTMLDivElement>('#p3d-stats-hud')!;
  const fpsValEl = rootEl.querySelector<HTMLElement>('#p3d-fps-val')!;
  const objValEl = rootEl.querySelector<HTMLElement>('#p3d-obj-val')!;
  const triValEl = rootEl.querySelector<HTMLElement>('#p3d-tri-val')!;
  const hpFillEl = rootEl.querySelector<HTMLDivElement>('#p3d-hp-fill')!;
  const hpValEl = rootEl.querySelector<HTMLElement>('#p3d-hp-val')!;
  const tempIconEl = rootEl.querySelector<HTMLElement>('#p3d-temp-icon')!;
  const tempFillEl = rootEl.querySelector<HTMLDivElement>('#p3d-temp-fill')!;
  const tempValEl = rootEl.querySelector<HTMLElement>('#p3d-temp-val')!;
  const staminaFillEl = rootEl.querySelector<HTMLDivElement>('#p3d-stamina-fill')!;
  const staminaValEl = rootEl.querySelector<HTMLElement>('#p3d-stamina-val')!;
  const scentPillEl = rootEl.querySelector<HTMLDivElement>('#p3d-scent-pill')!;
  const scentValEl = rootEl.querySelector<HTMLElement>('#p3d-scent-val')!;
  const thermalPillEl = rootEl.querySelector<HTMLDivElement>('#p3d-thermal-pill')!;
  const heatNeedleEl = rootEl.querySelector<SVGGElement>('#p3d-heat-needle')!;
  const heatLedEl = rootEl.querySelector<HTMLElement>('#p3d-heat-led')!;
  const heatValEl = rootEl.querySelector<HTMLElement>('#p3d-heat-val')!;
  const poolRadiusValEl = rootEl.querySelector<HTMLElement>('#p3d-pool-radius-val')!;
  const btnEngine = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-engine')!;
  const stormBannerEl = rootEl.querySelector<HTMLDivElement>('#p3d-storm-banner')!;
  const stormTimeEl = rootEl.querySelector<HTMLElement>('#p3d-storm-time')!;
  const meltPillEl = rootEl.querySelector<HTMLElement>('#p3d-melt-pill')!;
  const riskPillEl = rootEl.querySelector<HTMLElement>('#p3d-risk-pill')!;
  const stationPillEl = rootEl.querySelector<HTMLElement>('#p3d-station-pill')!;
  const warnTrayEl = rootEl.querySelector<HTMLDivElement>('#p3d-warn-tray')!;
  const btnRoute = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-route')!;
  const btnDiff = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-diff')!;
  const btnOverload = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-overload')!;
  const btnValve = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-valve')!;
  const btnView = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-view')!;
  const btnFlash = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-flash')!;
  const btnSuppressor = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-suppressor')!;
  const btnBurn = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-burn')!;
  const btnScent = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-scent')!;
  const btnParams = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-params')!;
  const promptChipEl = rootEl.querySelector<HTMLButtonElement>('#p3d-prompt-chip')!;
  const promptKeyEl = rootEl.querySelector<HTMLElement>('#p3d-prompt-key')!;
  const promptTextEl = rootEl.querySelector<HTMLElement>('#p3d-prompt-text')!;
  const interiorDockEl = rootEl.querySelector<HTMLDivElement>('#p3d-interior-dock')!;
  const tabModulesBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-tab-modules')!;
  const tabSlotsBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-tab-slots')!;
  const modulesPanelEl = rootEl.querySelector<HTMLDivElement>('#p3d-modules-panel')!;
  const dockAdGridEl = rootEl.querySelector<HTMLDivElement>('#p3d-dock-ad-grid')!;
  const salvageValEl = rootEl.querySelector<HTMLElement>('#p3d-salvage-val')!;
  const blueprintValEl = rootEl.querySelector<HTMLElement>('#p3d-blueprint-val')!;
  const modulesGridEl = rootEl.querySelector<HTMLDivElement>('#p3d-modules-grid')!;
  const dockCardIconEl = rootEl.querySelector<HTMLElement>('#p3d-card-icon')!;
  const dockSlotTitleEl = rootEl.querySelector<HTMLElement>('#p3d-dock-slot-title')!;
  const dockZoneBadgeEl = rootEl.querySelector<HTMLElement>('#p3d-dock-zone-badge')!;
  const dockCardDescEl = rootEl.querySelector<HTMLElement>('#p3d-card-desc')!;
  const dockCardMatsEl = rootEl.querySelector<HTMLDivElement>('#p3d-card-mats')!;
  const dockHullEl = rootEl.querySelector<HTMLElement>('#p3d-dock-hull')!;
  const btnLaunchTop = rootEl.querySelector<HTMLButtonElement>('#p3d-act-launch-top')!;
  const btnLaunchExt = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-launch-ext')!;
  const btnExitTrain = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-exit-train')!;
  const zoneTabsEl = rootEl.querySelector<HTMLDivElement>('#p3d-zone-tabs')!;
  const spareRackCountEl = rootEl.querySelector<HTMLElement>('#p3d-spare-rack-count')!;
  const spareRackListEl = rootEl.querySelector<HTMLDivElement>('#p3d-spare-rack-list')!;
  const dockActionsEl = rootEl.querySelector<HTMLDivElement>('#p3d-dock-actions')!;
  const backpackBarEl = rootEl.querySelector<HTMLDivElement>('#p3d-backpack-bar')!;
  const ammoBoxEl = rootEl.querySelector<HTMLDivElement>('#p3d-ammo-box')!;
  const weaponIconEl = rootEl.querySelector<HTMLElement>('#p3d-weapon-icon')!;
  const ammoMagEl = rootEl.querySelector<HTMLElement>('#p3d-ammo-mag')!;
  const ammoResWrapEl = rootEl.querySelector<HTMLElement>('#p3d-ammo-res-wrap')!;
  const ammoResEl = rootEl.querySelector<HTMLElement>('#p3d-ammo-res')!;
  const reticleEl = rootEl.querySelector<HTMLDivElement>('#p3d-reticle')!;
  const reticleAmmoEl = rootEl.querySelector<HTMLElement>('#p3d-reticle-ammo')!;
  const reloadRingEl = rootEl.querySelector<SVGCircleElement>('#p3d-reload-ring')!;
  const fadeCurtainEl = rootEl.querySelector<HTMLDivElement>('#p3d-fade-curtain')!;
  const routeModalEl = rootEl.querySelector<HTMLDivElement>('#p3d-route-modal')!;
  const routeTitleEl = rootEl.querySelector<HTMLElement>('#p3d-route-title')!;
  const routeCanvasEl = rootEl.querySelector<HTMLDivElement>('#p3d-route-canvas')!;
  const routeLegendEl = rootEl.querySelector<HTMLDivElement>('#p3d-route-legend')!;
  const routeCloseBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-route-close')!;
  const routeOpenDiffBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-route-open-diff')!;
  const routeNewSeedBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-route-new-seed')!;
  const diffModalEl = rootEl.querySelector<HTMLDivElement>('#p3d-diff-modal')!;
  const diffRewardValEl = rootEl.querySelector<HTMLElement>('#p3d-diff-reward-val')!;
  const diffRowsEl = rootEl.querySelector<HTMLDivElement>('#p3d-diff-rows')!;
  const diffCloseBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-diff-close')!;
  const diffResetBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-diff-reset')!;
  const diffApplyBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-diff-apply')!;
  const settleModalEl = rootEl.querySelector<HTMLDivElement>('#p3d-settle-modal')!;
  const settleCardEl = rootEl.querySelector<HTMLDivElement>('#p3d-settle-card')!;
  const settleTitleEl = rootEl.querySelector<HTMLElement>('#p3d-settle-title')!;
  const settleLootEl = rootEl.querySelector<HTMLElement>('#p3d-settle-loot')!;
  const settleKillsEl = rootEl.querySelector<HTMLElement>('#p3d-settle-kills')!;
  const settleTimeEl = rootEl.querySelector<HTMLElement>('#p3d-settle-time')!;
  const settleDetailEl = rootEl.querySelector<HTMLElement>('#p3d-settle-detail')!;
  const btnRespawnRecover = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-respawn-recover')!;
  const btnRetreat = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-retreat')!;
  const btnRestart = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-restart')!;
  const paramsModalEl = rootEl.querySelector<HTMLDivElement>('#p3d-params-modal')!;
  const paramsBodyEl = rootEl.querySelector<HTMLDivElement>('#p3d-params-body')!;
  const paramsCloseBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-params-close')!;
  const paramsResetBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-params-reset')!;
  const paramsApplyBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-params-apply')!;
  const thawBarWrapEl = rootEl.querySelector<HTMLDivElement>('#p3d-thaw-bar-wrap')!;
  const thawBarLabelEl = rootEl.querySelector<HTMLDivElement>('#p3d-thaw-bar-label')!;
  const thawBarFillEl = rootEl.querySelector<HTMLDivElement>('#p3d-thaw-bar-fill')!;
  const packMarkerEls = [
    rootEl.querySelector<HTMLDivElement>('#p3d-pack-marker-0')!,
    rootEl.querySelector<HTMLDivElement>('#p3d-pack-marker-1')!,
  ];

  const alertEls: Record<string, HTMLDivElement> = {
    beast_west: rootEl.querySelector<HTMLDivElement>('#p3d-alert-beast_west')!,
    beast_east: rootEl.querySelector<HTMLDivElement>('#p3d-alert-beast_east')!,
    beast_alpha: rootEl.querySelector<HTMLDivElement>('#p3d-alert-beast_alpha')!,
    stalker_0: rootEl.querySelector<HTMLDivElement>('#p3d-alert-stalker_0')!,
    wolf_0: rootEl.querySelector<HTMLDivElement>('#p3d-alert-wolf_0')!,
    wolf_1: rootEl.querySelector<HTMLDivElement>('#p3d-alert-wolf_1')!,
    wolf_2: rootEl.querySelector<HTMLDivElement>('#p3d-alert-wolf_2')!,
    bomber_0: rootEl.querySelector<HTMLDivElement>('#p3d-alert-bomber_0')!,
    bomber_1: rootEl.querySelector<HTMLDivElement>('#p3d-alert-bomber_1')!,
  };

  const feedBubbleEls = {
    thaw: rootEl.querySelector<HTMLDivElement>('#p3d-feed-thaw')!,
    processor: rootEl.querySelector<HTMLDivElement>('#p3d-feed-processor')!,
    turret: rootEl.querySelector<HTMLDivElement>('#p3d-feed-turret')!,
  };

  // =========================================================================
  // Three.js Renderer, Scene & Isometric Orthographic Camera
  // =========================================================================
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const software = !!info && /swiftshader|llvmpipe/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  renderer.setPixelRatio(software ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = !software;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;
  canvasHost.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04070e);
  scene.fog = new THREE.FogExp2(0x050a14, cfg.fogDensity);

  const frustumHalfHeight = 11.2;
  const aspect0 = Math.max(0.5, window.innerWidth / Math.max(1, window.innerHeight));
  const camera = new THREE.OrthographicCamera(
    -frustumHalfHeight * aspect0,
    frustumHalfHeight * aspect0,
    frustumHalfHeight,
    -frustumHalfHeight,
    0.1,
    140,
  );
  let targetZoom = cfg.cameraZoomDefault;
  camera.zoom = targetZoom;
  camera.updateProjectionMatrix();

  const world = buildSnowTrainWorld(scene, cfg);
  const updateTerrain = buildTerrain(scene);
  const guide = navigation(p3dRoot,world);
  const bloom = setupBloom(renderer, scene, camera, rootEl.querySelector<HTMLButtonElement>('#bloom')!, !software);
  for (const crystal of world.iceBarrierMats) crystal.emissiveIntensity = 1.25;
  const defenseView = buildDefenseView(world);
  let defense = new TrainDefense();
  const wallMesh = new THREE.Group();
  const ice = new THREE.MeshStandardMaterial({ color: 0x68cbff, emissive: 0x124671, roughness: 0.25 });
  const seam = new THREE.MeshBasicMaterial({ color: 0xff973b });
  const slab = new THREE.BoxGeometry(0.84, 1, 0.64);
  for (let i = 0; i < 6; i++) {
    const shard = new THREE.Mesh(slab, ice);
    shard.scale.y = [2.3, 2.8, 2.5, 2.7, 2.2, 2.6][i];
    shard.position.set((i - 2.5) * 0.87, shard.scale.y / 2, 0);
    wallMesh.add(shard);
  }
  const crack = new THREE.BoxGeometry(0.24, 0.74, 0.69);
  for (let i = 0; i < 4; i++) {
    const line = new THREE.Mesh(crack, seam);
    line.position.y = 0.32 + i * 0.61;
    line.rotation.z = i % 2 ? 0.56 : -0.56;
    wallMesh.add(line);
  }
  wallMesh.visible = false;
  scene.add(wallMesh);
  let wall: IceWall | null = null;
  let weaveCooldown = 0;
  let wallLife = 0;
  const clearWall = () => {
    if (!wall) return;
    const index = world.colliders.indexOf(wall);
    if (index >= 0) world.colliders.splice(index, 1);
    wallMesh.visible = false;
    wall = null;
  };

  // =========================================================================
  // Player Block Mesh + Flashlight SpotLight + Stealth Glow
  // =========================================================================
  const playerGroup = new THREE.Group();
  const {x:spawnX,z:spawnZ} = spawn;
  playerGroup.position.set(spawnX, 0, spawnZ);

  const parkaMat = new THREE.MeshStandardMaterial({ color: 0xea6a2a, roughness: 0.72, metalness: 0.08 });
  const packMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.2 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xf1d0b5, roughness: 0.7 });
  const hoodMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.8 });
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.72 });
  const flameBarrelMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: new THREE.Color(0xea580c),
    emissiveIntensity: 1.4,
    roughness: 0.35,
    metalness: 0.5,
  });

  const pBody = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 1.05, 12), parkaMat);
  pBody.position.y = 0.53;
  pBody.castShadow = true;
  pBody.receiveShadow = true;
  playerGroup.add(pBody);

  const pPack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.28), packMat);
  pPack.position.set(0, 0.64, -0.34);
  pPack.castShadow = true;
  playerGroup.add(pPack);

  const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), headMat);
  pHead.position.y = 1.24;
  pHead.castShadow = true;
  playerGroup.add(pHead);

  const pHood = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.24, 12), hoodMat);
  pHood.position.set(0, 1.32, -0.04);
  playerGroup.add(pHood);

  const gunGroup = new THREE.Group();
  gunGroup.position.set(0.28, 0.82, 0.24);
  const gunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.72), gunMat);
  gunMesh.position.set(0, 0, 0.14);
  gunMesh.castShadow = true;
  gunGroup.add(gunMesh);

  const muzzleFlashMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const muzzleFlashMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), muzzleFlashMat);
  muzzleFlashMesh.position.set(0, 0, 0.58);
  muzzleFlashMesh.visible = false;
  gunGroup.add(muzzleFlashMesh);
  playerGroup.add(gunGroup);

  const flashlightSpot = new THREE.SpotLight(
    0xfff3d6,
    cfg.flashlightIntensity,
    cfg.flashlightDistance,
    (cfg.flashlightAngleDeg * Math.PI) / 180,
    cfg.flashlightPenumbra,
    1.25,
  );
  flashlightSpot.position.set(0.24, 1.05, 0.34);
  flashlightSpot.castShadow = false;
  const flashlightTarget = new THREE.Object3D();
  flashlightTarget.position.set(0.24, 0.05, 11.5);
  playerGroup.add(flashlightSpot);
  playerGroup.add(flashlightTarget);
  flashlightSpot.target = flashlightTarget;

  const stealthLight = new THREE.PointLight(0x93c5fd, cfg.stealthLightIntensity, cfg.stealthLightRadius, 1.8);
  stealthLight.position.set(0, 1.35, 0);
  stealthLight.castShadow = false;
  playerGroup.add(stealthLight);

  scene.add(playerGroup);

  // =========================================================================
  // Pre-Allocated Object Pools (ZERO runtime `new Geometry` / `new Material`!)
  // =========================================================================
  const tracerPool: TracerVisual[] = [];
  const tracerGeo = new THREE.BoxGeometry(0.06, 0.06, 1.0);
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(tracerGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    tracerPool.push({ mesh, mat, life: 0, maxLife: 0.08 });
  }
  let tracerCursor = 0;

  const iceShardPool: ParticleVisual[] = [];
  const iceShardGeo = new THREE.OctahedronGeometry(0.16, 0);
  const iceShardMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  for (let i = 0; i < 56; i++) {
    const mesh = new THREE.Mesh(iceShardGeo, iceShardMat);
    mesh.visible = false;
    scene.add(mesh);
    iceShardPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 0, life: 0, maxLife: 0.6, scaleStart: 1, scaleEnd: 0.1, gravity: 13 });
  }
  let iceShardCursor = 0;

  const sparkPool: ParticleVisual[] = [];
  const sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.18);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  for (let i = 0; i < 36; i++) {
    const mesh = new THREE.Mesh(sparkGeo, sparkMat);
    mesh.visible = false;
    scene.add(mesh);
    sparkPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 0, life: 0, maxLife: 0.28, scaleStart: 1, scaleEnd: 0.1, gravity: 9 });
  }
  let sparkCursor = 0;

  const flamePool: ParticleVisual[] = [];
  const flameGeo = new THREE.SphereGeometry(0.26, 7, 6);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.88 });
  for (let i = 0; i < 42; i++) {
    const mesh = new THREE.Mesh(flameGeo, flameMat);
    mesh.visible = false;
    scene.add(mesh);
    flamePool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 0, life: 0, maxLife: 0.32, scaleStart: 0.65, scaleEnd: 1.9, gravity: -1.6 });
  }
  let flameCursor = 0;

  const smokePool: ParticleVisual[] = [];
  const smokeGeo = new THREE.SphereGeometry(0.42, 7, 6);
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x111827, transparent: true, opacity: 0.78 });
  for (let i = 0; i < 30; i++) {
    const mesh = new THREE.Mesh(smokeGeo, smokeMat);
    mesh.visible = false;
    scene.add(mesh);
    smokePool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 0, life: 0, maxLife: 1.5, scaleStart: 0.6, scaleEnd: 2.5, gravity: -0.6 });
  }
  let smokeCursor = 0;

  const scentPool: ParticleVisual[] = [];
  const scentGeo = new THREE.SphereGeometry(0.24, 7, 6);
  const scentMat = new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.62 });
  for (let i = 0; i < 24; i++) {
    const mesh = new THREE.Mesh(scentGeo, scentMat);
    mesh.visible = false;
    scene.add(mesh);
    scentPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 0, life: 0, maxLife: 0.85, scaleStart: 0.5, scaleEnd: 2.2, gravity: -0.8 });
  }
  let scentCursor = 0;

  const spawnIceBurst = (wx: number, wy: number, wz: number, count: number, speed = 5.5) => {
    for (let i = 0; i < count; i++) {
      const p = iceShardPool[iceShardCursor];
      iceShardCursor = (iceShardCursor + 1) % iceShardPool.length;
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      p.mesh.position.set(wx, wy, wz);
      p.mesh.scale.setScalar(0.8 + Math.random() * 0.7);
      p.mesh.visible = true;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.4 + Math.random() * 4.2;
      p.vz = Math.sin(ang) * spd;
      p.rotSpd = 6 + Math.random() * 10;
      p.maxLife = 0.48 + Math.random() * 0.34;
      p.life = p.maxLife;
      p.scaleStart = p.mesh.scale.x;
      p.scaleEnd = 0.1;
      p.gravity = 13.5;
    }
  };

  const spawnSparks = (wx: number, wy: number, wz: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const p = sparkPool[sparkCursor];
      sparkCursor = (sparkCursor + 1) % sparkPool.length;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.8 + Math.random() * 4.2;
      p.mesh.position.set(wx, wy, wz);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      p.vx = Math.cos(ang) * spd;
      p.vy = 1.6 + Math.random() * 2.8;
      p.vz = Math.sin(ang) * spd;
      p.rotSpd = 10;
      p.maxLife = 0.24 + Math.random() * 0.14;
      p.life = p.maxLife;
      p.scaleStart = 1;
      p.scaleEnd = 0.1;
      p.gravity = 9.5;
    }
  };

  const spawnFlameJet = (ox: number, oy: number, oz: number, dirX: number, dirZ: number) => {
    for (let i = 0; i < 6; i++) {
      const p = flamePool[flameCursor];
      flameCursor = (flameCursor + 1) % flamePool.length;
      const spread = (Math.random() - 0.5) * 0.42;
      const cosS = Math.cos(spread);
      const sinS = Math.sin(spread);
      const vx = (dirX * cosS - dirZ * sinS) * (10.5 + Math.random() * 5.0);
      const vz = (dirX * sinS + dirZ * cosS) * (10.5 + Math.random() * 5.0);
      p.mesh.position.set(ox, oy, oz);
      p.mesh.scale.setScalar(0.65);
      p.mesh.visible = true;
      p.vx = vx;
      p.vy = 0.5 + Math.random() * 0.8;
      p.vz = vz;
      p.rotSpd = 4;
      p.maxLife = 0.26 + Math.random() * 0.12;
      p.life = p.maxLife;
      p.scaleStart = 0.65;
      p.scaleEnd = 1.85;
      p.gravity = -1.6;
    }
  };

  const spawnChimneySmoke = () => {
    const p = smokePool[smokeCursor];
    smokeCursor = (smokeCursor + 1) % smokePool.length;
    p.mesh.position.set(
      world.chimneyTop.x + (Math.random() - 0.5) * 0.25,
      world.chimneyTop.y,
      world.chimneyTop.z + (Math.random() - 0.5) * 0.25,
    );
    p.mesh.scale.setScalar(0.65);
    p.mesh.visible = true;
    p.vx = -0.7 + (Math.random() - 0.5) * 0.6;
    p.vy = 2.6 + Math.random() * 1.1;
    p.vz = -0.3 + (Math.random() - 0.5) * 0.6;
    p.rotSpd = 1.4;
    p.maxLife = 1.45;
    p.life = p.maxLife;
    p.scaleStart = 0.65;
    p.scaleEnd = 2.6;
    p.gravity = -0.5;
  };

  // 4A Pre-Allocated White Steam Pool (Flared Smokestack Steam — ZERO dynamic geometry!)
  const steamPool: ParticleVisual[] = [];
  const steamGeo = new THREE.SphereGeometry(0.32, 7, 6);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.42 });
  for (let i = 0; i < 28; i++) {
    const mesh = new THREE.Mesh(steamGeo, steamMat);
    mesh.visible = false;
    scene.add(mesh);
    steamPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 0, life: 0, maxLife: 1.6, scaleStart: 0.55, scaleEnd: 2.35, gravity: -0.45 });
  }
  let steamCursor = 0;

  const spawnChimneySteam = () => {
    const p = steamPool[steamCursor];
    steamCursor = (steamCursor + 1) % steamPool.length;
    p.mesh.position.set(
      world.chimneyTop.x + (Math.random() - 0.5) * 0.22,
      world.chimneyTop.y,
      world.chimneyTop.z + (Math.random() - 0.5) * 0.22,
    );
    p.mesh.scale.setScalar(0.55);
    p.mesh.visible = true;
    p.vx = -0.95 + (Math.random() - 0.5) * 0.45;
    p.vy = 2.0 + Math.random() * 0.85;
    p.vz = -0.25 + (Math.random() - 0.5) * 0.4;
    p.rotSpd = 0.9;
    p.maxLife = 1.65;
    p.life = p.maxLife;
    p.scaleStart = 0.55;
    p.scaleEnd = 2.4;
    p.gravity = -0.35;
  };

  const spawnScentMist = (wx: number, wz: number, count = 8) => {
    for (let i = 0; i < count; i++) {
      const p = scentPool[scentCursor];
      scentCursor = (scentCursor + 1) % scentPool.length;
      const ang = Math.random() * Math.PI * 2;
      p.mesh.position.set(wx + Math.cos(ang) * 0.4, 0.85, wz + Math.sin(ang) * 0.4);
      p.mesh.scale.setScalar(0.5);
      p.mesh.visible = true;
      p.vx = Math.cos(ang) * (1.2 + Math.random() * 1.5);
      p.vy = 0.8 + Math.random() * 0.8;
      p.vz = Math.sin(ang) * (1.2 + Math.random() * 1.5);
      p.rotSpd = 2;
      p.maxLife = 0.78;
      p.life = p.maxLife;
      p.scaleStart = 0.5;
      p.scaleEnd = 2.1;
      p.gravity = -0.7;
    }
  };

  const spawnTracer = (from: THREE.Vector3, to: THREE.Vector3, colorHex = 0xfef08a) => {
    const tr = tracerPool[tracerCursor];
    tracerCursor = (tracerCursor + 1) % tracerPool.length;
    const dist = Math.max(0.2, from.distanceTo(to));
    tr.mesh.position.copy(from).lerp(to, 0.5);
    tr.mesh.scale.set(1, 1, dist);
    tr.mesh.lookAt(to);
    tr.mat.color.setHex(colorHex);
    tr.mat.opacity = 0.95;
    tr.mesh.visible = true;
    tr.maxLife = 0.085;
    tr.life = tr.maxLife;
  };

  // 5B Pre-Allocated Sound Wave Rings, Gib Chunks, Blood Decals & Melee Arc (ZERO runtime allocations!)
  const soundRingPool: SoundRingVisual[] = [];
  const soundRingGeo = new THREE.RingGeometry(0.84, 1.0, 32);
  for (let i = 0; i < 10; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(soundRingGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.05;
    mesh.visible = false;
    scene.add(mesh);
    soundRingPool.push({ mesh, mat, life: 0, maxLife: 0.55, maxRadius: 8 });
  }
  let soundRingCursor = 0;

  const gibPool: ParticleVisual[] = [];
  const gibGeo = new THREE.DodecahedronGeometry(0.18, 0);
  const gibMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: new THREE.Color(0x450a0a),
    emissiveIntensity: 0.45,
    roughness: 0.55,
  });
  for (let i = 0; i < cfg.gibPoolMax; i++) {
    const mesh = new THREE.Mesh(gibGeo, gibMat);
    mesh.visible = false;
    scene.add(mesh);
    gibPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 0, life: 0, maxLife: 1.4, scaleStart: 1, scaleEnd: 0.72, gravity: 15 });
  }
  let gibCursor = 0;

  const decalPool: THREE.Mesh[] = [];
  const decalGeo = new THREE.CircleGeometry(0.55, 12);
  const decalMat = new THREE.MeshBasicMaterial({
    color: 0x6b0f1a,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  for (let i = 0; i < cfg.bloodDecalPoolMax; i++) {
    const mesh = new THREE.Mesh(decalGeo, decalMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.025;
    mesh.visible = false;
    scene.add(mesh);
    decalPool.push(mesh);
  }
  let decalCursor = 0;
  let activeDecalCount = 0;

  const meleeSlashMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const meleeSlashMesh = new THREE.Mesh(new THREE.RingGeometry(0.6, 2.35, 18, 1, -Math.PI * 0.4, Math.PI * 0.8), meleeSlashMat);
  meleeSlashMesh.rotation.x = -Math.PI / 2;
  meleeSlashMesh.position.set(0, 0.92, 0.2);
  meleeSlashMesh.visible = false;
  playerGroup.add(meleeSlashMesh);

  // =========================================================================
  // Core Game State (3A + 3B + 3C + 4A + 4B + 4C + 5A + 5B)
  // =========================================================================
  let phase: RunPhase = 'playing';
  let viewMode: ViewMode = 'exterior';
  let mannedStation: MannedStation = 'none';
  let selectedSlotId = 'slot_mid_1';

  // 4C Expedition Route & Persistent Train Tech State
  let expeditionSeed = 40421;
  let expeditionMap: ExpeditionMap = generateExpeditionMap(expeditionSeed);
  let activeEnemyProfile: StationEnemyProfile = buildStationEnemyProfile(getCurrentNode(expeditionMap));
  let carriageUpgradeLv = 1; // Permanent +15%/lv global boost from Processing stations!
  let pendingNextNodeId: string | null = null;
  let emergencyRetreatPending = false;
  let steamTimer = 0;

  let playerHp = cfg.playerMaxHp;
  let bodyTemp = 100;
  let frozenSlotsCount = 0;
  let flashlightOn = true;
  let stormTimer = cfg.stormDurationSec;
  let runElapsedSec = 0;
  let totalLootCollected = 0;
  let totalKills = 0;
  let launchTimer = 0;
  let hitVignetteTimer = 0;
  let spawnGraceSec = 1.5;
  let opening = openingSeconds;
  let salvageFraction = 0;
  let frontHullIntegrity = 100;

  // 5A & 5B Stamina, Dodge Roll, Melee, Suppressor, Light Flare Decoy, Ghost Preview
  let stamina = cfg.playerMaxStamina;
  let dodgeTimer = 0;
  let dodgeIFrameTimer = 0;
  let dodgeCooldown = 0;
  let dodgeDirX = 0;
  let dodgeDirZ = 1;
  let meleeCooldown = 0;
  let meleeFlashTimer = 0;
  let suppressorOn = false;
  let footstepRingTimer = 0;
  let previewGhostDevice: Exclude<InteriorDeviceType, 'empty'> | null = null;
  let spareRack: SpareDeviceType[] = [...DEFAULT_SPARE_RACK];
  let searchlightSweepPhase = 0;

  // Player Weapon & Tactile Recoil
  let ammoInMag = cfg.magazineSize;
  let reserveAmmo = cfg.startingReserveAmmo;
  let reloadTimer = 0;
  let fireCooldown = 0;
  let muzzleFlashTimer = 0;
  let recoilOffset = 0;
  let camShakeTimer = 0;
  let hasFlamethrower = false;
  let frostRing = false;
  let thawInput: 'organ' | 'silk' = 'organ';
  let stationUpgrades = 0;

  // 3B Ecology State (Moths removed in Pack 6)
  let scentMaskTimer = 0;
  let scentMistTick = 0;

  // 3C Production & Manual Stations
  let thawState: 'idle' | 'running' | 'preheat' | 'ready' = 'idle';
  let thawProgressSec = 0;
  let procState: 'idle' | 'running' | 'ready' = 'idle';
  let procRecipe: ProcRecipe = 'ammo';
  let procProgressSec = 0;

  let turretMag = cfg.turretMagSize;
  let turretReserve = cfg.turretStartAmmo;
  let turretReloadTimer = 0;
  let turretFireCooldown = 0;
  let turretMuzzleTimer = 0;
  let turretYaw = 0;

  let searchlightYaw = 0;

  // Thermal Pool & Siege
  let engineRunning = true;
  let thermalHeat = cfg.heatBaseEngine;
  let thermalZone: ThermalZone = 'safe';
  let siegeCooldown = 0;
  let smokeTimer = 0;

  // Pack 7: Lost Packs, Searchlight Overload, Risk Zone Override, 5 Carriage Modules, 4 Difficulty Sliders
  let expeditionPacks: LostPackRecord[] = [];
  let lostPacks: LostPackRecord[] = [];
  let carryingPack: LostPackRecord | null = null;
  let thawPointerId: number | null = null;
  let thawTap = false;
  let searchlightOverloadTimer = 0;
  let searchlightOverloadCooldown = 0;
  let blackWeakspotExposedTimer = 0;
  let emergencyValveUsed = false;
  let forcedRiskZoneOverride: RiskZone | null = null;
  let carriageModules: CarriageModuleLevels = createInitialCarriageModules();
  let sharedSalvage = 6; // Starting shared recovered salvage so player can immediately test upgrades!
  let blackBlueprints = 0;
  let difficultySliders: DifficultySliders = createDefaultDifficultySliders();
  let dockTab: 'modules' | 'slots' = 'modules';
  let lastModulesSig = '';

  // Backpack
  let backpack: Array<LootItemKind | null> = Array.from({ length: cfg.backpackSlots }, () => null);
  const drops: { kind: LootItemKind; view: ViewMode; marker: THREE.Mesh }[] = [];
  let selectedItem = -1;
  const itemActions = rootEl.querySelector<HTMLElement>('#item-actions')!;
  const useItem = rootEl.querySelector<HTMLButtonElement>('#use-item')!;
  const more = rootEl.querySelector<HTMLButtonElement>('#more')!;
  const panel = rootEl.querySelector<HTMLButtonElement>('#car-panel')!;
  const pickup = rootEl.querySelector<HTMLButtonElement>('#pickup')!;
  const airlocks = rootEl.querySelector<HTMLElement>('#airlocks')!;
  let lastBackpackSig = '';
  let lastDockSig = '';
  let lastWarnSig = '';

  // 3A Contextual Hint Proficiency Counter (show first 3 uses, auto-hide once >= 3!)
  let hintUses: Record<HintKind, number> = {
    loot: 0,
    board: 0,
    exit: 0,
    organ: 0,
    launch: 0,
  };

  // Input & Aiming
  const keys = new Set<string>();
  const mouseNdc = new THREE.Vector2(0, 0);
  let mouseInside = false;
  let mouseDown = false;
  let hasFreshAimSinceReset = false;
  const aimPoint = new THREE.Vector3(spawnX, 0, spawnZ - 3);
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const interiorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -world.interiorBounds.floorY);
  const raycaster = new THREE.Raycaster();
  let playerYaw = Math.PI * 0.85; // Faces locomotive away from south monsters!

  const damagePopups: DamagePopup[] = [];
  const tempVec3 = new THREE.Vector3();

  // =========================================================================
  // 5A Hover Tooltip & First-Guide Delegation
  // =========================================================================
  const positionTooltip = (clientX: number, clientY: number) => {
    const pad = 14;
    const w = tooltipEl.offsetWidth || 220;
    const h = tooltipEl.offsetHeight || 54;
    const left = clientX + pad + w > window.innerWidth ? Math.max(8, clientX - w - pad) : clientX + pad;
    const top = clientY + pad + h > window.innerHeight ? Math.max(8, clientY - h - pad) : clientY + pad;
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  };

  p3dRoot.addEventListener('pointerover', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip-title]');
    if (!target) return;
    if (target.classList.contains('is-first-guide')) target.classList.remove('is-first-guide');
    tooltipTitleEl.textContent = target.dataset.tipTitle ?? '';
    tooltipDescEl.textContent = target.dataset.tipDesc ?? '';
    tooltipEl.classList.remove('hidden');
    positionTooltip(e.clientX, e.clientY);
  });

  p3dRoot.addEventListener('pointermove', (e) => {
    if (tooltipEl.classList.contains('hidden')) return;
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip-title]');
    if (!target) {
      tooltipEl.classList.add('hidden');
      return;
    }
    positionTooltip(e.clientX, e.clientY);
  });

  p3dRoot.addEventListener('pointerout', (e) => {
    const related = (e.relatedTarget as HTMLElement | null)?.closest<HTMLElement>('[data-tip-title]');
    if (!related) tooltipEl.classList.add('hidden');
  });

  // =========================================================================
  // 5B Visual Sound Wave Rings & Two-Stage Enemy Alert (? -> !) + Capped Gibs/Decals
  // =========================================================================
  const emitSoundWave = (wx: number, wz: number, radius: number, colorHex = 0xfbbf24) => {
    // Pack 6 #2: Interior armored door sealed -> interior footsteps/actions never leak sound waves outside!
    if (viewMode === 'interior' && mannedStation === 'none') return;
    let alerted = false;
    // Two-stage acoustic alert across Beasts, Wolves & Stalker!
    for (const b of world.beasts) {
      if (b.state === 'dead') continue;
      const dist = Math.hypot(b.x - wx, b.z - wz);
      const nextStage = evaluateSoundAlert(b.alertStage, dist, radius);
      if (nextStage !== b.alertStage) {
        alerted = true;
        b.alertStage = nextStage;
        b.suspiciousX = wx;
        b.suspiciousZ = wz;
        if (nextStage === 'hostile' && b.state === 'dormant') {
          b.state = 'chase';
          playAudioAsset(iceCrackAudio);
        }
      } else if (nextStage === 'suspicious' && dist <= radius) {
        b.suspiciousX = wx;
        b.suspiciousZ = wz;
      }
    }
    for (const w of world.wolves) {
      if (w.state === 'dead') continue;
      const dist = Math.hypot(w.x - wx, w.z - wz);
      const nextStage = evaluateSoundAlert(w.alertStage, dist, radius);
      if (nextStage !== w.alertStage) {
        alerted = true;
        w.alertStage = nextStage;
        w.suspiciousX = wx;
        w.suspiciousZ = wz;
      }
    }
    if (world.stalker.state !== 'dead') {
      const dist = Math.hypot(world.stalker.x - wx, world.stalker.z - wz);
      const nextStage = evaluateSoundAlert(world.stalker.alertStage, dist, radius);
      if (nextStage !== world.stalker.alertStage) {
        alerted = true;
        world.stalker.alertStage = nextStage;
        world.stalker.suspiciousX = wx;
        world.stalker.suspiciousZ = wz;
      }

    }
    if (!alerted) return;
    const sr = soundRingPool[soundRingCursor];
    soundRingCursor = (soundRingCursor + 1) % soundRingPool.length;
    sr.mesh.position.set(wx, 0.05, wz);
    sr.mesh.scale.setScalar(0.35);
    sr.mat.color.setHex(colorHex);
    sr.mat.opacity = 0.4;
    sr.mesh.visible = true;
    sr.maxRadius = Math.min(radius, 5);
    sr.maxLife = Math.min(0.75, 0.28 + radius * 0.025);
    sr.life = sr.maxLife;

  };

  const spawnGibsAndDecal = (wx: number, wy: number, wz: number, count: number, dropDecal = true) => {
    for (let i = 0; i < count; i++) {
      const g = gibPool[gibCursor];
      gibCursor = (gibCursor + 1) % gibPool.length;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 4.2;
      g.mesh.position.set(wx, Math.max(0.3, wy), wz);
      g.mesh.scale.setScalar(0.75 + Math.random() * 0.65);
      g.mesh.visible = true;
      g.vx = Math.cos(ang) * spd;
      g.vy = 2.6 + Math.random() * 3.4;
      g.vz = Math.sin(ang) * spd;
      g.rotSpd = 8 + Math.random() * 8;
      g.maxLife = 1.15 + Math.random() * 0.45;
      g.life = g.maxLife;
      g.scaleStart = g.mesh.scale.x;
      g.scaleEnd = 0.55;
      g.gravity = 15.5;
    }
    if (dropDecal && decalPool.length > 0) {
      const d = decalPool[decalCursor];
      decalCursor = (decalCursor + 1) % decalPool.length;
      if (!d.visible) activeDecalCount++;
      d.position.set(wx + (Math.random() - 0.5) * 0.4, 0.025, wz + (Math.random() - 0.5) * 0.4);
      d.scale.setScalar(0.65 + Math.random() * 0.75);
      d.visible = true;
      p3dRoot.dataset.decals = String(activeDecalCount);
    }
  };

  // =========================================================================
  // Helpers: Slot & Zone Queries + Pack 6 Thermal Soft Protection Ring A+B
  // =========================================================================
  const getSlotById = (id: string): InteriorSlot3D =>
    world.interiorSlots.find((s) => s.id === id) ?? world.interiorSlots[0];

  const getSlotWithDevice = (dev: InteriorDeviceType): InteriorSlot3D | null =>
    world.interiorSlots.find((s) => s.device === dev && defense.online(s)) ?? null;

  const getDeviceMultiplier = (dev: InteriorDeviceType): number => {
    const slot = getSlotWithDevice(dev);
    if (!slot) return 0;
    return evaluateDeviceZone(dev, slot.zone).multiplier;
  };

  const isSearchlightActive = (): boolean => {
    if (!engineRunning || phase !== 'playing') return false;
    return getSlotWithDevice('searchlight') !== null;
  };

  const getEffectiveLightPoolRadius = (): number => {
    // Pack 7 Fix #0: Return tight anti-hug perimeter distance (1-2 steps from train hull)
    return Number(cfg.antiHugMeters.toFixed(1));
  };

  const isPlayerInLightPool = (): boolean => {
    if (viewMode === 'interior') return true;
    return distancePointToBoxXZ(playerGroup.position.x, playerGroup.position.z, world.trainCollider) <= cfg.antiHugMeters + 2.6;
  };

  const getCurrentEffectiveRisk = (): { baseZone: RiskZone; zone: RiskZone; escalated: boolean } => {
    const baseZone = forcedRiskZoneOverride ?? riskAt(viewMode === 'interior' ? platform : playerGroup.position);
    const eff = computeEffectiveRiskZone(baseZone, thermalHeat, cfg.lowHeatRiskThreshold);
    return { baseZone, zone: eff.zone, escalated: eff.escalated };
  };

  const getPlayerMaxHpEffective = (): number => computeCarriageModuleBonuses(carriageModules).playerMaxHp;

  const getSearchlightRangeEffective = (): number => {
    const slMult = Math.max(0.8, getDeviceMultiplier('searchlight') || 1);
    const modBonus = computeCarriageModuleBonuses(carriageModules).searchlightRangeBonus;
    const overloadBonus = searchlightOverloadTimer > 0 ? 10 : 0;
    return (cfg.searchlightDistance + modBonus + overloadBonus) * slMult;
  };

  const syncCarriageUpgradeVisuals = () => {
    const v = world.carriageUpgradeVisuals;
    const applyVis = (grp: THREE.Group, mat: THREE.MeshStandardMaterial, lv: number) => {
      grp.scale.setScalar(0.5 + lv * 0.28);
      mat.emissiveIntensity = 0.35 + lv * 0.95;
    };
    applyVis(v.beaconTower, v.mats.beacon, carriageModules.beacon);
    applyVis(v.engineBooster, v.mats.engine, carriageModules.engine);
    applyVis(v.workshopCoil, v.mats.workshop, carriageModules.workshop);
    applyVis(v.thermalRings, v.mats.thermal_plant, carriageModules.thermal_plant);
    applyVis(v.medbayHalo, v.mats.medbay, carriageModules.medbay);
    difficultySliders = clampDifficultySlidersToModules(difficultySliders, carriageModules);
    const diffMul = computeDifficultyRewardMultiplier(difficultySliders);
    btnDiff.innerHTML = `<span>🎚 ${diffMul.toFixed(2)}×</span>`;
    p3dRoot.dataset.diffMul = diffMul.toFixed(2);
    p3dRoot.dataset.salvage = String(sharedSalvage);
    p3dRoot.dataset.blueprints = String(blackBlueprints);
  };

  const syncDockTab = (tab: 'modules' | 'slots') => {
    dockTab = tab;
    p3dRoot.dataset.dockTab = tab;
    tabModulesBtn.classList.toggle('is-active', tab === 'modules');
    tabSlotsBtn.classList.toggle('is-active', tab === 'slots');
    modulesPanelEl.classList.toggle('hidden', tab !== 'modules');
    dockAdGridEl.classList.toggle('hidden', tab !== 'slots');
  };

  const renderCarriageModulesPanel = () => {
    const sig = `${sharedSalvage}|${blackBlueprints}|${CARRIAGE_MODULE_ORDER.map((k) => carriageModules[k]).join(',')}`;
    if (sig === lastModulesSig) return;
    lastModulesSig = sig;
    salvageValEl.textContent = `⚙ ${sharedSalvage}`;
    blueprintValEl.textContent = `📜 ${blackBlueprints}`;
    modulesGridEl.innerHTML = '';

    for (const id of CARRIAGE_MODULE_ORDER) {
      const meta = CARRIAGE_MODULE_META[id];
      const lv = carriageModules[id];
      const chk = canUpgradeCarriageModule(carriageModules, id, sharedSalvage);
      const card = document.createElement('div');
      card.className = `p3d-mod-card${lv >= 3 ? ' is-max' : ''}`;
      card.dataset.moduleId = id;

      const pipsHtml = [1, 2, 3].map((t) => `<span class="p3d-mod-pip${lv >= t ? ' is-on' : ''}"></span>`).join('');
      const nextText = lv >= 3 ? '✨ 已滿階 (3階)' : `下階：${meta.tierEffects[lv + 1]}`;
      let btnLabel = `⬆ 升至 ${lv + 1} 階 (⚙${chk.cost})`;
      let btnCls = 'p3d-mod-up-btn';
      if (chk.reason === 'max_tier') btnLabel = '★ MAX 3階';
      else if (chk.reason === 'lopsided_cap') {
        btnLabel = `⚖ 鎖定(他廂≥${chk.minOtherTier + 1}階)`;
        btnCls += ' is-lopsided';
      } else if (chk.reason === 'insufficient_salvage') {
        btnLabel = `缺物資 ⚙${sharedSalvage}/${chk.cost}`;
      }

      card.innerHTML = `
        <div class="p3d-mod-top"><span>${meta.icon} ${meta.name.replace('車廂', '')}</span><span>Lv${lv}/3</span></div>
        <div class="p3d-mod-pips">${pipsHtml}</div>
        <div class="p3d-mod-effect">${meta.tierEffects[lv]}<br/><span style="color:#7dd3fc;">${nextText}</span></div>
        <button id="p3d-mod-up-${id}" class="${btnCls}" type="button" ${chk.allowed ? '' : 'disabled'}>${btnLabel}</button>
      `;
      const upBtn = card.querySelector<HTMLButtonElement>(`#p3d-mod-up-${id}`)!;
      upBtn.addEventListener('click', () => {
        const res = applyCarriageModuleUpgrade(carriageModules, id, sharedSalvage);
        if (!res.upgraded) return;
        carriageModules = res.nextLevels;
        sharedSalvage = res.remainingSalvage;
        carriageUpgradeLv = 1 + stationUpgrades + Math.max(...CARRIAGE_MODULE_ORDER.map((k) => carriageModules[k]));
        p3dRoot.dataset.upgradeLv = String(carriageUpgradeLv);
        if (id === 'engine') stormTimer += 35;
        if (id === 'medbay') playerHp = Math.min(getPlayerMaxHpEffective(), playerHp + 20);
        syncCarriageUpgradeVisuals();
        lastModulesSig = '';
        lastDockSig = '';
        renderCarriageModulesPanel();
        if (diffModalOpen) renderDifficultyModal();
        spawnDamagePopup(`⬆ ${meta.name} Lv${carriageModules[id]}`, world.poolCenter.x, 3.2, world.poolCenter.z, 'weakspot');
      });
      modulesGridEl.appendChild(card);
    }
  };

  const renderDifficultyModal = () => {
    difficultySliders = clampDifficultySlidersToModules(difficultySliders, carriageModules);
    const rewardMul = computeDifficultyRewardMultiplier(difficultySliders);
    diffRewardValEl.textContent = `${rewardMul.toFixed(2)}×`;
    btnDiff.innerHTML = `<span>🎚 ${rewardMul.toFixed(2)}×</span>`;
    p3dRoot.dataset.diffMul = rewardMul.toFixed(2);
    diffRowsEl.innerHTML = '';

    for (const meta of DIFFICULTY_SLIDER_META) {
      const curTier = difficultySliders[meta.key];
      const maxAllowed = getMaxAllowedSliderTier(carriageModules, meta.key);
      const reqMod = CARRIAGE_MODULE_META[meta.requiredModule];
      const row = document.createElement('div');
      row.className = 'p3d-diff-row';
      row.innerHTML = `
        <div class="p3d-diff-row-top">
          <span>${meta.icon} ${meta.label} <small style="color:#94a3b8;font-weight:600;">(${meta.effectDesc})</small></span>
          <span style="color:#fde047;">階數 ${curTier}/3</span>
        </div>
        <div class="p3d-diff-tier-btns" id="p3d-diff-grp-${meta.key}"></div>
        ${maxAllowed < 3 ? `<div class="p3d-diff-lock-note">🔒 防自殺鎖定：目前上限 ${maxAllowed} 階，將「${reqMod.name}」升至 Lv${Math.min(2, maxAllowed)} 解鎖更高階</div>` : '<div class="p3d-diff-lock-note" style="color:#86efac;">✓ 已解鎖全階（可拉滿 3 階）</div>'}
      `;
      const grp = row.querySelector<HTMLDivElement>(`#p3d-diff-grp-${meta.key}`)!;
      for (let t = 0; t <= 3; t++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = `p3d-diff-${meta.key}-${t}`;
        b.className = `p3d-diff-tier-btn${curTier === t ? ' is-selected' : ''}`;
        const locked = t > maxAllowed;
        b.disabled = locked;
        b.textContent = locked ? `🔒 ${t}階` : t === 0 ? '0 標準' : `${t} 階`;
        b.addEventListener('click', () => {
          difficultySliders[meta.key] = t;
          renderDifficultyModal();
          applyConfigLive();
        });
        grp.appendChild(b);
      }
      diffRowsEl.appendChild(row);
    }
  };

  const openDiffModal = (open: boolean) => {
    diffModalOpen = open;
    p3dRoot.dataset.diffOpen = open ? 'true' : 'false';
    if (open) {
      mouseDown = false;
      renderDifficultyModal();
      diffModalEl.classList.remove('hidden');
    } else {
      diffModalEl.classList.add('hidden');
    }
    syncCursorAndReticle();
  };

  const triggerSearchlightOverload = () => {
    const pulse = tryStartSearchlightOverload(
      isSearchlightActive(), searchlightOverloadTimer, searchlightOverloadCooldown, thermalHeat, carriageModules, cfg,
    );
    if (!pulse) return;
    thermalHeat = pulse.heat;
    searchlightOverloadTimer = pulse.durationSec;
    searchlightOverloadCooldown = pulse.cooldownSec;
    blackWeakspotExposedTimer = Math.max(blackWeakspotExposedTimer, searchlightOverloadTimer + 4);
    playAudioAsset(iceCrackAudio);
    spawnDamagePopup(`⚡ 過載 -${cfg.searchlightOverloadHeatCost}熱`, world.searchlightOrigin.x, 4.2, world.searchlightOrigin.z, 'weakspot');
  };

  // Rebuild the station view only on death, recovery or arrival. An interrupted
  // carry stays at the original drop point and cannot be deposited at the next stop.
  const syncStationLostPacks = () => {
    thawPointerId = null;
    promptChipEl.classList.add('hidden');
    promptTextEl.textContent = '';
    for (const lp of expeditionPacks) {
      if (lp.state === 'carried' || lp.state === 'thawing') {
        lp.state = 'ground';
        lp.thawProgressSec = 0;
      }
    }
    carryingPack = null;
    thawBarWrapEl.classList.add('hidden');
    lostPacks = getStationLostPacks(expeditionPacks, expeditionMap.currentNodeId);
    p3dRoot.dataset.lostPacks = String(lostPacks.length);
    p3dRoot.dataset.carryingPack = 'false';
  };

  const dropLostPackAt = (px: number, pz: number, markBuried = false) => {
    const res = spawnLostPack(
      expeditionPacks,
      expeditionMap.currentNodeId,
      px,
      pz,
      backpack,
      cfg.safePocketSlots,
      runElapsedSec,
      cfg.lostPackThawSec,
      cfg.lostPackMaxCount,
    );
    expeditionPacks = res.packs;
    syncStationLostPacks();
    if (res.createdPack && markBuried) {
      res.createdPack.buried = true;
      res.createdPack.revealedBySearchlight = false;
    }
    lastBackpackSig = '';
    if (res.destroyedOldestId) {
      spawnDamagePopup('⛈ 最舊遺落包遭風暴摧毀', px, 2.6, pz, 'weakspot');
    }
    return res;
  };

  const syncLostPack3DMeshes = () => {
    for (let i = 0; i < world.lostPackMeshes.length; i++) {
      const m = world.lostPackMeshes[i];
      const lp = lostPacks[i];
      if (!lp || lp.state === 'carried' || lp.state === 'recovered') {
        m.group.visible = false;
        packMarkerEls[i]?.classList.add('hidden');
        continue;
      }
      m.group.visible = true;
      m.group.position.set(lp.x, 0, lp.z);
      const isFuzzy = lp.buried && !lp.revealedBySearchlight && lp.overloadPauseSec <= 0;
      m.snowMoundMesh.visible = isFuzzy;
      m.iceShellMesh.visible = !isFuzzy;
      m.fuzzyRingMesh.scale.setScalar(isFuzzy ? 3.2 : 1.0);
      m.fuzzyRingMat.color.setHex(lp.overloadPauseSec > 0 ? 0xfde047 : 0x38bdf8);
    }
  };

  const isSlotFrozen = (idx: number): boolean => {
    // Safe pocket slots (0..safePocketSlots-1) NEVER freeze locked for protection!
    if (idx < cfg.safePocketSlots) return false;
    return idx >= cfg.backpackSlots - frozenSlotsCount;
  };

  const countUsableItem = (kind: LootItemKind): number => {
    let n = 0;
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === kind && !isSlotFrozen(i)) n++;
    }
    return n;
  };

  const consumeUsableItem = (kind: LootItemKind): boolean => {
    if (backpack[selectedItem] === kind && !isSlotFrozen(selectedItem)) {
      backpack[selectedItem] = null;
      selectedItem = -1;
      return true;
    }
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === kind && !isSlotFrozen(i)) {
        backpack[i] = null;
        return true;
      }
    }
    return false;
  };

  const addItemToBackpack = (kind: LootItemKind): boolean => {
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === null && !isSlotFrozen(i)) {
        backpack[i] = kind;
        return true;
      }
    }
    return false;
  };

  const getActiveSwarmerCount = (): number => world.swarmers.reduce((acc, s) => acc + (s.active ? 1 : 0), 0);

  const getActiveMachineCount = (): number => {
    let n = 0;
    if (getSlotWithDevice('thaw') && (thawState === 'running' || thawState === 'preheat')) n++;
    if (getSlotWithDevice('processor') && procState === 'running') n++;
    if (mannedStation === 'turret' || mannedStation === 'searchlight') n++;
    if (getSlotWithDevice('heater')) n += 0.5;
    return n;
  };

  const spawnDamagePopup = (text: string, wx: number, wy: number, wz: number, style: 'normal' | 'weakspot' | 'ricochet') => {
    const el = document.createElement('div');
    el.className = 'p3d-dmg-pop' + (style === 'weakspot' ? ' is-weakspot' : style === 'ricochet' ? ' is-ricochet' : '');
    el.textContent = text;
    worldFxEl.appendChild(el);
    damagePopups.push({ el, wx, wy, wz, life: 0.72, maxLife: 0.72 });
  };

  const clearAllDamagePopups = () => {
    for (const p of damagePopups) p.el.remove();
    damagePopups.length = 0;
  };

  const syncCursorAndReticle = () => {
    const showAimReticle = phase === 'playing' && !paramsOpen && !routeModalOpen;
    canvasHost.classList.toggle('p3d-show-cursor', !showAimReticle);
    reticleEl.classList.toggle('hidden', !showAimReticle || !mouseInside);
  };

  /** 4B Decoupled Interior vs Exterior Visual Toggle */
  const syncTrainVisualMode = () => {
    const showEnlargedInterior = viewMode === 'interior' && mannedStation === 'none' && phase === 'playing';
    world.trainExteriorGroup.visible = !showEnlargedInterior;
    world.trainInteriorGroup.visible = showEnlargedInterior;
    if (!showEnlargedInterior) {
      feedBubbleEls.thaw.classList.add('hidden');
      feedBubbleEls.processor.classList.add('hidden');
      feedBubbleEls.turret.classList.add('hidden');
    }
  };

  // =========================================================================
  // 3C + 4B + 5A Cutaway Enlarged Interior Mode, Ghost Preview & Manual Stations
  // =========================================================================
  const clearAllSlotGhosts = () => {
    previewGhostDevice = null;
    p3dRoot.dataset.ghost = '';
    for (const s of world.interiorSlots) {
      for (const k of Object.keys(s.ghostGroups) as Array<Exclude<InteriorDeviceType, 'empty'>>) {
        s.ghostGroups[k].visible = false;
      }
    }
  };

  const setSlotGhostPreview = (slotId: string, dev: Exclude<InteriorDeviceType, 'empty'> | null) => {
    clearAllSlotGhosts();
    if (!dev || viewMode !== 'interior') return;
    const slot = getSlotById(slotId);
    if (slot.ghostGroups[dev]) {
      slot.ghostGroups[dev].visible = true;
      previewGhostDevice = dev;
      p3dRoot.dataset.ghost = `${slot.id}:${dev}`;
    }
  };

  const applySlot3DVisuals = (slot: InteriorSlot3D) => {
    const devKeys = Object.keys(slot.modelGroups) as Array<Exclude<InteriorDeviceType, 'empty'>>;
    for (const k of devKeys) {
      slot.modelGroups[k].visible = slot.device === k;
      slot.ghostGroups[k].visible = false;
    }
    slot.emptyHighlightMesh.visible = slot.device === 'empty';
    const ev = evaluateDeviceZone(slot.device, slot.zone);
    if (slot.device === 'empty') {
      slot.ledMat.color.setHex(0x38bdf8);
      slot.ledMat.emissive.setHex(0x0ea5e9);
    } else if (ev.matched) {
      slot.ledMat.color.setHex(0x22c55e);
      slot.ledMat.emissive.setHex(0x16a34a);
    } else {
      slot.ledMat.color.setHex(0xf59e0b);
      slot.ledMat.emissive.setHex(0xd97706);
    }
  };

  const setSlotDevice = (slotId: string, newDev: InteriorDeviceType) => {
    const slotMap: Record<string, InteriorDeviceType> = {};
    for (const s of world.interiorSlots) slotMap[s.id] = s.device;

    const rawCost = DEVICE_META[newDev].rawCost;
    const swap = swapSlotWithSpareRack(slotMap, spareRack, slotId, newDev, countUsableItem('raw'), rawCost);
    if (!swap.changed) return;

    for (let i = 0; i < swap.rawSpent; i++) consumeUsableItem('raw');
    if (swap.rawSpent > 0) lastBackpackSig = '';

    spareRack = swap.spareRack;
    p3dRoot.dataset.spareRack = spareRack.join(',');
    for (const s of world.interiorSlots) {
      s.device = swap.slots[s.id] ?? 'empty';
      applySlot3DVisuals(s);
    }

    clearAllSlotGhosts();
    if (mannedStation === 'turret' && !getSlotWithDevice('turret')) mannedStation = 'none';
    if (mannedStation === 'searchlight' && !getSlotWithDevice('searchlight')) mannedStation = 'none';
    lastDockSig = '';
    renderInteriorDock();
  };

  /** Pack 6 #2: Seal armored carriage door on interior entry -> immediately cut off enemy tracking, alerts & sound rings! */
  const sealCarriageDoorAndCutOffTracking = () => {
    for (const sr of soundRingPool) {
      sr.life = 0;
      sr.mesh.visible = false;
    }
    for (const b of world.beasts) {
      if (b.state === 'dead') continue;
      if (b.state !== 'stunned') {
        b.state = 'dormant';
        b.stateTimer = 0;
      }
      b.alertStage = 'unaware';
      b.eyeLitAccum = 0;
      b.evadeTimer = 0;
      b.chargeHitPlayer = false;
      const safe = enforceNoTrainWallClip(b.x, b.z, b.radius, world.trainCollider, world.bounds);
      b.x = safe.x;
      b.z = safe.z;
    }
    for (const w of world.wolves) {
      if (w.state === 'dead') continue;
      w.state = 'prowl';
      w.alertStage = 'unaware';
      w.evadeTimer = 0;
      const safe = enforceNoTrainWallClip(w.x, w.z, w.radius, world.trainCollider, world.bounds);
      w.x = safe.x;
      w.z = safe.z;
    }
    if (world.stalker.state !== 'dead') {
      world.stalker.state = 'lurk';
      world.stalker.windupTimer = 0;
      world.stalker.alertStage = 'unaware';
      world.stalker.warnPlayed = false;
      const safe = enforceNoTrainWallClip(world.stalker.x, world.stalker.z, world.stalker.radius, world.trainCollider, world.bounds);
      world.stalker.x = safe.x;
      world.stalker.z = safe.z;
    }
    for (const sw of world.swarmers) {
      if (!sw.active) continue;
      const safe = enforceNoTrainWallClip(sw.x, sw.z, sw.radius, world.trainCollider, world.bounds);
      sw.x = safe.x;
      sw.z = safe.z;
    }
    for (const k of Object.keys(alertEls)) alertEls[k].classList.add('hidden');
  };

  const enterInterior = () => {
    if (phase !== 'playing' || viewMode === 'interior' || !isNearBoardingPoint()) return;
    hintUses.board++;
    viewMode = 'interior';
    mannedStation = 'none';
    mouseDown = false;
    sealCarriageDoorAndCutOffTracking();
    syncTrainVisualMode();
    playerGroup.position.set(world.interiorDoorPoint.x, world.interiorBounds.floorY, world.trackZ + 0.15);
    targetZoom = cfg.cameraZoomInterior;
    interiorDockEl.classList.add('hidden');
    btnView.innerHTML = '<span>🚪 E</span>';
    p3dRoot.dataset.view = 'interior';
    p3dRoot.dataset.doorSealed = 'true';
    p3dRoot.dataset.station = 'none';
    lastDockSig = '';
    renderInteriorDock();
    syncCursorAndReticle();
  };

  const exitInterior = () => {
    if (viewMode === 'exterior') return;
    hintUses.exit++;
    viewMode = 'exterior';
    mannedStation = 'none';
    mouseDown = false;
    clearAllSlotGhosts();
    syncTrainVisualMode();
    playerGroup.position.set(world.boardingPoint.x, 0, world.boardingPoint.z + 0.65);
    targetZoom = cfg.cameraZoomDefault;
    interiorDockEl.classList.add('hidden');
    btnView.innerHTML = '<span>🚂 E</span>';
    p3dRoot.dataset.view = 'exterior';
    p3dRoot.dataset.doorSealed = 'false';
    p3dRoot.dataset.station = 'none';
    syncCursorAndReticle();
  };

  const toggleMannedStation = (station: MannedStation) => {
    if (phase !== 'playing' || viewMode !== 'interior') return;
    tooltipEl.classList.add('hidden');
    if (p3dRoot.classList.contains('more-open')) more.click();
    if (mannedStation !== station && station !== 'none' && !getSlotWithDevice(station)) return;
    interiorDockEl.classList.add('hidden');
    mouseDown = false;
    if (mannedStation === station) {
      mannedStation = 'none';
      targetZoom = cfg.cameraZoomInterior;
    } else {
      mannedStation = station;
      targetZoom = station === 'searchlight' ? 0.78 : 0.84;
    }
    syncTrainVisualMode();
    p3dRoot.dataset.station = mannedStation;
    lastDockSig = '';
    renderInteriorDock();
    syncCursorAndReticle();
  };

  // =========================================================================
  // Gameplay Actions (Backpack, Processing, Launch, Thermal, Combat, 5A/5B/Pack 6)
  // =========================================================================
  const toggleFlashlight = () => {
    if (phase !== 'playing') return;
    flashlightOn = !flashlightOn;
    flashlightSpot.intensity = flashlightOn ? cfg.flashlightIntensity : 0;
    btnFlash.classList.toggle('is-warm', flashlightOn);
    btnFlash.innerHTML = flashlightOn ? '<span>🔦 F</span>' : '<span>🌑 F</span>';
    p3dRoot.dataset.flashlight = flashlightOn ? 'on' : 'off';
  };

  /** 5B Toggle Rifle Suppressor [T] — shrinks gunshot sound alert radius from 16.5m to 7.2m! */
  const toggleSuppressor = () => {
    if (phase !== 'playing') return;
    suppressorOn = !suppressorOn;
    btnSuppressor.classList.toggle('is-accent', suppressorOn);
    btnSuppressor.innerHTML = suppressorOn ? '<span>🔇 T</span>' : '<span>🔊 T</span>';
    p3dRoot.dataset.suppressor = suppressorOn ? 'on' : 'off';
    spawnDamagePopup(suppressorOn ? '🔇 消音 ON' : '🔊 消音 OFF', playerGroup.position.x, 1.9, playerGroup.position.z, 'normal');
  };

  /** 5B Dodge Roll [Space] — Stamina cost + Cooldown + Short Invulnerability Frames! */
  const triggerDodgeRoll = () => {
    if (phase !== 'playing' || viewMode !== 'exterior' || mannedStation !== 'none') return;
    if (dodgeTimer > 0 || dodgeCooldown > 0 || stamina < cfg.dodgeCost) return;
    stamina = Math.max(0, stamina - cfg.dodgeCost);
    dodgeTimer = cfg.dodgeDurationSec;
    dodgeIFrameTimer = cfg.dodgeIFrameSec;
    dodgeCooldown = cfg.dodgeCooldownSec;

    let dx = 0;
    let dz = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) { dx -= 1; dz -= 1; }
    if (keys.has('KeyS') || keys.has('ArrowDown')) { dx += 1; dz += 1; }
    if (keys.has('KeyA') || keys.has('ArrowLeft')) { dx -= 1; dz += 1; }
    if (keys.has('KeyD') || keys.has('ArrowRight')) { dx += 1; dz -= 1; }
    const len = Math.hypot(dx, dz);
    if (len > 0.01) {
      dodgeDirX = dx / len;
      dodgeDirZ = dz / len;
    } else {
      dodgeDirX = Math.sin(playerYaw);
      dodgeDirZ = Math.cos(playerYaw);
    }
    emitSoundWave(playerGroup.position.x, playerGroup.position.z, cfg.footstepSoundRadius * 0.9, 0x38bdf8);
    if (frostRing) {
      const { x, z } = playerGroup.position;
      spawnIceBurst(x, 0.6, z, 24, 7);
      emitSoundWave(x, z, 4, 0x7dd3fc);
      for (const target of [...world.beasts, ...world.wolves, ...world.swarmers, world.stalker]) {
        if (Math.hypot(x-target.x, z-target.z) <= 4 && hasLineOfSightXZ(x,z,target.x,target.z,world.colliders)) {
          target.staggerTimer = Math.max(target.staggerTimer, 1.2);
        }
      }
    }
    spawnDamagePopup(frostRing ? '❄ 霜脈震盪' : '⚡ 翻滾', playerGroup.position.x, 1.75, playerGroup.position.z, 'normal');
  };

  /** 5B Silent Melee & Backstab Execution [C / Right-Click] — Stamina cost + Stagger + Backstab 2.8x! */
  const performMeleeAttack = () => {
    if (phase !== 'playing' || mannedStation !== 'none') return;
    if (meleeCooldown > 0 || stamina < cfg.meleeCost) return;
    stamina = Math.max(0, stamina - cfg.meleeCost);
    meleeCooldown = cfg.meleeCooldownSec;
    meleeFlashTimer = 0.14;
    meleeSlashMesh.visible = true;

    const px = playerGroup.position.x;
    const pz = playerGroup.position.z;
    if (viewMode === 'interior') {
      for (const a of defense.attackers) {
        if (a.hp > 0 && Math.hypot(a.x - px, a.z - pz) < 2.2 && !defense.blocked(playerGroup.position, a, world.trackZ))
          wound(a, cfg.meleeDamage);
      }
      return;
    }
    // Ultra-quiet melee ring (1.8m) — does not alert distant enemies!
    emitSoundWave(px, pz, cfg.meleeSoundRadius, 0x7dd3fc);

    let landedAny = false;

    for (const b of world.beasts) {
      if (b.state === 'dead') continue;
      const res = evaluateMeleeHit(px, pz, playerYaw, b.x, b.z, b.yaw, cfg.meleeRange + b.radius * 0.5, cfg.meleeDamage, cfg.meleeBackstabMul);
      if (!res.hit) continue;
      landedAny = true;
      b.hp -= res.damage;
      b.hitFlashSec = 0.16;
      b.staggerTimer = cfg.hitStaggerSec * 1.6;
      b.alertStage = 'hostile';
      if (b.state === 'dormant') b.state = 'chase';
      spawnSparks(b.x, 1.0, b.z, 8);
      spawnGibsAndDecal(b.x, 0.9, b.z, res.isBackstab ? 6 : 3, true);
      spawnDamagePopup(res.isBackstab ? `🗡 背刺 -${res.damage}` : `🔪 -${res.damage}`, b.x, 2.0, b.z, 'weakspot');
      if (b.hp <= 0) handleBeastKilled(b);
    }
    for (const w of world.wolves) {
      if (w.state === 'dead') continue;
      const res = evaluateMeleeHit(px, pz, playerYaw, w.x, w.z, w.yaw, cfg.meleeRange + w.radius * 0.4, cfg.meleeDamage, cfg.meleeBackstabMul);
      if (!res.hit) continue;
      landedAny = true;
      w.hp -= res.damage;
      w.hitFlashSec = 0.16;
      w.staggerTimer = cfg.hitStaggerSec * 1.6;
      w.alertStage = 'hostile';
      spawnSparks(w.x, 0.7, w.z, 6);
      spawnGibsAndDecal(w.x, 0.65, w.z, res.isBackstab ? 5 : 3, true);
      spawnDamagePopup(res.isBackstab ? `🗡 背刺 -${res.damage}` : `🔪 -${res.damage}`, w.x, 1.4, w.z, 'weakspot');
      if (w.hp <= 0) {
        w.state = 'dead';
        w.group.visible = false;
        alertEls[w.id]?.classList.add('hidden');
        totalKills++;
        p3dRoot.dataset.kills = String(totalKills);
        spawnIceBurst(w.x, 0.6, w.z, 10, 4.5);
      }
    }
    if (world.stalker.state !== 'dead') {
      const s = world.stalker;
      const res = evaluateMeleeHit(px, pz, playerYaw, s.x, s.z, s.yaw, cfg.meleeRange + s.radius * 0.4, cfg.meleeDamage, cfg.meleeBackstabMul);
      if (res.hit) {
        landedAny = true;
        s.hp -= res.damage;
        s.hitFlashSec = 0.16;
        s.staggerTimer = cfg.hitStaggerSec * 1.6;
        s.alertStage = 'hostile';
        spawnSparks(s.x, 1.4, s.z, 8);
        spawnGibsAndDecal(s.x, 1.3, s.z, res.isBackstab ? 6 : 3, true);
        spawnDamagePopup(res.isBackstab ? `🗡 背刺 -${res.damage}` : `🔪 -${res.damage}`, s.x, 2.3, s.z, 'weakspot');
        if (s.hp <= 0) {
          s.state = 'dead';
          s.group.visible = false;
          alertEls.stalker_0.classList.add('hidden');
          totalKills++;
          p3dRoot.dataset.kills = String(totalKills);
          spawnIceBurst(s.x, 1.3, s.z, 22, 6.2);
        }
      }
    }
    for (const sw of world.swarmers) {
      if (!sw.active) continue;
      const res = evaluateMeleeHit(px, pz, playerYaw, sw.x, sw.z, sw.yaw, cfg.meleeRange + sw.radius * 0.4, cfg.meleeDamage, cfg.meleeBackstabMul);
      if (!res.hit) continue;
      landedAny = true;
      sw.hp -= res.damage;
      sw.hitFlashSec = 0.14;
      sw.staggerTimer = cfg.hitStaggerSec * 1.5;
      spawnSparks(sw.x, 0.7, sw.z, 5);
      spawnGibsAndDecal(sw.x, 0.6, sw.z, 3, true);
      spawnDamagePopup(res.isBackstab ? `🗡 背刺 -${res.damage}` : `🔪 -${res.damage}`, sw.x, 1.3, sw.z, 'weakspot');
      if (sw.hp <= 0) {
        sw.active = false;
        sw.group.visible = false;
        totalKills++;
        p3dRoot.dataset.kills = String(totalKills);
        spawnIceBurst(sw.x, 0.7, sw.z, 10, 4.5);
      }
    }

    if (landedAny) {
      playAudioAsset(hitImpactAudio);
      if (cfg.screenShakeEnabled) camShakeTimer = Math.max(camShakeTimer, 0.08);
    }
  };

  const burnFuelToExtend = () => {
    if (phase !== 'playing') return;
    if (!consumeUsableItem('fuel')) return;
    const bonus = computeCarriageModuleBonuses(carriageModules).fuelExtendBonusSec;
    stormTimer += cfg.fuelExtendSec + bonus;
    spawnSparks(playerGroup.position.x, 1.0, playerGroup.position.z, 6);
    spawnDamagePopup(`🛢 +${cfg.fuelExtendSec + bonus}s`, playerGroup.position.x, 1.9, playerGroup.position.z, 'normal');
    lastBackpackSig = '';
  };

  const activateScentMask = () => {
    if (phase !== 'playing') return;
    if (!consumeUsableItem('scent')) return;
    scentMaskTimer = cfg.scentMaskDurationSec;
    spawnScentMist(playerGroup.position.x, playerGroup.position.z, 12);
    lastBackpackSig = '';
  };

  const unpackAmmoPack = () => {
    if (phase !== 'playing') return;
    if (!consumeUsableItem('ammo')) return;
    reserveAmmo += cfg.ammoPackAmount;
    lastBackpackSig = '';
  };

  const toggleEngineCutoff = () => {
    if (phase !== 'playing') return;
    engineRunning = !engineRunning;
    if (!engineRunning) {
      if (thawState === 'preheat') thawState = 'idle';
      if (mannedStation === 'searchlight') {
        mannedStation = 'none';
        world.searchlightSpot.intensity = 0;
        p3dRoot.dataset.station = 'none';
      }
    }
    btnEngine.classList.toggle('is-danger', !engineRunning);
    btnEngine.innerHTML = engineRunning ? '<span>🔥K</span>' : '<span>❄K</span>';
    p3dRoot.dataset.engine = engineRunning ? 'on' : 'off';
    lastDockSig = '';
  };

  const feedThawOrgan = (kind: 'organ' | 'silk') => {
    if (phase !== 'playing' || !engineRunning) return;
    if (thawState === 'running' || thawState === 'ready') return;
    if ((kind === 'organ' ? hasFlamethrower : frostRing) || !consumeUsableItem(kind)) return;
    thawInput = kind;
    thawState = 'running';
    thawProgressSec = 0;
    lastBackpackSig = '';
    lastDockSig = '';
  };

  const toggleThawPreheat = () => {
    if (phase !== 'playing' || !engineRunning) return;
    if (thawState === 'idle') thawState = 'preheat';
    else if (thawState === 'preheat') thawState = 'idle';
    lastDockSig = '';
  };

  const claimThawReward = () => {
    if (thawState !== 'ready') return;
    thawState = 'idle';
    thawProgressSec = 0;
    if (thawInput === 'silk') {
      frostRing = true;
      lastDockSig = '';
      spawnIceBurst(playerGroup.position.x, 1, playerGroup.position.z, 18, 5);
      return;
    }
    hasFlamethrower = true;
    gunMesh.material = flameBarrelMat;
    ammoBoxEl.classList.add('is-flame');
    p3dRoot.dataset.flame = 'true';
    spawnFlameJet(playerGroup.position.x, 1.1, playerGroup.position.z, 0, 1);
    lastDockSig = '';
  };

  const startProcessor = (recipe: ProcRecipe) => {
    if (phase !== 'playing' || !engineRunning) return;
    if (procState !== 'idle') return;
    consumeUsableItem('raw');
    procRecipe = recipe;
    procState = 'running';
    procProgressSec = 0;
    lastBackpackSig = '';
    lastDockSig = '';
  };

  const claimProcessorReward = () => {
    if (procState !== 'ready') return;
    procState = 'idle';
    procProgressSec = 0;
    if (procRecipe === 'ammo') {
      reserveAmmo += 36;
    } else if (procRecipe === 'fuel') {
      if (!addItemToBackpack('fuel')) stormTimer += cfg.fuelExtendSec;
    } else {
      if (!addItemToBackpack('scent')) scentMaskTimer = cfg.scentMaskDurationSec;
    }
    lastBackpackSig = '';
    lastDockSig = '';
  };

  const loadTurretAmmo = () => {
    if (phase !== 'playing') return;
    const batch = 18;
    if (consumeUsableItem('ammo')) {
      turretReserve += batch;
    } else if (reserveAmmo >= batch) {
      reserveAmmo -= batch;
      turretReserve += batch;
    }
    lastBackpackSig = '';
    lastDockSig = '';
  };

  const triggerReload = () => {
    if (phase !== 'playing') return;
    if (mannedStation === 'turret') {
      if (turretReloadTimer > 0 || turretMag >= cfg.turretMagSize || turretReserve <= 0) return;
      turretReloadTimer = cfg.turretReloadSec;
      return;
    }
    if (reloadTimer > 0 || ammoInMag >= cfg.magazineSize) return;
    if (reserveAmmo <= 0) {
      if (consumeUsableItem('ammo')) {
        reserveAmmo += cfg.ammoPackAmount;
        lastBackpackSig = '';
      } else {
        return;
      }
    }
    reloadTimer = cfg.reloadTimeSec;
  };

  // =========================================================================
  // 4C Station Environment, Slay-the-Spire Route Map & Emergency Retreat
  // =========================================================================
  const syncStationHudAttributes = () => {
    const cur = getCurrentNode(expeditionMap);
    const indMeta = INDUSTRY_META[cur.industry];
    const wMeta = WEATHER_META[cur.weather];
    const ruinedCount = expeditionMap.nodes.filter((n) => n.status === 'ruined').length;
    stationPillEl.textContent = `${indMeta.icon} ${wMeta.icon} ↑${carriageUpgradeLv}`;
    p3dRoot.dataset.stationId = cur.id;
    p3dRoot.dataset.industry = cur.industry;
    p3dRoot.dataset.weather = cur.weather;
    p3dRoot.dataset.mutation = cur.mutation;
    p3dRoot.dataset.upgradeLv = String(carriageUpgradeLv);
    p3dRoot.dataset.stopsCleared = String(expeditionMap.stopsCleared);
    p3dRoot.dataset.ruinedNodes = String(ruinedCount);
  };

  /** Applies the current route node's industry crates, enemy roster, weather, 5B random covers & mutation WITHOUT wiping train builds/tech! */
  const applyCurrentStationToWorld = (isArrivalFromPrevious: boolean) => {
    const cur = getCurrentNode(expeditionMap);
    defense.leaveStation();
    guide.reset(expeditionSeed+cur.depth*97+cur.laneIndex*13);
    for (const drop of drops) drop.marker.removeFromParent();
    drops.length = 0;
    selectedItem = -1;
    lastBackpackSig = '';
    activeEnemyProfile = buildStationEnemyProfile(cur);
    const wMeta = WEATHER_META[cur.weather];

    // Weather atmosphere (sky + fog color & density!)
    scene.background = new THREE.Color(wMeta.skyHex);
    (scene.fog as THREE.FogExp2).color.setHex(wMeta.fogHex);
    (scene.fog as THREE.FogExp2).density = cfg.fogDensity * wMeta.fogMul;

    // 5B Activate 30-50% Randomized Covers deterministically per station seed (Fixed POIs + zero dead ends!)
    const activeCoverIdxs = new Set(selectRandomizedCoverIndices(world.randomCovers.length, expeditionSeed + cur.depth * 97 + cur.laneIndex * 13));
    clearWall();
    weaveCooldown = 0;
    world.colliders.length = 0;
    for (const c of world.baseColliders) world.colliders.push(c);
    let activeCoverCount = 0;
    for (let i = 0; i < world.randomCovers.length; i++) {
      const rc = world.randomCovers[i];
      rc.active = activeCoverIdxs.has(i);
      rc.group.visible = rc.active;
      if (rc.active) {
        world.colliders.push(rc.collider);
        activeCoverCount++;
      }
    }
    p3dRoot.dataset.randomCovers = String(activeCoverCount);

    // Station arrival perks (permanent tech preserved!)
    if (isArrivalFromPrevious) {
      if (cur.industry === 'processing') {
        stationUpgrades++;
        carriageUpgradeLv++;
      } else if (cur.industry === 'agri') {
        addItemToBackpack('scent');
      }
      for (let m = 0; m < cfg.meltMaterialsRequired; m++) consumeUsableItem('melt');
    }

    // Reset single-stop timers & positions while preserving train slots, flamethrower & upgrade Lv!
    phase = 'playing';
    viewMode = 'exterior';
    mannedStation = 'none';
    emergencyRetreatPending = false;
    pendingNextNodeId = null;
    playerHp = cfg.playerMaxHp;
    stamina = cfg.playerMaxStamina;
    dodgeTimer = 0;
    dodgeIFrameTimer = 0;
    dodgeCooldown = 0;
    meleeCooldown = 0;
    meleeFlashTimer = 0;
    meleeSlashMesh.visible = false;
    bodyTemp = 100;
    frozenSlotsCount = 0;
    stormTimer = cfg.stormDurationSec;
    opening = openingSeconds;
    launchTimer = 0;
    spawnGraceSec = 1.5;
    scentMaskTimer = 0;
    thermalHeat = cfg.heatBaseEngine;
    thermalZone = getThermalZone(thermalHeat, cfg);
    siegeCooldown = 0;

    fadeCurtainEl.classList.remove('is-fading');
    settleModalEl.classList.add('hidden');
    interiorDockEl.classList.add('hidden');
    routeModalEl.classList.add('hidden');
    routeModalOpen = false;
    clearAllSlotGhosts();
    p3dRoot.dataset.routeOpen = 'false';
    p3dRoot.dataset.phase = 'playing';
    p3dRoot.dataset.view = 'exterior';
    p3dRoot.dataset.doorSealed = 'false';
    p3dRoot.dataset.station = 'none';

    syncTrainVisualMode();
    world.trainGroup.position.set(0, 0, 0);
    world.iceBarrierGroup.visible = true;
    world.iceBarrierGroup.scale.set(1, 1, 1);

    playerGroup.position.set(spawnX, 0, spawnZ);
    playerYaw = Math.PI * 0.85;
    playerGroup.rotation.y = playerYaw;
    hasFreshAimSinceReset = false;
    targetZoom = cfg.cameraZoomDefault;
    btnView.innerHTML = '<span>🚂 E</span>';

    // Search sites are distributed across the entire station.
    const crateLayouts = buildStationCrateContents(cur, expeditionSeed);
    for (let i = 0; i < world.crates.length; i++) {
      const c = world.crates[i];
      c.opened = false;
      c.items = [...crateLayouts[i]];
      c.initialCount = c.items.length;
      c.lidMesh.rotation.set(0, 0, 0);
      c.lidMesh.position.set(0, 0.78, 0);
      const col = i === 0 ? 0xffd54a : c.items.includes('blueprint')
        ? 0xc084fc
        : c.items.includes('melt')
          ? 0x38bdf8
          : c.items.includes('fuel')
            ? 0xf59e0b
            : c.items.includes('organ')
              ? 0xf43f5e
              : 0xa78bfa;
      c.beaconMat.color.setHex(col);
      c.beaconMat.emissive.setHex(col);
      c.beaconMat.emissiveIntensity = 1.35;
    }

    // Pack 7: Apply Engine carriage storm bonus, Difficulty enemy HP multiplier, & 4-zone enemy roster!
    const modBonus = computeCarriageModuleBonuses(carriageModules);
    const diffFx = computeDifficultyGameplayEffects(difficultySliders);
    stormTimer = cfg.stormDurationSec + modBonus.stormDurationBonusSec;
    playerHp = Math.min(modBonus.playerMaxHp, Math.max(playerHp, modBonus.playerMaxHp));
    emergencyValveUsed = false;
    forcedRiskZoneOverride = null;
    p3dRoot.dataset.valveUsed = 'false';

    const curRisk = cur.riskZone;
    const hpMul = activeEnemyProfile.beastHpMul * diffFx.enemyHpMul;

    // Apply station enemy roster & mutation stats!
    const beastHp = Math.round(cfg.beastMaxHp * hpMul);
    for (let i = 0; i < world.beasts.length; i++) {
      const b = world.beasts[i];
      const active = i < activeEnemyProfile.activeBeasts || b.id === 'beast_alpha';
      b.x = b.spawnX;
      b.z = b.spawnZ;
      b.yaw = b.spawnYaw;
      b.maxHp = b.id === 'beast_alpha' ? Math.round(beastHp * 1.5) : beastHp;
      b.hp = active ? b.maxHp : 0;
      b.state = active ? 'dormant' : 'dead';
      b.stateTimer = 0;
      b.attackCooldown = 0;
      b.chargeCooldown = 0;
      b.eyeLitAccum = 0;
      b.hitFlashSec = 0;
      b.chargeHitPlayer = false;
      b.lastStunObstacle = null;
      b.alertStage = 'unaware';
      b.suspiciousX = b.spawnX;
      b.suspiciousZ = b.spawnZ;
      b.staggerTimer = 0;
      b.evadeTimer = 0;
      b.stuckTimer = 0;
      b.shockCooldown = 0;
      b.group.visible = active;
      b.group.position.set(b.x, 0, b.z);
      b.group.rotation.y = b.yaw;
      alertEls[b.id]?.classList.add('hidden');
    }

    for (let i = 0; i < world.wolves.length; i++) {
      const w = world.wolves[i];
      const active = i < activeEnemyProfile.activeWolves || curRisk === 'red' || curRisk === 'black';
      w.x = w.spawnX;
      w.z = w.spawnZ;
      w.yaw = 0;
      w.hp = active ? Math.round(cfg.wolfMaxHp * diffFx.enemyHpMul) : 0;
      w.maxHp = Math.round(cfg.wolfMaxHp * diffFx.enemyHpMul);
      w.state = active ? 'prowl' : 'dead';
      w.attackCooldown = 0;
      w.hitFlashSec = 0;
      w.alertStage = 'unaware';
      w.suspiciousX = w.spawnX;
      w.suspiciousZ = w.spawnZ;
      w.staggerTimer = 0;
      w.evadeTimer = 0;
      w.stuckTimer = 0;
      w.group.visible = active;
      w.group.position.set(w.x, 0, w.z);
      alertEls[w.id]?.classList.add('hidden');
    }

    world.stalker.x = world.stalker.spawnX;
    world.stalker.z = world.stalker.spawnZ;
    world.stalker.yaw = Math.PI;
    const stalkerOn = activeEnemyProfile.stalkerActive || curRisk !== 'green';
    world.stalker.hp = stalkerOn ? Math.round(cfg.stalkerMaxHp * diffFx.enemyHpMul) : 0;
    world.stalker.maxHp = Math.round(cfg.stalkerMaxHp * diffFx.enemyHpMul);
    world.stalker.state = stalkerOn ? 'lurk' : 'dead';
    world.stalker.windupTimer = 0;
    world.stalker.attackCooldown = 0;
    world.stalker.warnPlayed = false;
    world.stalker.hitFlashSec = 0;
    world.stalker.alertStage = 'unaware';
    world.stalker.suspiciousX = world.stalker.spawnX;
    world.stalker.suspiciousZ = world.stalker.spawnZ;
    world.stalker.staggerTimer = 0;
    world.stalker.stuckTimer = 0;
    world.stalker.group.visible = stalkerOn;
    world.stalker.group.position.set(world.stalker.x, 0, world.stalker.z);
    alertEls.stalker_0.classList.add('hidden');

    // Pack 7 New Enemy Spawns by Risk Zone (Yellow+: Heat Parasites; Red/Black: Overload Bombers!)
    const paraCount = curRisk === 'black' ? 3 : curRisk === 'red' ? 2 : curRisk === 'yellow' ? 2 : difficultySliders.mutation >= 2 ? 1 : 0;
    const paraCoords = [
      { x: -26, z: 49 }, { x: 14, z: 64 }, { x: 27, z: 71 }, { x: -18, z: 78 },
    ];
    for (let i = 0; i < world.parasites.length; i++) {
      const p = world.parasites[i];
      const on = i < paraCount;
      p.active = on;
      p.attachedTo = 'none';
      p.roastProgressSec = 0;
      p.hp = 32;
      p.maxHp = 32;
      p.x = paraCoords[i].x;
      p.z = paraCoords[i].z;
      p.group.visible = on;
      p.group.position.set(p.x, 0, p.z);
    }

    const bomberCount = curRisk === 'black' ? 2 : curRisk === 'red' ? 1 : difficultySliders.mutation >= 3 ? 1 : 0;
    const bomberCoords = [
      { x: -24, z: 85 }, { x: 27, z: 87 },
    ];
    for (let i = 0; i < world.bombers.length; i++) {
      const bm = world.bombers[i];
      const on = i < bomberCount;
      bm.active = on;
      bm.crippled = false;
      bm.detonated = false;
      bm.hp = Math.round(115 * diffFx.enemyHpMul);
      bm.maxHp = bm.hp;
      bm.x = bomberCoords[i].x;
      bm.z = bomberCoords[i].z;
      bm.hitFlashSec = 0;
      bm.group.visible = on;
      bm.group.position.set(bm.x, 0, bm.z);
      alertEls[bm.id]?.classList.add('hidden');
    }

    for (const sw of world.swarmers) {
      sw.active = false;
      sw.staggerTimer = 0;
      sw.stuckTimer = 0;
      sw.group.visible = false;
    }
    for (const d of world.organDrops) {
      d.active = false;
      d.group.visible = false;
    }

    // Both emergency retreat and normal departure can change the current node.
    clearAllDamagePopups();
    syncStationLostPacks();
    if (!isArrivalFromPrevious) {
      // Storm passed at current stop: any remaining ground pack becomes snow-buried!
      for (const lp of lostPacks) {
        if (lp.state === 'ground') {
          lp.buried = true;
          lp.revealedBySearchlight = false;
        }
      }
    }
    syncLostPack3DMeshes();
    syncCarriageUpgradeVisuals();

    lastBackpackSig = '';
    lastDockSig = '';
    lastModulesSig = '';
    lastWarnSig = '';
    syncStationHudAttributes();
    renderBackpack();
    syncCursorAndReticle();
  };

  const distanceToTrain = () => Math.hypot(playerGroup.position.x - platform.x, playerGroup.position.z - platform.z);
  const atTrain = () => viewMode === 'interior' || isNearBoardingPoint();
  const renderRouteMap = () => {
    const canDepartNow = emergencyRetreatPending || (atTrain() && countUsableItem('melt') >= cfg.meltMaterialsRequired);
    const cur = getCurrentNode(expeditionMap);
    const selectable = getSelectableNextNodes(expeditionMap);
    const effRisk = getCurrentEffectiveRisk();
    const diffMul = computeDifficultyRewardMultiplier(difficultySliders);

    routeTitleEl.textContent = emergencyRetreatPending
      ? `🚨 緊急撤退／緊急閥：選擇下一站（保留列車與模組）`
      : canDepartNow
        ? `🗺 選擇下一站破冰發車（${cur.name} → 綠黃紅黑分區）`
        : !atTrain() ? '請返回南側列車發車' : `🗺 分區遠征路線圖（需 🔷 ${countUsableItem('melt')}/${cfg.meltMaterialsRequired} 發車 · 難度 ${diffMul.toFixed(2)}×）`;

    const nodePos = (n: RouteNode): { xPct: number; yPct: number } => ({
      xPct: 13 + (n.depth / expeditionMap.maxDepth) * 74,
      yPct: n.laneIndex === 0 ? 20 : n.laneIndex === 1 ? 50 : 80,
    });

    // Build SVG edges connecting branching DAG nodes
    const edges: string[] = [];
    for (const n of expeditionMap.nodes) {
      const p1 = nodePos(n);
      for (const tid of n.nextIds) {
        const target = expeditionMap.nodes.find((x) => x.id === tid);
        if (!target) continue;
        const p2 = nodePos(target);
        const isHot = n.status === 'current' && target.status === 'available';
        const isVisitedEdge = n.status === 'visited' && (target.status === 'visited' || target.status === 'current');
        const isRuinedEdge = n.status === 'ruined' || target.status === 'ruined';
        const stroke = isHot ? RISK_ZONE_META[target.riskZone].color : isVisitedEdge ? '#22c55e' : isRuinedEdge ? 'rgba(239,68,68,0.45)' : 'rgba(148,163,184,0.32)';
        const dash = isRuinedEdge ? 'stroke-dasharray="5 5"' : '';
        edges.push(
          `<line x1="${p1.xPct}%" y1="${p1.yPct}%" x2="${p2.xPct}%" y2="${p2.yPct}%" stroke="${stroke}" stroke-width="${isHot ? 3 : 2}" ${dash} />`,
        );
      }
    }

    routeCanvasEl.innerHTML = `<svg class="p3d-route-edges">${edges.join('')}</svg>`;

    for (const n of expeditionMap.nodes) {
      const pos = nodePos(n);
      const ind = INDUSTRY_META[n.industry];
      const w = WEATHER_META[n.weather];
      const rz = RISK_ZONE_META[n.riskZone];
      const shortBeh =
        n.riskZone === 'green'
          ? '冰封獸'
          : n.riskZone === 'yellow'
            ? '潛伏獸'
            : n.riskZone === 'red'
              ? '冰狼守屍'
              : '重甲獸';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `p3d-route-node is-${n.status} zone-${n.riskZone}`;
      btn.dataset.nodeId = n.id;
      btn.dataset.riskZone = n.riskZone;
      btn.style.left = `${pos.xPct}%`;
      btn.style.top = `${pos.yPct}%`;

      const statusTag =
        n.status === 'current'
          ? '🚂 當前'
          : n.status === 'ruined'
            ? '⛈ 廢墟'
            : n.status === 'visited'
              ? '✓ 已過'
              : n.status === 'available'
                ? canDepartNow
                  ? '▶ 發車'
                  : '🔒 待料'
                : '·';

      btn.innerHTML = `
        <div style="display:flex;align-items:center;gap:4px;"><span>${rz.badge}</span><span>${ind.icon} ${n.name}</span></div>
        <div class="p3d-route-node-tags">
          <span style="color:${rz.color};font-weight:900;">${rz.lootMul.toFixed(1)}×</span>
          <span>${shortBeh}</span>
          ${rz.exclusiveBlueprint ? '<span style="color:#d8b4fe;">📜藍圖</span>' : `<span>${w.icon}</span>`}
          <span>${statusTag}</span>
        </div>
      `;

      if (n.status === 'available' && canDepartNow) {
        btn.addEventListener('click', () => selectNextStationNode(n.id));
      } else {
        btn.disabled = true;
      }
      routeCanvasEl.appendChild(btn);
    }

    const ruinedTotal = expeditionMap.nodes.filter((n) => n.status === 'ruined').length;
    routeLegendEl.innerHTML = `
      <span>🟢綠 1.0×(冰封獸) · 🟡黃 1.4×(潛伏獸) · 🔴紅 2.0×(冰狼守屍) · ⚫黑 2.8×(重甲＋📜獨佔藍圖)</span>
      <span>${effRisk.escalated ? '⚠ 低熱能警報：周邊風險已自動 +1 級！' : `種子 #${expeditionSeed} · 已過 ${expeditionMap.stopsCleared} 站 · ⛈ 吞噬 ${ruinedTotal}`}</span>
    `;
  };

  const openRouteModal = (open: boolean) => {
    routeModalOpen = open;
    p3dRoot.dataset.routeOpen = open ? 'true' : 'false';
    if (open) {
      mouseDown = false;
      renderRouteMap();
      routeModalEl.classList.remove('hidden');
    } else {
      routeModalEl.classList.add('hidden');
    }
    syncCursorAndReticle();
  };

  const selectNextStationNode = (targetNodeId: string) => {
    const canDepart = emergencyRetreatPending || (atTrain() && countUsableItem('melt') >= cfg.meltMaterialsRequired);
    if (!canDepart) return;
    const selectable = getSelectableNextNodes(expeditionMap);
    if (!selectable.some((n) => n.id === targetNodeId)) return;

    pendingNextNodeId = targetNodeId;
    openRouteModal(false);
    settleModalEl.classList.add('hidden');

    if (emergencyRetreatPending) {
      const next = advanceToNextStation(expeditionMap, targetNodeId);
      if (next) applyCurrentStationToWorld(false);
      return;
    }

    hintUses.launch++;
    phase = 'launching';
    launchTimer = cfg.launchFadeSec;
    mouseDown = false;
    mannedStation = 'none';
    syncTrainVisualMode();
    interiorDockEl.classList.add('hidden');
    promptChipEl.classList.add('hidden');
    p3dRoot.dataset.phase = 'launching';
    playAudioAsset(iceMeltAudio);
    fadeCurtainEl.classList.add('is-fading');
    syncCursorAndReticle();
  };

  const executeEmergencyValveAction = () => {
    if (phase !== 'playing') return;
    const effRisk = getCurrentEffectiveRisk().zone;
    const res = triggerEmergencyValve(effRisk, emergencyValveUsed, backpack, cfg.safePocketSlots);
    if (!res.triggered) return;
    emergencyValveUsed = true;
    p3dRoot.dataset.valveUsed = 'true';
    lastBackpackSig = '';
    playAudioAsset(iceMeltAudio);
    spawnDamagePopup(`🚨 緊急閥啟動！銷毀 ${res.destroyedCount} 件強制逃生`, playerGroup.position.x, 2.2, playerGroup.position.z, 'weakspot');
    const nextNodes = getSelectableNextNodes(expeditionMap);
    if (nextNodes.length > 0) {
      emergencyRetreatPending = true;
      openRouteModal(true);
    } else {
      applyCurrentStationToWorld(false);
    }
  };

  const executeRespawnToRecover = () => {
    settleModalEl.classList.add('hidden');
    phase = 'playing';
    viewMode = 'exterior';
    mannedStation = 'none';
    p3dRoot.dataset.view = 'exterior';
    p3dRoot.dataset.doorSealed = 'false';
    btnView.innerHTML = '<span>🚂 E</span>';
    targetZoom = cfg.cameraZoomDefault;
    playerHp = Math.round(getPlayerMaxHpEffective() * 0.75);
    bodyTemp = 100;
    stamina = cfg.playerMaxStamina;
    spawnGraceSec = 2.0;
    playerGroup.position.set(spawnX, 0, spawnZ);
    p3dRoot.dataset.phase = 'playing';
    p3dRoot.dataset.hp = String(playerHp);
    syncTrainVisualMode();
    syncLostPack3DMeshes();
    renderBackpack();
    syncCursorAndReticle();
    spawnDamagePopup('🧊 遺落包已標記！可按 Q 過載照包暫停守屍', spawnX, 2.2, spawnZ, 'weakspot');
  };

  const executeEmergencyRetreat = () => {
    const slotDevices: Record<string, string> = {};
    for (const s of world.interiorSlots) slotDevices[s.id] = s.device;
    applyEmergencyRetreat(backpack, {
      hasFlamethrower,
      carriageUpgradeLv,
      slotDevices,
      spareRack: [...spareRack],
      reserveAmmo,
      turretReserve,
    });
    lastBackpackSig = '';
    const nextNodes = getSelectableNextNodes(expeditionMap);
    if (nextNodes.length > 0) {
      emergencyRetreatPending = true;
      settleModalEl.classList.add('hidden');
      openRouteModal(true);
    } else {
      applyCurrentStationToWorld(false);
    }
  };

  const triggerSettlement = (outcome: 'launch' | 'storm' | 'dead') => {
    if (phase === 'settled') return;
    phase = 'settled';
    mouseDown = false;
    mannedStation = 'none';
    world.searchlightSpot.intensity = 0;
    syncTrainVisualMode();
    interiorDockEl.classList.add('hidden');
    promptChipEl.classList.add('hidden');
    p3dRoot.dataset.phase = 'settled';
    p3dRoot.dataset.station = 'none';
    syncCursorAndReticle();

    const isFail = outcome !== 'launch';
    settleCardEl.classList.toggle('is-fail', isFail);
    btnRetreat.classList.toggle('hidden', !isFail);
    btnRespawnRecover.classList.toggle('hidden', outcome !== 'dead');

    if (outcome === 'launch') {
      const diffMul = computeDifficultyRewardMultiplier(difficultySliders);
      settleTitleEl.textContent = '🚂 遠征破冰通關';
      settleDetailEl.textContent = `已破冰 ${expeditionMap.stopsCleared + 1} 站 · 難度倍率 ${diffMul.toFixed(2)}× · 共享物資 ⚙${sharedSalvage} · 黑區藍圖 📜${blackBlueprints}`;
    } else if (outcome === 'dead') {
      // Pack 7 #1: Freeze non-safe-pocket backpack items into an ice Lost Pack at death site!
      const death = viewMode === 'interior' ? world.boardingPoint : playerGroup.position;
      const dropRes = dropLostPackAt(death.x, death.z, false);
      syncLostPack3DMeshes();
      settleTitleEl.textContent = '🧊 失溫倒下：背包已凝結為遺落包';
      settleDetailEl.textContent = `安全口袋保留 ${dropRes.safeKeptCount} 件物資，其餘 ${dropRes.createdPack?.items.length ?? 0} 件凝結於${viewMode === 'interior' ? '月台車門旁' : '原地'}（上限 2 包）。異獸將受殘熱吸引守屍，可回車重生展開回收！`;
    } else {
      const cargoNow = backpack.filter((x) => x !== null).length;
      settleTitleEl.textContent = '⛈ 風暴追上：緊急撤退';
      settleDetailEl.textContent = `丟棄背包 ${cargoNow} 件貨品立即轉移下一站，永久保留 5 節車廂模組與科技！`;
    }
    settleLootEl.textContent = `${totalLootCollected}`;
    settleKillsEl.textContent = `${totalKills}`;
    settleTimeEl.textContent = formatClock(runElapsedSec);
    settleModalEl.classList.remove('hidden');
  };

  const triggerIceBreakLaunch = () => {
    if (phase !== 'playing') return;
    if (!atTrain() || countUsableItem('melt') < cfg.meltMaterialsRequired) return;
    const nextNodes = getSelectableNextNodes(expeditionMap);
    if (nextNodes.length > 0) {
      // 4C: Choose next branching station on Slay-the-Spire map before departing!
      openRouteModal(true);
      return;
    }
    // Final Terminus Station -> Final Ice-Break Victory!
    hintUses.launch++;
    pendingNextNodeId = null;
    phase = 'launching';
    launchTimer = cfg.launchFadeSec;
    mouseDown = false;
    mannedStation = 'none';
    syncTrainVisualMode();
    interiorDockEl.classList.add('hidden');
    promptChipEl.classList.add('hidden');
    p3dRoot.dataset.phase = 'launching';
    playAudioAsset(iceMeltAudio);
    fadeCurtainEl.classList.add('is-fading');
    syncCursorAndReticle();
  };

  const spawnSiegeWave = () => {
    const targetCount = Math.min(world.swarmers.length, cfg.siegeSwarmerCount);
    let spawned = 0;
    for (let i = 0; i < world.swarmers.length && spawned < targetCount; i++) {
      const sw = world.swarmers[i];
      if (sw.active) continue;
      // Spawn south-west / south arc aimed right at Rear Car (`world.rearSiegeTarget`)!
      const ang = Math.PI * 0.28 + (spawned / Math.max(1, targetCount - 1)) * Math.PI * 0.56;
      const rad = 16.5 + (spawned % 3) * 1.4;
      sw.x = world.rearSiegeTarget.x + Math.cos(ang) * rad * 0.9;
      sw.z = Math.min(world.bounds.maxZ - 1.2, world.rearSiegeTarget.z + Math.sin(ang) * rad);
      sw.x = Math.max(world.bounds.minX + 1.2, Math.min(world.bounds.maxX - 1.2, sw.x));
      sw.hp = cfg.swarmerMaxHp;
      sw.maxHp = cfg.swarmerMaxHp;
      sw.attackCooldown = 0.5;
      sw.hitFlashSec = 0;
      sw.active = true;
      sw.group.visible = true;
      sw.group.position.set(sw.x, 0, sw.z);
      spawned++;
    }
    if (spawned > 0) {
      playAudioAsset(iceCrackAudio);
      siegeCooldown = 26;
    }
  };

  const handleBeastKilled = (beast: IceBeast3D) => {
    beast.state = 'dead';
    beast.hp = 0;
    beast.group.visible = false;
    alertEls[beast.id]?.classList.add('hidden');
    totalKills++;
    p3dRoot.dataset.kills = String(totalKills);
    spawnIceBurst(beast.x, 1.0, beast.z, 26, 6.8);

    const drop = world.organDrops.find((d) => !d.active);
    if (drop) {
      drop.kind = beast.id === 'beast_east' ? 'silk' : 'organ';
      drop.coreMat.emissive.setHex(drop.kind === 'silk' ? 0x38bdf8 : 0xff2a38);
      drop.active = true;
      drop.x = beast.x;
      drop.z = beast.z;
      drop.group.position.set(drop.x, 0.72, drop.z);
      drop.group.visible = true;
    }
  };

  const damagePlayer = (amount: number, indoor = false) => {
    if (phase !== 'playing' || (!indoor && opening > 0) || (viewMode === 'interior' && !indoor) || spawnGraceSec > 0 || dodgeIFrameTimer > 0) return;
    playerHp = Math.max(0, playerHp - amount);
    hitVignetteTimer = 0.34;
    hitVignetteEl.classList.add('is-hit');
    if (cfg.screenShakeEnabled) camShakeTimer = Math.max(camShakeTimer, 0.11);
    p3dRoot.dataset.hp = String(Math.round(playerHp));
    if (playerHp <= 0) {
      triggerSettlement('dead');
    }
  };

  // =========================================================================
  // Realistic Manual Combat (5A Hit Feel + 5B Head/Body Part Damage + Sound Waves + Gibs!)
  // =========================================================================
  const strikeWall = (hit: NonNullable<ReturnType<typeof wallHit>>) => {
    spawnIceBurst(hit.x, 1, hit.z, hit.crack ? 28 : 5, 5);
    if (hit.crack) {
      clearWall();
      playAudioAsset(iceCrackAudio);
    } else {
      spawnDamagePopup('瞄準橘色裂縫', hit.x, 2.6, hit.z, 'ricochet');
    }
  };

  function breach(cause: Breach) {
    if (defense.triggered.has(cause)) return;
    defense.breach(cause, world.trackZ);
    const a = defense.attackers[defense.attackers.length - 1];
    spawnSparks(a.x, 2, a.z, 24);
    playAudioAsset(iceCrackAudio);
    interiorDockEl.classList.add('hidden');
  }

  function wound(a: TrainDefense['attackers'][number], amount: number) {
    a.hp = Math.max(0, a.hp - amount);
    spawnDamagePopup('-' + amount, a.x, 3, a.z, 'normal');
    if (!a.hp) {
      spawnIceBurst(a.x, 2, a.z, 20);
      p3dRoot.dataset.kills = String(++totalKills);
    }
  }

  const aimRay = new THREE.Raycaster();
  function shootBreaker(from: THREE.Vector3, base: number, range: number) {
    if (!defense.breakerHp || Math.hypot(from.x - breakerPos.x, from.z - breakerPos.z) > range) return false;
    const { group, gland } = defenseView.breaker;
    aimRay.setFromCamera(mouseNdc, camera);
    const hit = aimRay.intersectObject(group)[0];
    if (!hit || !hasLineOfSightXZ(from.x, from.z, hit.point.x, hit.point.z,
        world.colliders.filter(c => c !== world.trainCollider || mannedStation !== 'turret'))) return false;
    const weak = hit.object === gland;
    const amount = defense.hitBreaker(base, weak);
    spawnTracer(from, hit.point);
    spawnSparks(hit.point.x, hit.point.y, hit.point.z, 8);
    spawnDamagePopup((weak ? '🔥 ' : '') + '-' + amount, breakerPos.x, 3, breakerPos.z, weak ? 'weakspot' : 'normal');
    if (!defense.breakerHp) {
      spawnIceBurst(breakerPos.x, 1, breakerPos.z, 30);
      p3dRoot.dataset.kills = String(++totalKills);
    }
    return true;
  }

  function fireInside(from: THREE.Vector3) {
    aimRay.setFromCamera(mouseNdc, camera);
    const target = new THREE.Vector3();
    if (!aimRay.ray.intersectPlane(interiorPlane, target)) return;
    const origin = playerGroup.position;
    // Project the tapped model onto the aisle, so head and foot taps both count.
    const i = defenseView.beasts.findIndex(({ group }) => group.visible && aimRay.intersectObject(group).length);
    if (i >= 0) target.copy(defenseView.beasts[i].group.position);
    const dir = target.sub(origin).setY(0).normalize();
    const range = hasFlamethrower ? cfg.flameRange : 26;
    let nearest = range;
    let victim;
    for (const a of defense.attackers) {
      const dx = a.x - origin.x, dz = a.z - origin.z;
      const along = dx * dir.x + dz * dir.z;
      if (a.hp <= 0 || along < 0 || along >= nearest || Math.abs(dx * dir.z - dz * dir.x) > 0.85 ||
          defense.blocked(origin, a, world.trackZ)) continue;
      victim = a;
      nearest = along;
    }
    if (victim) wound(victim, hasFlamethrower ? cfg.flameDamage : cfg.weakspotDamage);
    const end = origin.clone().addScaledVector(dir, nearest);
    for (const door of defense.doors) {
      if ((end.x < door.x) === (origin.x < door.x)) continue;
      const t = (door.x - origin.x) / dir.x;
      if (door.closed || Math.abs(origin.z + dir.z * t - world.trackZ) > 0.96)
        end.copy(origin).addScaledVector(dir, t);
    }
    end.y += 1;
    spawnTracer(from, end, hasFlamethrower ? 0xff7422 : 0xffef90);
  }

  const fireManualTurret = () => {
    if (phase !== 'playing' || mannedStation !== 'turret' || !getSlotWithDevice('turret')) return;
    if (turretReloadTimer > 0 || turretFireCooldown > 0) return;
    if (turretMag <= 0) {
      triggerReload();
      return;
    }

    const mult = getDeviceMultiplier('turret');
    const baseDmg = Math.round(cfg.turretDamage * mult);

    turretMag--;
    turretFireCooldown = 1 / Math.max(0.5, cfg.turretFireRatePerSec);
    turretMuzzleTimer = 0.06;
    world.turretMuzzleMesh.visible = true;
    if (cfg.screenShakeEnabled) camShakeTimer = 0.09;

    const muzzlePos = new THREE.Vector3(
      world.turretOrigin.x + Math.sin(turretYaw) * 1.4,
      world.turretOrigin.y + 0.52,
      world.turretOrigin.z + Math.cos(turretYaw) * 1.4,
    );
    emitSoundWave(world.turretOrigin.x, world.turretOrigin.z, cfg.gunshotSoundRadius * 1.15, 0xfb923c);

    if (shootBreaker(muzzlePos, baseDmg, cfg.turretRange)) return;
    const dir = new THREE.Vector3(aimPoint.x - muzzlePos.x, 0.65 - muzzlePos.y, aimPoint.z - muzzlePos.z).normalize();
    raycaster.set(muzzlePos, dir);
    raycaster.far = cfg.turretRange;

    const targets: THREE.Object3D[] = [];
    for (const b of world.beasts) {
      if (b.state !== 'dead') targets.push(b.weakspotMesh, ...b.shellMeshes);
    }
    for (const sw of world.swarmers) {
      if (sw.active) targets.push(...sw.hitMeshes);
    }
    for (const w of world.wolves) {
      if (w.state !== 'dead') targets.push(...w.hitMeshes);
    }
    if (world.stalker.state !== 'dead') targets.push(...world.stalker.hitMeshes);

    const hits = raycaster.intersectObjects(targets, false);
    const endPos = muzzlePos.clone().addScaledVector(dir, cfg.turretRange);

    const barrier = wall && wallHit(wall, muzzlePos, dir, hits[0]?.distance ?? cfg.turretRange);
    if (barrier) {
      endPos.copy(muzzlePos).addScaledVector(dir, barrier.t);
      strikeWall(barrier);
    } else if (hits.length > 0) {
      const h = hits[0];
      endPos.copy(h.point);
      const ud = h.object.userData as {
        beastId?: string;
        swarmerId?: string;
        wolfId?: string;
        stalkerId?: string;
        hitPart?: 'head' | 'weakspot' | 'body' | 'shell';
      };
      const part = ud.hitPart ?? 'body';
      if (ud.swarmerId) {
        const sw = world.swarmers.find((s) => s.id === ud.swarmerId && s.active);
        if (sw) {
          const pd = computePartDamage(baseDmg, part === 'shell' ? 'body' : part, cfg.headshotDamageMul);
          sw.hp -= pd.damage;
          sw.hitFlashSec = 0.14;
          sw.staggerTimer = cfg.hitStaggerSec;
          playAudioAsset(hitImpactAudio);
          spawnSparks(h.point.x, h.point.y, h.point.z, 6);
          spawnGibsAndDecal(h.point.x, h.point.y, h.point.z, pd.isCritical ? 4 : 2, true);
          spawnDamagePopup(part === 'head' ? `💥爆頭 -${pd.damage}` : `-${pd.damage}`, h.point.x, h.point.y + 0.6, h.point.z, 'weakspot');
          if (sw.hp <= 0) {
            sw.active = false;
            sw.group.visible = false;
            totalKills++;
            p3dRoot.dataset.kills = String(totalKills);
            spawnIceBurst(sw.x, 0.7, sw.z, 10, 4.5);
          }
        }
      } else if (ud.wolfId) {
        const w = world.wolves.find((x) => x.id === ud.wolfId && x.state !== 'dead');
        if (w) {
          const pd = computePartDamage(baseDmg, part === 'shell' ? 'body' : part, cfg.headshotDamageMul);
          w.hp -= pd.damage;
          w.hitFlashSec = 0.14;
          w.staggerTimer = cfg.hitStaggerSec;
          w.evadeTimer = 2.4;
          w.alertStage = 'hostile';
          playAudioAsset(hitImpactAudio);
          spawnSparks(h.point.x, h.point.y, h.point.z, 6);
          spawnGibsAndDecal(h.point.x, h.point.y, h.point.z, pd.isCritical ? 4 : 2, true);
          spawnDamagePopup(part === 'head' ? `💥爆頭 -${pd.damage}` : `-${pd.damage}`, h.point.x, h.point.y + 0.6, h.point.z, 'weakspot');
          if (w.hp <= 0) {
            w.state = 'dead';
            w.group.visible = false;
            alertEls[w.id]?.classList.add('hidden');
            totalKills++;
            p3dRoot.dataset.kills = String(totalKills);
            spawnIceBurst(w.x, 0.6, w.z, 10, 4.5);
          }
        }
      } else if (ud.stalkerId && world.stalker.state !== 'dead') {
        const pd = computePartDamage(baseDmg, part === 'shell' ? 'body' : part, cfg.headshotDamageMul);
        world.stalker.hp -= pd.damage;
        world.stalker.hitFlashSec = 0.14;
        world.stalker.staggerTimer = cfg.hitStaggerSec;
        world.stalker.alertStage = 'hostile';
        playAudioAsset(hitImpactAudio);
        spawnSparks(h.point.x, h.point.y, h.point.z, 7);
        spawnGibsAndDecal(h.point.x, h.point.y, h.point.z, pd.isCritical ? 5 : 2, true);
        spawnDamagePopup(part === 'head' ? `💥爆頭 -${pd.damage}` : `-${pd.damage}`, h.point.x, h.point.y + 0.7, h.point.z, 'weakspot');
        if (world.stalker.hp <= 0) {
          world.stalker.state = 'dead';
          world.stalker.group.visible = false;
          alertEls.stalker_0.classList.add('hidden');
          totalKills++;
          p3dRoot.dataset.kills = String(totalKills);
          spawnIceBurst(world.stalker.x, 1.3, world.stalker.z, 22, 6.2);
        }
      } else if (ud.beastId) {
        const b = world.beasts.find((x) => x.id === ud.beastId && x.state !== 'dead');
        if (b) {
          const isOverheat = b.state === 'stunned';
          const dealt =
            part === 'head'
              ? Math.round(baseDmg * cfg.headshotDamageMul)
              : part === 'weakspot' || isOverheat
                ? Math.round(baseDmg * (isOverheat ? cfg.beastOverheatDamageMul : 1))
                : Math.round(baseDmg * 0.45);
          b.hp -= dealt;
          b.hitFlashSec = 0.14;
          b.staggerTimer = cfg.hitStaggerSec;
          b.evadeTimer = 2.6;
          b.alertStage = 'hostile';
          playAudioAsset(hitImpactAudio);
          spawnSparks(h.point.x, h.point.y, h.point.z, 7);
          spawnGibsAndDecal(h.point.x, h.point.y, h.point.z, 3, true);
          spawnDamagePopup(part === 'head' ? `💥爆頭 -${dealt}` : `-${dealt}`, h.point.x, h.point.y + 0.7, h.point.z, 'weakspot');
          if (b.hp <= 0) handleBeastKilled(b);
        }
      }
    }

    spawnTracer(muzzlePos, endPos, 0xfb923c);
    if (turretMag === 0 && turretReserve > 0) triggerReload();
  };

  const fireWeapon = () => {
    if (phase !== 'playing' || paramsOpen || diffModalOpen || routeModalOpen) return;
    if (mannedStation === 'turret') {
      fireManualTurret();
      return;
    }
    if (mannedStation === 'searchlight') return;
    if (reloadTimer > 0 || fireCooldown > 0) return;

    // Pack 7 #1: Carrying a recovered lost pack occupies both hands -> only Pistol or Melee allowed (no Rifle/Flamethrower!)
    const carryConstraint = getCarryWeaponConstraint(carryingPack !== null);
    const isPistolMode = !carryConstraint.rifleAllowed;
    if (ammoInMag <= 0) {
      triggerReload();
      return;
    }

    const workshopWeakspotMul = computeCarriageModuleBonuses(carriageModules).weakspotDamageMul;
    const effRiskNow = getCurrentEffectiveRisk().zone;

    ammoInMag--;
    fireCooldown = (isPistolMode ? 1.55 : 1) / Math.max(0.5, cfg.fireRatePerSec);
    muzzleFlashTimer = 0.055;
    muzzleFlashMesh.visible = true;
    recoilOffset = Math.min(0.32, recoilOffset + cfg.rifleRecoilKick * (isPistolMode ? 0.65 : 1));
    if (cfg.screenShakeEnabled) camShakeTimer = 0.06;

    const muzzlePos = new THREE.Vector3();
    muzzleFlashMesh.getWorldPosition(muzzlePos);

    if (viewMode === 'interior') return fireInside(muzzlePos);
    const flame = hasFlamethrower && !isPistolMode;
    if (shootBreaker(muzzlePos, flame ? cfg.flameDamage : cfg.weakspotDamage * (isPistolMode ? 0.65 : 1),
        flame ? cfg.flameRange : isPistolMode ? 18 : 26)) return;

    const soundRadius = suppressorOn ? cfg.suppressedSoundRadius : cfg.gunshotSoundRadius;
    emitSoundWave(playerGroup.position.x, playerGroup.position.z, soundRadius, suppressorOn ? 0x38bdf8 : 0xfbbf24);

    for (const b of world.beasts) {
      if (b.state === 'dormant') {
        const d = Math.hypot(b.x - playerGroup.position.x, b.z - playerGroup.position.z);
        if (d <= soundRadius) {
          b.state = 'chase';
          b.alertStage = 'hostile';
          playAudioAsset(iceCrackAudio);
        }
      }
    }

    const dir = new THREE.Vector3(Math.sin(playerYaw), 0, Math.cos(playerYaw)).normalize();
    const playerInSafePoolNow = isPlayerInLightPool();
    // Trace from the player too, since the muzzle can extend through a nearby wall.
    const barrier = wall && wallHit(wall, playerGroup.position, dir,
      hasFlamethrower && !isPistolMode ? cfg.flameRange : isPistolMode ? 18 : 26);
    if (barrier && barrier.t <= muzzlePos.distanceTo(playerGroup.position)) {
      strikeWall(barrier);
      return;
    }

    if (hasFlamethrower && !isPistolMode) {
      spawnFlameJet(muzzlePos.x, muzzlePos.y, muzzlePos.z, dir.x, dir.z);
      const halfConeCos = Math.cos(((cfg.flameConeDeg * 0.5) * Math.PI) / 180);
      const checkCone = (tx: number, tz: number) => {
        const dx = tx - playerGroup.position.x;
        const dz = tz - playerGroup.position.z;
        const dist = Math.hypot(dx, dz);
        if (wall && !hasLineOfSightXZ(playerGroup.position.x, playerGroup.position.z, tx, tz, [wall])) return false;
        if (dist > cfg.flameRange || dist < 0.01) return false;
        return (dx / dist) * dir.x + (dz / dist) * dir.z >= halfConeCos;
      };
      let hitAnyFlame = false;
      for (const b of world.beasts) {
        if (b.state === 'dead' || !checkCone(b.x, b.z)) continue;
        hitAnyFlame = true;
        const dmg = Math.round(cfg.flameDamage * (b.state === 'stunned' ? cfg.beastOverheatDamageMul : 1));
        b.hp -= dmg;
        b.hitFlashSec = 0.14;
        b.staggerTimer = cfg.hitStaggerSec;
        if (playerInSafePoolNow) b.evadeTimer = 2.6;
        spawnIceBurst(b.x, 1.0, b.z, 6, 4.2);
        spawnGibsAndDecal(b.x, 0.9, b.z, 3, true);
        spawnDamagePopup(`🔥-${dmg}`, b.x, 1.9, b.z, 'weakspot');
        if (b.hp <= 0) handleBeastKilled(b);
      }
      for (const sw of world.swarmers) {
        if (!sw.active || !checkCone(sw.x, sw.z)) continue;
        hitAnyFlame = true;
        sw.hp -= cfg.flameDamage;
        sw.hitFlashSec = 0.12;
        sw.staggerTimer = cfg.hitStaggerSec;
        spawnGibsAndDecal(sw.x, 0.6, sw.z, 2, true);
        spawnDamagePopup(`🔥-${cfg.flameDamage}`, sw.x, 1.3, sw.z, 'weakspot');
        if (sw.hp <= 0) {
          sw.active = false;
          sw.group.visible = false;
          totalKills++;
          p3dRoot.dataset.kills = String(totalKills);
          spawnIceBurst(sw.x, 0.7, sw.z, 8, 4.5);
        }
      }
      for (const w of world.wolves) {
        if (w.state === 'dead' || !checkCone(w.x, w.z)) continue;
        hitAnyFlame = true;
        w.hp -= cfg.flameDamage;
        w.hitFlashSec = 0.12;
        w.staggerTimer = cfg.hitStaggerSec;
        if (playerInSafePoolNow) w.evadeTimer = 2.4;
        spawnGibsAndDecal(w.x, 0.6, w.z, 2, true);
        spawnDamagePopup(`🔥-${cfg.flameDamage}`, w.x, 1.2, w.z, 'weakspot');
        if (w.hp <= 0) {
          w.state = 'dead';
          w.group.visible = false;
          alertEls[w.id]?.classList.add('hidden');
          totalKills++;
          p3dRoot.dataset.kills = String(totalKills);
          spawnIceBurst(w.x, 0.6, w.z, 8, 4.5);
        }
      }
      for (const p of world.parasites) {
        if (!p.active || !checkCone(p.x, p.z)) continue;
        hitAnyFlame = true;
        p.hp -= cfg.flameDamage;
        if (p.hp <= 0) {
          p.active = false;
          p.attachedTo = 'none';
          p.group.visible = false;
          totalKills++;
          p3dRoot.dataset.kills = String(totalKills);
          spawnSparks(p.x, 0.4, p.z, 8);
        }
      }
      if (world.stalker.state !== 'dead' && checkCone(world.stalker.x, world.stalker.z)) {
        hitAnyFlame = true;
        world.stalker.hp -= cfg.flameDamage;
        world.stalker.hitFlashSec = 0.12;
        world.stalker.staggerTimer = cfg.hitStaggerSec;
        spawnGibsAndDecal(world.stalker.x, 1.3, world.stalker.z, 3, true);
        spawnDamagePopup(`🔥-${cfg.flameDamage}`, world.stalker.x, 2.2, world.stalker.z, 'weakspot');
        if (world.stalker.hp <= 0) {
          world.stalker.state = 'dead';
          world.stalker.group.visible = false;
          alertEls.stalker_0.classList.add('hidden');
          totalKills++;
          p3dRoot.dataset.kills = String(totalKills);
          spawnIceBurst(world.stalker.x, 1.3, world.stalker.z, 20, 6.0);
        }
      }
      if (barrier && hasLineOfSightXZ(playerGroup.position.x, playerGroup.position.z, barrier.x, barrier.z, world.colliders.filter(c => c !== wall))) strikeWall(barrier);
      if (hitAnyFlame) playAudioAsset(hitImpactAudio);
      if (ammoInMag === 0 && reserveAmmo > 0) triggerReload();
      return;
    }

    // Standard Rifle / Carry-Mode Pistol Raycast
    const shotBaseDmg = Math.round(cfg.weakspotDamage * (isPistolMode ? 0.65 : 1.0));
    let maxDist = isPistolMode ? 18 : 26;
    let hitWall = false;
    for (const c of world.colliders) {
      if (!c.blocksBullets) continue;
      const t = rayIntersectBoxXZ(muzzlePos.x, muzzlePos.z, dir.x, dir.z, c);
      if (t !== null && t < maxDist) {
        maxDist = t;
        hitWall = c === wall;
      }
    }

    const targets: THREE.Object3D[] = [];
    for (const b of world.beasts) {
      if (b.state !== 'dead') targets.push(b.weakspotMesh, ...b.shellMeshes);
    }
    for (const sw of world.swarmers) {
      if (sw.active) targets.push(...sw.hitMeshes);
    }
    for (const w of world.wolves) {
      if (w.state !== 'dead') targets.push(...w.hitMeshes);
    }
    for (const p of world.parasites) {
      if (p.active) targets.push(...p.hitMeshes);
    }
    for (const bm of world.bombers) {
      if (bm.active) targets.push(...bm.hitMeshes);
    }
    if (world.stalker.state !== 'dead') targets.push(...world.stalker.hitMeshes);

    let hitPoint: THREE.Vector3 | null = null;
    for (const yOff of [0, 0.38, -0.35]) {
      raycaster.set(new THREE.Vector3(muzzlePos.x, muzzlePos.y + yOff, muzzlePos.z), dir);
      raycaster.far = maxDist;
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const hit = hits[0];
        hitPoint = hit.point.clone();
        const ud = hit.object.userData as {
          beastId?: string;
          swarmerId?: string;
          wolfId?: string;
          stalkerId?: string;
          parasiteId?: string;
          bomberId?: string;
          hitPart?: 'head' | 'weakspot' | 'body' | 'shell' | 'knee';
        };
        const part = ud.hitPart ?? 'body';

        if (ud.parasiteId) {
          const para = world.parasites.find((p) => p.id === ud.parasiteId && p.active);
          if (para) {
            para.hp -= shotBaseDmg;
            playAudioAsset(hitImpactAudio);
            spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 6);
            spawnDamagePopup(`-${shotBaseDmg}`, hitPoint.x, hitPoint.y + 0.5, hitPoint.z, 'normal');
            if (para.hp <= 0) {
              para.active = false;
              para.attachedTo = 'none';
              para.group.visible = false;
              totalKills++;
              p3dRoot.dataset.kills = String(totalKills);
            }
          }
          break;
        }

        if (ud.bomberId) {
          const bm = world.bombers.find((x) => x.id === ud.bomberId && x.active);
          if (bm) {
            const bmPart = part === 'shell' ? 'body' : part;
            const res = applyBomberPartHit(bm, bmPart, shotBaseDmg, workshopWeakspotMul);
            bm.hitFlashSec = 0.14;
            playAudioAsset(hitImpactAudio);
            if (cfg.screenShakeEnabled) camShakeTimer = Math.max(camShakeTimer, 0.08);
            spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 8);
            if (res.crippledNow) {
              spawnDamagePopup(`🦵 膝蓋癱瘓! -${res.damage}`, hitPoint.x, hitPoint.y + 0.7, hitPoint.z, 'weakspot');
            } else {
              spawnDamagePopup(`-${res.damage}`, hitPoint.x, hitPoint.y + 0.7, hitPoint.z, bmPart === 'knee' ? 'weakspot' : 'normal');
            }
            if (res.detonatedNow) {
              bm.group.visible = false;
              alertEls[bm.id]?.classList.add('hidden');
              totalKills++;
              p3dRoot.dataset.kills = String(totalKills);
              const cap = computeCarriageModuleBonuses(carriageModules).thermalCap;
              const det = computeBomberDetonationThermalDelta(thermalHeat, cap, cfg.bomberHeatBurst, cfg.bomberHeatDrain);
              thermalHeat = det.finalHeat;
              spawnIceBurst(bm.x, 1.1, bm.z, 22, 7.2);
              playAudioAsset(iceCrackAudio);
              spawnDamagePopup(`💥 爆熱抽乾 -${Math.round(det.netDrain)}熱`, bm.x, 2.2, bm.z, 'weakspot');
            }
          }
          break;
        }

        if (ud.swarmerId) {
          const sw = world.swarmers.find((s) => s.id === ud.swarmerId && s.active);
          if (sw) {
            const pd = computePartDamage(shotBaseDmg, part === 'shell' || part === 'knee' ? 'body' : part, cfg.headshotDamageMul);
            sw.hp -= pd.damage;
            sw.hitFlashSec = 0.14;
            sw.staggerTimer = cfg.hitStaggerSec;
            playAudioAsset(hitImpactAudio);
            if (cfg.screenShakeEnabled) camShakeTimer = Math.max(camShakeTimer, 0.07);
            spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 6);
            spawnGibsAndDecal(hitPoint.x, hitPoint.y, hitPoint.z, pd.isCritical ? 4 : 2, true);
            spawnDamagePopup(part === 'head' ? `💥爆頭 -${pd.damage}` : `-${pd.damage}`, hitPoint.x, hitPoint.y + 0.5, hitPoint.z, 'weakspot');
            if (sw.hp <= 0) {
              sw.active = false;
              sw.group.visible = false;
              totalKills++;
              p3dRoot.dataset.kills = String(totalKills);
              spawnIceBurst(sw.x, 0.7, sw.z, 10, 4.5);
            }
          }
          break;
        }
        if (ud.wolfId) {
          const w = world.wolves.find((x) => x.id === ud.wolfId && x.state !== 'dead');
          if (w) {
            const pd = computePartDamage(shotBaseDmg, part === 'shell' || part === 'knee' ? 'body' : part, cfg.headshotDamageMul);
            w.hp -= pd.damage;
            w.hitFlashSec = 0.14;
            w.staggerTimer = cfg.hitStaggerSec;
            w.alertStage = 'hostile';
            if (playerInSafePoolNow) w.evadeTimer = 2.4;
            playAudioAsset(hitImpactAudio);
            if (cfg.screenShakeEnabled) camShakeTimer = Math.max(camShakeTimer, 0.07);
            spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 6);
            spawnGibsAndDecal(hitPoint.x, hitPoint.y, hitPoint.z, pd.isCritical ? 4 : 2, true);
            spawnDamagePopup(part === 'head' ? `💥爆頭 -${pd.damage}` : `-${pd.damage}`, hitPoint.x, hitPoint.y + 0.5, hitPoint.z, pd.isCritical ? 'weakspot' : 'normal');
            if (w.hp <= 0) {
              w.state = 'dead';
              w.group.visible = false;
              alertEls[w.id]?.classList.add('hidden');
              totalKills++;
              p3dRoot.dataset.kills = String(totalKills);
              spawnIceBurst(w.x, 0.6, w.z, 10, 4.5);
            }
          }
          break;
        }
        if (ud.stalkerId && world.stalker.state !== 'dead') {
          const pd = computePartDamage(shotBaseDmg, part === 'shell' || part === 'knee' ? 'body' : part, cfg.headshotDamageMul);
          world.stalker.hp -= pd.damage;
          world.stalker.hitFlashSec = 0.15;
          world.stalker.staggerTimer = cfg.hitStaggerSec;
          world.stalker.alertStage = 'hostile';
          playAudioAsset(hitImpactAudio);
          if (cfg.screenShakeEnabled) camShakeTimer = Math.max(camShakeTimer, 0.07);
          spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 7);
          spawnGibsAndDecal(hitPoint.x, hitPoint.y, hitPoint.z, pd.isCritical ? 5 : 2, true);
          spawnDamagePopup(part === 'head' ? `💥爆頭 -${pd.damage}` : `-${pd.damage}`, hitPoint.x, hitPoint.y + 0.7, hitPoint.z, pd.isCritical ? 'weakspot' : 'normal');
          if (world.stalker.hp <= 0) {
            world.stalker.state = 'dead';
            world.stalker.group.visible = false;
            alertEls.stalker_0.classList.add('hidden');
            totalKills++;
            p3dRoot.dataset.kills = String(totalKills);
            spawnIceBurst(world.stalker.x, 1.3, world.stalker.z, 22, 6.2);
          }
          break;
        }
        const beast = world.beasts.find((b) => b.id === ud.beastId && b.state !== 'dead');
        if (beast) {
          if (beast.state === 'dormant') {
            beast.state = 'chase';
            beast.alertStage = 'hostile';
            playAudioAsset(iceCrackAudio);
          }
          if (playerInSafePoolNow) beast.evadeTimer = 2.6;
          // Pack 7 #2: Black-Zone Heavy Armored Beast hides weakspot until Searchlight Overload exposes it!
          const weakExposed = isHeavyBeastWeakspotExposed(effRiskNow, blackWeakspotExposedTimer, beast.state === 'stunned');
          if ((part === 'weakspot' || part === 'head') && weakExposed) {
            const pd = computePartDamage(
              shotBaseDmg * workshopWeakspotMul * (beast.state === 'stunned' ? cfg.beastOverheatDamageMul : 1),
              part,
              cfg.headshotDamageMul,
            );
            beast.hp -= pd.damage;
            beast.hitFlashSec = 0.16;
            beast.staggerTimer = cfg.hitStaggerSec;
            playAudioAsset(hitImpactAudio);
            if (cfg.screenShakeEnabled) camShakeTimer = Math.max(camShakeTimer, 0.08);
            spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 8);
            spawnGibsAndDecal(hitPoint.x, hitPoint.y, hitPoint.z, 4, true);
            spawnDamagePopup(part === 'head' ? `💥爆頭 -${pd.damage}` : `🔥-${pd.damage}`, hitPoint.x, hitPoint.y + 0.6, hitPoint.z, 'weakspot');
            if (beast.hp <= 0) handleBeastKilled(beast);
          } else {
            spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 6);
            spawnDamagePopup(!weakExposed ? '🛡重甲!開過載(Q)' : '⚡0', hitPoint.x, hitPoint.y + 0.5, hitPoint.z, 'ricochet');
          }
          break;
        }
      }
    }

    if (!hitPoint && hitWall && barrier) strikeWall(barrier);
    const endPos = hitPoint ?? muzzlePos.clone().addScaledVector(dir, maxDist);
    spawnTracer(muzzlePos, endPos, suppressorOn ? 0x7dd3fc : 0xfef08a);
    if (ammoInMag === 0 && reserveAmmo > 0) triggerReload();
  };

  // =========================================================================
  // Context [E] Interaction (Loot Crate + Shared Salvage + Blueprints / Organ / Train)
  // =========================================================================
  const findNearestCrate = (): LootCrate3D | null => {
    if (viewMode !== 'exterior') return null;
    let best: LootCrate3D | null = null;
    let bestDist = Infinity;
    for (const c of world.crates) {
      if (c.opened && c.items.length === 0) continue;
      const d = Math.hypot(playerGroup.position.x - c.x, playerGroup.position.z - c.z);
      if (d <= c.interactRadius && d < bestDist && hasLineOfSightXZ(playerGroup.position.x,playerGroup.position.z,c.x,c.z,world.colliders)) {
        best = c;
        bestDist = d;
      }
    }
    return best;
  };

  const findNearestOrganDrop = (): OrganDrop3D | null => {
    if (viewMode !== 'exterior') return null;
    let best: OrganDrop3D | null = null;
    let bestDist = Infinity;
    for (const d of world.organDrops) {
      if (!d.active) continue;
      const dist = Math.hypot(playerGroup.position.x - d.x, playerGroup.position.z - d.z);
      if (dist <= 2.3 && dist < bestDist) {
        best = d;
        bestDist = dist;
      }
    }
    return best;
  };

  const findNearestLostPack = (): LostPackRecord | null => {
    if (viewMode !== 'exterior' || carryingPack !== null) return null;
    let best: LostPackRecord | null = null;
    let bestDist = Infinity;
    for (const lp of lostPacks) {
      if (lp.state !== 'ground' && lp.state !== 'thawing') continue;
      const d = Math.hypot(playerGroup.position.x - lp.x, playerGroup.position.z - lp.z);
      if (d <= 2.5 && d < bestDist) {
        best = lp;
        bestDist = d;
      }
    }
    return best;
  };

  const isNearBoardingPoint = (): boolean => {
    if (viewMode !== 'exterior') return false;
    return Math.hypot(playerGroup.position.x - world.boardingPoint.x, playerGroup.position.z - world.boardingPoint.z) <= world.boardingPoint.radius;
  };

  const isNearInteriorDoor = (): boolean => {
    if (viewMode !== 'interior') return false;
    return Math.hypot(playerGroup.position.x - world.interiorDoorPoint.x, playerGroup.position.z - world.interiorDoorPoint.z) <= world.interiorDoorPoint.radius;
  };

  const nearTurret = () => world.interiorSlots.some(s => s.device === 'turret' && defense.online(s) &&
    Math.hypot(playerGroup.position.x - s.x, playerGroup.position.z - s.z) <= 2.2);

  const handleContextInteract = (pickupOnly = false) => {
    if (phase !== 'playing' || paramsOpen || diffModalOpen || routeModalOpen) return;

    if (mannedStation !== 'none') {
      toggleMannedStation(mannedStation);
      return;
    }

    const drop = nearestDrop();
    if (drop && !findNearestLostPack() && (pickupOnly || viewMode !== 'interior' || !nearTurret())) {
      if (addItemToBackpack(drop.kind)) {
        drop.marker.removeFromParent();
        drops.splice(drops.indexOf(drop), 1);
        lastBackpackSig = '';
      } else spawnDamagePopup('🎒 ×', drop.marker.position.x, 2, drop.marker.position.z, 'ricochet');
      return;
    }

    if (pickupOnly) return;
    if (viewMode === 'interior') {
      if (nearTurret()) toggleMannedStation('turret');
      else if (isNearInteriorDoor()) {
        exitInterior();
      }
      return;
    }

    // The prompt offers thawing first, even if the drop overlaps the boarding zone.
    if (findNearestLostPack()) return;

    const organ = findNearestOrganDrop();
    if (organ) {
      if (addItemToBackpack(organ.kind)) {
        hintUses.organ++;
        organ.active = false;
        organ.group.visible = false;
        totalLootCollected++;
        spawnIceBurst(organ.x, 0.7, organ.z, 8, 3.6);
        lastBackpackSig = '';
      }
      return;
    }

    const crate = findNearestCrate();
    if (crate) {
      if (!crate.opened) {
        crate.opened = true;
        crate.lidMesh.rotation.x = -1.15;
        crate.lidMesh.position.set(0, 0.96, -0.45);
      }
      const rzMeta = RISK_ZONE_META[riskAt(crate)];
      const diffMul = computeDifficultyRewardMultiplier(difficultySliders);
      const reward = rzMeta.lootMul * diffMul + salvageFraction;
      const salvageGain = Math.floor(reward + 1e-8);
      const firstLoot = crate.items.length === crate.initialCount;
      let picked = 0;
      while (crate.items.length > 0) {
        const nextItem = crate.items[0];
        const cache = caches[getCurrentNode(expeditionMap).industry];
        if (nextItem === cache.item) {
          crate.items.shift();
          picked++;
          totalLootCollected++;
          switch (nextItem) {
            case 'ore':
              sharedSalvage += 5;
              emitSoundWave(crate.x, crate.z, 24, 0xfbbf24);
              for (const b of world.beasts) {
                if (b.state === 'dormant' && Math.hypot(b.x-crate.x, b.z-crate.z) < 24) {
                  b.state = 'chase';
                  b.alertStage = 'hostile';
                }
              }
              break;
            case 'seed':
              bodyTemp = 100;
              playerHp = Math.min(getPlayerMaxHpEffective(), playerHp + 35);
              break;
            case 'gear':
              stationUpgrades++;
              carriageUpgradeLv++;
              syncStationHudAttributes();
              break;
            case 'relic':
              sharedSalvage += 12;
              spawnSiegeWave();
              breach('relic');
              break;
          }
          spawnDamagePopup(cache.effect, crate.x, 3, crate.z, 'weakspot');
          continue;
        }
        if (nextItem === 'ammo') {
          crate.items.shift();
          reserveAmmo += cfg.ammoPackAmount;
          picked++;
          totalLootCollected++;
          spawnDamagePopup(`+${cfg.ammoPackAmount} 🔫`, crate.x, 1.35, crate.z, 'normal');
          continue;
        }
        if (nextItem === 'blueprint') {
          crate.items.shift();
          blackBlueprints++;
          sharedSalvage += Math.max(4, salvageGain * 2);
          picked++;
          totalLootCollected++;
          p3dRoot.dataset.blueprints = String(blackBlueprints);
          p3dRoot.dataset.salvage = String(sharedSalvage);
          lastModulesSig = '';
          spawnDamagePopup(`📜 黑區藍圖! +⚙${Math.max(4, salvageGain * 2)}`, crate.x, 1.6, crate.z, 'weakspot');
          continue;
        }
        if (!addItemToBackpack(nextItem)) break;
        crate.items.shift();
        picked++;
        totalLootCollected++;
      }
      if (picked > 0) {
        if (firstLoot) {
          sharedSalvage += salvageGain;
          salvageFraction = Math.max(0, reward - salvageGain);
        }
        p3dRoot.dataset.salvage = String(sharedSalvage);
        lastModulesSig = '';
        hintUses.loot++;
        spawnSparks(crate.x, 0.9, crate.z, 6);
        if (firstLoot) spawnDamagePopup(`+⚙${salvageGain} 回收`, crate.x, 1.85, crate.z, 'normal');
        lastBackpackSig = '';
      }
      if (crate.items.length === 0) {
        crate.beaconMat.emissiveIntensity = 0.06;
        crate.beaconMat.color.setHex(0x334155);
      }
      return;
    }

    if (isNearBoardingPoint()) {
      enterInterior();
    }
  };

  // =========================================================================
  // 3A + 3C + 5A Interior Dock Renderer (Hover Ghost Preview + One-Click Build + Red Missing Cost!)
  // =========================================================================
  const getSlotProgressAndLed = (slot: InteriorSlot3D): { pct: number; led: 'green' | 'amber' | 'red' } => {
    if (!defense.online(slot)) return { pct: 0, led: 'red' };
    const ev = evaluateDeviceZone(slot.device, slot.zone);
    if (slot.device === 'empty') return { pct: 0, led: 'amber' };
    if (slot.device === 'thaw') {
      const dur = cfg.thawOrganSec / ev.multiplier;
      if (thawState === 'ready') return { pct: 1, led: 'green' };
      if (thawState === 'running') return { pct: Math.min(1, thawProgressSec / dur), led: 'amber' };
      if (thawState === 'preheat') return { pct: 0.5, led: 'red' };
      return { pct: 0, led: ev.matched ? 'green' : 'amber' };
    }
    if (slot.device === 'processor') {
      const baseDur = procRecipe === 'ammo' ? cfg.processAmmoSec : procRecipe === 'fuel' ? cfg.processFuelSec : cfg.processScentSec;
      const dur = baseDur / ev.multiplier;
      if (procState === 'ready') return { pct: 1, led: 'green' };
      if (procState === 'running') return { pct: Math.min(1, procProgressSec / dur), led: 'amber' };
      return { pct: 0, led: ev.matched ? 'green' : 'amber' };
    }
    if (slot.device === 'turret') {
      const pct = turretReloadTimer > 0 ? 1 - turretReloadTimer / cfg.turretReloadSec : turretMag / cfg.turretMagSize;
      const led = turretMag === 0 && turretReserve === 0 ? 'red' : mannedStation === 'turret' ? 'amber' : 'green';
      return { pct, led };
    }
    if (slot.device === 'searchlight') {
      const active = isSearchlightActive();
      return {
        pct: active ? 1 : 0,
        led: mannedStation === 'searchlight' ? 'amber' : active ? (ev.matched ? 'green' : 'amber') : 'red',
      };
    }
    return { pct: ev.matched ? 1 : 0.4, led: ev.matched ? 'green' : 'amber' };
  };

  const renderInteriorDock = () => {
    if (viewMode !== 'interior' || interiorDockEl.classList.contains('hidden')) return;
    renderCarriageModulesPanel();
    const sel = getSlotById(selectedSlotId);
    const ev = evaluateDeviceZone(sel.device, sel.zone);
    const meta = DEVICE_META[sel.device];
    const melts = countUsableItem('melt');
    const organs = countUsableItem('organ');
    const silk = countUsableItem('silk');
    const raws = countUsableItem('raw');
    const launchReady = melts >= cfg.meltMaterialsRequired;

    btnLaunchTop.disabled = !launchReady;
    btnLaunchTop.classList.toggle('is-ready', launchReady);
    const launchSpan = btnLaunchTop.querySelector('span');
    if (launchSpan) launchSpan.textContent = launchReady ? `🚂 破冰發車!` : `🚂 發車 ${melts}/${cfg.meltMaterialsRequired}`;

    const sig = [
      sel.id,
      sel.device,
      mannedStation,
      searchlightOverloadTimer > 0,
      carriageModules.beacon,
      thawState,
      procState,
      procRecipe,
      engineRunning,
      melts,
      defense.online(sel), defense.damage.get(sel.id), sharedSalvage,
      organs, silk, frostRing, hasFlamethrower, thawInput,
      raws,
      turretMag,
      turretReserve,
      Math.round(frontHullIntegrity),
      spareRack.join(','),
      world.interiorSlots.map((s) => `${s.id}:${s.device}`).join(','),
    ].join('|');

    if (sig === lastDockSig) {
      for (const s of world.interiorSlots) {
        const ring = zoneTabsEl.querySelector<SVGCircleElement>(`[data-ring="${s.id}"]`);
        const dot = zoneTabsEl.querySelector<HTMLElement>(`[data-led="${s.id}"]`);
        if (ring && dot) {
          const st = getSlotProgressAndLed(s);
          ring.style.strokeDashoffset = String(RING_CIRC * (1 - Math.max(0, Math.min(1, st.pct))));
          dot.className = `p3d-slot-led-dot p3d-led is-${st.led}`;
        }
      }
      return;
    }
    lastDockSig = sig;
    p3dRoot.dataset.slotSelected = sel.id;
    p3dRoot.dataset.spareRack = spareRack.join(',');

    // Header stats + top Ice-Break Launch status
    dockHullEl.textContent = `🛡 ${Math.round(frontHullIntegrity)}%`;

    // =========================================================================
    // LEFT PANEL (A): Top-Down Train Floorplan (Rear=Purple | Mid=Amber | Front=Blue)
    // =========================================================================
    zoneTabsEl.innerHTML = '';
    const zoneSpecs: Array<{ zone: CarriageZone; title: string; cls: string }> = [
      { zone: 'rear', title: '後·尾廂', cls: 'is-rear' },
      { zone: 'mid', title: '中·工坊', cls: 'is-mid' },
      { zone: 'front', title: '前·車頭', cls: 'is-front' },
    ];
    for (const zSpec of zoneSpecs) {
      const box = document.createElement('div');
      box.className = `p3d-zone-box ${zSpec.cls}`;
      const slotsInZone = world.interiorSlots.filter((s) => s.zone === zSpec.zone);
      box.innerHTML = `<div class="p3d-zone-box-label"><span>${zSpec.title}</span><span>${slotsInZone.length}</span></div>`;

      for (const s of slotsInZone) {
        const sm = DEVICE_META[s.device];
        const sev = evaluateDeviceZone(s.device, s.zone);
        const st = getSlotProgressAndLed(s);
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = `p3d-slot-tab${s.id === sel.id ? ' is-selected' : ''}`;
        tab.dataset.slotId = s.id;
        tab.dataset.tipTitle = `${sm.icon} ${ZONE_LABEL[s.zone]}區·${sm.label}`;
        tab.dataset.tipDesc = sm.desc;
        const pctTag = s.device === 'empty' ? '空' : sev.badgeText.replace(/^[▲▼]\s*/, '').replace('全車覆蓋', '全車').replace('單區 ', '');
        tab.innerHTML = `
          <span data-led="${s.id}" class="p3d-slot-led-dot p3d-led is-${st.led}"></span>
          <div class="p3d-slot-ring-wrap">
            <svg viewBox="0 0 38 38">
              <circle cx="19" cy="19" r="14" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="2.4" />
              <circle data-ring="${s.id}" cx="19" cy="19" r="14" fill="none" stroke="${s.id === sel.id ? '#fbbf24' : '#38bdf8'}" stroke-width="2.8"
                stroke-dasharray="${RING_CIRC}" stroke-dashoffset="${(RING_CIRC * (1 - st.pct)).toFixed(1)}" stroke-linecap="round"
                transform="rotate(-90 19 19)" />
            </svg>
            <span class="p3d-slot-ring-icon">${sm.icon}</span>
          </div>
          <div class="p3d-slot-mini-meta">
            <span>${sm.label.slice(0, 3)}</span>
            <span class="p3d-slot-mini-pct ${sev.matched ? 'is-good' : 'is-bad'}">${pctTag}</span>
          </div>
        `;
        tab.addEventListener('click', () => {
          selectedSlotId = s.id;
          clearAllSlotGhosts();
          lastDockSig = '';
          renderInteriorDock();
        });
        box.appendChild(tab);
      }
      zoneTabsEl.appendChild(box);
    }

    // =========================================================================
    // LEFT BOTTOM (Pack 6 #1): Zero-Cost Spare Rack List (Click to zero-cost swap into selected slot!)
    // =========================================================================
    spareRackCountEl.textContent = `${spareRack.length} 件 · 0⚙`;
    spareRackListEl.innerHTML = '';
    if (spareRack.length === 0) {
      spareRackListEl.innerHTML = '<div class="p3d-spare-empty">空（可從右側將裝置 0 成本收入備用架）</div>';
    } else {
      for (const dev of spareRack) {
        const dm = DEVICE_META[dev];
        const devEv = evaluateDeviceZone(dev, sel.zone);
        const chip = document.createElement('button');
        chip.id = `p3d-spare-${dev}`;
        chip.type = 'button';
        chip.className = 'p3d-spare-chip';
        chip.dataset.spareDevice = dev;
        chip.dataset.tipTitle = `🔄 零成本切入 ${dm.icon} ${dm.label}`;
        chip.dataset.tipDesc = `免費從備用架安裝至「${ZONE_LABEL[sel.zone]}區」插槽（原裝置自動收入備用架，不拆除不損耗）。`;
        chip.innerHTML = `<span>${dm.icon} ${dm.label}</span><span class="p3d-spare-free-tag">0⚙ ${devEv.matched ? '▲' : '▼'}</span>`;
        chip.addEventListener('pointerenter', () => setSlotGhostPreview(sel.id, dev));
        chip.addEventListener('pointerleave', () => clearAllSlotGhosts());
        chip.addEventListener('click', () => setSlotDevice(sel.id, dev));
        spareRackListEl.appendChild(chip);
      }
    }

    // =========================================================================
    // RIGHT PANEL (D): Selected Device Compact Card (Icon / Name / 1-line Desc / Mats / Swap)
    // =========================================================================
    dockCardIconEl.textContent = meta.icon;
    dockSlotTitleEl.textContent = `${ZONE_LABEL[sel.zone]}·${meta.label}`;
    dockZoneBadgeEl.textContent = ev.badgeText;
    dockZoneBadgeEl.className = `p3d-zone-bonus ${ev.matched ? 'is-good' : 'is-bad'}`;
    dockCardDescEl.textContent = meta.desc;

    // Compact icon + number material/status chips (low-text!)
    const matChips: string[] = [
      `<span class="p3d-mat-chip">⚙ ${raws}</span>`,
      `<span class="p3d-mat-chip">🧬 ${organs} ❄ ${silk}</span>`,
      `<span class="p3d-mat-chip">🔷 ${melts}/${cfg.meltMaterialsRequired}</span>`,
    ];
    if (sel.device === 'turret') {
      matChips.push(`<span class="p3d-mat-chip">🔫 ${turretMag}/${turretReserve}</span>`);
    } else if (sel.device === 'searchlight') {
      matChips.push(`<span class="p3d-mat-chip">🔦 ${getSearchlightRangeEffective().toFixed(1)}m</span>`);
    }
    dockCardMatsEl.innerHTML = matChips.join('');

    dockActionsEl.innerHTML = '';
    const addHoldBtn = (
      id: string,
      label: string,
      cls: string,
      disabled: boolean,
      tipTitle: string,
      tipDesc: string,
      onConfirm: () => void,
    ) => {
      const b = document.createElement('button');
      b.id = id;
      b.type = 'button';
      b.className = `p3d-btn ${cls}`;
      b.disabled = disabled;
      b.dataset.tipTitle = tipTitle;
      b.dataset.tipDesc = tipDesc;
      b.innerHTML = `<span>${label}</span>`;
      if (id === 'p3d-act-man-turret') b.onclick = onConfirm;
      else attachHoldAction(b, () => cfg.holdConfirmMs, onConfirm);
      dockActionsEl.appendChild(b);
    };

    // Device-specific quick operation buttons (Icon + Number!)
    if (!defense.online(sel)) {
      if (defense.isolated(sel.x)) dockActionsEl.textContent = '❄ 隔離停工';
      else addHoldBtn('repair-slot', '修復 ⚙2', '', sharedSalvage < repairCost, '修復設備', '消耗 2 回收物資', () => {
        if (sharedSalvage < repairCost || !defense.damage.has(sel.id)) return;
        sharedSalvage -= repairCost;
        defense.damage.delete(sel.id);
        syncCarriageUpgradeVisuals();
        lastDockSig = '';
      });
    } else if (sel.device === 'thaw') {
      const busy = !engineRunning || thawState === 'running' || thawState === 'ready';
      addHoldBtn('p3d-act-thaw-feed', hasFlamethrower ? '🔥 已裝' : '🧬 熔核腺', 'is-accent', busy || !organs || hasFlamethrower, '熱浪噴射', ITEM_META.organ.desc, () => feedThawOrgan('organ'));
      addHoldBtn('p3d-act-thaw-silk', frostRing ? '❄ 已裝' : '❄ 織冰囊', 'is-accent', busy || !silk || frostRing, '霜脈環', ITEM_META.silk.desc, () => feedThawOrgan('silk'));
      addHoldBtn('p3d-act-thaw-preheat', thawState === 'preheat' ? '⏹ 停預熱' : '⚡ 預熱', '', !engineRunning || thawState === 'running' || thawState === 'ready', '⚡ 預熱解凍機', '預先加溫提高熱能池與保護圈半徑。', toggleThawPreheat);
      const output = thawInput === 'silk' ? '霜脈環' : '熱浪噴射';
      addHoldBtn('p3d-act-thaw-claim', thawState === 'ready' ? output : '領取', 'is-warm', thawState !== 'ready', output, ITEM_META[thawInput].desc, claimThawReward);
    } else if (sel.device === 'processor') {
      addHoldBtn('p3d-act-proc-ammo', `🔫 +36 (${raws})`, '', !engineRunning || procState !== 'idle', '⚙ 加工步槍彈藥', '長按 0.5 秒加工製造 +36 發步槍備彈。', () => startProcessor('ammo'));
      addHoldBtn('p3d-act-proc-fuel', '🛢 +1', '', !engineRunning || procState !== 'idle', '⚙ 加工高熱燃料', '長按 0.5 秒製造 1 桶可延時風暴的高熱燃料。', () => startProcessor('fuel'));
      addHoldBtn('p3d-act-proc-scent', '💨 +1', 'is-accent', !engineRunning || procState !== 'idle', '⚙ 加工氣味遮蔽', '長按 0.5 秒製造驅散冰原狼群的氣味遮蔽劑。', () => startProcessor('scent'));
      addHoldBtn('p3d-act-proc-claim', '📦 領取', 'is-warm', procState !== 'ready', '📦 領取加工成品', '領取加工完成物資至背包或彈藥庫。', claimProcessorReward);
    } else if (sel.device === 'turret') {
      addHoldBtn(
        'p3d-act-man-turret',
        `🎯 操縱 (${turretMag}/${turretReserve})`,
        'is-warm',
        false,
        '🎯 手動操縱炮塔',
        '進入雙聯裝炮塔手動瞄準射擊（1.5m 防晃死區）。',
        () => toggleMannedStation('turret'),
      );
      addHoldBtn('p3d-act-turret-load', '🔫 +18', 'is-accent', false, '🔫 裝填炮塔彈藥', '轉移 18 發備彈至炮塔彈庫。', loadTurretAmmo);
    } else if (sel.device === 'searchlight') {
      addHoldBtn(
        'p3d-act-man-light',
        mannedStation === 'searchlight' ? '⏹ 自動掃描' : '🔦 手動掃描',
        'is-warm',
        !engineRunning,
        '🔦 探照燈掃描切換',
        '平時自動掃描，點此改為手動瞄準。留意光束兩側的敵人。',
        () => toggleMannedStation('searchlight'),
      );
    }

    // Pack 6 #1: Stow installed device to Spare Rack (0 cost — replaces destructive demolish!)
    if (sel.device !== 'empty') {
      const stowBtn = document.createElement('button');
      stowBtn.id = 'p3d-btn-stow-spare';
      stowBtn.type = 'button';
      stowBtn.className = 'p3d-btn is-accent';
      stowBtn.dataset.tipTitle = '📥 收入備用架（0 成本）';
      stowBtn.dataset.tipDesc = `將「${meta.label}」卸下放入備用架，隨時 0 成本切回，無須拆除重建。`;
      stowBtn.innerHTML = '<span>📥 收進備用架 · 0⚙</span>';
      stowBtn.addEventListener('click', () => setSlotDevice(sel.id, 'empty'));
      dockActionsEl.appendChild(stowBtn);
    }

    // Pack 6 #1 + #5: Quick Swap from Spare Rack OR Build New Unowned Devices (Hover = 3D Ghost Preview!)
    const unownedBuilds: SpareDeviceType[] = (['medbay', 'heater', 'storage'] as SpareDeviceType[]).filter(
      (dev) => dev !== sel.device && !spareRack.includes(dev) && !world.interiorSlots.some((o) => o.device === dev),
    );
    const cardChoices: Array<{ dev: SpareDeviceType; fromRack: boolean }> = [
      ...spareRack.map((dev) => ({ dev, fromRack: true })),
      ...unownedBuilds.map((dev) => ({ dev, fromRack: false })),
    ];

    for (const { dev, fromRack } of cardChoices) {
      const dm = DEVICE_META[dev];
      const devEval = evaluateDeviceZone(dev, sel.zone);
      const needRaw = fromRack ? 0 : dm.rawCost;
      const missingRaw = Math.max(0, needRaw - raws);

      const b = document.createElement('button');
      b.id = `p3d-build-${dev}`;
      b.type = 'button';
      b.className = `p3d-btn ${missingRaw > 0 ? 'is-danger' : fromRack ? 'is-warm' : devEval.matched ? 'is-accent' : ''}`;
      b.disabled = missingRaw > 0;
      b.dataset.tipTitle = fromRack ? `🔄 切換 ${dm.icon} ${dm.label}` : `${dm.icon} 建造 ${dm.label}`;
      b.dataset.tipDesc =
        missingRaw > 0
          ? `材料不足！缺 ⚙ 原料 ×${missingRaw}。`
          : fromRack
            ? `從備用架 0 成本切回（原位置裝置自動進備用架）。`
            : `${dm.desc} 點擊建造（原位置裝置自動進備用架）。`;

      const costHtml =
        missingRaw > 0
          ? `<small class="p3d-cost-missing">缺⚙×${missingRaw}</small>`
          : fromRack
            ? '<small class="p3d-cost-ok">🔄 0⚙</small>'
            : needRaw > 0
              ? `<small class="p3d-cost-ok">⚙×${needRaw}</small>`
              : `<small class="p3d-cost-ok">0⚙</small>`;
      b.innerHTML = `<span class="p3d-build-btn-inner"><strong>${dm.icon} ${dm.label}</strong>${costHtml}</span>`;

      b.addEventListener('pointerenter', () => setSlotGhostPreview(sel.id, dev));
      b.addEventListener('pointerleave', () => clearAllSlotGhosts());
      b.addEventListener('click', () => {
        if (missingRaw > 0) return;
        setSlotDevice(sel.id, dev);
      });
      dockActionsEl.appendChild(b);
    }
  };

  // =========================================================================
  // 3A+5A Backpack & Triple-Encoded Warning Renderer
  // =========================================================================
  function nearestDrop() {
    const pos = playerGroup.position;
    return drops.find(d => d.view === viewMode && Math.hypot(pos.x - d.marker.position.x, pos.z - d.marker.position.z) <= 1.8 &&
      (viewMode !== 'interior' || !defense.blocked(pos, d.marker.position, world.trackZ)));
  }

  function discard() {
    const kind = backpack[selectedItem];
    if (paramsOpen || diffModalOpen || routeModalOpen) return;
    if (!kind || isSlotFrozen(selectedItem) || phase !== 'playing' || mannedStation !== 'none') return;
    const marker = defenseView.marker();
    marker.position.copy(playerGroup.position);
    marker.position.y += 0.65;
    (viewMode === 'interior' ? world.trainInteriorGroup : world.trainExteriorGroup).add(marker);
    drops.push({ marker, kind, view: viewMode });
    backpack[selectedItem] = null;
    selectedItem = -1;
    renderBackpack();
  }

  const renderBackpack = () => {
    const selected = backpack[selectedItem];
    if (!selected || isSlotFrozen(selectedItem)) selectedItem = -1;
    const sig = `${atTrain()}|${selectedItem}|${frozenSlotsCount}|${backpack.map((x) => x ?? '_').join(',')}`;
    if (sig === lastBackpackSig) return;
    lastBackpackSig = sig;

    itemActions.hidden = selectedItem < 0;
    useItem.hidden = selected !== 'fuel' && selected !== 'ammo' && selected !== 'scent';
    backpackBarEl.innerHTML = '';
    for (let i = 0; i < cfg.backpackSlots; i++) {
      const item = backpack[i];
      const safePocket = i < cfg.safePocketSlots;
      const frozen = isSlotFrozen(i);
      const meta = item ? ITEM_META[item] : null;
      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = `p3d-slot${meta ? ` ${meta.cls}` : ''}${frozen ? ' is-frozen' : ''}${safePocket ? ' is-safe-pocket' : ''}`;
      slotBtn.dataset.tipTitle = meta
        ? `${meta.icon} ${meta.name}${safePocket ? '（安全口袋·不掉落）' : frozen ? '（已凍結）' : ''}`
        : safePocket
          ? `🔒 安全口袋 #${i + 1}`
          : `背包格 #${i + 1}${frozen ? '（已凍結）' : ''}`;
      slotBtn.dataset.tipDesc = safePocket
        ? '安全口袋：死亡時絕不掉落也不會被寒氣凍結，珍貴物資優先存放於此！'
        : frozen
          ? '體溫過低凍結鎖定中，請返回車旁解凍後即可使用。'
          : meta
            ? meta.desc
            : '普通背包格：死亡時未帶回的物資會凝結成遺落包留於原地。';
      slotBtn.innerHTML = `
        <span class="p3d-slot-idx">${i + 1}</span>
        <span class="p3d-slot-icon">${meta ? meta.icon : '·'}</span>
        ${safePocket ? '<span class="p3d-safe-tag">🔒</span>' : ''}
        ${frozen ? '<span class="p3d-slot-frost">❄</span>' : ''}
      `;
      slotBtn.setAttribute('aria-pressed', String(i === selectedItem));
      slotBtn.addEventListener('click', () => {
        if (frozen || !item) return;
        tooltipEl.classList.add('hidden');
        selectedItem = i === selectedItem ? -1 : i;
        renderBackpack();
      });
      backpackBarEl.appendChild(slotBtn);
    }

    const melts = countUsableItem('melt');
    const fuels = countUsableItem('fuel');
    const scents = countUsableItem('scent');
    const ready = melts >= cfg.meltMaterialsRequired;
    meltPillEl.textContent = `🔷 ${melts}/${cfg.meltMaterialsRequired}`;
    meltPillEl.classList.toggle('is-ready', ready);
    btnLaunchExt.disabled = !ready || !atTrain();
    btnLaunchExt.classList.toggle('is-ready', ready);
    const extSpan = btnLaunchExt.querySelector('span');
    if (extSpan) extSpan.textContent = ready && !atTrain() ? '返回列車' : ready ? '🚂 破冰發車!' : `🚂 ${melts}/${cfg.meltMaterialsRequired}`;
    btnBurn.classList.toggle('is-warm', fuels > 0);
    btnScent.classList.toggle('is-accent', scents > 0);
    p3dRoot.dataset.melt = String(melts);
    p3dRoot.dataset.frozen = String(frozenSlotsCount);
  };

  const renderWarnings = () => {
    const badges: Array<{ cls: 'is-red' | 'is-amber' | 'is-cyan'; shape: string; text: string }> = [];
    const activeSwarmers = getActiveSwarmerCount();
    const chargingBeast = world.beasts.some((b) => b.state === 'charge_windup' || b.state === 'charging');
    const wolvesFlanking = world.wolves.filter((w) => w.state === 'flank').length;

    const count = defense.attackers.filter(a => a.hp > 0).length;
    if (count) badges.push({ cls: 'is-red', shape: '▲', text: `🚂 ${count} ${defense.leaking ? '🔥↓' : '❄'}` });
    const broken = [...defense.damage.values()].filter(d => d >= 100).length;
    if (broken) badges.push({ cls: 'is-amber', shape: '◆', text: `🔧 ${broken}` });
    if (defense.breakerHp) badges.push({ cls: 'is-amber', shape: '◆', text: `🦷 ${defense.breakerHp}` });
    // Red Triangle ▲
    if (activeSwarmers > 0) badges.push({ cls: 'is-red', shape: '▲', text: `⚠ ${activeSwarmers}` });
    else if (thermalZone === 'danger') badges.push({ cls: 'is-red', shape: '▲', text: `🔥 ${Math.round(thermalHeat)}` });
    if (frontHullIntegrity < 85) badges.push({ cls: 'is-red', shape: '▲', text: `🛡 ${Math.round(frontHullIntegrity)}%` });

    // Amber Diamond ◆
    if (world.stalker.state === 'pounce_windup') badges.push({ cls: 'is-amber', shape: '◆', text: `👁 ${world.stalker.windupTimer.toFixed(1)}s` });
    else if (world.stalker.state === 'rush' && world.stalker.warnPlayed) badges.push({ cls: 'is-amber', shape: '◆', text: '👁 !' });
    if (chargingBeast) badges.push({ cls: 'is-amber', shape: '◆', text: '⚡' });
    if (stormTimer <= 45) badges.push({ cls: 'is-amber', shape: '◆', text: `⛈ ${formatClock(stormTimer)}` });

    // Cyan Hexagon ⬡
    if (wolvesFlanking > 0) badges.push({ cls: 'is-cyan', shape: '⬡', text: `🐺 ${wolvesFlanking}` });
    if (frozenSlotsCount > 0) badges.push({ cls: 'is-cyan', shape: '⬡', text: `❄ ${frozenSlotsCount}` });

    const sig = badges.map((b) => `${b.cls}:${b.shape}:${b.text}`).join('|');
    if (sig === lastWarnSig) return;
    lastWarnSig = sig;
    warnTrayEl.innerHTML = badges
      .map((b) => `<div class="p3d-warn-badge ${b.cls}"><span>${b.shape}</span><span>${b.text}</span></div>`)
      .join('');
  };

  // =========================================================================
  // Clean Run Reset (Zero Residual State / Leaks across 3x Restarts!)
  // =========================================================================
  const resetRun = (customSeed?: number) => {
    defense = new TrainDefense();
    salvageFraction = 0;
    expeditionSeed = typeof customSeed === 'number' ? customSeed : ((expeditionSeed * 1664525 + 1013904223) >>> 0) % 90000 + 10000;
    expeditionMap = generateExpeditionMap(expeditionSeed);
    stationUpgrades = 0;
    carriageUpgradeLv = 1;
    pendingNextNodeId = null;
    emergencyRetreatPending = false;

    phase = 'playing';
    viewMode = 'exterior';
    mannedStation = 'none';
    selectedSlotId = 'slot_mid_1';

    playerHp = cfg.playerMaxHp;
    bodyTemp = 100;
    frozenSlotsCount = 0;
    flashlightOn = true;
    stormTimer = cfg.stormDurationSec;
    runElapsedSec = 0;
    totalLootCollected = 0;
    totalKills = 0;
    launchTimer = 0;
    hitVignetteTimer = 0;
    spawnGraceSec = 1.5;
    frontHullIntegrity = 100;

    ammoInMag = cfg.magazineSize;
    reserveAmmo = cfg.startingReserveAmmo;
    reloadTimer = 0;
    fireCooldown = 0;
    muzzleFlashTimer = 0;
    recoilOffset = 0;
    camShakeTimer = 0;
    frostRing = false;
    thawInput = 'organ';
    hasFlamethrower = false;
    gunMesh.material = gunMat;
    ammoBoxEl.classList.remove('is-flame');

    scentMaskTimer = 0;
    scentMistTick = 0;
    searchlightSweepPhase = 0;

    thawState = 'idle';
    thawProgressSec = 0;
    procState = 'idle';
    procRecipe = 'ammo';
    procProgressSec = 0;
    turretMag = cfg.turretMagSize;
    turretReserve = cfg.turretStartAmmo;
    turretReloadTimer = 0;
    turretFireCooldown = 0;
    turretMuzzleTimer = 0;
    world.turretMuzzleMesh.visible = false;
    world.turretYawGroup.rotation.y = 0;
    searchlightYaw = 0;

    spareRack = [...DEFAULT_SPARE_RACK];
    for (const s of world.interiorSlots) {
      s.device = DEFAULT_SLOT_DEVICES[s.id] ?? 'empty';
      applySlot3DVisuals(s);
    }

    engineRunning = true;
    thermalHeat = cfg.heatBaseEngine;
    thermalZone = getThermalZone(thermalHeat, cfg);
    siegeCooldown = 0;
    smokeTimer = 0;
    steamTimer = 0;

    hintUses = { loot: 0, board: 0, exit: 0, organ: 0, launch: 0 };

    backpack = Array.from({ length: cfg.backpackSlots }, () => null);
    backpack[0] = 'raw';
    lastBackpackSig = '';
    lastDockSig = '';
    lastWarnSig = '';
    keys.clear();
    mouseDown = false;
    hasFreshAimSinceReset = false;

    stopAudioAsset(iceCrackAudio);
    stopAudioAsset(iceMeltAudio);
    stopAudioAsset(hitImpactAudio);
    clearAllDamagePopups();
    clearAllSlotGhosts();

    stamina = cfg.playerMaxStamina;
    dodgeTimer = 0;
    dodgeIFrameTimer = 0;
    dodgeCooldown = 0;
    meleeCooldown = 0;
    meleeFlashTimer = 0;
    meleeSlashMesh.visible = false;
    suppressorOn = false;
    activeDecalCount = 0;

    hitVignetteEl.classList.remove('is-hit');
    frostBorderEl.style.opacity = '0';
    tooltipEl.classList.add('hidden');
    fadeCurtainEl.classList.remove('is-fading');
    settleModalEl.classList.add('hidden');
    routeModalEl.classList.add('hidden');
    routeModalOpen = false;
    interiorDockEl.classList.add('hidden');
    promptChipEl.classList.add('hidden');
    warnTrayEl.innerHTML = '';

    for (const k of Object.keys(alertEls)) alertEls[k].classList.add('hidden');
    feedBubbleEls.thaw.classList.add('hidden');
    feedBubbleEls.processor.classList.add('hidden');
    feedBubbleEls.turret.classList.add('hidden');

    flashlightSpot.intensity = cfg.flashlightIntensity;
    flashlightSpot.distance = cfg.flashlightDistance;
    muzzleFlashMesh.visible = false;

    for (const pool of [iceShardPool, sparkPool, flamePool, smokePool, scentPool, steamPool, gibPool]) {
      for (const p of pool) {
        p.life = 0;
        p.mesh.visible = false;
      }
    }
    for (const tr of tracerPool) {
      tr.life = 0;
      tr.mesh.visible = false;
    }
    for (const sr of soundRingPool) {
      sr.life = 0;
      sr.mesh.visible = false;
    }
    for (const d of decalPool) {
      d.visible = false;
    }

    btnView.innerHTML = '<span>🚂 E</span>';
    btnFlash.classList.add('is-warm');
    btnFlash.innerHTML = '<span>🔦 F</span>';
    btnSuppressor.classList.remove('is-accent');
    btnSuppressor.innerHTML = '<span>🔊 T</span>';
    btnEngine.classList.remove('is-danger');
    btnEngine.innerHTML = '<span>🔥K</span>';

    thermalHeat = 28;
    expeditionPacks = [];
    searchlightOverloadTimer = 0;
    searchlightOverloadCooldown = 0;
    blackWeakspotExposedTimer = 0;
    emergencyValveUsed = false;
    forcedRiskZoneOverride = null;
    carriageModules = createInitialCarriageModules();
    sharedSalvage = 6;
    blackBlueprints = 0;
    difficultySliders = createDefaultDifficultySliders();
    lastModulesSig = '';
    syncDockTab('modules');

    p3dRoot.dataset.flashlight = 'on';
    p3dRoot.dataset.kills = '0';
    p3dRoot.dataset.hp = String(cfg.playerMaxHp);
    p3dRoot.dataset.stamina = String(cfg.playerMaxStamina);
    p3dRoot.dataset.suppressor = 'off';
    p3dRoot.dataset.dodge = '0';
    p3dRoot.dataset.gibs = '0';
    p3dRoot.dataset.decals = '0';
    p3dRoot.dataset.feedBubbles = '0';
    p3dRoot.dataset.temp = '100';
    p3dRoot.dataset.frozen = '0';
    p3dRoot.dataset.doorSealed = 'false';
    p3dRoot.dataset.spareRack = spareRack.join(',');
    p3dRoot.dataset.poolRadius = String(getEffectiveLightPoolRadius());
    p3dRoot.dataset.searchlight = isSearchlightActive() ? 'auto' : 'off';
    p3dRoot.dataset.stalker = 'lurk';
    p3dRoot.dataset.wolvesFlee = '0';
    p3dRoot.dataset.scent = '0';
    p3dRoot.dataset.heat = String(Math.round(thermalHeat));
    p3dRoot.dataset.heatZone = thermalZone;
    p3dRoot.dataset.siege = '0';
    p3dRoot.dataset.flame = 'false';
    p3dRoot.dataset.engine = 'on';
    p3dRoot.dataset.frontHull = '100';
    p3dRoot.dataset.overload = '0';
    p3dRoot.dataset.salvage = String(sharedSalvage);
    p3dRoot.dataset.blueprints = '0';
    p3dRoot.dataset.diffMul = '1.00';
    p3dRoot.dataset.valveUsed = 'false';

    applyCurrentStationToWorld(true);
  };

  // =========================================================================
  // Apply Config Live + Console API (`window.snowTrain`)
  // =========================================================================
  const syncAntiHugPerimeterGeometry = () => {
    const pad = Math.max(0.6, cfg.antiHugMeters);
    const tc = world.trainCollider;
    const posAttr = world.antiHugPerimeter.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, tc.minX - pad, 0.045, tc.minZ - pad);
    posAttr.setXYZ(1, tc.maxX + pad, 0.045, tc.minZ - pad);
    posAttr.setXYZ(2, tc.maxX + pad, 0.045, tc.maxZ + pad);
    posAttr.setXYZ(3, tc.minX - pad, 0.045, tc.maxZ + pad);
    posAttr.needsUpdate = true;
  };

  const applyConfigLive = () => {
    const curNode = getCurrentNode(expeditionMap);
    const wMeta = WEATHER_META[curNode.weather];
    const diffFx = computeDifficultyGameplayEffects(difficultySliders);
    (scene.fog as THREE.FogExp2).density = cfg.fogDensity * wMeta.fogMul * diffFx.fogDensityMul;
    world.hemiLight.intensity = cfg.ambientIntensity;
    world.dirLight.intensity = cfg.dirLightIntensity;
    world.dirLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
    if (world.dirLight.shadow.map) {
      world.dirLight.shadow.map.dispose();
      world.dirLight.shadow.map = null;
    }
    for (const pt of world.trainLights) {
      pt.intensity = cfg.lightIntensity;
      pt.distance = cfg.lightPoolRadius * 1.9;
    }
    world.snowPoints.visible = cfg.snowEnabled;
    flashlightSpot.intensity = flashlightOn ? cfg.flashlightIntensity : 0;
    flashlightSpot.angle = (cfg.flashlightAngleDeg * Math.PI) / 180;
    flashlightSpot.penumbra = cfg.flashlightPenumbra;
    flashlightSpot.distance = cfg.flashlightDistance;
    stealthLight.intensity = cfg.stealthLightIntensity;
    stealthLight.distance = cfg.stealthLightRadius;
    statsHudEl.style.display = cfg.showStatsHud ? 'inline-flex' : 'none';
    syncAntiHugPerimeterGeometry();
  };

  const renderParamsModal = () => {
    paramsBodyEl.innerHTML = '';
    for (const row of SNOW_TRAIN_PARAM_ROWS) {
      const val = cfg[row.key];
      const div = document.createElement('div');
      div.className = 'p3d-param-row';
      let ctrlHtml = '';
      if (row.kind === 'boolean') {
        ctrlHtml = `<input type="checkbox" data-key="${row.key}" ${val ? 'checked' : ''} />`;
      } else if (row.kind === 'select' && row.options) {
        ctrlHtml = `<select data-key="${row.key}">${row.options
          .map((opt) => `<option value="${opt}" ${opt === val ? 'selected' : ''}>${opt}</option>`)
          .join('')}</select>`;
      } else {
        ctrlHtml = `<input type="number" data-key="${row.key}" value="${val}" min="${row.min ?? ''}" max="${row.max ?? ''}" step="${row.step ?? 'any'}" />`;
      }
      div.innerHTML = `
        <div class="p3d-param-info">
          <strong>${row.label}</strong>
          <small>${row.note}</small>
        </div>
        <div class="p3d-param-ctrl">${ctrlHtml}<span style="font-size:10px;color:#94a3b8;">${row.unit}</span></div>
      `;
      paramsBodyEl.appendChild(div);
    }
  };

  const openParamsModal = (open: boolean) => {
    paramsOpen = open;
    if (open) {
      mouseDown = false;
      renderParamsModal();
      paramsModalEl.classList.remove('hidden');
    } else {
      paramsModalEl.classList.add('hidden');
    }
    syncCursorAndReticle();
  };

  const getExportableState = () => ({
    version: '3D-v11',
    field: { bounds:world.bounds, opening, stormTimer, activeCaches:guide.active, atTrain:atTrain(),
      band:band(playerGroup.position), loot:world.crates.map(c=>c.items.length), beacon:distanceToTrain(),
      beasts:world.beasts.map(b=>({x:b.x,z:b.z,state:b.state})), soundWaves:soundRingPool.filter(s=>s.life>0).length },
    drops: drops.map(d => ({ view: d.view, kind: d.kind, x: d.marker.position.x, z: d.marker.position.z })),
    defense: { doors: defense.doors, attackers: defense.attackers, breakerHp: defense.breakerHp, damage: Object.fromEntries(defense.damage) },
    components: { frostRing, hasFlamethrower },
    thawState, thawInput,
    iceWall: wall ? { ...wall } : null,
    player: { x: playerGroup.position.x, z: playerGroup.position.z },
    phase,
    viewMode,
    mannedStation,
    selectedSlotId,
    station: getCurrentNode(expeditionMap),
    riskZone: getCurrentEffectiveRisk(),
    carriageModules: { ...carriageModules },
    sharedSalvage,
    blackBlueprints,
    difficultySliders: { ...difficultySliders },
    difficultyRewardMul: computeDifficultyRewardMultiplier(difficultySliders),
    lostPacks: lostPacks.map((lp) => ({
      id: lp.id,
      stationId: lp.stationId,
      x: Number(lp.x.toFixed(2)),
      z: Number(lp.z.toFixed(2)),
      items: [...lp.items],
      state: lp.state,
      buried: lp.buried,
      overloadPauseSec: Number(lp.overloadPauseSec.toFixed(1)),
    })),
    carryingPack: carryingPack?.id ?? null,
    searchlightOverloadSec: Number(searchlightOverloadTimer.toFixed(1)),
    searchlightCooldownSec: Number(searchlightOverloadCooldown.toFixed(1)),
    emergencyValveUsed,
    carriageUpgradeLv,
    stopsCleared: expeditionMap.stopsCleared,
    hp: Math.round(playerHp),
    maxHp: getPlayerMaxHpEffective(),
    stamina: Math.round(stamina),
    suppressorOn,
    spareRack: [...spareRack],
    antiHugMeters: cfg.antiHugMeters,
    poolRadius: getEffectiveLightPoolRadius(),
    searchlightActive: isSearchlightActive(),
    doorSealed: viewMode === 'interior',
    temp: Math.round(bodyTemp),
    frozenSlotsCount,
    flashlightOn,
    stalkerState: world.stalker.state,
    wolves: world.wolves.map((w) => ({ id: w.id, state: w.state, hp: w.hp, alert: w.alertStage })),
    parasitesActive: world.parasites.filter((p) => p.active).length,
    bombersActive: world.bombers.filter((bm) => bm.active).length,
    scentMaskTimer: Number(scentMaskTimer.toFixed(1)),
    thermalHeat: Number(thermalHeat.toFixed(1)),
    thermalZone,
    activeSwarmers: getActiveSwarmerCount(),
    frontHullIntegrity: Math.round(frontHullIntegrity),
    config: { ...cfg },
  });

  // Expose live inspection & tuning handle on window.snowTrain
  (window as unknown as Record<string, unknown>).snowTrain = {
    get config() {
      return cfg;
    },
    set(partial: Partial<SnowTrainConfig>) {
      cfg = { ...cfg, ...partial };
      applyConfigLive();
      return cfg;
    },
    reset: (seed?: number) => resetRun(seed),
    enterInterior,
    exitInterior,
    toggleStation: toggleMannedStation,
    setSlotDevice,
    previewSlotGhost: setSlotGhostPreview,
    toggleSuppressor,
    triggerDodgeRoll,
    performMeleeAttack,
    triggerSearchlightOverload,
    openDiffModal,
    executeEmergencyValve: executeEmergencyValveAction,
    giveItem: (kind: LootItemKind) => {
      if (kind === 'ammo') {
        reserveAmmo += cfg.ammoPackAmount;
      } else {
        addItemToBackpack(kind);
      }
      lastBackpackSig = '';
      lastDockSig = '';
      renderBackpack();
      renderInteriorDock();
    },
    openRouteMap: (open = true) => openRouteModal(open),
    selectNextStation: selectNextStationNode,
    triggerEmergencyRetreat: executeEmergencyRetreat,
    getExpeditionMap: () => expeditionMap,
    getState: getExportableState,
  };

  // =========================================================================
  // Event Listeners (Keyboard, Mouse, Hold Buttons)
  // =========================================================================
  const updateAimFromMouse = (clientX: number, clientY: number) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    mouseNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouseNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    reticleEl.style.left = `${clientX}px`;
    reticleEl.style.top = `${clientY}px`;
  };

  const onPointerMove = (e: PointerEvent) => {
    mouseInside = true;
    hasFreshAimSinceReset = true;
    updateAimFromMouse(e.clientX, e.clientY);
    syncCursorAndReticle();
  };
  const onPointerLeave = () => {
    mouseInside = false;
    mouseDown = false;
    syncCursorAndReticle();
  };
  const onPointerDown = (e: PointerEvent) => {
    if (guide.visible || phase !== 'playing' || paramsOpen || routeModalOpen || diffModalOpen) return;
    if ((e.target as HTMLElement)?.closest('button, .p3d-topbar-right, .p3d-top-left, .p3d-bottom-hud, .p3d-interior-dock, .p3d-prompt-chip, #p3d-turret-resupply, .p3d-modal, #p3d-tweakpane')) {
      return;
    }
    if (e.button === 2 && mannedStation === 'none') {
      hasFreshAimSinceReset = true;
      updateAimFromMouse(e.clientX, e.clientY);
      performMeleeAttack();
      return;
    }
    if (e.button !== 0) return;
    hasFreshAimSinceReset = true;
    updateAimFromMouse(e.clientX, e.clientY);
    mouseDown = true;
    fireWeapon();
  };
  const onPointerUp = (e: PointerEvent) => {
    if (e.button === 0) mouseDown = false;
  };
  const onContextMenu = (e: MouseEvent) => {
    if (phase === 'playing' && !paramsOpen && !routeModalOpen && !diffModalOpen) {
      e.preventDefault();
    }
  };
  const onWheel = (e: WheelEvent) => {
    if (paramsOpen || routeModalOpen || diffModalOpen || phase !== 'playing') return;
    e.preventDefault();
    targetZoom = Math.max(cfg.cameraZoomMin, Math.min(cfg.cameraZoomMax, targetZoom + (e.deltaY > 0 ? -0.08 : 0.08)));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (guide.visible) {
      if (!e.repeat && (code === 'Escape' || code === 'KeyN')) guide.toggle(false);
      return;
    }
    if (code === 'KeyN' && !e.repeat && viewMode === 'exterior' && phase === 'playing' && !paramsOpen && !routeModalOpen && !diffModalOpen) {
      guide.toggle(true);
      mouseDown = false;
      return;
    }
    if (code === 'Escape') {
      if (p3dRoot.classList.contains('more-open')) more.click();
      if (!interiorDockEl.classList.contains('hidden') && !paramsOpen && !diffModalOpen && !routeModalOpen) {
        panel.click();
        return;
      }
      if (paramsOpen) {
        openParamsModal(false);
        return;
      }
      if (diffModalOpen) {
        openDiffModal(false);
        return;
      }
      if (routeModalOpen) {
        openRouteModal(false);
        return;
      }
      if (mannedStation !== 'none') {
        toggleMannedStation(mannedStation);
        return;
      }
      return;
    }
    if (code === 'KeyM' && !e.repeat && !paramsOpen && !diffModalOpen && phase === 'playing') {
      openRouteModal(!routeModalOpen);
      return;
    }
    if (paramsOpen || routeModalOpen || diffModalOpen) return;
    if (code === 'Tab' && phase === 'playing') {
      e.preventDefault();
      if (viewMode === 'interior') exitInterior();
      else if (isNearBoardingPoint()) enterInterior();
      return;
    }
    if (code === 'Space' && phase === 'playing') {
      e.preventDefault();
      if (!e.repeat) triggerDodgeRoll();
      return;
    }
    if (e.repeat) return;
    keys.add(code);
    if (phase !== 'playing') return;
    if (code === 'KeyX') discard();
    else if (code === 'KeyF') toggleFlashlight();
    else if (code === 'KeyT') toggleSuppressor();
    else if (code === 'KeyC') performMeleeAttack();
    else if (code === 'KeyE') handleContextInteract();
    else if (code === 'KeyG' && !pickup.hidden) handleContextInteract(true);
    else if (code === 'KeyR') triggerReload();
    else if (code === 'KeyB') burnFuelToExtend();
    else if (code === 'KeyV') activateScentMask();
    else if (code === 'KeyQ') triggerSearchlightOverload();
    else if (code === 'KeyK') toggleEngineCutoff();
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };

  const onResize = () => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const asp = Math.max(0.5, w / h);
    camera.left = -frustumHalfHeight * asp;
    camera.right = frustumHalfHeight * asp;
    camera.top = frustumHalfHeight;
    camera.bottom = -frustumHalfHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    bloom.resize();
  };

  canvasHost.addEventListener('pointermove', onPointerMove);
  canvasHost.addEventListener('pointerleave', onPointerLeave);
  canvasHost.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  canvasHost.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', onResize);

  // Topbar & Dock buttons
  btnRoute.addEventListener('click', () => openRouteModal(!routeModalOpen));
  routeCloseBtn.addEventListener('click', () => openRouteModal(false));
  routeOpenDiffBtn.addEventListener('click', () => {
    openRouteModal(false);
    openDiffModal(true);
  });
  routeNewSeedBtn.addEventListener('click', () => resetRun());
  btnDiff.addEventListener('click', () => openDiffModal(!diffModalOpen));
  diffCloseBtn.addEventListener('click', () => openDiffModal(false));
  diffResetBtn.addEventListener('click', () => {
    difficultySliders = createDefaultDifficultySliders();
    renderDifficultyModal();
    applyConfigLive();
  });
  diffApplyBtn.addEventListener('click', () => openDiffModal(false));
  btnOverload.addEventListener('click', triggerSearchlightOverload);
  btnValve.addEventListener('click', executeEmergencyValveAction);
  tabModulesBtn.addEventListener('click', () => {
    syncDockTab('modules');
    lastModulesSig = '';
    renderCarriageModulesPanel();
  });
  tabSlotsBtn.addEventListener('click', () => {
    syncDockTab('slots');
    lastDockSig = '';
    renderInteriorDock();
  });
  rootEl.querySelector('#discard')!.addEventListener('click', discard);
  pickup.onclick = () => handleContextInteract(true);
  useItem.onclick = () => {
    const item = backpack[selectedItem];
    if (item === 'fuel') burnFuelToExtend();
    else if (item === 'ammo') unpackAmmoPack();
    else if (item === 'scent') activateScentMask();
    selectedItem = -1;
    renderBackpack();
  };
  more.onclick = () => more.setAttribute('aria-expanded', String(p3dRoot.classList.toggle('more-open')));
  rootEl.querySelector('.p3d-topbar-right')!.addEventListener('click', () => {
    if (p3dRoot.classList.contains('more-open')) more.click();
    tooltipEl.classList.add('hidden');
  });
  panel.onclick = () => {
    interiorDockEl.classList.toggle('hidden');
    lastDockSig = '';
    renderInteriorDock();
  };
  const gateButtons = defense.doors.map((_, i) => {
    const b = document.createElement('button');
    b.className = 'p3d-btn';
    b.dataset.tipTitle = (i ? '前' : '後') + '氣閘門';
    b.dataset.tipDesc = '關門隔離會停機降溫。門毀後需 2 回收物資修復。';
    b.onclick = () => {
      sharedSalvage = defense.operate(i, sharedSalvage);
      syncCarriageUpgradeVisuals();
      lastDockSig = '';
    };
    airlocks.appendChild(b);
    return b;
  });
  btnView.addEventListener('click', () => {
    if (viewMode === 'interior') exitInterior();
    else enterInterior();
  });
  btnExitTrain.addEventListener('click', exitInterior);
  attachHoldAction(btnLaunchTop, () => cfg.holdConfirmMs, triggerIceBreakLaunch);
  attachHoldAction(btnLaunchExt, () => cfg.holdConfirmMs, triggerIceBreakLaunch);
  btnFlash.addEventListener('click', toggleFlashlight);
  btnSuppressor.addEventListener('click', toggleSuppressor);
  btnBurn.addEventListener('click', burnFuelToExtend);
  btnScent.addEventListener('click', activateScentMask);
  attachHoldAction(btnEngine, () => cfg.holdConfirmMs, toggleEngineCutoff);
  attachHoldAction(ammoBoxEl.querySelector<HTMLButtonElement>('#p3d-turret-resupply')!, () => cfg.holdConfirmMs, loadTurretAmmo);
  // Resolve ordinary taps on release. A hold that just deposited a pack must
  // never trigger the boarding action underneath it.
  promptChipEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    thawTap = findNearestLostPack() !== null;
    if (!thawTap) return;
    thawPointerId = e.pointerId;
    promptChipEl.setPointerCapture(e.pointerId);
  });
  promptChipEl.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === thawPointerId) thawPointerId = null;
  });
  promptChipEl.addEventListener('click', (e) => {
    if (e.detail === 0 || !thawTap) handleContextInteract();
  });
  btnRespawnRecover.addEventListener('click', executeRespawnToRecover);
  btnRetreat.addEventListener('click', executeEmergencyRetreat);
  btnRestart.addEventListener('click', () => resetRun());

  // Pack 7 Fix #0: Lazy-load vendored Tweakpane Debug Panel ONLY when `?debug=1` is present!
  // Zero import / zero network / zero chunk execution in production builds without `?debug=1`.
  let debugPanelHandle: { dispose: () => void; refresh: () => void } | null = null;
  if (new URLSearchParams(window.location.search).get('debug') === '1') {
    import('./debugPanel.ts')
      .then(({ mountDebugTweakpane }) =>
        mountDebugTweakpane(p3dRoot, {
          cfg,
          getLiveTrainState: () => ({ thermalHeat, engineRunning }),
          setLiveTrainState: (patch) => {
            if (typeof patch.thermalHeat === 'number') thermalHeat = patch.thermalHeat;
            if (typeof patch.engineRunning === 'boolean' && patch.engineRunning !== engineRunning) {
              toggleEngineCutoff();
            }
          },
          applyLiveConfig: applyConfigLive,
          exportState: getExportableState,
          triggerDebugAction: (action) => {
            if (action === 'drop_pack') {
              // Ensure loose cargo exists & drop frozen pack in clear view + gather beasts/wolves to guard!
              backpack[2] = 'melt';
              backpack[3] = 'raw';
              backpack[4] = 'organ';
              const px = -2.2;
              const pz = 4.6;
              dropLostPackAt(px, pz, false);
              // Bring a beast & wolves near the pack to clearly demonstrate residual-heat corpse guarding!
              if (world.beasts[0]) {
                world.beasts[0].state = 'chase';
                world.beasts[0].alertStage = 'hostile';
                world.beasts[0].x = px - 2.2;
                world.beasts[0].z = pz + 1.2;
                world.beasts[0].group.visible = true;
              }
              if (world.wolves[0]) {
                world.wolves[0].state = 'flank';
                world.wolves[0].alertStage = 'hostile';
                world.wolves[0].x = px + 2.1;
                world.wolves[0].z = pz + 1.0;
                world.wolves[0].group.visible = true;
              }
              syncLostPack3DMeshes();
              renderBackpack();
            } else if (action === 'overload_light') {
              triggerSearchlightOverload();
            } else if (action === 'low_heat') {
              thermalHeat = 12;
            } else if (action === 'black_zone') {
              forcedRiskZoneOverride = 'black';
              // Activate parasites & bombers in clear view
              for (let i = 0; i < 2; i++) {
                const p = world.parasites[i];
                if (p) {
                  p.active = true;
                  p.attachedTo = 'none';
                  p.x = -5 + i * 5;
                  p.z = 7.5;
                  p.group.visible = true;
                }
              }
              if (world.bombers[0]) {
                world.bombers[0].active = true;
                world.bombers[0].x = 2.5;
                world.bombers[0].z = 8.5;
                world.bombers[0].group.visible = true;
              }
            } else if (action === 'give_salvage') {
              sharedSalvage += 20;
              p3dRoot.dataset.salvage = String(sharedSalvage);
              lastModulesSig = '';
              renderCarriageModulesPanel();
            }
          },
        }),
      )
      .then((handle) => {
        debugPanelHandle = handle;
        p3dRoot.dataset.debug = 'on';
      })
      .catch(() => {});
  }

  btnParams.addEventListener('click', () => openParamsModal(!paramsOpen));
  paramsCloseBtn.addEventListener('click', () => openParamsModal(false));
  paramsResetBtn.addEventListener('click', () => {
    cfg = cloneSnowTrainConfig(DEFAULT_SNOW_TRAIN_CONFIG);
    applyConfigLive();
    renderParamsModal();
  });
  paramsApplyBtn.addEventListener('click', () => {
    const inputs = paramsBodyEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]');
    const next = { ...cfg };
    inputs.forEach((inp) => {
      const k = inp.dataset.key as keyof SnowTrainConfig;
      if (inp instanceof HTMLInputElement && inp.type === 'checkbox') {
        (next[k] as unknown) = inp.checked;
      } else if (k === 'shadowMapSize') {
        next.shadowMapSize = Number(inp.value) as ShadowMapSizeOption;
      } else {
        const num = Number(inp.value);
        if (Number.isFinite(num)) (next[k] as unknown) = num;
      }
    });
    cfg = next;
    applyConfigLive();
    openParamsModal(false);
  });

  // =========================================================================
  // Main 60 FPS Simulation & Render Loop
  // =========================================================================
  const clock = new THREE.Clock();
  const camTarget = new THREE.Vector3(spawnX, 0.8, spawnZ);
  let fpsAccum = 0;
  let fpsFrames = 0;
  let sceneObjectCount = 0;
  scene.traverse(() => {
    sceneObjectCount++;
  });
  objValEl.textContent = String(sceneObjectCount);
  p3dRoot.dataset.objects = String(sceneObjectCount);

  resetRun();

  const updateParticlePool = (pool: ParticleVisual[], dt: number) => {
    for (const p of pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.06, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.rotSpd * dt;
      p.mesh.rotation.y += p.rotSpd * 0.7 * dt;
      const t = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(p.scaleStart + (p.scaleEnd - p.scaleStart) * t);
    }
  };

  const projectToScreen = (wx: number, wy: number, wz: number): { x: number; y: number; visible: boolean } => {
    tempVec3.set(wx, wy, wz).project(camera);
    const visible = tempVec3.z >= -1 && tempVec3.z <= 1;
    return {
      x: (tempVec3.x * 0.5 + 0.5) * window.innerWidth,
      y: (-tempVec3.y * 0.5 + 0.5) * window.innerHeight,
      visible,
    };
  };

  // Keep the renderer from processing the train's numerous local lights in distant sectors.
  const trainLights = [...world.trainLights, ...world.interiorLights, world.searchlightSpot];
  const animate = () => {
    requestAnimationFrame(animate);
    const elapsed = clock.getDelta();
    const dt = Math.min(0.05, elapsed);
    const nowSec = clock.elapsedTime;

    fpsAccum += elapsed;
    fpsFrames++;
    if (fpsAccum >= 0.45) {
      const fps = Math.round(fpsFrames / fpsAccum);
      fpsValEl.textContent = String(fps);
      triValEl.textContent = String(renderer.info.render.triangles);
      p3dRoot.dataset.fps = String(fps);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    if (hitVignetteTimer > 0) {
      hitVignetteTimer = Math.max(0, hitVignetteTimer - dt);
      if (hitVignetteTimer <= 0) hitVignetteEl.classList.remove('is-hit');
    }
    if (muzzleFlashTimer > 0) {
      muzzleFlashTimer -= dt;
      if (muzzleFlashTimer <= 0) muzzleFlashMesh.visible = false;
    }
    if (turretMuzzleTimer > 0) {
      turretMuzzleTimer -= dt;
      if (turretMuzzleTimer <= 0) world.turretMuzzleMesh.visible = false;
    }
    if (meleeFlashTimer > 0) {
      meleeFlashTimer -= dt;
      meleeSlashMat.opacity = Math.max(0, (meleeFlashTimer / 0.14) * 0.85);
      if (meleeFlashTimer <= 0) meleeSlashMesh.visible = false;
    }
    if (recoilOffset > 0) {
      recoilOffset = Math.max(0, recoilOffset - dt * 1.8);
      gunGroup.position.z = 0.24 - recoilOffset;
    }
    if (camShakeTimer > 0) camShakeTimer = Math.max(0, camShakeTimer - dt);
    if (spawnGraceSec > 0) spawnGraceSec = Math.max(0, spawnGraceSec - dt);
    if (dodgeCooldown > 0) dodgeCooldown = Math.max(0, dodgeCooldown - dt);
    if (dodgeIFrameTimer > 0) dodgeIFrameTimer = Math.max(0, dodgeIFrameTimer - dt);
    if (meleeCooldown > 0) meleeCooldown = Math.max(0, meleeCooldown - dt);

    // 1. Playing Phase Simulation
    if (phase === 'playing' && !paramsOpen && !routeModalOpen && !diffModalOpen && !guide.visible) {
      const modBonus = computeCarriageModuleBonuses(carriageModules);
      const diffFx = computeDifficultyGameplayEffects(difficultySliders);
      const effRiskInfo = getCurrentEffectiveRisk();
      const effRiskZone = effRiskInfo.zone;
      const riskMeta = RISK_ZONE_META[effRiskZone];

      opening = Math.max(0, opening - dt);
      runElapsedSec += dt;
      btnView.disabled = !atTrain();
      stormTimer = Math.max(0, stormTimer - dt * diffFx.stormCountdownSpeedMul);
      if (stormTimer <= 0) {
        triggerSettlement('storm');
      }

      if (searchlightOverloadTimer > 0) searchlightOverloadTimer = Math.max(0, searchlightOverloadTimer - dt);
      else if (searchlightOverloadCooldown > 0) searchlightOverloadCooldown = Math.max(0, searchlightOverloadCooldown - dt);
      if (blackWeakspotExposedTimer > 0) blackWeakspotExposedTimer = Math.max(0, blackWeakspotExposedTimer - dt);
      p3dRoot.dataset.overload = String(Math.ceil(searchlightOverloadTimer));

      // 5B Stamina regeneration when not rolling
      if (dodgeTimer <= 0) {
        stamina = Math.min(cfg.playerMaxStamina, stamina + cfg.staminaRegenPerSec * dt);
      }

      // WASD Movement + 5B Dodge Roll (Exterior OR 3C+5A Interior Dollhouse!)
      let moveX = 0;
      let moveZ = 0;
      if (mannedStation === 'none') {
        if (keys.has('KeyW') || keys.has('ArrowUp')) {
          moveX -= 1;
          moveZ -= 1;
        }
        if (keys.has('KeyS') || keys.has('ArrowDown')) {
          moveX += 1;
          moveZ += 1;
        }
        if (keys.has('KeyA') || keys.has('ArrowLeft')) {
          moveX -= 1;
          moveZ += 1;
        }
        if (keys.has('KeyD') || keys.has('ArrowRight')) {
          moveX += 1;
          moveZ -= 1;
        }
      }

      const carryConstraint = getCarryWeaponConstraint(carryingPack !== null);
      const isPlayerMovingNow = moveX !== 0 || moveZ !== 0;

      if (dodgeTimer > 0 && viewMode === 'exterior') {
        dodgeTimer = Math.max(0, dodgeTimer - dt);
        const rollSpd = cfg.playerSpeed * cfg.dodgeSpeedMul * carryConstraint.speedMul;
        const nx = playerGroup.position.x + dodgeDirX * rollSpd * dt;
        const nz = playerGroup.position.z + dodgeDirZ * rollSpd * dt;
        const resolved = resolveCircleCollidersXZ(nx, nz, PLAYER_RADIUS, world.colliders, world.bounds);
        playerGroup.position.x = resolved.x;
        playerGroup.position.z = resolved.z;
        const rollPhase = 1 - dodgeTimer / cfg.dodgeDurationSec;
        playerGroup.position.y = Math.sin(rollPhase * Math.PI) * 0.32;
        pBody.rotation.x = rollPhase * Math.PI * 2;
        parkaMat.emissive.setHex(dodgeIFrameTimer > 0 ? 0x38bdf8 : 0x000000);
        parkaMat.emissiveIntensity = dodgeIFrameTimer > 0 ? 0.9 : 0;
        p3dRoot.dataset.dodge = '1';
      } else {
        pBody.rotation.x = 0;
        parkaMat.emissive.setHex(carryingPack ? 0x38bdf8 : 0x000000);
        parkaMat.emissiveIntensity = carryingPack ? 0.45 : 0;
        p3dRoot.dataset.dodge = '0';

        if (isPlayerMovingNow) {
          const len = Math.hypot(moveX, moveZ);
          const spd = (viewMode === 'interior' ? cfg.playerInteriorSpeed : cfg.playerSpeed) * carryConstraint.speedMul;
          const nx = playerGroup.position.x + (moveX / len) * spd * dt;
          const nz = playerGroup.position.z + (moveZ / len) * spd * dt;
          if (viewMode === 'interior') {
            if (!defense.blocked(playerGroup.position, { x: nx, z: nz }, world.trackZ))
              playerGroup.position.x = Math.max(world.interiorBounds.minX, Math.min(world.interiorBounds.maxX, nx));
            playerGroup.position.z = Math.max(world.interiorBounds.minZ, Math.min(world.interiorBounds.maxZ, nz));
            playerGroup.position.y = world.interiorBounds.floorY;

            let nearestSlot = world.interiorSlots[0];
            let nearestDist = Infinity;
            for (const s of world.interiorSlots) {
              const d = Math.hypot(playerGroup.position.x - s.x, playerGroup.position.z - s.z);
              if (d < nearestDist) {
                nearestDist = d;
                nearestSlot = s;
              }
            }
            if (nearestDist < 2.2 && selectedSlotId !== nearestSlot.id) {
              selectedSlotId = nearestSlot.id;
              clearAllSlotGhosts();
              lastDockSig = '';
            }
          } else {
            const resolved = resolveCircleCollidersXZ(nx, nz, PLAYER_RADIUS, world.colliders, world.bounds);
            playerGroup.position.x = resolved.x;
            playerGroup.position.z = resolved.z;
            playerGroup.position.y = Math.abs(Math.sin(nowSec * 12)) * 0.05;
            footstepRingTimer -= dt;
            if (footstepRingTimer <= 0) {
              footstepRingTimer = 0.62;
              emitSoundWave(playerGroup.position.x, playerGroup.position.z, cfg.footstepSoundRadius, 0x94a3b8);
            }
          }
        } else if (viewMode === 'exterior') {
          playerGroup.position.y = 0;
        }
      }

      // Mouse Raycast Aiming
      if (hasFreshAimSinceReset) {
        raycaster.setFromCamera(mouseNdc, camera);
        const targetPlane = viewMode === 'interior' && mannedStation === 'none' ? interiorPlane : groundPlane;
        const hit = raycaster.ray.intersectPlane(targetPlane, aimPoint);
        if (hit) {
          if (mannedStation === 'turret') {
            turretYaw = stepSmoothTurretYaw(
              turretYaw,
              world.turretOrigin.x,
              world.turretOrigin.z,
              aimPoint.x,
              aimPoint.z,
              dt,
              cfg.turretDeadzoneMeters,
              cfg.turretMaxAngSpeed,
              cfg.turretSmoothLerp,
            );
            world.turretYawGroup.rotation.y = turretYaw;
          } else if (mannedStation === 'searchlight') {
            searchlightYaw = stepSmoothTurretYaw(
              searchlightYaw,
              world.searchlightOrigin.x,
              world.searchlightOrigin.z,
              aimPoint.x,
              aimPoint.z,
              dt,
              cfg.turretDeadzoneMeters,
              cfg.turretMaxAngSpeed,
              cfg.turretSmoothLerp,
            );
          } else {
            const dx = aimPoint.x - playerGroup.position.x;
            const dz = aimPoint.z - playerGroup.position.z;
            if (dx * dx + dz * dz > 0.04) {
              playerYaw = Math.atan2(dx, dz);
              playerGroup.rotation.y = playerYaw;
            }
          }
        }
      }

      // Auto sweep, manual aim and overload use the same beam geometry.
      const slActive = isSearchlightActive();
      const slOverload = searchlightOverloadTimer > 0;
      const slMult = Math.max(0.8, getDeviceMultiplier('searchlight') || 1);
      const slRange = getSearchlightRangeEffective();
      const litBySearchlight = (point: { x: number; z: number }) =>
        slActive && isPointInSearchlightBeam(
          point.x, point.z, world.searchlightOrigin.x, world.searchlightOrigin.z, searchlightYaw, slRange,
        );
      if (slActive) {
        if (mannedStation !== 'searchlight') {
          searchlightSweepPhase += dt * cfg.searchlightSweepSpeed * (slOverload ? 1.45 : 1);
          const arcRad = (cfg.searchlightSweepArcDeg * Math.PI) / 180;
          searchlightYaw = Math.sin(searchlightSweepPhase) * arcRad;
        }
        world.searchlightYawGroup.rotation.y = searchlightYaw;
        world.searchlightSpot.intensity =
          cfg.searchlightIntensity * (slOverload ? 1.9 : mannedStation === 'searchlight' ? 1.15 : 0.9) * slMult;
        world.searchlightSpot.distance = slRange;
        world.searchlightSpot.color.setHex(slOverload ? 0xfef08a : 0xfff3d6);
        world.searchlightSpot.target.position.set(
          world.searchlightOrigin.x + Math.sin(searchlightYaw) * 14,
          0.2,
          world.searchlightOrigin.z + Math.cos(searchlightYaw) * 14,
        );
        const showBeamGround = viewMode === 'exterior' || mannedStation === 'searchlight';
        if (!showBeamGround) world.searchlightSpot.intensity = 0;
        world.searchlightBeamMesh.visible = showBeamGround;
        world.searchlightBeamMesh.rotation.y = searchlightYaw;
        world.searchlightBeamMesh.scale.set(slRange, 1, slRange);
        world.searchlightBeamMat.color.setHex(slOverload ? 0xfde047 : 0xfff3c4).multiplyScalar(1.12);
        world.searchlightBeamMat.opacity = slOverload ? 0.34 : mannedStation === 'searchlight' ? 0.24 : 0.17;
        p3dRoot.dataset.searchlight = slOverload ? 'overload' : mannedStation === 'searchlight' ? 'manual' : 'auto';
      } else {
        world.searchlightSpot.intensity = 0;
        world.searchlightBeamMesh.visible = false;
        p3dRoot.dataset.searchlight = 'off';
      }

      // Weapon Cooldowns & Reloads
      if (fireCooldown > 0) fireCooldown = Math.max(0, fireCooldown - dt);
      if (turretFireCooldown > 0) turretFireCooldown = Math.max(0, turretFireCooldown - dt);
      if (reloadTimer > 0) {
        reloadTimer = Math.max(0, reloadTimer - dt);
        if (reloadTimer <= 0) {
          const need = cfg.magazineSize - ammoInMag;
          const load = Math.min(need, reserveAmmo);
          ammoInMag += load;
          reserveAmmo -= load;
        }
      }
      if (turretReloadTimer > 0) {
        turretReloadTimer = Math.max(0, turretReloadTimer - dt);
        if (turretReloadTimer <= 0) {
          const need = cfg.turretMagSize - turretMag;
          const load = Math.min(need, turretReserve);
          turretMag += load;
          turretReserve -= load;
          lastDockSig = '';
        }
      }
      if (mouseDown) fireWeapon();

      // Pack 7 Fix #0: Tight Anti-Hug Perimeter (1-2 steps around train hull) — NO Giant Burn Ring!
      const effPoolRadius = getEffectiveLightPoolRadius();
      world.poolRingMesh.visible = false;
      world.poolOuterRingMesh.visible = false;
      world.poolGlowMesh.scale.set(9.5, 9.5, 1); // Subtle warm lantern glow right beside train only
      world.antiHugPerimeter.visible = viewMode === 'exterior';
      world.antiHugPerimeterMat.color.setHex(slOverload ? 0xfde047 : thermalZone === 'danger' ? 0xff5a36 : 0xfb923c);
      poolRadiusValEl.textContent = `🛡 ${effPoolRadius.toFixed(1)}m`;
      p3dRoot.dataset.poolRadius = effPoolRadius.toFixed(1);

      const inPool = isPlayerInLightPool();
      const curNode = getCurrentNode(expeditionMap);
      const weatherMeta = WEATHER_META[curNode.weather];
      const maxHpNow = modBonus.playerMaxHp;
      const isolated = viewMode === 'interior' && defense.isolated(playerGroup.position.x);
      if (isolated) {
        bodyTemp = Math.max(0, bodyTemp - dt * (isolated.heat > 0 ? 2 : 5));
      } else if (inPool) {
        bodyTemp = Math.min(100, bodyTemp + cfg.thawRatePerSec * dt);
        const medMult = getDeviceMultiplier('medbay');
        const healRate = cfg.safePoolHealPerSec * modBonus.healRateMul * (viewMode === 'interior' && medMult > 0 ? 1 + 0.5 * medMult : 1);
        if (viewMode !== 'interior' || !defense.attackers.some(a => a.hp > 0))
          playerHp = Math.min(maxHpNow, playerHp + healRate * dt);
      } else {
        const distFromTrain = Math.max(0, distancePointToBoxXZ(playerGroup.position.x, playerGroup.position.z, world.trainCollider) - cfg.antiHugMeters);
        bodyTemp = Math.max(
          0,
          bodyTemp - (cfg.freezeRateBase + distFromTrain * cfg.freezeRatePerMeter) * weatherMeta.freezeMul * diffFx.freezeRateMul * dt,
        );
      }

      // 3A Diegetic Frost Border Opacity!
      const frostRatio = Math.max(0, Math.min(1, (100 - bodyTemp) / 88));
      const cliff = viewMode === 'exterior' ? edgeFrost(playerGroup.position) : 0;
      frostBorderEl.style.opacity = Math.min(1, frostRatio * 0.72 + cliff * 0.85).toFixed(2);

      const nextFrozen = Math.min(
        Math.max(0, cfg.backpackSlots - cfg.safePocketSlots),
        Math.floor(((100 - bodyTemp) / 100) * Math.max(1, cfg.backpackSlots - cfg.safePocketSlots) + 0.001),
      );
      if (nextFrozen !== frozenSlotsCount) {
        frozenSlotsCount = nextFrozen;
        lastBackpackSig = '';
      }

      // Storage Magnet Auto-Pickup Bonus (+100% radius in Rear!)
      const storageMult = getDeviceMultiplier('storage');
      if (storageMult > 0 && viewMode === 'exterior') {
        const pullRadius = 2.6 * storageMult;
        for (const d of world.organDrops) {
          if (!d.active) continue;
          const dx = playerGroup.position.x - d.x;
          const dz = playerGroup.position.z - d.z;
          const dist = Math.hypot(dx, dz);
          if (dist < pullRadius && dist > 0.25) {
            d.x += (dx / dist) * 4.5 * dt;
            d.z += (dz / dist) * 4.5 * dt;
            d.group.position.set(d.x, 0.72 + Math.sin(nowSec * 4) * 0.12, d.z);
          }
        }
      }

      // 3C+4C Machine Timers
      const upgradeMul = 1 + (carriageUpgradeLv - 1) * 0.15;
      if (engineRunning) {
        if (thawState === 'running' && getSlotWithDevice('thaw')) {
          const mult = Math.max(0.5, getDeviceMultiplier('thaw') || 1) * upgradeMul;
          thawProgressSec += dt * mult;
          if (thawProgressSec >= cfg.thawOrganSec) {
            thawState = 'ready';
            thawProgressSec = cfg.thawOrganSec;
            lastDockSig = '';
          }
        }
        if (procState === 'running' && getSlotWithDevice('processor')) {
          const mult = Math.max(0.5, getDeviceMultiplier('processor') || 1) * upgradeMul;
          const dur = procRecipe === 'ammo' ? cfg.processAmmoSec : procRecipe === 'fuel' ? cfg.processFuelSec : cfg.processScentSec;
          procProgressSec += dt * mult;
          if (procProgressSec >= dur) {
            procState = 'ready';
            procProgressSec = dur;
            lastDockSig = '';
          }
        }
      }

      // 4A Armored Fortress Firebox Glow Pulse
      const fireboxPulse = engineRunning ? 1.15 + (thermalHeat / modBonus.thermalCap) * 0.75 + Math.sin(nowSec * 7.2) * 0.16 : 0.35;
      world.fireboxGlowMat.emissiveIntensity = fireboxPulse;

      // Thermal Pool (Thermal Plant module raises cap & danger threshold; Cold slider drains extra heat!)
      const activeMachines = getActiveMachineCount();
      if (stormTimer > 0 && stormTimer <= 60) breach('storm');
      const inside = viewMode === 'interior';
      const { torn, bites } = defense.step(dt, world.trackZ, inside ? playerGroup.position : null, world.interiorSlots, thermalHeat);
      if (torn) {
        frontHullIntegrity = Math.max(0, frontHullIntegrity - 5);
        p3dRoot.dataset.frontHull = String(frontHullIntegrity);
        stormTimer = Math.max(0, stormTimer - 3);
        spawnIceBurst(breakerPos.x, 1.4, breakerPos.z, 20);
        spawnDamagePopup('❄ -3s', breakerPos.x, 3, breakerPos.z, 'ricochet');
      }
      if (bites) damagePlayer(16 * bites, true);
      if (mannedStation !== 'none' && !getSlotWithDevice(mannedStation)) toggleMannedStation(mannedStation);
      gateButtons.forEach((b, i) => {
        const d = defense.doors[i];
        const label = (i ? '前 ' : '後 ') + (!d.hp ? '修 ⚙2' : d.closed ? `🔒${d.hp} ❄${Math.ceil(d.heat)}` : '🔓');
        if (label !== b.textContent) b.textContent = label;
        b.disabled = !d.hp && sharedSalvage < repairCost;
        b.classList.toggle('is-danger', d.hp === 0);
        b.setAttribute('aria-pressed', String(d.closed));
      });
      const heat = stepThermalPool(thermalHeat, activeMachines, engineRunning, dt, cfg);
      thermalHeat = defense.leaking ? Math.max(0, Math.min(thermalHeat, heat) - dt * 3) : heat;
      if (diffFx.heatDrainPerSecBonus > 0) {
        thermalHeat = Math.max(0, thermalHeat - diffFx.heatDrainPerSecBonus * dt);
      }
      thermalHeat = Math.min(modBonus.thermalCap, thermalHeat);
      const effDangerThresh = cfg.heatDangerThreshold + modBonus.heatDangerBonus;
      thermalZone = thermalHeat >= effDangerThresh ? 'danger' : thermalHeat >= cfg.heatWarnThreshold + modBonus.heatDangerBonus * 0.5 ? 'warn' : 'safe';
      p3dRoot.dataset.heat = String(Math.round(thermalHeat));
      p3dRoot.dataset.heatZone = thermalZone;

      if (siegeCooldown > 0) siegeCooldown = Math.max(0, siegeCooldown - dt);
      if (thermalZone === 'danger') {
        if (engineRunning) breach('smoke');
        smokeTimer -= dt;
        if (smokeTimer <= 0) {
          spawnChimneySmoke();
          smokeTimer = 0.14;
        }
        if (siegeCooldown <= 0 && getActiveSwarmerCount() === 0) {
          spawnSiegeWave();
        }
      } else if (thermalZone === 'warn') {
        smokeTimer -= dt;
        if (smokeTimer <= 0) {
          spawnChimneySmoke();
          smokeTimer = 0.45;
        }
      } else if (engineRunning && world.trainExteriorGroup.visible) {
        steamTimer -= dt;
        if (steamTimer <= 0) {
          spawnChimneySteam();
          steamTimer = 0.26;
        }
      }

      const activeSwarmers = getActiveSwarmerCount();
      p3dRoot.dataset.siege = String(activeSwarmers);

      // 5A Brighter Interior Lighting + Pulsing Empty Slot Highlight + Machine Feed Prompt Bubbles!
      for (const il of world.interiorLights) {
        if (activeSwarmers > 0 || thermalZone === 'danger') {
          const pulse = 0.5 + 0.5 * Math.sin(nowSec * 9.5);
          il.color.setHex(0xff3838);
          il.intensity = viewMode === 'interior' ? 13 + pulse * 10 : 4;
        } else {
          il.color.setHex(0xffe6b8);
          il.intensity = viewMode === 'interior' ? 17 : 4;
        }
      }

      let visibleFeedBubbles = 0;
      if (viewMode === 'interior' && mannedStation === 'none') {
        const emptyPulse = 0.55 + 0.35 * Math.sin(nowSec * 4.8);
        for (const s of world.interiorSlots) {
          if (s.device === 'empty') {
            s.emptyHighlightMesh.visible = true;
            s.emptyHighlightMat.opacity = s.id === selectedSlotId ? 0.95 : emptyPulse;
            s.emptyHighlightMat.color.setHex(s.id === selectedSlotId ? 0xfbbf24 : 0x38bdf8);
          } else {
            s.emptyHighlightMesh.visible = false;
          }
        }

        // 5A #3 Floating Machine Feed Prompt Bubbles when player carries feedable items!
        const hasOrgan = ((!hasFlamethrower && countUsableItem('organ') > 0) || (!frostRing && countUsableItem('silk') > 0)) && thawState === 'idle';
        const hasRaw = countUsableItem('raw') > 0 && procState === 'idle';
        const canLoadTurret = (countUsableItem('ammo') > 0 || reserveAmmo >= 18) && turretReserve < 36;

        const updateFeedBubble = (el: HTMLDivElement, dev: InteriorDeviceType, show: boolean) => {
          const slot = getSlotWithDevice(dev);
          if (!show || !slot || defense.attackers.some(a => a.hp > 0)) {
            el.classList.add('hidden');
            return;
          }
          const sc = projectToScreen(slot.x, world.interiorBounds.floorY + 2.15, slot.z);
          if (sc.visible) {
            el.classList.remove('hidden');
            el.style.left = `${sc.x}px`;
            el.style.top = `${sc.y}px`;
            visibleFeedBubbles++;
          } else {
            el.classList.add('hidden');
          }
        };
        updateFeedBubble(feedBubbleEls.thaw, 'thaw', hasOrgan);
        updateFeedBubble(feedBubbleEls.processor, 'processor', hasRaw);
        updateFeedBubble(feedBubbleEls.turret, 'turret', canLoadTurret);
      } else {
        feedBubbleEls.thaw.classList.add('hidden');
        feedBubbleEls.processor.classList.add('hidden');
        feedBubbleEls.turret.classList.add('hidden');
      }
      p3dRoot.dataset.feedBubbles = String(visibleFeedBubbles);

      // =====================================================================
      // 3B + Pack 6 ECOLOGICAL DUO & PROTECTION ZONE A+B (Moths Removed!)
      // =====================================================================
      if (flashlightOn) {
        flashlightSpot.intensity = cfg.flashlightIntensity * (world.trainInteriorGroup.visible ? 0.12 : 1);
        flashlightSpot.distance = cfg.flashlightDistance;
      } else {
        flashlightSpot.intensity = 0;
      }

      // Sample the beam before movement. Only the independent hull perimeter can nudge an enemy.
      const trainDefense = (
        enemy: { x: number; z: number; radius: number; attackCooldown: number },
        heavy = false,
        guarding = false,
      ) => {
        const defense = evaluateAntiHugDefense(
          enemy.x, enemy.z, enemy.radius, heavy, world.trainCollider, slActive, slOverload,
          world.searchlightOrigin, searchlightYaw, slRange, dt, world.colliders, world.bounds, cfg, guarding,
        );
        if (defense.inAntiHugRing) {
          enemy.x = defense.x;
          enemy.z = defense.z;
          if (enemy.attackCooldown > 0) enemy.attackCooldown += dt * (1 - defense.meleeSpeedMul);
        }
        return defense;
      };

      // 1) Scent Mask Timer & 3 Flanking Frost Wolves (Protection Zone A+B + Door-Seal + No-Clip!)
      if (scentMaskTimer > 0) {
        scentMaskTimer = Math.max(0, scentMaskTimer - dt);
        scentMistTick -= dt;
        if (scentMistTick <= 0) {
          spawnScentMist(playerGroup.position.x, playerGroup.position.z, 3);
          scentMistTick = 0.32;
        }
      }
      scentPillEl.style.display = scentMaskTimer > 0 ? 'inline-flex' : 'none';
      scentValEl.textContent = `${Math.ceil(scentMaskTimer)}s`;
      p3dRoot.dataset.scent = String(Math.ceil(scentMaskTimer));

      const flankBeam = viewMode === 'exterior' && !inPool && litBySearchlight(playerGroup.position);
      const flankTarget = (enemy: { x: number; z: number; radius:number }, side: number) => flankBeam
        ? getSearchlightFlankTarget(enemy, playerGroup.position, world.searchlightOrigin, searchlightYaw, side)
        : detour(enemy,playerGroup.position);
      let wolvesFleeCount = 0;
      for (const w of world.wolves) {
        if (w.state === 'dead') continue;
        if (w.staggerTimer > 0) w.staggerTimer = Math.max(0, w.staggerTimer - dt);
        if (w.evadeTimer > 0) w.evadeTimer = Math.max(0, w.evadeTimer - dt);

        const prevX = w.x;
        const prevZ = w.z;
        let tryingToMove = false;
        let intentX = playerGroup.position.x - w.x;
        let intentZ = playerGroup.position.z - w.z;

        if (w.staggerTimer <= 0 && !opening) {
          const guarding = scentMaskTimer <= 0 && isGuardingLostPack(w, lostPacks);
          const { searchlightSpeedMul } = trainDefense(w, false, guarding);
          const moveDt = dt * searchlightSpeedMul;
          if (w.evadeTimer > 0 && inPool && scentMaskTimer <= 0 && viewMode === 'exterior') {
            const ev = computeAntiCheeseEvadeStep(
              w.x,
              w.z,
              playerGroup.position.x,
              playerGroup.position.z,
              world.poolCenter,
              effPoolRadius,
              cfg.wolfSpeed,
              moveDt,
              false,
              world.colliders,
              world.bounds,
              w.radius,
            );
            w.x = ev.x;
            w.z = ev.z;
            w.yaw = Math.atan2(w.x - prevX, w.z - prevZ);
            tryingToMove = true;
            intentX = w.x - prevX;
            intentZ = w.z - prevZ;
          } else {
            const res = stepWolfLogic(
              w,
              dt,
              playerGroup.position.x,
              playerGroup.position.z,
              playerYaw,
              PLAYER_RADIUS,
              inPool,
              viewMode === 'interior',
              scentMaskTimer > 0,
              world.poolCenter,
              world.colliders,
              world.bounds,
              cfg,
              flankTarget(w, w.flankAngleOffset),
              searchlightSpeedMul,
            );
            tryingToMove = w.state === 'flank' || w.state === 'flee';
            if (res.biteDamage > 0) damagePlayer(res.biteDamage);
          }

          // 5A #5 1.5s Stuck Obstacle Unstuck / Vault Recovery
          stepStuckRecovery(w, prevX, prevZ, intentX, intentZ, tryingToMove, dt, world.colliders, world.bounds, cfg.enemyStuckSec);

          // Pack 7 Fix #0: Tight Anti-Hug Ring (NO large-ring burn!) + Searchlight Slow
          const activeGuardPack = lostPacks.find((lp) => lp.state === 'ground' && lp.overloadPauseSec <= 0);
          if (activeGuardPack && scentMaskTimer <= 0 && (effRiskZone === 'red' || effRiskZone === 'black' || w.state === 'prowl')) {
            const gdx = activeGuardPack.x - w.x;
            const gdz = activeGuardPack.z - w.z;
            const gDist = Math.hypot(gdx, gdz);
            if (gDist > 2.2 && gDist < 22) {
              const gRes = resolveCircleCollidersXZ(
                w.x + (gdx / gDist) * cfg.wolfSpeed * 0.65 * moveDt,
                w.z + (gdz / gDist) * cfg.wolfSpeed * 0.65 * moveDt,
                w.radius,
                world.colliders,
                world.bounds,
              );
              w.x = gRes.x;
              w.z = gRes.z;
              w.yaw = Math.atan2(gdx, gdz);
              w.alertStage = 'hostile';
            }
          }

          // Pack 6 #2: Guarantee zero clipping into train hull
          const safe = enforceNoTrainWallClip(w.x, w.z, w.radius, world.trainCollider, world.bounds);
          w.x = safe.x;
          w.z = safe.z;
        }

        if (w.state === 'flee') wolvesFleeCount++;

        if (viewMode === 'exterior') {
          const sep = resolveCirclePairXZ(playerGroup.position.x, playerGroup.position.z, PLAYER_RADIUS, w.x, w.z, w.radius, 0.5);
          if (sep.collided) {
            playerGroup.position.x = sep.ax;
            playerGroup.position.z = sep.az;
            w.x = sep.bx;
            w.z = sep.bz;
          }
        }

        const hasLos = viewMode === 'interior' || hasLineOfSightXZ(playerGroup.position.x, playerGroup.position.z, w.x, w.z, world.colliders);
        w.group.visible = hasLos;
        w.group.position.set(w.x, w.state === 'flank' || w.state === 'flee' ? Math.abs(Math.sin(nowSec * 14 + w.animPhase)) * 0.1 : 0, w.z);
        w.group.rotation.y = w.yaw;
        w.bodyMat.emissive.setHex(w.hitFlashSec > 0 ? 0xff7b1c : w.state === 'flee' ? 0x0d9488 : 0x0f172a);
        w.bodyMat.emissiveIntensity = w.hitFlashSec > 0 ? 1.8 : w.state === 'flee' ? 0.65 : 0.25;

        const wBadge = alertEls[w.id];
        if (wBadge) {
          const sc = projectToScreen(w.x, 1.45, w.z);
          if (viewMode === 'exterior' && hasLos && sc.visible && w.alertStage !== 'unaware') {
            wBadge.classList.remove('hidden');
            wBadge.classList.toggle('is-suspicious', w.alertStage === 'suspicious');
            wBadge.textContent = w.alertStage === 'suspicious' ? '?' : '!';
            wBadge.style.left = `${sc.x}px`;
            wBadge.style.top = `${sc.y}px`;
          } else {
            wBadge.classList.add('hidden');
          }
        }
      }
      p3dRoot.dataset.wolvesFlee = String(wolvesFleeCount);

      // 2) The stalker freezes in the beam instead of slowing down.
      if (world.stalker.state !== 'dead') {
        if (world.stalker.staggerTimer > 0) world.stalker.staggerTimer = Math.max(0, world.stalker.staggerTimer - dt);
        const stPrevX = world.stalker.x;
        const stPrevZ = world.stalker.z;
        if (world.stalker.staggerTimer <= 0 && !opening && Math.hypot(stPrevX-playerGroup.position.x, stPrevZ-playerGroup.position.z)<25) {
          const { inSearchlightBeam } = trainDefense(world.stalker);
          const sRes = stepStalkerLogic(
            world.stalker,
            dt,
            playerGroup.position.x,
            playerGroup.position.z,
            playerYaw,
            PLAYER_RADIUS,
            flashlightOn && spawnGraceSec <= 0,
            inPool,
            viewMode === 'interior',
            inSearchlightBeam,
            world.poolCenter,
            world.colliders,
            world.bounds,
            cfg,
          );
          if (sRes.warnIceCrack) playAudioAsset(iceCrackAudio);
          if (sRes.pounceDamage > 0) damagePlayer(sRes.pounceDamage);
          stepStuckRecovery(
            world.stalker,
            stPrevX,
            stPrevZ,
            playerGroup.position.x - world.stalker.x,
            playerGroup.position.z - world.stalker.z,
            world.stalker.state === 'rush',
            dt,
            world.colliders,
            world.bounds,
            cfg.enemyStuckSec,
          );

          const safeSt = enforceNoTrainWallClip(world.stalker.x, world.stalker.z, world.stalker.radius, world.trainCollider, world.bounds);
          world.stalker.x = safeSt.x;
          world.stalker.z = safeSt.z;
        }

        if ((world.stalker.state as string) !== 'dead') {
          const stLos = viewMode === 'interior' || hasLineOfSightXZ(playerGroup.position.x, playerGroup.position.z, world.stalker.x, world.stalker.z, world.colliders);
          world.stalker.group.visible = stLos;
          world.stalker.group.position.set(
            world.stalker.x,
            world.stalker.state === 'rush' ? Math.abs(Math.sin(nowSec * 16)) * 0.12 : 0,
            world.stalker.z,
          );
          world.stalker.group.rotation.y = world.stalker.yaw;

          if (world.stalker.hitFlashSec > 0) {
            world.stalker.bodyMat.emissive.setHex(0xffffff);
            world.stalker.bodyMat.emissiveIntensity = 1.9;
          } else if (world.stalker.state === 'frozen') {
            world.stalker.bodyMat.emissive.setHex(0x38bdf8);
            world.stalker.bodyMat.emissiveIntensity = 1.55;
            world.stalker.eyeMat.emissive.setHex(0xe0f2fe);
          } else if (world.stalker.state === 'pounce_windup') {
            world.stalker.bodyMat.emissive.setHex(0xdc2626);
            world.stalker.bodyMat.emissiveIntensity = 1.7;
            world.stalker.eyeMat.emissive.setHex(0xff2a38);
          } else {
            world.stalker.bodyMat.emissive.setHex(0x0f172a);
            world.stalker.bodyMat.emissiveIntensity = 0.45;
            world.stalker.eyeMat.emissive.setHex(0x7dd3fc);
          }

          const stEl = alertEls.stalker_0;
          const sc = projectToScreen(world.stalker.x, 3.05, world.stalker.z);
          if (viewMode === 'exterior' && stLos && sc.visible && (world.stalker.state === 'frozen' || world.stalker.state === 'pounce_windup' || world.stalker.alertStage === 'suspicious')) {
            stEl.classList.remove('hidden');
            stEl.classList.toggle('is-frozen-stalker', world.stalker.state === 'frozen');
            stEl.classList.toggle('is-charging', world.stalker.state === 'pounce_windup');
            stEl.classList.toggle('is-suspicious', world.stalker.state === 'lurk' && world.stalker.alertStage === 'suspicious');
            stEl.textContent =
              world.stalker.state === 'frozen'
                ? '❄ 👁'
                : world.stalker.state === 'pounce_windup'
                  ? `◆ ${world.stalker.windupTimer.toFixed(1)}s`
                  : '?';
            stEl.style.left = `${sc.x}px`;
            stEl.style.top = `${sc.y}px`;
          } else {
            stEl.classList.add('hidden');
          }
        }
      }
      p3dRoot.dataset.stalker = world.stalker.state;

      // =====================================================================
      // 2A + 5A + 5B + Pack 6 Ice Beasts (Door-Seal + Soft Ring Heavy Ram Drain + Searchlight Slow + No-Clip!)
      // =====================================================================
      weaveCooldown = Math.max(0, weaveCooldown - dt);
      if (wall) {
        wallLife -= dt;
        if (wallLife <= 0) clearWall();
      }
      let stunnedCount = 0;
      for (const b of world.beasts) {
        if (b.state === 'dead') continue;
        if (b.staggerTimer > 0) b.staggerTimer = Math.max(0, b.staggerTimer - dt);
        if (b.evadeTimer > 0) b.evadeTimer = Math.max(0, b.evadeTimer - dt);
        if (b.shockCooldown > 0) b.shockCooldown = Math.max(0, b.shockCooldown - dt);

        const prevX = b.x;
        const prevZ = b.z;
        if (b.state === 'dormant' && b.id !== 'beast_alpha' && viewMode === 'exterior') {
          // A short, collision-resolved patrol around the two middle depots.
          const dx = b.spawnX + 4*Math.sin(runElapsedSec*0.35) - b.x;
          const dz = b.spawnZ + 2*Math.cos(runElapsedSec*0.35) - b.z;
          const factor = Math.min(1, dt*1.55/Math.max(0.01,Math.hypot(dx,dz)));
          const step = resolveCircleCollidersXZ(b.x+dx*factor,b.z+dz*factor,b.radius,world.colliders,world.bounds);
          b.x = step.x; b.z = step.z; b.yaw = Math.atan2(dx,dz);
        }
        if (b.staggerTimer <= 0 && !opening) {
          if (b.id === 'beast_east' && b.state === 'chase' && viewMode === 'exterior' &&
              !wall && weaveCooldown === 0 && hasLineOfSightXZ(b.x, b.z, playerGroup.position.x, playerGroup.position.z, world.colliders)) {
            wall = placeWall(b, playerGroup.position, world.colliders, world.bounds);
            if (wall) {
              world.colliders.push(wall);
              wallMesh.position.set(wall.x, 0, wall.z);
              wallMesh.rotation.y = wall.alongX ? 0 : Math.PI / 2;
              wallMesh.visible = true;
              wallLife = 10;
              weaveCooldown = 15;
              spawnTracer(new THREE.Vector3(b.x, 1.6, b.z), new THREE.Vector3(wall.x, 1, wall.z), 0x87edff);
              spawnIceBurst(wall.x, 1, wall.z, 25, 5);
              spawnDamagePopup('冰牆織者 · 射擊橘色裂縫', wall.x, 3, wall.z, 'weakspot');
            }
          }
          const guarding = isGuardingLostPack(b, lostPacks);
          const { searchlightSpeedMul } = trainDefense(b, true, guarding);
          const moveDt = dt * searchlightSpeedMul;
          if (b.evadeTimer > 0 && inPool && viewMode === 'exterior' && b.state !== 'stunned') {
            const ev = computeAntiCheeseEvadeStep(
              b.x,
              b.z,
              playerGroup.position.x,
              playerGroup.position.z,
              world.poolCenter,
              effPoolRadius,
              cfg.beastSpeed,
              moveDt,
              b.shockCooldown <= 0,
              world.colliders,
              world.bounds,
              b.radius,
            );
            b.x = ev.x;
            b.z = ev.z;
            if (ev.slammedPoolBorder) {
              b.shockCooldown = 4.2;
              thermalHeat = Math.max(0, thermalHeat - cfg.safePoolShockDrain);
              spawnSparks(b.x, 1.0, b.z, 10);
              playAudioAsset(iceCrackAudio);
              spawnDamagePopup(`⚡ 破圈 -${cfg.safePoolShockDrain}熱`, b.x, 2.2, b.z, 'weakspot');
            }
          } else {
            const evs = stepBeastLogic(
              b,
              dt,
              playerGroup.position.x,
              playerGroup.position.z,
              playerYaw,
              PLAYER_RADIUS,
              flashlightOn && spawnGraceSec <= 0 && viewMode === 'exterior',
              inPool,
              world.poolCenter,
              world.colliders,
              world.bounds,
              cfg,
              viewMode === 'interior',
              flankTarget(b, b.spawnX < world.searchlightOrigin.x ? -1 : 1),
              searchlightSpeedMul,
            );
            for (const ev of evs) {
              if (ev.type === 'wake' || ev.type === 'charge_start') {
                b.alertStage = 'hostile';
                playAudioAsset(iceCrackAudio);
              } else if (ev.type === 'wall_stun') {
                playAudioAsset(iceCrackAudio);
                spawnIceBurst(b.x, 1.1, b.z, 14, 5.2);
                if (ev.obstacleId === 'snow_train') {
                  const frontSlot = getSlotById('slot_front');
                  const armorMul = frontSlot.device === 'searchlight' ? 0.7 : 1.0;
                  frontHullIntegrity = Math.max(0, frontHullIntegrity - Math.round(14 * armorMul));
                  p3dRoot.dataset.frontHull = String(Math.round(frontHullIntegrity));
                }
              } else if (ev.type === 'melee_hit' || ev.type === 'charge_hit') {
                damagePlayer(ev.damage ?? cfg.beastDamage);
              }
            }
          }

          // 5A #5 1.5s Stuck Unstuck Recovery (only outside when actively chasing!)
          stepStuckRecovery(
            b,
            prevX,
            prevZ,
            playerGroup.position.x - b.x,
            playerGroup.position.z - b.z,
            viewMode === 'exterior' && (b.state === 'chase' || b.state === 'charging'),
            dt,
            world.colliders,
            world.bounds,
            cfg.enemyStuckSec,
          );

          // Pack 7 #1: Beasts attracted by residual heat gather to guard active unpaused lost packs!
          const guardPack = lostPacks.find((lp) => lp.state === 'ground' && lp.overloadPauseSec <= 0);
          if (guardPack && b.state !== 'stunned' && b.state !== 'charging') {
            const gdx = guardPack.x - b.x;
            const gdz = guardPack.z - b.z;
            const gDist = Math.hypot(gdx, gdz);
            if (gDist > 2.6 && gDist < 20) {
              const gRes = resolveCircleCollidersXZ(
                b.x + (gdx / gDist) * cfg.beastSpeed * 0.45 * moveDt,
                b.z + (gdz / gDist) * cfg.beastSpeed * 0.45 * moveDt,
                b.radius,
                world.colliders,
                world.bounds,
              );
              b.x = gRes.x;
              b.z = gRes.z;
              b.yaw = Math.atan2(gdx, gdz);
              b.alertStage = 'hostile';
            }
          }

          // Pack 6 #2: Guarantee zero clipping into train hull
          const safeB = enforceNoTrainWallClip(b.x, b.z, b.radius, world.trainCollider, world.bounds);
          b.x = safeB.x;
          b.z = safeB.z;
        }

        if (b.state === 'stunned') stunnedCount++;

        if (viewMode === 'exterior') {
          const sep = resolveCirclePairXZ(playerGroup.position.x, playerGroup.position.z, PLAYER_RADIUS, b.x, b.z, b.radius, 0.7);
          if (sep.collided) {
            const pRes = resolveCircleCollidersXZ(sep.ax, sep.az, PLAYER_RADIUS, world.colliders, world.bounds);
            playerGroup.position.x = pRes.x;
            playerGroup.position.z = pRes.z;
            b.x = sep.bx;
            b.z = sep.bz;
          }
        }

        const bLos = viewMode === 'interior' || hasLineOfSightXZ(playerGroup.position.x, playerGroup.position.z, b.x, b.z, world.colliders);
        b.group.visible = bLos;
        b.group.position.set(b.x, b.state === 'charging' ? Math.abs(Math.sin(nowSec * 22)) * 0.14 : 0, b.z);
        b.group.rotation.y = b.yaw;

        // Pack 7 #2: Black-Zone Heavy Armor hides weakspot visually until Searchlight Overload exposes it!
        const weakExposed = isHeavyBeastWeakspotExposed(effRiskZone, blackWeakspotExposedTimer, b.state === 'stunned');
        b.weakspotMesh.visible = weakExposed;
        b.weakspotGlowLight.visible = weakExposed && !software;

        if (b.hitFlashSec > 0) {
          for (const sm of b.shellMats) {
            sm.emissive.setHex(0xffffff);
            sm.emissiveIntensity = 1.6;
          }
        } else if (b.state === 'stunned') {
          const pulse = 0.5 + 0.5 * Math.sin(nowSec * 18);
          b.weakspotMat.emissiveIntensity = 4.0 + pulse * 2.5;
          b.weakspotGlowLight.intensity = 15 + pulse * 8;
          b.weakspotMesh.scale.setScalar(1.24 + pulse * 0.12);
          b.eyeMat.emissive.setHex(0x64748b);
          for (const sm of b.shellMats) {
            sm.emissive.setHex(0x3b1a14);
            sm.emissiveIntensity = 0.5;
          }
        } else {
          b.weakspotMesh.scale.setScalar(1.0);
          b.weakspotMat.emissiveIntensity = b.state === 'dormant' ? 1.4 : 2.6;
          b.weakspotGlowLight.intensity = b.state === 'dormant' ? 6.5 : 10.5;
          b.eyeMat.emissive.setHex(b.state === 'charge_windup' || b.state === 'charging' ? 0xff4500 : effRiskZone === 'black' ? 0xc084fc : 0x38bdf8);
          for (const sm of b.shellMats) {
            sm.emissive.setHex(effRiskZone === 'black' ? 0x3b0764 : 0x0b3552);
            sm.emissiveIntensity = effRiskZone === 'black' ? 0.72 : 0.45;
          }
        }

        const badge = alertEls[b.id];
        if (badge) {
          const sc = projectToScreen(b.x, 2.35, b.z);
          if (viewMode === 'exterior' && bLos && sc.visible && (b.state !== 'dormant' || b.alertStage === 'suspicious')) {
            badge.classList.remove('hidden');
            badge.classList.toggle('is-charging', b.state === 'charge_windup' || b.state === 'charging');
            badge.classList.toggle('is-stunned', b.state === 'stunned');
            badge.classList.toggle('is-suspicious', b.state === 'dormant' && b.alertStage === 'suspicious');
            badge.textContent =
              !weakExposed
                ? '🛡重甲'
                : b.state === 'stunned'
                  ? `🔥 ${b.stateTimer.toFixed(1)}s`
                  : b.state === 'charging'
                    ? '⚡'
                    : b.state === 'dormant' && b.alertStage === 'suspicious'
                      ? '?'
                      : b.id === 'beast_east' ? '織者' : b.id === 'beast_alpha' ? '巢區守衛' : '!';
            badge.style.left = `${sc.x}px`;
            badge.style.top = `${sc.y}px`;
          } else {
            badge.classList.add('hidden');
          }
        }
      }
      p3dRoot.dataset.stunned = String(stunnedCount);

      // =====================================================================
      // Siege Swarmers (Tight Anti-Hug + Searchlight Slow + Zero Wall Clip!)
      // =====================================================================
      for (const sw of world.swarmers) {
        if (!sw.active) continue;
        if (sw.attackCooldown > 0) sw.attackCooldown = Math.max(0, sw.attackCooldown - dt);
        if (sw.hitFlashSec > 0) sw.hitFlashSec = Math.max(0, sw.hitFlashSec - dt);
        if (sw.staggerTimer > 0) sw.staggerTimer = Math.max(0, sw.staggerTimer - dt);

        const dPlayer = Math.hypot(playerGroup.position.x - sw.x, playerGroup.position.z - sw.z);
        const chasePlayer = viewMode === 'exterior' && dPlayer < 5.5;
        const tx = chasePlayer ? playerGroup.position.x : world.rearSiegeTarget.x;
        const tz = chasePlayer ? playerGroup.position.z : world.rearSiegeTarget.z;
        const dx = tx - sw.x;
        const dz = tz - sw.z;
        const dist = Math.hypot(dx, dz);

        if (sw.staggerTimer <= 0 && dist > sw.radius + 0.45) {
          const prevX = sw.x;
          const prevZ = sw.z;
          const moveDt = dt * trainDefense(sw).searchlightSpeedMul;
          const nx = sw.x + (dx / dist) * cfg.swarmerSpeed * moveDt;
          const nz = sw.z + (dz / dist) * cfg.swarmerSpeed * moveDt;
          const res = resolveCircleCollidersXZ(nx, nz, sw.radius, world.colliders, world.bounds);
          sw.x = res.x;
          sw.z = res.z;
          stepStuckRecovery(sw, prevX, prevZ, dx, dz, true, dt, world.colliders, world.bounds, cfg.enemyStuckSec);

          const safeSw = enforceNoTrainWallClip(sw.x, sw.z, sw.radius, world.trainCollider, world.bounds);
          sw.x = safeSw.x;
          sw.z = safeSw.z;
        }
        sw.yaw += shortestAngleDelta(sw.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
        sw.group.visible = viewMode === 'interior' || hasLineOfSightXZ(playerGroup.position.x, playerGroup.position.z, sw.x, sw.z, world.colliders);
        sw.group.position.set(sw.x, Math.abs(Math.sin(nowSec * 14 + sw.animPhase)) * 0.1, sw.z);
        sw.group.rotation.y = sw.yaw;
        sw.coreMat.emissiveIntensity = sw.hitFlashSec > 0 ? 7.0 : 3.0;

        if (chasePlayer && dPlayer <= sw.radius + PLAYER_RADIUS + 0.5 && sw.attackCooldown <= 0) {
          sw.attackCooldown = 1.25;
          damagePlayer(cfg.swarmerDamage);
        }
      }

      // =====================================================================
      // Pack 7 #2 New Enemy 1: 熱能寄生蚤 (Attach & Drain Heat; Searchlight Roasts Off!)
      // =====================================================================
      for (const p of world.parasites) {
        if (!p.active || opening) continue;
        const inBeam = litBySearchlight(p);
        const pRes = stepHeatParasiteLogic(
          p,
          dt,
          playerGroup.position.x,
          playerGroup.position.z,
          viewMode === 'interior',
          { x: world.poolCenter.x, z: world.trainCollider.maxZ + 0.25 },
          inBeam,
          slOverload,
          cfg.parasiteDrainPerSec,
        );
        if (pRes.heatDrained > 0) {
          thermalHeat = Math.max(0, thermalHeat - pRes.heatDrained);
        }
        if (pRes.roastedOff) {
          p.group.visible = false;
          totalKills++;
          p3dRoot.dataset.kills = String(totalKills);
          spawnSparks(p.x, 0.6, p.z, 10);
          spawnDamagePopup('☀ 烤除寄生蚤!', p.x, 1.5, p.z, 'weakspot');
          continue;
        }
        p.group.visible = true;
        p.group.position.set(p.x, p.attachedTo !== 'none' ? 0.85 : Math.abs(Math.sin(nowSec * 18 + p.animPhase)) * 0.14, p.z);
        p.group.rotation.y = p.yaw;
        p.coreMat.emissiveIntensity = inBeam ? 6.5 : 2.8;
      }

      // =====================================================================
      // Pack 7 #2 New Enemy 2: 過載自爆獸 (Charge; Knee Hit Cripples; Explodes Heat -> Drains Zone Heat!)
      // =====================================================================
      for (const bm of world.bombers) {
        if (!bm.active || opening || Math.hypot(bm.x-playerGroup.position.x,bm.z-playerGroup.position.z)>25) continue;
        if (bm.hitFlashSec > 0) bm.hitFlashSec = Math.max(0, bm.hitFlashSec - dt);
        const tx = viewMode === 'exterior' ? playerGroup.position.x : world.rearSiegeTarget.x;
        const tz = viewMode === 'exterior' ? playerGroup.position.z : world.rearSiegeTarget.z;
        const moveDt = dt * searchlightSpeedMultiplier(litBySearchlight(bm), slOverload, false, cfg);
        const bmRes = stepOverloadBomberLogic(bm, moveDt, tx, tz, world.colliders, world.bounds);
        const safeBm = enforceNoTrainWallClip(bm.x, bm.z, bm.radius, world.trainCollider, world.bounds);
        bm.x = safeBm.x;
        bm.z = safeBm.z;

        if (bmRes.detonatedOnContact) {
          bm.group.visible = false;
          alertEls[bm.id]?.classList.add('hidden');
          const det = computeBomberDetonationThermalDelta(thermalHeat, modBonus.thermalCap, cfg.bomberHeatBurst, cfg.bomberHeatDrain);
          thermalHeat = det.finalHeat;
          if (Math.hypot(playerGroup.position.x - bm.x, playerGroup.position.z - bm.z) < 4.5) {
            damagePlayer(28);
          }
          spawnIceBurst(bm.x, 1.1, bm.z, 24, 7.5);
          playAudioAsset(iceCrackAudio);
          spawnDamagePopup(`💥 自爆抽乾 -${Math.round(det.netDrain)}熱`, bm.x, 2.3, bm.z, 'weakspot');
          continue;
        }
        bm.group.visible = viewMode === 'interior' || hasLineOfSightXZ(playerGroup.position.x, playerGroup.position.z, bm.x, bm.z, world.colliders);
        bm.group.position.set(bm.x, bm.crippled ? -0.18 : Math.abs(Math.sin(nowSec * 14 + bm.animPhase)) * 0.1, bm.z);
        bm.group.rotation.y = bm.yaw;
        bm.coreMat.emissiveIntensity = bm.hitFlashSec > 0 ? 7.5 : 2.8 + Math.sin(nowSec * 12) * 1.2;
        for (const km of bm.kneeMats) {
          km.emissive.setHex(bm.crippled ? 0x64748b : 0xfacc15);
          km.emissiveIntensity = bm.crippled ? 0.3 : 2.2;
        }
        const bEl = alertEls[bm.id];
        if (bEl) {
          const sc = projectToScreen(bm.x, 2.45, bm.z);
          if (viewMode === 'exterior' && bm.group.visible && sc.visible) {
            bEl.classList.remove('hidden');
            bEl.textContent = bm.crippled ? '🦵 癱瘓' : '💥 自爆';
            bEl.style.left = `${sc.x}px`;
            bEl.style.top = `${sc.y}px`;
          } else {
            bEl.classList.add('hidden');
          }
        }
      }

      // =====================================================================
      // Pack 7 #1: Lost Pack Pressure, Thaw Channeling, Carry Deposit & World Markers
      // =====================================================================
      const nearPack = findNearestLostPack();
      let thawingNow = false;
      if (nearPack && (keys.has('KeyE') || thawPointerId !== null)) {
        const thawRes = stepLostPackThaw(nearPack, true, isPlayerMovingNow, mouseDown || meleeFlashTimer > 0, dt);
        if (thawRes.completed) {
          carryingPack = nearPack;
          p3dRoot.dataset.carryingPack = 'true';
          syncLostPack3DMeshes();
          spawnDamagePopup('🎒 扛起遺落包（僅能手槍/近戰，快回車！）', nearPack.x, 2.0, nearPack.z, 'weakspot');
        } else if (nearPack.state === 'thawing') {
          thawingNow = true;
          thawBarWrapEl.classList.remove('hidden');
          thawBarLabelEl.textContent = `🔥 融冰引導中 ${(nearPack.thawProgressSec / nearPack.thawDurationSec * 100).toFixed(0)}%（勿移動/開火）`;
          thawBarFillEl.style.width = `${Math.min(100, (nearPack.thawProgressSec / nearPack.thawDurationSec) * 100).toFixed(1)}%`;
        }
      } else {
        for (const lp of lostPacks) {
          if (lp.state === 'thawing') {
            lp.state = 'ground';
            lp.thawProgressSec = 0;
          }
        }
      }
      if (!thawingNow) thawBarWrapEl.classList.add('hidden');

      // Deposit carried pack when returning to train boarding zone or interior!
      if (carryingPack && (isNearBoardingPoint() || viewMode === 'interior')) {
        const recovered = carryingPack.items.length;
        for (const it of carryingPack.items) {
          if (it === 'blueprint') {
            blackBlueprints++;
            sharedSalvage += 4;
          } else if (!addItemToBackpack(it)) {
            sharedSalvage += 2;
          } else {
            sharedSalvage += 1;
          }
        }
        carryingPack.state = 'recovered';
        expeditionPacks = expeditionPacks.filter((p) => p.state !== 'recovered');
        syncStationLostPacks();
        p3dRoot.dataset.salvage = String(sharedSalvage);
        p3dRoot.dataset.blueprints = String(blackBlueprints);
        lastBackpackSig = '';
        lastModulesSig = '';
        syncLostPack3DMeshes();
        spawnDamagePopup(`✅ 遺落包回收成功！（${recovered} 件入庫）`, playerGroup.position.x, 2.2, playerGroup.position.z, 'weakspot');
      }

      for (let i = 0; i < lostPacks.length && i < 2; i++) {
        const lp = lostPacks[i];
        const lpInBeam = litBySearchlight(lp);
        const wasPaused = lp.overloadPauseSec > 0;
        const tick = stepLostPackPressure(lp, dt, false, lpInBeam, slOverload, cfg.lostPackOverloadPauseSec);
        if (!wasPaused && tick.overloadPaused) {
          spawnDamagePopup(`⚡ 守屍暫停 ${cfg.lostPackOverloadPauseSec}s`, lp.x, 1.9, lp.z, 'weakspot');
        }
        const mk = packMarkerEls[i];
        if (mk && viewMode === 'exterior' && (lp.state === 'ground' || lp.state === 'thawing')) {
          const sc = projectToScreen(lp.x, 1.35, lp.z);
          if (sc.visible) {
            mk.classList.remove('hidden');
            mk.classList.toggle('is-fuzzy', tick.markerFuzzy);
            mk.classList.toggle('is-paused', tick.overloadPaused);
            mk.textContent = tick.overloadPaused
              ? `⚡ 遺落包 ${Math.ceil(lp.overloadPauseSec)}s`
              : tick.markerFuzzy
                ? '❄ 埋雪區\n探照燈掃描'
                : `🧊 遺落包(${lp.items.length}) 守屍中`;
            mk.style.left = `${sc.x}px`;
            mk.style.top = `${sc.y}px`;
          } else {
            mk.classList.add('hidden');
          }
        } else if (mk) {
          mk.classList.add('hidden');
        }
      }
      syncLostPack3DMeshes();

      // Organ Drops Float Animation
      for (const d of world.organDrops) {
        if (!d.active) continue;
        d.group.rotation.y += dt * 2.2;
        d.group.position.y = 0.72 + Math.sin(nowSec * 4.0) * 0.12;
      }

      // Contextual Key Hint Chip
      let promptKey = 'E';
      let promptText = '';
      const loose = nearestDrop();
      pickup.hidden = !(loose && viewMode === 'interior' && nearTurret() && mannedStation === 'none');
      if (mannedStation !== 'none') {
        promptKey = 'Esc';
        promptText = mannedStation === 'turret' ? '🎯 離座' : '🔦 關燈';
      } else if (loose && !nearPack && !(viewMode === 'interior' && nearTurret())) {
        promptText = '拾取 ' + ITEM_META[loose.kind].name;
      } else if (viewMode === 'interior') {
        if (nearTurret()) promptText = '操縱機槍塔';
        else if (isNearInteriorDoor() && hintUses.exit < cfg.hintAutoHideUses) {
          promptText = '🚪';
        }
      } else {
        const nearOrg = findNearestOrganDrop();
        const nearCr = findNearestCrate();
        if (nearPack && (nearPack.state === 'ground' || nearPack.state === 'thawing')) {
          promptKey = '按住E';
          promptText = '🧊 融冰回收';
        } else if (nearOrg) {
          promptText = ITEM_META[nearOrg.kind].name;
        } else if (nearCr && nearCr.items[0] === caches[curNode.industry].item) {
          promptText = caches[curNode.industry].name + (curNode.industry === 'ruin' ? ' ⚠ 圍攻' : '');
        } else if (nearCr) {
          promptText = '📦';
        } else if (isNearBoardingPoint()) {
          promptText = carryingPack ? '🎒 繳交遺落包' : '🚂 登車撤離';
        }
      }

      if (promptText) {
        promptKeyEl.textContent = promptKey;
        promptTextEl.textContent = promptText;
        promptChipEl.classList.remove('hidden');
      } else {
        promptChipEl.classList.add('hidden');
      }

      // HUD Metric Updates
      hpFillEl.style.width = `${Math.round((playerHp / maxHpNow) * 100)}%`;
      hpValEl.textContent = `${Math.round(playerHp)}`;
      tempIconEl.textContent = inPool ? '☀' : '❄';
      tempFillEl.style.width = `${Math.round(bodyTemp)}%`;
      tempValEl.textContent = String(Math.round(bodyTemp));
      staminaFillEl.style.width = `${Math.round((stamina / cfg.playerMaxStamina) * 100)}%`;
      staminaValEl.textContent = String(Math.round(stamina));
      p3dRoot.dataset.hp = String(Math.round(playerHp));
      p3dRoot.dataset.temp = String(Math.round(bodyTemp));
      p3dRoot.dataset.stamina = String(Math.round(stamina));

      // Pack 7 Risk Zone Pill, Low-Heat Escalation, Emergency Valve & Overload Button Sync
      const lootZone = RISK_ZONE_META[effRiskInfo.baseZone];
      riskPillEl.className = `p3d-risk-pill is-${effRiskInfo.baseZone}`;
      riskPillEl.textContent = `${lootZone.badge.split(' ')[0]} ${lootZone.lootMul.toFixed(1)}×${effRiskInfo.escalated ? ' ▲' : ''}`;
      p3dRoot.dataset.riskZone = effRiskZone;
      p3dRoot.dataset.riskEscalated = effRiskInfo.escalated ? 'true' : 'false';
      const showValve = riskMeta.highRiskValveEnabled && !emergencyValveUsed;
      btnValve.classList.toggle('hidden', !showValve);
      const lowHeat = thermalHeat < cfg.searchlightOverloadHeatCost;
      btnOverload.disabled = !slActive || slOverload || searchlightOverloadCooldown > 0 || lowHeat;
      btnOverload.innerHTML =
        searchlightOverloadTimer > 0
          ? `<span>⚡ ${Math.ceil(searchlightOverloadTimer)}s</span>`
          : searchlightOverloadCooldown > 0
            ? `<span>⏳ ${Math.ceil(searchlightOverloadCooldown)}s</span>`
            : lowHeat ? '<span>熱不足</span>' : '<span>⚡ Q</span>';

      // Thermal Needle & LED
      const needleDeg = -90 + (Math.min(modBonus.thermalCap, thermalHeat) / modBonus.thermalCap) * 180;
      heatNeedleEl.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 40 40)`);
      heatValEl.textContent = String(Math.round(thermalHeat));
      thermalPillEl.classList.toggle('is-warn', thermalZone === 'warn');
      thermalPillEl.classList.toggle('is-danger', thermalZone === 'danger');
      heatLedEl.className = `p3d-led ${thermalZone === 'danger' ? 'is-red' : thermalZone === 'warn' ? 'is-amber' : 'is-green'}`;

      stormTimeEl.textContent = formatClock(stormTimer);
      stormBannerEl.classList.toggle('is-warn', stormTimer <= 60 && stormTimer > 25);
      stormBannerEl.classList.toggle('is-danger', stormTimer <= 25);

      // Weapon / Station Ammo Pill & Reticle (Carry Mode -> Pistol/Melee indicator!)
      if (mannedStation === 'turret') {
        weaponIconEl.textContent = '🎯';
        ammoMagEl.textContent = String(turretMag);
        ammoResEl.textContent = String(turretReserve);
        ammoResWrapEl.style.display = '';
        reticleAmmoEl.textContent = turretReloadTimer > 0 ? 'R' : String(turretMag);
        const pct = turretReloadTimer > 0 ? 1 - turretReloadTimer / cfg.turretReloadSec : 0;
        reloadRingEl.style.strokeDashoffset = String(RING_CIRC * (1 - pct));
      } else if (mannedStation === 'searchlight') {
        weaponIconEl.textContent = '🔦';
        const slMult = Math.round((getDeviceMultiplier('searchlight') || 1) * 100);
        ammoMagEl.textContent = `${slMult}%`;
        ammoResWrapEl.style.display = 'none';
        reticleAmmoEl.textContent = '🔦';
        reloadRingEl.style.strokeDashoffset = String(RING_CIRC);
      } else {
        weaponIconEl.textContent = carryingPack ? '🎒🔫' : hasFlamethrower ? '🔥' : suppressorOn ? '🔇' : '🔫';
        ammoMagEl.textContent = String(ammoInMag);
        ammoResEl.textContent = String(reserveAmmo);
        ammoResWrapEl.style.display = '';
        p3dRoot.dataset.ammo = String(ammoInMag);
        reticleAmmoEl.textContent = reloadTimer > 0 ? 'R' : String(ammoInMag);
        reticleAmmoEl.classList.toggle('is-low', ammoInMag > 0 && ammoInMag <= 6);
        reticleAmmoEl.classList.toggle('is-empty', ammoInMag === 0);
        const pct = reloadTimer > 0 ? 1 - reloadTimer / cfg.reloadTimeSec : 0;
        reloadRingEl.style.strokeDashoffset = String(RING_CIRC * (1 - pct));
      }

      renderBackpack();
      renderWarnings();
      renderInteriorDock();
    } else if (phase === 'launching') {
      launchTimer = Math.max(0, launchTimer - dt);
      world.trainGroup.position.x += dt * 7.8;
      const t = 1 - launchTimer / cfg.launchFadeSec;
      world.iceBarrierGroup.scale.setScalar(Math.max(0.05, 1 - t * 0.95));
      if (launchTimer <= 0) {
        if (pendingNextNodeId) {
          const arrived = advanceToNextStation(expeditionMap, pendingNextNodeId);
          pendingNextNodeId = null;
          if (arrived) {
            applyCurrentStationToWorld(true);
          } else {
            triggerSettlement('launch');
          }
        } else {
          triggerSettlement('launch');
        }
      }
    }

    // Update Particle Pools, Gibs, Sound Wave Rings & Tracers (ZERO dynamic geometry allocations!)
    updateParticlePool(iceShardPool, dt);
    updateParticlePool(sparkPool, dt);
    updateParticlePool(flamePool, dt);
    updateParticlePool(smokePool, dt);
    updateParticlePool(scentPool, dt);
    updateParticlePool(steamPool, dt);
    updateParticlePool(gibPool, dt);
    p3dRoot.dataset.gibs = String(gibPool.reduce((acc, p) => acc + (p.life > 0 ? 1 : 0), 0));

    for (const sr of soundRingPool) {
      if (sr.life <= 0) continue;
      sr.life -= dt;
      if (sr.life <= 0) {
        sr.mesh.visible = false;
        continue;
      }
      const prog = 1 - sr.life / sr.maxLife;
      sr.mesh.scale.setScalar(0.35 + prog * sr.maxRadius);
      sr.mat.opacity = (1 - prog) * 0.4;
    }

    for (const tr of tracerPool) {
      if (tr.life <= 0) continue;
      tr.life -= dt;
      if (tr.life <= 0) tr.mesh.visible = false;
      else tr.mat.opacity = tr.life / tr.maxLife;
    }

    // Snowfall drift across expanded map
    if (cfg.snowEnabled) {
      const posAttr = world.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let sx = world.snowPositions[i * 3] - dt * 1.4;
        let sy = world.snowPositions[i * 3 + 1] - dt * 2.2;
        let sz = world.snowPositions[i * 3 + 2] + dt * 0.7;
        if (sy < 0 || Math.abs(sx-playerGroup.position.x)>34 || Math.abs(sz-playerGroup.position.z)>27) {
          sy = 10.8;
          sx = playerGroup.position.x + (Math.random() - 0.5) * 66;
          sz = playerGroup.position.z + (Math.random() - 0.5) * 48;
        }
        world.snowPositions[i * 3] = sx;
        world.snowPositions[i * 3 + 1] = sy;
        world.snowPositions[i * 3 + 2] = sz;
      }
      posAttr.needsUpdate = true;
    }

    // Update Damage Popups
    for (let i = damagePopups.length - 1; i >= 0; i--) {
      const p = damagePopups[i];
      p.life -= dt;
      p.wy += dt * 1.3;
      if (p.life <= 0) {
        p.el.remove();
        damagePopups.splice(i, 1);
        continue;
      }
      const sc = projectToScreen(p.wx, p.wy, p.wz);
      p.el.style.left = `${sc.x}px`;
      p.el.style.top = `${sc.y}px`;
      p.el.style.opacity = String(Math.min(1, (p.life / p.maxLife) * 1.5));
    }

    // 4B + 5A #8 Fixed 45° Isometric Camera Follow (Never rotates inside interior!)
    let interactBoost = 0;
    if (phase === 'playing' && !paramsOpen && !routeModalOpen && mannedStation === 'none') {
      if (viewMode === 'interior') {
        const selSlot = getSlotById(selectedSlotId);
        const slotDist = Math.hypot(playerGroup.position.x - selSlot.x, playerGroup.position.z - selSlot.z);
        if (slotDist <= 2.3) interactBoost = cfg.cameraZoomInteractBoost;
      } else if (findNearestCrate() || findNearestOrganDrop()) {
        interactBoost = cfg.cameraZoomInteractBoost * 0.75;
      }
    }
    const desiredZoom = Math.min(cfg.cameraZoomMax, targetZoom + interactBoost);
    camera.zoom += (desiredZoom - camera.zoom) * Math.min(1, dt * 6.5);
    camera.updateProjectionMatrix();

    let desiredX = playerGroup.position.x;
    let desiredY = viewMode === 'interior' ? 1.85 : 0.9;
    let desiredZ = playerGroup.position.z;
    if (mannedStation === 'turret') {
      desiredX = world.turretOrigin.x + Math.sin(turretYaw) * 3.5;
      desiredZ = world.turretOrigin.z + Math.cos(turretYaw) * 3.5 + 3.5;
      desiredY = 1.0;
    } else if (mannedStation === 'searchlight') {
      desiredX = world.searchlightOrigin.x + Math.sin(searchlightYaw) * 4.5;
      desiredZ = world.searchlightOrigin.z + Math.cos(searchlightYaw) * 4.5 + 3.5;
      desiredY = 1.0;
    }

    camTarget.x += (desiredX - camTarget.x) * Math.min(1, dt * cfg.cameraFollowLerp);
    camTarget.y += (desiredY - camTarget.y) * Math.min(1, dt * cfg.cameraFollowLerp);
    camTarget.z += (desiredZ - camTarget.z) * Math.min(1, dt * cfg.cameraFollowLerp);

    const shake = cfg.screenShakeEnabled && camShakeTimer > 0 ? (Math.random() - 0.5) * 0.22 : 0;
    const tiltRad = (cfg.cameraTiltDeg * Math.PI) / 180;
    const dist = 30;
    const hDist = Math.cos(tiltRad) * dist;
    const vDist = Math.sin(tiltRad) * dist;
    camera.position.set(
      camTarget.x + hDist * 0.707 + shake,
      camTarget.y + vDist,
      camTarget.z + hDist * 0.707 + shake,
    );
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
    updateTerrain(nowSec,playerGroup.position,camera);
    const nearTrain = distanceToTrain() < 60;
    for (const lamp of trainLights) lamp.visible = nearTrain;

    guide.update(playerGroup.position, viewMode === 'exterior', projectToScreen);

    defenseView.update(defense, nowSec, viewMode === 'interior' ? playerGroup.position : null);
    bloom.draw(elapsed, world.trainInteriorGroup.visible);
  };

  animate();
}
