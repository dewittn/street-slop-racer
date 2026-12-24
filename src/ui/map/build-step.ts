import text from "../../../config/text/map.json";
import { el, fill } from "../dom";
import { ChoiceGroup } from "./choice-group";
import type { CourseEditor, CourseShape, MarkerRef, Tool } from "./course-editor";
import { markerIcon, markerName } from "./course-markers";
import { countOf } from "./format";
import type { Step } from "./guide-panel";
import { PickRow } from "./pick-row";
import { signIcon } from "./sign-shapes";
import { describeStart, turnButton } from "./start-line";
import { streetName } from "./street-names";

export type BuildHandlers = {
  onOpenCourses: () => void;
  onShape: (shape: CourseShape) => void;
  onTool: (tool: Tool) => void;
  onUndo: () => void;
  onClear: () => void;
  onRemove: (ref: MarkerRef) => void;
  onReopen: (edgeId: number) => void;
  onTurnStart: () => void;
  onNext: () => void;
};
export type BuildView = { editor: CourseEditor; doublesBackOn?: string; areaName?: string; courseCount: number };
type ItineraryRow = { icon: SVGElement; label: string; note?: string; actionLabel: string; onAction: () => void; extra?: HTMLElement };

const SHAPES: readonly CourseShape[] = ["sprint", "open", "circuit"];
const TOOLS: readonly Tool[] = ["start", "checkpoint", "finish", "erase"];
const CHECKPOINT_SAMPLE = "1";

export class BuildStep implements Step {
  readonly courses: PickRow;
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #handlers: BuildHandlers;
  readonly #shape: ChoiceGroup<CourseShape>;
  readonly #shapeHint = el("p", { class: "hint", attributes: { role: "status" } });
  readonly #tools: ChoiceGroup<Tool>;
  readonly #toolHint = el("p", { class: "hint tool-hint" });
  readonly #doublesBack = el("p", { class: "doubles-back", attributes: { role: "status" } });
  readonly #turn: HTMLButtonElement;
  readonly #itinerary = el("ol", { class: "itinerary" });
  readonly #stopsOff = el("p", { class: "hint", text: text.build.checkpointsOff, attributes: { role: "status" } });
  readonly #itinerarySection: HTMLElement;
  readonly #undo: HTMLButtonElement;
  readonly #clear: HTMLButtonElement;
  readonly #next: HTMLButtonElement;

  constructor(handlers: BuildHandlers) {
    this.#handlers = handlers;
    this.courses = new PickRow(text.build.coursesLabel, handlers.onOpenCourses);
    this.#shape = new ChoiceGroup<CourseShape>({
      legend: text.build.shapeLabel,
      name: "course-shape",
      choices: SHAPES.map((value) => ({ value, label: text.build.shapes[value].label, title: text.build.shapes[value].detail })),
      onPick: handlers.onShape,
      class: "choices--row",
    });
    this.#tools = toolChoice(handlers.onTool);
    this.#undo = button(text.build.undo, handlers.onUndo, "button--small button--quiet");
    this.#clear = button(text.build.clear, handlers.onClear, "button--small button--quiet");
    this.#turn = turnButton(handlers.onTurnStart);
    this.#itinerarySection = el("section", {}, [el("h2", { class: "field-label", text: text.build.itinerary }), this.#stopsOff, this.#itinerary]);
    this.body = el("div", { class: "step step--build" }, [
      this.courses.element,
      el("section", { class: "course-shape" }, [this.#shape.element, this.#shapeHint]),
      el("section", { class: "tools" }, [
        this.#tools.element,
        el("div", { class: "tools__edit" }, [this.#undo, this.#clear]),
        this.#toolHint,
        this.#doublesBack,
      ]),
      this.#itinerarySection,
    ]);
    this.#next = button(text.build.useCourse, handlers.onNext, "button--primary");
    this.footer = el("div", { class: "actions" }, [this.#next]);
  }

  update({ editor, doublesBackOn, areaName, courseCount }: BuildView): void {
    const { draft, shape, tool, canUndo, isEmpty, rules, plan, markers } = editor;
    const count = areaName ? text.build.countIn : text.build.countHere;
    this.courses.element.hidden = courseCount === 0;
    this.courses.show({ name: fill(countOf(courseCount, count), { area: areaName ?? "" }), note: text.build.coursesNote });
    this.#shape.value = shape;
    this.#shapeHint.textContent = text.build.shapes[shape].detail;
    this.#tools.value = tool;
    for (const name of TOOLS) this.#tools.setEnabled(name, editor.allows(name));
    this.#toolHint.textContent = toolHint(shape, tool);
    this.#undo.disabled = !canUndo;
    this.#clear.disabled = isEmpty;
    this.#itinerarySection.hidden = markers.length + draft.closedEdges.size === 0;
    this.#next.textContent = plan.route ? text.build.useCourse : text.build.noCourse;
    this.#stopsOff.hidden = rules !== "direct";
    this.#doublesBack.hidden = doublesBackOn === undefined;
    this.#doublesBack.textContent = fill(text.build.doublesBack, { street: doublesBackOn ?? "" });
    const isTurning = document.activeElement === this.#turn;
    this.#itinerary.replaceChildren(...this.#itineraryRows(editor));
    if (isTurning) this.#turn.focus();
  }

  #itineraryRows({ markers, draft, network, start }: CourseEditor): HTMLElement[] {
    const nameOf = (edgeId: number) => streetName(network.edges[edgeId]);
    const heading = start && { note: describeStart(text.build.heading, start, network), extra: this.#turn };
    return [
      ...markers.map(({ ref, anchor, isSkipped }) => {
        const item = itineraryRow({
          icon: markerIcon(ref),
          label: nameOf(anchor.edgeId),
          actionLabel: fill(text.build.remove, { marker: markerName(ref) }),
          onAction: () => this.#handlers.onRemove(ref),
          ...(ref.kind === "start" ? heading : {}),
        });
        item.classList.toggle("is-skipped", isSkipped);
        return item;
      }),
      ...[...draft.closedEdges].map((edgeId) => {
        const street = nameOf(edgeId);
        return itineraryRow({
          icon: signIcon("erase"),
          label: fill(text.build.closed, { street }),
          actionLabel: fill(text.build.reopen, { street }),
          onAction: () => this.#handlers.onReopen(edgeId),
        });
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

function itineraryRow({ icon, label, note, actionLabel, onAction, extra }: ItineraryRow): HTMLElement {
  return el("li", { class: "itinerary__row" }, [
    icon,
    el("span", { class: "itinerary__street", text: label }, note ? [el("span", { class: "itinerary__note", text: note })] : []),
    ...(extra ? [extra] : []),
    el("button", {
      class: "itinerary__remove",
      text: "×",
      attributes: { type: "button", "aria-label": actionLabel, title: actionLabel },
      on: { click: onAction },
    }),
  ]);
}

function button(label: string, onClick: () => void, className: string): HTMLButtonElement {
  return el("button", { class: `button ${className}`, text: label, attributes: { type: "button" }, on: { click: onClick } });
}
