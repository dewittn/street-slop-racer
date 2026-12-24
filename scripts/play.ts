import { mkdir, rm, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { $ } from "bun";
import { config } from "../server/config";

const PROJECT = resolve(import.meta.dir, "..");
const COPIES = join(PROJECT, ".play");
const CHECK_EVERY_MS = 3000;
const ROOM_URL = `http://127.0.0.1:${process.env.PORT ?? config.port}/api/room`;
const branch = process.argv[2] ?? "HEAD";

async function lastCommit(): Promise<string> {
  return (await $`git -C ${PROJECT} rev-parse --short --verify --quiet ${`${branch}^{commit}`}`.text()).trim();
}

async function listBranches(): Promise<string> {
  return (await $`git -C ${PROJECT} branch ${"--format=  %(refname:short)"}`.text()).trimEnd();
}

function folderFor(commit: string): string {
  return join(COPIES, `${commit}-${process.pid}`);
}

async function copyOf(commit: string): Promise<string> {
  const folder = folderFor(commit);
  await mkdir(folder, { recursive: true });
  await $`git -C ${PROJECT} archive ${commit} | tar -x -C ${folder}`;
  await symlink(join(PROJECT, "node_modules"), join(folder, "node_modules"));
  return folder;
}

async function removeCopyOf(commit: string): Promise<void> {
  await rm(folderFor(commit), { recursive: true, force: true });
}

function serve(folder: string): Bun.Subprocess {
  return Bun.spawn(["bun", join(folder, "server/index.ts")], {
    cwd: PROJECT,
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "inherit", "inherit"],
  });
}

async function isInviting(): Promise<boolean> {
  try {
    const { isOpen } = (await (await fetch(ROOM_URL)).json()) as { isOpen?: boolean };
    return isOpen === true;
  } catch {
    return false;
  }
}

async function stop(exitCode: number): Promise<never> {
  server.kill();
  await server.exited;
  await removeCopyOf(playing);
  process.exit(exitCode);
}

const found = await lastCommit().catch(() => undefined);
if (!found) {
  process.stderr.write(`There is no branch called "${branch}". You can play:\n${await listBranches()}\n`);
  process.exit(1);
}

let playing = found;
let announced = found;
let server = serve(await copyOf(playing));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void stop(0));

for (;;) {
  await Bun.sleep(CHECK_EVERY_MS);
  if (server.exitCode !== null) await stop(server.exitCode);
  const latest = await lastCommit().catch(() => playing);
  if (latest === playing) continue;
  if (await isInviting()) {
    if (latest !== announced) process.stdout.write(`New version ${latest} starts when you stop inviting players.\n`);
    announced = latest;
    continue;
  }
  const folder = await copyOf(latest);
  server.kill();
  await server.exited;
  await removeCopyOf(playing);
  playing = latest;
  server = serve(folder);
  process.stdout.write(`New version ${latest} is ready. Refresh the page when you want it.\n`);
}
