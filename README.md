# Rebirth Dungeon

A keyboard-friendly science-fantasy dungeon crawler built with Vite, TypeScript,
React, HeroUI and PixiJS through `@pixi/react`.

## Run

Use Node 24 or 26+ and pnpm 12.6.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite. Create a character, speak with Ilex, and
explore Lantern Rest, Spindle Hollow and the Threshold. Hold WASD or the arrow keys to walk freely and combine directions to move
diagonally. During an encounter, you can keep walking or click open ground to reposition. Engaged enemies chase you and can land melee attacks once they reach an adjacent tile. Click a spot on the ground to walk there, or click a landmark
to approach and interact. E/Enter interacts with a nearby landmark.
In Inventory, drag items between cells or use the arrow keys and Enter to move
them. Game windows can stay open together while you explore. Press a panel’s letter shortcut again to close that panel, even when another window is in front. Drag a title bar to move a window, click a window to bring it forward, and press Escape to close the front window. Change game shortcuts in Settings.

In the development server, press **Shift + Backquote** to open the
debug menu. Add gold, healing tonics, or AP, equip gear from the catalog, or
grant a skill at a chosen rank. Changes save to the active character. Press
Escape or the shortcut again to close it. Production builds exclude these tools.

The town camera supports panning and zooming. Create a new character
to start in the current IndexedDB save store.

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm preview
```

`dev` and `build` reproduce the web asset pack from the retained original art,
fonts, palette and Ink stories. Build output is in `dist/`.

## Project

- `src/game/` contains simulation, world generation, content and persistence.
- `src/render/` contains the Pixi scene, tilemap, camera and animation adapter.
- `src/ui/` contains HeroUI screens and keyboard-friendly menus.
- `assets/`, `palette/` and `inspiration/` retain art sources and licenses.
- `tools/web/` contains asset packing and browser verification.
- `tests/web/` contains Vitest and fast-check suites.

Read the [documentation index](docs/README.md), [web tooling](docs/web-tooling.md),
[implementation status](docs/implementation-status.md),
[save guide](docs/web-saves.md) and [migration plan](docs/web-migration-plan.md).
