import settings from "../../../config/online.json";
import type text from "../../../config/text/online.json";
import type { Links } from "../../online/protocol";

export type LinkKind = keyof (typeof text)["page"]["kinds"];
type LinkRow = { kind: LinkKind; href: string };

const HAS_SCHEME = /^https?:\/\//i;
const HAS_PORT = /:\d+$/;

export function linkAt(address: string, path: string): string | undefined {
  const typed = address.trim().replace(/\/+$/, "");
  if (typed === "") return undefined;
  const base = HAS_SCHEME.test(typed) ? typed : `http://${HAS_PORT.test(typed) ? typed : `${typed}:${settings.guestPort}`}`;
  return URL.canParse(base) ? new URL(path, base).href : undefined;
}

export function linkRows({ network, tailscale, path }: Links, address: string): LinkRow[] {
  const kinds: [LinkKind, readonly string[]][] = [["own", [address]], ["network", network], ["tailscale", tailscale]];
  return kinds.flatMap(([kind, bases]) => bases.flatMap((base) => linkAt(base, path) ?? []).map((href) => ({ kind, href })));
}
