import names from "../../../config/street-names.json";

const ENDINGS = new Map(Object.entries(names.endings));
const DIRECTIONS = new Map(Object.entries(names.directions));

export function shortenStreet(name: string): string {
  const words = name.split(" ");
  const last = words.length - 1;
  if (last < 1) return name;
  const ending = DIRECTIONS.has(words[last]) && last > 1 ? last - 1 : last;
  return words
    .map((word, i) => {
      if (i === 0) return /^\d/.test(words[1]) ? (DIRECTIONS.get(word) ?? word) : word;
      if (i === ending) return ENDINGS.get(word) ?? word;
      return i > ending ? (DIRECTIONS.get(word) ?? word) : word;
    })
    .join(" ");
}
