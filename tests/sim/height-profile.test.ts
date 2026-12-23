import { expect, test } from "bun:test";
import { HeightProfile } from "../../src/sim/height-profile";
import { Polyline } from "../../src/geo/polyline";
import { flatGround } from "../flat-world";

test("remembers the height of the road along a lane", () => {
  const ground = flatGround((x) => x * 0.1 + Math.sin(x / 20));
  const track = new Polyline([{ x: -100, z: 0 }, { x: 100, z: 30 }]);
  const heights = new HeightProfile(track);
  for (let s = 0; s <= track.length; s += 1.7) {
    const { x, z } = track.at(s);
    expect(Math.abs(heights.at(s, ground, 100) - ground.heightAt(x, z, 100))).toBeLessThan(0.05);
  }
  expect(heights.at(-3, ground, 100)).toBe(heights.at(0, ground, 100));
  expect(heights.at(track.length + 3, ground, 100)).toBe(heights.at(track.length, ground, 100));
});
