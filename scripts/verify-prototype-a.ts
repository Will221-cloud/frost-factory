import {
  DEFAULT_PROTOTYPE_A_CONFIG,
  PROTOTYPE_A_WAVES,
  getParameterTableRows,
} from '../src/prototype-a/config.ts';

const cfg = DEFAULT_PROTOTYPE_A_CONFIG;
let ok = true;

function check(name: string, pass: boolean, detail: string) {
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
  if (!pass) ok = false;
}

console.log('=== Prototype A v0.1 Spec Anchor & Parameter Table Check ===\n');

const r = cfg.weapons.rifle;
const s = cfg.weapons.shotgun;

check(
  'Rifle Spec Anchors',
  r.totalDamage === 18 && r.fireRatePerSec === 7.0 && r.magSize === 24 && r.reloadSec === 1.6,
  `dmg=${r.totalDamage}, rate=${r.fireRatePerSec}/s, mag=${r.magSize}, reload=${r.reloadSec}s`,
);

check(
  'Shotgun Spec Anchors',
  s.totalDamage === 96 && s.fireRatePerSec === 1.2 && s.magSize === 6 && s.reloadSec > 0,
  `dmg=${s.totalDamage} (${s.pellets}x${s.totalDamage / s.pellets}), rate=${s.fireRatePerSec}/s, mag=${s.magSize}, reload=${s.reloadSec}s`,
);

const crawlerRifleShots = Math.ceil(cfg.crawlerHp / r.totalDamage);
const crawlerShotgunShots = Math.ceil(cfg.crawlerHp / s.totalDamage);
check(
  'Crawler HP & Shots-to-Kill Anchors',
  cfg.crawlerHp === 90 && crawlerRifleShots === 5 && crawlerShotgunShots === 1,
  `HP=${cfg.crawlerHp}, rifle=${crawlerRifleShots} shots, shotgun=${crawlerShotgunShots} shot`,
);

const shooterRifleShots = Math.ceil(cfg.shooterHp / r.totalDamage);
const shooterShotgunShots = Math.ceil(cfg.shooterHp / s.totalDamage);
check(
  'Frost Shooter HP & Shots-to-Kill Anchors',
  cfg.shooterHp === 140 && shooterRifleShots === 8 && shooterShotgunShots === 2,
  `HP=${cfg.shooterHp}, rifle=${shooterRifleShots} shots, shotgun=${shooterShotgunShots} shots`,
);

check(
  'Touch Dual-Stick Thresholds',
  cfg.touchSprintThreshold === 0.92 && cfg.touchAimDeadzone === 0.12,
  `sprint>${cfg.touchSprintThreshold * 100}%, aimDeadzone=${cfg.touchAimDeadzone * 100}%`,
);

const rows = getParameterTableRows(cfg);
const gapKeys = [
  'playerMaxHp',
  'playerMoveSpeedPx',
  'sprintSpeedMultiplier',
  'weapons.shotgun.reloadSec',
  'crawlerMoveSpeedPx',
  'crawlerDamage',
  'crawlerAttackRangePx',
  'shooterMoveSpeedPx',
  'shooterDamage',
  'shooterRangePx',
];
const missingGaps = gapKeys.filter((k) => !rows.some((row) => row.key === k));
check(
  'All Gap Parameters Exposed in Centralized Table',
  missingGaps.length === 0,
  `documentedRows=${rows.length}, missingGaps=${missingGaps.length}, totalWaveEnemies=${PROTOTYPE_A_WAVES.reduce((a, w) => a + w.crawlers + w.shooters, 0)}`,
);

console.log(`\nOverall Prototype A Check: ${ok ? 'ALL CHECKS PASSED' : 'FAILED'}`);
if (!ok) throw new Error('Prototype A verification failed');
