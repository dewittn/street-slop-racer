import { describe, expect, test } from "bun:test";
import { ReplayInput, type ReplayAction } from "../src/input/replay-input";

type Pad = { connected: boolean; index: number; axes: number[]; buttons: { pressed: boolean; value: number }[] };

function setUp() {
  const target = new EventTarget() as EventTarget & { navigator: { getGamepads: () => Pad[] } };
  const pads: Pad[] = [];
  target.navigator = { getGamepads: () => pads };
  const asked: ReplayAction[] = [];
  const input = new ReplayInput(target as unknown as Window, (action) => asked.push(action));
  const press = (code: string, extra = {}) => target.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code, ...extra }));
  const hold = (...indices: number[]) => {
    pads[0] = { connected: true, index: 0, axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: indices.includes(i), value: 0 })) };
    input.poll();
  };
  return { input, asked, press, hold };
}

describe("replay controls", () => {
  test("keys pause, skip, change speed, change camera and leave", () => {
    const { asked, press } = setUp();
    for (const code of ["Space", "ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "KeyC", "Escape", "KeyQ"]) press(code);
    expect(asked).toEqual(["pause", "back", "ahead", "slower", "faster", "camera", "leave"]);
  });

  test("a held key only repeats for skipping", () => {
    const { asked, press } = setUp();
    press("Space", { repeat: true });
    press("ArrowRight", { repeat: true });
    expect(asked).toEqual(["ahead"]);
  });

  test("the button that opened the replay does nothing until it is pressed again", () => {
    const { asked, hold } = setUp();
    hold(0);
    hold(0);
    expect(asked).toEqual([]);
    hold();
    hold(0);
    hold(0);
    expect(asked).toEqual(["pause"]);
  });

  test("stops listening when the replay is left", () => {
    const { input, asked, press } = setUp();
    input.dispose();
    press("Space");
    expect(asked).toEqual([]);
  });
});
