import * as THREE from "three";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import type { SurfaceName } from "./surfaces";

export type Vec3 = readonly [number, number, number];

const CREASE_ANGLE = 0.8;
const MIN_DOUBLE_AREA = 1e-7;

export type Facets = {
  positions: Float32Array;
  normals: Float32Array;
  surfaces: SurfaceName[];
  details?: Float32Array;
  panels?: Uint8Array;
  recesses?: Float32Array;
};

export class Shell {
  readonly #positions: number[] = [];
  readonly #surfaces: SurfaceName[] = [];

  triangle(a: Vec3, b: Vec3, c: Vec3, surface: SurfaceName): void {
    if (doubleArea(a, b, c) < MIN_DOUBLE_AREA) return;
    this.#positions.push(...a, ...b, ...c);
    this.#surfaces.push(surface);
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, surface: SurfaceName): void {
    this.triangle(a, b, c, surface);
    this.triangle(a, c, d, surface);
  }

  quadOnBothSides(a: Vec3, b: Vec3, c: Vec3, d: Vec3, surface: SurfaceName): void {
    this.quad(a, b, c, d, surface);
    this.quad(flip(a), flip(d), flip(c), flip(b), surface);
  }

  reshape(move: (point: THREE.Vector3) => void): void {
    const point = new THREE.Vector3();
    for (let i = 0; i < this.#positions.length; i += 3) {
      move(point.fromArray(this.#positions, i));
      point.toArray(this.#positions, i);
    }
  }

  toFacets(creaseAngle = CREASE_ANGLE): Facets {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.#positions, 3));
    const creased = toCreasedNormals(geometry, creaseAngle);
    return {
      positions: creased.getAttribute("position").array as Float32Array,
      normals: creased.getAttribute("normal").array as Float32Array,
      surfaces: this.#surfaces,
    };
  }
}

function flip([x, y, z]: Vec3): Vec3 {
  return [-x, y, z];
}

function doubleArea(a: Vec3, b: Vec3, c: Vec3): number {
  const abX = b[0] - a[0];
  const abY = b[1] - a[1];
  const abZ = b[2] - a[2];
  const acX = c[0] - a[0];
  const acY = c[1] - a[1];
  const acZ = c[2] - a[2];
  return Math.hypot(abY * acZ - abZ * acY, abZ * acX - abX * acZ, abX * acY - abY * acX);
}
