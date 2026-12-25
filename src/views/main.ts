import views from "../../config/views.json";
import { CityLoader } from "../app/city-loader";
import { findRoot, reasonFor } from "../app/show-runner";
import { post, postPicture } from "../bench/post";
import { requestFreeDrive } from "../course/free-drive";
import { skyPhotoLoaded } from "../render/race/stage/sky-photo";
import { WorldApi } from "../world/api";
import { buildRoadNetwork } from "../world/road-network";
import { Photographer, viewSetup, type Place } from "./photographer";

const { picture, places } = views;

async function photograph(place: Place, root: HTMLElement, api: WorldApi, cities: CityLoader): Promise<void> {
  const { area, name } = place;
  const network = buildRoadNetwork(await api.loadStreets(area), area);
  const request = requestFreeDrive({ area, network, setup: viewSetup, closedEdges: new Set() });
  if (!request) throw new Error(`${name} has no streets.`);
  const loaded = await cities.load(request, { announce: async () => undefined, onUnknownDrivingSide: () => undefined });
  const canvas = document.createElement("canvas");
  root.replaceChildren(canvas);
  const photographer = new Photographer(canvas, request, loaded);
  photographer.fromAbove();
  await postPicture(`${name}-above`, canvas);
  photographer.fromSouth();
  await postPicture(`${name}-slant`, canvas);
  for (const spot of place.spots) {
    photographer.fromStreet(spot);
    await postPicture(`${name}-${spot.name}`, canvas);
  }
  photographer.dispose();
}

async function photographAll(): Promise<void> {
  const root = findRoot("race-screen");
  Object.assign(root.style, { inlineSize: `${picture.width}px`, blockSize: `${picture.height}px` });
  const wanted = new URLSearchParams(location.search).getAll("place");
  const api = new WorldApi();
  const cities = new CityLoader(api);
  await skyPhotoLoaded();
  for (const place of places.filter(({ name }) => wanted.length === 0 || wanted.includes(name))) await photograph(place, root, api, cities);
}

photographAll().then(
  () => post("/done", ""),
  (error: unknown) => post("/failure", reasonFor(error)),
);
