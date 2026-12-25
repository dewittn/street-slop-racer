import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import bench from "../../config/bench.json";

type Screen = { width: number; height: number; pixelRatio: number };

const FLAGS = [
  "--headless=new",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-extensions",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-sync",
  "--mute-audio",
];

export class BenchBrowser {
  readonly #process: Bun.Subprocess;
  readonly #profile: string;

  private constructor(process: Bun.Subprocess, profile: string) {
    this.#process = process;
    this.#profile = profile;
  }

  static async open(url: string, { width, height, pixelRatio }: Screen = bench.screen): Promise<BenchBrowser> {
    const profile = await mkdtemp(join(tmpdir(), "streetview-racer-bench-"));
    const program = process.env.BENCH_BROWSER ?? bench.browser;
    const size = [`--window-size=${width},${height}`, `--force-device-scale-factor=${pixelRatio}`];
    const started = Bun.spawn([program, ...FLAGS, ...size, `--user-data-dir=${profile}`, url], { stdio: ["ignore", "ignore", "ignore"] });
    return new BenchBrowser(started, profile);
  }

  get closed(): Promise<number> {
    return this.#process.exited;
  }

  async close(): Promise<void> {
    this.#process.kill();
    await this.#process.exited;
    await rm(this.#profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
