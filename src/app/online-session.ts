import text from "../../config/text/online.json";
import raceText from "../../config/text/race.json";
import type { RaceOrder, Tick, ToServer } from "../online/protocol";
import { RemoteRace } from "../online/remote-race";
import { routeOn } from "../replay/saved-replay";
import { NO_INPUT } from "../sim/vehicle";
import { el, fill } from "../ui/dom";
import { OnlineResults, type AgainActions } from "../ui/hud/online-results";
import { Cockpit, type Venue } from "./cockpit";
import { RESULTS_DELAY_SECONDS } from "./race-session";

type OnlineSessionOptions = Venue & {
  order: RaceOrder;
  first: Tick;
  send: (message: ToServer) => void;
  onReady: () => void;
  again?: AgainActions;
  onQuit: () => void;
};

export class OnlineSession {
  readonly race: RemoteRace;
  readonly #options: OnlineSessionOptions;
  readonly #cockpit: Cockpit;
  readonly #isEndless: boolean;
  readonly #waiting = el("p", { class: "online-waiting", text: text.race.waiting, attributes: { role: "status" } });
  #results?: OnlineResults;
  #sinceFinish = 0;

  constructor(options: OnlineSessionOptions) {
    this.#options = options;
    const { order, first, loaded, send, again, onQuit } = options;
    const { stage, setup, cast, seat } = order;
    this.race = new RemoteRace(order, first, loaded.city, send);
    const { carId } = cast[seat];
    this.#isEndless = stage.route.isFree === true && !stage.route.isDerby;
    const restart = this.#isEndless && again ? { onRestart: again.onAgain, restartLabel: raceText.freeDrive.restart } : {};
    this.#cockpit = new Cockpit({
      ...options,
      route: routeOn(stage),
      closedEdges: new Set(stage.closedEdges),
      setup: { ...setup, carId, horn: cast[seat].horn },
      race: this.race,
      menu: { title: text.menu.title, note: text.menu.note, quitLabel: again ? text.menu.endRace : text.menu.leave, onQuit, ...restart },
      onRespawn: () => this.race.respawn(),
      run: this.race.run,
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

  announceNewcomer(name: string): void {
    const { title, detail, freeDetail, seconds } = text.newcomer;
    this.#cockpit.hud.announce({ title: fill(title, { name }), detail: this.#isEndless ? freeDetail : detail, tone: "info", seconds });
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
    const { again, onQuit } = this.#options;
    this.#cockpit.closeMenus();
    this.#cockpit.hasResults = true;
    this.#results = new OnlineResults(this.race, { again, onQuit });
    this.#cockpit.hud.showEnding(this.#results.element);
  }
}
