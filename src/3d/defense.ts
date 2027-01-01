export type Breach = 'smoke' | 'relic' | 'storm';
type Point = { x: number; z: number };
type Slot = Point & { id: string; device: string };
export const doorPositions = [-9.5, 0.5];
export const breakerPos = { x: -8, z: -1.65 };
export const repairCost = 2;

export class TrainDefense {
  doors = doorPositions.map(x => ({ x, closed: false, hp: 100, heat: 22 }));
  triggered = new Set<Breach>();
  attackers: (Point & { hp: number; entry: number; cooldown: number })[] = [];
  damage = new Map<string, number>();
  breakerHp = 0;
  rip = 0;

  leaveStation() {
    this.triggered.clear();
    this.attackers.length = 0;
    this.breakerHp = 0;
    this.rip = 0;
  }

  breach(cause: Breach, trackZ: number) {
    if (this.triggered.has(cause)) return;
    this.triggered.add(cause);
    const rear = cause !== 'relic';
    const x = rear ? -18 : 5.6;
    this.attackers.push({ x, z: trackZ - 2.3, hp: 105, entry: 1.25, cooldown: 0 });
    if (this.triggered.size === 1) this.breakerHp = 210;
  }

  operate(i: number, salvage: number) {
    const door = this.doors[i];
    if (door.hp <= 0) {
      if (salvage < repairCost) return salvage;
      door.hp = 100;
      door.closed = true;
      return salvage - repairCost;
    }
    door.closed = !door.closed;
    return salvage;
  }

  // The middle car supplies both ends. A closed bulkhead cuts the supply line.
  isolated(x: number) {
    return this.doors.find(d => d.closed && (x < d.x) !== (-4.4 < d.x));
  }

  online(slot: Slot) {
    return !this.isolated(slot.x) && (this.damage.get(slot.id) ?? 0) < 100;
  }

  blocked(a: Point, b: Point, trackZ: number) {
    return this.doors.some(d => {
      if ((a.x < d.x) === (b.x < d.x)) return false;
      const z = a.z + (b.z - a.z) * (d.x - a.x) / (b.x - a.x);
      return d.closed || Math.abs(z - trackZ) > 0.96;
    });
  }

  hitBreaker(base: number, gland: boolean) {
    const amount = Math.round(base * (gland ? 3 : 0.35));
    this.breakerHp = Math.max(0, this.breakerHp - amount);
    return amount;
  }

  get leaking() {
    return this.attackers.some(a => a.hp > 0 && !this.isolated(a.x));
  }

  step(dt: number, trackZ: number, player: Point | null, slots: Slot[], sharedHeat: number) {
    for (const d of this.doors) d.heat = d.closed ? Math.max(0, d.heat - dt * 2) : sharedHeat;
    let bites = 0;
    let torn = false;
    if (this.breakerHp > 0) {
      this.rip += dt;
      if (this.rip >= 6) {
        this.rip -= 6;
        torn = true;
      }
    }
    for (const a of this.attackers) {
      if (a.hp <= 0) continue;
      a.cooldown = Math.max(0, a.cooldown - dt);
      if (a.entry > 0) {
        a.entry = Math.max(0, a.entry - dt);
        a.z = trackZ - 2.3 * a.entry / 1.25;
        continue;
      }
      const reachable = (p: Point) => !this.doors.some(d => d.closed && (p.x < d.x) !== (a.x < d.x));
      const victim = player && reachable(player) ? player : null;
      const slot = !victim && slots.find(s => s.device !== 'empty' && reachable(s) && (this.damage.get(s.id) ?? 0) < 100);
      const door = this.doors.find(d => d.closed &&
        !this.doors.some(other => other.closed && (other.x - d.x) * (other.x - a.x) < 0));
      const target = victim || slot || (door && { x: door.x + Math.sign(a.x - door.x) * 0.5, z: trackZ });
      if (!target) continue;
      const dx = target.x - a.x;
      const dz = target.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.45 || this.blocked(a, target, trackZ)) {
        // Stay in the aisle until level with the target's equipment bay.
        const lateral = Math.abs(dx) > 1 || this.blocked(a, target, trackZ) ? trackZ - a.z : dz;
        const k = Math.min(1, dt * 2.25 / Math.max(0.01, Math.hypot(dx, lateral)));
        const next = { x: a.x + dx * k, z: a.z + lateral * k };
        if (!this.blocked(a, next, trackZ)) a.x = next.x;
        a.z = next.z;
      } else if (!a.cooldown) {
        a.cooldown = 1.25;
        if (victim) bites++;
        else if (slot) this.damage.set(slot.id, Math.min(100, (this.damage.get(slot.id) ?? 0) + 10));
        else if (door) {
          door.hp = Math.max(0, door.hp - 20);
          if (!door.hp) door.closed = false;
        }
      }
    }
    return { bites, torn };
  }
}
