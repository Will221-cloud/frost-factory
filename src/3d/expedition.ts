/**
 * Pack 4C: Slay-the-Spire Branching Station Route Map & Expedition Randomization.
 * Pure TypeScript (zero DOM/WebGL dependency) so `scripts/verify-3d.ts` can verify
 * DAG connectivity, storm ruining unselected branches, station industry loot/enemy
 * shaping, and roguelite persistence (emergency retreat drops cargo, keeps train/tech).
 */

import { caches } from './pack8.ts';
import type { LootItemKind } from './sceneBuilder.ts';
import { RiskZone, deriveBaseRiskZone } from './pack7.ts';

export type RouteLane = 'safe' | 'shortcut' | 'ruin';
export type StationIndustry = 'mining' | 'agri' | 'processing' | 'ruin';
export type StationWeather = 'clear_night' | 'blizzard' | 'aurora';
export type SpeciesMutation = 'normal' | 'blizzard_surge' | 'wolf_pack' | 'stalker_alpha' | 'armored_beast';
export type NodeStatus = 'current' | 'available' | 'visited' | 'locked' | 'ruined';

export interface RouteNode {
  id: string;
  depth: number; // 0 (start) -> 3 (terminus)
  laneIndex: number; // 0..2 vertical slot in SVG map
  lane: RouteLane;
  riskZone: RiskZone; // Pack 7: 綠 / 黃 / 紅 / 黑 四區風險
  industry: StationIndustry;
  weather: StationWeather;
  mutation: SpeciesMutation;
  name: string;
  nextIds: string[];
  status: NodeStatus;
}

export interface ExpeditionMap {
  seed: number;
  maxDepth: number;
  currentNodeId: string;
  stormFrontDepth: number;
  stopsCleared: number;
  nodes: RouteNode[];
}

export interface StationMetaInfo {
  icon: string;
  label: string;
  shortTag: string;
  color: string;
}

export const INDUSTRY_META: Record<StationIndustry, StationMetaInfo> = {
  mining: { icon: '⛏', label: '礦業驛站', shortTag: '金屬多·缺燃料', color: '#38bdf8' },
  agri: { icon: '🌿', label: '農業驛站', shortTag: '醫療·燃料多', color: '#4ade80' },
  processing: { icon: '⚙', label: '加工驛站', shortTag: '車廂升級 +1', color: '#fb923c' },
  ruin: { icon: '🏚', label: '廢墟驛站', shortTag: '高風險隨機', color: '#c084fc' },
};

export const LANE_META: Record<RouteLane, { icon: string; label: string; color: string }> = {
  safe: { icon: '🛡', label: '安全補給線', color: '#22c55e' },
  shortcut: { icon: '⚡', label: '高風險捷徑', color: '#f59e0b' },
  ruin: { icon: '☠', label: '失聯廢墟', color: '#ef4444' },
};

export const WEATHER_META: Record<StationWeather, { icon: string; label: string; fogMul: number; freezeMul: number; skyHex: number; fogHex: number }> = {
  clear_night: { icon: '🌌', label: '極夜晴寒', fogMul: 1.0, freezeMul: 1.0, skyHex: 0x03060c, fogHex: 0x040811 },
  blizzard: { icon: '🌨', label: '暴雪低視', fogMul: 1.38, freezeMul: 1.25, skyHex: 0x091322, fogHex: 0x0d1b2e },
  aurora: { icon: '✨', label: '極光磁暴', fogMul: 0.88, freezeMul: 0.85, skyHex: 0x041418, fogHex: 0x072026 },
};

export const MUTATION_META: Record<SpeciesMutation, { icon: string; label: string; wolfSpeedMul: number; stalkerSpeedMul: number; beastHpMul: number }> = {
  normal: { icon: '❄', label: '標準異變', wolfSpeedMul: 1.0, stalkerSpeedMul: 1.0, beastHpMul: 1.0 },
  blizzard_surge: { icon: '🌨', label: '極寒強襲', wolfSpeedMul: 1.12, stalkerSpeedMul: 1.1, beastHpMul: 1.08 },
  wolf_pack: { icon: '🐺', label: '霜狼狂潮', wolfSpeedMul: 1.24, stalkerSpeedMul: 1.0, beastHpMul: 1.0 },
  stalker_alpha: { icon: '👁', label: '追獵變異', wolfSpeedMul: 1.0, stalkerSpeedMul: 1.22, beastHpMul: 1.0 },
  armored_beast: { icon: '🧊', label: '重甲異獸', wolfSpeedMul: 1.0, stalkerSpeedMul: 1.0, beastHpMul: 1.28 },
};

/** Deterministic Mulberry32 PRNG */
export function createSeededRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

const STATION_PREFIXES: Record<StationIndustry, string[]> = {
  mining: ['鐵霜礦坑', '黑鎢採掘站', '北嶺礦場', '深脈貨運站'],
  agri: ['溫室凍土站', '苔原穀倉', '冰河農耕點', '雪杉補給站'],
  processing: ['重鑄車廠', '鋼骨工坊', '熔爐整修站', '齒輪樞紐'],
  ruin: ['失聯前哨', '冰封殘骸站', '靜默訊號塔', '斷軌遺址'],
};

/**
 * Generates a Slay-the-Spire style 4-layer branching DAG:
 *  Depth 0: 1 Start Station
 *  Depth 1: 3 Branches (Safe / Shortcut / Ruin)
 *  Depth 2: 3 Branches (cross-linked DAG)
 *  Depth 3: 2 Final Frontier Stations (Processing Fortress / Ruin Vault)
 */
export function generateExpeditionMap(seed: number): ExpeditionMap {
  const rng = createSeededRng(seed);
  const industries: StationIndustry[] = ['mining', 'agri', 'processing', 'ruin'];
  const weathers: StationWeather[] = ['clear_night', 'blizzard', 'aurora'];
  const mutations: SpeciesMutation[] = ['normal', 'blizzard_surge', 'wolf_pack', 'stalker_alpha', 'armored_beast'];

  const nodes: RouteNode[] = [];

  const startIndustry: StationIndustry = pick(['mining', 'agri'], rng);
  nodes.push({
    id: 'n_0_1',
    depth: 0,
    laneIndex: 1,
    lane: 'safe',
    riskZone: deriveBaseRiskZone(0, 'safe'),
    industry: startIndustry,
    weather: 'clear_night',
    mutation: 'normal',
    name: `起點·${pick(STATION_PREFIXES[startIndustry], rng)}`,
    nextIds: ['n_1_0', 'n_1_1', 'n_1_2'],
    status: 'current',
  });

  // Depth 1: 3 distinct lanes (safe=green / shortcut=yellow / ruin=red)
  const d1Lanes: RouteLane[] = ['safe', 'shortcut', 'ruin'];
  const d1Industries: StationIndustry[] = [
    pick(['agri', 'mining'], rng),
    pick(['mining', 'processing'], rng),
    'ruin',
  ];
  for (let i = 0; i < 3; i++) {
    const ind = d1Industries[i];
    const w: StationWeather = i === 0 ? pick<StationWeather>(['clear_night', 'aurora'], rng) : pick(weathers, rng);
    const mut: SpeciesMutation = i === 0 ? pick<SpeciesMutation>(['normal', 'blizzard_surge'], rng) : pick(mutations, rng);
    const nextIds = i === 0 ? ['n_2_0', 'n_2_1'] : i === 1 ? ['n_2_0', 'n_2_1', 'n_2_2'] : ['n_2_1', 'n_2_2'];
    nodes.push({
      id: `n_1_${i}`,
      depth: 1,
      laneIndex: i,
      lane: d1Lanes[i],
      riskZone: deriveBaseRiskZone(1, d1Lanes[i]),
      industry: ind,
      weather: w,
      mutation: mut,
      name: pick(STATION_PREFIXES[ind], rng),
      nextIds,
      status: 'available',
    });
  }

  // Depth 2: 3 diverse stations (yellow / red / black!)
  const d2Lanes: RouteLane[] = ['safe', 'shortcut', 'ruin'];
  const d2Industries: StationIndustry[] = ['processing', pick(['mining', 'agri'], rng), pick(industries, rng)];
  for (let i = 0; i < 3; i++) {
    const ind = d2Industries[i];
    const w = pick(weathers, rng);
    const mut = pick(mutations.slice(1), rng); // depth 2 always has an active mutation!
    const nextIds = i === 0 ? ['n_3_0'] : i === 1 ? ['n_3_0', 'n_3_1'] : ['n_3_1'];
    nodes.push({
      id: `n_2_${i}`,
      depth: 2,
      laneIndex: i,
      lane: d2Lanes[i],
      riskZone: deriveBaseRiskZone(2, d2Lanes[i]),
      industry: ind,
      weather: w,
      mutation: mut,
      name: pick(STATION_PREFIXES[ind], rng),
      nextIds,
      status: 'locked',
    });
  }

  // Depth 3: 2 Final Terminus Stations (red / black!)
  const d3Specs: Array<{ idx: number; lane: RouteLane; ind: StationIndustry }> = [
    { idx: 0, lane: 'shortcut', ind: 'processing' },
    { idx: 1, lane: 'ruin', ind: 'ruin' },
  ];
  for (const sp of d3Specs) {
    nodes.push({
      id: `n_3_${sp.idx}`,
      depth: 3,
      laneIndex: sp.idx === 0 ? 0 : 2,
      lane: sp.lane,
      riskZone: deriveBaseRiskZone(3, sp.lane),
      industry: sp.ind,
      weather: pick<StationWeather>(['blizzard', 'aurora'], rng),
      mutation: pick(mutations.slice(1), rng),
      name: `終點·${pick(STATION_PREFIXES[sp.ind], rng)}`,
      nextIds: [],
      status: 'locked',
    });
  }

  return {
    seed,
    maxDepth: 3,
    currentNodeId: 'n_0_1',
    stormFrontDepth: 0,
    stopsCleared: 0,
    nodes,
  };
}

export function getCurrentNode(map: ExpeditionMap): RouteNode {
  return map.nodes.find((n) => n.id === map.currentNodeId) ?? map.nodes[0];
}

export function getSelectableNextNodes(map: ExpeditionMap): RouteNode[] {
  const cur = getCurrentNode(map);
  return cur.nextIds
    .map((id) => map.nodes.find((n) => n.id === id))
    .filter((n): n is RouteNode => Boolean(n && n.status === 'available'));
}

/**
 * Advances the armored train to a connected next station node.
 * Storm pursues from behind: EVERY unselected branch at depth <= target.depth becomes 'ruined'!
 */
export function advanceToNextStation(map: ExpeditionMap, targetNodeId: string): RouteNode | null {
  const cur = getCurrentNode(map);
  if (!cur.nextIds.includes(targetNodeId)) return null;
  const target = map.nodes.find((n) => n.id === targetNodeId);
  if (!target || target.status !== 'available') return null;

  cur.status = 'visited';
  target.status = 'current';
  map.currentNodeId = target.id;
  map.stormFrontDepth = target.depth;
  map.stopsCleared++;

  // Mark all unselected nodes at depth <= target.depth as storm-ruined!
  for (const n of map.nodes) {
    if (n.id === target.id || n.status === 'visited') continue;
    if (n.depth <= target.depth) {
      n.status = 'ruined';
    } else if (target.nextIds.includes(n.id)) {
      n.status = 'available';
    } else {
      n.status = 'locked';
    }
  }
  return target;
}

/**
 * Generates the 8 crate item layouts tailored to the current station's industry, lane & riskZone.
 * Guarantees at least 4 melt materials across the 8 crates; Black Zone exclusively spawns `blueprint`!
 */
export function buildStationCrateContents(node: RouteNode, seed: number): LootItemKind[][] {
  const rng = createSeededRng(seed + node.depth * 97 + node.laneIndex * 31);
  // Base guaranteed 4 melt across crates 0, 1, 4, 5
  const crates: LootItemKind[][] = [
    ['melt', 'ammo'],
    ['melt', 'raw'],
    ['fuel', 'ammo'],
    ['fuel', 'raw'],
    ['melt', 'ammo'],
    ['melt', 'raw'],
    ['fuel', 'ammo'],
    ['raw', 'ammo'],
  ];

  if (node.industry === 'mining') {
    // 礦業：金屬原料與融軌料豐富，但缺燃料！
    crates[2] = ['raw', 'ammo'];
    crates[3] = ['raw', 'melt'];
    crates[6] = ['fuel', 'raw']; // Only 1 fuel crate on mining stop!
    crates[7] = ['raw', 'raw'];
  } else if (node.industry === 'agri') {
    // 農業：燃料、氣味草本（scent）與補給多，原料較少
    crates[1] = ['melt', 'fuel'];
    crates[3] = ['fuel', 'scent'];
    crates[5] = ['melt', 'scent'];
    crates[6] = ['fuel', 'ammo'];
    crates[7] = ['fuel', 'ammo'];
  } else if (node.industry === 'processing') {
    // 加工：彈藥與原料充沛，且進站／過站解鎖車廂永久升級
    crates[1] = ['melt', 'raw'];
    crates[2] = ['fuel', 'raw'];
    crates[3] = ['ammo', 'raw'];
    crates[6] = ['fuel', 'ammo'];
    crates[7] = ['raw', 'ammo'];
  } else {
    // 廢墟：高風險高回報（可能直接出凍結器官或氣味遮蔽或額外融軌料！）
    const bonusA: LootItemKind = rng() < 0.55 ? 'organ' : 'melt';
    const bonusB: LootItemKind = rng() < 0.5 ? 'scent' : 'fuel';
    crates[2] = [bonusA, 'ammo'];
    crates[3] = [bonusB, 'raw'];
    crates[6] = [rng() < 0.5 ? 'fuel' : 'organ', 'ammo'];
    crates[7] = ['raw', rng() < 0.5 ? 'melt' : 'ammo'];
  }

  // Shortcut lane grants extra reward item on crate 0
  if (node.lane === 'shortcut') {
    crates[0] = ['melt', 'raw'];
  }

  // Pack 7: Black Zone exclusive Blueprint drops (only in black riskZone!)
  if (node.riskZone === 'black') {
    crates[2] = ['blueprint', 'raw'];
    crates[7] = ['blueprint', 'organ'];
  }
  // One dedicated cache per stop, before ordinary inventory-limited pickups.
  crates[0].unshift(caches[node.industry].item);
  if (node.industry === 'ruin') crates[0].splice(1, 0, 'organ');
  crates.push(['ammo','fuel'], ['melt','raw'], ['ammo','scent'], ['fuel','raw'],
    ['melt','organ'], ['ammo','organ'], ['organ','melt'], ['raw','fuel']);
  return crates;
}

/**
 * Computes active enemy roster counts & stat multipliers for the current station.
 */
export interface StationEnemyProfile {
  activeBeasts: number; // 1..2
  activeWolves: number; // 1..3
  stalkerActive: boolean;
  beastHpMul: number;
  wolfSpeedMul: number;
  stalkerSpeedMul: number;
}

export function buildStationEnemyProfile(node: RouteNode): StationEnemyProfile {
  const mut = MUTATION_META[node.mutation];
  let activeBeasts = 2;
  let activeWolves = 3;
  let stalkerActive = true;

  if (node.lane === 'safe' && node.depth <= 1) {
    activeWolves = 2;
  }
  if (node.industry === 'agri' && node.lane === 'safe') {
    activeBeasts = 1;
    activeWolves = 2;
  } else if (node.industry === 'ruin' || node.lane === 'shortcut') {
    activeBeasts = 2;
    activeWolves = 3;
    stalkerActive = true;
  }

  const depthScale = 1 + node.depth * 0.08;
  return {
    activeBeasts,
    activeWolves,
    stalkerActive,
    beastHpMul: Number((mut.beastHpMul * depthScale).toFixed(2)),
    wolfSpeedMul: mut.wolfSpeedMul,
    stalkerSpeedMul: mut.stalkerSpeedMul,
  };
}

/**
 * Persistent roguelite state preserved across stops AND emergency retreats.
 * Emergency retreat clears backpack cargo ONLY — train builds, spare rack, flamethrower & upgrade level survive!
 */
export interface PersistentTrainTech {
  hasFlamethrower: boolean;
  carriageUpgradeLv: number;
  slotDevices: Record<string, string>;
  spareRack?: string[];
  reserveAmmo: number;
  turretReserve: number;
}

export function applyEmergencyRetreat(
  backpack: Array<LootItemKind | null>,
  tech: PersistentTrainTech,
): { droppedCargoCount: number; preservedTech: PersistentTrainTech } {
  let droppedCargoCount = 0;
  for (let i = 0; i < backpack.length; i++) {
    if (backpack[i] !== null) {
      droppedCargoCount++;
      backpack[i] = null;
    }
  }
  // Tech, slot builds, spare rack, flamethrower & carriage upgrades remain 100% intact!
  return {
    droppedCargoCount,
    preservedTech: {
      ...tech,
      slotDevices: { ...tech.slotDevices },
      spareRack: tech.spareRack ? [...tech.spareRack] : undefined,
    },
  };
}
