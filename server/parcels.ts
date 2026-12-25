import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import type { ServiceConfig } from "./config";

export type Goods = { body: Uint8Array | string; type: "application/json" | "application/octet-stream"; headers?: Record<string, string>; isFinal?: boolean };
type Parcel = { body: Uint8Array<ArrayBuffer>; headers: Record<string, string>; isFinal: boolean };

const zip = promisify<Uint8Array | string, { level: number }, Uint8Array<ArrayBuffer>>(gzip);
const unzip = promisify<Uint8Array, Uint8Array<ArrayBuffer>>(gunzip);

export class Parcels {
  readonly #settings: ServiceConfig["parcels"];
  readonly #shelf = new Map<string, Promise<Parcel>>();

  constructor(settings: ServiceConfig["parcels"]) {
    this.#settings = settings;
  }

  async send(request: Request, name: string, gather: () => Promise<Goods>): Promise<Response> {
    const { body, headers } = await this.#take(name, gather);
    if (/\bgzip\b/.test(request.headers.get("Accept-Encoding") ?? "")) return new Response(body, { headers: { ...headers, "Content-Encoding": "gzip" } });
    return new Response(await unzip(body), { headers });
  }

  async #take(name: string, gather: () => Promise<Goods>): Promise<Parcel> {
    const parcel = this.#shelf.get(name) ?? this.#pack(gather);
    this.#shelf.delete(name);
    this.#shelf.set(name, parcel);
    for (const oldest of this.#shelf.keys()) if (this.#shelf.size > this.#settings.mostKept) this.#shelf.delete(oldest);
    const isWorthKeeping = await parcel.then(({ isFinal }) => isFinal, () => false);
    if (!isWorthKeeping && this.#shelf.get(name) === parcel) this.#shelf.delete(name);
    return parcel;
  }

  async #pack(gather: () => Promise<Goods>): Promise<Parcel> {
    const { body, type, headers = {}, isFinal = true } = await gather();
    return { body: await zip(body, { level: this.#settings.gzipLevel }), headers: { "Content-Type": type, ...headers }, isFinal };
  }
}
