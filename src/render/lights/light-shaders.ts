import settings from "../../../config/city-lights.json";
import { LAMP_SLOTS } from "./lamp-grid";

const { lampGrid, beam, lampTones } = settings;
const float = (value: number): string => value.toFixed(5);

export const lightInputs = (lampsSeen: number): string => `#include <common>
#define CITY_LIT
#define LAMPS_SEEN ${lampsSeen}
#define LAMP_CELL_M ${float(lampGrid.cellM)}
#define LAMP_REACH_M ${float(lampGrid.reachM)}
uniform highp sampler2D lampGrid;
uniform vec3 lampTones[ ${lampTones.length} ];
uniform float lampPower;
uniform float rain;
uniform vec3 beamAt;
uniform vec3 beamAhead;
uniform vec3 beamRight;
uniform vec3 beamLight;

vec3 lampsAt( vec3 at, vec3 front ) {
	vec2 home = floor( at.xz / LAMP_CELL_M );
	ivec2 slot = ivec2( mod( home, ${float(lampGrid.cellsPerSide)} ) );
	vec2 here = at.xz - home * LAMP_CELL_M;
	vec3 total = vec3( 0.0 );
	for ( int i = 0; i < LAMPS_SEEN; i ++ ) {
		vec4 lamp = texelFetch( lampGrid, ivec2( slot.x * ${LAMP_SLOTS} + i, slot.y ), 0 );
		if ( lamp.w < 0.5 ) break;
		vec3 towards = vec3( lamp.x - here.x, lamp.y - at.y, lamp.z - here.y );
		float gapSquared = dot( towards, towards );
		float edge = 1.0 - gapSquared / ( LAMP_REACH_M * LAMP_REACH_M );
		if ( edge <= 0.0 || towards.y <= 0.0 ) continue;
		vec3 ray = towards * inversesqrt( gapSquared + 0.01 );
		float wide = 1.0 / max( ray.y, 0.2 ) * smoothstep( 0.05, 0.34, ray.y );
		float facing = max( dot( front, ray ) * 0.86 + 0.14, 0.0 );
		total += lampTones[ int( lamp.w ) - 1 ] * ( fract( lamp.w ) * 2.0 * edge * edge * wide * facing * 60.0 / ( gapSquared + 24.0 ) );
	}
	return total * lampPower;
}

vec3 beamsAt( vec3 at, vec3 front ) {
	vec3 from = at - beamAt;
	float ahead = dot( from, beamAhead );
	if ( ahead < 0.2 || ahead > ${float(beam.reachM)} ) return vec3( 0.0 );
	float across = max( abs( dot( from, beamRight ) ) - ${float(beam.halfGapM)}, 0.0 ) / ahead;
	float rise = dot( from, cross( beamRight, beamAhead ) ) / ahead;
	float hot = across / ${float(beam.focus)};
	float broad = across / ${float(beam.spread)};
	float pattern = 0.72 * exp( - hot * hot ) + 0.28 * exp( - broad * broad );
	pattern *= smoothstep( ${float(beam.cutoff[0])}, ${float(beam.cutoff[1])}, rise ) + ${float(beam.spill)} * exp( - rise * rise * 9.0 );
	float fade = ahead / ${float(beam.halfPowerM)};
	pattern *= smoothstep( 0.2, ${float(beam.nearM)}, ahead ) * ( 1.0 - smoothstep( ${float(beam.reachM * 0.5)}, ${float(beam.reachM)}, ahead ) ) / ( 1.0 + fade * fade );
	float facing = mix( max( dot( front, - normalize( from ) ), 0.0 ), 1.0, ${float(beam.wrap)} );
	return beamLight * ( pattern * facing );
}`;

export const STREET_LIGHT = `{
	vec3 litAt = cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz;
	vec3 litFront = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
	reflectedLight.directDiffuse += ( lampsAt( litAt, litFront ) + beamsAt( litAt, litFront ) ) * BRDF_Lambert( material.diffuseContribution );
}
#include <lights_fragment_maps>`;
