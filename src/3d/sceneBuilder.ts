import * as THREE from 'three';
import { SnowTrainConfig } from './config.ts';
import {
  BeastLogicState,
  BoxColliderXZ,
  CarriageZone,
  InteriorDeviceType,
  StalkerLogicState,
  WolfLogicState,
} from './logic.ts';

export type { BoxColliderXZ };

export type LootItemKind = 'melt' | 'fuel' | 'ammo' | 'raw' | 'organ' | 'scent';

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

export interface OrganDrop3D {
  id: string;
  active: boolean;
  x: number;
  z: number;
  group: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
}

export interface IceBeast3D extends BeastLogicState {
  name: string;
  group: THREE.Group;
  shellMeshes: THREE.Mesh[];
  shellMats: THREE.MeshStandardMaterial[];
  weakspotMesh: THREE.Mesh;
  weakspotMat: THREE.MeshStandardMaterial;
  weakspotGlowLight: THREE.PointLight;
  eyeMat: THREE.MeshStandardMaterial;
  animPhase: number;
}

export interface SiegeSwarmer3D {
  id: string;
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  hp: number;
  maxHp: number;
  attackCooldown: number;
  hitFlashSec: number;
  animPhase: number;
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  coreMat: THREE.MeshStandardMaterial;
}

export interface FrostMoth3D {
  mesh: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  angle: number;
  radius: number;
  height: number;
  speed: number;
  phase: number;
}

export interface FrostWolf3D extends WolfLogicState {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  eyeMat: THREE.MeshStandardMaterial;
  bodyMat: THREE.MeshStandardMaterial;
  animPhase: number;
}

export interface Stalker3D extends StalkerLogicState {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  bodyMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
  animPhase: number;
}

export interface InteriorSlot3D {
  id: string;
  zone: CarriageZone;
  x: number;
  z: number;
  device: InteriorDeviceType;
  group: THREE.Group;
  padMat: THREE.MeshStandardMaterial;
  ledMat: THREE.MeshStandardMaterial;
  modelGroups: Record<Exclude<InteriorDeviceType, 'empty'>, THREE.Group>;
}

export interface BuiltSnowTrainWorld {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  interiorBounds: { minX: number; maxX: number; minZ: number; maxZ: number; floorY: number };
  trackZ: number;
  poolCenter: { x: number; z: number };
  boardingPoint: { x: number; z: number; radius: number };
  interiorDoorPoint: { x: number; z: number; radius: number };
  chimneyTop: { x: number; y: number; z: number };
  turretOrigin: { x: number; y: number; z: number };
  searchlightOrigin: { x: number; y: number; z: number };
  rearSiegeTarget: { x: number; z: number };
  colliders: BoxColliderXZ[];
  crates: LootCrate3D[];
  beasts: IceBeast3D[];
  organDrops: OrganDrop3D[];
  swarmers: SiegeSwarmer3D[];
  moths: FrostMoth3D[];
  wolves: FrostWolf3D[];
  stalker: Stalker3D;
  interiorSlots: InteriorSlot3D[];
  // Cutaway roof & near-wall toggle group (hidden when inside dollhouse view!)
  trainCutawayGroup: THREE.Group;
  interiorLights: THREE.PointLight[];
  // Manual stations (Rear Turret & Front Searchlight)
  turretYawGroup: THREE.Group;
  turretMuzzleMesh: THREE.Mesh;
  turretLedMat: THREE.MeshStandardMaterial;
  searchlightYawGroup: THREE.Group;
  searchlightSpot: THREE.SpotLight;
  // Lighting refs
  hemiLight: THREE.HemisphereLight;
  dirLight: THREE.DirectionalLight;
  trainLights: THREE.PointLight[];
  trainHeadlight: THREE.SpotLight;
  poolGlowMesh: THREE.Mesh;
  poolRingMesh: THREE.Mesh;
  iceBarrierGroup: THREE.Group;
  iceBarrierMats: THREE.MeshStandardMaterial[];
  trainGroup: THREE.Group;
  snowPoints: THREE.Points;
  snowPositions: Float32Array;
  disposables: Array<{ dispose: () => void }>;
}

function createSnowStationFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#6c8096';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 28; i++) {
    const cx = (i * 197 + 41) % size;
    const cy = (i * 311 + 83) % size;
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

export function buildSnowTrainWorld(scene: THREE.Scene, cfg: SnowTrainConfig): BuiltSnowTrainWorld {
  const disposables: Array<{ dispose: () => void }> = [];
  const colliders: BoxColliderXZ[] = [];
  const crates: LootCrate3D[] = [];
  const beasts: IceBeast3D[] = [];
  const organDrops: OrganDrop3D[] = [];
  const swarmers: SiegeSwarmer3D[] = [];
  const moths: FrostMoth3D[] = [];
  const wolves: FrostWolf3D[] = [];
  const interiorSlots: InteriorSlot3D[] = [];
  const interiorLights: THREE.PointLight[] = [];
  const trainLights: THREE.PointLight[] = [];
  const iceBarrierMats: THREE.MeshStandardMaterial[] = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const bounds = { minX: -23.5, maxX: 21.5, minZ: -9.5, maxZ: 20.5 };
  const trackZ = -4.6;
  const interiorBounds = {
    minX: -15.4,
    maxX: 2.3,
    minZ: trackZ - 0.92,
    maxZ: trackZ + 0.92,
    floorY: 1.08,
  };
  const poolCenter = { x: -2.6, z: -0.6 };
  const boardingPoint = { x: -4.4, z: -0.8, radius: 7.4 };
  const interiorDoorPoint = { x: -4.4, z: trackZ + 0.72, radius: 1.7 };
  const chimneyTop = { x: 3.7, y: 4.1, z: trackZ };
  const turretOrigin = { x: -12.9, y: 3.65, z: trackZ };
  const searchlightOrigin = { x: 2.1, y: 3.65, z: trackZ };
  const rearSiegeTarget = { x: -12.9, z: trackZ + 2.5 };

  scene.background = new THREE.Color(0x03060c);
  scene.fog = new THREE.FogExp2(0x040811, cfg.fogDensity);

  // =========================================================================
  // 1. Atmosphere Lighting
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
  const floorMat = track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92, metalness: 0.04 }));
  const floorMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(76, 66)), floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0, 4);
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  const steelDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x1e2936, roughness: 0.62, metalness: 0.62 }));
  const steelHullMat = track(new THREE.MeshStandardMaterial({ color: 0x2d3b4d, roughness: 0.52, metalness: 0.52 }));
  const interiorFloorMat = track(new THREE.MeshStandardMaterial({ color: 0x4b3b2e, roughness: 0.78, metalness: 0.14 }));
  const interiorWallMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.28 }));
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

  const platform = new THREE.Mesh(track(new THREE.BoxGeometry(20, 0.22, 2.6)), concreteMat);
  platform.position.set(-4.5, 0.11, trackZ + 3.2);
  platform.receiveShadow = true;
  scene.add(platform);

  const stripeMat = track(new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.75 }));
  const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(19.6, 0.02, 0.16)), stripeMat);
  stripe.position.set(-4.5, 0.225, trackZ + 4.35);
  scene.add(stripe);

  // =========================================================================
  // 3. 3C Cutaway Snow Train (Front Loco + Mid Car + Rear Car + Dollhouse Interior!)
  // =========================================================================
  const trainGroup = new THREE.Group();
  scene.add(trainGroup);

  // Everything inside `trainCutawayGroup` hides automatically when player enters Interior Dollhouse View!
  const trainCutawayGroup = new THREE.Group();
  trainGroup.add(trainCutawayGroup);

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

  // --- Continuous Interior Deck Floor & Back (-Z) Cutaway Wall across all 3 zones ---
  const interiorDeck = new THREE.Mesh(track(new THREE.BoxGeometry(19.4, 0.16, 2.48)), interiorFloorMat);
  interiorDeck.position.set(-6.5, 1.0, trackZ);
  interiorDeck.receiveShadow = true;
  trainGroup.add(interiorDeck);

  // Zone floor accent strips (前 FRONT: orange-red | 中 MID: cyan | 後 REAR: emerald-gold)
  const addZoneStrip = (cx: number, width: number, colorHex: number) => {
    const strip = new THREE.Mesh(
      track(new THREE.BoxGeometry(width, 0.02, 2.34)),
      track(new THREE.MeshStandardMaterial({ color: colorHex, emissive: new THREE.Color(colorHex), emissiveIntensity: 0.25, roughness: 0.8 })),
    );
    strip.position.set(cx, 1.09, trackZ);
    trainGroup.add(strip);
  };
  addZoneStrip(0.55, 3.6, 0x7c2d12);   // 前 FRONT
  addZoneStrip(-5.6, 6.2, 0x0e4a6b);   // 中 MID
  addZoneStrip(-12.9, 6.2, 0x14532d);  // 後 REAR

  // Interior boarding mat right at Car 1 doorway
  const doorMat = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.4, 0.03, 0.6)),
    track(new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: new THREE.Color(0xd97706), emissiveIntensity: 0.65 })),
  );
  doorMat.position.set(interiorDoorPoint.x, 1.1, trackZ + 0.85);
  trainGroup.add(doorMat);

  // Back (-Z) permanent interior bulkhead wall (visible in 45° dollhouse cutaway!)
  const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(19.2, 2.05, 0.14)), interiorWallMat);
  backWall.position.set(-6.5, 2.1, trackZ - 1.24);
  backWall.receiveShadow = true;
  trainGroup.add(backWall);

  // Low lip along +Z edge so dollhouse floor looks cleanly framed when outer wall hides
  const frontLip = new THREE.Mesh(track(new THREE.BoxGeometry(19.2, 0.34, 0.14)), steelDarkMat);
  frontLip.position.set(-6.5, 1.24, trackZ + 1.24);
  trainGroup.add(frontLip);

  // Rear end bulkhead (-X)
  const rearBulkhead = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 2.05, 2.55)), interiorWallMat);
  rearBulkhead.position.set(-16.0, 2.1, trackZ);
  trainGroup.add(rearBulkhead);

  // --- Locomotive Nose (Boiler, Smokestack, Snowplow, Chassis — Always Visible!) ---
  const loco = new THREE.Group();
  loco.position.set(1.8, 0, trackZ);

  const locoFrame = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, 0.56, 2.6)), steelDarkMat);
  locoFrame.position.set(0, 0.8, 0);
  locoFrame.castShadow = true;
  locoFrame.receiveShadow = true;
  loco.add(locoFrame);

  const boiler = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.0, 3.5, 14)), steelHullMat);
  boiler.rotation.z = Math.PI / 2;
  boiler.position.set(1.25, 2.05, 0);
  boiler.castShadow = true;
  boiler.receiveShadow = true;
  loco.add(boiler);

  const bandGeo = track(new THREE.CylinderGeometry(1.03, 1.03, 0.16, 14));
  for (const bx of [0.1, 1.2, 2.3]) {
    const band = new THREE.Mesh(bandGeo, trainAccentMat);
    band.rotation.z = Math.PI / 2;
    band.position.set(bx, 2.05, 0);
    loco.add(band);
  }

  const stack = new THREE.Mesh(track(new THREE.CylinderGeometry(0.36, 0.28, 1.25, 12)), steelDarkMat);
  stack.position.set(1.9, 3.25, 0);
  stack.castShadow = true;
  loco.add(stack);

  const stackRim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.44, 0.36, 0.18, 12)), trainAccentMat);
  stackRim.position.set(1.9, 3.88, 0);
  loco.add(stackRim);

  const plow = new THREE.Mesh(track(new THREE.ConeGeometry(1.48, 1.85, 4)), trainAccentMat);
  plow.rotation.z = -Math.PI / 2;
  plow.rotation.x = Math.PI / 4;
  plow.position.set(3.95, 1.05, 0);
  plow.castShadow = true;
  loco.add(plow);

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

  // Locomotive Cab Roof & Near Wall (inside trainCutawayGroup so hidden indoors!)
  const cabRoof = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.24, 2.95)), trainAccentMat);
  cabRoof.position.set(-0.2, 3.45, trackZ);
  cabRoof.castShadow = true;
  trainCutawayGroup.add(cabRoof);

  const cabFrontWall = new THREE.Mesh(track(new THREE.BoxGeometry(3.1, 2.1, 0.14)), steelHullMat);
  cabFrontWall.position.set(-0.2, 2.25, trackZ + 1.32);
  trainCutawayGroup.add(cabFrontWall);
  const cabWin = new THREE.Mesh(track(new THREE.BoxGeometry(1.3, 0.72, 0.08)), warmWindowMat);
  cabWin.position.set(-0.2, 2.45, trackZ + 1.4);
  trainCutawayGroup.add(cabWin);

  // --- Chassis + Wheels + Cutaway Roof & Near Walls for Car 1 (Mid) & Car 2 (Rear) ---
  for (const [cx, isBoardingCar] of [[-5.6, true], [-12.9, false]] as Array<[number, boolean]>) {
    const carBase = new THREE.Group();
    carBase.position.set(cx, 0, trackZ);
    const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(6.5, 0.48, 2.55)), steelDarkMat);
    chassis.position.set(0, 0.76, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    carBase.add(chassis);
    addWheels(carBase, [-2.2, -1.2, 1.2, 2.2]);
    trainGroup.add(carBase);

    // Roof + Near (+Z) wall go into trainCutawayGroup so entering the train hides them cleanly!
    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(6.4, 0.24, 2.86)), trainAccentMat);
    roof.position.set(cx, 3.22, trackZ);
    roof.castShadow = true;
    trainCutawayGroup.add(roof);

    const nearWall = new THREE.Mesh(track(new THREE.BoxGeometry(6.3, 1.98, 0.14)), steelHullMat);
    nearWall.position.set(cx, 2.12, trackZ + 1.32);
    nearWall.castShadow = true;
    trainCutawayGroup.add(nearWall);

    for (const wx of [-1.9, 0, 1.9]) {
      const win = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.68, 0.08)), warmWindowMat);
      win.position.set(cx + wx, 2.28, trackZ + 1.4);
      trainCutawayGroup.add(win);
    }

    if (isBoardingCar) {
      const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.32, 1.65, 0.14)), steelDarkMat);
      doorFrame.position.set(cx + 1.2, 1.72, trackZ + 1.38);
      trainCutawayGroup.add(doorFrame);
      const doorLight = new THREE.Mesh(track(new THREE.BoxGeometry(1.0, 1.4, 0.08)), warmWindowMat);
      doorLight.position.set(cx + 1.2, 1.72, trackZ + 1.44);
      trainCutawayGroup.add(doorLight);
    }
  }

  // --- Automatic Interior Lights (Warm Yellow normally, Pulsing Red Alarm during Siege!) ---
  for (const ix of [0.2, -5.6, -12.9]) {
    const il = new THREE.PointLight(0xffcf7a, 14, 9.5, 1.6);
    il.position.set(ix, 2.85, trackZ);
    il.castShadow = false;
    trainGroup.add(il);
    interiorLights.push(il);
  }

  // =========================================================================
  // 3B/3C. Five Interior Equipment Slots across Front(1) / Mid(2) / Rear(2)
  // =========================================================================
  const slotSpecs: Array<{ id: string; zone: CarriageZone; x: number; z: number; defaultDevice: InteriorDeviceType }> = [
    { id: 'slot_front', zone: 'front', x: 0.4, z: trackZ - 0.55, defaultDevice: 'searchlight' },
    { id: 'slot_mid_1', zone: 'mid', x: -4.2, z: trackZ - 0.55, defaultDevice: 'thaw' },
    { id: 'slot_mid_2', zone: 'mid', x: -7.1, z: trackZ - 0.55, defaultDevice: 'processor' },
    { id: 'slot_rear_1', zone: 'rear', x: -11.6, z: trackZ - 0.55, defaultDevice: 'turret' },
    { id: 'slot_rear_2', zone: 'rear', x: -14.3, z: trackZ - 0.55, defaultDevice: 'empty' },
  ];

  // Shared slot device geometries (ZERO dynamic new Geometry when switching installed devices!)
  const padGeo = track(new THREE.BoxGeometry(1.5, 0.08, 1.05));
  const ledGeo = track(new THREE.SphereGeometry(0.14, 10, 8));
  const boxMdGeo = track(new THREE.BoxGeometry(1.05, 0.9, 0.78));
  const cylMdGeo = track(new THREE.CylinderGeometry(0.36, 0.42, 0.95, 10));
  const medCrossHGeo = track(new THREE.BoxGeometry(0.45, 0.14, 0.08));
  const medCrossVGeo = track(new THREE.BoxGeometry(0.14, 0.45, 0.08));

  const matCyan = track(new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: new THREE.Color(0x0369a1), emissiveIntensity: 0.6 }));
  const matAmber = track(new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: new THREE.Color(0xb45309), emissiveIntensity: 0.55 }));
  const matMed = track(new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: new THREE.Color(0x059669), emissiveIntensity: 0.6 }));
  const matHeat = track(new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: new THREE.Color(0xea580c), emissiveIntensity: 1.2 }));
  const matStore = track(new THREE.MeshStandardMaterial({ color: 0x8b5cf6, emissive: new THREE.Color(0x6d28d9), emissiveIntensity: 0.5 }));

  for (const sp of slotSpecs) {
    const sg = new THREE.Group();
    sg.position.set(sp.x, interiorBounds.floorY, sp.z);

    const padMat = track(
      new THREE.MeshStandardMaterial({
        color: sp.zone === 'front' ? 0x9a3412 : sp.zone === 'mid' ? 0x075985 : 0x166534,
        roughness: 0.65,
        metalness: 0.35,
      }),
    );
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.y = 0.04;
    sg.add(pad);

    const ledMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: new THREE.Color(0x22c55e),
        emissiveIntensity: 1.5,
      }),
    );
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(0.55, 1.15, 0.35);
    sg.add(led);

    // Pre-build one miniature procedural 3D model per device type inside each slot (toggle .visible!)
    const makeDevGroup = (type: Exclude<InteriorDeviceType, 'empty'>): THREE.Group => {
      const g = new THREE.Group();
      if (type === 'thaw') {
        const tank = new THREE.Mesh(cylMdGeo, matCyan);
        tank.position.y = 0.54;
        g.add(tank);
      } else if (type === 'processor') {
        const press = new THREE.Mesh(boxMdGeo, matAmber);
        press.position.y = 0.52;
        g.add(press);
      } else if (type === 'turret') {
        const consoleBox = new THREE.Mesh(boxMdGeo, steelDarkMat);
        consoleBox.position.y = 0.48;
        const barrelMini = new THREE.Mesh(cylMdGeo, trainAccentMat);
        barrelMini.rotation.x = Math.PI / 2;
        barrelMini.scale.set(0.45, 0.85, 0.45);
        barrelMini.position.set(0, 0.92, 0.2);
        g.add(consoleBox, barrelMini);
      } else if (type === 'medbay') {
        const bed = new THREE.Mesh(boxMdGeo, matMed);
        bed.position.y = 0.45;
        const ch = new THREE.Mesh(medCrossHGeo, headlampMat);
        ch.position.set(0, 0.56, 0.42);
        const cv = new THREE.Mesh(medCrossVGeo, headlampMat);
        cv.position.set(0, 0.56, 0.42);
        g.add(bed, ch, cv);
      } else if (type === 'searchlight') {
        const desk = new THREE.Mesh(boxMdGeo, steelHullMat);
        desk.position.y = 0.46;
        const lamp = new THREE.Mesh(cylMdGeo, headlampMat);
        lamp.scale.set(0.6, 0.5, 0.6);
        lamp.position.y = 0.98;
        g.add(desk, lamp);
      } else if (type === 'storage') {
        const rack = new THREE.Mesh(boxMdGeo, matStore);
        rack.position.y = 0.56;
        g.add(rack);
      } else if (type === 'heater') {
        const stove = new THREE.Mesh(cylMdGeo, matHeat);
        stove.position.y = 0.56;
        g.add(stove);
      }
      g.visible = sp.defaultDevice === type;
      sg.add(g);
      return g;
    };

    const modelGroups: Record<Exclude<InteriorDeviceType, 'empty'>, THREE.Group> = {
      thaw: makeDevGroup('thaw'),
      processor: makeDevGroup('processor'),
      turret: makeDevGroup('turret'),
      medbay: makeDevGroup('medbay'),
      searchlight: makeDevGroup('searchlight'),
      storage: makeDevGroup('storage'),
      heater: makeDevGroup('heater'),
    };

    trainGroup.add(sg);
    interiorSlots.push({
      id: sp.id,
      zone: sp.zone,
      x: sp.x,
      z: sp.z,
      device: sp.defaultDevice,
      group: sg,
      padMat,
      ledMat,
      modelGroups,
    });
  }

  // --- Rear Car Manual Twin-Barrel Turret (X = -12.9, Y = 3.3, Z = trackZ) ---
  const turretLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: new THREE.Color(0x16a34a),
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
  );
  const turretMount = new THREE.Group();
  turretMount.position.set(turretOrigin.x, 3.28, trackZ);
  const turretPedestal = new THREE.Mesh(track(new THREE.CylinderGeometry(0.62, 0.78, 0.42, 12)), steelDarkMat);
  turretPedestal.position.y = 0.21;
  turretMount.add(turretPedestal);

  const turretYawGroup = new THREE.Group();
  turretYawGroup.position.y = 0.56;
  const turretHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 0.52, 0.96)), steelHullMat);
  turretHead.castShadow = true;
  turretYawGroup.add(turretHead);
  const barrelGeo = track(new THREE.CylinderGeometry(0.075, 0.085, 1.35, 8));
  for (const bx of [-0.22, 0.22]) {
    const barrel = new THREE.Mesh(barrelGeo, steelDarkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(bx, 0.04, 0.88);
    turretYawGroup.add(barrel);
  }
  const turretLed = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 10, 8)), turretLedMat);
  turretLed.position.set(0, 0.36, -0.15);
  turretYawGroup.add(turretLed);

  const turretMuzzleMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.24, 8, 8)),
    track(new THREE.MeshBasicMaterial({ color: 0xfef08a })),
  );
  turretMuzzleMesh.position.set(0, 0.04, 1.62);
  turretMuzzleMesh.visible = false;
  turretYawGroup.add(turretMuzzleMesh);
  turretMount.add(turretYawGroup);
  trainGroup.add(turretMount);

  // --- Front Locomotive Manual Searchlight Station (X = +2.1, Y = 3.55, Z = trackZ) ---
  const searchlightYawGroup = new THREE.Group();
  searchlightYawGroup.position.set(searchlightOrigin.x, searchlightOrigin.y, trackZ);
  const slHousing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.34, 0.65, 10)), steelDarkMat);
  slHousing.rotation.x = Math.PI / 2;
  const slLens = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 10)), headlampMat);
  slLens.rotation.x = Math.PI / 2;
  slLens.position.z = 0.34;
  searchlightYawGroup.add(slHousing, slLens);
  trainGroup.add(searchlightYawGroup);

  const searchlightSpot = new THREE.SpotLight(0xfff4d6, 0, cfg.searchlightDistance, Math.PI / 6.5, 0.42, 1.2);
  searchlightSpot.position.set(searchlightOrigin.x, searchlightOrigin.y, trackZ);
  searchlightSpot.target.position.set(searchlightOrigin.x, 0, trackZ + 12);
  searchlightSpot.castShadow = false;
  scene.add(searchlightSpot);
  scene.add(searchlightSpot.target);

  colliders.push({
    id: 'snow_train',
    minX: -16.4,
    maxX: 6.4,
    minZ: trackZ - 1.55,
    maxZ: trackZ + 1.55,
    blocksBullets: true,
  });

  // =========================================================================
  // 4. Warm Orange Light Pool + Train Headlight
  // =========================================================================
  for (const [lx, ly, lz] of [[0.6, 3.6, trackZ + 2.4], [-5.8, 3.6, trackZ + 2.4]] as Array<[number, number, number]>) {
    const pt = new THREE.PointLight(0xff8c33, cfg.lightIntensity, cfg.lightPoolRadius * 1.9, 1.5);
    pt.position.set(lx, ly, lz);
    pt.castShadow = false;
    scene.add(pt);
    trainLights.push(pt);
  }

  const trainHeadlight = new THREE.SpotLight(0xffb85c, 85, 22, Math.PI / 5, 0.55, 1.4);
  trainHeadlight.position.set(5.1, 2.25, trackZ);
  trainHeadlight.target.position.set(13.5, 0.5, trackZ);
  trainHeadlight.castShadow = false;
  scene.add(trainHeadlight);
  scene.add(trainHeadlight.target);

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
  // 5. Ice-Sealed Roadblock Ahead on Track
  // =========================================================================
  const iceBarrierGroup = new THREE.Group();
  iceBarrierGroup.position.set(11.2, 0, trackZ);
  const iceCrystalMat1 = track(new THREE.MeshStandardMaterial({ color: 0x7dd3fc, emissive: new THREE.Color(0x0ea5e9), emissiveIntensity: 0.42, roughness: 0.22, metalness: 0.15 }));
  const iceCrystalMat2 = track(new THREE.MeshStandardMaterial({ color: 0xbae6fd, emissive: new THREE.Color(0x38bdf8), emissiveIntensity: 0.32, roughness: 0.18, metalness: 0.2 }));
  iceBarrierMats.push(iceCrystalMat1, iceCrystalMat2);

  for (const [i, [sx, sy, sz, rad, h, rx, rz]] of ([
    [0, 1.6, 0, 1.4, 3.6, 0.12, -0.18],
    [-1.1, 1.2, 0.9, 1.0, 2.7, 0.24, 0.22],
    [0.9, 1.35, -0.85, 1.1, 3.0, -0.2, 0.15],
    [-0.4, 0.95, -1.35, 0.95, 2.2, -0.28, -0.24],
    [1.35, 1.05, 1.05, 0.9, 2.4, 0.18, -0.26],
    [-1.5, 0.8, -0.25, 0.85, 1.9, -0.12, 0.3],
  ] as Array<[number, number, number, number, number, number, number]>).entries()) {
    const cone = new THREE.Mesh(track(new THREE.ConeGeometry(rad, h, 5)), i % 2 === 0 ? iceCrystalMat1 : iceCrystalMat2);
    cone.position.set(sx, sy, sz);
    cone.rotation.set(rx, i * 0.8, rz);
    cone.castShadow = true;
    cone.receiveShadow = true;
    iceBarrierGroup.add(cone);
  }
  scene.add(iceBarrierGroup);

  colliders.push({ id: 'ice_roadblock', minX: 9.2, maxX: 13.4, minZ: trackZ - 2.3, maxZ: trackZ + 2.3, blocksBullets: true });

  // =========================================================================
  // 6. Dark Station Props & 8 Loot Crates
  // =========================================================================
  const addCoverContainer = (id: string, cx: number, cz: number, w: number, h: number, d: number, tint = 0x263547) => {
    const mat = track(new THREE.MeshStandardMaterial({ color: tint, roughness: 0.72, metalness: 0.38 }));
    const box = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);
    box.position.set(cx, h / 2, cz);
    box.castShadow = true;
    box.receiveShadow = true;
    scene.add(box);
    const cap = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08)), snowBankMat);
    cap.position.set(cx, h + 0.07, cz);
    cap.receiveShadow = true;
    scene.add(cap);
    colliders.push({ id, minX: cx - w / 2 - 0.1, maxX: cx + w / 2 + 0.1, minZ: cz - d / 2 - 0.1, maxZ: cz + d / 2 + 0.1, blocksBullets: true });
  };
  addCoverContainer('shelter_west', -16.2, 8.8, 4.4, 2.2, 2.2, 0x27384a);
  addCoverContainer('shelter_south', -2.2, 13.4, 4.8, 2.1, 2.1, 0x2c3c4c);
  addCoverContainer('shelter_east', 15.6, 8.6, 2.3, 2.2, 4.6, 0x2a3746);

  const addSnowDrift = (cx: number, cz: number, w: number, h: number, d: number) => {
    const drift = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), snowBankMat);
    drift.position.set(cx, h / 2, cz);
    drift.castShadow = true;
    drift.receiveShadow = true;
    scene.add(drift);
    colliders.push({ id: `drift_${cx}_${cz}`, minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, blocksBullets: false });
  };
  addSnowDrift(-11.5, 2.2, 2.4, 0.85, 1.5);
  addSnowDrift(6.2, 14.2, 2.8, 0.9, 1.6);
  addSnowDrift(17.2, 1.8, 2.2, 1.1, 2.4);

  const poleGeo = track(new THREE.CylinderGeometry(0.09, 0.12, 4.2, 8));
  for (const [px, pz] of [[-12, 5.4], [8.5, 4.2], [-4.5, 16.2], [11.5, 15.8]]) {
    const pole = new THREE.Mesh(poleGeo, steelDarkMat);
    pole.position.set(px, 2.1, pz);
    pole.castShadow = true;
    scene.add(pole);
  }

  const crateSpecs: Array<{ id: string; label: string; x: number; z: number; items: LootItemKind[] }> = [
    { id: 'crate_1', label: '西側補給箱', x: -11.4, z: 6.2, items: ['melt', 'ammo'] },
    { id: 'crate_2', label: '月台東貨箱', x: 7.4, z: 5.2, items: ['melt', 'raw'] },
    { id: 'crate_3', label: '南站台油箱', x: -2.2, z: 9.8, items: ['fuel', 'ammo'] },
    { id: 'crate_4', label: '路障前物資箱', x: 12.6, z: 2.8, items: ['fuel', 'raw'] },
    { id: 'crate_5', label: '西南深雪軍箱', x: -14.2, z: 13.8, items: ['melt', 'ammo'] },
    { id: 'crate_6', label: '東南深雪貨箱', x: 11.4, z: 13.6, items: ['melt', 'raw'] },
    { id: 'crate_7', label: '遠南燃料箱', x: 1.8, z: 16.6, items: ['fuel', 'ammo'] },
    { id: 'crate_8', label: '西側軌旁原料箱', x: -16.8, z: 3.4, items: ['raw', 'ammo'] },
  ];

  const crateBodyMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4f66, roughness: 0.65, metalness: 0.35 }));
  const crateTrimMat = track(new THREE.MeshStandardMaterial({ color: 0x1c2734, roughness: 0.58, metalness: 0.55 }));
  const crateBodyGeo = track(new THREE.BoxGeometry(1.18, 0.72, 0.92));
  const crateLidGeo = track(new THREE.BoxGeometry(1.24, 0.16, 0.98));
  const crateLatchGeo = track(new THREE.BoxGeometry(0.32, 0.14, 0.08));
  const crateStripGeo = track(new THREE.BoxGeometry(0.85, 0.06, 0.16));

  for (const spec of crateSpecs) {
    const cg = new THREE.Group();
    cg.position.set(spec.x, 0, spec.z);
    const body = new THREE.Mesh(crateBodyGeo, crateBodyMat);
    body.position.y = 0.36;
    body.castShadow = true;
    body.receiveShadow = true;
    cg.add(body);
    const lid = new THREE.Mesh(crateLidGeo, crateTrimMat);
    lid.position.set(0, 0.78, 0);
    lid.castShadow = true;
    cg.add(lid);

    const hasMelt = spec.items.includes('melt');
    const beaconColor = hasMelt ? 0x38bdf8 : spec.items.includes('fuel') ? 0xf59e0b : 0xa78bfa;
    const beaconMat = track(new THREE.MeshStandardMaterial({ color: beaconColor, emissive: new THREE.Color(beaconColor), emissiveIntensity: 1.35, roughness: 0.3 }));
    const latch = new THREE.Mesh(crateLatchGeo, beaconMat);
    latch.position.set(0, 0.62, 0.48);
    cg.add(latch);
    const frostStrip = new THREE.Mesh(crateStripGeo, beaconMat);
    frostStrip.position.set(0, 0.88, 0);
    cg.add(frostStrip);
    scene.add(cg);

    colliders.push({ id: spec.id, minX: spec.x - 0.65, maxX: spec.x + 0.65, minZ: spec.z - 0.52, maxZ: spec.z + 0.52, blocksBullets: false });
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
  // 7. Two Frozen Ice Beasts + 10 Reskinned Siege Swarmers + 2 Organ Drops
  // =========================================================================
  const beastTorsoGeo = track(new THREE.BoxGeometry(1.42, 0.86, 1.56));
  const beastShieldGeo = track(new THREE.BoxGeometry(1.52, 1.05, 0.46));
  const beastLegGeo = track(new THREE.BoxGeometry(0.32, 0.56, 0.36));
  const beastSpineGeo = track(new THREE.ConeGeometry(0.24, 0.78, 5));
  const beastEyeGeo = track(new THREE.BoxGeometry(0.2, 0.12, 0.08));
  const beastCoreGeo = track(new THREE.SphereGeometry(0.46, 16, 14));

  for (const bs of [
    { id: 'beast_west', name: '冰封異獸·甲', x: -9.8, z: 11.4, yaw: 0.45 },
    { id: 'beast_east', name: '冰封異獸·乙', x: 9.4, z: 11.4, yaw: -0.55 },
  ]) {
    const bg = new THREE.Group();
    bg.position.set(bs.x, 0, bs.z);
    bg.rotation.y = bs.yaw;

    const shellMat = track(new THREE.MeshStandardMaterial({ color: 0x67b8de, emissive: new THREE.Color(0x0b3552), emissiveIntensity: 0.45, roughness: 0.28, metalness: 0.25 }));
    const carapaceMat = track(new THREE.MeshStandardMaterial({ color: 0x2f5370, emissive: new THREE.Color(0x071d2e), emissiveIntensity: 0.35, roughness: 0.42, metalness: 0.35 }));
    const eyeMat = track(new THREE.MeshStandardMaterial({ color: 0xbae6fd, emissive: new THREE.Color(0x38bdf8), emissiveIntensity: 0.9, roughness: 0.2 }));
    const weakspotMat = track(new THREE.MeshStandardMaterial({ color: 0xff3b47, emissive: new THREE.Color(0xff1e2d), emissiveIntensity: 1.4, roughness: 0.22, metalness: 0.1 }));

    const shellMeshes: THREE.Mesh[] = [];
    const reg = (m: THREE.Mesh) => {
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = { beastId: bs.id, hitPart: 'shell' };
      bg.add(m);
      shellMeshes.push(m);
    };
    const torso = new THREE.Mesh(beastTorsoGeo, carapaceMat);
    torso.position.set(0, 0.62, 0.08);
    reg(torso);
    const shield = new THREE.Mesh(beastShieldGeo, shellMat);
    shield.position.set(0, 0.72, 0.84);
    reg(shield);
    for (const lx of [-0.58, 0.58]) {
      for (const lz of [-0.48, 0.52]) {
        const leg = new THREE.Mesh(beastLegGeo, carapaceMat);
        leg.position.set(lx, 0.28, lz);
        reg(leg);
      }
    }
    for (const [sx, sz, tz] of [[-0.56, 0.32, 0.35], [0.56, 0.32, -0.35], [0, 0.62, 0]]) {
      const sp = new THREE.Mesh(beastSpineGeo, shellMat);
      sp.position.set(sx, 1.32, sz);
      sp.rotation.z = tz;
      reg(sp);
    }
    for (const ex of [-0.32, 0.32]) {
      const eye = new THREE.Mesh(beastEyeGeo, eyeMat);
      eye.position.set(ex, 0.92, 1.08);
      bg.add(eye);
    }
    const weakspotMesh = new THREE.Mesh(beastCoreGeo, weakspotMat);
    weakspotMesh.position.set(0, 1.32, -0.46);
    weakspotMesh.userData = { beastId: bs.id, hitPart: 'weakspot' };
    bg.add(weakspotMesh);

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
      spawnYaw: bs.yaw,
      x: bs.x,
      z: bs.z,
      yaw: bs.yaw,
      radius: 0.95,
      hp: cfg.beastMaxHp,
      maxHp: cfg.beastMaxHp,
      state: 'dormant',
      stateTimer: 0,
      hitFlashSec: 0,
      attackCooldown: 0,
      chargeCooldown: 0,
      eyeLitAccum: 0,
      chargeHitPlayer: false,
      lastStunObstacle: null,
      animPhase: Math.random() * Math.PI * 2,
    });
  }

  // Organ Drops Pool (2)
  const organCrystalGeo = track(new THREE.OctahedronGeometry(0.42, 0));
  const organShellGeo = track(new THREE.OctahedronGeometry(0.56, 0));
  const organShellMat = track(new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.42, roughness: 0.15 }));
  for (let i = 0; i < 2; i++) {
    const og = new THREE.Group();
    const coreMat = track(new THREE.MeshStandardMaterial({ color: 0xff4757, emissive: new THREE.Color(0xff2a38), emissiveIntensity: 3.0, roughness: 0.2 }));
    og.add(new THREE.Mesh(organCrystalGeo, coreMat), new THREE.Mesh(organShellGeo, organShellMat));
    og.visible = false;
    scene.add(og);
    organDrops.push({ id: `organ_${i}`, active: false, x: 0, z: 0, group: og, coreMat });
  }

  // Siege Swarmers Pool (10 reskinned Ice Beasts)
  const swarmerShellMat = track(new THREE.MeshStandardMaterial({ color: 0x3f242c, emissive: new THREE.Color(0x5c1914), emissiveIntensity: 0.65, roughness: 0.45, metalness: 0.28 }));
  const swarmerSpineMat = track(new THREE.MeshStandardMaterial({ color: 0xfb923c, emissive: new THREE.Color(0xea580c), emissiveIntensity: 1.5, roughness: 0.3 }));
  for (let i = 0; i < 10; i++) {
    const swId = `swarmer_${i}`;
    const sg = new THREE.Group();
    sg.scale.set(0.56, 0.56, 0.56);
    sg.visible = false;
    const coreMat = track(new THREE.MeshStandardMaterial({ color: 0xff7b29, emissive: new THREE.Color(0xff3b00), emissiveIntensity: 3.2, roughness: 0.2 }));
    const hitMeshes: THREE.Mesh[] = [];
    const addSw = (m: THREE.Mesh) => {
      m.castShadow = true;
      m.userData = { swarmerId: swId };
      sg.add(m);
      hitMeshes.push(m);
    };
    const t = new THREE.Mesh(beastTorsoGeo, swarmerShellMat);
    t.position.set(0, 0.62, 0.08);
    addSw(t);
    const sh = new THREE.Mesh(beastShieldGeo, swarmerShellMat);
    sh.position.set(0, 0.72, 0.84);
    addSw(sh);
    for (const [sx, sz, tz] of [[-0.56, 0.32, 0.35], [0.56, 0.32, -0.35]]) {
      const sp = new THREE.Mesh(beastSpineGeo, swarmerSpineMat);
      sp.position.set(sx, 1.32, sz);
      sp.rotation.z = tz;
      addSw(sp);
    }
    const sc = new THREE.Mesh(beastCoreGeo, coreMat);
    sc.position.set(0, 1.28, -0.38);
    addSw(sc);
    scene.add(sg);
    swarmers.push({
      id: swId,
      active: false,
      x: 0,
      z: 0,
      yaw: 0,
      radius: 0.56,
      hp: cfg.swarmerMaxHp,
      maxHp: cfg.swarmerMaxHp,
      attackCooldown: 0,
      hitFlashSec: 0,
      animPhase: i * 0.7,
      group: sg,
      hitMeshes,
      coreMat,
    });
  }

  // =========================================================================
  // 8. 3B Ecological Trio: 22 Frost Moths + 3 Flanking Frost Wolves + 1 Stalker
  // =========================================================================
  // --- 22 Frost Moths (light-seeking vision blockers, 0 dmg, scatter when light OFF) ---
  const mothWingGeo = track(new THREE.BoxGeometry(0.24, 0.02, 0.14));
  const mothWingMat = track(new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.88 }));
  const mothBodyGeo = track(new THREE.BoxGeometry(0.06, 0.05, 0.14));
  const mothBodyMat = track(new THREE.MeshBasicMaterial({ color: 0x334155 }));

  for (let i = 0; i < cfg.mothCount; i++) {
    const mg = new THREE.Group();
    const body = new THREE.Mesh(mothBodyGeo, mothBodyMat);
    const wingL = new THREE.Mesh(mothWingGeo, mothWingMat);
    wingL.position.x = -0.14;
    const wingR = new THREE.Mesh(mothWingGeo, mothWingMat);
    wingR.position.x = 0.14;
    mg.add(body, wingL, wingR);
    mg.visible = false;
    scene.add(mg);
    moths.push({
      mesh: mg,
      wingL,
      wingR,
      angle: (i / cfg.mothCount) * Math.PI * 2,
      radius: 1.4 + (i % 5) * 0.65,
      height: 1.2 + (i % 4) * 0.55,
      speed: 2.2 + (i % 5) * 0.45,
      phase: i * 0.9,
    });
  }

  // --- 3 Flanking Frost Wolves (2–3 pack flanking sides; dispelled by Scent Mask!) ---
  const wolfBodyGeo = track(new THREE.BoxGeometry(0.56, 0.48, 1.32));
  const wolfHeadGeo = track(new THREE.BoxGeometry(0.42, 0.36, 0.52));
  const wolfEarGeo = track(new THREE.ConeGeometry(0.09, 0.24, 4));
  const wolfLegGeo = track(new THREE.BoxGeometry(0.14, 0.46, 0.16));
  const wolfSpecs: Array<{ id: string; x: number; z: number; flankOffset: number }> = [
    { id: 'wolf_0', x: -15.5, z: 14.5, flankOffset: 1.15 },
    { id: 'wolf_1', x: -6.2, z: 16.2, flankOffset: -1.15 },
    { id: 'wolf_2', x: 14.2, z: 14.6, flankOffset: 2.85 },
  ];

  for (const ws of wolfSpecs) {
    const wg = new THREE.Group();
    wg.position.set(ws.x, 0, ws.z);
    const bodyMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.72, metalness: 0.15 }));
    const eyeMat = track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: new THREE.Color(0x0ea5e9), emissiveIntensity: 2.6 }));
    const hitMeshes: THREE.Mesh[] = [];
    const addW = (m: THREE.Mesh) => {
      m.castShadow = true;
      m.userData = { wolfId: ws.id };
      wg.add(m);
      hitMeshes.push(m);
    };

    const body = new THREE.Mesh(wolfBodyGeo, bodyMat);
    body.position.set(0, 0.56, 0);
    addW(body);
    const head = new THREE.Mesh(wolfHeadGeo, bodyMat);
    head.position.set(0, 0.72, 0.78);
    addW(head);
    for (const ex of [-0.14, 0.14]) {
      const ear = new THREE.Mesh(wolfEarGeo, bodyMat);
      ear.position.set(ex, 0.98, 0.7);
      wg.add(ear);
      const eye = new THREE.Mesh(beastEyeGeo, eyeMat);
      eye.scale.set(0.65, 0.65, 0.65);
      eye.position.set(ex * 0.9, 0.76, 1.05);
      wg.add(eye);
    }
    for (const lx of [-0.22, 0.22]) {
      for (const lz of [-0.45, 0.45]) {
        const leg = new THREE.Mesh(wolfLegGeo, steelDarkMat);
        leg.position.set(lx, 0.23, lz);
        addW(leg);
      }
    }
    scene.add(wg);
    wolves.push({
      id: ws.id,
      flankAngleOffset: ws.flankOffset,
      spawnX: ws.x,
      spawnZ: ws.z,
      x: ws.x,
      z: ws.z,
      yaw: 0,
      radius: 0.62,
      hp: cfg.wolfMaxHp,
      maxHp: cfg.wolfMaxHp,
      state: 'prowl',
      attackCooldown: 0,
      hitFlashSec: 0,
      group: wg,
      hitMeshes,
      eyeMat,
      bodyMat,
      animPhase: Math.random() * 4,
    });
  }

  // --- 1 Tall Gaunt Crystalline Stalker (Weeping Angel: freezes in vision cone, rushes unseen!) ---
  const stGroup = new THREE.Group();
  const stSpawn = { x: 1.6, z: 12.6 };
  stGroup.position.set(stSpawn.x, 0, stSpawn.z);
  const stBodyMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: new THREE.Color(0x0f172a),
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.42,
    }),
  );
  const stEyeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0x7dd3fc),
      emissiveIntensity: 3.4,
    }),
  );
  const stHitMeshes: THREE.Mesh[] = [];
  const addSt = (m: THREE.Mesh) => {
    m.castShadow = true;
    m.userData = { stalkerId: 'stalker_0' };
    stGroup.add(m);
    stHitMeshes.push(m);
  };
  // Tall slender legs + gaunt torso + sharp crown head + long reaching arms/claws
  for (const lx of [-0.22, 0.22]) {
    const leg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.08, 1.15, 7)), stBodyMat);
    leg.position.set(lx, 0.58, 0);
    addSt(leg);
  }
  const stTorso = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 1.12, 0.42)), stBodyMat);
  stTorso.position.set(0, 1.56, 0);
  addSt(stTorso);
  const stHead = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.32, 0)), stBodyMat);
  stHead.position.set(0, 2.38, 0.06);
  addSt(stHead);
  for (const ex of [-0.12, 0.12]) {
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.065, 8, 8)), stEyeMat);
    eye.position.set(ex, 2.4, 0.3);
    stGroup.add(eye);
  }
  for (const ax of [-0.46, 0.46]) {
    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.95, 0.14)), stBodyMat);
    arm.position.set(ax, 1.52, 0.26);
    arm.rotation.x = -0.65;
    addSt(arm);
  }
  scene.add(stGroup);

  const stalker: Stalker3D = {
    id: 'stalker_0',
    spawnX: stSpawn.x,
    spawnZ: stSpawn.z,
    x: stSpawn.x,
    z: stSpawn.z,
    yaw: Math.PI,
    radius: 0.72,
    hp: cfg.stalkerMaxHp,
    maxHp: cfg.stalkerMaxHp,
    state: 'lurk',
    windupTimer: 0,
    attackCooldown: 0,
    warnPlayed: false,
    hitFlashSec: 0,
    group: stGroup,
    hitMeshes: stHitMeshes,
    bodyMat: stBodyMat,
    eyeMat: stEyeMat,
    animPhase: 0,
  };

  // =========================================================================
  // 9. Sparse Drifting Snow Particles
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
  const snowMat = track(new THREE.PointsMaterial({ color: 0xdbeafe, size: 0.14, transparent: true, opacity: 0.65, depthWrite: false }));
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.visible = cfg.snowEnabled;
  scene.add(snowPoints);

  return {
    bounds,
    interiorBounds,
    trackZ,
    poolCenter,
    boardingPoint,
    interiorDoorPoint,
    chimneyTop,
    turretOrigin,
    searchlightOrigin,
    rearSiegeTarget,
    colliders,
    crates,
    beasts,
    organDrops,
    swarmers,
    moths,
    wolves,
    stalker,
    interiorSlots,
    trainCutawayGroup,
    interiorLights,
    turretYawGroup,
    turretMuzzleMesh,
    turretLedMat,
    searchlightYawGroup,
    searchlightSpot,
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
