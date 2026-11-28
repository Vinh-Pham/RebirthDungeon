import type { CombatCommand } from "./contracts";

export const combatCommands = {
  attack: ["Normal Attack", "Strikes one enemy and interrupts Smash.", "frames/skill_attack.png"],
  defend: [
    "Defend",
    "Guards against the next Normal Attack and restores stamina. Move at half speed while loaded. Smash breaks your guard.",
    "frames/skill_defense.png",
  ],
  smash: [
    "Smash",
    "Breaks Defend and bypasses its damage reduction. Normal Attack interrupts it.",
    "frames/skill_smash.png",
  ],
  counterattack: [
    "Counterattack",
    "Stand still and strike back when an enemy attacks. Cancel to move before it triggers.",
    "frames/skill_counterattack.png",
  ],
  windmill: [
    "Windmill",
    "Sweeps in a circle, striking every living enemy in the encounter.",
    "frames/skill_windmill_sweep.png",
  ],
} satisfies Record<Exclude<CombatCommand, "tonic">, [string, string, string]>;
