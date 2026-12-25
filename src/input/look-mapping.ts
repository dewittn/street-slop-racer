import controls from "../../config/controls.json";
import { LOOK_AHEAD, type Look } from "../render/race/look-around";
import { applyDeadZone, type PadState } from "./drive-mapping";

const { keyboard, gamepad } = controls;
const BEHIND: Look = { turn: Math.PI, isCut: true };

export function keyboardLook(keys: ReadonlySet<string>): Look {
  const { left, right, behind, sideAngle } = keyboard.look;
  const isHeld = (codes: readonly string[]) => codes.some((code) => keys.has(code));
  if (isHeld(behind)) return BEHIND;
  const side = Number(isHeld(right)) - Number(isHeld(left));
  return side === 0 ? LOOK_AHEAD : { turn: side * sideAngle, isCut: false };
}

export function gamepadLook({ axes, buttons }: PadState): Look {
  const { axes: [across, down], behind, fullTurnAt } = gamepad.look;
  if (behind.some((index) => buttons[index]?.pressed)) return BEHIND;
  const [x, y] = [axes[across] ?? 0, axes[down] ?? 0];
  const push = applyDeadZone(Math.min(1, Math.hypot(x, y)), gamepad.stickDeadZone);
  if (push === 0) return LOOK_AHEAD;
  return { turn: Math.atan2(x, -y) * Math.min(1, push / fullTurnAt), isCut: false };
}
