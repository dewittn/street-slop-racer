import type { GameId } from "../../course/types";
import { PLATES, shape, signFrom } from "./sign-shapes";

const CHECKS = Array.from({ length: 8 }, (_, i) => i * 2);
const CHECK_COLUMNS = 5;
const CHECK_SIZE = 6;
const CRASH = "20,8 22.6,14 28.5,11.5 26,17.4 32,20 26,22.6 28.5,28.5 22.6,26 20,32 17.4,26 11.5,28.5 14,22.6 8,20 14,17.4 11.5,11.5 17.4,14";

function check(i: number): SVGElement {
  const x = 5 + (i % CHECK_COLUMNS) * CHECK_SIZE;
  const y = 11 + Math.floor(i / CHECK_COLUMNS) * CHECK_SIZE;
  return shape("rect", { x, y, width: CHECK_SIZE, height: CHECK_SIZE, class: "sign__mark" });
}

const FACES: Record<GameId, () => SVGElement[]> = {
  race: () => [
    shape("rect", { x: 1, y: 7, width: 38, height: 26, rx: 4, class: "sign__plate" }),
    ...CHECKS.map(check),
    shape("rect", { x: 3, y: 9, width: 34, height: 22, rx: 2.5, class: "sign__border sign__border--dark" }),
  ],
  rush: () => [
    ...PLATES.warning(),
    shape("path", { d: "M15 28V20q0-3 3-3h6", class: "sign__way sign__way--dark" }),
    shape("path", { d: "M23 11l7 6-7 6z", class: "sign__mark" }),
  ],
  derby: () => [...PLATES.stop(), shape("polygon", { points: CRASH, class: "sign__plate" })],
  free: () => [
    shape("path", { d: "M20 2C26 6 32 6 36 4q4 10 1 20-4 10-17 14Q7 34 3 24 0 14 4 4q8 2 16-2z", class: "sign__guide" }),
    shape("path", { d: "M20 5.4C26 8.6 31 8.8 34.3 7.5q2.5 8-.2 15.6Q30.5 31 20 34.8 9.5 31 5.9 23.1 3.2 15.5 5.7 7.5 13 8.5 20 5.4z", class: "sign__border" }),
    shape("path", { d: "M17 31c0-5 7-6 6-11s-5-4-4-9", class: "sign__way" }),
  ],
};

export function gameSign(gameId: GameId): SVGElement {
  return signFrom(FACES[gameId]());
}
