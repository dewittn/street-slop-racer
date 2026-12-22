import { mkdir, rename } from "node:fs/promises";
import { join, resolve } from "node:path";

export class DiskCache {
  #directory: string;
  #inFlight = new Map<string, Promise<Uint8Array>>();

  constructor(directory: string) {
    this.#directory = resolve(directory);
  }

  async getOrFetch(kind: string, key: string, load: () => Promise<Uint8Array>): Promise<Uint8Array> {
    const path = this.#pathFor(kind, key);
    const file = Bun.file(path);
    if (await file.exists()) return Bun.gunzipSync(new Uint8Array(await file.arrayBuffer()));

    const pending = this.#inFlight.get(path);
    if (pending) return pending;

    const request = this.#loadAndStore(path, load).finally(() => this.#inFlight.delete(path));
    this.#inFlight.set(path, request);
    return request;
  }

  async #loadAndStore(path: string, load: () => Promise<Uint8Array>): Promise<Uint8Array> {
    const data = await load();
    await mkdir(this.#directory, { recursive: true });
    const partial = `${path}.partial`;
    await Bun.write(partial, Bun.gzipSync(new Uint8Array(data)));
    await rename(partial, path);
    return data;
  }

  #pathFor(kind: string, key: string): string {
    const digest = new Bun.CryptoHasher("sha256").update(key).digest("hex").slice(0, 32);
    return join(this.#directory, `${kind}-${digest}.gz`);
  }
}
