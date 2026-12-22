export const STREET_INPUTS = `
Spot groundSpot() {
	return spotAt( vec2( vSurfaceAt.x, - vSurfaceAt.z ) );
}

float laneBand( float lane, float centre, float width ) {
	float offset = ( abs( lane - 0.5 ) - centre ) / width;
	return exp( - offset * offset );
}

Surface wornAsphalt( Spot spot, Frame frame, vec3 tint ) {
	float cloud = cloudAt( spot, vec2( 0.021 ) );
	Surface fresh = photoSurface( ASPHALT_PHOTO, spot, frame, tint );
	Surface cracked = photoSurface( CRACKED_PHOTO, spot, frame, tint * 0.94 );
	Surface road = blendSurfaces( fresh, cracked, CRACK_STRENGTH * smoothstep( CRACKS_ABOVE, CRACKS_ABOVE + 0.16, cloud ) );
	road.colour *= mix( 1.0, cloudAt( spot, vec2( 0.11, 0.097 ) ), ROAD_STAINS );
	return road;
}

void layPatches( inout Surface road, vec2 at, vec2 px, float seed ) {
	vec2 size = vec2( LANE_M, PATCH_SPACING_M );
	vec2 cell = floor( at / size );
	vec4 luck = scatter( vec3( cell, seed ) );
	if ( luck.x > PATCH_SHARE ) return;
	vec2 reach = vec2( 0.45 + luck.y * 1.0, 0.5 + luck.z * 3.2 );
	vec2 p = at - ( cell + 0.5 ) * size - vec2( ( luck.w - 0.5 ) * ( size.x - reach.x * 2.0 ), 0.0 );
	float inside = boxed( p, reach, px );
	float seam = boxed( p, reach + 0.05, px ) - boxed( p, reach - 0.03, px );
	road.colour *= mix( 1.0, 0.72 + luck.y * 0.2, inside ) * ( 1.0 - 0.45 * seam );
	road.roughness = mix( road.roughness, 0.6, seam * 0.7 );
}

void layManholes( inout Surface road, vec2 at, vec2 px, float seed ) {
	vec2 size = vec2( LANE_M, MANHOLE_SPACING_M );
	vec2 cell = floor( at / size );
	vec4 luck = scatter( vec3( cell, seed + 57.0 ) );
	if ( luck.x > MANHOLE_SHARE ) return;
	vec2 p = at - ( cell + vec2( 0.5, 0.2 + luck.z * 0.6 ) ) * size;
	float distance = length( p );
	float blur = max( px.x, px.y );
	float lid = within( distance - 0.36, blur );
	float rim = strip( distance - 0.37, 0.035, blur );
	float tread = 0.75 + 0.25 * step( 0.5, fract( p.x * 9.0 ) ) * step( 0.5, fract( p.y * 9.0 ) );
	road.colour = mix( road.colour, vec3( 0.075, 0.07, 0.065 ) * mix( 1.0, tread, clamp( 0.03 / blur, 0.0, 1.0 ) ), lid );
	road.roughness = mix( road.roughness, 0.45, lid );
	road.colour *= 1.0 - 0.6 * rim;
}`;

export const ROAD_SURFACE = `Frame surfaceFrame = groundFrame( surfaceFront );
Spot roadSpot = groundSpot();
Spot laneSpot = spotAt( vSurfaceUv );
Surface painted;
if ( surfacePhoto == ASPHALT_PHOTO ) {
	painted = wornAsphalt( roadSpot, surfaceFrame, surfaceTint );
	if ( surfacePattern > 0 ) {
		vec2 roadPx = max( abs( laneSpot.dx ) + abs( laneSpot.dy ), vec2( 0.002 ) );
		vec2 laneAt = vSurfaceUv + vec2( surfacePattern == 2 ? LANE_M * 0.5 : 0.0, 0.0 );
		float lane = fract( laneAt.x / LANE_M );
		float mottle = cloudAt( laneSpot, vec2( 0.35, 0.03 ) );
		float tyres = laneBand( lane, 0.24, 0.085 );
		float drips = laneBand( lane, 0.0, 0.07 ) * smoothstep( 0.85, 1.2, mottle );
		painted.colour *= 1.0 - TYRE_WEAR * tyres * mottle - 0.22 * drips;
		painted.roughness -= 0.16 * tyres;
		layPatches( painted, laneAt, roadPx, surfaceSeed );
		layManholes( painted, laneAt, roadPx, surfaceSeed );
	}
} else {
	painted = photoSurface( surfacePhoto, laneSpot, surfaceFrame, surfaceTint );
	painted.colour *= mix( 1.0, cloudAt( roadSpot, vec2( 0.07 ) ), 0.5 );
}`;

export const MARKING_SURFACE = `Frame surfaceFrame = groundFrame( surfaceFront );
Spot roadSpot = groundSpot();
Surface painted = wornAsphalt( roadSpot, surfaceFrame, ASPHALT_TINT );
float paintWear = photoTexel( ASPHALT_PHOTO, roadSpot, 0.55 ).g * PHOTO_GAIN;
float paintAge = cloudAt( roadSpot, vec2( 0.13 ) );
float paintCover = smoothstep( 0.52, 0.82, paintWear + ( paintAge - 1.0 ) * 0.5 + 0.12 );
painted.colour = mix( painted.colour, surfaceTint * mix( 0.8, 1.0, paintAge ), paintCover * PAINT_COVER );
painted.roughness = mix( painted.roughness, 0.6, paintCover );`;

export const SIDEWALK_SURFACE = `Frame surfaceFrame = groundFrame( surfaceFront );
Spot walkSpot = groundSpot();
Spot slabSpot = spotAt( vSurfaceUv );
vec2 slabPx = max( abs( slabSpot.dx ) + abs( slabSpot.dy ), vec2( 0.002 ) );
Surface painted = photoSurface( surfacePhoto, walkSpot, surfaceFrame, surfaceTint );
bool isKerb = surfacePattern == 1;
vec2 slabSize = isKerb ? vec2( 9.0, 1.8 ) : vec2( SLAB_M );
vec2 slabCell = floor( vSurfaceUv / slabSize );
vec2 slabEdge = ( fract( vSurfaceUv / slabSize + 0.5 ) - 0.5 ) * slabSize;
float joint = max( strip( slabEdge.x, 0.012, slabPx.x ), strip( slabEdge.y, 0.012, slabPx.y ) );
vec4 slabLuck = scatter( vec3( slabCell, surfaceSeed ) );
painted.colour *= 0.87 + 0.2 * slabLuck.x;
painted.colour *= mix( 1.0, cloudAt( walkSpot, vec2( 0.09 ) ), 0.55 ) * ( 1.0 - 0.6 * joint );
painted.cavity *= 1.0 - 0.6 * joint;`;

export const GROUND_INPUTS = `
uniform vec3 groundTints[ 4 ];

Surface groundLayer( int photo, Spot spot, Frame frame, vec3 tint, float weight ) {
	if ( weight < 0.004 ) return Surface( vec3( 0.0 ), vec3( 0.0 ), 0.0, 0.0, 0.0, 0.0 );
	Surface near = photoSurface( photo, spot, frame, tint );
	vec4 broad = photoTexel( photo, Spot( spot.at.yx, spot.dx.yx, spot.dy.yx ), photoLook[ photo ].x * 0.23 );
	near.colour *= mix( vec3( 1.0 ), broad.rgb * PHOTO_GAIN, 0.55 );
	return near;
}`;

export const GROUND_SURFACE = `Frame surfaceFrame = groundFrame( surfaceFront );
Spot landSpot = groundSpot();
vec4 landShare = max( vSurface, 0.0 ) / 255.0;
float landCloud = cloudAt( landSpot, vec2( 0.017 ) );
float landPatch = cloudAt( landSpot, vec2( 0.23 ) );
landShare *= vec4( 0.6 + 0.4 * landPatch, 1.4 - 0.4 * landPatch, landCloud, 1.0 );
landShare = pow( landShare, vec4( 2.6 ) );
landShare /= dot( landShare, vec4( 1.0 ) ) + 0.0001;
vec3 grassTint = mix( groundTints[ 0 ], groundTints[ 0 ] * vec3( 1.35, 1.06, 0.8 ), smoothstep( 0.9, 1.25, landCloud ) );
Surface landGrass = groundLayer( GRASS_PHOTO, landSpot, surfaceFrame, grassTint, landShare.x );
Surface landSoil = groundLayer( SOIL_PHOTO, landSpot, surfaceFrame, groundTints[ 1 ], landShare.y );
Surface landPaved = groundLayer( PAVED_PHOTO, landSpot, surfaceFrame, groundTints[ 2 ], landShare.z );
Surface landSand = groundLayer( CLOUD_PHOTO, landSpot, surfaceFrame, groundTints[ 3 ], landShare.w );
Surface painted;
painted.colour = landGrass.colour * landShare.x + landSoil.colour * landShare.y + landPaved.colour * landShare.z + landSand.colour * landShare.w;
painted.colour *= surfaceTint * mix( 1.0, landCloud, 0.6 );
painted.normal = landGrass.normal * landShare.x + landSoil.normal * landShare.y + landPaved.normal * landShare.z + landSand.normal * landShare.w;
painted.roughness = 1.0;
painted.cavity = dot( vec4( landGrass.cavity, landSoil.cavity, landPaved.cavity, landSand.cavity ), landShare );
painted.glass = 0.0;
painted.sun = 1.0;`;
