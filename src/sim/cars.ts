import garage from "../../config/cars.json";

export type CarSpec = (typeof garage.cars)[number];
export type RivalSpec = (typeof garage.rivals)[number];

export const { cars, rivals } = garage;

export function findCar(id: string): CarSpec {
  const car = cars.find((candidate) => candidate.id === id);
  if (!car) throw new Error(`There is no car called "${id}" in config/cars.json.`);
  return car;
}
