# AGENTS.md — Rebirth Dungeon

Guidance for coding agents working on **Rebirth Dungeon**, a 3D first-person dungeon crawler with RPG mechanics built with **Wails v3 (Go)**, **React 18 + TypeScript + Vite 8**, **Babylon.js 9**, **Tailwind CSS v4 + shadcn/ui (`base-nova` / `@base-ui/react`)**, and **Sculta MCP** (`.glb` 3D assets).

## Architecture Overview

- **Native Desktop Host (`/`)**: Wails v3 Go app ([main.go](main.go)) with native macOS cursor locking ([cursorservice.go](cursorservice.go), [cursorlock_darwin.m](cursorlock_darwin.m)).
- **3D Engine (`frontend/src/game/`)**: Imperative Babylon.js 9 scene mounted inside [BabylonCanvas.tsx](frontend/src/components/BabylonCanvas.tsx). Do **not** introduce React-wrapped 3D renderers (like `react-babylonjs`); keep the 60 FPS WebGL loop imperative and React purely for HUD/menus.
- **Keyboard Input (`frontend/src/game/inputManager.ts`)**: Centralized action-mapped `InputManager` backed by Zod-validated `keybindings` in [gameStore.ts](frontend/src/store/gameStore.ts) (`moveForward`/`moveBackward`/`moveLeft`/`moveRight`, `interact`, `pause`, `toggleInspector`) with context gating (`"gameplay"` | `"paused"` | `"inspector"`). Add all new keyboard shortcuts as `InputAction` entries here rather than scattering `window.addEventListener("keydown", ...)` calls or adding a React hotkey library.
- **UI Layer (`frontend/src/components/`)**: Floating HUD and menus built with shadcn/ui (`@base-ui/react`, `lucide-react`, semantic Tailwind v4 tokens in [index.css](frontend/src/index.css)).
- **3D Assets (`frontend/public/models/`)**: Modular watertight `.glb` models authored with the **Sculta MCP** server.

---

## When to Use the High-Impact Libraries

These five libraries are installed **and actively wired into the game**. Use them consistently for all new gameplay, physics, AI, RPG data, and debugging work instead of writing ad-hoc alternatives.

### 1. `zustand` (+ `immer`) — Game ↔ React State Bridge
- **Location**: [frontend/src/store/gameStore.ts](frontend/src/store/gameStore.ts)
- **Use when**:
  - Sharing any state between Babylon's 60 FPS loop and React UI/HUD/menus (player HP/mana/stamina, inventory, buffs, interaction prompts, enemy aggro/boss bars, damage flashes, pause/inspector flags, user settings).
  - Triggering UI updates from scene events or letting UI buttons/sliders read or update gameplay settings (e.g., mouse sensitivity).
- **Rules**:
  - Inside Babylon's `onBeforeRenderObservable` and DOM/game event listeners, always access state via `useGameStore.getState()` — avoid prop-drilling callbacks through React or capturing stale state in closures.
  - Inside React components, subscribe with flat atomic selectors (`useGameStore((s) => s.player.hp)`) to avoid unnecessary re-renders.
  - Use Immer draft mutations inside store actions for nested RPG state.
  - Keep Babylon objects (`Scene`, `Mesh`, `Vector3`, `PhysicsBody`) **out** of Zustand; store only plain serializable state.

### 2. `zod` (v4) — RPG Schemas, Tuning Data & Save Validation
- **Location**: [frontend/src/game/schemas.ts](frontend/src/game/schemas.ts)
- **Use when**:
  - Adding new RPG entities or balancing tables: enemy stats, player base stats, weapons/armor/items, loot tables, dungeon room/floor configs, user settings, or serialized save-game payloads.
- **Rules**:
  - Define the Zod schema first and derive TypeScript types via `z.infer<typeof MySchema>` rather than maintaining duplicate interfaces.
  - Validate static configs at module load with `.parse(...)` so invalid tuning values fail fast.
  - Validate runtime inputs, settings updates, and loaded save files with `.safeParse(...)`.
  - Follow Zod v4 conventions (e.g., top-level format validators and `error` instead of legacy `message`).

### 3. `@babylonjs/havok` — 3D Physics, Character Movement & Hitboxes
- **Location**: [frontend/src/game/physicsWorld.ts](frontend/src/game/physicsWorld.ts)
- **Use when**:
  - Driving player movement, floor grounding, stairs/ramps, wall sliding, and knockback impulses (`PhysicsCharacterController`).
  - Adding static dungeon geometry colliders (`PhysicsAggregate` with `mass: 0`), toggleable barriers like doors/gates (`filterCollideMask` / `filterMembershipMask`), melee/ranged raycasts or shape casts, projectiles, destructible props, or physical loot drops.
- **Rules**:
  - Keep `"@babylonjs/havok"` in `optimizeDeps.exclude` in [frontend/vite.config.ts](frontend/vite.config.ts) so Vite serves the Havok `.wasm` correctly in dev mode.
  - Always keep **both** side-effect imports in `physicsWorld.ts`:
    - `import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";`
    - `import "@babylonjs/core/Physics/v2/physicsEngineComponent";`
  - Cache the `HavokPhysics()` initialization promise at module scope (prevents double-init issues under React StrictMode) and dispose aggregates/controllers when the scene disposes.
  - Use solid box colliders (non-zero thickness) for floors rather than zero-thickness ground planes.

### 4. `recast-navigation` — NavMesh Pathfinding & Dynamic Obstacles
- **Location**: [frontend/src/game/dungeonNavMesh.ts](frontend/src/game/dungeonNavMesh.ts), consumed by [frontend/src/game/createDungeonSpider.ts](frontend/src/game/createDungeonSpider.ts)
- **Use when**:
  - Navigating any enemy, companion, or NPC across hallways, rooms, pillars, corners, or multi-room dungeon layouts (`NavMeshQuery.computePath`).
  - Opening/closing doors, gates, portcullises, or spawning temporary blocking hazards using `TileCache` (`addBoxObstacle`, `addCylinderObstacle`, `removeObstacle`).
- **Rules**:
  - Always reverse triangle winding (`(i0, i2, i1)`) when feeding Babylon.js (left-handed) mesh geometry into Recast (right-handed OpenGL CCW) so floor tops register as walkable.
  - Cache `init()` at module scope, and pump `tileCache.update(navMesh)` after obstacle changes until `upToDate` is `true`.
  - Throttle `computePath(...)` per agent (e.g., every `100–200 ms`) instead of querying every render frame.
  - Always call `.destroy()` on `NavMeshQuery`, `TileCache`, and `NavMesh` on scene disposal to avoid WASM memory leaks.

### 5. `@babylonjs/inspector` — Lazy 3D Scene Debugging & Profiling
- **Location**: [frontend/src/game/toggleInspector.ts](frontend/src/game/toggleInspector.ts)
- **Use when**:
  - Debugging 3D scene hierarchy, lighting, PBR materials, fog/IBL, colliders, animations, or frame timing (`F1` hotkey or Pause Menu → **Open Inspector**).
- **Rules**:
  - Always lazy-load via dynamic `import("@babylonjs/inspector")` inside `toggleInspector.ts` — never statically import it in startup modules.
  - Keep the Vite 8 tree-shaking side-effect imports (`thinInstanceMesh`, `baseTexture.polynomial`, `animatable`, `debugLayer`) loaded alongside the Inspector.
  - Always release cursor lock while the Inspector is open, and dispose the returned `InspectorToken` when closing or disposing the scene.

### 6. `miniplex` — Entity Component System (ECS) & Character States
- **Location**: [frontend/src/game/ecs/world.ts](frontend/src/game/ecs/world.ts), [frontend/src/game/ecs/systems.ts](frontend/src/game/ecs/systems.ts)
- **Use when**:
  - Registering gameplay entities (player, enemies, interactable doors/chests, projectiles, pickups, traps) and driving state machines (`playerState`: `"idle"` | `"walking"` | `"inspecting"` | `"staggered"`, viewmodel animations, combat/status systems).
- **Rules**:
  - Model new entity capabilities as optional typed components on `DungeonEntity` and write decoupled frame systems over `world.with(...)` queries inside `ecs/systems.ts`.
  - Keep ECS simulation decoupled from React — push only HUD-relevant summaries (e.g., `player.state`, entity count) to Zustand via `useGameStore.getState()`.
  - Clear the `World` (`ecsWorld.clear()`) on scene disposal.

---

## Installed Expand Libraries (Reserved for Future Features)

These libraries are already installed in [frontend/package.json](frontend/package.json) and intentionally kept unused until their corresponding systems are built:

| Library | Intended Future Use |
| --- | --- |
| `rot-js` | Procedural 2D dungeon floor/room/corridor generation & FOV (stamped into 3D with Sculta tiles). |
| `pure-rand` | Deterministic seeded PRNG for reproducible dungeon seeds, loot rolls, and combat RNG. |
| `yuka` | Steering behaviors (flanking, group avoidance, perception/memory) on top of Recast pathfinding. |
| `@dnd-kit/core` | Drag-and-drop RPG inventory grids, equipment slots, and hotbar assignment. |
| `vitest` | Unit tests for pure TypeScript RPG math (damage formulas, stat modifiers, loot tables, dungeon generators). |

---

## Build & Verification Commands

- **Frontend typecheck & production bundle**: `cd frontend && npm run build`
- **Native macOS Wails binary**: `CGO_ENABLED=1 go build -o bin/rebirth-dungeon .`
- **Regenerate Wails TS bindings** (after changing exported Go service methods): `wails3 generate bindings -ts -d frontend/bindings`
- **Add shadcn/ui components**: `cd frontend && bunx --bun shadcn@latest add <component> --yes` (Base UI `base-nova` preset; use Base UI `toast`, not `sonner`).
