import * as THREE from 'three';
import type { BuiltSnowTrainWorld } from './sceneBuilder.ts';
import { breakerPos, doorPositions, type TrainDefense } from './defense.ts';

export function buildDefenseView(world: BuiltSnowTrainWorld) {
  const indoor = world.trainInteriorGroup;
  const floor = world.interiorBounds.floorY;
  const armor = new THREE.MeshStandardMaterial({ color: 0x24364c, metalness: 0.5 });
  const frost = new THREE.MeshStandardMaterial({ color: 0x78bde8, emissive: 0x1155aa });
  const hot = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.32, 0.03) });
  const ivory = new THREE.MeshBasicMaterial({ color: 0xffedc6 });
  const box = new THREE.BoxGeometry();
  const shell = new THREE.IcosahedronGeometry(1, 0);
  const spike = new THREE.ConeGeometry(1, 1, 5);
  function part(parent: THREE.Group, shape: THREE.BufferGeometry, mat: THREE.Material,
    x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new THREE.Mesh(shape, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }

  const doors = doorPositions.map(x => {
    const gate = new THREE.Group();
    gate.position.set(x, floor, world.trackZ);
    indoor.add(gate);
    part(gate, box, armor, 0, 1.5, 0, 0.32, 3, 2.4);
    for (const y of [0.25, 1.5, 2.75]) part(gate, box, hot, 0, y, 0, 0.36, 0.09, 2.4);
    return gate;
  });

  // Armoured six-legged ice beasts with a split jaw surrounding the gland.
  function beast(parent: THREE.Group) {
    const group = new THREE.Group();
    parent.add(group);
    part(group, shell, armor, 0, 0.84, -0.15, 0.81, 0.7, 1.1);
    for (const side of [-1, 1]) {
      for (let j = -1; j <= 1; j++) {
        part(group, spike, frost, side * 0.72, 0.48, j * 0.66, 0.25, 1.24, 0.25).rotation.z = side * 2.64;
        part(group, spike, frost, side * 0.35, 1.44, j * 0.56 - 0.25, 0.27, 0.95, 0.32).rotation.x = -0.58;
      }
      part(group, shell, armor, side * 0.47, 0.95, 0.86, 0.26, 0.42, 0.62);
      part(group, spike, ivory, side * 0.44, 0.96, 1.39, 0.15, 0.63, 0.15).rotation.z = side * 0.42;
      part(group, box, hot, side * 0.35, 1.35, 0.75, 0.28, 0.1, 0.24);
    }
    const gland = part(group, shell, hot, 0, 0.99, 1.13, 0.36, 0.37, 0.37);
    group.visible = false;
    return { group, gland };
  }
  const breaker = beast(world.trainExteriorGroup);
  breaker.group.position.set(breakerPos.x, 0.32, breakerPos.z);
  breaker.group.scale.setScalar(1.35);
  const breaches = [-18, 5.6].map(x => {
    const hole = new THREE.Group();
    hole.position.set(x, floor + 1.25, world.trackZ - 2.72);
    indoor.add(hole);
    part(hole, shell, armor, 0, 0, 0, 1.32, 1.32, 0.22);
    for (let i = 0; i < 9; i++) {
      const angle = i * Math.PI * 2 / 9;
      part(hole, spike, frost, Math.sin(angle), Math.cos(angle), 0.22, 0.3, 0.94, 0.2).rotation.z = -angle + 0.45;
    }
    return hole;
  });
  const beasts = Array.from({ length: 3 }, () => beast(indoor));
  const rackDamage = world.interiorSlots.map(s =>
    part(indoor, box, hot, s.x, floor + 2.25, s.z, 1, 0.14, 0.14));
  const markerGeo = new THREE.OctahedronGeometry(0.34);
  const markerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 1.9, 1.35) });
  return {
    breaker,
    beasts,
    marker: () => new THREE.Mesh(markerGeo, markerMat),
    update(defense: TrainDefense, time: number, player: THREE.Vector3 | null) {
      doors.forEach((gate, i) => gate.visible = defense.doors[i].closed);
      breaches[0].visible = defense.triggered.has('storm') || defense.triggered.has('smoke');
      breaches[1].visible = defense.triggered.has('relic');
      breaker.group.visible = defense.breakerHp > 0;
      breaker.group.rotation.x = -0.24 + Math.sin(time * 5) * 0.13;
      breaker.gland.scale.setScalar(0.38 + Math.sin(time * 7) * 0.06);
      beasts.forEach(({ group }, i) => {
        const a = defense.attackers[i];
        group.visible = !!a && a.hp > 0;
        if (!group.visible) return;
        group.position.set(a.x, floor + 0.08 * Math.sin(time * 10), a.z);
        group.rotation.y = a.entry ? 0 : player ? Math.atan2(player.x - a.x, player.z - a.z) : Math.sign(-4 - a.x) * Math.PI / 2;
      });
      rackDamage.forEach((bar, i) => {
        const slot = world.interiorSlots[i];
        const damage = defense.damage.get(slot.id) ?? 0;
        bar.visible = damage > 0 || !!defense.isolated(slot.x);
        bar.material = damage ? hot : frost;
        bar.scale.x = damage ? 2 * damage / 100 : 2;
      });
    },
  };
}
