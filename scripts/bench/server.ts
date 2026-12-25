import area from "../../fixtures/russian-hill/area.json";
import page from "../../src/bench/index.html";
import type { BenchReport } from "../../src/bench/report";

export type BenchResult = { report: BenchReport; pictures: Map<string, Uint8Array> };

const FIXTURES = new URL("../../fixtures/russian-hill/", import.meta.url);

function saved(name: string, type: string, headers: Record<string, string> = {}): () => Response {
  return () => new Response(Bun.file(new URL(name, FIXTURES)), { headers: { "Content-Type": type, "Content-Encoding": "gzip", ...headers } });
}

export class BenchServer {
  readonly result: Promise<BenchResult>;
  readonly #server: Bun.Server<undefined>;

  constructor() {
    const pictures = new Map<string, Uint8Array>();
    const { promise, resolve, reject } = Promise.withResolvers<BenchResult>();
    this.result = promise;
    this.#server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      development: false,
      routes: {
        "/": page,
        "/api/streets": saved("streets.json.gz", "application/json"),
        "/api/scenery": saved("surveyed-scenery.json.gz", "application/json"),
        "/api/trees": saved("trees.bin.gz", "application/octet-stream"),
        "/api/greenness": saved("greenness.bin.gz", "application/octet-stream"),
        "/api/terrain": saved("terrain.bin.gz", "application/octet-stream", { "X-Grid": JSON.stringify(area.grid) }),
        "/api/driving-side": () => Response.json({ side: "right" }),
        "/picture/:name": async (request) => {
          pictures.set(request.params.name, await request.bytes());
          return new Response();
        },
        "/report": async (request) => {
          resolve({ report: (await request.json()) as BenchReport, pictures });
          return new Response();
        },
        "/failure": async (request) => {
          reject(new Error(`The benchmark page failed: ${await request.text()}`));
          return new Response();
        },
      },
      fetch: () => new Response("Not found.", { status: 404 }),
    });
  }

  get url(): string {
    return this.#server.url.href;
  }

  async stop(): Promise<void> {
    await this.#server.stop(true);
  }
}
