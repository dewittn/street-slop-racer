import siding from "../../../../assets/surfaces/siding.webp";
import stucco from "../../../../assets/surfaces/stucco.webp";
import brickRed from "../../../../assets/surfaces/brick-red.webp";
import brickOld from "../../../../assets/surfaces/brick-old.webp";
import brickDark from "../../../../assets/surfaces/brick-dark.webp";
import brickPale from "../../../../assets/surfaces/brick-pale.webp";
import concrete from "../../../../assets/surfaces/concrete.webp";
import stone from "../../../../assets/surfaces/stone.webp";
import gravelRoof from "../../../../assets/surfaces/gravel-roof.webp";
import shingle from "../../../../assets/surfaces/shingle.webp";
import clayTile from "../../../../assets/surfaces/clay-tile.webp";
import asphalt from "../../../../assets/surfaces/asphalt.webp";
import asphaltCracked from "../../../../assets/surfaces/asphalt-cracked.webp";
import pavement from "../../../../assets/surfaces/pavement.webp";
import grass from "../../../../assets/surfaces/grass.webp";
import soil from "../../../../assets/surfaces/soil.webp";
import pavingBrick from "../../../../assets/surfaces/paving-brick.webp";
import bark from "../../../../assets/surfaces/bark.webp";
import barkSmooth from "../../../../assets/surfaces/bark-smooth.webp";
import { look } from "../look";

export type PhotoName = keyof typeof look.photos;

export const photoNames = Object.keys(look.photos) as PhotoName[];

export const photoFiles: Record<PhotoName, string> = {
  siding,
  stucco,
  "brick-red": brickRed,
  "brick-old": brickOld,
  "brick-dark": brickDark,
  "brick-pale": brickPale,
  concrete,
  stone,
  "gravel-roof": gravelRoof,
  shingle,
  "clay-tile": clayTile,
  asphalt,
  "asphalt-cracked": asphaltCracked,
  pavement,
  grass,
  soil,
  "paving-brick": pavingBrick,
  bark,
  "bark-smooth": barkSmooth,
};

export function photoLayer(name: string): number {
  const layer = photoNames.indexOf(name as PhotoName);
  if (layer < 0) throw new Error(`There is no surface photo named "${name}".`);
  return layer;
}
