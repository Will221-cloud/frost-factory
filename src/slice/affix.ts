/**
 * Craft-Affix Foundry Catalog & Rules (v1.2 Minimal Validation Edition)
 * Source: 開工單 v1.2 總包
 *
 * Strictly behavioral / systemic affixes ONLY (NO pure numeric stat buffs).
 * 3 Categories × 2 Affixes = 6 visibly distinct affixes:
 * - shooting (射擊行為): 折射冰稜, 穿透貫通
 * - system   (系統咬合): 磁吸搜刮, 完美深凍
 * - mutation (高風險變異): 後座推射, 貪婪寒流
 */

import { WeaponId } from '../prototype-a/config.ts';

export type AffixCategory = 'shooting' | 'system' | 'mutation';

export type AffixId =
  | 'ricochet_prism'
  | 'pierce_through'
  | 'magnet_scavenge'
  | 'perfect_deepfreeze'
  | 'recoil_blast'
  | 'greed_coldfront';

export type CraftRouteKind = 'coolant_line' | 'recycler_line';

export interface AffixDefinition {
  id: AffixId;
  category: AffixCategory;
  name: string;
  shortName: string;
  badgeColor: string;
  tracerColor: number;
  description: string;
  visualCue: string;
}

export const AFFIX_CATEGORY_LABEL: Record<AffixCategory, string> = {
  shooting: '射擊行為',
  system: '系統咬合',
  mutation: '高風險變異',
};

export const CRAFT_ROUTE_LABEL: Record<CraftRouteKind, string> = {
  coolant_line: '冷媒線',
  recycler_line: '回收線',
};

export const AFFIX_CATALOG: Record<AffixId, AffixDefinition> = {
  ricochet_prism: {
    id: 'ricochet_prism',
    category: 'shooting',
    name: '折射冰稜',
    shortName: '折射',
    badgeColor: '#38bdf8',
    tracerColor: 0x67e8f9,
    description: '命中目標後分裂出 2 發青白彈射冰稜，可折射攻擊鄰近敵人',
    visualCue: '青白分裂彈射',
  },
  pierce_through: {
    id: 'pierce_through',
    category: 'shooting',
    name: '穿透貫通',
    shortName: '貫通',
    badgeColor: '#a78bfa',
    tracerColor: 0xc084fc,
    description: '高能冰束穿透多名敵人與薄掩體，突破掩體防線',
    visualCue: '紫青貫通光束',
  },
  magnet_scavenge: {
    id: 'magnet_scavenge',
    category: 'system',
    name: '磁吸搜刮',
    shortName: '磁吸',
    badgeColor: '#fbbf24',
    tracerColor: 0xfde047,
    description: '擊殺敵人時磁吸周圍戰利品並獲得 2.5 秒短衝刺加速',
    visualCue: '金色磁吸脈衝',
  },
  perfect_deepfreeze: {
    id: 'perfect_deepfreeze',
    category: 'system',
    name: '完美深凍',
    shortName: '深凍',
    badgeColor: '#2dd4bf',
    tracerColor: 0x5eead4,
    description: '擊殺敵人爆出深凍霜環，機率額外掉落高階未鑑定武裝核',
    visualCue: '碧青霜環爆裂',
  },
  recoil_blast: {
    id: 'recoil_blast',
    category: 'mutation',
    name: '後座推射',
    shortName: '推射',
    badgeColor: '#fb7185',
    tracerColor: 0xf97316,
    description: '傷害×2 並於落點引爆範圍衝擊波，但開槍會猛力將自己往後推飛',
    visualCue: '橘紅爆裂＋反推',
  },
  greed_coldfront: {
    id: 'greed_coldfront',
    category: 'mutation',
    name: '貪婪寒流',
    shortName: '貪寒',
    badgeColor: '#f472b6',
    tracerColor: 0xe879f9,
    description: '戰利品品質大幅升級（高價料與核掉率激增），但寒潮倒數加快 20%',
    visualCue: '紫粉寒流波紋',
  },
};

export const ALL_AFFIX_IDS: AffixId[] = [
  'ricochet_prism',
  'pierce_through',
  'magnet_scavenge',
  'perfect_deepfreeze',
  'recoil_blast',
  'greed_coldfront',
];

export function getAffixesByCategory(category: AffixCategory): AffixDefinition[] {
  return ALL_AFFIX_IDS.map((id) => AFFIX_CATALOG[id]).filter((a) => a.category === category);
}

export function pickWeightedAffix(
  category: AffixCategory,
  weights: Partial<Record<AffixId, number>>,
  rng: () => number = Math.random,
  exclude?: Set<AffixId>,
): AffixId {
  const pool = getAffixesByCategory(category).filter((a) => !exclude?.has(a.id));
  const list = pool.length > 0 ? pool : getAffixesByCategory(category);
  const total = list.reduce((sum, a) => sum + Math.max(0.01, weights[a.id] ?? 1), 0);
  let r = rng() * total;
  for (const a of list) {
    r -= Math.max(0.01, weights[a.id] ?? 1);
    if (r <= 0) return a.id;
  }
  return list[list.length - 1].id;
}

export interface CraftedWeapon {
  uid: number;
  name: string;
  baseWeapon: WeaponId;
  affixes: AffixId[];
  routeUsed: CraftRouteKind;
  thawModeUsed: 'slow' | 'fast';
  coreTier: 'standard' | 'high';
  tripsUsed: number;
  maxTrips: number;
  degraded: boolean;
  inheritedFromUid?: number;
}

export interface ThawRevealEvent {
  id: number;
  x: number;
  y: number;
  thawMode: 'slow' | 'fast';
  coreTier: 'standard' | 'high';
  slots: number;
  mutationAffix: AffixId | null;
  salvageAlloyBonus: number;
  headline: string;
  detail: string;
  createdAtMs: number;
}

export function buildCraftedWeaponName(
  baseWeapon: WeaponId,
  affixes: AffixId[],
  coreTier: 'standard' | 'high',
): string {
  const baseLabel = baseWeapon === 'rifle' ? '實驗步槍' : '實驗霰彈';
  const tierPrefix = coreTier === 'high' ? '高階' : '極霜';
  if (affixes.length === 0) return `${tierPrefix}${baseLabel}`;
  const tags = affixes.map((id) => AFFIX_CATALOG[id].shortName).join('·');
  return `${tierPrefix}${baseLabel}【${tags}】`;
}

export function getWeaponAffixSummary(weapon: CraftedWeapon): string {
  if (weapon.affixes.length === 0) return '無詞綴';
  return weapon.affixes
    .map((id) => `${AFFIX_CATALOG[id].name}（${AFFIX_CATALOG[id].visualCue}）`)
    .join(' ＋ ');
}
