import { expect, test } from "bun:test";
import settings from "../../config/online.json";
import text from "../../config/text/online.json";
import { PlayerMemory } from "../../src/online/player-memory";
import { cars } from "../../src/sim/cars";
import { MemoryStorage } from "../memory-storage";

test("remembers who you are between visits", () => {
  const storage = new MemoryStorage();
  new PlayerMemory(storage).keep({ name: "Ana", carId: cars[1].id, address: "https://mac.example.ts.net" });
  expect(new PlayerMemory(storage).player).toMatchObject({ name: "Ana", carId: cars[1].id, address: "https://mac.example.ts.net" });
});

test("starts fresh when what was saved is broken", () => {
  for (const saved of ["{", "null", '{"name":4,"carId":"tank","horn":"kazoo"}']) {
    const storage = new MemoryStorage();
    storage.setItem("streetview-racer.player", saved);
    expect(new PlayerMemory(storage).player).toMatchObject({ name: "", carId: cars[0].id, horn: "classic" });
  }
});

test("always has a name to show, even in a browser that saves nothing", () => {
  const storage = new MemoryStorage();
  storage.isFull = true;
  const memory = new PlayerMemory(storage);
  expect(memory.shownName).toBe(text.unnamed);
  memory.keep({ name: `  ${"y".repeat(50)}` });
  expect(memory.shownName).toBe("y".repeat(settings.nameLength));
});
