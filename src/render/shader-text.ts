type Changes = Readonly<Record<string, string>>;
type Shader = { vertexShader: string; fragmentShader: string };

export function replaceIn(source: string, shader: string, from: string | RegExp, to: string): string {
  const isThere = typeof from === "string" ? source.includes(from) : from.test(source);
  if (!isThere) throw new Error(`Three.js has changed its "${shader}" shader: "${from}" isn't in it any more.`);
  return source.replace(from, () => to);
}

export function changeShader(shader: Shader, { vertex = {}, fragment = {} }: { vertex?: Changes; fragment?: Changes }): void {
  for (const [from, to] of Object.entries(vertex)) shader.vertexShader = replaceIn(shader.vertexShader, "vertex", from, to);
  for (const [from, to] of Object.entries(fragment)) shader.fragmentShader = replaceIn(shader.fragmentShader, "fragment", from, to);
}

export function float(value: number, digits = 5): string {
  return value.toFixed(digits);
}

export function floats(values: readonly number[], digits?: number): string {
  return values.map((value) => float(value, digits)).join(", ");
}

export function vector(values: readonly number[], digits?: number): string {
  return `vec${values.length}( ${floats(values, digits)} )`;
}
