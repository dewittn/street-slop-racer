import type * as THREE from "three";
import bodies from "../../../../config/car-bodies.json";
import type { WheelStyle } from "./body-spec";
import { assemble } from "./car-geometry";
import { Shell, type Vec3 } from "./shell";
import type { SurfaceName } from "./surfaces";

type Ring = readonly [x: number, radius: number];

const SEGMENTS = 28;
const TYRE: readonly Ring[] = [
  [-0.5, 0.6],
  [-0.5, 0.9],
  [-0.4, 0.985],
  [-0.2, 1],
  [0.2, 1],
  [0.4, 0.985],
  [0.5, 0.92],
  [0.52, 0.8],
  [0.47, 0.7],
];
const RIM_LIP: readonly Ring[] = [
  [0.47, 0.72],
  [0.49, 0.69],
  [0.44, 0.645],
  [0.36, 0.63],
];
const BARREL: readonly Ring[] = [
  [0.36, 0.63],
  [0.02, 0.6],
  [0.02, 0],
];
const BRAKE_DISC: readonly Ring[] = [
  [0.05, 0.5],
  [0.12, 0.5],
  [0.12, 0],
];
const HUB: readonly Ring[] = [
  [0.1, 0.17],
  [0.38, 0.15],
  [0.42, 0.09],
  [0.42, 0],
];
const SPOKE_INNER_R = 0.1;
const SPOKE_OUTER_R = 0.655;

export function buildWheelGeometry(style: WheelStyle): THREE.BufferGeometry {
  const { spokes, spokeWidth, dish, rim } = bodies.wheels[style];
  const surface = rim as SurfaceName;
  const shell = new Shell();
  revolve(shell, TYRE, "rubber");
  revolve(shell, RIM_LIP, surface);
  revolve(shell, BARREL, "well");
  revolve(shell, BRAKE_DISC, "disc");
  revolve(shell, HUB, surface);
  for (let i = 0; i < spokes; i++) addSpoke(shell, (i / spokes) * Math.PI * 2, spokeWidth, dish, surface);
  return assemble([shell.toFacets(0.7)]);
}

function revolve(shell: Shell, profile: readonly Ring[], surface: SurfaceName): void {
  for (let i = 0; i < SEGMENTS; i++) {
    const from = (i / SEGMENTS) * Math.PI * 2;
    const to = ((i + 1) / SEGMENTS) * Math.PI * 2;
    for (let row = 0; row < profile.length - 1; row++) {
      const near = profile[row];
      const far = profile[row + 1];
      shell.quad(onRing(near, from), onRing(near, to), onRing(far, to), onRing(far, from), surface);
    }
  }
}

function onRing([x, radius]: Ring, angle: number): Vec3 {
  return [x, Math.sin(angle) * radius, -Math.cos(angle) * radius];
}

function addSpoke(shell: Shell, angle: number, width: number, dish: number, surface: SurfaceName): void {
  const pointAt = (radius: number, across: number, x: number): Vec3 => [
    x,
    Math.sin(angle) * radius + Math.cos(angle) * across,
    -Math.cos(angle) * radius + Math.sin(angle) * across,
  ];
  const innerX = 0.44 - dish;
  const half = width / 2;
  const tip = half * 0.72;
  const face = [
    pointAt(SPOKE_INNER_R, -half, innerX),
    pointAt(SPOKE_INNER_R, half, innerX),
    pointAt(SPOKE_OUTER_R, tip, 0.43),
    pointAt(SPOKE_OUTER_R, -tip, 0.43),
  ];
  const back = [
    pointAt(SPOKE_INNER_R, -half * 1.3, innerX - 0.16),
    pointAt(SPOKE_INNER_R, half * 1.3, innerX - 0.16),
    pointAt(SPOKE_OUTER_R, tip * 1.3, 0.3),
    pointAt(SPOKE_OUTER_R, -tip * 1.3, 0.3),
  ];
  shell.quad(face[0], face[3], face[2], face[1], surface);
  shell.quad(back[1], face[1], face[2], back[2], surface);
  shell.quad(back[3], face[3], face[0], back[0], surface);
}
