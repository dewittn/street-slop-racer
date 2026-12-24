export const SOLID_ORDER = {
  depthTwins: -10,
  cars: -1,
  sky: -1,
  sidewalks: 1,
  asphalt: 2,
  markings: 3,
  terrain: 4,
} as const;

export const SEE_THROUGH_ORDER = {
  skidMarks: 1,
  beamPools: 1,
  contactShadows: 2,
  glows: 3,
  roadGuide: 3,
  targetBeacon: 3,
  cornerRing: 4,
  gateArches: 4,
  signs: 4,
  boundary: 5,
  smoke: 5,
  boostFlames: 6,
  windStreaks: 6,
  ghost: 6,
  sparks: 7,
  speedLines: 20,
} as const;
