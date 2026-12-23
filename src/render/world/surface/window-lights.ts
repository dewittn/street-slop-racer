import { Color, Vector2, Vector4, type IUniform } from "three";
import settings from "../../../../config/city-lights.json";
import { look } from "../look";
import type { Paintings } from "../ground-floor-tiles";

type WindowLight = { share: number; together: number; tones: number[] };
type GroundLight = { share: number; power: number };

export const FASCIA_FROM = 0.755;

export const WINDOW_LIGHT_INPUTS = `
#ifdef CITY_LIT
uniform vec4 windowLights[ WINDOW_COUNT ];
uniform vec2 groundLights[ PAINTING_COUNT ];
uniform vec3 roomTones[ ROOM_TONE_COUNT ];
uniform float roomPower;
uniform float roomShare;
uniform float shopPower;
uniform float signPower;
vec3 surfaceGlow = vec3( 0.0 );

vec3 litRoom( vec2 p, vec2 reach, vec4 luck, vec4 habits, float curtains, float storey, float seed, float blur ) {
	vec4 house = scatter( vec3( seed * 3.0, 17.0, 5.0 ) );
	vec4 level = scatter( vec3( storey, seed, 29.0 ) );
	vec4 draw = scatter( vec3( luck.xy * 211.0, seed + 7.0 ) );
	float share = habits.x * roomShare * ( 0.45 + 1.1 * house.x );
	float isLit = mix( step( draw.y < habits.y ? level.x : draw.x, share ), share, blur );
	float pick = draw.y < habits.y ? level.z : mix( draw.z, house.z, 0.35 );
	vec3 tone = roomTones[ int( habits.z + habits.w * pick * 0.999 ) ];
	float bright = mix( 0.22 + 1.1 * draw.w * draw.w, 0.6, blur );
	float height = p.y / reach.y;
	vec3 walls = vec3( 0.62 + 0.3 * height ) * ( 1.0 - 0.45 * smoothstep( - 0.35, - 0.8, height + 0.5 * sin( p.x * 5.0 + luck.w * 40.0 ) ) );
	return tone * roomColour( p, reach, luck, curtains, walls ) * ( isLit * bright * roomPower );
}

void lightGroundFloor( int painting, vec2 at, vec3 front, vec3 inside, float glass, float seed, bool isShop ) {
	vec2 habits = groundLights[ painting ];
	vec4 draw = scatter( vec3( seed, float( painting ) * ( isShop ? 0.0 : 1.0 ), 41.0 ) );
	float isOpen = step( draw.x, habits.x * ( isShop ? 1.0 : min( 1.0, 0.4 + 0.6 * roomShare ) ) );
	vec3 tone = roomTones[ int( draw.y * 4.99 ) ];
	if ( ! isShop ) {
		surfaceGlow = tone * glass * habits.y * isOpen * roomPower * 0.7;
		return;
	}
	float ceiling = smoothstep( 0.3, 0.72, at.y );
	surfaceGlow = ( inside + vec3( 0.05 ) * ceiling ) * mix( vec3( 1.0 ), tone, 0.6 ) * glass * shopPower * mix( 0.12, 1.0, isOpen );
	float fascia = smoothstep( FASCIA_FROM, FASCIA_FROM + 0.02, at.y );
	surfaceGlow += front * ( 0.35 + 1.4 * dot( front, vec3( 0.333 ) ) ) * fascia * signPower * mix( 0.2, 1.0, isOpen );
}
#endif`;

export const WINDOW_LIGHT_GLOW = `
#ifdef CITY_LIT
	totalEmissiveRadiance += surfaceGlow;
#endif`;

export function windowLightDefines({ count }: Paintings): Record<string, number> {
  return { PAINTING_COUNT: count, ROOM_TONE_COUNT: settings.roomTones.length };
}

export function windowLightUniforms({ count, layerOf }: Pick<Paintings, "count" | "layerOf">): Record<string, IUniform> {
  const windows = settings.windows as Record<string, WindowLight>;
  const ground = Array.from({ length: count }, () => new Vector2());
  const { shop, ...others }: Record<string, GroundLight> = settings.groundFloors;
  for (const [name, { share, power }] of Object.entries(others)) ground[layerOf(name)].set(share, power);
  look.groundFloors.shops.forEach((_, i) => ground[layerOf(`shop-${i}`)].set(shop.share, shop.power));
  return {
    windowLights: { value: Object.keys(look.windowStyles).map((name) => windowVector(name, windows[name])) },
    groundLights: { value: ground },
    roomTones: { value: settings.roomTones.map((hex) => new Color(hex)) },
  };
}

function windowVector(name: string, light: WindowLight | undefined): Vector4 {
  if (!light) throw new Error(`The windows named "${name}" have no lights in config/city-lights.json.`);
  const [from, to] = light.tones;
  return new Vector4(light.share, light.together, from, to - from + 1);
}
