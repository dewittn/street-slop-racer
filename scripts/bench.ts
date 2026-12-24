import bench from "../config/bench.json";
import { BenchBrowser } from "./bench/browser";
import { loadResult, saveResult } from "./bench/result-folder";
import { BenchServer, type BenchResult } from "./bench/server";
import { compareWith, rowsFor } from "./bench/summary";

const isBaseline = process.argv.includes("--baseline");

async function measure(): Promise<BenchResult> {
  const server = new BenchServer();
  const browser = await BenchBrowser.open(server.url);
  const closed = browser.closed.then((): never => {
    throw new Error("The browser closed before the benchmark was done.");
  });
  const tooLate = Bun.sleep(bench.timeoutSeconds * 1000).then((): never => {
    throw new Error(`The benchmark took longer than ${bench.timeoutSeconds} seconds.`);
  });
  for (const problem of [closed, tooLate]) problem.catch(() => undefined);
  try {
    return await Promise.race([server.result, closed, tooLate]);
  } finally {
    await browser.close();
    await server.stop();
  }
}

function print(rows: Record<string, string>[]): void {
  process.stdout.write(`${Bun.inspect.table(rows)}\n`);
}

try {
  const result = await measure();
  process.stdout.write(`${result.report.pixels} on ${result.report.graphics}\n`);
  print(rowsFor(result));
  const folder = await saveResult(isBaseline ? "baseline" : "latest", result);
  const baseline = isBaseline ? undefined : await loadResult("baseline");
  if (baseline) print(compareWith(baseline, result, bench.picture.sameWithin));
  process.stdout.write(`Saved in ${folder}\n`);
  process.exit(0);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
