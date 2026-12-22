import physics from "../../config/physics.json";
import type { Ground } from "../world/ground";
import type { VehicleState } from "./types";

type Flight = Pick<VehicleState, "x" | "y" | "z" | "vx" | "vy" | "vz">;

const { minSpeed, probeSeconds, clearanceM, ledgeM } = physics.takeOff;
const PULL = physics.gravity * physics.airborneFactor;

export function leavesGround({ x, y, z, vx, vy, vz }: Flight, ground: Ground, height: number, dt: number): boolean {
  if (Math.hypot(vx, vz) < minSpeed) return false;
  const gap = y + vy * dt - height;
  if (gap <= PULL * dt * dt) return false;
  if (gap > ledgeM) return true;
  return probeSeconds.every((ahead) => {
    const seconds = ahead + dt;
    const flightY = y + vy * seconds - (PULL * seconds * seconds) / 2;
    return flightY > ground.heightAt(x + vx * ahead, z + vz * ahead, y) + clearanceM;
  });
}
