import { describe, expect, test } from "bun:test";
import { MapInput, type MapAction, type MapHandlers } from "../../src/input/map-input";

type Pad = { connected: boolean; index: number; axes: number[]; buttons: { pressed: boolean; value: number }[] };

function setUp() {
  const pads: Pad[] = [];
  const target = Object.assign(new EventTarget(), { navigator: { getGamepads: () => pads } });
  const surface = Object.assign(new EventTarget(), { setPointerCapture: () => undefined, getBoundingClientRect: () => ({ left: 10, top: 20 }) });
  const actions: MapAction[] = [];
  const moves: string[] = [];
  const handlers: MapHandlers = {
    onAction: (action) => actions.push(action),
    onDrag: (right, down) => moves.push(`drag ${right} ${down}`),
    onZoom: (factor) => moves.push(factor > 1 ? "closer" : "away"),
    onTap: ({ x, z }) => moves.push(`tap ${x} ${z}`),
  };
  const input = new MapInput(surface as unknown as HTMLElement, "keyboard", handlers, target as unknown as Window);
  const key = (type: string, code: string, extra = {}) => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, ...extra }));
  const point = (type: string, clientX: number, clientY: number, extra = {}) =>
    surface.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { clientX, clientY, button: 0, buttons: 1, ...extra }));
  const hold = (axes: number[], ...held: number[]) => {
    pads[0] = { connected: true, index: 0, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: Number(held.includes(i)) })) };
    return input.read();
  };
  return { input, actions, moves, key, point, hold };
}

describe("moving the map", () => {
  test("a click picks a spot, a drag moves the map", () => {
    const { moves, point } = setUp();
    point("pointerdown", 110, 120);
    point("pointermove", 112, 121);
    point("pointerup", 112, 121);
    point("pointerdown", 110, 120);
    point("pointermove", 140, 100);
    point("pointerup", 140, 100);
    expect(moves).toEqual(["tap 102 101", "drag 30 -20"]);
  });

  test("the wheel zooms", () => {
    const { moves, point } = setUp();
    point("wheel", 100, 100, { deltaY: -40, deltaMode: 0, DOM_DELTA_LINE: 1 });
    point("wheel", 100, 100, { deltaY: 3, deltaMode: 1, DOM_DELTA_LINE: 1 });
    expect(moves).toEqual(["closer", "away"]);
  });

  test("keys move and zoom while held, and a key held since driving does nothing", () => {
    const { input, actions, key } = setUp();
    key("keydown", "ArrowUp", { repeat: true });
    expect(input.read()).toEqual({ right: 0, down: 0, zoom: 0 });
    key("keydown", "KeyD");
    key("keydown", "Equal");
    expect(input.read()).toEqual({ right: 1, down: 0, zoom: 1 });
    key("keyup", "KeyD");
    expect(input.read().right).toBe(0);
    key("keydown", "KeyC");
    key("keydown", "Backspace");
    expect(actions).toEqual(["centre", "clear"]);
  });

  test("a trigger or stick held since driving waits until it's let go", () => {
    const { input, hold } = setUp();
    expect(hold([0.9, 0], 7)).toEqual({ right: 0, down: 0, zoom: 0 });
    hold([0, 0]);
    expect(hold([0.9, 0], 7)).toMatchObject({ right: expect.any(Number), zoom: 1 });
    expect(input.read().right).toBeGreaterThan(0.5);
    expect(input.device).toBe("gamepad");
  });

  test("buttons act once per press, and not when held since driving", () => {
    const { actions, hold } = setUp();
    hold([0, 0], 0);
    hold([0, 0]);
    for (const button of [0, 0]) hold([0, 0], button);
    hold([0, 0], 3);
    hold([0, 0], 2);
    hold([0, 0], 1);
    expect(actions).toEqual(["pick", "centre", "clear", "close"]);
  });

  test("nothing is heard after closing", () => {
    const { input, actions, moves, key, point } = setUp();
    input.dispose();
    key("keydown", "KeyC");
    point("pointerdown", 0, 0);
    point("pointerup", 0, 0);
    expect([actions, moves]).toEqual([[], []]);
  });
});
