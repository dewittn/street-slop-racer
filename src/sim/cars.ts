import garage from "../../config/cars.json";
import race from "../../config/race.json";
import type { SpeedClass } from "../course/types";

export type CarSpec = (typeof garage.cars)[number];
export type RivalSpec = (typeof garage.rivals)[number];
export type Tuning = (typeof race.speedClasses)[SpeedClass];

export const { cars, rivals } = garage;

export function findCar(id: string): CarSpec {
  const car = cars.find((candidate) => candidate.id === id);
  if (!car) throw new Error(`There is no car called "${id}" in config/cars.json.`);
  return car;
}

export function tuneCar(car: CarSpec, speed: SpeedClass): CarSpec {
  const tuning = race.speedClasses[speed];
  return {
    ...car,
    topSpeedKmh: car.topSpeedKmh * tuning.topSpeed,
    acceleration: car.acceleration * tuning.acceleration,
    braking: car.braking * tuning.braking,
    grip: car.grip * tuning.grip,
    boost: car.boost * tuning.boost,
  };
}
