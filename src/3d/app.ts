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
  rayIntersectBoxXZ,
  resolveCircleCollidersXZ,
  resolveCirclePairXZ,
  stepBeastLogic,
} from './logic.ts';
import {
  IceBeast3D,
  LootCrate3D,
  LootItemKind,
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

const ITEM_META: Record<LootItemKind, { icon: string; short: string; label: string; cls: string }> = {
  melt: { icon: '🔷', short: '融軌料', label: '融軌材料', cls: 'has-melt' },
  fuel: { icon: '🛢', short: '燃料', label: '暖爐燃料', cls: 'has-fuel' },
  ammo: { icon: '🔫', short: '彈藥包', label: '步槍彈藥包', cls: 'has-ammo' },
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
  document.title = 'Frost Factory · 雪國列車原型 2A（?mode=3d）';
  let cfg: SnowTrainConfig = cloneSnowTrainConfig(DEFAULT_SNOW_TRAIN_CONFIG);
  let paramsOpen = false;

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
      data-melt="0" data-phase="playing" data-kills="0" data-hp="${cfg.playerMaxHp}" data-stunned="0">
      <div id="p3d-canvas-host" class="p3d-canvas-host"></div>

      <!-- Red hit damage flash vignette -->
      <div id="p3d-hit-vignette" class="p3d-hit-vignette"></div>

      <!-- World-projected damage popups & beast alert/charge/stun badges -->
      <div id="p3d-world-fx" class="p3d-world-fx">
        <div id="p3d-alert-beast_west" class="p3d-alert-bubble hidden">!</div>
        <div id="p3d-alert-beast_east" class="p3d-alert-bubble hidden">!</div>
      </div>

      <!-- Top-left stats & survival status (HP / Temp / Safe Pool / Flashlight) -->
      <div class="p3d-top-left">
        <div id="p3d-stats-hud" class="p3d-stats-pill">
          <span>雪國列車 2A</span>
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
      </div>

      <!-- Top-center Storm Countdown & Track-Melt Material Goal -->
      <div id="p3d-storm-banner" class="p3d-storm-banner">
        <span style="font-size:12px;color:#94a3b8;font-weight:700;">⛈ 極寒風暴</span>
        <span id="p3d-storm-time" class="p3d-storm-time">03:00</span>
        <span id="p3d-melt-pill" class="p3d-melt-pill">🔷 融軌材料 0/3</span>
      </div>

      <!-- Top-right quick buttons -->
      <div class="p3d-topbar-right">
        <button id="p3d-btn-flash" class="p3d-btn is-warm" type="button" title="按 F 切換手電筒開關（照眼激怒衝鋒／關燈潛行）">🔦 燈：開 [F]</button>
        <button id="p3d-btn-burn" class="p3d-btn" type="button" title="按 B 燒 1 份未結凍燃料，延後風暴 +30 秒">🔥 燒燃料 [B]</button>
        <button id="p3d-btn-params" class="p3d-btn is-accent" type="button" title="開啟集中參數表（亦支援 console: window.snowTrain）">⚙ 參數表</button>
        <a class="p3d-btn" href="/" title="返回模式入口">↩ 入口</a>
      </div>

      <!-- Transient event toast -->
      <div id="p3d-toast" class="p3d-toast hidden"></div>

      <!-- Context [E] interact chip (Loot Crate / Launch Train) -->
      <button id="p3d-prompt-chip" class="p3d-prompt-chip hidden" type="button">
        <kbd>E</kbd><span id="p3d-prompt-text">互動</span>
      </button>

      <!-- Bottom-center 8-slot Backpack (freezes from slot 8 back to slot 1) -->
      <div class="p3d-bottom-hud">
        <div id="p3d-backpack-bar" class="p3d-backpack-bar"></div>
        <div class="p3d-controls-hint">
          WASD 移動 · 滑鼠瞄準／左鍵射擊 · F 照眼誘衝／關燈潛行 · E 開箱／破冰發車 · B 燒燃料+30s · Q 拆彈藥 · R 換彈
        </div>
      </div>

      <!-- Bottom-right ammo box -->
      <div class="p3d-ammo-box">
        <span>步槍</span>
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

      <!-- Settlement Screen Modal -->
      <div id="p3d-settle-modal" class="p3d-modal hidden" role="dialog" aria-label="停站搜刮結算畫面">
        <div id="p3d-settle-card" class="p3d-settle-card">
          <h2 id="p3d-settle-title" class="p3d-settle-title">🚂 破冰發車成功！</h2>
          <p id="p3d-settle-sub" class="p3d-settle-sub">列車已撞碎前方冰封路障，成功駛離雪地驛站。</p>
          <div class="p3d-settle-grid">
            <div class="p3d-settle-stat"><span>搜刮量</span><strong id="p3d-settle-loot">0 件</strong></div>
            <div class="p3d-settle-stat"><span>擊殺異獸</span><strong id="p3d-settle-kills">0 / 2</strong></div>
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
  const stormBannerEl = document.getElementById('p3d-storm-banner') as HTMLElement;
  const stormTimeEl = document.getElementById('p3d-storm-time') as HTMLElement;
  const meltPillEl = document.getElementById('p3d-melt-pill') as HTMLElement;
  const btnFlashEl = document.getElementById('p3d-btn-flash') as HTMLButtonElement;
  const toastEl = document.getElementById('p3d-toast') as HTMLElement;
  const promptChipEl = document.getElementById('p3d-prompt-chip') as HTMLButtonElement;
  const promptTextEl = document.getElementById('p3d-prompt-text') as HTMLElement;
  const backpackBarEl = document.getElementById('p3d-backpack-bar') as HTMLElement;
  const ammoMagEl = document.getElementById('p3d-ammo-mag') as HTMLElement;
  const ammoResEl = document.getElementById('p3d-ammo-res') as HTMLElement;
  const reticleEl = document.getElementById('p3d-reticle') as HTMLElement;
  const reticleAmmoEl = document.getElementById('p3d-reticle-ammo') as HTMLElement;
  const reloadRingEl = document.getElementById('p3d-reload-ring') as unknown as SVGCircleElement;
  const fadeCurtainEl = document.getElementById('p3d-fade-curtain') as HTMLElement;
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
  // 2. Player Character (Seated at Y = 0) + SpotLight Flashlight (THE Vision Cone!)
  // =========================================================================
  const spawnPos = { x: -2.6, z: 1.5 };
  let playerX = spawnPos.x;
  let playerZ = spawnPos.z;
  let playerYaw = Math.PI * 0.15;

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

  const muzzleLight = new THREE.PointLight(0xffb84d, 0, 7.0, 2);
  muzzleLight.position.set(0.24, 1.05, 1.05);
  playerBodyGroup.add(muzzleLight);

  scene.add(playerGroup);

  // Real Three.js SpotLight Flashlight = THE Vision Cone (ZERO 2D fan plane!)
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
  // 3. Strictly Pre-Allocated FX Pools (Shared Geometries & Materials — ZERO runtime `new`!)
  // =========================================================================
  const tracerPool: TracerVisual[] = [];
  const sharedTracerGeo = new THREE.BoxGeometry(0.055, 0.055, 1);
  for (let i = 0; i < 12; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 });
    const mesh = new THREE.Mesh(sharedTracerGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    tracerPool.push({ mesh, mat, life: 0, maxLife: 0.09 });
  }
  let tracerCursor = 0;

  // Spark pool with 3 shared materials (no per-hit material allocation!)
  const sharedSparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  const sparkMatAmber = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const sparkMatCrimson = new THREE.MeshBasicMaterial({ color: 0xff4757 });
  const sparkMatIce = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
  const sparkPool: ParticleVisual[] = [];
  for (let i = 0; i < 48; i++) {
    const mesh = new THREE.Mesh(sharedSparkGeo, sparkMatAmber);
    mesh.visible = false;
    scene.add(mesh);
    sparkPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 6, life: 0, maxLife: 0.28 });
  }
  let sparkCursor = 0;

  // Pre-allocated Ice-Shatter Particle Pool (72 meshes, 1 shared ConeGeometry, 2 shared materials!)
  const sharedIceShardGeo = new THREE.ConeGeometry(0.18, 0.42, 4);
  const iceShardMatLight = new THREE.MeshBasicMaterial({ color: 0xbae6fd });
  const iceShardMatDeep = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const iceShardPool: ParticleVisual[] = [];
  for (let i = 0; i < 72; i++) {
    const mesh = new THREE.Mesh(sharedIceShardGeo, i % 2 === 0 ? iceShardMatLight : iceShardMatDeep);
    mesh.visible = false;
    scene.add(mesh);
    iceShardPool.push({ mesh, vx: 0, vy: 0, vz: 0, rotSpd: 8, life: 0, maxLife: 0.9 });
  }
  let shardCursor = 0;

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
      sp.mesh.visible = true;
      sp.vx = Math.cos(ang) * spd;
      sp.vy = 2.4 + Math.random() * 3.4;
      sp.vz = Math.sin(ang) * spd;
      sp.life = 0.28;
      sp.maxLife = 0.28;
    }
  };

  const spawnIceShatterBurst = (x: number, y: number, z: number, count = 26) => {
    for (let i = 0; i < count; i++) {
      const sh = iceShardPool[shardCursor++ % iceShardPool.length];
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.8;
      sh.mesh.position.set(x + (Math.random() - 0.5) * 0.7, y + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.7);
      sh.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      sh.mesh.visible = true;
      sh.vx = Math.cos(ang) * spd;
      sh.vy = 3.2 + Math.random() * 5.2;
      sh.vz = Math.sin(ang) * spd;
      sh.rotSpd = 6 + Math.random() * 8;
      sh.life = 0.88 + Math.random() * 0.35;
      sh.maxLife = sh.life;
    }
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
    for (const pop of damagePopups) {
      pop.el.remove();
    }
    damagePopups.length = 0;
    for (const tr of tracerPool) {
      tr.life = 0;
      tr.mesh.visible = false;
    }
    for (const sp of sparkPool) {
      sp.life = 0;
      sp.mesh.visible = false;
    }
    for (const sh of iceShardPool) {
      sh.life = 0;
      sh.mesh.visible = false;
    }
  };

  // =========================================================================
  // 4. Core Run State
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

  // Combat & Raycaster State
  const aimRaycaster = new THREE.Raycaster();
  const shotRaycaster = new THREE.Raycaster();
  const groundPlaneY0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const mouseNdc = new THREE.Vector2(0, 0);
  const aimWorldPoint = new THREE.Vector3(playerX + 4, 0, playerZ + 3);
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
  let nearTrainLaunch = false;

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

  const tryAddItem = (kind: LootItemKind): boolean => {
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === null && !isSlotFrozen(i)) {
        backpack[i] = kind;
        return true;
      }
    }
    return false;
  };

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
              ? `${meta.label}（點擊使用）`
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

  const syncFlashlightUi = () => {
    rootNode.dataset.flashlight = flashlightOn ? 'on' : 'off';
    lightTagEl.textContent = flashlightOn ? '🔦 手電筒 [F]: 開（照眼激怒）' : '🌑 手電筒 [F]: 關（潛行）';
    lightTagEl.classList.toggle('is-off', !flashlightOn);
    btnFlashEl.textContent = flashlightOn ? '🔦 燈：開 [F]' : '🌑 燈：關 [F]';
    btnFlashEl.classList.toggle('is-warm', flashlightOn);
    flashBulbMat.emissiveIntensity = flashlightOn ? 3.2 : 0.08;
  };

  const toggleFlashlight = () => {
    if (phase !== 'playing') return;
    flashlightOn = !flashlightOn;
    syncFlashlightUi();
    showToast(
      flashlightOn ? '🔦 手電筒開啟：照到異獸眼睛會激怒直線衝鋒！' : '🌑 手電筒關閉：進入腳下微光潛行狀態',
      flashlightOn ? 'warm' : 'normal',
      2.0,
    );
  };

  const burnFuel = () => {
    if (phase !== 'playing') return;
    let idx = -1;
    for (let i = 0; i < backpack.length; i++) {
      if (backpack[i] === 'fuel' && !isSlotFrozen(i)) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      const frozenFuel = countItems('fuel', false);
      if (frozenFuel > 0) {
        showToast('❄ 燃料所在格子已結凍！請先回列車暖橙光池解凍再按 B 燃燒', 'danger', 2.6);
      } else {
        showToast('背包沒有燃料（需從貨箱搜刮 🛢 燃料）', 'normal', 2.0);
      }
      return;
    }
    backpack[idx] = null;
    totalFuelBurned++;
    stormLeftSec += cfg.fuelExtendSec;
    renderBackpackUi();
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
    if (phase !== 'playing' || reloading) return;
    if (magAmmo >= cfg.magazineSize) return;
    if (reserveAmmo <= 0) {
      const hasUnfrozenPack = countItems('ammo', true) > 0;
      showToast(
        hasUnfrozenPack ? '備彈歸零！按 Q 拆封背包彈藥包' : '備彈不足！請搜刮貨箱或回車解凍彈藥包',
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
    rootNode.dataset.phase = 'settled';
    isFiringHeld = false;
    keys.clear();
    promptChipEl.classList.add('hidden');
    settleCardEl.classList.toggle('is-fail', !victory);
    settleTitleEl.textContent = victory ? '🚂 破冰發車成功！' : '💀 倒地失敗（停站搜刮失敗）';
    settleSubEl.textContent = subtitle;
    settleLootEl.textContent = `${totalLootCollected} 件`;
    settleKillsEl.textContent = `${kills} / ${world.beasts.length}`;
    settleTimeEl.textContent = formatClock(elapsedSec);
    settleDetailEl.innerHTML =
      `已開啟貨箱：<strong>${cratesOpenedCount} / ${world.crates.length}</strong> ｜ ` +
      `累計搜刮：融軌材料 <strong>${totalMeltLooted}</strong> · 燃料 <strong>${totalFuelLooted}</strong>（已燃燒 ${totalFuelBurned}） · 彈藥包 <strong>${totalAmmoLooted}</strong><br>` +
      `剩餘風暴倒數：<strong>${formatClock(stormLeftSec)}</strong> ｜ 離站體溫：<strong>${Math.round(bodyTemp)}%</strong> ｜ 剩餘生命：<strong>${Math.round(playerHp)} HP</strong>`;
    settleModalEl.classList.remove('hidden');
    syncCursorVisibility();
  };

  /** Unified KO / Death判定: HP <= 0 ALWAYS triggers defeat settlement cleanly */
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
      showToast(`🩸 遭${sourceLabel}擊中（-${dmg} HP）！誘使異獸撞牆硬直再繞背打熱核！`, 'danger', 2.0);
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

  const triggerLaunchSequence = () => {
    if (phase !== 'playing') return;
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
        else totalAmmoLooted++;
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
      showToast(`📦 獲得 ${picked.join('、')}（尚餘 ${remaining.length} 件因背包滿或結凍未拾取）`, 'danger', 2.8);
    } else {
      showToast(`❄ 無法拾取！可用空格已全數結凍或滿格（剩餘 ${8 - frozenSlots} 格未凍），請回光池解凍！`, 'danger', 2.8);
    }
  };

  const handlePrimaryInteract = () => {
    if (phase !== 'playing') return;
    if (nearTrainLaunch) {
      const unfrozenMelt = countItems('melt', true);
      const totalMelt = countItems('melt', false);
      if (unfrozenMelt >= cfg.meltMaterialsRequired) {
        triggerLaunchSequence();
      } else if (totalMelt >= cfg.meltMaterialsRequired) {
        showToast(
          `❄ 融軌材料尚有結凍（已解凍 ${unfrozenMelt}/${cfg.meltMaterialsRequired}），待在暖光池解凍完成後即可按 E 發車！`,
          'warm',
          2.6,
        );
      } else {
        showToast(
          `🔷 融軌材料不足（目前 ${unfrozenMelt}/${cfg.meltMaterialsRequired}），請下車搜刮貨箱！`,
          'normal',
          2.4,
        );
      }
      return;
    }
    if (nearCrate) {
      interactCrate(nearCrate);
    }
  };

  const fireOneShot = () => {
    if (phase !== 'playing' || reloading || paramsOpen) return;
    if (magAmmo <= 0) {
      startReload();
      return;
    }

    magAmmo--;
    fireCooldown = 1 / Math.max(1, cfg.fireRatePerSec);
    muzzleFlashTimer = 0.055;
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

    // 3D Raycast against alive beast independent weakspotMesh + shellMeshes
    const beastHitTargets: THREE.Object3D[] = [];
    for (const b of world.beasts) {
      if (b.state !== 'dead') {
        b.group.updateMatrixWorld(true);
        beastHitTargets.push(b.weakspotMesh, ...b.shellMeshes);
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
      const aimTarget = new THREE.Vector3(aimWorldPoint.x, 1.08, aimWorldPoint.z);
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
    const hits = shotRaycaster.intersectObjects(beastHitTargets, false);

    if (hits.length > 0) {
      const hit = hits[0];
      const { beastId, hitPart } = hit.object.userData as { beastId: string; hitPart: 'weakspot' | 'shell' };
      const beast = world.beasts.find((b) => b.id === beastId);
      const hp = hit.point;
      spawnTracer(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, hp.x, hp.y, hp.z, hitPart === 'weakspot' ? 0xff9f43 : 0xe0f2fe);

      if (beast && beast.state !== 'dead') {
        if (beast.state === 'dormant') {
          beast.state = 'chase';
          beast.stateTimer = 0;
          triggerBeastAlertEffects(beast, '受擊');
        }

        if (hitPart === 'weakspot') {
          const isOverheated = beast.state === 'stunned';
          const dmg = Math.round(cfg.weakspotDamage * (isOverheated ? cfg.beastOverheatDamageMul : 1));
          beast.hp = Math.max(0, beast.hp - dmg);
          beast.hitFlashSec = 0.14;
          spawnSparks(hp.x, hp.y, hp.z, 'crimson', 10);
          spawnWorldPopup(hp.x, hp.y + 0.45, hp.z, isOverheated ? `-${dmg} 過熱暴擊!` : `-${dmg} 熱核!`, 'weakspot');

          if (beast.hp <= 0) {
            beast.state = 'dead';
            beast.group.visible = false;
            alertEls[beast.id]?.classList.add('hidden');
            kills++;
            rootNode.dataset.kills = String(kills);
            spawnIceShatterBurst(beast.x, 0.9, beast.z, 30);
            playAudioAsset(iceCrackAudio);
            showToast(`💥 擊破熱核！${beast.name}冰碎瓦解（擊殺 ${kills}/${world.beasts.length}）`, 'warm', 2.8);
          }
        } else {
          // Armored Ice Shell Ricochet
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
    } else {
      const ex = muzzleWorld.x + shotDir.x * wallDist;
      const ey = Math.max(0.15, muzzleWorld.y + shotDir.y * wallDist);
      const ez = muzzleWorld.z + shotDir.z * wallDist;
      spawnTracer(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, ex, ey, ez);
      if (wallDist < 23.8) {
        spawnSparks(ex, ey, ez, 'amber', 5);
      }
    }

    if (magAmmo === 0 && reserveAmmo > 0) {
      startReload();
    }
  };

  /** 2A Complete Restart Cleanup: ZERO leftover warnings, aggro, popups, timers, audio, or pool particles! */
  const resetRun = () => {
    phase = 'playing';
    rootNode.dataset.phase = 'playing';
    paramsOpen = false;
    keys.clear();
    isFiringHeld = false;

    // Stop & rewind audio
    stopAudioAsset(iceCrackAudio);
    stopAudioAsset(iceMeltAudio);

    // Release & clear ALL floating popups and pooled FX
    clearAllPopupsAndPools();

    // Reset player transform, camera kick, muzzle FX & vitals
    playerX = spawnPos.x;
    playerZ = spawnPos.z;
    playerYaw = Math.PI * 0.15;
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
    nearTrainLaunch = false;

    magAmmo = cfg.magazineSize;
    reserveAmmo = cfg.startingReserveAmmo;
    reloading = false;
    reloadElapsed = 0;
    fireCooldown = 0;

    // Reset train, headlight & ice roadblock
    world.trainGroup.position.set(0, 0, 0);
    world.trainHeadlight.intensity = 85;
    world.iceBarrierGroup.position.set(11.2, 0, -4.6);
    world.iceBarrierGroup.scale.set(1, 1, 1);
    world.iceBarrierGroup.visible = true;
    for (const m of world.iceBarrierMats) {
      m.emissive.setHex(0x0ea5e9);
      m.emissiveIntensity = 0.4;
    }

    // Reset all 8 crates
    const resetItems: LootItemKind[][] = [
      ['melt', 'ammo'],
      ['melt'],
      ['fuel', 'ammo'],
      ['fuel'],
      ['melt', 'ammo'],
      ['melt'],
      ['fuel', 'ammo'],
      ['ammo'],
    ];
    world.crates.forEach((c, idx) => {
      c.items = [...resetItems[idx]];
      c.opened = false;
      c.lidMesh.rotation.set(0, 0, 0);
      c.lidMesh.position.set(0, 0.78, 0);
      c.beaconMat.emissiveIntensity = 1.35;
    });

    // Reset all Ice Beasts completely (transform, aggro, stun/charge state, materials, alert UI)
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

    // Clear ALL warning UI, modals, vignette, curtain & datasets
    toastEl.className = 'p3d-toast hidden';
    toastEl.textContent = '';
    promptChipEl.classList.add('hidden');
    hitVignetteEl.classList.remove('is-hit');
    fadeCurtainEl.classList.remove('is-fading');
    settleModalEl.classList.add('hidden');
    paramsModalEl.classList.add('hidden');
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

    rootNode.dataset.kills = '0';
    rootNode.dataset.hp = String(cfg.playerMaxHp);
    rootNode.dataset.temp = '100';
    rootNode.dataset.frozen = '0';
    rootNode.dataset.melt = '0';
    rootNode.dataset.stunned = '0';

    syncFlashlightUi();
    renderBackpackUi();
    updateAmmoUi();
    syncCursorVisibility();
  };

  // =========================================================================
  // 5. Input Handling (PC Keyboard + Mouse, Strict Y=0 Raycaster Aim)
  // =========================================================================
  const keys = new Set<string>();

  const isCompactViewport = () =>
    Boolean(window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 900 || window.innerHeight <= 460);

  const syncCursorVisibility = () => {
    const showDefault = paramsOpen || phase !== 'playing' || isCompactViewport();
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
    keys.add(code);

    if (code === 'KeyF') {
      toggleFlashlight();
    } else if (code === 'KeyE') {
      handlePrimaryInteract();
    } else if (code === 'KeyB') {
      burnFuel();
    } else if (code === 'KeyQ') {
      unpackAmmoPack();
    } else if (code === 'KeyR') {
      startReload();
    } else if (code === 'Escape' && paramsOpen) {
      paramsOpen = false;
      paramsModalEl.classList.add('hidden');
      syncCursorVisibility();
    }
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
    if (hideOverUi || paramsOpen || phase !== 'playing' || isCompactViewport()) {
      reticleEl.classList.add('hidden');
    } else {
      reticleEl.classList.remove('hidden');
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const overUi =
      e.target instanceof Element &&
      Boolean(e.target.closest('button, a, .p3d-topbar-right, .p3d-bottom-hud, .p3d-modal, .p3d-prompt-chip'));
    updateMouseNdcFromClient(e.clientX, e.clientY, overUi);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.button !== 0 || paramsOpen || phase !== 'playing') return;
    if (e.target !== renderer.domElement) return;
    updateMouseNdcFromClient(e.clientX, e.clientY, false);
    isFiringHeld = true;
    if (fireCooldown <= 0) fireOneShot();
  };

  const onPointerUp = () => {
    isFiringHeld = false;
  };

  const onWheel = (e: WheelEvent) => {
    if (paramsOpen) return;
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

  btnFlashEl.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    toggleFlashlight();
  });
  document.getElementById('p3d-btn-burn')?.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    burnFuel();
  });
  promptChipEl.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    handlePrimaryInteract();
  });
  document.getElementById('p3d-btn-restart')?.addEventListener('click', () => {
    resetRun();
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

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = cfg.fogDensity;
    }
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
        if (Number.isFinite(num)) {
          (next as unknown as Record<string, unknown>)[key] = num;
        }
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
        stormLeftSec: Number(stormLeftSec.toFixed(1)),
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        sceneObjects,
        domPopups: worldFxEl.querySelectorAll('.p3d-dmg-pop').length,
        activeTracers: tracerPool.filter((t) => t.life > 0).length,
        activeSparks: sparkPool.filter((s) => s.life > 0).length,
        activeShards: iceShardPool.filter((s) => s.life > 0).length,
        toastVisible: !toastEl.classList.contains('hidden'),
        beasts: world.beasts.map((b) => ({
          id: b.id,
          state: b.state,
          hp: b.hp,
          x: Number(b.x.toFixed(2)),
          z: Number(b.z.toFixed(2)),
        })),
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

  // Initial UI hydration
  syncFlashlightUi();
  renderBackpackUi();
  updateAmmoUi();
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

    // FPS & object count telemetry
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

    const warmPulse = 1 + Math.sin(animTime * 3.1) * 0.06 + Math.sin(animTime * 7.3) * 0.025;
    for (const pt of world.trainLights) {
      pt.intensity = cfg.lightIntensity * warmPulse * (flickerTimer > 0 ? 0.72 + 0.28 * flickerMul : 1);
    }

    // Snow particles drift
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

      // WASD isometric movement + solid obstacle collision
      let inUp = 0;
      let inRight = 0;
      if (!paramsOpen) {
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

      // Raycaster aiming onto Y=0 ground plane -> player Yaw
      if (!paramsOpen) {
        aimRaycaster.setFromCamera(mouseNdc, camera);
        const hitPt = aimRaycaster.ray.intersectPlane(groundPlaneY0, aimWorldPoint);
        if (hitPt) {
          const adx = hitPt.x - playerX;
          const adz = hitPt.z - playerZ;
          if (adx * adx + adz * adz > 0.04) {
            playerYaw = Math.atan2(adx, adz);
          }
        }
      }

      // SpotLight Flashlight + Stealth foot light
      const fDirX = Math.sin(playerYaw);
      const fDirZ = Math.cos(playerYaw);
      flashlight.position.set(playerX + fDirX * 0.25, 2.1, playerZ + fDirZ * 0.25);
      flashlight.target.position.set(playerX + fDirX * 7.8, 0.0, playerZ + fDirZ * 7.8);
      flashlight.target.updateMatrixWorld();
      flashlight.intensity = flashlightOn ? cfg.flashlightIntensity * flickerMul : 0;

      stealthLight.position.set(playerX, 0.9, playerZ);
      stealthLight.intensity = flashlightOn ? cfg.stealthLightIntensity * 0.5 : cfg.stealthLightIntensity;

      // Body temperature & back-to-front backpack freezing
      const distToPool = Math.hypot(playerX - world.poolCenter.x, playerZ - world.poolCenter.z);
      const inLightPool = distToPool <= cfg.lightPoolRadius;
      if (inLightPool) {
        bodyTemp = Math.min(100, bodyTemp + cfg.thawRatePerSec * dt);
        playerHp = Math.min(cfg.playerMaxHp, playerHp + cfg.safePoolHealPerSec * dt);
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

      // Status meters UI
      rootNode.dataset.temp = String(Math.round(bodyTemp));
      rootNode.dataset.hp = String(Math.round(playerHp));
      hpFillEl.style.width = `${Math.max(0, Math.min(100, (playerHp / cfg.playerMaxHp) * 100))}%`;
      hpValEl.textContent = String(Math.round(playerHp));
      tempFillEl.style.width = `${Math.round(bodyTemp)}%`;
      tempValEl.textContent = `${Math.round(bodyTemp)}%`;
      zoneTagEl.textContent = inLightPool
        ? '☀ 暖橙光池（安全解凍）'
        : `❄ 黑暗雪原（凍結 ${frozenSlots}/8 格）`;
      zoneTagEl.className = `p3d-zone-tag ${inLightPool ? 'is-warm' : 'is-cold'}`;

      // Melt goal pill UI
      const unfrozenMelt = countItems('melt', true);
      const totalMelt = countItems('melt', false);
      const meltReady = unfrozenMelt >= cfg.meltMaterialsRequired;
      meltPillEl.textContent =
        totalMelt > unfrozenMelt
          ? `🔷 融軌材料 ${unfrozenMelt}/${cfg.meltMaterialsRequired}（${totalMelt - unfrozenMelt}凍）`
          : `🔷 融軌材料 ${unfrozenMelt}/${cfg.meltMaterialsRequired}`;
      meltPillEl.classList.toggle('is-ready', meltReady);

      // Context interact check
      const distBoarding = Math.hypot(playerX - world.boardingPoint.x, playerZ - world.boardingPoint.z);
      nearTrainLaunch = distBoarding <= world.boardingPoint.radius;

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

      if (nearTrainLaunch && (unfrozenMelt >= cfg.meltMaterialsRequired || totalMelt >= cfg.meltMaterialsRequired)) {
        promptTextEl.textContent = meltReady
          ? `啟動破冰發車（融軌材料 ${unfrozenMelt}/${cfg.meltMaterialsRequired}）`
          : `待在暖光池解凍融軌材料（${unfrozenMelt}/${cfg.meltMaterialsRequired}）`;
        promptChipEl.classList.remove('hidden');
      } else if (nearCrate) {
        promptTextEl.textContent = `搜刮【${nearCrate.label}】（含 ${nearCrate.items.length} 件物資）`;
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
      if (isFiringHeld && !reloading && fireCooldown <= 0 && !paramsOpen) {
        fireOneShot();
      }

      // =========================================================================
      // 2A Ice Beasts State Machine + Swept Charge Collision + Mutual Blocking
      // =========================================================================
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
          flashlightOn,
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
            showToast(`💫 ${b.name}撞擊硬直（${cfg.beastStunDurationSec.toFixed(1)}s）！背後熱核過熱亮起，快繞背射擊！`, 'warm', 2.6);
          } else if (ev.type === 'melee_hit' && ev.damage) {
            applyPlayerDamage(ev.damage, b.name);
          } else if (ev.type === 'charge_hit' && ev.damage) {
            // Knock player slightly aside from charging beast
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

        // Mutual circle-vs-circle blocking: Player <-> Alive Beast (cannot phase through each other!)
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

      // Sync player & beast visual transforms + overheated core / alert badges
      playerGroup.position.set(playerX, 0, playerZ);
      playerBodyGroup.rotation.y = playerYaw;

      for (const b of world.beasts) {
        if (b.state === 'dead') continue;
        const alertEl = alertEls[b.id];
        const isStunned = b.state === 'stunned';
        const isCharging = b.state === 'charging' || b.state === 'charge_windup';
        if (isStunned) stunnedCount++;

        // Visual body pose per state
        const bounceY =
          b.state === 'charging'
            ? Math.abs(Math.sin(b.animPhase * 4.5)) * 0.14
            : b.state === 'chase'
              ? Math.abs(Math.sin(b.animPhase * 2.1)) * 0.08
              : 0;
        const shudderX = isStunned ? Math.sin(animTime * 42) * 0.05 : 0;
        b.group.position.set(b.x + shudderX, bounceY, b.z);
        b.group.rotation.y = b.yaw;
        // Lean forward on stun/charge, rear back on melee windup
        b.group.rotation.x = isStunned ? 0.25 : b.state === 'melee_windup' ? -0.22 : b.state === 'charging' ? 0.12 : 0;

        // Exposed dorsal Thermal Core overheat flare during Stunned state!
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

        // Eyes blaze bright orange-white when winding up charge
        if (b.state === 'charge_windup' || b.state === 'charging') {
          b.eyeMat.color.setHex(0xfef08a);
          b.eyeMat.emissive.setHex(0xff5500);
          b.eyeMat.emissiveIntensity = 4.6;
        } else if (b.state !== 'dormant') {
          b.eyeMat.color.setHex(0xff3b47);
          b.eyeMat.emissive.setHex(0xff1e2d);
          b.eyeMat.emissiveIntensity = isStunned ? 0.6 : 3.0;
        }

        // Project world state badge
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

    // Muzzle flash decay
    if (muzzleFlashTimer > 0) {
      muzzleFlashTimer -= dt;
      muzzleFlashMesh.visible = true;
      muzzleLight.intensity = 22;
    } else {
      muzzleFlashMesh.visible = false;
      muzzleLight.intensity = 0;
    }

    // Update pooled tracer beams
    for (const tr of tracerPool) {
      if (tr.life > 0) {
        tr.life -= dt;
        tr.mat.opacity = Math.max(0, tr.life / tr.maxLife);
        if (tr.life <= 0) tr.mesh.visible = false;
      }
    }

    // Update pre-allocated spark & ice-shatter pools
    for (const pool of [sparkPool, iceShardPool]) {
      for (const sp of pool) {
        if (sp.life > 0) {
          sp.life -= dt;
          sp.vy -= 13.5 * dt;
          sp.mesh.position.x += sp.vx * dt;
          sp.mesh.position.y += sp.vy * dt;
          sp.mesh.position.z += sp.vz * dt;
          sp.mesh.rotation.x += sp.rotSpd * dt;
          sp.mesh.rotation.y += sp.rotSpd * 0.8 * dt;
          if (sp.mesh.position.y < 0.06) {
            sp.mesh.position.y = 0.06;
            sp.vy *= -0.35;
            sp.vx *= 0.72;
            sp.vz *= 0.72;
          }
          if (sp.life <= 0) sp.mesh.visible = false;
        }
      }
    }

    // Update floating world damage popups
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

    // Smooth 45° isometric camera follow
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
