import { beforeEach, describe, expect, test } from "bun:test";
import { BoxGeometry, Matrix4, MeshBasicMaterial, Vector3, type InstancedMesh } from "three";
import { look } from "../../src/render/world/look";
import { PropField } from "../../src/render/world/prop-field";
import type { Prop } from "../../src/world/city";

const LOOK = { name: "lamps", geometry: new BoxGeometry(), material: new MeshBasicMaterial() };
const lamp: Prop = { id: 7, kind: "lamp", x: 10, y: 2, z: -4, heading: 0.4, scale: 1, radius: 0.2 };
const CHUNK = 3;
const intact = new Set<number>();
const broken = new Set([lamp.id]);

let field: PropField;

const lean = (mesh: InstancedMesh) => {
  const matrix = new Matrix4();
  mesh.getMatrixAt(0, matrix);
  return new Vector3(0, 1, 0).transformDirection(matrix).angleTo(new Vector3(0, 1, 0));
};

beforeEach(() => {
  field = new PropField();
});

describe("PropField", () => {
  test("topples a broken prop over time and stands it up for the next race", () => {
    const [mesh] = field.plant(CHUNK, [LOOK], [lamp]);
    field.update(broken, look.props.toppleSeconds / 4);
    expect(lean(mesh)).toBeGreaterThan(0);
    expect(lean(mesh)).toBeLessThan(look.props.toppleAngle / 2);
    field.update(broken, look.props.toppleSeconds);
    expect(lean(mesh)).toBeCloseTo(look.props.toppleAngle, 3);
    field.update(intact, 0.01);
    expect(lean(mesh)).toBeCloseTo(0, 5);
  });

  test("shows a prop that broke earlier lying down when its chunk loads again", () => {
    field.plant(CHUNK, [LOOK], [lamp]);
    field.update(broken, look.props.toppleSeconds);
    field.uproot(CHUNK);
    field.update(broken, 0.01);
    expect(lean(field.plant(CHUNK, [LOOK], [lamp])[0])).toBeCloseTo(look.props.toppleAngle, 3);
  });

  test("shows a prop that broke while its chunk was away lying down", () => {
    field.update(broken, 0.01);
    expect(lean(field.plant(CHUNK, [LOOK], [lamp])[0])).toBeCloseTo(look.props.toppleAngle, 3);
  });
});
