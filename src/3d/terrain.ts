import { createSeededRng } from './expedition.ts';
import { rayIntersectBoxXZ, type BoxColliderXZ } from './logic.ts';
import type { RiskZone } from './pack7.ts';

// North follows the searchlight (+Z). The train and interior keep their local coordinates.
export const bounds = { minX: -60, maxX: 60, minZ: -10, maxZ: 110 };
export const platform = { x: -4.4, z: -0.8, radius: 7.6 };
export const spawn = { x: -3.8, z: 0.35 };
export const openingSeconds = 30;
export const bands = [22, 44, 76, 96];
export const zones: RiskZone[] = ['green', 'yellow', 'red', 'black'];
export const zoneColors = ['#68e4b5','#ffd270','#ff8277','#ceabff'];
export const zoneNames = ['外圍 · 綠','外圍 · 黃','中層 · 黃','深處 · 紅','深處 · 黑'];
export type Point = { x: number; z: number };
export const distanceHome = (p: Point) => Math.hypot(p.x - platform.x, p.z - platform.z);
export function band(p: Point) {
  const distance = distanceHome(p);
  return bands.filter(d => distance >= d).length;
}
export const riskAt = (p: Point) => zones[[0,1,1,2,3][band(p)]];
export const edgeFrost = (p: Point) => Math.max(0, 1 - Math.min(p.x - bounds.minX,
  bounds.maxX - p.x, p.z - bounds.minZ, bounds.maxZ - p.z) / 7);

export const landmarks = [
  { x: -25, z: 12, name: '貨櫃集散場', type: 'cargo' },
  { x: 21, z: 16, name: '舊月台', type: 'stop' },
  { x: -6, z: 32, name: '南倉庫', type: 'hall' },
  { x: -41, z: 42, name: '東哨塔', type: 'tower' },
  { x: -14, z: 58, name: '轉運倉庫', type: 'hall' },
  { x: 16, z: 48, name: '廢棄月台', type: 'stop' },
  { x: 41, z: 52, name: '冷凍貨場', type: 'cargo' },
  { x: -36, z: 84, name: '北瞭望塔', type: 'tower' },
  { x: -7, z: 86, name: '獸巢 · 首領地標', type: 'nest' },
  { x: 19, z: 100, name: '站長室 · 封閉', type: 'office' },
  { x: 44, z: 85, name: '雪線貨倉', type: 'hall' },
] as const;

export const searchSites = [
  [-11.4,6.2], [19,11], [-30,19], [0,28],
  [-37,38], [11,45], [-19,54], [34,48],
  [-45,47], [-9,63], [21,54], [47,56],
  [-31,81], [-2,81], [15,94], [38,89],
].map(([x,z],i) => ({ x, z, id: 'crate_' + (i+1) }));

export const cachesInSnow = [
  [-26,16], [21,18], [4,35], [-45,38], [-20,60],
  [16,50], [40,56], [-29,90], [-14,85], [48,90],
].map(([x,z],i) => ({ x, z, kind: ['翻覆貨櫃','月台下','冰縫','雪堆後'][i%4] }));

export function activeCaches(seed: number) {
  const rng = createSeededRng(seed ^ 0x57ad);
  const all = cachesInSnow.map((_,i) => i);
  return Array.from({length:3}, () => all.splice(Math.floor(rng()*all.length),1)[0]);
}

export const coverSites = [
  [-37,8], [-21,24], [8,22], [33,16], [-49,28], [25,31],
  [-27,40], [-9,43], [29,57], [-36,64], [-23,68], [18,66],
  [48,68], [-48,82], [-18,95], [7,89], [29,83], [44,100],
  [2,103], [31,36],
].map(([x,z],i) => ({id:'rcover_'+i, x, z, w:i%2?2:3.6, h:1.9, d:i%2?3.6:2}));

export const creatures = [
  { x:-31, z:52 }, { x:24, z:57 }, { x:-2, z:89 },
  { x:-25, z:29 }, { x:20, z:32 }, { x:38, z:44 }, { x:4, z:68 },
];

export function obstacle(id: string, p: Point, w: number, d: number): BoxColliderXZ {
  return {id, minX:p.x-w/2, maxX:p.x+w/2, minZ:p.z-d/2, maxZ:p.z+d/2, blocksBullets:true};
}
export const buildings = landmarks.map((site,i) => {
  const [w,d] = {cargo:[8,4],stop:[10,2.8],tower:[3,3],hall:[8,5],nest:[6,5],office:[9,6]}[site.type];
  return obstacle('poi_'+i,site,w,d);
});

// Route around the first solid facade. A single blocked step can require two
// corners on the new wide warehouses. Keep the existing recovery for small props.
export function detour(from: Point & {radius:number}, to: Point) {
  let near = 1;
  let hit: BoxColliderXZ | undefined;
  // Keep clearance for the body, including when the target hugs a facade.
  for (const box of buildings) {
    const gap = (p:Point) => Math.max(box.minX-p.x,p.x-box.maxX,box.minZ-p.z,p.z-box.maxZ);
    const r = Math.max(0,Math.min(from.radius,gap(from),gap(to))-0.02);
    const b = {...box, minX:box.minX-r, maxX:box.maxX+r, minZ:box.minZ-r, maxZ:box.maxZ+r};
    const t = rayIntersectBoxXZ(from.x,from.z,to.x-from.x,to.z-from.z,b);
    if (t!==null && t<near) { near=t; hit=b; }
  }
  if (!hit) return;
  const pad=0.45;
  const corners = [hit.minX-pad,hit.maxX+pad].flatMap(x =>
    [hit!.minZ-pad,hit!.maxZ+pad].map(z=>({x,z})));
  const clear=(a:Point,b:Point)=>{
    const t=rayIntersectBoxXZ(a.x,a.z,b.x-a.x,b.z-a.z,hit!);
    return t===null||t>=1;
  };
  const length=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
  let best = Infinity;
  let waypoint: Point | undefined;
  for(const a of corners) {
    if(!clear(from,a) || length(from,a)<0.32) continue;
    for(const b of corners) {
      if(!clear(a,b)||!clear(b,to)) continue;
      const cost=length(from,a)+length(a,b)+length(b,to);
      if(cost<best) {best=cost; waypoint=a;}
    }
  }
  return waypoint;
}
