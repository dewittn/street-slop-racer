import { expect, test } from "bun:test";
import { linkAt, linkRows } from "../../src/ui/online/invite-link";

const PATH = "/?room=abc";

test("a typed address becomes a link that opens the race", () => {
  expect(linkAt("https://mac.example.ts.net/", PATH)).toBe("https://mac.example.ts.net/?room=abc");
  expect(linkAt("mac.example.ts.net", PATH)).toBe("http://mac.example.ts.net:5181/?room=abc");
  expect(linkAt(" 192.168.7.20:8080 ", PATH)).toBe("http://192.168.7.20:8080/?room=abc");
});

test("nothing typed, or something that's no address, gives no link", () => {
  expect(linkAt("  ", PATH)).toBeUndefined();
  expect(linkAt("not an address", PATH)).toBeUndefined();
});

test("your own address comes first", () => {
  const links = { network: ["http://192.168.7.231:5181"], tailscale: ["http://100.108.108.79:5181"], path: PATH };
  expect(linkRows(links, "").map(({ kind }) => kind)).toEqual(["network", "tailscale"]);
  expect(linkRows(links, "https://mac.example.ts.net")[0]).toEqual({ kind: "own", href: "https://mac.example.ts.net/?room=abc" });
});
