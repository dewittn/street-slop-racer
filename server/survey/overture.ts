import { FetchSource, PMTiles } from "pmtiles";
import type { ServiceConfig } from "../config";
import { HttpError } from "../http-error";
import type { TilePlace } from "../tile-scenery";

export type LoadTile = (place: TilePlace) => Promise<Uint8Array>;
export type OvertureTheme = "buildings" | "places";

export function overtureTiles(settings: ServiceConfig["overture"], userAgent: string, theme: OvertureTheme): LoadTile {
  const headers = new Headers({ "User-Agent": userAgent });
  const timeLimit = () => AbortSignal.timeout(settings.requestTimeoutMs);
  let archive: Promise<PMTiles> | undefined;
  const open = async (): Promise<PMTiles> => {
    const response = await fetch(settings.catalogUrl, { headers, signal: timeLimit() });
    if (!response.ok) throw new HttpError(502, `The building survey replied with HTTP ${response.status}.`);
    const { latest } = (await response.json()) as { latest: string };
    return new PMTiles(new FetchSource(settings.archiveUrl.replace("{release}", latest).replace("{theme}", theme), headers));
  };
  return async ({ x, y, zoom }) => {
    archive ??= open();
    archive.catch(() => (archive = undefined));
    const tile = await (await archive).getZxy(zoom, x, y, timeLimit());
    return new Uint8Array(tile?.data ?? new ArrayBuffer(0));
  };
}
