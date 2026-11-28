import { World, type With } from "miniplex";
import { distance } from "../world/movement";
import { roamTownResidents, type ResidentActor } from "../world/town-residents";
import type { Landmark, MapEnemy, Point, TownResident, WorldMap } from "../world/world";

interface MapEntity extends Partial<ResidentActor> {
  landmark?: Landmark;
  enemy?: MapEnemy;
}

export class MapEntities {
  private readonly world = new World<MapEntity>();
  private readonly landmarks = this.world.with("landmark").connect();
  private readonly enemies = this.world.with("enemy").connect();
  private readonly residents = this.world.with("home", "resident").connect();

  private enemiesById = new Map<string, With<MapEntity, "enemy">>();
  residentPositions: readonly TownResident[];

  constructor(map: WorldMap) {
    for (const landmark of map.landmarks) this.world.add({ landmark });
    for (const home of map.residentSpawns ?? []) this.world.add({ home, resident: home });
    this.residentPositions = this.residents.entities.map(({ resident }) => resident);
    this.syncEnemies(map.enemies);
  }

  syncEnemies(enemies: readonly MapEnemy[]) {
    const previous = this.enemiesById;
    const current = new Map<string, With<MapEntity, "enemy">>();
    for (const enemy of enemies) {
      const entity = previous.get(enemy.id) ?? { enemy };
      if (previous.delete(enemy.id)) entity.enemy = enemy;
      else this.world.add(entity);
      current.set(enemy.id, entity);
    }
    for (const removed of previous.values()) this.world.remove(removed);
    this.enemiesById = current;
  }

  nearestLandmark(position: Point, radius: number) {
    let nearest: Landmark | undefined;
    let best = Infinity;
    for (const { landmark } of this.landmarks.entities) {
      const range = distance(landmark, position);
      if (range <= radius && range < best) {
        nearest = landmark;
        best = range;
      }
    }
    return nearest;
  }

  enemyAt(cell: Point) {
    return this.enemies.entities.find(({ enemy }) => enemy.x === cell.x && enemy.y === cell.y)?.enemy;
  }

  enemyById(id: string) {
    return this.enemiesById.get(id)?.enemy;
  }

  roamResidents(map: WorldMap, player: Point, seed: number, step: number) {
    const residents = this.residents.entities;
    if (!roamTownResidents(map, residents, player, seed, step)) return false;
    this.residentPositions = residents.map(({ resident }) => resident);
    return true;
  }
}
