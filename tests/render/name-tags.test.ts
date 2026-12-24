import { expect, spyOn, test } from "bun:test";
import look from "../../config/race-look.json";
import { NameTags, tagHeight, tagStrength } from "../../src/render/race/cars/name-tags";

const { hiddenBeyondM, fullSizeM, heightM } = look.nameTags;

test("a name stays readable further away, then fades out", () => {
  expect(tagHeight(fullSizeM / 2)).toBe(heightM);
  expect(tagHeight(fullSizeM * 4) / (fullSizeM * 4)).toBeCloseTo(heightM / fullSizeM);
  expect(tagStrength(10)).toBe(1);
  expect(tagStrength(hiddenBeyondM + 1)).toBe(0);
});

test("a race without other people has no tags and no complaints", () => {
  const complaints = spyOn(console, "error").mockImplementation(() => undefined);
  const tags = new NameTags([{ id: 0, name: "You", paint: "#fff" }], []);
  expect(tags.group.children).toEqual([]);
  expect(complaints).not.toHaveBeenCalled();
  complaints.mockRestore();
});
