import { planRoute } from "../../course/planner";
import { racedDraft, rulesOf } from "../../course/race-rules";
import { facingAlong, headingTowards, startPoseOf, type StartPose } from "../../course/start-pose";
import type { Anchor, CourseDraft, Heading, RaceRules, RoutePlan } from "../../course/types";
import type { RoadNetwork } from "../../world/road-network";
import settings from "../../../config/map.json";

export type Tool = "start" | "checkpoint" | "finish" | "erase";
export type CourseShape = "sprint" | "open" | "circuit" | "free";
export type MarkerRef = { kind: "start" } | { kind: "finish" } | { kind: "checkpoint"; index: number };
export type PlacedMarker = { ref: MarkerRef; anchor: Anchor; isSkipped: boolean };

export function emptyDraft(): CourseDraft {
  return { isCircuit: false, isOpen: false, usesStops: true, laps: settings.defaults.laps, stops: [], closedEdges: new Set() };
}

export class CourseEditor {
  readonly network: RoadNetwork;
  readonly #onChange: () => void;
  readonly #history: CourseDraft[] = [];
  #draft: CourseDraft;
  #plan: RoutePlan;
  #tool: Tool;

  constructor(network: RoadNetwork, draft: CourseDraft, onChange: () => void) {
    this.network = network;
    this.#onChange = onChange;
    this.#draft = draft;
    this.#plan = planRoute(network, this.raced);
    this.#tool = this.#nextTool();
  }

  get draft(): CourseDraft {
    if (this.#draft.isFree) return { ...this.#draft, finish: undefined, stops: [] };
    return this.#draft.isCircuit ? { ...this.#draft, finish: undefined } : this.#draft;
  }

  get raced(): CourseDraft {
    return racedDraft(this.draft);
  }

  get rules(): RaceRules {
    return rulesOf(this.#draft);
  }

  get plan(): RoutePlan {
    return this.#plan;
  }

  get start(): StartPose | undefined {
    const { route } = this.#plan;
    return route && startPoseOf(this.network, this.#draft, route);
  }

  get shape(): CourseShape {
    if (this.#draft.isFree) return "free";
    if (this.#draft.isCircuit) return "circuit";
    return this.#draft.isOpen ? "open" : "sprint";
  }

  get tool(): Tool {
    return this.#tool;
  }

  get canUndo(): boolean {
    return this.#history.length > 0;
  }

  get isEmpty(): boolean {
    const { start, finish, stops, closedEdges } = this.#draft;
    return !start && !finish && stops.length === 0 && closedEdges.size === 0;
  }

  get markers(): PlacedMarker[] {
    const { start, finish, stops } = this.draft;
    const isSkipped = this.rules === "direct";
    return [
      ...(start ? [{ ref: { kind: "start" } as const, anchor: start, isSkipped: false }] : []),
      ...stops.map((anchor, index) => ({ ref: { kind: "checkpoint", index } as const, anchor, isSkipped })),
      ...(finish ? [{ ref: { kind: "finish" } as const, anchor: finish, isSkipped: false }] : []),
    ];
  }

  allows(tool: Tool): boolean {
    const { isFree, isCircuit } = this.#draft;
    if (isFree) return tool === "start" || tool === "erase";
    return tool !== "finish" || !isCircuit;
  }

  pickTool(tool: Tool): void {
    if (!this.allows(tool)) return;
    this.#tool = tool;
    this.#onChange();
  }

  place(anchor: Anchor, onRouteWithin: number): void {
    if (this.#tool === "start") this.#change({ start: anchor, startHeading: undefined });
    if (this.#tool === "finish") this.#change({ finish: anchor });
    if (this.#tool === "checkpoint") return this.#addStop(anchor, onRouteWithin);
    this.pickTool(this.#nextTool());
  }

  toggleClosure(edgeId: number): void {
    const closedEdges = new Set(this.#draft.closedEdges);
    if (!closedEdges.delete(edgeId)) closedEdges.add(edgeId);
    this.#change({ closedEdges });
  }

  remove(ref: MarkerRef): void {
    if (ref.kind === "checkpoint") this.#change({ stops: this.#draft.stops.toSpliced(ref.index, 1) });
    else if (ref.kind === "start") this.#change({ start: undefined, startHeading: undefined });
    else this.#change({ [ref.kind]: undefined });
  }

  beginMove(): void {
    this.#remember();
  }

  move(ref: MarkerRef, anchor: Anchor): void {
    if (ref.kind === "checkpoint") this.#apply({ stops: this.#draft.stops.with(ref.index, anchor) });
    else if (ref.kind === "start") this.#apply({ start: anchor, startHeading: this.#headingKeptAt(anchor) });
    else this.#apply({ [ref.kind]: anchor });
  }

  turnStart(): void {
    const pose = this.start;
    if (!pose) return;
    const start = this.#draft.start ?? { x: pose.x, z: pose.z, edgeId: pose.edgeId, s: this.network.edges[pose.edgeId].line.nearest(pose).s };
    const wanted: Heading = pose.heading === 1 ? -1 : 1;
    const usual = { ...this.#draft, start, startHeading: undefined };
    const { route } = planRoute(this.network, racedDraft(usual));
    const isUsual = route !== undefined && startPoseOf(this.network, usual, route).heading === wanted;
    this.#change({ start, startHeading: isUsual ? undefined : wanted });
  }

  setShape(shape: CourseShape): void {
    if (shape === this.shape) return;
    const isFree = shape === "free";
    this.#change({ isCircuit: shape === "circuit", isOpen: isFree || shape === "open", isFree });
    if (this.#tool !== "erase") this.pickTool(this.#nextTool());
  }

  setUsesStops(usesStops: boolean): void {
    if (usesStops !== this.#draft.usesStops) this.#change({ usesStops });
  }

  setLaps(laps: number): void {
    this.#change({ laps });
  }

  clear(): void {
    this.#change({ start: undefined, startHeading: undefined, finish: undefined, stops: [], closedEdges: new Set() });
    this.pickTool(this.#nextTool());
  }

  undo(): void {
    const previous = this.#history.pop();
    if (!previous) return;
    this.#show(previous);
    if (this.#tool !== "erase") this.pickTool(this.#nextTool());
  }

  #headingKeptAt({ edgeId, s }: Anchor): Heading | undefined {
    const { start, startHeading } = this.#draft;
    if (!start || !startHeading) return undefined;
    const { edges } = this.network;
    return headingTowards(edges[edgeId].line.at(s), facingAlong(edges[start.edgeId].line.at(start.s), startHeading));
  }

  #nextTool(): Tool {
    const { start, finish, isCircuit, isFree } = this.#draft;
    if (!start || isFree) return "start";
    return isCircuit || finish ? "checkpoint" : "finish";
  }

  #addStop(anchor: Anchor, onRouteWithin: number): void {
    this.#remember();
    if (!this.#draft.usesStops) this.#apply({ usesStops: true });
    this.#apply({ stops: this.#draft.stops.toSpliced(this.#stopIndexFor(anchor, onRouteWithin), 0, anchor) });
  }

  #stopIndexFor(anchor: Anchor, onRouteWithin: number): number {
    const { stops } = this.#draft;
    const line = this.#plan.route?.line;
    const hit = line?.nearest(anchor);
    if (!line || !hit || hit.distance > onRouteWithin) return stops.length;
    const next = stops.findIndex((stop) => line.nearest(stop).s > hit.s);
    return next === -1 ? stops.length : next;
  }

  #change(changes: Partial<CourseDraft>): void {
    this.#remember();
    this.#apply(changes);
  }

  #remember(): void {
    this.#history.push(this.#draft);
    if (this.#history.length > settings.undoLimit) this.#history.shift();
  }

  #apply(changes: Partial<CourseDraft>): void {
    this.#show({ ...this.#draft, ...changes });
  }

  #show(draft: CourseDraft): void {
    this.#draft = draft;
    this.#plan = planRoute(this.network, this.raced);
    this.#onChange();
  }
}
