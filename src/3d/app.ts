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
  raw: { icon: '⚙', name: '加工原料', desc: '投入車廂加工機製造物資，或用於建造暖爐／醫療床。', cls: 'has-raw' },
  organ: { icon: '🧬', name: '凍結熱核器官', desc: '異獸掉落，投入解凍機可製成噴火步槍組件。', cls: 'has-organ' },
  scent: { icon: '💨', name: '氣味遮蔽劑', desc: '按 V 或點擊施放，立即驅散包抄的冰原狼群。', cls: 'has-scent' },
};

const DEVICE_META: Record<InteriorDeviceType, { icon: string; label: string; desc: string; rawCost: number }> = {
  empty: { icon: '＋', label: '空槽', desc: '從備用架零成本切入，或消耗原料建造新設備。', rawCost: 0 },
  searchlight: { icon: '🔦', label: '探照燈', desc: '自動掃描擴大保護圈並驅離光束內怪物（前區 +30%）。', rawCost: 0 },
  thaw: { icon: '🧪', label: '解凍機', desc: '解凍異獸器官產出噴火組件（中區 +25%）。', rawCost: 0 },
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
  document.title = 'Frost Factory · 裝甲雪國列車 6（?mode=3d）';
  let cfg: SnowTrainConfig = cloneSnowTrainConfig(DEFAULT_SNOW_TRAIN_CONFIG);
  let paramsOpen = false;
  let routeModalOpen = false;

  // Static pre-baked royalty-free audio assets (ZERO runtime Web Audio API synthesis!)
  const iceCrackAudio = new Audio('/audio/ice-crack.mp3');
  iceCrackAudio.preload = 'auto';
  iceCrackAudio.volume = 0.72;

  const iceMeltAudio = new Audio('/audio/ice-melt.mp3');
  iceMeltAudio.preload = 'auto';
  iceMeltAudio.volume = 0.78;

  const hitImpactAudio = new Audio('/audio/hit-impact.wav');
  hitImpactAudio.preload = 'auto';
  hitImpactAudio.volume = 0.62;

  rootEl.innerHTML = `
    <div id="p3d-root" class="p3d-root"
      data-fps="0" data-objects="0" data-ammo="${cfg.magazineSize}"
      data-flashlight="on" data-temp="100" data-frozen="0"
      data-melt="0" data-phase="playing" data-kills="0" data-hp="${cfg.playerMaxHp}"
      data-stamina="${cfg.playerMaxStamina}" data-suppressor="off" data-dodge="0"
      data-gibs="0" data-decals="0" data-ghost="" data-feed-bubbles="0" data-random-covers="0"
      data-stunned="0" data-heat="22" data-heat-zone="safe" data-siege="0"
      data-pool-radius="10.8" data-searchlight="auto" data-door-sealed="false" data-spare-rack="storage"
      data-flame="false" data-engine="on" data-view="exterior" data-station="none"
      data-stalker="lurk" data-wolves-flee="0" data-scent="0"
      data-front-hull="100" data-slot-selected="slot_mid_1"
      data-station-id="n_0_1" data-industry="mining" data-weather="clear_night"
      data-mutation="normal" data-upgrade-lv="1" data-stops-cleared="0"
      data-ruined-nodes="0" data-route-open="false">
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

      <!-- World-projected damage popups, creature alert badges & 5A machine feed prompt bubbles -->
      <div id="p3d-world-fx" class="p3d-world-fx">
        <div id="p3d-alert-beast_west" class="p3d-alert-bubble hidden">!</div>
        <div id="p3d-alert-beast_east" class="p3d-alert-bubble hidden">!</div>
        <div id="p3d-alert-stalker_0" class="p3d-alert-bubble hidden">👁</div>
        <div id="p3d-alert-wolf_0" class="p3d-alert-bubble hidden">?</div>
        <div id="p3d-alert-wolf_1" class="p3d-alert-bubble hidden">?</div>
        <div id="p3d-alert-wolf_2" class="p3d-alert-bubble hidden">?</div>
        <div id="p3d-feed-thaw" class="p3d-feed-bubble hidden"><span class="p3d-feed-icon">🧬</span><span>可投器官！</span></div>
        <div id="p3d-feed-processor" class="p3d-feed-bubble hidden"><span class="p3d-feed-icon">⚙</span><span>可投原料！</span></div>
        <div id="p3d-feed-turret" class="p3d-feed-bubble hidden"><span class="p3d-feed-icon">🔫</span><span>可補炮彈！</span></div>
      </div>

      <!-- 3A+5A+Pack 6 Icon + Number Top-Left HUD (Hover any pill for Tooltip!) -->
      <div class="p3d-top-left">
        <div id="p3d-stats-hud" class="p3d-stats-pill">
          <span>3D·v6</span>
          <span>FPS <strong id="p3d-fps-val">--</strong></span>
          <span>OBJ <strong id="p3d-obj-val">--</strong></span>
          <span>TRI <strong id="p3d-tri-val">--</strong></span>
        </div>
        <div class="p3d-hud-row">
          <div class="p3d-metric-pill" data-tip-title="❤ 生命值" data-tip-desc="歸零觸發緊急撤退；回到列車保護圈或醫療床自動回血。">
            <span>❤</span>
            <div class="p3d-mini-bar is-hp"><div id="p3d-hp-fill" style="width:100%"></div></div>
            <span id="p3d-hp-val">${cfg.playerMaxHp}</span>
          </div>
          <div class="p3d-metric-pill" data-tip-title="☀ 體溫值" data-tip-desc="離開保護圈降溫並凍結背包格，回保護圈迅速解凍。">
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
        <!-- Compact Thermal Needle Gauge + Tri-Color LED + Pack 6 Soft Protection Radius + Engine Cutoff -->
        <div id="p3d-thermal-pill" class="p3d-thermal-pill" data-tip-title="🔥 熱能池與軟保護圈" data-tip-desc="熱能越高保護圈越大，怪進圈燙傷退開、強怪硬衝扣熱能；進紅區會引來圍城。">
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
          <strong id="p3d-heat-val" style="font-size:14px;font-variant-numeric:tabular-nums;">22</strong>
          <span id="p3d-pool-radius-val" class="p3d-pool-radius-chip" data-tip-title="🛡 熱能輻射保護圈" data-tip-desc="半徑連動熱能池＋探照燈掃描擴圈；怪進圈燙傷退開，強怪硬衝扣熱能。">🛡 10.8m</span>
          <button id="p3d-btn-engine" class="p3d-btn" style="min-height:36px;min-width:44px;padding:0 7px;font-size:12px;" type="button" data-tip-title="🔥 引擎熄爐 [K]" data-tip-desc="長按 0.5 秒或按 K 關閉引擎降溫（保護圈會隨之縮小）。"><span>🔥K</span></button>
        </div>
      </div>

      <!-- Top-Center Storm Clock + Melt Goal + 4C Current Station Pill -->
      <div id="p3d-storm-banner" class="p3d-storm-banner" style="pointer-events:auto;" data-tip-title="⛈ 風暴倒數與融軌目標" data-tip-desc="歸零前需回車或燒燃料延時；集滿 3 份融軌材料即可發車。">
        <span>⛈</span>
        <span id="p3d-storm-time" class="p3d-storm-time">03:00</span>
        <span id="p3d-melt-pill" class="p3d-melt-pill">🔷 0/3</span>
        <span id="p3d-station-pill" class="p3d-station-pill">⛏ 礦業 · 🌌 · Lv1</span>
      </div>

      <!-- 3A Triple-Encoded Warning Tray (Color + Geometric Shape + Blink) -->
      <div id="p3d-warn-tray" class="p3d-warn-tray"></div>

      <!-- Top-Right Icon Action Bar (>= 44x44px, Moths & Flare removed in Pack 6!) -->
      <div class="p3d-topbar-right">
        <button id="p3d-btn-route" class="p3d-btn is-first-guide" type="button" data-tip-title="🗺 驛站路線圖 [M]" data-tip-desc="開啟或關閉遠征分叉路線圖（再按 M 即可關閉）。"><span>🗺 M</span></button>
        <button id="p3d-btn-view" class="p3d-btn is-accent is-first-guide" type="button" data-tip-title="🚂 車廂剖面 [E]" data-tip-desc="進車廂鎖門隔絕怪物，管理 5 裝置平面圖與零成本備用架。"><span>🚂 E</span></button>
        <button id="p3d-btn-flash" class="p3d-btn is-warm is-first-guide" type="button" data-tip-title="🔦 手電筒 [F]" data-tip-desc="開燈照明並凍結追獵者；關燈潛行避免驚醒冰封異獸。"><span>🔦 F</span></button>
        <button id="p3d-btn-suppressor" class="p3d-btn is-first-guide" type="button" data-tip-title="🔇 消音器 [T]" data-tip-desc="裝卸步槍消音器，將開火聲波警戒半徑由 16.5m 縮減至 7.2m。"><span>🔊 T</span></button>
        <button id="p3d-btn-burn" class="p3d-btn" type="button" data-tip-title="🛢 燃燒燃料 [B]" data-tip-desc="消耗 1 桶燃料立即延後風暴倒數 +30 秒。"><span>🛢 B</span></button>
        <button id="p3d-btn-scent" class="p3d-btn" type="button" data-tip-title="💨 氣味遮蔽 [V]" data-tip-desc="施放遮蔽霧氣，立刻驅散所有包抄側翼的冰原狼。"><span>💨 V</span></button>
        <button id="p3d-btn-params" class="p3d-btn" type="button" data-tip-title="⚙ 參數表" data-tip-desc="即時調整保護圈、探照燈擴圈、震屏開關與戰鬥數值。"><span>⚙</span></button>
        <a class="p3d-btn" href="/" data-tip-title="↩ 返回入口" data-tip-desc="離開 3D 裝甲雪國列車原型並返回模式入口頁。"><span>↩</span></a>
      </div>

      <!-- Contextual Key Hint Chip (Auto-hides after 3 proficient uses!) -->
      <button id="p3d-prompt-chip" class="p3d-prompt-chip hidden" type="button">
        <kbd id="p3d-prompt-key">E</kbd><span id="p3d-prompt-text">📦</span>
      </button>

      <!-- Pack 6 #5: Carriage UI A+D (Left Color-Coded 5-Slot Floorplan + Spare Rack | Right Compact Device Card) -->
      <div id="p3d-interior-dock" class="p3d-interior-dock hidden" role="region" aria-label="車廂平面配置與備用架">
        <div class="p3d-dock-head">
          <div style="display:flex;align-items:center;gap:6px;">
            <span>🚂 車廂配置</span>
            <span id="p3d-dock-hull" class="p3d-mat-chip">🛡 100%</span>
            <span id="p3d-dock-door-chip" class="p3d-zone-bonus is-good">🔒 鎖門</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button id="p3d-act-launch-top" class="p3d-btn is-warm" style="min-height:44px;padding:0 9px;" type="button" data-tip-title="🚂 破冰發車" data-tip-desc="集滿 3 份融軌材料後長按 0.5 秒開啟路線圖並發車。"><span>🚂 0/3</span></button>
            <button id="p3d-btn-exit-train" class="p3d-btn" style="min-height:44px;padding:0 9px;" type="button" data-tip-title="🚪 離開車廂" data-tip-desc="開門回到月台保護圈繼續搜刮與戰鬥。"><span>🚪 下車</span></button>
          </div>
        </div>
        <div class="p3d-dock-ad-grid">
          <!-- Left A: Train Floorplan (Rear Purple | Mid Amber | Front Blue) + Zero-Cost Spare Rack -->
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
          <!-- Right D: Selected Device Compact Card -->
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

      <!-- Bottom-Center 8-slot Icon Backpack -->
      <div class="p3d-bottom-hud">
        <div id="p3d-backpack-bar" class="p3d-backpack-bar"></div>
      </div>

      <!-- Bottom-Right Weapon / Manual Station Ammo Box -->
      <div id="p3d-ammo-box" class="p3d-ammo-box" data-tip-title="🔫 武器與彈藥" data-tip-desc="左鍵射擊、R 換彈、C／右鍵靜音近戰背刺、空格翻滾閃避。">
        <span id="p3d-weapon-icon">🔫</span>
        <strong id="p3d-ammo-mag">${cfg.magazineSize}</strong>
        <span id="p3d-ammo-res-wrap">/ <span id="p3d-ammo-res">${cfg.startingReserveAmmo}</span></span>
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

      <!-- 4C Slay-the-Spire Branching Station Route Map Modal -->
      <div id="p3d-route-modal" class="p3d-modal hidden" role="dialog" aria-label="驛站遠征路線圖">
        <div class="p3d-route-card">
          <div class="p3d-modal-head">
            <h3 id="p3d-route-title">🗺 遠征路線圖（發車前選下一站）</h3>
            <button id="p3d-route-close" class="p3d-btn" style="min-height:36px;" type="button"><span>✕</span></button>
          </div>
          <div class="p3d-route-body">
            <div id="p3d-route-canvas" class="p3d-route-svg-wrap"></div>
            <div id="p3d-route-legend" class="p3d-route-legend"></div>
          </div>
          <div class="p3d-modal-foot">
            <button id="p3d-route-new-seed" class="p3d-btn" type="button"><span>🎲 新遠征路線</span></button>
          </div>
        </div>
      </div>

      <!-- Settlement / 4C Emergency Retreat Screen Modal -->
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
            <a class="p3d-btn" href="/"><span>↩ 入口</span></a>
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
  const stationPillEl = rootEl.querySelector<HTMLElement>('#p3d-station-pill')!;
  const warnTrayEl = rootEl.querySelector<HTMLDivElement>('#p3d-warn-tray')!;
  const btnRoute = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-route')!;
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
  const dockCardIconEl = rootEl.querySelector<HTMLElement>('#p3d-card-icon')!;
  const dockSlotTitleEl = rootEl.querySelector<HTMLElement>('#p3d-dock-slot-title')!;
  const dockZoneBadgeEl = rootEl.querySelector<HTMLElement>('#p3d-dock-zone-badge')!;
  const dockCardDescEl = rootEl.querySelector<HTMLElement>('#p3d-card-desc')!;
  const dockCardMatsEl = rootEl.querySelector<HTMLDivElement>('#p3d-card-mats')!;
  const dockHullEl = rootEl.querySelector<HTMLElement>('#p3d-dock-hull')!;
  const btnLaunchTop = rootEl.querySelector<HTMLButtonElement>('#p3d-act-launch-top')!;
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
  const routeNewSeedBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-route-new-seed')!;
  const settleModalEl = rootEl.querySelector<HTMLDivElement>('#p3d-settle-modal')!;
  const settleCardEl = rootEl.querySelector<HTMLDivElement>('#p3d-settle-card')!;
  const settleTitleEl = rootEl.querySelector<HTMLElement>('#p3d-settle-title')!;
  const settleLootEl = rootEl.querySelector<HTMLElement>('#p3d-settle-loot')!;
  const settleKillsEl = rootEl.querySelector<HTMLElement>('#p3d-settle-kills')!;
  const settleTimeEl = rootEl.querySelector<HTMLElement>('#p3d-settle-time')!;
  const settleDetailEl = rootEl.querySelector<HTMLElement>('#p3d-settle-detail')!;
  const btnRetreat = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-retreat')!;
  const btnRestart = rootEl.querySelector<HTMLButtonElement>('#p3d-btn-restart')!;
  const paramsModalEl = rootEl.querySelector<HTMLDivElement>('#p3d-params-modal')!;
  const paramsBodyEl = rootEl.querySelector<HTMLDivElement>('#p3d-params-body')!;
  const paramsCloseBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-params-close')!;
  const paramsResetBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-params-reset')!;
  const paramsApplyBtn = rootEl.querySelector<HTMLButtonElement>('#p3d-params-apply')!;

  const alertEls: Record<string, HTMLDivElement> = {
    beast_west: rootEl.querySelector<HTMLDivElement>('#p3d-alert-beast_west')!,
    beast_east: rootEl.querySelector<HTMLDivElement>('#p3d-alert-beast_east')!,
    stalker_0: rootEl.querySelector<HTMLDivElement>('#p3d-alert-stalker_0')!,
    wolf_0: rootEl.querySelector<HTMLDivElement>('#p3d-alert-wolf_0')!,
    wolf_1: rootEl.querySelector<HTMLDivElement>('#p3d-alert-wolf_1')!,
    wolf_2: rootEl.querySelector<HTMLDivElement>('#p3d-alert-wolf_2')!,
  };

  const feedBubbleEls = {
    thaw: rootEl.querySelector<HTMLDivElement>('#p3d-feed-thaw')!,
    processor: rootEl.querySelector<HTMLDivElement>('#p3d-feed-processor')!,
    turret: rootEl.querySelector<HTMLDivElement>('#p3d-feed-turret')!,
  };

  // =========================================================================
  // Three.js Renderer, Scene & Isometric Orthographic Camera
  // =========================================================================
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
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

  // =========================================================================
  // Player Block Mesh + Flashlight SpotLight + Stealth Glow
  // =========================================================================
  const playerGroup = new THREE.Group();
  const spawnX = -3.8;
  const spawnZ = 0.35;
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
  let burnPopupCooldown = 0;

  // Player Weapon & Tactile Recoil
  let ammoInMag = cfg.magazineSize;
  let reserveAmmo = cfg.startingReserveAmmo;
  let reloadTimer = 0;
  let fireCooldown = 0;
  let muzzleFlashTimer = 0;
  let recoilOffset = 0;
  let camShakeTimer = 0;
  let hasFlamethrower = false;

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

  // Backpack
  let backpack: Array<LootItemKind | null> = Array.from({ length: cfg.backpackSlots }, () => null);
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
    const sr = soundRingPool[soundRingCursor];
    soundRingCursor = (soundRingCursor + 1) % soundRingPool.length;
    sr.mesh.position.set(wx, 0.05, wz);
    sr.mesh.scale.setScalar(0.35);
    sr.mat.color.setHex(colorHex);
    sr.mat.opacity = 0.78;
    sr.mesh.visible = true;
    sr.maxRadius = radius;
    sr.maxLife = Math.min(0.75, 0.28 + radius * 0.025);
    sr.life = sr.maxLife;

    // Two-stage acoustic alert across Beasts, Wolves & Stalker!
    for (const b of world.beasts) {
      if (b.state === 'dead') continue;
      const dist = Math.hypot(b.x - wx, b.z - wz);
      const nextStage = evaluateSoundAlert(b.alertStage, dist, radius);
      if (nextStage !== b.alertStage) {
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
        w.alertStage = nextStage;
        w.suspiciousX = wx;
        w.suspiciousZ = wz;
      }
    }
    if (world.stalker.state !== 'dead') {
      const dist = Math.hypot(world.stalker.x - wx, world.stalker.z - wz);
      const nextStage = evaluateSoundAlert(world.stalker.alertStage, dist, radius);
      if (nextStage !== world.stalker.alertStage) {
        world.stalker.alertStage = nextStage;
        world.stalker.suspiciousX = wx;
        world.stalker.suspiciousZ = wz;
      }
    }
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
    world.interiorSlots.find((s) => s.device === dev) ?? null;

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
    const heaterMult = getDeviceMultiplier('heater');
    const slActive = isSearchlightActive();
    const slMult = getDeviceMultiplier('searchlight');
    return computeThermalProtectionRadius(thermalHeat, heaterMult, slActive, slMult, cfg);
  };

  const isPlayerInLightPool = (): boolean => {
    if (viewMode === 'interior') return true;
    const r = getEffectiveLightPoolRadius();
    return Math.hypot(playerGroup.position.x - world.poolCenter.x, playerGroup.position.z - world.poolCenter.z) <= r;
  };

  const isSlotFrozen = (idx: number): boolean => idx >= cfg.backpackSlots - frozenSlotsCount;

  const countUsableItem = (kind: LootItemKind): number => {
    let n = 0;
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === kind && !isSlotFrozen(i)) n++;
    }
    return n;
  };

  const consumeUsableItem = (kind: LootItemKind): boolean => {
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
    if (thawState === 'running' || thawState === 'preheat') n++;
    if (procState === 'running') n++;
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
    const showAimReticle = phase === 'playing' && !paramsOpen && !routeModalOpen && (viewMode === 'exterior' || mannedStation !== 'none');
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
    if (phase !== 'playing' || viewMode === 'interior') return;
    hintUses.board++;
    viewMode = 'interior';
    mannedStation = 'none';
    mouseDown = false;
    sealCarriageDoorAndCutOffTracking();
    syncTrainVisualMode();
    playerGroup.position.set(world.interiorDoorPoint.x, world.interiorBounds.floorY, world.trackZ + 0.15);
    targetZoom = cfg.cameraZoomInterior;
    interiorDockEl.classList.remove('hidden');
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
    spawnDamagePopup('⚡ 翻滾', playerGroup.position.x, 1.75, playerGroup.position.z, 'normal');
  };

  /** 5B Silent Melee & Backstab Execution [C / Right-Click] — Stamina cost + Stagger + Backstab 2.8x! */
  const performMeleeAttack = () => {
    if (phase !== 'playing' || viewMode !== 'exterior' || mannedStation !== 'none') return;
    if (meleeCooldown > 0 || stamina < cfg.meleeCost) return;
    stamina = Math.max(0, stamina - cfg.meleeCost);
    meleeCooldown = cfg.meleeCooldownSec;
    meleeFlashTimer = 0.14;
    meleeSlashMesh.visible = true;

    const px = playerGroup.position.x;
    const pz = playerGroup.position.z;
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
    stormTimer += cfg.fuelExtendSec;
    spawnSparks(playerGroup.position.x, 1.0, playerGroup.position.z, 6);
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

  const feedThawOrgan = () => {
    if (phase !== 'playing' || !engineRunning) return;
    if (thawState === 'running' || thawState === 'ready') return;
    if (!consumeUsableItem('organ')) return;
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
    stationPillEl.textContent = `${indMeta.icon} ${indMeta.label.replace('驛站', '')} · ${wMeta.icon} · Lv${carriageUpgradeLv}`;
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
    activeEnemyProfile = buildStationEnemyProfile(cur);
    const wMeta = WEATHER_META[cur.weather];

    // Weather atmosphere (sky + fog color & density!)
    scene.background = new THREE.Color(wMeta.skyHex);
    (scene.fog as THREE.FogExp2).color.setHex(wMeta.fogHex);
    (scene.fog as THREE.FogExp2).density = cfg.fogDensity * wMeta.fogMul;

    // 5B Activate 30-50% Randomized Covers deterministically per station seed (Fixed POIs + zero dead ends!)
    const activeCoverIdxs = new Set(selectRandomizedCoverIndices(world.randomCovers.length, expeditionSeed + cur.depth * 97 + cur.laneIndex * 13));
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

    // Apply industry-tailored 8 loot crates
    const crateLayouts = buildStationCrateContents(cur, expeditionSeed);
    for (let i = 0; i < world.crates.length; i++) {
      const c = world.crates[i];
      c.opened = false;
      c.items = [...(crateLayouts[i] ?? ['melt', 'ammo'])];
      c.lidMesh.rotation.set(0, 0, 0);
      c.lidMesh.position.set(0, 0.78, 0);
      const col = c.items.includes('melt') ? 0x38bdf8 : c.items.includes('fuel') ? 0xf59e0b : c.items.includes('organ') ? 0xf43f5e : 0xa78bfa;
      c.beaconMat.color.setHex(col);
      c.beaconMat.emissive.setHex(col);
      c.beaconMat.emissiveIntensity = 1.35;
    }

    // Apply station enemy roster & mutation stats!
    const beastHp = Math.round(cfg.beastMaxHp * activeEnemyProfile.beastHpMul);
    for (let i = 0; i < world.beasts.length; i++) {
      const b = world.beasts[i];
      const active = i < activeEnemyProfile.activeBeasts;
      b.x = b.spawnX;
      b.z = b.spawnZ;
      b.yaw = b.spawnYaw;
      b.hp = active ? beastHp : 0;
      b.maxHp = beastHp;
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
      const active = i < activeEnemyProfile.activeWolves;
      w.x = w.spawnX;
      w.z = w.spawnZ;
      w.yaw = 0;
      w.hp = active ? cfg.wolfMaxHp : 0;
      w.maxHp = cfg.wolfMaxHp;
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
    world.stalker.hp = activeEnemyProfile.stalkerActive ? cfg.stalkerMaxHp : 0;
    world.stalker.maxHp = cfg.stalkerMaxHp;
    world.stalker.state = activeEnemyProfile.stalkerActive ? 'lurk' : 'dead';
    world.stalker.windupTimer = 0;
    world.stalker.attackCooldown = 0;
    world.stalker.warnPlayed = false;
    world.stalker.hitFlashSec = 0;
    world.stalker.alertStage = 'unaware';
    world.stalker.suspiciousX = world.stalker.spawnX;
    world.stalker.suspiciousZ = world.stalker.spawnZ;
    world.stalker.staggerTimer = 0;
    world.stalker.stuckTimer = 0;
    world.stalker.group.visible = activeEnemyProfile.stalkerActive;
    world.stalker.group.position.set(world.stalker.x, 0, world.stalker.z);
    alertEls.stalker_0.classList.add('hidden');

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

    lastBackpackSig = '';
    lastDockSig = '';
    lastWarnSig = '';
    syncStationHudAttributes();
    renderBackpack();
    syncCursorAndReticle();
  };

  const renderRouteMap = () => {
    const canDepartNow = emergencyRetreatPending || countUsableItem('melt') >= cfg.meltMaterialsRequired;
    const cur = getCurrentNode(expeditionMap);
    const selectable = getSelectableNextNodes(expeditionMap);

    routeTitleEl.textContent = emergencyRetreatPending
      ? `🚨 緊急撤退：選擇下一站（保留列車與 Lv${carriageUpgradeLv} 科技）`
      : canDepartNow
        ? `🗺 選擇下一站破冰發車（${cur.name} → 下層分叉）`
        : `🗺 遠征路線圖（需 🔷 ${countUsableItem('melt')}/${cfg.meltMaterialsRequired} 才可發車）`;

    const nodePos = (n: RouteNode): { xPct: number; yPct: number } => ({
      xPct: 12 + (n.depth / expeditionMap.maxDepth) * 76,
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
        const stroke = isHot ? '#38bdf8' : isVisitedEdge ? '#22c55e' : isRuinedEdge ? 'rgba(239,68,68,0.45)' : 'rgba(148,163,184,0.32)';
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
      const lane = LANE_META[n.lane];
      const w = WEATHER_META[n.weather];
      const mut = MUTATION_META[n.mutation];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `p3d-route-node is-${n.status}`;
      btn.dataset.nodeId = n.id;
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
        <div>${ind.icon} ${n.name}</div>
        <div class="p3d-route-node-tags">
          <span style="color:${lane.color}">${lane.icon}</span>
          <span>${w.icon}</span>
          <span>${mut.icon}</span>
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
      <span>種子 #${expeditionSeed} · 已過 ${expeditionMap.stopsCleared} 站 · ⛈ 吞噬 ${ruinedTotal} 分支 · ⚙ 升級 Lv${carriageUpgradeLv}${hasFlamethrower ? ' · 🔥 噴火' : ''}</span>
      <span>${selectable.length === 0 ? '🏁 終點站：破冰即完成遠征' : '⛏ 礦業 · 🌿 農業 · ⚙ 加工(+Lv) · 🏚 廢墟'}</span>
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
    const canDepart = emergencyRetreatPending || countUsableItem('melt') >= cfg.meltMaterialsRequired;
    if (!canDepart) return;
    const selectable = getSelectableNextNodes(expeditionMap);
    if (!selectable.some((n) => n.id === targetNodeId)) return;

    pendingNextNodeId = targetNodeId;
    openRouteModal(false);
    settleModalEl.classList.add('hidden');

    if (emergencyRetreatPending) {
      // Immediate emergency rail transfer to next stop (cargo dropped, train/tech preserved!)
      const next = advanceToNextStation(expeditionMap, targetNodeId);
      if (next) applyCurrentStationToWorld(false);
      return;
    }

    // Normal ice-break launch animation (1.5s fade + melt audio) -> arrive at chosen next station!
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
      // Already at final terminus -> retreat back to safe train platform at current stop (cargo dropped, tech kept!)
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

    if (outcome === 'launch') {
      settleTitleEl.textContent = '🚂 遠征破冰通關';
      settleDetailEl.textContent = `已破冰 ${expeditionMap.stopsCleared + 1} 站 · ⚙ 車廂 Lv${carriageUpgradeLv} · 🛡 ${Math.round(frontHullIntegrity)}%`;
    } else if (outcome === 'dead') {
      const cargoNow = backpack.filter((x) => x !== null).length;
      settleTitleEl.textContent = '🚨 失溫重傷：緊急撤退';
      settleDetailEl.textContent = `可丟棄本次背包 ${cargoNow} 件貨品緊急撤退，永久保留列車插槽、Lv${carriageUpgradeLv} 升級${hasFlamethrower ? '與噴火組件' : ''}！`;
    } else {
      const cargoNow = backpack.filter((x) => x !== null).length;
      settleTitleEl.textContent = '⛈ 風暴追上：緊急撤退';
      settleDetailEl.textContent = `丟棄背包 ${cargoNow} 件貨品立即轉移下一站，永久保留列車產線與科技！`;
    }
    settleLootEl.textContent = `${totalLootCollected}`;
    settleKillsEl.textContent = `${totalKills}`;
    settleTimeEl.textContent = formatClock(runElapsedSec);
    settleModalEl.classList.remove('hidden');
  };

  const triggerIceBreakLaunch = () => {
    if (phase !== 'playing') return;
    if (countUsableItem('melt') < cfg.meltMaterialsRequired) return;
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
      drop.active = true;
      drop.x = beast.x;
      drop.z = beast.z;
      drop.group.position.set(drop.x, 0.72, drop.z);
      drop.group.visible = true;
    }
  };

  const damagePlayer = (amount: number) => {
    if (phase !== 'playing' || viewMode === 'interior' || spawnGraceSec > 0 || dodgeIFrameTimer > 0) return;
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
  const fireManualTurret = () => {
    if (phase !== 'playing' || mannedStation !== 'turret') return;
    if (turretReloadTimer > 0 || turretFireCooldown > 0) return;
    if (turretMag <= 0) {
      triggerReload();
      return;
    }

    const slot = getSlotWithDevice('turret');
    const mult = slot ? evaluateDeviceZone('turret', slot.zone).multiplier : 1;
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

    if (hits.length > 0) {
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
    if (phase !== 'playing' || paramsOpen) return;
    if (mannedStation === 'turret') {
      fireManualTurret();
      return;
    }
    if (viewMode === 'interior') return;
    if (reloadTimer > 0 || fireCooldown > 0) return;
    if (ammoInMag <= 0) {
      triggerReload();
      return;
    }

    ammoInMag--;
    fireCooldown = 1 / Math.max(0.5, cfg.fireRatePerSec);
    muzzleFlashTimer = 0.055;
    muzzleFlashMesh.visible = true;
    recoilOffset = Math.min(0.32, recoilOffset + cfg.rifleRecoilKick);
    if (cfg.screenShakeEnabled) camShakeTimer = 0.06;

    const muzzlePos = new THREE.Vector3();
    muzzleFlashMesh.getWorldPosition(muzzlePos);

    // 5B Visual Gunshot Sound Wave Ring (Suppressor shrinks 16.5m -> 7.2m!)
    const soundRadius = suppressorOn ? cfg.suppressedSoundRadius : cfg.gunshotSoundRadius;
    emitSoundWave(playerGroup.position.x, playerGroup.position.z, soundRadius, suppressorOn ? 0x38bdf8 : 0xfbbf24);

    // Gunshot wakes nearby dormant beasts within active sound radius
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

    if (hasFlamethrower) {
      spawnFlameJet(muzzlePos.x, muzzlePos.y, muzzlePos.z, dir.x, dir.z);
      const halfConeCos = Math.cos(((cfg.flameConeDeg * 0.5) * Math.PI) / 180);
      const checkCone = (tx: number, tz: number) => {
        const dx = tx - playerGroup.position.x;
        const dz = tz - playerGroup.position.z;
        const dist = Math.hypot(dx, dz);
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
      if (hitAnyFlame) playAudioAsset(hitImpactAudio);
      if (ammoInMag === 0 && reserveAmmo > 0) triggerReload();
      return;
    }

    // Standard Rifle Raycast (with 5A Hit Feel + 5B Head/Body Part Damage + Gibs!)
    let maxDist = 26;
    for (const c of world.colliders) {
      if (!c.blocksBullets) continue;
      const t = rayIntersectBoxXZ(muzzlePos.x, muzzlePos.z, dir.x, dir.z, c);
      if (t !== null && t < maxDist) maxDist = t;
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
    if (world.stalker.state !== 'dead') targets.push(...world.stalker.hitMeshes);

    let hitPoint: THREE.Vector3 | null = null;
    for (const yOff of [0, 0.38, -0.22]) {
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
          hitPart?: 'head' | 'weakspot' | 'body' | 'shell';
        };
        const part = ud.hitPart ?? 'body';
        if (ud.swarmerId) {
          const sw = world.swarmers.find((s) => s.id === ud.swarmerId && s.active);
          if (sw) {
            const pd = computePartDamage(cfg.weakspotDamage, part === 'shell' ? 'body' : part, cfg.headshotDamageMul);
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
            const pd = computePartDamage(cfg.weakspotDamage, part === 'shell' ? 'body' : part, cfg.headshotDamageMul);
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
          const pd = computePartDamage(cfg.weakspotDamage, part === 'shell' ? 'body' : part, cfg.headshotDamageMul);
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
          if (part === 'weakspot' || part === 'head') {
            const pd = computePartDamage(
              cfg.weakspotDamage * (beast.state === 'stunned' ? cfg.beastOverheatDamageMul : 1),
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
            spawnDamagePopup('⚡0', hitPoint.x, hitPoint.y + 0.5, hitPoint.z, 'ricochet');
          }
          break;
        }
      }
    }

    const endPos = hitPoint ?? muzzlePos.clone().addScaledVector(dir, maxDist);
    spawnTracer(muzzlePos, endPos, suppressorOn ? 0x7dd3fc : 0xfef08a);
    if (ammoInMag === 0 && reserveAmmo > 0) triggerReload();
  };

  // =========================================================================
  // Context [E] Interaction (Loot Crate + 5B Auto-Unpack Ammo / Organ / Train)
  // =========================================================================
  const findNearestCrate = (): LootCrate3D | null => {
    if (viewMode !== 'exterior') return null;
    let best: LootCrate3D | null = null;
    let bestDist = Infinity;
    for (const c of world.crates) {
      if (c.opened && c.items.length === 0) continue;
      const d = Math.hypot(playerGroup.position.x - c.x, playerGroup.position.z - c.z);
      if (d <= c.interactRadius && d < bestDist) {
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

  const isNearBoardingPoint = (): boolean => {
    if (viewMode !== 'exterior') return false;
    return Math.hypot(playerGroup.position.x - world.boardingPoint.x, playerGroup.position.z - world.boardingPoint.z) <= world.boardingPoint.radius;
  };

  const isNearInteriorDoor = (): boolean => {
    if (viewMode !== 'interior') return false;
    return Math.hypot(playerGroup.position.x - world.interiorDoorPoint.x, playerGroup.position.z - world.interiorDoorPoint.z) <= world.interiorDoorPoint.radius;
  };

  const handleContextInteract = () => {
    if (phase !== 'playing' || paramsOpen) return;

    if (mannedStation !== 'none') {
      toggleMannedStation(mannedStation);
      return;
    }

    if (viewMode === 'interior') {
      if (isNearInteriorDoor()) {
        exitInterior();
      }
      return;
    }

    const organ = findNearestOrganDrop();
    if (organ) {
      if (addItemToBackpack('organ')) {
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
      let picked = 0;
      while (crate.items.length > 0) {
        const nextItem = crate.items[0];
        // 5B Auto-Unpack Picked Ammo directly into reserveAmmo (no backpack clutter / manual unpack!)
        if (nextItem === 'ammo') {
          crate.items.shift();
          reserveAmmo += cfg.ammoPackAmount;
          picked++;
          totalLootCollected++;
          spawnDamagePopup(`+${cfg.ammoPackAmount} 🔫`, crate.x, 1.35, crate.z, 'normal');
          continue;
        }
        if (!addItemToBackpack(nextItem)) break;
        crate.items.shift();
        picked++;
        totalLootCollected++;
      }
      if (picked > 0) {
        hintUses.loot++;
        spawnSparks(crate.x, 0.9, crate.z, 6);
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
    if (viewMode !== 'interior') return;
    const sel = getSlotById(selectedSlotId);
    const ev = evaluateDeviceZone(sel.device, sel.zone);
    const meta = DEVICE_META[sel.device];
    const melts = countUsableItem('melt');
    const organs = countUsableItem('organ');
    const raws = countUsableItem('raw');

    const sig = [
      sel.id,
      sel.device,
      mannedStation,
      thawState,
      procState,
      procRecipe,
      engineRunning,
      melts,
      organs,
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
    btnLaunchTop.disabled = melts < cfg.meltMaterialsRequired;
    const launchSpan = btnLaunchTop.querySelector('span');
    if (launchSpan) launchSpan.textContent = `🚂 ${melts}/${cfg.meltMaterialsRequired}`;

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
      `<span class="p3d-mat-chip">🧬 ${organs}</span>`,
      `<span class="p3d-mat-chip">🔷 ${melts}/${cfg.meltMaterialsRequired}</span>`,
    ];
    if (sel.device === 'turret') {
      matChips.push(`<span class="p3d-mat-chip">🔫 ${turretMag}/${turretReserve}</span>`);
    } else if (sel.device === 'searchlight') {
      matChips.push(`<span class="p3d-mat-chip">🛡 +${(cfg.searchlightExpandMeters * ev.multiplier).toFixed(1)}m</span>`);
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
      attachHoldAction(b, () => cfg.holdConfirmMs, onConfirm);
      dockActionsEl.appendChild(b);
    };

    // Device-specific quick operation buttons (Icon + Number!)
    if (sel.device === 'thaw') {
      addHoldBtn('p3d-act-thaw-feed', `🧬 投料 (${organs})`, 'is-accent', !engineRunning || organs <= 0 || thawState === 'running' || thawState === 'ready', '🧬 投入熱核器官', '長按 0.5 秒將異獸器官投入解凍機。', feedThawOrgan);
      addHoldBtn('p3d-act-thaw-preheat', thawState === 'preheat' ? '⏹ 停預熱' : '⚡ 預熱', '', !engineRunning || thawState === 'running' || thawState === 'ready', '⚡ 預熱解凍機', '預先加溫提高熱能池與保護圈半徑。', toggleThawPreheat);
      addHoldBtn('p3d-act-thaw-claim', '🔥 領取', 'is-warm', thawState !== 'ready', '🔥 領取噴火組件', '裝備熱浪噴射組件，步槍改為範圍火焰噴射！', claimThawReward);
    } else if (sel.device === 'processor') {
      addHoldBtn('p3d-act-proc-ammo', `🔫 +36 (${raws})`, '', !engineRunning || procState !== 'idle', '⚙ 加工步槍彈藥', '長按 0.5 秒加工製造 +36 發步槍備彈。', () => startProcessor('ammo'));
      addHoldBtn('p3d-act-proc-fuel', '🛢 +1', '', !engineRunning || procState !== 'idle', '⚙ 加工高熱燃料', '長按 0.5 秒製造 1 桶可延時風暴的高熱燃料。', () => startProcessor('fuel'));
      addHoldBtn('p3d-act-proc-scent', '💨 +1', 'is-accent', !engineRunning || procState !== 'idle', '⚙ 加工氣味遮蔽', '長按 0.5 秒製造驅散冰原狼群的氣味遮蔽劑。', () => startProcessor('scent'));
      addHoldBtn('p3d-act-proc-claim', '📦 領取', 'is-warm', procState !== 'ready', '📦 領取加工成品', '領取加工完成物資至背包或彈藥庫。', claimProcessorReward);
    } else if (sel.device === 'turret') {
      addHoldBtn(
        'p3d-act-man-turret',
        mannedStation === 'turret' ? '⏹ 離座' : `🎯 操縱 (${turretMag}/${turretReserve})`,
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
        '平時自動掃描擴圈驅怪，點此改為手動瞄準光束。',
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
  const renderBackpack = () => {
    const sig = `${frozenSlotsCount}|${backpack.map((x) => x ?? '_').join(',')}`;
    if (sig === lastBackpackSig) return;
    lastBackpackSig = sig;

    backpackBarEl.innerHTML = '';
    for (let i = 0; i < cfg.backpackSlots; i++) {
      const item = backpack[i];
      const frozen = isSlotFrozen(i);
      const meta = item ? ITEM_META[item] : null;
      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = `p3d-slot${meta ? ` ${meta.cls}` : ''}${frozen ? ' is-frozen' : ''}`;
      slotBtn.dataset.tipTitle = meta ? `${meta.icon} ${meta.name}${frozen ? '（已凍結）' : ''}` : `背包格 #${i + 1}${frozen ? '（已凍結）' : ''}`;
      slotBtn.dataset.tipDesc = frozen
        ? '體溫過低凍結鎖定中，請返回列車暖光池解凍後即可使用。'
        : meta
          ? meta.desc
          : '空背包格，可存放車外搜刮的物資。';
      slotBtn.innerHTML = `
        <span class="p3d-slot-idx">${i + 1}</span>
        <span class="p3d-slot-icon">${meta ? meta.icon : '·'}</span>
        ${frozen ? '<span class="p3d-slot-frost">❄</span>' : ''}
      `;
      slotBtn.addEventListener('click', () => {
        if (frozen || !item) return;
        if (item === 'fuel') burnFuelToExtend();
        else if (item === 'ammo') unpackAmmoPack();
        else if (item === 'scent') activateScentMask();
      });
      backpackBarEl.appendChild(slotBtn);
    }

    const melts = countUsableItem('melt');
    const fuels = countUsableItem('fuel');
    const scents = countUsableItem('scent');
    meltPillEl.textContent = `🔷 ${melts}/${cfg.meltMaterialsRequired}`;
    meltPillEl.classList.toggle('is-ready', melts >= cfg.meltMaterialsRequired);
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
    expeditionSeed = typeof customSeed === 'number' ? customSeed : ((expeditionSeed * 1664525 + 1013904223) >>> 0) % 90000 + 10000;
    expeditionMap = generateExpeditionMap(expeditionSeed);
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
    hasFlamethrower = false;
    gunMesh.material = gunMat;
    ammoBoxEl.classList.remove('is-flame');

    scentMaskTimer = 0;
    scentMistTick = 0;
    searchlightSweepPhase = 0;
    burnPopupCooldown = 0;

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

    applyCurrentStationToWorld(false);
  };

  // =========================================================================
  // Apply Config Live + Console API (`window.snowTrain`)
  // =========================================================================
  const applyConfigLive = () => {
    (scene.fog as THREE.FogExp2).density = cfg.fogDensity;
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
    getState: () => ({
      phase,
      viewMode,
      mannedStation,
      selectedSlotId,
      station: getCurrentNode(expeditionMap),
      carriageUpgradeLv,
      stopsCleared: expeditionMap.stopsCleared,
      hp: Math.round(playerHp),
      stamina: Math.round(stamina),
      suppressorOn,
      previewGhostDevice,
      spareRack: [...spareRack],
      poolRadius: getEffectiveLightPoolRadius(),
      searchlightActive: isSearchlightActive(),
      doorSealed: viewMode === 'interior',
      temp: Math.round(bodyTemp),
      frozenSlotsCount,
      flashlightOn,
      stalkerState: world.stalker.state,
      wolves: world.wolves.map((w) => ({ id: w.id, state: w.state, hp: w.hp, alert: w.alertStage })),
      scentMaskTimer: Number(scentMaskTimer.toFixed(1)),
      thermalHeat: Number(thermalHeat.toFixed(1)),
      thermalZone,
      activeSwarmers: getActiveSwarmerCount(),
      frontHullIntegrity: Math.round(frontHullIntegrity),
      hintUses: { ...hintUses },
      slots: world.interiorSlots.map((s) => ({ id: s.id, zone: s.zone, device: s.device })),
    }),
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
    if (phase !== 'playing' || paramsOpen || routeModalOpen) return;
    if ((e.target as HTMLElement)?.closest('.p3d-topbar-right, .p3d-top-left, .p3d-bottom-hud, .p3d-interior-dock, .p3d-prompt-chip, .p3d-modal')) {
      return;
    }
    if (e.button === 2 && viewMode === 'exterior' && mannedStation === 'none') {
      hasFreshAimSinceReset = true;
      updateAimFromMouse(e.clientX, e.clientY);
      performMeleeAttack();
      return;
    }
    if (e.button !== 0) return;
    if (viewMode === 'interior' && mannedStation === 'none') return;
    hasFreshAimSinceReset = true;
    updateAimFromMouse(e.clientX, e.clientY);
    mouseDown = true;
    fireWeapon();
  };
  const onPointerUp = (e: PointerEvent) => {
    if (e.button === 0) mouseDown = false;
  };
  const onContextMenu = (e: MouseEvent) => {
    if (phase === 'playing' && !paramsOpen && !routeModalOpen && viewMode === 'exterior') {
      e.preventDefault();
    }
  };
  const onWheel = (e: WheelEvent) => {
    if (paramsOpen || routeModalOpen || phase !== 'playing') return;
    e.preventDefault();
    targetZoom = Math.max(cfg.cameraZoomMin, Math.min(cfg.cameraZoomMax, targetZoom + (e.deltaY > 0 ? -0.08 : 0.08)));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (code === 'Escape') {
      if (paramsOpen) {
        openParamsModal(false);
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
    // 5A Fix: Pressing M while Route Map is open MUST toggle it CLOSED!
    if (code === 'KeyM' && !e.repeat && !paramsOpen && phase === 'playing') {
      openRouteModal(!routeModalOpen);
      return;
    }
    if (paramsOpen || routeModalOpen) return;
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
    if (code === 'KeyF') toggleFlashlight();
    else if (code === 'KeyT') toggleSuppressor();
    else if (code === 'KeyC') performMeleeAttack();
    else if (code === 'KeyE') handleContextInteract();
    else if (code === 'KeyR') triggerReload();
    else if (code === 'KeyB') burnFuelToExtend();
    else if (code === 'KeyV') activateScentMask();
    else if (code === 'KeyQ') unpackAmmoPack();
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
  routeNewSeedBtn.addEventListener('click', () => resetRun());
  btnView.addEventListener('click', () => {
    if (viewMode === 'interior') exitInterior();
    else enterInterior();
  });
  btnExitTrain.addEventListener('click', exitInterior);
  attachHoldAction(btnLaunchTop, () => cfg.holdConfirmMs, triggerIceBreakLaunch);
  btnFlash.addEventListener('click', toggleFlashlight);
  btnSuppressor.addEventListener('click', toggleSuppressor);
  btnBurn.addEventListener('click', burnFuelToExtend);
  btnScent.addEventListener('click', activateScentMask);
  attachHoldAction(btnEngine, () => cfg.holdConfirmMs, toggleEngineCutoff);
  promptChipEl.addEventListener('click', handleContextInteract);
  btnRetreat.addEventListener('click', executeEmergencyRetreat);
  btnRestart.addEventListener('click', () => resetRun());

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

  const animate = () => {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const nowSec = clock.elapsedTime;

    fpsAccum += dt;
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
    if (phase === 'playing' && !paramsOpen && !routeModalOpen) {
      runElapsedSec += dt;
      stormTimer = Math.max(0, stormTimer - dt);
      if (stormTimer <= 0) {
        triggerSettlement('storm');
      }

      // 5B Stamina regeneration when not rolling
      if (dodgeTimer <= 0) {
        stamina = Math.min(cfg.playerMaxStamina, stamina + cfg.staminaRegenPerSec * dt);
      }
      if (burnPopupCooldown > 0) burnPopupCooldown = Math.max(0, burnPopupCooldown - dt);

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

      if (dodgeTimer > 0 && viewMode === 'exterior') {
        dodgeTimer = Math.max(0, dodgeTimer - dt);
        const rollSpd = cfg.playerSpeed * cfg.dodgeSpeedMul;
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
        parkaMat.emissive.setHex(0x000000);
        parkaMat.emissiveIntensity = 0;
        p3dRoot.dataset.dodge = '0';

        if (moveX !== 0 || moveZ !== 0) {
          const len = Math.hypot(moveX, moveZ);
          const spd = viewMode === 'interior' ? cfg.playerInteriorSpeed : cfg.playerSpeed;
          const nx = playerGroup.position.x + (moveX / len) * spd * dt;
          const nz = playerGroup.position.z + (moveZ / len) * spd * dt;
          if (viewMode === 'interior') {
            playerGroup.position.x = Math.max(world.interiorBounds.minX, Math.min(world.interiorBounds.maxX, nx));
            playerGroup.position.z = Math.max(world.interiorBounds.minZ, Math.min(world.interiorBounds.maxZ, nz));
            playerGroup.position.y = world.interiorBounds.floorY;

            // Auto-select closest interior slot as player walks along the corridor!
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
            // 5B Subtle footstep sound wave rings outside safe pool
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

      // Mouse Raycast Aiming:
      // - 5A #8 Fixed 45° Interior View: Character faces mouse on interior floor plane!
      // - 5A #1 Turret / Searchlight: Smooth yaw with 1.5m near-distance deadzone & angular speed cap!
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

      // Pack 6 #4B: Searchlight Auto-Sweep (when installed + engine running) OR Manual Aim + Ground Beam Cone!
      const slActive = isSearchlightActive();
      const slMult = Math.max(0.8, getDeviceMultiplier('searchlight') || 1);
      const slRange = cfg.searchlightDistance * slMult * 0.78;
      if (slActive) {
        if (mannedStation !== 'searchlight') {
          searchlightSweepPhase += dt * cfg.searchlightSweepSpeed;
          const arcRad = (cfg.searchlightSweepArcDeg * Math.PI) / 180;
          searchlightYaw = Math.sin(searchlightSweepPhase) * arcRad;
        }
        world.searchlightYawGroup.rotation.y = searchlightYaw;
        world.searchlightSpot.intensity = cfg.searchlightIntensity * (mannedStation === 'searchlight' ? 1.15 : 0.85) * slMult;
        world.searchlightSpot.distance = slRange;
        world.searchlightSpot.target.position.set(
          world.searchlightOrigin.x + Math.sin(searchlightYaw) * 14,
          0.2,
          world.searchlightOrigin.z + Math.cos(searchlightYaw) * 14,
        );
        const showBeamGround = viewMode === 'exterior' || mannedStation === 'searchlight';
        world.searchlightBeamMesh.visible = showBeamGround;
        world.searchlightBeamMesh.rotation.y = searchlightYaw;
        world.searchlightBeamMesh.scale.set(slRange * 0.88, 1, slRange * 0.88);
        world.searchlightBeamMat.opacity = mannedStation === 'searchlight' ? 0.24 : 0.16;
        p3dRoot.dataset.searchlight = mannedStation === 'searchlight' ? 'manual' : 'auto';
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

      // Pack 6 #4A+B: Thermal Radiation Soft Protection Ring (Radius Linked Live to Thermal Pool + Searchlight!)
      const effPoolRadius = getEffectiveLightPoolRadius();
      const heatPulse = 1 + Math.sin(nowSec * (thermalZone === 'danger' ? 7.5 : 3.2)) * 0.018;
      world.poolGlowMesh.scale.set(effPoolRadius * 2.15, effPoolRadius * 2.15, 1);
      world.poolRingMesh.scale.set(effPoolRadius, effPoolRadius, 1);
      world.poolOuterRingMesh.scale.set(effPoolRadius * heatPulse, effPoolRadius * heatPulse, 1);
      const ringColorHex = thermalZone === 'danger' ? 0xff5a36 : thermalZone === 'warn' ? 0xfb923c : 0xffb347;
      world.poolRingMat.color.setHex(ringColorHex);
      world.poolOuterRingMat.color.setHex(ringColorHex);
      world.poolOuterRingMat.opacity = 0.16 + (thermalHeat / 100) * 0.24;
      poolRadiusValEl.textContent = `🛡 ${effPoolRadius.toFixed(1)}m`;
      p3dRoot.dataset.poolRadius = effPoolRadius.toFixed(1);

      const inPool = isPlayerInLightPool();
      const curNode = getCurrentNode(expeditionMap);
      const weatherMeta = WEATHER_META[curNode.weather];
      if (inPool) {
        bodyTemp = Math.min(100, bodyTemp + cfg.thawRatePerSec * dt);
        const medMult = getDeviceMultiplier('medbay');
        const healRate = cfg.safePoolHealPerSec * (viewMode === 'interior' && medMult > 0 ? 1 + 0.5 * medMult : 1);
        playerHp = Math.min(cfg.playerMaxHp, playerHp + healRate * dt);
      } else {
        const distFromPool = Math.max(
          0,
          Math.hypot(playerGroup.position.x - world.poolCenter.x, playerGroup.position.z - world.poolCenter.z) - effPoolRadius,
        );
        bodyTemp = Math.max(0, bodyTemp - (cfg.freezeRateBase + distFromPool * cfg.freezeRatePerMeter) * weatherMeta.freezeMul * dt);
      }

      // 3A Diegetic Frost Border Opacity!
      const frostRatio = Math.max(0, Math.min(1, (100 - bodyTemp) / 88));
      frostBorderEl.style.opacity = frostRatio.toFixed(2);

      const nextFrozen = Math.min(cfg.backpackSlots, Math.floor(((100 - bodyTemp) / 100) * cfg.backpackSlots + 0.001));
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

      // 3C+4C Machine Timers (Scaled by Front/Mid/Rear Zone Multiplier + Permanent Carriage Upgrade Lv!)
      const upgradeMul = 1 + (carriageUpgradeLv - 1) * 0.15;
      if (engineRunning) {
        if (thawState === 'running') {
          const mult = Math.max(0.5, getDeviceMultiplier('thaw') || 1) * upgradeMul;
          thawProgressSec += dt * mult;
          if (thawProgressSec >= cfg.thawOrganSec) {
            thawState = 'ready';
            thawProgressSec = cfg.thawOrganSec;
            lastDockSig = '';
          }
        }
        if (procState === 'running') {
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

      // 4A Armored Fortress Firebox Glow Pulse + Flared Smokestack Steam / Danger Smoke!
      const fireboxPulse = engineRunning ? 2.4 + (thermalHeat / 100) * 2.2 + Math.sin(nowSec * 7.2) * 0.55 : 0.35;
      world.fireboxGlowMat.emissiveIntensity = fireboxPulse;

      // Thermal Pool & Brighter Automatic Interior Lighting (5A Brighter Interior!)
      const activeMachines = getActiveMachineCount();
      thermalHeat = stepThermalPool(thermalHeat, activeMachines, engineRunning, dt, cfg);
      thermalZone = getThermalZone(thermalHeat, cfg);
      p3dRoot.dataset.heat = String(Math.round(thermalHeat));
      p3dRoot.dataset.heatZone = thermalZone;

      if (siegeCooldown > 0) siegeCooldown = Math.max(0, siegeCooldown - dt);
      if (thermalZone === 'danger') {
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
          il.intensity = viewMode === 'interior' ? 24 + pulse * 22 : 6;
        } else {
          il.color.setHex(0xffe6b8);
          il.intensity = viewMode === 'interior' ? 44 : 8;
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
        const hasOrgan = countUsableItem('organ') > 0 && thawState === 'idle';
        const hasRaw = countUsableItem('raw') > 0 && procState === 'idle';
        const canLoadTurret = (countUsableItem('ammo') > 0 || reserveAmmo >= 18) && turretReserve < 36;

        const updateFeedBubble = (el: HTMLDivElement, dev: InteriorDeviceType, show: boolean) => {
          const slot = getSlotWithDevice(dev);
          if (!show || !slot) {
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
        flashlightSpot.intensity = cfg.flashlightIntensity;
        flashlightSpot.distance = cfg.flashlightDistance;
      } else {
        flashlightSpot.intensity = 0;
      }

      const emitBurnFeedback = (wx: number, wz: number, text: string, style: 'weakspot' | 'normal' = 'weakspot') => {
        if (burnPopupCooldown > 0) return;
        burnPopupCooldown = 0.65;
        spawnSparks(wx, 0.9, wz, 5);
        spawnDamagePopup(text, wx, 1.85, wz, style);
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

        if (w.staggerTimer <= 0) {
          if (w.evadeTimer > 0 && inPool && scentMaskTimer <= 0 && viewMode === 'exterior') {
            const ev = computeAntiCheeseEvadeStep(
              w.x,
              w.z,
              playerGroup.position.x,
              playerGroup.position.z,
              world.poolCenter,
              effPoolRadius,
              cfg.wolfSpeed,
              dt,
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
            );
            tryingToMove = w.state === 'flank' || w.state === 'flee';
            if (res.biteDamage > 0) damagePlayer(res.biteDamage);
          }

          // 5A #5 1.5s Stuck Obstacle Unstuck / Vault Recovery
          stepStuckRecovery(w, prevX, prevZ, intentX, intentZ, tryingToMove, dt, world.colliders, world.bounds, cfg.enemyStuckSec);

          // Pack 6 #4A+B: Thermal Soft Ring Burn/Repel + Searchlight Beam Repel
          const pz = evaluateProtectionZoneEffect(
            w.x,
            w.z,
            w.radius,
            false,
            false,
            world.poolCenter,
            effPoolRadius,
            slActive,
            world.searchlightOrigin,
            searchlightYaw,
            slRange,
            dt,
            world.colliders,
            world.bounds,
            cfg,
          );
          if (pz.repelled) {
            w.x = pz.x;
            w.z = pz.z;
            if (pz.burnDamage > 0) {
              w.hp -= pz.burnDamage;
              w.hitFlashSec = Math.max(w.hitFlashSec, 0.12);
              emitBurnFeedback(w.x, w.z, '🔥 燙傷');
              if (w.hp <= 0) {
                w.state = 'dead';
                w.group.visible = false;
                totalKills++;
                p3dRoot.dataset.kills = String(totalKills);
                spawnIceBurst(w.x, 0.6, w.z, 10, 4.2);
                spawnGibsAndDecal(w.x, 0.5, w.z, 3, true);
                if (alertEls[w.id]) alertEls[w.id].classList.add('hidden');
                continue;
              }
            } else if (pz.inSearchlightBeam) {
              emitBurnFeedback(w.x, w.z, '☀ 驅離', 'normal');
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

        // 5B Line-of-Sight Occlusion: hide enemy mesh when occluded behind solid cover!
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

      // 2) Vision-Frozen Stalker (Searchlight Auto/Manual Freeze + Protection Zone A+B + No-Clip!)
      const searchlightFreezeCheck =
        slActive &&
        world.stalker.state !== 'dead' &&
        isPointInSearchlightBeam(
          world.stalker.x,
          world.stalker.z,
          world.searchlightOrigin.x,
          world.searchlightOrigin.z,
          searchlightYaw,
          slRange,
        );

      if (world.stalker.state !== 'dead') {
        if (world.stalker.staggerTimer > 0) world.stalker.staggerTimer = Math.max(0, world.stalker.staggerTimer - dt);
        const stPrevX = world.stalker.x;
        const stPrevZ = world.stalker.z;
        if (world.stalker.staggerTimer <= 0) {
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
            searchlightFreezeCheck,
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

          // Pack 6 #4A+B: Thermal Soft Ring Burn/Repel + Searchlight Repel
          const pz = evaluateProtectionZoneEffect(
            world.stalker.x,
            world.stalker.z,
            world.stalker.radius,
            false,
            false,
            world.poolCenter,
            effPoolRadius,
            slActive,
            world.searchlightOrigin,
            searchlightYaw,
            slRange,
            dt,
            world.colliders,
            world.bounds,
            cfg,
          );
          if (pz.repelled) {
            world.stalker.x = pz.x;
            world.stalker.z = pz.z;
            if (pz.burnDamage > 0) {
              world.stalker.hp -= pz.burnDamage;
              world.stalker.hitFlashSec = Math.max(world.stalker.hitFlashSec, 0.12);
              emitBurnFeedback(world.stalker.x, world.stalker.z, '🔥 燙傷');
              if (world.stalker.hp <= 0) {
                world.stalker.state = 'dead';
                world.stalker.group.visible = false;
                totalKills++;
                p3dRoot.dataset.kills = String(totalKills);
                spawnIceBurst(world.stalker.x, 1.3, world.stalker.z, 16, 5.2);
                spawnGibsAndDecal(world.stalker.x, 1.0, world.stalker.z, 4, true);
                alertEls.stalker_0.classList.add('hidden');
              }
            }
          }

          const safeSt = enforceNoTrainWallClip(world.stalker.x, world.stalker.z, world.stalker.radius, world.trainCollider, world.bounds);
          world.stalker.x = safeSt.x;
          world.stalker.z = safeSt.z;
        }

        if (world.stalker.state !== 'dead') {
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
      // 2A + 5A + 5B + Pack 6 Ice Beasts (Door-Seal + Soft Ring Heavy Ram Drain + Searchlight Repel + No-Clip!)
      // =====================================================================
      let stunnedCount = 0;
      for (const b of world.beasts) {
        if (b.state === 'dead') continue;
        if (b.staggerTimer > 0) b.staggerTimer = Math.max(0, b.staggerTimer - dt);
        if (b.evadeTimer > 0) b.evadeTimer = Math.max(0, b.evadeTimer - dt);
        if (b.shockCooldown > 0) b.shockCooldown = Math.max(0, b.shockCooldown - dt);

        const prevX = b.x;
        const prevZ = b.z;
        if (b.staggerTimer <= 0) {
          if (b.evadeTimer > 0 && inPool && viewMode === 'exterior' && b.state !== 'stunned') {
            const ev = computeAntiCheeseEvadeStep(
              b.x,
              b.z,
              playerGroup.position.x,
              playerGroup.position.z,
              world.poolCenter,
              effPoolRadius,
              cfg.beastSpeed,
              dt,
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

          // Pack 6 #4A+B: Soft Thermal Protection Ring (heavy beast hard-ram drains heat + burn recoil!) & Searchlight Repel
          const pz = evaluateProtectionZoneEffect(
            b.x,
            b.z,
            b.radius,
            true,
            b.shockCooldown <= 0 && b.state !== 'dormant',
            world.poolCenter,
            effPoolRadius,
            slActive,
            world.searchlightOrigin,
            searchlightYaw,
            slRange,
            dt,
            world.colliders,
            world.bounds,
            cfg,
          );
          if (pz.repelled) {
            b.x = pz.x;
            b.z = pz.z;
            if (pz.heatDrained > 0) {
              b.shockCooldown = 4.2;
              thermalHeat = Math.max(0, thermalHeat - pz.heatDrained);
              spawnSparks(b.x, 1.0, b.z, 10);
              playAudioAsset(iceCrackAudio);
              spawnDamagePopup(`⚡ 破圈 -${pz.heatDrained}熱`, b.x, 2.2, b.z, 'weakspot');
            } else if (pz.burnDamage > 0) {
              b.hp = Math.max(1, b.hp - pz.burnDamage * 0.5);
              b.hitFlashSec = Math.max(b.hitFlashSec, 0.1);
              emitBurnFeedback(b.x, b.z, '🔥 燙傷');
            } else if (pz.inSearchlightBeam && b.state !== 'stunned') {
              emitBurnFeedback(b.x, b.z, '☀ 驅離', 'normal');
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
          b.eyeMat.emissive.setHex(b.state === 'charge_windup' || b.state === 'charging' ? 0xff4500 : 0x38bdf8);
          for (const sm of b.shellMats) {
            sm.emissive.setHex(0x0b3552);
            sm.emissiveIntensity = 0.45;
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
              b.state === 'stunned'
                ? `🔥 ${b.stateTimer.toFixed(1)}s`
                : b.state === 'charging'
                  ? '⚡'
                  : b.state === 'dormant' && b.alertStage === 'suspicious'
                    ? '?'
                    : '!';
            badge.style.left = `${sc.x}px`;
            badge.style.top = `${sc.y}px`;
          } else {
            badge.classList.add('hidden');
          }
        }
      }
      p3dRoot.dataset.stunned = String(stunnedCount);

      // =====================================================================
      // 2B + 3C + 5A + Pack 6 Siege Swarmers (Protection Zone A+B + Zero Wall Clip!)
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
          const nx = sw.x + (dx / dist) * cfg.swarmerSpeed * dt;
          const nz = sw.z + (dz / dist) * cfg.swarmerSpeed * dt;
          const res = resolveCircleCollidersXZ(nx, nz, sw.radius, world.colliders, world.bounds);
          sw.x = res.x;
          sw.z = res.z;
          stepStuckRecovery(sw, prevX, prevZ, dx, dz, true, dt, world.colliders, world.bounds, cfg.enemyStuckSec);

          // Pack 6 #4A+B: Soft thermal ring burn/repel + Searchlight beam pushback
          const pz = evaluateProtectionZoneEffect(
            sw.x,
            sw.z,
            sw.radius,
            false,
            false,
            world.poolCenter,
            effPoolRadius * 0.85,
            slActive,
            world.searchlightOrigin,
            searchlightYaw,
            slRange,
            dt,
            world.colliders,
            world.bounds,
            cfg,
          );
          if (pz.repelled) {
            sw.x = pz.x;
            sw.z = pz.z;
            if (pz.burnDamage > 0) {
              sw.hp -= pz.burnDamage;
              sw.hitFlashSec = Math.max(sw.hitFlashSec, 0.1);
              if (sw.hp <= 0) {
                sw.active = false;
                sw.group.visible = false;
                totalKills++;
                p3dRoot.dataset.kills = String(totalKills);
                spawnIceBurst(sw.x, 0.5, sw.z, 8, 3.8);
                continue;
              }
            }
          }

          // Pack 6 #2: Guarantee zero clipping into train hull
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

      // Organ Drops Float Animation
      for (const d of world.organDrops) {
        if (!d.active) continue;
        d.group.rotation.y += dt * 2.2;
        d.group.position.y = 0.72 + Math.sin(nowSec * 4.0) * 0.12;
      }

      // Contextual Key Hint Chip (Auto-hides after 3 proficient uses!)
      let promptKey = 'E';
      let promptText = '';
      if (mannedStation !== 'none') {
        promptKey = 'Esc';
        promptText = mannedStation === 'turret' ? '🎯 離座' : '🔦 關燈';
      } else if (viewMode === 'interior') {
        if (isNearInteriorDoor() && hintUses.exit < cfg.hintAutoHideUses) {
          promptText = '🚪';
        }
      } else {
        const nearOrg = findNearestOrganDrop();
        const nearCr = findNearestCrate();
        if (nearOrg && hintUses.organ < cfg.hintAutoHideUses) {
          promptText = '🧬';
        } else if (nearCr && hintUses.loot < cfg.hintAutoHideUses) {
          promptText = '📦';
        } else if (isNearBoardingPoint() && hintUses.board < cfg.hintAutoHideUses) {
          promptText = '🚂';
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
      hpFillEl.style.width = `${Math.round((playerHp / cfg.playerMaxHp) * 100)}%`;
      hpValEl.textContent = String(Math.round(playerHp));
      tempIconEl.textContent = inPool ? '☀' : '❄';
      tempFillEl.style.width = `${Math.round(bodyTemp)}%`;
      tempValEl.textContent = String(Math.round(bodyTemp));
      staminaFillEl.style.width = `${Math.round((stamina / cfg.playerMaxStamina) * 100)}%`;
      staminaValEl.textContent = String(Math.round(stamina));
      p3dRoot.dataset.hp = String(Math.round(playerHp));
      p3dRoot.dataset.temp = String(Math.round(bodyTemp));
      p3dRoot.dataset.stamina = String(Math.round(stamina));

      // Thermal Needle & LED
      const needleDeg = -90 + (thermalHeat / 100) * 180;
      heatNeedleEl.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 40 40)`);
      heatValEl.textContent = String(Math.round(thermalHeat));
      thermalPillEl.classList.toggle('is-warn', thermalZone === 'warn');
      thermalPillEl.classList.toggle('is-danger', thermalZone === 'danger');
      heatLedEl.className = `p3d-led ${thermalZone === 'danger' ? 'is-red' : thermalZone === 'warn' ? 'is-amber' : 'is-green'}`;

      stormTimeEl.textContent = formatClock(stormTimer);
      stormBannerEl.classList.toggle('is-warn', stormTimer <= 60 && stormTimer > 25);
      stormBannerEl.classList.toggle('is-danger', stormTimer <= 25);

      // Weapon / Station Ammo Pill & Reticle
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
        weaponIconEl.textContent = hasFlamethrower ? '🔥' : suppressorOn ? '🔇' : '🔫';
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
      sr.mat.opacity = (1 - prog) * 0.72;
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
        if (sy < 0) {
          sy = 10.8;
          sx = (Math.random() - 0.5) * 66;
          sz = (Math.random() - 0.5) * 48 + 7;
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

    renderer.render(scene, camera);
  };

  animate();
}
