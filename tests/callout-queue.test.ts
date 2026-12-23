import { describe, expect, test } from "bun:test";
import { CalloutQueue, type Callout } from "../src/ui/hud/callout-queue";

const small: Callout = { title: "LAP 2", tone: "info", seconds: 2 };
const smaller: Callout = { title: "CHECKPOINT", tone: "info", seconds: 1 };
const big: Callout = { title: "TAKEDOWN", tone: "takedown", seconds: 1.8, holdSeconds: 1.2 };

describe("one callout at a time", () => {
  test("a new one replaces an ordinary one, and each goes away by itself", () => {
    const queue = new CalloutQueue();
    queue.offer(small);
    queue.offer(smaller);
    expect(queue.current).toBe(smaller);
    queue.tick(1.1);
    expect(queue.current).toBeUndefined();
  });

  test("a big moment stays readable, and the latest small one follows it", () => {
    const queue = new CalloutQueue();
    queue.offer(big);
    queue.offer(small);
    queue.offer(smaller);
    queue.tick(1);
    expect(queue.current).toBe(big);
    expect(queue.isHolding).toBe(true);
    queue.tick(0.3);
    expect(queue.current).toBe(smaller);
    expect(queue.isHolding).toBe(false);
  });

  test("another big moment doesn't wait", () => {
    const queue = new CalloutQueue();
    const next = { ...big, title: "WRECKED" };
    queue.offer(big);
    queue.offer(next);
    expect(queue.current).toBe(next);
    queue.clear();
    expect(queue.current).toBeUndefined();
  });
});
