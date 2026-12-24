import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { BenchReport } from "../../src/bench/report";
import type { BenchResult } from "./server";

const RESULTS = resolve(import.meta.dir, "../../dev/bench");
const REPORT = "report.json";

export async function saveResult(name: string, { report, pictures }: BenchResult): Promise<string> {
  const folder = join(RESULTS, name);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await Bun.write(join(folder, REPORT), JSON.stringify(report, null, 2));
  for (const [scene, picture] of pictures) await Bun.write(join(folder, `${scene}.png`), picture);
  return folder;
}

export async function loadResult(name: string): Promise<BenchResult | undefined> {
  const folder = join(RESULTS, name);
  const file = Bun.file(join(folder, REPORT));
  if (!(await file.exists())) return undefined;
  const report = (await file.json()) as BenchReport;
  const pictures = new Map<string, Uint8Array>();
  for (const scene of report.scenes) pictures.set(scene.name, await Bun.file(join(folder, `${scene.name}.png`)).bytes());
  return { report, pictures };
}
