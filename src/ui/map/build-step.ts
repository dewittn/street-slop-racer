import text from "../../../config/text/map.json";
import type { StartPose } from "../../course/start-pose";
import type { GameId } from "../../course/types";
import { el, fill } from "../dom";
import { ChoiceGroup } from "./choice-group";
import type { CourseEditor, CourseShape, MarkerRef, Tool } from "./course-editor";
import { markerIcon, markerName } from "./course-markers";
import { countOf } from "./format";
import { gameSign } from "./game-signs";
import { GAME_IDS, GAMES, type Game } from "./games";
import type { Step } from "./guide-panel";
import { PickRow } from "./pick-row";
import { signIcon } from "./sign-shapes";
import { describeStart, turnButton } from "./start-line";
import { streetName } from "./street-names";

export type BuildHandlers = {
  onGame: (gameId: GameId) => void;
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
export type BuildView = {
  gameId: GameId;
  editor: CourseEditor;
  start: StartPose | undefined;
  doublesBackOn?: string;
  areaName?: string;
  courseCount: number;
};
type RowAction = { label: string; run: () => void };
type ItineraryRow = { icon: SVGElement; label: string; note?: string; action?: RowAction; extra?: HTMLElement };

const SHAPES: readonly CourseShape[] = ["sprint", "open", "circuit"];
const TOOLS: readonly Tool[] = ["start", "checkpoint", "finish", "erase"];
const CHECKPOINT_SAMPLE = "1";

export class BuildStep implements Step {
  readonly courses: PickRow;
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #handlers: BuildHandlers;
  readonly #games: ChoiceGroup<GameId>;
  readonly #shape: ChoiceGroup<CourseShape>;
  readonly #shapeSection: HTMLElement;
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
    this.#games = gameChoice(handlers.onGame);
    this.courses = new PickRow(text.build.coursesLabel, handlers.onOpenCourses);
    this.#shape = new ChoiceGroup<CourseShape>({
      legend: text.build.shapeLabel,
      name: "course-shape",
      choices: SHAPES.map((value) => ({ value, label: text.build.shapes[value].label, title: text.build.shapes[value].detail })),
      onPick: handlers.onShape,
      class: "choices--row",
    });
    this.#shapeSection = el("section", { class: "course-shape" }, [this.#shape.element, this.#shapeHint]);
    this.#tools = toolChoice(handlers.onTool);
    this.#undo = button(text.build.undo, handlers.onUndo, "button--small button--quiet");
    this.#clear = button(text.build.clear, handlers.onClear, "button--small button--quiet");
    this.#turn = turnButton(handlers.onTurnStart);
    this.#itinerarySection = el("section", {}, [el("h2", { class: "field-label", text: text.build.itinerary }), this.#stopsOff, this.#itinerary]);
    this.body = el("div", { class: "step step--build" }, [
      this.#games.element,
      this.courses.element,
      this.#shapeSection,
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

  update({ gameId, editor, start, doublesBackOn, areaName, courseCount }: BuildView): void {
    const { shape, tool, canUndo, isEmpty, rules, plan } = editor;
    const { startsOn } = GAMES[gameId];
    const isRace = startsOn === "course";
    const count = areaName ? text.build.countIn : text.build.countHere;
    this.#games.value = gameId;
    this.courses.element.hidden = !isRace || courseCount === 0;
    this.#shapeSection.hidden = !isRace;
    this.courses.show({ name: fill(countOf(courseCount, count), { area: areaName ?? "" }), note: text.build.coursesNote });
    this.#shape.value = shape;
    this.#shapeHint.textContent = text.build.shapes[shape].detail;
    this.#tools.value = tool;
    this.#tools.offer((name) => isRace || editor.allows(name));
    for (const name of TOOLS) this.#tools.setEnabled(name, editor.allows(name));
    this.#toolHint.textContent = toolHint(startsOn, shape, tool);
    this.#undo.disabled = !canUndo;
    this.#clear.disabled = isEmpty;
    this.#next.textContent = isRace ? text.build.useCourse : start ? text.build.useStart : text.build.startAnywhere;
    this.#next.disabled = isRace && !plan.route;
    this.#stopsOff.hidden = rules !== "direct";
    this.#doublesBack.hidden = doublesBackOn === undefined;
    this.#doublesBack.textContent = fill(text.build.doublesBack, { street: doublesBackOn ?? "" });
    const isTurning = document.activeElement === this.#turn;
    const rows = this.#itineraryRows(editor, start);
    if (!isRace && !editor.draft.start) rows.unshift(this.#usualStart(editor, start));
    this.#itinerarySection.hidden = rows.length === 0;
    this.#itinerary.replaceChildren(...rows);
    if (isTurning) this.#turn.focus();
  }

  #headingOf(start: StartPose, { network }: CourseEditor): Pick<ItineraryRow, "note" | "extra"> {
    return { note: describeStart(text.build.heading, start, network), extra: this.#turn };
  }

  #usualStart(editor: CourseEditor, start: StartPose | undefined): HTMLElement {
    const { name, detail } = text.build.anyCorner;
    const place = start ? { label: streetName(editor.network.edges[start.edgeId]), ...this.#headingOf(start, editor) } : { label: name, note: detail };
    return itineraryRow({ icon: markerIcon({ kind: "start" }), ...place });
  }

  #itineraryRows(editor: CourseEditor, start: StartPose | undefined): HTMLElement[] {
    const { markers, draft, network } = editor;
    const nameOf = (edgeId: number) => streetName(network.edges[edgeId]);
    return [
      ...markers.map(({ ref, anchor, isSkipped }) => {
        const item = itineraryRow({
          icon: markerIcon(ref),
          label: nameOf(anchor.edgeId),
          action: { label: fill(text.build.remove, { marker: markerName(ref) }), run: () => this.#handlers.onRemove(ref) },
          ...(ref.kind === "start" && start ? this.#headingOf(start, editor) : {}),
        });
        item.classList.toggle("is-skipped", isSkipped);
        return item;
      }),
      ...[...draft.closedEdges].map((edgeId) => {
        const street = nameOf(edgeId);
        return itineraryRow({
          icon: signIcon("erase"),
          label: fill(text.build.closed, { street }),
          action: { label: fill(text.build.reopen, { street }), run: () => this.#handlers.onReopen(edgeId) },
        });
      }),
    ];
  }
}

function toolHint(startsOn: Game["startsOn"], shape: CourseShape, tool: Tool): string {
  if (shape === "free" && tool === "start") return startsOn === "any-corner" ? text.build.cornerStartHint : text.build.freeStartHint;
  return shape === "open" && tool === "checkpoint" ? text.build.openCheckpointHint : text.build.toolHints[tool];
}

function gameChoice(onPick: (gameId: GameId) => void): ChoiceGroup<GameId> {
  const choices = GAME_IDS.map((value) => ({ value, label: GAMES[value].name, icon: gameSign(value), title: GAMES[value].pitch }));
  return new ChoiceGroup({ legend: text.build.gameLabel, name: "game", choices, onPick, class: "choices--tools choices--games" });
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

function itineraryRow({ icon, label, note, action, extra }: ItineraryRow): HTMLElement {
  return el("li", { class: "itinerary__row" }, [
    icon,
    el("span", { class: "itinerary__street", text: label }, note ? [el("span", { class: "itinerary__note", text: note })] : []),
    ...(extra ? [extra] : []),
    ...(action ? [removeButton(action)] : []),
  ]);
}

function removeButton({ label, run }: RowAction): HTMLButtonElement {
  return el("button", {
    class: "itinerary__remove",
    text: "×",
    attributes: { type: "button", "aria-label": label, title: label },
    on: { click: run },
  });
}

function button(label: string, onClick: () => void, className: string): HTMLButtonElement {
  return el("button", { class: `button ${className}`, text: label, attributes: { type: "button" }, on: { click: onClick } });
}
