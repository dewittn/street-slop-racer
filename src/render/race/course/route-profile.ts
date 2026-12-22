import type { Pose } from "../../../geo/polyline";
import type { Route } from "../../../course/types";
import { wrapRouteS } from "../../../course/planner";
import type { Ground } from "../../../world/ground";

const STEP_M = 2;

export class RouteProfile {
  readonly route: Route;
  readonly ground: Ground;
  readonly #heights: Float32Array;

  constructor(route: Route, ground: Ground) {
    this.route = route;
    this.ground = ground;
    const count = Math.ceil(route.line.length / STEP_M) + 1;
    this.#heights = new Float32Array(count);
    let height = Infinity;
    for (let i = 0; i < count; i++) {
      const { x, z } = route.line.at(i * STEP_M);
      height = ground.heightAt(x, z, height);
      this.#heights[i] = height;
    }
  }

  poseAt(s: number): Pose {
    return this.route.line.at(wrapRouteS(this.route, s));
  }

  heightAt(s: number): number {
    const position = wrapRouteS(this.route, s) / STEP_M;
    const index = Math.min(this.#heights.length - 2, Math.floor(position));
    return this.#heights[index] + (this.#heights[index + 1] - this.#heights[index]) * Math.min(1, position - index);
  }

  groundBeside(s: number, right: number): { x: number; y: number; z: number } {
    const { x, z, dirX, dirZ } = this.poseAt(s);
    const point = { x: x - dirZ * right, z: z + dirX * right };
    return { ...point, y: this.ground.heightAt(point.x, point.z, this.heightAt(s)) };
  }
}
