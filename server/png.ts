import { inflateSync } from "node:zlib";

export type RgbImage = { width: number; height: number; channels: number; pixels: Uint8Array };

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS_BY_COLOR_TYPE: Record<number, number> = { 2: 3, 6: 4 };

export function decodePng(data: Uint8Array): RgbImage {
  if (SIGNATURE.some((byte, index) => data[index] !== byte)) throw new Error("not a PNG file");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const header = readHeader(view);
  const raw = inflateSync(Buffer.concat(readImageChunks(data, view)));
  return { ...header, pixels: unfilter(raw, header.width, header.height, header.channels) };
}

function readHeader(view: DataView): { width: number; height: number; channels: number } {
  const bitDepth = view.getUint8(24);
  const channels = CHANNELS_BY_COLOR_TYPE[view.getUint8(25)];
  const isInterlaced = view.getUint8(28) !== 0;
  if (bitDepth !== 8 || !channels || isInterlaced) throw new Error("unsupported PNG format");
  return { width: view.getUint32(16), height: view.getUint32(20), channels };
}

function readImageChunks(data: Uint8Array, view: DataView): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  let offset = SIGNATURE.length;
  while (offset < data.length) {
    const length = view.getUint32(offset);
    const kind = String.fromCharCode(...data.subarray(offset + 4, offset + 8));
    if (kind === "IDAT") chunks.push(data.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  return chunks;
}

function unfilter(raw: Uint8Array, width: number, height: number, channels: number): Uint8Array {
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (stride + 1)];
    for (let column = 0; column < stride; column++) {
      const index = row * stride + column;
      const left = column >= channels ? pixels[index - channels] : 0;
      const up = row > 0 ? pixels[index - stride] : 0;
      const upLeft = row > 0 && column >= channels ? pixels[index - stride - channels] : 0;
      pixels[index] = raw[row * (stride + 1) + 1 + column] + predict(filter, left, up, upLeft);
    }
  }
  return pixels;
}

function predict(filter: number, left: number, up: number, upLeft: number): number {
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  if (filter === 4) return paeth(left, up, upLeft);
  throw new Error(`unknown PNG filter ${filter}`);
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const leftDistance = Math.abs(estimate - left);
  const upDistance = Math.abs(estimate - up);
  const upLeftDistance = Math.abs(estimate - upLeft);
  if (leftDistance <= upDistance && leftDistance <= upLeftDistance) return left;
  return upDistance <= upLeftDistance ? up : upLeft;
}
