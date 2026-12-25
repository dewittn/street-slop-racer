import { config } from "../../server/config";
import { worldRoutes } from "../../server/world-routes";
import { WorldSource } from "../../server/world-source";
import page from "../../src/views/index.html";

type OnPicture = (name: string, picture: Uint8Array) => Promise<void>;

const MAX_IDLE_SECONDS = 255;

export class ViewServer {
  readonly done: Promise<void>;
  readonly #server: Bun.Server<undefined>;

  constructor(onPicture: OnPicture) {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.done = promise;
    this.#server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      development: false,
      idleTimeout: MAX_IDLE_SECONDS,
      routes: {
        "/": page,
        ...worldRoutes(new WorldSource(config)),
        "/picture/:name": async (request) => {
          await onPicture(request.params.name, await request.bytes());
          return new Response();
        },
        "/done": () => {
          resolve();
          return new Response();
        },
        "/failure": async (request) => {
          reject(new Error(`The page failed: ${await request.text()}`));
          return new Response();
        },
      },
      fetch: () => new Response("Not found.", { status: 404 }),
    });
  }

  get url(): URL {
    return this.#server.url;
  }

  async stop(): Promise<void> {
    await this.#server.stop(true);
  }
}
