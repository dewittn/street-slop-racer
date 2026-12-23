import { beforeEach, describe, expect, test } from "bun:test";
import audio from "../config/audio.json";
import { SoundCard } from "../src/audio/sound-card";

const { askAgainSeconds, stuckSeconds } = audio.recovery;

class FakeContext {
  state: AudioContextState = "suspended";
  currentTime = 0;
  asked = 0;

  async resume(): Promise<void> {
    this.asked++;
    if (!isGestureOver) this.state = "running";
    else throw new Error("not allowed");
  }

  async close(): Promise<void> {
    this.state = "closed";
  }
}

let isGestureOver = false;
let made: FakeContext[];
let page: EventTarget;
let card: SoundCard;

function press(type = "pointerdown"): void {
  isGestureOver = false;
  page.dispatchEvent(new Event(type));
  isGestureOver = true;
}

function stateNow(): AudioContextState {
  return card.context.state;
}

beforeEach(() => {
  isGestureOver = true;
  made = [];
  page = new EventTarget();
  card = new SoundCard(page, () => {
    made.push(new FakeContext());
    return made[made.length - 1] as unknown as AudioContext;
  });
});

describe("the page's one sound card", () => {
  test("starts on the first click, and later races share it without another click", () => {
    press();
    expect(stateNow()).toBe("running");
    for (let race = 0; race < 5; race++) card.wake();
    expect(stateNow()).toBe("running");
    expect(made).toHaveLength(1);
  });

  test("a race started without a click gets its sound at the next key press", () => {
    card.wake();
    expect(stateNow()).toBe("suspended");
    press("keydown");
    expect(stateNow()).toBe("running");
  });

  test("asks again by itself when the browser stops the sound", () => {
    press();
    made[0].state = "suspended";
    const { asked } = made[0];
    isGestureOver = false;
    card.keepAlive(askAgainSeconds / 2);
    expect(made[0].asked).toBe(asked);
    card.keepAlive(askAgainSeconds);
    expect(stateNow()).toBe("running");
    expect(made).toHaveLength(1);
  });

  test("replaces a card that says it's running but stands still", () => {
    press();
    made[0].currentTime = 4;
    card.keepAlive(0.1);
    isGestureOver = false;
    for (let t = 0; t <= stuckSeconds + 0.2; t += 0.1) card.keepAlive(0.1);
    expect(made).toHaveLength(2);
    expect(made[0].state).toBe("closed");
    expect(stateNow()).toBe("running");
  });

  test("leaves a healthy card alone", () => {
    press();
    for (let i = 0; i < 100; i++) {
      made[0].currentTime += 0.1;
      card.keepAlive(0.1);
    }
    expect(made).toHaveLength(1);
  });

  test("makes a new card when the old one was closed", () => {
    press();
    made[0].state = "closed";
    press();
    expect(stateNow()).toBe("running");
    expect(made).toHaveLength(2);
  });
});
