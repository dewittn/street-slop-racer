import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import views from "../config/views.json";
import { BenchBrowser } from "./bench/browser";
import { ViewServer } from "./views/view-server";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { to: { type: "string", default: "latest" } } });
const folder = join(resolve(import.meta.dir, ".."), "dev", "views", values.to);

async function photograph(): Promise<void> {
  await mkdir(folder, { recursive: true });
  const server = new ViewServer(async (name, picture) => {
    await Bun.write(join(folder, `${name}.png`), picture);
    process.stdout.write(`${name}\n`);
  });
  const url = server.url;
  for (const place of positionals) url.searchParams.append("place", place);
  const browser = await BenchBrowser.open(url.href, { ...views.picture, pixelRatio: 1 });
  const closed = browser.closed.then((): never => {
    throw new Error("The browser closed before all pictures were taken.");
  });
  const tooLate = Bun.sleep(views.timeoutSeconds * 1000).then((): never => {
    throw new Error(`Taking the pictures took longer than ${views.timeoutSeconds} seconds.`);
  });
  for (const problem of [closed, tooLate]) problem.catch(() => undefined);
  try {
    await Promise.race([server.done, closed, tooLate]);
  } finally {
    await browser.close();
    await server.stop();
  }
}

try {
  await photograph();
  process.stdout.write(`Saved in ${folder}\n`);
  process.exit(0);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
