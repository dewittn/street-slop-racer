import { networkInterfaces } from "node:os";

type Interfaces = ReturnType<typeof networkInterfaces>;

const VIRTUAL = /^(bridge|vmnet|vboxnet|docker|veth|utun|awdl|llw)/;
const PRIVATE = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/;
const ADDRESS = /^\d+(\.\d+){3}$/;

export function networkAddresses(interfaces: Interfaces = networkInterfaces()): string[] {
  const found = new Map<string, string>();
  for (const [name, entries = []] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const { family, internal, address } of entries) {
      const network = address.slice(0, address.lastIndexOf("."));
      if (family === "IPv4" && !internal && PRIVATE.test(address) && !found.has(network)) found.set(network, address);
    }
  }
  return [...found.values()].sort((a, b) => Number(b.startsWith("192.")) - Number(a.startsWith("192.")));
}

export function tailscaleAddresses(command = "tailscale"): string[] {
  try {
    const { stdout, exitCode } = Bun.spawnSync([command, "ip", "-4"], { stderr: "ignore", timeout: 2000 });
    return exitCode === 0 ? stdout.toString().split("\n").map((line) => line.trim()).filter((line) => ADDRESS.test(line)) : [];
  } catch {
    return [];
  }
}
