import { Button, Tooltip } from "@heroui/react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

export function WorldDialogue({
  layer,
  onActivate,
  title,
  text,
  options,
  error,
  onClose,
}: {
  layer: number;
  onActivate: () => void;
  title: string;
  text: string;
  options: ReactNode[];
  error: ReactNode;
  onClose: () => void;
}) {
  const descriptionId = useId();
  const frame = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    frame.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section
      ref={frame}
      tabIndex={-1}
      role="dialog"
      aria-label={title}
      onPointerDownCapture={onActivate}
      onFocusCapture={onActivate}
      style={{ zIndex: 5 + layer }}
      className="world-dialogue absolute inset-x-0 bottom-0 flex max-h-[min(80%,24rem)] flex-col border-t-2 border-border bg-surface text-left text-surface-foreground [--dialogue-inset:clamp(12px,2vw,24px)]"
      aria-describedby={text ? descriptionId : undefined}
    >
      <header className="world-dialogue-header flex flex-none flex-row items-center justify-between gap-3 px-[var(--dialogue-inset)] pt-1">
        <h2 className="wrap-anywhere text-accent">{title}</h2>
        <Tooltip>
          <Button size="sm" variant="ghost" isIconOnly aria-label="Close [Esc]" onPress={onClose}>
            ×
          </Button>
          <Tooltip.Content>Close [Esc]</Tooltip.Content>
        </Tooltip>
      </header>
      <div
        className="world-dialogue-scroll min-h-0 overflow-auto overscroll-contain px-[var(--dialogue-inset)] pb-3.5 [scrollbar-color:var(--border)_transparent] focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2"
        tabIndex={0}
        role="group"
        aria-label="Dialogue text and choices"
      >
        <div
          id={descriptionId}
          className="world-dialogue-text font-[SourceCode,monospace] text-[14px] leading-[1.6] whitespace-pre-wrap wrap-anywhere"
          aria-live="polite"
        >
          {text}
        </div>
        {error}
        {options.length > 0 && (
          <footer className="world-dialogue-options mt-3 flex flex-wrap gap-2 justify-start">{options}</footer>
        )}
      </div>
    </section>
  );
}
