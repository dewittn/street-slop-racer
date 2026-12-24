import * as THREE from "three";
import photoUrl from "../../../../assets/sky/kloofendal-48d-partly-cloudy.webp";

const AS_STORED: ImageBitmapOptions = { colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: "flipY" };

let picture: ImageBitmap | undefined;

async function load(): Promise<void> {
  const reply = await fetch(photoUrl);
  if (!reply.ok) throw new Error(`The sky photo could not be loaded (${reply.status}).`);
  picture = await createImageBitmap(await reply.blob(), AS_STORED);
}

const loading = typeof createImageBitmap === "function" ? load() : Promise.resolve();
loading.catch((error: unknown) => reportError(error));

export function skyPhotoLoaded(): Promise<void> {
  return loading;
}

export function createSkyPhoto(): THREE.Texture | undefined {
  if (!picture) return undefined;
  const texture = new THREE.Texture(picture);
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
