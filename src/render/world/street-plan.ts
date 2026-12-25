import type { City } from "../../world/city";
import type { RoadNode } from "../../world/road-network";
import { ChunkGroups, type ChunkLayout } from "./chunk-layout";
import { JunctionShapes } from "./junction-shapes";
import { spansOf, type PathSpan } from "./path-mesher";
import { StreetFrame, type StreetSpan } from "./street-frame";

export class StreetPlan {
  readonly shapes: JunctionShapes;
  readonly #frames: ReadonlyMap<number, StreetFrame>;
  readonly #spans: ChunkGroups<StreetSpan>;
  readonly #junctions: ChunkGroups<RoadNode>;
  readonly #paths: ChunkGroups<PathSpan>;

  constructor({ network, ground, paths }: City, layout: ChunkLayout) {
    const decks = new Map(ground.decks.map((deck) => [deck.edge.id, deck]));
    this.shapes = new JunctionShapes(network);
    this.#frames = new Map(network.edges.map((edge) => [edge.id, new StreetFrame(edge, ground, decks.get(edge.id))]));
    const spans = [...this.#frames.values()].flatMap((frame) => frame.spans());
    this.#spans = new ChunkGroups(layout, spans, ({ frame, from, to }) => frame.edge.line.at((from + to) / 2));
    const junctions = network.nodes.filter(({ edges }) => edges.length > 1);
    this.#junctions = new ChunkGroups(layout, junctions, (node) => node);
    this.#paths = new ChunkGroups(layout, paths.flatMap(spansOf), ({ path, from, to }) => path.line.at((from + to) / 2));
  }

  frameOf(edgeId: number): StreetFrame | undefined {
    return this.#frames.get(edgeId);
  }

  spansAt(key: number): readonly StreetSpan[] {
    return this.#spans.at(key);
  }

  pathsAt(key: number): readonly PathSpan[] {
    return this.#paths.at(key);
  }

  junctionsAt(key: number): readonly RoadNode[] {
    return this.#junctions.at(key);
  }
}
