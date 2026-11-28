import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { GameSession } from "../../src/game/core/session";
import { arrive, newProfile, type Profile } from "../../src/game/core/profile";
import { GameDatabase, SaveService } from "../../src/game/persistence";

it("saves debug grants to the active character and rolls back grants that do not fit", async () => {
  const db = new GameDatabase(`debug-menu-${crypto.randomUUID()}`);
  const saves = new SaveService<Profile>(db);
  const session = new GameSession(saves);
  const run = session.runDebugCommand!;
  const character = newProfile(
    {
      name: "Debug traveler",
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
    7,
  );
  arrive(character, "lantern_rest");
  try {
    await expect(run({ type: "supplies", resource: "gold", quantity: 1 })).rejects.toThrow("Enter the world");
    await saves.save({ id: "traveler", name: character.form.name, snapshot: character }, 0, true);
    await session.initialize();
    await run({ type: "supplies", resource: "gold", quantity: 1010 });
    await run({ type: "supplies", resource: "tonics", quantity: 4 });
    await run({ type: "supplies", resource: "ap", quantity: 20 });
    await run({ type: "equip", id: "riveted_jack" });
    await run({ type: "equip", id: "riveted_jack" });
    await run({ type: "skill", id: "windmill", rank: "9" });
    const before = await saves.load("traveler");
    await expect(run({ type: "supplies", resource: "gold", quantity: 999999 })).rejects.toThrow("no room");
    await expect(run({ type: "skill", id: "windmill", rank: "invalid" })).rejects.toThrow("valid rank");
    expect(await saves.load("traveler")).toEqual(before);
    expect(before?.snapshot.gold).toBe(character.gold + 1010);
    expect(before?.snapshot.ap).toBe(character.ap + 20);
    const resumed = new GameSession(saves);
    await resumed.initialize();
    const { inventory, skills } = resumed.store.getState().view;
    expect(inventory.tonics).toBe(character.tonics + 4);
    expect(inventory.equipment.armor?.id).toBe("riveted_jack");
    expect(
      inventory.items
        .filter((item) => item.id.startsWith("stack-gold-"))
        .reduce((sum, item) => sum + (item.amount ?? 1), 0),
    ).toBe(before?.snapshot.gold);
    expect(skills).toContainEqual(expect.objectContaining({ id: "windmill", rank: "9" }));
    expect(skills.some(({ id }) => id === "light_armor_mastery")).toBe(true);
  } finally {
    await db.delete();
  }
});
