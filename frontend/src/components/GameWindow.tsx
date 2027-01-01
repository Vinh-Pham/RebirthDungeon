import type { ComponentType, ReactNode } from "react";
import { useWmWindowRef } from "@surdeddd/wmkit/react";
import { cn } from "cn";
import { GripHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";

type DesktopBinderProp = Parameters<typeof useWmWindowRef>[0];

interface GameWindowProps {
  binder: DesktopBinderProp;
  windowId: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  headerExtra?: ReactNode;
  footerLeft?: ReactNode;
  footerRight?: ReactNode;
  className?: string;
  children: ReactNode;
}

/**
 * Unified draggable RPG window chrome powered by @surdeddd/wmkit.
 * Provides a consistent title bar (drag handle + icon + title + top-right X close button),
 * scrollable content area, and subtle status footer across all game windows.
 */
export function GameWindow({
  binder,
  windowId,
  title,
  icon: Icon,
  headerExtra,
  footerLeft,
  footerRight,
  className,
  children,
}: GameWindowProps) {
  const windowRef = useWmWindowRef(binder, windowId, {
    resizeHandles: false,
  });

  return (
    <section
      ref={windowRef}
      data-game-window={windowId}
      role="dialog"
      aria-label={title}
      className={cn(
        "pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-border/80 bg-popover/95 text-popover-foreground shadow-2xl ring-1 ring-foreground/10 backdrop-blur-md outline-none transition-[border-color,box-shadow] duration-150 data-[wm-focused]:border-primary/45 data-[wm-focused]:ring-primary/25",
        className,
      )}
    >
      {/* Draggable Window Title Bar */}
      <header
        data-wm-drag
        data-window-titlebar={windowId}
        className="flex h-11 shrink-0 cursor-grab items-center justify-between gap-3 border-b border-border/70 bg-muted/60 px-3.5 select-none active:cursor-grabbing"
      >
        <div className="flex min-w-0 items-center gap-2">
          <GripHorizontal className="size-3.5 shrink-0 text-muted-foreground/60" />
          <Icon className="size-4 shrink-0 text-primary" />
          <span
            data-wm-title
            className="truncate font-heading text-sm font-semibold tracking-tight text-foreground"
          >
            {title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {headerExtra}
          <Button
            data-wm-close
            data-window-close={windowId}
            variant="ghost"
            size="icon-xs"
            aria-label={`Close ${title}`}
            className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
          >
            <X />
          </Button>
        </div>
      </header>

      {/* Window Content Body */}
      <div data-wm-content className="flex-1 overflow-y-auto p-4">
        {children}
      </div>

      {/* Consistent Window Status Footer */}
      <footer className="flex h-9 shrink-0 items-center justify-between gap-2 border-t border-border/60 bg-muted/35 px-3.5 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5">{footerLeft}</div>
        <span className="text-[11px] text-muted-foreground/75">
          {footerRight ?? "Drag title bar to move"}
        </span>
      </footer>
    </section>
  );
}
