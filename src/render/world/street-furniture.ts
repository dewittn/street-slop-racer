import { Matrix4, type BufferGeometry } from "three";
import type { DrivingSide } from "../../world/city";
import type { SignalColour } from "../../world/signals";
import { linear, look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { addTaper } from "./tree-models";

const { lamp, signal } = look.props;
const LENS_ORDER: SignalColour[] = ["red", "yellow", "green"];
const LENS_PITCH_M = 0.4;
const LENS_FRONT_M = 0.2;
const LENS_SIDES = 12;
const SIDE_HEAD = { x: 0, y: 3.1 };
const HOUSING_M = { width: 0.42, height: 1.28, depth: 0.3 };

export type LensPlace = { colour: SignalColour; matrix: Matrix4 };

export function createLampModel(): BufferGeometry {
  const builder = new MeshBuilder();
  const pole = linear(lamp.pole);
  addTaper(builder, pole, { bottom: -0.3, top: 0.7, lower: 0.17, upper: 0.14 });
  addTaper(builder, pole, { bottom: 0.7, top: lamp.heightM, lower: 0.095, upper: 0.055 });
  builder.tinted(pole).box(lamp.reachM / 2, lamp.heightM - 0.05, 0, lamp.reachM, 0.07, 0.07);
  builder.tinted(linear(lamp.head)).box(lamp.reachM, lamp.heightM - 0.03, 0, 0.75, 0.13, 0.3);
  builder.tinted(linear(lamp.glow)).box(lamp.reachM, lamp.heightM - 0.11, 0, 0.6, 0.05, 0.22);
  return builder.toGeometry();
}

export function createSignalModel(side: DrivingSide): BufferGeometry {
  const builder = new MeshBuilder();
  const pole = linear(signal.pole);
  addTaper(builder, pole, { bottom: -0.3, top: 0.5, lower: 0.2, upper: 0.17 });
  addTaper(builder, pole, { bottom: 0.5, top: signal.heightM, lower: 0.11, upper: 0.075 });
  const reach = armReach(side);
  builder.tinted(pole).box(reach / 2, signal.heightM - 0.1, 0, Math.abs(reach), 0.1, 0.1);
  for (const { x, y } of headPlaces(side)) {
    builder.tinted(linear(signal.plate)).box(x, y, 0.02, HOUSING_M.width + 0.2, HOUSING_M.height + 0.2, 0.03);
    builder.tinted(linear(signal.housing)).box(x, y, 0.05, HOUSING_M.width, HOUSING_M.height, HOUSING_M.depth - 0.02);
    LENS_ORDER.forEach((_, i) => {
      builder.box(x, y + LENS_PITCH_M * (1 - i) + signal.lens + 0.02, LENS_FRONT_M + 0.1, signal.lens * 2.1, 0.03, 0.22);
    });
  }
  return builder.toGeometry();
}

export function createLensModel(): BufferGeometry {
  const builder = new MeshBuilder().facing(0, 0, 1);
  const centre = builder.vertex(0, 0, 0);
  const rim = Array.from({ length: LENS_SIDES }, (_, i) => {
    const angle = (i / LENS_SIDES) * Math.PI * 2;
    return builder.vertex(Math.cos(angle) * signal.lens, Math.sin(angle) * signal.lens, 0);
  });
  rim.forEach((vertex, i) => builder.triangle(centre, vertex, rim[(i + 1) % rim.length]));
  return builder.toGeometry();
}

export function lensPlaces(side: DrivingSide): LensPlace[] {
  return headPlaces(side).flatMap(({ x, y }) =>
    LENS_ORDER.map((colour, i) => ({ colour, matrix: new Matrix4().makeTranslation(x, y + LENS_PITCH_M * (1 - i), LENS_FRONT_M) })),
  );
}

function armReach(side: DrivingSide): number {
  return side === "right" ? -signal.reachM : signal.reachM;
}

function headPlaces(side: DrivingSide): { x: number; y: number }[] {
  return [SIDE_HEAD, { x: armReach(side), y: signal.heightM - 0.1 }];
}
