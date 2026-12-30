import * as THREE from 'three';
import './styles3d.css';
import {
  DEFAULT_3D_CONFIG,
  PARAM_3D_ROWS,
  Prototype3DConfig,
  ShadowMapSizeOption,
  clone3DConfig,
} from './config.ts';
import {
  BoxColliderXZ,
  InteractableMachine3D,
  TargetDummy3D,
  build3DBunkerWorld,
} from './sceneBuilder.ts';

interface TracerVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface SparkVisual {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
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

/** 2D ray vs AABB slab test on XZ plane; returns distance t >= 0 or null */
function raycastBoxXZ(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  b: BoxColliderXZ,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-6) {
    if (ox < b.minX || ox > b.maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (b.minX - ox) * invD;
    let t2 = (b.maxX - ox) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < b.minZ || oz > b.maxZ) return null;
  } else {
    const invD = 1 / dz;
    let t1 = (b.minZ - oz) * invD;
    let t2 = (b.maxZ - oz) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

/** 2D ray vs circle on XZ plane; returns entry distance t >= 0 or null */
function raycastCircleXZ(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  radius: number,
  maxDist: number,
): number | null {
  const fx = ox - cx;
  const fz = oz - cz;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / 2;
  if (t1 >= 0 && t1 <= maxDist) return t1;
  const t2 = (-b + sqrtD) / 2;
  if (t2 >= 0 && t2 <= maxDist) return t2;
  return null;
}

/** Resolve circle vs AABB collisions with clean sliding on XZ ground plane */
function resolveCircleColliders(
  x: number,
  z: number,
  radius: number,
  colliders: BoxColliderXZ[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
): { x: number; z: number } {
  let rx = THREE.MathUtils.clamp(x, bounds.minX, bounds.maxX);
  let rz = THREE.MathUtils.clamp(z, bounds.minZ, bounds.maxZ);

  for (let pass = 0; pass < 2; pass++) {
    for (const c of colliders) {
      const closestX = THREE.MathUtils.clamp(rx, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(rz, c.minZ, c.maxZ);
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          // Inside AABB fallback: push out along shallowest axis
          const dl = Math.abs(rx - c.minX);
          const dr = Math.abs(c.maxX - rx);
          const dt = Math.abs(rz - c.minZ);
          const db = Math.abs(c.maxZ - rz);
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) rx = c.minX - radius;
          else if (m === dr) rx = c.maxX + radius;
          else if (m === dt) rz = c.minZ - radius;
          else rz = c.maxZ + radius;
        }
      }
    }
    rx = THREE.MathUtils.clamp(rx, bounds.minX, bounds.maxX);
    rz = THREE.MathUtils.clamp(rz, bounds.minZ, bounds.maxZ);
  }
  return { x: rx, z: rz };
}

/** Generate feathered radial gradient CanvasTexture for the tactical vision cone */
function createVisionConeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(186, 230, 253, 0.32)');
  grad.addColorStop(0.55, 'rgba(125, 211, 252, 0.16)');
  grad.addColorStop(0.92, 'rgba(56, 189, 248, 0.08)');
  grad.addColorStop(1.0, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function mountPrototype3D(rootEl: HTMLElement): void {
  let cfg: Prototype3DConfig = clone3DConfig(DEFAULT_3D_CONFIG);
  let gridVisible = cfg.showGridDefault;
  let activeInteractMachine: InteractableMachine3D | null = null;
  let nearbyMachine: InteractableMachine3D | null = null;
  let paramsOpen = false;

  rootEl.innerHTML = `
    <div id="p3d-root" class="p3d-root" data-fps="0" data-objects="0" data-ammo="${cfg.magazineSize}" data-grid="false" data-interact="none">
      <div id="p3d-canvas-host" class="p3d-canvas-host"></div>

      <!-- World-projected damage popups & enemy '!' alert bubble -->
      <div id="p3d-world-fx" class="p3d-world-fx">
        <div id="p3d-crawler-alert" class="p3d-alert-bubble hidden">!</div>
      </div>

      <!-- Top-left compact stats HUD (toggleable in Parameter Table) -->
      <div id="p3d-stats-hud" class="p3d-stats-hud">
        <div class="p3d-stats-pill">
          <span>3D 原型</span>
          <span>FPS <strong id="p3d-fps-val">--</strong></span>
          <span>物件 <strong id="p3d-obj-val">--</strong></span>
          <span>三角面 <strong id="p3d-tri-val">--</strong></span>
        </div>
        <div class="p3d-hint-line">WASD 移動 · 滑鼠瞄準／左鍵射擊 · R 換彈 · E 機台互動 · G 格線 · 滾輪縮放</div>
      </div>

      <!-- Top-right slim controls (zero permanent right sidebar!) -->
      <div class="p3d-topbar-right">
        <button id="p3d-btn-grid" class="p3d-btn" type="button" title="按 G 鍵或點此切換地面建造格線">📐 格線 [G]</button>
        <button id="p3d-btn-respawn" class="p3d-btn" type="button" title="重置試射區爬行者敵人">↻ 爬行者</button>
        <button id="p3d-btn-params" class="p3d-btn p3d-btn-accent" type="button" title="開啟 3D 集中參數表">⚙ 參數表</button>
        <a class="p3d-btn" href="/" title="返回模式入口">↩ 入口</a>
      </div>

      <!-- Near-machine E-interact prompt chip -->
      <button id="p3d-prompt-chip" class="p3d-prompt-chip hidden" type="button">
        <kbd>E</kbd><span id="p3d-prompt-text">互動</span>
      </button>

      <!-- Translucent machine interaction card (Esc or walk away closes) -->
      <div id="p3d-interact-card" class="p3d-interact-card hidden" role="dialog" aria-label="機台互動狀態">
        <div class="p3d-interact-head">
          <strong id="p3d-interact-name">機台名稱</strong>
          <button id="p3d-interact-close" class="p3d-btn" style="min-height:30px;padding:0 8px;font-size:11px;" type="button">關閉 Esc</button>
        </div>
        <div id="p3d-interact-body" class="p3d-interact-body"></div>
      </div>

      <!-- Custom mouse crosshair with ammo badge & SVG circular reload ring -->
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

      <!-- Mobile Touch Controls (shown only on compact/mobile viewports like 844x390) -->
      <div id="p3d-touch-layer" class="p3d-touch-layer">
        <div id="p3d-touch-pad" class="p3d-touch-pad">
          <div id="p3d-touch-knob" class="p3d-touch-knob"></div>
        </div>
        <div class="p3d-touch-actions">
          <button id="p3d-touch-reload" class="p3d-touch-btn" type="button">換彈 R</button>
          <button id="p3d-touch-fire" class="p3d-touch-btn is-fire" type="button">開火</button>
        </div>
      </div>

      <!-- Centralized 3D Parameter Table Modal -->
      <div id="p3d-params-modal" class="p3d-modal hidden" role="dialog" aria-label="3D 原型參數表">
        <div class="p3d-modal-card">
          <div class="p3d-modal-head">
            <h3>⚙ ?mode=3d 集中可調參數表（src/3d/config.ts）</h3>
            <button id="p3d-params-close" class="p3d-btn" style="min-height:32px;" type="button">✕</button>
          </div>
          <div id="p3d-params-body" class="p3d-modal-body"></div>
          <div class="p3d-modal-foot">
            <button id="p3d-params-reset" class="p3d-btn" type="button">還原預設值</button>
            <button id="p3d-params-apply" class="p3d-btn p3d-btn-accent" type="button">套用參數</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const rootNode = document.getElementById('p3d-root')!;
  const hostEl = document.getElementById('p3d-canvas-host')!;
  const worldFxEl = document.getElementById('p3d-world-fx')!;
  const crawlerAlertEl = document.getElementById('p3d-crawler-alert')!;
  const statsHudEl = document.getElementById('p3d-stats-hud')!;
  const fpsValEl = document.getElementById('p3d-fps-val')!;
  const objValEl = document.getElementById('p3d-obj-val')!;
  const triValEl = document.getElementById('p3d-tri-val')!;
  const gridBtnEl = document.getElementById('p3d-btn-grid')!;
  const promptChipEl = document.getElementById('p3d-prompt-chip')!;
  const promptTextEl = document.getElementById('p3d-prompt-text')!;
  const interactCardEl = document.getElementById('p3d-interact-card')!;
  const interactNameEl = document.getElementById('p3d-interact-name')!;
  const interactBodyEl = document.getElementById('p3d-interact-body')!;
  const reticleEl = document.getElementById('p3d-reticle')!;
  const reticleAmmoEl = document.getElementById('p3d-reticle-ammo')!;
  const reloadRingEl = document.getElementById('p3d-reload-ring') as unknown as SVGCircleElement;
  const paramsModalEl = document.getElementById('p3d-params-modal')!;
  const paramsBodyEl = document.getElementById('p3d-params-body')!;

  // =========================================================================
  // 1. WebGL Renderer, Scene & Isometric Orthographic Camera
  // =========================================================================
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(Math.max(320, hostEl.clientWidth), Math.max(200, hostEl.clientHeight));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  hostEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const world = build3DBunkerWorld(scene, cfg);

  const frustumHalfHeight = 9.2;
  const getAspect = () => Math.max(0.5, hostEl.clientWidth / Math.max(1, hostEl.clientHeight));
  const initAspect = getAspect();
  const camera = new THREE.OrthographicCamera(
    -frustumHalfHeight * initAspect,
    frustumHalfHeight * initAspect,
    frustumHalfHeight,
    -frustumHalfHeight,
    0.5,
    120,
  );
  camera.zoom = cfg.cameraZoomDefault;
  camera.updateProjectionMatrix();

  // =========================================================================
  // 2. Player Blocky Soldier (Y-Up, Seated at Y = 0) + Vision Cone (Y = 0.01)
  // =========================================================================
  const playerGroup = new THREE.Group();
  let playerX = -1.6;
  let playerZ = 1.6;
  let playerYaw = Math.PI * 0.4; // Initially facing right/southeast toward firing range
  const playerRadius = 0.46;
  playerGroup.position.set(playerX, 0, playerZ);
  playerGroup.rotation.y = playerYaw;

  const pShadowGeo = new THREE.CircleGeometry(0.58, 16);
  const pShadowMat = new THREE.MeshBasicMaterial({
    color: 0x02060e,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const pShadow = new THREE.Mesh(pShadowGeo, pShadowMat);
  pShadow.rotation.x = -Math.PI / 2;
  pShadow.position.y = 0.006;
  playerGroup.add(pShadow);

  const playerBodyGroup = new THREE.Group();
  playerGroup.add(playerBodyGroup);

  const pParkaMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.62, metalness: 0.12 });
  const pDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.25 });
  const pHeadMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5, metalness: 0.1 });
  const pGunMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.65 });

  // Boots base (Y = 0..0.24)
  const pBoots = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.24, 12), pDarkMat);
  pBoots.position.y = 0.12;
  pBoots.castShadow = true;
  playerBodyGroup.add(pBoots);

  // Cylinder torso (Y = 0.24..1.04)
  const pTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.36, 0.8, 14), pParkaMat);
  pTorso.position.y = 0.64;
  pTorso.castShadow = true;
  pTorso.receiveShadow = true;
  playerBodyGroup.add(pTorso);

  // Tactical backpack on back (-Z local)
  const pPack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.26), pDarkMat);
  pPack.position.set(0, 0.72, -0.34);
  pPack.castShadow = true;
  playerBodyGroup.add(pPack);

  // Sphere head (Y = 1.28) + dark visor facing +Z
  const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), pHeadMat);
  pHead.position.y = 1.28;
  pHead.castShadow = true;
  playerBodyGroup.add(pHead);

  const pVisor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.14), pDarkMat);
  pVisor.position.set(0, 1.3, 0.21);
  playerBodyGroup.add(pVisor);

  // Rifle barrel box extending along local +Z
  const pGun = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.92), pGunMat);
  pGun.position.set(0.24, 0.78, 0.44);
  pGun.castShadow = true;
  playerBodyGroup.add(pGun);

  // Muzzle tip anchor + flash visual + brief warm muzzle light
  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0.24, 0.78, 0.96);
  playerBodyGroup.add(muzzleAnchor);

  const muzzleFlashMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.95,
  });
  const muzzleFlashMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), muzzleFlashMat);
  muzzleFlashMesh.position.set(0.24, 0.78, 0.98);
  muzzleFlashMesh.visible = false;
  playerBodyGroup.add(muzzleFlashMesh);

  const muzzleLight = new THREE.PointLight(0xffb84d, 0, 6.5, 2);
  muzzleLight.position.set(0.24, 0.95, 1.05);
  playerBodyGroup.add(muzzleLight);

  scene.add(playerGroup);

  // =========================================================================
  // 3. Tactical Vision Cone + Peripheral Darkening Shroud (Y = 0.01, follows player Yaw)
  // =========================================================================
  const visionGroup = new THREE.Group();
  visionGroup.position.set(playerX, 0.01, playerZ);
  visionGroup.rotation.y = playerYaw;
  scene.add(visionGroup);

  const visionTex = createVisionConeTexture();
  let visionWedgeMesh: THREE.Mesh | null = null;
  let visionDimMesh: THREE.Mesh | null = null;
  let visionEdgesLine: THREE.LineSegments | null = null;

  const rebuildVisionCone = () => {
    if (visionWedgeMesh) {
      visionGroup.remove(visionWedgeMesh);
      visionWedgeMesh.geometry.dispose();
      (visionWedgeMesh.material as THREE.Material).dispose();
    }
    if (visionDimMesh) {
      visionGroup.remove(visionDimMesh);
      visionDimMesh.geometry.dispose();
      (visionDimMesh.material as THREE.Material).dispose();
    }
    if (visionEdgesLine) {
      visionGroup.remove(visionEdgesLine);
      visionEdgesLine.geometry.dispose();
      (visionEdgesLine.material as THREE.Material).dispose();
    }

    const fullRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(cfg.visionAngleDeg, 20, 160));
    const halfRad = fullRad / 2;
    const rad = Math.max(3, cfg.visionRadius);

    // Note: CircleGeometry lies in XY; after rotation.x = -PI/2, theta = -PI/2 points along local +Z (gun direction!)
    const wedgeGeo = new THREE.CircleGeometry(rad, 36, -Math.PI / 2 - halfRad, fullRad);
    const wedgeMat = new THREE.MeshBasicMaterial({
      map: visionTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.92,
    });
    visionWedgeMesh = new THREE.Mesh(wedgeGeo, wedgeMat);
    visionWedgeMesh.rotation.x = -Math.PI / 2;
    visionWedgeMesh.position.y = 0.002;
    visionGroup.add(visionWedgeMesh);

    // Peripheral dimming shroud outside the vision cone
    const dimGeo = new THREE.CircleGeometry(30, 48, -Math.PI / 2 + halfRad, Math.PI * 2 - fullRad);
    const dimMat = new THREE.MeshBasicMaterial({
      color: 0x030710,
      transparent: true,
      depthWrite: false,
      opacity: cfg.visionDimAlpha,
    });
    visionDimMesh = new THREE.Mesh(dimGeo, dimMat);
    visionDimMesh.rotation.x = -Math.PI / 2;
    visionDimMesh.position.y = 0;
    visionGroup.add(visionDimMesh);

    // Subtle crisp boundary lines along left & right vision cone edges
    const edgeVerts = new Float32Array([
      0, 0.004, 0, Math.sin(-halfRad) * rad, 0.004, Math.cos(-halfRad) * rad,
      0, 0.004, 0, Math.sin(halfRad) * rad, 0.004, Math.cos(halfRad) * rad,
    ]);
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgeVerts, 3));
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.36,
    });
    visionEdgesLine = new THREE.LineSegments(edgeGeo, edgeMat);
    visionGroup.add(visionEdgesLine);
  };
  rebuildVisionCone();

  // =========================================================================
  // 4. Single Crawler Enemy (Low Blocky Body, '!' Alert Bubble, Hit Flash, Death Topple)
  // =========================================================================
  const crawlerSpawn = { x: 8.8, z: 4.8 };
  const crawlerGroup = new THREE.Group();
  crawlerGroup.position.set(crawlerSpawn.x, 0, crawlerSpawn.z);

  const cBodyMat = new THREE.MeshStandardMaterial({ color: 0x647a8f, roughness: 0.52, metalness: 0.25 });
  const cSpineMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });
  const cEyeMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: new THREE.Color(0xf43f5e),
    emissiveIntensity: 2.2,
  });

  const cShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.68, 14),
    new THREE.MeshBasicMaterial({ color: 0x02060e, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  cShadow.rotation.x = -Math.PI / 2;
  cShadow.position.y = 0.005;
  crawlerGroup.add(cShadow);

  const cModelGroup = new THREE.Group();
  crawlerGroup.add(cModelGroup);

  const cHull = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.44, 1.12), cBodyMat);
  cHull.position.y = 0.28;
  cHull.castShadow = true;
  cHull.receiveShadow = true;
  cModelGroup.add(cHull);

  // Low ice spines on back
  const spineGeo = new THREE.ConeGeometry(0.14, 0.38, 5);
  for (const [sx, sz] of [
    [-0.22, -0.22],
    [0.22, -0.22],
    [0, 0.08],
    [-0.18, 0.28],
    [0.18, 0.28],
  ]) {
    const sp = new THREE.Mesh(spineGeo, cSpineMat);
    sp.position.set(sx, 0.62, sz);
    sp.castShadow = true;
    cModelGroup.add(sp);
  }

  // Glowing eyes facing +Z
  for (const ex of [-0.2, 0.2]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.08), cEyeMat);
    eye.position.set(ex, 0.36, 0.56);
    cModelGroup.add(eye);
  }

  scene.add(crawlerGroup);

  const crawler = {
    x: crawlerSpawn.x,
    z: crawlerSpawn.z,
    radius: 0.58,
    hp: cfg.crawlerMaxHp,
    alive: true,
    dying: false,
    deathTimer: 0,
    alerted: false,
    hitFlashSec: 0,
  };

  const respawnCrawler = () => {
    crawler.x = crawlerSpawn.x;
    crawler.z = crawlerSpawn.z;
    crawler.hp = cfg.crawlerMaxHp;
    crawler.alive = true;
    crawler.dying = false;
    crawler.deathTimer = 0;
    crawler.alerted = false;
    crawler.hitFlashSec = 0;
    crawlerGroup.visible = true;
    crawlerGroup.position.set(crawler.x, 0, crawler.z);
    cModelGroup.rotation.set(0, 0, 0);
    cModelGroup.position.set(0, 0, 0);
    cModelGroup.scale.set(1, 1, 1);
    cBodyMat.emissive.setHex(0x000000);
    cBodyMat.emissiveIntensity = 0;
    crawlerAlertEl.classList.add('hidden');
  };

  // =========================================================================
  // 5. Pooled Tracer Beams & Impact Sparks (Zero infinite mesh creation!)
  // =========================================================================
  const tracerPool: TracerVisual[] = [];
  const tracerGeo = new THREE.BoxGeometry(0.055, 0.055, 1);
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(tracerGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    tracerPool.push({ mesh, mat, life: 0, maxLife: 0.09 });
  }
  let tracerCursor = 0;

  const sparkPool: SparkVisual[] = [];
  const sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  for (let i = 0; i < 24; i++) {
    const mesh = new THREE.Mesh(sparkGeo, sparkMat);
    mesh.visible = false;
    scene.add(mesh);
    sparkPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.25 });
  }
  let sparkCursor = 0;

  const spawnTracer = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    const tr = tracerPool[tracerCursor++ % tracerPool.length];
    const dist = Math.max(0.1, Math.hypot(x2 - x1, y2 - y1, z2 - z1));
    tr.mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    tr.mesh.scale.set(1, 1, dist);
    tr.mesh.lookAt(x2, y2, z2);
    tr.mesh.visible = true;
    tr.life = 0.09;
    tr.maxLife = 0.09;
    tr.mat.opacity = 0.95;
  };

  const spawnHitSparks = (x: number, y: number, z: number) => {
    for (let i = 0; i < 5; i++) {
      const sp = sparkPool[sparkCursor++ % sparkPool.length];
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 4.5;
      sp.mesh.position.set(x, y, z);
      sp.mesh.visible = true;
      sp.vx = Math.cos(ang) * spd;
      sp.vy = 2.2 + Math.random() * 3.0;
      sp.vz = Math.sin(ang) * spd;
      sp.life = 0.24;
      sp.maxLife = 0.24;
    }
  };

  const damagePopups: DamagePopup[] = [];
  const spawnDamagePopup = (wx: number, wy: number, wz: number, dmg: number) => {
    const el = document.createElement('div');
    el.className = 'p3d-dmg-pop';
    el.textContent = `-${dmg}`;
    worldFxEl.appendChild(el);
    damagePopups.push({ el, wx, wy, wz, life: 0.72, maxLife: 0.72 });
  };

  // =========================================================================
  // 6. Combat State, Raycaster Aiming (STRICT Y=0 Ground Plane Intersection)
  // =========================================================================
  const raycaster = new THREE.Raycaster();
  const groundPlaneY0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const mouseNdc = new THREE.Vector2(0, 0);
  const aimWorldPoint = new THREE.Vector3(playerX + 4, 0, playerZ);
  let hasMouseMoved = false;
  let isFiringHeld = false;
  let ammo = cfg.magazineSize;
  let reloading = false;
  let reloadElapsed = 0;
  let fireCooldown = 0;
  let muzzleFlashTimer = 0;
  let camKickX = 0;
  let camKickZ = 0;

  const updateReticleAmmoUi = () => {
    rootNode.dataset.ammo = String(ammo);
    reticleAmmoEl.textContent = reloading ? '換彈' : `${ammo}`;
    reticleAmmoEl.classList.toggle('is-empty', ammo === 0 && !reloading);
    reticleAmmoEl.classList.toggle('is-low', ammo > 0 && ammo <= Math.ceil(cfg.magazineSize * 0.25) && !reloading);
    const circ = 87.96;
    if (reloading) {
      const frac = Math.min(1, reloadElapsed / Math.max(0.1, cfg.reloadTimeSec));
      reloadRingEl.setAttribute('stroke-dashoffset', String(circ * (1 - frac)));
    } else {
      reloadRingEl.setAttribute('stroke-dashoffset', String(circ));
    }
  };

  const startReload = () => {
    if (reloading || ammo >= cfg.magazineSize) return;
    reloading = true;
    reloadElapsed = 0;
    updateReticleAmmoUi();
  };

  const muzzleWorldVec = new THREE.Vector3();

  const fireOneShot = () => {
    if (reloading) return;
    if (ammo <= 0) {
      startReload();
      return;
    }

    ammo--;
    fireCooldown = 1 / Math.max(1, cfg.fireRatePerSec);
    muzzleFlashTimer = 0.055;
    muzzleFlashMesh.visible = true;
    muzzleLight.intensity = 18;
    updateReticleAmmoUi();

    // Compute bullet origin from muzzle world position and direction strictly toward Y=0 raycast aim point
    playerGroup.updateMatrixWorld(true);
    muzzleAnchor.getWorldPosition(muzzleWorldVec);
    let dx = aimWorldPoint.x - muzzleWorldVec.x;
    let dz = aimWorldPoint.z - muzzleWorldVec.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) {
      dx = Math.sin(playerYaw);
      dz = Math.cos(playerYaw);
    } else {
      dx /= len;
      dz /= len;
    }

    // Slight tactile recoil kick opposite firing direction
    camKickX -= dx * 0.14;
    camKickZ -= dz * 0.14;

    const maxRange = 24;
    let hitDist = maxRange;
    let hitDummy: TargetDummy3D | null = null;
    let hitCrawler = false;

    // 1. Check wall bounds
    const wallBox: BoxColliderXZ[] = [
      { id: 'wN', minX: -15, maxX: 15, minZ: -10, maxZ: -9, blocksBullets: true },
      { id: 'wS', minX: -15, maxX: 15, minZ: 9, maxZ: 10, blocksBullets: true },
      { id: 'wW', minX: -15, maxX: -14, minZ: -10, maxZ: 10, blocksBullets: true },
      { id: 'wE', minX: 14, maxX: 15, minZ: -10, maxZ: 10, blocksBullets: true },
    ];
    for (const c of [...world.colliders, ...wallBox]) {
      if (!c.blocksBullets) continue;
      const t = raycastBoxXZ(muzzleWorldVec.x, muzzleWorldVec.z, dx, dz, c, hitDist);
      if (t !== null && t < hitDist) {
        hitDist = t;
      }
    }

    // 2. Check Target Dummies (2 dummies)
    for (const d of world.dummies) {
      const t = raycastCircleXZ(muzzleWorldVec.x, muzzleWorldVec.z, dx, dz, d.x, d.z, d.radius, hitDist);
      if (t !== null && t < hitDist) {
        hitDist = t;
        hitDummy = d;
        hitCrawler = false;
      }
    }

    // 3. Check Crawler enemy
    if (crawler.alive && !crawler.dying) {
      const t = raycastCircleXZ(
        muzzleWorldVec.x,
        muzzleWorldVec.z,
        dx,
        dz,
        crawler.x,
        crawler.z,
        crawler.radius,
        hitDist,
      );
      if (t !== null && t < hitDist) {
        hitDist = t;
        hitDummy = null;
        hitCrawler = true;
      }
    }

    const hitX = muzzleWorldVec.x + dx * hitDist;
    const hitZ = muzzleWorldVec.z + dz * hitDist;
    const hitY = hitCrawler ? 0.42 : hitDummy ? 1.15 : 0.8;
    spawnTracer(muzzleWorldVec.x, muzzleWorldVec.y, muzzleWorldVec.z, hitX, hitY, hitZ);

    if (hitDummy) {
      hitDummy.hitFlashSec = 0.12;
      hitDummy.totalHits++;
      hitDummy.wobbleVel += 6.8;
      hitDummy.wobbleAxisX = dz;
      hitDummy.wobbleAxisZ = -dx;
      spawnHitSparks(hitX, 1.15, hitZ);
      spawnDamagePopup(hitDummy.x, 2.25, hitDummy.z, cfg.bulletDamage);
    } else if (hitCrawler) {
      crawler.hitFlashSec = 0.12;
      crawler.alerted = true;
      crawler.hp = Math.max(0, crawler.hp - cfg.bulletDamage);
      spawnHitSparks(hitX, 0.46, hitZ);
      spawnDamagePopup(crawler.x, 1.25, crawler.z, cfg.bulletDamage);
      if (crawler.hp <= 0) {
        crawler.dying = true;
        crawler.deathTimer = 0;
        crawlerAlertEl.classList.add('hidden');
      }
    } else if (hitDist < maxRange - 0.1) {
      spawnHitSparks(hitX, 0.8, hitZ);
    }

    if (ammo <= 0) {
      startReload();
    }
  };

  // =========================================================================
  // 7. Input Handling (WASD, Mouse Raycaster, Wheel Zoom, G Grid, E Interact, R Reload, Esc, Touch)
  // =========================================================================
  const keys = new Set<string>();
  const touchMove = { x: 0, y: 0 };

  const setGridVisible = (next: boolean) => {
    gridVisible = next;
    world.gridOverlay.visible = gridVisible;
    gridBtnEl.classList.toggle('active', gridVisible);
    rootNode.dataset.grid = String(gridVisible);
  };
  setGridVisible(cfg.showGridDefault);

  const closeInteractModal = () => {
    activeInteractMachine = null;
    interactCardEl.classList.add('hidden');
    rootNode.dataset.interact = 'none';
  };

  const openInteractModal = (m: InteractableMachine3D) => {
    activeInteractMachine = m;
    interactNameEl.textContent = m.name;
    interactBodyEl.textContent = m.statusLine;
    interactCardEl.classList.remove('hidden');
    rootNode.dataset.interact = m.id;
  };

  const isCompactTouchViewport = () =>
    Boolean(window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 900 || window.innerHeight <= 460);

  const syncCursorVisibility = () => {
    const showDefault = paramsOpen || isCompactTouchViewport();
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

    if (code === 'KeyG') {
      setGridVisible(!gridVisible);
    } else if (code === 'KeyR') {
      startReload();
    } else if (code === 'KeyE') {
      if (activeInteractMachine) {
        closeInteractModal();
      } else if (nearbyMachine) {
        openInteractModal(nearbyMachine);
      }
    } else if (code === 'Escape') {
      if (paramsOpen) {
        paramsOpen = false;
        paramsModalEl.classList.add('hidden');
        syncCursorVisibility();
      } else if (activeInteractMachine) {
        closeInteractModal();
      }
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };

  const updateMouseNdcFromClient = (clientX: number, clientY: number, hideOverUi = false) => {
    const rect = renderer.domElement.getBoundingClientRect();
    mouseNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    mouseNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    hasMouseMoved = true;
    reticleEl.style.left = `${clientX}px`;
    reticleEl.style.top = `${clientY}px`;
    if (hideOverUi || paramsOpen || isCompactTouchViewport()) {
      reticleEl.classList.add('hidden');
    } else {
      reticleEl.classList.remove('hidden');
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const overUi =
      e.target instanceof Element &&
      Boolean(e.target.closest('button, a, .p3d-topbar-right, .p3d-interact-card, .p3d-modal, .p3d-touch-layer'));
    updateMouseNdcFromClient(e.clientX, e.clientY, overUi);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.button !== 0 || paramsOpen) return;
    if (e.target !== renderer.domElement) return;
    updateMouseNdcFromClient(e.clientX, e.clientY);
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
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

  // Button bindings
  gridBtnEl.addEventListener('click', () => {
    gridBtnEl.blur();
    setGridVisible(!gridVisible);
  });
  document.getElementById('p3d-btn-respawn')?.addEventListener('click', (e) => {
    (e.currentTarget as HTMLElement).blur();
    respawnCrawler();
  });
  promptChipEl.addEventListener('click', () => {
    if (nearbyMachine) openInteractModal(nearbyMachine);
  });
  document.getElementById('p3d-interact-close')?.addEventListener('click', closeInteractModal);

  // Mobile touch pad & fire/reload buttons
  const touchPadEl = document.getElementById('p3d-touch-pad')!;
  const touchKnobEl = document.getElementById('p3d-touch-knob')!;
  let padPointerId: number | null = null;
  const updateTouchPad = (clientX: number, clientY: number) => {
    const rect = touchPadEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) {
      dx = (dx / d) * maxR;
      dy = (dy / d) * maxR;
    }
    touchKnobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    touchMove.x = dx / maxR;
    touchMove.y = dy / maxR;
  };
  touchPadEl.addEventListener('pointerdown', (e) => {
    padPointerId = e.pointerId;
    touchPadEl.setPointerCapture(e.pointerId);
    updateTouchPad(e.clientX, e.clientY);
  });
  touchPadEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== padPointerId) return;
    updateTouchPad(e.clientX, e.clientY);
  });
  const resetTouchPad = () => {
    padPointerId = null;
    touchMove.x = 0;
    touchMove.y = 0;
    touchKnobEl.style.transform = 'translate(0px, 0px)';
  };
  touchPadEl.addEventListener('pointerup', resetTouchPad);
  touchPadEl.addEventListener('pointercancel', resetTouchPad);

  const touchFireEl = document.getElementById('p3d-touch-fire')!;
  touchFireEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    isFiringHeld = true;
    if (fireCooldown <= 0) fireOneShot();
  });
  touchFireEl.addEventListener('pointerup', () => {
    isFiringHeld = false;
  });
  touchFireEl.addEventListener('pointercancel', () => {
    isFiringHeld = false;
  });
  document.getElementById('p3d-touch-reload')?.addEventListener('click', () => startReload());

  // =========================================================================
  // 8. Centralized Parameter Table Modal (Live Apply)
  // =========================================================================
  const applyConfigLive = (next: Prototype3DConfig) => {
    const shadowChanged = next.shadowMapSize !== cfg.shadowMapSize;
    const visionChanged =
      next.visionAngleDeg !== cfg.visionAngleDeg ||
      next.visionRadius !== cfg.visionRadius ||
      next.visionDimAlpha !== cfg.visionDimAlpha;
    cfg = clone3DConfig(next);

    camera.zoom = THREE.MathUtils.clamp(camera.zoom, cfg.cameraZoomMin, cfg.cameraZoomMax);
    camera.updateProjectionMatrix();

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = cfg.fogDensity;
    }
    world.snowPoints.visible = cfg.snowEnabled;
    world.furnaceLight.distance = cfg.furnaceLightDistance;
    world.dirLight.intensity = cfg.dirLightIntensity;
    statsHudEl.style.display = cfg.showStatsHud ? 'flex' : 'none';

    if (shadowChanged) {
      const s = cfg.shadowMapSize as ShadowMapSizeOption;
      world.dirLight.shadow.mapSize.set(s, s);
      world.dirLight.shadow.map?.dispose();
      world.dirLight.shadow.map = null;
    }

    if (visionChanged) {
      rebuildVisionCone();
    }

    ammo = Math.min(ammo, cfg.magazineSize);
    updateReticleAmmoUi();
  };

  const renderParamsModal = () => {
    paramsBodyEl.innerHTML = PARAM_3D_ROWS.map((row) => {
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
    applyConfigLive(DEFAULT_3D_CONFIG);
    renderParamsModal();
  });
  document.getElementById('p3d-params-apply')?.addEventListener('click', () => {
    const next = clone3DConfig(cfg);
    paramsBodyEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-p3d-key]').forEach((el) => {
      const key = el.dataset.p3dKey as keyof Prototype3DConfig;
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

  // =========================================================================
  // 9. Resize & Main Animation Loop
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
  syncCursorVisibility();

  const camTarget = new THREE.Vector3(playerX, 0.6, playerZ);
  const projVec = new THREE.Vector3();
  let lastTimeMs = performance.now();
  let animTime = 0;
  let fpsFrameCount = 0;
  let fpsAccumSec = 0;
  let sceneObjCount = 0;
  scene.traverse(() => {
    sceneObjCount++;
  });
  objValEl.textContent = String(sceneObjCount);
  rootNode.dataset.objects = String(sceneObjCount);

  const projectToScreen = (wx: number, wy: number, wz: number) => {
    projVec.set(wx, wy, wz).project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    return {
      x: ((projVec.x + 1) / 2) * rect.width,
      y: ((-projVec.y + 1) / 2) * rect.height,
      visible: projVec.z >= -1 && projVec.z <= 1,
    };
  };

  let rafId = 0;
  const tick = (nowMs: number) => {
    rafId = window.requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
    lastTimeMs = nowMs;
    animTime += dt;

    // 1. Player WASD + Touch isometric movement (screen-aligned in 45° isometric view!)
    let inX = touchMove.x;
    let inY = touchMove.y;
    if (keys.has('KeyW') || keys.has('ArrowUp')) inY -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) inY += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) inX -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) inX += 1;

    const inMag = Math.hypot(inX, inY);
    if (inMag > 0.05) {
      const nx = inX / Math.max(1, inMag);
      const ny = inY / Math.max(1, inMag);
      // Camera sits at (+X, +Y, +Z) looking toward (0,0,0):
      // Screen Up (ny = -1) -> (-1, -1)/sqrt2 ; Screen Right (nx = +1) -> (+1, -1)/sqrt2
      const invS2 = Math.SQRT1_2;
      const moveX = (nx + ny) * invS2 * cfg.playerSpeed * dt;
      const moveZ = (-nx + ny) * invS2 * cfg.playerSpeed * dt;
      const resolved = resolveCircleColliders(
        playerX + moveX,
        playerZ + moveZ,
        playerRadius,
        world.colliders,
        world.bounds,
      );
      playerX = resolved.x;
      playerZ = resolved.z;

      // Subtle walking bob
      playerBodyGroup.position.y = Math.abs(Math.sin(animTime * 12)) * 0.07;

      // On touch devices without mouse cursor, face movement direction automatically
      if (!hasMouseMoved) {
        playerYaw = Math.atan2(moveX, moveZ);
        aimWorldPoint.set(playerX + Math.sin(playerYaw) * 6, 0, playerZ + Math.cos(playerYaw) * 6);
      }
    } else {
      playerBodyGroup.position.y *= Math.pow(0.01, dt);
    }

    // 2. Smooth Isometric Orthographic Camera positioning (before Raycaster so aim point is frame-accurate!)
    const tiltRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(cfg.cameraTiltDeg, 25, 70));
    const camDist = 30;
    const horizDist = camDist * Math.cos(tiltRad);
    const camOffsetX = horizDist * Math.SQRT1_2;
    const camOffsetY = camDist * Math.sin(tiltRad);
    const camOffsetZ = horizDist * Math.SQRT1_2;

    camKickX *= Math.pow(0.001, dt);
    camKickZ *= Math.pow(0.001, dt);
    const camLerp = Math.min(1, dt * cfg.cameraFollowLerp);
    camTarget.x = THREE.MathUtils.lerp(camTarget.x, playerX, camLerp);
    camTarget.z = THREE.MathUtils.lerp(camTarget.z, playerZ, camLerp);
    camera.position.set(
      camTarget.x + camOffsetX + camKickX,
      camTarget.y + camOffsetY,
      camTarget.z + camOffsetZ + camKickZ,
    );
    camera.lookAt(camTarget.x + camKickX, camTarget.y, camTarget.z + camKickZ);
    camera.updateMatrixWorld();

    // 3. STRICT Raycaster Aiming onto Y=0 ground plane -> Player Yaw
    if (hasMouseMoved) {
      raycaster.setFromCamera(mouseNdc, camera);
      const hit = raycaster.ray.intersectPlane(groundPlaneY0, aimWorldPoint);
      if (hit) {
        const adx = aimWorldPoint.x - playerX;
        const adz = aimWorldPoint.z - playerZ;
        if (adx * adx + adz * adz > 0.01) {
          playerYaw = Math.atan2(adx, adz);
        }
      }
    }

    playerGroup.position.set(playerX, 0, playerZ);
    playerGroup.rotation.y = playerYaw;
    visionGroup.position.set(playerX, 0.01, playerZ);
    visionGroup.rotation.y = playerYaw;

    // 4. Reload & Sustained Fire
    if (reloading) {
      reloadElapsed += dt;
      if (reloadElapsed >= cfg.reloadTimeSec) {
        reloading = false;
        ammo = cfg.magazineSize;
      }
      updateReticleAmmoUi();
    }
    if (fireCooldown > 0) fireCooldown = Math.max(0, fireCooldown - dt);
    if (isFiringHeld && !reloading && fireCooldown <= 0 && !paramsOpen) {
      fireOneShot();
    }
    if (muzzleFlashTimer > 0) {
      muzzleFlashTimer -= dt;
      if (muzzleFlashTimer <= 0) {
        muzzleFlashMesh.visible = false;
        muzzleLight.intensity = 0;
      }
    }

    // 5. Furnace Breathing Warm Flicker, Machine Micro-Animations, Conveyor Cycling Pool (Fixed 3 Cubes!)
    const breath =
      Math.sin(animTime * 2.4) * 0.65 +
      Math.sin(animTime * 6.3 + 0.9) * 0.35;
    const flickerMult = 1 + breath * cfg.furnaceFlickerAmp;
    world.furnaceLight.intensity = cfg.furnaceLightIntensity * flickerMult;
    world.furnaceFireMat.emissiveIntensity = 2.9 * flickerMult;
    const glowScale = 1 + breath * 0.06;
    world.furnaceGlowMesh.scale.set(glowScale, glowScale, 1);

    // Subtle machine living animation (Processor press bob + LED pulse)
    world.processorPressHead.position.y = 1.44 + Math.sin(animTime * 3.8) * 0.14;
    world.thawerLedMat.emissiveIntensity = 2.2 + Math.sin(animTime * 4.2) * 0.6;
    world.processorLedMat.emissiveIntensity = 2.2 + Math.sin(animTime * 5.4 + 1.2) * 0.6;

    // Smooth cycling conveyor belt (fixed 3 cubes reset to start upon reaching end — zero allocations!)
    const beltSpeed = 0.24; // full segment traversal in ~4.1s
    world.beltTrackTexture.offset.x = (world.beltTrackTexture.offset.x - dt * beltSpeed * 2.4) % 1;
    const { startX, endX, z: bz, y: by } = world.beltPath;
    for (const item of world.beltCargo) {
      item.progress = (item.progress + dt * beltSpeed) % 1;
      const t = item.progress;
      item.mesh.position.set(THREE.MathUtils.lerp(startX, endX, t), by, bz);
      // Smooth scale ease-in/out at machine exit & intake
      const s = t < 0.12 ? 0.4 + (t / 0.12) * 0.6 : t > 0.88 ? 1 - ((t - 0.88) / 0.12) * 0.55 : 1;
      item.mesh.scale.setScalar(s);
    }

    // 6. Sparse Drifting Snow Particles
    if (world.snowPoints.visible) {
      const posAttr = world.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = world.snowPositions;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += (-0.55 + Math.sin(animTime * 1.1 + i) * 0.2) * dt;
        arr[i + 1] -= 1.15 * dt;
        arr[i + 2] += 0.35 * dt;
        if (arr[i + 1] < 0.05) {
          arr[i + 1] = 8.6;
          arr[i] = (Math.random() - 0.5) * 28;
          arr[i + 2] = (Math.random() - 0.5) * 18;
        }
      }
      posAttr.needsUpdate = true;
    }

    // 7. Update Target Dummies (hit flash + wobble spring)
    for (const d of world.dummies) {
      if (d.hitFlashSec > 0) {
        d.hitFlashSec = Math.max(0, d.hitFlashSec - dt);
        const on = d.hitFlashSec > 0;
        for (const m of d.hitMeshes) {
          m.emissive.setHex(on ? 0xffffff : 0x000000);
          m.emissiveIntensity = on ? 1.8 : 0;
        }
      }
      if (Math.abs(d.wobbleAngle) > 0.001 || Math.abs(d.wobbleVel) > 0.001) {
        d.wobbleVel += -d.wobbleAngle * 110 * dt;
        d.wobbleVel *= Math.pow(0.04, dt);
        d.wobbleAngle += d.wobbleVel * dt;
        d.group.rotation.x = d.wobbleAxisX * d.wobbleAngle * 0.28;
        d.group.rotation.z = d.wobbleAxisZ * d.wobbleAngle * 0.28;
      }
    }

    // 8. Update Crawler Enemy (simple chase + '!' alert bubble + hit flash + death topple)
    if (crawler.alive) {
      if (crawler.hitFlashSec > 0) {
        crawler.hitFlashSec = Math.max(0, crawler.hitFlashSec - dt);
        cBodyMat.emissive.setHex(crawler.hitFlashSec > 0 ? 0xffffff : 0x000000);
        cBodyMat.emissiveIntensity = crawler.hitFlashSec > 0 ? 2.0 : 0;
      }

      if (crawler.dying) {
        crawler.deathTimer += dt;
        const p = Math.min(1, crawler.deathTimer / 0.55);
        cModelGroup.rotation.z = p * (Math.PI * 0.5);
        cModelGroup.position.y = -p * 0.25;
        cModelGroup.scale.setScalar(Math.max(0.05, 1 - p * 0.65));
        if (p >= 1) {
          crawler.alive = false;
          crawlerGroup.visible = false;
        }
      } else {
        const dx = playerX - crawler.x;
        const dz = playerZ - crawler.z;
        const dist = Math.hypot(dx, dz);
        if (!crawler.alerted && dist <= cfg.crawlerAggroRadius) {
          crawler.alerted = true;
        }
        if (crawler.alerted) {
          crawlerGroup.rotation.y = Math.atan2(dx, dz);
          if (dist > 1.35) {
            const step = cfg.crawlerSpeed * dt;
            const res = resolveCircleColliders(
              crawler.x + (dx / dist) * step,
              crawler.z + (dz / dist) * step,
              crawler.radius,
              world.colliders,
              world.bounds,
            );
            crawler.x = res.x;
            crawler.z = res.z;
            crawlerGroup.position.set(crawler.x, 0, crawler.z);
            cModelGroup.position.y = Math.abs(Math.sin(animTime * 10)) * 0.05;
          }
          const scr = projectToScreen(crawler.x, 1.35, crawler.z);
          if (scr.visible) {
            crawlerAlertEl.classList.remove('hidden');
            crawlerAlertEl.style.left = `${scr.x}px`;
            crawlerAlertEl.style.top = `${scr.y}px`;
          } else {
            crawlerAlertEl.classList.add('hidden');
          }
        } else {
          crawlerAlertEl.classList.add('hidden');
        }
      }
    } else {
      crawlerAlertEl.classList.add('hidden');
    }

    // 9. Update Pooled Tracers, Sparks & Floating Damage Numbers
    for (const tr of tracerPool) {
      if (tr.life > 0) {
        tr.life -= dt;
        if (tr.life <= 0) tr.mesh.visible = false;
        else tr.mat.opacity = Math.max(0, tr.life / tr.maxLife);
      }
    }
    for (const sp of sparkPool) {
      if (sp.life > 0) {
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.mesh.visible = false;
        } else {
          sp.mesh.position.x += sp.vx * dt;
          sp.mesh.position.y = Math.max(0.05, sp.mesh.position.y + sp.vy * dt);
          sp.mesh.position.z += sp.vz * dt;
          sp.vy -= 14 * dt;
        }
      }
    }
    for (let i = damagePopups.length - 1; i >= 0; i--) {
      const p = damagePopups[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.el.remove();
        damagePopups.splice(i, 1);
      } else {
        p.wy += dt * 1.45;
        const scr = projectToScreen(p.wx, p.wy, p.wz);
        p.el.style.left = `${scr.x}px`;
        p.el.style.top = `${scr.y}px`;
        p.el.style.opacity = String(Math.min(1, (p.life / p.maxLife) * 1.4));
      }
    }

    // 10. Proximity check for E-interact machines (auto-close if player walks away!)
    let closest: InteractableMachine3D | null = null;
    let closestDist = Infinity;
    for (const m of world.interactables) {
      const d = Math.hypot(playerX - m.x, playerZ - m.z);
      if (d <= m.interactRadius && d < closestDist) {
        closest = m;
        closestDist = d;
      }
    }
    nearbyMachine = closest;
    if (activeInteractMachine) {
      const activeDist = Math.hypot(playerX - activeInteractMachine.x, playerZ - activeInteractMachine.z);
      if (activeDist > activeInteractMachine.interactRadius + 0.9) {
        closeInteractModal();
      }
    }
    if (nearbyMachine && !activeInteractMachine) {
      promptTextEl.textContent = `檢視【${nearbyMachine.name}】`;
      promptChipEl.classList.remove('hidden');
    } else {
      promptChipEl.classList.add('hidden');
    }

    // 11. Render Frame + Update FPS/Triangle Verification HUD
    renderer.render(scene, camera);

    fpsFrameCount++;
    fpsAccumSec += dt;
    if (fpsAccumSec >= 0.35) {
      const fps = Math.round(fpsFrameCount / fpsAccumSec);
      fpsValEl.textContent = String(fps);
      rootNode.dataset.fps = String(fps);
      triValEl.textContent = `${(renderer.info.render.triangles / 1000).toFixed(1)}k`;
      fpsFrameCount = 0;
      fpsAccumSec = 0;
    }
  };

  rafId = window.requestAnimationFrame(tick);

  // Clean teardown on page unload
  window.addEventListener(
    'beforeunload',
    () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      for (const d of world.disposables) d.dispose();
      renderer.dispose();
    },
    { once: true },
  );
}
