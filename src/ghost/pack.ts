const CHUNK = 128;
const BYTES_PER_CALL = 8192;

export function packColumns(columns: readonly (readonly number[])[]): string {
  const bytes: number[] = [];
  writeCount(bytes, columns[0]?.length ?? 0);
  for (const column of columns) column.forEach((value, i) => writeCount(bytes, zigzag(value - predict(column, i))));
  return toBase64(bytes);
}

export function unpackColumns(packed: string, columnCount: number): number[][] {
  const reader = new ByteReader(Uint8Array.from(atob(packed), (letter) => letter.charCodeAt(0)));
  const length = reader.next();
  const columns = Array.from({ length: columnCount }, () => {
    const column: number[] = [];
    for (let i = 0; i < length; i++) column.push(predict(column, i) + unzigzag(reader.next()));
    return column;
  });
  if (!reader.isDone) throw new Error("the packed run is longer than it says");
  return columns;
}

function predict(column: readonly number[], index: number): number {
  if (index === 0) return 0;
  return index === 1 ? column[0] : 2 * column[index - 1] - column[index - 2];
}

function zigzag(value: number): number {
  return value >= 0 ? value * 2 : -value * 2 - 1;
}

function unzigzag(value: number): number {
  return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
}

function writeCount(bytes: number[], value: number): void {
  let left = value;
  for (; left >= CHUNK; left = Math.floor(left / CHUNK)) bytes.push((left % CHUNK) + CHUNK);
  bytes.push(left);
}

function toBase64(bytes: readonly number[]): string {
  let letters = "";
  for (let i = 0; i < bytes.length; i += BYTES_PER_CALL) letters += String.fromCharCode(...bytes.slice(i, i + BYTES_PER_CALL));
  return btoa(letters);
}

class ByteReader {
  readonly #bytes: Uint8Array;
  #at = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  get isDone(): boolean {
    return this.#at === this.#bytes.length;
  }

  next(): number {
    let value = 0;
    for (let scale = 1; ; scale *= CHUNK) {
      if (this.#at >= this.#bytes.length) throw new Error("the packed run is cut short");
      const byte = this.#bytes[this.#at++];
      value += (byte % CHUNK) * scale;
      if (byte < CHUNK) return value;
    }
  }
}
