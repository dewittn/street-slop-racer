import text from "../config/text/online.json";
import { OnlinePlay } from "./app/online-play";
import { findRoot, ShowRunner } from "./app/show-runner";
import { SoundCard } from "./audio/sound-card";
import { PlayerMemory } from "./online/player-memory";
import { RoomClient } from "./online/room-client";
import { roomUrl } from "./online/room-link";
import { Sharpness } from "./render/race/picture/sharpness";
import { SettingsStore } from "./settings/settings-store";
import { LobbyScreen } from "./ui/online/lobby-screen";
import { WorldApi } from "./world/api";

const api = new WorldApi();
const root = findRoot("race-screen");
const memory = new PlayerMemory(localStorage);
const room = new RoomClient(roomUrl(location), memory);
const lobby = new LobbyScreen(findRoot("lobby-screen"), room, memory);
const onProblem = (message: string): void => lobby.showProblem(message);
const runner = new ShowRunner({
  api,
  raceRoot: root,
  loadingRoot: findRoot("loading-screen"),
  cancelLabel: text.results.toLobby,
  onCancel: () => play.leaveRace(),
  onCurtain: (isRaceShown) => lobby.show(!isRaceShown),
  onProblem,
});
const play = new OnlinePlay({
  room,
  runner,
  api,
  root,
  settings: new SettingsStore(localStorage, navigator.language),
  sharpness: new Sharpness(),
  soundCard: new SoundCard(window),
  onProblem,
});

let planned = "";
room.onChange(() => {
  const area = room.room?.area;
  const key = JSON.stringify(area);
  if (!area || key === planned) return;
  planned = key;
  api.preload(area);
  runner.prepareArea(area).catch(() => undefined);
});
room.open();
