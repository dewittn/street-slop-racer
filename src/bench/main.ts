import bench from "../../config/bench.json";
import area from "../../fixtures/russian-hill/area.json";
import { CityLoader } from "../app/city-loader";
import type { Venue } from "../app/cockpit";
import { findRoot, reasonFor } from "../app/show-runner";
import { SoundCard } from "../audio/sound-card";
import { Sharpness } from "../render/race/picture/sharpness";
import { skyPhotoLoaded } from "../render/race/stage/sky-photo";
import { SettingsStore } from "../settings/settings-store";
import { WorldApi } from "../world/api";
import { buildRoadNetwork } from "../world/road-network";
import { post, postPicture } from "./post";
import type { BenchReport } from "./report";
import { requestScene } from "./scene-request";
import { SceneRun } from "./scene-run";

const { screen, picture, scenes } = bench;

function checkSize({ width, height }: HTMLCanvasElement): string {
  const [wantedWidth, wantedHeight] = [screen.width * screen.pixelRatio, screen.height * screen.pixelRatio];
  if (width !== wantedWidth || height !== wantedHeight) {
    throw new Error(`The picture is ${width}x${height} instead of ${wantedWidth}x${wantedHeight}.`);
  }
  return `${width}x${height}`;
}

function shrink(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const small = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
  const paper = small.getContext("2d");
  if (!paper) throw new Error("The browser can't make a small picture.");
  paper.drawImage(canvas, 0, 0, picture.width, picture.height);
  return small;
}

async function runScenes(): Promise<BenchReport> {
  const root = findRoot("race-screen");
  Object.assign(root.style, { inlineSize: `${screen.width}px`, blockSize: `${screen.height}px` });
  const api = new WorldApi();
  const network = buildRoadNetwork(await api.loadStreets(area), area);
  const cities = new CityLoader(api);
  const shared = { root, settings: new SettingsStore(localStorage, "en-US"), soundCard: new SoundCard(window) };
  const report: BenchReport = { graphics: "", pixels: "", scenes: [] };
  await skyPhotoLoaded();
  for (const scene of scenes) {
    const request = requestScene(scene, area, network);
    const loaded = await cities.load(request, { announce: async () => undefined, onUnknownDrivingSide: () => undefined });
    const venue: Venue = { ...shared, loaded, sharpness: new Sharpness() };
    const run = new SceneRun(scene, request, venue);
    report.pixels = checkSize(run.canvas);
    report.graphics = run.graphicsName;
    report.scenes.push(run.measure());
    const small = shrink(run.canvas);
    run.dispose();
    await postPicture(scene.name, small);
  }
  return report;
}

runScenes().then(
  (report) => post("/report", JSON.stringify(report)),
  (error: unknown) => post("/failure", reasonFor(error)),
);
