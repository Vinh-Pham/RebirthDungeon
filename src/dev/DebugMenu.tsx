import { Button, ComboBox, Input, Label, ListBox, NumberField, Select } from "@heroui/react";
import { useState } from "react";
import type { GameView } from "../app/contracts";
import { skillCatalog } from "../game/content/skills";
import { equipmentCatalog, supplyNames, type DebugCommand } from "./commands";

const gear = [...equipmentCatalog.values()].sort((a, b) => a.name.localeCompare(b.name));
const skills = Object.values(skillCatalog).sort((a, b) => a.name.localeCompare(b.name));
const supplyOptions = Object.entries(supplyNames).map(([id, name]) => ({ id, name }));

function Choice({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  change: (value: string) => void;
}) {
  return (
    <Select className="min-w-0" value={value} onChange={(id) => typeof id === "string" && change(id)}>
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox items={options}>
          {(item) => (
            <ListBox.Item id={item.id} textValue={item.name}>
              {item.name}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          )}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

export default function DebugMenu({ view, run }: { view: GameView; run: (command: DebugCommand) => Promise<string> }) {
  const [resource, setResource] = useState<keyof typeof supplyNames>("gold");
  const [quantity, setQuantity] = useState(100);
  const [itemId, setItemId] = useState("");
  const [skillId, setSkillId] = useState(skills[0].id);
  const savedRank = (id: string) => view.skills.find((s) => s.id === id)?.rank ?? skillCatalog[id].ranks[0].rank;
  const [rank, setRank] = useState(() => savedRank(skillId));
  const [notice, setNotice] = useState("");
  const ranks = skillCatalog[skillId].ranks.map(({ rank }) => ({ id: rank, name: rank }));
  async function apply(command: DebugCommand) {
    try {
      setNotice(await run(command));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {view.screen !== "world" ? (
        <p>Enter the world with a character to use these tools.</p>
      ) : (
        <>
          <div className="grid grid-cols-[1fr_6rem] items-end gap-2 sm:grid-cols-[1fr_8rem_auto]">
            <Choice
              label="Resource"
              value={resource}
              options={supplyOptions}
              change={(id) => {
                if (Object.hasOwn(supplyNames, id)) setResource(id as keyof typeof supplyNames);
              }}
            />
            <NumberField value={quantity} onChange={setQuantity} minValue={1} step={1}>
              <Label>Quantity</Label>
              <NumberField.Group>
                <NumberField.Input className="w-full min-w-0" />
              </NumberField.Group>
            </NumberField>
            <Button
              variant="secondary"
              isDisabled={view.busy || !Number.isSafeInteger(quantity) || quantity < 1}
              onPress={() => void apply({ type: "supplies", resource, quantity })}
            >
              Add resource
            </Button>
          </div>

          <div className="grid items-end gap-2 border-t border-border pt-4 sm:grid-cols-[1fr_auto]">
            <ComboBox defaultItems={gear} onChange={(id) => setItemId(typeof id === "string" ? id : "")}>
              <Label>Equipment</Label>
              <ComboBox.InputGroup>
                <Input placeholder="Find equipment…" />
                <ComboBox.Trigger />
              </ComboBox.InputGroup>
              <ComboBox.Popover>
                <ListBox>
                  {(item: (typeof gear)[number]) => (
                    <ListBox.Item id={item.id} textValue={item.name}>
                      {item.name}
                    </ListBox.Item>
                  )}
                </ListBox>
              </ComboBox.Popover>
            </ComboBox>
            <Button
              variant="secondary"
              isDisabled={view.busy || !!view.encounter || !itemId}
              onPress={() => void apply({ type: "equip", id: itemId })}
            >
              Equip item
            </Button>
          </div>

          <div className="grid grid-cols-[1fr_5rem] items-end gap-2 border-t border-border pt-4 sm:grid-cols-[1fr_5rem_auto]">
            <Choice
              label="Skill"
              value={skillId}
              options={skills}
              change={(id) => {
                setSkillId(id);
                setRank(savedRank(id));
              }}
            />
            <Choice label="Rank" value={rank} options={ranks} change={setRank} />
            <Button
              variant="secondary"
              isDisabled={view.busy || !!view.encounter}
              onPress={() => void apply({ type: "skill", id: skillId, rank })}
            >
              Set rank
            </Button>
          </div>
          {view.encounter && (
            <p className="text-sm text-muted">Equipment and skill ranks can be changed between encounters.</p>
          )}
          <p role="status" className="min-h-5 text-sm">
            {notice}
          </p>
        </>
      )}
    </div>
  );
}
