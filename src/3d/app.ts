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
  ThermalZone,
  getThermalZone,
  rayIntersectBoxXZ,
  resolveCircleCollidersXZ,
  resolveCirclePairXZ,
  shortestAngleDelta,
  stepBeastLogic,
  stepThermalPool,
} from './logic.ts';
import {
  IceBeast3D,
  LootCrate3D,
  LootItemKind,
  OrganDrop3D,
  SiegeSwarmer3D,
  buildSnowTrainWorld,
} from './sceneBuilder.ts';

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

interface DamagePopup {
  el: HTMLDivElement;
  wx: number;
  wy: number;
  wz: number;
  life: number;
  maxLife: number;
}

type RunPhase = 'playing' | 'launching' | 'settled';
type ProcRecipe = 'ammo' | 'fuel';

const ITEM_META: Record<LootItemKind, { icon: string; short: string; label: string; cls: string }> = {
  melt: { icon: '🔷', short: '融軌料', label: '融軌材料', cls: 'has-melt' },
  fuel: { icon: '🛢', short: '燃料', label: '暖爐燃料', cls: 'has-fuel' },
  ammo: { icon: '🔫', short: '彈藥包', label: '步槍彈藥包', cls: 'has-ammo' },
  raw: { icon: '⚙', short: '原料', label: '凍結加工原料', cls: 'has-raw' },
  organ: { icon: '🧬', short: '熱核官', label: '凍結熱核器官', cls: 'has-organ' },
};

const PLAYER_RADIUS = 0.48;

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

export function mountPrototype3D(rootEl: HTMLElement): void {
  document.title = 'Frost Factory · 雪國列車原型 2B（?mode=3d）';
  let cfg: SnowTrainConfig = cloneSnowTrainConfig(DEFAULT_SNOW_TRAIN_CONFIG);
  let paramsOpen = false;
  let carriageModalOpen = false;

  // Static pre-baked royalty-free MP3 assets (ZERO runtime Web Audio API synthesis!)
  const iceCrackAudio = new Audio('/audio/ice-crack.mp3');
  iceCrackAudio.preload = 'auto';
  iceCrackAudio.volume = 0.72;

  const iceMeltAudio = new Audio('/audio/ice-melt.mp3');
  iceMeltAudio.preload = 'auto';
  iceMeltAudio.volume = 0.78;

  rootEl.innerHTML = `
    <div id="p3d-root" class="p3d-root"
      data-fps="0" data-objects="0" data-ammo="${cfg.magazineSize}"
      data-flashlight="on" data-temp="100" data-frozen="0"
      data-melt="0" data-phase="playing" data-kills="0" data-hp="${cfg.playerMaxHp}"
      data-stunned="0" data-heat="22" data-heat-zone="safe" data-siege="0"
      data-flame="false" data-engine="on" data-carriage-open="false">
      <div id="p3d-canvas-host" class="p3d-canvas-host"></div>

      <!-- Red hit damage flash vignette -->
      <div id="p3d-hit-vignette" class="p3d-hit-vignette"></div>

      <!-- World-projected damage popups & beast alert/charge/stun badges -->
      <div id="p3d-world-fx" class="p3d-world-fx">
        <div id="p3d-alert-beast_west" class="p3d-alert-bubble hidden">!</div>
        <div id="p3d-alert-beast_east" class="p3d-alert-bubble hidden">!</div>
      </div>

      <!-- Top-left stats, vitals & 2B Thermal Pool Needle Gauge -->
      <div class="p3d-top-left">
        <div id="p3d-stats-hud" class="p3d-stats-pill">
          <span>雪國列車 2B</span>
          <span>FPS <strong id="p3d-fps-val">--</strong></span>
          <span>物件 <strong id="p3d-obj-val">--</strong></span>
          <span>面 <strong id="p3d-tri-val">--</strong></span>
        </div>
        <div class="p3d-status-card">
          <div class="p3d-meter-row">
            <span class="p3d-meter-label">生命 HP</span>
            <div class="p3d-meter-track"><div id="p3d-hp-fill" class="p3d-meter-fill is-hp" style="width:100%"></div></div>
            <span id="p3d-hp-val" class="p3d-meter-val">${cfg.playerMaxHp}</span>
          </div>
          <div class="p3d-meter-row">
            <span class="p3d-meter-label">體溫凍格</span>
            <div class="p3d-meter-track"><div id="p3d-temp-fill" class="p3d-meter-fill is-temp" style="width:100%"></div></div>
            <span id="p3d-temp-val" class="p3d-meter-val">100%</span>
          </div>
          <div class="p3d-zone-badge">
            <span id="p3d-zone-tag" class="p3d-zone-tag is-warm">☀ 暖橙光池（安全解凍）</span>
            <span id="p3d-light-tag" class="p3d-light-tag">🔦 手電筒 [F]: 開</span>
          </div>
        </div>
        <!-- 2B Thermal Pool Dashboard Gauge (Needle + Safe/Warn/Danger + Engine Cutoff) -->
        <div id="p3d-thermal-card" class="p3d-thermal-card">
          <svg class="p3d-gauge-svg" viewBox="0 0 80 46" aria-label="熱能池儀表板">
            <path d="M 10 40 A 30 30 0 0 1 40 10" fill="none" stroke="#22c55e" stroke-width="6" stroke-linecap="round" />
            <path d="M 40 10 A 30 30 0 0 1 64 22" fill="none" stroke="#f59e0b" stroke-width="6" />
            <path d="M 64 22 A 30 30 0 0 1 70 40" fill="none" stroke="#ef4444" stroke-width="6" stroke-linecap="round" />
            <g id="p3d-heat-needle" transform="rotate(-50 40 40)">
              <line x1="40" y1="40" x2="40" y2="14" stroke="#f8fafc" stroke-width="2.6" stroke-linecap="round" />
              <circle cx="40" cy="40" r="4" fill="#fb923c" />
            </g>
          </svg>
          <div class="p3d-thermal-info">
            <span id="p3d-heat-zone-label" class="p3d-thermal-zone is-safe">熱能 22 · 安全</span>
            <span id="p3d-heat-sub" style="color:#94a3b8;">運作機台 0/3 · 引擎運轉</span>
          </div>
          <button id="p3d-btn-engine" class="p3d-btn" style="min-height:36px;min-width:44px;padding:0 8px;margin-left:auto;font-size:11px;" type="button" title="按 K 切引擎熄爐降熱">🛑 熄爐 [K]</button>
        </div>
      </div>

      <!-- Top-center Storm Countdown & Track-Melt Material Goal -->
      <div id="p3d-storm-banner" class="p3d-storm-banner">
        <span style="font-size:12px;color:#94a3b8;font-weight:700;">⛈ 極寒風暴</span>
        <span id="p3d-storm-time" class="p3d-storm-time">03:00</span>
        <span id="p3d-melt-pill" class="p3d-melt-pill">🔷 融軌材料 0/3</span>
      </div>

      <!-- Top-right quick buttons -->
      <div class="p3d-topbar-right">
        <button id="p3d-btn-carriage" class="p3d-btn is-accent" type="button" title="靠近列車按 E 或點此開啟車廂產線">🏭 車廂 [C]</button>
        <button id="p3d-btn-flash" class="p3d-btn is-warm" type="button" title="按 F 切換手電筒開關">🔦 燈：開 [F]</button>
        <button id="p3d-btn-burn" class="p3d-btn" type="button" title="按 B 燒 1 份未結凍燃料延後風暴 +30s">🔥 燃料 [B]</button>
        <button id="p3d-btn-params" class="p3d-btn" type="button" title="開啟集中參數表（console: window.snowTrain）">⚙ 參數</button>
        <a class="p3d-btn" href="/" title="返回模式入口">↩ 入口</a>
      </div>

      <!-- Transient event toast -->
      <div id="p3d-toast" class="p3d-toast hidden"></div>

      <!-- Context [E] interact chip (Loot Crate / Pick Organ / Carriage UI / Launch Train) -->
      <button id="p3d-prompt-chip" class="p3d-prompt-chip hidden" type="button">
        <kbd>E</kbd><span id="p3d-prompt-text">互動</span>
      </button>

      <!-- Bottom-center 8-slot Backpack -->
      <div class="p3d-bottom-hud">
        <div id="p3d-backpack-bar" class="p3d-backpack-bar"></div>
        <div class="p3d-controls-hint">
          WASD 移動 · 滑鼠瞄準／左鍵射擊 · F 燈 · E 開箱／車廂／發車 · C 車廂產線 · K 熄爐降熱 · B 燒燃料 · Q 拆彈藥 · R 換彈
        </div>
      </div>

      <!-- Bottom-right weapon ammo indicator -->
      <div id="p3d-ammo-box" class="p3d-ammo-box">
        <span id="p3d-weapon-label">步槍</span>
        <strong id="p3d-ammo-mag">${cfg.magazineSize}</strong>
        <span>/ <span id="p3d-ammo-res">${cfg.startingReserveAmmo}</span></span>
      </div>

      <!-- Custom mouse crosshair with ammo pill & SVG reload ring -->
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

      <!-- 2B Carriage Production & Thermal Pool Modal (Mouse-Lock Isolated!) -->
      <div id="p3d-carriage-modal" class="p3d-modal hidden" role="dialog" aria-label="列車車廂產線與熱能控台">
        <div class="p3d-carriage-card">
          <div class="p3d-modal-head">
            <h3>🏭 列車產線車廂控台（解凍廂 ／ 加工廂 ／ 武裝廂）</h3>
            <button id="p3d-carriage-close" class="p3d-btn" style="min-height:38px;" type="button">✕ 關閉 Esc</button>
          </div>
          <div class="p3d-carriage-grid">
            <!-- Slot 1: 解凍廂 -->
            <div id="p3d-mod-thaw" class="p3d-mod-box">
              <h4><span>🧪 解凍廂</span><span id="p3d-thaw-status" style="font-size:11px;color:#7dd3fc;">待機</span></h4>
              <p class="p3d-mod-desc">投入異獸掉落的「🧬 凍結熱核器官」，解凍加工為「🔥 熱浪噴射組件」（步槍轉為範圍噴火＋碎冰）。</p>
              <div class="p3d-mod-progress"><div id="p3d-thaw-bar" class="p3d-mod-progress-fill" style="width:0%"></div></div>
              <div class="p3d-mod-actions">
                <button id="p3d-btn-feed-thaw" class="p3d-btn is-accent" type="button">🧬 投入熱核器官</button>
                <button id="p3d-btn-preheat-thaw" class="p3d-btn" type="button">⚡ 高壓解凍預熱（開機）</button>
                <button id="p3d-btn-claim-thaw" class="p3d-btn is-warm" type="button" disabled>🔥 領取熱浪噴射組件</button>
              </div>
            </div>

            <!-- Slot 2: 加工廂 -->
            <div id="p3d-mod-proc" class="p3d-mod-box">
              <h4><span>⚙ 加工廂</span><span id="p3d-proc-status" style="font-size:11px;color:#fbbf24;">待機</span></h4>
              <p class="p3d-mod-desc">投入「⚙ 凍結原料」（或餘料）即時壓製「🔫 步槍彈藥 +36」或「🛢 暖爐燃料 +1」。</p>
              <div class="p3d-mod-progress"><div id="p3d-proc-bar" class="p3d-mod-progress-fill" style="width:0%"></div></div>
              <div class="p3d-mod-actions">
                <button id="p3d-btn-proc-ammo" class="p3d-btn" type="button">⚙ 投料→彈藥 (+36)</button>
                <button id="p3d-btn-proc-fuel" class="p3d-btn" type="button">⚙ 投料→燃料 (+1)</button>
                <button id="p3d-btn-claim-proc" class="p3d-btn is-warm" type="button" disabled>📦 領取成品</button>
              </div>
            </div>

            <!-- Slot 3: 武裝廂 -->
            <div id="p3d-mod-armory" class="p3d-mod-box">
              <h4><span>🔫 武裝廂</span><span id="p3d-turret-status" style="font-size:11px;color:#94a3b8;">待機</span></h4>
              <p class="p3d-mod-desc">車頂雙管自動炮塔：自動鎖定並射擊範圍內異獸與圍城趨熱小怪，消耗炮塔備彈並產生熱能。</p>
              <div style="font-size:13px;font-weight:700;color:#e2e8f0;">炮塔彈倉：<strong id="p3d-turret-ammo" style="color:#7dd3fc;">${cfg.turretStartAmmo}</strong> 發</div>
              <div class="p3d-mod-actions">
                <button id="p3d-btn-turret-toggle" class="p3d-btn is-accent" type="button">▶ 啟動自動炮塔</button>
                <button id="p3d-btn-turret-reload" class="p3d-btn" type="button">🔫 裝填彈藥 (+${cfg.turretReloadBatch})</button>
              </div>
            </div>
          </div>
          <div class="p3d-carriage-foot">
            <div>
              <strong id="p3d-carriage-heat-summary">熱能池：22 / 100（安全區）</strong>
              <span style="color:#94a3b8;margin-left:8px;">開機台越多熱能越高，達 80 冒黑煙引趨熱小怪圍城</span>
            </div>
            <div style="display:flex;gap:8px;flex-shrink:0;">
              <button id="p3d-btn-engine-modal" class="p3d-btn" type="button">🛑 切引擎熄爐 [K]</button>
              <button id="p3d-btn-launch-modal" class="p3d-btn is-warm" type="button">🚂 破冰發車 (0/3)</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Settlement Screen Modal -->
      <div id="p3d-settle-modal" class="p3d-modal hidden" role="dialog" aria-label="停站搜刮結算畫面">
        <div id="p3d-settle-card" class="p3d-settle-card">
          <h2 id="p3d-settle-title" class="p3d-settle-title">🚂 破冰發車成功！</h2>
          <p id="p3d-settle-sub" class="p3d-settle-sub">列車已撞碎前方冰封路障，成功駛離雪地驛站。</p>
          <div class="p3d-settle-grid">
            <div class="p3d-settle-stat"><span>搜刮量</span><strong id="p3d-settle-loot">0 件</strong></div>
            <div class="p3d-settle-stat"><span>擊殺數</span><strong id="p3d-settle-kills">0 隻</strong></div>
            <div class="p3d-settle-stat"><span>本趟用時</span><strong id="p3d-settle-time">00:00</strong></div>
          </div>
          <div id="p3d-settle-detail" class="p3d-settle-detail"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <a class="p3d-btn" href="/">↩ 返回入口</a>
            <button id="p3d-btn-restart" class="p3d-btn is-warm" type="button">↻ 再跑一趟（重開）</button>
          </div>
        </div>
      </div>

      <!-- Centralized Parameter Table Modal -->
      <div id="p3d-params-modal" class="p3d-modal hidden" role="dialog" aria-label="雪國列車 3D 參數表">
        <div class="p3d-modal-card">
          <div class="p3d-modal-head">
            <h3>⚙ 雪國列車 3D 集中參數表（src/3d/config.ts）</h3>
            <button id="p3d-params-close" class="p3d-btn" style="min-height:36px;" type="button">✕</button>
          </div>
          <div id="p3d-params-body" class="p3d-modal-body"></div>
          <div class="p3d-modal-foot">
            <button id="p3d-params-reset" class="p3d-btn" type="button">還原預設值</button>
            <button id="p3d-params-apply" class="p3d-btn is-accent" type="button">套用參數</button>
          </div>
        </div>
      </div>
    </div>
  `;

  // DOM Handles
  const rootNode = document.getElementById('p3d-root') as HTMLElement;
  const hostEl = document.getElementById('p3d-canvas-host') as HTMLElement;
  const hitVignetteEl = document.getElementById('p3d-hit-vignette') as HTMLElement;
  const worldFxEl = document.getElementById('p3d-world-fx') as HTMLElement;
  const statsHudEl = document.getElementById('p3d-stats-hud') as HTMLElement;
  const fpsValEl = document.getElementById('p3d-fps-val') as HTMLElement;
  const objValEl = document.getElementById('p3d-obj-val') as HTMLElement;
  const triValEl = document.getElementById('p3d-tri-val') as HTMLElement;
  const hpFillEl = document.getElementById('p3d-hp-fill') as HTMLElement;
  const hpValEl = document.getElementById('p3d-hp-val') as HTMLElement;
  const tempFillEl = document.getElementById('p3d-temp-fill') as HTMLElement;
  const tempValEl = document.getElementById('p3d-temp-val') as HTMLElement;
  const zoneTagEl = document.getElementById('p3d-zone-tag') as HTMLElement;
  const lightTagEl = document.getElementById('p3d-light-tag') as HTMLElement;
  const thermalCardEl = document.getElementById('p3d-thermal-card') as HTMLElement;
  const heatNeedleEl = document.getElementById('p3d-heat-needle') as unknown as SVGGElement;
  const heatZoneLabelEl = document.getElementById('p3d-heat-zone-label') as HTMLElement;
  const heatSubEl = document.getElementById('p3d-heat-sub') as HTMLElement;
  const btnEngineEl = document.getElementById('p3d-btn-engine') as HTMLButtonElement;
  const stormBannerEl = document.getElementById('p3d-storm-banner') as HTMLElement;
  const stormTimeEl = document.getElementById('p3d-storm-time') as HTMLElement;
  const meltPillEl = document.getElementById('p3d-melt-pill') as HTMLElement;
  const btnFlashEl = document.getElementById('p3d-btn-flash') as HTMLButtonElement;
  const toastEl = document.getElementById('p3d-toast') as HTMLElement;
  const promptChipEl = document.getElementById('p3d-prompt-chip') as HTMLButtonElement;
  const promptTextEl = document.getElementById('p3d-prompt-text') as HTMLElement;
  const backpackBarEl = document.getElementById('p3d-backpack-bar') as HTMLElement;
  const ammoBoxEl = document.getElementById('p3d-ammo-box') as HTMLElement;
  const weaponLabelEl = document.getElementById('p3d-weapon-label') as HTMLElement;
  const ammoMagEl = document.getElementById('p3d-ammo-mag') as HTMLElement;
  const ammoResEl = document.getElementById('p3d-ammo-res') as HTMLElement;
  const reticleEl = document.getElementById('p3d-reticle') as HTMLElement;
  const reticleAmmoEl = document.getElementById('p3d-reticle-ammo') as HTMLElement;
  const reloadRingEl = document.getElementById('p3d-reload-ring') as unknown as SVGCircleElement;
  const fadeCurtainEl = document.getElementById('p3d-fade-curtain') as HTMLElement;
  const carriageModalEl = document.getElementById('p3d-carriage-modal') as HTMLElement;
  const modThawBoxEl = document.getElementById('p3d-mod-thaw') as HTMLElement;
  const thawStatusEl = document.getElementById('p3d-thaw-status') as HTMLElement;
  const thawBarEl = document.getElementById('p3d-thaw-bar') as HTMLElement;
  const btnFeedThawEl = document.getElementById('p3d-btn-feed-thaw') as HTMLButtonElement;
  const btnPreheatThawEl = document.getElementById('p3d-btn-preheat-thaw') as HTMLButtonElement;
  const btnClaimThawEl = document.getElementById('p3d-btn-claim-thaw') as HTMLButtonElement;
  const modProcBoxEl = document.getElementById('p3d-mod-proc') as HTMLElement;
  const procStatusEl = document.getElementById('p3d-proc-status') as HTMLElement;
  const procBarEl = document.getElementById('p3d-proc-bar') as HTMLElement;
  const btnProcAmmoEl = document.getElementById('p3d-btn-proc-ammo') as HTMLButtonElement;
  const btnProcFuelEl = document.getElementById('p3d-btn-proc-fuel') as HTMLButtonElement;
  const btnClaimProcEl = document.getElementById('p3d-btn-claim-proc') as HTMLButtonElement;
  const modArmoryBoxEl = document.getElementById('p3d-mod-armory') as HTMLElement;
  const turretStatusEl = document.getElementById('p3d-turret-status') as HTMLElement;
  const turretAmmoEl = document.getElementById('p3d-turret-ammo') as HTMLElement;
  const btnTurretToggleEl = document.getElementById('p3d-btn-turret-toggle') as HTMLButtonElement;
  const btnTurretReloadEl = document.getElementById('p3d-btn-turret-reload') as HTMLButtonElement;
  const carriageHeatSummaryEl = document.getElementById('p3d-carriage-heat-summary') as HTMLElement;
  const btnEngineModalEl = document.getElementById('p3d-btn-engine-modal') as HTMLButtonElement;
  const btnLaunchModalEl = document.getElementById('p3d-btn-launch-modal') as HTMLButtonElement;
  const settleModalEl = document.getElementById('p3d-settle-modal') as HTMLElement;
  const settleCardEl = document.getElementById('p3d-settle-card') as HTMLElement;
  const settleTitleEl = document.getElementById('p3d-settle-title') as HTMLElement;
  const settleSubEl = document.getElementById('p3d-settle-sub') as HTMLElement;
  const settleLootEl = document.getElementById('p3d-settle-loot') as HTMLElement;
  const settleKillsEl = document.getElementById('p3d-settle-kills') as HTMLElement;
  const settleTimeEl = document.getElementById('p3d-settle-time') as HTMLElement;
  const settleDetailEl = document.getElementById('p3d-settle-detail') as HTMLElement;
  const paramsModalEl = document.getElementById('p3d-params-modal') as HTMLElement;
  const paramsBodyEl = document.getElementById('p3d-params-body') as HTMLElement;

  const alertEls: Record<string, HTMLElement> = {
    beast_west: document.getElementById('p3d-alert-beast_west') as HTMLElement,
    beast_east: document.getElementById('p3d-alert-beast_east') as HTMLElement,
  };

  // =========================================================================
  // 1. Renderer, Scene & 45° Isometric Orthographic Camera
  // =========================================================================
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(hostEl.clientWidth || window.innerWidth, hostEl.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  hostEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const world = buildSnowTrainWorld(scene, cfg);

  const frustumHalfHeight = 11.2;
  const aspect = Math.max(1, hostEl.clientWidth) / Math.max(1, hostEl.clientHeight);
  const camera = new THREE.OrthographicCamera(
    -frustumHalfHeight * aspect,
    frustumHalfHeight * aspect,
    frustumHalfHeight,
    -frustumHalfHeight,
    0.5,
    150,
  );
  camera.zoom = cfg.cameraZoomDefault;
  camera.updateProjectionMatrix();

  // =========================================================================
  // 2. Player Character (Seated at Y = 0) + SpotLight Flashlight
  // =========================================================================
  const spawnPos = { x: -2.6, z: 1.5 };
  let playerX = spawnPos.x;
  let playerZ = spawnPos.z;
  let playerYaw = Math.PI * 0.85;

  const playerGroup = new THREE.Group();
  playerGroup.position.set(playerX, 0, playerZ);
  const playerBodyGroup = new THREE.Group();
  playerGroup.add(playerBodyGroup);

  const pParkaMat = new THREE.MeshStandardMaterial({ color: 0xe07a22, roughness: 0.68, metalness: 0.08 });
  const pDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.35 });
  const pHeadMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55, metalness: 0.12 });
  const pGunMat = new THREE.MeshStandardMaterial({ color: 0x3b4c63, roughness: 0.42, metalness: 0.65 });

  const pBoots = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.24, 12), pDarkMat);
  pBoots.position.y = 0.12;
  pBoots.castShadow = true;
  playerBodyGroup.add(pBoots);

  const pTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.36, 0.8, 14), pParkaMat);
  pTorso.position.y = 0.64;
  pTorso.castShadow = true;
  pTorso.receiveShadow = true;
  playerBodyGroup.add(pTorso);

  const pPack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.26), pDarkMat);
  pPack.position.set(0, 0.72, -0.34);
  pPack.castShadow = true;
  playerBodyGroup.add(pPack);

  const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), pHeadMat);
  pHead.position.y = 1.28;
  pHead.castShadow = true;
  playerBodyGroup.add(pHead);

  const pVisor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.14), pDarkMat);
  pVisor.position.set(0, 1.3, 0.21);
  playerBodyGroup.add(pVisor);

  const pGun = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.94), pGunMat);
  pGun.position.set(0.24, 0.82, 0.44);
  pGun.castShadow = true;
  playerBodyGroup.add(pGun);

  const flashBulbMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: new THREE.Color(0xbae6fd),
    emissiveIntensity: 3.2,
  });
  const flashBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8), flashBulbMat);
  flashBulb.rotation.x = Math.PI / 2;
  flashBulb.position.set(0.33, 0.86, 0.84);
  playerBodyGroup.add(flashBulb);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0.24, 0.86, 0.98);
  playerBodyGroup.add(muzzleAnchor);

  const muzzleFlashMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 }),
  );
  muzzleFlashMesh.position.set(0.24, 0.86, 1.0);
  muzzleFlashMesh.visible = false;
  playerBodyGroup.add(muzzleFlashMesh);

  const muzzleLight = new THREE.PointLight(0xffb84d, 0, 7.5, 2);
  muzzleLight.position.set(0.24, 1.05, 1.05);
  playerBodyGroup.add(muzzleLight);

  scene.add(playerGroup);

  const flashlight = new THREE.SpotLight(
    0xdff2ff,
    cfg.flashlightIntensity,
    cfg.flashlightDistance,
    THREE.MathUtils.degToRad(cfg.flashlightAngleDeg),
    cfg.flashlightPenumbra,
    1.28,
  );
  flashlight.castShadow = false;
  scene.add(flashlight);
  scene.add(flashlight.target);

  const stealthLight = new THREE.PointLight(0x88b4dc, cfg.stealthLightIntensity, cfg.stealthLightRadius, 1.8);
  stealthLight.position.set(playerX, 0.9, playerZ);
  stealthLight.castShadow = false;
  scene.add(stealthLight);

  // =========================================================================
  // 3. Strictly Pre-Allocated Pools (Tracers, Sparks, Ice Shards, Flames, Chimney Smoke — ZERO runtime new!)
  // =========================================================================
  const tracerPool: TracerVisual[] = [];
  const sharedTracerGeo = new THREE.BoxGeometry(0.055, 0.055, 1);
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 });
    const mesh = new THREE.Mesh(sharedTracerGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    tracerPool.push({ mesh, mat, life: 0, maxLife: 0.09 });
  }
  let tracerCursor = 0;

  const sharedSparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  const sparkMatAmber = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const sparkMatCrimson = new THREE.MeshBasicMaterial({ color: 0xff4757 });
  const sparkMatIce = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
  const sparkPool: ParticleVisual[] = [];
  for (let i = 0; i < 48; i++) {
    const mesh = new THREE.Mesh(sharedSparkGeo, sparkMatAmber);
    mesh.visible = false;
    scene.add(mesh);
    sparkPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 6, life: 0, maxLife: 0.28, scaleStart: 1, scaleEnd: 0.4, gravity: 13.5 });
  }
  let sparkCursor = 0;

  // Pre-allocated Ice-Shatter Pool (72 meshes, 1 shared ConeGeometry, 2 shared materials)
  const sharedIceShardGeo = new THREE.ConeGeometry(0.18, 0.42, 4);
  const iceShardMatLight = new THREE.MeshBasicMaterial({ color: 0xbae6fd });
  const iceShardMatDeep = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const iceShardPool: ParticleVisual[] = [];
  for (let i = 0; i < 72; i++) {
    const mesh = new THREE.Mesh(sharedIceShardGeo, i % 2 === 0 ? iceShardMatLight : iceShardMatDeep);
    mesh.visible = false;
    scene.add(mesh);
    iceShardPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 8, life: 0, maxLife: 0.9, scaleStart: 1, scaleEnd: 0.65, gravity: 13.5 });
  }
  let shardCursor = 0;

  // Pre-allocated Flamethrower Flame Pool (48 meshes, 1 shared SphereGeometry, 2 shared flame materials)
  const sharedFlameGeo = new THREE.SphereGeometry(0.24, 7, 7);
  const flameMatHot = new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.9 });
  const flameMatOrange = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 });
  const flamePool: ParticleVisual[] = [];
  for (let i = 0; i < 48; i++) {
    const mesh = new THREE.Mesh(sharedFlameGeo, i % 2 === 0 ? flameMatHot : flameMatOrange);
    mesh.visible = false;
    scene.add(mesh);
    flamePool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 2, life: 0, maxLife: 0.36, scaleStart: 0.6, scaleEnd: 2.2, gravity: -1.5 });
  }
  let flameCursor = 0;

  // Pre-allocated Chimney Smoke Pool (36 meshes, 1 shared SphereGeometry, 3 shared zone materials)
  const sharedSmokeGeo = new THREE.SphereGeometry(0.36, 8, 7);
  const smokeMatSafe = new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.35 });
  const smokeMatWarn = new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.58 });
  const smokeMatDanger = new THREE.MeshBasicMaterial({ color: 0x0b0f17, transparent: true, opacity: 0.88 });
  const smokePool: ParticleVisual[] = [];
  for (let i = 0; i < 36; i++) {
    const mesh = new THREE.Mesh(sharedSmokeGeo, smokeMatSafe);
    mesh.visible = false;
    scene.add(mesh);
    smokePool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 1, life: 0, maxLife: 2.1, scaleStart: 0.7, scaleEnd: 2.6, gravity: -0.6 });
  }
  let smokeCursor = 0;
  let smokeSpawnAccum = 0;

  const spawnTracer = (
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    colorHex = 0xfef08a,
  ) => {
    const tr = tracerPool[tracerCursor++ % tracerPool.length];
    const dist = Math.max(0.1, Math.hypot(x2 - x1, y2 - y1, z2 - z1));
    tr.mat.color.setHex(colorHex);
    tr.mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    tr.mesh.scale.set(1, 1, dist);
    tr.mesh.lookAt(x2, y2, z2);
    tr.mesh.visible = true;
    tr.life = 0.09;
    tr.maxLife = 0.09;
    tr.mat.opacity = 0.95;
  };

  const spawnSparks = (x: number, y: number, z: number, kind: 'amber' | 'crimson' | 'ice', count = 7) => {
    const mat = kind === 'crimson' ? sparkMatCrimson : kind === 'ice' ? sparkMatIce : sparkMatAmber;
    for (let i = 0; i < count; i++) {
      const sp = sparkPool[sparkCursor++ % sparkPool.length];
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.6 + Math.random() * 5.2;
      sp.mesh.material = mat;
      sp.mesh.position.set(x, y, z);
      sp.mesh.scale.setScalar(1);
      sp.mesh.visible = true;
      sp.vx = Math.cos(ang) * spd;
      sp.vy = 2.4 + Math.random() * 3.4;
      sp.vz = Math.sin(ang) * spd;
      sp.life = 0.28;
      sp.maxLife = 0.28;
    }
  };

  const spawnIceShatterBurst = (x: number, y: number, z: number, count = 24) => {
    for (let i = 0; i < count; i++) {
      const sh = iceShardPool[shardCursor++ % iceShardPool.length];
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.8;
      sh.mesh.position.set(x + (Math.random() - 0.5) * 0.7, y + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.7);
      sh.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      sh.mesh.scale.setScalar(1);
      sh.mesh.visible = true;
      sh.vx = Math.cos(ang) * spd;
      sh.vy = 3.2 + Math.random() * 5.2;
      sh.vz = Math.sin(ang) * spd;
      sh.rotSpd = 6 + Math.random() * 8;
      sh.life = 0.88 + Math.random() * 0.35;
      sh.maxLife = sh.life;
    }
  };

  const spawnFlameBurst = (ox: number, oy: number, oz: number, dirX: number, dirZ: number) => {
    for (let i = 0; i < 6; i++) {
      const fl = flamePool[flameCursor++ % flamePool.length];
      const spread = (Math.random() - 0.5) * 0.48;
      const cos = Math.cos(spread);
      const sin = Math.sin(spread);
      const fx = dirX * cos - dirZ * sin;
      const fz = dirX * sin + dirZ * cos;
      const spd = 11 + Math.random() * 7;
      fl.mesh.position.set(ox, oy, oz);
      fl.mesh.scale.setScalar(0.55);
      fl.mesh.visible = true;
      fl.vx = fx * spd;
      fl.vy = 0.4 + Math.random() * 1.1;
      fl.vz = fz * spd;
      fl.life = 0.34 + Math.random() * 0.14;
      fl.maxLife = fl.life;
    }
  };

  const spawnChimneySmoke = (zone: ThermalZone) => {
    const sm = smokePool[smokeCursor++ % smokePool.length];
    sm.mesh.material = zone === 'danger' ? smokeMatDanger : zone === 'warn' ? smokeMatWarn : smokeMatSafe;
    sm.mesh.position.set(
      world.chimneyTop.x + (Math.random() - 0.5) * 0.35,
      world.chimneyTop.y,
      world.chimneyTop.z + (Math.random() - 0.5) * 0.35,
    );
    const baseScale = zone === 'danger' ? 1.45 : zone === 'warn' ? 1.0 : 0.65;
    sm.scaleStart = baseScale;
    sm.scaleEnd = baseScale * 2.5;
    sm.mesh.scale.setScalar(baseScale);
    sm.mesh.visible = true;
    sm.vx = -0.9 + (Math.random() - 0.5) * 0.6;
    sm.vy = zone === 'danger' ? 3.2 : 2.1;
    sm.vz = -0.4 + (Math.random() - 0.5) * 0.5;
    sm.life = zone === 'danger' ? 2.2 : 1.6;
    sm.maxLife = sm.life;
  };

  const damagePopups: DamagePopup[] = [];
  const spawnWorldPopup = (
    wx: number,
    wy: number,
    wz: number,
    text: string,
    variant: 'weakspot' | 'ricochet' | 'normal' = 'normal',
  ) => {
    const el = document.createElement('div');
    el.className = `p3d-dmg-pop ${variant === 'weakspot' ? 'is-weakspot' : variant === 'ricochet' ? 'is-ricochet' : ''}`;
    el.textContent = text;
    worldFxEl.appendChild(el);
    damagePopups.push({ el, wx, wy, wz, life: 0.78, maxLife: 0.78 });
  };

  const clearAllPopupsAndPools = () => {
    for (const pop of damagePopups) pop.el.remove();
    damagePopups.length = 0;
    for (const tr of tracerPool) {
      tr.life = 0;
      tr.mesh.visible = false;
    }
    for (const pool of [sparkPool, iceShardPool, flamePool, smokePool]) {
      for (const p of pool) {
        p.life = 0;
        p.mesh.visible = false;
      }
    }
  };

  // =========================================================================
  // 4. Core Run State (2A Survival + 2B Carriages, Flamethrower & Thermal Pool)
  // =========================================================================
  let phase: RunPhase = 'playing';
  let flashlightOn = true;
  let bodyTemp = 100;
  let frozenSlots = 0;
  let playerHp = cfg.playerMaxHp;
  let stormLeftSec = cfg.stormDurationSec;
  let elapsedSec = 0;
  let launchElapsed = 0;
  let flickerTimer = 0;
  let hitFlashTimer = 0;
  let toastTimer = 0;

  let backpack: Array<LootItemKind | null> = new Array(cfg.backpackSlots).fill(null);
  let totalLootCollected = 0;
  let cratesOpenedCount = 0;
  let totalFuelBurned = 0;
  let totalMeltLooted = 0;
  let totalFuelLooted = 0;
  let totalAmmoLooted = 0;
  let kills = 0;

  // 2B Carriage Production & Thermal Pool State
  let engineRunning = true;
  let heatLevel = cfg.heatBaseEngine;
  let siegeCooldown = 0;
  let siegeWavesTriggered = 0;
  let flamethrowerEquipped = false;

  // Slot 1: 解凍廂 (organ -> Heatwave Flamethrower component; also supports preheat booster)
  let thawState: 'idle' | 'running' | 'ready' = 'idle';
  let thawPreheatOn = false;
  let thawProgress = 0;

  // Slot 2: 加工廂 (raw -> ammo +36 or fuel +1)
  let procState: 'idle' | 'running' | 'ready' = 'idle';
  let procRecipe: ProcRecipe = 'ammo';
  let procProgress = 0;

  // Slot 3: 武裝廂 Auto-Turret
  let turretEnabled = false;
  let turretAmmo = cfg.turretStartAmmo;
  let turretFireCooldown = 0;
  let turretMuzzleTimer = 0;

  // Combat & Raycaster State
  const aimRaycaster = new THREE.Raycaster();
  const shotRaycaster = new THREE.Raycaster();
  const groundPlaneY0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const mouseNdc = new THREE.Vector2(0, 0);
  const aimWorldPoint = new THREE.Vector3(playerX + 4, 0, playerZ - 3);
  let hasFreshAimSinceReset = false;
  let spawnGraceSec = 1.5;
  let isFiringHeld = false;
  let magAmmo = cfg.magazineSize;
  let reserveAmmo = cfg.startingReserveAmmo;
  let reloading = false;
  let reloadElapsed = 0;
  let fireCooldown = 0;
  let muzzleFlashTimer = 0;
  let camKickX = 0;
  let camKickZ = 0;

  let nearCrate: LootCrate3D | null = null;
  let nearOrgan: OrganDrop3D | null = null;
  let nearTrainZone = false;

  const showToast = (msg: string, tone: 'normal' | 'warm' | 'danger' = 'normal', duration = 2.6) => {
    toastEl.textContent = msg;
    toastEl.className = `p3d-toast ${tone === 'warm' ? 'is-warm' : tone === 'danger' ? 'is-danger' : ''}`;
    toastTimer = duration;
  };

  const isSlotFrozen = (idx: number): boolean => idx >= backpack.length - frozenSlots;

  const countItems = (kind: LootItemKind, unfrozenOnly: boolean): number => {
    let n = 0;
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === kind && (!unfrozenOnly || !isSlotFrozen(i))) n++;
    }
    return n;
  };

  const consumeUnfrozenItem = (kind: LootItemKind): boolean => {
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === kind && !isSlotFrozen(i)) {
        backpack[i] = null;
        renderBackpackUi();
        return true;
      }
    }
    return false;
  };

  const tryAddItem = (kind: LootItemKind): boolean => {
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === null && !isSlotFrozen(i)) {
        backpack[i] = kind;
        return true;
      }
    }
    return false;
  };

  const getActiveMachineCount = (): number => {
    if (!engineRunning) return 0;
    let n = 0;
    if (thawState === 'running' || thawPreheatOn) n++;
    if (procState === 'running') n++;
    if (turretEnabled && turretAmmo > 0) n++;
    return n;
  };

  const getActiveSwarmerCount = (): number => world.swarmers.filter((s) => s.active).length;

  const renderBackpackUi = () => {
    const html: string[] = [];
    for (let i = 0; i < backpack.length; i++) {
      const item = backpack[i];
      const frozen = isSlotFrozen(i);
      const meta = item ? ITEM_META[item] : null;
      const cls = ['p3d-slot', meta ? meta.cls : '', frozen ? 'is-frozen' : ''].filter(Boolean).join(' ');
      html.push(`
        <button class="${cls}" type="button" data-slot-idx="${i}" title="${
          frozen
            ? `第 ${i + 1} 格已結凍（回列車暖光池解凍）`
            : meta
              ? `${meta.label}`
              : `第 ${i + 1} 格（空）`
        }">
          <span class="p3d-slot-idx">${i + 1}</span>
          ${meta ? `<span class="p3d-slot-icon">${meta.icon}</span><span class="p3d-slot-name">${meta.short}</span>` : ''}
          ${frozen ? `<span class="p3d-slot-frost">${item ? '🔒❄' : '❄'}</span>` : ''}
        </button>
      `);
    }
    backpackBarEl.innerHTML = html.join('');
    rootNode.dataset.frozen = String(frozenSlots);
    rootNode.dataset.melt = String(countItems('melt', true));
  };

  const updateAmmoUi = () => {
    rootNode.dataset.ammo = String(magAmmo);
    rootNode.dataset.flame = String(flamethrowerEquipped);
    ammoBoxEl.classList.toggle('is-flame', flamethrowerEquipped);
    weaponLabelEl.textContent = flamethrowerEquipped ? '🔥 熱浪噴射' : '步槍';
    ammoMagEl.textContent = String(magAmmo);
    ammoResEl.textContent = String(reserveAmmo);
    reticleAmmoEl.textContent = reloading ? '換彈' : `${magAmmo}`;
    reticleAmmoEl.classList.toggle('is-empty', magAmmo === 0 && !reloading);
    reticleAmmoEl.classList.toggle('is-low', magAmmo > 0 && magAmmo <= Math.ceil(cfg.magazineSize * 0.25) && !reloading);
    const circ = 87.96;
    if (reloading) {
      const frac = Math.min(1, reloadElapsed / Math.max(0.1, cfg.reloadTimeSec));
      reloadRingEl.setAttribute('stroke-dashoffset', String(circ * (1 - frac)));
    } else {
      reloadRingEl.setAttribute('stroke-dashoffset', String(circ));
    }
  };

  const updateCarriageUi = () => {
    const unfrozenOrgans = countItems('organ', true);
    const unfrozenRaw = countItems('raw', true);
    const unfrozenMelt = countItems('melt', true);

    // 解凍廂
    modThawBoxEl.classList.toggle('is-active', thawState === 'running' || thawPreheatOn);
    const thawPct =
      thawState === 'ready'
        ? 100
        : thawState === 'running'
          ? Math.min(100, Math.round((thawProgress / cfg.thawOrganSec) * 100))
          : 0;
    thawBarEl.style.width = `${thawPct}%`;
    thawStatusEl.textContent = flamethrowerEquipped
      ? '🔥 已裝備噴火'
      : thawState === 'ready'
        ? '✅ 可領取組件'
        : thawState === 'running'
          ? `解凍中 ${thawPct}%`
          : thawPreheatOn
            ? '⚡ 高壓預熱中'
            : '待機';
    btnFeedThawEl.disabled = flamethrowerEquipped || thawState !== 'idle' || unfrozenOrgans <= 0;
    btnFeedThawEl.textContent = `🧬 投入熱核器官（背包 ${unfrozenOrgans}）`;
    btnPreheatThawEl.textContent = thawPreheatOn ? '⏹ 關閉高壓預熱' : '⚡ 高壓解凍預熱（開機）';
    btnPreheatThawEl.classList.toggle('is-warm', thawPreheatOn);
    btnClaimThawEl.disabled = thawState !== 'ready';

    // 加工廂
    modProcBoxEl.classList.toggle('is-active', procState === 'running');
    const procDur = procRecipe === 'ammo' ? cfg.processAmmoSec : cfg.processFuelSec;
    const procPct =
      procState === 'ready'
        ? 100
        : procState === 'running'
          ? Math.min(100, Math.round((procProgress / procDur) * 100))
          : 0;
    procBarEl.style.width = `${procPct}%`;
    procStatusEl.textContent =
      procState === 'ready'
        ? `✅ 待領(${procRecipe === 'ammo' ? '彈藥' : '燃料'})`
        : procState === 'running'
          ? `加工中 ${procPct}%`
          : '待機';
    const hasFeedableRaw = unfrozenRaw > 0 || unfrozenMelt > 0;
    btnProcAmmoEl.disabled = procState !== 'idle' || !hasFeedableRaw;
    btnProcFuelEl.disabled = procState !== 'idle' || !hasFeedableRaw;
    btnProcAmmoEl.textContent = `⚙ 原料(${unfrozenRaw})→彈藥+36`;
    btnProcFuelEl.textContent = `⚙ 原料(${unfrozenRaw})→燃料+1`;
    btnClaimProcEl.disabled = procState !== 'ready';
    btnClaimProcEl.textContent =
      procState === 'ready'
        ? procRecipe === 'ammo'
          ? '📦 領取彈藥 (+36)'
          : '📦 領取燃料 (+1)'
        : '📦 領取成品';

    // 武裝廂
    modArmoryBoxEl.classList.toggle('is-active', turretEnabled && turretAmmo > 0 && engineRunning);
    turretStatusEl.textContent = !engineRunning
      ? '熄爐暫停'
      : turretEnabled
        ? turretAmmo > 0
          ? '🟢 自動射擊中'
          : '⚠ 彈藥耗盡'
        : '待機';
    turretAmmoEl.textContent = String(turretAmmo);
    btnTurretToggleEl.textContent = turretEnabled ? '⏹ 關閉自動炮塔' : '▶ 啟動自動炮塔';
    btnTurretToggleEl.classList.toggle('is-warm', turretEnabled);
    btnTurretReloadEl.disabled = reserveAmmo <= 0;

    // Thermal summary & Engine/Launch buttons
    const zone = getThermalZone(heatLevel, cfg);
    const zoneText = zone === 'danger' ? '⚠ 危險超載！' : zone === 'warn' ? '警戒區' : '安全區';
    carriageHeatSummaryEl.textContent = `熱能池：${Math.round(heatLevel)} / 100（${zoneText}）`;
    btnEngineModalEl.textContent = engineRunning ? '🛑 切引擎熄爐降熱 [K]' : '▶ 重啟引擎供能 [K]';
    btnEngineModalEl.classList.toggle('is-warm', !engineRunning);

    btnLaunchModalEl.textContent = `🚂 破冰發車 (${unfrozenMelt}/${cfg.meltMaterialsRequired})`;
    btnLaunchModalEl.disabled = unfrozenMelt < cfg.meltMaterialsRequired;
  };

  const updateThermalHud = () => {
    const zone = getThermalZone(heatLevel, cfg);
    const angleDeg = -90 + (Math.max(0, Math.min(100, heatLevel)) / 100) * 180;
    heatNeedleEl.setAttribute('transform', `rotate(${angleDeg.toFixed(1)} 40 40)`);

    thermalCardEl.classList.toggle('is-warn', zone === 'warn');
    thermalCardEl.classList.toggle('is-danger', zone === 'danger');

    const zoneWord = zone === 'danger' ? '⚠ 危險超載!' : zone === 'warn' ? '警戒' : '安全';
    heatZoneLabelEl.textContent = `熱能 ${Math.round(heatLevel)} · ${zoneWord}`;
    heatZoneLabelEl.className = `p3d-thermal-zone is-${zone}`;

    const activeM = getActiveMachineCount();
    const activeSw = getActiveSwarmerCount();
    heatSubEl.textContent = engineRunning
      ? activeSw > 0
        ? `運作 ${activeM}/3 · 圍城怪 ${activeSw} 隻`
        : `運作機台 ${activeM}/3 · 引擎運轉`
      : '引擎已熄爐 · 快速降溫中';

    btnEngineEl.textContent = engineRunning ? '🛑 熄爐 [K]' : '▶ 啟爐 [K]';
    btnEngineEl.classList.toggle('is-warm', !engineRunning);

    rootNode.dataset.heat = String(Math.round(heatLevel));
    rootNode.dataset.heatZone = zone;
    rootNode.dataset.siege = String(activeSw);
    rootNode.dataset.engine = engineRunning ? 'on' : 'off';

    if (carriageModalOpen) updateCarriageUi();
  };

  const syncFlashlightUi = () => {
    rootNode.dataset.flashlight = flashlightOn ? 'on' : 'off';
    lightTagEl.textContent = flashlightOn ? '🔦 手電筒 [F]: 開（照眼激怒）' : '🌑 手電筒 [F]: 關（潛行）';
    lightTagEl.classList.toggle('is-off', !flashlightOn);
    btnFlashEl.textContent = flashlightOn ? '🔦 燈：開 [F]' : '🌑 燈：關 [F]';
    btnFlashEl.classList.toggle('is-warm', flashlightOn);
    flashBulbMat.emissiveIntensity = flashlightOn ? 3.2 : 0.08;
  };

  const toggleFlashlight = () => {
    if (phase !== 'playing' || carriageModalOpen || paramsOpen) return;
    flashlightOn = !flashlightOn;
    syncFlashlightUi();
    showToast(
      flashlightOn ? '🔦 手電筒開啟：照到異獸眼睛會激怒直線衝鋒！' : '🌑 手電筒關閉：進入腳下微光潛行狀態',
      flashlightOn ? 'warm' : 'normal',
      2.0,
    );
  };

  const toggleEngine = () => {
    if (phase !== 'playing') return;
    engineRunning = !engineRunning;
    updateThermalHud();
    showToast(
      engineRunning
        ? '🔥 引擎重新點火！車廂機台與全額暖光池恢復運作'
        : '🛑 切斷引擎熄爐！機台暫停、總熱能快速降溫中！',
      engineRunning ? 'warm' : 'normal',
      2.4,
    );
  };

  const openCarriageModal = () => {
    if (phase !== 'playing') return;
    carriageModalOpen = true;
    paramsOpen = false;
    paramsModalEl.classList.add('hidden');
    isFiringHeld = false;
    keys.clear();
    rootNode.dataset.carriageOpen = 'true';
    updateCarriageUi();
    carriageModalEl.classList.remove('hidden');
    syncCursorVisibility();
  };

  const closeCarriageModal = () => {
    carriageModalOpen = false;
    rootNode.dataset.carriageOpen = 'false';
    carriageModalEl.classList.add('hidden');
    syncCursorVisibility();
  };

  const burnFuel = () => {
    if (phase !== 'playing') return;
    if (!consumeUnfrozenItem('fuel')) {
      const frozenFuel = countItems('fuel', false);
      if (frozenFuel > 0) {
        showToast('❄ 燃料所在格子已結凍！請先回列車暖橙光池解凍再按 B 燃燒', 'danger', 2.6);
      } else {
        showToast('背包沒有燃料（可搜刮貨箱或在加工廂壓製燃料）', 'normal', 2.0);
      }
      return;
    }
    totalFuelBurned++;
    stormLeftSec += cfg.fuelExtendSec;
    showToast(`🔥 燃燒燃料成功！風暴倒數延後 +${cfg.fuelExtendSec} 秒`, 'warm', 2.6);
  };

  const unpackAmmoPack = (preferredIdx?: number) => {
    if (phase !== 'playing') return;
    let idx = -1;
    if (preferredIdx !== undefined && backpack[preferredIdx] === 'ammo') {
      if (isSlotFrozen(preferredIdx)) {
        showToast('❄ 此彈藥包已結凍鎖定！請回暖光池解凍後使用', 'danger', 2.2);
        return;
      }
      idx = preferredIdx;
    } else {
      for (let i = 0; i < backpack.length; i++) {
        if (backpack[i] === 'ammo' && !isSlotFrozen(i)) {
          idx = i;
          break;
        }
      }
    }
    if (idx === -1) {
      const frozenAmmo = countItems('ammo', false);
      if (frozenAmmo > 0) {
        showToast('❄ 彈藥包所在格子已結凍！回暖光池解凍後按 Q 拆封', 'danger', 2.2);
      } else {
        showToast('背包內沒有彈藥包', 'normal', 1.8);
      }
      return;
    }
    backpack[idx] = null;
    reserveAmmo += cfg.ammoPackAmount;
    renderBackpackUi();
    updateAmmoUi();
    showToast(`🔫 拆封彈藥包：備彈 +${cfg.ammoPackAmount} 發`, 'warm', 2.0);
  };

  const startReload = () => {
    if (phase !== 'playing' || reloading || carriageModalOpen || paramsOpen) return;
    if (magAmmo >= cfg.magazineSize) return;
    if (reserveAmmo <= 0) {
      const hasUnfrozenPack = countItems('ammo', true) > 0;
      showToast(
        hasUnfrozenPack ? '備彈歸零！按 Q 拆封背包彈藥包' : '備彈不足！可搜刮貨箱或在加工廂生產彈藥',
        'danger',
        2.0,
      );
      return;
    }
    reloading = true;
    reloadElapsed = 0;
    updateAmmoUi();
  };

  const openSettlement = (victory: boolean, subtitle: string) => {
    if (phase === 'settled') return;
    phase = 'settled';
    carriageModalOpen = false;
    paramsOpen = false;
    rootNode.dataset.phase = 'settled';
    rootNode.dataset.carriageOpen = 'false';
    isFiringHeld = false;
    keys.clear();
    promptChipEl.classList.add('hidden');
    carriageModalEl.classList.add('hidden');
    paramsModalEl.classList.add('hidden');
    settleCardEl.classList.toggle('is-fail', !victory);
    settleTitleEl.textContent = victory ? '🚂 破冰發車成功！' : '💀 倒地失敗（停站搜刮失敗）';
    settleSubEl.textContent = subtitle;
    settleLootEl.textContent = `${totalLootCollected} 件`;
    settleKillsEl.textContent = `${kills} 隻`;
    settleTimeEl.textContent = formatClock(elapsedSec);
    settleDetailEl.innerHTML =
      `已開啟貨箱：<strong>${cratesOpenedCount} / ${world.crates.length}</strong> ｜ ` +
      `累計搜刮：融軌材料 <strong>${totalMeltLooted}</strong> · 燃料 <strong>${totalFuelLooted}</strong>（已燃燒 ${totalFuelBurned}） · 彈藥包 <strong>${totalAmmoLooted}</strong><br>` +
      `熱能圍城波次：<strong>${siegeWavesTriggered}</strong> ｜ 熱浪噴射：<strong>${flamethrowerEquipped ? '已裝備' : '未解鎖'}</strong> ｜ 剩餘倒數：<strong>${formatClock(stormLeftSec)}</strong>`;
    settleModalEl.classList.remove('hidden');
    syncCursorVisibility();
  };

  const applyPlayerDamage = (dmg: number, sourceLabel: string) => {
    if (phase !== 'playing' || dmg <= 0) return;
    playerHp = Math.max(0, playerHp - dmg);
    rootNode.dataset.hp = String(Math.round(playerHp));
    hpFillEl.style.width = `${Math.max(0, Math.min(100, (playerHp / cfg.playerMaxHp) * 100))}%`;
    hpValEl.textContent = String(Math.round(playerHp));
    hitFlashTimer = 0.24;
    hitVignetteEl.classList.add('is-hit');
    spawnWorldPopup(playerX, 1.85, playerZ, `-${dmg}`, 'weakspot');
    if (playerHp <= 0) {
      openSettlement(false, `生命歸零！你在黑暗雪原中遭「${sourceLabel}」擊倒，未能回到列車。`);
    } else {
      showToast(`🩸 遭${sourceLabel}擊中（-${dmg} HP）！`, 'danger', 1.8);
    }
  };

  const triggerBeastAlertEffects = (b: IceBeast3D, reason: string) => {
    b.eyeMat.color.setHex(0xff3b47);
    b.eyeMat.emissive.setHex(0xff1e2d);
    b.eyeMat.emissiveIntensity = 3.2;
    b.weakspotMat.emissiveIntensity = 3.6;
    b.weakspotGlowLight.intensity = 14;
    flickerTimer = 0.65;
    playAudioAsset(iceCrackAudio);
    spawnIceShatterBurst(b.x, 0.9, b.z, 10);
    showToast(`⚠ 冰裂預警！${b.name}因「${reason}」甦醒！橫向閃避誘使撞牆！`, 'danger', 2.8);
  };

  const dropFrozenOrganAt = (x: number, z: number) => {
    const slot = world.organDrops.find((o) => !o.active);
    if (!slot) return;
    slot.active = true;
    slot.x = x;
    slot.z = z;
    slot.group.position.set(x, 0.52, z);
    slot.group.visible = true;
  };

  const spawnOverloadSiegeWave = () => {
    const count = Math.max(6, Math.min(10, Math.round(cfg.siegeSwarmerCount)));
    let spawned = 0;
    for (let i = 0; i < world.swarmers.length && spawned < count; i++) {
      const sw = world.swarmers[i];
      if (sw.active) continue;
      // Spawn along outer dark southern/eastern/western snow ring
      const ang = (Math.PI * 0.12) + (spawned / Math.max(1, count - 1)) * (Math.PI * 0.76);
      const dist = 15.5 + (spawned % 3) * 1.8;
      const sx = THREE.MathUtils.clamp(world.poolCenter.x + Math.cos(ang) * dist, world.bounds.minX + 1, world.bounds.maxX - 1);
      const sz = THREE.MathUtils.clamp(world.poolCenter.z + Math.sin(ang) * dist, 5.0, world.bounds.maxZ - 1);
      const safe = resolveCircleCollidersXZ(sx, sz, sw.radius, world.colliders, world.bounds);
      sw.active = true;
      sw.x = safe.x;
      sw.z = safe.z;
      sw.hp = cfg.swarmerMaxHp;
      sw.maxHp = cfg.swarmerMaxHp;
      sw.attackCooldown = 0.5;
      sw.hitFlashSec = 0;
      sw.group.position.set(sw.x, 0, sw.z);
      sw.group.visible = true;
      spawnIceShatterBurst(sw.x, 0.5, sw.z, 6);
      spawned++;
    }
    if (spawned > 0) {
      siegeWavesTriggered++;
      siegeCooldown = 14;
      flickerTimer = 0.75;
      playAudioAsset(iceCrackAudio);
      showToast(`🔥 熱能超載！煙囪冒黑煙，${spawned} 隻趨熱小怪圍城！快切引擎熄爐 [K] 或用炮塔／噴火擊退！`, 'danger', 3.6);
    }
  };

  const triggerLaunchSequence = () => {
    if (phase !== 'playing') return;
    closeCarriageModal();
    phase = 'launching';
    rootNode.dataset.phase = 'launching';
    launchElapsed = 0;
    isFiringHeld = false;
    keys.clear();
    promptChipEl.classList.add('hidden');
    playAudioAsset(iceMeltAudio);
    spawnIceShatterBurst(11.2, 1.5, -4.6, 28);
    showToast('🚂 啟動融軌破冰發車！前方冰封路障瓦解中…', 'warm', 2.0);
    fadeCurtainEl.classList.add('is-fading');
  };

  const interactCrate = (crate: LootCrate3D) => {
    if (crate.items.length === 0) {
      showToast(`${crate.label}已搜刮完畢`, 'normal', 1.6);
      return;
    }
    const picked: string[] = [];
    const remaining: LootItemKind[] = [];
    for (const item of crate.items) {
      if (tryAddItem(item)) {
        picked.push(ITEM_META[item].label);
        totalLootCollected++;
        if (item === 'melt') totalMeltLooted++;
        else if (item === 'fuel') totalFuelLooted++;
        else if (item === 'ammo') totalAmmoLooted++;
      } else {
        remaining.push(item);
      }
    }
    crate.items = remaining;
    if (!crate.opened && picked.length > 0) {
      crate.opened = true;
      cratesOpenedCount++;
    }
    if (crate.items.length === 0) {
      crate.lidMesh.rotation.x = -0.85;
      crate.lidMesh.position.set(0, 0.94, -0.36);
      crate.beaconMat.emissiveIntensity = 0.08;
    }
    renderBackpackUi();

    if (picked.length > 0 && remaining.length === 0) {
      showToast(`📦 開啟${crate.label}：獲得 ${picked.join('、')}`, 'warm', 2.4);
    } else if (picked.length > 0 && remaining.length > 0) {
      showToast(`📦 獲得 ${picked.join('、')}（尚餘 ${remaining.length} 件因滿格或結凍未拾取）`, 'danger', 2.8);
    } else {
      showToast(`❄ 無法拾取！可用空格已全數結凍或滿格（剩餘 ${8 - frozenSlots} 格未凍），請回光池解凍！`, 'danger', 2.8);
    }
  };

  const handlePrimaryInteract = () => {
    if (phase !== 'playing' || paramsOpen) return;
    if (carriageModalOpen) {
      closeCarriageModal();
      return;
    }
    // Priority 1: Pick up dropped Frozen Thermal Organ
    if (nearOrgan && nearOrgan.active) {
      if (tryAddItem('organ')) {
        nearOrgan.active = false;
        nearOrgan.group.visible = false;
        totalLootCollected++;
        renderBackpackUi();
        showToast('🧬 拾取「凍結熱核器官」！帶回列車解凍廂製作熱浪噴射組件！', 'warm', 2.8);
      } else {
        showToast('❄ 背包滿或空格結凍，無法拾取熱核器官！', 'danger', 2.4);
      }
      return;
    }
    // Priority 2: Loot crate
    if (nearCrate) {
      interactCrate(nearCrate);
      return;
    }
    // Priority 3: Near Train -> Launch directly if 3/3 melt materials ready, else open Carriage Production UI!
    if (nearTrainZone) {
      const unfrozenMelt = countItems('melt', true);
      if (unfrozenMelt >= cfg.meltMaterialsRequired) {
        triggerLaunchSequence();
      } else {
        openCarriageModal();
      }
    }
  };

  const killBeast = (beast: IceBeast3D) => {
    beast.state = 'dead';
    beast.group.visible = false;
    alertEls[beast.id]?.classList.add('hidden');
    kills++;
    rootNode.dataset.kills = String(kills);
    spawnIceShatterBurst(beast.x, 0.9, beast.z, 30);
    dropFrozenOrganAt(beast.x, beast.z);
    playAudioAsset(iceCrackAudio);
    showToast(`💥 擊破${beast.name}！掉落「🧬 凍結熱核器官」，可拾取送進解凍廂！`, 'warm', 3.0);
  };

  const killSwarmer = (sw: SiegeSwarmer3D) => {
    sw.active = false;
    sw.group.visible = false;
    kills++;
    rootNode.dataset.kills = String(kills);
    spawnIceShatterBurst(sw.x, 0.55, sw.z, 14);
  };

  const fireOneShot = () => {
    if (phase !== 'playing' || reloading || paramsOpen || carriageModalOpen) return;
    if (magAmmo <= 0) {
      startReload();
      return;
    }

    magAmmo--;
    fireCooldown = 1 / Math.max(1, cfg.fireRatePerSec);
    muzzleFlashTimer = 0.06;
    updateAmmoUi();

    // Wake nearby dormant beasts by gunshot noise/heat
    for (const b of world.beasts) {
      if (b.state === 'dormant') {
        const d = Math.hypot(b.x - playerX, b.z - playerZ);
        if (d <= cfg.beastWakeGunshotDist) {
          b.state = 'chase';
          b.stateTimer = 0;
          triggerBeastAlertEffects(b, '槍聲與火光');
        }
      }
    }

    playerGroup.updateMatrixWorld(true);
    const muzzleWorld = new THREE.Vector3();
    muzzleAnchor.getWorldPosition(muzzleWorld);

    const dirX = Math.sin(playerYaw);
    const dirZ = Math.cos(playerYaw);
    camKickX -= dirX * 0.14;
    camKickZ -= dirZ * 0.14;

    // === 2B Heatwave Flamethrower Mode (AoE Flame Cone + Ice-Shatter FX!) ===
    if (flamethrowerEquipped) {
      spawnFlameBurst(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, dirX, dirZ);
      const halfConeCos = Math.cos(THREE.MathUtils.degToRad(cfg.flameConeDeg * 0.65));

      // Hit ALL Ice Beasts inside flame cone (melts ice shell & bursts ice shards!)
      for (const b of world.beasts) {
        if (b.state === 'dead') continue;
        const dx = b.x - playerX;
        const dz = b.z - playerZ;
        const d = Math.hypot(dx, dz);
        if (d <= cfg.flameRange && d > 0.05) {
          const dot = (dx / d) * dirX + (dz / d) * dirZ;
          if (dot >= halfConeCos || d <= 2.0) {
            if (b.state === 'dormant') {
              b.state = 'chase';
              b.stateTimer = 0;
              triggerBeastAlertEffects(b, '熱浪噴火');
            }
            const dmg = Math.round(cfg.flameDamage * (b.state === 'stunned' ? cfg.beastOverheatDamageMul : 1));
            b.hp = Math.max(0, b.hp - dmg);
            b.hitFlashSec = 0.14;
            spawnSparks(b.x, 1.0, b.z, 'crimson', 6);
            spawnIceShatterBurst(b.x, 0.9, b.z, 8);
            spawnWorldPopup(b.x, 1.9, b.z, `🔥 -${dmg}`, 'weakspot');
            if (b.hp <= 0) killBeast(b);
          }
        }
      }

      // Hit ALL Siege Swarmers inside flame cone (AoE!)
      for (const sw of world.swarmers) {
        if (!sw.active) continue;
        const dx = sw.x - playerX;
        const dz = sw.z - playerZ;
        const d = Math.hypot(dx, dz);
        if (d <= cfg.flameRange && d > 0.05) {
          const dot = (dx / d) * dirX + (dz / d) * dirZ;
          if (dot >= halfConeCos || d <= 2.0) {
            sw.hp = Math.max(0, sw.hp - cfg.flameDamage);
            sw.hitFlashSec = 0.14;
            spawnIceShatterBurst(sw.x, 0.55, sw.z, 6);
            spawnWorldPopup(sw.x, 1.2, sw.z, `🔥 -${cfg.flameDamage}`, 'weakspot');
            if (sw.hp <= 0) killSwarmer(sw);
          }
        }
      }

      if (magAmmo === 0 && reserveAmmo > 0) startReload();
      return;
    }

    // === Standard Rifle Raycast Mode (Beasts Weakspot vs Shell Ricochet + Siege Swarmers) ===
    const hitTargets: THREE.Object3D[] = [];
    for (const b of world.beasts) {
      if (b.state !== 'dead') {
        b.group.updateMatrixWorld(true);
        hitTargets.push(b.weakspotMesh, ...b.shellMeshes);
      }
    }
    for (const sw of world.swarmers) {
      if (sw.active) {
        sw.group.updateMatrixWorld(true);
        hitTargets.push(...sw.hitMeshes);
      }
    }

    const shotDir = new THREE.Vector3(dirX, 0, dirZ).normalize();
    aimRaycaster.setFromCamera(mouseNdc, camera);
    const aliveWeakspots = world.beasts.filter((b) => b.state !== 'dead').map((b) => b.weakspotMesh);
    const cursorWeakHits = aimRaycaster.intersectObjects(aliveWeakspots, false);
    if (cursorWeakHits.length > 0) {
      const targetPt = cursorWeakHits[0].point;
      if (targetPt.distanceTo(muzzleWorld) <= 24) {
        shotDir.copy(targetPt).sub(muzzleWorld).normalize();
      }
    } else {
      const aimTarget = new THREE.Vector3(aimWorldPoint.x, 0.92, aimWorldPoint.z);
      if (aimTarget.distanceToSquared(muzzleWorld) > 0.05) {
        shotDir.copy(aimTarget).sub(muzzleWorld).normalize();
      }
    }

    let wallDist = 24;
    for (const c of world.colliders) {
      if (!c.blocksBullets) continue;
      const t = rayIntersectBoxXZ(muzzleWorld.x, muzzleWorld.z, shotDir.x, shotDir.z, c);
      if (t !== null && t < wallDist) wallDist = t;
    }

    shotRaycaster.set(muzzleWorld, shotDir);
    shotRaycaster.far = wallDist;
    const hits = shotRaycaster.intersectObjects(hitTargets, false);

    if (hits.length > 0) {
      const hit = hits[0];
      const ud = hit.object.userData as { beastId?: string; hitPart?: 'weakspot' | 'shell'; swarmerId?: string };
      const hp = hit.point;

      if (ud.swarmerId) {
        const sw = world.swarmers.find((s) => s.id === ud.swarmerId);
        spawnTracer(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, hp.x, hp.y, hp.z, 0xfef08a);
        if (sw && sw.active) {
          sw.hp = Math.max(0, sw.hp - cfg.weakspotDamage);
          sw.hitFlashSec = 0.14;
          spawnSparks(hp.x, hp.y, hp.z, 'crimson', 7);
          spawnWorldPopup(hp.x, hp.y + 0.35, hp.z, `-${cfg.weakspotDamage}`, 'weakspot');
          if (sw.hp <= 0) killSwarmer(sw);
        }
      } else if (ud.beastId) {
        const beast = world.beasts.find((b) => b.id === ud.beastId);
        spawnTracer(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, hp.x, hp.y, hp.z, ud.hitPart === 'weakspot' ? 0xff9f43 : 0xe0f2fe);
        if (beast && beast.state !== 'dead') {
          if (beast.state === 'dormant') {
            beast.state = 'chase';
            beast.stateTimer = 0;
            triggerBeastAlertEffects(beast, '受擊');
          }
          if (ud.hitPart === 'weakspot') {
            const isOverheated = beast.state === 'stunned';
            const dmg = Math.round(cfg.weakspotDamage * (isOverheated ? cfg.beastOverheatDamageMul : 1));
            beast.hp = Math.max(0, beast.hp - dmg);
            beast.hitFlashSec = 0.14;
            spawnSparks(hp.x, hp.y, hp.z, 'crimson', 10);
            spawnWorldPopup(hp.x, hp.y + 0.45, hp.z, isOverheated ? `-${dmg} 過熱暴擊!` : `-${dmg} 熱核!`, 'weakspot');
            if (beast.hp <= 0) killBeast(beast);
          } else {
            spawnSparks(hp.x, hp.y, hp.z, 'ice', 8);
            spawnWorldPopup(hp.x, hp.y + 0.4, hp.z, '彈開!', 'ricochet');
            const reflAngle = Math.atan2(shotDir.z, shotDir.x) + (Math.random() > 0.5 ? 2.1 : -2.1);
            spawnTracer(
              hp.x,
              hp.y,
              hp.z,
              hp.x + Math.cos(reflAngle) * 2.2,
              hp.y + 0.45,
              hp.z + Math.sin(reflAngle) * 2.2,
              0x7dd3fc,
            );
          }
        }
      }
    } else {
      const ex = muzzleWorld.x + shotDir.x * wallDist;
      const ey = Math.max(0.15, muzzleWorld.y + shotDir.y * wallDist);
      const ez = muzzleWorld.z + shotDir.z * wallDist;
      spawnTracer(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, ex, ey, ez);
      if (wallDist < 23.8) spawnSparks(ex, ey, ez, 'amber', 5);
    }

    if (magAmmo === 0 && reserveAmmo > 0) startReload();
  };

  /** Complete 2A + 2B Clean Restart: ZERO residual UI, aggro, popups, timers, audio, swarmers, or leaks! */
  const resetRun = () => {
    phase = 'playing';
    paramsOpen = false;
    carriageModalOpen = false;
    keys.clear();
    isFiringHeld = false;

    stopAudioAsset(iceCrackAudio);
    stopAudioAsset(iceMeltAudio);
    clearAllPopupsAndPools();

    playerX = spawnPos.x;
    playerZ = spawnPos.z;
    playerYaw = Math.PI * 0.85;
    hasFreshAimSinceReset = false;
    spawnGraceSec = 1.5;
    playerGroup.position.set(playerX, 0, playerZ);
    playerBodyGroup.position.set(0, 0, 0);
    playerBodyGroup.rotation.set(0, playerYaw, 0);
    camKickX = 0;
    camKickZ = 0;
    camTarget.set(playerX, 0.8, playerZ - 1.1);

    muzzleFlashTimer = 0;
    muzzleFlashMesh.visible = false;
    muzzleLight.intensity = 0;

    flashlightOn = true;
    bodyTemp = 100;
    frozenSlots = 0;
    playerHp = cfg.playerMaxHp;
    stormLeftSec = cfg.stormDurationSec;
    elapsedSec = 0;
    launchElapsed = 0;
    flickerTimer = 0;
    hitFlashTimer = 0;
    toastTimer = 0;

    backpack = new Array(cfg.backpackSlots).fill(null);
    totalLootCollected = 0;
    cratesOpenedCount = 0;
    totalFuelBurned = 0;
    totalMeltLooted = 0;
    totalFuelLooted = 0;
    totalAmmoLooted = 0;
    kills = 0;
    nearCrate = null;
    nearOrgan = null;
    nearTrainZone = false;

    // Reset 2B carriages, flamethrower, thermal pool & swarmers
    engineRunning = true;
    heatLevel = cfg.heatBaseEngine;
    siegeCooldown = 0;
    siegeWavesTriggered = 0;
    flamethrowerEquipped = false;
    thawState = 'idle';
    thawPreheatOn = false;
    thawProgress = 0;
    procState = 'idle';
    procRecipe = 'ammo';
    procProgress = 0;
    turretEnabled = false;
    turretAmmo = cfg.turretStartAmmo;
    turretFireCooldown = 0;
    turretMuzzleTimer = 0;
    world.turretMuzzleMesh.visible = false;
    world.turretYawGroup.rotation.y = 0;

    for (const o of world.organDrops) {
      o.active = false;
      o.group.visible = false;
    }
    for (const sw of world.swarmers) {
      sw.active = false;
      sw.hp = cfg.swarmerMaxHp;
      sw.hitFlashSec = 0;
      sw.attackCooldown = 0;
      sw.group.visible = false;
    }

    magAmmo = cfg.magazineSize;
    reserveAmmo = cfg.startingReserveAmmo;
    reloading = false;
    reloadElapsed = 0;
    fireCooldown = 0;

    world.trainGroup.position.set(0, 0, 0);
    world.trainHeadlight.intensity = 85;
    world.iceBarrierGroup.position.set(11.2, 0, -4.6);
    world.iceBarrierGroup.scale.set(1, 1, 1);
    world.iceBarrierGroup.visible = true;
    for (const m of world.iceBarrierMats) {
      m.emissive.setHex(0x0ea5e9);
      m.emissiveIntensity = 0.4;
    }

    const resetItems: LootItemKind[][] = [
      ['melt', 'ammo'],
      ['melt', 'raw'],
      ['fuel', 'ammo'],
      ['fuel', 'raw'],
      ['melt', 'ammo'],
      ['melt', 'raw'],
      ['fuel', 'ammo'],
      ['raw', 'ammo'],
    ];
    world.crates.forEach((c, idx) => {
      c.items = [...resetItems[idx]];
      c.opened = false;
      c.lidMesh.rotation.set(0, 0, 0);
      c.lidMesh.position.set(0, 0.78, 0);
      c.beaconMat.emissiveIntensity = 1.35;
    });

    for (const b of world.beasts) {
      b.x = b.spawnX;
      b.z = b.spawnZ;
      b.yaw = b.spawnYaw;
      b.hp = cfg.beastMaxHp;
      b.maxHp = cfg.beastMaxHp;
      b.state = 'dormant';
      b.stateTimer = 0;
      b.hitFlashSec = 0;
      b.attackCooldown = 0;
      b.chargeCooldown = 0;
      b.eyeLitAccum = 0;
      b.chargeHitPlayer = false;
      b.lastStunObstacle = null;
      b.group.position.set(b.x, 0, b.z);
      b.group.rotation.set(0, b.yaw, 0);
      b.group.visible = true;
      b.weakspotMesh.scale.set(1, 1, 1);
      b.eyeMat.color.setHex(0xbae6fd);
      b.eyeMat.emissive.setHex(0x38bdf8);
      b.eyeMat.emissiveIntensity = 0.9;
      b.weakspotMat.color.setHex(0xff3b47);
      b.weakspotMat.emissive.setHex(0xff1e2d);
      b.weakspotMat.emissiveIntensity = 1.4;
      b.weakspotGlowLight.intensity = 6.5;
      b.weakspotGlowLight.distance = 5.2;
      const alertEl = alertEls[b.id];
      if (alertEl) {
        alertEl.className = 'p3d-alert-bubble hidden';
        alertEl.textContent = '!';
      }
    }

    toastEl.className = 'p3d-toast hidden';
    toastEl.textContent = '';
    promptChipEl.classList.add('hidden');
    hitVignetteEl.classList.remove('is-hit');
    fadeCurtainEl.classList.remove('is-fading');
    settleModalEl.classList.add('hidden');
    paramsModalEl.classList.add('hidden');
    carriageModalEl.classList.add('hidden');
    stormBannerEl.classList.remove('is-warn', 'is-danger');
    stormTimeEl.textContent = formatClock(stormLeftSec);
    meltPillEl.textContent = `🔷 融軌材料 0/${cfg.meltMaterialsRequired}`;
    meltPillEl.classList.remove('is-ready');
    hpFillEl.style.width = '100%';
    hpValEl.textContent = String(cfg.playerMaxHp);
    tempFillEl.style.width = '100%';
    tempValEl.textContent = '100%';
    zoneTagEl.textContent = '☀ 暖橙光池（安全解凍）';
    zoneTagEl.className = 'p3d-zone-tag is-warm';

    rootNode.dataset.phase = 'playing';
    rootNode.dataset.kills = '0';
    rootNode.dataset.hp = String(cfg.playerMaxHp);
    rootNode.dataset.temp = '100';
    rootNode.dataset.frozen = '0';
    rootNode.dataset.melt = '0';
    rootNode.dataset.stunned = '0';
    rootNode.dataset.carriageOpen = 'false';

    syncFlashlightUi();
    renderBackpackUi();
    updateAmmoUi();
    updateThermalHud();
    updateCarriageUi();
    syncCursorVisibility();
  };

  // =========================================================================
  // 5. Input Handling (Mouse-Lock Isolated from Carriage / Params Modals!)
  // =========================================================================
  const keys = new Set<string>();

  const isCompactViewport = () =>
    Boolean(window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 900 || window.innerHeight <= 460);

  const isUiModalBlocking = () => paramsOpen || carriageModalOpen || phase !== 'playing';

  const syncCursorVisibility = () => {
    const showDefault = isUiModalBlocking() || isCompactViewport();
    hostEl.classList.toggle('p3d-show-cursor', showDefault);
    if (showDefault) reticleEl.classList.add('hidden');
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    const code = e.code;

    if (code === 'Escape') {
      if (paramsOpen) {
        paramsOpen = false;
        paramsModalEl.classList.add('hidden');
        syncCursorVisibility();
      } else if (carriageModalOpen) {
        closeCarriageModal();
      }
      return;
    }

    if (code === 'KeyC' && phase === 'playing' && !paramsOpen) {
      if (carriageModalOpen) closeCarriageModal();
      else openCarriageModal();
      return;
    }

    if (code === 'KeyK' && phase === 'playing' && !paramsOpen) {
      toggleEngine();
      return;
    }

    if (carriageModalOpen || paramsOpen) {
      if (code === 'KeyE' && carriageModalOpen) closeCarriageModal();
      return;
    }

    keys.add(code);
    if (code === 'KeyF') toggleFlashlight();
    else if (code === 'KeyE') handlePrimaryInteract();
    else if (code === 'KeyB') burnFuel();
    else if (code === 'KeyQ') unpackAmmoPack();
    else if (code === 'KeyR') startReload();
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };

  const updateMouseNdcFromClient = (clientX: number, clientY: number, hideOverUi = false) => {
    const rect = renderer.domElement.getBoundingClientRect();
    mouseNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    mouseNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    reticleEl.style.left = `${clientX}px`;
    reticleEl.style.top = `${clientY}px`;
    if (hideOverUi || isUiModalBlocking() || isCompactViewport()) {
      reticleEl.classList.add('hidden');
    } else {
      reticleEl.classList.remove('hidden');
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const overUi =
      e.target instanceof Element &&
      Boolean(
        e.target.closest('button, a, .p3d-topbar-right, .p3d-bottom-hud, .p3d-modal, .p3d-prompt-chip, .p3d-thermal-card'),
      );
    if (!overUi && !isUiModalBlocking()) hasFreshAimSinceReset = true;
    updateMouseNdcFromClient(e.clientX, e.clientY, overUi);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.button !== 0 || isUiModalBlocking()) return;
    if (e.target !== renderer.domElement) return;
    updateMouseNdcFromClient(e.clientX, e.clientY, false);
    isFiringHeld = true;
    if (fireCooldown <= 0) fireOneShot();
  };

  const onPointerUp = () => {
    isFiringHeld = false;
  };

  const onWheel = (e: WheelEvent) => {
    if (isUiModalBlocking()) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.91 : 1.1;
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, cfg.cameraZoomMin, cfg.cameraZoomMax);
    camera.updateProjectionMatrix();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

  // Topbar & HUD button handlers
  document.getElementById('p3d-btn-carriage')?.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    if (carriageModalOpen) closeCarriageModal();
    else openCarriageModal();
  });
  btnFlashEl.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    toggleFlashlight();
  });
  document.getElementById('p3d-btn-burn')?.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    burnFuel();
  });
  btnEngineEl.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    toggleEngine();
  });
  promptChipEl.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    handlePrimaryInteract();
  });
  document.getElementById('p3d-btn-restart')?.addEventListener('click', () => resetRun());

  // 2B Carriage Production Modal Actions
  document.getElementById('p3d-carriage-close')?.addEventListener('click', () => closeCarriageModal());
  btnEngineModalEl.addEventListener('click', () => {
    toggleEngine();
    updateCarriageUi();
  });
  btnLaunchModalEl.addEventListener('click', () => {
    if (countItems('melt', true) >= cfg.meltMaterialsRequired) triggerLaunchSequence();
  });

  btnFeedThawEl.addEventListener('click', () => {
    if (thawState !== 'idle' || flamethrowerEquipped) return;
    if (!consumeUnfrozenItem('organ')) {
      showToast('需先擊殺冰封異獸並拾取未結凍「🧬 熱核器官」！', 'danger', 2.2);
      return;
    }
    thawState = 'running';
    thawProgress = 0;
    showToast('🧪 解凍廂啟動：正在加工「熱浪噴射組件」…（總熱能上升）', 'warm', 2.4);
    updateCarriageUi();
    updateThermalHud();
  });

  btnPreheatThawEl.addEventListener('click', () => {
    thawPreheatOn = !thawPreheatOn;
    showToast(
      thawPreheatOn ? '⚡ 解凍廂高壓預熱開啟（加速爐熱輸出）' : '⏹ 解凍廂高壓預熱關閉',
      thawPreheatOn ? 'warm' : 'normal',
      2.0,
    );
    updateCarriageUi();
    updateThermalHud();
  });

  btnClaimThawEl.addEventListener('click', () => {
    if (thawState !== 'ready') return;
    thawState = 'idle';
    thawProgress = 0;
    flamethrowerEquipped = true;
    updateAmmoUi();
    updateCarriageUi();
    showToast('🔥 已裝備「熱浪噴射組件」！步槍已升級為範圍噴火＋碎冰特效！', 'warm', 3.0);
  });

  const startProcessor = (recipe: ProcRecipe) => {
    if (procState !== 'idle') return;
    const fedRaw = consumeUnfrozenItem('raw') || consumeUnfrozenItem('melt');
    if (!fedRaw) {
      showToast('背包無可用未結凍「⚙ 凍結原料」（請開貨箱搜刮或回光池解凍）', 'danger', 2.2);
      return;
    }
    procRecipe = recipe;
    procState = 'running';
    procProgress = 0;
    showToast(`⚙ 加工廂啟動：壓製${recipe === 'ammo' ? '步槍彈藥 (+36)' : '暖爐燃料 (+1)'}…`, 'warm', 2.2);
    updateCarriageUi();
    updateThermalHud();
  };

  btnProcAmmoEl.addEventListener('click', () => startProcessor('ammo'));
  btnProcFuelEl.addEventListener('click', () => startProcessor('fuel'));

  btnClaimProcEl.addEventListener('click', () => {
    if (procState !== 'ready') return;
    if (procRecipe === 'ammo') {
      reserveAmmo += 36;
      procState = 'idle';
      procProgress = 0;
      updateAmmoUi();
      showToast('📦 已領取加工彈藥：備彈 +36 發', 'warm', 2.2);
    } else {
      if (!tryAddItem('fuel')) {
        showToast('❄ 背包滿格，無法領取燃料！', 'danger', 2.0);
        return;
      }
      totalFuelLooted++;
      procState = 'idle';
      procProgress = 0;
      renderBackpackUi();
      showToast('📦 已領取加工燃料 +1（按 B 可延後風暴 +30s）', 'warm', 2.2);
    }
    updateCarriageUi();
  });

  btnTurretToggleEl.addEventListener('click', () => {
    turretEnabled = !turretEnabled;
    showToast(
      turretEnabled ? '🔫 武裝廂車頂自動炮塔已啟動！（索敵射擊並消耗炮塔備彈）' : '⏹ 武裝廂自動炮塔已關閉',
      turretEnabled ? 'warm' : 'normal',
      2.2,
    );
    updateCarriageUi();
    updateThermalHud();
  });

  btnTurretReloadEl.addEventListener('click', () => {
    if (reserveAmmo <= 0) return;
    const take = Math.min(cfg.turretReloadBatch, reserveAmmo);
    reserveAmmo -= take;
    turretAmmo += take;
    updateAmmoUi();
    updateCarriageUi();
    showToast(`🔫 已為武裝廂自動炮塔裝填 +${take} 發彈藥`, 'warm', 2.0);
  });

  backpackBarEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-slot-idx]');
    if (!btn) return;
    btn.blur();
    const idx = Number(btn.dataset.slotIdx);
    const item = backpack[idx];
    if (!item) return;
    if (isSlotFrozen(idx)) {
      showToast(`❄ 第 ${idx + 1} 格「${ITEM_META[item].label}」已結凍鎖定，請回列車暖光池解凍！`, 'danger', 2.4);
      return;
    }
    if (item === 'fuel') burnFuel();
    else if (item === 'ammo') unpackAmmoPack(idx);
    else if (item === 'organ' || item === 'raw') openCarriageModal();
    else showToast('🔷 融軌材料已解凍！集滿 3 份回列車旁按 E 破冰發車', 'warm', 2.2);
  });

  // =========================================================================
  // 6. Live Config Application (Modal UI + Console `window.snowTrain`)
  // =========================================================================
  const applyConfigLive = (next: SnowTrainConfig) => {
    const shadowChanged = next.shadowMapSize !== cfg.shadowMapSize;
    cfg = cloneSnowTrainConfig(next);

    camera.zoom = THREE.MathUtils.clamp(camera.zoom, cfg.cameraZoomMin, cfg.cameraZoomMax);
    camera.updateProjectionMatrix();

    if (scene.fog instanceof THREE.FogExp2) scene.fog.density = cfg.fogDensity;
    world.hemiLight.intensity = cfg.ambientIntensity;
    world.dirLight.intensity = cfg.dirLightIntensity;
    world.snowPoints.visible = cfg.snowEnabled;
    statsHudEl.style.display = cfg.showStatsHud ? 'inline-flex' : 'none';

    for (const pt of world.trainLights) {
      pt.intensity = cfg.lightIntensity;
      pt.distance = cfg.lightPoolRadius * 1.9;
    }
    world.poolGlowMesh.scale.set(cfg.lightPoolRadius * 2.15, cfg.lightPoolRadius * 2.15, 1);
    world.poolRingMesh.scale.set(cfg.lightPoolRadius, cfg.lightPoolRadius, 1);

    flashlight.distance = cfg.flashlightDistance;
    flashlight.angle = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(cfg.flashlightAngleDeg, 12, 70));
    flashlight.penumbra = cfg.flashlightPenumbra;
    stealthLight.intensity = cfg.stealthLightIntensity;
    stealthLight.distance = cfg.stealthLightRadius;

    for (const b of world.beasts) {
      b.maxHp = cfg.beastMaxHp;
      b.hp = Math.min(b.hp, cfg.beastMaxHp);
    }

    if (shadowChanged) {
      const s = cfg.shadowMapSize as ShadowMapSizeOption;
      world.dirLight.shadow.mapSize.set(s, s);
      world.dirLight.shadow.map?.dispose();
      world.dirLight.shadow.map = null;
    }

    magAmmo = Math.min(magAmmo, cfg.magazineSize);
    updateAmmoUi();
    updateThermalHud();
  };

  const renderParamsModal = () => {
    paramsBodyEl.innerHTML = SNOW_TRAIN_PARAM_ROWS.map((row) => {
      const val = cfg[row.key];
      let inputHtml = '';
      if (row.kind === 'boolean') {
        inputHtml = `<input type="checkbox" data-p3d-key="${row.key}" ${val ? 'checked' : ''} />`;
      } else if (row.kind === 'select' && row.options) {
        inputHtml = `<select data-p3d-key="${row.key}">${row.options
          .map((o) => `<option value="${o}" ${Number(val) === o ? 'selected' : ''}>${o}px</option>`)
          .join('')}</select>`;
      } else {
        inputHtml = `<input type="number" data-p3d-key="${row.key}" value="${val}" min="${row.min ?? ''}" max="${row.max ?? ''}" step="${row.step ?? 'any'}" />`;
      }
      return `
        <div class="p3d-param-row">
          <div class="p3d-param-info">
            <span>[${row.category}] ${row.label}</span>
            <small>${row.note}</small>
          </div>
          <div class="p3d-param-ctrl">
            ${inputHtml}
            ${row.unit ? `<small style="color:#94a3b8;">${row.unit}</small>` : ''}
          </div>
        </div>
      `;
    }).join('');
  };

  document.getElementById('p3d-btn-params')?.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    paramsOpen = true;
    closeCarriageModal();
    isFiringHeld = false;
    keys.clear();
    renderParamsModal();
    paramsModalEl.classList.remove('hidden');
    syncCursorVisibility();
  });
  document.getElementById('p3d-params-close')?.addEventListener('click', () => {
    paramsOpen = false;
    paramsModalEl.classList.add('hidden');
    syncCursorVisibility();
  });
  document.getElementById('p3d-params-reset')?.addEventListener('click', () => {
    applyConfigLive(DEFAULT_SNOW_TRAIN_CONFIG);
    renderParamsModal();
  });
  document.getElementById('p3d-params-apply')?.addEventListener('click', () => {
    const next = cloneSnowTrainConfig(cfg);
    paramsBodyEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-p3d-key]').forEach((el) => {
      const key = el.dataset.p3dKey as keyof SnowTrainConfig;
      if (el instanceof HTMLInputElement && el.type === 'checkbox') {
        (next as unknown as Record<string, unknown>)[key] = el.checked;
      } else {
        const num = Number(el.value);
        if (Number.isFinite(num)) (next as unknown as Record<string, unknown>)[key] = num;
      }
    });
    applyConfigLive(next);
    paramsOpen = false;
    paramsModalEl.classList.add('hidden');
    syncCursorVisibility();
  });

  // Expose live console tuning & QA telemetry (`window.snowTrain`)
  const consoleApi = {
    get config() {
      return cfg;
    },
    set<K extends keyof SnowTrainConfig>(key: K, value: SnowTrainConfig[K]) {
      const next = cloneSnowTrainConfig(cfg);
      next[key] = value;
      applyConfigLive(next);
      return cfg[key];
    },
    apply(patch: Partial<SnowTrainConfig>) {
      applyConfigLive({ ...cfg, ...patch });
      return cfg;
    },
    reset() {
      applyConfigLive(DEFAULT_SNOW_TRAIN_CONFIG);
      return cfg;
    },
    restart() {
      resetRun();
      return this.getMetrics();
    },
    damagePlayer(dmg: number) {
      applyPlayerDamage(dmg, '實測傷害');
      return { phase, playerHp };
    },
    getMetrics() {
      let sceneObjects = 0;
      scene.traverse(() => sceneObjects++);
      return {
        phase,
        playerHp: Math.round(playerHp),
        bodyTemp: Math.round(bodyTemp),
        frozenSlots,
        heatLevel: Math.round(heatLevel),
        heatZone: getThermalZone(heatLevel, cfg),
        engineRunning,
        flamethrowerEquipped,
        activeSwarmers: getActiveSwarmerCount(),
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        sceneObjects,
        domPopups: worldFxEl.querySelectorAll('.p3d-dmg-pop').length,
        activeShards: iceShardPool.filter((s) => s.life > 0).length,
      };
    },
  };
  (window as unknown as { snowTrain?: typeof consoleApi }).snowTrain = consoleApi;

  // =========================================================================
  // 7. Resize & Main Simulation Loop
  // =========================================================================
  const onResize = () => {
    const w = Math.max(320, hostEl.clientWidth);
    const h = Math.max(200, hostEl.clientHeight);
    renderer.setSize(w, h);
    const asp = w / h;
    camera.left = -frustumHalfHeight * asp;
    camera.right = frustumHalfHeight * asp;
    camera.top = frustumHalfHeight;
    camera.bottom = -frustumHalfHeight;
    camera.updateProjectionMatrix();
    syncCursorVisibility();
  };
  window.addEventListener('resize', onResize);

  const camTarget = new THREE.Vector3(playerX, 0.8, playerZ - 1.1);
  const projVec = new THREE.Vector3();
  const invSqrt2 = Math.SQRT1_2;
  let lastTimeMs = performance.now();
  let animTime = 0;
  let fpsFrames = 0;
  let fpsAccum = 0;

  syncFlashlightUi();
  renderBackpackUi();
  updateAmmoUi();
  updateThermalHud();
  updateCarriageUi();
  syncCursorVisibility();

  const projectToScreen = (wx: number, wy: number, wz: number) => {
    projVec.set(wx, wy, wz).project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    return {
      x: (projVec.x * 0.5 + 0.5) * rect.width,
      y: (-projVec.y * 0.5 + 0.5) * rect.height,
      visible: projVec.z >= -1 && projVec.z <= 1,
    };
  };

  const animate = (nowMs: number) => {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
    lastTimeMs = nowMs;
    animTime += dt;

    fpsFrames++;
    fpsAccum += dt;
    if (fpsAccum >= 0.45) {
      const fps = Math.round(fpsFrames / fpsAccum);
      fpsValEl.textContent = String(fps);
      rootNode.dataset.fps = String(fps);
      let objCount = 0;
      scene.traverse(() => objCount++);
      objValEl.textContent = String(objCount);
      rootNode.dataset.objects = String(objCount);
      const tris = renderer.info.render.triangles;
      triValEl.textContent = tris >= 1000 ? `${(tris / 1000).toFixed(1)}k` : String(tris);
      fpsFrames = 0;
      fpsAccum = 0;
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastEl.classList.add('hidden');
    }
    if (hitFlashTimer > 0) {
      hitFlashTimer -= dt;
      if (hitFlashTimer <= 0) hitVignetteEl.classList.remove('is-hit');
    }

    if (flickerTimer > 0) flickerTimer = Math.max(0, flickerTimer - dt);
    const flickerMul = flickerTimer > 0 ? (Math.sin(animTime * 72) > 0.15 ? 0.12 : 1.15) : 1.0;

    // Warm train light intensity reflects engine ON/OFF
    const engineLightScale = engineRunning ? 1.0 : 0.32;
    const warmPulse = 1 + Math.sin(animTime * 3.1) * 0.06 + Math.sin(animTime * 7.3) * 0.025;
    for (const pt of world.trainLights) {
      pt.intensity = cfg.lightIntensity * engineLightScale * warmPulse * (flickerTimer > 0 ? 0.72 + 0.28 * flickerMul : 1);
    }

    // Snow drift
    if (world.snowPoints.visible) {
      const pos = world.snowPositions;
      for (let i = 0; i < pos.length; i += 3) {
        pos[i] += 0.9 * dt;
        pos[i + 1] -= 1.85 * dt;
        pos[i + 2] += 0.45 * dt;
        if (pos[i + 1] < 0.05) {
          pos[i] = playerX + (Math.random() - 0.5) * 34;
          pos[i + 1] = 10.5;
          pos[i + 2] = playerZ + (Math.random() - 0.5) * 28;
        }
      }
      world.snowPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Bob active Frozen Organ Drops
    for (const o of world.organDrops) {
      if (!o.active) continue;
      o.group.position.y = 0.52 + Math.sin(animTime * 4.2) * 0.14;
      o.group.rotation.y += dt * 1.8;
    }

    // =========================================================================
    // Active Gameplay Update
    // =========================================================================
    if (phase === 'playing') {
      elapsedSec += dt;
      stormLeftSec = Math.max(0, stormLeftSec - dt);

      stormTimeEl.textContent = formatClock(stormLeftSec);
      stormBannerEl.classList.toggle('is-warn', stormLeftSec <= 60 && stormLeftSec > 30);
      stormBannerEl.classList.toggle('is-danger', stormLeftSec <= 30);

      if (stormLeftSec <= 0) {
        const distToPool = Math.hypot(playerX - world.poolCenter.x, playerZ - world.poolCenter.z);
        const inside = distToPool <= cfg.lightPoolRadius;
        openSettlement(
          false,
          inside
            ? '極寒風暴已吞沒驛站，列車尚未備齊 3 份融軌材料而被冰封在站內。'
            : '極寒風暴歸零時你仍滯留在黑暗雪原中，未能及時返回列車！',
        );
      }

      // --- 2B Carriage Production Progress + Thermal Pool + Chimney Black Smoke + Overload Siege ---
      if (engineRunning) {
        if (thawState === 'running') {
          thawProgress += dt;
          if (thawProgress >= cfg.thawOrganSec) {
            thawProgress = cfg.thawOrganSec;
            thawState = 'ready';
            showToast('✅ 解凍廂完成！「🔥 熱浪噴射組件」可領取裝備！', 'warm', 2.8);
          }
        }
        if (procState === 'running') {
          const procDur = procRecipe === 'ammo' ? cfg.processAmmoSec : cfg.processFuelSec;
          procProgress += dt;
          if (procProgress >= procDur) {
            procProgress = procDur;
            procState = 'ready';
            showToast(`✅ 加工廂完成！可領取${procRecipe === 'ammo' ? '步槍彈藥 (+36)' : '暖爐燃料 (+1)'}`, 'warm', 2.6);
          }
        }
      }

      // Update carriage LED beacons
      world.thawCarLedMat.emissiveIntensity = thawState === 'ready' ? 4.0 : thawState === 'running' || thawPreheatOn ? 2.6 : 0.4;
      world.procCarLedMat.emissiveIntensity = procState === 'ready' ? 4.0 : procState === 'running' ? 2.6 : 0.4;
      world.turretLedMat.emissiveIntensity = turretEnabled && turretAmmo > 0 && engineRunning ? 3.2 : 0.3;

      // Step Thermal Pool
      const activeMachines = getActiveMachineCount();
      heatLevel = stepThermalPool(heatLevel, activeMachines, engineRunning, dt, cfg);
      const heatZone = getThermalZone(heatLevel, cfg);

      // Locomotive Chimney Smoke (Safe wisps / Warn grey / Danger billowing thick BLACK smoke!)
      if (engineRunning) {
        const spawnInterval = heatZone === 'danger' ? 0.11 : heatZone === 'warn' ? 0.24 : 0.52;
        smokeSpawnAccum += dt;
        if (smokeSpawnAccum >= spawnInterval) {
          smokeSpawnAccum = 0;
          spawnChimneySmoke(heatZone);
        }
      }

      // Thermal Danger Overload -> Spawn 6-10 Reskinned Heat-Seeking Siege Swarmers!
      if (siegeCooldown > 0) siegeCooldown = Math.max(0, siegeCooldown - dt);
      if (heatZone === 'danger' && engineRunning && siegeCooldown <= 0 && getActiveSwarmerCount() === 0) {
        spawnOverloadSiegeWave();
      }
      updateThermalHud();

      // --- 2B Armory Auto-Turret Tracking & Firing (consumes turret ammo) ---
      if (turretFireCooldown > 0) turretFireCooldown -= dt;
      if (turretMuzzleTimer > 0) {
        turretMuzzleTimer -= dt;
        world.turretMuzzleMesh.visible = true;
      } else {
        world.turretMuzzleMesh.visible = false;
      }

      if (engineRunning && turretEnabled && turretAmmo > 0) {
        let targetX = 0;
        let targetZ = 0;
        let bestDist = cfg.turretRange;
        let targetSwarmer: SiegeSwarmer3D | null = null;
        let targetBeast: IceBeast3D | null = null;

        // Prioritize closest active siege swarmer, then closest awake ice beast
        for (const sw of world.swarmers) {
          if (!sw.active) continue;
          const d = Math.hypot(sw.x - world.turretOrigin.x, sw.z - world.turretOrigin.z);
          if (d < bestDist) {
            bestDist = d;
            targetSwarmer = sw;
            targetBeast = null;
            targetX = sw.x;
            targetZ = sw.z;
          }
        }
        if (!targetSwarmer) {
          for (const b of world.beasts) {
            if (b.state === 'dead' || b.state === 'dormant') continue;
            const d = Math.hypot(b.x - world.turretOrigin.x, b.z - world.turretOrigin.z);
            if (d < bestDist) {
              bestDist = d;
              targetBeast = b;
              targetX = b.x;
              targetZ = b.z;
            }
          }
        }

        if (targetSwarmer || targetBeast) {
          const desiredYaw = Math.atan2(targetX - world.turretOrigin.x, targetZ - world.turretOrigin.z);
          const diff = shortestAngleDelta(world.turretYawGroup.rotation.y, desiredYaw);
          world.turretYawGroup.rotation.y += Math.max(-6 * dt, Math.min(6 * dt, diff));

          if (turretFireCooldown <= 0 && Math.abs(diff) < 0.35) {
            turretFireCooldown = 1 / Math.max(0.5, cfg.turretFireRatePerSec);
            turretAmmo--;
            turretMuzzleTimer = 0.06;
            spawnTracer(
              world.turretOrigin.x,
              world.turretOrigin.y,
              world.turretOrigin.z,
              targetX,
              0.9,
              targetZ,
              0x38bdf8,
            );
            if (targetSwarmer) {
              targetSwarmer.hp = Math.max(0, targetSwarmer.hp - cfg.turretDamage);
              targetSwarmer.hitFlashSec = 0.12;
              spawnSparks(targetX, 0.7, targetZ, 'amber', 6);
              spawnWorldPopup(targetX, 1.3, targetZ, `-${cfg.turretDamage} 炮塔`, 'normal');
              if (targetSwarmer.hp <= 0) killSwarmer(targetSwarmer);
            } else if (targetBeast) {
              targetBeast.hp = Math.max(0, targetBeast.hp - Math.round(cfg.turretDamage * 0.75));
              targetBeast.hitFlashSec = 0.12;
              spawnSparks(targetX, 1.0, targetZ, 'amber', 6);
              if (targetBeast.hp <= 0) killBeast(targetBeast);
            }
          }
        }
      }

      // --- WASD Movement (Strictly blocked when Carriage/Params modal open!) ---
      let inUp = 0;
      let inRight = 0;
      if (!isUiModalBlocking()) {
        if (keys.has('KeyW') || keys.has('ArrowUp')) inUp += 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) inUp -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) inRight += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) inRight -= 1;
      }

      let moveX = (-inUp + inRight) * invSqrt2;
      let moveZ = (-inUp - inRight) * invSqrt2;
      const moveLen = Math.hypot(moveX, moveZ);
      if (moveLen > 0.01) {
        moveX /= moveLen;
        moveZ /= moveLen;
        const resolved = resolveCircleCollidersXZ(
          playerX + moveX * cfg.playerSpeed * dt,
          playerZ + moveZ * cfg.playerSpeed * dt,
          PLAYER_RADIUS,
          world.colliders,
          world.bounds,
        );
        playerX = resolved.x;
        playerZ = resolved.z;
        playerBodyGroup.position.y = Math.abs(Math.sin(animTime * 12)) * 0.07;
      } else {
        playerBodyGroup.position.y *= 0.85;
      }

      if (spawnGraceSec > 0) spawnGraceSec = Math.max(0, spawnGraceSec - dt);

      if (!isUiModalBlocking() && hasFreshAimSinceReset) {
        aimRaycaster.setFromCamera(mouseNdc, camera);
        const hitPt = aimRaycaster.ray.intersectPlane(groundPlaneY0, aimWorldPoint);
        if (hitPt) {
          const adx = hitPt.x - playerX;
          const adz = hitPt.z - playerZ;
          if (adx * adx + adz * adz > 0.04) playerYaw = Math.atan2(adx, adz);
        }
      }

      const fDirX = Math.sin(playerYaw);
      const fDirZ = Math.cos(playerYaw);
      flashlight.position.set(playerX + fDirX * 0.25, 2.1, playerZ + fDirZ * 0.25);
      flashlight.target.position.set(playerX + fDirX * 7.8, 0.0, playerZ + fDirZ * 7.8);
      flashlight.target.updateMatrixWorld();
      flashlight.intensity = flashlightOn ? cfg.flashlightIntensity * flickerMul : 0;

      stealthLight.position.set(playerX, 0.9, playerZ);
      stealthLight.intensity = flashlightOn ? cfg.stealthLightIntensity * 0.5 : cfg.stealthLightIntensity;

      // Temperature & Back-to-Front Backpack Freezing
      const distToPool = Math.hypot(playerX - world.poolCenter.x, playerZ - world.poolCenter.z);
      const inLightPool = distToPool <= cfg.lightPoolRadius;
      if (inLightPool && engineRunning) {
        bodyTemp = Math.min(100, bodyTemp + cfg.thawRatePerSec * dt);
        playerHp = Math.min(cfg.playerMaxHp, playerHp + cfg.safePoolHealPerSec * dt);
      } else if (inLightPool && !engineRunning) {
        // Engine OFF still protects from rapid deep freeze, cools slowly
        bodyTemp = Math.max(0, bodyTemp - cfg.freezeRateBase * 0.35 * dt);
      } else {
        const outsideDist = distToPool - cfg.lightPoolRadius;
        const rate = cfg.freezeRateBase + cfg.freezeRatePerMeter * outsideDist;
        bodyTemp = Math.max(0, bodyTemp - rate * dt);
      }

      const nextFrozen = Math.min(
        backpack.length,
        Math.floor(((100 - bodyTemp) / 100) * backpack.length + 0.0001),
      );
      if (nextFrozen !== frozenSlots) {
        const frozeMore = nextFrozen > frozenSlots;
        frozenSlots = nextFrozen;
        renderBackpackUi();
        if (frozeMore && nextFrozen >= 1) {
          showToast(`❄ 寒氣逼近！背包第 ${backpack.length - nextFrozen + 1} 格結凍鎖定`, 'normal', 2.0);
        }
      }

      rootNode.dataset.temp = String(Math.round(bodyTemp));
      rootNode.dataset.hp = String(Math.round(playerHp));
      hpFillEl.style.width = `${Math.max(0, Math.min(100, (playerHp / cfg.playerMaxHp) * 100))}%`;
      hpValEl.textContent = String(Math.round(playerHp));
      tempFillEl.style.width = `${Math.round(bodyTemp)}%`;
      tempValEl.textContent = `${Math.round(bodyTemp)}%`;
      zoneTagEl.textContent = inLightPool
        ? engineRunning
          ? '☀ 暖橙光池（安全解凍）'
          : '🛑 光池熄爐降溫中'
        : `❄ 黑暗雪原（凍結 ${frozenSlots}/8 格）`;
      zoneTagEl.className = `p3d-zone-tag ${inLightPool && engineRunning ? 'is-warm' : 'is-cold'}`;

      const unfrozenMelt = countItems('melt', true);
      const totalMelt = countItems('melt', false);
      const meltReady = unfrozenMelt >= cfg.meltMaterialsRequired;
      meltPillEl.textContent =
        totalMelt > unfrozenMelt
          ? `🔷 融軌材料 ${unfrozenMelt}/${cfg.meltMaterialsRequired}（${totalMelt - unfrozenMelt}凍）`
          : `🔷 融軌材料 ${unfrozenMelt}/${cfg.meltMaterialsRequired}`;
      meltPillEl.classList.toggle('is-ready', meltReady);

      // Context Interact Prompt (Organ -> Crate -> Train Launch / Carriage UI)
      nearOrgan = null;
      for (const o of world.organDrops) {
        if (o.active && Math.hypot(playerX - o.x, playerZ - o.z) <= 2.3) {
          nearOrgan = o;
          break;
        }
      }

      nearCrate = null;
      let bestCrateDist = Infinity;
      for (const c of world.crates) {
        if (c.items.length === 0) continue;
        const d = Math.hypot(playerX - c.x, playerZ - c.z);
        if (d <= c.interactRadius && d < bestCrateDist) {
          bestCrateDist = d;
          nearCrate = c;
        }
      }

      nearTrainZone = Math.hypot(playerX - world.boardingPoint.x, playerZ - world.boardingPoint.z) <= world.boardingPoint.radius;

      if (carriageModalOpen || paramsOpen) {
        promptChipEl.classList.add('hidden');
      } else if (nearOrgan) {
        promptTextEl.textContent = '拾取【🧬 凍結熱核器官】（送解凍廂製噴火組件）';
        promptChipEl.classList.remove('hidden');
      } else if (nearCrate) {
        promptTextEl.textContent = `搜刮【${nearCrate.label}】（含 ${nearCrate.items.length} 件物資）`;
        promptChipEl.classList.remove('hidden');
      } else if (nearTrainZone) {
        promptTextEl.textContent = meltReady
          ? `啟動破冰發車（融軌材料 ${unfrozenMelt}/${cfg.meltMaterialsRequired}）｜按 C 開產線`
          : '開啟列車產線控台（解凍廂／加工廂／武裝廂）';
        promptChipEl.classList.remove('hidden');
      } else {
        promptChipEl.classList.add('hidden');
      }

      // Reload & Fire cadence
      if (reloading) {
        reloadElapsed += dt;
        updateAmmoUi();
        if (reloadElapsed >= cfg.reloadTimeSec) {
          const need = cfg.magazineSize - magAmmo;
          const take = Math.min(need, reserveAmmo);
          magAmmo += take;
          reserveAmmo -= take;
          reloading = false;
          reloadElapsed = 0;
          updateAmmoUi();
        }
      }
      if (fireCooldown > 0) fireCooldown -= dt;
      if (isFiringHeld && !reloading && fireCooldown <= 0 && !isUiModalBlocking()) {
        fireOneShot();
      }

      // --- 2A Ice Beasts Update ---
      let stunnedCount = 0;
      for (const b of world.beasts) {
        if (b.state === 'dead') {
          alertEls[b.id]?.classList.add('hidden');
          continue;
        }

        b.animPhase += dt * 4.5;
        const events = stepBeastLogic(
          b,
          dt,
          playerX,
          playerZ,
          playerYaw,
          PLAYER_RADIUS,
          flashlightOn && spawnGraceSec <= 0,
          inLightPool,
          world.poolCenter,
          world.colliders,
          world.bounds,
          cfg,
        );

        for (const ev of events) {
          if (ev.type === 'wake') {
            triggerBeastAlertEffects(b, ev.reason || '熱源');
          } else if (ev.type === 'charge_start') {
            flickerTimer = Math.max(flickerTimer, 0.45);
            showToast(`⚡ ${b.name}被手電筒照眼激怒！即將直線衝鋒，橫向閃避誘它撞牆！`, 'danger', 2.4);
          } else if (ev.type === 'wall_stun') {
            playAudioAsset(iceCrackAudio);
            spawnIceShatterBurst(b.x, 1.0, b.z, 20);
            camKickX += (Math.random() - 0.5) * 0.55;
            camKickZ += (Math.random() - 0.5) * 0.55;
            spawnWorldPopup(b.x, 2.1, b.z, '💥 撞牆硬直！熱核過熱！', 'weakspot');
            showToast(`💫 ${b.name}撞擊硬直（${cfg.beastStunDurationSec.toFixed(1)}s）！背後熱核過熱亮起！`, 'warm', 2.6);
          } else if (ev.type === 'melee_hit' && ev.damage) {
            applyPlayerDamage(ev.damage, b.name);
          } else if (ev.type === 'charge_hit' && ev.damage) {
            const kdx = playerX - b.x;
            const kdz = playerZ - b.z;
            const kd = Math.max(0.1, Math.hypot(kdx, kdz));
            const pushed = resolveCircleCollidersXZ(
              playerX + (kdx / kd) * 1.4,
              playerZ + (kdz / kd) * 1.4,
              PLAYER_RADIUS,
              world.colliders,
              world.bounds,
            );
            playerX = pushed.x;
            playerZ = pushed.z;
            applyPlayerDamage(ev.damage, `${b.name}衝鋒`);
          }
        }

        const pSep = resolveCirclePairXZ(playerX, playerZ, PLAYER_RADIUS, b.x, b.z, b.radius, 0.65);
        if (pSep.collided) {
          const pr = resolveCircleCollidersXZ(pSep.ax, pSep.az, PLAYER_RADIUS, world.colliders, world.bounds);
          playerX = pr.x;
          playerZ = pr.z;
          const br = resolveCircleCollidersXZ(pSep.bx, pSep.bz, b.radius, world.colliders, world.bounds);
          b.x = br.x;
          b.z = br.z;
        }
      }

      // Mutual Beast <-> Beast blocking
      for (let i = 0; i < world.beasts.length; i++) {
        for (let j = i + 1; j < world.beasts.length; j++) {
          const a = world.beasts[i];
          const b = world.beasts[j];
          if (a.state === 'dead' || b.state === 'dead') continue;
          const sep = resolveCirclePairXZ(a.x, a.z, a.radius, b.x, b.z, b.radius, 0.5);
          if (sep.collided) {
            const ra = resolveCircleCollidersXZ(sep.ax, sep.az, a.radius, world.colliders, world.bounds);
            const rb = resolveCircleCollidersXZ(sep.bx, sep.bz, b.radius, world.colliders, world.bounds);
            a.x = ra.x;
            a.z = ra.z;
            b.x = rb.x;
            b.z = rb.z;
          }
        }
      }

      // --- 2B Heat-Seeking Siege Swarmers Update ---
      for (const sw of world.swarmers) {
        if (!sw.active) continue;
        sw.animPhase += dt * 7.5;
        if (sw.attackCooldown > 0) sw.attackCooldown -= dt;
        if (sw.hitFlashSec > 0) {
          sw.hitFlashSec -= dt;
          sw.coreMat.emissive.setHex(0xffffff);
          sw.coreMat.emissiveIntensity = 5.5;
        } else {
          sw.coreMat.emissive.setHex(0xff3b00);
          sw.coreMat.emissiveIntensity = 3.2;
        }

        // Swarmers seek the hot train/player directly!
        const dx = playerX - sw.x;
        const dz = playerZ - sw.z;
        const distP = Math.hypot(dx, dz);
        if (distP > sw.radius + PLAYER_RADIUS + 0.1) {
          const res = resolveCircleCollidersXZ(
            sw.x + (dx / distP) * cfg.swarmerSpeed * dt,
            sw.z + (dz / distP) * cfg.swarmerSpeed * dt,
            sw.radius,
            world.colliders,
            world.bounds,
          );
          sw.x = res.x;
          sw.z = res.z;
        }
        sw.yaw = Math.atan2(dx, dz);

        // Mutual Player <-> Swarmer blocking & attack
        const sSep = resolveCirclePairXZ(playerX, playerZ, PLAYER_RADIUS, sw.x, sw.z, sw.radius, 0.5);
        if (sSep.collided) {
          const pr = resolveCircleCollidersXZ(sSep.ax, sSep.az, PLAYER_RADIUS, world.colliders, world.bounds);
          playerX = pr.x;
          playerZ = pr.z;
          const sr = resolveCircleCollidersXZ(sSep.bx, sSep.bz, sw.radius, world.colliders, world.bounds);
          sw.x = sr.x;
          sw.z = sr.z;
        }
        if (distP <= sw.radius + PLAYER_RADIUS + 0.35 && sw.attackCooldown <= 0) {
          sw.attackCooldown = 1.15;
          applyPlayerDamage(cfg.swarmerDamage, '趨熱圍城小怪');
        }

        sw.group.position.set(sw.x, Math.abs(Math.sin(sw.animPhase)) * 0.1, sw.z);
        sw.group.rotation.y = sw.yaw;
      }

      // Sync player & beast visual transforms + overheated core / alert badges
      playerGroup.position.set(playerX, 0, playerZ);
      playerBodyGroup.rotation.y = playerYaw;

      for (const b of world.beasts) {
        if (b.state === 'dead') continue;
        const alertEl = alertEls[b.id];
        const isStunned = b.state === 'stunned';
        const isCharging = b.state === 'charging' || b.state === 'charge_windup';
        if (isStunned) stunnedCount++;

        const bounceY =
          b.state === 'charging'
            ? Math.abs(Math.sin(b.animPhase * 4.5)) * 0.14
            : b.state === 'chase'
              ? Math.abs(Math.sin(b.animPhase * 2.1)) * 0.08
              : 0;
        const shudderX = isStunned ? Math.sin(animTime * 42) * 0.05 : 0;
        b.group.position.set(b.x + shudderX, bounceY, b.z);
        b.group.rotation.y = b.yaw;
        b.group.rotation.x = isStunned ? 0.25 : b.state === 'melee_windup' ? -0.22 : b.state === 'charging' ? 0.12 : 0;

        const corePulse = 1 + Math.sin(b.animPhase * (isStunned ? 4.2 : 1.4)) * 0.24;
        const coreScale = isStunned ? 1.42 + Math.sin(animTime * 18) * 0.08 : isCharging ? 1.15 : 1.0;
        b.weakspotMesh.scale.set(coreScale, coreScale, coreScale);

        if (b.hitFlashSec > 0) {
          b.weakspotMat.emissive.setHex(0xffffff);
          b.weakspotMat.emissiveIntensity = 6.0;
        } else if (isStunned) {
          b.weakspotMat.color.setHex(0xff9f43);
          b.weakspotMat.emissive.setHex(0xff4500);
          b.weakspotMat.emissiveIntensity = 7.2 * corePulse;
          b.weakspotGlowLight.intensity = 28;
          b.weakspotGlowLight.distance = 8.5;
        } else {
          b.weakspotMat.color.setHex(0xff3b47);
          b.weakspotMat.emissive.setHex(0xff1e2d);
          b.weakspotMat.emissiveIntensity = (b.state === 'dormant' ? 1.35 : 3.4) * corePulse;
          b.weakspotGlowLight.intensity = b.state === 'dormant' ? 6.5 : 14;
          b.weakspotGlowLight.distance = 5.4;
        }

        if (b.state === 'charge_windup' || b.state === 'charging') {
          b.eyeMat.color.setHex(0xfef08a);
          b.eyeMat.emissive.setHex(0xff5500);
          b.eyeMat.emissiveIntensity = 4.6;
        } else if (b.state !== 'dormant') {
          b.eyeMat.color.setHex(0xff3b47);
          b.eyeMat.emissive.setHex(0xff1e2d);
          b.eyeMat.emissiveIntensity = isStunned ? 0.6 : 3.0;
        }

        if (alertEl) {
          if (b.state === 'dormant') {
            alertEl.classList.add('hidden');
          } else {
            const p = projectToScreen(b.x, 2.35, b.z);
            if (p.visible) {
              alertEl.className = `p3d-alert-bubble ${isStunned ? 'is-stunned' : isCharging ? 'is-charging' : ''}`;
              alertEl.textContent = isStunned
                ? `💫 硬直 ${b.stateTimer.toFixed(1)}s · 熱核過熱!`
                : b.state === 'charge_windup'
                  ? '⚡ 蓄力衝鋒!'
                  : b.state === 'charging'
                    ? '⚡ 衝鋒!'
                    : b.state === 'melee_windup'
                      ? '⚠ 撲擊!'
                      : '!';
              alertEl.style.left = `${p.x}px`;
              alertEl.style.top = `${p.y}px`;
            } else {
              alertEl.classList.add('hidden');
            }
          }
        }
      }
      rootNode.dataset.stunned = String(stunnedCount);
    } else if (phase === 'launching') {
      launchElapsed += dt;
      const frac = Math.min(1, launchElapsed / cfg.launchFadeSec);
      world.trainHeadlight.intensity = 140 + frac * 120;
      world.trainGroup.position.x = frac * 2.4;
      world.trainGroup.position.z = Math.sin(animTime * 45) * 0.06;

      for (const m of world.iceBarrierMats) {
        m.emissive.setHex(0xff8c33);
        m.emissiveIntensity = 0.8 + frac * 2.4;
      }
      world.iceBarrierGroup.scale.set(1 + frac * 0.2, Math.max(0.05, 1 - frac * 0.92), 1 + frac * 0.2);

      if (launchElapsed >= cfg.launchFadeSec) {
        openSettlement(true, '列車已融穿前方冰封路障，滿載搜刮物資駛離雪地驛站！');
      }
    }

    if (muzzleFlashTimer > 0) {
      muzzleFlashTimer -= dt;
      muzzleFlashMesh.visible = true;
      muzzleLight.intensity = flamethrowerEquipped ? 30 : 22;
    } else {
      muzzleFlashMesh.visible = false;
      muzzleLight.intensity = 0;
    }

    for (const tr of tracerPool) {
      if (tr.life > 0) {
        tr.life -= dt;
        tr.mat.opacity = Math.max(0, tr.life / tr.maxLife);
        if (tr.life <= 0) tr.mesh.visible = false;
      }
    }

    for (const pool of [sparkPool, iceShardPool, flamePool, smokePool]) {
      for (const sp of pool) {
        if (sp.life > 0) {
          sp.life -= dt;
          sp.vy -= sp.gravity * dt;
          sp.mesh.position.x += sp.vx * dt;
          sp.mesh.position.y += sp.vy * dt;
          sp.mesh.position.z += sp.vz * dt;
          sp.mesh.rotation.x += sp.rotSpd * dt;
          sp.mesh.rotation.y += sp.rotSpd * 0.8 * dt;
          const progress = 1 - Math.max(0, sp.life / sp.maxLife);
          const sc = sp.scaleStart + (sp.scaleEnd - sp.scaleStart) * progress;
          sp.mesh.scale.setScalar(sc);
          if (sp.gravity > 0 && sp.mesh.position.y < 0.06) {
            sp.mesh.position.y = 0.06;
            sp.vy *= -0.35;
            sp.vx *= 0.72;
            sp.vz *= 0.72;
          }
          if (sp.life <= 0) sp.mesh.visible = false;
        }
      }
    }

    for (let i = damagePopups.length - 1; i >= 0; i--) {
      const pop = damagePopups[i];
      pop.life -= dt;
      pop.wy += 1.35 * dt;
      if (pop.life <= 0) {
        pop.el.remove();
        damagePopups.splice(i, 1);
      } else {
        const s = projectToScreen(pop.wx, pop.wy, pop.wz);
        pop.el.style.left = `${s.x}px`;
        pop.el.style.top = `${s.y}px`;
        pop.el.style.opacity = String(Math.min(1, (pop.life / pop.maxLife) * 1.4));
      }
    }

    camKickX *= Math.pow(0.001, dt);
    camKickZ *= Math.pow(0.001, dt);
    const lerpT = 1 - Math.exp(-cfg.cameraFollowLerp * dt);
    camTarget.x += (playerX + camKickX - camTarget.x) * lerpT;
    camTarget.z += (playerZ - 1.1 + camKickZ - camTarget.z) * lerpT;

    const tiltRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(cfg.cameraTiltDeg, 25, 68));
    const camDist = 32;
    const horiz = Math.cos(tiltRad) * camDist;
    const vert = Math.sin(tiltRad) * camDist;
    camera.position.set(camTarget.x + horiz * invSqrt2, vert, camTarget.z + horiz * invSqrt2);
    camera.lookAt(camTarget.x, 0.8, camTarget.z);

    renderer.render(scene, camera);
  };

  requestAnimationFrame(animate);
}
