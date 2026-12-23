import { describe, expect, test } from "bun:test";
import settings from "../../config/big-map.json";
import { MapView } from "../../src/ui/big-map/map-view";

const HALF = 5000;
const SIZE = { width: 1440, height: 900 };
const { openM, closest } = settings.view;
const { rim } = settings.marks;

function viewAt(car = { x: 0, z: 0 }, ahead: { x: number; z: number }[] = []): MapView {
  const view = new MapView(HALF);
  view.size = SIZE;
  view.openAt(car, ahead);
  return view;
}

describe("the map's view", () => {
  test("opens on the car, at the usual zoom", () => {
    const view = viewAt({ x: 300, z: -200 });
    expect(view.centre).toEqual({ x: 300, z: -200 });
    expect(SIZE.height / view.scale).toBeCloseTo(openM.usual, 5);
  });

  test("opens wide enough to see what's ahead, up to a limit", () => {
    const goal = { x: 500, z: -2200 };
    const { x, z } = viewAt(undefined, [goal]).toScreen(goal);
    expect(x).toBeLessThan(SIZE.width);
    expect(z).toBeGreaterThan(settings.marks.rim.top - 1);
    expect(SIZE.height / viewAt({ x: 0, z: 4900 }, [{ x: 0, z: -4900 }]).scale).toBeCloseTo(openM.most, 5);
  });

  test("near the square's edge it shows streets rather than nothing", () => {
    const { box } = viewAt({ x: 4950, z: 0 });
    expect(box.maxX).toBeCloseTo(HALF + rim.side / viewAt().scale, 3);
    expect(viewAt({ x: 0, z: -HALF }).toScreen({ x: 0, z: -HALF }).z).toBeCloseTo(rim.top, 5);
  });

  test("zooming keeps the place under the pointer", () => {
    const view = viewAt();
    const pointer = { x: 1000, z: 300 };
    const place = view.toWorld(pointer);
    view.zoomBy(1.7, pointer);
    expect(view.toScreen(place)).toEqual({ x: expect.closeTo(1000, 6), z: expect.closeTo(300, 6) });
  });

  test("zooming stops at the whole square and close to the street", () => {
    const view = viewAt({ x: 4000, z: 4000 });
    view.zoomBy(1000);
    expect(view.scale).toBe(closest);
    view.zoomBy(0.00001);
    expect(view.scale * HALF * 2).toBeCloseTo(SIZE.height - rim.top - rim.bottom, 5);
    expect(view.toScreen({ x: 0, z: -HALF })).toEqual({ x: SIZE.width / 2, z: expect.closeTo(rim.top, 5) });
  });

  test("dragging can't leave the square", () => {
    const view = viewAt();
    view.panBy(99_999, -99_999);
    expect(view.centre).toEqual({ x: HALF, z: -HALF });
  });
});
