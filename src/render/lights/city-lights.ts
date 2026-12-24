import { Color, Vector3, type IUniform, type Matrix4, type MeshStandardMaterial, type Texture } from "three";
import settings from "../../../config/city-lights.json";
import type { LightsLook } from "../mood";
import { changeShader } from "../shader-text";
import { LAMP_SLOTS, LampGrid } from "./lamp-grid";
import { lightInputs, STREET_LIGHT } from "./light-shaders";

type Compile = MeshStandardMaterial["onBeforeCompile"];

export class CityLights {
  readonly grid = new LampGrid();
  readonly uniforms = {
    lampGrid: { value: this.grid.texture as Texture },
    lampTones: { value: settings.lampTones.map((hex) => new Color(hex)) },
    lampPower: { value: 0 },
    rain: { value: 0 },
    beamAt: { value: new Vector3() },
    beamAhead: { value: new Vector3(0, 0, -1) },
    beamRight: { value: new Vector3(1, 0, 0) },
    beamLight: { value: new Color(0, 0, 0) },
    roomPower: { value: 0 },
    roomShare: { value: 0 },
    shopPower: { value: 0 },
    signPower: { value: 0 },
  } satisfies Record<string, IUniform>;
  #look?: LightsLook;

  get look(): LightsLook | undefined {
    return this.#look;
  }

  use(look: LightsLook | undefined): void {
    this.#look = look;
    const { lampPower, roomPower, roomShare, shopPower, signPower } = this.uniforms;
    lampPower.value = look?.lamps.power ?? 0;
    roomPower.value = look?.windows.power ?? 0;
    roomShare.value = look?.windows.share ?? 0;
    shopPower.value = look?.shops.power ?? 0;
    signPower.value = look?.shops.signs ?? 0;
    this.uniforms.rain.value = look?.rain ?? 0;
    this.uniforms.beamLight.value.setScalar(0);
  }

  illuminate<T extends MeshStandardMaterial>(material: T, lampsSeen = LAMP_SLOTS): T {
    const recipe = material.customProgramCacheKey();
    const compile: Compile = material.onBeforeCompile;
    material.customProgramCacheKey = () => `${recipe}|${this.#look ? `lit by ${lampsSeen}` : "unlit"}`;
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      if (!this.#look) return;
      Object.assign(shader.uniforms, this.uniforms);
      changeShader(shader, { fragment: { "#include <common>": lightInputs(lampsSeen), "#include <lights_fragment_maps>": STREET_LIGHT } });
    };
    return material;
  }

  aimBeams(car: Matrix4, lamps: { y: number; z: number }, strength: number): void {
    const { beamAt, beamAhead, beamRight, beamLight } = this.uniforms;
    beamAt.value.set(0, lamps.y, lamps.z).applyMatrix4(car);
    beamRight.value.setFromMatrixColumn(car, 0).normalize();
    beamAhead.value.setFromMatrixColumn(car, 2).normalize().negate();
    beamLight.value.set(this.#look?.beams.color ?? "#000000").multiplyScalar((this.#look?.beams.power ?? 0) * strength);
  }

  dispose(): void {
    this.grid.dispose();
  }
}
