import * as THREE from 'three';
import { SnowTrainConfig } from './config.ts';
import {
  BeastLogicState,
  SEARCHLIGHT_HALF_ANGLE,
  BoxColliderXZ,
  CarriageZone,
  EnemyAlertStage,
  InteriorDeviceType,
  StalkerLogicState,
  WolfLogicState,
} from './logic.ts';

import type { HeatParasiteLogicState, OverloadBomberLogicState } from './pack7.ts';

export type { BoxColliderXZ };

export type LootItemKind = import('./pack8.ts').CacheItem | 'silk' | 'melt' | 'fuel' | 'ammo' | 'raw' | 'organ' | 'scent' | 'blueprint';

export interface LostPackMesh3D {
  group: THREE.Group;
  iceShellMesh: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  snowMoundMesh: THREE.Mesh;
  fuzzyRingMesh: THREE.Mesh;
  fuzzyRingMat: THREE.MeshBasicMaterial;
}

export interface HeatParasite3D extends HeatParasiteLogicState {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  coreMat: THREE.MeshStandardMaterial;
  animPhase: number;
}

export interface OverloadBomber3D extends OverloadBomberLogicState {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  kneeMats: THREE.MeshStandardMaterial[];
  coreMat: THREE.MeshStandardMaterial;
  hitFlashSec: number;
  animPhase: number;
}

export interface CarriageUpgradeVisuals {
  beaconTower: THREE.Group;
  engineBooster: THREE.Group;
  workshopCoil: THREE.Group;
  thermalRings: THREE.Group;
  medbayHalo: THREE.Group;
  mats: Record<'beacon' | 'engine' | 'workshop' | 'thermal_plant' | 'medbay', THREE.MeshStandardMaterial>;
}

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

export interface RandomCover3D {
  id: string;
  group: THREE.Group;
  collider: BoxColliderXZ;
  active: boolean;
}

export interface OrganDrop3D {
  kind: 'organ' | 'silk';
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
  alertStage: EnemyAlertStage;
  suspiciousX: number;
  suspiciousZ: number;
  staggerTimer: number;
  evadeTimer: number;
  stuckTimer: number;
  shockCooldown: number;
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
  staggerTimer: number;
  stuckTimer: number;
  animPhase: number;
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  coreMat: THREE.MeshStandardMaterial;
}

export interface FrostWolf3D extends WolfLogicState {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  eyeMat: THREE.MeshStandardMaterial;
  bodyMat: THREE.MeshStandardMaterial;
  animPhase: number;
  alertStage: EnemyAlertStage;
  suspiciousX: number;
  suspiciousZ: number;
  staggerTimer: number;
  evadeTimer: number;
  stuckTimer: number;
}

export interface Stalker3D extends StalkerLogicState {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  bodyMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
  animPhase: number;
  alertStage: EnemyAlertStage;
  suspiciousX: number;
  suspiciousZ: number;
  staggerTimer: number;
  stuckTimer: number;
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
  emptyHighlightMesh: THREE.Mesh;
  emptyHighlightMat: THREE.MeshBasicMaterial;
  modelGroups: Record<Exclude<InteriorDeviceType, 'empty'>, THREE.Group>;
  ghostGroups: Record<Exclude<InteriorDeviceType, 'empty'>, THREE.Group>;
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
  trainCollider: BoxColliderXZ;
  baseColliders: BoxColliderXZ[];
  colliders: BoxColliderXZ[];
  randomCovers: RandomCover3D[];
  crates: LootCrate3D[];
  beasts: IceBeast3D[];
  organDrops: OrganDrop3D[];
  swarmers: SiegeSwarmer3D[];
  wolves: FrostWolf3D[];
  stalker: Stalker3D;
  // Pack 7 pooled entities & exterior visuals
  lostPackMeshes: LostPackMesh3D[];
  parasites: HeatParasite3D[];
  bombers: OverloadBomber3D[];
  antiHugPerimeter: THREE.LineLoop;
  antiHugPerimeterMat: THREE.LineBasicMaterial;
  carriageUpgradeVisuals: CarriageUpgradeVisuals;
  interiorSlots: InteriorSlot3D[];
  // 4A / 4B Decoupled Exterior Fortress Train vs Enlarged Cutaway Interior Hall!
  trainExteriorGroup: THREE.Group;
  trainInteriorGroup: THREE.Group;
  fireboxGlowMat: THREE.MeshStandardMaterial;
  interiorLights: THREE.PointLight[];
  // Manual & Auto-Sweep stations (Rear Turret & Front Searchlight)
  turretYawGroup: THREE.Group;
  turretMuzzleMesh: THREE.Mesh;
  turretLedMat: THREE.MeshStandardMaterial;
  searchlightYawGroup: THREE.Group;
  searchlightSpot: THREE.SpotLight;
  searchlightBeamMesh: THREE.Mesh;
  searchlightBeamMat: THREE.MeshBasicMaterial;
  // Lighting refs & Pack 6 Thermal Soft Protection Ring
  hemiLight: THREE.HemisphereLight;
  dirLight: THREE.DirectionalLight;
  trainLights: THREE.PointLight[];
  trainHeadlight: THREE.SpotLight;
  poolGlowMesh: THREE.Mesh;
  poolRingMesh: THREE.Mesh;
  poolRingMat: THREE.MeshBasicMaterial;
  poolOuterRingMesh: THREE.Mesh;
  poolOuterRingMat: THREE.MeshBasicMaterial;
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
  tex.repeat.set(12, 11);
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
  const randomCovers: RandomCover3D[] = [];
  const crates: LootCrate3D[] = [];
  const beasts: IceBeast3D[] = [];
  const organDrops: OrganDrop3D[] = [];
  const swarmers: SiegeSwarmer3D[] = [];
  const wolves: FrostWolf3D[] = [];
  const interiorSlots: InteriorSlot3D[] = [];
  const interiorLights: THREE.PointLight[] = [];
  const trainLights: THREE.PointLight[] = [];
  const iceBarrierMats: THREE.MeshStandardMaterial[] = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  // 5B Expanded Station Map (62m x 40m): Fixed POIs + 30-50% Randomized Covers without dead ends!
  const bounds = { minX: -32, maxX: 30, minZ: -12, maxZ: 28 };
  const trackZ = -4.6;
  // 4B Decoupled Enlarged Interior Bounds:
  // Width 5.8m (2.34x of 2.48m), Wall Height 3.7m (1.80x of 2.05m), Length 26.4m (1.36x of 19.4m)
  const interiorBounds = {
    minX: -19.2,
    maxX: 6.4,
    minZ: trackZ - 2.35,
    maxZ: trackZ + 2.35,
    floorY: 1.15,
  };
  const poolCenter = { x: -2.6, z: -0.6 };
  const boardingPoint = { x: -4.4, z: -0.8, radius: 7.6 };
  const interiorDoorPoint = { x: -4.4, z: trackZ + 2.15, radius: 2.1 };
  const chimneyTop = { x: 3.65, y: 4.55, z: trackZ };
  const turretOrigin = { x: -12.9, y: 3.92, z: trackZ };
  const searchlightOrigin = { x: 1.9, y: 3.95, z: trackZ };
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
  dirLight.shadow.camera.far = 85;
  dirLight.shadow.camera.left = -36;
  dirLight.shadow.camera.right = 36;
  dirLight.shadow.camera.top = 30;
  dirLight.shadow.camera.bottom = -30;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  // =========================================================================
  // 2. Snowy Station Ground + Extending Railroad Tracks
  // =========================================================================
  const floorTex = track(createSnowStationFloorTexture());
  const floorMat = track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92, metalness: 0.04 }));
  const floorMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(106, 92)), floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(-1, 0, 7);
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  const steelDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x222f3f, roughness: 0.54, metalness: 0.62 }));
  const steelHullMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.46, metalness: 0.54 }));
  const armorPlateMat = track(new THREE.MeshStandardMaterial({ color: 0x4b5f78, roughness: 0.42, metalness: 0.58 }));
  const rivetSteelMat = track(new THREE.MeshStandardMaterial({ color: 0x94a8be, roughness: 0.34, metalness: 0.82 }));
  const copperPipeMat = track(new THREE.MeshStandardMaterial({ color: 0xc97b42, roughness: 0.36, metalness: 0.74 }));
  const bellowsMat = track(new THREE.MeshStandardMaterial({ color: 0x161d28, roughness: 0.86, metalness: 0.22 }));
  const interiorFloorMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4a3a, roughness: 0.76, metalness: 0.14 }));
  const catwalkMat = track(new THREE.MeshStandardMaterial({ color: 0x465a70, roughness: 0.52, metalness: 0.58 }));
  const interiorWallMat = track(new THREE.MeshStandardMaterial({ color: 0x3a4d64, roughness: 0.62, metalness: 0.32 }));
  const trainAccentMat = track(new THREE.MeshStandardMaterial({ color: 0xa63c22, roughness: 0.46, metalness: 0.38 }));
  const concreteMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.88, metalness: 0.1 }));
  const sleeperMat = track(new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.92, metalness: 0.08 }));
  const railMat = track(new THREE.MeshStandardMaterial({ color: 0x6b7f95, roughness: 0.36, metalness: 0.82 }));
  const snowBankMat = track(new THREE.MeshStandardMaterial({ color: 0x7e95ad, roughness: 0.94, metalness: 0.02 }));
  const frostRimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.26,
      roughness: 0.55,
      metalness: 0.08,
    }),
  );
  const iceCrustMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x93dcf9,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.48,
      roughness: 0.2,
      metalness: 0.18,
    }),
  );
  const fireboxGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffa44d,
      emissive: new THREE.Color(0xff5214),
      emissiveIntensity: 3.8,
      roughness: 0.2,
    }),
  );
  const warmWindowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe094,
      emissive: new THREE.Color(0xff9426),
      emissiveIntensity: 3.8,
      roughness: 0.2,
    }),
  );
  const headlampMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff5d6,
      emissive: new THREE.Color(0xffc966),
      emissiveIntensity: 3.8,
      roughness: 0.2,
    }),
  );

  const ballast = new THREE.Mesh(track(new THREE.BoxGeometry(96, 0.08, 3.6)), concreteMat);
  ballast.position.set(0, 0.04, trackZ);
  ballast.receiveShadow = true;
  scene.add(ballast);

  const railGeo = track(new THREE.BoxGeometry(96, 0.14, 0.12));
  for (const rz of [trackZ - 0.88, trackZ + 0.88]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(0, 0.15, rz);
    rail.receiveShadow = true;
    scene.add(rail);
  }

  const sleeperGeo = track(new THREE.BoxGeometry(0.28, 0.09, 2.55));
  for (let sx = -44; sx <= 44; sx += 1.25) {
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
  // 3A. 4A ARMORED FORTRESS SNOW TRAIN EXTERIOR (甲鐵城概念：純幾何裝甲要塞)
  // =========================================================================
  const trainGroup = new THREE.Group();
  scene.add(trainGroup);

  const trainExteriorGroup = new THREE.Group();
  trainGroup.add(trainExteriorGroup);

  // Shared micro-detail geometries (zero runtime allocations, super low draw overhead!)
  const wheelGeo = track(new THREE.CylinderGeometry(0.46, 0.46, 0.24, 12));
  const hubGeo = track(new THREE.CylinderGeometry(0.18, 0.18, 0.28, 8));
  const rivetGeo = track(new THREE.BoxGeometry(0.08, 0.08, 0.08));
  const pipeFlangeGeo = track(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 8));
  const iceShardSmGeo = track(new THREE.ConeGeometry(0.22, 0.65, 5));
  const iceShardMdGeo = track(new THREE.ConeGeometry(0.32, 0.95, 5));
  const shutterBarGeo = track(new THREE.BoxGeometry(1.18, 0.07, 0.08));

  const addFortressWheels = (parent: THREE.Group, xs: number[]) => {
    for (const wx of xs) {
      for (const wz of [-1.02, 1.02]) {
        const w = new THREE.Mesh(wheelGeo, steelDarkMat);
        w.rotation.x = Math.PI / 2;
        w.position.set(wx, 0.48, wz);
        w.castShadow = true;
        parent.add(w);
        const hub = new THREE.Mesh(hubGeo, rivetSteelMat);
        hub.rotation.x = Math.PI / 2;
        hub.position.set(wx, 0.48, wz);
        parent.add(hub);
      }
    }
    // Connecting heavy drive rod on both sides
    if (xs.length >= 2) {
      const span = Math.abs(xs[xs.length - 1] - xs[0]);
      const midX = (xs[0] + xs[xs.length - 1]) / 2;
      const rodGeo = track(new THREE.BoxGeometry(span, 0.11, 0.08));
      for (const rz of [-1.18, 1.18]) {
        const rod = new THREE.Mesh(rodGeo, rivetSteelMat);
        rod.position.set(midX, 0.48, rz);
        parent.add(rod);
      }
    }
  };

  const addIceCluster = (parent: THREE.Group, x: number, y: number, z: number, scale = 1.0) => {
    const cg = new THREE.Group();
    cg.position.set(x, y, z);
    cg.scale.setScalar(scale);
    const c1 = new THREE.Mesh(iceShardMdGeo, iceCrustMat);
    c1.rotation.set(0.28, 0.4, -0.35);
    c1.position.set(0, 0.25, 0);
    const c2 = new THREE.Mesh(iceShardSmGeo, iceCrustMat);
    c2.rotation.set(-0.35, 1.1, 0.45);
    c2.position.set(0.24, 0.15, 0.16);
    const c3 = new THREE.Mesh(iceShardSmGeo, frostRimMat);
    c3.rotation.set(0.42, -0.8, 0.28);
    c3.position.set(-0.22, 0.12, -0.12);
    cg.add(c1, c2, c3);
    parent.add(cg);
  };

  // --- Armored Fortress Locomotive (車頭: X = -1.6 .. +6.6) ---
  const loco = new THREE.Group();
  loco.position.set(1.8, 0, trackZ);

  // Heavy lower armored frame + sloped side skirt guards
  const locoFrame = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.68, 2.86)), steelDarkMat);
  locoFrame.position.set(0.1, 0.84, 0);
  locoFrame.castShadow = true;
  locoFrame.receiveShadow = true;
  loco.add(locoFrame);

  const skirtGeo = track(new THREE.BoxGeometry(6.8, 0.64, 0.16));
  for (const side of [-1, 1]) {
    const sk = new THREE.Mesh(skirtGeo, armorPlateMat);
    sk.position.set(0.1, 0.82, side * 1.48);
    sk.rotation.x = side * 0.22;
    sk.castShadow = true;
    loco.add(sk);
    // Frosted snow edge along lower skirt
    const skFrost = new THREE.Mesh(track(new THREE.BoxGeometry(6.5, 0.1, 0.14)), frostRimMat);
    skFrost.position.set(0.1, 1.12, side * 1.46);
    loco.add(skFrost);
  }

  // Massive Cylindrical Iron Boiler + 4 Riveted Steel Hoops!
  const boiler = new THREE.Mesh(track(new THREE.CylinderGeometry(1.06, 1.12, 4.1, 16)), steelHullMat);
  boiler.rotation.z = Math.PI / 2;
  boiler.position.set(1.35, 2.18, 0);
  boiler.castShadow = true;
  boiler.receiveShadow = true;
  loco.add(boiler);

  // Nose boiler armored cap + central star plate
  const boilerCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.86, 1.06, 0.42, 16)), steelDarkMat);
  boilerCap.rotation.z = -Math.PI / 2;
  boilerCap.position.set(3.55, 2.18, 0);
  loco.add(boilerCap);

  const ringGeo = track(new THREE.CylinderGeometry(1.16, 1.16, 0.2, 16));
  for (const rx of [-0.15, 0.9, 1.95, 2.95]) {
    const ring = new THREE.Mesh(ringGeo, trainAccentMat);
    ring.rotation.z = Math.PI / 2;
    ring.position.set(rx, 2.18, 0);
    loco.add(ring);
    // 8 metallic rivets studded around each steel boiler hoop!
    for (let r = 0; r < 8; r++) {
      const ang = (r / 8) * Math.PI * 2;
      const stud = new THREE.Mesh(rivetGeo, rivetSteelMat);
      stud.position.set(rx, 2.18 + Math.sin(ang) * 1.18, Math.cos(ang) * 1.18);
      loco.add(stud);
    }
  }

  // Boiler pressure dome + brass safety steam pipes on both flanks
  const dome = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.48, 0.52, 12)), armorPlateMat);
  dome.position.set(0.45, 3.25, 0);
  dome.castShadow = true;
  loco.add(dome);

  const locoPipeGeo = track(new THREE.CylinderGeometry(0.085, 0.085, 4.4, 8));
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(locoPipeGeo, copperPipeMat);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(1.2, 1.88, side * 1.24);
    loco.add(pipe);
    for (const fx of [0.0, 1.4, 2.7]) {
      const fl = new THREE.Mesh(pipeFlangeGeo, steelDarkMat);
      fl.rotation.z = Math.PI / 2;
      fl.position.set(fx, 1.88, side * 1.24);
      loco.add(fl);
    }
  }

  // Glowing Firebox Louver Vents (爐火通風口發光 — clearly visible on BOTH sides!)
  const louverFrameGeo = track(new THREE.BoxGeometry(0.44, 0.56, 0.16));
  const louverGlowGeo = track(new THREE.BoxGeometry(0.32, 0.42, 0.18));
  for (const side of [-1, 1]) {
    for (const vx of [-0.55, 0.05, 0.65, 1.25]) {
      const frame = new THREE.Mesh(louverFrameGeo, steelDarkMat);
      frame.position.set(vx, 1.48, side * 1.42);
      const glow = new THREE.Mesh(louverGlowGeo, fireboxGlowMat);
      glow.position.set(vx, 1.48, side * 1.46);
      loco.add(frame, glow);
    }
  }

  // Flared Horn Smokestack (喇叭煙囪!)
  const stackBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.44, 0.55, 12)), steelDarkMat);
  stackBase.position.set(1.85, 3.22, 0);
  const stackNeck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.32, 0.58, 12)), armorPlateMat);
  stackNeck.position.set(1.85, 3.72, 0);
  stackNeck.castShadow = true;
  const stackBell = new THREE.Mesh(track(new THREE.CylinderGeometry(0.58, 0.3, 0.54, 14)), trainAccentMat);
  stackBell.position.set(1.85, 4.18, 0);
  stackBell.castShadow = true;
  const stackRim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.62, 0.58, 0.12, 14)), copperPipeMat);
  stackRim.position.set(1.85, 4.46, 0);
  loco.add(stackBase, stackNeck, stackBell, stackRim);

  // Sloped Armored Ramming Plow / Snow-Cutter Prow (斜面衝角＋排雪鏟!)
  const prowGroup = new THREE.Group();
  prowGroup.position.set(3.85, 0, 0);
  const mainWedge = new THREE.Mesh(track(new THREE.ConeGeometry(1.72, 2.35, 4)), trainAccentMat);
  mainWedge.rotation.z = -Math.PI / 2;
  mainWedge.rotation.x = Math.PI / 4;
  mainWedge.position.set(0.45, 1.12, 0);
  mainWedge.castShadow = true;
  prowGroup.add(mainWedge);

  // Heavy angled steel cheek ram blades + serrated central ram horn!
  const cheekGeo = track(new THREE.BoxGeometry(1.75, 1.28, 0.2));
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(cheekGeo, armorPlateMat);
    cheek.position.set(0.18, 1.08, side * 0.92);
    cheek.rotation.y = side * -0.44;
    cheek.rotation.x = side * 0.18;
    cheek.castShadow = true;
    prowGroup.add(cheek);
  }
  const ramSpine = new THREE.Mesh(track(new THREE.BoxGeometry(2.15, 0.36, 0.26)), rivetSteelMat);
  ramSpine.position.set(0.65, 1.06, 0);
  ramSpine.rotation.z = -0.22;
  ramSpine.castShadow = true;
  prowGroup.add(ramSpine);

  const upperRamShield = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 1.18, 2.3)), steelDarkMat);
  upperRamShield.position.set(-0.35, 1.68, 0);
  upperRamShield.rotation.z = 0.36;
  prowGroup.add(upperRamShield);
  loco.add(prowGroup);

  // Prow Heavy Armored Headlamp + Side Floodlights
  const lampHousing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.38, 0.42, 0.56, 12)), steelDarkMat);
  lampHousing.rotation.z = Math.PI / 2;
  lampHousing.position.set(3.45, 2.42, 0);
  const lampLens = new THREE.Mesh(track(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 12)), headlampMat);
  lampLens.rotation.z = Math.PI / 2;
  lampLens.position.set(3.75, 2.42, 0);
  loco.add(lampHousing, lampLens);

  // Armored Cab (Rear of Locomotive) with Upward Arched Roof & Glowing Slotted Visor Windows
  const cabBody = new THREE.Mesh(track(new THREE.BoxGeometry(3.25, 2.22, 2.86)), steelHullMat);
  cabBody.position.set(-2.0, 2.22, 0);
  cabBody.castShadow = true;
  cabBody.receiveShadow = true;
  loco.add(cabBody);

  const cabArchRoof = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.52, 1.52, 3.42, 14, 1, false, 0, Math.PI)),
    trainAccentMat,
  );
  cabArchRoof.rotation.z = Math.PI / 2;
  cabArchRoof.scale.set(0.46, 1, 1);
  cabArchRoof.position.set(-2.0, 3.28, 0);
  cabArchRoof.castShadow = true;
  loco.add(cabArchRoof);

  // Cab armored visor windows with horizontal shutter bar!
  for (const side of [-1, 1]) {
    const cabWin = new THREE.Mesh(track(new THREE.BoxGeometry(1.42, 0.54, 0.1)), warmWindowMat);
    cabWin.position.set(-2.0, 2.52, side * 1.46);
    const bar = new THREE.Mesh(shutterBarGeo, steelDarkMat);
    bar.position.set(-2.0, 2.52, side * 1.52);
    const visor = new THREE.Mesh(track(new THREE.BoxGeometry(1.58, 0.14, 0.28)), armorPlateMat);
    visor.position.set(-2.0, 2.86, side * 1.52);
    loco.add(cabWin, bar, visor);
  }

  // Hull Ice Crystals & Frost Encrustation on Locomotive!
  addIceCluster(loco, 3.45, 0.55, 1.35, 1.15);
  addIceCluster(loco, 3.45, 0.55, -1.35, 1.0);
  addIceCluster(loco, 0.9, 3.15, 1.05, 0.82);
  addIceCluster(loco, -2.9, 3.48, 1.28, 0.78);

  addFortressWheels(loco, [-2.7, -1.35, 0.35, 1.75]);
  trainExteriorGroup.add(loco);

  // --- Accordion Bellows Couplers (風琴連接處 between Loco<->Mid and Mid<->Rear!) ---
  const bellowsRibGeo = track(new THREE.BoxGeometry(0.16, 2.35, 2.48));
  const bellowsCoreGeo = track(new THREE.BoxGeometry(1.05, 2.15, 2.25));
  for (const bx of [-2.05, -9.25]) {
    const bg = new THREE.Group();
    bg.position.set(bx, 2.15, trackZ);
    bg.add(new THREE.Mesh(bellowsCoreGeo, bellowsMat));
    for (let r = -2; r <= 2; r++) {
      const rib = new THREE.Mesh(bellowsRibGeo, r % 2 === 0 ? steelDarkMat : bellowsMat);
      rib.position.x = r * 0.21;
      rib.castShadow = true;
      bg.add(rib);
    }
    addIceCluster(bg, 0, -1.15, 1.22, 0.75);
    trainExteriorGroup.add(bg);
  }

  // --- Armored Fortress Carriages (中車廂 X=-5.6 & 後車廂 X=-12.9) ---
  const carArchRoofGeo = track(new THREE.CylinderGeometry(1.5, 1.5, 6.56, 14, 1, false, 0, Math.PI));
  const carSpineGeo = track(new THREE.BoxGeometry(6.48, 0.2, 0.44));
  const carPilasterGeo = track(new THREE.BoxGeometry(0.24, 2.32, 3.02));
  const carSteamPipeGeo = track(new THREE.CylinderGeometry(0.08, 0.08, 6.1, 8));
  const carSlitWinGeo = track(new THREE.BoxGeometry(1.16, 0.42, 0.1));
  const carFrostEaveGeo = track(new THREE.BoxGeometry(6.55, 0.11, 0.22));
  const carArmorSkirtGeo = track(new THREE.BoxGeometry(6.52, 0.68, 0.18));

  for (const [cx, isBoardingCar] of [[-5.6, true], [-12.9, false]] as Array<[number, boolean]>) {
    const car = new THREE.Group();
    car.position.set(cx, 0, trackZ);

    // Armored undercarriage chassis + sloped lower skirts
    const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(6.6, 0.56, 2.74)), steelDarkMat);
    chassis.position.set(0, 0.78, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    car.add(chassis);

    // Main armored fortress hull
    const hull = new THREE.Mesh(track(new THREE.BoxGeometry(6.44, 2.15, 2.8)), steelHullMat);
    hull.position.set(0, 2.14, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    car.add(hull);

    // Curved Arched Fortress Roof (弧形車頂 facing straight UP +Y!) + raised spine + frost eaves!
    const archRoof = new THREE.Mesh(carArchRoofGeo, trainAccentMat);
    archRoof.rotation.z = Math.PI / 2;
    archRoof.scale.set(0.46, 1, 1);
    archRoof.position.set(0, 3.2, 0);
    archRoof.castShadow = true;
    car.add(archRoof);

    const roofSpine = new THREE.Mesh(carSpineGeo, steelDarkMat);
    roofSpine.position.set(0, 3.9, 0);
    car.add(roofSpine);

    // Vertical armored rib pilasters + rivets along both flanks
    for (const px of [-2.85, -1.0, 1.0, 2.85]) {
      const pilaster = new THREE.Mesh(carPilasterGeo, armorPlateMat);
      pilaster.position.set(px, 2.14, 0);
      pilaster.castShadow = true;
      car.add(pilaster);
      for (const side of [-1, 1]) {
        for (const ry of [1.35, 2.15, 2.95]) {
          const rv = new THREE.Mesh(rivetGeo, rivetSteelMat);
          rv.position.set(px, ry, side * 1.54);
          car.add(rv);
        }
      }
    }

    // Sloped side armor skirts + exposed copper steam pipes + frost eaves!
    for (const side of [-1, 1]) {
      const sk = new THREE.Mesh(carArmorSkirtGeo, armorPlateMat);
      sk.position.set(0, 0.94, side * 1.46);
      sk.rotation.x = side * 0.18;
      sk.castShadow = true;
      car.add(sk);

      const pipe = new THREE.Mesh(carSteamPipeGeo, copperPipeMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, 1.42, side * 1.52);
      car.add(pipe);

      const frostEave = new THREE.Mesh(carFrostEaveGeo, frostRimMat);
      frostEave.position.set(0, 3.24, side * 1.46);
      car.add(frostEave);

      // Recessed Armored Window Slits with Warm Molten Glow (裝甲窗縫暖光!)
      for (const wx of [-1.92, 0, 1.92]) {
        const slit = new THREE.Mesh(carSlitWinGeo, warmWindowMat);
        slit.position.set(wx, 2.42, side * 1.46);
        const bar = new THREE.Mesh(shutterBarGeo, steelDarkMat);
        bar.position.set(wx, 2.42, side * 1.52);
        const hood = new THREE.Mesh(track(new THREE.BoxGeometry(1.26, 0.12, 0.24)), armorPlateMat);
        hood.position.set(wx, 2.68, side * 1.5);
        car.add(slit, bar, hood);
      }
    }

    if (isBoardingCar) {
      const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.42, 1.78, 0.2)), steelDarkMat);
      doorFrame.position.set(1.2, 1.78, 1.45);
      const doorLight = new THREE.Mesh(track(new THREE.BoxGeometry(1.06, 1.45, 0.1)), warmWindowMat);
      doorLight.position.set(1.2, 1.78, 1.52);
      car.add(doorFrame, doorLight);
    }

    // Ice crystal clusters clinging to armored carriage hull!
    addIceCluster(car, -2.5, 0.65, 1.48, 0.95);
    addIceCluster(car, 2.3, 3.28, 1.38, 0.78);
    addIceCluster(car, -0.4, 3.32, -1.36, 0.85);

    addFortressWheels(car, [-2.25, -1.25, 1.25, 2.25]);
    trainExteriorGroup.add(car);
  }

  // --- Rear Car Manual Twin-Barrel Armored Turret (on trainExteriorGroup!) ---
  const turretLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: new THREE.Color(0x16a34a),
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
  );
  const turretMount = new THREE.Group();
  turretMount.position.set(turretOrigin.x, 3.72, trackZ);
  const turretPedestal = new THREE.Mesh(track(new THREE.CylinderGeometry(0.68, 0.84, 0.44, 12)), steelDarkMat);
  turretPedestal.position.y = 0.22;
  turretMount.add(turretPedestal);

  const turretYawGroup = new THREE.Group();
  turretYawGroup.position.y = 0.56;
  const turretHead = new THREE.Mesh(track(new THREE.BoxGeometry(1.02, 0.58, 1.04)), armorPlateMat);
  turretHead.castShadow = true;
  turretYawGroup.add(turretHead);
  const barrelGeo = track(new THREE.CylinderGeometry(0.08, 0.095, 1.48, 8));
  for (const bx of [-0.24, 0.24]) {
    const barrel = new THREE.Mesh(barrelGeo, steelDarkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(bx, 0.05, 0.94);
    turretYawGroup.add(barrel);
  }
  const turretLed = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 10, 8)), turretLedMat);
  turretLed.position.set(0, 0.38, -0.15);
  turretYawGroup.add(turretLed);

  const turretMuzzleMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.26, 8, 8)),
    track(new THREE.MeshBasicMaterial({ color: 0xfef08a })),
  );
  turretMuzzleMesh.position.set(0, 0.05, 1.72);
  turretMuzzleMesh.visible = false;
  turretYawGroup.add(turretMuzzleMesh);
  turretMount.add(turretYawGroup);
  trainExteriorGroup.add(turretMount);

  // --- Front Locomotive Manual Armored Searchlight (on trainExteriorGroup!) ---
  const searchlightYawGroup = new THREE.Group();
  searchlightYawGroup.position.set(searchlightOrigin.x, searchlightOrigin.y, trackZ);
  const slBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.42, 0.3, 10)), steelDarkMat);
  slBase.position.y = -0.22;
  const slHousing = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.38, 0.72, 10)), armorPlateMat);
  slHousing.rotation.x = Math.PI / 2;
  const slLens = new THREE.Mesh(track(new THREE.CylinderGeometry(0.27, 0.27, 0.08, 10)), headlampMat);
  slLens.rotation.x = Math.PI / 2;
  slLens.position.z = 0.38;
  searchlightYawGroup.add(slBase, slHousing, slLens);
  trainExteriorGroup.add(searchlightYawGroup);

  const searchlightSpot = new THREE.SpotLight(0xfff4d6, 0, cfg.searchlightDistance, SEARCHLIGHT_HALF_ANGLE, 0.42, 1.2);
  searchlightSpot.position.set(searchlightOrigin.x, searchlightOrigin.y, trackZ);
  searchlightSpot.target.position.set(searchlightOrigin.x, 0, trackZ + 12);
  searchlightSpot.castShadow = false;
  scene.add(searchlightSpot);
  scene.add(searchlightSpot.target);

  // Ground indicator matches the searchlight hit test, including during overload.
  const beamShape = new THREE.Shape();
  beamShape.moveTo(0, 0);
  const beamSegs = 20;
  const beamHalfAngle = SEARCHLIGHT_HALF_ANGLE;
  for (let i = 0; i <= beamSegs; i++) {
    const a = -beamHalfAngle + (i / beamSegs) * beamHalfAngle * 2;
    beamShape.lineTo(Math.sin(a), Math.cos(a));
  }
  beamShape.closePath();
  const beamGeo = track(new THREE.ShapeGeometry(beamShape));
  beamGeo.rotateX(Math.PI / 2); // Lay flat on XZ plane pointing along +Z!
  const searchlightBeamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const searchlightBeamMesh = new THREE.Mesh(beamGeo, searchlightBeamMat);
  searchlightBeamMesh.position.set(searchlightOrigin.x, 0.045, trackZ);
  searchlightBeamMesh.scale.set(cfg.searchlightDistance, 1, cfg.searchlightDistance);
  searchlightBeamMesh.visible = true;
  scene.add(searchlightBeamMesh);

  const trainCollider: BoxColliderXZ = {
    id: 'snow_train',
    minX: -16.4,
    maxX: 6.5,
    minZ: trackZ - 1.65,
    maxZ: trackZ + 1.65,
    blocksBullets: true,
  };
  colliders.push(trainCollider);

  // =========================================================================
  // 3B. 4B DECOUPLED ENLARGED CUTAWAY INTERIOR HALL (2.34x W · 1.8x H · 1.36x L!)
  // =========================================================================
  const trainInteriorGroup = new THREE.Group();
  trainInteriorGroup.visible = false; // Decoupled: shown ONLY when inside interior cutaway!
  scene.add(trainInteriorGroup);

  const intLen = 26.8;
  const intW = 5.8;
  const intH = 3.7;
  const intCenterX = -6.4;

  // Heavy armored plinth foundation beneath enlarged cabin deck
  const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(intLen + 0.6, 0.88, intW + 0.4)), steelDarkMat);
  plinth.position.set(intCenterX, 0.66, trackZ);
  plinth.receiveShadow = true;
  trainInteriorGroup.add(plinth);

  // Spacious timber + riveted steel floor deck (5.8m wide!)
  const interiorDeck = new THREE.Mesh(track(new THREE.BoxGeometry(intLen, 0.16, intW)), interiorFloorMat);
  interiorDeck.position.set(intCenterX, interiorBounds.floorY - 0.08, trackZ);
  interiorDeck.receiveShadow = true;
  trainInteriorGroup.add(interiorDeck);

  // Wide central double-lane steel-grate aisle (2.1m clear walkway for 2+ people side-by-side!)
  const centralAisle = new THREE.Mesh(track(new THREE.BoxGeometry(intLen - 1.0, 0.025, 2.05)), catwalkMat);
  centralAisle.position.set(intCenterX, interiorBounds.floorY + 0.015, trackZ);
  centralAisle.receiveShadow = true;
  trainInteriorGroup.add(centralAisle);

  // Yellow safety border rails framing the wide double-lane aisle
  const aisleLineGeo = track(new THREE.BoxGeometry(intLen - 1.2, 0.03, 0.09));
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(aisleLineGeo, stripeMat);
    line.position.set(intCenterX, interiorBounds.floorY + 0.022, trackZ + side * 1.02);
    trainInteriorGroup.add(line);
  }

  // Front / Mid / Rear colored floor zone carpets on North & South equipment bays!
  const addEnlargedZoneStrip = (cx: number, width: number, colorHex: number) => {
    const zMat = track(
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: new THREE.Color(colorHex),
        emissiveIntensity: 0.24,
        roughness: 0.82,
      }),
    );
    for (const side of [-1, 1]) {
      const bay = new THREE.Mesh(track(new THREE.BoxGeometry(width, 0.02, 1.65)), zMat);
      bay.position.set(cx, interiorBounds.floorY + 0.012, trackZ + side * 1.92);
      trainInteriorGroup.add(bay);
    }
  };
  addEnlargedZoneStrip(3.6, 5.8, 0x9a3412);    // 前 FRONT
  addEnlargedZoneStrip(-4.4, 9.6, 0x0e4a6b);   // 中 MID
  addEnlargedZoneStrip(-14.6, 10.0, 0x14532d); // 後 REAR

  // Airlock boarding mat on South (+Z) Mid Car doorway
  const doorMat = new THREE.Mesh(
    track(new THREE.BoxGeometry(2.1, 0.04, 0.85)),
    track(new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: new THREE.Color(0xd97706), emissiveIntensity: 0.72 })),
  );
  doorMat.position.set(interiorDoorPoint.x, interiorBounds.floorY + 0.02, trackZ + 2.38);
  trainInteriorGroup.add(doorMat);

  // Tall 3.7m Back (-Z) Armored Cutaway Wall + Rib Arches + Exposed Interior Steam Pipes + Wall Lamps!
  const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(intLen, intH, 0.24)), interiorWallMat);
  backWall.position.set(intCenterX, interiorBounds.floorY + intH / 2, trackZ - intW / 2 - 0.1);
  backWall.receiveShadow = true;
  trainInteriorGroup.add(backWall);

  // Heavy structural cutaway ceiling ribs arcing forward from the tall back wall
  const ribVGeo = track(new THREE.BoxGeometry(0.32, intH, 0.34));
  const ribTopGeo = track(new THREE.BoxGeometry(0.32, 0.28, 1.55));
  const wallLampGeo = track(new THREE.BoxGeometry(0.7, 0.24, 0.16));
  for (let rx = -18.8; rx <= 6.2; rx += 4.2) {
    const rv = new THREE.Mesh(ribVGeo, armorPlateMat);
    rv.position.set(rx, interiorBounds.floorY + intH / 2, trackZ - intW / 2 + 0.08);
    const rt = new THREE.Mesh(ribTopGeo, trainAccentMat);
    rt.position.set(rx, interiorBounds.floorY + intH - 0.12, trackZ - intW / 2 + 0.75);
    trainInteriorGroup.add(rv, rt);

    // Glowing armored sconce between ribs
    if (rx < 5) {
      const lamp = new THREE.Mesh(wallLampGeo, warmWindowMat);
      lamp.position.set(rx + 2.1, interiorBounds.floorY + intH - 0.75, trackZ - intW / 2 + 0.08);
      trainInteriorGroup.add(lamp);
    }
  }

  // Interior overhead brass steam conduit running full length along back wall
  const intPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, intLen - 0.8, 8)), copperPipeMat);
  intPipe.rotation.z = Math.PI / 2;
  intPipe.position.set(intCenterX, interiorBounds.floorY + intH - 0.35, trackZ - intW / 2 + 0.22);
  trainInteriorGroup.add(intPipe);

  // Open archway zone bulkheads (between Front/Mid at X=+0.5 and Mid/Rear at X=-9.5) leaving wide 2.4m central doorway!
  const sideBulkGeo = track(new THREE.BoxGeometry(0.28, intH, 1.68));
  const lintelGeo = track(new THREE.BoxGeometry(0.32, 0.65, intW));
  for (const bx of [0.5, -9.5]) {
    for (const side of [-1, 1]) {
      const sb = new THREE.Mesh(sideBulkGeo, armorPlateMat);
      sb.position.set(bx, interiorBounds.floorY + intH / 2, trackZ + side * (intW / 2 - 0.84));
      trainInteriorGroup.add(sb);
    }
    const lintel = new THREE.Mesh(lintelGeo, trainAccentMat);
    lintel.position.set(bx, interiorBounds.floorY + intH - 0.32, trackZ);
    trainInteriorGroup.add(lintel);
  }

  // Front (+X) Locomotive Furnace Bulkhead with Glowing Firebox Boiler Core + Rear (-X) End Wall!
  const frontBulkhead = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, intH, intW)), armorPlateMat);
  frontBulkhead.position.set(intCenterX + intLen / 2, interiorBounds.floorY + intH / 2, trackZ);
  trainInteriorGroup.add(frontBulkhead);
  const indoorFurnaceCore = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.05, 0.7, 14)), fireboxGlowMat);
  indoorFurnaceCore.rotation.z = Math.PI / 2;
  indoorFurnaceCore.position.set(intCenterX + intLen / 2 - 0.32, interiorBounds.floorY + 1.45, trackZ);
  trainInteriorGroup.add(indoorFurnaceCore);

  const rearBulkhead = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, intH, intW)), interiorWallMat);
  rearBulkhead.position.set(intCenterX - intLen / 2, interiorBounds.floorY + intH / 2, trackZ);
  trainInteriorGroup.add(rearBulkhead);

  // Low cutaway lip along +Z edge so 45° dollhouse view is unobstructed
  const frontLip = new THREE.Mesh(track(new THREE.BoxGeometry(intLen, 0.42, 0.2)), steelDarkMat);
  frontLip.position.set(intCenterX, interiorBounds.floorY + 0.21, trackZ + intW / 2 + 0.06);
  trainInteriorGroup.add(frontLip);

  // Automatic Interior Lights (5A Brighter Enlarged Cabin: Warm Bright Yellow normally, Pulsing Red Alarm during Siege!)
  for (const ix of [4.0, -1.2, -6.4, -12.0, -17.2]) {
    const il = new THREE.PointLight(0xffe4b3, 42, 24, 1.25);
    il.position.set(ix, interiorBounds.floorY + 3.45, trackZ + 0.35);
    il.castShadow = false;
    trainInteriorGroup.add(il);
    interiorLights.push(il);
  }

  // =========================================================================
  // 3C. Five Staggered Interior Equipment Slots (錯位擺放 + 5A 空槽高亮 + 半透明預覽)
  // =========================================================================
  const slotSpecs: Array<{ id: string; zone: CarriageZone; x: number; z: number; defaultDevice: InteriorDeviceType }> = [
    { id: 'slot_front', zone: 'front', x: 3.6, z: trackZ - 1.68, defaultDevice: 'searchlight' },
    { id: 'slot_mid_1', zone: 'mid', x: -2.0, z: trackZ - 1.68, defaultDevice: 'thaw' },
    { id: 'slot_mid_2', zone: 'mid', x: -6.8, z: trackZ + 1.65, defaultDevice: 'processor' },
    { id: 'slot_rear_1', zone: 'rear', x: -12.4, z: trackZ - 1.68, defaultDevice: 'turret' },
    { id: 'slot_rear_2', zone: 'rear', x: -16.8, z: trackZ + 1.65, defaultDevice: 'empty' },
  ];

  // Enlarged 1.45x shared slot device geometries (ZERO dynamic new Geometry when switching!)
  const padGeo = track(new THREE.BoxGeometry(2.35, 0.1, 1.52));
  const emptyFrameGeo = track(new THREE.RingGeometry(0.92, 1.18, 4));
  const ledGeo = track(new THREE.SphereGeometry(0.18, 10, 8));
  const boxMdGeo = track(new THREE.BoxGeometry(1.52, 1.32, 1.12));
  const cylMdGeo = track(new THREE.CylinderGeometry(0.54, 0.62, 1.42, 12));
  const medCrossHGeo = track(new THREE.BoxGeometry(0.64, 0.18, 0.1));
  const medCrossVGeo = track(new THREE.BoxGeometry(0.18, 0.64, 0.1));

  const matCyan = track(new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: new THREE.Color(0x0369a1), emissiveIntensity: 0.65 }));
  const matAmber = track(new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: new THREE.Color(0xb45309), emissiveIntensity: 0.6 }));
  const matMed = track(new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: new THREE.Color(0x059669), emissiveIntensity: 0.65 }));
  const matHeat = track(new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: new THREE.Color(0xea580c), emissiveIntensity: 1.3 }));
  const matStore = track(new THREE.MeshStandardMaterial({ color: 0x8b5cf6, emissive: new THREE.Color(0x6d28d9), emissiveIntensity: 0.6 }));
  const ghostMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 1.45,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      roughness: 0.2,
    }),
  );

  for (const sp of slotSpecs) {
    const sg = new THREE.Group();
    sg.position.set(sp.x, interiorBounds.floorY, sp.z);

    const padMat = track(
      new THREE.MeshStandardMaterial({
        color: sp.zone === 'front' ? 0x9a3412 : sp.zone === 'mid' ? 0x075985 : 0x166534,
        roughness: 0.6,
        metalness: 0.4,
      }),
    );
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.y = 0.05;
    sg.add(pad);

    // 5A #9 Empty Slot Glowing Floor Highlight Frame!
    const emptyHighlightMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const emptyHighlightMesh = new THREE.Mesh(emptyFrameGeo, emptyHighlightMat);
    emptyHighlightMesh.rotation.x = -Math.PI / 2;
    emptyHighlightMesh.rotation.z = Math.PI / 4;
    emptyHighlightMesh.scale.set(1.42, 0.94, 1);
    emptyHighlightMesh.position.y = 0.13;
    emptyHighlightMesh.visible = sp.defaultDevice === 'empty';
    sg.add(emptyHighlightMesh);

    const ledMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: new THREE.Color(0x22c55e),
        emissiveIntensity: 1.6,
      }),
    );
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(0.88, 1.65, 0.45);
    sg.add(led);

    const makeDevGroup = (type: Exclude<InteriorDeviceType, 'empty'>, isGhost: boolean): THREE.Group => {
      const g = new THREE.Group();
      const useMat = (solid: THREE.Material) => (isGhost ? ghostMat : solid);
      if (type === 'thaw') {
        const tank = new THREE.Mesh(cylMdGeo, useMat(matCyan));
        tank.position.y = 0.78;
        const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.66, 0.66, 0.16, 12)), useMat(steelDarkMat));
        cap.position.y = 1.5;
        g.add(tank, cap);
      } else if (type === 'processor') {
        const press = new THREE.Mesh(boxMdGeo, useMat(matAmber));
        press.position.y = 0.74;
        const pipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.14, 1.5, 8)), useMat(copperPipeMat));
        pipe.position.set(0.55, 0.9, -0.3);
        g.add(press, pipe);
      } else if (type === 'turret') {
        const consoleBox = new THREE.Mesh(boxMdGeo, useMat(steelDarkMat));
        consoleBox.position.y = 0.68;
        const barrelMini = new THREE.Mesh(cylMdGeo, useMat(trainAccentMat));
        barrelMini.rotation.x = Math.PI / 2;
        barrelMini.scale.set(0.45, 0.85, 0.45);
        barrelMini.position.set(0, 1.38, 0.25);
        g.add(consoleBox, barrelMini);
      } else if (type === 'medbay') {
        const bed = new THREE.Mesh(boxMdGeo, useMat(matMed));
        bed.position.y = 0.64;
        const ch = new THREE.Mesh(medCrossHGeo, useMat(headlampMat));
        ch.position.set(0, 0.82, 0.58);
        const cv = new THREE.Mesh(medCrossVGeo, useMat(headlampMat));
        cv.position.set(0, 0.82, 0.58);
        g.add(bed, ch, cv);
      } else if (type === 'searchlight') {
        const desk = new THREE.Mesh(boxMdGeo, useMat(armorPlateMat));
        desk.position.y = 0.66;
        const lamp = new THREE.Mesh(cylMdGeo, useMat(headlampMat));
        lamp.scale.set(0.62, 0.5, 0.62);
        lamp.position.y = 1.44;
        g.add(desk, lamp);
      } else if (type === 'storage') {
        const rack = new THREE.Mesh(boxMdGeo, useMat(matStore));
        rack.position.y = 0.78;
        const frame = new THREE.Mesh(track(new THREE.BoxGeometry(1.62, 0.16, 1.2)), useMat(rivetSteelMat));
        frame.position.y = 1.46;
        g.add(rack, frame);
      } else if (type === 'heater') {
        const stove = new THREE.Mesh(cylMdGeo, useMat(matHeat));
        stove.position.y = 0.78;
        const flue = new THREE.Mesh(track(new THREE.CylinderGeometry(0.22, 0.24, 1.4, 8)), useMat(copperPipeMat));
        flue.position.y = 1.95;
        g.add(stove, flue);
      }
      g.visible = !isGhost && sp.defaultDevice === type;
      sg.add(g);
      return g;
    };

    const modelGroups: Record<Exclude<InteriorDeviceType, 'empty'>, THREE.Group> = {
      thaw: makeDevGroup('thaw', false),
      processor: makeDevGroup('processor', false),
      turret: makeDevGroup('turret', false),
      medbay: makeDevGroup('medbay', false),
      searchlight: makeDevGroup('searchlight', false),
      storage: makeDevGroup('storage', false),
      heater: makeDevGroup('heater', false),
    };
    const ghostGroups: Record<Exclude<InteriorDeviceType, 'empty'>, THREE.Group> = {
      thaw: makeDevGroup('thaw', true),
      processor: makeDevGroup('processor', true),
      turret: makeDevGroup('turret', true),
      medbay: makeDevGroup('medbay', true),
      searchlight: makeDevGroup('searchlight', true),
      storage: makeDevGroup('storage', true),
      heater: makeDevGroup('heater', true),
    };

    trainInteriorGroup.add(sg);
    interiorSlots.push({
      id: sp.id,
      zone: sp.zone,
      x: sp.x,
      z: sp.z,
      device: sp.defaultDevice,
      group: sg,
      padMat,
      ledMat,
      emptyHighlightMesh,
      emptyHighlightMat,
      modelGroups,
      ghostGroups,
    });
  }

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

  const poolRingGeo = track(new THREE.RingGeometry(0.968, 1.0, 64));
  const poolRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffa040,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const poolRingMesh = new THREE.Mesh(poolRingGeo, poolRingMat);
  poolRingMesh.rotation.x = -Math.PI / 2;
  poolRingMesh.position.set(poolCenter.x, 0.024, poolCenter.z);
  poolRingMesh.scale.set(cfg.lightPoolRadius, cfg.lightPoolRadius, 1);
  scene.add(poolRingMesh);

  // Pack 6 #4A: Outer Thermal Radiation Aura Ring (pulses outward with Thermal Heat!)
  const poolOuterRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const poolOuterRingMesh = new THREE.Mesh(track(new THREE.RingGeometry(0.86, 1.0, 64)), poolOuterRingMat);
  poolOuterRingMesh.rotation.x = -Math.PI / 2;
  poolOuterRingMesh.position.set(poolCenter.x, 0.019, poolCenter.z);
  poolOuterRingMesh.scale.set(cfg.lightPoolRadius, cfg.lightPoolRadius, 1);
  scene.add(poolOuterRingMesh);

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
  for (const [px, pz] of [[-12, 5.4], [8.5, 4.2], [-4.5, 16.2], [11.5, 15.8], [-22, 14.5], [22, 14.5]]) {
    const pole = new THREE.Mesh(poleGeo, steelDarkMat);
    pole.position.set(px, 2.1, pz);
    pole.castShadow = true;
    scene.add(pole);
  }

  // 5B 10 Pre-Built Toggleable Randomized Cover Anchors (30-50% active per station, NEVER blocks corridors!)
  const randomCoverSpecs: Array<{ id: string; x: number; z: number; w: number; h: number; d: number }> = [
    { id: 'rcover_0', x: -21.5, z: 4.8, w: 3.2, h: 1.9, d: 1.8 },
    { id: 'rcover_1', x: -23.0, z: 14.8, w: 2.2, h: 2.0, d: 3.6 },
    { id: 'rcover_2', x: -13.2, z: 19.8, w: 3.8, h: 1.9, d: 1.8 },
    { id: 'rcover_3', x: -4.2, z: 21.8, w: 3.6, h: 2.0, d: 1.8 },
    { id: 'rcover_4', x: 5.5, z: 19.5, w: 3.4, h: 1.9, d: 2.0 },
    { id: 'rcover_5', x: 16.8, z: 17.6, w: 3.6, h: 2.0, d: 1.8 },
    { id: 'rcover_6', x: 22.4, z: 9.8, w: 2.0, h: 2.1, d: 3.6 },
    { id: 'rcover_7', x: 21.2, z: 2.4, w: 3.0, h: 1.8, d: 1.8 },
    { id: 'rcover_8', x: -8.2, z: 8.8, w: 2.4, h: 1.75, d: 1.6 },
    { id: 'rcover_9', x: 7.8, z: 9.8, w: 2.4, h: 1.75, d: 1.6 },
  ];
  const rCoverMat = track(new THREE.MeshStandardMaterial({ color: 0x304257, roughness: 0.72, metalness: 0.4 }));
  for (const rc of randomCoverSpecs) {
    const g = new THREE.Group();
    g.position.set(rc.x, 0, rc.z);
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(rc.w, rc.h, rc.d)), rCoverMat);
    body.position.y = rc.h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    const cap = new THREE.Mesh(track(new THREE.BoxGeometry(rc.w + 0.08, 0.14, rc.d + 0.08)), snowBankMat);
    cap.position.y = rc.h + 0.07;
    g.add(body, cap);
    g.visible = false;
    scene.add(g);
    randomCovers.push({
      id: rc.id,
      group: g,
      active: false,
      collider: {
        id: rc.id,
        minX: rc.x - rc.w / 2 - 0.1,
        maxX: rc.x + rc.w / 2 + 0.1,
        minZ: rc.z - rc.d / 2 - 0.1,
        maxZ: rc.z + rc.d / 2 + 0.1,
        blocksBullets: true,
      },
    });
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

  // Snapshot fixed base colliders so active randomized covers can be merged cleanly per station!
  const baseColliders: BoxColliderXZ[] = [...colliders];

  // =========================================================================
  // 7. Two Frozen Ice Beasts + 10 Reskinned Siege Swarmers + 2 Organ Drops
  // =========================================================================
  const beastTorsoGeo = track(new THREE.BoxGeometry(1.42, 0.86, 1.56));
  const beastShieldGeo = track(new THREE.BoxGeometry(1.52, 1.05, 0.46));
  const beastLegGeo = track(new THREE.BoxGeometry(0.32, 0.56, 0.36));
  const beastSpineGeo = track(new THREE.ConeGeometry(0.24, 0.78, 5));
  const beastEyeGeo = track(new THREE.BoxGeometry(0.24, 0.14, 0.1));
  const beastCoreGeo = track(new THREE.SphereGeometry(0.46, 16, 14));

  for (const bs of [
    { id: 'beast_west', name: '冰封異獸·甲', x: -10.8, z: 12.6, yaw: 0.45 },
    { id: 'beast_east', name: '冰牆織者', x: 10.4, z: 12.6, yaw: -0.55 },
  ]) {
    const bg = new THREE.Group();
    bg.position.set(bs.x, 0, bs.z);
    bg.rotation.y = bs.yaw;

    const shellMat = track(new THREE.MeshStandardMaterial({ color: 0x67b8de, emissive: new THREE.Color(0x0b3552), emissiveIntensity: 0.45, roughness: 0.28, metalness: 0.25 }));
    const carapaceMat = track(new THREE.MeshStandardMaterial({ color: 0x2f5370, emissive: new THREE.Color(0x071d2e), emissiveIntensity: 0.35, roughness: 0.42, metalness: 0.35 }));
    const eyeMat = track(new THREE.MeshStandardMaterial({ color: 0xbae6fd, emissive: new THREE.Color(0x38bdf8), emissiveIntensity: 0.9, roughness: 0.2 }));
    const weakspotMat = track(new THREE.MeshStandardMaterial({ color: 0xff3b47, emissive: new THREE.Color(0xff1e2d), emissiveIntensity: 1.4, roughness: 0.22, metalness: 0.1 }));

    if (bs.id === 'beast_east') {
      shellMat.color.setHex(0x8762d1);
      for (const side of [-1, 1]) {
        const horn = new THREE.Mesh(beastSpineGeo, eyeMat);
        horn.position.set(side * 0.72, 1.56, 0.35);
        horn.rotation.z = -side * 0.65;
        horn.scale.y = 1.8;
        bg.add(horn);
      }
    }
    const shellMeshes: THREE.Mesh[] = [];
    const reg = (m: THREE.Mesh, part: 'shell' | 'head' = 'shell') => {
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = { beastId: bs.id, hitPart: part };
      bg.add(m);
      shellMeshes.push(m);
    };
    const torso = new THREE.Mesh(beastTorsoGeo, carapaceMat);
    torso.position.set(0, 0.62, 0.08);
    reg(torso, 'shell');
    const shield = new THREE.Mesh(beastShieldGeo, shellMat);
    shield.position.set(0, 0.72, 0.84);
    reg(shield, 'shell');
    for (const lx of [-0.58, 0.58]) {
      for (const lz of [-0.48, 0.52]) {
        const leg = new THREE.Mesh(beastLegGeo, carapaceMat);
        leg.position.set(lx, 0.28, lz);
        reg(leg, 'shell');
      }
    }
    for (const [sx, sz, tz] of [[-0.56, 0.32, 0.35], [0.56, 0.32, -0.35], [0, 0.62, 0]]) {
      const sp = new THREE.Mesh(beastSpineGeo, shellMat);
      sp.position.set(sx, 1.32, sz);
      sp.rotation.z = tz;
      reg(sp, 'shell');
    }
    for (const ex of [-0.32, 0.32]) {
      const eye = new THREE.Mesh(beastEyeGeo, eyeMat);
      eye.position.set(ex, 0.96, 1.09);
      reg(eye, 'head');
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
      alertStage: 'unaware',
      suspiciousX: bs.x,
      suspiciousZ: bs.z,
      staggerTimer: 0,
      evadeTimer: 0,
      stuckTimer: 0,
      shockCooldown: 0,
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
    organDrops.push({ kind: 'organ', id: `organ_${i}`, active: false, x: 0, z: 0, group: og, coreMat });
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
    const addSw = (m: THREE.Mesh, part: 'head' | 'body' = 'body') => {
      m.castShadow = true;
      m.userData = { swarmerId: swId, hitPart: part };
      sg.add(m);
      hitMeshes.push(m);
    };
    const t = new THREE.Mesh(beastTorsoGeo, swarmerShellMat);
    t.position.set(0, 0.62, 0.08);
    addSw(t, 'body');
    const sh = new THREE.Mesh(beastShieldGeo, swarmerShellMat);
    sh.position.set(0, 0.72, 0.84);
    addSw(sh, 'body');
    for (const [sx, sz, tz] of [[-0.56, 0.32, 0.35], [0.56, 0.32, -0.35]]) {
      const sp = new THREE.Mesh(beastSpineGeo, swarmerSpineMat);
      sp.position.set(sx, 1.32, sz);
      sp.rotation.z = tz;
      addSw(sp, 'body');
    }
    const sc = new THREE.Mesh(beastCoreGeo, coreMat);
    sc.position.set(0, 1.28, -0.38);
    addSw(sc, 'head');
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
      staggerTimer: 0,
      stuckTimer: 0,
      animPhase: i * 0.7,
      group: sg,
      hitMeshes,
      coreMat,
    });
  }

  // =========================================================================
  // 8. 3B+Pack 6 Ecological Duo: 3 Flanking Wolves + 1 Vision-Frozen Stalker (Moths removed!)
  // =========================================================================

  // --- 3 Flanking Frost Wolves (2–3 pack flanking sides; dispelled by Scent Mask!) ---
  const wolfBodyGeo = track(new THREE.BoxGeometry(0.56, 0.48, 1.32));
  const wolfHeadGeo = track(new THREE.BoxGeometry(0.46, 0.4, 0.56));
  const wolfEarGeo = track(new THREE.ConeGeometry(0.09, 0.24, 4));
  const wolfLegGeo = track(new THREE.BoxGeometry(0.14, 0.46, 0.16));
  const wolfSpecs: Array<{ id: string; x: number; z: number; flankOffset: number }> = [
    { id: 'wolf_0', x: -17.5, z: 16.5, flankOffset: 1.15 },
    { id: 'wolf_1', x: -6.2, z: 18.2, flankOffset: -1.15 },
    { id: 'wolf_2', x: 16.2, z: 15.8, flankOffset: 2.85 },
  ];

  for (const ws of wolfSpecs) {
    const wg = new THREE.Group();
    wg.position.set(ws.x, 0, ws.z);
    const bodyMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.72, metalness: 0.15 }));
    const eyeMat = track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: new THREE.Color(0x0ea5e9), emissiveIntensity: 2.6 }));
    const hitMeshes: THREE.Mesh[] = [];
    const addW = (m: THREE.Mesh, part: 'head' | 'body' = 'body') => {
      m.castShadow = true;
      m.userData = { wolfId: ws.id, hitPart: part };
      wg.add(m);
      hitMeshes.push(m);
    };

    const body = new THREE.Mesh(wolfBodyGeo, bodyMat);
    body.position.set(0, 0.56, 0);
    addW(body, 'body');
    const head = new THREE.Mesh(wolfHeadGeo, bodyMat);
    head.position.set(0, 0.74, 0.78);
    addW(head, 'head');
    for (const ex of [-0.14, 0.14]) {
      const ear = new THREE.Mesh(wolfEarGeo, bodyMat);
      ear.position.set(ex, 0.98, 0.7);
      wg.add(ear);
      const eye = new THREE.Mesh(beastEyeGeo, eyeMat);
      eye.scale.set(0.65, 0.65, 0.65);
      eye.position.set(ex * 0.9, 0.76, 1.07);
      wg.add(eye);
    }
    for (const lx of [-0.22, 0.22]) {
      for (const lz of [-0.45, 0.45]) {
        const leg = new THREE.Mesh(wolfLegGeo, steelDarkMat);
        leg.position.set(lx, 0.23, lz);
        addW(leg, 'body');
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
      alertStage: 'unaware',
      suspiciousX: ws.x,
      suspiciousZ: ws.z,
      staggerTimer: 0,
      evadeTimer: 0,
      stuckTimer: 0,
    });
  }

  // --- 1 Tall Gaunt Crystalline Stalker (Weeping Angel: freezes in vision cone, rushes unseen!) ---
  const stGroup = new THREE.Group();
  const stSpawn = { x: 1.6, z: 14.2 };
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
  const addSt = (m: THREE.Mesh, part: 'head' | 'body' = 'body') => {
    m.castShadow = true;
    m.userData = { stalkerId: 'stalker_0', hitPart: part };
    stGroup.add(m);
    stHitMeshes.push(m);
  };
  for (const lx of [-0.22, 0.22]) {
    const leg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.08, 1.15, 7)), stBodyMat);
    leg.position.set(lx, 0.58, 0);
    addSt(leg, 'body');
  }
  const stTorso = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 1.12, 0.42)), stBodyMat);
  stTorso.position.set(0, 1.56, 0);
  addSt(stTorso, 'body');
  const stHead = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.36, 0)), stBodyMat);
  stHead.position.set(0, 2.38, 0.06);
  addSt(stHead, 'head');
  for (const ex of [-0.12, 0.12]) {
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.065, 8, 8)), stEyeMat);
    eye.position.set(ex, 2.4, 0.3);
    stGroup.add(eye);
  }
  for (const ax of [-0.46, 0.46]) {
    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.95, 0.14)), stBodyMat);
    arm.position.set(ax, 1.52, 0.26);
    arm.rotation.x = -0.65;
    addSt(arm, 'body');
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
    alertStage: 'unaware',
    suspiciousX: stSpawn.x,
    suspiciousZ: stSpawn.z,
    staggerTimer: 0,
    stuckTimer: 0,
  };

  // =========================================================================
  // 8B. Pack 7 Pooled Entities: Lost Packs (max 2), Heat Parasites (4),
  //     Overload Bombers (2 w/ Knee Hitboxes), Tight Anti-Hug Perimeter, & 5 Carriage Upgrade Visuals
  // =========================================================================

  // 1) Frozen Lost Pack Pool (2 max)
  const lostPackMeshes: LostPackMesh3D[] = [];
  const lpShellGeo = track(new THREE.OctahedronGeometry(0.68, 1));
  const lpCoreGeo = track(new THREE.BoxGeometry(0.46, 0.36, 0.36));
  const lpMoundGeo = track(new THREE.ConeGeometry(1.15, 0.65, 9));
  const lpRingGeo = track(new THREE.RingGeometry(0.85, 1.0, 28));
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    g.visible = false;
    const iceMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: new THREE.Color(0x0284c7),
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.72,
        roughness: 0.18,
        metalness: 0.12,
      }),
    );
    const iceShellMesh = new THREE.Mesh(lpShellGeo, iceMat);
    iceShellMesh.position.y = 0.52;
    iceShellMesh.castShadow = true;
    g.add(iceShellMesh);

    const coreMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfb923c,
        emissive: new THREE.Color(0xf97316),
        emissiveIntensity: 2.2,
        roughness: 0.35,
      }),
    );
    const coreMesh = new THREE.Mesh(lpCoreGeo, coreMat);
    coreMesh.position.y = 0.44;
    g.add(coreMesh);

    const moundMat = track(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.92 }));
    const snowMoundMesh = new THREE.Mesh(lpMoundGeo, moundMat);
    snowMoundMesh.position.y = 0.32;
    snowMoundMesh.visible = false;
    g.add(snowMoundMesh);

    const fuzzyRingMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const fuzzyRingMesh = new THREE.Mesh(lpRingGeo, fuzzyRingMat);
    fuzzyRingMesh.rotation.x = -Math.PI / 2;
    fuzzyRingMesh.position.y = 0.04;
    g.add(fuzzyRingMesh);

    scene.add(g);
    lostPackMeshes.push({ group: g, iceShellMesh, coreMat, snowMoundMesh, fuzzyRingMesh, fuzzyRingMat });
  }

  // 2) Heat Parasite Pool (4 small glowing thermal ticks)
  const parasites: HeatParasite3D[] = [];
  const paraBodyGeo = track(new THREE.SphereGeometry(0.28, 10, 8));
  const paraLegGeo = track(new THREE.BoxGeometry(0.06, 0.24, 0.06));
  const paraShellMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.5 }));
  for (let i = 0; i < 4; i++) {
    const pg = new THREE.Group();
    pg.visible = false;
    const coreMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xff6b2b,
        emissive: new THREE.Color(0xf97316),
        emissiveIntensity: 2.8,
        roughness: 0.25,
      }),
    );
    const hitMeshes: THREE.Mesh[] = [];
    const id = `parasite_${i}`;
    const body = new THREE.Mesh(paraBodyGeo, coreMat);
    body.position.y = 0.32;
    body.scale.set(1.15, 0.72, 1.35);
    body.castShadow = true;
    body.userData = { parasiteId: id, hitPart: 'body' };
    pg.add(body);
    hitMeshes.push(body);
    for (const lx of [-0.26, 0.26]) {
      for (const lz of [-0.18, 0.18]) {
        const leg = new THREE.Mesh(paraLegGeo, paraShellMat);
        leg.position.set(lx, 0.15, lz);
        leg.rotation.z = lx < 0 ? 0.45 : -0.45;
        leg.userData = { parasiteId: id, hitPart: 'body' };
        pg.add(leg);
        hitMeshes.push(leg);
      }
    }
    scene.add(pg);
    parasites.push({
      id,
      active: false,
      x: 0,
      z: 16,
      yaw: 0,
      hp: 32,
      maxHp: 32,
      attachedTo: 'none',
      roastProgressSec: 0,
      group: pg,
      hitMeshes,
      coreMat,
      animPhase: i * 1.3,
    });
  }

  // 3) Overload Bomber Pool (2 volatile chargers with distinct KNEE hitbox meshes!)
  const bombers: OverloadBomber3D[] = [];
  const bombTorsoGeo = track(new THREE.BoxGeometry(1.12, 1.05, 0.92));
  const bombCoreGeo = track(new THREE.SphereGeometry(0.46, 12, 10));
  const bombKneeGeo = track(new THREE.BoxGeometry(0.34, 0.38, 0.38));
  const bombHeadGeo = track(new THREE.OctahedronGeometry(0.36, 0));
  const bombArmorMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.55 }));
  for (let i = 0; i < 2; i++) {
    const bg = new THREE.Group();
    bg.visible = false;
    const id = `bomber_${i}`;
    const hitMeshes: THREE.Mesh[] = [];
    const kneeMats: THREE.MeshStandardMaterial[] = [];
    const coreMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xff5a1f,
        emissive: new THREE.Color(0xff3d00),
        emissiveIntensity: 3.0,
        roughness: 0.2,
      }),
    );

    const torso = new THREE.Mesh(bombTorsoGeo, bombArmorMat);
    torso.position.y = 1.25;
    torso.castShadow = true;
    torso.userData = { bomberId: id, hitPart: 'body' };
    bg.add(torso);
    hitMeshes.push(torso);

    const core = new THREE.Mesh(bombCoreGeo, coreMat);
    core.position.set(0, 1.3, 0.36);
    core.userData = { bomberId: id, hitPart: 'weakspot' };
    bg.add(core);
    hitMeshes.push(core);

    const head = new THREE.Mesh(bombHeadGeo, bombArmorMat);
    head.position.set(0, 2.02, 0.14);
    head.userData = { bomberId: id, hitPart: 'head' };
    bg.add(head);
    hitMeshes.push(head);

    // Distinct glowing cyan-yellow KNEE hitboxes (shoot knees to cripple!)
    for (const kx of [-0.36, 0.36]) {
      const km = track(
        new THREE.MeshStandardMaterial({
          color: 0xfde047,
          emissive: new THREE.Color(0xfacc15),
          emissiveIntensity: 1.9,
          roughness: 0.3,
        }),
      );
      kneeMats.push(km);
      const knee = new THREE.Mesh(bombKneeGeo, km);
      knee.position.set(kx, 0.42, 0.18);
      knee.castShadow = true;
      knee.userData = { bomberId: id, hitPart: 'knee' };
      bg.add(knee);
      hitMeshes.push(knee);
    }

    scene.add(bg);
    bombers.push({
      id,
      active: false,
      x: i === 0 ? -9 : 8,
      z: 18,
      yaw: Math.PI,
      radius: 0.92,
      hp: 115,
      maxHp: 115,
      crippled: false,
      detonated: false,
      group: bg,
      hitMeshes,
      kneeMats,
      coreMat,
      hitFlashSec: 0,
      animPhase: i * 2.1,
    });
  }

  // 4) Pack 7 Fix #0: Tight Anti-Hug Perimeter Line hugging the train hull (1-2 steps around trainCollider)
  const pad = cfg.antiHugMeters;
  const ahPts = [
    new THREE.Vector3(trainCollider.minX - pad, 0.045, trainCollider.minZ - pad),
    new THREE.Vector3(trainCollider.maxX + pad, 0.045, trainCollider.minZ - pad),
    new THREE.Vector3(trainCollider.maxX + pad, 0.045, trainCollider.maxZ + pad),
    new THREE.Vector3(trainCollider.minX - pad, 0.045, trainCollider.maxZ + pad),
  ];
  const antiHugGeo = track(new THREE.BufferGeometry().setFromPoints(ahPts));
  const antiHugPerimeterMat = track(
    new THREE.LineBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.82 }),
  );
  const antiHugPerimeter = new THREE.LineLoop(antiHugGeo, antiHugPerimeterMat);
  scene.add(antiHugPerimeter);

  // 5) Pack 7 #3 (B): 5 Functional Carriage Exterior Upgrade Visuals (scale & glow grow Lv0 -> Lv3!)
  const makeUpMat = (hex: number) =>
    track(
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: new THREE.Color(hex),
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.65,
      }),
    );
  const upMats = {
    beacon: makeUpMat(0x38bdf8),
    engine: makeUpMat(0xf97316),
    workshop: makeUpMat(0xfbbf24),
    thermal_plant: makeUpMat(0xef4444),
    medbay: makeUpMat(0x4ade80),
  };

  const beaconTower = new THREE.Group();
  beaconTower.position.set(1.9, 3.65, trackZ);
  const bMast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.22, 0.9, 8)), upMats.beacon);
  const bOrb = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.28, 0)), upMats.beacon);
  bOrb.position.y = 0.56;
  beaconTower.add(bMast, bOrb);
  beaconTower.scale.setScalar(0.5);
  trainExteriorGroup.add(beaconTower);

  const engineBooster = new THREE.Group();
  engineBooster.position.set(4.5, 2.1, trackZ);
  for (const ez of [-1.22, 1.22]) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.42, 0.22)), upMats.engine);
    fin.position.set(0, 0, ez);
    engineBooster.add(fin);
  }
  engineBooster.scale.setScalar(0.55);
  trainExteriorGroup.add(engineBooster);

  const workshopCoil = new THREE.Group();
  workshopCoil.position.set(-2.5, 3.45, trackZ);
  for (const cx of [-0.6, 0, 0.6]) {
    const coil = new THREE.Mesh(track(new THREE.TorusGeometry(0.28, 0.07, 8, 16)), upMats.workshop);
    coil.position.set(cx, 0.2, 0);
    coil.rotation.y = Math.PI / 2;
    workshopCoil.add(coil);
  }
  workshopCoil.scale.setScalar(0.55);
  trainExteriorGroup.add(workshopCoil);

  const thermalRings = new THREE.Group();
  thermalRings.position.set(-6.5, 3.45, trackZ);
  for (let r = 0; r < 2; r++) {
    const ring = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 12)), upMats.thermal_plant);
    ring.position.set(r * 1.1 - 0.55, 0.25, 0);
    thermalRings.add(ring);
  }
  thermalRings.scale.setScalar(0.55);
  trainExteriorGroup.add(thermalRings);

  const medbayHalo = new THREE.Group();
  medbayHalo.position.set(-12.2, 3.45, trackZ);
  const crossH = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 0.16, 0.26)), upMats.medbay);
  const crossV = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.16, 0.95)), upMats.medbay);
  medbayHalo.add(crossH, crossV);
  medbayHalo.scale.setScalar(0.55);
  trainExteriorGroup.add(medbayHalo);

  const carriageUpgradeVisuals: CarriageUpgradeVisuals = {
    beaconTower,
    engineBooster,
    workshopCoil,
    thermalRings,
    medbayHalo,
    mats: upMats,
  };

  // =========================================================================
  // 9. Sparse Drifting Snow Particles
  // =========================================================================
  const snowCount = Math.max(40, cfg.snowCount);
  const snowPositions = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 66;
    snowPositions[i * 3 + 1] = Math.random() * 11;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 48 + 7;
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
    trainCollider,
    baseColliders,
    colliders,
    randomCovers,
    crates,
    beasts,
    organDrops,
    swarmers,
    wolves,
    stalker,
    lostPackMeshes,
    parasites,
    bombers,
    antiHugPerimeter,
    antiHugPerimeterMat,
    carriageUpgradeVisuals,
    interiorSlots,
    trainExteriorGroup,
    trainInteriorGroup,
    fireboxGlowMat,
    interiorLights,
    turretYawGroup,
    turretMuzzleMesh,
    turretLedMat,
    searchlightYawGroup,
    searchlightSpot,
    searchlightBeamMesh,
    searchlightBeamMat,
    hemiLight,
    dirLight,
    trainLights,
    trainHeadlight,
    poolGlowMesh,
    poolRingMesh,
    poolRingMat,
    poolOuterRingMesh,
    poolOuterRingMat,
    iceBarrierGroup,
    iceBarrierMats,
    trainGroup,
    snowPoints,
    snowPositions,
    disposables,
  };
}
