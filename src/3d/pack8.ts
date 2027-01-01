import { rayIntersectBoxXZ, type BoxColliderXZ, type WorldBoundsXZ } from './logic.ts';
import type { StationIndustry } from './expedition.ts';

export const caches = {
  mining: { item: 'ore', name: '磁鐵礦芯', effect: '啟動採礦機，回收 +5，噪音引怪' },
  agri: { item: 'seed', name: '暖芽種囊', effect: '溫室復甦，回溫並恢復 35 生命' },
  processing: { item: 'gear', name: '精密齒輪', effect: '啟動改裝台，車廂再升 1 級' },
  ruin: { item: 'relic', name: '封存黑盒', effect: '警報引發圍攻，回收 +12、取得熔核腺' },
} as const satisfies Record<StationIndustry, { item: string; name: string; effect: string }>;

export type CacheItem = (typeof caches)[StationIndustry]['item'];

type Point = { x: number; z: number };
export interface IceWall extends BoxColliderXZ {
  x: number;
  z: number;
  alongX: boolean;
}

export function placeWall(source: Point, player: Point, obstacles: BoxColliderXZ[], bounds: WorldBoundsXZ): IceWall | null {
  const dx = source.x - player.x;
  const dz = source.z - player.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 5 || distance > 15) return null;
  const alongX = Math.abs(dz) >= Math.abs(dx);
  const w = alongX ? 2.6 : 0.32;
  const d = alongX ? 0.32 : 2.6;
  for (const offset of [3, 2, 4]) {
    const x = player.x + dx * offset / distance;
    const z = player.z + dz * offset / distance;
    if (x-w < bounds.minX || x+w > bounds.maxX || z-d < bounds.minZ || z+d > bounds.maxZ) continue;
    if (obstacles.some(b => x+w >= b.minX && x-w <= b.maxX && z+d >= b.minZ && z-d <= b.maxZ)) continue;
    return { id: 'woven-ice', x, z, alongX, minX: x-w, maxX: x+w, minZ: z-d, maxZ: z+d, blocksBullets: true };
  }
  return null;
}

export function wallHit(wall: IceWall, origin: Point, dir: Point, range: number) {
  const t = rayIntersectBoxXZ(origin.x, origin.z, dir.x, dir.z, wall);
  if (t === null || t > range) return null;
  const x = origin.x + t * dir.x;
  const z = origin.z + t * dir.z;
  return { t, x, z, crack: Math.abs(wall.alongX ? x-wall.x : z-wall.z) <= 0.52 };
}
