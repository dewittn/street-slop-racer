import { afterEach, describe, expect, test } from "bun:test";
import { ShaderChunk } from "three";
import { installSunShadow } from "../../src/render/race/stage/sun-shadow";

const original = { ...ShaderChunk };

afterEach(() => void Object.assign(ShaderChunk, original));

describe("installSunShadow", () => {
  test("finds the place in the shadow map per corner instead of per pixel", () => {
    installSunShadow();
    expect(ShaderChunk.shadowmap_vertex).toContain("vSunShadowSpot[ i ] = ( sunShadowMatrix[ i ]");
    expect(ShaderChunk.shadowmap_pars_fragment).not.toContain("sunShadowMatrix[ cascadeOffset + i ]");
  });

  test("leaves nothing of the variables it replaces", () => {
    installSunShadow();
    const chunks = [ShaderChunk.shadowmap_pars_vertex, ShaderChunk.shadowmap_vertex, ShaderChunk.shadowmap_pars_fragment];
    for (const chunk of chunks) expect(chunk).not.toContain("vSunShadowWorld");
  });

  test("changes nothing more when a second race starts", () => {
    installSunShadow();
    const once = { ...ShaderChunk };
    installSunShadow();
    expect({ ...ShaderChunk }).toEqual(once);
  });

  test("says so when a new Three.js no longer fits", () => {
    ShaderChunk.shadowmap_vertex = "void nothing() {}";
    expect(installSunShadow).toThrow('Three.js has changed its "shadowmap_vertex" shader');
  });
});
