import text from "../../../config/text/race.json";
import type { StyleView } from "../../sim/types";
import { el, fill } from "../dom";
import { formatScore } from "./chain-panel";

const { results, style } = text;

export type StyleFact = { label: string; value: string };

export function styleFacts({ takedowns, bestChain, bestChainScore, score }: StyleView, hasRivals: boolean): StyleFact[] {
  const chain = fill(results.chainValue, { multiplier: fill(style.multiplier, { n: bestChain }), points: formatScore(bestChainScore) });
  const facts = [
    { label: results.takedowns, value: String(takedowns), isShown: hasRivals },
    { label: results.bestChain, value: chain, isShown: bestChain > 1 },
    { label: results.styleScore, value: formatScore(score), isShown: true },
  ];
  return facts.filter(({ isShown }) => isShown).map(({ label, value }) => ({ label, value }));
}

export function styleSummary(view: StyleView, hasRivals: boolean): HTMLElement {
  const items = styleFacts(view, hasRivals).map(({ label, value }) => {
    return el("li", {}, [el("b", { text: value }), el("span", { text: label })]);
  });
  return el("ul", { class: "hud-style-facts" }, items);
}
