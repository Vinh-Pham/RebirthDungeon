import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
  type ReactNode,
} from "react";
import { Button, Tooltip } from "@heroui/react";
import { createPortal } from "react-dom";
import { getEmptyImage } from "react-dnd-html5-backend";
import { useDrag, useDragLayer, useDrop } from "react-dnd";
import type { GameActions, GameView, InventoryItem } from "../app/contracts";
import { canPlace } from "../game/systems/inventory";

export const inventoryItem = "inventory-item";
const compactCount = new Intl.NumberFormat("en", { notation: "compact" });

type TooltipItem = Pick<InventoryItem, "name" | "description" | "itemStats">;
const tooltipClass = "pointer-events-none z-50 max-w-[min(18rem,90vw)] px-3 py-2 font-[Departure,monospace] text-xs";

function ItemDetails({ item }: { item: TooltipItem }) {
  return (
    <>
      <strong>{item.name}</strong>
      <p className="my-1 font-[SourceCode,monospace]">{item.description}</p>
      {item.itemStats?.map((stat) => (
        <div key={stat}>{stat}</div>
      ))}
    </>
  );
}

export function ItemTooltip({ item, children }: { item: TooltipItem; children: ReactNode }) {
  return (
    <Tooltip delay={250} closeDelay={0}>
      {children}
      <Tooltip.Content className={tooltipClass}>
        <ItemDetails item={item} />
      </Tooltip.Content>
    </Tooltip>
  );
}

export function InventoryIcon({ item }: { item: InventoryItem }) {
  return item.texture ? (
    <img
      className="inventory-icon h-8 w-6 object-contain [image-rendering:pixelated]"
      src={`${import.meta.env.BASE_URL}assets/frames/${item.texture}.png`}
      alt=""
      draggable={false}
    />
  ) : (
    <span className="inventory-icon-fallback" aria-hidden="true">
      {item.name[0]}
    </span>
  );
}

function BagItem({
  item,
  previewStyle,
  valid,
}: {
  item: InventoryItem;
  previewStyle?: CSSProperties;
  valid?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      data-bag-item={previewStyle ? undefined : item.id}
      data-drag-preview={previewStyle ? item.id : undefined}
      data-valid={valid}
      className="pointer-events-none absolute inset-0 data-drag-preview:fixed data-drag-preview:inset-auto data-drag-preview:z-[9999] data-drag-preview:opacity-75 data-[valid=true]:border-[#d3d991] data-[valid=false]:border-[#e56869] grid place-items-center overflow-hidden border border-[#496465] bg-[#193236] text-[#e0e9d9] [&_.inventory-icon]:h-4/5 [&_.inventory-icon]:w-4/5 data-[tall=true]:[&_.inventory-icon]:object-fill"
      style={
        previewStyle ?? {
          gridColumn: `${item.x + 1} / span ${item.width}`,
          gridRow: `${item.y + 1} / span ${item.height}`,
        }
      }
      data-tall={item.height > item.width * 2 || undefined}
    >
      <InventoryIcon item={item} />
      {item.amount !== undefined && item.amount > 1 && (
        <span className="inventory-quantity absolute right-px bottom-px rounded-[2px] bg-[#101f24e8] px-0.5 py-px text-[clamp(8px,1.6vw,11px)] leading-none whitespace-nowrap">
          × {compactCount.format(item.amount)}
        </span>
      )}
    </div>
  );
}

export interface DraggedItem {
  id: string;
  offsetX: number;
  offsetY: number;
}

function InventoryDragPreview({
  inventory,
  gridRef,
}: {
  inventory: GameView["inventory"];
  gridRef: RefObject<HTMLDivElement | null>;
}) {
  const { dragged, pointer, source } = useDragLayer((monitor) => ({
    dragged: monitor.getItemType() === inventoryItem ? monitor.getItem<DraggedItem>() : null,
    pointer: monitor.getClientOffset(),
    source: monitor.getSourceClientOffset(),
  }));
  if (!dragged || !pointer || !source || !gridRef.current) return null;
  const item =
    inventory.items.find((entry) => entry.id === dragged.id) ??
    Object.values(inventory.equipment).find((entry) => entry?.id === dragged.id);
  const grid = gridRef.current;
  const cell = grid.querySelector(".inventory-cell")?.getBoundingClientRect();
  if (!item || !cell) return null;
  const { columnGap, rowGap } = getComputedStyle(grid);
  const strideX = cell.width + parseFloat(columnGap);
  const strideY = cell.height + parseFloat(rowGap);
  const target = document.elementFromPoint(pointer.x, pointer.y)?.closest(".inventory-cell");
  const overBag = target && grid.contains(target);
  const targetBounds = overBag ? target.getBoundingClientRect() : undefined;
  // A bag drag keeps the grabbed cell under the pointer. Gear starts at its top-left cell.
  const left = targetBounds?.left ?? (item.equipped ? pointer.x - cell.width / 2 : source.x);
  const top = targetBounds?.top ?? (item.equipped ? pointer.y - cell.height / 2 : source.y);
  const valid = overBag
    ? canPlace(
        inventory,
        item,
        Number(target.getAttribute("aria-colindex")) - 1 - dragged.offsetX,
        Number(target.getAttribute("aria-rowindex")) - 1 - dragged.offsetY,
      )
    : undefined;
  return createPortal(
    <BagItem
      item={item}
      valid={valid}
      previewStyle={{
        left: left - dragged.offsetX * strideX,
        top: top - dragged.offsetY * strideY,
        width: cell.width + (item.width - 1) * strideX,
        height: cell.height + (item.height - 1) * strideY,
      }}
    />,
    document.body,
  );
}

interface InventoryCellProps {
  x: number;
  y: number;
  item?: InventoryItem;
  inventory: GameView["inventory"];
  disabled: boolean;
  focused: boolean;
  picked: boolean;
  onFocus: () => void;
  onPick: () => void;
  clearPick: () => void;
  moveItem: GameActions["moveItem"];
}

function InventoryCell({
  x,
  y,
  item,
  inventory,
  disabled,
  focused,
  picked,
  onFocus,
  onPick,
  clearPick,
  moveItem,
}: InventoryCellProps) {
  const tooltipId = useId();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [showDetails, setShowDetails] = useState(false);
  const movable = !disabled && Boolean(item && !item.equipped);
  const [{ dragging }, drag, preview] = useDrag<DraggedItem, void, { dragging: boolean }>({
    type: inventoryItem,
    canDrag: movable,
    item: () => {
      if (!item) return null;
      setShowDetails(false);
      clearPick();
      return { id: item.id, offsetX: x - item.x, offsetY: y - item.y };
    },
    collect: (monitor) => ({ dragging: monitor.isDragging() }),
  });
  useLayoutEffect(() => {
    preview(getEmptyImage());
    return () => {
      preview(null);
    };
  }, [preview]);
  const [, drop] = useDrop<DraggedItem, void>({
    accept: inventoryItem,
    canDrop: ({ id, offsetX, offsetY }) => {
      const moving =
        inventory.items.find((candidate) => candidate.id === id) ??
        Object.values(inventory.equipment).find((candidate) => candidate?.id === id);
      return Boolean(!disabled && moving && canPlace(inventory, moving, x - offsetX, y - offsetY));
    },
    drop: ({ id, offsetX, offsetY }) => moveItem(id, x - offsetX, y - offsetY),
  });
  const connect = useCallback(
    (element: HTMLButtonElement | null) => {
      anchorRef.current = element;
      drag(movable ? element : null);
      drop(element);
    },
    [drag, drop, movable],
  );
  const label = item && item.name + (item.amount ? " × " + item.amount : "");
  const cell = (
    <button
      onFocus={(event) => {
        onFocus();
        if (event.currentTarget.matches(":focus-visible")) setShowDetails(true);
      }}
      onBlur={() => setShowDetails(false)}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch" && !event.buttons) setShowDetails(true);
      }}
      onPointerLeave={() => setShowDetails(false)}
      onPointerDown={() => setShowDetails(false)}
      aria-describedby={item && showDetails ? tooltipId : undefined}
      onClick={onPick}
      ref={connect}
      type="button"
      role="gridcell"
      aria-rowindex={y + 1}
      aria-colindex={x + 1}
      tabIndex={focused ? 0 : -1}
      className="inventory-cell relative z-1 grid w-full aspect-square min-w-0 place-items-center border border-[#3b5556] bg-[#11272b] p-0 text-[#e0e9d9] data-[occupied=true]:border-transparent data-[occupied=true]:bg-transparent data-[movable=true]:cursor-grab data-[dragging=true]:opacity-55 data-[picked=true]:bg-[#3b523d]/35 data-[picked=true]:shadow-[inset_0_0_0_2px_#d3d991] focus-visible:z-1 focus-visible:outline-2 focus-visible:outline-[#66c4ce] focus-visible:outline-offset-1"
      data-occupied={Boolean(item)}
      data-movable={movable}
      data-picked={picked}
      data-dragging={dragging}
      aria-selected={focused}
      aria-label={`Row ${y + 1}, column ${x + 1}${label ? ", " + label : " empty"}`}
    />
  );
  return (
    <>
      {cell}
      {item && showDetails && !dragging && (
        <Tooltip isOpen onOpenChange={setShowDetails}>
          <Tooltip.Content isOpen triggerRef={anchorRef} className={tooltipClass}>
            <div id={tooltipId}>
              <ItemDetails item={item} />
            </div>
          </Tooltip.Content>
        </Tooltip>
      )}
    </>
  );
}

export function InventoryGrid({
  inventory,
  moveItem,
  equipItem,
  equipOffhand,
  disabled,
}: {
  inventory: GameView["inventory"];
  moveItem: GameActions["moveItem"];
  equipItem: (id: string) => void;
  equipOffhand: (id: string) => void;
  disabled: boolean;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string>();
  const [cursor, setCursor] = useState(0);
  const selectedItem = inventory.items.find((item) => item.id === picked);
  const clearPick = () => setPicked(undefined);
  const pick = (x: number, y: number, item?: InventoryItem) => {
    if (disabled) return;
    if (picked) {
      moveItem(picked, x, y);
      clearPick();
    } else if (item && !item.equipped) setPicked(item.id);
  };
  return (
    <>
      <InventoryDragPreview inventory={inventory} gridRef={gridRef} />
      <div
        ref={gridRef}
        role="grid"
        aria-label="Inventory"
        aria-describedby="inventory-help"
        aria-rowcount={inventory.height}
        aria-colcount={inventory.width}
        className="item-grid relative isolate grid gap-1"
        style={{
          gridTemplateColumns: `repeat(${inventory.width}, minmax(0, 1fr))`,
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && picked) {
            event.preventDefault();
            event.stopPropagation();
            clearPick();
            return;
          }
          let next = cursor;
          if (event.key === "ArrowLeft")
            next = Math.max(Math.floor(cursor / inventory.width) * inventory.width, cursor - 1);
          else if (event.key === "ArrowRight")
            next = Math.min((Math.floor(cursor / inventory.width) + 1) * inventory.width - 1, cursor + 1);
          else if (event.key === "ArrowUp") next = Math.max(0, cursor - inventory.width);
          else if (event.key === "ArrowDown")
            next = Math.min(inventory.width * inventory.height - 1, cursor + inventory.width);
          else return;
          event.preventDefault();
          event.stopPropagation();
          setCursor(next);
          const row = Math.floor(next / inventory.width) + 1;
          const column = (next % inventory.width) + 1;
          event.currentTarget
            .querySelector<HTMLButtonElement>(`[aria-rowindex="${row}"][aria-colindex="${column}"]`)
            ?.focus();
        }}
      >
        {inventory.items.map((item) => (
          <BagItem key={item.id} item={item} />
        ))}
        {Array.from({ length: inventory.height }, (_, row) => (
          <div role="row" className="inventory-row contents" key={row}>
            {Array.from({ length: inventory.width }, (_, column) => {
              const index = row * inventory.width + column;
              const item = inventory.items.find(
                (item) =>
                  column >= item.x && column < item.x + item.width && row >= item.y && row < item.y + item.height,
              );
              return (
                <InventoryCell
                  key={index}
                  x={column}
                  y={row}
                  item={item}
                  inventory={inventory}
                  disabled={disabled}
                  focused={cursor === index}
                  picked={Boolean(item && picked === item.id)}
                  onFocus={() => setCursor(index)}
                  onPick={() => pick(column, row, item)}
                  clearPick={clearPick}
                  moveItem={moveItem}
                />
              );
            })}
          </div>
        ))}
      </div>
      <p className="text-[#8da4a1] mt-2 mb-0 text-xs" id="inventory-help">
        {picked
          ? "Enter places the item. Esc cancels."
          : "Drag gear between the bag and equipment slots, or use the arrow keys and Enter."}
      </p>
      {selectedItem && (
        <div className="inventory-selection mt-2 flex flex-wrap gap-2">
          {selectedItem.equipmentSlot && (
            <Button
              size="sm"
              variant="secondary"
              isDisabled={disabled}
              onPress={() => {
                clearPick();
                equipItem(selectedItem.id);
              }}
            >
              Equip {selectedItem.name}
            </Button>
          )}
          {selectedItem.canOffHand &&
            Boolean(inventory.equipment.main_hand) &&
            Boolean(inventory.equipment.off_hand) && (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={disabled}
                onPress={() => {
                  clearPick();
                  equipOffhand(selectedItem.id);
                }}
              >
                Equip Offhand
              </Button>
            )}
          <Button size="sm" variant="ghost" onPress={clearPick}>
            Cancel Move
          </Button>
        </div>
      )}
    </>
  );
}
