import type { Tool } from "./course-editor";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const BOARD_STRIPES = [2, 14, 26];

type Attributes = Record<string, string | number>;

export function shape(tag: string, attributes: Attributes, children: Node[] = []): SVGElement {
  const element = document.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  element.append(...children);
  return element;
}

function lettering(label: string, className: string, size: number): SVGElement {
  const element = shape("text", { x: 20, y: 20, "font-size": size, class: className });
  element.textContent = label;
  return element;
}

function board(top: number): SVGElement[] {
  const stripe = (x: number) => `${x + 6},${top} ${x + 12},${top} ${x + 6},${top + 9} ${x},${top + 9}`;
  return [
    shape("rect", { x: 2, y: top, width: 36, height: 9, class: "sign__closure" }),
    ...BOARD_STRIPES.map((x) => shape("polygon", { points: stripe(x), class: "sign__stripe" })),
  ];
}

export const PLATES = {
  warning: () => [
    shape("polygon", { points: "20,2 38,20 20,38 2,20", class: "sign__warning" }),
    shape("polygon", { points: "20,5.5 34.5,20 20,34.5 5.5,20", class: "sign__border sign__border--dark" }),
  ],
  stop: () => [
    shape("polygon", { points: "13,2 27,2 38,13 38,27 27,38 13,38 2,27 2,13", class: "sign__stop" }),
    shape("polygon", { points: "14,4.6 26,4.6 35.4,14 35.4,26 26,35.4 14,35.4 4.6,26 4.6,14", class: "sign__border" }),
  ],
};

const FACES: Record<Tool, (label: string) => SVGElement[]> = {
  start: (label) => [
    shape("rect", { x: 1, y: 6, width: 38, height: 28, rx: 5, class: "sign__guide" }),
    shape("rect", { x: 3.5, y: 8.5, width: 33, height: 23, rx: 3, class: "sign__border" }),
    lettering(label, "sign__text", 17),
  ],
  checkpoint: (label) => [...PLATES.warning(), lettering(label, "sign__text sign__text--dark", label.length > 1 ? 14 : 18)],
  finish: (label) => [...PLATES.stop(), lettering(label, "sign__text", 13)],
  erase: () => [
    shape("rect", { x: 8, y: 6, width: 3, height: 30, class: "sign__leg" }),
    shape("rect", { x: 29, y: 6, width: 3, height: 30, class: "sign__leg" }),
    ...board(8),
    ...board(21),
  ],
};

export function signIcon(kind: Tool, label = ""): SVGElement {
  return signFrom(FACES[kind](label));
}

export function signFrom(face: SVGElement[]): SVGElement {
  return shape("svg", { viewBox: "0 0 40 40", class: "sign", "aria-hidden": "true" }, face);
}

export function carIcon(paint: string, hasSiren = false): SVGElement {
  return shape("svg", { viewBox: "0 0 64 32", class: "car-icon", "aria-hidden": "true" }, [
    ...[12, 44].flatMap((x) => [2, 26].map((y) => shape("rect", { x, y, width: 10, height: 4, rx: 1.5, class: "car-icon__tyre" }))),
    shape("rect", { x: 2, y: 4, width: 60, height: 24, rx: 8, fill: paint }),
    ...(hasSiren ? sirenMarks() : []),
    shape("path", { d: "M40 7 Q47 16 40 25 L34 23 V9 Z", class: "car-icon__glass" }),
    shape("path", { d: "M13 8 Q10 16 13 24 L18 22 V10 Z", class: "car-icon__glass" }),
    shape("rect", { x: 58, y: 7, width: 3, height: 5, rx: 1.5, class: "car-icon__light" }),
    shape("rect", { x: 58, y: 20, width: 3, height: 5, rx: 1.5, class: "car-icon__light" }),
  ]);
}

export function headingArrow(): SVGElement {
  return shape("svg", { viewBox: "0 0 20 32", class: "heading-arrow", "aria-hidden": "true" }, [shape("path", { d: "M3 4 L17 16 L3 28 Z" })]);
}

export function chevron(): SVGElement {
  return shape("svg", { viewBox: "0 0 12 20", class: "chevron", "aria-hidden": "true" }, [shape("path", { d: "M2 2l8 8-8 8" })]);
}

export function slidersIcon(): SVGElement {
  return shape("svg", { viewBox: "0 0 24 24", class: "map-button__icon", "aria-hidden": "true" }, [
    shape("path", { d: "M4 7h9m5 0h2M4 17h2m5 0h9" }),
    shape("circle", { cx: 15.5, cy: 7, r: 2.5 }),
    shape("circle", { cx: 8.5, cy: 17, r: 2.5 }),
  ]);
}

export function filmIcon(): SVGElement {
  return shape("svg", { viewBox: "0 0 24 24", class: "map-button__icon", "aria-hidden": "true" }, [
    shape("rect", { x: 3, y: 5, width: 18, height: 14, rx: 2 }),
    shape("path", { d: "M10 9v6l5-3Z" }),
  ]);
}

function sirenMarks(): SVGElement[] {
  return [
    shape("rect", { x: 17, y: 4, width: 21, height: 24, class: "car-icon__doors" }),
    shape("rect", { x: 24, y: 7, width: 5, height: 9, class: "car-icon__red-beacon" }),
    shape("rect", { x: 24, y: 16, width: 5, height: 9, class: "car-icon__blue-beacon" }),
  ];
}
