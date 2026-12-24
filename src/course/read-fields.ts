export type Fields = Record<string, unknown>;

export function readFields(value: unknown, path: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${path} is not an object`);
  return value as Fields;
}

export function readList<T>(value: unknown, path: string, read: (item: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) throw new Error(`${path} is not a list`);
  return value.map((item, i) => read(item, `${path}[${i}]`));
}

export function readText(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${path} is missing`);
  return value;
}

export function readFlag(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${path} is not true or false`);
  return value;
}

export function readNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} is not a number`);
  return value;
}

export function readPositive(value: unknown, path: string): number {
  const number = readNumber(value, path);
  if (number <= 0) throw new Error(`${path} is not above zero`);
  return number;
}
