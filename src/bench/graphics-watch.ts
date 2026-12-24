import type { DrawCount } from "./report";

type Context = WebGL2RenderingContext;

export class GraphicsWatch {
  readonly #gl: Context;
  readonly #pixel = new Uint8Array(4);

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("The race has no WebGL 2 picture to measure.");
    this.#gl = gl;
  }

  get name(): string {
    const gl = this.#gl;
    const names = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }

  waitUntilDrawn(): void {
    const gl = this.#gl;
    const bound = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.#pixel);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, bound);
  }

  countDraws(draw: () => void): DrawCount {
    const gl = this.#gl;
    const total: DrawCount = { calls: 0, triangles: 0 };
    const { drawArrays, drawElements, drawArraysInstanced, drawElementsInstanced } = gl;
    const count = (mode: number, vertices: number, copies = 1): void => {
      total.calls++;
      if (mode === gl.TRIANGLES) total.triangles += (vertices / 3) * copies;
    };
    gl.drawArrays = (mode, first, vertices) => {
      count(mode, vertices);
      drawArrays.call(gl, mode, first, vertices);
    };
    gl.drawElements = (mode, vertices, type, offset) => {
      count(mode, vertices);
      drawElements.call(gl, mode, vertices, type, offset);
    };
    gl.drawArraysInstanced = (mode, first, vertices, copies) => {
      count(mode, vertices, copies);
      drawArraysInstanced.call(gl, mode, first, vertices, copies);
    };
    gl.drawElementsInstanced = (mode, vertices, type, offset, copies) => {
      count(mode, vertices, copies);
      drawElementsInstanced.call(gl, mode, vertices, type, offset, copies);
    };
    try {
      draw();
    } finally {
      Object.assign(gl, { drawArrays, drawElements, drawArraysInstanced, drawElementsInstanced });
    }
    return total;
  }
}
