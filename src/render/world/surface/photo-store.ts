import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  type ColorSpace,
} from "three";
import leafColours from "../../../../assets/foliage/leaves.webp";
import leafRelief from "../../../../assets/foliage/leaves-relief.webp";
import { photoFiles, photoNames } from "./photo-files";

export type CityPhotos = { colours: DataArrayTexture; reliefs: DataArrayTexture };
export type LeafPhotos = { colours: Texture; relief: Texture };

const SIDE_PX = 512;
const CHANNELS = 4;
const PLANES = 5;
const LAYER_BYTES = SIDE_PX * SIDE_PX * CHANNELS;
const UNLOADED_BYTE = 128;
const ANISOTROPY = 8;
const AS_STORED: ImageBitmapOptions = { colorSpaceConversion: "none", premultiplyAlpha: "none" };

const colourBytes = new Uint8Array(LAYER_BYTES * photoNames.length).fill(UNLOADED_BYTE);
const reliefBytes = new Uint8Array(LAYER_BYTES * photoNames.length).fill(UNLOADED_BYTE);
const leaves: { colours?: ImageBitmap; relief?: ImageBitmap } = {};
const waiting = new Set<() => void>();
let loading: Promise<void> | undefined;
let isLoaded = false;

export function loadCityTextures(): Promise<void> {
  loading ??= loadAll().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function createCityPhotos(): CityPhotos {
  return { colours: arrayTexture(colourBytes, SRGBColorSpace), reliefs: arrayTexture(reliefBytes, NoColorSpace) };
}

export function createLeafPhotos(): LeafPhotos {
  return { colours: leafTexture("colours", SRGBColorSpace), relief: leafTexture("relief", NoColorSpace) };
}

async function loadAll(): Promise<void> {
  await Promise.all([
    ...photoNames.map(loadSurface),
    loadPicture(leafColours, { ...AS_STORED, imageOrientation: "flipY" }).then((picture) => (leaves.colours = picture)),
    loadPicture(leafRelief, { ...AS_STORED, imageOrientation: "flipY" }).then((picture) => (leaves.relief = picture)),
  ]);
  isLoaded = true;
  for (const refresh of waiting) refresh();
  waiting.clear();
}

async function loadSurface(name: (typeof photoNames)[number], layer: number): Promise<void> {
  const picture = await loadPicture(photoFiles[name], AS_STORED);
  const canvas = new OffscreenCanvas(SIDE_PX, SIDE_PX * PLANES);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The browser refused to create a canvas for the city photos.");
  context.drawImage(picture, 0, 0);
  picture.close();
  unpack(context.getImageData(0, 0, SIDE_PX, SIDE_PX * PLANES).data, layer * LAYER_BYTES);
}

async function loadPicture(url: string, options: ImageBitmapOptions): Promise<ImageBitmap> {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`The city photo ${url} could not be loaded (${reply.status}).`);
  return createImageBitmap(await reply.blob(), options);
}

function unpack(source: Uint8ClampedArray, start: number): void {
  for (let row = 0; row < SIDE_PX; row++) {
    const from = (SIDE_PX - 1 - row) * SIDE_PX * CHANNELS;
    const to = start + row * SIDE_PX * CHANNELS;
    for (let offset = 0; offset < SIDE_PX * CHANNELS; offset += CHANNELS) {
      const [read, write] = [from + offset, to + offset];
      colourBytes[write] = source[read];
      colourBytes[write + 1] = source[read + 1];
      colourBytes[write + 2] = source[read + 2];
      reliefBytes[write] = source[read + LAYER_BYTES];
      reliefBytes[write + 1] = source[read + LAYER_BYTES * 2];
      reliefBytes[write + 2] = source[read + LAYER_BYTES * 3];
      colourBytes[write + 3] = source[read + LAYER_BYTES * 4];
    }
  }
}

function arrayTexture(bytes: Uint8Array<ArrayBuffer>, colorSpace: ColorSpace): DataArrayTexture {
  const texture = new DataArrayTexture(bytes, SIDE_PX, SIDE_PX, photoNames.length);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return whenLoaded(filtered(texture, colorSpace), () => undefined);
}

function leafTexture(kind: keyof typeof leaves, colorSpace: ColorSpace): Texture {
  const texture = filtered(new Texture<ImageBitmap | undefined>(), colorSpace);
  texture.flipY = false;
  return whenLoaded(texture, () => (texture.image = leaves[kind]));
}

function filtered<T extends Texture>(texture: T, colorSpace: ColorSpace): T {
  texture.colorSpace = colorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = ANISOTROPY;
  return texture;
}

function whenLoaded<T extends Texture>(texture: T, fill: () => void): T {
  const refresh = () => {
    fill();
    texture.needsUpdate = true;
  };
  if (isLoaded) refresh();
  else waiting.add(refresh);
  return texture;
}

if (typeof createImageBitmap === "function") loadCityTextures().catch((error: unknown) => reportError(error));
