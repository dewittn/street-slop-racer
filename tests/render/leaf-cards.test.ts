import { expect, test } from "bun:test";
import { look } from "../../src/render/world/look";
import { createShrubModel, createTreeModel, type SpeciesName } from "../../src/render/world/tree-models";

const cardsOf = (count: number) => count / 4;

test("a far tree keeps a share of the leaf cards and covers about as much as the near one", () => {
  for (const name of Object.keys(look.props.species) as SpeciesName[]) {
    const { near, far } = createTreeModel(name).leaves;
    const share = far.getAttribute("position").count / near.getAttribute("position").count;
    expect(share).toBeCloseTo(look.props.species[name].cards.farShare, 1);
    near.computeBoundingBox();
    far.computeBoundingBox();
    const [nearHeight, farHeight] = [near, far].map(({ boundingBox }) => (boundingBox ? boundingBox.max.y - boundingBox.min.y : 0));
    expect(farHeight / nearHeight).toBeGreaterThan(0.75);
    expect(farHeight / nearHeight).toBeLessThan(1.25);
  }
});

test("every leaf card of a bush fades out with distance", () => {
  const { near } = createShrubModel();
  const card = near.getAttribute("card");
  const fades = Array.from({ length: card.count }, (_, i) => card.getW(i));
  expect(cardsOf(card.count)).toBe(look.props.shrub.cards.count);
  expect(Math.min(...fades)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...fades)).toBeLessThan(1);
});

test("every region has trees for every habitat", () => {
  for (const { trees } of Object.values(look.regions)) {
    for (const shares of Object.values(look.props.habitats)) {
      const total = (Object.entries(trees) as [SpeciesName, number][]).reduce((sum, [name, share]) => sum + share * shares[name], 0);
      expect(total).toBeGreaterThan(0.2);
    }
  }
});
