import { joinRings, openRing, type Polygon } from "../geo/polygon";
import type { LatLon, Point, Projection } from "../geo/projection";
import type { SurveySource } from "./survey-sources";

export type Tags = Record<string, string>;
export type OsmNode = LatLon & { type: "node"; id: number; tags?: Tags };
export type OsmWay = { type: "way"; id: number; nodes: number[]; geometry: LatLon[]; tags?: Tags };
export type OsmMember = { type: string; role: string; geometry?: LatLon[] };
export type OsmRelation = { type: "relation"; id: number; members: OsmMember[]; tags?: Tags };
export type OsmElement = OsmNode | OsmWay | OsmRelation;
export type OsmData = { elements: OsmElement[]; hasSurroundings?: boolean; surveyed?: SurveySource[] };

const MIN_RING_POINTS = 3;

export function polygonsOf(element: OsmWay | OsmRelation, projection: Projection): Polygon[] {
  const project = (geometry: LatLon[]): Point[] => geometry.map((position) => projection.toLocal(position));
  if (element.type === "way") {
    const ring = openRing(project(element.geometry));
    return ring.length >= MIN_RING_POINTS ? [{ ring, holes: [] }] : [];
  }

  const piecesWithRole = (role: string): Point[][] =>
    element.members.flatMap((member) => (member.role === role && member.geometry ? [project(member.geometry)] : []));
  const holes = joinRings(piecesWithRole("inner"));
  const outers = joinRings(piecesWithRole("outer"));
  return outers.map((ring) => ({ ring, holes: outers.length === 1 ? holes : [] }));
}

export function parseMetres(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const value = Number.parseFloat(text);
  if (!Number.isFinite(value) || value < 0) return undefined;
  const isFeet = /ft|'/.test(text);
  return isFeet ? value * 0.3048 : value;
}

export function parseCount(text: string | undefined): number | undefined {
  const value = Number.parseInt(text ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}
