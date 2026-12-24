import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { rangeOf, type Random } from "../../../geo/random";
import type { CityLights } from "../../lights/city-lights";
import { clamp } from "../easing";

export type DebrisKind = keyof typeof look.debris.kinds;
type Shard = { life: number; floorY: number; speed: THREE.Vector3; spin: THREE.Vector3; position: THREE.Vector3; turn: THREE.Euler; size: THREE.Vector3 };

const { capacity, gravity, bounce, slide, fadeSeconds, hiddenWithin, fullBeyond, kinds } = look.debris;

export type Spot = { x: number; y: number; z: number; floorY: number };

export class Debris {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly #shards: Shard[];
  readonly #random: Random;
  readonly #palettes: Record<string, THREE.Color[]>;
  readonly #matrix = new THREE.Matrix4();
  readonly #rotation = new THREE.Quaternion();
  readonly #scale = new THREE.Vector3();
  #next = 0;
  #busy = false;

  constructor(random: Random, lights: CityLights) {
    this.#random = random;
    this.#palettes = Object.fromEntries(Object.entries(kinds).map(([kind, { colors }]) => [kind, colors.map((color) => new THREE.Color(color))]));
    this.#shards = Array.from({ length: capacity }, () => ({
      life: 0,
      floorY: 0,
      speed: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      position: new THREE.Vector3(),
      turn: new THREE.Euler(),
      size: new THREE.Vector3(),
    }));
    const geometry = new THREE.TetrahedronGeometry(0.62);
    this.mesh = new THREE.InstancedMesh(geometry, lights.illuminate(new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true })), capacity);
    this.mesh.name = "debris";
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.visible = false;
  }

  burst(kind: DebrisKind, { x, y, z, floorY }: Spot, vx: number, vz: number, tint?: THREE.Color, share = 1): void {
    const { count, size, spread, rise, height } = kinds[kind];
    const palette = this.#palettes[kind];
    for (let i = 0; i < count * share; i++) {
      const index = this.#next;
      this.#next = (index + 1) % capacity;
      const shard = this.#shards[index];
      shard.life = fadeSeconds;
      shard.floorY = floorY;
      shard.position.set(x + this.#spread(0.5), y + rangeOf(height, this.#random), z + this.#spread(0.5));
      shard.speed.set(vx + this.#spread(spread), this.#random() * rise, vz + this.#spread(spread));
      shard.spin.set(this.#spread(14), this.#spread(14), this.#spread(14));
      shard.size.set(rangeOf(size, this.#random), rangeOf(size, this.#random) * 0.4, rangeOf(size, this.#random));
      this.mesh.setColorAt(index, tint && i % 2 === 0 ? tint : palette[i % palette.length]);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.#busy = true;
  }

  update(eye: THREE.Vector3, dt: number): void {
    this.mesh.visible = this.#busy;
    if (!this.#busy) return;
    this.#busy = false;
    this.#shards.forEach((shard, index) => {
      if (shard.life > 0) this.#advance(shard, dt);
      const clear = clamp((shard.position.distanceTo(eye) - hiddenWithin) / (fullBeyond - hiddenWithin), 0, 1);
      this.#scale.copy(shard.size).multiplyScalar(clamp(shard.life, 0, 1) * clear);
      this.#matrix.compose(shard.position, this.#rotation.setFromEuler(shard.turn), this.#scale);
      this.mesh.setMatrixAt(index, this.#matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    for (const shard of this.#shards) shard.life = 0;
    this.#busy = false;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }

  #advance(shard: Shard, dt: number): void {
    this.#busy = true;
    shard.life -= dt;
    shard.speed.y -= gravity * dt;
    shard.position.addScaledVector(shard.speed, dt);
    shard.turn.x += shard.spin.x * dt;
    shard.turn.y += shard.spin.y * dt;
    shard.turn.z += shard.spin.z * dt;
    if (shard.position.y > shard.floorY + 0.05) return;
    shard.position.y = shard.floorY + 0.05;
    shard.speed.set(shard.speed.x * slide, Math.abs(shard.speed.y) * bounce, shard.speed.z * slide);
    shard.spin.multiplyScalar(slide);
  }

  #spread(amount: number): number {
    return (this.#random() * 2 - 1) * amount;
  }
}
