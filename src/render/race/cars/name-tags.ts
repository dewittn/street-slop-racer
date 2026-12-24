import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Racer } from "../../../sim/types";
import { onceFontLoads, paintedTexture, repaint, type Painter } from "../../painted-texture";
import { clamp } from "../easing";
import { VEIL } from "../veil";

type Tag = { id: number; sprite: THREE.Sprite; shape: number };

const { nameTags: tuning, signs: { colors, font } } = look;
const HIDDEN_BELOW = 0.02;

export function tagStrength(distance: number): number {
  return clamp((tuning.hiddenBeyondM - distance) / tuning.fadeM, 0, 1);
}

export function tagHeight(distance: number): number {
  return tuning.heightM * Math.max(1, distance / tuning.fullSizeM);
}

export class NameTags {
  readonly group = new THREE.Group();
  readonly #tags: Tag[];

  constructor(racers: readonly Pick<Racer, "id" | "name" | "paint">[], ids: readonly number[]) {
    this.#tags = racers.filter(({ id }) => ids.includes(id)).map(({ id, name, paint }) => {
      const { width, height } = tuning.picture;
      const painter = tagPainter(name, paint);
      const texture = paintedTexture(width, height, painter);
      onceFontLoads(font, () => repaint(texture, painter));
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, fog: false, toneMapped: false, ...VEIL }));
      sprite.name = "name-tag";
      sprite.center.set(0.5, 0);
      return { id, sprite, shape: width / height };
    });
    for (const { sprite } of this.#tags) this.group.add(sprite);
  }

  update(racers: readonly Racer[], { position }: THREE.Camera): void {
    for (const { id, sprite, shape } of this.#tags) {
      const racer = racers.find((candidate) => candidate.id === id);
      if (!racer) continue;
      const { x, y, z } = racer.vehicle;
      const distance = Math.hypot(x - position.x, y - position.y, z - position.z);
      const height = tagHeight(distance);
      sprite.position.set(x, y + tuning.raiseM, z);
      sprite.scale.set(height * shape, height, 1);
      sprite.material.opacity = racer.isWrecked ? 0 : tagStrength(distance);
      sprite.visible = sprite.material.opacity > HIDDEN_BELOW;
    }
  }

  dispose(): void {
    for (const { sprite } of this.#tags) {
      sprite.material.map?.dispose();
      sprite.material.dispose();
    }
  }
}

function tagPainter(name: string, paint: string): Painter {
  return (context, width, height) => {
    context.clearRect(0, 0, width, height);
    context.save();
    context.font = font;
    const { actualBoundingBoxAscent: ascent, width: wordWidth } = context.measureText(name);
    const { wordHeight, sidePadding, stripe, corner } = tuning.plate;
    const scale = Math.min((height * wordHeight) / ascent, (width - 2 * sidePadding) / wordWidth);
    const plate = wordWidth * scale + 2 * sidePadding;
    const left = (width - plate) / 2;
    context.beginPath();
    context.roundRect(left, 0, plate, height, corner);
    context.clip();
    context.fillStyle = colors.ink;
    context.fillRect(left, 0, plate, height);
    context.fillStyle = paint;
    context.fillRect(left, height - stripe, plate, stripe);
    context.setTransform(scale, 0, 0, scale, width / 2, (height - stripe + ascent * scale) / 2);
    context.fillStyle = colors.white;
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.fillText(name, 0, 0);
    context.restore();
  };
}
