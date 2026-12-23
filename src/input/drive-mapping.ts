import controls from "../../config/controls.json";
import type { DriveInput } from "../sim/types";

export type PadState = { axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] };
type DriveKey = keyof typeof controls.keyboard.drive;

const { keyboard, gamepad } = controls;
const { furthestLock } = controls.sensitivity;

export function applyDeadZone(value: number, deadZone: number): number {
  const size = Math.abs(value);
  if (size <= deadZone) return 0;
  return Math.sign(value) * Math.min(1, (size - deadZone) / (1 - deadZone));
}

export function shapeStick(value: number, deadZone = gamepad.stickDeadZone, curve = gamepad.stickCurve): number {
  const live = applyDeadZone(value, deadZone);
  return Math.sign(live) * Math.abs(live) ** curve;
}

export function rampSteer(current: number, target: number, dt: number, sensitivity = 1): number {
  const { attackPerSecond, releasePerSecond, reversePerSecond } = keyboard.steering;
  let rate = attackPerSecond;
  if (target === 0) rate = releasePerSecond;
  else if (current * target < 0) rate = reversePerSecond;
  const step = rate * sensitivity * Math.max(0, dt);
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}

export function keyboardDrive(keys: ReadonlySet<string>, steer: number, dt: number, sensitivity = 1): DriveInput {
  const isHeld = (name: DriveKey) => keyboard.drive[name].some((code) => keys.has(code));
  const side = Number(isHeld("right")) - Number(isHeld("left"));
  const target = side * Math.min(furthestLock, keyboard.steering.reach * sensitivity);
  return {
    throttle: Number(isHeld("throttle")),
    brake: Number(isHeld("brake")),
    steer: rampSteer(steer, target, dt, sensitivity),
    eBrake: isHeld("eBrake"),
    boost: isHeld("boost"),
    horn: isHeld("horn"),
  };
}

export function gamepadDrive(pad: PadState, sensitivity = 1): DriveInput {
  const stick = shapeStick(pad.axes[gamepad.steerAxis] ?? 0) * sensitivity;
  const analog = (indices: number[]) =>
    applyDeadZone(Math.max(0, ...indices.map((index) => pad.buttons[index]?.value ?? 0)), gamepad.triggerDeadZone);
  const isPressed = (indices: number[]) => indices.some((index) => pad.buttons[index]?.pressed);
  return {
    throttle: analog(gamepad.drive.throttle),
    brake: analog(gamepad.drive.brake),
    steer: Math.min(furthestLock, Math.max(-furthestLock, stick)),
    eBrake: isPressed(gamepad.drive.eBrake),
    boost: isPressed(gamepad.drive.boost),
    horn: isPressed(gamepad.drive.horn),
  };
}

export function pressedButtons(pad: PadState): Set<number> {
  return new Set(pad.buttons.flatMap((button, index) => (button.pressed ? [index] : [])));
}

export function padSignature(pad: PadState): string {
  const { throttle, brake, steer } = gamepadDrive(pad);
  const isNeutral = throttle === 0 && brake === 0 && steer === 0 && pressedButtons(pad).size === 0;
  if (isNeutral) return "";
  return [throttle, brake, steer].map((value) => value.toFixed(1)).join() + [...pressedButtons(pad)].join();
}
