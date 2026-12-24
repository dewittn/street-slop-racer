import { describe, expect, test } from "bun:test";
import { changeShader, float, vector } from "../../src/render/shader-text";

const shaderOf = () => ({ vertexShader: "a #include <common> b", fragmentShader: "c #include <common> d" });

describe("changeShader", () => {
  test("changes only the shader it's asked to change", () => {
    const shader = shaderOf();
    changeShader(shader, { fragment: { "#include <common>": "$& rain" } });
    expect(shader).toEqual({ vertexShader: "a #include <common> b", fragmentShader: "c $& rain d" });
  });

  test("names the text that a new Three.js no longer has", () => {
    expect(() => changeShader(shaderOf(), { fragment: { "#include <lamps>": "" } })).toThrow('its "fragment" shader: "#include <lamps>" isn\'t in it any more');
  });
});

test("numbers in a shader always have a decimal point", () => {
  expect(float(2)).toBe("2.00000");
  expect(vector([1, 0.25], 1)).toBe("vec2( 1.0, 0.3 )");
});
