import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { cellAt, type WorldMap } from "../../src/game/world/world";
import { distance, fitsAt, inEnemyReach, moveThrough, pursuePlayer, walkingRoute } from "../../src/game/world/movement";
import { arrive, newProfile, type Profile } from "../../src/game/core/profile";
import { GameSession } from "../../src/game/core/session";
import { GameDatabase, SaveService } from "../../src/game/persistence";

function mapWithWall(): WorldMap {
  const map = {
    id: "motion",
    generator: "fixture",
    width: 8,
    height: 8,
    tiles: Array<number>(64).fill(0),
    entry: { x: 1, y: 1 },
    exit: { x: 6, y: 6 },
    landmarks: [],
    enemies: [],
  };
  for (let y = 0; y <= 4; y++) map.tiles[y * map.width + 3] = 1;
  return map;
}

it("sweeps the footprint up to a wall, slides along it and cannot cut a closed diagonal corner", () => {
  const map = mapWithWall();
  const start = { x: 1.25, y: 1.2 };
  const slide = moveThrough(map, start, { x: 6.4, y: 3.8 }).position;
  expect(slide.x).toBeCloseTo(2.3);
  expect(slide.y).toBeCloseTo(3.8);
  expect(fitsAt(map, slide)).toBe(true);
  map.tiles[4 * map.width + 2] = 1;
  const corner = moveThrough(map, start, { x: 10, y: 10 }).position;
  expect(corner.x).toBeLessThanOrEqual(2.3);
  expect(corner.y).toBeLessThanOrEqual(3.3);
  expect(fitsAt(map, corner)).toBe(true);
  expect(walkingRoute(map, start, { x: 3.1, y: 4.1 })).toBeUndefined();
});

it("walks directly to fractional clicks and routes its whole footprint around an obstruction", () => {
  const map = mapWithWall();
  const start = { x: 1.2, y: 1.1 };
  const open = { x: 1.75, y: 1.9 };
  const goal = { x: 5.35, y: 2.2 };
  expect(walkingRoute(map, start, open)).toEqual([open]);
  const route = walkingRoute(map, start, goal)!;
  expect(route.length).toBeGreaterThan(1);
  let position = start;
  for (const waypoint of route) {
    const move = moveThrough(map, position, waypoint);
    expect(move.blockedBy).toBeUndefined();
    position = move.position;
  }
  expect(position).toEqual(goal);
  const againstWall = walkingRoute(map, start, { x: 2.49, y: 2.1 })!.at(-1)!;
  expect(againstWall.x).toBeCloseTo(2.3);
  expect(fitsAt(map, againstWall)).toBe(true);
});

it("normalizes diagonal speed, stops on release, and resumes at the exact saved point", async () => {
  const profile = newProfile(
    {
      name: "Walker",
      race: 0,
      gender: 0,
      age: 17,
      talent: 0,
      body: 1,
      skin: 1,
      hair: 0,
      hairColor: 0,
      eyes: 0,
      eyeColor: 0,
      face: 0,
    },
    412,
  );
  arrive(profile, "lantern_rest");
  const start = profile.position;
  const db = new GameDatabase(`motion-${crypto.randomUUID()}`);
  const saves = new SaveService<Profile>(db);
  try {
    await saves.save({ id: "walker", name: "Walker", snapshot: profile }, 0, true);
    const session = new GameSession(saves);
    await session.initialize();
    const state = session.store.getState;
    const position = () => state().mapView!.position;
    const idle = () => vi.waitFor(() => expect(state().view.busy).toBe(false), { interval: 1 });
    session.holdDirection("KeyD", 1, 0);
    session.holdDirection("KeyS", 0, 1);
    session.tick(0.02);
    expect(distance(start, position())).toBeCloseTo(0.2);
    expect(position().x - start.x).toBeCloseTo(position().y - start.y);
    expect(cellAt(position())).toEqual(start);
    session.releaseDirection("KeyS");
    const diagonal = position();
    session.tick(0.02);
    expect(position().x - diagonal.x).toBeCloseTo(0.2);
    expect(position().y).toEqual(diagonal.y);
    session.releaseDirection("KeyD");
    await idle();
    const stopped = position();
    session.tick(0.025);
    expect(position()).toEqual(stopped);
    const restored = new GameSession(saves);
    await restored.initialize();
    expect(restored.store.getState().mapView!.position).toEqual(stopped);

    const click = { x: stopped.x + 0.08, y: stopped.y - 0.12 };
    session.actions.panel("character");
    session.actions.panel("inventory");
    session.actions.panel("skills");
    session.actions.panel("inventory");
    const openWindows = () => state().view.windows.map(({ id }) => id);
    expect(openWindows()).toEqual(["character", "skills", "inventory"]);
    expect(state().view.characterSheet).toBeDefined();
    session.travelTo(click);
    session.tick(0.03);
    await idle();
    expect(position()).toEqual(click);
    expect((await saves.load("walker"))!.snapshot.position).toEqual(click);

    expect(openWindows()).toEqual(["character", "skills", "inventory"]);
    session.actions.closePanel("skills");
    expect(openWindows()).toEqual(["character", "inventory"]);
    session.actions.panel();
    expect(state().view.panel).toBe("character");
    session.actions.closePanel("character");

    for (const interrupt of [() => session.pause(), () => session.actions.panel("inventory")]) {
      session.holdDirection("ArrowDown", 0, 1);
      session.tick(0.015);
      interrupt();
      await idle();
      const interrupted = position();
      session.actions.panel();
      session.tick(0.025);
      expect(position()).toEqual(interrupted);
      expect(state().view.error).toBe("");
    }
    session.holdDirection("KeyD", 1, 0);
    session.tick(0.01);
    const lastSaved = (await saves.load("walker"))!.snapshot.position;
    vi.spyOn(saves, "save").mockRejectedValueOnce(new Error("Checkpoint failed"));
    session.releaseDirection("KeyD");
    await idle();
    expect(state().view.error).toBe("Checkpoint failed");
    expect(position()).toEqual(lastSaved);
  } finally {
    await db.delete();
  }
});


it("pursues around walls and stops beside the player's fractional position", () => {
  const map = mapWithWall();
  const goal = { x: 4.8, y: 1.3 };
  map.enemies = [{ id: "wolf", name: "Wolf", sprite: "gray_wolf", speed: 1, x: 2, y: 1 }];
  let steps = 0;
  while (!inEnemyReach(map, map.enemies[0], goal) && steps < 30) {
    const previous = map.enemies[0];
    map.enemies = pursuePlayer(map, map.enemies, goal);
    expect(distance(previous, map.enemies[0])).toBe(1);
    expect(map.tiles[map.enemies[0].y * map.width + map.enemies[0].x]).toBe(0);
    steps++;
  }
  expect(inEnemyReach(map, map.enemies[0], goal)).toBe(true);
  expect(pursuePlayer(map, map.enemies, goal)).toBe(map.enemies);
});
