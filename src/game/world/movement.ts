import {
  cellAt,
  walkable,
  overlapsCell,
  playerRadius,
  findPath,
  occupied,
  type MapEnemy,
  type Point,
  type WorldMap,
} from "./world";

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const extent = 0.5 + playerRadius;
const epsilon = 1e-9;

export function fitsAt(map: WorldMap, point: Point, blocked = occupied) {
  if (point.x < -0.5 || point.y < -0.5 || point.x >= map.width - 0.5 || point.y >= map.height - 0.5) return false;
  for (let y = Math.ceil(point.y - extent); y <= point.y + extent; y++)
    for (let x = Math.ceil(point.x - extent); x <= point.x + extent; x++)
      if (overlapsCell(point, { x, y }) && blocked(map, { x, y })) return false;
  return true;
}

export function pointToward(from: Point, to: Point, limit: number) {
  const length = distance(from, to);
  if (length <= limit) return to;
  return { x: from.x + ((to.x - from.x) * limit) / length, y: from.y + ((to.y - from.y) * limit) / length };
}

function axisTimes(start: number, delta: number, cell: number) {
  if (!delta) return Math.abs(start - cell) < extent - epsilon ? [-Infinity, Infinity] : undefined;
  const a = (cell - extent - start) / delta;
  const b = (cell + extent - start) / delta;
  return delta > 0 ? [a, b] : [b, a];
}

// Sweep the player's footprint against solid cells. Tangential movement along a face is free.
function firstHit(map: WorldMap, from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let hit: { time: number; xFace: boolean; yFace: boolean; cell: Point } | undefined;
  for (let y = Math.ceil(Math.min(from.y, to.y) - extent); y <= Math.max(from.y, to.y) + extent; y++) {
    const ty = axisTimes(from.y, dy, y);
    if (!ty) continue;
    for (let x = Math.ceil(Math.min(from.x, to.x) - extent); x <= Math.max(from.x, to.x) + extent; x++) {
      const tx = axisTimes(from.x, dx, x);
      if (!tx) continue;
      const enter = Math.max(tx[0], ty[0]);
      const leave = Math.min(tx[1], ty[1]);
      // Legacy entry points can start inside a landmark. They must be able to walk out.
      if (enter < -epsilon || enter >= 1 - epsilon || leave <= Math.max(0, enter) + epsilon) continue;
      if ((hit && enter > hit.time + epsilon) || !occupied(map, { x, y })) continue;
      const xFace = tx[0] >= enter - epsilon;
      const yFace = ty[0] >= enter - epsilon;
      if (hit && Math.abs(enter - hit.time) < epsilon) {
        hit.xFace ||= xFace;
        hit.yFace ||= yFace;
      } else hit = { time: Math.max(0, enter), xFace, yFace, cell: { x, y } };
    }
  }
  return hit;
}

export function moveThrough(map: WorldMap, from: Point, to: Point) {
  const hit = firstHit(map, from, to);
  if (!hit) return { position: to };
  const contact = {
    x: from.x + (to.x - from.x) * hit.time,
    y: from.y + (to.y - from.y) * hit.time,
  };
  const slide = { x: hit.xFace ? contact.x : to.x, y: hit.yFace ? contact.y : to.y };
  const second = firstHit(map, contact, slide);
  const position = second
    ? { x: contact.x + (slide.x - contact.x) * second.time, y: contact.y + (slide.y - contact.y) * second.time }
    : slide;
  return { position, blockedBy: hit.cell, slideBlockedBy: second?.cell };
}

export function walkingRoute(map: WorldMap, from: Point, target: Point): Point[] | undefined {
  const goal = cellAt(target);
  if (occupied(map, goal)) return;
  // A click against a wall should stop as close to the pointer as the footprint allows.
  const end = fitsAt(map, target) ? target : moveThrough(map, goal, target).position;
  if (!firstHit(map, from, end)) return distance(from, end) < epsilon ? [] : [end];
  const start = cellAt(from);
  const grid = findPath(map, start, goal);
  if (!grid.length && distance(start, goal)) return;
  const waypoints = [start, ...grid, end];
  const route: Point[] = [];
  let anchor = from;
  for (let i = 0; i < waypoints.length; i++) {
    if (!firstHit(map, anchor, waypoints[i])) continue;
    if (!i || distance(anchor, waypoints[i - 1]) < epsilon) return;
    anchor = waypoints[i - 1];
    route.push(anchor);
    if (firstHit(map, anchor, waypoints[i])) return;
  }
  route.push(end);
  return route;
}

// Enemies stand on whole tiles. A melee strike can cross one shared tile edge,
// including when the player's footprint straddles that edge.
export function inEnemyReach(map: WorldMap, enemy: Point, player: Point) {
  if (overlapsCell(player, enemy)) return true;
  return [
    { x: enemy.x + 1, y: enemy.y },
    { x: enemy.x - 1, y: enemy.y },
    { x: enemy.x, y: enemy.y + 1 },
    { x: enemy.x, y: enemy.y - 1 },
  ].some((tile) => overlapsCell(player, tile) && walkable(map, tile.x, tile.y));
}

export function pursuePlayer(map: WorldMap, participants: readonly MapEnemy[], player: Point) {
  let enemies = map.enemies;
  const goal = cellAt(player);
  for (const enemy of participants) {
    if (inEnemyReach(map, enemy, player)) continue;
    const live = { ...map, enemies };
    const next = findPath(live, enemy, goal)[0];
    if (!next || overlapsCell(player, next) || occupied(live, next)) continue;
    if (enemies === map.enemies) enemies = enemies.slice();
    enemies[enemies.indexOf(enemy)] = { ...enemy, ...next };
  }
  return enemies;
}
