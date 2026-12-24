import text from "../../config/text/online.json";
import type { RaceOrder, Tick, ToServer } from "../online/protocol";
import { RemoteRace } from "../online/remote-race";
import { routeOn } from "../replay/saved-replay";
import { NO_INPUT } from "../sim/vehicle";
import { el } from "../ui/dom";
import { OnlineResults } from "../ui/hud/online-results";
import { Cockpit, type Venue } from "./cockpit";
import { RESULTS_DELAY_SECONDS } from "./race-session";

type OnlineSessionOptions = Venue & {
  order: RaceOrder;
  first: Tick;
  send: (message: ToServer) => void;
  onReady: () => void;
  onAgain?: () => void;
  onQuit: () => void;
};

export class OnlineSession {
  readonly race: RemoteRace;
  readonly #options: OnlineSessionOptions;
  readonly #cockpit: Cockpit;
  readonly #waiting = el("p", { class: "online-waiting", text: text.race.waiting, attributes: { role: "status" } });
  #results?: OnlineResults;
  #sinceFinish = 0;

  constructor(options: OnlineSessionOptions) {
    this.#options = options;
    const { order, first, loaded, send, onAgain, onQuit } = options;
    const { stage, setup, cast, seat } = order;
    this.race = new RemoteRace(order, first, loaded.city, send);
    const { carId } = cast[seat];
    this.#cockpit = new Cockpit({
      ...options,
      route: routeOn(stage),
      closedEdges: new Set(stage.closedEdges),
      setup: { ...setup, carId, horn: cast[seat].horn },
      race: this.race,
      menu: { title: text.menu.title, note: text.menu.note, quitLabel: onAgain ? text.menu.endRace : text.menu.leave, onQuit },
      onRespawn: () => this.race.respawn(),
      isLive: true,
      tagged: cast.filter(({ id, horn }) => horn && id !== seat).map(({ id }) => id),
    });
    options.root.append(this.#waiting);
  }

  start(): void {
    this.#cockpit.start((dt, sinceLastFrame) => this.#frame(dt, sinceLastFrame));
    this.#options.onReady();
  }

  dispose(): void {
    this.#cockpit.dispose();
  }

  #frame(dt: number, sinceLastFrame: number): void {
    const input = this.#cockpit.read(dt);
    this.#cockpit.renderer.keepPace(sinceLastFrame);
    const events = this.race.frame(dt, this.#cockpit.isPaused || this.#cockpit.hasResults ? NO_INPUT : input);
    this.#waiting.hidden = this.race.isRunning;
    this.#cockpit.draw(events, { dt });
    this.#results?.update(this.race);
    this.#showResultsWhenDone(dt);
  }

  #showResultsWhenDone(dt: number): void {
    if (this.race.player.finishTime === undefined || this.#results) return;
    this.#sinceFinish += dt;
    if (this.#sinceFinish < RESULTS_DELAY_SECONDS) return;
    const { onAgain, onQuit } = this.#options;
    this.#cockpit.closeMenus();
    this.#cockpit.hasResults = true;
    this.#results = new OnlineResults(this.race, { onAgain, onQuit });
    this.#cockpit.hud.showEnding(this.#results.element);
  }
}
