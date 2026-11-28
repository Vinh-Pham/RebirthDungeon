import Alea from "alea";
import { overlapsCell, occupied, type Point, type TownResident, type WorldMap } from "./world";

export const residentRoamSeconds = 0.8;

const roamRadius = 7;
const interiorFloor = 3;
const directions = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export interface ResidentActor {
  home: TownResident;
  resident: TownResident;
}

export function roamTownResidents(
  map: WorldMap,
  residents: readonly ResidentActor[],
  player: Point,
  seed: number,
  step: number,
) {
  const random = Alea(`town-residents:${map.id}:${seed}:${step}`);
  let moved = false;
  for (const actor of residents) {
    const { resident, home } = actor;
    if (random() < 0.45) continue;
    const candidates = directions
      .map(({ x, y }) => ({ x: resident.x + x, y: resident.y + y }))
      .filter(
        (point) =>
          distance(point, home) <= roamRadius &&
          !overlapsCell(player, point) &&
          !occupied(map, point) &&
          map.tiles[point.y * map.width + point.x] !== interiorFloor &&
          !residents.some((other) => distance(point, other.resident) === 0),
      );
    const next = candidates[Math.floor(random() * candidates.length)];
    if (next) {
      actor.resident = { ...resident, ...next };
      moved = true;
    }
  }
  return moved;
}
