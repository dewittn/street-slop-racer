import * as THREE from "three";
import tuning from "../../../../config/street-signs.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import type { CrossStreet } from "../../../world/cross-streets";
import { shortenStreet } from "../../../world/shorten-street";
import { VEIL } from "../veil";
import { paintedTexture } from "./sign-textures";

type PlateColours = { plate: string; ink: string };

const { paint, arrows } = tuning;

export function signWords({ name, side }: Pick<CrossStreet, "name" | "side">): string {
  const short = shortenStreet(name);
  if (side === "right") return `${short} ${arrows.right}`;
  return side === "both" ? short : `${arrows[side]} ${short}`;
}

export class SignPlate {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  aspect = 1;
  #words = "";
  #colours: PlateColours = paint;
  readonly #texture = paintedTexture(paint.width, paint.height, () => undefined);

  constructor(geometry: THREE.PlaneGeometry, brightness: number) {
    const material = new THREE.MeshBasicMaterial({ map: this.#texture, fog: false, ...VEIL });
    material.color.setScalar(brightness);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.signs;
    this.mesh.visible = false;
  }

  write(words: string, isWanted = false): void {
    this.#words = words;
    this.#colours = isWanted ? paint.wanted : paint;
    this.repaint();
  }

  repaint(): void {
    const canvas = this.#texture.image as HTMLCanvasElement;
    const width = paintPlate(canvas.getContext("2d")!, this.#words, this.#colours);
    this.aspect = width / paint.height;
    this.#texture.repeat.x = width / paint.width;
    this.#texture.offset.x = (1 - this.#texture.repeat.x) / 2;
    this.#texture.needsUpdate = true;
  }

  dispose(): void {
    this.#texture.dispose();
    this.mesh.material.dispose();
  }
}

function paintPlate(context: CanvasRenderingContext2D, words: string, { plate, ink }: PlateColours): number {
  const { height, padding, inset, border, corner, font, baselineShift } = paint;
  context.clearRect(0, 0, paint.width, height);
  context.font = font;
  context.textAlign = "center";
  context.textBaseline = "middle";
  const room = paint.width - padding * 2;
  const wordWidth = context.measureText(words).width;
  const width = Math.min(room, wordWidth) + padding * 2;
  const left = (paint.width - width) / 2;
  context.fillStyle = plate;
  context.beginPath();
  context.roundRect(left, 0, width, height, corner);
  context.fill();
  context.strokeStyle = ink;
  context.lineWidth = border;
  context.beginPath();
  context.roundRect(left + inset + border / 2, inset + border / 2, width - inset * 2 - border, height - inset * 2 - border, corner - inset);
  context.stroke();
  context.fillStyle = ink;
  context.fillText(words, paint.width / 2, height * (0.5 + baselineShift), room);
  return width;
}
