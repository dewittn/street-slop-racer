import settings from "../../config/replay.json";
import { Film, RACER_COLUMNS, type FilmRecord } from "./film";
import { TRAFFIC_COLUMNS } from "./traffic-reel";

type Parts = Record<string, number>;
type Strip = { columns: readonly string[]; rows: number };
type Label = Omit<FilmRecord, "racers" | "traffic" | "closeUps"> & { starts: { traffic: number[]; closeUps: number[] }; strips: Strip[] };

const { racer, traffic } = settings.savedFilm;
const VALUE_BYTES = Float32Array.BYTES_PER_ELEMENT;
const COUNT_BYTES = Uint32Array.BYTES_PER_ELEMENT;

export async function packFilm(film: Film): Promise<Uint8Array<ArrayBuffer>> {
  const { racers, traffic: wide, closeUps, ...rest } = film.record();
  const strips = [
    { columns: RACER_COLUMNS, values: racers, parts: racer },
    { columns: TRAFFIC_COLUMNS, values: wide.values, parts: traffic },
    { columns: TRAFFIC_COLUMNS, values: closeUps.values, parts: traffic },
  ];
  const label: Label = {
    ...rest,
    starts: { traffic: wide.starts, closeUps: closeUps.starts },
    strips: strips.map(({ columns, values }) => ({ columns, rows: values.length / columns.length })),
  };
  const head = new TextEncoder().encode(JSON.stringify(label));
  const count = new Uint8Array(Uint32Array.of(head.length).buffer);
  return through(new CompressionStream("gzip"), [count, head, ...strips.map(({ columns, values, parts }) => shuffle(values, columns, parts))]);
}

export async function unpackFilm(packed: Uint8Array<ArrayBuffer>): Promise<Film> {
  const bytes = await through(new DecompressionStream("gzip"), [packed]);
  const headEnd = COUNT_BYTES + new Uint32Array(bytes.slice(0, COUNT_BYTES).buffer)[0];
  const { strips, starts, ...rest } = JSON.parse(new TextDecoder().decode(bytes.subarray(COUNT_BYTES, headEnd))) as Label;
  let at = headEnd;
  const wanted = [RACER_COLUMNS, TRAFFIC_COLUMNS, TRAFFIC_COLUMNS];
  const [racers, wide, closeUps] = strips.map((strip, i) => {
    const size = strip.rows * strip.columns.length * VALUE_BYTES;
    const part = bytes.subarray(at, (at += size));
    if (part.length < size) throw new Error("the film is cut short");
    return unshuffle(part, strip, wanted[i]);
  });
  return Film.from({ ...rest, racers, traffic: { starts: starts.traffic, values: wide }, closeUps: { starts: starts.closeUps, values: closeUps } });
}

function shuffle(values: Float32Array, columns: readonly string[], parts: Parts): Uint8Array<ArrayBuffer> {
  const width = columns.length;
  const rows = values.length / width;
  const sorted = new Float32Array(values.length);
  columns.forEach((name, column) => {
    const perUnit = parts[name];
    for (let row = 0; row < rows; row++) sorted[column * rows + row] = Math.round(values[row * width + column] * perUnit) / perUnit;
  });
  const bytes = new Uint8Array(sorted.buffer);
  const planes = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) planes[(i % VALUE_BYTES) * sorted.length + Math.floor(i / VALUE_BYTES)] = bytes[i];
  return planes;
}

function unshuffle(planes: Uint8Array, { columns, rows }: Strip, wanted: readonly string[]): Float32Array {
  const count = rows * columns.length;
  const bytes = new Uint8Array(planes.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = planes[(i % VALUE_BYTES) * count + Math.floor(i / VALUE_BYTES)];
  const sorted = new Float32Array(bytes.buffer);
  const values = new Float32Array(rows * wanted.length);
  wanted.forEach((name, column) => {
    const from = columns.indexOf(name);
    if (from < 0) return;
    for (let row = 0; row < rows; row++) values[row * wanted.length + column] = sorted[from * rows + row];
  });
  return values;
}

async function through(press: CompressionStream | DecompressionStream, parts: Uint8Array<ArrayBuffer>[]): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(press)).arrayBuffer());
}
