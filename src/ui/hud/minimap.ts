import look from "../../../config/minimap.json";
import type { Route } from "../../course/types";
import type { Point } from "../../geo/projection";
import type { Racer, RaceView } from "../../sim/types";
import type { Trip } from "../../navigation/trip";
import type { StreetGuide } from "../../sim/street-guide";
import type { City } from "../../world/city";
import { el } from "../dom";
import { drawArrow } from "./map-arrow";
import { drawMarkers, gateMarkers, pastTheRim, targetMarker, type GateMarker, type MapFrame } from "./map-gates";
import { disc, MapSheet, stroke } from "./map-sheet";
import { readPalette } from "./map-palette";
import { drawSigns, layOutSigns, signFont } from "./map-signs";

const { size: SIZE, overhang, playerY, range, marks } = look;
const WIDTH = overhang.left + SIZE + overhang.right;
const ARROW = 10;
const WAY_REACH = 3;
const NEXT_GATE = { radius: 12, width: 4 };

export class Minimap {
  readonly #canvas = el("canvas", { class: "hud-minimap", attributes: { "aria-hidden": "true" } });
  readonly element = el("div", { class: "hud-corner hud-map" }, [this.#canvas]);
  readonly #context: CanvasRenderingContext2D;
  readonly #palette = readPalette();
  readonly #route: Route;
  readonly #guide: StreetGuide;
  readonly #trip: Trip;
  readonly #sheet: MapSheet;
  readonly #ratio = Math.min(2, window.devicePixelRatio || 1);
  #rangeM = range.nearM;

  constructor(city: City, route: Route, closedEdges: ReadonlySet<number>, guide: StreetGuide, trip: Trip) {
    this.#route = route;
    this.#guide = guide;
    this.#trip = trip;
    this.#sheet = new MapSheet(city.roads, route, closedEdges, this.#palette, this.#ratio);
    this.#canvas.width = WIDTH * this.#ratio;
    this.#canvas.height = SIZE * this.#ratio;
    this.#canvas.style.left = `${(-overhang.left / SIZE) * 100}%`;
    this.#canvas.style.width = `${(WIDTH / SIZE) * 100}%`;
    this.#context = this.#canvas.getContext("2d")!;
  }

  draw({ player, racers, traffic }: RaceView, dt: number, ghost?: Point): void {
    const { vehicle, nextGate } = player;
    this.#rangeM = easeRange(this.#rangeM, Math.hypot(vehicle.vx, vehicle.vz), dt);
    const reachM = 2 * this.#rangeM * playerY;
    const frame = this.#frame();
    const context = this.#context;
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.save();
    this.#openMap(frame, vehicle);
    const { image, left, top, sideM } = this.#sheet.around(vehicle, frame.scale, reachM);
    context.drawImage(image, left, top, sideM, sideM);
    const unit = frame.ratio / frame.scale;
    if (!this.#route.isOpen) this.#ringGate(nextGate, unit);
    if (this.#route.isFree) this.#drawWay(reachM, unit);
    this.#drawTraffic(traffic, unit);
    if (ghost) this.#drawGhost(ghost, unit);
    for (const racer of racers) if (!racer.isPlayer) this.#drawRival(racer, unit);
    context.restore();
    if (this.#route.isFree) this.#drawFarFriends(racers, vehicle, frame);
    drawArrow(context, { ...frame.anchor, heading: 0 }, { size: ARROW * frame.ratio, rimWidth: 2 * frame.ratio, fill: this.#palette.mark, rim: this.#palette.ground });
    const { gates, isOpen, isRush } = this.#route;
    const known = isRush ? gates.slice(0, nextGate + 1) : gates;
    const { destination } = this.#trip;
    const goal = destination ? [targetMarker(destination, vehicle, frame)] : [];
    const markers = isOpen ? [...gateMarkers(known, nextGate, vehicle, frame), ...goal] : [];
    this.#drawSigns(vehicle, frame, markers);
    drawMarkers(context, markers, { plain: this.#palette.mark, target: this.#palette.route, ink: this.#palette.ground });
  }

  #frame(): MapFrame {
    const ratio = this.#ratio;
    const middle = (overhang.left + SIZE / 2) * ratio;
    return {
      centre: { x: middle, z: (SIZE / 2) * ratio },
      anchor: { x: middle, z: SIZE * playerY * ratio },
      radius: (SIZE / 2) * ratio,
      scale: (SIZE * ratio) / (2 * this.#rangeM),
      ratio,
    };
  }

  #openMap({ centre, anchor, radius, scale }: MapFrame, { x, z, heading }: Point & { heading: number }): void {
    const context = this.#context;
    context.beginPath();
    context.arc(centre.x, centre.z, radius, 0, Math.PI * 2);
    context.fillStyle = this.#palette.ground;
    context.globalAlpha = 0.72;
    context.fill();
    context.globalAlpha = 1;
    context.clip();
    context.translate(anchor.x, anchor.z);
    context.rotate(-heading);
    context.scale(scale, scale);
    context.translate(-x, -z);
  }

  #drawSigns(player: Point & { heading: number }, frame: MapFrame, markers: readonly GateMarker[]): void {
    const context = this.#context;
    const measure = (text: string, fontPx: number) => {
      context.font = signFont(fontPx);
      return context.measureText(text).width;
    };
    const signs = layOutSigns(this.#guide.ahead, { player, frame, markers, canvasWidth: this.#canvas.width - frame.ratio * 2, measure });
    const { sign: plate, next, mark: ink, route: wanted, ground: wantedInk } = this.#palette;
    drawSigns(context, signs, { plate, next, ink, wanted, wantedInk }, frame.ratio);
  }

  #ringGate(index: number, unit: number): void {
    const gate = this.#route.gates[index];
    if (!gate) return;
    const context = this.#context;
    context.strokeStyle = this.#palette.next;
    context.lineWidth = NEXT_GATE.width * unit;
    context.beginPath();
    context.arc(gate.x, gate.z, NEXT_GATE.radius * unit, 0, Math.PI * 2);
    context.stroke();
  }

  #drawWay(reachM: number, unit: number): void {
    const context = this.#context;
    context.strokeStyle = this.#palette.route;
    context.lineJoin = "round";
    stroke(context, this.#trip.wayAhead(reachM * WAY_REACH), marks.route * unit);
  }

  #drawRival({ vehicle, paint }: Racer, unit: number): void {
    this.#dot(vehicle, (marks.rival + marks.rivalRim) * unit, this.#palette.mark);
    this.#dot(vehicle, marks.rival * unit, paint);
  }

  #drawFarFriends(racers: readonly Racer[], player: Point & { heading: number }, frame: MapFrame): void {
    const others = racers.filter(({ isPlayer }) => !isPlayer);
    const radius = (marks.rival + marks.rivalRim) * frame.ratio;
    for (const { at, paint } of pastTheRim(others, player, frame, radius)) {
      this.#dot(at, radius, this.#palette.mark);
      this.#dot(at, marks.rival * frame.ratio, paint);
    }
  }

  #drawGhost(at: Point, unit: number): void {
    const context = this.#context;
    context.strokeStyle = this.#palette.ghost;
    context.lineWidth = marks.ghostRim * unit;
    context.beginPath();
    context.arc(at.x, at.z, marks.ghost * unit, 0, Math.PI * 2);
    context.stroke();
  }

  #drawTraffic(cars: readonly Point[], unit: number): void {
    const context = this.#context;
    const radius = unit * Math.max(marks.crowdedTraffic, marks.traffic * Math.min(1, marks.crowdFrom / cars.length));
    context.fillStyle = this.#palette.traffic;
    context.beginPath();
    for (const { x, z } of cars) {
      context.moveTo(x + radius, z);
      context.arc(x, z, radius, 0, Math.PI * 2);
    }
    context.fill();
  }

  #dot(at: Point, radius: number, colour: string): void {
    this.#context.fillStyle = colour;
    disc(this.#context, at, radius);
  }
}

export function easeRange(shown: number, speed: number, dt: number): number {
  const wanted = range.nearM + (range.farM - range.nearM) * Math.min(1, speed / range.farSpeed);
  return shown + (wanted - shown) * (1 - Math.exp(-range.easePerSecond * Math.max(0, dt)));
}
