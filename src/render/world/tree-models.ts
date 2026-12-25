import { Vector3 } from "three";
import { createRandom, type Random } from "../../geo/random";
import { acrossFrom, Foliage, randomDirection, type CardLight, type Detail } from "./leaf-cards";
import { linear, look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { photoLayer } from "./surface/photo-files";
import { addLimb } from "./tapers";

export type SpeciesName = keyof typeof look.props.species;
export type TreeModel = { wood: Detail; leaves: Detail; heightM: number; crownM: number };
type Species = (typeof look.props.species)[SpeciesName];
type Growth = { wood: MeshBuilder; farWood: MeshBuilder; leaves: Foliage; species: Species; random: Random };
type Crown = { centre: Vector3; radii: Vector3; lowest: number };
type CardStock = { count: number; sizeM: number; cells: readonly number[] };

const ROOT_M = 0.4;
const TRUNK_SIDES = 8;
const LIMB_SIDES = 4;
const FAR_TRUNK_SIDES = 4;
const TRUNK_TAPER = 0.32;
const GOLDEN_ANGLE = 2.39996;
const CLUMPS = 11;
const CLUMP_SHARPNESS = 9;
const BOUGH_CARDS = 3;
const FOOT_SHADE = 0.6;
const LIFT = new Vector3(0, 1, 0);

const HABITS: Record<string, (growth: Growth) => void> = { round: growRound, conifer: growConifer, palm: growPalm };

export function createTreeModel(name: SpeciesName, isGrown = false): TreeModel {
  const species = isGrown ? grownUp(look.props.species[name]) : look.props.species[name];
  const bark = { photo: photoLayer(species.bark.photo) };
  const [wood, farWood] = [new MeshBuilder().covered(bark), new MeshBuilder().covered(bark)];
  const leaves = new Foliage(species.cards.farShare);
  HABITS[species.habit]({ wood, farWood, leaves, species, random: createRandom(look.seed + species.seed) });
  return { wood: { near: wood.toGeometry(), far: farWood.toGeometry() }, leaves: leaves.toDetail(), heightM: species.crown.y + species.crown.halfHeightM, crownM: species.crown.radiusM };
}

function grownUp(species: Species): Species {
  const { size, trunk, trunkHeight, limbs, crownDepth, cards, cardSize, farShare } = look.props.grownTrees;
  const isRound = species.habit === "round";
  const halfHeightM = species.crown.halfHeightM * size * (isRound ? crownDepth : 1);
  const top = (species.crown.y + species.crown.halfHeightM) * size;
  return {
    ...species,
    trunk: { heightM: species.trunk.heightM * size * (isRound ? trunkHeight : 1), radiusM: species.trunk.radiusM * trunk, limbs: species.trunk.limbs === 0 ? 0 : species.trunk.limbs + limbs },
    crown: { y: top - halfHeightM, radiusM: species.crown.radiusM * size, halfHeightM },
    cards: { ...species.cards, count: Math.round(species.cards.count * cards), sizeM: species.cards.sizeM * cardSize, farShare: species.cards.farShare * farShare },
  };
}

export function createShrubModel(): Detail {
  const { seed, crown, cards } = look.props.shrub;
  const leaves = new Foliage(0);
  const radii = new Vector3(crown.radiusM, crown.halfHeightM, crown.radiusM);
  fillCrown(leaves, { centre: new Vector3(0, crown.y, 0), radii, lowest: -0.35 }, cards, createRandom(look.seed + seed));
  return leaves.toDetail();
}

function growTrunk({ wood, farWood, species, random }: Growth, height: number, lean: number): Vector3 {
  const { radiusM } = species.trunk;
  const colour = linear(species.bark.tint);
  const angle = random() * Math.PI * 2;
  const at = (t: number) => new Vector3(Math.cos(angle) * lean * t * t, -ROOT_M + (height + ROOT_M) * t, Math.sin(angle) * lean * t * t);
  const pieces = 3;
  for (let i = 0; i < pieces; i++) {
    const [low, high] = [i / pieces, (i + 1) / pieces];
    const flare = i === 0 ? 1.35 : 1 - low * TRUNK_TAPER;
    addLimb(wood, colour, { from: at(low), to: at(high), lower: radiusM * flare, upper: radiusM * (1 - high * TRUNK_TAPER) }, TRUNK_SIDES, i === 0 ? FOOT_SHADE : 1);
  }
  addLimb(farWood, colour, { from: at(0), to: at(1), lower: radiusM, upper: radiusM * (1 - TRUNK_TAPER) }, FAR_TRUNK_SIDES);
  return at(1);
}

function growRound(growth: Growth): void {
  const { wood, leaves, species, random } = growth;
  const { crown, trunk, cards } = species;
  const top = growTrunk(growth, trunk.heightM, 0.18);
  const centre = new Vector3(top.x, crown.y, top.z);
  const radii = new Vector3(crown.radiusM, crown.halfHeightM, crown.radiusM);
  const colour = linear(species.bark.tint);
  for (let i = 0; i < trunk.limbs; i++) {
    const angle = i * GOLDEN_ANGLE;
    const reach = new Vector3(Math.cos(angle), 0.15 + random() * 0.8, Math.sin(angle)).normalize();
    const from = new Vector3(top.x, trunk.heightM * (0.74 + 0.26 * (i / trunk.limbs)), top.z);
    const middle = reach.clone().multiply(radii).multiplyScalar(0.52).add(centre);
    addLimb(wood, colour, { from, to: middle, lower: trunk.radiusM * 0.38, upper: trunk.radiusM * 0.17 }, LIMB_SIDES);
    const tip = reach.clone().applyAxisAngle(LIFT, random() - 0.5).multiply(radii).multiplyScalar(0.86).add(centre);
    addLimb(wood, colour, { from: middle, to: tip, lower: trunk.radiusM * 0.16, upper: trunk.radiusM * 0.05 }, 3);
  }
  fillCrown(leaves, { centre, radii, lowest: -0.82 }, cards, random);
}

function fillCrown(leaves: Foliage, { centre, radii, lowest }: Crown, cards: CardStock, random: Random): void {
  const clumps = Array.from({ length: CLUMPS }, () => randomDirection(random, -0.5));
  const light = crownLight(centre, radii);
  for (let i = 0; i < cards.count; i++) {
    const out = randomDirection(random, lowest);
    const lump = Math.max(...clumps.map((clump) => Math.max(0, clump.dot(out)) ** CLUMP_SHARPNESS));
    const depth = (0.42 + 0.4 * Math.sqrt(random())) * (0.8 + 0.32 * lump);
    const along = out.clone().addScaledVector(randomDirection(random), 0.55).addScaledVector(LIFT, 0.3).normalize();
    const size = cards.sizeM * (0.8 + random() * 0.4);
    const base = out.clone().multiply(radii).multiplyScalar(depth).add(centre).addScaledVector(along, -size * 0.3);
    leaves.add({ base, along, across: acrossFrom(along, random), length: size, width: size, cell: cards.cells[i % cards.cells.length] }, light);
  }
}

function growConifer(growth: Growth): void {
  const { leaves, species, random } = growth;
  const { crown, trunk, cards } = species;
  growTrunk(growth, trunk.heightM, 0.05);
  const bottom = crown.y - crown.halfHeightM;
  const height = crown.halfHeightM * 2;
  const scatter = Array.from({ length: 17 }, random);
  const light: CardLight = (at) => {
    const t = Math.min(1, Math.max(0, (at.y - bottom) / height));
    const spread = Math.hypot(at.x, at.z) / Math.max(0.25, crown.radiusM * (1 - t));
    return { normal: new Vector3(at.x, 0.5 + crown.radiusM * 0.35, at.z).normalize(), shade: 0.35 + 0.65 * Math.min(1, spread) };
  };
  for (let i = 0; i < cards.count; i++) {
    const bough = Math.floor(i / BOUGH_CARDS);
    const t = ((bough * BOUGH_CARDS) / cards.count) ** 0.85;
    const reach = Math.max(0.3, crown.radiusM * (1 - t) * (0.72 + scatter[bough % scatter.length] * 0.4));
    const angle = bough * GOLDEN_ANGLE + ((i % BOUGH_CARDS) - 1) * 0.3 + (random() - 0.5) * 0.3;
    const start = ((i % BOUGH_CARDS) / BOUGH_CARDS) * 0.85;
    const along = new Vector3(Math.cos(angle), -0.42 + t * 1.05 + random() * 0.2, Math.sin(angle)).normalize();
    const across = new Vector3(-Math.sin(angle), (random() - 0.5) * 1.1, Math.cos(angle)).normalize();
    const size = Math.min(cards.sizeM, reach * (1.1 - start) + 0.25) * (0.85 + random() * 0.3);
    const base = new Vector3(0, bottom + height * t, 0).addScaledVector(along, reach * start);
    leaves.add({ base, along, across, length: size, width: size, cell: cards.cells[i % cards.cells.length] }, light);
  }
  leaves.add({ base: new Vector3(0, bottom + height * 0.9, 0), along: LIFT.clone(), across: new Vector3(1, 0, 0), length: 0.9, width: 0.5, cell: cards.cells[0] }, light);
}

function growPalm(growth: Growth): void {
  const { leaves, species, random } = growth;
  const { trunk, cards } = species;
  const top = growTrunk(growth, trunk.heightM, 0.5);
  for (let i = 0; i < cards.count; i++) {
    const t = i / cards.count;
    const angle = i * GOLDEN_ANGLE;
    const along = new Vector3(Math.cos(angle), 1.15 - t * 1.75, Math.sin(angle)).normalize();
    const across = new Vector3(-Math.sin(angle), (random() - 0.5) * 0.5, Math.cos(angle)).normalize();
    const size = cards.sizeM * (0.85 + random() * 0.3);
    const light: CardLight = (at) => ({
      normal: new Vector3(at.x - top.x, 0.9 + (at.y - top.y) * 0.4, at.z - top.z).normalize(),
      shade: (0.55 + 0.45 * Math.min(1, at.distanceTo(top) / size)) * (1 - t * 0.3),
    });
    leaves.add({ base: top.clone(), along, across, length: size, width: size * 0.42, cell: cards.cells[0] }, light, { pieces: 4, droop: 0.35 + t * 0.35 });
  }
}

function crownLight(centre: Vector3, radii: Vector3): CardLight {
  return (at) => {
    const offset = at.clone().sub(centre).divide(radii);
    const depth = Math.min(1, offset.length());
    const height = Math.min(1, Math.max(0, offset.y * 0.5 + 0.5));
    return { normal: offset.addScaledVector(LIFT, 0.2).normalize(), shade: (0.5 + 0.5 * depth ** 1.6) * (0.72 + 0.28 * height) };
  };
}
