import * as THREE from 'three';
import { Prototype3DConfig } from './config.ts';

/** Simple 2D AABB on the XZ ground plane (Y-Up world, no external physics engine) */
export interface BoxColliderXZ {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocksBullets: boolean;
}

export interface InteractableMachine3D {
  id: 'furnace' | 'thawer' | 'processor';
  name: string;
  statusLine: string;
  x: number;
  z: number;
  interactRadius: number;
}

export interface TargetDummy3D {
  id: string;
  group: THREE.Group;
  hitMeshes: THREE.MeshStandardMaterial[];
  x: number;
  z: number;
  radius: number;
  hitFlashSec: number;
  wobbleVel: number;
  wobbleAngle: number;
  wobbleAxisX: number;
  wobbleAxisZ: number;
  totalHits: number;
}

export interface BeltCargoItem3D {
  mesh: THREE.Mesh;
  progress: number; // [0, 1) cycling seamlessly along the fixed conveyor segment
}

export interface Built3DWorld {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: BoxColliderXZ[];
  interactables: InteractableMachine3D[];
  dummies: TargetDummy3D[];
  beltCargo: BeltCargoItem3D[];
  beltPath: { startX: number; endX: number; z: number; y: number };
  beltTrackTexture: THREE.CanvasTexture;
  furnaceLight: THREE.PointLight;
  furnaceFireMat: THREE.MeshStandardMaterial;
  furnaceGlowMesh: THREE.Mesh;
  processorPressHead: THREE.Mesh;
  thawerLedMat: THREE.MeshStandardMaterial;
  processorLedMat: THREE.MeshStandardMaterial;
  gridOverlay: THREE.Group;
  dirLight: THREE.DirectionalLight;
  snowPoints: THREE.Points;
  snowPositions: Float32Array;
  disposables: Array<{ dispose: () => void }>;
}

/** Generate a crisp cold blue-grey large-tile subterranean concrete/steel floor texture */
function createBunkerFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base cold blue-grey grout
  ctx.fillStyle = '#1f2e3f';
  ctx.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  for (let gy = 0; gy < tiles; gy++) {
    for (let gx = 0; gx < tiles; gx++) {
      const hash = Math.sin(gx * 47.3 + gy * 91.7 + 13) * 43758.5453;
      const v = hash - Math.floor(hash);
      const lum = Math.round(52 + v * 14);
      const r = lum;
      const g = Math.round(lum * 1.24);
      const b = Math.round(lum * 1.48);

      const x = gx * step;
      const y = gy * step;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + 3, y + 3, step - 6, step - 6);

      // Subtle bevel edge highlight (top/left) & shadow (bottom/right)
      ctx.fillStyle = 'rgba(180, 215, 245, 0.12)';
      ctx.fillRect(x + 3, y + 3, step - 6, 3);
      ctx.fillRect(x + 3, y + 3, 3, step - 6);
      ctx.fillStyle = 'rgba(6, 12, 20, 0.25)';
      ctx.fillRect(x + 3, y + step - 6, step - 6, 3);
      ctx.fillRect(x + step - 6, y + 3, 3, step - 6);

      // Corner recessed steel bolt dots
      ctx.fillStyle = 'rgba(10, 18, 28, 0.45)';
      for (const bx of [x + 11, x + step - 11]) {
        for (const by of [y + 11, y + step - 11]) {
          ctx.beginPath();
          ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // Subtle surface frost/wear grain
  for (let i = 0; i < 420; i++) {
    const sx = ((i * 197) % size);
    const sy = ((i * 313) % size);
    const alpha = i % 3 === 0 ? 0.045 : 0.03;
    ctx.fillStyle = i % 2 === 0 ? `rgba(180, 215, 240, ${alpha})` : `rgba(8, 14, 22, ${alpha})`;
    ctx.fillRect(sx, sy, 3 + (i % 5), 2 + (i % 4));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 4.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Generate a scrolling dark-rubber conveyor belt texture with luminous directional slats */
function createBeltTrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#121922';
  ctx.fillRect(0, 0, 128, 64);

  // Ribbed tread bars + soft cyan flow guide strips
  for (let x = 0; x < 128; x += 32) {
    ctx.fillStyle = '#1d2937';
    ctx.fillRect(x + 2, 4, 7, 56);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.fillRect(x + 12, 16, 4, 32);
    // Tiny directional arrow head pointing +X
    ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
    ctx.beginPath();
    ctx.moveTo(x + 16, 24);
    ctx.lineTo(x + 22, 32);
    ctx.lineTo(x + 16, 40);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generate a soft radial contact shadow texture placed right beneath machines at Y=0.004 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(2, 6, 14, 0.72)');
  grad.addColorStop(0.58, 'rgba(2, 6, 14, 0.36)');
  grad.addColorStop(1, 'rgba(2, 6, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

/** Generate a soft radial warm glow disc texture for the Furnace base */
function createWarmGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 190, 96, 0.75)');
  grad.addColorStop(0.35, 'rgba(249, 115, 22, 0.32)');
  grad.addColorStop(0.75, 'rgba(234, 88, 12, 0.08)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build the complete procedural subterranean frost bunker + adjacent shooting range (Y-Up, all seated at Y=0) */
export function build3DBunkerWorld(scene: THREE.Scene, cfg: Prototype3DConfig): Built3DWorld {
  const disposables: Array<{ dispose: () => void }> = [];
  const colliders: BoxColliderXZ[] = [];
  const interactables: InteractableMachine3D[] = [];
  const dummies: TargetDummy3D[] = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  // Subterranean bunker dimensions: X in [-14, 14], Z in [-9, 9]
  const roomW = 28;
  const roomD = 18;
  const halfW = roomW / 2;
  const halfD = roomD / 2;
  const bounds = { minX: -halfW + 0.55, maxX: halfW - 0.55, minZ: -halfD + 0.55, maxZ: halfD - 0.55 };

  // Pure black void outside thick bunker walls + atmospheric cold fog
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x060b12, cfg.fogDensity);

  // =========================================================================
  // 1. Lighting (Single Directional Key + Cold Hemisphere Fill + Warm Furnace PointLight)
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0xa4c8eb, 0x223244, 0.96);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xcbe2fa, cfg.dirLightIntensity);
  dirLight.position.set(14, 24, 12);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 65;
  dirLight.shadow.camera.left = -20;
  dirLight.shadow.camera.right = 20;
  dirLight.shadow.camera.top = 16;
  dirLight.shadow.camera.bottom = -16;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  // =========================================================================
  // 2. Floor + Thick Perimeter Bunker Walls (pure black outside)
  // =========================================================================
  const floorTex = track(createBunkerFloorTexture());
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.86,
      metalness: 0.16,
    }),
  );
  const floorGeo = track(new THREE.PlaneGeometry(roomW, roomD));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = 0;
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  // Shared materials (unified low-saturation cold palette + muted warm accents)
  const wallMat = track(new THREE.MeshStandardMaterial({ color: 0x263342, roughness: 0.9, metalness: 0.15 }));
  const wallTopMat = track(new THREE.MeshStandardMaterial({ color: 0x121922, roughness: 0.95, metalness: 0.1 }));
  const steelDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x202b38, roughness: 0.65, metalness: 0.55 }));
  const steelMidMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4d61, roughness: 0.55, metalness: 0.45 }));
  const coldBlueMat = track(new THREE.MeshStandardMaterial({ color: 0x344e69, roughness: 0.58, metalness: 0.35 }));
  const slateOliveMat = track(new THREE.MeshStandardMaterial({ color: 0x3a4a4e, roughness: 0.68, metalness: 0.25 }));
  const warmAccentMat = track(new THREE.MeshStandardMaterial({ color: 0xb86428, roughness: 0.52, metalness: 0.28 }));
  const pipeMat = track(new THREE.MeshStandardMaterial({ color: 0x45586c, roughness: 0.42, metalness: 0.65 }));

  const wallH = 3.2;
  const wallT = 1.4;
  const addWallSegment = (cx: number, cz: number, w: number, d: number, h = wallH) => {
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), wallMat);
    body.position.set(cx, h / 2, cz);
    body.castShadow = true;
    body.receiveShadow = true;
    scene.add(body);

    const cap = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.08, 0.16, d + 0.08)), wallTopMat);
    cap.position.set(cx, h + 0.08, cz);
    scene.add(cap);
  };

  // North, South, West, East thick enclosing walls
  addWallSegment(0, -halfD - wallT / 2, roomW + wallT * 2, wallT);
  addWallSegment(0, halfD + wallT / 2, roomW + wallT * 2, wallT);
  addWallSegment(-halfW - wallT / 2, 0, wallT, roomD);
  addWallSegment(halfW + wallT / 2, 0, wallT, roomD);

  // Subtle architectural buttress columns along north & west walls for bunker depth
  const pillarGeo = track(new THREE.BoxGeometry(0.6, wallH, 0.45));
  for (const px of [-10, -4, 2, 8]) {
    const pil = new THREE.Mesh(pillarGeo, steelDarkMat);
    pil.position.set(px, wallH / 2, -halfD + 0.22);
    pil.castShadow = true;
    pil.receiveShadow = true;
    scene.add(pil);
  }

  // Low tactical divider between Base Zone (left) and Shooting Range (right) with wide open passage in middle!
  const addDivider = (id: string, cx: number, cz: number, w: number, d: number, h = 1.15) => {
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), steelDarkMat);
    m.position.set(cx, h / 2, cz);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.04, 0.14, d + 0.04)), warmAccentMat);
    stripe.position.set(cx, h - 0.16, cz);
    scene.add(stripe);
    colliders.push({
      id,
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      blocksBullets: true,
    });
  };
  addDivider('divider_north', 4.0, -6.5, 0.55, 4.6, 1.2);
  addDivider('divider_south', 4.0, 6.8, 0.55, 4.0, 1.2);

  // Helper for soft contact shadow right under machines (Y = 0.004)
  const contactShadowTex = track(createContactShadowTexture());
  const contactShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    }),
  );
  const addContactShadow = (x: number, z: number, sx: number, sz: number) => {
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(sx, sz)), contactShadowMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.004, z);
    scene.add(mesh);
  };

  // =========================================================================
  // 3. Core Furnace (底座 + 爐體 + 煙囪 + 暖橘點光源 + 呼吸閃爍) at (-5.0, 0, 0.6)
  // =========================================================================
  const fX = -5.0;
  const fZ = 0.6;
  const furnaceGroup = new THREE.Group();
  furnaceGroup.position.set(fX, 0, fZ);

  // Heavy stepped base plinth (Y = 0..0.42)
  const fBase = new THREE.Mesh(track(new THREE.BoxGeometry(2.8, 0.42, 2.8)), steelDarkMat);
  fBase.position.y = 0.21;
  fBase.castShadow = true;
  fBase.receiveShadow = true;
  furnaceGroup.add(fBase);

  // Armored core body (Y = 0.42..2.42)
  const fBody = new THREE.Mesh(track(new THREE.BoxGeometry(2.15, 2.0, 2.15)), steelMidMat);
  fBody.position.y = 1.42;
  fBody.castShadow = true;
  fBody.receiveShadow = true;
  furnaceGroup.add(fBody);

  // Four corner reinforcement ribs
  const ribGeo = track(new THREE.BoxGeometry(0.26, 2.1, 0.26));
  for (const rx of [-1.02, 1.02]) {
    for (const rz of [-1.02, 1.02]) {
      const rib = new THREE.Mesh(ribGeo, steelDarkMat);
      rib.position.set(rx, 1.45, rz);
      rib.castShadow = true;
      furnaceGroup.add(rib);
    }
  }

  // Molten firebox window on +Z and +X faces (bright warm emissive core!)
  const furnaceFireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff9a3c,
      emissive: new THREE.Color(0xff6a00),
      emissiveIntensity: 3.1,
      roughness: 0.3,
    }),
  );
  const fireFront = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.9, 0.14)), furnaceFireMat);
  fireFront.position.set(0, 1.28, 1.05);
  furnaceGroup.add(fireFront);

  const fireSide = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.9, 1.15)), furnaceFireMat);
  fireSide.position.set(1.05, 1.28, 0);
  furnaceGroup.add(fireSide);

  // Protective grate bars over firebox
  const barGeo = track(new THREE.BoxGeometry(0.08, 0.92, 0.06));
  for (const bx of [-0.36, 0, 0.36]) {
    const bFront = new THREE.Mesh(barGeo, steelDarkMat);
    bFront.position.set(bx, 1.28, 1.14);
    furnaceGroup.add(bFront);
  }

  // Top bevel cap + chimney stack (Y = 2.42..4.45)
  const fCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.85, 1.15, 0.45, 8)), steelDarkMat);
  fCap.position.y = 2.64;
  fCap.castShadow = true;
  furnaceGroup.add(fCap);

  const fChimney = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.52, 1.55, 12)), steelMidMat);
  fChimney.position.y = 3.55;
  fChimney.castShadow = true;
  furnaceGroup.add(fChimney);

  const fChimneyRim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.54, 0.48, 0.18, 12)), warmAccentMat);
  fChimneyRim.position.y = 4.35;
  furnaceGroup.add(fChimneyRim);

  scene.add(furnaceGroup);
  addContactShadow(fX, fZ, 4.0, 4.0);

  // Soft warm orange ground glow disc beneath Furnace (ADD blend)
  const warmGlowTex = track(createWarmGlowTexture());
  const furnaceGlowMat = track(
    new THREE.MeshBasicMaterial({
      map: warmGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  const furnaceGlowMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(9.6, 9.6)), furnaceGlowMat);
  furnaceGlowMesh.rotation.x = -Math.PI / 2;
  furnaceGlowMesh.position.set(fX, 0.008, fZ);
  scene.add(furnaceGlowMesh);

  // Warm orange PointLight casting rich 360° warm radiance across the bunker (dirLight owns the single shadow map for crisp shadows + high FPS)
  const furnaceLight = new THREE.PointLight(0xff8432, cfg.furnaceLightIntensity, cfg.furnaceLightDistance, 1.55);
  furnaceLight.position.set(fX, 2.35, fZ);
  furnaceLight.castShadow = false;
  scene.add(furnaceLight);

  colliders.push({
    id: 'furnace',
    minX: fX - 1.45,
    maxX: fX + 1.45,
    minZ: fZ - 1.45,
    maxZ: fZ + 1.45,
    blocksBullets: true,
  });
  interactables.push({
    id: 'furnace',
    name: '核心爐火 Lv1',
    statusLine: '爐心燃燒穩定 · 暖光輸出正常（信標保底供能中，維持地下掩體溫度）',
    x: fX,
    z: fZ,
    interactRadius: 3.1,
  });

  // =========================================================================
  // 4. Two Machines (解凍機 Thawer + 加工機 Processor) + Conveyor Belt Segment
  // =========================================================================
  const lineZ = -4.5;

  // --- Machine 1: Thawer 解凍機 at (-5.2, 0, -4.5) ---
  const tX = -5.2;
  const thawerGroup = new THREE.Group();
  thawerGroup.position.set(tX, 0, lineZ);

  const tBase = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 0.34, 2.0)), steelDarkMat);
  tBase.position.y = 0.17;
  tBase.castShadow = true;
  tBase.receiveShadow = true;
  thawerGroup.add(tBase);

  const tBody = new THREE.Mesh(track(new THREE.BoxGeometry(1.85, 1.45, 1.72)), coldBlueMat);
  tBody.position.y = 1.06;
  tBody.castShadow = true;
  tBody.receiveShadow = true;
  thawerGroup.add(tBody);

  // Frosted cryo chamber window on front (+Z)
  const cryoGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.2,
    }),
  );
  const tWin = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.72, 0.12)), cryoGlassMat);
  tWin.position.set(0, 1.12, 0.85);
  thawerGroup.add(tWin);

  // Top coolant condenser cylinders
  const coilGeo = track(new THREE.CylinderGeometry(0.18, 0.18, 1.1, 10));
  for (const cz of [-0.35, 0.35]) {
    const coil = new THREE.Mesh(coilGeo, pipeMat);
    coil.rotation.z = Math.PI / 2;
    coil.position.set(0, 1.94, cz);
    coil.castShadow = true;
    thawerGroup.add(coil);
  }

  // Emissive status indicator orb (cyan = thawing active)
  const thawerLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 2.6,
      roughness: 0.2,
    }),
  );
  const tLed = new THREE.Mesh(track(new THREE.SphereGeometry(0.14, 12, 12)), thawerLedMat);
  tLed.position.set(0.76, 1.92, 0.68);
  thawerGroup.add(tLed);

  scene.add(thawerGroup);
  addContactShadow(tX, lineZ, 3.0, 2.9);
  colliders.push({
    id: 'thawer',
    minX: tX - 1.1,
    maxX: tX + 1.1,
    minZ: lineZ - 1.05,
    maxZ: lineZ + 1.05,
    blocksBullets: true,
  });
  interactables.push({
    id: 'thawer',
    name: '解凍機',
    statusLine: '慢檔低溫解凍中 · 霜層穩定剝離並送往傳送帶（冷媒壓正常）',
    x: tX,
    z: lineZ,
    interactRadius: 2.9,
  });

  // --- Machine 2: Processor 加工機 at (+0.4, 0, -4.5) ---
  const pX = 0.4;
  const procGroup = new THREE.Group();
  procGroup.position.set(pX, 0, lineZ);

  const pBase = new THREE.Mesh(track(new THREE.BoxGeometry(2.2, 0.36, 2.1)), steelDarkMat);
  pBase.position.y = 0.18;
  pBase.castShadow = true;
  pBase.receiveShadow = true;
  procGroup.add(pBase);

  const pFrameLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 1.85, 1.75)), steelMidMat);
  pFrameLeft.position.set(-0.72, 1.28, 0);
  pFrameLeft.castShadow = true;
  pFrameLeft.receiveShadow = true;
  procGroup.add(pFrameLeft);

  const pFrameRight = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 1.85, 1.75)), steelMidMat);
  pFrameRight.position.set(0.72, 1.28, 0);
  pFrameRight.castShadow = true;
  pFrameRight.receiveShadow = true;
  procGroup.add(pFrameRight);

  const pBridge = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.45, 1.8)), steelDarkMat);
  pBridge.position.set(0, 2.2, 0);
  pBridge.castShadow = true;
  procGroup.add(pBridge);

  const pAccent = new THREE.Mesh(track(new THREE.BoxGeometry(2.04, 0.14, 1.84)), warmAccentMat);
  pAccent.position.set(0, 2.04, 0);
  procGroup.add(pAccent);

  // Moving forging press head (subtly bobs vertically in update loop)
  const processorPressHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.82, 0.62, 0.92)), steelMidMat);
  processorPressHead.position.set(0, 1.48, 0);
  processorPressHead.castShadow = true;
  procGroup.add(processorPressHead);

  // Emissive amber status orb
  const processorLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 2.6,
      roughness: 0.2,
    }),
  );
  const pLed = new THREE.Mesh(track(new THREE.SphereGeometry(0.14, 12, 12)), processorLedMat);
  pLed.position.set(0.8, 2.52, 0.72);
  procGroup.add(pLed);

  scene.add(procGroup);
  addContactShadow(pX, lineZ, 3.1, 3.0);
  colliders.push({
    id: 'processor',
    minX: pX - 1.15,
    maxX: pX + 1.15,
    minZ: lineZ - 1.1,
    maxZ: lineZ + 1.1,
    blocksBullets: true,
  });
  interactables.push({
    id: 'processor',
    name: '加工機',
    statusLine: '冷媒精加工運作中 · 鍛壓頭循環壓鑄成品，負載 20 kW',
    x: pX,
    z: lineZ,
    interactRadius: 2.9,
  });

  // --- Conveyor Belt Segment connecting Thawer -> Processor (X = -4.15 to -0.65, Z = -4.5) ---
  const beltStartX = -4.05;
  const beltEndX = -0.75;
  const beltLen = beltEndX - beltStartX;
  const beltMidX = (beltStartX + beltEndX) / 2;
  const beltTopY = 0.56;

  // Support legs
  const legGeo = track(new THREE.BoxGeometry(0.18, 0.44, 0.92));
  for (const lx of [beltStartX + 0.4, beltMidX, beltEndX - 0.4]) {
    const leg = new THREE.Mesh(legGeo, steelDarkMat);
    leg.position.set(lx, 0.22, lineZ);
    leg.castShadow = true;
    scene.add(leg);
  }

  // Dual steel side rails
  const railGeo = track(new THREE.BoxGeometry(beltLen + 0.1, 0.22, 0.12));
  for (const rz of [lineZ - 0.48, lineZ + 0.48]) {
    const rail = new THREE.Mesh(railGeo, steelMidMat);
    rail.position.set(beltMidX, beltTopY - 0.04, rz);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }

  // Dark moving rubber belt surface
  const beltTrackTexture = track(createBeltTrackTexture());
  const beltBedMat = track(
    new THREE.MeshStandardMaterial({
      map: beltTrackTexture,
      roughness: 0.78,
      metalness: 0.12,
    }),
  );
  const beltBed = new THREE.Mesh(track(new THREE.BoxGeometry(beltLen, 0.12, 0.84)), beltBedMat);
  beltBed.position.set(beltMidX, beltTopY - 0.06, lineZ);
  beltBed.receiveShadow = true;
  scene.add(beltBed);
  addContactShadow(beltMidX, lineZ, beltLen + 0.6, 1.5);

  // Fixed pool of 3 cycling cargo cubes (NO dynamic mesh creation!)
  const beltCargo: BeltCargoItem3D[] = [];
  const cargoColors = [0x7dd3fc, 0x22d3ee, 0xfbbf24];
  const cargoGeo = track(new THREE.BoxGeometry(0.38, 0.32, 0.38));
  for (let i = 0; i < 3; i++) {
    const cMat = track(
      new THREE.MeshStandardMaterial({
        color: cargoColors[i],
        emissive: new THREE.Color(cargoColors[i]),
        emissiveIntensity: 0.32,
        roughness: 0.35,
        metalness: 0.25,
      }),
    );
    const mesh = new THREE.Mesh(cargoGeo, cMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const progress = i / 3;
    mesh.position.set(THREE.MathUtils.lerp(beltStartX, beltEndX, progress), beltTopY + 0.16, lineZ);
    scene.add(mesh);
    beltCargo.push({ mesh, progress });
  }

  colliders.push({
    id: 'conveyor_belt',
    minX: beltStartX - 0.1,
    maxX: beltEndX + 0.1,
    minZ: lineZ - 0.58,
    maxZ: lineZ + 0.58,
    blocksBullets: false, // Low belt lets bullets fly over
  });

  // =========================================================================
  // 5. Shooting Range (假人靶 2 個 + 地面射線標線) at right half X in [5..13]
  // =========================================================================
  const lineMat = track(
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.45, depthWrite: false }),
  );
  const firingLine = new THREE.Mesh(track(new THREE.PlaneGeometry(0.14, 10.5)), lineMat);
  firingLine.rotation.x = -Math.PI / 2;
  firingLine.position.set(5.4, 0.006, -0.5);
  scene.add(firingLine);

  const createDummy = (id: string, x: number, z: number) => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const baseDisc = new THREE.Mesh(track(new THREE.CylinderGeometry(0.55, 0.62, 0.14, 14)), steelDarkMat);
    baseDisc.position.y = 0.07;
    baseDisc.castShadow = true;
    baseDisc.receiveShadow = true;
    group.add(baseDisc);

    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.1, 0.12, 0.72, 10)), steelMidMat);
    post.position.y = 0.44;
    post.castShadow = true;
    group.add(post);

    const torsoMat = track(
      new THREE.MeshStandardMaterial({ color: 0xb93848, roughness: 0.55, metalness: 0.15 }),
    );
    const torso = new THREE.Mesh(track(new THREE.CylinderGeometry(0.36, 0.34, 0.92, 14)), torsoMat);
    torso.position.y = 1.18;
    torso.castShadow = true;
    torso.receiveShadow = true;
    group.add(torso);

    // Bullseye chest band
    const bandMat = track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 }));
    const band = new THREE.Mesh(track(new THREE.CylinderGeometry(0.375, 0.375, 0.22, 14)), bandMat);
    band.position.y = 1.24;
    group.add(band);

    const headMat = track(
      new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.5, metalness: 0.1 }),
    );
    const head = new THREE.Mesh(track(new THREE.SphereGeometry(0.28, 14, 12)), headMat);
    head.position.y = 1.92;
    head.castShadow = true;
    group.add(head);

    scene.add(group);
    addContactShadow(x, z, 1.5, 1.5);
    colliders.push({
      id,
      minX: x - 0.58,
      maxX: x + 0.58,
      minZ: z - 0.58,
      maxZ: z + 0.58,
      blocksBullets: false, // Handled by dedicated circle-ray target hit detection
    });

    dummies.push({
      id,
      group,
      hitMeshes: [torsoMat, bandMat, headMat],
      x,
      z,
      radius: 0.55,
      hitFlashSec: 0,
      wobbleVel: 0,
      wobbleAngle: 0,
      wobbleAxisX: 0,
      wobbleAxisZ: 1,
      totalHits: 0,
    });
  };

  createDummy('dummy_1', 10.2, -3.4);
  createDummy('dummy_2', 10.8, 0.6);

  // =========================================================================
  // 6. Environment Props (貨櫃 2 個 + 油桶 5 個 + 牆邊管線 — 低飽和冷色 + 局部暖色)
  // =========================================================================
  const addContainer = (
    id: string,
    cx: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.MeshStandardMaterial,
    rotY = 0,
  ) => {
    const cg = new THREE.Group();
    cg.position.set(cx, 0, cz);
    cg.rotation.y = rotY;
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    cg.add(body);

    // Corrugated steel side ribs
    const ribCount = Math.max(3, Math.floor(w / 0.65));
    const cRibGeo = track(new THREE.BoxGeometry(0.1, h - 0.25, d + 0.08));
    for (let i = 0; i < ribCount; i++) {
      const rx = -w / 2 + 0.45 + (i / Math.max(1, ribCount - 1)) * (w - 0.9);
      const rMesh = new THREE.Mesh(cRibGeo, steelDarkMat);
      rMesh.position.set(rx, h / 2, 0);
      cg.add(rMesh);
    }

    // Subtle warm hazard corner accent
    const badge = new THREE.Mesh(track(new THREE.BoxGeometry(0.65, 0.22, d + 0.1)), warmAccentMat);
    badge.position.set(w / 2 - 0.6, h - 0.36, 0);
    cg.add(badge);

    scene.add(cg);
    addContactShadow(cx, cz, w + 0.9, d + 0.9);
    colliders.push({
      id,
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      blocksBullets: true,
    });
  };

  addContainer('container_1', -11.0, -5.6, 3.8, 2.05, 1.9, coldBlueMat);
  addContainer('container_2', -10.8, 5.9, 4.2, 2.05, 1.95, slateOliveMat);

  // Oil / Coolant Drums (5 drums clustered near walls & containers)
  const drumGeo = track(new THREE.CylinderGeometry(0.36, 0.36, 1.02, 14));
  const drumRimGeo = track(new THREE.CylinderGeometry(0.39, 0.39, 0.07, 14));
  const drumSpecs: Array<[string, number, number, THREE.MeshStandardMaterial]> = [
    ['drum_1', -8.3, -6.2, warmAccentMat],
    ['drum_2', -7.5, -6.5, steelMidMat],
    ['drum_3', -8.2, 6.2, coldBlueMat],
    ['drum_4', 2.4, -7.2, warmAccentMat],
    ['drum_5', 12.2, -6.6, steelMidMat],
  ];
  for (const [id, dx, dz, dMat] of drumSpecs) {
    const dg = new THREE.Group();
    dg.position.set(dx, 0, dz);
    const body = new THREE.Mesh(drumGeo, dMat);
    body.position.y = 0.51;
    body.castShadow = true;
    body.receiveShadow = true;
    dg.add(body);
    for (const ry of [0.16, 0.52, 0.88]) {
      const rim = new THREE.Mesh(drumRimGeo, steelDarkMat);
      rim.position.y = ry;
      dg.add(rim);
    }
    scene.add(dg);
    addContactShadow(dx, dz, 1.05, 1.05);
    colliders.push({
      id,
      minX: dx - 0.4,
      maxX: dx + 0.4,
      minZ: dz - 0.4,
      maxZ: dz + 0.4,
      blocksBullets: true,
    });
  }

  // Wall-mounted industrial pipes along North & West bunker walls
  const northPipe1 = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.14, 24, 10)), pipeMat);
  northPipe1.rotation.z = Math.PI / 2;
  northPipe1.position.set(-1.0, 2.25, -halfD + 0.24);
  northPipe1.castShadow = true;
  scene.add(northPipe1);

  const northPipe2 = new THREE.Mesh(track(new THREE.CylinderGeometry(0.1, 0.1, 22, 10)), warmAccentMat);
  northPipe2.rotation.z = Math.PI / 2;
  northPipe2.position.set(-2.0, 1.75, -halfD + 0.22);
  scene.add(northPipe2);

  const westPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.14, 15, 10)), pipeMat);
  westPipe.rotation.x = Math.PI / 2;
  westPipe.position.set(-halfW + 0.24, 2.15, 0);
  scene.add(westPipe);

  // =========================================================================
  // 7. Buildable Floor Grid Overlay (Hidden by default; toggle via G key or Build button)
  // =========================================================================
  const gridOverlay = new THREE.Group();
  gridOverlay.visible = cfg.showGridDefault;
  const gridLinesGeo = track(new THREE.BufferGeometry());
  const gridVerts: number[] = [];
  const gridY = 0.014;
  for (let gx = -halfW; gx <= halfW; gx += 1) {
    gridVerts.push(gx, gridY, -halfD, gx, gridY, halfD);
  }
  for (let gz = -halfD; gz <= halfD; gz += 1) {
    gridVerts.push(-halfW, gridY, gz, halfW, gridY, gz);
  }
  gridLinesGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
  const gridLinesMat = track(
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32 }),
  );
  gridOverlay.add(new THREE.LineSegments(gridLinesGeo, gridLinesMat));

  // Highlight Furnace warm zone square in build grid mode
  const zoneGeo = track(new THREE.EdgesGeometry(new THREE.PlaneGeometry(8, 8)));
  const zoneMat = track(new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.65 }));
  const zoneRect = new THREE.LineSegments(zoneGeo, zoneMat);
  zoneRect.rotation.x = -Math.PI / 2;
  zoneRect.position.set(fX, gridY + 0.004, fZ);
  gridOverlay.add(zoneRect);
  scene.add(gridOverlay);

  // =========================================================================
  // 8. Sparse Drifting Snow Particles (Toggleable via Parameter Table)
  // =========================================================================
  const snowCount = Math.max(20, Math.min(300, cfg.snowCount));
  const snowPositions = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * roomW;
    snowPositions[i * 3 + 1] = Math.random() * 8.5 + 0.3;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * roomD;
  }
  const snowGeo = track(new THREE.BufferGeometry());
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowMat = track(
    new THREE.PointsMaterial({
      color: 0xdbeeff,
      size: 0.14,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  );
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.visible = cfg.snowEnabled;
  scene.add(snowPoints);

  return {
    bounds,
    colliders,
    interactables,
    dummies,
    beltCargo,
    beltPath: { startX: beltStartX, endX: beltEndX, z: lineZ, y: beltTopY + 0.16 },
    beltTrackTexture,
    furnaceLight,
    furnaceFireMat,
    furnaceGlowMesh,
    processorPressHead,
    thawerLedMat,
    processorLedMat,
    gridOverlay,
    dirLight,
    snowPoints,
    snowPositions,
    disposables,
  };
}
