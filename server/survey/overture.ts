import { FetchSource, PMTiles } from "pmtiles";
import type { ServiceConfig } from "../config";
import { within } from "../deadline";
import { HttpError } from "../http-error";
import type { TilePlace } from "../tile-scenery";

export type LoadTile = (place: TilePlace) => Promise<Uint8Array>;
export type OvertureTheme = "buildings" | "places";
type Archive = Pick<PMTiles, "getZxy">;
export type OpenArchive = (theme: OvertureTheme) => Promise<Archive>;

export function overtureTiles(settings: ServiceConfig["overture"], userAgent: string, theme: OvertureTheme, open: OpenArchive = openerFor(settings, userAgent)): LoadTile {
  let archive: Promise<Archive> | undefined;
  const read = async (opened: Promise<Archive>, { x, y, zoom }: TilePlace) => (await opened).getZxy(zoom, x, y, AbortSignal.timeout(settings.requestTimeoutMs));
  return async (place) => {
    const opened = (archive ??= open(theme));
    try {
      const tile = await within(read(opened, place), settings.requestTimeoutMs, `The map of ${theme}`);
      return new Uint8Array(tile?.data ?? new ArrayBuffer(0));
    } catch (error) {
      if (archive === opened) archive = undefined;
      throw error;
    }
  };
}

function openerFor({ catalogUrl, archiveUrl, requestTimeoutMs }: ServiceConfig["overture"], userAgent: string): OpenArchive {
  const headers = new Headers({ "User-Agent": userAgent });
  return async (theme) => {
    const response = await fetch(catalogUrl, { headers, signal: AbortSignal.timeout(requestTimeoutMs) });
    if (!response.ok) throw new HttpError(502, `The building survey replied with HTTP ${response.status}.`);
    const { latest } = (await response.json()) as { latest: string };
    return new PMTiles(new FetchSource(archiveUrl.replace("{release}", latest).replace("{theme}", theme), headers));
  };
}
