import { rankData, skillCatalog } from "../game/content/skills";
import { starterItems, swordItems, type Profile } from "../game/core/profile";
import { equipOptionsFor, shopInventoryItem, shopItems } from "../game/core/services";
import { equipItem } from "../game/systems/inventory";

export const supplyNames = {
  gold: "Gold",
  tonics: "Healing Tonics",
  ap: "Ability Points",
} as const;

export type DebugCommand =
  | { type: "supplies"; resource: keyof typeof supplyNames; quantity: number }
  | { type: "equip"; id: string }
  | { type: "skill"; id: string; rank: string };

export const equipmentCatalog = new Map(
  [...swordItems, ...shopItems.filter((item) => item.slot).map(shopInventoryItem), ...Object.values(starterItems)].map(
    (item) => [item.id, item] as const,
  ),
);

export function applyDebugCommand(profile: Profile, command: DebugCommand): string {
  switch (command.type) {
    case "supplies": {
      const { resource, quantity } = command;
      if (!Object.hasOwn(supplyNames, resource) || !Number.isSafeInteger(quantity) || quantity <= 0)
        throw new Error("Enter a positive whole quantity.");
      const total = profile[resource] + quantity;
      if (!Number.isSafeInteger(total)) throw new Error("That quantity is too large.");
      profile[resource] = total;
      return `Added ${quantity.toLocaleString()} ${supplyNames[resource]}. Total: ${total.toLocaleString()}.`;
    }
    case "equip": {
      if (profile.battle) throw new Error("Change equipment between encounters.");
      const template = equipmentCatalog.get(command.id);
      if (!template) throw new Error("Choose an item from the equipment catalog.");
      const owned = profile.inventory.items.find((item) => item.id === template.id);
      if (!owned) profile.inventory.items.push({ ...template });
      if (!owned?.equipped && !equipItem(profile.inventory, template.id, equipOptionsFor(template)))
        throw new Error("Make room in your bag for the equipment being replaced.");
      return `Equipped ${template.name}.`;
    }
    case "skill": {
      if (profile.battle) throw new Error("Change skill ranks between encounters.");
      if (!rankData(command.id, command.rank)) throw new Error("Choose a valid rank for this skill.");
      if (profile.skills[command.id]?.rank !== command.rank)
        profile.skills[command.id] = { rank: command.rank, training: {} };
      return `${skillCatalog[command.id].name} is now rank ${command.rank}.`;
    }
  }
}
