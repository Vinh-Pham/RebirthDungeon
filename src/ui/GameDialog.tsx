import { Button, Tooltip } from "@heroui/react";
import { attachDesktop, createWindowManager, type WindowManager } from "@surdeddd/wmkit";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Point } from "../app/contracts";

const arrowMovement: Record<string, [number, number]> = {
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
};

interface GameDialogProps {
  id: string;
  title: string;
  onClose: () => void;
  positions: Map<string, Point>;
  className?: string;
  layer?: number;
  onActivate?: () => void;
  children: ReactNode;
}

function WindowTitleBar({
  id,
  title,
  onClose,
  positions,
}: Pick<GameDialogProps, "id" | "title" | "onClose" | "positions">) {
  const titleId = useId();
  const handleRef = useRef<HTMLDivElement>(null);
  const managerRef = useRef<WindowManager | null>(null);

  useLayoutEffect(() => {
    const handle = handleRef.current;
    const frame = handle?.closest<HTMLElement>(".window-dialog");
    const host = frame?.closest<HTMLElement>(".window-desktop");
    if (!handle || !frame || !host) return;

    const wm = createWindowManager({
      keepInViewport: true,
      // The dialog fits inside the desktop, so keep its entire frame visible.
      minVisible: Number.MAX_SAFE_INTEGER,
      historyLimit: 0,
    });
    managerRef.current = wm;
    const desktop = attachDesktop(wm, host, {
      autoViewport: false,
      keyboard: false,
      announce: false,
      snap: false,
      grouping: false,
      magnetism: false,
      animation: false,
    });
    const viewport = () => ({ width: host.clientWidth, height: host.clientHeight });
    const size = () => ({ width: frame.offsetWidth, height: frame.offsetHeight });
    const screen = viewport();
    const bounds = size();
    const position = positions.get(id) ?? {
      x: (screen.width - bounds.width) / 2 + 20 * Number(host.dataset.layer ?? 0),
      y: (screen.height - bounds.height) / 2 + 20 * Number(host.dataset.layer ?? 0),
    };
    wm.setViewport(screen);
    wm.open({
      id,
      title: handle.textContent ?? "",
      ...bounds,
      ...position,
      minWidth: 1,
      minHeight: 1,
      resizable: false,
      minimizable: false,
      maximizable: false,
      snappable: false,
    });
    const detach = desktop.attachWindow(id, frame, { handle, resizeHandles: false });
    const resize = new ResizeObserver(() => {
      const current = wm.get(id)?.bounds;
      if (!current) return;
      wm.batch(() => {
        wm.setViewport(viewport());
        wm.resize(id, { x: current.x, y: current.y, ...size() });
      });
    });
    resize.observe(host);
    resize.observe(frame);

    return () => {
      resize.disconnect();
      detach();
      const bounds = wm.get(id)?.bounds;
      if (bounds) positions.set(id, { x: bounds.x, y: bounds.y });
      desktop.destroy();
      wm.destroy();
      managerRef.current = null;
    };
  }, [id, positions]);

  useLayoutEffect(() => {
    managerRef.current?.update(id, { title });
  }, [id, title]);

  return (
    <header className="panel-heading mb-[var(--window-heading-gap,24px)] flex shrink-0 items-center justify-between gap-5">
      <div
        ref={handleRef}
        className="window-titlebar flex min-w-0 flex-1 cursor-grab touch-none items-center self-stretch select-none focus-visible:outline-2 focus-visible:outline-[#66c4ce] focus-visible:outline-offset-2 [[data-wm-dragging]_&]:cursor-grabbing"
        data-wm-drag=""
        role="group"
        aria-label="Move window"
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        tabIndex={0}
        onKeyDown={(event) => {
          const direction = arrowMovement[event.key];
          if (!direction || event.ctrlKey || event.metaKey || event.altKey) return;
          event.preventDefault();
          managerRef.current?.moveBy(id, ...direction);
        }}
      >
        <h2 className="m-0 text-xl wrap-anywhere" id={titleId} data-wm-title="">
          {title}
        </h2>
      </div>
      <Tooltip>
        <Button isIconOnly variant="ghost" aria-label="Close [Esc]" onPress={onClose}>
          ×
        </Button>
        <Tooltip.Content>Close [Esc]</Tooltip.Content>
      </Tooltip>
    </header>
  );
}

const dialogClasses =
  "game-panel window-dialog m-0 h-auto! w-[min(var(--window-width,32rem),calc(100%_-_var(--window-gutter,32px)))]! max-w-none max-h-[calc(100%_-_var(--window-gutter,32px))] overflow-hidden bg-[#1b3034] p-7 text-[#d6ddd0] shadow-[0_24px_100px_#0008] font-[Departure,monospace] max-[800px]:p-5 [&_.button]:shrink-0";
const bodyClasses = "window-dialog-body -m-1 min-h-0 overflow-auto overscroll-contain p-1";

export function GameDialog({
  id,
  title,
  onClose,
  positions,
  className = "",
  layer,
  onActivate,
  children,
}: GameDialogProps) {
  const frameRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const previous = document.activeElement;
    frame?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (
        (active === document.body || frame?.contains(active)) &&
        previous instanceof HTMLElement &&
        previous.isConnected
      )
        previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className={`window-desktop non-modal-desktop pointer-events-none inset-0 [contain:strict] data-[skill-window]:[grid-area:2/1/3/2] ${layer === undefined ? "fixed z-10" : "absolute"}`}
      data-layer={layer}
      data-skill-window={id === "skills" || undefined}
      style={layer === undefined ? undefined : { zIndex: 5 + layer }}
    >
      <section
        ref={frameRef}
        role="dialog"
        aria-label={title}
        tabIndex={-1}
        onPointerDownCapture={onActivate}
        onFocusCapture={onActivate}
        onKeyDown={(event) => {
          if (layer === undefined && event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            onClose();
          }
        }}
        className={`pointer-events-auto flex flex-col ${dialogClasses} ${className}`}
      >
        <WindowTitleBar id={id} title={title} onClose={onClose} positions={positions} />
        <div className={bodyClasses}>{children}</div>
      </section>
    </div>
  );
}
