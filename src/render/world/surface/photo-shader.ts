export const SURFACE_VERTEX_INPUTS = `#include <common>
attribute vec4 surface;
varying vec4 vSurface;
varying vec2 vSurfaceUv;
varying vec3 vSurfaceAt;
varying vec3 vSurfaceNormal;`;

export const SURFACE_VERTEX = `#include <project_vertex>
vec4 surfaceAt = vec4( transformed, 1.0 );
vec3 surfaceNormal = objectNormal;
#ifdef USE_INSTANCING
	surfaceAt = instanceMatrix * surfaceAt;
	surfaceNormal = mat3( instanceMatrix ) * surfaceNormal;
#endif
vSurface = surface;
vSurfaceUv = uv;
vSurfaceAt = ( modelMatrix * surfaceAt ).xyz;
vSurfaceNormal = mat3( modelMatrix ) * surfaceNormal;`;

export const SURFACE_FRAGMENT_INPUTS = `#include <common>
uniform highp sampler2DArray photoColours;
uniform highp sampler2DArray photoReliefs;
uniform vec4 photoLook[ PHOTO_COUNT ];
varying vec4 vSurface;
varying vec2 vSurfaceUv;
varying vec3 vSurfaceAt;
varying vec3 vSurfaceNormal;

struct Surface {
	vec3 colour;
	vec3 normal;
	float roughness;
	float cavity;
	float glass;
	float sun;
};

struct Frame {
	vec3 right;
	vec3 up;
	vec3 front;
};

struct Spot {
	vec2 at;
	vec2 dx;
	vec2 dy;
};

Frame wallFrame( vec3 front ) {
	vec3 right = normalize( vec3( front.z, 0.0, - front.x ) );
	return Frame( right, cross( front, right ), front );
}

Frame groundFrame( vec3 front ) {
	vec3 right = normalize( vec3( 1.0, 0.0, 0.0 ) - front * front.x );
	return Frame( right, cross( front, right ), front );
}

Spot spotAt( vec2 metres ) {
	return Spot( metres, dFdx( metres ), dFdy( metres ) );
}

vec4 photoTexel( int layer, Spot spot, float scale ) {
	return textureGrad( photoColours, vec3( spot.at * scale, float( layer ) ), spot.dx * scale, spot.dy * scale );
}

float cloudAt( Spot spot, vec2 scale ) {
	vec3 at = vec3( spot.at * scale, float( CLOUD_PHOTO ) );
	return textureGrad( photoColours, at, spot.dx * scale, spot.dy * scale ).g * PHOTO_GAIN;
}

Surface photoSurface( int layer, Spot spot, Frame frame, vec3 tint ) {
	vec4 look = photoLook[ layer ];
	vec4 colour = photoTexel( layer, spot, look.x );
	vec4 relief = textureGrad( photoReliefs, vec3( spot.at * look.x, float( layer ) ), spot.dx * look.x, spot.dy * look.x );
	vec2 slope = ( relief.xy * 2.0 - 1.0 ) * look.y;
	vec3 normal = normalize( frame.right * slope.x + frame.up * slope.y + frame.front );
	vec3 shown = mix( vec3( 1.0 ), colour.rgb * PHOTO_GAIN, look.w );
	return Surface( shown * tint, normal, min( 1.0, relief.z * look.z ), colour.a, 0.0, 1.0 );
}

Surface blendSurfaces( Surface a, Surface b, float t ) {
	return Surface( mix( a.colour, b.colour, t ), mix( a.normal, b.normal, t ), mix( a.roughness, b.roughness, t ), mix( a.cavity, b.cavity, t ), mix( a.glass, b.glass, t ), mix( a.sun, b.sun, t ) );
}

vec4 scatter( vec3 p ) {
	vec4 q = fract( vec4( p.xyzx ) * vec4( 0.1031, 0.1030, 0.0973, 0.1099 ) );
	q += dot( q, q.wzxy + 33.33 );
	return fract( ( q.xxyz + q.yzzw ) * q.zywx );
}

float within( float edge, float px ) {
	return clamp( 0.5 - edge / px, 0.0, 1.0 );
}

float strip( float offset, float reach, float px ) {
	return min( within( abs( offset ) - reach, px ), min( 1.0, 2.0 * reach / px ) );
}

float boxed( vec2 p, vec2 reach, vec2 px ) {
	return strip( p.x, reach.x, px.x ) * strip( p.y, reach.y, px.y );
}`;

export const SUN_DIRECTION = `vec3 sunAt = vec3( 0.0, 1.0, 0.0 );
#if NUM_SUN_LIGHTS > 0
	sunAt = ( vec4( sunLights[ 0 ].direction, 0.0 ) * viewMatrix ).xyz;
#elif NUM_DIR_LIGHTS > 0
	sunAt = ( vec4( directionalLights[ 0 ].direction, 0.0 ) * viewMatrix ).xyz;
#endif
vec3 surfaceFront = normalize( vSurfaceNormal );
vec3 surfaceTint = vColor.rgb;
int surfacePhoto = int( vSurface.x + 0.5 );
int surfacePattern = int( vSurface.z + 0.5 );
float surfaceSeed = floor( vSurface.w + 0.5 );
float surfaceShade = max( vSurface.y, 0.0 ) / 200.0;`;

export const SURFACE_COLOUR = "diffuseColor.rgb *= max( painted.colour, 0.0 );";
export const SURFACE_ROUGHNESS = "float roughnessFactor = roughness * painted.roughness;";
export const SURFACE_NORMAL = "normal = normalize( ( viewMatrix * vec4( painted.normal, 0.0 ) ).xyz );";

export const SURFACE_GLASS = `#include <lights_physical_fragment>
material.roughness = mix( material.roughness, max( roughnessFactor, 0.045 ), painted.glass );
material.specularColor = mix( material.specularColor, vec3( GLASS_REFLECTANCE ), painted.glass );
material.specularColorBlended = mix( material.specularColorBlended, vec3( GLASS_REFLECTANCE ), painted.glass );`;

export const SURFACE_SUN = `#include <lights_fragment_begin>
reflectedLight.directDiffuse *= painted.sun;
reflectedLight.directSpecular *= painted.sun;`;

export const SURFACE_CAVITY = `reflectedLight.indirectDiffuse *= painted.cavity;
reflectedLight.indirectSpecular *= mix( painted.cavity * painted.cavity, 1.0, painted.glass );
reflectedLight.directDiffuse *= mix( painted.cavity, 1.0, 0.6 );`;
