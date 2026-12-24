import race from "../../../config/race.json";
import text from "../../../config/text/map.json";
import { el, fill } from "../dom";
import { AreaCourses, type AreaCoursesHandlers } from "./area-courses";
import { ChoiceGroup } from "./choice-group";
import type { CourseEditor, CourseShape, MarkerRef, Tool } from "./course-editor";
import { markerIcon, markerName } from "./course-markers";
import type { Step } from "./guide-panel";
import { RunCards, type RunHandlers } from "./run-cards";
import { signIcon } from "./sign-shapes";
import { StartLine } from "./start-line";
import { streetName } from "./street-names";

export type BuildHandlers = {
  onShape: (shape: CourseShape) => void;
  onLaps: (laps: number) => void;
  onTool: (tool: Tool) => void;
  onUndo: () => void;
  onClear: () => void;
  onRemove: (ref: MarkerRef) => void;
  onReopen: (edgeId: number) => void;
  onNext: () => void;
  onDrive: () => void;
  onTurnStart: () => void;
} & AreaCoursesHandlers &
  RunHandlers;

const SHAPES: readonly CourseShape[] = ["sprint", "open", "circuit", "free"];
const TOOLS: readonly Tool[] = ["start", "checkpoint", "finish", "erase"];
const CHECKPOINT_SAMPLE = "1";

export function lapsChoice(name: string, onLaps: (laps: number) => void): ChoiceGroup<number> {
  const choices = race.lapChoices.map((value) => ({ value, label: String(value) }));
  return new ChoiceGroup({ legend: text.build.lapsLabel, name, choices, onPick: onLaps, class: "choices--row" });
}

export class BuildStep implements Step {
  readonly runs: RunCards;
  readonly courses: AreaCourses;
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #handlers: BuildHandlers;
  readonly #shape: ChoiceGroup<CourseShape>;
  readonly #shapeHint = el("p", { class: "hint", attributes: { role: "status" } });
  readonly #laps: ChoiceGroup<number>;
  readonly #tools: ChoiceGroup<Tool>;
  readonly #toolHint = el("p", { class: "hint tool-hint" });
  readonly #doublesBack = el("p", { class: "doubles-back", attributes: { role: "status" } });
  readonly #start: StartLine;
  readonly #itinerary = el("ol", { class: "itinerary" });
  readonly #stopsOff = el("p", { class: "hint", text: text.build.checkpointsOff, attributes: { role: "status" } });
  readonly #itinerarySection: HTMLElement;
  readonly #undo: HTMLButtonElement;
  readonly #clear: HTMLButtonElement;
  readonly #next: HTMLButtonElement;
  readonly #drive: HTMLButtonElement;

  constructor(handlers: BuildHandlers) {
    this.#handlers = handlers;
    this.#shape = new ChoiceGroup<CourseShape>({
      legend: text.build.shapeLabel,
      name: "course-shape",
      choices: SHAPES.map((value) => ({ value, label: text.build.shapes[value].label, title: text.build.shapes[value].detail })),
      onPick: handlers.onShape,
      class: "choices--shape",
    });
    this.#laps = lapsChoice("build-laps", handlers.onLaps);
    this.#tools = toolChoice(handlers.onTool);
    this.#undo = button(text.build.undo, handlers.onUndo);
    this.#clear = button(text.build.clear, handlers.onClear);
    this.#itinerarySection = el("section", {}, [el("h2", { class: "field-label", text: text.build.itinerary }), this.#stopsOff, this.#itinerary]);
    this.runs = new RunCards(handlers);
    this.#start = new StartLine(handlers.onTurnStart);
    this.courses = new AreaCourses(handlers);
    this.body = el("div", { class: "step" }, [
      this.courses.element,
      el("div", { class: "course-shape" }, [
        el("div", { class: "course-shape__type" }, [this.#shape.element, this.#shapeHint]),
        this.#laps.element,
      ]),
      el("section", {}, [this.#tools.element, this.#toolHint, this.#doublesBack]),
      this.#start.element,
      this.#itinerarySection,
      this.runs.element,
    ]);
    this.#next = button(text.build.next, handlers.onNext, "button--primary");
    this.#drive = button(text.setup.drive, handlers.onDrive, "button--primary");
    this.footer = el("div", { class: "actions" }, [
      el("div", { class: "actions__pair" }, [this.#undo, this.#clear]),
      el("div", { class: "actions__pair" }, [this.#next, this.#drive]),
    ]);
  }

  update(editor: CourseEditor, doublesBackOn: string | undefined): void {
    const { draft, shape, tool, canUndo, isEmpty, rules, plan, markers } = editor;
    const isFree = shape === "free";
    this.#shape.value = shape;
    this.#shapeHint.textContent = text.build.shapes[shape].detail;
    this.#laps.value = draft.laps;
    this.#laps.element.hidden = !draft.isCircuit;
    this.#tools.value = tool;
    for (const name of TOOLS) this.#tools.setEnabled(name, editor.allows(name));
    this.#toolHint.textContent = toolHint(shape, tool);
    this.#undo.disabled = !canUndo;
    this.#clear.disabled = isEmpty;
    this.#itinerarySection.hidden = markers.length + draft.closedEdges.size === 0;
    this.runs.element.hidden = isFree || !isEmpty;
    this.#start.show(editor.start, editor.network);
    this.#next.textContent = isFree ? text.build.nextFree : text.build.next;
    this.#next.classList.toggle("button--primary", !isFree);
    this.#drive.hidden = !isFree;
    this.#drive.disabled = plan.route === undefined;
    this.#stopsOff.hidden = rules !== "direct";
    this.#doublesBack.hidden = doublesBackOn === undefined;
    this.#doublesBack.textContent = fill(text.build.doublesBack, { street: doublesBackOn ?? "" });
    this.#itinerary.replaceChildren(...this.#itineraryRows(editor));
  }

  #itineraryRows({ markers, draft, network }: CourseEditor): HTMLElement[] {
    const nameOf = (edgeId: number) => streetName(network.edges[edgeId]);
    return [
      ...markers.map(({ ref, anchor, isSkipped }) => {
        const label = fill(text.build.remove, { marker: markerName(ref) });
        const item = row(markerIcon(ref), nameOf(anchor.edgeId), label, () => this.#handlers.onRemove(ref));
        item.classList.toggle("is-skipped", isSkipped);
        return item;
      }),
      ...[...draft.closedEdges].map((edgeId) => {
        const street = nameOf(edgeId);
        const label = fill(text.build.reopen, { street });
        return row(signIcon("erase"), fill(text.build.closed, { street }), label, () => this.#handlers.onReopen(edgeId));
      }),
    ];
  }
}

function toolHint(shape: CourseShape, tool: Tool): string {
  if (shape === "free" && tool === "start") return text.build.freeStartHint;
  return shape === "open" && tool === "checkpoint" ? text.build.openCheckpointHint : text.build.toolHints[tool];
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
