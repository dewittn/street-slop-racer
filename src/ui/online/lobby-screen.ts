import settings from "../../../config/online.json";
import text from "../../../config/text/online.json";
import type { RaceSetup } from "../../course/types";
import type { PlayerMemory } from "../../online/player-memory";
import type { PlayerCard } from "../../online/protocol";
import type { RoomClient } from "../../online/room-client";
import { findCar } from "../../sim/cars";
import { el, fill } from "../dom";
import { CarPage } from "../map/car-page";
import type { SignMessage } from "../map/guide-panel";
import { Notice } from "../map/notice";
import { carIcon } from "../map/sign-shapes";
import { closedMessage, nameField } from "./fields";

const { lobby, page } = text;

export class LobbyScreen {
  readonly #element: HTMLElement;
  readonly #room: RoomClient;
  readonly #memory: PlayerMemory;
  readonly #cars: CarPage;
  readonly #sign: HTMLElement;
  readonly #title = el("h1", { class: "guide-sign__title" });
  readonly #detail = el("p", { class: "guide-sign__detail", attributes: { "aria-live": "polite" } });
  readonly #choices: HTMLElement;
  readonly #go: HTMLButtonElement;
  readonly #grid = el("ol", { class: "lobby-grid__slots" });
  readonly #notice = new Notice();

  constructor(root: HTMLElement, room: RoomClient, memory: PlayerMemory) {
    this.#element = root;
    this.#room = room;
    this.#memory = memory;
    this.#cars = new CarPage((changes) => this.#pick(changes), () => undefined);
    this.#choices = el("div", { class: "step" }, [nameField(room, memory), this.#cars.body]);
    this.#go = el("button", { class: "button button--primary button--race", attributes: { type: "button" }, on: { click: () => this.#act() } });
    this.#sign = el("div", { class: "guide-sign" }, [this.#title, this.#detail]);
    root.classList.add("map-screen", "lobby");
    root.replaceChildren(
      el("aside", { class: "panel" }, [
        el("header", { class: "panel__header" }, [this.#sign]),
        el("div", { class: "panel__body" }, [this.#choices]),
        el("div", { class: "panel__footer" }, [el("div", { class: "actions" }, [this.#go])]),
      ]),
      el("main", { class: "lobby-grid", attributes: { "aria-label": lobby.gridLabel } }, [this.#grid, this.#notice.element]),
    );
    room.onChange(() => this.#refresh());
    this.#pick({});
    this.#refresh();
  }

  show(isShown: boolean): void {
    this.#element.hidden = !isShown;
  }

  showProblem(message: string): void {
    this.#notice.show(message);
  }

  #pick(changes: Partial<RaceSetup>): void {
    this.#memory.keep(changes);
    const { carId, horn } = this.#memory.player;
    this.#cars.show({ carId, horn, traffic: "none", rivals: 0, speed: "street" });
    this.#room.pickCar(carId, horn);
  }

  #act(): void {
    if (this.#room.isOpen) this.#room.introduce(!this.#room.isReady);
    else this.#room.open();
    this.#refresh();
  }

  #refresh(): void {
    const { room, problem, isReady } = this.#room;
    const { title, detail } = this.#message;
    this.#title.textContent = title;
    this.#detail.textContent = detail;
    this.#sign.classList.toggle("guide-sign--alarm", problem !== undefined);
    this.#choices.hidden = problem !== undefined;
    this.#go.textContent = problem ? lobby.retry : isReady ? lobby.notReady : lobby.ready;
    this.#go.classList.toggle("button--primary", problem !== undefined || !isReady);
    this.#go.disabled = !problem && !room;
    const players = room?.players ?? [];
    this.#grid.replaceChildren(...Array.from({ length: settings.mostPlayers }, (_, i) => slot(players[i], players[i]?.id === room?.you)));
  }

  get #message(): SignMessage {
    const { room, problem, isReady, others } = this.#room;
    if (problem) return closedMessage(problem);
    if (!room) return lobby.connecting;
    if (room.isRacing) return lobby.racing;
    if (!isReady) return lobby.choosing;
    const name = others.find(({ isHost }) => isHost)?.name;
    const host = name === undefined || name === text.unnamed ? lobby.theHost : name;
    return { title: lobby.waiting.title, detail: fill(lobby.waiting.detail, { host }) };
  }
}

function slot(player: PlayerCard | undefined, isYou: boolean): HTMLElement {
  if (!player) return el("li", { class: "lobby-slot is-empty" }, [el("span", { class: "lobby-slot__name", text: lobby.openSpot })]);
  const { paint, hasSiren } = findCar(player.carId);
  const state = player.isHost ? page.isHost : player.isReady ? page.isReady : page.notReady;
  return el("li", { class: `lobby-slot ${player.isReady ? "is-ready" : ""}`.trim() }, [
    carIcon(paint, hasSiren),
    el("span", { class: "lobby-slot__name", text: isYou ? fill(page.you, { name: player.name }) : player.name }),
    el("span", { class: "lobby-slot__state", text: state }),
  ]);
}
