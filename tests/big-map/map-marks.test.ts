import { describe, expect, test } from "bun:test";
import settings from "../../config/big-map.json";
import type { Gate, Route } from "../../src/course/types";
import type { Racer } from "../../src/sim/types";
import { FreeSpace } from "../../src/ui/big-map/free-space";
import { goalFor } from "../../src/ui/big-map/goal-panel";
import { collectMarks, placeTags, type Course, type Marks } from "../../src/ui/big-map/map-marks";
import { MapView } from "../../src/ui/big-map/map-view";

const SIZE = { width: 1440, height: 900 };
const view = Object.assign(new MapView(2000), { size: SIZE, scale: 0.5 });
const measure = (text: string, fontPx: number) => text.length * fontPx * 0.55;
const gate = (x: number, kind: Gate["kind"], streets?: [string, string]) => ({ x, z: 0, kind, ...(streets && { corner: { streets } }) }) as Gate;
const line = [gate(0, "start"), gate(100, "checkpoint"), gate(200, "checkpoint"), gate(300, "finish")];
const route = (extra: Partial<Route> = {}) => ({ gates: line, isCircuit: false, isOpen: false, laps: 1, raceLength: 900, ...extra }) as Route;

function racer(extra: Partial<Racer> = {}): Racer {
  return { isPlayer: true, name: "You", nextGate: 1, lap: 1, travelled: 250, vehicle: { x: 0, z: 0 }, ...extra } as Racer;
}

function marksOf(course: Route, player = racer(), extra: Partial<Course> = {}): Marks {
  return collectMarks({ route: course, race: { player, racers: [player] }, ...extra }, view);
}

const textsOf = ({ tags }: Marks) => tags.map(({ text }) => text).sort();

describe("marks on the map", () => {
  test("an open route numbers every checkpoint to come and marks the next", () => {
    const { gates } = marksOf(route({ isOpen: true }));
    expect(gates.map(({ number, isTarget }) => [number, isTarget])).toEqual([[undefined, false], [2, false], [1, true]]);
    expect(marksOf(route({ isOpen: true }), racer({ nextGate: 2 })).gates.map(({ number }) => number)).toEqual([undefined, 2]);
  });

  test("a marked route has small dots, and names its start, finish and next checkpoint", () => {
    const marks = marksOf(route());
    expect(marks.gates).toHaveLength(2);
    expect(marks.passing).toHaveLength(2);
    expect(textsOf(marks)).toEqual(["Checkpoint 1", "Finish", "Start"]);
  });

  test("a circuit shows passed checkpoints again until the last lap", () => {
    const circuit = route({ isCircuit: true, laps: 2 });
    expect(marksOf(circuit, racer({ nextGate: 2 })).passing).toHaveLength(1);
    expect(marksOf(circuit, racer({ nextGate: 2, lap: 2 })).passing).toHaveLength(0);
    expect(textsOf(marksOf(circuit))).toContain("Start and finish");
  });

  test("Street Rush shows the current corner and nothing after it", () => {
    const corners = [gate(0, "start"), gate(100, "checkpoint", ["Pine Street", "Hyde Street"]), gate(200, "checkpoint", ["Oak Street", "Elm Street"])];
    const marks = marksOf(route({ isOpen: true, isRush: true, gates: corners }));
    expect(marks.gates).toHaveLength(1);
    expect(marks.passing).toHaveLength(0);
    expect(textsOf(marks)).toEqual(["Pine St & Hyde St"]);
  });

  test("a free drive shows only the destination", () => {
    const free = route({ isOpen: true, isFree: true, gates: [line[0]] });
    expect(marksOf(free)).toEqual({ gates: [], passing: [], rivals: [], tags: [] });
    expect(textsOf(marksOf(free, racer(), { destination: { x: 50, z: 50, name: "Lombard Street" } }))).toEqual(["Lombard St"]);
  });

  test("a target off the screen sits at the edge and points outwards", () => {
    const { pin, gates } = marksOf(route({ isOpen: true, isFree: true }), racer(), { destination: { x: 9000, z: 0, name: "" } });
    expect(gates[0].x).toBeCloseTo(SIZE.width - settings.marks.rim.side, 5);
    expect(pin?.angle).toBeCloseTo(0, 1);
    expect(marksOf(route()).pin).toBeUndefined();
  });

  test("rivals are named, the player isn't, and nothing is left to pass after the finish", () => {
    const player = racer({ finishTime: 60 });
    const rival = racer({ isPlayer: false, name: "Dot", paint: "#fff" });
    const marks = collectMarks({ route: route(), race: { player, racers: [player, rival] } }, view);
    expect(marks.rivals).toHaveLength(1);
    expect(marks.gates).toHaveLength(0);
    expect(textsOf(marks)).toEqual(["Dot", "Start"]);
  });

  test("labels at the same spot move aside or are left out", () => {
    const tags = Array.from({ length: 12 }, (_, i) => ({ x: 400, z: 400, text: `Driver ${i}`, isTarget: false }));
    const placed = placeTags(tags, view, new FreeSpace(), measure);
    expect(placed.length).toBeGreaterThan(2);
    expect(placed.length).toBeLessThan(12);
    expect(new Set(placed.map(({ x, z }) => `${x} ${z}`)).size).toBe(placed.length);
  });
});

describe("the goal at the top of the map", () => {
  const trip = { destination: undefined, metresLeft: 1200, isOffCourse: false };

  test("names the next checkpoint and the way to it", () => {
    expect(goalFor(route({ isOpen: true }), racer(), trip, "keyboard")).toMatchObject({ label: "Next", metres: 1200, metresLabel: "by road" });
    expect(goalFor(route(), racer(), trip, "keyboard")).toMatchObject({ metres: 650, metresLabel: "to finish" });
  });

  test("says so when the car is off the course, with the way back by road", () => {
    const lost = { ...trip, metresLeft: 430, isOffCourse: true };
    const goal = goalFor(route(), racer(), lost, "keyboard");
    expect(goal).toMatchObject({ alert: "You're off the course", name: "Checkpoint 1 of 2", metres: 430, metresLabel: "by road" });
    expect(goalFor(route(), racer(), { ...lost, metresLeft: undefined }, "keyboard")).toMatchObject({ alert: "You're off the course", note: "No open street leads there" });
    expect(goalFor(route(), racer(), trip, "keyboard")?.alert).toBeUndefined();
  });

  test("asks for a destination in a free drive, then shows it", () => {
    const free = route({ isFree: true, isOpen: true });
    expect(goalFor(free, racer(), { ...trip, metresLeft: undefined }, "gamepad")?.note).toContain("press A");
    const destination = { x: 0, z: 0, edgeId: 1, s: 0, name: "Lombard Street" };
    expect(goalFor(free, racer(), { ...trip, destination, metresLeft: 800 }, "keyboard")).toMatchObject({ name: "Lombard St", metres: 800, canClear: true });
    expect(goalFor(free, racer(), { ...trip, destination, metresLeft: undefined }, "keyboard")?.note).toBe("No open street leads there");
  });

  test("is gone after the finish", () => {
    expect(goalFor(route(), racer({ finishTime: 60 }), trip, "keyboard")).toBeUndefined();
  });
});
