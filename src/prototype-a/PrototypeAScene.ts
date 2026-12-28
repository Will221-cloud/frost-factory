import Phaser from 'phaser';
import {
  ARENA_COVERS,
  CoverRect,
  PROTOTYPE_A_WAVES,
  PrototypeAConfig,
  WeaponId,
} from './config.ts';
import { InputDeviceKind, IntentController } from './input.ts';
import { CombatSfx } from './sfx.ts';

export type EnemyKind = 'crawler' | 'shooter';

interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  maxHp: number;
  radius: number;
  hitFlashSec: number;
  firstHitAtSec: number | null;
  attackCooldownSec: number;
  windupSec: number;
  windingUp: boolean;
  lungeDirX: number;
  lungeDirY: number;
  strafeSign: number;
}

interface Projectile {
  fromPlayer: boolean;
  shotId: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  damage: number;
  remainingDist: number;
  color: number;
  radius: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
}

interface ShockRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: number;
}

interface FloatingNum {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  big: boolean;
}

export interface PrototypeAHudSnapshot {
  hp: number;
  maxHp: number;
  weaponId: WeaponId;
  weaponName: string;
  ammo: number;
  magSize: number;
  reloading: boolean;
  reloadProgress: number;
  sprinting: boolean;
  waveIndex: number;
  totalWaves: number;
  enemiesAlive: number;
  totalKills: number;
  totalEnemiesInRun: number;
  runTimeSec: number;
  canInteract: boolean;
  supplyReady: boolean;
  supplyCooldownSec: number;
  activeDevice: InputDeviceKind;
  phase: 'playing' | 'victory' | 'defeat';
}

export interface PrototypeARunTelemetry {
  outcome: 'victory' | 'defeat';
  deviceMode: 'desktop' | 'touch' | 'mixed';
  runTimeSec: number;
  wavesCleared: number;
  totalWaves: number;
  killsTotal: number;
  killsCrawler: number;
  killsShooter: number;
  avgCrawlerTtkSec: number | null;
  avgShooterTtkSec: number | null;
  shotsFired: number;
  shotsHit: number;
  accuracyPct: number;
  pelletsHit: number;
  rifleAmmoUsed: number;
  shotgunAmmoUsed: number;
  reloadCount: number;
  damageTaken: number;
  hitsTaken: number;
  sprintRatioPct: number;
  heldSprintAlmostAllRun: boolean;
  supplyUses: number;
}

export interface PrototypeASceneCallbacks {
  onHudUpdate: (snap: PrototypeAHudSnapshot) => void;
  onRunFinished: (telemetry: PrototypeARunTelemetry) => void;
  onStickRender: () => void;
}

export class PrototypeAScene extends Phaser.Scene {
  public cfg!: PrototypeAConfig;
  public intentCtrl!: IntentController;
  public sfx = new CombatSfx();
  private callbacks!: PrototypeASceneCallbacks;

  private externalPaused = false;
  private phase: 'playing' | 'victory' | 'defeat' = 'playing';

  // Player state
  private px = 640;
  private py = 360;
  private aimAngle = 0;
  private hp = 120;
  private invulnSec = 0;
  private hurtFlashSec = 0;
  private muzzleFlashSec = 0;
  private recoilOffset = 0;
  private isSprinting = false;

  // Weapons state
  private weaponId: WeaponId = 'rifle';
  private ammo: Record<WeaponId, number> = { rifle: 24, shotgun: 6 };
  private fireCooldownSec = 0;
  private reloading = false;
  private reloadElapsedSec = 0;
  private nextShotId = 1;
  private hitShotIds = new Set<number>();

  // Supply crate (interactive E / Touch Interact)
  private supplyX = 640;
  private supplyY = 360;
  private supplyCooldownSec = 0;
  private canInteract = false;

  // Waves & entities
  private waveIndex = 0;
  private waveBannerSec = 0;
  private waveBannerText = '';
  private nextEnemyId = 1;
  private enemies: EnemyEntity[] = [];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private rings: ShockRing[] = [];
  private floats: FloatingNum[] = [];
  private screenShakeSec = 0;
  private screenShakeMag = 0;

  // Telemetry counters
  private runTimeSec = 0;
  private movingTimeSec = 0;
  private sprintingTimeSec = 0;
  private killsCrawler = 0;
  private killsShooter = 0;
  private crawlerTtkSamples: number[] = [];
  private shooterTtkSamples: number[] = [];
  private shotsFired = 0;
  private pelletsHit = 0;
  private rifleAmmoUsed = 0;
  private shotgunAmmoUsed = 0;
  private reloadCount = 0;
  private damageTaken = 0;
  private hitsTaken = 0;
  private supplyUses = 0;
  private totalEnemiesInRun = 0;

  // Graphics layers
  private floorGfx!: Phaser.GameObjects.Graphics;
  private worldGfx!: Phaser.GameObjects.Graphics;
  private fxGfx!: Phaser.GameObjects.Graphics;
  private floatPool: Phaser.GameObjects.Text[] = [];
  private interactLabel!: Phaser.GameObjects.Text;
  private bannerLabel!: Phaser.GameObjects.Text;

  private hudSyncAccum = 0;

  constructor() {
    super({ key: 'PrototypeAScene' });
  }

  public initData(
    cfg: PrototypeAConfig,
    intentCtrl: IntentController,
    callbacks: PrototypeASceneCallbacks,
  ): void {
    this.cfg = cfg;
    this.intentCtrl = intentCtrl;
    this.callbacks = callbacks;
  }

  public setExternalPaused(paused: boolean): void {
    this.externalPaused = paused;
    if (paused) {
      this.intentCtrl.resetTouches();
    }
  }

  public create(): void {
    this.floorGfx = this.add.graphics();
    this.worldGfx = this.add.graphics();
    this.fxGfx = this.add.graphics();

    this.interactLabel = this.add
      .text(0, 0, '[E] 熱能補給 (+35HP / 滿彈)', {
        fontFamily: 'JetBrains Mono, Noto Sans TC, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#fef08a',
        backgroundColor: 'rgba(11,18,28,0.88)',
        padding: { x: 8, y: 4 },
      })
      .setOrigin(0.5)
      .setDepth(20)
      .setVisible(false);

    this.bannerLabel = this.add
      .text(this.cfg.arenaWidth / 2, 118, '', {
        fontFamily: 'Inter, Noto Sans TC, sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#e0f2fe',
        stroke: '#082f49',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(25)
      .setVisible(false);

    this.drawArenaFloor();
    this.startNewRun();
  }

  public startNewRun(): void {
    this.phase = 'playing';
    this.px = this.cfg.arenaWidth * 0.5;
    this.py = this.cfg.arenaHeight * 0.5 + 88;
    this.aimAngle = -Math.PI / 2;
    this.hp = this.cfg.playerMaxHp;
    this.invulnSec = 0;
    this.hurtFlashSec = 0;
    this.muzzleFlashSec = 0;
    this.recoilOffset = 0;
    this.isSprinting = false;

    this.weaponId = 'rifle';
    this.ammo = {
      rifle: this.cfg.weapons.rifle.magSize,
      shotgun: this.cfg.weapons.shotgun.magSize,
    };
    this.fireCooldownSec = 0;
    this.reloading = false;
    this.reloadElapsedSec = 0;
    this.nextShotId = 1;
    this.hitShotIds.clear();

    this.supplyX = this.cfg.arenaWidth * 0.5;
    this.supplyY = this.cfg.arenaHeight * 0.5;
    this.supplyCooldownSec = 0;
    this.canInteract = false;

    this.enemies = [];
    this.projectiles = [];
    this.particles = [];
    this.rings = [];
    this.floats = [];
    this.screenShakeSec = 0;
    this.screenShakeMag = 0;

    this.runTimeSec = 0;
    this.movingTimeSec = 0;
    this.sprintingTimeSec = 0;
    this.killsCrawler = 0;
    this.killsShooter = 0;
    this.crawlerTtkSamples = [];
    this.shooterTtkSamples = [];
    this.shotsFired = 0;
    this.pelletsHit = 0;
    this.rifleAmmoUsed = 0;
    this.shotgunAmmoUsed = 0;
    this.reloadCount = 0;
    this.damageTaken = 0;
    this.hitsTaken = 0;
    this.supplyUses = 0;
    this.totalEnemiesInRun = PROTOTYPE_A_WAVES.reduce((s, w) => s + w.crawlers + w.shooters, 0);

    this.intentCtrl.resetRunDeviceFlags();

    this.waveIndex = 0;
    this.spawnWave(0);
    this.emitHudSnapshot();
  }

  private spawnWave(idx: number): void {
    const wave = PROTOTYPE_A_WAVES[idx];
    if (!wave) return;

    this.waveBannerText = `第 ${wave.waveNumber} / ${PROTOTYPE_A_WAVES.length} 波 · 冰霜威脅逼近`;
    this.waveBannerSec = 2.0;

    const spawnPoints = [
      { x: 95, y: 95 },
      { x: 1185, y: 95 },
      { x: 95, y: 625 },
      { x: 1185, y: 625 },
      { x: 640, y: 80 },
      { x: 640, y: 640 },
      { x: 95, y: 360 },
      { x: 1185, y: 360 },
    ];

    let spIdx = idx * 3;
    const pickSpawn = () => {
      // Pick spawn point farthest enough from player so no unfair instant hit
      for (let attempt = 0; attempt < spawnPoints.length; attempt++) {
        const pt = spawnPoints[(spIdx + attempt) % spawnPoints.length];
        if (Math.hypot(pt.x - this.px, pt.y - this.py) > 260) {
          spIdx = (spIdx + attempt + 1) % spawnPoints.length;
          return {
            x: pt.x + (Math.random() - 0.5) * 44,
            y: pt.y + (Math.random() - 0.5) * 44,
          };
        }
      }
      return spawnPoints[spIdx++ % spawnPoints.length];
    };

    for (let i = 0; i < wave.crawlers; i++) {
      const p = pickSpawn();
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'crawler',
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        facing: Math.atan2(this.py - p.y, this.px - p.x),
        hp: this.cfg.crawlerHp,
        maxHp: this.cfg.crawlerHp,
        radius: this.cfg.crawlerRadiusPx,
        hitFlashSec: 0,
        firstHitAtSec: null,
        attackCooldownSec: 0.4 + Math.random() * 0.4,
        windupSec: 0,
        windingUp: false,
        lungeDirX: 0,
        lungeDirY: 0,
        strafeSign: i % 2 === 0 ? 1 : -1,
      });
    }

    for (let i = 0; i < wave.shooters; i++) {
      const p = pickSpawn();
      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'shooter',
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        facing: Math.atan2(this.py - p.y, this.px - p.x),
        hp: this.cfg.shooterHp,
        maxHp: this.cfg.shooterHp,
        radius: this.cfg.shooterRadiusPx,
        hitFlashSec: 0,
        firstHitAtSec: null,
        attackCooldownSec: 0.9 + Math.random() * 0.5,
        windupSec: 0,
        windingUp: false,
        lungeDirX: 0,
        lungeDirY: 0,
        strafeSign: i % 2 === 0 ? 1 : -1,
      });
    }
  }

  public update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);

    this.callbacks.onStickRender();

    if (this.externalPaused) {
      return;
    }

    if (this.phase === 'playing') {
      this.stepCombat(dt);
    } else {
      // Allow quick restart with R key on victory/defeat
      const canvasRect = this.game.canvas?.getBoundingClientRect() ?? null;
      const intent = this.intentCtrl.sampleIntent(
        this.px,
        this.py,
        canvasRect,
        this.cfg.arenaWidth,
        this.cfg.arenaHeight,
      );
      if (intent.reload) {
        this.startNewRun();
        return;
      }
      this.stepFxOnly(dt);
    }

    this.renderFrame();

    this.hudSyncAccum += dt;
    if (this.hudSyncAccum >= 0.08) {
      this.hudSyncAccum = 0;
      this.emitHudSnapshot();
    }
  }

  private stepCombat(dt: number): void {
    this.runTimeSec += dt;
    if (this.invulnSec > 0) this.invulnSec = Math.max(0, this.invulnSec - dt);
    if (this.hurtFlashSec > 0) this.hurtFlashSec = Math.max(0, this.hurtFlashSec - dt);
    if (this.muzzleFlashSec > 0) this.muzzleFlashSec = Math.max(0, this.muzzleFlashSec - dt);
    if (this.fireCooldownSec > 0) this.fireCooldownSec = Math.max(0, this.fireCooldownSec - dt);
    if (this.supplyCooldownSec > 0) this.supplyCooldownSec = Math.max(0, this.supplyCooldownSec - dt);
    if (this.waveBannerSec > 0) this.waveBannerSec = Math.max(0, this.waveBannerSec - dt);
    if (this.recoilOffset > 0) this.recoilOffset = Math.max(0, this.recoilOffset - dt * 38);
    if (this.screenShakeSec > 0) this.screenShakeSec = Math.max(0, this.screenShakeSec - dt);

    const canvasRect = this.game.canvas?.getBoundingClientRect() ?? null;
    const intent = this.intentCtrl.sampleIntent(
      this.px,
      this.py,
      canvasRect,
      this.cfg.arenaWidth,
      this.cfg.arenaHeight,
    );

    // 1. Weapon switching
    if (intent.switchWeapon !== null) {
      const target: WeaponId =
        intent.switchWeapon === 'toggle'
          ? this.weaponId === 'rifle'
            ? 'shotgun'
            : 'rifle'
          : intent.switchWeapon === 0
            ? 'rifle'
            : 'shotgun';
      if (target !== this.weaponId) {
        this.weaponId = target;
        this.reloading = false;
        this.reloadElapsedSec = 0;
        this.fireCooldownSec = 0.12;
        this.sfx.playReloadStart();
      }
    }

    // 2. Movement & Sprint (Intent-driven: Shift on desktop, >92% left stick on mobile)
    const moveMag = Math.hypot(intent.moveVector.x, intent.moveVector.y);
    this.isSprinting = intent.sprint && moveMag > 0.08;
    if (moveMag > 0.08) {
      this.movingTimeSec += dt;
      if (this.isSprinting) {
        this.sprintingTimeSec += dt;
        // Subtle warm sprint boot dust
        if (Math.random() < dt * 18) {
          this.particles.push({
            x: this.px + (Math.random() - 0.5) * 10,
            y: this.py + 10 + (Math.random() - 0.5) * 6,
            vx: -intent.moveVector.x * 45 + (Math.random() - 0.5) * 20,
            vy: -intent.moveVector.y * 45 + (Math.random() - 0.5) * 20,
            life: 0.24,
            maxLife: 0.24,
            size: 3.5,
            color: 0xfbbf24,
          });
        }
      }

      const speed =
        this.cfg.playerMoveSpeedPx * (this.isSprinting ? this.cfg.sprintSpeedMultiplier : 1.0);
      this.px += intent.moveVector.x * speed * dt;
      this.py += intent.moveVector.y * speed * dt;
      const resolved = this.resolveCircleArenaAndCover(this.px, this.py, this.cfg.playerRadiusPx);
      this.px = resolved.x;
      this.py = resolved.y;
    }

    // 3. Aiming (Pure manual aim — zero auto-aim!)
    if (intent.hasAim) {
      this.aimAngle = Math.atan2(intent.aimVector.y, intent.aimVector.x);
    }

    // 4. Reload handling
    const wCfg = this.cfg.weapons[this.weaponId];
    if (intent.reload && !this.reloading && this.ammo[this.weaponId] < wCfg.magSize) {
      this.beginReload();
    }
    if (this.reloading) {
      this.reloadElapsedSec += dt;
      if (this.reloadElapsedSec >= wCfg.reloadSec) {
        this.reloading = false;
        this.reloadElapsedSec = 0;
        this.ammo[this.weaponId] = wCfg.magSize;
        this.sfx.playReloadDone();
      }
    }

    // 5. Firing
    if (intent.fire && !this.reloading && this.fireCooldownSec <= 0) {
      if (this.ammo[this.weaponId] > 0) {
        this.fireActiveWeapon();
      } else {
        this.beginReload();
      }
    }

    // 6. Interactive Thermal Supply Crate (E / Touch Interact button appears only when in range!)
    const distSupply = Math.hypot(this.px - this.supplyX, this.py - this.supplyY);
    this.canInteract = distSupply <= this.cfg.supplyInteractRangePx && this.supplyCooldownSec <= 0;
    if (this.canInteract && intent.interact) {
      this.useSupplyCrate();
    }

    // 7. Step Enemies
    this.stepEnemies(dt);

    // 8. Step Projectiles
    this.stepProjectiles(dt);

    // 9. Step VFX particles & floats
    this.stepFxOnly(dt);

    // 10. Check wave completion / victory
    if (this.enemies.length === 0 && this.phase === 'playing') {
      if (this.waveIndex + 1 < PROTOTYPE_A_WAVES.length) {
        this.waveIndex++;
        this.spawnWave(this.waveIndex);
      } else {
        this.finishRun('victory');
      }
    }
  }

  private beginReload(): void {
    this.reloading = true;
    this.reloadElapsedSec = 0;
    this.reloadCount++;
    this.sfx.playReloadStart();
  }

  private fireActiveWeapon(): void {
    const w = this.cfg.weapons[this.weaponId];
    this.ammo[this.weaponId]--;
    this.fireCooldownSec = 1 / w.fireRatePerSec;
    this.muzzleFlashSec = 0.055;
    this.recoilOffset = this.weaponId === 'shotgun' ? 8 : 3.5;

    this.shotsFired++;
    if (this.weaponId === 'rifle') this.rifleAmmoUsed++;
    else this.shotgunAmmoUsed++;

    const shotId = this.nextShotId++;
    const muzzleDist = this.cfg.playerRadiusPx + 14;
    const mx = this.px + Math.cos(this.aimAngle) * muzzleDist;
    const my = this.py + Math.sin(this.aimAngle) * muzzleDist;
    const dmgPerPellet = w.totalDamage / w.pellets;
    const halfSpreadRad = Phaser.Math.DegToRad(w.spreadDeg * 0.5);

    for (let i = 0; i < w.pellets; i++) {
      let angleOffset = 0;
      if (w.pellets === 1) {
        angleOffset = (Math.random() * 2 - 1) * halfSpreadRad;
      } else {
        // Structured shotgun fan with subtle natural jitter so point-blank lands cleanly
        const frac = i / (w.pellets - 1) - 0.5;
        angleOffset = frac * halfSpreadRad * 2 + (Math.random() - 0.5) * 0.04;
      }
      const a = this.aimAngle + angleOffset;
      this.projectiles.push({
        fromPlayer: true,
        shotId,
        x: mx,
        y: my,
        prevX: this.px,
        prevY: this.py,
        vx: Math.cos(a) * w.projectileSpeedPx,
        vy: Math.sin(a) * w.projectileSpeedPx,
        damage: dmgPerPellet,
        remainingDist: w.rangePx,
        color: w.tracerColor,
        radius: this.weaponId === 'shotgun' ? 3.5 : 3.2,
      });
    }

    // Muzzle spark particles
    for (let i = 0; i < (this.weaponId === 'shotgun' ? 8 : 3); i++) {
      const a = this.aimAngle + (Math.random() - 0.5) * 0.7;
      const spd = 120 + Math.random() * 190;
      this.particles.push({
        x: mx,
        y: my,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.12 + Math.random() * 0.08,
        maxLife: 0.2,
        size: this.weaponId === 'shotgun' ? 4 : 2.6,
        color: 0xfef08a,
      });
    }

    this.triggerShake(this.weaponId === 'shotgun' ? 0.12 : 0.045, w.cameraKickPx);
    if (this.weaponId === 'rifle') this.sfx.playRifle();
    else this.sfx.playShotgun();

    if (this.ammo[this.weaponId] === 0) {
      this.beginReload();
    }
  }

  private useSupplyCrate(): void {
    this.supplyCooldownSec = this.cfg.supplyCooldownSec;
    this.supplyUses++;
    const healed = Math.min(this.cfg.supplyHealHp, this.cfg.playerMaxHp - this.hp);
    this.hp = Math.min(this.cfg.playerMaxHp, this.hp + this.cfg.supplyHealHp);
    this.ammo[this.weaponId] = this.cfg.weapons[this.weaponId].magSize;
    this.reloading = false;
    this.reloadElapsedSec = 0;

    this.rings.push({
      x: this.supplyX,
      y: this.supplyY,
      radius: 16,
      maxRadius: 84,
      life: 0.35,
      maxLife: 0.35,
      color: 0x34d399,
    });
    this.floats.push({
      x: this.px,
      y: this.py - 28,
      vy: -36,
      text: healed > 0 ? `+${Math.round(healed)} HP · 滿彈` : '彈匣已補滿',
      color: '#6ee7b7',
      life: 0.9,
      maxLife: 0.9,
      big: true,
    });
    this.sfx.playSupplyUse();
  }

  private stepEnemies(dt: number): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hitFlashSec > 0) e.hitFlashSec = Math.max(0, e.hitFlashSec - dt);
      if (e.attackCooldownSec > 0) e.attackCooldownSec = Math.max(0, e.attackCooldownSec - dt);

      const dx = this.px - e.x;
      const dy = this.py - e.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const dirX = dx / dist;
      const dirY = dy / dist;
      e.facing = Math.atan2(dy, dx);

      let moveX = 0;
      let moveY = 0;
      let speed = e.kind === 'crawler' ? this.cfg.crawlerMoveSpeedPx : this.cfg.shooterMoveSpeedPx;

      if (e.kind === 'crawler') {
        if (e.windingUp) {
          e.windupSec -= dt;
          // Slight telegraph lunge forward
          moveX = e.lungeDirX;
          moveY = e.lungeDirY;
          speed = this.cfg.crawlerLungeSpeedPx * 0.45;
          if (e.windupSec <= 0) {
            e.windingUp = false;
            e.attackCooldownSec = this.cfg.crawlerAttackCooldownSec;
            // Burst forward
            e.x += e.lungeDirX * 18;
            e.y += e.lungeDirY * 18;
            const postDist = Math.hypot(this.px - e.x, this.py - e.y);
            if (postDist <= this.cfg.crawlerAttackRangePx + 14) {
              this.damagePlayer(this.cfg.crawlerDamage, e.x, e.y);
            }
          }
        } else if (dist <= this.cfg.crawlerAttackRangePx && e.attackCooldownSec <= 0) {
          e.windingUp = true;
          e.windupSec = this.cfg.crawlerAttackWindupSec;
          e.lungeDirX = dirX;
          e.lungeDirY = dirY;
        } else {
          // Chase player with simple cover avoidance steering
          const steer = this.steerAroundCover(e.x, e.y, dirX, dirY, e.radius);
          moveX = steer.x;
          moveY = steer.y;
        }
      } else {
        // Frost Shooter (Ranged)
        const hasLos = !this.segmentHitsAnyCover(e.x, e.y, this.px, this.py);
        if (e.windingUp) {
          e.windupSec -= dt;
          speed *= 0.2;
          moveX = -dirY * e.strafeSign;
          moveY = dirX * e.strafeSign;
          if (e.windupSec <= 0) {
            e.windingUp = false;
            e.attackCooldownSec = this.cfg.shooterAttackCooldownSec;
            this.fireEnemyFrostBolt(e);
          }
        } else if (dist <= this.cfg.shooterRangePx && hasLos && e.attackCooldownSec <= 0) {
          e.windingUp = true;
          e.windupSec = this.cfg.shooterWindupSec;
        } else {
          if (!hasLos || dist > this.cfg.shooterPreferredRangePx + 50) {
            const steer = this.steerAroundCover(e.x, e.y, dirX, dirY, e.radius);
            moveX = steer.x;
            moveY = steer.y;
          } else if (dist < this.cfg.shooterPreferredRangePx - 70) {
            // Back away slightly while strafing
            moveX = -dirX * 0.75 - dirY * e.strafeSign * 0.65;
            moveY = -dirY * 0.75 + dirX * e.strafeSign * 0.65;
          } else {
            // Strafe around preferred range
            moveX = -dirY * e.strafeSign;
            moveY = dirX * e.strafeSign;
          }
        }
      }

      // Soft separation between enemies so they spread out instead of overlapping
      let sepX = 0;
      let sepY = 0;
      for (let j = 0; j < this.enemies.length; j++) {
        if (i === j) continue;
        const o = this.enemies[j];
        const sdx = e.x - o.x;
        const sdy = e.y - o.y;
        const sdist = Math.hypot(sdx, sdy);
        const minGap = e.radius + o.radius + 10;
        if (sdist > 0.01 && sdist < minGap) {
          const push = (minGap - sdist) / minGap;
          sepX += (sdx / sdist) * push * 1.4;
          sepY += (sdy / sdist) * push * 1.4;
        }
      }

      const fx = moveX + sepX;
      const fy = moveY + sepY;
      const flen = Math.hypot(fx, fy);
      if (flen > 0.01) {
        e.vx = (fx / flen) * speed;
        e.vy = (fy / flen) * speed;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        const res = this.resolveCircleArenaAndCover(e.x, e.y, e.radius);
        e.x = res.x;
        e.y = res.y;
      }
    }
  }

  private fireEnemyFrostBolt(e: EnemyEntity): void {
    const a = Math.atan2(this.py - e.y, this.px - e.x);
    const sx = e.x + Math.cos(a) * (e.radius + 8);
    const sy = e.y + Math.sin(a) * (e.radius + 8);
    this.projectiles.push({
      fromPlayer: false,
      shotId: -1,
      x: sx,
      y: sy,
      prevX: e.x,
      prevY: e.y,
      vx: Math.cos(a) * this.cfg.shooterProjectileSpeedPx,
      vy: Math.sin(a) * this.cfg.shooterProjectileSpeedPx,
      damage: this.cfg.shooterDamage,
      remainingDist: this.cfg.shooterRangePx + 140,
      color: 0x38bdf8,
      radius: 6.5,
    });
    this.sfx.playEnemyShot();
  }

  private stepProjectiles(dt: number): void {
    const kept: Projectile[] = [];

    for (const p of this.projectiles) {
      p.prevX = p.x;
      p.prevY = p.y;
      const stepX = p.vx * dt;
      const stepY = p.vy * dt;
      p.x += stepX;
      p.y += stepY;
      p.remainingDist -= Math.hypot(stepX, stepY);

      if (
        p.remainingDist <= 0 ||
        p.x < this.cfg.wallThicknessPx ||
        p.x > this.cfg.arenaWidth - this.cfg.wallThicknessPx ||
        p.y < this.cfg.wallThicknessPx ||
        p.y > this.cfg.arenaHeight - this.cfg.wallThicknessPx
      ) {
        this.spawnHitSparks(p.x, p.y, p.color, 3);
        continue;
      }

      if (this.segmentHitsAnyCover(p.prevX, p.prevY, p.x, p.y)) {
        this.spawnHitSparks(p.x, p.y, 0x94a3b8, 4);
        continue;
      }

      let consumed = false;
      if (p.fromPlayer) {
        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const e = this.enemies[i];
          if (this.segmentHitsCircle(p.prevX, p.prevY, p.x, p.y, e.x, e.y, e.radius + p.radius)) {
            this.applyEnemyDamage(e, i, p);
            consumed = true;
            break;
          }
        }
      } else {
        if (
          this.segmentHitsCircle(
            p.prevX,
            p.prevY,
            p.x,
            p.y,
            this.px,
            this.py,
            this.cfg.playerRadiusPx + p.radius,
          )
        ) {
          this.damagePlayer(p.damage, p.prevX, p.prevY);
          this.spawnHitSparks(p.x, p.y, 0x38bdf8, 6);
          consumed = true;
        }
      }

      if (!consumed) kept.push(p);
    }

    this.projectiles = kept;
  }

  private applyEnemyDamage(e: EnemyEntity, index: number, p: Projectile): void {
    this.pelletsHit++;
    if (p.shotId > 0) this.hitShotIds.add(p.shotId);
    if (e.firstHitAtSec === null) e.firstHitAtSec = this.runTimeSec;

    e.hp -= p.damage;
    e.hitFlashSec = 0.09;

    // Tactile knockback impulse
    const pLen = Math.max(1, Math.hypot(p.vx, p.vy));
    const kb = e.kind === 'crawler' ? 7 : 4.5;
    const res = this.resolveCircleArenaAndCover(
      e.x + (p.vx / pLen) * kb,
      e.y + (p.vy / pLen) * kb,
      e.radius,
    );
    e.x = res.x;
    e.y = res.y;

    this.spawnHitSparks(p.x, p.y, 0x7dd3fc, 5);

    if (e.hp <= 0) {
      // Enemy killed!
      const ttk = e.firstHitAtSec !== null ? Math.max(0.05, this.runTimeSec - e.firstHitAtSec) : 0.1;
      if (e.kind === 'crawler') {
        this.killsCrawler++;
        this.crawlerTtkSamples.push(ttk);
      } else {
        this.killsShooter++;
        this.shooterTtkSamples.push(ttk);
      }

      this.rings.push({
        x: e.x,
        y: e.y,
        radius: e.radius * 0.6,
        maxRadius: e.radius * 3.0,
        life: 0.28,
        maxLife: 0.28,
        color: e.kind === 'crawler' ? 0x38bdf8 : 0x818cf8,
      });
      this.spawnHitSparks(e.x, e.y, 0xbae6fd, 14);
      this.floats.push({
        x: e.x,
        y: e.y - 18,
        vy: -42,
        text: `擊殺!`,
        color: '#fde047',
        life: 0.65,
        maxLife: 0.65,
        big: true,
      });
      this.triggerShake(0.08, 3.8);
      this.sfx.playHitmarker(true);
      this.enemies.splice(index, 1);
    } else {
      this.floats.push({
        x: e.x + (Math.random() - 0.5) * 14,
        y: e.y - e.radius - 6,
        vy: -28,
        text: `${Math.round(p.damage)}`,
        color: '#e0f2fe',
        life: 0.42,
        maxLife: 0.42,
        big: false,
      });
      this.sfx.playHitmarker(false);
    }
  }

  private damagePlayer(amount: number, srcX: number, srcY: number): void {
    if (this.invulnSec > 0 || this.phase !== 'playing') return;
    this.hp = Math.max(0, this.hp - amount);
    this.damageTaken += amount;
    this.hitsTaken++;
    this.invulnSec = this.cfg.playerInvulnSec;
    this.hurtFlashSec = 0.28;

    // Slight knockback away from danger
    const dx = this.px - srcX;
    const dy = this.py - srcY;
    const len = Math.max(1, Math.hypot(dx, dy));
    const res = this.resolveCircleArenaAndCover(
      this.px + (dx / len) * 14,
      this.py + (dy / len) * 14,
      this.cfg.playerRadiusPx,
    );
    this.px = res.x;
    this.py = res.y;

    this.floats.push({
      x: this.px,
      y: this.py - 26,
      vy: -36,
      text: `-${Math.round(amount)}`,
      color: '#fb7185',
      life: 0.65,
      maxLife: 0.65,
      big: true,
    });
    this.triggerShake(0.16, 7.5);
    this.sfx.playPlayerHurt();

    if (this.hp <= 0) {
      this.finishRun('defeat');
    }
  }

  private finishRun(outcome: 'victory' | 'defeat'): void {
    this.phase = outcome;
    this.emitHudSnapshot();

    const avg = (arr: number[]) =>
      arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    const shotsHit = this.hitShotIds.size;
    const sprintRatioPct =
      this.movingTimeSec > 0.1 ? (this.sprintingTimeSec / this.movingTimeSec) * 100 : 0;

    let deviceMode: 'desktop' | 'touch' | 'mixed' = 'desktop';
    if (this.intentCtrl.usedTouch && this.intentCtrl.usedDesktop) deviceMode = 'mixed';
    else if (this.intentCtrl.usedTouch) deviceMode = 'touch';
    else deviceMode = this.intentCtrl.activeDevice;

    this.callbacks.onRunFinished({
      outcome,
      deviceMode,
      runTimeSec: this.runTimeSec,
      wavesCleared: outcome === 'victory' ? PROTOTYPE_A_WAVES.length : this.waveIndex,
      totalWaves: PROTOTYPE_A_WAVES.length,
      killsTotal: this.killsCrawler + this.killsShooter,
      killsCrawler: this.killsCrawler,
      killsShooter: this.killsShooter,
      avgCrawlerTtkSec: avg(this.crawlerTtkSamples),
      avgShooterTtkSec: avg(this.shooterTtkSamples),
      shotsFired: this.shotsFired,
      shotsHit,
      accuracyPct: this.shotsFired > 0 ? (shotsHit / this.shotsFired) * 100 : 0,
      pelletsHit: this.pelletsHit,
      rifleAmmoUsed: this.rifleAmmoUsed,
      shotgunAmmoUsed: this.shotgunAmmoUsed,
      reloadCount: this.reloadCount,
      damageTaken: this.damageTaken,
      hitsTaken: this.hitsTaken,
      sprintRatioPct,
      heldSprintAlmostAllRun: sprintRatioPct >= 85,
      supplyUses: this.supplyUses,
    });
  }

  private stepFxOnly(dt: number): void {
    this.particles = this.particles.filter((pt) => {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      pt.life -= dt;
      return pt.life > 0;
    });

    this.rings = this.rings.filter((r) => {
      r.life -= dt;
      const p = 1 - Math.max(0, r.life / r.maxLife);
      r.radius = Phaser.Math.Linear(r.radius, r.maxRadius, Math.min(1, p * 0.45 + 0.1));
      return r.life > 0;
    });

    this.floats = this.floats.filter((f) => {
      f.y += f.vy * dt;
      f.life -= dt;
      return f.life > 0;
    });
  }

  private spawnHitSparks(x: number, y: number, color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.16 + Math.random() * 0.18,
        maxLife: 0.34,
        size: 2.5 + Math.random() * 2.5,
        color,
      });
    }
  }

  private triggerShake(durationSec: number, mag: number): void {
    this.screenShakeSec = Math.max(this.screenShakeSec, durationSec);
    this.screenShakeMag = Math.max(this.screenShakeMag, mag);
  }

  // --- Geometry & Cover Collision ---

  private resolveCircleArenaAndCover(x: number, y: number, r: number): { x: number; y: number } {
    const pad = this.cfg.wallThicknessPx + r;
    let cx = Phaser.Math.Clamp(x, pad, this.cfg.arenaWidth - pad);
    let cy = Phaser.Math.Clamp(y, pad, this.cfg.arenaHeight - pad);

    for (const c of ARENA_COVERS) {
      const nearestX = Phaser.Math.Clamp(cx, c.x, c.x + c.w);
      const nearestY = Phaser.Math.Clamp(cy, c.y, c.y + c.h);
      const dx = cx - nearestX;
      const dy = cy - nearestY;
      const distSq = dx * dx + dy * dy;
      if (distSq < r * r) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.001) {
          const push = r - dist;
          cx += (dx / dist) * push;
          cy += (dy / dist) * push;
        } else {
          // Center inside rect fallback: push along shallowest axis
          const dl = Math.abs(cx - c.x);
          const dr = Math.abs(c.x + c.w - cx);
          const dt = Math.abs(cy - c.y);
          const db = Math.abs(c.y + c.h - cy);
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) cx = c.x - r;
          else if (m === dr) cx = c.x + c.w + r;
          else if (m === dt) cy = c.y - r;
          else cy = c.y + c.h + r;
        }
      }
    }
    return { x: cx, y: cy };
  }

  private steerAroundCover(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    r: number,
  ): { x: number; y: number } {
    const probe = 36;
    if (!this.segmentHitsAnyCover(x, y, x + dirX * probe, y + dirY * probe)) {
      return { x: dirX, y: dirY };
    }
    const leftX = -dirY;
    const leftY = dirX;
    const rightX = dirY;
    const rightY = -dirX;
    const leftClear = !this.segmentHitsAnyCover(
      x,
      y,
      x + (dirX * 0.4 + leftX * 0.9) * (probe + r),
      y + (dirY * 0.4 + leftY * 0.9) * (probe + r),
    );
    if (leftClear) return { x: dirX * 0.35 + leftX * 0.94, y: dirY * 0.35 + leftY * 0.94 };
    return { x: dirX * 0.35 + rightX * 0.94, y: dirY * 0.35 + rightY * 0.94 };
  }

  private segmentHitsAnyCover(x1: number, y1: number, x2: number, y2: number): boolean {
    for (const c of ARENA_COVERS) {
      if (this.segmentHitsRect(x1, y1, x2, y2, c)) return true;
    }
    return false;
  }

  private segmentHitsRect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: CoverRect,
  ): boolean {
    let t0 = 0;
    let t1 = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const checks: Array<[number, number]> = [
      [-dx, x1 - r.x],
      [dx, r.x + r.w - x1],
      [-dy, y1 - r.y],
      [dy, r.y + r.h - y1],
    ];
    for (const [p, q] of checks) {
      if (Math.abs(p) < 1e-8) {
        if (q < 0) return false;
      } else {
        const t = q / p;
        if (p < 0) {
          if (t > t1) return false;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return false;
          if (t < t1) t1 = t;
        }
      }
    }
    return t0 <= t1;
  }

  private segmentHitsCircle(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    cx: number,
    cy: number,
    r: number,
  ): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 1e-6) {
      t = Phaser.Math.Clamp(((cx - x1) * dx + (cy - y1) * dy) / lenSq, 0, 1);
    }
    const nx = x1 + t * dx;
    const ny = y1 + t * dy;
    return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) <= r * r;
  }

  // --- Rendering (A1 Rounded Vector + A3 Warm/Cold Contrast + 3/4 Top-Down Depth) ---

  private drawArenaFloor(): void {
    const g = this.floorGfx;
    g.clear();
    const W = this.cfg.arenaWidth;
    const H = this.cfg.arenaHeight;
    const T = this.cfg.wallThicknessPx;

    // Cold slate-blue arctic base floor
    g.fillStyle(0x0f1c2e, 1);
    g.fillRect(0, 0, W, H);

    // Subtle tactical snow-grid tiles
    g.lineStyle(1, 0x1c314a, 0.55);
    const tile = 64;
    for (let x = T; x < W - T; x += tile) {
      g.lineBetween(x, T, x, H - T);
    }
    for (let y = T; y < H - T; y += tile) {
      g.lineBetween(T, y, W - T, y);
    }

    // Subtle frosted snow drifts (rounded vectors)
    g.fillStyle(0x1b334f, 0.35);
    g.fillEllipse(210, 130, 180, 90);
    g.fillEllipse(1060, 580, 210, 95);
    g.fillEllipse(1040, 150, 160, 70);
    g.fillEllipse(230, 590, 175, 80);

    // Center thermal zone ring around Supply Crate
    g.lineStyle(1.5, 0xf59e0b, 0.25);
    g.strokeCircle(W * 0.5, H * 0.5, this.cfg.supplyInteractRangePx);

    // Outer perimeter containment wall (3/4 beveled steel)
    g.fillStyle(0x1e293b, 1);
    g.fillRect(0, 0, W, T);
    g.fillRect(0, H - T, W, T);
    g.fillRect(0, 0, T, H);
    g.fillRect(W - T, 0, T, H);
    g.lineStyle(2, 0x38bdf8, 0.45);
    g.strokeRect(T, T, W - T * 2, H - T * 2);

    // 3/4 Top-Down Cover Blocks (shadow + front extruded face + frosted top)
    for (const c of ARENA_COVERS) {
      const depth = 12;
      // Ground shadow
      g.fillStyle(0x060b14, 0.55);
      g.fillRoundedRect(c.x + 6, c.y + 8, c.w, c.h, 10);
      // Front vertical extrusion face
      g.fillStyle(0x162436, 1);
      g.fillRoundedRect(c.x, c.y, c.w, c.h, 10);
      // Top raised surface (shifted up to create 3/4 feel)
      g.fillStyle(0x283e58, 1);
      g.fillRoundedRect(c.x + 2, c.y - depth * 0.55, c.w - 4, c.h - depth * 0.45, 9);
      // Frost highlight edge
      g.lineStyle(2, 0x7dd3fc, 0.45);
      g.strokeRoundedRect(c.x + 2, c.y - depth * 0.55, c.w - 4, c.h - depth * 0.45, 9);
    }
  }

  private renderFrame(): void {
    const g = this.worldGfx;
    const fx = this.fxGfx;
    g.clear();
    fx.clear();

    // Camera micro-shake offset
    let sx = 0;
    let sy = 0;
    if (this.screenShakeSec > 0) {
      sx = (Math.random() * 2 - 1) * this.screenShakeMag;
      sy = (Math.random() * 2 - 1) * this.screenShakeMag;
    }
    this.cameras.main.setScroll(sx, sy);

    // 1. Interactive Thermal Supply Crate
    this.drawSupplyCrate(g);

    // 2. Aim Laser Sight (subtle warm dotted/thin line — pure manual direction)
    const wCfg = this.cfg.weapons[this.weaponId];
    const laserLen = Math.min(wCfg.rangePx, 280);
    g.lineStyle(1.5, 0xfbbf24, 0.25);
    g.lineBetween(
      this.px + Math.cos(this.aimAngle) * 24,
      this.py + Math.sin(this.aimAngle) * 24,
      this.px + Math.cos(this.aimAngle) * laserLen,
      this.py + Math.sin(this.aimAngle) * laserLen,
    );

    // 3. Enemies (Cold silhouette + BRIGHT GLOWING EYES!)
    for (const e of this.enemies) {
      this.drawEnemy(g, e);
    }

    // 4. Player (Warm amber arctic suit)
    this.drawPlayer(g);

    // 5. Projectiles & Tracers
    for (const p of this.projectiles) {
      if (p.fromPlayer) {
        fx.lineStyle(p.radius * 0.9, p.color, 0.88);
        fx.lineBetween(p.prevX, p.prevY, p.x, p.y);
        fx.fillStyle(0xfef9c3, 1);
        fx.fillCircle(p.x, p.y, p.radius);
      } else {
        // Enemy frost bolt with cold cyan aura
        fx.fillStyle(0x38bdf8, 0.32);
        fx.fillCircle(p.x, p.y, p.radius * 1.9);
        fx.fillStyle(0xe0f2fe, 1);
        fx.fillCircle(p.x, p.y, p.radius);
      }
    }

    // 6. Shock Rings & Particles
    for (const r of this.rings) {
      const alpha = Math.max(0, r.life / r.maxLife);
      fx.lineStyle(3, r.color, alpha * 0.85);
      fx.strokeCircle(r.x, r.y, r.radius);
    }
    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      fx.fillStyle(pt.color, alpha);
      fx.fillCircle(pt.x, pt.y, pt.size * (0.5 + 0.5 * alpha));
    }

    // 7. Player hurt edge vignette
    if (this.hurtFlashSec > 0) {
      const a = (this.hurtFlashSec / 0.28) * 0.35;
      fx.lineStyle(26, 0xf43f5e, a);
      fx.strokeRect(13, 13, this.cfg.arenaWidth - 26, this.cfg.arenaHeight - 26);
    }

    // 8. Interact prompt (desktop hint) & Wave banner
    if (this.canInteract && this.intentCtrl.activeDevice === 'desktop') {
      this.interactLabel.setPosition(this.supplyX, this.supplyY - 40).setVisible(true);
    } else {
      this.interactLabel.setVisible(false);
    }

    if (this.waveBannerSec > 0) {
      this.bannerLabel
        .setText(this.waveBannerText)
        .setAlpha(Math.min(1, this.waveBannerSec))
        .setVisible(true);
    } else {
      this.bannerLabel.setVisible(false);
    }

    // 9. Floating damage numbers
    this.renderFloatingNums();
  }

  private drawSupplyCrate(g: Phaser.GameObjects.Graphics): void {
    const ready = this.supplyCooldownSec <= 0;
    const x = this.supplyX;
    const y = this.supplyY;

    // Ground shadow
    g.fillStyle(0x050911, 0.55);
    g.fillCircle(x + 2, y + 6, 22);

    if (ready) {
      g.fillStyle(0xf59e0b, 0.14);
      g.fillCircle(x, y, 32);
    }

    g.fillStyle(ready ? 0x422006 : 0x1e293b, 1);
    g.fillRoundedRect(x - 18, y - 16, 36, 32, 8);
    g.lineStyle(2, ready ? 0xfbbf24 : 0x475569, 1);
    g.strokeRoundedRect(x - 18, y - 16, 36, 32, 8);

    // Warm cross icon
    g.fillStyle(ready ? 0xfde047 : 0x64748b, 1);
    g.fillRect(x - 8, y - 2.5, 16, 5);
    g.fillRect(x - 2.5, y - 8, 5, 16);

    if (!ready) {
      const frac = 1 - this.supplyCooldownSec / this.cfg.supplyCooldownSec;
      g.fillStyle(0x0b121c, 0.9);
      g.fillRect(x - 16, y + 20, 32, 4);
      g.fillStyle(0x38bdf8, 1);
      g.fillRect(x - 16, y + 20, 32 * frac, 4);
    }
  }

  private drawPlayer(g: Phaser.GameObjects.Graphics): void {
    const blink = this.invulnSec > 0 && Math.floor(this.invulnSec * 24) % 2 === 0;
    const r = this.cfg.playerRadiusPx;
    const cos = Math.cos(this.aimAngle);
    const sin = Math.sin(this.aimAngle);

    // Ground shadow (3/4 offset)
    g.fillStyle(0x040810, 0.55);
    g.fillEllipse(this.px, this.py + 12, r * 2.0, r * 1.15);

    // Warm thermal halo (A3 contrast vs cold arena)
    g.fillStyle(this.isSprinting ? 0xfbbf24 : 0xf97316, this.isSprinting ? 0.2 : 0.1);
    g.fillCircle(this.px, this.py, r * (this.isSprinting ? 1.85 : 1.45));

    // Rounded torso (warm amber/orange suit)
    g.fillStyle(blink ? 0xffffff : 0xd97706, 1);
    g.fillCircle(this.px, this.py, r);
    g.lineStyle(2.5, blink ? 0xfecdd3 : 0xfde68a, 1);
    g.strokeCircle(this.px, this.py, r);

    // Helmet / visor facing aim direction
    g.fillStyle(0xfef3c7, 0.95);
    g.fillCircle(this.px + cos * 6, this.py + sin * 6, 7);
    g.fillStyle(0x0f172a, 0.9);
    g.fillCircle(this.px + cos * 9, this.py + sin * 9, 4.2);

    // Weapon barrel (distinct silhouette for Rifle vs Shotgun)
    const barrelLen = this.weaponId === 'rifle' ? 25 : 20;
    const barrelW = this.weaponId === 'rifle' ? 5 : 7.5;
    const bx1 = this.px + cos * (8 - this.recoilOffset * 0.5);
    const by1 = this.py + sin * (8 - this.recoilOffset * 0.5);
    const bx2 = this.px + cos * (barrelLen - this.recoilOffset);
    const by2 = this.py + sin * (barrelLen - this.recoilOffset);
    g.lineStyle(barrelW, 0xf8fafc, 1);
    g.lineBetween(bx1, by1, bx2, by2);

    // Muzzle flash bloom
    if (this.muzzleFlashSec > 0) {
      g.fillStyle(0xfef08a, 0.95);
      g.fillCircle(bx2 + cos * 6, by2 + sin * 6, this.weaponId === 'shotgun' ? 12 : 7);
    }

    // Reload progress arc around player
    if (this.reloading) {
      const w = this.cfg.weapons[this.weaponId];
      const frac = Math.min(1, this.reloadElapsedSec / w.reloadSec);
      g.lineStyle(3.5, 0xfbbf24, 0.9);
      g.beginPath();
      g.arc(
        this.px,
        this.py,
        r + 9,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * frac,
        false,
      );
      g.strokePath();
    }
  }

  private drawEnemy(g: Phaser.GameObjects.Graphics, e: EnemyEntity): void {
    const flash = e.hitFlashSec > 0;
    const cos = Math.cos(e.facing);
    const sin = Math.sin(e.facing);
    const perpX = -sin;
    const perpY = cos;

    // 3/4 ground shadow
    g.fillStyle(0x030712, 0.55);
    g.fillEllipse(e.x, e.y + e.radius * 0.65, e.radius * 2.0, e.radius * 1.1);

    if (e.kind === 'crawler') {
      // Telegraph lunge glow ring
      if (e.windingUp) {
        g.lineStyle(2.5, 0xf43f5e, 0.85);
        g.strokeCircle(e.x, e.y, e.radius + 7);
      }

      // Rounded hunched frost body (cold dark cyan-indigo)
      g.fillStyle(flash ? 0xffffff : 0x164e63, 1);
      g.fillCircle(e.x, e.y, e.radius);
      g.lineStyle(2, flash ? 0xffffff : 0x22d3ee, 0.95);
      g.strokeCircle(e.x, e.y, e.radius);

      // Glowing predatory eyes (A3 focal contrast!)
      const eyeColor = e.windingUp ? 0xfb7185 : 0x67e8f9;
      const eyeGlow = e.windingUp ? 0xf43f5e : 0x06b6d4;
      const ex1 = e.x + cos * 8 + perpX * 5.5;
      const ey1 = e.y + sin * 8 + perpY * 5.5;
      const ex2 = e.x + cos * 8 - perpX * 5.5;
      const ey2 = e.y + sin * 8 - perpY * 5.5;

      g.fillStyle(eyeGlow, 0.42);
      g.fillCircle(ex1, ey1, 5.5);
      g.fillCircle(ex2, ey2, 5.5);
      g.fillStyle(eyeColor, 1);
      g.fillCircle(ex1, ey1, 2.8);
      g.fillCircle(ex2, ey2, 2.8);
    } else {
      // Frost Shooter (tall crystalline armored cold violet-blue)
      if (e.windingUp) {
        // Charging frost telegraph beam + glow
        g.lineStyle(1.5, 0x38bdf8, 0.45);
        g.lineBetween(e.x, e.y, this.px, this.py);
        g.lineStyle(2.5, 0x7dd3fc, 0.9);
        g.strokeCircle(e.x, e.y, e.radius + 6);
      }

      g.fillStyle(flash ? 0xffffff : 0x1e1b4b, 1);
      g.fillRoundedRect(
        e.x - e.radius,
        e.y - e.radius,
        e.radius * 2,
        e.radius * 2,
        10,
      );
      g.lineStyle(2.2, flash ? 0xffffff : 0x818cf8, 0.95);
      g.strokeRoundedRect(
        e.x - e.radius,
        e.y - e.radius,
        e.radius * 2,
        e.radius * 2,
        10,
      );

      // Glowing twin visor eyes
      const eyeColor = e.windingUp ? 0xfef08a : 0x38bdf8;
      const ex1 = e.x + cos * 9 + perpX * 6;
      const ey1 = e.y + sin * 9 + perpY * 6;
      const ex2 = e.x + cos * 9 - perpX * 6;
      const ey2 = e.y + sin * 9 - perpY * 6;
      g.fillStyle(0x38bdf8, 0.4);
      g.fillCircle(ex1, ey1, 6);
      g.fillCircle(ex2, ey2, 6);
      g.fillStyle(eyeColor, 1);
      g.fillCircle(ex1, ey1, 3);
      g.fillCircle(ex2, ey2, 3);
    }

    // Compact health bar above damaged enemy
    if (e.hp < e.maxHp) {
      const bw = 34;
      const bx = e.x - bw / 2;
      const by = e.y - e.radius - 10;
      g.fillStyle(0x0b121c, 0.85);
      g.fillRect(bx, by, bw, 5);
      g.fillStyle(e.kind === 'crawler' ? 0x22d3ee : 0x818cf8, 1);
      g.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 5);
    }
  }

  private renderFloatingNums(): void {
    for (let i = 0; i < this.floats.length; i++) {
      const f = this.floats[i];
      let lbl: Phaser.GameObjects.Text;
      if (i < this.floatPool.length) {
        lbl = this.floatPool[i];
        lbl.setVisible(true);
      } else {
        lbl = this.add
          .text(0, 0, '', {
            fontFamily: 'JetBrains Mono, Noto Sans TC, sans-serif',
            fontStyle: 'bold',
            stroke: '#060b14',
            strokeThickness: 3,
          })
          .setOrigin(0.5)
          .setDepth(30);
        this.floatPool.push(lbl);
      }
      lbl
        .setPosition(f.x, f.y)
        .setText(f.text)
        .setColor(f.color)
        .setFontSize(f.big ? '15px' : '12px')
        .setAlpha(Math.min(1, f.life / f.maxLife));
    }
    for (let i = this.floats.length; i < this.floatPool.length; i++) {
      this.floatPool[i].setVisible(false);
    }
  }

  public emitHudSnapshot(): void {
    const w = this.cfg.weapons[this.weaponId];
    this.callbacks.onHudUpdate({
      hp: Math.ceil(this.hp),
      maxHp: this.cfg.playerMaxHp,
      weaponId: this.weaponId,
      weaponName: w.name,
      ammo: this.ammo[this.weaponId],
      magSize: w.magSize,
      reloading: this.reloading,
      reloadProgress: this.reloading ? Math.min(1, this.reloadElapsedSec / w.reloadSec) : 0,
      sprinting: this.isSprinting,
      waveIndex: this.waveIndex + 1,
      totalWaves: PROTOTYPE_A_WAVES.length,
      enemiesAlive: this.enemies.length,
      totalKills: this.killsCrawler + this.killsShooter,
      totalEnemiesInRun: this.totalEnemiesInRun,
      runTimeSec: this.runTimeSec,
      canInteract: this.canInteract,
      supplyReady: this.supplyCooldownSec <= 0,
      supplyCooldownSec: this.supplyCooldownSec,
      activeDevice: this.intentCtrl.activeDevice,
      phase: this.phase,
    });
  }
}
