import { Container, Sprite, Texture, type Spritesheet, type Ticker } from "pixi.js";
import type { CharacterForm } from "../app/contracts";
import { eyes, hairs, outfits, skins } from "../game/content/appearance";

export function mountPlayerFigure(
  actor: Container,
  sheet: Spritesheet,
  ticker: Ticker,
  appearance: CharacterForm | undefined,
  reducedMotion: boolean,
  cellSize: number,
) {
  const figure = actor.addChildAt(new Container(), 0);
  figure.x = 4;
  const legs = figure.addChild(new Container());
  const torso = figure.addChild(new Container());
  const body = `body_${appearance?.body ?? 1}_${appearance?.face ?? 0}_${appearance?.eyes ?? 0}`;
  const outfit = outfits[appearance?.race ?? 0];
  function layer(parent: Container, id: string, tint?: string) {
    const sprite = parent.addChild(new Sprite(sheet.textures[id]));
    if (tint) sprite.tint = tint;
    return sprite;
  }
  const base = layer(torso, body + "_base");
  const clothing = layer(torso, body + "_outfit", outfit);
  layer(torso, body + "_skin", skins[appearance?.skin ?? 1]);
  layer(torso, body + "_eyes", eyes[appearance?.eyeColor ?? 0]);
  layer(torso, `hair_mask_${appearance?.hair ?? 0}`, hairs[appearance?.hairColor ?? 0]);

  // Only the lower eight rows of the two body layers are replaced by the walk cels.
  const bodyLayers = [base, clothing].map((sprite) => {
    const standing = sprite.texture;
    const frame = standing.frame.clone();
    frame.height = 16;
    const upper = new Texture({ source: standing.source, frame });
    return { sprite, standing, upper };
  });
  const walkLayers = ["boots", "fabric"].map((name) => {
    const frames = [1, 2, 3, 4].map((i) => sheet.textures[`player_walk_${name}_${i}`]);
    const sprite = legs.addChild(new Sprite(frames[0]));
    if (name === "fabric") sprite.tint = outfit;
    return { sprite, frames };
  });
  legs.visible = false;
  const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
  let lastX = actor.x;
  let lastY = actor.y;
  let travel = 0;
  let stillMs = 0;
  let pose = -1;

  function update(clock: Ticker) {
    const distance = Math.hypot(actor.x - lastX, actor.y - lastY) / cellSize;
    lastX = actor.x;
    lastY = actor.y;
    stillMs = distance > 0 ? 0 : stillMs + clock.elapsedMS;
    let next = -1;
    if (!reducedMotion && !motionPreference.matches && distance < 2 && (distance > 0 || (pose >= 0 && stillMs < 65))) {
      travel = (travel + distance) % 4;
      next = Math.floor(travel);
    } else {
      travel = 0;
    }
    if (next === pose) return;
    pose = next;
    const walking = pose >= 0;
    legs.visible = walking;
    torso.y = walking && pose % 2 === 1 ? -1 : 0;
    for (const { sprite, standing, upper } of bodyLayers) sprite.texture = walking ? upper : standing;
    if (walking) for (const { sprite, frames } of walkLayers) sprite.texture = frames[pose];
  }
  ticker.add(update);
  return () => {
    ticker.remove(update);
    figure.destroy({ children: true });
    for (const { upper } of bodyLayers) upper.destroy();
  };
}
