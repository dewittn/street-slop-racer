import { describe, expect, test } from "bun:test";
import audio from "../../config/audio.json";
import { tuneNotes } from "../../src/audio/horn-voice";

describe("the musical horn", () => {
  test("plays its notes one after another, with a gap between them", () => {
    const notes = tuneNotes(10);
    expect(notes[0].from).toBe(10);
    expect(notes.map(({ hz }) => hz)).toEqual(audio.tune.notes.map(([hz]) => hz));
    notes.slice(1).forEach(({ from, until }, i) => {
      expect(from).toBeGreaterThan(notes[i].until);
      expect(until).toBeGreaterThan(from);
    });
  });
});
