import { expect, it } from "vitest";
import { MapEntities } from "../../src/game/ecs/map-entities";
import { createDungeon } from "../../src/game/world/world";

it("keeps duplicate service landmarks individually selectable and resolves nearby ties in map order", () => {
  const map = createDungeon(42);
  const scene = new MapEntities(map);
  const racks = map.landmarks.filter((place) => place.id === "rack");
  for (const rack of racks) expect(scene.nearestLandmark(rack, 0)).toEqual(rack);
  expect(scene.nearestLandmark({ x: racks[0].x + 1, y: racks[0].y }, 1)).toEqual(racks[0]);
});

it("updates click targets when enemies move, disappear and respawn with the same ID", () => {
  const map = createDungeon(42);
  const scene = new MapEntities(map);
  const original = map.enemies[0];
  const moved = { ...original, x: original.x + 1 };
  scene.syncEnemies([moved]);
  expect(scene.enemyAt(original)).toBeUndefined();
  expect(scene.enemyAt(moved)).toBe(moved);
  expect(scene.enemyById(original.id)).toBe(moved);

  scene.syncEnemies([]);
  expect(scene.enemyAt(moved)).toBeUndefined();
  expect(scene.enemyById(original.id)).toBeUndefined();

  scene.syncEnemies([original]);
  expect(scene.enemyAt(original)).toBe(original);
  expect(scene.enemyById(original.id)).toBe(original);
});
