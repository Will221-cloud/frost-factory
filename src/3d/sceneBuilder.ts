import * as THREE from 'three';
import { SnowTrainConfig } from './config.ts';

/** Simple 2D AABB on the XZ ground plane (Y-Up world, no external physics engine) */
export interface BoxColliderXZ {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocksBullets: boolean;
}

export type LootItemKind = 'melt' | 'fuel' | 'ammo';

export interface LootCrate3D {
  id: string;
  label: string;
  x: number;
  z: number;
  interactRadius: number;
  items: LootItemKind[];
  initialCount: number;
  group: THREE.Group;
  lidMesh: THREE.Mesh;
  beaconMat: THREE.MeshStandardMaterial;
  opened: boolean;
}

export interface IceBeast3D {
  id: string;
  name: string;
  group: THREE.Group;
  shellMeshes: THREE.Mesh[];
  shellMats: THREE.MeshStandardMaterial[];
  weakspotMesh: THREE.Mesh;
  weakspotMat: THREE.MeshStandardMaterial;
  weakspotGlowLight: THREE.PointLight;
  eyeMat: THREE.MeshStandardMaterial;
  spawnX: number;
  spawnZ: number;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  hp: number;
  maxHp: number;
  state: 'dormant' | 'alerted' | 'dead';
  hitFlashSec: number;
  attackCooldown: number;
  animPhase: number;
}

export interface BuiltSnowTrainWorld {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  poolCenter: { x: number; z: number };
  boardingPoint: { x: number; z: number; radius: number };
  colliders: BoxColliderXZ[];
  crates: LootCrate3D[];
  beasts: IceBeast3D[];
  // Lighting refs for live config & flicker
  hemiLight: THREE.HemisphereLight;
  dirLight: THREE.DirectionalLight;
  trainLights: THREE.PointLight[];
  trainHeadlight: THREE.SpotLight;
  poolGlowMesh: THREE.Mesh;
  poolRingMesh: THREE.Mesh;
  // Ice roadblock ahead of train (melts on launch)
  iceBarrierGroup: THREE.Group;
  iceBarrierMats: THREE.MeshStandardMaterial[];
  // Train root for slight launch rumble/advance
  trainGroup: THREE.Group;
  // Snow particles
  snowPoints: THREE.Points;
  snowPositions: Float32Array;
  disposables: Array<{ dispose: () => void }>;
}

/** Generate a tactile dark-frost snowy station ground texture that catches SpotLight & warm orange glow cleanly */
function createSnowStationFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Cold packed snow & frost base (mid-bright enough for SpotLight to illuminate clearly, dark under low ambient)
  ctx.fillStyle = '#6c8096';
  ctx.fillRect(0, 0, size, size);

  // Broad wind-swept snowdrifts
  for (let i = 0; i < 28; i++) {
    const cx = ((i * 197 + 41) % size);
    const cy = ((i * 311 + 83) % size);
    const rx = 65 + (i % 5) * 22;
    const ry = 22 + (i % 4) * 10;
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    if (i % 2 === 0) {
      grad.addColorStop(0, 'rgba(182, 206, 228, 0.24)');
      grad.addColorStop(1, 'rgba(182, 206, 228, 0)');
    } else {
      grad.addColorStop(0, 'rgba(34, 48, 66, 0.22)');
      grad.addColorStop(1, 'rgba(34, 48, 66, 0)');
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle frozen concrete yard seam lines + granular snow crunch
  ctx.strokeStyle = 'rgba(26, 38, 54, 0.22)';
  ctx.lineWidth = 2;
  for (let g = 0; g < size; g += 128) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(size, g);
    ctx.stroke();
  }

  for (let i = 0; i < 900; i++) {
    const sx = (i * 173 + 29) % size;
    const sy = (i * 257 + 71) % size;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(220, 238, 255, 0.14)' : 'rgba(20, 32, 46, 0.12)';
    ctx.fillRect(sx, sy, 2 + (i % 4), 2 + (i % 3));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Soft radial warm orange light-pool glow texture on snow */
function createWarmPoolGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 178, 86, 0.42)');
  grad.addColorStop(0.55, 'rgba(249, 115, 22, 0.22)');
  grad.addColorStop(0.88, 'rgba(234, 88, 12, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build the complete Snow Train Station world (pure procedural Three.js geometry, Y-Up, seated at Y=0) */
export function buildSnowTrainWorld(scene: THREE.Scene, cfg: SnowTrainConfig): BuiltSnowTrainWorld {
  const disposables: Array<{ dispose: () => void }> = [];
  const colliders: BoxColliderXZ[] = [];
  const crates: LootCrate3D[] = [];
  const beasts: IceBeast3D[] = [];
  const trainLights: THREE.PointLight[] = [];
  const iceBarrierMats: THREE.MeshStandardMaterial[] = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  // Yard playable bounds: X in [-24, 22], Z in [-10, 21]
  const bounds = { minX: -23.5, maxX: 21.5, minZ: -9.5, maxZ: 20.5 };
  const trackZ = -4.6;
  const poolCenter = { x: -2.6, z: -0.6 };
  const boardingPoint = { x: -3.2, z: -0.8, radius: 4.8 };

  // Deep polar night void + heavy atmospheric fog outside the warm light pool
  scene.background = new THREE.Color(0x03060c);
  scene.fog = new THREE.FogExp2(0x040811, cfg.fogDensity);

  // =========================================================================
  // 1. Atmosphere Lighting (Low cold ambient + single directional shadow light)
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0x5a7fa6, 0x0b121d, cfg.ambientIntensity);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0x8bb6e6, cfg.dirLightIntensity);
  dirLight.position.set(16, 26, 14);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 75;
  dirLight.shadow.camera.left = -28;
  dirLight.shadow.camera.right = 28;
  dirLight.shadow.camera.top = 24;
  dirLight.shadow.camera.bottom = -24;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  // =========================================================================
  // 2. Snowy Station Ground + Extending Railroad Tracks
  // =========================================================================
  const floorTex = track(createSnowStationFloorTexture());
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const floorMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(76, 66)), floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0, 4);
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  // Shared procedural materials
  const steelDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x1e2936, roughness: 0.62, metalness: 0.62 }));
  const steelHullMat = track(new THREE.MeshStandardMaterial({ color: 0x2d3b4d, roughness: 0.52, metalness: 0.52 }));
  const trainAccentMat = track(new THREE.MeshStandardMaterial({ color: 0x9c4221, roughness: 0.54, metalness: 0.34 }));
  const concreteMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.88, metalness: 0.1 }));
  const sleeperMat = track(new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.92, metalness: 0.08 }));
  const railMat = track(new THREE.MeshStandardMaterial({ color: 0x6b7f95, roughness: 0.36, metalness: 0.82 }));
  const snowBankMat = track(new THREE.MeshStandardMaterial({ color: 0x7e95ad, roughness: 0.94, metalness: 0.02 }));
  const warmWindowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffd280,
      emissive: new THREE.Color(0xff8a24),
      emissiveIntensity: 2.8,
      roughness: 0.25,
    }),
  );
  const headlampMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff5d6,
      emissive: new THREE.Color(0xffc966),
      emissiveIntensity: 3.4,
      roughness: 0.2,
    }),
  );

  // Railroad ballast strip + extending steel rails + sleepers from X = -36 to +36
  const ballast = new THREE.Mesh(track(new THREE.BoxGeometry(74, 0.08, 3.6)), concreteMat);
  ballast.position.set(0, 0.04, trackZ);
  ballast.receiveShadow = true;
  scene.add(ballast);

  const railGeo = track(new THREE.BoxGeometry(74, 0.14, 0.12));
  for (const rz of [trackZ - 0.88, trackZ + 0.88]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(0, 0.15, rz);
    rail.receiveShadow = true;
    scene.add(rail);
  }

  const sleeperGeo = track(new THREE.BoxGeometry(0.28, 0.09, 2.55));
  for (let sx = -34; sx <= 34; sx += 1.25) {
    const tie = new THREE.Mesh(sleeperGeo, sleeperMat);
    tie.position.set(sx, 0.085, trackZ);
    tie.receiveShadow = true;
    scene.add(tie);
  }

  // Station boarding concrete platform apron along +Z side of train
  const platform = new THREE.Mesh(track(new THREE.BoxGeometry(20, 0.22, 2.6)), concreteMat);
  platform.position.set(-4.5, 0.11, trackZ + 3.2);
  platform.receiveShadow = true;
  scene.add(platform);

  // Yellow safety edge stripe on platform
  const stripeMat = track(new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.75 }));
  const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(19.6, 0.02, 0.16)), stripeMat);
  stripe.position.set(-4.5, 0.225, trackZ + 4.35);
  scene.add(stripe);

  // =========================================================================
  // 3. Pure Geometric Snow Train (Locomotive + 2 Cars — Boxes & Cylinders)
  // =========================================================================
  const trainGroup = new THREE.Group();
  scene.add(trainGroup);

  const wheelGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 12));
  const addWheels = (parent: THREE.Group, xs: number[]) => {
    for (const wx of xs) {
      for (const wz of [-0.95, 0.95]) {
        const w = new THREE.Mesh(wheelGeo, steelDarkMat);
        w.rotation.x = Math.PI / 2;
        w.position.set(wx, 0.46, wz);
        w.castShadow = true;
        parent.add(w);
      }
    }
  };

  // --- Locomotive (車頭) at X = +1.8, Z = trackZ, facing +X ---
  const loco = new THREE.Group();
  loco.position.set(1.8, 0, trackZ);

  // Heavy underframe chassis
  const locoFrame = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, 0.56, 2.6)), steelDarkMat);
  locoFrame.position.set(0, 0.84, 0);
  locoFrame.castShadow = true;
  locoFrame.receiveShadow = true;
  loco.add(locoFrame);

  // Cylindrical armored boiler barrel extending toward +X
  const boiler = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.0, 4.2, 14)), steelHullMat);
  boiler.rotation.z = Math.PI / 2;
  boiler.position.set(0.75, 2.05, 0);
  boiler.castShadow = true;
  boiler.receiveShadow = true;
  loco.add(boiler);

  // Boiler brass/rust structural bands
  const bandGeo = track(new THREE.CylinderGeometry(1.03, 1.03, 0.16, 14));
  for (const bx of [-0.6, 0.7, 2.0]) {
    const band = new THREE.Mesh(bandGeo, trainAccentMat);
    band.rotation.z = Math.PI / 2;
    band.position.set(bx, 2.05, 0);
    loco.add(band);
  }

  // Tall smokestack cylinder
  const stack = new THREE.Mesh(track(new THREE.CylinderGeometry(0.36, 0.28, 1.25, 12)), steelDarkMat);
  stack.position.set(1.9, 3.25, 0);
  stack.castShadow = true;
  loco.add(stack);

  const stackRim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.44, 0.36, 0.18, 12)), trainAccentMat);
  stackRim.position.set(1.9, 3.88, 0);
  loco.add(stackRim);

  // Engineer Cab (rear of locomotive) with glowing warm orange windows
  const cab = new THREE.Mesh(track(new THREE.BoxGeometry(2.35, 2.35, 2.75)), steelHullMat);
  cab.position.set(-2.05, 2.28, 0);
  cab.castShadow = true;
  cab.receiveShadow = true;
  loco.add(cab);

  const cabRoof = new THREE.Mesh(track(new THREE.BoxGeometry(2.65, 0.22, 2.95)), trainAccentMat);
  cabRoof.position.set(-2.05, 3.55, 0);
  cabRoof.castShadow = true;
  loco.add(cabRoof);

  // Warm glowing cab side windows (+Z & -Z) + front furnace glow grate
  const cabWinZ = new THREE.Mesh(track(new THREE.BoxGeometry(1.25, 0.75, 0.08)), warmWindowMat);
  cabWinZ.position.set(-2.0, 2.55, 1.38);
  loco.add(cabWinZ);

  const cabWinBack = cabWinZ.clone();
  cabWinBack.position.z = -1.38;
  loco.add(cabWinBack);

  const fireboxGlow = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.48, 0.1)), warmWindowMat);
  fireboxGlow.position.set(-0.2, 1.35, 1.32);
  loco.add(fireboxGlow);

  // Heavy angled snowplow cowcatcher at front (+X)
  const plow = new THREE.Mesh(track(new THREE.ConeGeometry(1.48, 1.85, 4)), trainAccentMat);
  plow.rotation.z = -Math.PI / 2;
  plow.rotation.x = Math.PI / 4;
  plow.position.set(3.95, 1.05, 0);
  plow.castShadow = true;
  loco.add(plow);

  // Bright front locomotive headlight cylinder
  const lampHousing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.36, 0.45, 12)), steelDarkMat);
  lampHousing.rotation.z = Math.PI / 2;
  lampHousing.position.set(2.95, 2.22, 0);
  loco.add(lampHousing);

  const lampLens = new THREE.Mesh(track(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 12)), headlampMat);
  lampLens.rotation.z = Math.PI / 2;
  lampLens.position.set(3.18, 2.22, 0);
  loco.add(lampLens);

  addWheels(loco, [-2.4, -1.1, 0.4, 1.8]);
  trainGroup.add(loco);

  // --- Car 1 (車廂 1 — 暖光補給與登車車廂) at X = -5.6, Z = trackZ ---
  const buildCar = (cx: number, isBoardingCar: boolean) => {
    const car = new THREE.Group();
    car.position.set(cx, 0, trackZ);

    const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(6.4, 0.48, 2.55)), steelDarkMat);
    chassis.position.set(0, 0.8, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    car.add(chassis);

    const body = new THREE.Mesh(track(new THREE.BoxGeometry(6.2, 2.05, 2.65)), steelHullMat);
    body.position.set(0, 2.05, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    car.add(body);

    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(6.35, 0.24, 2.82)), trainAccentMat);
    roof.position.set(0, 3.18, 0);
    roof.castShadow = true;
    car.add(roof);

    // Roof vent cylinders
    const ventGeo = track(new THREE.CylinderGeometry(0.24, 0.28, 0.34, 10));
    for (const vx of [-1.8, 1.8]) {
      const vent = new THREE.Mesh(ventGeo, steelDarkMat);
      vent.position.set(vx, 3.45, 0);
      car.add(vent);
    }

    // Warm orange windows along +Z side
    for (const wx of [-1.9, 0, 1.9]) {
      const win = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.68, 0.08)), warmWindowMat);
      win.position.set(wx, 2.28, 1.33);
      car.add(win);
    }

    // Boarding doorway glow on Car 1 (+Z side facing player!)
    if (isBoardingCar) {
      const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.32, 1.65, 0.14)), steelDarkMat);
      doorFrame.position.set(1.2, 1.72, 1.34);
      car.add(doorFrame);
      const doorLight = new THREE.Mesh(track(new THREE.BoxGeometry(1.0, 1.4, 0.08)), warmWindowMat);
      doorLight.position.set(1.2, 1.72, 1.39);
      car.add(doorLight);
    }

    // Coupling cylinder linking to next car
    const coupler = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.18, 1.15, 8)), steelDarkMat);
    coupler.rotation.z = Math.PI / 2;
    coupler.position.set(3.55, 0.9, 0);
    car.add(coupler);

    addWheels(car, [-2.2, -1.2, 1.2, 2.2]);
    trainGroup.add(car);
  };

  buildCar(-5.6, true);
  buildCar(-12.9, false);

  // Train solid collider (blocks player & bullets)
  colliders.push({
    id: 'snow_train',
    minX: -16.4,
    maxX: 6.4,
    minZ: trackZ - 1.55,
    maxZ: trackZ + 1.55,
    blocksBullets: true,
  });

  // =========================================================================
  // 4. Warm Orange Light Pool (安全島) + Train Headlight
  // =========================================================================
  const lightPositions: Array<[number, number, number]> = [
    [0.6, 3.6, trackZ + 2.4],
    [-5.8, 3.6, trackZ + 2.4],
  ];
  for (const [lx, ly, lz] of lightPositions) {
    const pt = new THREE.PointLight(0xff8c33, cfg.lightIntensity, cfg.lightPoolRadius * 1.9, 1.5);
    pt.position.set(lx, ly, lz);
    pt.castShadow = false; // single dirLight owns shadow map for crisp 60 FPS
    scene.add(pt);
    trainLights.push(pt);
  }

  // Forward locomotive SpotLight illuminating the Ice-Sealed Roadblock ahead!
  const trainHeadlight = new THREE.SpotLight(0xffb85c, 85, 22, Math.PI / 5, 0.55, 1.4);
  trainHeadlight.position.set(5.1, 2.25, trackZ);
  trainHeadlight.target.position.set(13.5, 0.5, trackZ);
  trainHeadlight.castShadow = false;
  scene.add(trainHeadlight);
  scene.add(trainHeadlight.target);

  // Soft warm orange safe-pool ground disc + subtle boundary ring on snow
  const poolGlowTex = track(createWarmPoolGlowTexture());
  const poolGlowMat = track(
    new THREE.MeshBasicMaterial({
      map: poolGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.78,
    }),
  );
  const poolGlowMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), poolGlowMat);
  poolGlowMesh.rotation.x = -Math.PI / 2;
  poolGlowMesh.position.set(poolCenter.x, 0.015, poolCenter.z);
  poolGlowMesh.scale.set(cfg.lightPoolRadius * 2.15, cfg.lightPoolRadius * 2.15, 1);
  scene.add(poolGlowMesh);

  const poolRingGeo = track(new THREE.RingGeometry(0.975, 1.0, 64));
  const poolRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffa040,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const poolRingMesh = new THREE.Mesh(poolRingGeo, poolRingMat);
  poolRingMesh.rotation.x = -Math.PI / 2;
  poolRingMesh.position.set(poolCenter.x, 0.02, poolCenter.z);
  poolRingMesh.scale.set(cfg.lightPoolRadius, cfg.lightPoolRadius, 1);
  scene.add(poolRingMesh);

  // =========================================================================
  // 5. Ice-Sealed Roadblock Ahead on Track (前方冰封路障) at X = +11.2, Z = trackZ
  // =========================================================================
  const iceBarrierGroup = new THREE.Group();
  iceBarrierGroup.position.set(11.2, 0, trackZ);

  const iceCrystalMat1 = track(
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.15,
    }),
  );
  const iceCrystalMat2 = track(
    new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.32,
      roughness: 0.18,
      metalness: 0.2,
    }),
  );
  iceBarrierMats.push(iceCrystalMat1, iceCrystalMat2);

  const shardSpecs: Array<[number, number, number, number, number, number, number]> = [
    [0, 1.6, 0, 1.4, 3.6, 0.12, -0.18],
    [-1.1, 1.2, 0.9, 1.0, 2.7, 0.24, 0.22],
    [0.9, 1.35, -0.85, 1.1, 3.0, -0.2, 0.15],
    [-0.4, 0.95, -1.35, 0.95, 2.2, -0.28, -0.24],
    [1.35, 1.05, 1.05, 0.9, 2.4, 0.18, -0.26],
    [-1.5, 0.8, -0.25, 0.85, 1.9, -0.12, 0.3],
  ];
  for (let i = 0; i < shardSpecs.length; i++) {
    const [sx, sy, sz, rad, h, rx, rz] = shardSpecs[i];
    const cone = new THREE.Mesh(
      track(new THREE.ConeGeometry(rad, h, 5)),
      i % 2 === 0 ? iceCrystalMat1 : iceCrystalMat2,
    );
    cone.position.set(sx, sy, sz);
    cone.rotation.set(rx, i * 0.8, rz);
    cone.castShadow = true;
    cone.receiveShadow = true;
    iceBarrierGroup.add(cone);
  }
  scene.add(iceBarrierGroup);

  colliders.push({
    id: 'ice_roadblock',
    minX: 9.2,
    maxX: 13.4,
    minZ: trackZ - 2.3,
    maxZ: trackZ + 2.3,
    blocksBullets: true,
  });

  // =========================================================================
  // 6. Dark Station Props & Snow Obstacles (Pure Geometry Cover)
  // =========================================================================
  const addCoverContainer = (id: string, cx: number, cz: number, w: number, h: number, d: number, tint = 0x263547) => {
    const mat = track(new THREE.MeshStandardMaterial({ color: tint, roughness: 0.72, metalness: 0.38 }));
    const box = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);
    box.position.set(cx, h / 2, cz);
    box.castShadow = true;
    box.receiveShadow = true;
    scene.add(box);

    // Snow cap on roof
    const cap = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08)), snowBankMat);
    cap.position.set(cx, h + 0.07, cz);
    cap.receiveShadow = true;
    scene.add(cap);

    colliders.push({
      id,
      minX: cx - w / 2 - 0.1,
      maxX: cx + w / 2 + 0.1,
      minZ: cz - d / 2 - 0.1,
      maxZ: cz + d / 2 + 0.1,
      blocksBullets: true,
    });
  };

  addCoverContainer('shelter_west', -16.2, 8.8, 4.4, 2.2, 2.2, 0x27384a);
  addCoverContainer('shelter_south', -2.2, 13.4, 4.8, 2.1, 2.1, 0x2c3c4c);
  addCoverContainer('shelter_east', 15.6, 8.6, 2.3, 2.2, 4.6, 0x2a3746);

  // Low snowbanks / frost boulders around yard perimeter
  const addSnowDrift = (cx: number, cz: number, w: number, h: number, d: number) => {
    const drift = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), snowBankMat);
    drift.position.set(cx, h / 2, cz);
    drift.castShadow = true;
    drift.receiveShadow = true;
    scene.add(drift);
    colliders.push({
      id: `drift_${cx}_${cz}`,
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      blocksBullets: false,
    });
  };
  addSnowDrift(-11.5, 2.2, 2.4, 0.85, 1.5);
  addSnowDrift(6.2, 14.2, 2.8, 0.9, 1.6);
  addSnowDrift(17.2, 1.8, 2.2, 1.1, 2.4);

  // Unlit dark station lampposts (pure cylinder silhouettes in the snow)
  const poleGeo = track(new THREE.CylinderGeometry(0.09, 0.12, 4.2, 8));
  for (const [px, pz] of [[-12, 5.4], [8.5, 4.2], [-4.5, 16.2], [11.5, 15.8]]) {
    const pole = new THREE.Mesh(poleGeo, steelDarkMat);
    pole.position.set(px, 2.1, pz);
    pole.castShadow = true;
    scene.add(pole);
  }

  // =========================================================================
  // 7. Eight Loot Crates (8 個貨箱: 必出 融軌材料×4、燃料×3、彈藥若干)
  // =========================================================================
  const crateSpecs: Array<{ id: string; label: string; x: number; z: number; items: LootItemKind[] }> = [
    { id: 'crate_1', label: '西側補給箱', x: -11.4, z: 6.2, items: ['melt', 'ammo'] },
    { id: 'crate_2', label: '月台東貨箱', x: 7.4, z: 5.2, items: ['melt'] },
    { id: 'crate_3', label: '南站台油箱', x: -2.2, z: 9.8, items: ['fuel', 'ammo'] },
    { id: 'crate_4', label: '路障前物資箱', x: 12.6, z: 2.8, items: ['fuel'] },
    { id: 'crate_5', label: '西南深雪軍箱', x: -14.2, z: 13.8, items: ['melt', 'ammo'] },
    { id: 'crate_6', label: '東南深雪貨箱', x: 11.4, z: 13.6, items: ['melt'] },
    { id: 'crate_7', label: '遠南燃料箱', x: 1.8, z: 16.6, items: ['fuel', 'ammo'] },
    { id: 'crate_8', label: '西側軌旁彈藥箱', x: -16.8, z: 3.4, items: ['ammo'] },
  ];

  const crateBodyMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4f66, roughness: 0.65, metalness: 0.35 }));
  const crateTrimMat = track(new THREE.MeshStandardMaterial({ color: 0x1c2734, roughness: 0.58, metalness: 0.55 }));

  for (const spec of crateSpecs) {
    const cg = new THREE.Group();
    cg.position.set(spec.x, 0, spec.z);

    const body = new THREE.Mesh(track(new THREE.BoxGeometry(1.18, 0.72, 0.92)), crateBodyMat);
    body.position.y = 0.36;
    body.castShadow = true;
    body.receiveShadow = true;
    cg.add(body);

    const lid = new THREE.Mesh(track(new THREE.BoxGeometry(1.24, 0.16, 0.98)), crateTrimMat);
    lid.position.set(0, 0.78, 0);
    lid.castShadow = true;
    cg.add(lid);

    // Subtle emissive latch indicator (amber for melt/fuel, cyan for ammo — catches eye in flashlight!)
    const hasMelt = spec.items.includes('melt');
    const beaconColor = hasMelt ? 0x38bdf8 : spec.items.includes('fuel') ? 0xf59e0b : 0x94a3b8;
    const beaconMat = track(
      new THREE.MeshStandardMaterial({
        color: beaconColor,
        emissive: new THREE.Color(beaconColor),
        emissiveIntensity: 1.35,
        roughness: 0.3,
      }),
    );
    const latch = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.14, 0.08)), beaconMat);
    latch.position.set(0, 0.62, 0.48);
    cg.add(latch);

    // Top frost trim
    const frostStrip = new THREE.Mesh(track(new THREE.BoxGeometry(0.85, 0.06, 0.16)), beaconMat);
    frostStrip.position.set(0, 0.88, 0);
    cg.add(frostStrip);

    scene.add(cg);

    colliders.push({
      id: spec.id,
      minX: spec.x - 0.65,
      maxX: spec.x + 0.65,
      minZ: spec.z - 0.52,
      maxZ: spec.z + 0.52,
      blocksBullets: false,
    });

    crates.push({
      id: spec.id,
      label: spec.label,
      x: spec.x,
      z: spec.z,
      interactRadius: 2.35,
      items: [...spec.items],
      initialCount: spec.items.length,
      group: cg,
      lidMesh: lid,
      beaconMat,
      opened: false,
    });
  }

  // =========================================================================
  // 8. Two Frozen Ice Beasts (2 隻冰封異獸: 冰晶外殼彈開 + 獨立外露紅色熱核 hitbox)
  // =========================================================================
  const beastSpecs = [
    { id: 'beast_west', name: '冰封異獸·甲', x: -9.8, z: 11.4, yaw: 0.45 },
    { id: 'beast_east', name: '冰封異獸·乙', x: 8.6, z: 10.6, yaw: -0.55 },
  ];

  for (const bs of beastSpecs) {
    const bg = new THREE.Group();
    bg.position.set(bs.x, 0, bs.z);
    bg.rotation.y = bs.yaw;

    const shellMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x67b8de,
        emissive: new THREE.Color(0x0b3552),
        emissiveIntensity: 0.45,
        roughness: 0.28,
        metalness: 0.25,
      }),
    );
    const carapaceMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x2f5370,
        emissive: new THREE.Color(0x071d2e),
        emissiveIntensity: 0.35,
        roughness: 0.42,
        metalness: 0.35,
      }),
    );
    const eyeMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 0.9,
        roughness: 0.2,
      }),
    );
    const weakspotMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xff3b47,
        emissive: new THREE.Color(0xff1e2d),
        emissiveIntensity: 1.4,
        roughness: 0.22,
        metalness: 0.1,
      }),
    );

    const shellMeshes: THREE.Mesh[] = [];
    const registerShell = (mesh: THREE.Mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { beastId: bs.id, hitPart: 'shell' };
      bg.add(mesh);
      shellMeshes.push(mesh);
    };

    // Armored lower torso & front ice-shield carapace (facing local +Z)
    const torso = new THREE.Mesh(track(new THREE.BoxGeometry(1.42, 0.86, 1.56)), carapaceMat);
    torso.position.set(0, 0.62, 0.08);
    registerShell(torso);

    // Thick frontal ice prow shield (deflects head-on shots!)
    const frontShield = new THREE.Mesh(track(new THREE.BoxGeometry(1.52, 1.05, 0.46)), shellMat);
    frontShield.position.set(0, 0.72, 0.84);
    registerShell(frontShield);

    // Four crystal legs seated at Y = 0
    const legGeo = track(new THREE.BoxGeometry(0.32, 0.56, 0.36));
    for (const lx of [-0.58, 0.58]) {
      for (const lz of [-0.48, 0.52]) {
        const leg = new THREE.Mesh(legGeo, carapaceMat);
        leg.position.set(lx, 0.28, lz);
        registerShell(leg);
      }
    }

    // Jagged crystalline frost spines on shoulders
    const spineGeo = track(new THREE.ConeGeometry(0.24, 0.78, 5));
    for (const [sx, sz, tiltZ] of [[-0.56, 0.32, 0.35], [0.56, 0.32, -0.35], [0, 0.62, 0]]) {
      const sp = new THREE.Mesh(spineGeo, shellMat);
      sp.position.set(sx, 1.32, sz);
      sp.rotation.z = tiltZ;
      registerShell(sp);
    }

    // Glowing eyes on front face
    const eyeGeo = track(new THREE.BoxGeometry(0.2, 0.12, 0.08));
    for (const ex of [-0.32, 0.32]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(ex, 0.92, 1.08);
      bg.add(eye);
    }

    // === EXPOSED THERMAL CORE WEAKSPOT (獨立外露紅色發光球 hitbox mesh!) ===
    // Positioned cleanly protruding on the upper-rear dorsal socket so raycast cleanly hits it from flanks/rear or direct core aim!
    const weakspotMesh = new THREE.Mesh(track(new THREE.SphereGeometry(0.46, 16, 14)), weakspotMat);
    weakspotMesh.position.set(0, 1.32, -0.46);
    weakspotMesh.userData = { beastId: bs.id, hitPart: 'weakspot' };
    bg.add(weakspotMesh);

    // Subtle crimson PointLight around the thermal core so it glows eerily in the dark!
    const weakspotGlowLight = new THREE.PointLight(0xff2a38, 6.5, 5.2, 2);
    weakspotGlowLight.position.set(0, 1.38, -0.52);
    weakspotGlowLight.castShadow = false;
    bg.add(weakspotGlowLight);

    scene.add(bg);

    beasts.push({
      id: bs.id,
      name: bs.name,
      group: bg,
      shellMeshes,
      shellMats: [shellMat, carapaceMat],
      weakspotMesh,
      weakspotMat,
      weakspotGlowLight,
      eyeMat,
      spawnX: bs.x,
      spawnZ: bs.z,
      x: bs.x,
      z: bs.z,
      yaw: bs.yaw,
      radius: 0.95,
      hp: cfg.beastMaxHp,
      maxHp: cfg.beastMaxHp,
      state: 'dormant',
      hitFlashSec: 0,
      attackCooldown: 0,
      animPhase: Math.random() * Math.PI * 2,
    });
  }

  // =========================================================================
  // 9. Sparse Drifting Snow Particles (Toggleable in config)
  // =========================================================================
  const snowCount = Math.max(40, cfg.snowCount);
  const snowPositions = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 48;
    snowPositions[i * 3 + 1] = Math.random() * 11;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 40 + 4;
  }
  const snowGeo = track(new THREE.BufferGeometry());
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowMat = track(
    new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 0.14,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.visible = cfg.snowEnabled;
  scene.add(snowPoints);

  return {
    bounds,
    poolCenter,
    boardingPoint,
    colliders,
    crates,
    beasts,
    hemiLight,
    dirLight,
    trainLights,
    trainHeadlight,
    poolGlowMesh,
    poolRingMesh,
    iceBarrierGroup,
    iceBarrierMats,
    trainGroup,
    snowPoints,
    snowPositions,
    disposables,
  };
}
