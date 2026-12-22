export const WALL_INPUTS = `
Frame solidFrame( vec3 front ) {
	if ( abs( front.y ) > 0.97 ) return groundFrame( front );
	return wallFrame( front );
}

Spot solidSpot( Frame frame ) {
	vec2 flatAt = vec2( vSurfaceAt.x, - vSurfaceAt.z );
	vec2 wallAt = vec2( dot( vSurfaceAt, frame.right ), dot( vSurfaceAt, frame.up ) );
	return spotAt( abs( frame.front.y ) > 0.97 ? flatAt : wallAt );
}

Surface weatheredWall( Frame frame, Spot spot, int layer, vec3 tint, float shade ) {
	Surface wall = photoSurface( layer, spot, frame, tint );
	float stain = cloudAt( spot, vec2( 0.043 ) );
	float streak = cloudAt( spot, vec2( 0.31, 0.024 ) );
	wall.colour *= shade * mix( 1.0, stain, WALL_STAINS ) * mix( 1.0, min( streak, 1.15 ), WALL_STREAKS );
	return wall;
}`;

export const SOLID_SURFACE = `Frame surfaceFrame = solidFrame( surfaceFront );
Surface painted = weatheredWall( surfaceFrame, solidSpot( surfaceFrame ), surfacePhoto, surfaceTint, surfaceShade );`;

export const BARK_SURFACE = `Frame surfaceFrame = wallFrame( normalize( surfaceFront + vec3( 0.001, 0.0, 0.0 ) ) );
Surface painted = photoSurface( surfacePhoto, spotAt( vSurfaceUv ), surfaceFrame, surfaceTint * surfaceShade );`;

export const PLAIN_SURFACE = `Surface painted = Surface( surfaceTint * surfaceShade, surfaceFront, 1.0, 1.0, 0.0, 1.0 );`;
