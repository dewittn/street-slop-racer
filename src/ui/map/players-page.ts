import text from "../../../config/text/online.json";
import type { PlayerMemory } from "../../online/player-memory";
import type { PlayerCard } from "../../online/protocol";
import type { RoomClient } from "../../online/room-client";
import { findCar } from "../../sim/cars";
import { el, fill } from "../dom";
import { linkRows, type LinkKind } from "../online/invite-link";
import { closedMessage, labelled, nameField, textField } from "../online/fields";
import { listNames } from "../online/player-names";
import type { SignMessage } from "./guide-panel";
import { doneButton, type Page } from "./page";
import type { PickRowView } from "./pick-row";
import { carIcon } from "./sign-shapes";

const COPIED_MS = 1800;
const { page, row } = text;

export class PlayersPage implements Page {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #room: RoomClient;
  readonly #memory: PlayerMemory;
  readonly #invite: HTMLButtonElement;
  readonly #stop: HTMLButtonElement;
  readonly #links = el("ul", { class: "invite-links" });
  readonly #address: HTMLInputElement;
  readonly #invited: HTMLElement;
  readonly #players = el("ul", { class: "players", attributes: { "aria-live": "polite" } });
  #shownLinks = "";

  constructor(room: RoomClient, memory: PlayerMemory, onDone: () => void) {
    this.#room = room;
    this.#memory = memory;
    this.#invite = actionButton(page.create, "button button--primary", () => room.open());
    this.#stop = actionButton(page.stop, "button button--quiet button--small", () => room.close());
    this.#address = textField(memory.player.address, page.addressPlaceholder, (address) => {
      memory.keep({ address });
      this.#showLinks();
    });
    this.#invited = el("div", { class: "step" }, [
      el("section", {}, [el("h2", { class: "field-label", text: page.playersLabel }), this.#players]),
      el("section", {}, [el("h2", { class: "field-label", text: page.linksLabel }), this.#links]),
      labelled(page.addressLabel, this.#address, page.addressHint),
      el("div", {}, [el("p", { class: "hint", text: page.keepOpen }), this.#stop]),
    ]);
    this.body = el("div", { class: "step" }, [nameField(room, memory), this.#invite, this.#invited]);
    this.footer = doneButton(onDone);
    this.refresh();
  }

  get sign(): SignMessage {
    const { problem, isOpen } = this.#room;
    if (problem) return { ...closedMessage(problem), isAlarm: true };
    return { title: page.title, detail: isOpen ? page.open : page.closed };
  }

  get row(): PickRowView {
    const { room, others } = this.#room;
    if (!room) return row.alone;
    if (others.length === 0) return row.waiting;
    const ready = others.filter(({ isReady }) => isReady).length;
    const note = ready === others.length ? row.allReady : fill(row.ready, { ready, count: others.length });
    return { name: fill(row.together, { names: listNames(others.map(({ name }) => name)) }), note };
  }

  get hasCompany(): boolean {
    return this.#room.others.some(({ isReady }) => isReady);
  }

  get startNote(): string | undefined {
    const { others } = this.#room;
    if (others.length === 0) return undefined;
    const names = (isReady: boolean) => listNames(others.filter((player) => player.isReady === isReady).map(({ name }) => name));
    if (!names(true)) return text.start.alone;
    const absent = names(false) && ` ${fill(text.start.without, { names: names(false) })}`;
    return `${fill(text.start.with, { names: names(true) })}${absent}`;
  }

  refresh(): void {
    const { room, isOpen } = this.#room;
    this.#invite.hidden = isOpen;
    this.#invited.hidden = !room;
    if (!room) return;
    this.#players.replaceChildren(...room.players.map((player) => playerRow(player, player.id === room.you)));
    this.#showLinks();
  }

  #showLinks(): void {
    const { links } = this.#room.room ?? {};
    if (!links) return;
    const rows = linkRows(links, this.#memory.player.address);
    const signature = JSON.stringify(rows);
    if (signature === this.#shownLinks) return;
    this.#shownLinks = signature;
    const empty = el("li", { class: "problem", text: page.noNetwork });
    this.#links.replaceChildren(...(rows.length > 0 ? rows.map(({ kind, href }) => linkRow(kind, href)) : [empty]));
  }
}

function linkRow(kind: LinkKind, href: string): HTMLElement {
  const copy = actionButton(page.copy, "button button--small", () => void copyLink());
  copy.setAttribute("aria-label", `${page.copy}: ${page.kinds[kind]}`);
  const shown = el("input", { class: "invite-link__address", attributes: { type: "text", readonly: "", value: href, "aria-label": page.kinds[kind] } });
  shown.addEventListener("focus", () => shown.select());
  const copyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(href);
      copy.textContent = page.copied;
      setTimeout(() => (copy.textContent = page.copy), COPIED_MS);
    } catch {
      shown.focus();
    }
  };
  return el("li", { class: "invite-link" }, [el("span", { class: "invite-link__kind", text: page.kinds[kind] }), shown, copy]);
}

function playerRow({ name, carId, isReady, isHost }: PlayerCard, isYou: boolean): HTMLElement {
  const { paint, hasSiren } = findCar(carId);
  const state = isHost ? page.isHost : isReady ? page.isReady : page.notReady;
  return el("li", { class: `player ${isReady ? "is-ready" : ""}`.trim() }, [
    carIcon(paint, hasSiren),
    el("span", { class: "player__name", text: isYou ? fill(page.you, { name }) : name }),
    el("span", { class: "player__state", text: state }),
  ]);
}

function actionButton(label: string, className: string, onClick: () => void): HTMLButtonElement {
  return el("button", { class: className, text: label, attributes: { type: "button" }, on: { click: onClick } });
}
