import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import look from "../../../../config/race-look.json";
import { projectOnSegment } from "../../../geo/polyline";
import type { Point } from "../../../geo/projection";
import type { Turn } from "../../../course/types";
import type { City } from "../../../world/city";
import type { CityLights } from "../../lights/city-lights";
import { paintedTexture } from "../../painted-texture";
import type { RouteProfile } from "./route-profile";
import { paintChevron } from "./sign-textures";

type Site = Point & { heading: number };

const { turnBoards: tuning, signs } = look;
const TEXTURE_PIXELS = 256;
const NEAREST_M = 5;
const FARTHEST_M = 32;
const SEARCH_STEP_M = 0.5;
const SEARCH_ANGLES = [0, 0.3, -0.3, 0.6, -0.6];
const WALL_SEARCH_M = 4;

export class TurnBoards {
  readonly group = new THREE.Group();
  readonly #disposables: { dispose(): void }[] = [];

  constructor(profile: RouteProfile, city: City, lights: CityLights) {
    const { turns } = profile.route;
    if (turns.length === 0) return;
    const boards: THREE.BufferGeometry[] = [];
    const frames: THREE.BufferGeometry[] = [];
    for (const turn of turns) {
      const site = findSite(turn, city);
      const y = city.ground.heightAt(site.x, site.z, profile.heightAt(turn.s));
      const place = new THREE.Matrix4().makeRotationY(-site.heading).setPosition(site.x, y, site.z);
      boards.push(...panelsFor(turn).map((panel) => panel.applyMatrix4(place)));
      frames.push(...frameParts().map((part) => part.applyMatrix4(place)));
    }
    const texture = paintedTexture(TEXTURE_PIXELS, TEXTURE_PIXELS, paintChevron);
    const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.5, emissive: "#ffffff", emissiveMap: texture, emissiveIntensity: tuning.glow });
    const frame = new THREE.MeshStandardMaterial({ color: signs.colors.post, roughness: 0.6, metalness: 0.3 });
    this.#disposables.push(texture);
    this.#add("turn-boards", boards, lights.illuminate(face));
    this.#add("turn-board-frames", frames, lights.illuminate(frame));
  }

  dispose(): void {
    for (const item of this.#disposables) item.dispose();
  }

  #add(name: string, parts: THREE.BufferGeometry[], material: THREE.Material): void {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.#disposables.push(geometry, material);
    this.group.add(mesh);
  }
}

function findSite(turn: Turn, city: City): Site {
  const outside = turn.direction === "left" ? 1 : -1;
  const heading = Math.atan2(turn.dirX, -turn.dirZ);
  const halfWidth = (tuning.panels * tuning.panelWidth) / 2;
  let fallback: Site | undefined;
  for (const lean of SEARCH_ANGLES) {
    const bearing = heading + outside * (tuning.bearing + lean);
    for (let reach = NEAREST_M; reach < FARTHEST_M; reach += SEARCH_STEP_M) {
      const site = { x: turn.x + Math.sin(bearing) * reach, z: turn.z - Math.cos(bearing) * reach, heading: heading + outside * tuning.toeIn };
      if (!city.roads.isClearOfRoads(site, tuning.kerbGap)) continue;
      fallback ??= site;
      if (wallGap(site, city) > halfWidth * tuning.wallClearance) return site;
    }
  }
  return fallback ?? { x: turn.x + turn.dirX * FARTHEST_M, z: turn.z + turn.dirZ * FARTHEST_M, heading };
}

function wallGap(site: Point, city: City): number {
  let closest = Infinity;
  city.walls.forEachNear(site.x, site.z, WALL_SEARCH_M, ({ a, b }) => {
    closest = Math.min(closest, projectOnSegment(site, a, b).distanceSquared);
  });
  return Math.sqrt(closest);
}

function panelsFor({ direction }: Turn): THREE.BufferGeometry[] {
  const { panels, panelWidth, panelHeight, bottom, gap } = tuning;
  return Array.from({ length: panels }, (_, i) => {
    const panel = new THREE.PlaneGeometry(panelWidth - gap, panelHeight);
    if (direction === "left") {
      const uv = panel.getAttribute("uv");
      for (let k = 0; k < uv.count; k++) uv.setX(k, 1 - uv.getX(k));
    }
    return panel.translate((i - (panels - 1) / 2) * panelWidth, bottom + panelHeight / 2, 0.06);
  });
}

function frameParts(): THREE.BufferGeometry[] {
  const { panels, panelWidth, panelHeight, bottom, sinkM } = tuning;
  const width = panels * panelWidth;
  const back = new THREE.BoxGeometry(width, panelHeight + 0.08, 0.08).translate(0, bottom + panelHeight / 2, 0);
  const postHeight = bottom + panelHeight + sinkM;
  const posts = [-1, 1].map((side) => new THREE.BoxGeometry(0.1, postHeight, 0.1).translate(side * width * 0.36, postHeight / 2 - sinkM, -0.08));
  return [back, ...posts];
}
