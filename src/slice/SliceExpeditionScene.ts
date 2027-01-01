import Phaser from 'phaser';
import { CoverRect, PrototypeAConfig, WeaponId } from '../prototype-a/config.ts';
import { InputDeviceKind, IntentController } from '../prototype-a/input.ts';
import { CombatSfx } from '../prototype-a/sfx.ts';
import { AFFIX_CATALOG, AffixId } from './affix.ts';
import { DifficultyPresetConfig, DifficultyTier } from './config.ts';
import { LootCargoItem, SliceWorldState, sizeLabel } from './state.ts';

type EnemyKind = 'crawler' | 'shooter';

interface SliceEnemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  radius: number;
  hitFlashSec: number;
  attackCooldownSec: number;
  windupSec: number;
  windingUp: boolean;
  lungeDirX: number;
  lungeDirY: number;
  strafeSign: number;
  /** v1.2 Perception & Surround AI (no whole-map instant lock-on) */
  alerted: boolean;
  alertTimerSec: number;
  patrolAngle: number;
  patrolTimerSec: number;
  surroundAngleOffset: number;
}

interface ScrapCrate {
  id: number;
  x: number;
  y: number;
  items: LootCargoItem[];
  looted: boolean;
}

interface GroundDrop {
  id: number;
  x: number;
  y: number;
  item: LootCargoItem;
  magnetized?: boolean;
}

interface Projectile {
  fromPlayer: boolean;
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
  /** v1.2 Affix behaviors */
  ricochetSplit?: boolean;
  ricochetDepth?: number;
  pierceLeft?: number;
  piercesThinCover?: boolean;
  hitEnemyIds?: Set<number>;
  explosiveRadius?: number;
}

interface FxRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: number;
  life: number;
  maxLife: number;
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

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface ExpeditionHudSnapshot {
  difficulty: DifficultyTier;
  difficultyLabel: string;
  hp: number;
  maxHp: number;
  weaponId: WeaponId;
  equippedWeaponName: string | null;
  equippedBaseWeapon: WeaponId | null;
  activeAffixes: AffixId[];
  weaponTripsText: string | null;
  countdownSpeedMult: number;
  coldStartSec: number;
  rifleMag: number;
  rifleReserve: number;
  shotgunMag: number;
  shotgunReserve: number;
  reloading: boolean;
  reloadProgress: number;
  sprinting: boolean;
  magnetBoostSec: number;
  medkits: number;
  tripElapsedSec: number;
  inWarningPhase: boolean;
  inColdFront: boolean;
  coldFrontSurvivedSec: number;
  effectiveColdDps: number;
  coldMitigationPct: number;
  radarRangePx: number;
  beaconKw: number;
  warehouseProducts: number;
  productsFinishedThisTrip: number;
  backpackUsed: number;
  backpackMax: number;
  backpackCount: number;
  safeUsed: number;
  safeMax: number;
  safeCount: number;
  coresInCargo: number;
  cratesRemaining: number;
  enemiesAlive: number;
  interactPrompt: string | null;
  extractProgress: number;
  activeDevice: InputDeviceKind;
}

export interface SliceExpeditionCallbacks {
  onHudUpdate: (snap: ExpeditionHudSnapshot) => void;
  onStickRender: () => void;
  onToast: (msg: string, kind?: 'info' | 'warn' | 'err') => void;
  onReturnToBase: (outcome: 'extracted' | 'died', summaryMsg: string) => void;
}

const SLICE_COVERS: CoverRect[] = [
  { x: 240, y: 180, w: 140, h: 64 },
  { x: 640, y: 160, w: 170, h: 52 },
  { x: 1180, y: 180, w: 140, h: 64 },
  { x: 320, y: 420, w: 72, h: 120 },
  { x: 740, y: 400, w: 130, h: 80 },
  { x: 1180, y: 420, w: 72, h: 120 },
  { x: 240, y: 690, w: 150, h: 58 },
  { x: 1190, y: 690, w: 150, h: 58 },
  { x: 540, y: 660, w: 120, h: 48 },
  { x: 940, y: 660, w: 120, h: 48 },
];

const CRATE_SPOTS = [
  { x: 180, y: 140 },
  { x: 800, y: 110 },
  { x: 1420, y: 140 },
  { x: 170, y: 480 },
  { x: 805, y: 340 },
  { x: 1430, y: 480 },
  { x: 190, y: 800 },
  { x: 590, y: 595 },
  { x: 1410, y: 800 },
  // Extra 4 spots for Hard (11 crates) & Hell (13 crates)
  { x: 480, y: 130 },
  { x: 1100, y: 130 },
  { x: 1010, y: 595 },
  { x: 520, y: 820 },
];

const SPRITE_KEYS = {
  player: 'slice_player',
  crawler: 'slice_crawler',
  shooter: 'slice_shooter',
  lootCrate: 'slice_loot_crate',
  outdoorGround: 'slice_outdoor_ground',
  ruinWall: 'slice_ruin_wall',
  deadTree: 'slice_dead_tree',
  beacon: 'slice_beacon',
} as const;

/** Exact aspect-ratio display sizes (exported PNGs in public/assets/ are <= 2.0x these values) */
const SPRITE_DISPLAY = {
  player: { width: 32, height: 64, originX: 0.5, originY: 0.72, shadowW: 38, shadowH: 15, shadowOffsetY: 13 },
  crawler: { width: 45, height: 48, originX: 0.5, originY: 0.62, shadowW: 44, shadowH: 17, shadowOffsetY: 13 },
  shooter: { width: 46, height: 66, originX: 0.5, originY: 0.72, shadowW: 44, shadowH: 17, shadowOffsetY: 14 },
  lootCrate: { width: 56, height: 50, originX: 0.5, originY: 0.58, shadowW: 54, shadowH: 20, shadowOffsetY: 14 },
  deadTree: { width: 64, height: 88, originX: 0.5, originY: 0.86, shadowW: 56, shadowH: 18, shadowOffsetY: 4 },
  beacon: { width: 48, height: 75, originX: 0.5, originY: 0.84, shadowW: 52, shadowH: 18, shadowOffsetY: 6 },
} as const;

/** Deterministic perimeter/snow-pocket dead trees — decorative only, never block lanes or alter collision */
const DEAD_TREE_SPOTS: ReadonlyArray<{ x: number; y: number; scale: number; flipX: boolean }> = [
  { x: 92, y: 95, scale: 0.96, flipX: false },
  { x: 470, y: 88, scale: 0.86, flipX: true },
  { x: 1090, y: 92, scale: 0.94, flipX: false },
  { x: 1515, y: 105, scale: 1.0, flipX: true },
  { x: 88, y: 315, scale: 0.9, flipX: true },
  { x: 1510, y: 325, scale: 0.92, flipX: false },
  { x: 96, y: 635, scale: 0.98, flipX: false },
  { x: 1508, y: 645, scale: 0.88, flipX: true },
  { x: 95, y: 868, scale: 0.94, flipX: true },
  { x: 435, y: 865, scale: 0.88, flipX: false },
  { x: 645, y: 878, scale: 0.84, flipX: true },
  { x: 965, y: 878, scale: 0.86, flipX: false },
  { x: 1155, y: 868, scale: 0.9, flipX: true },
  { x: 1510, y: 870, scale: 0.96, flipX: false },
];

interface SnowFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
}

export class SliceExpeditionScene extends Phaser.Scene {
  public worldState!: SliceWorldState;
  public intentCtrl!: IntentController;
  public sfx = new CombatSfx();
  private callbacks!: SliceExpeditionCallbacks;

  private effDiff!: DifficultyPresetConfig;
  private effCombatCfg!: PrototypeAConfig;

  private externalPaused = false;
  private finished = false;

  // Player coordinates in 1600×960 world
  private px = 800;
  private py = 835;
  private aimAngle = -Math.PI / 2;
  private invulnSec = 0;
  private hurtFlashSec = 0;
  private muzzleFlashSec = 0;
  private recoilOffset = 0;
  private isSprinting = false;
  private magnetBoostSec = 0;
  private playerBobPhase = 0;
  private playerMoving = false;

  // Weapon runtime
  private weaponId: WeaponId = 'rifle';
  private fireCooldownSec = 0;
  private reloading = false;
  private reloadElapsedSec = 0;

  // Extraction pad & spawn safe sanctuary at South-Center
  private extractX = 800;
  private extractY = 865;
  private extractHoldElapsed = 0;
  private spawnSafeSec = 3.5;

  // Expedition clock & Cold Front
  private tripElapsedSec = 0;
  private coldFrontSurvivedSec = 0;
  private warned8Min = false;
  private warned10Min = false;
  private reinforceTimerSec = 0;
  private killsTotal = 0;
  private damageTaken = 0;
  private coresSpawnedThisTrip = 0;
  private tripCoreTarget = 2;

  // World entities
  private crates: ScrapCrate[] = [];
  private groundDrops: GroundDrop[] = [];
  private enemies: SliceEnemy[] = [];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private fxRings: FxRing[] = [];
  private snowFlakes: SnowFlake[] = [];
  private floats: FloatingText[] = [];
  private nextId = 1;
  private screenShakeSec = 0;
  private screenShakeMag = 0;
  private nearCrate: ScrapCrate | null = null;
  private nearExtract = false;

  // Graphics & Pooled Sprites (v0.5–v1.0)
  private groundTileSprite: Phaser.GameObjects.TileSprite | null = null;
  private floorGfx!: Phaser.GameObjects.Graphics;
  private worldGfx!: Phaser.GameObjects.Graphics;
  private fxGfx!: Phaser.GameObjects.Graphics;
  private atmoGfx!: Phaser.GameObjects.Graphics;
  private failedTextures = new Set<string>();
  private staticPropSprites: Phaser.GameObjects.Image[] = [];
  private beaconSprite: Phaser.GameObjects.Image | null = null;
  private playerSprite: Phaser.GameObjects.Image | null = null;
  private crateSpritePool: Phaser.GameObjects.Image[] = [];
  private enemySpritePool: Phaser.GameObjects.Image[] = [];
  private floatPool: Phaser.GameObjects.Text[] = [];
  private promptLabel!: Phaser.GameObjects.Text;
  private safeZoneLabel!: Phaser.GameObjects.Text;
  private bannerLabel!: Phaser.GameObjects.Text;
  private bannerSec = 0;
  private bannerText = '';
  private hudAccum = 0;

  private handleKeyH: (e: KeyboardEvent) => void;

  constructor() {
    super({ key: 'SliceExpeditionScene' });
    this.handleKeyH = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if ((e.code === 'KeyH' || e.key.toLowerCase() === 'h') && !this.externalPaused && !this.finished) {
        this.useMedkit();
      }
    };
  }

  public preload(): void {
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      this.failedTextures.add(file.key);
    });

    const manifest: Array<[string, string]> = [
      [SPRITE_KEYS.player, './assets/player.png'],
      [SPRITE_KEYS.crawler, './assets/crawler.png'],
      [SPRITE_KEYS.shooter, './assets/shooter.png'],
      [SPRITE_KEYS.lootCrate, './assets/loot-crate.png'],
      [SPRITE_KEYS.outdoorGround, './assets/outdoor-ground.webp'],
      [SPRITE_KEYS.ruinWall, './assets/ruin-wall.png'],
      [SPRITE_KEYS.deadTree, './assets/dead-tree.png'],
      [SPRITE_KEYS.beacon, './assets/beacon.png'],
    ];
    for (const [key, url] of manifest) {
      if (!this.textures.exists(key)) {
        this.load.image(key, url);
      }
    }
  }

  private hasSprite(key: string): boolean {
    if (this.failedTextures.has(key)) return false;
    if (!this.textures?.exists(key)) return false;
    const tex = this.textures.get(key);
    return Boolean(tex && tex.key !== '__MISSING');
  }

  public getSafeZoneRadius(): number {
    return this.worldState.sliceCfg.extractRadiusPx + 24;
  }

  public isPlayerInSafeZone(): boolean {
    return (
      Math.hypot(this.px - this.extractX, this.py - this.extractY) <= this.getSafeZoneRadius() ||
      this.spawnSafeSec > 0
    );
  }

  public getPlayerPosition(): { x: number; y: number } {
    return { x: this.px, y: this.py };
  }

  public getVisualDebugState(): {
    fps: number;
    enemiesAlive: number;
    cratesRemaining: number;
    spritesReady: Record<string, boolean>;
  } {
    return {
      fps: Math.round((this.game?.loop?.actualFps ?? 0) * 10) / 10,
      enemiesAlive: this.enemies.length,
      cratesRemaining: this.crates.filter((c) => !c.looted).length,
      spritesReady: {
        player: this.hasSprite(SPRITE_KEYS.player),
        crawler: this.hasSprite(SPRITE_KEYS.crawler),
        shooter: this.hasSprite(SPRITE_KEYS.shooter),
        lootCrate: this.hasSprite(SPRITE_KEYS.lootCrate),
        outdoorGround: this.hasSprite(SPRITE_KEYS.outdoorGround),
        ruinWall: this.hasSprite(SPRITE_KEYS.ruinWall),
        deadTree: this.hasSprite(SPRITE_KEYS.deadTree),
        beacon: this.hasSprite(SPRITE_KEYS.beacon),
      },
    };
  }

  public initData(
    worldState: SliceWorldState,
    intentCtrl: IntentController,
    callbacks: SliceExpeditionCallbacks,
  ): void {
    this.worldState = worldState;
    this.intentCtrl = intentCtrl;
    this.callbacks = callbacks;
  }

  public setExternalPaused(paused: boolean): void {
    this.externalPaused = paused;
    if (paused) this.intentCtrl.resetTouches();
  }

  public useMedkit(): void {
    const res = this.worldState.dispatch({ type: 'USE_MEDKIT' });
    if (res.ok) {
      this.sfx.playSupplyUse();
      this.floats.push({
        x: this.px,
        y: this.py - 28,
        vy: -34,
        text: res.message,
        color: '#6ee7b7',
        life: 0.9,
        maxLife: 0.9,
      });
    } else {
      this.callbacks.onToast(res.message, 'warn');
    }
  }

  /** Debug helper so testers can immediately preview 8-min warning & 10-min Cold Front without waiting 10 real minutes */
  public debugAdvanceTime(seconds: number): void {
    if (this.finished) return;
    this.tripElapsedSec += seconds;
    // Also advance background factory proportionally so base & expedition stay physically synced!
    this.worldState.stepBackgroundFactory(seconds);
    this.checkColdFrontMilestones();
    this.callbacks.onToast(`已快轉 +${Math.round(seconds / 60)} 分鐘（基地產線已同步推進）`);
  }

  public create(): void {
    const cfg = this.worldState.sliceCfg;
    this.cameras.main.setBounds(0, 0, cfg.mapWidth, cfg.mapHeight);

    if (this.hasSprite(SPRITE_KEYS.outdoorGround)) {
      this.groundTileSprite = this.add
        .tileSprite(0, 0, cfg.mapWidth, cfg.mapHeight, SPRITE_KEYS.outdoorGround)
        .setOrigin(0, 0)
        .setTileScale(0.5, 0.5)
        .setTint(0x9ab3c9)
        .setDepth(-1);
    }

    this.floorGfx = this.add.graphics().setDepth(0);
    this.worldGfx = this.add.graphics().setDepth(5);
    this.fxGfx = this.add.graphics().setDepth(10);
    this.atmoGfx = this.add.graphics().setScrollFactor(0).setDepth(18);

    this.promptLabel = this.add
      .text(0, 0, '', {
        fontFamily: 'JetBrains Mono, Noto Sans TC, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#fef08a',
        backgroundColor: 'rgba(11,18,28,0.9)',
        padding: { x: 8, y: 4 },
      })
      .setOrigin(0.5)
      .setDepth(20)
      .setVisible(false);

    this.safeZoneLabel = this.add
      .text(this.extractX, this.extractY + 46, '撤離安全區（敵人禁入）', {
        fontFamily: 'Noto Sans TC, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#6ee7b7',
        backgroundColor: 'rgba(6,78,59,0.82)',
        padding: { x: 6, y: 2 },
      })
      .setOrigin(0.5)
      .setDepth(16);

    this.bannerLabel = this.add
      .text(640, 110, '', {
        fontFamily: 'Inter, Noto Sans TC, sans-serif',
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#fef08a',
        stroke: '#082f49',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(25)
      .setVisible(false);

    window.addEventListener('keydown', this.handleKeyH);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('keydown', this.handleKeyH);
      this.destroySpritePools();
    });

    this.drawMapFloor();
    this.initSnowFlakes();
    this.initSpritePools();
    this.initTripEntities();
  }

  private destroySpritePools(): void {
    this.groundTileSprite?.destroy();
    this.groundTileSprite = null;
    this.beaconSprite?.destroy();
    this.beaconSprite = null;
    for (const img of this.staticPropSprites) img.destroy();
    this.staticPropSprites = [];
    this.playerSprite?.destroy();
    this.playerSprite = null;
    for (const img of this.crateSpritePool) img.destroy();
    this.crateSpritePool = [];
    for (const img of this.enemySpritePool) img.destroy();
    this.enemySpritePool = [];
  }

  private initSpritePools(): void {
    this.beaconSprite?.destroy();
    this.beaconSprite = null;
    for (const img of this.staticPropSprites) img.destroy();
    this.staticPropSprites = [];
    this.playerSprite?.destroy();
    this.playerSprite = null;
    for (const img of this.crateSpritePool) img.destroy();
    this.crateSpritePool = [];
    for (const img of this.enemySpritePool) img.destroy();
    this.enemySpritePool = [];

    const cfg = this.worldState.sliceCfg;

    // 1. Ruin Wall Cover Sprites (exact SLICE_COVERS collision rects unchanged!)
    if (this.hasSprite(SPRITE_KEYS.ruinWall)) {
      SLICE_COVERS.forEach((c, idx) => {
        if (c.h > c.w) {
          // Tall vertical cover: stack 2 ruin segments cleanly inside the exact collision box
          const segW = c.w + 24;
          const segH = Math.round(c.h * 0.64);
          const yTop = c.y + c.h * 0.42;
          const yBot = c.y + c.h * 0.94;
          for (const [segIdx, sy] of [
            [0, yTop],
            [1, yBot],
          ] as Array<[number, number]>) {
            const spr = this.add
              .image(c.x + c.w * 0.5, sy, SPRITE_KEYS.ruinWall)
              .setOrigin(0.5, 0.78)
              .setDisplaySize(segW, segH)
              .setFlipX((idx + segIdx) % 2 === 1)
              .setDepth(6 + sy * 0.001);
            this.staticPropSprites.push(spr);
          }
        } else {
          const dispW = c.w + 18;
          const dispH = Math.max(c.h + 26, Math.round(dispW * 0.66));
          const anchorY = c.y + c.h * 0.96;
          const spr = this.add
            .image(c.x + c.w * 0.5, anchorY, SPRITE_KEYS.ruinWall)
            .setOrigin(0.5, 0.8)
            .setDisplaySize(dispW, dispH)
            .setFlipX(idx % 2 === 1)
            .setDepth(6 + anchorY * 0.001);
          this.staticPropSprites.push(spr);
        }
      });
    }

    // 2. Decorative Dead Trees in Outer Snow Pockets (non-blocking visual props)
    if (this.hasSprite(SPRITE_KEYS.deadTree)) {
      const tSpec = SPRITE_DISPLAY.deadTree;
      for (const spot of DEAD_TREE_SPOTS) {
        const spr = this.add
          .image(spot.x, spot.y, SPRITE_KEYS.deadTree)
          .setOrigin(tSpec.originX, tSpec.originY)
          .setDisplaySize(tSpec.width * spot.scale, tSpec.height * spot.scale)
          .setFlipX(spot.flipX)
          .setDepth(6 + spot.y * 0.001);
        this.staticPropSprites.push(spr);
      }
    }

    // 3. Extraction Circle Center Beacon Sprite
    if (this.hasSprite(SPRITE_KEYS.beacon)) {
      const bSpec = SPRITE_DISPLAY.beacon;
      this.beaconSprite = this.add
        .image(this.extractX, this.extractY, SPRITE_KEYS.beacon)
        .setOrigin(bSpec.originX, bSpec.originY)
        .setDisplaySize(bSpec.width, bSpec.height)
        .setDepth(6 + this.extractY * 0.001);
    }

    // 4. Player, Crate & Enemy Pools
    if (this.hasSprite(SPRITE_KEYS.player)) {
      this.playerSprite = this.add
        .image(this.px, this.py, SPRITE_KEYS.player)
        .setOrigin(SPRITE_DISPLAY.player.originX, SPRITE_DISPLAY.player.originY)
        .setDisplaySize(SPRITE_DISPLAY.player.width, SPRITE_DISPLAY.player.height)
        .setDepth(6.5);
    }

    if (this.hasSprite(SPRITE_KEYS.lootCrate)) {
      const cratePoolMax = Math.max(CRATE_SPOTS.length, cfg.crateCount);
      for (let i = 0; i < cratePoolMax; i++) {
        const img = this.add
          .image(-999, -999, SPRITE_KEYS.lootCrate)
          .setOrigin(SPRITE_DISPLAY.lootCrate.originX, SPRITE_DISPLAY.lootCrate.originY)
          .setDisplaySize(SPRITE_DISPLAY.lootCrate.width, SPRITE_DISPLAY.lootCrate.height)
          .setDepth(6)
          .setVisible(false);
        this.crateSpritePool.push(img);
      }
    }

    // Pre-allocate enemy sprite pool up to max across all difficulty tiers (zero churn during combat)
    const fallbackEnemyKey = this.hasSprite(SPRITE_KEYS.crawler)
      ? SPRITE_KEYS.crawler
      : this.hasSprite(SPRITE_KEYS.shooter)
        ? SPRITE_KEYS.shooter
        : null;
    if (fallbackEnemyKey) {
      const enemyPoolMax = Math.max(20, this.worldState.getEffectiveDifficulty().maxConcurrentEnemies);
      for (let i = 0; i < enemyPoolMax; i++) {
        const img = this.add
          .image(-999, -999, fallbackEnemyKey)
          .setDepth(6)
          .setVisible(false);
        this.enemySpritePool.push(img);
      }
    }
  }

  private initSnowFlakes(): void {
    const cfg = this.worldState.sliceCfg;
    this.snowFlakes = [];
    for (let i = 0; i < cfg.outdoorSnowParticleCount; i++) {
      this.snowFlakes.push({
        x: Math.random() * cfg.mapWidth,
        y: Math.random() * cfg.mapHeight,
        vx: -26 - Math.random() * 28,
        vy: 18 + Math.random() * 24,
        size: 1.2 + Math.random() * 1.6,
        alpha: 0.22 + Math.random() * 0.35,
      });
    }
  }

  private getActiveFiringAffixes(): AffixId[] {
    const eq = this.worldState.getEquippedWeapon();
    if (!eq || eq.baseWeapon !== this.weaponId) return [];
    return eq.affixes;
  }

  private initTripEntities(): void {
    const cfg = this.worldState.sliceCfg;
    this.effDiff = this.worldState.getEffectiveDifficulty();
    this.effCombatCfg = this.worldState.getEffectiveCombatConfig();
    const greedActive = this.worldState.hasActiveAffix('greed_coldfront');

    // Auto-select equipped experimental weapon's base firearm on deploy so player feels it immediately
    const eq = this.worldState.getEquippedWeapon();
    if (eq) {
      this.weaponId = eq.baseWeapon;
    }

    this.finished = false;
    this.px = this.extractX;
    this.py = this.extractY - 12;
    this.aimAngle = -Math.PI / 2;
    this.tripElapsedSec = 0;
    this.coldFrontSurvivedSec = 0;
    this.spawnSafeSec = 3.5; // >= 3s guaranteed spawn reaction grace
    this.magnetBoostSec = 0;
    this.warned8Min = false;
    this.warned10Min = false;
    this.reinforceTimerSec = Math.max(14, this.effDiff.normalReinforceIntervalSec * 0.65);
    this.killsTotal = 0;
    this.damageTaken = 0;
    this.extractHoldElapsed = 0;

    // Guaranteed 2-3 Unidentified Frozen Weapon Cores per trip (3-4 on Hell; Greed boosts high-tier chance)
    const minCores = Math.max(cfg.affixFoundry.coreGuaranteeMin, this.effDiff.coreGuaranteeMin);
    const maxCores = Math.max(minCores, cfg.affixFoundry.coreGuaranteeMax, this.effDiff.coreGuaranteeMax);
    this.tripCoreTarget = minCores + Math.floor(Math.random() * (maxCores - minCores + 1));
    this.coresSpawnedThisTrip = 0;
    const highChance = Math.min(0.85, this.effDiff.highTierCoreChance + (greedActive ? 0.3 : 0));

    // Populate Frozen Scrap Crates scaled by difficulty (Normal: 9, Hard: 11, Hell: 13)
    this.crates = [];
    const count = Math.min(this.effDiff.crateCount, CRATE_SPOTS.length);
    for (let i = 0; i < count; i++) {
      const spot = CRATE_SPOTS[i];
      const n =
        cfg.crateMinItems +
        Math.floor(Math.random() * Math.max(1, cfg.crateMaxItems - cfg.crateMinItems + 1));
      const items: LootCargoItem[] = [];
      for (let k = 0; k < n; k++) {
        items.push(this.worldState.rollRandomLootItem(Math.random, greedActive));
      }
      this.crates.push({
        id: this.nextId++,
        x: spot.x,
        y: spot.y,
        items,
        looted: false,
      });
    }

    // Spawn 1 visible glowing Unidentified Weapon Core drop right outside the South safe zone + seed remaining guaranteed cores in crates
    this.groundDrops = [];
    const firstCoreTier = Math.random() < highChance ? 'high' : 'standard';
    this.groundDrops.push({
      id: this.nextId++,
      x: 795,
      y: 718,
      item: this.worldState.createUnidentifiedCoreItem(firstCoreTier),
    });
    this.coresSpawnedThisTrip++;

    const remainingGuaranteed = Math.max(1, this.tripCoreTarget - this.coresSpawnedThisTrip);
    const crateOrder = this.crates.map((_, idx) => idx);
    for (let i = crateOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [crateOrder[i], crateOrder[j]] = [crateOrder[j], crateOrder[i]];
    }
    for (let c = 0; c < Math.min(remainingGuaranteed, crateOrder.length); c++) {
      const crate = this.crates[crateOrder[c]];
      const tier = Math.random() < highChance ? 'high' : 'standard';
      crate.items.unshift(this.worldState.createUnidentifiedCoreItem(tier));
      this.coresSpawnedThisTrip++;
    }

    // Spawn initial roaming enemies scaled by difficulty (Normal: 4+2=6, Hard: 6+3=9, Hell: 8+4=12)
    this.enemies = [];
    this.projectiles = [];
    this.particles = [];
    this.fxRings = [];
    this.floats = [];
    this.spawnEnemies(this.effDiff.initialCrawlers, this.effDiff.initialShooters);

    this.cameras.main.centerOn(this.px, this.py);
    const greedTag = greedActive ? ' · ⚡貪婪寒流(倒數×1.2)' : '';
    this.showBanner(
      `第 ${this.worldState.tripCount} 趟［${this.effDiff.label}］· 搜集凍結料與發光武裝核${greedTag}`,
      2.8,
    );
  }

  private spawnEnemies(crawlers: number, shooters: number): void {
    const diff = this.effDiff ?? this.worldState.getEffectiveDifficulty();
    const cCfg = this.effCombatCfg ?? this.worldState.getEffectiveCombatConfig();
    const spots = [
      { x: 200, y: 120 },
      { x: 520, y: 260 },
      { x: 800, y: 125 },
      { x: 1080, y: 260 },
      { x: 1400, y: 120 },
      { x: 170, y: 450 },
      { x: 560, y: 480 },
      { x: 1040, y: 480 },
      { x: 1430, y: 450 },
      { x: 340, y: 610 },
      { x: 1260, y: 610 },
      { x: 800, y: 530 },
    ];

    const pickSpot = (idx: number) => {
      for (let tries = 0; tries < spots.length; tries++) {
        const s = spots[(idx + tries + Math.floor(Math.random() * 3)) % spots.length];
        if (Math.hypot(s.x - this.px, s.y - this.py) > 310 && Math.hypot(s.x - this.extractX, s.y - this.extractY) > 260) {
          return { x: s.x + (Math.random() - 0.5) * 56, y: s.y + (Math.random() - 0.5) * 56 };
        }
      }
      return { x: 800, y: 140 };
    };

    const spreadSlots = [-0.95, -0.58, -0.22, 0.22, 0.58, 0.95, -1.25, 1.25];
    for (let i = 0; i < crawlers && this.enemies.length < diff.maxConcurrentEnemies; i++) {
      const p = pickSpot(i);
      const surroundOffset = spreadSlots[(this.enemies.length + i) % spreadSlots.length];
      this.enemies.push({
        id: this.nextId++,
        kind: 'crawler',
        x: p.x,
        y: p.y,
        facing: Math.atan2(this.py - p.y, this.px - p.x),
        hp: cCfg.crawlerHp,
        maxHp: cCfg.crawlerHp,
        radius: cCfg.crawlerRadiusPx,
        hitFlashSec: 0,
        attackCooldownSec: 0.5,
        windupSec: 0,
        windingUp: false,
        lungeDirX: 0,
        lungeDirY: 0,
        strafeSign: i % 2 === 0 ? 1 : -1,
        alerted: false,
        alertTimerSec: 0,
        patrolAngle: Math.random() * Math.PI * 2,
        patrolTimerSec: 1.5 + Math.random() * 2.5,
        surroundAngleOffset: surroundOffset,
      });
    }

    for (let i = 0; i < shooters && this.enemies.length < diff.maxConcurrentEnemies; i++) {
      const p = pickSpot(crawlers + i + 3);
      this.enemies.push({
        id: this.nextId++,
        kind: 'shooter',
        x: p.x,
        y: p.y,
        facing: Math.atan2(this.py - p.y, this.px - p.x),
        hp: cCfg.shooterHp,
        maxHp: cCfg.shooterHp,
        radius: cCfg.shooterRadiusPx,
        hitFlashSec: 0,
        attackCooldownSec: 1.0,
        windupSec: 0,
        windingUp: false,
        lungeDirX: 0,
        lungeDirY: 0,
        strafeSign: i % 2 === 0 ? 1 : -1,
        alerted: false,
        alertTimerSec: 0,
        patrolAngle: Math.random() * Math.PI * 2,
        patrolTimerSec: 1.5 + Math.random() * 2.5,
        surroundAngleOffset: 0,
      });
    }
  }

  private alertEnemiesByGunshot(srcX: number, srcY: number): void {
    const r = this.effDiff.gunshotAlertRadiusPx;
    for (const e of this.enemies) {
      if (Math.hypot(e.x - srcX, e.y - srcY) <= r) {
        e.alerted = true;
        e.alertTimerSec = Math.max(e.alertTimerSec, 11);
      }
    }
  }

  private showBanner(text: string, sec = 2.4): void {
    this.bannerText = text;
    this.bannerSec = sec;
  }

  private checkColdFrontMilestones(): void {
    const timing = this.worldState.getEffectiveColdFrontTiming();
    if (!this.warned8Min && this.tripElapsedSec >= timing.warnMin * 60) {
      this.warned8Min = true;
      this.showBanner('⚠ 寒潮逼近！建議準備前往南方撤離點', 3.5);
      this.callbacks.onToast('⚠ 撤離提醒：即將進入寒潮加壓階段', 'warn');
    }
    if (!this.warned10Min && this.tripElapsedSec >= timing.coldStartMin * 60) {
      this.warned10Min = true;
      this.showBanner(
        `❄ 寒潮降臨！持續掉溫＋敵移速 ×${this.effDiff.coldFrontEnemySpeedMult.toFixed(2)}＋增援`,
        4.0,
      );
      this.callbacks.onToast('❄ 寒潮開始！請盡速撤離（基地無人永遠安全）', 'err');
      this.spawnEnemies(2, 1);
    }
  }

  public update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.callbacks.onStickRender();

    if (this.externalPaused || this.finished) return;

    // 1. Step Base Factory continuously in background (base always safe!)
    this.worldState.stepBackgroundFactory(dt);

    // 2. Expedition timers & Cold Front pressure (respects Greed Cold Front 20% faster countdown)
    this.tripElapsedSec += dt;
    this.checkColdFrontMilestones();

    const sCfg = this.worldState.sliceCfg;
    const cCfg = this.effCombatCfg;
    const diff = this.effDiff;
    const timing = this.worldState.getEffectiveColdFrontTiming();
    const inColdFront = this.tripElapsedSec >= timing.coldStartMin * 60;
    const synergy = this.worldState.getLiveSynergy();

    if (inColdFront) {
      this.coldFrontSurvivedSec += dt;
      // Continuous cold front drain (mitigated purely by Base Beacon + Warehouse bonus!)
      const drain = synergy.effectiveColdDps * dt;
      this.worldState.playerHp = Math.max(0, this.worldState.playerHp - drain);
      this.damageTaken += drain;
      if (this.worldState.playerHp <= 0) {
        this.triggerDeath();
        return;
      }
    }

    // Periodic reinforcements (scaled by selected difficulty tier)
    this.reinforceTimerSec -= dt;
    if (this.reinforceTimerSec <= 0) {
      this.reinforceTimerSec = inColdFront
        ? diff.coldFrontReinforceIntervalSec
        : diff.normalReinforceIntervalSec;
      if (this.enemies.length < diff.maxConcurrentEnemies) {
        this.spawnEnemies(inColdFront ? 2 : 1, inColdFront ? 1 : this.enemies.length < 5 ? 1 : 0);
      }
    }

    if (this.invulnSec > 0) this.invulnSec = Math.max(0, this.invulnSec - dt);
    if (this.hurtFlashSec > 0) this.hurtFlashSec = Math.max(0, this.hurtFlashSec - dt);
    if (this.muzzleFlashSec > 0) this.muzzleFlashSec = Math.max(0, this.muzzleFlashSec - dt);
    if (this.fireCooldownSec > 0) this.fireCooldownSec = Math.max(0, this.fireCooldownSec - dt);
    if (this.bannerSec > 0) this.bannerSec = Math.max(0, this.bannerSec - dt);
    if (this.recoilOffset > 0) this.recoilOffset = Math.max(0, this.recoilOffset - dt * 38);
    if (this.screenShakeSec > 0) this.screenShakeSec = Math.max(0, this.screenShakeSec - dt);
    if (this.magnetBoostSec > 0) this.magnetBoostSec = Math.max(0, this.magnetBoostSec - dt);

    // 3. Sample unified PlayerIntent (convert player world pos to viewport coords for camera scroll!)
    const cam = this.cameras.main;
    const canvasRect = this.game.canvas?.getBoundingClientRect() ?? null;
    const intent = this.intentCtrl.sampleIntent(
      this.px - cam.scrollX,
      this.py - cam.scrollY,
      canvasRect,
      1280,
      720,
    );

    // Weapon switch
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

    // Move & Sprint (+ Magnet Scavenge kill speed boost)
    const moveMag = Math.hypot(intent.moveVector.x, intent.moveVector.y);
    this.playerMoving = moveMag > 0.08;
    this.isSprinting = intent.sprint && this.playerMoving;
    if (this.playerMoving) {
      const magnetMult = this.magnetBoostSec > 0 ? 1.28 : 1.0;
      this.playerBobPhase += dt * (this.isSprinting || this.magnetBoostSec > 0 ? 17 : 12);
      const speed = cCfg.playerMoveSpeedPx * (this.isSprinting ? cCfg.sprintSpeedMultiplier : 1) * magnetMult;
      this.px += intent.moveVector.x * speed * dt;
      this.py += intent.moveVector.y * speed * dt;
      const res = this.resolveCircle(this.px, this.py, cCfg.playerRadiusPx);
      this.px = res.x;
      this.py = res.y;
      if (this.magnetBoostSec > 0 && Math.random() < 0.35) {
        this.particles.push({
          x: this.px + (Math.random() - 0.5) * 14,
          y: this.py + 8,
          vx: -intent.moveVector.x * 40,
          vy: -intent.moveVector.y * 40,
          life: 0.25,
          maxLife: 0.25,
          size: 3.2,
          color: 0xfde047,
        });
      }
    } else {
      this.playerBobPhase = 0;
    }

    if (intent.hasAim) {
      this.aimAngle = Math.atan2(intent.aimVector.y, intent.aimVector.x);
    }

    // Finite-Reserve Reloading
    const wCfg = cCfg.weapons[this.weaponId];
    const curMag = this.getActiveMag();
    const curRes = this.getActiveReserve();
    if (intent.reload && !this.reloading && curMag < wCfg.magSize) {
      if (curRes > 0) {
        this.beginReload();
      } else {
        this.callbacks.onToast(`${wCfg.name} 備彈已空！請切槍或回基地用成品換彈藥`, 'warn');
      }
    }
    if (this.reloading) {
      this.reloadElapsedSec += dt;
      if (this.reloadElapsedSec >= wCfg.reloadSec) {
        this.reloading = false;
        this.reloadElapsedSec = 0;
        const reloadRes = this.worldState.dispatch({
          type: 'RELOAD_WEAPON',
          weapon: this.weaponId,
        });
        if (reloadRes.ok) {
          this.sfx.playReloadDone();
        }
      }
    }

    // Firing
    if (intent.fire && !this.reloading && this.fireCooldownSec <= 0) {
      if (this.getActiveMag() > 0) {
        this.fireActiveWeapon();
      } else if (this.getActiveReserve() > 0) {
        this.beginReload();
      } else {
        this.fireCooldownSec = 0.45;
        this.callbacks.onToast(`${wCfg.name} 彈藥耗盡！`, 'warn');
      }
    }

    // Magnetized ground drops zip smoothly toward player + walk-over pickup
    for (let i = this.groundDrops.length - 1; i >= 0; i--) {
      const d = this.groundDrops[i];
      const distToP = Math.hypot(this.px - d.x, this.py - d.y);
      if (d.magnetized && distToP > 14) {
        const pullSpd = 540;
        d.x += ((this.px - d.x) / distToP) * pullSpd * dt;
        d.y += ((this.py - d.y) / distToP) * pullSpd * dt;
      }
      if (Math.hypot(this.px - d.x, this.py - d.y) <= 38) {
        const lootRes = this.worldState.dispatch({ type: 'LOOT_ITEM', item: d.item });
        if (lootRes.ok) {
          this.sfx.playSupplyUse();
          const isCore = Boolean(d.item.isWeaponCore);
          this.floats.push({
            x: d.x,
            y: d.y - 18,
            vy: -32,
            text: isCore
              ? `✦ ${d.item.scrapName}${lootRes.placedInSafe ? '→安全格' : ''}`
              : `+${d.item.scrapName}(${sizeLabel(d.item.size)})`,
            color: isCore ? '#f5d0fe' : lootRes.placedInSafe ? '#fde047' : '#7dd3fc',
            life: isCore ? 1.4 : 0.9,
            maxLife: isCore ? 1.4 : 0.9,
          });
          if (isCore) {
            this.callbacks.onToast(
              `✦ 拾取【${d.item.scrapName}】${lootRes.placedInSafe ? '（已自動保護至安全格）' : '（放入揹包）'}`,
            );
          }
          this.groundDrops.splice(i, 1);
        }
      }
    }

    // Nearby Scrap Crate or Extraction Zone interaction
    this.nearCrate = null;
    for (const c of this.crates) {
      if (!c.looted && Math.hypot(this.px - c.x, this.py - c.y) <= sCfg.crateInteractRangePx) {
        this.nearCrate = c;
        break;
      }
    }

    this.nearExtract =
      Math.hypot(this.px - this.extractX, this.py - this.extractY) <= sCfg.extractRadiusPx;

    if (this.nearExtract && this.tripElapsedSec > 2.5) {
      this.extractHoldElapsed += dt;
      if (intent.interact || this.extractHoldElapsed >= sCfg.extractHoldSec) {
        this.triggerExtraction();
        return;
      }
    } else {
      this.extractHoldElapsed = 0;
      if (this.nearCrate && intent.interact) {
        this.lootCrate(this.nearCrate);
      }
    }

    // Step Enemies, Projectiles, FX
    this.stepEnemies(dt, inColdFront);
    this.stepProjectiles(dt);
    this.stepFx(dt);

    // Smooth camera follow within 1600×960 arena bounds
    const targetScrollX = Phaser.Math.Clamp(this.px - 640, 0, sCfg.mapWidth - 1280);
    const targetScrollY = Phaser.Math.Clamp(this.py - 360, 0, sCfg.mapHeight - 720);
    let shakeX = 0;
    let shakeY = 0;
    if (this.screenShakeSec > 0) {
      shakeX = (Math.random() * 2 - 1) * this.screenShakeMag;
      shakeY = (Math.random() * 2 - 1) * this.screenShakeMag;
    }
    cam.scrollX = Phaser.Math.Linear(cam.scrollX, targetScrollX, Math.min(1, dt * 8)) + shakeX;
    cam.scrollY = Phaser.Math.Linear(cam.scrollY, targetScrollY, Math.min(1, dt * 8)) + shakeY;

    this.renderFrame();

    this.hudAccum += dt;
    if (this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      this.emitHud();
    }
  }

  private getActiveMag(): number {
    return this.weaponId === 'rifle' ? this.worldState.rifleMag : this.worldState.shotgunMag;
  }

  private setActiveMag(v: number): void {
    if (this.weaponId === 'rifle') this.worldState.rifleMag = v;
    else this.worldState.shotgunMag = v;
  }

  private getActiveReserve(): number {
    return this.weaponId === 'rifle'
      ? this.worldState.rifleReserve
      : this.worldState.shotgunReserve;
  }

  private setActiveReserve(v: number): void {
    if (this.weaponId === 'rifle') this.worldState.rifleReserve = v;
    else this.worldState.shotgunReserve = v;
  }

  private beginReload(): void {
    this.reloading = true;
    this.reloadElapsedSec = 0;
    this.sfx.playReloadStart();
  }

  private fireActiveWeapon(): void {
    const w = this.effCombatCfg.weapons[this.weaponId];
    const afCfg = this.worldState.sliceCfg.affixFoundry;
    const activeAffixes = this.getActiveFiringAffixes();
    const hasRicochet = activeAffixes.includes('ricochet_prism');
    const hasPierce = activeAffixes.includes('pierce_through');
    const hasRecoilBlast = activeAffixes.includes('recoil_blast');

    this.setActiveMag(this.getActiveMag() - 1);
    this.fireCooldownSec = 1 / w.fireRatePerSec;
    this.muzzleFlashSec = 0.06;
    this.recoilOffset = this.weaponId === 'shotgun' ? 8 : 3.5;

    // Alert enemies within gunshot attraction radius (700px)
    this.alertEnemiesByGunshot(this.px, this.py);

    // Determine visually distinct tracer color based on active affix
    let tracerColor = w.tracerColor;
    if (hasRecoilBlast) tracerColor = AFFIX_CATALOG.recoil_blast.tracerColor;
    else if (hasPierce) tracerColor = AFFIX_CATALOG.pierce_through.tracerColor;
    else if (hasRicochet) tracerColor = AFFIX_CATALOG.ricochet_prism.tracerColor;
    else if (activeAffixes.length > 0) tracerColor = AFFIX_CATALOG[activeAffixes[0]].tracerColor;

    const muzzleDist = this.effCombatCfg.playerRadiusPx + 14;
    const mx = this.px + Math.cos(this.aimAngle) * muzzleDist;
    const my = this.py + Math.sin(this.aimAngle) * muzzleDist;
    const dmgPerPellet = (w.totalDamage / w.pellets) * (hasRecoilBlast ? 2.0 : 1.0);
    const halfSpreadRad = Phaser.Math.DegToRad(w.spreadDeg * 0.5);

    for (let i = 0; i < w.pellets; i++) {
      let off = 0;
      if (w.pellets === 1) off = (Math.random() * 2 - 1) * halfSpreadRad;
      else off = (i / (w.pellets - 1) - 0.5) * halfSpreadRad * 2 + (Math.random() - 0.5) * 0.04;
      const a = this.aimAngle + off;
      this.projectiles.push({
        fromPlayer: true,
        x: mx,
        y: my,
        prevX: this.px,
        prevY: this.py,
        vx: Math.cos(a) * w.projectileSpeedPx,
        vy: Math.sin(a) * w.projectileSpeedPx,
        damage: dmgPerPellet,
        remainingDist: w.rangePx * (hasPierce ? 1.18 : 1.0),
        color: tracerColor,
        radius: hasRecoilBlast ? 5.2 : this.weaponId === 'shotgun' ? 3.5 : 3.4,
        ricochetSplit: hasRicochet,
        ricochetDepth: 0,
        pierceLeft: hasPierce ? 3 : 0,
        piercesThinCover: hasPierce,
        hitEnemyIds: hasPierce ? new Set<number>() : undefined,
        explosiveRadius: hasRecoilBlast ? afCfg.recoilBlastRadiusPx : 0,
      });
    }

    // High-Risk Mutation: Recoil Blast pushes the player violently backward on every shot!
    if (hasRecoilBlast) {
      const kb = afCfg.recoilBlastKnockbackPx;
      const pushed = this.resolveCircle(
        this.px - Math.cos(this.aimAngle) * kb,
        this.py - Math.sin(this.aimAngle) * kb,
        this.effCombatCfg.playerRadiusPx,
      );
      this.px = pushed.x;
      this.py = pushed.y;
      this.spawnSparks(mx, my, 0xf97316, 8);
      this.fxRings.push({
        x: this.px,
        y: this.py,
        radius: 10,
        maxRadius: 42,
        color: 0xf97316,
        life: 0.22,
        maxLife: 0.22,
      });
    }

    this.screenShakeSec = Math.max(
      this.screenShakeSec,
      hasRecoilBlast ? 0.16 : this.weaponId === 'shotgun' ? 0.11 : 0.04,
    );
    this.screenShakeMag = Math.max(this.screenShakeMag, hasRecoilBlast ? w.cameraKickPx + 6.5 : w.cameraKickPx);
    if (this.weaponId === 'rifle') this.sfx.playRifle();
    else this.sfx.playShotgun();

    if (this.getActiveMag() === 0 && this.getActiveReserve() > 0) {
      this.beginReload();
    }
  }

  private lootCrate(crate: ScrapCrate): void {
    const res = this.worldState.dispatch({ type: 'LOOT_CRATE', items: crate.items });
    const remaining = res.remainingItems ?? [];
    const taken = res.taken ?? 0;
    crate.items = remaining;
    if (crate.items.length === 0) crate.looted = true;

    if (taken > 0) {
      this.sfx.playSupplyUse();
      this.floats.push({
        x: crate.x,
        y: crate.y - 24,
        vy: -34,
        text: res.placedInSafe ? `+${taken} 凍結料（含安全格）` : `+${taken} 凍結料`,
        color: '#7dd3fc',
        life: 1.0,
        maxLife: 1.0,
      });
      if (remaining.length > 0) {
        this.callbacks.onToast(`揹包已滿！箱內尚餘 ${remaining.length} 件，請前往撤離點`, 'warn');
      }
    } else {
      this.callbacks.onToast('揹包 16 格已滿！請前往南方撤離點回基地倒貨', 'warn');
    }
  }

  private getDeviceMode(): 'desktop' | 'touch' | 'mixed' {
    if (this.intentCtrl.usedTouch && this.intentCtrl.usedDesktop) return 'mixed';
    if (this.intentCtrl.usedTouch) return 'touch';
    return this.intentCtrl.activeDevice;
  }

  private triggerExtraction(): void {
    if (this.finished) return;
    this.finished = true;
    const res = this.worldState.dispatch({
      type: 'EXTRACT_TO_BASE',
      durationSec: this.tripElapsedSec,
      coldFrontSurvivedSec: this.coldFrontSurvivedSec,
      killsTotal: this.killsTotal,
      damageTaken: this.damageTaken,
      deviceMode: this.getDeviceMode(),
    });
    this.sfx.playReloadDone();
    this.callbacks.onReturnToBase('extracted', res.message);
  }

  private triggerDeath(): void {
    if (this.finished) return;
    this.finished = true;
    const res = this.worldState.dispatch({
      type: 'HANDLE_DEATH',
      durationSec: this.tripElapsedSec,
      coldFrontSurvivedSec: this.coldFrontSurvivedSec,
      killsTotal: this.killsTotal,
      damageTaken: this.damageTaken,
      deviceMode: this.getDeviceMode(),
    });
    this.sfx.playPlayerHurt();
    this.callbacks.onReturnToBase('died', res.message);
  }

  private stepEnemies(dt: number, inColdFront: boolean): void {
    const cCfg = this.effCombatCfg;
    const diff = this.effDiff;
    const safeR = this.getSafeZoneRadius();
    const playerProtected = this.isPlayerInSafeZone();
    const coldSpeedMult = inColdFront ? diff.coldFrontEnemySpeedMult : 1.0;

    if (this.spawnSafeSec > 0) {
      this.spawnSafeSec = Math.max(0, this.spawnSafeSec - dt);
    }

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hitFlashSec > 0) e.hitFlashSec = Math.max(0, e.hitFlashSec - dt);
      if (e.attackCooldownSec > 0) e.attackCooldownSec = Math.max(0, e.attackCooldownSec - dt);

      const dx = this.px - e.x;
      const dy = this.py - e.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const dirX = dx / dist;
      const dirY = dy / dist;

      // Perception check (520px sense radius; cancels whole-map instant lock-on!)
      if (inColdFront) {
        e.alerted = true;
        e.alertTimerSec = 10;
      } else if (!playerProtected && dist <= diff.enemySenseRadiusPx) {
        e.alerted = true;
        e.alertTimerSec = 9;
      } else if (e.alerted) {
        e.alertTimerSec -= dt;
        if (e.alertTimerSec <= 0 && dist > diff.enemySenseRadiusPx * 1.25) {
          e.alerted = false;
        }
      }

      let moveX = 0;
      let moveY = 0;
      let speed = (e.kind === 'crawler' ? cCfg.crawlerMoveSpeedPx : cCfg.shooterMoveSpeedPx) * coldSpeedMult;

      // Cancel attack windup if player is protected inside Extraction Safe Zone or spawn grace
      if (playerProtected && e.windingUp) {
        e.windingUp = false;
        e.windupSec = 0;
      }

      // Unalerted patrol: roam calmly near spawn sector until sensing player or hearing gunshot (700px)
      if (!e.alerted) {
        e.patrolTimerSec -= dt;
        if (e.patrolTimerSec <= 0) {
          e.patrolTimerSec = 2.0 + Math.random() * 2.5;
          e.patrolAngle += (Math.random() - 0.5) * 2.2;
        }
        moveX = Math.cos(e.patrolAngle);
        moveY = Math.sin(e.patrolAngle);
        e.facing = e.patrolAngle;
        speed *= 0.36;
      } else {
        e.facing = Math.atan2(dy, dx);

        if (e.kind === 'crawler') {
          if (e.windingUp) {
            e.windupSec -= dt;
            moveX = e.lungeDirX;
            moveY = e.lungeDirY;
            speed = cCfg.crawlerLungeSpeedPx * 0.45 * coldSpeedMult;
            if (e.windupSec <= 0) {
              e.windingUp = false;
              e.attackCooldownSec = cCfg.crawlerAttackCooldownSec;
              e.x += e.lungeDirX * 16;
              e.y += e.lungeDirY * 16;
              if (!playerProtected && Math.hypot(this.px - e.x, this.py - e.y) <= cCfg.crawlerAttackRangePx + 14) {
                this.damagePlayer(cCfg.crawlerDamage, e.x, e.y);
              }
            }
          } else if (!playerProtected && dist <= cCfg.crawlerAttackRangePx && e.attackCooldownSec <= 0) {
            e.windingUp = true;
            e.windupSec = cCfg.crawlerAttackWindupSec;
            e.lungeDirX = dirX;
            e.lungeDirY = dirY;
          } else if (playerProtected) {
            // Hold patrol outside the safe perimeter instead of swarming the spawn circle
            const exDx = e.x - this.extractX;
            const exDy = e.y - this.extractY;
            const exDist = Math.max(1, Math.hypot(exDx, exDy));
            if (exDist < safeR + 130) {
              moveX = (exDx / exDist) * 0.6 - (exDy / exDist) * e.strafeSign * 0.8;
              moveY = (exDy / exDist) * 0.6 + (exDx / exDist) * e.strafeSign * 0.8;
            } else {
              moveX = -dirY * e.strafeSign * 0.5;
              moveY = dirX * e.strafeSign * 0.5;
            }
            speed *= 0.65;
          } else {
            // Crawler surround spread angle: flank around target when mid-range instead of conga-lining
            let targetDirX = dirX;
            let targetDirY = dirY;
            if (dist > 82 && dist < 440) {
              const baseAng = Math.atan2(dy, dx);
              const flankStrength = Phaser.Math.Clamp((dist - 82) / 260, 0.15, 0.85);
              const flankAng = baseAng + e.surroundAngleOffset * flankStrength;
              targetDirX = Math.cos(flankAng);
              targetDirY = Math.sin(flankAng);
            }
            const st = this.steerAroundCover(e.x, e.y, targetDirX, targetDirY, e.radius);
            moveX = st.x;
            moveY = st.y;
          }
        } else {
          const hasLos = !this.segmentHitsAnyCover(e.x, e.y, this.px, this.py);
          if (e.windingUp) {
            e.windupSec -= dt;
            speed *= 0.2;
            moveX = -dirY * e.strafeSign;
            moveY = dirX * e.strafeSign;
            if (e.windupSec <= 0) {
              e.windingUp = false;
              e.attackCooldownSec = cCfg.shooterAttackCooldownSec;
              if (!playerProtected) {
                const a = Math.atan2(this.py - e.y, this.px - e.x);
                this.projectiles.push({
                  fromPlayer: false,
                  x: e.x + Math.cos(a) * (e.radius + 8),
                  y: e.y + Math.sin(a) * (e.radius + 8),
                  prevX: e.x,
                  prevY: e.y,
                  vx: Math.cos(a) * cCfg.shooterProjectileSpeedPx,
                  vy: Math.sin(a) * cCfg.shooterProjectileSpeedPx,
                  damage: cCfg.shooterDamage,
                  remainingDist: cCfg.shooterRangePx + 120,
                  color: 0x38bdf8,
                  radius: 6.5,
                });
                this.sfx.playEnemyShot();
              }
            }
          } else if (!playerProtected && dist <= cCfg.shooterRangePx && hasLos && e.attackCooldownSec <= 0) {
            e.windingUp = true;
            e.windupSec = cCfg.shooterWindupSec;
          } else if (playerProtected) {
            moveX = -dirY * e.strafeSign * 0.5;
            moveY = dirX * e.strafeSign * 0.5;
            speed *= 0.65;
          } else if (!hasLos || dist > cCfg.shooterPreferredRangePx + 50) {
            const st = this.steerAroundCover(e.x, e.y, dirX, dirY, e.radius);
            moveX = st.x;
            moveY = st.y;
          } else {
            moveX = -dirY * e.strafeSign;
            moveY = dirX * e.strafeSign;
          }
        }
      }

      // Enemy separation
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
        e.x += (fx / flen) * speed * dt;
        e.y += (fy / flen) * speed * dt;
        const res = this.resolveCircle(e.x, e.y, e.radius);
        e.x = res.x;
        e.y = res.y;
      }

      // Hard Safe Zone exclusion: enemies may NEVER enter Extraction Safe Zone!
      const sx = e.x - this.extractX;
      const sy = e.y - this.extractY;
      const sDist = Math.hypot(sx, sy);
      const minSafeDist = safeR + e.radius + 4;
      if (sDist < minSafeDist) {
        const nx = sDist > 0.01 ? sx / sDist : 0;
        const ny = sDist > 0.01 ? sy / sDist : -1;
        e.x = this.extractX + nx * minSafeDist;
        e.y = this.extractY + ny * minSafeDist;
      }
    }
  }

  private handleEnemyKilled(enemyIdx: number): void {
    const e = this.enemies[enemyIdx];
    if (!e) return;
    const afCfg = this.worldState.sliceCfg.affixFoundry;
    const diff = this.effDiff;
    const greedActive = this.worldState.hasActiveAffix('greed_coldfront');
    const magnetActive = this.worldState.hasActiveAffix('magnet_scavenge');
    const deepfreezeActive = this.worldState.hasActiveAffix('perfect_deepfreeze');

    this.killsTotal++;
    this.sfx.playHitmarker(true);
    this.spawnSparks(e.x, e.y, deepfreezeActive ? 0x5eead4 : 0xbae6fd, 12);

    // Regular scrap drop scaled by difficulty (Normal: 55%, Hard: 65%, Hell: 78%)
    if (Math.random() < diff.enemyDropChance) {
      this.groundDrops.push({
        id: this.nextId++,
        x: e.x,
        y: e.y,
        item: this.worldState.rollRandomLootItem(Math.random, greedActive),
      });
    }

    // Core guarantee fallback: if trip target not met yet, enemies can also drop an unidentified core
    if (this.coresSpawnedThisTrip < this.tripCoreTarget && Math.random() < 0.45) {
      const tier = Math.random() < diff.highTierCoreChance + (greedActive ? 0.3 : 0) ? 'high' : 'standard';
      this.groundDrops.push({
        id: this.nextId++,
        x: e.x + 14,
        y: e.y - 8,
        item: this.worldState.createUnidentifiedCoreItem(tier),
      });
      this.coresSpawnedThisTrip++;
    }

    // System Bite Affix: Perfect Deep Freeze -> icy burst + chance to drop extra High-Tier Unidentified Core
    if (deepfreezeActive) {
      this.fxRings.push({
        x: e.x,
        y: e.y,
        radius: 8,
        maxRadius: 68,
        color: 0x2dd4bf,
        life: 0.34,
        maxLife: 0.34,
      });
      if (Math.random() < afCfg.perfectDeepfreezeCoreChance) {
        this.groundDrops.push({
          id: this.nextId++,
          x: e.x - 10,
          y: e.y + 8,
          item: this.worldState.createUnidentifiedCoreItem('high'),
        });
        this.floats.push({
          x: e.x,
          y: e.y - 24,
          vy: -36,
          text: '❄ 完美深凍 · 高階武裝核！',
          color: '#5eead4',
          life: 1.35,
          maxLife: 1.35,
        });
      }
    }

    // System Bite Affix: Magnet Scavenge -> golden pull pulse + short speed boost
    if (magnetActive) {
      this.magnetBoostSec = Math.max(this.magnetBoostSec, afCfg.magnetBoostSec);
      this.fxRings.push({
        x: this.px,
        y: this.py,
        radius: 14,
        maxRadius: Math.min(180, afCfg.magnetPullRadiusPx * 0.55),
        color: 0xfbbf24,
        life: 0.32,
        maxLife: 0.32,
      });
      for (const drop of this.groundDrops) {
        if (Math.hypot(drop.x - this.px, drop.y - this.py) <= afCfg.magnetPullRadiusPx) {
          drop.magnetized = true;
        }
      }
      this.floats.push({
        x: this.px,
        y: this.py - 32,
        vy: -30,
        text: '⚡ 磁吸加速',
        color: '#fde047',
        life: 0.75,
        maxLife: 0.75,
      });
    }

    this.enemies.splice(enemyIdx, 1);
  }

  private detonateBlast(bx: number, by: number, radius: number, splashDamage: number, excludeEnemyId?: number): void {
    this.fxRings.push({
      x: bx,
      y: by,
      radius: 10,
      maxRadius: radius,
      color: 0xf97316,
      life: 0.28,
      maxLife: 0.28,
    });
    this.spawnSparks(bx, by, 0xfb923c, 14);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.id === excludeEnemyId) continue;
      if (Math.hypot(e.x - bx, e.y - by) <= radius + e.radius) {
        e.hp -= splashDamage;
        e.hitFlashSec = 0.1;
        e.alerted = true;
        e.alertTimerSec = 10;
        if (e.hp <= 0) {
          this.handleEnemyKilled(i);
        }
      }
    }
  }

  private stepProjectiles(dt: number): void {
    const sCfg = this.worldState.sliceCfg;
    const cCfg = this.effCombatCfg;
    const safeR = this.getSafeZoneRadius();
    const kept: Projectile[] = [];
    const spawnedSplits: Projectile[] = [];

    for (const p of this.projectiles) {
      p.prevX = p.x;
      p.prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.remainingDist -= Math.hypot(p.vx * dt, p.vy * dt);

      const hitCoverKind = this.segmentHitCoverKind(p.prevX, p.prevY, p.x, p.y);
      const blockedByCover =
        hitCoverKind === 'thick' || (hitCoverKind === 'thin' && !p.piercesThinCover);
      if (hitCoverKind === 'thin' && p.piercesThinCover) {
        // Pierce Through visually punches icy-violet sparks through thin cover!
        this.spawnSparks(p.x, p.y, 0xc084fc, 4);
      }

      if (
        p.remainingDist <= 0 ||
        p.x < 28 ||
        p.x > sCfg.mapWidth - 28 ||
        p.y < 28 ||
        p.y > sCfg.mapHeight - 28 ||
        blockedByCover
      ) {
        if (p.fromPlayer && p.explosiveRadius && p.explosiveRadius > 0) {
          this.detonateBlast(p.x, p.y, p.explosiveRadius, p.damage * 0.65);
        } else {
          this.spawnSparks(p.x, p.y, p.color, 3);
        }
        continue;
      }

      // Shield-block enemy projectiles at the Extraction Safe Zone boundary
      if (
        !p.fromPlayer &&
        this.segmentHitsCircle(p.prevX, p.prevY, p.x, p.y, this.extractX, this.extractY, safeR)
      ) {
        this.spawnSparks(p.x, p.y, 0x34d399, 5);
        continue;
      }

      let consumeProjectile = false;
      if (p.fromPlayer) {
        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const e = this.enemies[i];
          if (p.hitEnemyIds?.has(e.id)) continue;
          if (this.segmentHitsCircle(p.prevX, p.prevY, p.x, p.y, e.x, e.y, e.radius + p.radius)) {
            e.hp -= p.damage;
            e.hitFlashSec = 0.09;
            e.alerted = true;
            e.alertTimerSec = 10;
            this.spawnSparks(p.x, p.y, p.color, 6);

            // Shooting Affix: Ricochet Prism -> split into 2 icy-cyan ricochet shards on hit!
            if (p.ricochetSplit && (p.ricochetDepth ?? 0) === 0) {
              const baseAng = Math.atan2(p.vy, p.vx);
              const spd = Math.hypot(p.vx, p.vy) * 0.92;
              const splitAngles = [baseAng + 0.62, baseAng - 0.62];
              // Bias toward nearby enemies if any exist within 260px
              const nearby = this.enemies
                .filter((o) => o.id !== e.id && Math.hypot(o.x - e.x, o.y - e.y) <= 260)
                .slice(0, 2);
              for (let s = 0; s < 2; s++) {
                const ang = nearby[s]
                  ? Math.atan2(nearby[s].y - e.y, nearby[s].x - e.x)
                  : splitAngles[s];
                spawnedSplits.push({
                  fromPlayer: true,
                  x: e.x + Math.cos(ang) * (e.radius + 6),
                  y: e.y + Math.sin(ang) * (e.radius + 6),
                  prevX: e.x,
                  prevY: e.y,
                  vx: Math.cos(ang) * spd,
                  vy: Math.sin(ang) * spd,
                  damage: p.damage * 0.68,
                  remainingDist: 260,
                  color: 0xa5f3fc,
                  radius: 2.8,
                  ricochetSplit: false,
                  ricochetDepth: 1,
                });
              }
              this.fxRings.push({
                x: e.x,
                y: e.y,
                radius: 6,
                maxRadius: 34,
                color: 0x67e8f9,
                life: 0.2,
                maxLife: 0.2,
              });
            }

            // High-Risk Mutation: Recoil Blast AoE detonation on impact
            if (p.explosiveRadius && p.explosiveRadius > 0) {
              this.detonateBlast(e.x, e.y, p.explosiveRadius, p.damage * 0.65, e.id);
            }

            const hitId = e.id;
            if (e.hp <= 0) {
              this.handleEnemyKilled(i);
            } else {
              this.sfx.playHitmarker(false);
            }

            if (p.pierceLeft && p.pierceLeft > 0) {
              p.pierceLeft--;
              p.hitEnemyIds?.add(hitId);
            } else {
              consumeProjectile = true;
              break;
            }
          }
        }
      } else if (
        this.segmentHitsCircle(
          p.prevX,
          p.prevY,
          p.x,
          p.y,
          this.px,
          this.py,
          cCfg.playerRadiusPx + p.radius,
        )
      ) {
        this.damagePlayer(p.damage, p.prevX, p.prevY);
        this.spawnSparks(p.x, p.y, 0x38bdf8, 5);
        consumeProjectile = true;
      }
      if (!consumeProjectile) kept.push(p);
    }
    this.projectiles = kept.concat(spawnedSplits);
  }

  private damagePlayer(amount: number, srcX: number, srcY: number): void {
    if (this.invulnSec > 0 || this.finished || this.isPlayerInSafeZone()) return;
    this.worldState.playerHp = Math.max(0, this.worldState.playerHp - amount);
    this.damageTaken += amount;
    this.invulnSec = this.worldState.combatCfg.playerInvulnSec;
    this.hurtFlashSec = 0.28;
    const dx = this.px - srcX;
    const dy = this.py - srcY;
    const len = Math.max(1, Math.hypot(dx, dy));
    const res = this.resolveCircle(
      this.px + (dx / len) * 12,
      this.py + (dy / len) * 12,
      this.worldState.combatCfg.playerRadiusPx,
    );
    this.px = res.x;
    this.py = res.y;
    this.floats.push({
      x: this.px,
      y: this.py - 26,
      vy: -34,
      text: `-${Math.round(amount)}`,
      color: '#fb7185',
      life: 0.6,
      maxLife: 0.6,
    });
    this.screenShakeSec = 0.14;
    this.screenShakeMag = 7;
    this.sfx.playPlayerHurt();
    if (this.worldState.playerHp <= 0) {
      this.triggerDeath();
    }
  }

  private stepFx(dt: number): void {
    const cfg = this.worldState.sliceCfg;
    for (let i = 0; i < this.snowFlakes.length; i++) {
      const sf = this.snowFlakes[i];
      sf.x += sf.vx * dt;
      sf.y += sf.vy * dt;
      if (sf.x < 0) sf.x += cfg.mapWidth;
      if (sf.y > cfg.mapHeight) sf.y -= cfg.mapHeight;
    }
    this.particles = this.particles.filter((pt) => {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      pt.life -= dt;
      return pt.life > 0;
    });
    this.fxRings = this.fxRings.filter((rg) => {
      rg.life -= dt;
      const t = 1 - Math.max(0, rg.life / rg.maxLife);
      rg.radius = Phaser.Math.Linear(8, rg.maxRadius, t);
      return rg.life > 0;
    });
    this.floats = this.floats.filter((f) => {
      f.y += f.vy * dt;
      f.life -= dt;
      return f.life > 0;
    });
  }

  private spawnSparks(x: number, y: number, color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 170;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.16 + Math.random() * 0.15,
        maxLife: 0.31,
        size: 3,
        color,
      });
    }
  }

  // Geometry helpers
  private resolveCircle(x: number, y: number, r: number): { x: number; y: number } {
    const cfg = this.worldState.sliceCfg;
    let cx = Phaser.Math.Clamp(x, 28 + r, cfg.mapWidth - 28 - r);
    let cy = Phaser.Math.Clamp(y, 28 + r, cfg.mapHeight - 28 - r);
    for (const c of SLICE_COVERS) {
      const nx = Phaser.Math.Clamp(cx, c.x, c.x + c.w);
      const ny = Phaser.Math.Clamp(cy, c.y, c.y + c.h);
      const dx = cx - nx;
      const dy = cy - ny;
      const dSq = dx * dx + dy * dy;
      if (dSq < r * r) {
        const d = Math.sqrt(dSq);
        if (d > 0.001) {
          cx += (dx / d) * (r - d);
          cy += (dy / d) * (r - d);
        } else {
          cy = c.y - r;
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
    if (!this.segmentHitsAnyCover(x, y, x + dirX * 38, y + dirY * 38)) return { x: dirX, y: dirY };
    const lx = -dirY;
    const ly = dirX;
    if (!this.segmentHitsAnyCover(x, y, x + (dirX * 0.4 + lx * 0.9) * (38 + r), y + (dirY * 0.4 + ly * 0.9) * (38 + r))) {
      return { x: dirX * 0.35 + lx * 0.94, y: dirY * 0.35 + ly * 0.94 };
    }
    return { x: dirX * 0.35 - lx * 0.94, y: dirY * 0.35 - ly * 0.94 };
  }

  private segmentHitsAnyCover(x1: number, y1: number, x2: number, y2: number): boolean {
    for (const r of SLICE_COVERS) {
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
      let hit = true;
      for (const [p, q] of checks) {
        if (Math.abs(p) < 1e-8) {
          if (q < 0) {
            hit = false;
            break;
          }
        } else {
          const t = q / p;
          if (p < 0) {
            if (t > t1) {
              hit = false;
              break;
            }
            if (t > t0) t0 = t;
          } else {
            if (t < t0) {
              hit = false;
              break;
            }
            if (t < t1) t1 = t;
          }
        }
      }
      if (hit && t0 <= t1) return true;
    }
    return false;
  }

  /** Classify cover intersection as none / thin (pierceable by 穿透貫通) / thick */
  private segmentHitCoverKind(x1: number, y1: number, x2: number, y2: number): 'none' | 'thin' | 'thick' {
    const thinMax = this.worldState.sliceCfg.affixFoundry.thinCoverMaxThicknessPx;
    let hitThin = false;
    for (const r of SLICE_COVERS) {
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
      let hit = true;
      for (const [p, q] of checks) {
        if (Math.abs(p) < 1e-8) {
          if (q < 0) {
            hit = false;
            break;
          }
        } else {
          const t = q / p;
          if (p < 0) {
            if (t > t1) {
              hit = false;
              break;
            }
            if (t > t0) t0 = t;
          } else {
            if (t < t0) {
              hit = false;
              break;
            }
            if (t < t1) t1 = t;
          }
        }
      }
      if (hit && t0 <= t1) {
        if (Math.min(r.w, r.h) > thinMax) return 'thick';
        hitThin = true;
      }
    }
    return hitThin ? 'thin' : 'none';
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
    const t = lenSq > 1e-6 ? Phaser.Math.Clamp(((cx - x1) * dx + (cy - y1) * dy) / lenSq, 0, 1) : 0;
    const nx = x1 + t * dx;
    const ny = y1 + t * dy;
    return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) <= r * r;
  }

  private drawMapFloor(): void {
    const g = this.floorGfx;
    const cfg = this.worldState.sliceCfg;
    const W = cfg.mapWidth;
    const H = cfg.mapHeight;
    g.clear();

    const hasGroundTex = this.hasSprite(SPRITE_KEYS.outdoorGround);
    const hasRuinTex = this.hasSprite(SPRITE_KEYS.ruinWall);
    const hasTreeTex = this.hasSprite(SPRITE_KEYS.deadTree);

    if (!hasGroundTex) {
      // Automatic fallback to parameterized cold gray-blue snowy backdrop
      g.fillStyle(cfg.outdoorFloorColor, 1);
      g.fillRect(0, 0, W, H);
    }

    g.lineStyle(1, cfg.outdoorGridColor, hasGroundTex ? 0.14 : 0.55);
    for (let x = 28; x < W - 28; x += 64) g.lineBetween(x, 28, x, H - 28);
    for (let y = 28; y < H - 28; y += 64) g.lineBetween(28, y, W - 28, y);

    // Outer perimeter wall
    g.fillStyle(cfg.outdoorWallColor, 1);
    g.fillRect(0, 0, W, 28);
    g.fillRect(0, H - 28, W, 28);
    g.fillRect(0, 0, 28, H);
    g.fillRect(W - 28, 0, 28, H);
    g.lineStyle(2, cfg.outdoorCoverRimColor, 0.42);
    g.strokeRect(28, 28, W - 56, H - 56);

    // Decorative Dead Tree Ground Shadows
    if (hasTreeTex) {
      const tSpec = SPRITE_DISPLAY.deadTree;
      for (const spot of DEAD_TREE_SPOTS) {
        g.fillStyle(0x020617, 0.48);
        g.fillEllipse(
          spot.x,
          spot.y + tSpec.shadowOffsetY,
          tSpec.shadowW * spot.scale,
          tSpec.shadowH * spot.scale,
        );
      }
    }

    // 3/4 Top-down Cover Blocks (ground shadow when using ruin-wall sprites, or full procedural fallback)
    for (const c of SLICE_COVERS) {
      if (hasRuinTex) {
        g.fillStyle(0x020617, 0.52);
        g.fillRoundedRect(c.x + 4, c.y + 8, c.w + 4, c.h + 4, 10);
      } else {
        g.fillStyle(cfg.outdoorCoverShadowColor, 0.62);
        g.fillRoundedRect(c.x + 6, c.y + 8, c.w, c.h, 10);
        g.fillStyle(cfg.outdoorCoverBaseColor, 1);
        g.fillRoundedRect(c.x, c.y, c.w, c.h, 10);
        g.fillStyle(cfg.outdoorCoverTopColor, 1);
        g.fillRoundedRect(c.x + 2, c.y - 6, c.w - 4, c.h - 5, 9);
        g.lineStyle(2, cfg.outdoorCoverRimColor, 0.48);
        g.strokeRoundedRect(c.x + 2, c.y - 6, c.w - 4, c.h - 5, 9);
      }
    }
  }

  private renderFrame(): void {
    const g = this.worldGfx;
    const fx = this.fxGfx;
    const atmo = this.atmoGfx;
    g.clear();
    fx.clear();
    atmo.clear();

    const sCfg = this.worldState.sliceCfg;
    const synergy = this.worldState.getLiveSynergy();
    const beaconPulse = 0.5 + 0.5 * Math.sin(this.tripElapsedSec * 3.0);

    // 1. Extraction Pad + Safe Sanctuary Perimeter + Center Beacon Warm Aura (Enemies CANNOT enter or attack inside!)
    const safeR = this.getSafeZoneRadius();
    if (sCfg.enableBeaconAura) {
      // Warm orange-amber beacon glow radiating over extraction safe zone
      g.fillStyle(0xf97316, 0.08 + beaconPulse * 0.05);
      g.fillCircle(this.extractX, this.extractY, sCfg.extractRadiusPx * (1.28 + beaconPulse * 0.08));
      g.fillStyle(0xfbbf24, 0.12 + beaconPulse * 0.06);
      g.fillCircle(this.extractX, this.extractY - 18, 42 + beaconPulse * 6);
      g.lineStyle(2, 0xfbbf24, 0.32 + beaconPulse * 0.2);
      g.strokeCircle(this.extractX, this.extractY, safeR + 4 + beaconPulse * 5);
    }

    g.lineStyle(1.5, 0x34d399, 0.42);
    g.strokeCircle(this.extractX, this.extractY, safeR);
    g.fillStyle(0x10b981, this.nearExtract ? 0.25 : 0.12);
    g.fillCircle(this.extractX, this.extractY, sCfg.extractRadiusPx);
    g.lineStyle(2.5, 0x34d399, 0.92);
    g.strokeCircle(this.extractX, this.extractY, sCfg.extractRadiusPx);

    // Beacon shadow + warm lantern core glow (or procedural pillar fallback)
    const bSpec = SPRITE_DISPLAY.beacon;
    g.fillStyle(0x020617, 0.54);
    g.fillEllipse(this.extractX, this.extractY + bSpec.shadowOffsetY, bSpec.shadowW, bSpec.shadowH);
    if (this.hasSprite(SPRITE_KEYS.beacon)) {
      if (sCfg.enableBeaconAura) {
        fx.fillStyle(0xf97316, 0.2 + beaconPulse * 0.12);
        fx.fillCircle(this.extractX, this.extractY - 46, 22 + beaconPulse * 5);
        fx.fillStyle(0xfef08a, 0.34 + beaconPulse * 0.16);
        fx.fillCircle(this.extractX, this.extractY - 46, 10 + beaconPulse * 2);
      }
    } else {
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(this.extractX - 7, this.extractY - 24, 14, 24, 4);
      g.fillStyle(0xf97316, 0.95);
      g.fillCircle(this.extractX, this.extractY - 26, 9 + beaconPulse * 1.5);
    }

    this.safeZoneLabel.setText(
      this.spawnSafeSec > 0
        ? `安全區 · 出生保護 ${this.spawnSafeSec.toFixed(1)}s`
        : '撤離安全區（敵人禁入）',
    );
    if (this.extractHoldElapsed > 0) {
      const frac = Math.min(1, this.extractHoldElapsed / sCfg.extractHoldSec);
      g.lineStyle(5, 0x6ee7b7, 1);
      g.beginPath();
      g.arc(
        this.extractX,
        this.extractY,
        sCfg.extractRadiusPx - 6,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * frac,
      );
      g.strokePath();
    }

    // 2. Frozen Scrap Crates (v0.5 sprite + shadow + automatic procedural fallback)
    const hasCrateSprite = this.hasSprite(SPRITE_KEYS.lootCrate) && this.crateSpritePool.length >= this.crates.length;
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      const spec = SPRITE_DISPLAY.lootCrate;

      // Ground elliptical shadow
      g.fillStyle(0x020617, c.looted ? 0.28 : 0.52);
      g.fillEllipse(c.x, c.y + spec.shadowOffsetY, spec.shadowW, spec.shadowH);

      const hasCoreInside = !c.looted && c.items.some((it) => it.isWeaponCore);
      if (hasCrateSprite) {
        const img = this.crateSpritePool[i];
        if (!c.looted) {
          g.fillStyle(hasCoreInside ? 0xd946ef : 0x22d3ee, this.nearCrate === c ? 0.28 : 0.16);
          g.fillEllipse(c.x, c.y + 4, spec.width * 1.22, spec.height * 0.8);
          if (hasCoreInside) {
            g.lineStyle(2, 0xfde047, 0.55 + beaconPulse * 0.35);
            g.strokeEllipse(c.x, c.y + 4, spec.width * 1.25, spec.height * 0.82);
          }
        }
        const hoverScale = !c.looted && this.nearCrate === c ? 1.06 + Math.sin(this.tripElapsedSec * 6) * 0.025 : 1.0;
        img
          .setVisible(true)
          .setPosition(c.x, c.y + 2)
          .setDisplaySize(spec.width * hoverScale, spec.height * hoverScale)
          .setDepth(6 + c.y * 0.001)
          .setAlpha(c.looted ? 0.34 : 1.0);
        if (c.looted) img.setTint(0x475569);
        else img.clearTint();
      } else {
        // Legacy procedural fallback
        if (c.looted) {
          g.fillStyle(0x1e293b, 0.55);
          g.fillRoundedRect(c.x - 16, c.y - 14, 32, 28, 6);
          continue;
        }
        g.fillStyle(hasCoreInside ? 0xd946ef : 0x38bdf8, 0.18);
        g.fillCircle(c.x, c.y, 28);
        g.fillStyle(0x0c4a6e, 1);
        g.fillRoundedRect(c.x - 17, c.y - 15, 34, 30, 7);
        g.lineStyle(2, hasCoreInside ? 0xfde047 : 0x7dd3fc, 1);
        g.strokeRoundedRect(c.x - 17, c.y - 15, 34, 30, 7);
        g.lineStyle(2, 0xe0f2fe, 0.9);
        g.lineBetween(c.x - 6, c.y, c.x + 6, c.y);
        g.lineBetween(c.x, c.y - 6, c.x, c.y + 6);
      }
    }
    for (let i = this.crates.length; i < this.crateSpritePool.length; i++) {
      this.crateSpritePool[i].setVisible(false);
    }

    // 3. Enemy Ground Scrap Drops & Glowing Unidentified Frozen Weapon Cores (v1.2)
    for (const d of this.groundDrops) {
      if (d.item.isWeaponCore) {
        const corePulse = 0.5 + 0.5 * Math.sin(this.tripElapsedSec * 5.2 + d.id);
        const bob = Math.sin(this.tripElapsedSec * 3.8 + d.id) * 3.2;
        const isHigh = d.item.coreTier === 'high';
        const auraCol = isHigh ? 0xe879f9 : 0xfbbf24;
        const coreCol = isHigh ? 0xf5d0fe : 0xfef08a;
        // Ground shadow
        g.fillStyle(0x020617, 0.52);
        g.fillEllipse(d.x, d.y + 12, 30, 12);
        // Outer luminous pulse rings
        g.fillStyle(auraCol, 0.14 + corePulse * 0.12);
        g.fillCircle(d.x, d.y + bob, 24 + corePulse * 6);
        g.lineStyle(2, auraCol, 0.72 + corePulse * 0.28);
        g.strokeCircle(d.x, d.y + bob, 16 + corePulse * 4);
        // Faceted crystalline diamond core
        const cy = d.y + bob;
        fx.fillStyle(auraCol, 0.96);
        fx.beginPath();
        fx.moveTo(d.x, cy - 13);
        fx.lineTo(d.x + 11, cy);
        fx.lineTo(d.x, cy + 13);
        fx.lineTo(d.x - 11, cy);
        fx.closePath();
        fx.fillPath();
        fx.lineStyle(2, 0xffffff, 0.95);
        fx.strokePath();
        // Inner bright star core
        fx.fillStyle(coreCol, 1);
        fx.fillCircle(d.x, cy, 4.5 + corePulse * 1.4);
        fx.lineStyle(1.6, 0xffffff, 0.9);
        fx.lineBetween(d.x - 8, cy, d.x + 8, cy);
        fx.lineBetween(d.x, cy - 8, d.x, cy + 8);
      } else {
        g.fillStyle(0x38bdf8, 0.25);
        g.fillCircle(d.x, d.y, 14);
        g.fillStyle(0x7dd3fc, 1);
        g.fillRoundedRect(d.x - 7, d.y - 7, 14, 14, 3);
        g.lineStyle(1.5, 0xffffff, 1);
        g.strokeRoundedRect(d.x - 7, d.y - 7, 14, 14, 3);
      }
    }

    // 4. Live Base-Beacon Pure-Bonus Radar Ring around Player!
    const radarRingR = 52;
    g.lineStyle(1.2, 0x38bdf8, 0.22);
    g.strokeCircle(this.px, this.py, radarRingR);
    // Extraction direction arrow (always visible)
    const exAng = Math.atan2(this.extractY - this.py, this.extractX - this.px);
    if (Math.hypot(this.extractX - this.px, this.extractY - this.py) > sCfg.extractRadiusPx) {
      g.fillStyle(0x34d399, 0.95);
      g.fillCircle(this.px + Math.cos(exAng) * radarRingR, this.py + Math.sin(exAng) * radarRingR, 5);
    }
    // Glowing Weapon Core radar ping (gold-violet star dot)
    for (const d of this.groundDrops) {
      if (!d.item.isWeaponCore) continue;
      const dist = Math.hypot(d.x - this.px, d.y - this.py);
      if (dist > 60 && dist <= synergy.radarRangePx * 1.25) {
        const a = Math.atan2(d.y - this.py, d.x - this.px);
        g.fillStyle(0xfbbf24, 0.96);
        g.fillCircle(this.px + Math.cos(a) * radarRingR, this.py + Math.sin(a) * radarRingR, 4.6);
      }
    }
    // Unlooted crates within live beacon radar range
    for (const c of this.crates) {
      if (c.looted) continue;
      const dist = Math.hypot(c.x - this.px, c.y - this.py);
      if (dist > 80 && dist <= synergy.radarRangePx) {
        const a = Math.atan2(c.y - this.py, c.x - this.px);
        g.fillStyle(0x7dd3fc, 0.9);
        g.fillCircle(this.px + Math.cos(a) * radarRingR, this.py + Math.sin(a) * radarRingR, 3.8);
      }
    }
    // Enemies within live beacon radar range
    for (const e of this.enemies) {
      const dist = Math.hypot(e.x - this.px, e.y - this.py);
      if (dist > 90 && dist <= synergy.radarRangePx) {
        const a = Math.atan2(e.y - this.py, e.x - this.px);
        g.fillStyle(0xfb7185, 0.9);
        g.fillCircle(this.px + Math.cos(a) * radarRingR, this.py + Math.sin(a) * radarRingR, 3.5);
      }
    }

    // 5. Enemies (v0.5 sprites + shadows + flip + bob + white hit flash + fallback)
    const hasCrawlerSprite = this.hasSprite(SPRITE_KEYS.crawler);
    const hasShooterSprite = this.hasSprite(SPRITE_KEYS.shooter);
    let poolIdx = 0;

    for (const e of this.enemies) {
      const flash = e.hitFlashSec > 0;
      const cos = Math.cos(e.facing);
      const sin = Math.sin(e.facing);
      const perpX = -sin;
      const perpY = cos;
      const spec = e.kind === 'crawler' ? SPRITE_DISPLAY.crawler : SPRITE_DISPLAY.shooter;
      const key = e.kind === 'crawler' ? SPRITE_KEYS.crawler : SPRITE_KEYS.shooter;
      const useSprite =
        (e.kind === 'crawler' ? hasCrawlerSprite : hasShooterSprite) && poolIdx < this.enemySpritePool.length;

      // Translucent elliptical ground shadow sized to sprite
      const bobY = Math.sin(this.tripElapsedSec * (e.kind === 'crawler' ? 11 : 7.5) + e.id * 1.9) * 2.0;
      const shadowScale = 1.0 - bobY * 0.025;
      g.fillStyle(0x020617, 0.54);
      g.fillEllipse(e.x, e.y + spec.shadowOffsetY, spec.shadowW * shadowScale, spec.shadowH * shadowScale);

      if (e.kind === 'shooter' && e.windingUp) {
        g.lineStyle(1.6, 0x38bdf8, 0.52);
        g.lineBetween(e.x, e.y - 10, this.px, this.py - 8);
      }

      if (useSprite) {
        const img = this.enemySpritePool[poolIdx++];
        if (img.texture.key !== key) img.setTexture(key);
        const windScaleX = e.kind === 'crawler' && e.windingUp ? 1.1 : 1.0;
        const windScaleY = e.kind === 'crawler' && e.windingUp ? 0.92 : 1.0;
        img
          .setVisible(true)
          .setOrigin(spec.originX, spec.originY)
          .setPosition(e.x, e.y + bobY)
          .setDisplaySize(spec.width * windScaleX, spec.height * windScaleY)
          .setFlipX(cos > 0) // Source crawler & shooter naturally face left
          .setDepth(6 + e.y * 0.001);

        if (flash) {
          img.setTintFill(0xffffff);
        } else if (e.windingUp) {
          img.setTint(e.kind === 'crawler' ? 0xffb4c0 : 0xb8f3ff);
        } else {
          img.clearTint();
        }
      } else {
        // Legacy procedural fallback
        if (e.kind === 'crawler') {
          g.fillStyle(flash ? 0xffffff : 0x164e63, 1);
          g.fillCircle(e.x, e.y, e.radius);
          g.lineStyle(2, flash ? 0xffffff : e.windingUp ? 0xf43f5e : 0x22d3ee, 1);
          g.strokeCircle(e.x, e.y, e.radius);
          g.fillStyle(e.windingUp ? 0xfb7185 : 0x67e8f9, 1);
          g.fillCircle(e.x + cos * 8 + perpX * 5, e.y + sin * 8 + perpY * 5, 3);
          g.fillCircle(e.x + cos * 8 - perpX * 5, e.y + sin * 8 - perpY * 5, 3);
        } else {
          g.fillStyle(flash ? 0xffffff : 0x1e1b4b, 1);
          g.fillRoundedRect(e.x - e.radius, e.y - e.radius, e.radius * 2, e.radius * 2, 10);
          g.lineStyle(2, flash ? 0xffffff : 0x818cf8, 1);
          g.strokeRoundedRect(e.x - e.radius, e.y - e.radius, e.radius * 2, e.radius * 2, 10);
          g.fillStyle(e.windingUp ? 0xfef08a : 0x38bdf8, 1);
          g.fillCircle(e.x + cos * 9 + perpX * 6, e.y + sin * 9 + perpY * 6, 3);
          g.fillCircle(e.x + cos * 9 - perpX * 6, e.y + sin * 9 - perpY * 6, 3);
        }
      }

      if (e.hp < e.maxHp) {
        const barY = useSprite ? e.y - spec.height * spec.originY - 8 : e.y - e.radius - 10;
        fx.fillStyle(0x0b121c, 0.88);
        fx.fillRect(e.x - 18, barY, 36, 5);
        fx.fillStyle(e.kind === 'crawler' ? 0x22d3ee : 0x818cf8, 1);
        fx.fillRect(e.x - 18, barY, 36 * Math.max(0, e.hp / e.maxHp), 5);
      }
    }
    for (let i = poolIdx; i < this.enemySpritePool.length; i++) {
      this.enemySpritePool[i].setVisible(false);
    }

    // 6. Player (v0.5 sprite + shadow + horizontal flip + movement bob + white hit flash + aim barrel + fallback)
    const r = this.worldState.combatCfg.playerRadiusPx;
    const cos = Math.cos(this.aimAngle);
    const sin = Math.sin(this.aimAngle);
    const pSpec = SPRITE_DISPLAY.player;
    const playerBobY = this.playerMoving
      ? Math.sin(this.playerBobPhase) * (this.isSprinting ? 2.6 : 1.8)
      : 0;
    const gunOriginY = this.py - 10 + playerBobY;

    // Warm ground glow + aim sight line
    g.lineStyle(1.5, 0xfbbf24, 0.24);
    g.lineBetween(this.px + cos * 22, gunOriginY + sin * 22, this.px + cos * 240, gunOriginY + sin * 240);
    g.fillStyle(this.isSprinting ? 0xfbbf24 : 0xf97316, this.isSprinting ? 0.2 : 0.1);
    g.fillEllipse(this.px, this.py + pSpec.shadowOffsetY, pSpec.shadowW * 1.45, pSpec.shadowH * 1.45);

    // Translucent elliptical ground shadow
    const pShadowScale = 1.0 - playerBobY * 0.025;
    g.fillStyle(0x020617, 0.56);
    g.fillEllipse(
      this.px,
      this.py + pSpec.shadowOffsetY,
      pSpec.shadowW * pShadowScale,
      pSpec.shadowH * pShadowScale,
    );

    const hasPlayerSprite = Boolean(this.playerSprite && this.hasSprite(SPRITE_KEYS.player));
    if (hasPlayerSprite && this.playerSprite) {
      this.playerSprite
        .setVisible(true)
        .setPosition(this.px, this.py + playerBobY)
        .setDisplaySize(pSpec.width, pSpec.height)
        .setFlipX(cos < 0) // Source player naturally faces right
        .setDepth(6 + this.py * 0.001);

      if (this.hurtFlashSec > 0.14) {
        this.playerSprite.setTintFill(0xffffff);
      } else {
        this.playerSprite.clearTint();
      }
    } else {
      // Legacy procedural fallback
      g.fillStyle(0xd97706, 1);
      g.fillCircle(this.px, this.py, r);
      g.lineStyle(2.5, 0xfde68a, 1);
      g.strokeCircle(this.px, this.py, r);
    }

    // Muzzle flash (always) + procedural barrel ONLY when falling back to legacy circle
    const bLen = this.weaponId === 'rifle' ? 25 : 20;
    if (!hasPlayerSprite) {
      fx.lineStyle(this.weaponId === 'rifle' ? 5 : 7.5, 0xf8fafc, 0.95);
      fx.lineBetween(
        this.px + cos * 8,
        this.py + sin * 8,
        this.px + cos * (bLen - this.recoilOffset),
        this.py + sin * (bLen - this.recoilOffset),
      );
    }
    if (this.muzzleFlashSec > 0) {
      const fxX = this.px + cos * (bLen + 4);
      const fxY = gunOriginY + sin * (bLen + 4);
      fx.fillStyle(0xf97316, 0.45);
      fx.fillCircle(fxX, fxY, this.weaponId === 'shotgun' ? 15 : 10);
      fx.fillStyle(0xfef08a, 0.96);
      fx.fillCircle(fxX, fxY, this.weaponId === 'shotgun' ? 9 : 6);
    }
    if (this.reloading) {
      const w = this.worldState.combatCfg.weapons[this.weaponId];
      const frac = Math.min(1, this.reloadElapsedSec / w.reloadSec);
      fx.lineStyle(3.5, 0xfbbf24, 0.92);
      fx.beginPath();
      fx.arc(this.px, this.py - 8, r + 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      fx.strokePath();
    }

    // 7. Ambient Snow Particles, Projectiles & Impact Sparks
    for (let i = 0; i < this.snowFlakes.length; i++) {
      const sf = this.snowFlakes[i];
      fx.fillStyle(0xe2efff, sf.alpha);
      const s = sf.size * 1.5;
      fx.fillRect(sf.x - s * 0.5, sf.y - s * 0.5, s, s);
    }
    for (const p of this.projectiles) {
      if (p.fromPlayer) {
        fx.lineStyle(p.radius * 0.9, p.color, 0.9);
        fx.lineBetween(p.prevX, p.prevY, p.x, p.y);
        fx.fillStyle(0xfef9c3, 1);
        fx.fillCircle(p.x, p.y, p.radius);
      } else {
        fx.fillStyle(0x38bdf8, 0.35);
        fx.fillCircle(p.x, p.y, p.radius * 1.8);
        fx.fillStyle(0xe0f2fe, 1);
        fx.fillCircle(p.x, p.y, p.radius);
      }
    }
    for (const pt of this.particles) {
      fx.fillStyle(pt.color, Math.max(0, pt.life / pt.maxLife));
      fx.fillCircle(pt.x, pt.y, pt.size);
    }
    for (const rg of this.fxRings) {
      const a = Math.max(0, rg.life / rg.maxLife);
      fx.lineStyle(3.2 * a + 1.2, rg.color, a * 0.92);
      fx.strokeCircle(rg.x, rg.y, rg.radius);
      fx.fillStyle(rg.color, a * 0.14);
      fx.fillCircle(rg.x, rg.y, rg.radius);
    }

    // 8. Parameterized Atmosphere Layer: Vignette + Progressive Cold Front Fog & Cold Tint (v1.0 + v1.2 Greed timing)
    const cam = this.cameras.main;
    const vw = 1280;
    const vh = 720;
    const timing = this.worldState.getEffectiveColdFrontTiming();
    const inColdFrontEffective = this.tripElapsedSec >= timing.coldStartMin * 60;

    if (sCfg.enableVignette) {
      // Soft dark-navy screen edge vignette (purely atmospheric, never obscures combat center)
      const vBands: Array<[number, number]> = [
        [92, 0.06],
        [58, 0.08],
        [34, 0.12],
        [16, 0.17],
      ];
      for (const [bw, a] of vBands) {
        atmo.lineStyle(bw, 0x030914, a);
        atmo.strokeRect(bw * 0.5, bw * 0.5, vw - bw, vh - bw);
      }
    }

    if (sCfg.enableColdFrontFog) {
      const warnSec = timing.warnMin * 60;
      const coldSec = timing.coldStartMin * 60;
      let fogLevel = 0;
      if (this.tripElapsedSec >= coldSec) {
        const ramp = Math.min(1, (this.tripElapsedSec - coldSec) / 45);
        fogLevel = 0.55 + ramp * 0.35;
      } else if (this.tripElapsedSec >= warnSec) {
        const frac = (this.tripElapsedSec - warnSec) / Math.max(1, coldSec - warnSec);
        fogLevel = 0.16 + frac * 0.36;
      } else if (this.tripElapsedSec >= warnSec * 0.7) {
        const frac = (this.tripElapsedSec - warnSec * 0.7) / Math.max(1, warnSec * 0.3);
        fogLevel = frac * 0.14;
      }

      if (fogLevel > 0.01) {
        // Cool deep-blue atmospheric shift across screen
        atmo.fillStyle(inColdFrontEffective ? 0x0c3a5e : 0x12324f, fogLevel * (inColdFrontEffective ? 0.24 : 0.13));
        atmo.fillRect(0, 0, vw, vh);

        // Layered icy frost-fog banks hugging edges & drifting slowly across screen
        const drift1 = Math.sin(this.tripElapsedSec * 0.55) * 48;
        const drift2 = Math.cos(this.tripElapsedSec * 0.42) * 56;
        const fogBands: Array<[number, number]> = [
          [165, 0.11 * fogLevel],
          [110, 0.16 * fogLevel],
          [62, 0.22 * fogLevel],
          [24, 0.32 * fogLevel],
        ];
        for (const [bw, a] of fogBands) {
          atmo.lineStyle(bw, 0x7dd3fc, a);
          atmo.strokeRect(bw * 0.5, bw * 0.5, vw - bw, vh - bw);
        }

        // Drifting volumetric mist wisps during Warning / Cold Front
        if (fogLevel > 0.2) {
          const wispAlpha = (fogLevel - 0.15) * 0.16;
          atmo.fillStyle(0xbae6fd, wispAlpha);
          atmo.fillEllipse(210 + drift1, 130, 440, 150);
          atmo.fillEllipse(1060 - drift2, 160, 480, 165);
          atmo.fillEllipse(280 - drift2, 620, 500, 175);
          atmo.fillEllipse(980 + drift1, 610, 460, 160);
        }

        // Extra blizzard streaks when Cold Front is actively biting
        if (inColdFrontEffective) {
          atmo.lineStyle(1.8, 0xe0f2fe, 0.32 * fogLevel);
          const tShift = (this.tripElapsedSec * 360) % vw;
          for (let k = 0; k < 18; k++) {
            const sx = ((k * 97 - tShift) % vw + vw) % vw;
            const sy = ((k * 53 + this.tripElapsedSec * 140) % vh + vh) % vh;
            atmo.lineBetween(sx, sy, sx - 28, sy + 14);
          }
        }
      }
    } else if (inColdFrontEffective) {
      // Minimal indicator border if fog is toggled off in Parameter Table
      fx.lineStyle(12, 0x38bdf8, 0.22);
      fx.strokeRect(cam.scrollX + 6, cam.scrollY + 6, vw - 12, vh - 12);
    }

    if (this.hurtFlashSec > 0) {
      atmo.lineStyle(24, 0xf43f5e, (this.hurtFlashSec / 0.28) * 0.38);
      atmo.strokeRect(12, 12, vw - 24, vh - 24);
    }

    // Prompts & Banner
    if (this.nearExtract && this.tripElapsedSec > 2.5) {
      this.promptLabel
        .setPosition(this.extractX, this.extractY - 76)
        .setText('[E] 撤離回基地並自動倒貨')
        .setVisible(true);
    } else if (this.nearCrate) {
      const hasCore = this.nearCrate.items.some((it) => it.isWeaponCore);
      this.promptLabel
        .setPosition(this.nearCrate.x, this.nearCrate.y - 42)
        .setText(
          hasCore
            ? `[E] 採集料箱 (${this.nearCrate.items.length} 件 · 含✦武裝核)`
            : `[E] 採集凍結料箱 (${this.nearCrate.items.length} 件)`,
        )
        .setVisible(true);
    } else {
      this.promptLabel.setVisible(false);
    }

    if (this.bannerSec > 0) {
      this.bannerLabel.setText(this.bannerText).setAlpha(Math.min(1, this.bannerSec)).setVisible(true);
    } else {
      this.bannerLabel.setVisible(false);
    }

    // Floating numbers
    for (let i = 0; i < this.floats.length; i++) {
      const f = this.floats[i];
      let lbl = this.floatPool[i];
      if (!lbl) {
        lbl = this.add
          .text(0, 0, '', {
            fontFamily: 'JetBrains Mono, Noto Sans TC, sans-serif',
            fontSize: '13px',
            fontStyle: 'bold',
            stroke: '#060b14',
            strokeThickness: 3,
          })
          .setOrigin(0.5)
          .setDepth(22);
        this.floatPool.push(lbl);
      }
      lbl
        .setVisible(true)
        .setPosition(f.x, f.y)
        .setText(f.text)
        .setColor(f.color)
        .setAlpha(Math.min(1, f.life / f.maxLife));
    }
    for (let i = this.floats.length; i < this.floatPool.length; i++) {
      this.floatPool[i].setVisible(false);
    }
  }

  private emitHud(): void {
    const sCfg = this.worldState.sliceCfg;
    const wCfg = this.effCombatCfg.weapons[this.weaponId];
    const syn = this.worldState.getLiveSynergy();
    const timing = this.worldState.getEffectiveColdFrontTiming();
    const eq = this.worldState.getEquippedWeapon();
    const coresInCargo = [...this.worldState.safePouch, ...this.worldState.backpack].filter(
      (it) => it.isWeaponCore,
    ).length;

    let interactPrompt: string | null = null;
    if (this.nearExtract && this.tripElapsedSec > 2.5) interactPrompt = '撤離回基地';
    else if (this.nearCrate) interactPrompt = `採集 (${this.nearCrate.items.length})`;

    this.callbacks.onHudUpdate({
      difficulty: this.effDiff.id,
      difficultyLabel: this.effDiff.label,
      hp: Math.ceil(this.worldState.playerHp),
      maxHp: this.effCombatCfg.playerMaxHp,
      weaponId: this.weaponId,
      equippedWeaponName: eq ? eq.name : null,
      equippedBaseWeapon: eq ? eq.baseWeapon : null,
      activeAffixes: eq ? [...eq.affixes] : [],
      weaponTripsText: eq ? `剩餘 ${eq.maxTrips - eq.tripsUsed}/${eq.maxTrips} 趟` : null,
      countdownSpeedMult: timing.countdownSpeedMult,
      coldStartSec: timing.coldStartMin * 60,
      rifleMag: this.worldState.rifleMag,
      rifleReserve: this.worldState.rifleReserve,
      shotgunMag: this.worldState.shotgunMag,
      shotgunReserve: this.worldState.shotgunReserve,
      reloading: this.reloading,
      reloadProgress: this.reloading ? Math.min(1, this.reloadElapsedSec / wCfg.reloadSec) : 0,
      sprinting: this.isSprinting,
      magnetBoostSec: this.magnetBoostSec,
      medkits: this.worldState.medkits,
      tripElapsedSec: this.tripElapsedSec,
      inWarningPhase: this.tripElapsedSec >= timing.warnMin * 60,
      inColdFront: this.tripElapsedSec >= timing.coldStartMin * 60,
      coldFrontSurvivedSec: this.coldFrontSurvivedSec,
      effectiveColdDps: syn.effectiveColdDps,
      coldMitigationPct: syn.coldMitigationPct,
      radarRangePx: syn.radarRangePx,
      beaconKw: syn.beaconKw,
      warehouseProducts: syn.totalStoredProducts,
      productsFinishedThisTrip: syn.productsFinishedThisTrip,
      backpackUsed: this.worldState.getUsedSlots(this.worldState.backpack),
      backpackMax: sCfg.backpackSlots,
      backpackCount: this.worldState.backpack.length,
      safeUsed: this.worldState.getUsedSlots(this.worldState.safePouch),
      safeMax: sCfg.safePouchSlots,
      safeCount: this.worldState.safePouch.length,
      coresInCargo,
      cratesRemaining: this.crates.filter((c) => !c.looted).length,
      enemiesAlive: this.enemies.length,
      interactPrompt,
      extractProgress: this.nearExtract
        ? Math.min(1, this.extractHoldElapsed / sCfg.extractHoldSec)
        : 0,
      activeDevice: this.intentCtrl.activeDevice,
    });
  }
}
