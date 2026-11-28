# Rebirth Dungeon architecture

## Web runtime

`src/main.tsx` mounts `src/app/App.tsx`. `GameSession` in
`src/game/core/session.ts` owns commands, projected UI state and the active
character. The application drives a bounded simulation tick and pauses on
focus loss or document hiding. The session's Zustand store supplies DOM and
canvas projections.

| Path | Responsibility |
| --- | --- |
| `src/app/contracts.ts` | Shared view and semantic action interfaces |
| `src/app/useGameHotkeys.ts` | Screen-aware shortcuts and remappable game bindings |
| `src/game/core/` | Character profiles, session coordination and service actions |
| `src/game/systems/` | ATB, inventory transactions and economy |
| `src/game/world/world.ts` | ROT maps, FOV, lighting, paths, names and schedulers |
| `src/game/ecs/map-entities.ts` | Active Miniplex world, landmark and enemy lookup, and resident movement |
| `src/game/world/movement.ts` | Continuous player motion, swept collision and click routes |
| `src/game/world/ldtk-town.ts` | Town terrain, spawn and landmark import from the LDtk project |
| `src/game/content/` | Skill, enemy, item data and Ink continuation adapter |
| `src/game/content/level-experience.ts` | Normal level thresholds, level lookup and XP meter projection |
| `src/game/persistence/` | Dexie transactions, revisions, settings and local checkpoints |
| `src/render/WorldCanvas.tsx` | `@pixi/react` application, tilemap, viewport and actor presentation |
| `src/render/PlayerFigure.ts` | Character appearance layers and distance-driven playback of the four Aseprite walk poses |
| `src/ui/` | HeroUI title, creation, HUD, panels and controls |
| `src/ui/GameDialog.tsx` | Nonmodal window focus, pointer routing, and wmkit window movement |
| `src/ui/WorldDialogue.tsx` | HeroUI world interactions anchored to the canvas |
| `src/ui/GameLog.tsx` | Category tabs, timestamps and retained log display |
| `src/ui/GameMenu.tsx` | Live vital meters and game panel buttons |
| `src/ui/InventoryGrid.tsx` | React DnD and keyboard input for grid placement |
| `src/ui/ActionBar.tsx` | Shared exploration and combat slots with drag-and-drop assignment |
| `tools/web/pack-assets.mjs` | Reproducible original asset copy, Pixi atlas and hash manifest |
| `tests/web/` | Vitest and fast-check model and adapter checks |

Each session creates a Miniplex world when a character opens a map. Landmark
queries power Nearby and click-to-approach. Enemy clicks resolve against live
entities that are synchronized by saved ID after each successful commit. The
roaming system moves resident entities in spawn order and publishes their
positions to the canvas. Reopening a character or changing maps rebuilds the
world from the saved map and authored resident spawns.

ROT map generation isolates its
global RNG state. The LDtk importer translates authored towns into the same
map representation used by pathfinding and rendering. Renderer objects and
GSAP timelines stay outside saved profiles. React consumes projections and
issues semantic commands. Animation completion never grants gameplay rewards.

UI components use Tailwind utilities in their markup. The game stylesheet
holds font declarations, shared page defaults, and native meter styling.

Player positions use fractional world coordinates. Integer positions are cell
centers. Keyboard and pointer movement sweep the same footprint against solids.
Ground clicks use a straight segment where possible and collision-tested A*
waypoints around obstacles. Entering a dungeon cell updates fog, room ownership
and pursuit. The renderer follows the player's position each frame.

LDtk resident markers provide spawn positions. The session simulates their
movement on a separate seeded stream and publishes it to a dedicated canvas
layer. Live resident positions are transient and leave town services and player
pathfinding accessible.

The Threshold's continuous floor shares one layout and exploration record per
run. Room ownership determines encounter participants. Winning an encounter
removes that room's enemies and opens its corridor in the same saved command.
The viewport fits the full floor and draws its visible and explored tiles.
See [save ownership](web-saves.md) and [dependency ownership](web-dependencies.md).
