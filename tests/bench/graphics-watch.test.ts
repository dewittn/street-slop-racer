import { expect, test } from "bun:test";
import { GraphicsWatch } from "../../src/bench/graphics-watch";

const TRIANGLES = 4;
const LINES = 1;

function fakeCanvas() {
  const drawn: string[] = [];
  const note = (name: string) => () => void drawn.push(name);
  const gl = {
    TRIANGLES,
    READ_FRAMEBUFFER: 1,
    READ_FRAMEBUFFER_BINDING: 2,
    bound: "mirror" as string | null,
    getParameter: () => gl.bound,
    bindFramebuffer: (_: number, buffer: string | null) => void (gl.bound = buffer),
    readPixels: () => void drawn.push(`read ${gl.bound}`),
    drawArrays: note("arrays"),
    drawElements: note("elements"),
    drawArraysInstanced: note("many arrays"),
    drawElementsInstanced: note("many elements"),
  };
  return { gl, drawn, canvas: { getContext: () => gl } as unknown as HTMLCanvasElement };
}

test("draws still happen while they're counted, and copies count as triangles too", () => {
  const { gl, drawn, canvas } = fakeCanvas();
  const draw = gl as unknown as WebGL2RenderingContext;
  const count = new GraphicsWatch(canvas).countDraws(() => {
    draw.drawArrays(TRIANGLES, 0, 3);
    draw.drawElements(TRIANGLES, 6, 0, 0);
    draw.drawArraysInstanced(TRIANGLES, 0, 3, 10);
    draw.drawElementsInstanced(TRIANGLES, 6, 0, 0, 10);
    draw.drawArrays(LINES, 0, 30);
  });
  expect(count).toEqual({ calls: 5, triangles: 33 });
  expect(drawn).toEqual(["arrays", "elements", "many arrays", "many elements", "arrays"]);
});

test("counting stops afterwards, also when drawing fails", () => {
  const { gl, canvas } = fakeCanvas();
  const { drawElements } = gl;
  const watch = new GraphicsWatch(canvas);
  expect(() => watch.countDraws(() => { throw new Error("lost"); })).toThrow("lost");
  expect(gl.drawElements).toBe(drawElements);
});

test("waiting reads the finished picture and leaves the renderer's own buffer bound", () => {
  const { gl, drawn, canvas } = fakeCanvas();
  new GraphicsWatch(canvas).waitUntilDrawn();
  expect(drawn).toEqual(["read null"]);
  expect(gl.bound).toBe("mirror");
});

test("a canvas without a picture is refused", () => {
  expect(() => new GraphicsWatch({ getContext: () => null } as unknown as HTMLCanvasElement)).toThrow("WebGL 2");
});
