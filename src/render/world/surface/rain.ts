import settings from "../../../../config/city-lights.json";

const { damp, puddles, puddleScale, darkens } = settings.rain;
const float = (value: number): string => value.toFixed(5);

export const RAIN_ON_STREET = `
#ifdef CITY_LIT
	float puddle = smoothstep( ${puddles.map(float).join(", ")}, cloudAt( groundSpot(), vec2( ${puddleScale.map(float).join(", ")} ) ) );
	float rainfall = rain * smoothstep( 0.7, 0.9, surfaceFront.y );
	float soaked = rainfall * mix( ${float(damp)}, 1.0, puddle );
	painted.colour *= 1.0 - ${float(darkens)} * soaked;
	painted.normal = normalize( mix( painted.normal, surfaceFront, 0.6 * soaked ) );
#endif`;

export const RAIN_SHARE = `
#ifdef CITY_LIT
	gl_FragColor.a += soaked;
#endif
#include <dithering_fragment>`;
