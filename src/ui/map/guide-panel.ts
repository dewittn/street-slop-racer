import text from "../../../config/text/map.json";
import { el } from "../dom";

export type StepName = "find" | "build" | "setup";
export type SignMessage = { title: string; detail: string; best?: string; isAlarm?: boolean };
export type Step = { body: HTMLElement; footer: HTMLElement };

const STEP_NAMES: readonly StepName[] = ["find", "build", "setup"];

export class GuidePanel {
  readonly element: HTMLElement;
  readonly #tabs = new Map<StepName, HTMLButtonElement>();
  readonly #title = el("h1", { class: "guide-sign__title" });
  readonly #detail = el("p", { class: "guide-sign__detail", attributes: { "aria-live": "polite" } });
  readonly #best = el("p", { class: "guide-sign__best" });
  readonly #sign = el("div", { class: "guide-sign" }, [this.#title, this.#detail, this.#best]);
  readonly #body = el("div", { class: "panel__body" });
  readonly #footer = el("div", { class: "panel__footer" });

  constructor(onPickStep: (step: StepName) => void) {
    const tabs = STEP_NAMES.map((name, i) => {
      const tab = el("button", { class: "exit-tab", attributes: { type: "button" }, on: { click: () => onPickStep(name) } }, [
        el("span", { class: "exit-tab__number", text: String(i + 1) }),
        el("span", { text: text.steps[name] }),
      ]);
      this.#tabs.set(name, tab);
      return tab;
    });
    this.element = el("aside", { class: "panel" }, [
      el("header", { class: "panel__header" }, [el("nav", { class: "exit-tabs" }, tabs), this.#sign]),
      this.#body,
      this.#footer,
    ]);
  }

  showStep(name: StepName, { body, footer }: Step): void {
    this.element.dataset.step = name;
    for (const [tabName, tab] of this.#tabs) {
      if (tabName === name) tab.setAttribute("aria-current", "step");
      else tab.removeAttribute("aria-current");
    }
    if (body.parentElement === this.#body) return;
    this.#body.replaceChildren(body);
    this.#body.scrollTop = 0;
    this.#footer.replaceChildren(footer);
  }

  setReachable(isCourseReady: boolean): void {
    for (const [name, tab] of this.#tabs) tab.disabled = name !== "find" && !isCourseReady;
  }

  setSign({ title, detail, best = "", isAlarm = false }: SignMessage): void {
    if (this.#title.textContent !== title) this.#title.textContent = title;
    if (this.#detail.textContent !== detail) this.#detail.textContent = detail;
    if (this.#best.textContent !== best) this.#best.textContent = best;
    this.#sign.classList.toggle("guide-sign--alarm", isAlarm);
  }
}
