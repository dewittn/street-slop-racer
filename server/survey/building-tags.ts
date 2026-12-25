import type { Tags } from "../../src/world/osm";

export type BuildingFacts = Partial<Record<string, string | number | boolean>>;

const MAP_RECORD = /"record_id":"[wr](\d+)@/;
const COPIED: Record<string, string> = {
  height: "height",
  min_height: "min_height",
  num_floors: "building:levels",
  min_floor: "building:min_level",
  roof_shape: "roof:shape",
  roof_height: "roof:height",
  roof_color: "roof:colour",
  facade_color: "building:colour",
  facade_material: "building:material",
};
const BY_SUBTYPE: Record<string, string> = {
  residential: "residential",
  commercial: "commercial",
  industrial: "industrial",
  religious: "church",
  education: "school",
  medical: "hospital",
  civic: "civic",
  outbuilding: "shed",
  service: "service",
  transportation: "train_station",
};

export function tagsOf(facts: BuildingFacts): Tags {
  const tags: Tags = { building: String(facts.class ?? BY_SUBTYPE[String(facts.subtype)] ?? "yes") };
  for (const [name, key] of Object.entries(COPIED)) {
    const value = facts[name];
    if (value !== undefined && value !== "" && value !== 0) tags[key] = String(value);
  }
  return tags;
}

export function mapIdOf({ sources }: BuildingFacts): number | undefined {
  const found = MAP_RECORD.exec(String(sources ?? ""));
  return found ? Number(found[1]) : undefined;
}
