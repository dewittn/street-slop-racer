import { describe, expect, test } from "bun:test";
import { Parcels, type Goods } from "../../server/parcels";

const settings = { mostKept: 2, gzipLevel: 1 };
const asking = (encoding: string) => new Request("http://game/", { headers: { "Accept-Encoding": encoding } });
const browser = asking("gzip, br");

function gathering(changes: Partial<Goods> = {}) {
  const calls = { count: 0 };
  const gather = async (): Promise<Goods> => {
    calls.count++;
    await Bun.sleep(1);
    return { body: "streets ".repeat(400), type: "application/json", ...changes };
  };
  return { calls, gather };
}

describe("parcels", () => {
  test("are packed once for everyone who asks, also at the same time", async () => {
    const parcels = new Parcels(settings);
    const { calls, gather } = gathering({ headers: { "X-Grid": "5" } });
    const [one, two] = await Promise.all([parcels.send(browser, "a", gather), parcels.send(browser, "a", gather)]);
    const three = await parcels.send(browser, "a", gather);
    expect(calls.count).toBe(1);
    for (const reply of [one, two, three]) {
      const packed = await reply.bytes();
      expect(packed.length).toBeLessThan(200);
      expect(new TextDecoder().decode(Bun.gunzipSync(packed))).toBe("streets ".repeat(400));
      expect(Object.fromEntries(reply.headers)).toMatchObject({ "content-encoding": "gzip", "content-type": "application/json", "x-grid": "5" });
    }
  });

  test("are unpacked for whoever can't", async () => {
    const reply = await new Parcels(settings).send(asking("identity"), "a", gathering().gather);
    expect(reply.headers.has("Content-Encoding")).toBe(false);
    expect(await reply.text()).toBe("streets ".repeat(400));
  });

  test("aren't kept when something was missing or went wrong", async () => {
    const parcels = new Parcels(settings);
    const partial = gathering({ isFinal: false });
    await parcels.send(browser, "a", partial.gather);
    await parcels.send(browser, "a", partial.gather);
    expect(partial.calls.count).toBe(2);
    const broken = () => Promise.reject(new Error("offline"));
    expect(parcels.send(browser, "b", broken)).rejects.toThrow("offline");
    await Bun.sleep(1);
    expect((await parcels.send(browser, "b", gathering().gather)).ok).toBe(true);
  });

  test("make room for new ones, the longest unused first", async () => {
    const parcels = new Parcels(settings);
    const [a, b, c] = [gathering(), gathering(), gathering()];
    for (const [name, { gather }] of [["a", a], ["b", b], ["a", a], ["c", c], ["a", a], ["b", b]] as const) await parcels.send(browser, name, gather);
    expect([a, b, c].map(({ calls }) => calls.count)).toEqual([1, 2, 1]);
  });
});
