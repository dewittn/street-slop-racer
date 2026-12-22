import { BufferAttribute, BufferGeometry } from "three";
import type { Rgb } from "./look";

export type Surface = { photo: number; pattern?: number; seed?: number };

const FIRST_CAPACITY = 256;
const NORMAL_SCALE = 127;
const SHADE_SCALE = 200;
const BYTE = 255;

type Growable = Float32Array | Int8Array | Uint8Array | Uint32Array;

export class MeshBuilder {
  #positions = new Float32Array(FIRST_CAPACITY * 3);
  #normals = new Int8Array(FIRST_CAPACITY * 4);
  #uvs = new Float32Array(FIRST_CAPACITY * 2);
  #colours = new Float32Array(FIRST_CAPACITY * 3);
  #surfaces = new Uint8Array(FIRST_CAPACITY * 4);
  #indices = new Uint32Array(FIRST_CAPACITY * 6);
  #vertexCount = 0;
  #indexCount = 0;
  #normal: Rgb = [0, NORMAL_SCALE, 0];
  #colour: Rgb = [1, 1, 1];
  #photo = 0;
  #shade = SHADE_SCALE;
  #pattern = 0;
  #seed = 0;

  get isEmpty(): boolean {
    return this.#indexCount === 0;
  }

  facing(x: number, y: number, z: number): this {
    this.#normal = [x * NORMAL_SCALE, y * NORMAL_SCALE, z * NORMAL_SCALE];
    return this;
  }

  tinted(colour: Rgb): this {
    this.#colour = colour;
    return this;
  }

  covered({ photo, pattern = 0, seed = 0 }: Surface): this {
    this.#photo = photo;
    this.#pattern = pattern;
    this.#seed = seed;
    return this;
  }

  blended(a: number, b: number, c: number, d: number): this {
    this.#photo = a * BYTE;
    this.#shade = b * BYTE;
    this.#pattern = c * BYTE;
    this.#seed = d * BYTE;
    return this;
  }

  shaded(shade: number): this {
    this.#shade = Math.min(BYTE, shade * SHADE_SCALE);
    return this;
  }

  vertex(x: number, y: number, z: number, u = 0, v = 0): number {
    const index = this.#vertexCount++;
    if (index * 3 >= this.#positions.length) this.#growVertices();
    write3(this.#positions, index * 3, x, y, z);
    write3(this.#normals, index * 4, ...this.#normal);
    write3(this.#colours, index * 3, ...this.#colour);
    write2(this.#uvs, index * 2, u, v);
    write3(this.#surfaces, index * 4, this.#photo, this.#shade, this.#pattern);
    this.#surfaces[index * 4 + 3] = this.#seed;
    return index;
  }

  triangle(a: number, b: number, c: number): void {
    if (this.#indexCount + 3 > this.#indices.length) this.#indices = doubled(this.#indices);
    this.#indices[this.#indexCount] = a;
    this.#indices[this.#indexCount + 1] = b;
    this.#indices[this.#indexCount + 2] = c;
    this.#indexCount += 3;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  box(x: number, y: number, z: number, width: number, height: number, depth: number): void {
    const [w, h, d] = [width / 2, height / 2, depth / 2];
    this.#face([1, 0, 0], [x + w, y, z], [0, 0, -d], [0, h, 0]);
    this.#face([-1, 0, 0], [x - w, y, z], [0, 0, d], [0, h, 0]);
    this.#face([0, 0, 1], [x, y, z + d], [w, 0, 0], [0, h, 0]);
    this.#face([0, 0, -1], [x, y, z - d], [-w, 0, 0], [0, h, 0]);
    this.#face([0, 1, 0], [x, y + h, z], [w, 0, 0], [0, 0, -d]);
    this.#face([0, -1, 0], [x, y - h, z], [w, 0, 0], [0, 0, d]);
  }

  toGeometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    const count = this.#vertexCount;
    geometry.setAttribute("position", new BufferAttribute(this.#positions.slice(0, count * 3), 3));
    geometry.setAttribute("normal", new BufferAttribute(this.#normals.slice(0, count * 4), 4, true));
    geometry.setAttribute("uv", new BufferAttribute(this.#uvs.slice(0, count * 2), 2));
    geometry.setAttribute("color", new BufferAttribute(this.#colours.slice(0, count * 3), 3));
    geometry.setAttribute("surface", new BufferAttribute(this.#surfaces.slice(0, count * 4), 4));
    geometry.setIndex(new BufferAttribute(this.#indices.slice(0, this.#indexCount), 1));
    return geometry;
  }

  #face(normal: Rgb, centre: Rgb, right: Rgb, up: Rgb): void {
    this.facing(...normal);
    const corner = (across: number, along: number) =>
      this.vertex(
        centre[0] + right[0] * across + up[0] * along,
        centre[1] + right[1] * across + up[1] * along,
        centre[2] + right[2] * across + up[2] * along,
        (across + 1) / 2,
        (along + 1) / 2,
      );
    this.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1));
  }

  #growVertices(): void {
    this.#positions = doubled(this.#positions);
    this.#normals = doubled(this.#normals);
    this.#uvs = doubled(this.#uvs);
    this.#colours = doubled(this.#colours);
    this.#surfaces = doubled(this.#surfaces);
  }
}

function write2(target: Growable, at: number, a: number, b: number): void {
  target[at] = a;
  target[at + 1] = b;
}

function write3(target: Growable, at: number, a: number, b: number, c: number): void {
  target[at] = a;
  target[at + 1] = b;
  target[at + 2] = c;
}

function doubled<T extends Growable>(source: T): T {
  const Store = source.constructor as new (length: number) => T;
  const next = new Store(source.length * 2);
  next.set(source);
  return next;
}
