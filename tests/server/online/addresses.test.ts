import { expect, test } from "bun:test";
import type { NetworkInterfaceInfo } from "node:os";
import { networkAddresses, tailscaleAddresses } from "../../../server/online/addresses";

const at = (address: string, internal = false) => ({ address, internal, family: address.includes(":") ? "IPv6" : "IPv4" }) as NetworkInterfaceInfo;

test("finds one address for each network people can really reach", () => {
  const found = networkAddresses({
    lo0: [at("127.0.0.1", true)],
    en5: [at("10.0.0.4")],
    en0: [at("fe80::1"), at("192.168.7.231")],
    en1: [at("192.168.7.235")],
    bridge100: [at("192.168.139.3")],
    utun0: [at("100.82.160.114")],
  });
  expect(found).toEqual(["192.168.7.231", "10.0.0.4"]);
  expect(networkAddresses({})).toEqual([]);
});

test("a computer without Tailscale just has no Tailscale address", () => {
  expect(tailscaleAddresses("no-such-program")).toEqual([]);
  expect(tailscaleAddresses("false")).toEqual([]);
});
