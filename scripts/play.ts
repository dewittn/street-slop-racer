import { mkdir, readdir, rm, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { $ } from "bun";

const PROJECT = resolve(import.meta.dir, "..");
const COPIES = join(PROJECT, ".play");
const CHECK_EVERY_MS = 3000;

async function lastCommit(): Promise<string> {
  return (await $`git -C ${PROJECT} rev-parse --short HEAD`.text()).trim();
}

async function copyOf(commit: string): Promise<string> {
  const folder = join(COPIES, commit);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await $`git -C ${PROJECT} archive ${commit} | tar -x -C ${folder}`;
  await symlink(join(PROJECT, "node_modules"), join(folder, "node_modules"));
  return folder;
}

async function removeOtherCopies(commit: string): Promise<void> {
  const old = (await readdir(COPIES)).filter((name) => name !== commit);
  await Promise.all(old.map((name) => rm(join(COPIES, name), { recursive: true })));
}

function serve(folder: string): Bun.Subprocess {
  return Bun.spawn(["bun", join(folder, "server/index.ts")], {
    cwd: PROJECT,
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "inherit", "inherit"],
  });
}

let playing = await lastCommit();
let server = serve(await copyOf(playing));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.kill();
    process.exit();
  });
}

for (;;) {
  await Bun.sleep(CHECK_EVERY_MS);
  if (server.exitCode !== null) process.exit(server.exitCode);
  const latest = await lastCommit().catch(() => playing);
  if (latest === playing) continue;
  const folder = await copyOf(latest);
  server.kill();
  await server.exited;
  playing = latest;
  server = serve(folder);
  process.stdout.write(`New version ${latest} is ready. Refresh the page when you want it.\n`);
  await removeOtherCopies(latest);
}
