import { describe, expect, test } from "bun:test";
import { Controls, type MenuAction } from "../src/input/controls";
import { applyDeadZone, gamepadDrive, keyboardDrive, padSignature, rampSteer, shapeStick } from "../src/input/drive-mapping";
import { gamepadLook, keyboardLook } from "../src/input/look-mapping";
import { menuCommands, stepIndex } from "../src/input/menu-navigation";

function pad(axes: number[] = [0, 0], values: Record<number, number> = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ value: values[i] ?? 0, pressed: (values[i] ?? 0) > 0.5 }));
  return { axes, buttons, index: 0, connected: true };
}

function setup() {
  const pads: ReturnType<typeof pad>[] = [];
  const target = Object.assign(new EventTarget(), { navigator: { getGamepads: () => pads } });
  const actions: MenuAction[] = [];
  const controls = new Controls(target as unknown as Window, (action) => actions.push(action));
  const press = (code: string, extra: object = {}) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { code, ...extra });
    target.dispatchEvent(event);
    return event;
  };
  return { pads, target, actions, controls, press };
}

describe("shaping", () => {
  test("dead zone removes drift and rescales the rest", () => {
    expect(applyDeadZone(0.1, 0.2)).toBe(0);
    expect(applyDeadZone(1, 0.2)).toBe(1);
    expect(applyDeadZone(-0.6, 0.2)).toBeCloseTo(-0.5);
  });

  test("stick curve is gentle near the centre and keeps its sign", () => {
    expect(shapeStick(0.5, 0, 2)).toBe(0.25);
    expect(shapeStick(-0.5, 0, 2)).toBe(-0.25);
  });

  test("keyboard steering ramps, releases and reverses without overshoot", () => {
    const first = rampSteer(0, 1, 0.1);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(1);
    expect(rampSteer(0.5, 0, 10)).toBe(0);
    expect(rampSteer(0.5, -1, 0.05)).toBeLessThan(rampSteer(0.5, 0, 0.05));
  });
});

describe("mapping", () => {
  test("keys become a drive input", () => {
    const input = keyboardDrive(new Set(["KeyW", "ArrowRight", "Space", "ShiftRight"]), 0, 1);
    expect(input).toEqual({ throttle: 1, brake: 0, steer: 0.8, eBrake: true, boost: true, horn: false });
    expect(keyboardDrive(new Set(["KeyH"]), 0, 1).horn).toBe(true);
    expect(gamepadDrive(pad([0, 0], { 4: 1 })).horn).toBe(true);
  });

  test("pad triggers are analog and either button pulls the e-brake", () => {
    const input = gamepadDrive(pad([1, 0], { 7: 0.525, 6: 1, 5: 1, 1: 1 }));
    expect(input.throttle).toBeCloseTo(0.5);
    expect(input).toMatchObject({ brake: 1, steer: 1, eBrake: true, boost: true });
    expect(padSignature(pad([0.05, 0]))).toBe("");
  });

  test("sensitivity turns the wheel further and sooner, up to full lock", () => {
    const held = (sensitivity: number, seconds: number) => keyboardDrive(new Set(["KeyD"]), 0, seconds, sensitivity).steer;
    expect(held(1.5, 0.05)).toBeGreaterThan(held(1, 0.05));
    expect(held(0.5, 5)).toBeLessThan(held(1, 5));
    expect(held(1, 5)).toBeLessThan(1);
    expect(held(1.5, 5)).toBeGreaterThan(held(1.2, 5));
    expect(held(2, 5)).toBe(1.6);
    expect(gamepadDrive(pad([0.6, 0]), 1.5).steer).toBeGreaterThan(gamepadDrive(pad([0.6, 0]), 1).steer);
    expect(gamepadDrive(pad([1, 0])).steer).toBe(1);
    expect(gamepadDrive(pad([1, 0]), 2).steer).toBe(1.6);
  });

  test("the right stick looks where it points, and pressing it looks behind", () => {
    const stick = (x: number, y: number) => gamepadLook(pad([0, 0, x, y]));
    expect(stick(0.05, 0.05)).toEqual({ turn: 0, isCut: false });
    expect(stick(0, -1).turn).toBeCloseTo(0);
    expect(stick(1, 0).turn).toBeCloseTo(Math.PI / 2);
    expect(stick(-1, 0).turn).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(stick(0, 1).turn)).toBeCloseTo(Math.PI);
    expect(stick(0.3, 0).turn).toBeLessThan(stick(0.5, 0).turn);
    expect(gamepadLook(pad([0, 0, 0, 0], { 11: 1 }))).toEqual({ turn: Math.PI, isCut: true });
    expect(gamepadLook(pad([0, 0]))).toEqual({ turn: 0, isCut: false });
  });

  test("Q and E look to the sides, and B looks behind", () => {
    const look = (...codes: string[]) => keyboardLook(new Set(codes));
    expect(look("KeyE").turn).toBeGreaterThan(1);
    expect(look("KeyQ").turn).toBe(-look("KeyE").turn);
    expect(look("KeyQ", "KeyE").turn).toBe(0);
    expect(look("KeyB", "KeyQ")).toEqual({ turn: Math.PI, isCut: true });
  });

  test("menu commands and focus stepping", () => {
    expect([...menuCommands(pad([0, 0.9], { 0: 1 }))].sort()).toEqual(["confirm", "next"]);
    expect([...menuCommands(pad([0, 0], { 14: 1, 1: 1 }))].sort()).toEqual(["back", "previous"]);
    expect(stepIndex(-1, 1, 3)).toBe(0);
    expect(stepIndex(-1, -1, 3)).toBe(2);
    expect(stepIndex(2, 1, 3)).toBe(0);
  });
});

describe("Controls", () => {
  test("blur releases every key", () => {
    const { controls, press, target } = setup();
    expect(press("ArrowUp").defaultPrevented).toBe(true);
    expect(controls.read(0.1, 1).throttle).toBe(1);
    target.dispatchEvent(new Event("blur"));
    expect(controls.read(0.1, 1).throttle).toBe(0);
  });

  test("a look key turns the view while it's held and leaves the driving alone", () => {
    const { controls, press, target } = setup();
    press("KeyW");
    press("KeyB");
    expect(controls.read(0.1, 1)).toMatchObject({ throttle: 1, steer: 0 });
    expect(controls.look.isCut).toBe(true);
    target.dispatchEvent(Object.assign(new Event("keyup"), { code: "KeyB" }));
    controls.read(0.1, 1);
    expect(controls.look.turn).toBe(0);
  });

  test("actions fire once, ignoring repeats and browser shortcuts", () => {
    const { actions, press } = setup();
    press("Escape");
    press("KeyM", { repeat: true });
    press("KeyR", { metaKey: true });
    expect(actions).toEqual(["pause"]);
  });

  test("Tab asks for the map, and keeps its usual job unless the game takes it", () => {
    const { actions, press, pads, controls } = setup();
    expect(press("Tab").defaultPrevented).toBe(false);
    pads.push(pad([0, 0], { 12: 1 }));
    controls.read(0.1, 1);
    expect(actions).toEqual(["map", "map"]);
    const target = Object.assign(new EventTarget(), { navigator: { getGamepads: () => [] } });
    new Controls(target as unknown as Window, () => true);
    const event = Object.assign(new Event("keydown", { cancelable: true }), { code: "Tab" });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  test("the last device used wins, and unplugging falls back to keys", () => {
    const { controls, press, pads, actions } = setup();
    pads.push(pad([0, 0], { 7: 1, 9: 1 }));
    expect(controls.read(0.1, 1).throttle).toBe(1);
    expect(controls.usesGamepad).toBe(true);
    controls.read(0.1, 1);
    expect(actions).toEqual(["pause"]);
    press("KeyS");
    expect(controls.read(0.1, 1)).toMatchObject({ throttle: 0, brake: 1 });
    expect(controls.usesGamepad).toBe(false);
    pads[0] = pad([-1, 0]);
    expect(controls.read(0.1, 1).steer).toBe(-1);
    pads.length = 0;
    expect(controls.read(0.1, 1).brake).toBe(1);
    expect(controls.usesGamepad).toBe(false);
  });
});
