import services from "../../../config/services.json";
import type { Area } from "../../geo/projection";
import settings from "../../../config/map.json";

const STORAGE_KEY = "streetview-racer.last-area";

export function readLastArea(storage: Storage): Area {
  const stored = storage.getItem(STORAGE_KEY);
  if (stored === null) return settings.startArea;
  try {
    const { lat, lon, size } = JSON.parse(stored) as Area;
    const { minSizeM, maxSizeM } = services.area;
    const isUsable = Number.isFinite(lat) && Number.isFinite(lon) && size >= minSizeM && size <= maxSizeM;
    return isUsable ? { lat, lon, size } : settings.startArea;
  } catch {
    return settings.startArea;
  }
}

export function rememberArea(storage: Storage, area: Area): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(area));
}
