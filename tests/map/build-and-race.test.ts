import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import text from "../../config/text/map.json";
import { CourseStore } from "../../src/course/course-store";
import { DerbyScores } from "../../src/course/derby-scores";
import { snapToRoad } from "../../src/course/planner";
import { RushScores } from "../../src/course/rush-scores";
import type { Anchor } from "../../src/course/types";
import { SettingsStore } from "../../src/settings/settings-store";
import { CourseSession } from "../../src/ui/map/course-session";
import { RaceTab, type RaceTabOptions } from "../../src/ui/map/race-tab";
import { buildRoadNetwork } from "../../src/world/road-network";
import { useBlankDocument } from "../blank-document";
import { AREA, crossroads } from "../flat-world";
import { MemoryStorage } from "../memory-storage";

const network = buildRoadNetwork(crossroads(), AREA);
const at = (x: number, z: number) => snapToRoad(network, { x, z }) as Anchor;
const { document: realDocument } = globalThis as { document?: unknown };
let session: CourseSession;
let tab: RaceTab;

beforeEach(() => {
  useBlankDocument();
  const storage = new MemoryStorage();
  const settings = new SettingsStore(storage, "de-DE");
  const nothing = () => undefined;
  session = new CourseSession({ area: AREA, network, settings, onChange: nothing });
  tab = new RaceTab({
    storage, settings,
    scores: { store: new CourseStore(storage), rushScores: new RushScores(storage), derbyScores: new DerbyScores(storage) },
    sessionNow: () => session,
    onChange: nothing, onOpenCar: nothing, onOpenPlayers: nothing, onDone: nothing, onRace: nothing,
    room: { others: [], isOpen: false, hasCompany: false },
    player: { player: { name: "", address: "" } },
  } as unknown as RaceTabOptions);
});

afterAll(() => void Object.assign(globalThis, { document: realDocument }));

describe("what the game picked in Build means for the run", () => {
  test("a race uses the course and says so", () => {
    expect(tab.signFor(session)).toEqual(text.setup.notReady);
    session.editor.place(at(-250, 0), 10);
    session.editor.place(at(0, 280), 10);
    expect(tab.editorOf(session)).toBe(session.editor);
    expect(tab.signFor(session).title).toBe(session.name);
  });

  test("a free drive starts where you put it, not at the start of the course", () => {
    session.editor.place(at(-250, 0), 10);
    tab.choices.gameId = "free";
    tab.editorOf(session).place(at(0, -200), 10);
    expect(tab.runChoice(session).start).toMatchObject({ x: expect.closeTo(0), z: expect.closeTo(-200) });
    expect(tab.signFor(session)).toMatchObject({ title: text.games.free.name, detail: expect.stringContaining("North St") });
  });

  test("Street Rush picks a corner itself until you place a start", () => {
    tab.choices.gameId = "rush";
    expect(tab.runChoice(session).start).toBeUndefined();
    expect(tab.signFor(session).detail).toBe(text.setup.startsAnywhere);
    tab.editorOf(session).place(at(200, 0), 10);
    expect(tab.runChoice(session).start).toMatchObject({ x: expect.closeTo(200) });
  });

  test("streets closed for a free drive stay open for the race", () => {
    tab.choices.gameId = "free";
    tab.editorOf(session).toggleClosure(1);
    expect([...tab.runChoice(session).closedEdges]).toEqual([1]);
    expect(session.editor.draft.closedEdges.size).toBe(0);
  });
});
