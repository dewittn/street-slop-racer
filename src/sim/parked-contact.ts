import physics from "../../config/physics.json";
import traffic from "../../config/traffic.json";
import type { ParkedCar } from "../world/parked-cars";
import { collideBodies, type Body, type Heft, type Impact } from "./collision";

export type ParkedContact = Impact & { knocksLoose: boolean };

const IMMOVABLE: Heft = { mass: Infinity, steadiness: 1 };
const { parkedHoldsBelow } = physics.collision;

export function touchParked(body: Body, heft: Heft, car: ParkedCar): ParkedContact | undefined {
  const impact = collideBodies({ ...body }, heft, asBody(car), heftOf(car));
  if (!impact) return undefined;
  const knocksLoose = impact.speed > parkedHoldsBelow || heft.mass === Infinity;
  if (!knocksLoose) collideBodies(asBody(car), IMMOVABLE, body, heft);
  return { ...impact, knocksLoose };
}

export function ramParked(body: Body, heft: Heft, car: ParkedCar): void {
  collideBodies(body, heft, asBody(car), heftOf(car));
}

function asBody({ x, y, z, heading }: ParkedCar): Body {
  return { x, y, z, heading, vx: 0, vz: 0, yawRate: 0 };
}

function heftOf({ kind }: ParkedCar): Heft {
  return { mass: traffic.kinds[kind].massKg, steadiness: 0 };
}
