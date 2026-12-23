import text from "../../../config/text/map.json";
import type { AreaBook, AreaGroup } from "../../course/area-book";
import type { Area } from "../../geo/projection";
import type { Place, WorldApi } from "../../world/api";
import type { RoadNetwork } from "../../world/road-network";
import { fill } from "../dom";
import { mainStreetsOf, pickAreaName, searchedName } from "./area-names";

type AreaNamerOptions = {
  api: Pick<WorldApi, "loadAreaName">;
  areas: AreaBook;
  onNamed: () => void;
  onProblem: (message: string) => void;
};

export class AreaNamer {
  readonly #options: AreaNamerOptions;
  readonly #tried = new Set<string>();

  constructor(options: AreaNamerOptions) {
    this.#options = options;
  }

  async nameOpened({ area, network }: { area: Area; network: RoadNetwork }, searched: Place | undefined): Promise<void> {
    if (this.#options.areas.find(area)?.name) return;
    const local = await this.#localName(area);
    this.#keep(area, [searchedName(searched, area), local, mainStreetsOf(network)]);
  }

  async nameListed(groups: readonly AreaGroup[]): Promise<void> {
    const nameless = groups.filter(({ name, area }) => !name && !this.#tried.has(JSON.stringify(area)));
    for (const { area } of nameless) this.#tried.add(JSON.stringify(area));
    for (const { area } of nameless) this.#keep(area, [await this.#localName(area)]);
  }

  #localName(area: Area): Promise<string | undefined> {
    return this.#options.api.loadAreaName(area).catch(() => undefined);
  }

  #keep(area: Area, candidates: (string | undefined)[]): void {
    const { areas, onNamed, onProblem } = this.#options;
    const name = pickAreaName(candidates, areas.names);
    if (!name || areas.find(area)?.name) return;
    try {
      areas.name(area, name);
      onNamed();
    } catch (error) {
      onProblem(fill(text.areas.notSaved, { reason: error instanceof Error ? error.message : String(error) }));
    }
  }
}
