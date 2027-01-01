import { useMemo, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { cn } from "cn";
import {
  Crown,
  Footprints,
  Gem,
  Hand,
  Package,
  Shield,
  Shirt,
  Sparkles,
  Sword,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  canEquipItemInSlot,
  INVENTORY_CONFIG,
  ITEM_CATALOG,
  type EquipmentSlotId,
  type InventoryItemDef,
  type InventoryStack,
} from "@/game/schemas";
import {
  useGameStore,
  type InventorySlotLocation,
} from "@/store/gameStore";

interface EquipmentSlotMeta {
  slotId: EquipmentSlotId;
  label: string;
  shortLabel: string;
  Icon: ComponentType<{ className?: string }>;
}

const ARMOR_SLOTS: EquipmentSlotMeta[] = [
  { slotId: "headgear", label: "Headgear", shortLabel: "Headgear", Icon: Crown },
  { slotId: "body", label: "Body", shortLabel: "Body", Icon: Shirt },
  { slotId: "gloves", label: "Gloves", shortLabel: "Gloves", Icon: Hand },
  {
    slotId: "leggings",
    label: "Leggings",
    shortLabel: "Leggings",
    Icon: Footprints,
  },
];

const ACCESSORY_SLOTS: EquipmentSlotMeta[] = [
  {
    slotId: "accessory1",
    label: "Accessory 1",
    shortLabel: "Accessory 1",
    Icon: Gem,
  },
  {
    slotId: "accessory2",
    label: "Accessory 2",
    shortLabel: "Accessory 2",
    Icon: Sparkles,
  },
];

const WEAPON_SLOTS: EquipmentSlotMeta[] = [
  {
    slotId: "primaryWeapon",
    label: "Primary Weapon",
    shortLabel: "Primary",
    Icon: Sword,
  },
  {
    slotId: "secondaryWeapon",
    label: "Secondary Weapon",
    shortLabel: "Secondary",
    Icon: Shield,
  },
];

function getSlotDomId(loc: InventorySlotLocation): string {
  return loc.kind === "grid" ? `grid-${loc.index}` : `equip-${loc.slotId}`;
}

function ItemVisual({
  def,
  stack,
  compact = false,
}: {
  def: InventoryItemDef;
  stack: InventoryStack;
  compact?: boolean;
}) {
  return (
    <div className="relative flex size-full items-center justify-center select-none">
      {def.iconPath ? (
        <img
          src={def.iconPath}
          alt={def.name}
          draggable={false}
          className={cn(
            "pointer-events-none object-contain drop-shadow-sm",
            compact ? "size-9" : "size-11",
          )}
        />
      ) : def.category === "primaryWeapon" ? (
        <Sword
          className={cn(
            "pointer-events-none text-primary",
            compact ? "size-6" : "size-7",
          )}
        />
      ) : def.category === "secondaryWeapon" ? (
        <Shield
          className={cn(
            "pointer-events-none text-primary",
            compact ? "size-6" : "size-7",
          )}
        />
      ) : (
        <Package
          className={cn(
            "pointer-events-none text-foreground/80",
            compact ? "size-6" : "size-7",
          )}
        />
      )}

      {stack.quantity > 1 && (
        <Badge
          variant="secondary"
          className="pointer-events-none absolute right-0.5 bottom-0.5 h-4 min-w-4 justify-center px-1 text-[10px] leading-none font-semibold"
        >
          {stack.quantity}
        </Badge>
      )}
    </div>
  );
}

interface DraggableItemTileProps {
  location: InventorySlotLocation;
  stack: InventoryStack;
  compact?: boolean;
}

function DraggableItemTile({
  location,
  stack,
  compact = false,
}: DraggableItemTileProps) {
  const def = ITEM_CATALOG[stack.itemId];
  const dragId = `drag-${getSlotDomId(location)}`;
  const [tooltipOpen, setTooltipOpen] = useState(false);

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId,
    data: { location, stack },
  });

  if (!def) {
    return null;
  }

  return (
    <Tooltip open={!isDragging && tooltipOpen} onOpenChange={setTooltipOpen}>
      <TooltipTrigger
        render={
          <button
            ref={setNodeRef}
            type="button"
            className={cn(
              "flex size-full cursor-grab items-center justify-center rounded-md transition-opacity active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isDragging && "opacity-30",
            )}
            aria-label={`${def.name}${stack.quantity > 1 ? ` (×${stack.quantity})` : ""}`}
            {...listeners}
            {...attributes}
          >
            <ItemVisual def={def} stack={stack} compact={compact} />
          </button>
        }
      />
      <TooltipContent side="top" className="flex flex-col items-start gap-1 p-2.5">
        <div className="flex items-center gap-2">
          <span className="font-medium">{def.name}</span>
          <Badge variant="outline" className="h-4 px-1.5 text-[10px] capitalize">
            {def.rarity}
          </Badge>
        </div>
        <p className="max-w-52 text-[11px] opacity-85">{def.description}</p>
        {stack.quantity > 1 && (
          <span className="text-[10px] opacity-75">
            Quantity: {stack.quantity} / {def.maxStack}
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function EquipmentSlotCell({
  meta,
  stack,
  draggingItemDef,
}: {
  meta: EquipmentSlotMeta;
  stack: InventoryStack | null;
  draggingItemDef: InventoryItemDef | null;
}) {
  const location: InventorySlotLocation = {
    kind: "equipment",
    slotId: meta.slotId,
  };
  const { isOver, setNodeRef } = useDroppable({
    id: getSlotDomId(location),
    data: { location },
  });

  const isCompatible = draggingItemDef
    ? canEquipItemInSlot(draggingItemDef, meta.slotId)
    : false;
  const isIncompatibleHover = Boolean(isOver && draggingItemDef && !isCompatible);
  const isValidHover = Boolean(isOver && draggingItemDef && isCompatible);

  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-medium text-muted-foreground">
        {meta.label}
      </span>
      <div
        ref={setNodeRef}
        data-equipment-slot={meta.slotId}
        className={cn(
          "relative flex h-13 w-full items-center justify-center rounded-lg border bg-muted/35 p-1 transition-colors",
          isValidHover && "border-primary bg-primary/15 ring-2 ring-primary/50",
          !isOver && isCompatible && "border-primary/50 bg-primary/5",
          isIncompatibleHover &&
            "border-destructive bg-destructive/10 ring-2 ring-destructive/40",
        )}
        aria-label={meta.label}
      >
        {stack ? (
          <DraggableItemTile location={location} stack={stack} compact />
        ) : (
          <div className="pointer-events-none flex flex-col items-center justify-center gap-0.5 text-muted-foreground/55">
            <meta.Icon className="size-4" />
            <span className="text-[10px] leading-none">{meta.shortLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function InventoryGridSlotCell({
  index,
  stack,
}: {
  index: number;
  stack: InventoryStack | null;
}) {
  const location: InventorySlotLocation = { kind: "grid", index };
  const { isOver, setNodeRef } = useDroppable({
    id: getSlotDomId(location),
    data: { location },
  });

  return (
    <div
      ref={setNodeRef}
      data-inventory-slot={index}
      className={cn(
        "relative flex aspect-square items-center justify-center rounded-lg border bg-muted/35 p-1 transition-colors",
        isOver && "border-primary bg-primary/15 ring-2 ring-primary/50",
      )}
      aria-label={`Inventory slot ${index + 1}`}
    >
      {stack ? (
        <DraggableItemTile location={location} stack={stack} />
      ) : (
        <span className="pointer-events-none text-[10px] text-muted-foreground/30 select-none">
          {index + 1}
        </span>
      )}
    </div>
  );
}

export function InventoryHeaderBadge() {
  const inventorySlots = useGameStore((s) => s.inventorySlots);
  const occupiedCount = useMemo(
    () => inventorySlots.filter((slot) => slot !== null).length,
    [inventorySlots],
  );
  return (
    <Badge variant="secondary">
      {occupiedCount} / {INVENTORY_CONFIG.slotCount} Slots Used
    </Badge>
  );
}

export function InventoryWindowContent() {
  const inventorySlots = useGameStore((s) => s.inventorySlots);
  const equipmentSlots = useGameStore((s) => s.equipmentSlots);
  const moveInventoryItem = useGameStore((s) => s.moveInventoryItem);

  const [activeDrag, setActiveDrag] = useState<{
    location: InventorySlotLocation;
    stack: InventoryStack;
  } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
  );

  const draggingItemDef = activeDrag
    ? (ITEM_CATALOG[activeDrag.stack.itemId] ?? null)
    : null;

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as
      | { location: InventorySlotLocation; stack: InventoryStack }
      | undefined;
    if (data) {
      setActiveDrag(data);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const fromData = event.active.data.current as
      | { location: InventorySlotLocation; stack: InventoryStack }
      | undefined;
    const toData = event.over?.data.current as
      | { location: InventorySlotLocation }
      | undefined;

    if (fromData && toData) {
      moveInventoryItem(fromData.location, toData.location);
    }
    setActiveDrag(null);
  };

  return (
    <TooltipProvider delay={180}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveDrag(null)}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[252px_1fr]">
          {/* Left panel: Equipment Slots */}
          <Card size="sm" className="bg-muted/20">
            <CardHeader>
              <CardTitle>Equipment</CardTitle>
              <CardDescription>Armor, accessories &amp; weapons</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5">
              {/* Armor slots: Headgear, Body, Gloves, Leggings */}
              <div className="grid grid-cols-2 gap-2">
                {ARMOR_SLOTS.map((meta) => (
                  <EquipmentSlotCell
                    key={meta.slotId}
                    meta={meta}
                    stack={equipmentSlots[meta.slotId]}
                    draggingItemDef={draggingItemDef}
                  />
                ))}
              </div>

              <Separator />

              {/* 2 Accessories slots */}
              <div className="grid grid-cols-2 gap-2">
                {ACCESSORY_SLOTS.map((meta) => (
                  <EquipmentSlotCell
                    key={meta.slotId}
                    meta={meta}
                    stack={equipmentSlots[meta.slotId]}
                    draggingItemDef={draggingItemDef}
                  />
                ))}
              </div>

              <Separator />

              {/* Primary & Secondary Weapon slots */}
              <div className="grid grid-cols-2 gap-2">
                {WEAPON_SLOTS.map((meta) => (
                  <EquipmentSlotCell
                    key={meta.slotId}
                    meta={meta}
                    stack={equipmentSlots[meta.slotId]}
                    draggingItemDef={draggingItemDef}
                  />
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Right panel: Drag-and-Drop Inventory Grid */}
          <Card size="sm" className="bg-muted/20">
            <CardHeader>
              <CardTitle>Backpack</CardTitle>
              <CardDescription>
                Drag items between slots to organize or equip gear
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-5 gap-2">
                {inventorySlots.map((stack, index) => (
                  <InventoryGridSlotCell
                    key={index}
                    index={index}
                    stack={stack}
                  />
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {createPortal(
          <DragOverlay zIndex={100} dropAnimation={null}>
            {activeDrag && draggingItemDef ? (
              <div className="pointer-events-none flex size-16 items-center justify-center rounded-lg border border-primary bg-card/95 p-1 shadow-xl ring-2 ring-primary/40">
                <ItemVisual def={draggingItemDef} stack={activeDrag.stack} />
              </div>
            ) : null}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
    </TooltipProvider>
  );
}
