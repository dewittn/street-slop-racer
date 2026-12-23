import physics from "../../config/physics.json";
import type { Ground, Roof } from "../world/ground";
import type { VehicleState } from "./types";

type Flight = Pick<VehicleState, "x" | "y" | "z" | "vx" | "vy" | "vz">;
type Moment = { seconds: number; roof: Roof };

const { aheadSeconds, sampleM, mostSamples, headroomM, roomM, overM, alongCosine, pull } = physics.underDeck;

const EARLY = 0.3;
const LONGEST_PASSAGE = 3;

export function stayUnderDecks(flight: Flight, floor: number, ground: Ground, dt: number): void {
  if (ground.decks.length === 0) return;
  const roof = ground.roofAt(flight.x, flight.z, floor + roomM);
  if (roof && flight.y < roof.height && flight.y > roof.height - headroomM) {
    flight.y = roof.height - headroomM;
    flight.vy = Math.min(flight.vy, 0);
  }
  const fastest = fastestClimb(flight, floor, ground);
  if (flight.vy > fastest) flight.vy = Math.max(fastest, flight.vy - pull * dt);
}

function fastestClimb(flight: Flight, floor: number, ground: Ground): number {
  const { x, z, vx, vz } = flight;
  const samples = Math.min(mostSamples, Math.max(1, Math.ceil((Math.hypot(vx, vz) * aheadSeconds) / sampleM)));
  let fastest = Infinity;
  let passage: Moment[] = [];
  let below = floor;
  for (let i = 1; i <= samples || (passage.length > 0 && i <= samples * LONGEST_PASSAGE + 1); i++) {
    const seconds = (aheadSeconds * i) / samples;
    const [aheadX, aheadZ] = [x + vx * seconds, z + vz * seconds];
    below = ground.heightAt(aheadX, aheadZ, below);
    const roof = i <= samples * LONGEST_PASSAGE ? ground.roofAt(aheadX, aheadZ, below + roomM) : undefined;
    if (roof && passage.length === 0) passage.push({ seconds: (aheadSeconds * Math.max(i - 1, EARLY)) / samples, roof });
    if (roof) passage.push({ seconds, roof });
    if (roof || passage.length === 0) continue;
    fastest = Math.min(fastest, climbUnder(flight, passage));
    passage = [];
  }
  return fastest;
}

function climbUnder(flight: Flight, passage: readonly Moment[]): number {
  if (goesOver(flight, passage)) return Infinity;
  return Math.min(...passage.map(({ seconds, roof }) => (roof.height - headroomM - flight.y) / seconds + (physics.gravity * seconds) / 2));
}

function goesOver(flight: Flight, passage: readonly Moment[]): boolean {
  const [{ roof }] = passage;
  const isAlong = Math.abs(flight.vx * roof.dirX + flight.vz * roof.dirZ) > alongCosine * Math.hypot(flight.vx, flight.vz);
  const crossed = isAlong ? passage.slice(0, 1) : passage;
  return crossed.every((moment) => heightAfter(flight, moment.seconds) > moment.roof.height + overM);
}

function heightAfter({ y, vy }: Flight, seconds: number): number {
  return y + vy * seconds - (physics.gravity * seconds ** 2) / 2;
}
