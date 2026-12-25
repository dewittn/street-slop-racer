import { Projection, type Area } from "../../src/geo/projection";
import type { ServiceConfig } from "../config";
import { HttpError } from "../http-error";
import { decodePng } from "../png";
import type { GridShape } from "../../src/world/grid-points";
import { greenByte, UNKNOWN_GREEN } from "./green-scale";

const MERCATOR_HALF_M = 20037508.342789244;
const BANDS = "3,0,1";
const OPAQUE = 255;
const LEAST_KNOWN = 0.5;

export async function aerialGreen(
  area: Area,
  { cells, cellSize, half }: GridShape,
  { imageUrl, requestTimeoutMs }: ServiceConfig["greenness"]["aerial"],
  userAgent: string,
  request: typeof fetch,
): Promise<Uint8Array> {
  const reach = half + cellSize / 2;
  const projection = new Projection(area);
  const [left, top] = toMercator(projection.toLatLon({ x: -reach, z: -reach }));
  const [right, bottom] = toMercator(projection.toLatLon({ x: reach, z: reach }));
  const query = new URLSearchParams({
    bbox: [left, bottom, right, top].join(","),
    bboxSR: "3857",
    imageSR: "3857",
    size: `${cells},${cells}`,
    bandIds: BANDS,
    format: "png24",
    f: "image",
  });
  const ask = () => request(`${imageUrl}?${query}`, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(requestTimeoutMs) });
  const first = await ask();
  const response = first.ok ? first : await ask();
  if (!response.ok) throw new HttpError(502, `The aerial photo service replied with HTTP ${response.status}.`);
  const { pixels, channels } = decodePng(new Uint8Array(await response.arrayBuffer()));
  const green = new Uint8Array(cells * cells);
  let known = 0;
  for (let i = 0; i < green.length; i++) {
    const at = i * channels;
    const isThere = channels < 4 || pixels[at + 3] === OPAQUE;
    green[i] = isThere && pixels[at] > 0 ? greenByte(pixels[at], pixels[at + 1]) : UNKNOWN_GREEN;
    if (green[i] !== UNKNOWN_GREEN) known++;
  }
  if (known < green.length * LEAST_KNOWN) throw new Error("the aerial photos have no infrared here");
  return green;
}

function toMercator({ lat, lon }: { lat: number; lon: number }): [number, number] {
  return [(lon * MERCATOR_HALF_M) / 180, (Math.asinh(Math.tan((lat * Math.PI) / 180)) * MERCATOR_HALF_M) / Math.PI];
}
