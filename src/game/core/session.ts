import Alea from "alea";
import { throttle } from "@tanstack/pacer";
import type { DebugCommand } from "../../dev/commands";
import { addPouch, pouchKind, pouches, syncStacks } from "./stacks";
import { createStore } from "zustand/vanilla";
import { skillSlotKeys } from "../../app/contracts";
import type {
  ActionOption,
  CharacterForm,
  CombatCommand,
  GameActions,
  GameView,
  InventoryItem,
  Panel,
  Point,
  Screen,
} from "../../app/contracts";
import { dungeonEnemies, isWolfKind, wolves } from "../content/enemies";
import { ageInterval } from "../content/character-aging";
import { characterRaces, characterTalents } from "../content/character-growth";
import swords from "../content/data/swords.json";
import { levelForXp, maxExperience, maxLevel, xpProgress } from "../content/level-experience";
import { deriveStats, movementSpeed, resourceRegen } from "./stats";
import {
  advanceDialogue,
  chooseDialogue,
  createDialogue,
  restoreDialogue,
  saveDialogue,
  type DialogueView,
} from "../content/ink";
import { rankData, rankUp, recordTraining, skillCatalog, skillCommands } from "../content/skills";
import { SaveService, type SaveRecord } from "../persistence";
import {
  Combat,
  skillCooldownSeconds,
  skillStaminaCost,
  tonicHealing,
  type CombatAction,
  type CombatEvent,
  type LoadableSkill,
  type SkillCooldowns,
} from "../systems/combat";
import { craft, transferGold } from "../systems/economy";
import {
  addItem,
  equipItem,
  equipmentSlot,
  equipmentSlots,
  compatibleSlots,
  moveItem,
  removeItem,
  type InventoryItem as StoredInventoryItem,
} from "../systems/inventory";
import {
  advanceWorldActors,
  cellAt,
  createEntities,
  createTown,
  doorBlocked,
  findPath,
  lightCells,
  occupied,
  openDungeonGates,
  roomAt,
  THRESHOLD_ROOM_COUNT,
  visibleCells,
  walkable,
  type Door,
  type Landmark,
  type MapEnemy,
  type TownResident,
  type WorldMap,
} from "../world/world";
import { distance, fitsAt, inEnemyReach, pursuePlayer, moveThrough, pointToward, walkingRoute } from "../world/movement";
import { legacyDoorBlocked } from "../world/legacy-threshold";
import { residentRoamSeconds, roamTownResidents } from "../world/town-residents";
import { roamTownWolves, spawnTownWolves, wolfRespawnMs, wolfRoamSeconds } from "../world/town-wolves";
import {
  arrive,
  canLeaveForSpindleHollow,
  emptySkillSlots,
  mapKey,
  maxDurability,
  maxHealth,
  migrateExperience,
  newProfile,
  restoreCombat,
  starterItems,
  swordItems,
  townNames,
  thresholdCleared,
  validForm,
  validateProfile,
  type LogCategory,
  type Material,
  type Profile,
  type SavedProfile,
  type Town,
} from "./profile";
import {
  describeService,
  equipOptionsFor,
  shopInventoryItem,
  isOneHandedSword,
  isShieldItem,
  isSwordItem,
  itemArmorClass,
  itemWeaponDefinition,
  option,
  serviceOptions,
  serviceStory,
  shopItems,
  type ServiceId,
} from "./services";

const bindings = {
  up: "w",
  down: "s",
  left: "a",
  right: "d",
  interact: "e",
  character: "c",
  inventory: "i",
  skills: "k",
  journal: "q",
  gates: "g",
};
const defaultBindings = { ...bindings, log: "l" };
const schoolTeachableSkills = ["windmill", "counterattack"] as const;
type SchoolTeachableSkill = (typeof schoolTeachableSkills)[number];

const reservedKey = (key: string) => /^(?:[0-9]|f[1-4]|arrow(?:up|down|left|right)|escape|tab|enter| )$/.test(key);

function restoreBindings(saved: Record<string, string> = {}) {
  const restored = Object.fromEntries(
    Object.entries(bindings).map(([id, fallback]) => {
      const key = saved[id]?.toLowerCase();
      return [id, key && !reservedKey(key) ? key : fallback];
    }),
  );
  // Restoring a now-reserved binding can collide with another customized key.
  const worldBindings = new Set(Object.values(restored)).size === Object.keys(bindings).length ? restored : bindings;
  const used = new Set(Object.values(worldBindings));
  const log = [saved.log?.toLowerCase(), defaultBindings.log, ..."abcdefghijklmnopqrstuvwxyz"].find(
    (key) => key && !reservedKey(key) && !used.has(key),
  );
  return { ...worldBindings, log: log ?? defaultBindings.log };
}
const defaultSettings: GameView["settings"] = {
  reducedMotion: false,
  showLogTimestamps: true,
  bindings: defaultBindings,
};
const emptyDetails = { title: "", body: "", options: [] as ActionOption[] };
const emptyInventory: GameView["inventory"] = {
  width: 8,
  height: 7,
  items: [],
  equipment: {},
  tonics: 0,
  quickSlots: [],
};

function activeCooldowns(source: SkillCooldowns): SkillCooldowns {
  const result: SkillCooldowns = {};
  for (const [action, remaining] of Object.entries(source) as [CombatAction, number | undefined][]) {
    if (remaining !== undefined && Number.isFinite(remaining) && remaining > 1e-10) {
      result[action] = remaining;
    }
  }
  return result;
}
const maxLife = (p: Profile) => maxHealth(p.form, p.level, p.skills, p.age);
const healableLife = (p: Profile) => Math.max(0, maxLife(p) - (p.wounds ?? 0));
const walkSpeed = (p: Profile) => 10 * movementSpeed(p.form.race);
const link = (a: number, b: number) => [a, b].sort((x, y) => x - y).join(":");

function roomEnemies(p: Profile, room = p.room) {
  const enemies = p.map?.enemies ?? [];
  return p.thresholdVersion === 3 ? enemies.filter((enemy) => enemy.room === room) : enemies;
}

function encounterEnemies(p: Profile) {
  return p.wolfOpponent ? (p.map?.enemies ?? []).filter((enemy) => enemy.id === p.wolfOpponent) : roomEnemies(p);
}

function rememberThresholdVisibility(p: Profile) {
  if (p.location !== "threshold" || !p.map) return;
  const id = mapKey(p);
  p.explored[id] = [...new Set([...(p.explored[id] ?? []), ...visibleCells(p.map, cellAt(p.position))])];
}
const itemName = (id: string) => id.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const lootIcons: Partial<Record<string, string>> = {
  gold: "frames/gold.png",
  cobweb: "frames/cobweb.png",
  tonic: "items/consumables/hp-30-potion.png",
  cloth: "frames/loot_cloth.png",
  fish: "frames/loot_fish.png",
  fiber: "frames/loot_fiber.png",
};
function inventoryFrame({ id }: StoredInventoryItem) {
  if (id.startsWith("stack-gold-")) return "gold";
  if (id.startsWith("stack-cobweb-")) return "cobweb";
  if (id === "riveted_jack") return "item_full_leather_armor_set";
  const sword = swords.find((entry) => entry.id === id);
  if (sword) return `sword_atlas_${sword.sprite}`;
  if (shopItems.some((entry) => entry.id === id)) return `item_${id}`;
  return pouchKind(id);
}

function itemDetails(item: StoredInventoryItem) {
  const sword = swords.find((entry) => entry.id === item.id);
  const shop = shopItems.find((entry) => entry.id === item.id);
  const weapon = itemWeaponDefinition(item);
  const pouch = pouchKind(item.id);
  const slot = equipmentSlot(item);
  let description = sword?.description;
  if (!description) {
    if (pouch) description = "Loose gold fills this pouch before taking up bag space.";
    else if (item.id.startsWith("stack-gold-")) description = "Currency accepted by dungeon merchants and banks.";
    else if (item.id.startsWith("stack-cobweb-")) description = "A tangle of silk gathered from dungeon spiders.";
    else if (item.id === "riveted_jack") description = "A light jacket reinforced with rivets.";
    else if (weapon) description = `A ${weapon.hands === 2 ? "two" : "one"}-handed ${weapon.weapon_type ?? "weapon"}.`;
    else if (item.slot === "accessory") description = "Fits either accessory slot.";
    else if (slot) description = `Worn in the ${equipmentSlots[slot].toLowerCase()} slot.`;
    else if (item.id === "altar_of_restoration") description = "A portable altar sold by the blacksmith.";
    else description = shop ? "Ammunition stocked by the blacksmith." : "Carried in your satchel.";
  }
  const itemStats: string[] = [];
  if (weapon?.damage_min !== undefined && weapon.damage_max !== undefined)
    itemStats.push(`Damage ${weapon.damage_min}~${weapon.damage_max}`, `Hands ${weapon.hands}`);
  if (shop?.armor_class) itemStats.push(`Armor class ${shop.armor_class}`);
  for (const [label, value] of [
    ["Defense", item.id === "riveted_jack" ? 2 : shop?.defense],
    ["Protection", shop?.protection],
    ["Magic defense", shop?.magic_defense],
    ["Magic protection", shop?.magic_protection],
    ["Bonus damage", shop?.bonus_damage],
  ] as const) {
    if (value) itemStats.push(`${label} +${value}`);
  }
  if (item.durability !== undefined)
    itemStats.push(`Durability ${item.durability} / ${shop?.max_durability ?? maxDurability(item)}`);
  if (pouch) itemStats.push(`Gold ${item.quantity - 1} / ${pouches[pouch].capacity}`);
  else if (item.stackLimit > 1) itemStats.push(`Quantity ${item.quantity} / ${item.stackLimit}`);
  itemStats.push(`Bag size ${item.width} × ${item.height}`);
  return { description, itemStats };
}

function inventoryView(profile: Profile): GameView["inventory"] {
  const { width, height } = profile.inventory;
  const items: InventoryItem[] = [];
  const equipment: GameView["inventory"]["equipment"] = {};
  for (const item of profile.inventory.items) {
    const slot = equipmentSlot(item);
    const projected = {
      ...item,
      ...itemDetails(item),
      compatibleSlots: compatibleSlots(item, isOneHandedSword(item)),
      amount: pouchKind(item.id) ? item.quantity - 1 : item.quantity,
      texture: inventoryFrame(item),
      equipmentSlot: slot,
      canOffHand: isOneHandedSword(item),
    };
    if (!item.equipped) items.push(projected);
    else if (slot) equipment[slot] = projected;
  }
  return {
    width,
    height,
    items,
    equipment,
    tonics: profile.tonics,
    quickSlots: profile.quickSlots.map((slot) => slot === "tonic"),
  };
}

const gateOptions = (p: Profile) =>
  p.gates.filter((town) => town !== p.location).map((town) => option(`travel:${town}`, `Travel to ${townNames[town]}`));

export interface MapView {
  /** Direction from the attacker to the target of the latest committed sword swing. */
  swordSwing?: Point;
  map: WorldMap;
  position: Point;
  appearance: CharacterForm;
  visible?: Set<string>;
  explored?: string[];
  lighting?: Map<string, number[]>;
}
interface State {
  view: GameView;
  mapView?: MapView;
  townResidents: readonly TownResident[];
}
type Update = (profile: Profile) => void;
const noTownResidents: readonly TownResident[] = [];

export class GameSession {
  readonly store = createStore<State>(() => ({
    townResidents: noTownResidents,
    view: {
      screen: "title",
      windows: [],
      busy: true,
      error: "",
      characters: [],
      location: "",
      locationDetail: "",
      log: [],
      arrival: { text: "", options: [] },
      details: emptyDetails,
      loot: [],
      inventory: emptyInventory,
      skillSlots: Array(10).fill(null),
      skills: [],
      skillCooldowns: {},
      availableSkills: [],
      settings: defaultSettings,
    },
  }));
  private profile?: SaveRecord<Profile>;
  private records: SaveRecord<Profile>[] = [];
  private screen: Screen = "title";
  private panels: Panel[] = [];
  private get panel() { return this.panels.at(-1); }
  private service?: Landmark;
  private serviceMode: "options" | "shop" | "study" = "options";
  private dialogueView?: DialogueView;
  private combat?: Combat;
  private loadedSkill: LoadableSkill | null = null;
  private pendingSkillCancel?: { characterId: string; skill: LoadableSkill };
  private skillCooldowns: SkillCooldowns = {};
  private heldDirections = new Map<string, Point>();
  private unsampledKeys = new Set<string>();
  private tapDirection?: Point;
  private walkingPosition?: Point;
  private checkpointElapsed = 0;
  private route: Point[] = [];
  private routeTarget?: Landmark | MapEnemy;

  private recoveryElapsed = 0;
  private recoveryCredit = { hp: 0, mp: 0, stamina: 0 };
  private pursuitElapsed = 0;
  private wildlifeTime = 0;
  private wildlifeStep = 0;
  private residentTime = 0;
  private residentStep = 0;
  private townResidents = noTownResidents;
  private mapView?: MapView;
  private readonly pendingSwordSwings = new WeakMap<Profile, Point>();
  private swordSwing?: Point;
  private indexedMap?: WorldMap;
  private entities?: ReturnType<typeof createEntities>;
  private settings = structuredClone(defaultSettings);
  private busy = false;
  private error = "";

  constructor(
    private readonly saves = new SaveService<Profile>(),
    private readonly now = Date.now,
  ) {}

  private get currentProfile() {
    const saved = this.profile?.snapshot;
    return saved && this.walkingPosition ? { ...saved, position: this.walkingPosition } : saved;
  }

  async initialize() {
    await this.perform(async () => {
      const [records, settings, active] = await Promise.all([
        this.saves.list(),
        this.saves.getSetting("preferences", defaultSettings),
        this.saves.getSetting<string | null>("active", null),
      ]);
      this.records = records.filter((entry) => validateProfile(entry.snapshot));
      this.settings = {
        reducedMotion: settings.reducedMotion ?? defaultSettings.reducedMotion,
        showLogTimestamps: settings.showLogTimestamps ?? defaultSettings.showLogTimestamps,
        bindings: restoreBindings(settings.bindings),
      };
      const record = this.records.find((entry) => entry.id === active);
      if (record) await this.openCharacter(record);
    });
  }

  private async perform(operation: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    this.publish();
    try {
      await operation();
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.clearMovement();
      this.walkingPosition = undefined;
      this.mapView = undefined;
      this.combat = this.profile?.snapshot.battle ? restoreCombat(this.profile.snapshot.battle) : undefined;
      this.loadedSkill = this.combat?.loadedSkill ?? null;
      if (this.combat) this.skillCooldowns = activeCooldowns(this.combat.cooldowns);
    } finally {
      this.busy = false;
      const cancel = this.pendingSkillCancel;
      this.pendingSkillCancel = undefined;
      if (
        cancel && this.screen === "world" &&
        cancel.characterId === this.profile?.id && cancel.skill === this.loadedSkill
      ) {
        this.actions.cancelLoadedSkill();
      } else this.publish();
    }
  }

  private adopt(record: SaveRecord<Profile>, reopen = false) {
    if (record.snapshot.location === "threshold" && record.snapshot.room === 1) {
      const entrance = record.snapshot.map?.landmarks.find((place) => place.id === "return");
      if (entrance) entrance.name = "Dungeon Entrance";
    }
    const map = record.snapshot.map;
    const previousMap = this.profile?.snapshot.map;
    if (reopen || map?.id !== previousMap?.id || map?.generator !== previousMap?.generator) {
      this.clearMovement();
      this.swordSwing = undefined;
      this.townResidents = map?.residentSpawns ?? noTownResidents;
      this.residentTime = 0;
      this.residentStep = 0;
    }
    this.profile = record;
    this.walkingPosition = undefined;
    this.checkpointElapsed = 0;
    if (reopen) {
      this.screen = record.snapshot.location === "arrival" ? "arrival" : "world";
      this.pursuitElapsed = 0;
      this.wildlifeTime = 0;
      this.wildlifeStep = 0;
      this.recoveryElapsed = 0;
      this.recoveryCredit = { hp: 0, mp: 0, stamina: 0 };
      this.clearMovement();
    }
    this.combat = record.snapshot.battle ? restoreCombat(record.snapshot.battle) : undefined;
    if (this.combat) {
      this.loadedSkill = this.combat.loadedSkill ?? null;
      this.skillCooldowns = activeCooldowns(this.combat.cooldowns);
    } else if (reopen) {
      this.loadedSkill = null;
      this.skillCooldowns = activeCooldowns(record.snapshot.skillCooldowns ?? {});
    }
    this.records = [...this.records.filter((entry) => entry.id !== record.id), record];
    this.mapView = undefined;
  }

  private appendLog(p: Profile, category: LogCategory, ...messages: string[]) {
    if (!messages.length) return;
    const timestamp = this.now();
    const previousId = p.log.at(-1)?.id ?? 0;
    p.log = [
      ...p.log,
      ...messages.map((message, index) => ({ id: previousId + index + 1, message, category, timestamp })),
    ].slice(-100);
  }

  private async openCharacter(record: SaveRecord<SavedProfile>, select = false) {
    const { id, name, revision } = record;
    const snapshot: Profile = {
      ...record.snapshot,
      log: record.snapshot.log.map((entry, index) =>
        typeof entry === "string" ? { id: index + 1, message: entry, category: "general" } : entry,
      ),
    };
    let normalized: SaveRecord<Profile> = { ...record, snapshot };
    const { location } = snapshot;
    let updated: Profile | undefined;
    if (snapshot.xpCurveVersion === undefined) {
      updated = structuredClone(snapshot);
      migrateExperience(updated);
    }
    const now = this.now();
    const { boundary, weeks } = ageInterval(now, snapshot.ageBoundary ?? now);
    if (snapshot.age === undefined || snapshot.ageBoundary === undefined || weeks > 0) {
      updated ??= structuredClone(snapshot);
      const previousAge = snapshot.age ?? snapshot.form.age;
      updated.age = previousAge + weeks;
      updated.ageBoundary = boundary;
      if (weeks > 0) {
        const ap = 5 * (Math.min(25, updated.age) - Math.min(25, previousAge));
        updated.ap += ap;
        this.appendLog(updated, "character", `You are now age ${updated.age}.${ap ? ` +${ap} AP.` : ""}`);
      }
    }
    const maximum = this.battleStats(updated ?? snapshot);
    if (
      snapshot.mp === undefined ||
      snapshot.stamina === undefined ||
      snapshot.wounds === undefined ||
      snapshot.hp > maximum.health
    ) {
      updated ??= structuredClone(snapshot);
    }
    if (location !== "arrival" && location !== "threshold" && !snapshot.battle) {
      const authoredMap = createTown(location);
      let map = snapshot.map;
      if (!map || map.generator !== authoredMap.generator) {
        updated ??= structuredClone(snapshot);
        updated.map = map = authoredMap;
        updated.layouts[location] = structuredClone(authoredMap);
        if (
          !fitsAt(map, updated.position) ||
          (distance(map.entry, cellAt(updated.position)) !== 0 &&
            !findPath(map, map.entry, cellAt(updated.position)).length)
        )
          updated.position = map.entry;
      }
      const current = updated ?? snapshot;
      const enemies = spawnTownWolves(map, current.position, current.wolfRespawns ?? {}, now);
      if (enemies !== map.enemies) {
        updated ??= structuredClone(snapshot);
        updated.map = { ...map, enemies };
      }
    }
    if (updated) {
      this.syncVitals(updated);
      normalized = await this.saves.save({ id, name, snapshot: updated }, revision, select);
    } else if (select) await this.saves.setSetting("active", id);
    this.adopt(normalized, true);
  }

  private async commit(profile: Profile) {
    if (!this.profile) return;
    if (!syncStacks(profile)) throw new Error("Your satchel has no room for all of these items.");
    this.syncVitals(profile);
    const cooldowns = activeCooldowns(profile.battle ? profile.battle.cooldowns : this.skillCooldowns);
    if (Object.keys(cooldowns).length) profile.skillCooldowns = cooldowns;
    else delete profile.skillCooldowns;
    if (profile.map?.wolfSpawns && !profile.battle)
      profile.map.enemies = spawnTownWolves(profile.map, profile.position, profile.wolfRespawns ?? {}, this.now());
    const record = await this.saves.save(
      { id: this.profile.id, name: profile.form.name, snapshot: profile },
      this.profile.revision,
    );
    this.adopt(record);
    const swing = this.pendingSwordSwings.get(profile);
    if (swing) this.swordSwing = swing;
  }

  private update(update?: Update, onSaved?: () => void) {
    if (!this.profile) return;
    void this.perform(async () => {
      const candidate = structuredClone(this.currentProfile!);
      if (this.combat) candidate.battle = this.combat.snapshot();
      update?.(candidate);
      await this.commit(candidate);
      onSaved?.();
    });
  }

  readonly runDebugCommand = import.meta.env.DEV
    ? async (command: DebugCommand) => {
        if (this.busy) throw new Error("Wait for the current save to finish.");
        if (this.screen !== "world" || !this.profile) throw new Error("Enter the world with a character first.");
        let message = "";
        await this.perform(async () => {
          const { applyDebugCommand } = await import("../../dev/commands");
          const candidate = structuredClone(this.currentProfile!);
          if (this.combat) candidate.battle = this.combat.snapshot();
          message = applyDebugCommand(candidate, command);
          if (command.type === "equip") this.unlockEquipmentMasteries(candidate);
          this.appendLog(candidate, command.type === "equip" || command.type === "supplies" ? "general" : "character", message);
          await this.commit(candidate);
        });
        if (this.error) throw new Error(this.error);
        return message;
      }
    : undefined;

  private nearby(p: Profile, radius = 1) {
    if (!p.map || this.combat?.active) return undefined;
    if (p.map !== this.indexedMap) {
      this.indexedMap = p.map;
      this.entities = createEntities(p.map);
    }
    return this.entities?.entities
      .flatMap((entity) => (entity.landmark ? [entity.landmark] : []))
      .filter((place) => distance(place, p.position) <= radius)
      .sort((a, b) => distance(a, p.position) - distance(b, p.position))[0];
  }

  private details(p?: Profile, panel = this.panel): GameView["details"] {
    if (!p || !panel) return emptyDetails;
    switch (panel) {
      case "debug":
        return import.meta.env.DEV ? { ...emptyDetails, title: "Debug menu" } : emptyDetails;
      case "character":
        return { ...emptyDetails, title: "Character" };
      case "inventory":
        return {
          title: "Inventory",
          body: Object.entries(p.materials)
            .filter(([id, count]) => count && id !== "cobweb")
            .map(([id, count]) => `${itemName(id)} × ${count}`)
            .join(" · "),
          options: [],
        };
      case "skills":
        return { ...emptyDetails, title: "Skills" };
      case "journal": {
        const smashQuest = p.quests?.smash;
        if (smashQuest?.status === "active") {
          const defeated = Math.min(5, smashQuest.grayWolvesDefeated);
          return {
            title: "Journal",
            body:
              defeated >= 5
                ? `Smash Trial (${defeated}/5 Gray Wolves) — Return to the School to learn Smash.`
                : `Smash Trial (${defeated}/5 Gray Wolves) — Defeat 5 Gray Wolves in Lantern Rest.`,
            options: [],
          };
        }
        return {
          title: "Journal",
          body: "No active quests.",
          options: [],
        };
      }
      case "gates":
        return {
          title: "Moon Gates",
          body: p.gates.length
            ? "Travel to any other registered gate."
            : "Interact with a Moon Gate in person to register it.",
          options: gateOptions(p),
        };
      case "log":
        return { title: "Log", body: "", options: [] };
      case "settings":
        return {
          title: "Settings",
          body: "",
          options: [option("reset-bindings", "Reset Controls")],
        };
      case "loot":
        return { title: "Loot", body: "", options: [] };
      case "service": {
        const place = this.service;
        if (!place) return emptyDetails;
        if (
          place.id === "rack" ||
          (place.id === "blacksmith" && p.location === "spindle_hollow" && this.serviceMode === "shop")
        ) {
          const family = place.family ?? "heavy";
          return {
            title: place.name,
            body: "Take a weapon for practice or return one to the rack.",
            options: swords
              .filter((item) => item.family === family)
              .map((item) => {
                const owned = p.inventory.items.some((candidate) => candidate.id === item.id);
                return option(
                  `${owned ? "return-sword" : "take-sword"}:${item.id}`,
                  `${owned ? "Return" : "Take"} ${item.name}`,
                );
              }),
          };
        }
        if (this.serviceMode === "shop")
          return {
            title: "Blacksmith",
            body: `${p.gold} Gold`,
            options: shopItems.map((item) =>
              option(`buy:${item.id}`, `${item.name} · ${item.price} Gold`, p.gold < item.price),
            ),
          };
        if (this.serviceMode === "study") {
          const smashQuest = p.quests?.smash;
          const options: ActionOption[] = schoolTeachableSkills
            .filter((id) => !p.skills[id] || p.skills[id].rank === "novice")
            .map((id) => option(`learn:${id}`, `Learn ${skillCatalog[id].name} · Rank F`));
          if (!p.skills.smash) {
            if (!smashQuest) {
              options.push(option("quest:smash-accept", "Smash Trial: Defeat 5 Gray Wolves"));
            } else if (smashQuest.status === "active") {
              const count = Math.min(5, smashQuest.grayWolvesDefeated);
              options.push(
                count >= 5
                  ? option("quest:smash-claim", "Complete Smash Trial · Learn Smash")
                  : option("quest:smash-claim", `Learn Smash · Gray Wolves (${count}/5)`, true),
              );
            }
          }
          const body = !options.length
            ? "You have completed every lesson Elian offers here."
            : smashQuest?.status === "active"
              ? smashQuest.grayWolvesDefeated >= 5
                ? "You have defeated 5 Gray Wolves. Complete the Smash Trial to learn Smash."
                : `Smash Trial: Defeat ${smashQuest.grayWolvesDefeated}/5 Gray Wolves in Lantern Rest.`
              : "Choose a lesson or trial to unlock a new skill.";
          return {
            title: "School",
            body,
            options,
          };
        }
        const options = serviceOptions(place, p);
        if (place.id === "gate") options.push(...gateOptions(p));
        if (this.dialogueView)
          options.push(...this.dialogueView.choices.map((choice) => option(`ink:${choice.index}`, choice.text)));
        return {
          title: place.name,
          body: this.dialogueView?.lines.join("\n") || describeService(place, p),
          options,
        };
      }
      default:
        return emptyDetails;
    }
  }

  private publish() {
    const p = this.currentProfile;
    const subtitle = p?.map?.subtitle ? ` · ${p.map.subtitle}` : "";
    const battle = this.combat;
    const participants = p && battle?.active ? encounterEnemies(p) : [];
    const nearby = p ? this.nearby(p) : undefined;
    const stats = p ? this.battleStats(p) : undefined;
    if (!this.mapView && p?.map && this.screen === "world") {
      const visible = p.location === "threshold" ? visibleCells(p.map, cellAt(p.position)) : undefined;
      this.mapView = {
        map: p.map,
        position: p.position,
        swordSwing: this.swordSwing,
        appearance: p.form,
        visible,
        explored: visible ? (p.explored[mapKey(p)] ?? []) : undefined,
        lighting: visible ? lightCells(p.map, cellAt(p.position)) : undefined,
      };
    }
    const windows = this.panels.map((id) => ({ id, details: this.details(p, id) }));
    this.store.setState({
      mapView: this.screen === "world" ? this.mapView : undefined,
      townResidents: this.screen === "world" ? this.townResidents : noTownResidents,
      view: {
        screen: this.screen,
        busy: this.busy,
        error: this.error,
        panel: this.panel,
        windows,
        nearby: nearby?.name,
        characters: [...this.records]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((record) => ({
            id: record.id,
            name: record.name,
            detail: `Level ${record.snapshot.level}`,
          })),
        player:
          p && stats
            ? {
                name: p.form.name,
                level: p.level,
                hp: battle?.health ?? p.hp,
                maxHp: stats.health,
                wounds: battle?.playerWounds ?? p.wounds,
                deadly: battle?.playerDeadly ?? p.deadly,
                mp: p.mp ?? stats.mana,
                maxMp: stats.mana,
                stamina: battle?.stamina ?? p.stamina ?? stats.stamina,
                maxStamina: stats.stamina,
                ...xpProgress(p.level, p.xp),
              }
            : undefined,
        location:
          !p || p.location === "arrival" ? "" : p.location === "threshold" ? "The Threshold" : townNames[p.location],
        locationDetail:
          p?.location === "threshold"
            ? p.thresholdVersion
              ? `Floor 1 · Room ${p.room} / ${THRESHOLD_ROOM_COUNT}${p.room === THRESHOLD_ROOM_COUNT ? " · Signal Vault" : subtitle}`
              : p.room === 9
                ? "Signal Vault"
                : `Chamber ${p.room} / 8${subtitle}`
            : "Dungeon Settlement",
        log: p?.log ?? [],
        arrival: {
          text: p?.arrivalText ?? "A stranger with a lantern waits at the mouth of the passage.",
          options: p?.arrivalText
            ? [option("arrive", "Follow the Lanterns")]
            : [option("arrival-talk", "Speak with Ilex")],
        },
        encounter: battle?.active
          ? {
              enemyRoom: p?.thresholdVersion === 3 ? p.room : undefined,
              enemyId: p?.wolfOpponent,
              actionDetails: battle.actionDetails,
              available: (["attack", "defend", "smash", "counterattack", "windmill", "tonic"] as const).filter(
                (command) =>
                  command === "tonic"
                    ? Boolean(p?.tonics && battle.health < battle.player.health - battle.playerWounds)
                    : battle.canQueue(command),
              ),
              queued: battle.loadedSkill ?? undefined,
              target: String(battle.target),
              enemies: battle.enemies.flatMap((enemy, index) => {
                const position = participants[index];
                if (enemy.health <= 0 || !position) return [];
                return [
                  {
                    id: String(index),
                    mapEnemyId: position.id,
                    name: enemy.stats.name,
                    position: { x: position.x, y: position.y },
                  },
                ];
              }),
            }
          : undefined,
        loadedSkill: (battle?.active ? battle.loadedSkill : this.loadedSkill) ?? undefined,
        skillCooldowns: { ...(battle?.active ? battle.cooldowns : this.skillCooldowns) },
        availableSkills: (["attack", "defend", "smash", "counterattack", "windmill"] as const).filter((command) =>
          p ? this.canUseSkill(p, command, stats) : false,
        ),
        details: windows.at(-1)?.details ?? emptyDetails,
        characterSheet: p && stats && this.panels.includes("character") ? this.characterSheet(p, stats) : undefined,
        loot:
          p && this.panels.includes("loot")
            ? Object.entries(p.pending).map(([id, count]) => ({
                id,
                count,
                name: id === "tonic" ? "Healing Tonic" : itemName(id),
                icon: lootIcons[id],
              }))
            : [],
        inventory: p ? inventoryView(p) : emptyInventory,
        skillSlots: p?.skillSlots ?? emptySkillSlots(),
        skills: p
          ? Object.entries(p.skills).flatMap(([id, progress]) => {
              const skill = skillCatalog[id];
              const rank = rankData(id, progress.rank);
              if (!skill || !rank) return [];
              const max = rank.game_training_required ?? rank.training_required ?? 0;
              const points = (rank.game_training ?? rank.training ?? []).reduce(
                (sum, task) => sum + task.points * (progress.training[task.id] ?? 0),
                0,
              );
              return [
                {
                  id,
                  label: skill.name,
                  category: skill.category,
                  rank: progress.rank,
                  description: skill.description,
                  training: max ? Math.min(100, Math.floor((points / max) * 100)) : 0,
                  canAdvance: !!rankUp(id, progress, p.ap),
                  command: skillCommands[id],
                  cooldown: skillCommands[id]
                    ? skillCooldownSeconds(
                        skillCommands[id],
                        stats?.skill_effects,
                        stats?.weapon_type,
                        stats?.race,
                      )
                    : undefined,
                },
              ];
            })
          : [],
        settings: this.settings,
      },
    });
  }

  private closePanel(panel = this.panel) {
    this.panels = this.panels.filter((id) => id !== panel);
    if (panel === "service") {
      this.service = undefined;
      this.dialogueView = undefined;
    }
    this.publish();
  }

  private openPanel(panel: Panel) {
    if (this.panel === panel) return;
    if (!this.panels.includes(panel)) this.clearMovement();
    this.panels = [...this.panels.filter((id) => id !== panel), panel];
    this.publish();
  }

  private openService(place: Landmark) {
    this.service = place;
    this.serviceMode = "options";
    this.dialogueView = undefined;
    if (this.panel === "service") this.publish();
    else this.openPanel("service");
    const story = serviceStory[place.id as ServiceId];
    if (!story) {
      this.saveWalkingPosition();
      return;
    }
    void this.perform(async () => {
      const previous = this.profile?.snapshot.dialogue;
      const session = previous?.id === story ? await restoreDialogue(previous) : await createDialogue(story);
      const dialogue = advanceDialogue(session);
      if (this.service !== place) return;
      this.dialogueView = dialogue;
      if (this.profile) {
        const candidate = structuredClone(this.currentProfile!);
        candidate.dialogue = saveDialogue(session);
        await this.commit(candidate);
      }
    });
  }

  private passageBlocked(p: Profile, target: number) {
    const blocked = p.thresholdVersion === 2 ? doorBlocked : legacyDoorBlocked;
    return blocked(p.room, target, p.cleared, p.links);
  }

  private resetThreshold(p: Profile) {
    p.run++;
    p.cleared = [];
    p.links = [];
    p.treasure = false;
    for (const key of Object.keys(p.layouts)) if (key.startsWith("threshold-")) delete p.layouts[key];
    for (const key of Object.keys(p.explored)) if (key.startsWith("threshold-")) delete p.explored[key];
  }

  private arriveAtTownLandmark(p: Profile, town: Town, id: "dungeon" | "gate") {
    arrive(p, town);
    const map = p.map;
    const landmark = map?.landmarks.find((place) => place.id === id);
    if (!map || !landmark) return;
    const { x, y } = landmark;
    const west = { x: x - 1, y };
    const north = { x, y: y - 1 };
    const approaches = id === "dungeon" ? [west, north] : [north, west];
    approaches.push({ x: x + 1, y }, { x, y: y + 1 });
    const approach = approaches.find(
      (point) =>
        !occupied(map, point) && (distance(map.entry, point) === 0 || findPath(map, map.entry, point).length > 0),
    );
    if (approach) p.position = approach;
  }

  private crossDoor(p: Profile, door: Door) {
    this.clearMovement();
    if (this.passageBlocked(p, door.target)) {
      this.appendLog(p, "general", "The passage remains sealed. Finish the chamber encounters.");
      return;
    }
    p.links = [...new Set([...p.links, link(p.room, door.target)])];
    arrive(p, "threshold", door.target, door.arrival);
    rememberThresholdVisibility(p);
    this.appendLog(
      p,
      "general",
      door.target === (p.thresholdVersion === 2 ? THRESHOLD_ROOM_COUNT : 9)
        ? "You enter the signal vault."
        : `You enter chamber ${door.target}.`,
    );
  }

  private beginCombat(p: Profile, room = p.room) {
    const enemies = roomEnemies(p, room);
    if (!enemies.length || p.cleared.includes(room)) return;
    p.room = room;
    this.startBattle(p, enemies);
  }

  private startBattle(p: Profile, enemies: MapEnemy[]) {
    const encounter = new Combat(
      this.battleStats(p),
      enemies.map((enemy) => (isWolfKind(enemy.sprite) ? wolves[enemy.sprite] : this.combatStats(enemy, p.room))),
      Math.max(1, (p.seed + (p.room - 1) * 97) % 2147483647),
    );
    encounter.health = p.hp;
    encounter.stamina = p.stamina ?? encounter.stamina;
    encounter.playerWounds = p.wounds ?? 0;
    encounter.playerDeadly = p.deadly ?? false;
    encounter.cooldowns = activeCooldowns(this.skillCooldowns);
    if (this.loadedSkill) {
      if (encounter.canLoad(this.loadedSkill)) {
        encounter.loadSkill(this.loadedSkill);
        encounter.events = [];
      } else {
        this.loadedSkill = null;
      }
    }
    p.battle = encounter.snapshot();
    this.pursuitElapsed = 0;
    this.combat = encounter;
    this.clearMovement();
    this.appendLog(
      p,
      "combat",
      `${enemies.map((enemy) => enemy.name).join(", ")} ${enemies.length === 1 ? "engages" : "engage"} you.`,
    );
  }

  private battleStats(p: Profile) {
    const equipped = p.inventory.items.filter((item) => item.equipped && (item.durability ?? 1) > 0);
    const weapon = equipped.find((item) => equipmentSlot(item) === "main_hand");
    const offhand = equipped.find((item) => equipmentSlot(item) === "off_hand");
    const armor = equipped.find((item) => equipmentSlot(item) === "armor");
    const shopGear = equipped.flatMap((item) => shopItems.find((definition) => definition.id === item.id) ?? []);
    const definition =
      swords.find((item) => item.id === weapon?.id) ?? shopItems.find((item) => item.id === weapon?.id);
    const armorClass = armor ? itemArmorClass(armor) : undefined;
    const riveted = armor?.id === "riveted_jack";
    const defense = shopGear.reduce((sum, item) => sum + (item.defense ?? 0), riveted ? 2 : 0);
    const dualWield = Boolean(weapon && offhand && isSwordItem(weapon) && isSwordItem(offhand));
    return deriveStats(p.form, p.level, p.skills, definition, defense, {
      age: p.age,
      armor: armorClass,
      shield: equipped.some((item) => isShieldItem(item)),
      dualWield,
      protection: shopGear.reduce((sum, item) => sum + (item.protection ?? 0), 0),
      magicDefense: shopGear.reduce((sum, item) => sum + (item.magic_defense ?? 0), 0),
      magicProtection: shopGear.reduce((sum, item) => sum + (item.magic_protection ?? 0), 0),
      bonusDamage: shopGear.reduce((sum, item) => sum + (item.bonus_damage ?? 0), 0),
    });
  }

  private syncVitals(p: Profile) {
    const maximum = this.battleStats(p);
    const battle = p.battle;
    p.wounds = Math.min(maximum.health, battle?.playerWounds ?? p.wounds ?? 0);
    p.hp = Math.max(-maximum.health, Math.min(maximum.health - p.wounds, battle?.health ?? p.hp));
    p.deadly = p.hp <= 0 && (battle?.playerDeadly ?? p.deadly ?? false);
    p.mp = Math.min(maximum.mana, p.mp ?? maximum.mana);
    p.stamina = Math.min(maximum.stamina, battle?.stamina ?? p.stamina ?? maximum.stamina);
    if (battle) {
      battle.player = maximum;
      battle.health = p.hp;
      battle.stamina = p.stamina;
      battle.playerWounds = p.wounds;
      battle.playerDeadly = p.deadly;
    }
  }

  private restoreVitals(p: Profile) {
    const stats = this.battleStats(p);
    p.hp = stats.health;
    p.mp = stats.mana;
    p.stamina = stats.stamina;
    p.wounds = 0;
    p.deadly = false;
  }

  private characterSheet(p: Profile, s: ReturnType<GameSession["battleStats"]>): GameView["characterSheet"] {
    const number = (value: number, decimals = 1) => value.toLocaleString("en-US", { maximumFractionDigits: decimals });
    const percent = (value: number, decimals = 1) => `${number(value, decimals)}%`;
    const age = p.age ?? p.form.age;
    const group = (title: string, entries: [string, string | number][]) => ({
      title,
      stats: entries.map(([label, value]) => ({ label, value: typeof value === "number" ? number(value) : value })),
    });
    return {
      age: age > 25 ? `${age - 25} past 25` : `${age} years`,
      race: characterRaces[p.form.race],
      talent: characterTalents[p.form.talent],
      ap: p.ap,
      levelCap: maxLevel,
      totalXp: p.xp,
      groups: {
        attributes: group("Attributes", [
          ["Strength", s.strength],
          ["Intelligence", s.intelligence],
          ["Dexterity", s.dexterity],
          ["Will", s.will],
          ["Luck", s.luck],
        ]),
        combat: group("Physical Combat", [
          ["Damage", `${s.damage_min}–${s.damage_max}`],
          ["Bonus damage", percent(s.bonus_damage)],
          ["Balance", percent(s.balance)],
          ["Critical", percent(s.critical)],
          ["Critical limit", percent(s.critical_cap)],
          ["Critical bonus", s.critical_enabled ? percent((s.critical_multiplier - 1) * 100) : "Needs Critical Hit F"],
          ["Injury", `${percent(s.injury_min)}–${percent(s.injury_max)}`],
          ["Armor pierce", s.armor_pierce],
        ]),
        defense: group("Defense", [
          ["Defense", s.defense],
          ["Protection", `${number(s.protection)} (${percent(s.effective_protection)})`],
          ["Magic defense", s.magic_defense],
          ["Magic protection", `${number(s.magic_protection)} (${percent(s.effective_magic_protection)})`],
        ]),
        magic: group("Magic and Alchemy", [
          ["Magic attack", s.magic_attack],
          ["Magic balance", percent(s.magic_balance)],
          ["Advanced cast reduction", percent(s.magic_cast_reduction * 100)],
          ["Advanced mana reduction", percent(s.magic_mana_reduction * 100)],
          ["Base alchemic damage", s.alchemic_damage],
        ]),
        gathering: group("Travel and Gathering", [
          ["Movement speed", percent(s.movement_speed * this.movementFactor * 100)],
          ["Life skill success bonus", percent(s.life_skill_success_bonus)],
          ["Lucky gather", percent(s.lucky_gather * 100, 3)],
          ["Huge lucky gather", percent(s.huge_lucky_gather * 100, 3)],
          ["Lucky finish multiplier", `${number(s.lucky_finish_multiplier, 3)}×`],
        ]),
      },
    };
  }

  private combatStats(enemy: MapEnemy, room: number) {
    const source = dungeonEnemies[enemy.sprite] ?? dungeonEnemies.glass_mite;
    const tier = source.boss ? 0 : room - 1;
    return {
      ...source,
      health: source.health + tier,
      experience: source.experience + tier * 2,
    };
  }

  private gainXp(p: Profile, xp: number) {
    const earned = Math.min(xp, maxExperience - p.xp);
    p.xp += earned;
    if (earned > 0) this.appendLog(p, "character", `You gain ${earned} XP.`);
    const level = levelForXp(p.xp);
    if (level <= p.level) return;
    const gained = level - p.level;
    p.ap += gained;
    p.level = level;
    this.restoreVitals(p);
    this.appendLog(p, "character", `You reached level ${level}. +${gained} AP.`);
  }

  private canUseSkill(p: Profile, command: CombatAction, stats?: ReturnType<typeof deriveStats>) {
    if (this.loadedSkill) return false;
    return this.combat?.active ? this.combat.canQueue(command) : this.canActivateOutOfCombat(p, command, stats);
  }

  private canActivateOutOfCombat(
    p: Profile,
    command: CombatAction,
    stats = this.battleStats(p),
  ) {
    if ((this.skillCooldowns[command] ?? 0) > 1e-10) return false;
    const required = (
      {
        defend: "defense",
        smash: "smash",
        counterattack: "counterattack",
        windmill: "windmill",
      } as Partial<Record<CombatAction, string>>
    )[command];
    if (required && !Object.hasOwn(p.skills, required)) return false;
    const currentStamina = p.stamina ?? stats.stamina;
    const cost = skillStaminaCost(
      command,
      stats.skill_effects,
      currentStamina <= 0 && stats.unarmed_min !== undefined,
    );
    return currentStamina >= cost;
  }

  private findEnemyInMap(p: Profile, enemyId: string): MapEnemy | undefined {
    const map = p.map;
    if (!map) return undefined;
    const direct = map.enemies.find((enemy) => enemy.id === enemyId);
    if (direct) return direct;
    if (this.combat && /^\d+$/.test(enemyId)) {
      return encounterEnemies(p)[Number(enemyId)];
    }
    return undefined;
  }

  private get movementFactor() {
    if (this.loadedSkill === "counterattack") return 0;
    return this.loadedSkill === "defend" ? 0.5 : 1;
  }

  private approach(p: Profile, target: Landmark | MapEnemy) {
    if (!this.movementFactor) return;
    const map = p.map!;
    const { x, y } = target;
    let shortest: Point[] | undefined;
    let bestLength = Infinity;
    if (distance(p.position, target) <= 1) shortest = [];
    else
      for (const goal of [
        { x: x + 1, y },
        { x: x - 1, y },
        { x, y: y + 1 },
        { x, y: y - 1 },
      ]) {
        const path = walkingRoute(map, p.position, goal);
        if (!path) continue;
        const length = path.reduce((total, point, i) => total + distance(path[i - 1] ?? p.position, point), 0);
        if (length < bestLength) {
          bestLength = length;
          shortest = path;
        }
      }
    this.route = shortest ?? [];
    this.routeTarget = shortest ? target : undefined;
  }

  private unlockSkill(p: Profile, id: string, rank?: string, message?: string) {
    const skill = skillCatalog[id];
    if (!skill || p.skills[id]) return false;
    p.skills[id] = { rank: rank ?? skill.ranks[0].rank, training: {} };
    this.appendLog(p, "character", message ?? `You unlock ${skill.name}.`);
    return true;
  }

  private unlockEquipmentMasteries(p: Profile) {
    const equipped = p.inventory.items.filter((item) => item.equipped);
    const armor = equipped.find((item) => equipmentSlot(item) === "armor");
    const armorClass = armor ? itemArmorClass(armor) : undefined;
    if (armorClass === "light") this.unlockSkill(p, "light_armor_mastery");
    else if (armorClass === "heavy") this.unlockSkill(p, "heavy_armor_mastery");
    if (equipped.some((item) => isShieldItem(item))) this.unlockSkill(p, "shield_mastery");
    const mainHand = equipped.find((item) => equipmentSlot(item) === "main_hand");
    const offHand = equipped.find((item) => equipmentSlot(item) === "off_hand");
    if ((mainHand && isSwordItem(mainHand)) || (offHand && isSwordItem(offHand))) {
      this.unlockSkill(p, "sword_mastery");
    }
    if (mainHand && offHand && isSwordItem(mainHand) && isSwordItem(offHand)) {
      this.unlockSkill(p, "dual_wield_mastery");
    }
  }

  private applyBattleEvents(
    p: Profile,
    battle: Combat,
    events: CombatEvent[],
    recovered?: Partial<Pick<Profile, "hp" | "mp" | "stamina">>,
  ) {
    const targetIndex = events.find((event) => event.swordSwingTarget !== undefined)?.swordSwingTarget;
    if (targetIndex !== undefined) {
      const target = encounterEnemies(p)[targetIndex];
      if (target) this.pendingSwordSwings.set(p, { x: target.x - p.position.x, y: target.y - p.position.y });
    }
    if (recovered?.mp !== undefined) p.mp = recovered.mp;
    this.appendLog(p, "combat", ...events.map((event) => event.message));
    const training = events.flatMap((event) => event.training);
    if (training.length) p.skills = recordTraining(p.skills, training);
    if (
      !p.skills.critical_hit &&
      events.some((event) => event.actor === "player" && event.training.includes("score_a_critical_hit"))
    ) {
      this.unlockSkill(p, "critical_hit", skillCatalog.critical_hit.ranks[0].rank, "You unlock Critical Hit.");
    }
    for (const item of p.inventory.items) {
      if (!item.equipped || item.durability === undefined) continue;
      const slot = equipmentSlot(item);
      const isWeapon = slot === "main_hand" || (slot === "off_hand" && isSwordItem(item));
      const wear = events.reduce(
        (sum, event) => sum + (isWeapon ? event.weaponWear : event.armorHit ? 25 : 0),
        0,
      );
      item.durability = Math.max(0, item.durability - wear);
    }
    this.skillCooldowns = { ...battle.cooldowns };
    this.loadedSkill = battle.loadedSkill;
    this.finishBattle(p, battle);
  }

  private engageAndAttack(p: Profile, mapEnemy: MapEnemy, explicitAction?: CombatAction) {
    let battle = this.combat;
    if (!battle?.active) {
      if (isWolfKind(mapEnemy.sprite)) {
        p.wolfOpponent = mapEnemy.id;
        this.startBattle(p, [mapEnemy]);
      } else {
        const room = mapEnemy.room ?? p.room;
        p.room = room;
        const enemies = roomEnemies(p, room);
        if (!enemies.length) return;
        this.startBattle(p, enemies);
      }
      battle = this.combat;
    }
    if (!battle?.active) return;
    const participants = encounterEnemies(p);
    const index = participants.findIndex((entry) => entry.id === mapEnemy.id);
    const targetIndex = index >= 0 ? index : battle.target;
    const events = battle.executeAttack(targetIndex, explicitAction);
    this.applyBattleEvents(p, battle, events);
  }

  private finishBattle(p: Profile, battle: Combat) {
    p.hp = battle.health;
    p.stamina = battle.stamina;
    p.wounds = battle.playerWounds;
    p.deadly = battle.playerDeadly;
    this.skillCooldowns = { ...battle.cooldowns };
    this.loadedSkill = battle.loadedSkill;
    if (battle.active) {
      battle.player = this.battleStats(p);
      p.battle = battle.snapshot();
      return;
    }
    this.clearMovement();
    delete p.battle;
    if (p.wolfOpponent) {
      this.finishWolfBattle(p, battle);
      return;
    }
    if (!battle.won) {
      this.restoreVitals(p);
      p.pending = {};
      this.resetThreshold(p);
      this.arriveAtTownLandmark(p, p.origin, "dungeon");
      this.appendLog(p, "combat", "You wake in the settlement. The Threshold has shifted into a new run.");
      return;
    }
    if (p.cleared.includes(p.room)) return;
    p.cleared.push(p.room);
    const enemies = roomEnemies(p);
    if (p.map) {
      p.map.enemies = p.thresholdVersion === 3 ? p.map.enemies.filter((enemy) => enemy.room !== p.room) : [];
      openDungeonGates(p.map, p.cleared);
      p.layouts[mapKey(p)] = structuredClone(p.map);
      rememberThresholdVisibility(p);
    }
    let seed = battle.seed;
    const roll = (count: number) => (seed = (seed * 16807) % 2147483647) % count;
    let xp = 0;
    for (const enemy of enemies) {
      const definition = this.combatStats(enemy, p.room);
      xp += definition.experience;
      const cobweb = definition.drops_cobweb ? roll(4) : 0;
      if (cobweb) p.pending.cobweb = (p.pending.cobweb ?? 0) + cobweb;
      if (roll(3) === 0) p.pending.gold = (p.pending.gold ?? 0) + roll(6) + 1;
    }
    this.appendLog(p, "combat", `Chamber ${p.room} cleared.`);
    this.gainXp(p, xp);
    if (p.map && p.thresholdVersion === 3) p.room = roomAt(p.map, cellAt(p.position)) ?? p.room;
  }

  private finishWolfBattle(p: Profile, battle: Combat) {
    const [enemy] = encounterEnemies(p);
    delete p.wolfOpponent;
    if (!p.map || !enemy || !isWolfKind(enemy.sprite)) return;
    if (!battle.won) {
      this.restoreVitals(p);
      p.position = p.map.entry;
      this.appendLog(p, "combat", "You wake back at the settlement entrance.");
      return;
    }
    p.map.enemies = p.map.enemies.filter((other) => other.id !== enemy.id);
    (p.wolfRespawns ??= {})[enemy.id] = this.now() + wolfRespawnMs;
    const {
      experience,
      gold: [min, max],
    } = wolves[enemy.sprite];
    const gold = min + (((battle.seed * 16807) % 2147483647) % (max - min + 1));
    p.pending.gold = (p.pending.gold ?? 0) + gold;
    this.appendLog(p, "combat", `You defeat the ${enemy.name}.`);
    if (
      enemy.sprite === "gray_wolf" &&
      p.quests?.smash?.status === "active" &&
      p.quests.smash.grayWolvesDefeated < 5
    ) {
      p.quests.smash.grayWolvesDefeated = Math.min(5, p.quests.smash.grayWolvesDefeated + 1);
      const defeated = p.quests.smash.grayWolvesDefeated;
      this.appendLog(
        p,
        "general",
        defeated >= 5
          ? "Smash Trial complete (5/5 Gray Wolves). Return to the School to learn Smash."
          : `Smash Trial: Defeated ${defeated}/5 Gray Wolves.`,
      );
    }
    this.gainXp(p, experience);
  }

  travelTo = (target: Point) => {
    const p = this.currentProfile;
    if (
      !p?.map ||
      this.screen !== "world" ||
      !Number.isFinite(target.x) ||
      !Number.isFinite(target.y)
    )
      return;
    const cell = cellAt(target);
    const enemy = p.map.enemies.find((actor) => distance(actor, cell) === 0);
    if (enemy) {
      this.actions.clickAttack(enemy.id);
      return;
    }
    if (!this.movementFactor) return;
    this.clearMovement();
    if (!walkable(p.map, cell.x, cell.y)) return;
    const landmark = p.map.landmarks.find((place) => distance(place, cell) === 0);
    if (landmark && !this.combat) this.approach(p, landmark);
    else this.route = walkingRoute(p.map, p.position, target) ?? [];
  };

  holdDirection = (key: string, dx: number, dy: number) => {
    if (this.screen !== "world" || !this.movementFactor || this.heldDirections.has(key)) return;
    this.route = [];
    this.routeTarget = undefined;
    this.tapDirection = undefined;
    this.heldDirections.set(key, { x: dx, y: dy });
    this.unsampledKeys.add(key);
  };

  releaseDirection = (key: string) => {
    if (!this.heldDirections.has(key)) return;
    if (this.unsampledKeys.delete(key)) this.tapDirection = this.heldDirections.get(key);
    this.heldDirections.delete(key);
    if (!this.heldDirections.size && !this.tapDirection && !this.route.length) this.saveWalkingPosition();
  };

  private clearMovement() {
    this.route = [];
    this.routeTarget = undefined;
    this.heldDirections.clear();
    this.unsampledKeys.clear();
    this.tapDirection = undefined;
  }

  private saveWalkingPosition() {
    if (this.walkingPosition && !this.busy) {
      this.update();
    }
  }

  private movementDirection() {
    let x = 0,
      y = 0;
    for (const direction of this.heldDirections.values()) {
      x += direction.x;
      y += direction.y;
    }
    const input = this.heldDirections.size ? { x: Math.sign(x), y: Math.sign(y) } : this.tapDirection;
    this.unsampledKeys.clear();
    this.tapDirection = undefined;
    if (!input) return;
    const magnitude = Math.hypot(input.x, input.y);
    if (magnitude) return { x: input.x / magnitude, y: input.y / magnitude };
  }

  private enterThresholdCell(p: Profile, position: Point) {
    const map = p.map!;
    const cell = cellAt(position);
    const room = roomAt(map, cell);
    p.position = position;
    // The active encounter uses its starting room for targeting, saves and rewards.
    if (!this.combat && room !== undefined) p.room = room;
    if (!this.combat && map.enemies.length && (p.thresholdVersion !== 3 || room !== undefined))
      map.enemies = advanceWorldActors(map, cell, room, position);
    rememberThresholdVisibility(p);
  }

  private tickMovement(profile: Profile, dt: number, draft?: Profile) {
    const p = draft ?? profile;
    if (draft && this.combat) draft.battle = this.combat.snapshot();
    if (!p.map || (!draft && !this.heldDirections.size && !this.tapDirection && !this.route.length && !this.routeTarget)) {
      this.saveWalkingPosition();
      return this.busy;
    }
    let target = this.routeTarget;
    if (target && "speed" in target) {
      const live = p.map.enemies.find((enemy) => enemy.id === target!.id);
      if (!live) this.clearMovement();
      else if (distance(live, target)) this.approach(p, live);
      target = this.routeTarget;
    }
    if (target && !("speed" in target) && !this.route.length) {
      this.routeTarget = undefined;
      if (distance(p.position, target) <= 1) this.interact(target);
      return true;
    }
    const tap = this.tapDirection && !this.heldDirections.size;
    const direction = this.movementDirection();
    if (tap) dt = Math.min(dt, 1 / 60);
    let position = p.position;
    const edit = () => {
      if (!draft) {
        draft = structuredClone(p);
        if (this.combat) draft.battle = this.combat.snapshot();
      }
      return draft;
    };
    let budget = Math.min(dt, 0.25) * walkSpeed(p) * this.movementFactor;
    while (budget > 1e-8) {
      const waypoint = this.route[0];
      if (!waypoint && !direction && !target) break;
      // Bound each segment so doors, room changes and live enemies are resolved in travel order.
      const stride = Math.min(budget, 0.25);
      const aim = waypoint
        ? pointToward(position, waypoint, stride)
        : {
            x: position.x + stride * (direction?.x ?? 0),
            y: position.y + stride * (direction?.y ?? 0),
          };
      const map = draft?.map ?? p.map;
      const previous = position;
      const motion = moveThrough(map, previous, aim);
      position = motion.position;
      budget -= waypoint ? Math.min(stride, distance(previous, waypoint)) : stride;
      if (waypoint && distance(position, waypoint) < 1e-8) {
        position = waypoint;
        this.route.shift();
      }
      const cell = cellAt(position);
      const crossed = distance(cell, cellAt(previous)) !== 0;
      const door = map.doors?.find(
        (door) => (crossed && !distance(cell, door)) || (motion.blockedBy && !distance(motion.blockedBy, door)),
      );
      if (door && !this.combat) {
        const candidate = edit();
        candidate.position = previous;
        this.crossDoor(candidate, door);
        position = candidate.position;
        break;
      }
      if (crossed && p.location === "threshold") this.enterThresholdCell(edit(), position);
      const enemies = (draft?.map ?? map).enemies;
      const pursued = target && "speed" in target && enemies.find((enemy) => enemy.id === target!.id);
      if (pursued && distance(position, pursued) <= 1) {
        const candidate = edit();
        candidate.position = position;
        this.clearMovement();
        this.engageAndAttack(candidate, pursued);
        position = candidate.position;
        break;
      }
      if (!this.combat) {
        const contact = enemies.find(
          (enemy) =>
            (motion.blockedBy && !distance(enemy, motion.blockedBy)) ||
            (motion.slideBlockedBy && !distance(enemy, motion.slideBlockedBy)) ||
            (p.location === "threshold" && distance(position, enemy) <= 1),
        );
        if (contact) {
          const candidate = edit();
          candidate.position = position;
          if (isWolfKind(contact.sprite)) {
            candidate.wolfOpponent = contact.id;
            this.startBattle(candidate, [contact]);
          } else this.beginCombat(candidate, contact.room);
          break;
        }
      }
      if (waypoint && motion.blockedBy) {
        if (pursued) this.approach({ ...(draft ?? p), position }, pursued);
        else this.clearMovement();
        break;
      }
      if (!distance(previous, position) || (!direction && !this.route.length)) break;
    }
    if (draft) {
      const candidate = draft;
      candidate.position = position;
      const won = this.combat?.won;
      void this.perform(async () => {
        await this.commit(candidate);
        if (won && Object.keys(candidate.pending).length) this.openPanel("loot");
      });
      return true;
    }
    if (distance(p.position, position)) {
      this.walkingPosition = position;
      this.checkpointElapsed += dt;
      if (this.mapView) {
        this.mapView = { ...this.mapView, position };
        const view = this.store.getState().view;
        const nearby = this.nearby({ ...p, position })?.name;
        this.store.setState(
          nearby === view.nearby ? { mapView: this.mapView } : { mapView: this.mapView, view: { ...view, nearby } },
        );
      }
    }
    if (
      !distance(p.position, position) ||
      (!this.route.length && !this.heldDirections.size) ||
      this.checkpointElapsed >= 1
    )
      this.saveWalkingPosition();
    return this.busy;
  }

  private tickWildlife(p: Profile, dt: number) {
    const map = p.map;
    if (!map?.wolfSpawns || (this.wildlifeTime += dt) < wolfRoamSeconds) return false;
    this.wildlifeTime %= wolfRoamSeconds;
    const roaming = roamTownWolves(map, p.position, p.seed + ++this.wildlifeStep);
    const enemies = spawnTownWolves({ ...map, enemies: roaming }, p.position, p.wolfRespawns ?? {}, this.now());
    if (enemies === map.enemies) return false;
    this.update((candidate) => {
      if (candidate.map) candidate.map.enemies = enemies;
    });
    return true;
  }

  private tickTownResidents(p: Profile, dt: number) {
    if (!p.map?.residentSpawns?.length || (this.residentTime += dt) < residentRoamSeconds) return;
    this.residentTime %= residentRoamSeconds;
    const next = roamTownResidents(p.map, this.townResidents, p.position, p.seed, ++this.residentStep);
    if (next === this.townResidents) return;
    this.townResidents = next;
    this.store.setState({ townResidents: next });
  }

  private regenerate(p: Profile, dt: number) {
    this.recoveryElapsed += dt;
    if (this.recoveryElapsed < 0.25) return;
    const elapsed = this.recoveryElapsed;
    this.recoveryElapsed = 0;
    const stats = this.battleStats(p);
    const battle = this.combat;
    const rates = [
      ["hp", battle?.health ?? p.hp, stats.health - (battle?.playerWounds ?? p.wounds ?? 0), resourceRegen.health],
      ["mp", p.mp ?? stats.mana, stats.mana, resourceRegen.mana],
      ["stamina", battle?.stamina ?? p.stamina ?? stats.stamina, stats.stamina, resourceRegen.stamina],
    ] as const;
    const recovered: Partial<Pick<Profile, "hp" | "mp" | "stamina">> = {};
    let changed = false;
    for (const [key, value, max, rate] of rates) {
      const missing = max - value;
      if (missing <= 0) {
        this.recoveryCredit[key] = 0;
        continue;
      }
      const credit = this.recoveryCredit[key] + rate * elapsed;
      const whole = Math.floor(credit + 1e-9);
      const restored = credit + 1e-9 >= missing ? missing : whole;
      this.recoveryCredit[key] = Math.max(0, credit - restored);
      if (restored > 0) {
        recovered[key] = value + restored;
        changed = true;
      }
    }
    return changed ? recovered : undefined;
  }

  private tickCooldowns(dt: number) {
    let secondChanged = false;
    for (const [action, remaining] of Object.entries(this.skillCooldowns) as [CombatAction, number | undefined][]) {
      if (remaining === undefined) continue;
      const prevSec = Math.ceil(remaining);
      const next = Math.max(0, remaining - dt);
      const nextSec = next <= 1e-10 ? 0 : Math.ceil(next);
      if (next <= 1e-10) delete this.skillCooldowns[action];
      else this.skillCooldowns[action] = next;
      if (prevSec !== nextSec) secondChanged = true;
    }
    return secondChanged;
  }

  private advancePursuit(p: Profile, battle: Combat, dt: number) {
    const stepSeconds = 0.25;
    this.pursuitElapsed += dt;
    if (!p.map || this.pursuitElapsed < stepSeconds) return;
    this.pursuitElapsed %= stepSeconds;
    const living = encounterEnemies(p).filter((_, index) => battle.enemies[index]?.health > 0);
    const enemies = pursuePlayer(p.map, living, p.position);
    if (enemies === p.map.enemies) return;
    const candidate = structuredClone(p);
    candidate.map!.enemies = enemies;
    return candidate;
  }

  tick = (dt: number) => {
    if (!this.profile || this.busy || this.screen !== "world" || !Number.isFinite(dt) || dt <= 0) return;
    const p = this.currentProfile!;
    if (!this.combat) this.tickTownResidents(p, dt);
    const recovered = this.regenerate(p, dt);
    const battle = this.combat;
    if (battle) {
      if (recovered?.hp !== undefined) {
        battle.health = recovered.hp;
        if (battle.health > 0) battle.playerDeadly = false;
      }
      if (recovered?.stamina !== undefined) battle.stamina = recovered.stamina;
      const prevSecs = Object.fromEntries(
        Object.entries(battle.cooldowns).map(([k, v]) => [k, v ? Math.ceil(v) : 0]),
      );
      const pursuit = this.advancePursuit(p, battle, dt);
      const world = pursuit ?? p;
      const reachable = encounterEnemies(world).map(
        (enemy) => !!world.map && inEnemyReach(world.map, enemy, world.position),
      );
      const events = battle.advance(dt, (index) => reachable[index] ?? false);
      const secondChanged = (Object.keys({ ...prevSecs, ...battle.cooldowns }) as CombatAction[]).some((k) => {
        const prev = prevSecs[k] ?? 0;
        const curr = battle.cooldowns[k] ? Math.ceil(battle.cooldowns[k]!) : 0;
        return prev !== curr;
      });
      this.skillCooldowns = { ...battle.cooldowns };
      this.loadedSkill = battle.loadedSkill;

      if (events.length || !battle.active || recovered) {
        this.update(
          (candidate) => {
            if (pursuit) candidate.map = pursuit.map;
            this.applyBattleEvents(candidate, battle, events, recovered);
          },
          () => {
            if (battle.won && Object.keys(this.profile?.snapshot.pending ?? {}).length) this.openPanel("loot");
          },
        );
      } else if (this.tickMovement(p, dt, pursuit)) {
        return;
      } else if (secondChanged) this.publish();
      return;
    }
    const cooldownChanged = this.tickCooldowns(dt);
    if (recovered) this.update((candidate) => Object.assign(candidate, recovered));
    else if ((!this.panel && this.tickWildlife(p, dt)) || this.tickMovement(p, dt)) return;
    else if (cooldownChanged) this.publish();
  };

  private interact = (target?: Landmark) => {
    const p = this.currentProfile;
    if (!p || !p.map || this.busy) return;
    if (this.combat?.active) {
      this.actions.attackEnemy(String(this.combat.target));
      return;
    }
    if (Object.keys(p.pending).length) {
      this.openPanel("loot");
      this.saveWalkingPosition();
      return;
    }
    const place = target ?? this.nearby(p);
    const door = p.map.doors?.find((entry) => distance(entry, p.position) <= 1);
    if (place?.id === "return" && p.room === 1) {
      this.openService(place);
    } else if (door && (!place || ["return", "exit"].includes(place.id))) {
      this.update((candidate) => this.crossDoor(candidate, door));
    } else if (place) this.openService(place);
  };

  private useTonic() {
    const battle = this.combat;
    this.update((p) => {
      if (!p.tonics) throw new Error("No Healing Tonics remain.");
      if ((battle?.health ?? p.hp) >= healableLife(p)) throw new Error("Unwounded Life is already full.");
      p.tonics--;
      if (battle) {
        p.hp = battle.useTonic();
        p.battle = battle.snapshot();
        this.appendLog(p, "combat", "You drink a Healing Tonic.");
      } else {
        p.hp = Math.min(healableLife(p), p.hp + tonicHealing);
        this.appendLog(p, "general", "You drink a Healing Tonic.");
      }
    });
  }

  private queueCombat(command: CombatCommand) {
    if (command === "tonic") {
      this.useTonic();
      return;
    }
    const p = this.currentProfile;
    if (!p || this.busy || this.loadedSkill) return;
    const battle = this.combat;
    if (!battle?.active) {
      if (!this.canUseSkill(p, command)) throw new Error("This action is unavailable.");
      if (command === "attack") return;
      if (command === "windmill") {
        const adjacent = p.map?.enemies.find((enemy) => distance(p.position, enemy) <= 1);
        if (adjacent) {
          this.update(
            (candidate) => this.engageAndAttack(candidate, adjacent, "windmill"),
            () => {
              if (this.combat?.won && Object.keys(this.profile?.snapshot.pending ?? {}).length) this.openPanel("loot");
            },
          );
          return;
        }
      }
      this.loadedSkill = command;
      if (command === "counterattack") this.clearMovement();
      this.publish();
      return;
    }
    if (command !== "attack" && command !== "windmill") {
      this.update((candidate) => {
        if (!battle.loadSkill(command)) throw new Error("This action is unavailable.");
        if (battle.loadedSkill === "counterattack") this.clearMovement();
        this.applyBattleEvents(candidate, battle, battle.events);
      });
      return;
    }
    this.update(
      (candidate) => {
        if (!battle.canQueue(command)) throw new Error("This action is unavailable.");
        battle.executeAttack(battle.target, command);
        this.applyBattleEvents(candidate, battle, battle.events);
      },
      () => {
        if (battle.won && Object.keys(this.profile?.snapshot.pending ?? {}).length) this.openPanel("loot");
      },
    );
  }

  private choose = (id: string, source?: Panel) => {
    const p = this.currentProfile;
    if (source === "service" && (!p || !this.service || this.combat || distance(p.position, this.service) > 1)) {
      this.error = "Move closer to interact.";
      this.publish();
      return;
    }
    if (id === "reset-bindings") {
      this.actions.updateSettings({ bindings: defaultBindings });
      return;
    }
    if (!p || this.busy) return;
    if (id === "tonic") {
      this.useTonic();
      return;
    }
    if (id === "arrival-talk") {
      void this.perform(async () => {
        const story = await createDialogue("arrival");
        const dialogue = advanceDialogue(story);
        const candidate = structuredClone(p);
        candidate.arrivalText = dialogue.lines.join("\n");
        candidate.dialogue = saveDialogue(story);
        this.appendLog(candidate, "general", ...dialogue.lines);
        await this.commit(candidate);
      });
      return;
    }
    if (id === "arrive") {
      void this.perform(async () => {
        const candidate = structuredClone(p);
        arrive(candidate, "lantern_rest");
        delete candidate.dialogue;
        this.appendLog(candidate, "general", "You enter Lantern Rest.");
        await this.commit(candidate);
        this.screen = "world";
      });
      return;
    }
    if (id === "collect-open") {
      this.openPanel("loot");
      return;
    }
    if (id === "shop" || id === "study") {
      this.serviceMode = id;
      this.publish();
      return;
    }
    if (id.startsWith("ink:")) {
      if (!p.dialogue) return;
      void this.perform(async () => {
        const dialogue = await restoreDialogue(p.dialogue!);
        const nextView = chooseDialogue(dialogue, Number(id.slice(4)));
        const candidate = structuredClone(p);
        candidate.dialogue = saveDialogue(dialogue);
        this.appendLog(candidate, "general", ...nextView.lines);
        await this.commit(candidate);
        this.dialogueView = nextView;
      });
      return;
    }
    const sourcePanel = source ?? this.panel;
    const closes = ["enter", "travel", "complete", "retreat"].includes(id.split(":")[0]);
    this.update(
      (candidate) => this.applyService(candidate, id),
      closes
        ? () => this.closePanelAfterTransition(sourcePanel)
        : id.startsWith("treasure") && !p.treasure
          ? () => this.openPanel("loot")
          : undefined,
    );
  };

  private applyService(p: Profile, id: string) {
    const [action, arg] = id.split(":");
    switch (action) {
      case "enter": {
        if (p.location !== "lantern_rest" && p.location !== "spindle_hollow") return;
        p.origin = p.location;
        if (p.thresholdVersion !== 3 || !p.completions) {
          this.resetThreshold(p);
          p.thresholdVersion = 3;
          if (p.completions) {
            p.cleared = Array.from({ length: THRESHOLD_ROOM_COUNT }, (_, index) => index + 1);
            p.treasure = true;
          }
        }
        const fromSpindleHollow = p.origin === "spindle_hollow";
        arrive(p, "threshold", fromSpindleHollow ? THRESHOLD_ROOM_COUNT : 1);
        if (p.map) {
          const portal = fromSpindleHollow ? p.map.exit : p.map.entry;
          p.position = { x: portal.x + 1, y: portal.y };
          rememberThresholdVisibility(p);
        }
        this.appendLog(p, "general", "You descend into the Threshold.");
        return;
      }
      case "gate-register":
        if ((p.location === "lantern_rest" || p.location === "spindle_hollow") && !p.gates.includes(p.location)) {
          p.gates.push(p.location);
          this.appendLog(p, "general", `${townNames[p.location]} Moon Gate registered.`);
        }
        return;
      case "travel": {
        const town = arg as Town;
        if (!p.gates.includes(town)) throw new Error("That gate has not been registered.");
        this.arriveAtTownLandmark(p, town, "gate");
        this.appendLog(p, "general", `The Moon Gate carries you to ${townNames[town]}.`);
        return;
      }
      case "starter-sword":
      case "starter-armor": {
        const item = action === "starter-sword" ? starterItems.sword : starterItems.armor;
        if (!addItem(p.inventory, item)) throw new Error("No room for this item, or you already own it.");
        equipItem(p.inventory, item.id, equipOptionsFor(item));
        this.appendLog(p, "general", `You received and equipped ${item.name}.`);
        this.unlockEquipmentMasteries(p);
        return;
      }
      case "take-sword":
      case "return-sword": {
        const item = swordItems.find((item) => item.id === arg);
        if (!item || (action === "take-sword" ? !addItem(p.inventory, item) : !removeItem(p.inventory, item.id))) {
          throw new Error("This weapon cannot be changed right now.");
        }
        this.appendLog(
          p,
          "general",
          action === "take-sword" ? `${item.name} packed into your satchel.` : `${item.name} returned to the rack.`,
        );
        return;
      }
      case "equip": {
        if (this.combat) throw new Error("Change equipment between encounters.");
        const item = p.inventory.items.find((value) => value.id === arg);
        if (!item) return;
        if (item.equipped) {
          const rest = p.inventory.items.filter((value) => value.id !== item.id);
          const inventory = { ...p.inventory, items: rest };
          if (
            !addItem(inventory, {
              ...item,
              equipped: false,
              accessorySlot: undefined,
              handSlot: undefined,
            })
          )
            throw new Error("Make room in your bag first.");
          p.inventory = inventory;
        } else if (!equipItem(p.inventory, item.id, equipOptionsFor(item))) {
          throw new Error("This item cannot be equipped.");
        } else {
          this.unlockEquipmentMasteries(p);
        }
        return;
      }
      case "equip-offhand": {
        if (this.combat) throw new Error("Change equipment between encounters.");
        const item = p.inventory.items.find((value) => value.id === arg);
        if (!item || !isOneHandedSword(item)) throw new Error("Only one-handed swords can be equipped in the off hand.");
        if (!equipItem(p.inventory, item.id, equipOptionsFor(item, "off_hand"))) {
          throw new Error("This item cannot be equipped.");
        }
        this.unlockEquipmentMasteries(p);
        return;
      }
      case "buy": {
        const item = shopItems.find((entry) => entry.id === arg);
        if (!item || p.gold < item.price) throw new Error("You do not have enough gold.");
        const entry = shopInventoryItem(item);
        if (!addItem(p.inventory, entry)) throw new Error("Your bag has no suitable space.");
        p.gold -= item.price;
        this.appendLog(p, "general", `You bought ${item.name}.`);
        return;
      }
      case "buy-tonic":
        if (p.gold < 8) throw new Error("You need 8 gold.");
        p.gold -= 8;
        p.tonics++;
        this.appendLog(p, "general", "You bought a Healing Tonic.");
        return;
      case "buy-pouch":
        if (!addPouch(p, arg as keyof typeof pouches)) throw new Error("This pouch requires more room or gold.");
        this.appendLog(p, "general", "You bought a gold pouch.");
        return;
      case "pouch":
        if (p.gold < 18 || p.inventory.height >= 12) throw new Error("Bag expansion is unavailable.");
        p.gold -= 18;
        p.inventory.height++;
        this.appendLog(p, "general", "Your bag has another row of space.");
        return;
      case "heal":
        p.hp = maxLife(p);
        p.wounds = 0;
        p.deadly = false;
        this.appendLog(p, "general", "You rest until your strength returns.");
        return;
      case "repair": {
        const maximum = (item: Profile["inventory"]["items"][number]) =>
          shopItems.find((entry) => entry.id === item.id)?.max_durability ?? maxDurability(item);
        const worn = p.inventory.items.filter(
          (item) => item.durability !== undefined && item.durability < maximum(item),
        );
        if (!worn.length) {
          this.appendLog(p, "general", "Your equipment is in good repair.");
          return;
        }
        const cost = worn.reduce((sum, item) => sum + Math.ceil((maximum(item) - item.durability!) / 100) * 2, 0);
        if (p.gold < cost) throw new Error(`Repairs cost ${cost} gold.`);
        p.gold -= cost;
        for (const item of worn) item.durability = maximum(item);
        this.appendLog(p, "general", "The blacksmith repairs your equipment.");
        return;
      }
      case "deposit":
      case "withdraw":
      case "craft": {
        const economy = {
          gold: p.gold,
          bankGold: p.bank,
          health: p.hp,
          tonics: p.tonics,
          materials: p.materials,
        };
        const deposit = action === "deposit";
        const result =
          action === "craft"
            ? craft(economy, arg, healableLife(p))
            : transferGold(economy, arg === "all" ? (deposit ? p.gold : p.bank) : Number(arg), deposit);
        if (!result) throw new Error("You lack the resources or space for that action.");
        p.gold = result.gold;
        p.bank = result.bankGold;
        p.hp = result.health;
        p.materials = result.materials as Profile["materials"];
        this.appendLog(p, "general", action === "craft" ? `${itemName(arg)} complete.` : "Gold transferred.");
        return;
      }
      case "harvest": {
        const location = `${p.location}:${this.service?.x},${this.service?.y}`;
        const time = this.now();
        const old = p.harvests[location] ?? { count: 5, at: time };
        const regrown = Math.max(0, Math.floor((time - old.at) / 300000));
        const count = Math.min(5, old.count + regrown);
        if (!count) throw new Error("This tree needs more time to regrow.");
        const gathers = (old.gathers ?? 0) + 1;
        p.harvests[location] = {
          count: count - 1,
          at: count === 5 ? time : old.at + regrown * 300000,
          gathers,
        };
        const stats = this.battleStats(p);
        const roll = Alea(p.seed, location, gathers)();
        const amount =
          roll < stats.huge_lucky_gather ? 20 : roll < stats.huge_lucky_gather + stats.lucky_gather ? 2 : 1;
        p.materials.firewood += amount;
        this.appendLog(
          p,
          "general",
          amount === 1 ? "You collect a piece of firewood." : `Lucky gather! You collect ${amount} firewood.`,
        );
        return;
      }
      case "practice": {
        const sword = p.inventory.items.find(
          (item) => item.equipped && equipmentSlot(item) === "main_hand" && (item.durability ?? 1) > 0,
        );
        if (!sword) throw new Error("Equip a usable weapon before practicing.");
        if (p.skills.combat_mastery?.rank === "novice") p.skills = recordTraining(p.skills, ["attack"]);
        this.appendLog(p, "character", `${sword.name} strikes the practice post.`);
        return;
      }
      case "learn": {
        if (!schoolTeachableSkills.includes(arg as SchoolTeachableSkill)) return;
        const skill = skillCatalog[arg];
        if (!skill) return;
        const progress = p.skills[arg];
        if (progress && progress.rank !== "novice") return;
        if (
          !this.panels.includes("service") ||
          this.service?.id !== "school" ||
          this.serviceMode !== "study" ||
          distance(p.position, this.service) > 1 ||
          this.combat
        )
          return;
        p.skills[arg] = { rank: "F", training: {} };
        this.appendLog(p, "character", `You learn ${skill.name} at rank F.`);
        return;
      }
      case "quest": {
        if (
          !this.panels.includes("service") ||
          this.service?.id !== "school" ||
          distance(p.position, this.service) > 1 ||
          this.combat
        )
          return;
        if (arg === "smash-accept" && !p.skills.smash && !p.quests?.smash) {
          (p.quests ??= {}).smash = { status: "active", grayWolvesDefeated: 0 };
          this.appendLog(
            p,
            "general",
            "Quest accepted: Smash Trial — Defeat 5 Gray Wolves and return to the School.",
          );
          return;
        }
        if (
          arg === "smash-claim" &&
          !p.skills.smash &&
          p.quests?.smash?.status === "active" &&
          p.quests.smash.grayWolvesDefeated >= 5
        ) {
          p.quests.smash.status = "completed";
          p.skills.smash = { rank: "F", training: {} };
          this.appendLog(p, "character", "You complete the Smash Trial and learn Smash at rank F.");
        }
        return;
      }
      case "advance": {
        const progress = p.skills[arg];
        const next = progress && rankUp(arg, progress, p.ap);
        if (!next) throw new Error("More training or AP is required.");
        p.skills[arg] = next.skill;
        p.ap = next.ap;
        this.appendLog(p, "character", `${skillCatalog[arg].name} advances to ${next.skill.rank}.`);
        return;
      }
      case "slot": {
        const index = Number(arg);
        if (index >= 0 && index < p.quickSlots.length) p.quickSlots[index] = p.quickSlots[index] ? "" : "tonic";
        return;
      }
      case "treasure": {
        const vault = p.thresholdVersion ? THRESHOLD_ROOM_COUNT : 9;
        if (p.location !== "threshold" || p.room !== vault || p.treasure || !thresholdCleared(p)) return;
        if (Object.keys(p.pending).length) throw new Error("Take the remaining loot before opening a chest.");
        const rewards = [
          { gold: 60, tonic: 3 },
          { gold: 45, cobweb: 6 },
          { gold: 50, cloth: 4 },
          { gold: 70, fish: 8 },
          { gold: 85, fiber: 5 },
        ];
        const chest = rewards[Number(arg ?? "1") - 1];
        if (!chest) return;
        p.treasure = true;
        p.pending = Object.fromEntries(Object.entries(chest)) as Profile["pending"];
        this.appendLog(p, "general", "The Signal Cache opens. Only one chest may be claimed per run.");
        return;
      }
      case "retreat": {
        const interiorEntrance = p.map?.landmarks.find((place) => place.id === "return");
        if (
          p.location !== "threshold" ||
          p.room !== 1 ||
          this.combat ||
          Object.keys(p.pending).length > 0 ||
          !interiorEntrance ||
          distance(p.position, interiorEntrance) > 1
        )
          return;
        this.arriveAtTownLandmark(p, p.thresholdVersion ? "lantern_rest" : p.origin, "dungeon");
        this.appendLog(p, "general", "You return through the entrance passage.");
        return;
      }
      case "complete": {
        if (p.thresholdVersion) {
          const exit = p.map?.landmarks.find((place) => place.id === "far-exit");
          if (
            p.location !== "threshold" ||
            p.room !== THRESHOLD_ROOM_COUNT ||
            this.combat ||
            !exit ||
            distance(p.position, exit) > 1 ||
            !canLeaveForSpindleHollow(p)
          )
            return;
          if (p.origin === "lantern_rest" && !p.completions) p.completions++;
          this.arriveAtTownLandmark(p, "spindle_hollow", "dungeon");
          this.appendLog(p, "general", "You reach Spindle Hollow.");
          return;
        }
        if (!p.treasure || Object.keys(p.pending).length)
          throw new Error("Collect or leave the treasure before exiting.");
        p.completions++;
        arrive(p, p.origin === "lantern_rest" ? "spindle_hollow" : "lantern_rest");
        this.appendLog(p, "general", `You reach ${townNames[p.location as Town]}.`);
        return;
      }
    }
  }

  private closePanelAfterTransition(source?: Panel) {
    this.panels = this.panels.filter((id) => id !== "service" && id !== source && id !== "loot");
    this.service = undefined;
    this.dialogueView = undefined;
    this.clearMovement();
  }

  readonly actions: GameActions = {
    navigate: (screen) => {
      if (this.busy) return;
      this.clearMovement();
      this.panels = [];
      this.service = undefined;
      this.dialogueView = undefined;
      this.screen = screen;
      this.error = "";
      if (screen === "title") {
        void this.perform(async () => {
          if ((this.walkingPosition || this.combat) && this.profile) {
            const p = structuredClone(this.currentProfile!);
            if (this.combat) p.battle = this.combat.snapshot();
            await this.commit(p);
          }
          await this.saves.setSetting("active", null);
        });
      } else this.publish();
    },
    create: (form) => {
      const name = form.name.trim();
      const candidate = { ...form, name };
      void this.perform(async () => {
        if (!validForm(candidate)) throw new Error("Choose a valid name and character appearance.");
        if (this.records.length >= 20) throw new Error("All 20 character slots are occupied.");
        const id = crypto.randomUUID();
        const seed = (crypto.getRandomValues(new Uint32Array(1))[0] % 2147483646) + 1;
        const snapshot = newProfile(candidate, seed, this.now());
        syncStacks(snapshot);
        const record = await this.saves.save({ id, name, snapshot }, 0, true);
        this.adopt(record, true);
      });
    },
    load: (id) => {
      void this.perform(async () => {
        const record = await this.saves.load(id);
        if (!record || !validateProfile(record.snapshot)) throw new Error("This character could not be opened.");
        await this.openCharacter(record, true);
      });
    },
    deleteCharacter: (id) => {
      void this.perform(async () => {
        const record = this.records.find((item) => item.id === id);
        if (!record) return;
        await this.saves.delete(id, record.revision);
        this.records = this.records.filter((item) => item.id !== id);
        if (this.profile?.id === id) {
          this.profile = undefined;
          this.combat = undefined;
        }
      });
    },
    panel: (panel) => {
      if (this.screen !== "world" || (panel === "debug" && !import.meta.env.DEV)) return;
      if (!panel) return this.closePanel();
      this.openPanel(panel);
      this.saveWalkingPosition();
    },
    closePanel: (panel) => this.closePanel(panel),
    combat: (command) => this.queueCombat(command),
    cancelLoadedSkill: () => {
      if (this.screen !== "world" || !this.profile || !this.loadedSkill) return;
      if (this.busy) {
        this.pendingSkillCancel = { characterId: this.profile.id, skill: this.loadedSkill };
      } else if (this.combat) {
        const battle = this.combat;
        this.update((candidate) => {
          battle.unloadSkill();
          this.loadedSkill = null;
          candidate.battle = battle.snapshot();
        });
      } else {
        this.loadedSkill = null;
        this.publish();
      }
    },
    useQuickSlot: (index) => {
      if (this.profile?.snapshot.quickSlots[index] !== "tonic") return false;
      this.useTonic();
      return true;
    },
    assignSkillSlot: (index, skillId) => {
      const profile = this.profile?.snapshot;
      if (!profile || skillSlotKeys[index] === undefined || (profile.skillSlots?.[index] ?? null) === skillId) return;
      if (skillId !== null && (!Object.hasOwn(profile.skills, skillId) || !Object.hasOwn(skillCommands, skillId)))
        return;
      this.update((p) => {
        p.skillSlots ??= emptySkillSlots();
        p.skillSlots[index] = skillId;
      });
    },
    moveSkillSlot: (from, to) => {
      if (
        from === to ||
        skillSlotKeys[from] === undefined ||
        skillSlotKeys[to] === undefined ||
        !this.profile?.snapshot.skillSlots?.[from]
      )
        return;
      this.update((p) => {
        if (!p.skillSlots) return;
        [p.skillSlots[from], p.skillSlots[to]] = [p.skillSlots[to], p.skillSlots[from]];
      });
    },
    useSkillSlot: (index) => {
      const p = this.currentProfile;
      const skill = p?.skillSlots?.[index];
      const command = skill ? skillCommands[skill] : undefined;
      if (!p || this.busy || this.screen !== "world" || !command) return false;
      if (!this.canUseSkill(p, command)) return false;
      this.queueCombat(command);
      return true;
    },
    target: (id) => {
      const index = Number(id);
      if (this.combat?.enemies[index]?.health) {
        this.combat.target = index;
        this.publish();
      }
    },
    clickAttack: throttle((enemyId?: string) => {
      if (enemyId !== undefined) this.actions.attackEnemy(enemyId);
      else if (this.combat?.active) this.queueCombat("attack");
    }, { wait: 500, leading: true, trailing: false }),
    attackEnemy: (enemyId) => {
      const p = this.currentProfile;
      if (!p?.map || this.busy) return;
      const mapEnemy = this.findEnemyInMap(p, enemyId);
      if (!mapEnemy) return;
      this.clearMovement();
      if (this.combat?.active) {
        const index = encounterEnemies(p).findIndex((entry) => entry.id === mapEnemy.id);
        if (index < 0 || !this.combat.enemies[index]?.health) return;
        this.combat.target = index;
      }
      if (distance(p.position, mapEnemy) <= 1) {
        this.update(
          (candidate) => {
            const target = this.findEnemyInMap(candidate, mapEnemy.id);
            if (target) this.engageAndAttack(candidate, target);
          },
          () => {
            if (this.combat?.won && Object.keys(this.profile?.snapshot.pending ?? {}).length) this.openPanel("loot");
          },
        );
        return;
      }
      this.approach(p, mapEnemy);
      this.publish();
    },
    choose: this.choose,
    takeLoot: (ids) => {
      const pending = this.profile?.snapshot.pending;
      if (!this.panels.includes("loot") || !pending) return;
      const selected = ids ? new Set(ids) : undefined;
      const items = Object.keys(pending).filter((id) => !selected || selected.has(id));
      if (!items.length) return;
      this.update(
        (p) => {
          for (const id of items) {
            const quantity = p.pending[id];
            if (id === "gold") p.gold += quantity;
            else if (id === "tonic") p.tonics += quantity;
            else if (Object.hasOwn(p.materials, id)) p.materials[id as Material] += quantity;
            delete p.pending[id];
          }
          this.appendLog(p, "general", "You take the loot.");
        },
        () => {
          if (this.panels.includes("loot") && !Object.keys(this.profile?.snapshot.pending ?? {}).length)
            this.closePanel("loot");
        },
      );
    },
    equipToSlot: (id, slot) => this.update((p) => {
      if (this.combat) throw new Error("Change equipment between encounters.");
      const item = p.inventory.items.find((entry) => entry.id === id && !entry.equipped);
      if (!item || !equipItem(p.inventory, id, equipOptionsFor(item, slot)))
        throw new Error("This gear cannot fit there. Check the slot and available bag space.");
      this.unlockEquipmentMasteries(p);
    }),
    moveItem: (id, x, y) =>
      this.update((p) => {
        if (this.combat || !moveItem(p.inventory, id, x, y)) throw new Error("This item cannot fit there.");
      }),
    interact: () => this.interact(),
    updateSettings: (values) => {
      const newSettings = { ...this.settings, ...values };
      if (values.bindings) {
        const keys = Object.values(values.bindings).map((key) => key.toLowerCase());
        if (new Set(keys).size !== keys.length || keys.some(reservedKey)) {
          this.error = "That key is already assigned or reserved.";
          this.publish();
          return;
        }
        newSettings.bindings = Object.fromEntries(
          Object.entries(values.bindings).map(([id, key]) => [id, key.toLowerCase()]),
        );
      }
      this.settings = newSettings;
      this.publish();
      void this.saves.setSetting("preferences", newSettings).catch((error) => {
        this.error = String(error);
        this.publish();
      });
    },
  };

  pause = () => {
    this.clearMovement();
    this.saveWalkingPosition();
  };
}
