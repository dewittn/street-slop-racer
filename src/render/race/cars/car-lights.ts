import * as THREE from "three";
import bodies from "../../../../config/car-bodies.json";
import look from "../../../../config/race-look.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { createGlowMaterial, createGlowQuad, setGlow } from "../../lights/glow-sprite";
import type { LightsLook } from "../../mood";
import type { BeaconPower } from "./beacon";
import { BeamPools } from "./beam-pools";
import type { CarPose } from "./car-rig";
import { uploadFirst } from "./upload";

export type LampPlaces = { head: THREE.Vector3; tail: THREE.Vector3; beacon?: THREE.Vector3 };
type Shine = { head: number; tail: number };

const HEAD_PATTERN = 1;
const TAIL_PATTERN = 2;
const BEACON_PATTERN = 9;
const BEACON_GLOWS = 4;
const PATTERN_AT = 3;
const LAMPS_PER_CAR = 4;
const SIDES = [-1, 1];
const NOSE_GAP_M = 0.05;
const PLAYER_TRAIL = 0.6;
const LAMP_HEIGHT_M = 0.4;

export class CarLights {
  readonly group = new THREE.Group();
  readonly #look: LightsLook["cars"];
  readonly #glows: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #pools: BeamPools;
  readonly #matrix = new THREE.Matrix4();
  readonly #local = new THREE.Matrix4();
  readonly #colour = new THREE.Color();
  readonly #headColour: THREE.Color;
  readonly #tailColour: THREE.Color;
  readonly #redColour = new THREE.Color(bodies.surfaces.redBeacon.color);
  readonly #blueColour = new THREE.Color(bodies.surfaces.blueBeacon.color);

  constructor(capacity: number, lights: LightsLook["cars"]) {
    this.#look = lights;
    this.#headColour = new THREE.Color(lights.headColor);
    this.#tailColour = new THREE.Color(lights.tailColor);
    const material = createGlowMaterial(lights.glow, { isOneSided: true });
    setGlow(material, lights.glow);
    this.#glows = new THREE.InstancedMesh(createGlowQuad(), material, capacity * LAMPS_PER_CAR + BEACON_GLOWS);
    this.#glows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.#glows.setColorAt(0, this.#headColour);
    this.#glows.frustumCulled = false;
    this.#glows.renderOrder = SEE_THROUGH_ORDER.glows;
    this.#pools = new BeamPools(capacity, lights);
    this.group.add(this.#pools.mesh, this.#glows);
  }

  begin(): void {
    this.#glows.count = 0;
    this.#pools.begin();
  }

  add(rig: CarPose, places: LampPlaces, isPlayer: boolean, isWrecked: boolean): void {
    const { headGlow, tailGlow, brakeGlow } = this.#look;
    const shine: Shine = {
      head: isWrecked ? 0 : headGlow,
      tail: (isWrecked ? 0 : tailGlow) + rig.brake * brakeGlow,
    };
    for (const side of SIDES) {
      this.#shine(rig.body, places.head, side, this.#headColour, shine.head, true);
      this.#shine(rig.body, places.tail, side, this.#tailColour, shine.tail, false);
    }
    if (!isWrecked) this.#pools.add(rig.chassis, places, isPlayer ? 0 : 1, (isPlayer ? PLAYER_TRAIL : 1) * (1 + rig.brake));
  }

  flash({ body }: CarPose, { beacon }: LampPlaces, { red, blue }: BeaconPower): void {
    if (!beacon) return;
    for (const facesAhead of [true, false]) {
      this.#shine(body, beacon, -1, this.#redColour, red * look.lightBar.glow, facesAhead);
      this.#shine(body, beacon, 1, this.#blueColour, blue * look.lightBar.glow, facesAhead);
    }
  }

  commit(): void {
    for (const attribute of [this.#glows.instanceMatrix, this.#glows.instanceColor]) uploadFirst(attribute, this.#glows.count);
    this.#pools.commit();
  }

  dispose(): void {
    this.#glows.geometry.dispose();
    this.#glows.material.dispose();
    this.#glows.dispose();
    this.#pools.dispose();
  }

  #shine(body: THREE.Matrix4, { x, y, z }: THREE.Vector3, side: number, colour: THREE.Color, power: number, facesAhead: boolean): void {
    if (power <= 0) return;
    this.#local.makeRotationY(facesAhead ? Math.PI : 0).setPosition(side * x, y, z + (facesAhead ? -NOSE_GAP_M : NOSE_GAP_M));
    const index = this.#glows.count++;
    this.#glows.setMatrixAt(index, this.#matrix.multiplyMatrices(body, this.#local));
    this.#glows.setColorAt(index, this.#colour.copy(colour).multiplyScalar(power));
  }
}

export function findLampPlaces(body: THREE.BufferGeometry): LampPlaces {
  const [head, tail] = [middleOf(body, HEAD_PATTERN), middleOf(body, TAIL_PATTERN)];
  if (!head || !tail) throw new Error("A car body has no lamps to light.");
  return { head, tail, beacon: middleOf(body, BEACON_PATTERN) };
}

function middleOf(body: THREE.BufferGeometry, pattern: number): THREE.Vector3 | undefined {
  const position = body.getAttribute("position");
  const finish = body.getAttribute("finish");
  const corners: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    if (finish.getComponent(i, PATTERN_AT) !== pattern || position.getX(i) <= 0) continue;
    corners.push(new THREE.Vector3().fromBufferAttribute(position, i));
  }
  const lowest = Math.min(...corners.map(({ y }) => y));
  const box = new THREE.Box3().setFromPoints(corners.filter(({ y }) => y < lowest + LAMP_HEIGHT_M));
  return box.isEmpty() ? undefined : box.getCenter(new THREE.Vector3());
}

