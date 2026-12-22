import race from "../../../config/race.json";
import text from "../../../config/text/map.json";
import { el, fill } from "../dom";
import { ChoiceGroup } from "./choice-group";
import type { CourseEditor, MarkerRef, Tool } from "./course-editor";
import { markerIcon, markerName } from "./course-markers";
import type { Step } from "./guide-panel";
import { signIcon } from "./sign-shapes";
import { streetName } from "./street-names";

export type BuildHandlers = {
  onCircuit: (isCircuit: boolean) => void;
  onLaps: (laps: number) => void;
  onTool: (tool: Tool) => void;
  onUndo: () => void;
  onClear: () => void;
  onRemove: (ref: MarkerRef) => void;
  onReopen: (edgeId: number) => void;
  onNext: () => void;
};

type Shape = "sprint" | "circuit";

const TOOLS: readonly Tool[] = ["start", "checkpoint", "finish", "erase"];
const CHECKPOINT_SAMPLE = "1";

export function lapsChoice(name: string, onLaps: (laps: number) => void): ChoiceGroup<number> {
  const choices = race.lapChoices.map((value) => ({ value, label: String(value) }));
  return new ChoiceGroup({ legend: text.build.lapsLabel, name, choices, onPick: onLaps, class: "choices--row" });
}

export class BuildStep implements Step {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #handlers: BuildHandlers;
  readonly #shape: ChoiceGroup<Shape>;
  readonly #laps: ChoiceGroup<number>;
  readonly #tools: ChoiceGroup<Tool>;
  readonly #toolHint = el("p", { class: "hint tool-hint" });
  readonly #doublesBack = el("p", { class: "doubles-back", attributes: { role: "status" } });
  readonly #itinerary = el("ol", { class: "itinerary" });
  readonly #itinerarySection: HTMLElement;
  readonly #undo: HTMLButtonElement;
  readonly #clear: HTMLButtonElement;

  constructor(handlers: BuildHandlers) {
    this.#handlers = handlers;
    this.#shape = new ChoiceGroup<Shape>({
      legend: text.build.shapeLabel,
      name: "course-shape",
      choices: [
        { value: "sprint", label: text.build.sprint },
        { value: "circuit", label: text.build.circuit },
      ],
      onPick: (shape) => handlers.onCircuit(shape === "circuit"),
      class: "choices--row",
    });
    this.#laps = lapsChoice("build-laps", handlers.onLaps);
    this.#tools = toolChoice(handlers.onTool);
    this.#undo = button(text.build.undo, handlers.onUndo);
    this.#clear = button(text.build.clear, handlers.onClear);
    this.#itinerarySection = el("section", {}, [el("h2", { class: "field-label", text: text.build.itinerary }), this.#itinerary]);
    this.body = el("div", { class: "step" }, [
      el("div", { class: "course-shape" }, [this.#shape.element, this.#laps.element]),
      el("section", {}, [this.#tools.element, this.#toolHint, this.#doublesBack]),
      this.#itinerarySection,
    ]);
    const next = button(text.build.next, handlers.onNext, "button--primary");
    this.footer = el("div", { class: "actions" }, [el("div", { class: "actions__pair" }, [this.#undo, this.#clear]), next]);
  }

  update(editor: CourseEditor, doublesBackOn: string | undefined): void {
    const { draft, tool, canUndo, isEmpty } = editor;
    this.#shape.value = draft.isCircuit ? "circuit" : "sprint";
    this.#laps.value = draft.laps;
    this.#laps.element.hidden = !draft.isCircuit;
    this.#tools.value = tool;
    this.#tools.setEnabled("finish", !draft.isCircuit);
    this.#toolHint.textContent = text.build.toolHints[tool];
    this.#undo.disabled = !canUndo;
    this.#clear.disabled = isEmpty;
    this.#itinerarySection.hidden = isEmpty;
    this.#doublesBack.hidden = doublesBackOn === undefined;
    this.#doublesBack.textContent = fill(text.build.doublesBack, { street: doublesBackOn ?? "" });
    this.#itinerary.replaceChildren(...this.#itineraryRows(editor));
  }

  #itineraryRows({ markers, draft, network }: CourseEditor): HTMLElement[] {
    const nameOf = (edgeId: number) => streetName(network.edges[edgeId]);
    return [
      ...markers.map(({ ref, anchor }) =>
        row(markerIcon(ref), nameOf(anchor.edgeId), fill(text.build.remove, { marker: markerName(ref) }), () =>
          this.#handlers.onRemove(ref),
        ),
      ),
      ...[...draft.closedEdges].map((edgeId) => {
        const street = nameOf(edgeId);
        const label = fill(text.build.reopen, { street });
        return row(signIcon("erase"), fill(text.build.closed, { street }), label, () => this.#handlers.onReopen(edgeId));
      }),
    ];
  }
}

function toolChoice(onPick: (tool: Tool) => void): ChoiceGroup<Tool> {
  const signs: Record<string, string> = { ...text.build.signs, checkpoint: CHECKPOINT_SAMPLE };
  const choices = TOOLS.map((value) => ({
    value,
    label: text.build.tools[value],
    icon: signIcon(value, signs[value]),
    details: [el("kbd", { class: "choice__key", text: text.build.keys[value] })],
  }));
  return new ChoiceGroup({ legend: text.build.toolsLabel, name: "course-tool", choices, onPick, class: "choices--tools" });
}

function row(icon: SVGElement, label: string, actionLabel: string, onAction: () => void): HTMLElement {
  return el("li", { class: "itinerary__row" }, [
    icon,
    el("span", { class: "itinerary__street", text: label }),
    el("button", {
      class: "itinerary__remove",
      text: "×",
      attributes: { type: "button", "aria-label": actionLabel, title: actionLabel },
      on: { click: onAction },
    }),
  ]);
}

function button(label: string, onClick: () => void, className = ""): HTMLButtonElement {
  return el("button", { class: `button ${className}`.trim(), text: label, attributes: { type: "button" }, on: { click: onClick } });
}
