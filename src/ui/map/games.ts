import derby from "../../../config/text/derby.json";
import text from "../../../config/text/map.json";
import rush from "../../../config/text/rush.json";
import { derbySetup } from "../../course/derby";
import type { RaceSetup } from "../../course/types";

export type GameId = "race" | "rush" | "derby" | "free";
export type RunId = Exclude<GameId, "race">;
export type DialName = "rivals" | "laps" | "checkpoints" | "speed" | "traffic" | "timeOfDay" | "ghost";
export type Game = {
  name: string;
  pitch: string;
  go: string;
  startsOn: "course" | "main-street" | "any-corner";
  dials: readonly DialName[];
  setupFor: (setup: RaceSetup) => RaceSetup;
};

const EVERYWHERE: readonly DialName[] = ["speed", "traffic", "timeOfDay"];
const { race, drive } = text.setup;
const asChosen = (setup: RaceSetup): RaceSetup => setup;

export const GAMES: Readonly<Record<GameId, Game>> = {
  race: { ...text.games.race, go: race, startsOn: "course", dials: ["rivals", "laps", "checkpoints", ...EVERYWHERE, "ghost"], setupFor: asChosen },
  rush: { name: rush.name, pitch: rush.card.pitch, go: race, startsOn: "any-corner", dials: EVERYWHERE, setupFor: asChosen },
  derby: { name: derby.name, pitch: derby.card.pitch, go: race, startsOn: "main-street", dials: EVERYWHERE, setupFor: derbySetup },
  free: { ...text.games.free, go: drive, startsOn: "main-street", dials: EVERYWHERE, setupFor: asChosen },
};
export const GAME_IDS = Object.keys(GAMES) as GameId[];
export const FIRST_WITHOUT_COURSE = GAME_IDS.find((id) => GAMES[id].startsOn !== "course") as RunId;
