# Implementation status

## Web implementation

The Vite application is implemented under `src/`. It includes character
creation and selection, original layered character art, arrival dialogue,
Lantern Rest, Spindle Hollow, connected Threshold rooms, keyboard and pointer
movement, ATB combat, item footprints, equipment, skills/training, quests,
services, Moon Gates and Dexie character saves. HeroUI supplies the interface,
and `@pixi/react`, tilemap and viewport supply the world canvas.

Players can walk and stop between tile centers. Holding two directions moves
diagonally at the same speed as walking straight. Clicks on open ground lead
to the selected point, and walls allow sliding along their edges.

Lantern Rest and Spindle Hollow load from
[towns.ldtk](../assets/maps/towns.ldtk). The importer reads terrain and
service markers, and existing characters pick up town edits on load or
arrival. Water, Grass, Bush, and Dirt Path can be painted in either town and use
original terrain art. See [editing towns in LDtk](web-tooling.md#editing-towns-in-ldtk).

Lantern Rest's Magic School is east of the Ledger Keeper. Archivist Ivara
offers an introductory lesson on aether. Students can inspect the Aether
Shelves, Aether Orrery, and Glyph Board inside.

Lantern Rest's eight other staffed buildings have service-specific layouts and
resident sprites drawn in Aseprite. The open smithy and produce stall, reading
alcove, chapel, treatment bays, and bank partitions distinguish the services on
the map. Players can inspect furnishings such as Nera's patrol board and the
Ledger Keeper's safe.

Conversations, lessons, shops, and other landmark interactions span the
bottom of the map canvas. Titles, text, and choices align left. Longer
menus scroll within the panel. Dialogue temporarily hides the log and,
on short mobile viewports, the action bar. The HUD buttons open their own windows.

Ten townspeople in varied outfits stroll around Lantern Rest's paths and
grounds. Players can walk through their tiles. Clicking a townsperson is
treated as clicking the ground, and there is no dialogue or combat.

Two Gray Wolves and two White Wolves roam the grass in Lantern Rest's
southeast corner. Click a wolf or walk into it to fight it. Each
defeated wolf respawns after two minutes, and its timer persists when the
player leaves or reloads. Wolf battles award XP and gold independently of
Threshold progress. The [Gray Wolf](https://wiki.mabinogiworld.com/view/Wolf_(Family)#Gray_Wolf)
and [White Wolf](https://wiki.mabinogiworld.com/view/Wolf_(Family)#White_Wolf)
use the wiki's health, melee damage, defense, XP, and gold ranges.

Normal character levels use the [Mabinogi World Wiki XP chart](https://wiki.mabinogiworld.com/view/Level#Experience_Charts).
Level 2 starts at 400 total XP, and level 200 is the cap. Combat and the
Carry the Signal quest grant XP. Each level gained grants 1 AP and the
character's level and talent growth. The quest grants 400 XP and 32 gold.

The Character panel uses a two-column stat sheet and live HP, MP, Stamina,
Level, and XP bars. Level tracks progress toward the cap. XP tracks progress
toward the next level. The panel shows attributes, injury,
weapon damage, critical and balance values, effective protection, magic and
alchemy statistics, movement speed, and gathering odds. Starting attributes,
growth, recovery, and combat conversions follow the [web character stat rules](gameplay/stats.md#web-character-stat-rules).
Level-ups restore all three resources and clear wounds. Town healers clear
wounds and restore Life. Character age and the Saturday noon Pacific boundary
are saved per character.

The Threshold has one continuous floor with six compact rooms linked by
straight corridors. Each corridor gate disappears automatically when you
defeat the monsters in the preceding room. Walk through the opening to
continue on the same map. The full floor fits inside the viewport, with
unseen areas hidden and explored areas dimmed by fog of war.

Clear the rooms and collect the Signal Cache in room six to reach Spindle
Hollow. From there, enter the Threshold in room six and walk the cleared
route back to Lantern Rest through the amber door in room one.

Elian at the Lantern Rest school teaches **Windmill** at **Rank F** for free.
Choose **Study Skills**, learn Windmill, and assign it from the Skills window.
At Rank F, the spinning attack hits every living enemy in the current
encounter at 170% base melee damage and costs 2 stamina total.
[Mabinogi World Wiki](https://wiki.mabinogiworld.com/view/Windmill)

The map fills the space between the HUD controls within the viewport.
The town camera starts at 112.5% zoom.
The bottom menu starts with the character's level and a full-width XP
row with centered progress values. Below it, the HP, MP, and Stamina
bars show whole-number values aligned left above the game buttons.
The square minimap overlays the top-right corner of the canvas. It shows
the current map's full height and pans sideways with the character on
wider maps. It respects dungeon fog of war. Blue squares mark interactable
NPCs in Lantern Rest and Spindle Hollow. The bottom-right Nearby indicator
appears when a landmark is in reach. Interact with a landmark using its
map tile or the keyboard binding.
The game suppresses the browser context menu. Right-drag pans the town map.
Save & Exit is available in Settings.
The Log overlays the bottom-left corner of the canvas. Press L by default to show or
hide it. It shows recent messages in All, General, Combat, and Character tabs.
Expand opens the full retained history with the same filters. Log options
toggle local timestamps in both views and remember the choice after reload.
Exploration and combat share a transparent overlay at the top-left of the
map, with ten skill slots (1–0) and four tonic quick slots (F1–F4).
The floating Skills window lists learned skills in All,
Life, Combat, and Magic tabs, with colored icons and training bars. Combat
icons use original Dungeon-20 pixel art on the shared orange backing.
Windmill uses a static sword icon with a circular sweep in the Skills window and the HUD.
Skill slots start empty. Drag an active skill icon directly to a HUD slot, or
select the icon and then the slot. Combat Mastery assigns Normal Attack.
With a sword equipped, a Normal Attack plays a five-frame swing toward the
struck enemy after the combat result is saved. Reduced motion suppresses the swing.
Drag a HUD slot to move or swap it. While Skills is open, select a HUD slot
to clear it with the window's Clear button, or focus the slot and press
Delete. Assignments are saved per character.
A silver-framed thought bubble above the player's head uses the same icon
and background color as the loaded skill's hotbar slot.
Click the bubble or press Escape with no panel open to cancel. While a skill
is loaded, further hotbar presses leave it prepared. Targeting a monster with Defense or Counterattack prepared
holds the stance until the monster strikes. A block, counter, or guard break
clears the bubble.

Hotbar tooltips show the current rank of assigned skills. During combat, the
player's ATB gauge appears beneath their sprite. Skill tooltips also show
damage and stamina costs, and the bar highlights the queued
skill. Tonic quick slots use the assignments from Inventory. Each visible enemy
in an encounter has a plain-text name above its sprite. The selected target's
name appears in yellow. Clicking the name or the sprite targets the enemy.
The Loot dialog shows item stacks with their counts. All stacks start
selected, and players can take selected stacks or take everything.

The inventory shows gold in movable stacks with quantity overlays. Bag cells
are square, and the four tonic assignments share a horizontal row. The
equipment grid shows accessories, headgear, both hands, armor, and shoes.
Pick up gear in the bag to equip it and activate an occupied equipment slot
to return its item to the bag. Equipped gloves have a separate unequip action.

Floating windows use wmkit for title-bar dragging and keyboard movement.
Each window remembers its position until the page reloads. See [game windows](wmkit.md).

Original art, fonts and Ink stories are packed for the web build. The game
runs silently, with WAV originals kept in the source assets. ROT modules
provide procedural maps, paths, visibility, lighting,
name generation and speed/action scheduling. Miniplex tracks landmarks, enemies and
roaming residents on the active map. Zustand publishes their UI projections
and GSAP handles presentation.

The model journey checks automatic gate opening, retained exploration, and
reload during a run. It clears all six rooms, collects the Signal Cache,
reaches Spindle Hollow, and walks the cleared route back to Lantern Rest.
It also covers quest rewards and Moon Gate travel. A separate test wins the
first encounter with new-character stats. See [browser saves](web-saves.md).

The production browser smoke used shortcuts to open character creation and
inventory, played Ilex's arrival, registered the Moon Gate, moved a gold stack
by keyboard and drag, and verified the gate and inventory after reload. The
layout was checked at desktop width and 390 px. Separate Chromium checks
confirmed Escape cancellation and dismissal, punctuation rebinding, multi-cell
drag placement, rejection of overlaps and out-of-bounds drops, and ATB command
replacement.

A production browser check used a seeded character to verify that the
first gate blocked pointer movement and disappeared after keyboard combat.
It checked corridor traversal on the same canvas, fog and position after
reload, and viewport fit at 390 px.

The LDtk browser check created a character, refreshed a stale town save,
walked in Lantern Rest, took a registered Moon Gate to Spindle Hollow and
opened its gate dialog. It verified reload and viewport fit at 390 px.
An isolated browser run with all three new terrain types painted verified
their artwork, movement rules, and reload.
The production map comparison checked every terrain cell in both towns
against the LDtk export. Browser movement crossed an unpainted cell and
stopped at a painted wall.

See [web tooling](web-tooling.md) for the current verification commands.
