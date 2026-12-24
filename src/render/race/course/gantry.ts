import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Gate } from "../../../course/types";
import type { City } from "../../../world/city";
import { archPath, boxArchGeometry } from "./arch-geometry";
import type { CityLights } from "../../lights/city-lights";
import { onceFontLoads, paintedTexture, repaint } from "../../painted-texture";
import { legSpread } from "./leg-room";
import type { RouteProfile } from "./route-profile";
import { bannerPainter, paintChecks, paintEdgeLines } from "./sign-textures";

const { gantry, signs } = look;
const BANNER_PIXELS = [1024, 192] as const;
const PATTERN_PIXELS = 128;
const LINE_ROWS = 2;
const LINE_COLUMNS = 14;

export class Gantry {
  readonly group = new THREE.Group();
  readonly #disposables: { dispose(): void }[] = [];
  readonly #lights: CityLights;

  constructor(gate: Gate, profile: RouteProfile, walls: City["walls"], lights: CityLights) {
    this.#lights = lights;
    const isFinish = gate.kind === "finish";
    const halfWidth = legSpread(gate, walls);
    const roadY = profile.heightAt(gate.s);
    const left = profile.groundBeside(gate.s, -halfWidth);
    const right = profile.groundBeside(gate.s, halfWidth);
    const base = { x: gate.x, y: roadY, z: gate.z };
    this.group.position.set(base.x, base.y, base.z);
    this.group.rotation.y = -Math.atan2(gate.dirX, -gate.dirZ);

    const path = archPath(
      { halfWidth, height: gantry.height, corner: gantry.corner, leftY: left.y - roadY - gantry.sinkM, rightY: right.y - roadY - gantry.sinkM },
      gantry.camber,
    );
    const pattern = this.#keep(paintedTexture(PATTERN_PIXELS, PATTERN_PIXELS, isFinish ? paintChecks : paintEdgeLines));
    pattern.wrapS = pattern.wrapT = THREE.RepeatWrapping;
    pattern.repeat.setScalar(1 / gantry.checkM);
    const skin = this.#painted(new THREE.MeshStandardMaterial({ roughness: 0.55, map: pattern }));
    this.#add("gantry", boxArchGeometry(path, gantry.thickness, gantry.depth), skin);
    this.#addBanner(isFinish, wordFor(isFinish, profile.route.isCircuit), halfWidth);
    if (isFinish) this.#addPaintedLine(gate, profile, pattern);
  }

  dispose(): void {
    for (const item of this.#disposables) item.dispose();
  }

  #addBanner(isFinish: boolean, word: string, halfWidth: number): void {
    const paint = bannerPainter(word, isFinish);
    const texture = this.#keep(paintedTexture(...BANNER_PIXELS, paint));
    onceFontLoads(signs.font, () => repaint(texture, paint));
    const height = gantry.bannerHeight;
    const width = Math.min((height * BANNER_PIXELS[0]) / BANNER_PIXELS[1], halfWidth * 2 - gantry.thickness);
    const material = this.#painted(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6, emissive: "#ffffff", emissiveMap: texture, emissiveIntensity: gantry.bannerGlow }));
    const y = gantry.height + gantry.camber - gantry.thickness / 2 - height / 2 + gantry.bannerOverlap;
    for (const side of [1, -1]) {
      const banner = this.#add("gantry-banner", new THREE.PlaneGeometry(width, height), material);
      banner.position.set(0, y, side * (gantry.depth / 2 + 0.03));
      banner.rotation.y = side === 1 ? 0 : Math.PI;
    }
  }

  #addPaintedLine(gate: Gate, profile: RouteProfile, checks: THREE.Texture): void {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const reach = gate.halfWidth - 1;
    for (let row = 0; row <= LINE_ROWS; row++) {
      for (let column = 0; column <= LINE_COLUMNS; column++) {
        const across = -reach + (2 * reach * column) / LINE_COLUMNS;
        const along = (row / LINE_ROWS - 0.5) * gantry.lineDepth;
        const { x, y, z } = profile.groundBeside(gate.s + along, across);
        positions.push(x, y + gantry.lineLift, z);
        uvs.push(across, along);
      }
    }
    for (let row = 0; row < LINE_ROWS; row++) {
      for (let column = 0; column < LINE_COLUMNS; column++) {
        const a = row * (LINE_COLUMNS + 1) + column;
        const b = a + LINE_COLUMNS + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = this.#painted(new THREE.MeshStandardMaterial({ map: checks, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    const line = this.#add("finish-line", geometry, material);
    line.castShadow = false;
    line.matrixAutoUpdate = false;
    this.group.updateMatrix();
    line.matrix.copy(this.group.matrix).invert();
  }

  #add(name: string, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): THREE.Mesh {
    const mesh = new THREE.Mesh(this.#keep(geometry), material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  #painted(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    return this.#keep(this.#lights.illuminate(material));
  }

  #keep<T extends { dispose(): void }>(item: T): T {
    this.#disposables.push(item);
    return item;
  }
}

function wordFor(isFinish: boolean, isCircuit: boolean): string {
  if (isCircuit) return signs.circuitWord;
  return isFinish ? signs.finishWord : signs.startWord;
}
