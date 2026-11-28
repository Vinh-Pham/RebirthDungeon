import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { useStore } from "zustand";
import { GameSession } from "../game/core/session";
import { WorldMinimap } from "../render/WorldMinimap";
import { GameDialog } from "../ui/GameDialog";
import type { Point } from "./contracts";
import { GameUI } from "../ui/GameUI";
import { useGameHotkeys } from "./useGameHotkeys";

const DebugMenu = import.meta.env.DEV ? lazy(() => import("../dev/DebugMenu")) : null;
const WorldCanvas = lazy(() =>
  import("../render/WorldCanvas").then((module) => ({
    default: module.WorldCanvas,
  })),
);
const debugPositions = new Map<string, Point>();
const game = new GameSession();
let initialization: Promise<void> | undefined;

function WorldMap({
  location,
  loadedSkill,
  combatCue,
  encounter,
  reducedMotion,
}: {
  location: string;
  loadedSkill: ReturnType<typeof game.store.getState>["view"]["loadedSkill"];
  combatCue?: { id: string; outcome: "hit" | "victory" };
  encounter: ReturnType<typeof game.store.getState>["view"]["encounter"];
  reducedMotion: boolean;
}) {
  const map = useStore(game.store, (state) => state.mapView);
  const townResidents = useStore(game.store, (state) => state.townResidents);
  if (!map) return null;
  return (
    <Suspense fallback={<p className="text-[#8da4a1]">Loading the map…</p>}>
      <WorldCanvas
        map={map.map}
        townResidents={townResidents}
        player={map.position}
        swordSwing={map.swordSwing}
        loadedSkill={loadedSkill}
        appearance={map.appearance}
        visible={map.visible}
        explored={map.explored}
        lighting={map.lighting}
        combatCue={combatCue}
        encounter={encounter}
        reducedMotion={reducedMotion}
        onTravel={game.travelTo}
        onTarget={game.actions.target}
        onAttackEnemy={game.actions.clickAttack}
        onCancelLoadedSkill={game.actions.cancelLoadedSkill}
      />
      <WorldMinimap view={map} location={location} />
    </Suspense>
  );
}

export function App() {
  const view = useStore(game.store, (state) => state.view);
  const [logOpen, setLogOpen] = useState(true);
  const toggleLog = useCallback(() => setLogOpen((open) => !open), []);
  const [debugOpen, setDebugOpen] = useState(false);
  useGameHotkeys(game, view, toggleLog, debugOpen && view.screen !== "world");

  useEffect(() => {
    if (import.meta.env.DEV && debugOpen && view.screen === "world") {
      setDebugOpen(false);
      game.actions.panel("debug");
    }
  }, [debugOpen, view.screen]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    function toggleDebug(event: KeyboardEvent) {
      if (!event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
          (event.code !== "Backquote" && event.key !== "~")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      const current = game.store.getState().view;
      if (current.screen === "world") {
        if (current.windows.some(({ id }) => id === "debug")) game.actions.closePanel("debug");
        else game.actions.panel("debug");
      } else setDebugOpen((open) => !open);
    }
    window.addEventListener("keydown", toggleDebug, true);
    return () => window.removeEventListener("keydown", toggleDebug, true);
  }, []);

  useEffect(() => {
    initialization ??= game.initialize();
    let previous = 0;
    let frame = 0;
    const tick = (now: number) => {
      if (previous && !document.hidden) game.tick(Math.min((now - previous) / 1000, 0.05));
      previous = now;
      frame = requestAnimationFrame(tick);
    };
    function pause() {
      previous = 0;
      game.pause();
    }
    function suppressContextMenu(event: Event) {
      event.preventDefault();
    }
    frame = requestAnimationFrame(tick);
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", pause);
    document.addEventListener("contextmenu", suppressContextMenu, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", pause);
      document.removeEventListener("contextmenu", suppressContextMenu, true);
    };
  }, []);

  const lastEntry = view.log.findLast((entry) => entry.category !== "character");
  const lastLine = lastEntry?.message;
  const combatCue =
    lastEntry && lastLine?.startsWith("Chamber ") && lastLine.includes(" cleared.")
      ? { id: String(lastEntry.id), outcome: "victory" as const }
      : lastEntry && /deals .*damage|for .*damage/.test(lastEntry.message)
        ? { id: String(lastEntry.id), outcome: "hit" as const }
        : undefined;

  const debugMenu = DebugMenu && game.runDebugCommand && (
    <Suspense fallback={null}><DebugMenu view={view} run={game.runDebugCommand} /></Suspense>
  );
  return (
    <DndProvider backend={HTML5Backend}>
      <GameUI
        view={view}
        actions={game.actions}
        logOpen={logOpen}
        debugMenu={debugMenu}
        mapView={
          <WorldMap
            location={view.location}
            loadedSkill={view.loadedSkill}
            combatCue={combatCue}
            encounter={view.encounter}
            reducedMotion={view.settings.reducedMotion}
          />
        }
      />
      {debugOpen && view.screen !== "world" && debugMenu && (
        <GameDialog id="debug" title="Debug menu" positions={debugPositions} onClose={() => setDebugOpen(false)}>
          {debugMenu}
        </GameDialog>
      )}
    </DndProvider>
  );
}
