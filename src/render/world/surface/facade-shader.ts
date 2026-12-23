import { WALL_INPUTS } from "./wall-shader";
import { WINDOW_LIGHT_GLOW, WINDOW_LIGHT_INPUTS } from "./window-lights";

export const FACADE_INPUTS = `${WALL_INPUTS}
uniform vec4 windowOpenings[ WINDOW_COUNT ];
uniform vec4 windowTrims[ WINDOW_COUNT ];
uniform vec4 windowExtras[ WINDOW_COUNT ];
uniform vec3 windowPaints[ WINDOW_COUNT ];
uniform vec3 curtainColours[ CURTAIN_COUNT ];
uniform vec3 accentColours[ ACCENT_COUNT ];
uniform highp sampler2DArray paintings;

struct Sight {
	vec2 lean;
	vec2 sunward;
	vec2 px;
	float facing;
};

vec2 slant( vec3 direction, Frame frame, float side, float least ) {
	return vec2( dot( direction, frame.right ), dot( direction, frame.up ) ) / max( side * dot( direction, frame.front ), least );
}

vec3 roomColour( vec2 p, vec2 reach, vec4 luck, float share, vec3 room ) {
	vec3 cloth = curtainColours[ int( luck.w * float( CURTAIN_COUNT ) * 0.999 ) ];
	if ( fract( luck.w * 7.3 ) > share ) return room;
	float blind = step( reach.y - p.y, reach.y * 2.0 * ( 0.15 + 0.75 * luck.y ) );
	float slats = 0.94 + 0.06 * sin( p.y * 80.0 );
	if ( luck.x < 0.3 ) return mix( room, cloth * slats, blind );
	float open = reach.x * ( 0.25 + 0.65 * luck.y );
	float folds = 0.86 + 0.09 * sin( p.x * 31.0 + luck.z * 6.0 ) + 0.05 * sin( p.x * 73.0 );
	if ( luck.x < 0.62 ) return mix( room, cloth * folds, step( open, abs( p.x ) ) );
	if ( luck.x < 0.72 ) return mix( room, cloth, 0.55 ) * folds;
	return room;
}
${WINDOW_LIGHT_INPUTS}

Surface windowPane( vec2 p, vec2 reach, vec4 opening, vec4 trims, vec4 extras, vec3 paint, Frame frame, Sight sight, vec4 luck, float seed ) {
	float depth = extras.z;
	vec2 g = p + sight.lean * depth;
	float pane = boxed( g, reach, sight.px );
	vec2 rim = abs( g ) - reach;
	vec3 jamb = rim.x > rim.y ? - sign( g.x ) * frame.right : - sign( g.y ) * frame.up;
	Surface reveal = Surface( paint * 0.8, jamb, 0.8, 0.55, 0.0, 1.0 );

	vec2 grid = ( g + reach ) / opening.yz * trims.zw;
	vec2 toBar = ( fract( grid + 0.5 ) - 0.5 ) * opening.yz / trims.zw;
	float bars = max( strip( toBar.x, FRAME_REACH, sight.px.x ), strip( toBar.y, FRAME_REACH, sight.px.y ) );
	float edgeShade = 1.0 - 0.45 * smoothstep( 0.16, 0.0, reach.y - g.y );
	float sunlit = boxed( g + sight.sunward * depth, reach, max( sight.px, vec2( 0.03 ) ) );
	vec4 tilt = scatter( vec3( floor( grid ) + luck.zw * 91.0, seed ) );
	vec3 glassNormal = normalize( frame.front + ( frame.right * ( tilt.x - 0.5 ) + frame.up * ( tilt.y - 0.5 ) ) * GLASS_TILT );
	vec3 room = ROOM_COLOUR * ( 0.6 + 1.6 * smoothstep( - reach.y, reach.y, g.y + sight.lean.y * CURTAIN_GAP ) );
	Surface glass = Surface( roomColour( g + sight.lean * CURTAIN_GAP, reach, luck, extras.w, room ) * edgeShade, glassNormal, 0.05, 0.7, 1.0, sunlit );
	Surface sash = Surface( paint * edgeShade, frame.front, 0.5, 0.8, 0.0, sunlit );
	#ifdef CITY_LIT
		surfaceGlow = vec3( edgeShade * pane * ( 1.0 - bars ) );
	#endif
	return blendSurfaces( reveal, blendSurfaces( glass, sash, bars ), pane );
}

Surface paintWindows( Surface wall, Frame frame, Sight sight, int index, float seed ) {
	vec4 opening = windowOpenings[ index ];
	vec4 trims = windowTrims[ index ];
	vec4 extras = windowExtras[ index ];
	vec3 paint = windowPaints[ index ] * ( 0.82 + 0.18 * fract( seed * 0.37 ) );
	vec2 cell = floor( vSurfaceUv );
	vec2 at = ( vSurfaceUv - cell ) * vec2( extras.x, STOREY_M );
	float pitch = extras.x / opening.x;
	float slot = min( floor( at.x / pitch ), opening.x - 1.0 );
	vec2 reach = opening.yz * 0.5;
	vec2 p = vec2( at.x - ( slot + 0.5 ) * pitch, at.y - opening.w - reach.y );
	vec4 luck = scatter( vec3( cell.x * 4.0 + slot, cell.y, seed ) );

	vec2 ledgeAt = vec2( 0.0, - reach.y - trims.x - 0.03 );
	vec2 ledgeReach = vec2( reach.x + trims.x + 0.07, 0.055 );
	vec2 hoodAt = vec2( 0.0, reach.y + trims.x + trims.y * 0.5 );
	vec2 hoodReach = vec2( reach.x + trims.x + 0.08, trims.y * 0.5 );
	float trim = boxed( p, reach + trims.x, sight.px );
	float course = extras.y > 0.0 ? strip( at.y - extras.y * 0.5, extras.y * 0.5, sight.px.y ) : 0.0;
	float ledge = max( max( boxed( p - ledgeAt, ledgeReach, sight.px ), boxed( p - hoodAt, hoodReach, sight.px ) ), course );
	float proud = max( trim, ledge );

	vec2 shadowAt = p + sight.sunward * PROUD_M;
	vec2 soft = max( sight.px, vec2( 0.04 ) );
	float shadow = max( boxed( shadowAt - ledgeAt, ledgeReach, soft ), boxed( shadowAt - hoodAt, hoodReach, soft ) );
	shadow = max( shadow, max( boxed( shadowAt, reach + trims.x, soft ), extras.y > 0.0 ? strip( at.y + sight.sunward.y * PROUD_M - extras.y * 0.5, extras.y * 0.5, soft.y ) : 0.0 ) );
	vec2 beyond = abs( p ) - reach - trims.x;
	wall.cavity *= 1.0 - 0.4 * smoothstep( 0.22, 0.0, max( beyond.x, beyond.y ) );
	float below = ledgeAt.y - p.y;
	float run = step( 0.0, below ) * exp( - below * 1.3 ) * within( abs( p.x ) - ledgeReach.x, 0.25 );
	wall.colour *= 1.0 - WINDOW_STAIN * run * ( 0.4 + 0.6 * luck.z );
	wall.sun *= 1.0 - shadow;

	vec2 lip = sign( p ) * smoothstep( - 0.04, 0.0, beyond ) * trim * ( 1.0 - ledge );
	vec3 trimNormal = normalize( frame.front + ( frame.right * lip.x + frame.up * lip.y ) * 0.8 );
	Surface casing = Surface( paint * mix( 0.93, 1.0, ledge ), trimNormal, 0.62, 0.95, 0.0, 1.0 );
	Surface outer = blendSurfaces( wall, casing, proud );
	float hole = boxed( p, reach, sight.px );
	if ( hole <= 0.0 ) return outer;
	Surface inset = windowPane( p, reach, opening, trims, extras, paint, frame, sight, luck, seed );
	inset.sun *= smoothstep( 0.0, 0.08, sight.facing );
	#ifdef CITY_LIT
		float blur = smoothstep( 0.35, 1.3, max( sight.px.x / pitch, sight.px.y / STOREY_M ) );
		vec2 seen = p + sight.lean * ( extras.z + CURTAIN_GAP );
		surfaceGlow *= hole * litRoom( seen, reach, luck, windowLights[ index ], extras.w, cell.y, seed, blur );
	#endif
	return blendSurfaces( outer, inset, hole );
}

Surface paintGroundFloor( Surface wall, Frame frame, Sight sight, Spot uv, int code, float seed ) {
	bool hasInterior = code >= INTERIOR_CODE;
	int painting = hasInterior ? code - INTERIOR_CODE : code - PAINTING_CODE;
	vec4 texel = textureGrad( paintings, vec3( uv.at, float( painting ) ), uv.dx, uv.dy );
	float masonry = smoothstep( 0.68, 0.8, texel.a );
	float accent = smoothstep( 0.13, 0.2, texel.a ) * ( 1.0 - smoothstep( 0.3, 0.4, texel.a ) );
	float glass = 1.0 - smoothstep( 0.06, 0.16, texel.a );
	vec3 accentColour = accentColours[ int( mod( seed * 7.0 + float( painting ) * 3.0, float( ACCENT_COUNT ) ) ) ];
	vec3 made = texel.rgb * mix( vec3( 1.0 ), accentColour, accent );
	vec3 inside = vec3( 0.0 );
	if ( hasInterior && glass > 0.0 ) {
		vec2 inner = clamp( uv.at + sight.lean * INTERIOR_DEPTH_M / vec2( BAY_M, STOREY_M ), 0.01, 0.99 );
		float room = float( INTERIOR_PAINTING ) + mod( seed + float( painting ), float( INTERIOR_COUNT ) );
		inside = textureGrad( paintings, vec3( inner, room ), uv.dx, uv.dy ).rgb;
		made = mix( made, inside, glass * 0.92 );
	}
	Surface joinery = Surface( made, frame.front, mix( 0.6, 0.05, glass ), mix( 0.9, 0.65, glass ), glass, 1.0 );
	#ifdef CITY_LIT
		lightGroundFloor( painting, uv.at, texel.rgb, inside, glass, seed, hasInterior );
	#endif
	wall.colour *= texel.rgb;
	return blendSurfaces( joinery, wall, masonry );
}`;

export const FACADE_SURFACE = `Frame surfaceFrame = solidFrame( surfaceFront );
Spot surfaceSpot = solidSpot( surfaceFrame );
Surface painted = weatheredWall( surfaceFrame, surfaceSpot, surfacePhoto, surfaceTint, surfaceShade );
Spot facadeSpot = spotAt( vSurfaceUv );
painted.sun = smoothstep( 0.0, 0.08, dot( sunAt, surfaceFront ) );
if ( surfacePattern > 0 ) {
	vec3 sightRay = normalize( vSurfaceAt - cameraPosition );
	Sight sight = Sight( slant( sightRay, surfaceFrame, - 1.0, 0.24 ), slant( sunAt, surfaceFrame, 1.0, 0.2 ), vec2( 1.0 ), dot( sunAt, surfaceFront ) );
	if ( surfacePattern < PAINTING_CODE ) {
		int windowIndex = surfacePattern - 1;
		sight.px = max( ( abs( facadeSpot.dx ) + abs( facadeSpot.dy ) ) * vec2( windowExtras[ windowIndex ].x, STOREY_M ), vec2( 0.002 ) );
		painted = paintWindows( painted, surfaceFrame, sight, windowIndex, surfaceSeed );
	} else {
		painted = paintGroundFloor( painted, surfaceFrame, sight, facadeSpot, surfacePattern, surfaceSeed );
	}
	${WINDOW_LIGHT_GLOW}
}`;
