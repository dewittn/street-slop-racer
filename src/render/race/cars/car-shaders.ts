import bodies from "../../../../config/car-bodies.json";
import { SOUND_COLOR } from "../../shader-functions";
import { float, floats } from "../../shader-text";
import { isPattern } from "../car-shape/surfaces";
import { DAMAGE_INPUTS, HARM, HURT_DRESSING } from "./damage-shaders";
import { GLYPH_COUNT, glyphNumbers } from "./plate-glyphs";

export const VERTEX_INPUTS = `
attribute vec4 finish;
attribute vec4 detail;
attribute vec4 cabin;
attribute vec3 carPaint;
${DAMAGE_INPUTS}
varying vec4 vFinish;
varying vec4 vDetail;
varying vec4 vCabin;
varying vec3 vBody;
varying vec3 vBodyEye;
varying vec2 vState;
varying vec3 vHarm;
void main() {`;

export const VERTEX_COLOR = `
#include <color_vertex>
vColor.rgb *= mix( vec3( 1.0 ), carPaint, finish.x );
vFinish = finish;
vDetail = detail;
vCabin = cabin;
vBody = position;
vBodyEye = transpose( mat3( instanceMatrix ) ) * ( cameraPosition - instanceMatrix[ 3 ].xyz );
vState = carState.xy;
vHarm = vec3( crushAt( position ) * min( 1.0, dent.w * 3.0 ), isPanelGone(), carState.w );`;

export const SURROUNDINGS = `
uniform samplerCube surroundings;
uniform float blurriest;
uniform float fill;
uniform float gloss;
${SOUND_COLOR}
vec3 soundLight( vec3 light ) { return isSound( light ) ? max( light, 0.0 ) : vec3( 0.15 ); }
vec3 surroundingLight( vec3 direction, float roughness ) {
  return soundLight( textureLod( surroundings, direction, blurriest * sqrt( roughness ) ).rgb );
}
vec3 getIBLIrradiance( const in vec3 normal ) {
  return PI * fill * soundLight( textureLod( surroundings, inverseTransformDirection( normal, viewMatrix ), blurriest - 0.5 ).rgb );
}
vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
  vec3 bounced = normalize( mix( reflect( - viewDir, normal ), normal, roughness * roughness ) );
  return gloss * surroundingLight( inverseTransformDirection( bounced, viewMatrix ), roughness );
}`;

const HELPERS = `
varying vec4 vFinish;
varying vec4 vDetail;
varying vec4 vCabin;
varying vec3 vBody;
varying vec3 vBodyEye;
varying vec2 vState;
varying vec3 vHarm;
uniform vec2 headGlow;
uniform vec2 tailGlow;
uniform vec4 grime;
uniform vec3 grimeColor;
uniform float flake;
uniform sampler2D glyphs;
uniform vec2 beacon;

struct Dressing { vec3 color; float roughness; float metalness; float coat; vec3 glow; };

bool isPattern( float code ) { return abs( vFinish.w - code ) < 0.5; }
float cell( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float patches( vec3 p ) {
  vec3 i = floor( p );
  vec3 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  vec4 low = vec4( cell( i ), cell( i + vec3( 1, 0, 0 ) ), cell( i + vec3( 0, 1, 0 ) ), cell( i + vec3( 1, 1, 0 ) ) );
  vec4 high = vec4( cell( i + vec3( 0, 0, 1 ) ), cell( i + vec3( 1, 0, 1 ) ), cell( i + vec3( 0, 1, 1 ) ), cell( i + vec3( 1, 1, 1 ) ) );
  vec4 mixed = mix( low, high, f.z );
  return mix( mix( mixed.x, mixed.y, f.x ), mix( mixed.z, mixed.w, f.x ), f.y );
}
float inside( float gap ) { float soft = fwidth( gap ) + 1e-5; return smoothstep( - soft, soft, gap ); }`;

const PAINT = `
void dressPaint( inout Dressing d ) {
  float grain = cell( floor( vBody * 420.0 ) );
  float close = 1.0 - smoothstep( 0.0006, 0.003, length( fwidth( vBody ) ) );
  d.color *= 1.0 + ( grain - 0.5 ) * flake * close;
  float low = 1.0 - smoothstep( grime.x, grime.y, vBody.y );
  float dust = low * ( 0.35 + 0.65 * patches( vBody * vec3( 5.0, 9.0, 3.0 ) + vState.y * 40.0 ) ) * grime.z * vFinish.x;
  d.color = mix( d.color, grimeColor, dust );
  d.roughness = mix( d.roughness, 0.8, dust );
  d.coat = max( vFinish.x, step( vFinish.y, 0.1 ) ) * ( 1.0 - dust * grime.w );
}`;

const LAMPS = `
vec2 sunken( float depth ) {
  vec3 ray = normalize( vBody - vBodyEye );
  return vDetail.xy + ray.xy / max( abs( ray.z ), 0.35 ) * depth;
}
float toEdge( vec2 spot ) { return min( vDetail.z - abs( spot.x ), vDetail.w - abs( spot.y ) ); }

void dressTail( inout Dressing d ) {
  float edge = toEdge( vDetail.xy );
  vec2 deep = sunken( 0.05 );
  float back = mix( 0.3, 1.0, inside( toEdge( deep ) - 0.012 ) );
  float lens = inside( edge - 0.007 );
  float bar = lens * ( 1.0 - inside( edge - 0.024 ) );
  vec2 facet = abs( fract( deep / 0.022 ) - 0.5 );
  float sparkle = 0.3 + 1.1 * ( 0.5 - max( facet.x, facet.y ) );
  d.color = mix( vec3( 0.012 ), d.color * sparkle * back, lens );
  d.glow = vec3( 1.0, 0.012, 0.006 ) * ( bar * tailGlow.x + lens * vState.x * tailGlow.y * ( 0.3 + bar + sparkle * 0.5 ) * back );
  d.coat = 1.0;
}

void dressHead( inout Dressing d ) {
  if ( vDetail.w < 0.001 ) { d.glow = d.color * headGlow.y; return; }
  float count = clamp( floor( vDetail.z / vDetail.w + 0.5 ), 1.0, 3.0 );
  vec2 deep = sunken( 0.05 );
  float back = inside( toEdge( deep ) );
  float across = ( deep.x / vDetail.z * 0.5 + 0.5 ) * count;
  vec2 spot = vec2( ( fract( across ) - 0.5 ) * 2.0 * vDetail.z / count, deep.y ) / min( vDetail.w, vDetail.z / count );
  float radius = length( spot );
  float bowl = inside( 0.86 - radius ) * back;
  float lens = inside( 0.5 - radius ) * back;
  float strip = inside( 0.16 * vDetail.w - abs( vDetail.y + vDetail.w * 0.78 ) );
  d.color = mix( vec3( 0.05 ), vec3( 0.55 ), bowl * smoothstep( 0.45, 0.86, radius ) );
  d.color = mix( d.color, vec3( 0.14, 0.15, 0.17 ), lens );
  d.metalness = 0.85 * bowl * ( 1.0 - lens );
  d.roughness = 0.16;
  d.glow = vec3( 1.0, 0.96, 0.88 ) * ( strip * headGlow.x + lens * smoothstep( 0.5, 0.0, radius ) * headGlow.y );
  d.coat = 1.0;
}`;

const FITTINGS = `
void dressPlate( inout Dressing d ) {
  if ( vDetail.w < 0.001 ) return;
  vec2 place = vDetail.xy / vDetail.zw;
  float slot = ( place.x / 0.86 * 0.5 + 0.5 ) * 7.0;
  float index = floor( slot );
  bool isLetter = index > 0.5 && index < 3.5;
  float pick = cell( vec3( index + 3.0, vState.y * 977.0, 5.0 ) );
  float glyph = isLetter ? 10.0 + floor( pick * 25.99 ) : floor( pick * 9.99 );
  vec2 spot = vec2( ( glyph + fract( slot ) ) / 36.0, place.y / 0.72 * 0.5 + 0.5 );
  float isOn = step( abs( place.x ), 0.86 ) * step( abs( place.y ), 0.72 );
  float ink = textureGrad( glyphs, spot, dFdx( vDetail.xy ) * 0.6, dFdy( vDetail.xy ) * 3.0 ).r * isOn;
  d.color = mix( d.color, vec3( 0.02, 0.035, 0.1 ), ink );
  d.color *= 0.55 + 0.45 * inside( min( vDetail.z - abs( vDetail.x ), vDetail.w - abs( vDetail.y ) ) - 0.004 );
}

void dressGrille( inout Dressing d ) {
  vec2 lattice = vec2( vDetail.x + vDetail.y, vDetail.x - vDetail.y ) / 0.02;
  vec2 gap = 0.5 - abs( fract( lattice ) - 0.5 );
  float blur = clamp( length( fwidth( lattice ) ), 0.0, 1.0 );
  float strut = mix( 1.0 - smoothstep( 0.1, 0.2, min( gap.x, gap.y ) ), 0.32, blur );
  d.color = mix( vec3( 0.004 ), vec3( 0.045 ), strut );
  d.metalness = 0.0;
  d.roughness = mix( 1.0, 0.45, strut );
}

void dressTyre( inout Dressing d ) {
  float radius = length( vBody.yz );
  float turn = atan( vBody.y, vBody.z ) / 6.2831853;
  float tread = smoothstep( 0.955, 0.975, radius );
  float rib = smoothstep( 0.06, 0.1, abs( fract( vBody.x * 4.0 + 0.5 ) - 0.5 ) );
  float cut = smoothstep( 0.1, 0.18, abs( fract( turn * 54.0 + abs( vBody.x ) * 1.4 ) - 0.5 ) );
  float ring = smoothstep( 0.0, 0.012, abs( radius - 0.9 ) ) * smoothstep( 0.0, 0.01, abs( radius - 0.76 ) );
  d.color *= mix( 0.75 + 0.25 * ring, 0.3 + 0.9 * rib * mix( 1.0, cut, 0.6 ), tread );
  float worn = 0.5 + 0.5 * sin( turn * 18.849556 + vBody.x * 2.0 );
  d.color = mix( d.color, grimeColor, 0.12 + tread * ( 0.04 + 0.3 * worn * worn ) );
}`;

const BADGE_GLYPHS = glyphNumbers(bodies.badge);
const BADGE_LENGTH = float(BADGE_GLYPHS.length, 1);

const BADGE = `
const float BADGE[ ${BADGE_GLYPHS.length} ] = float[ ${BADGE_GLYPHS.length} ]( ${floats(BADGE_GLYPHS, 1)} );
void dressBadge( inout Dressing d ) {
  vec2 way = vBody.z > 1.2 ? vec2( 1.0, - 1.0 ) : vec2( vBody.x > 0.0 ? - 1.0 : 1.0, 1.0 );
  vec2 place = ( vDetail.xy * way / vDetail.zw * 0.5 + 0.5 ) * vec2( ${BADGE_LENGTH}, 1.0 );
  float index = clamp( floor( place.x ), 0.0, ${BADGE_LENGTH} - 1.0 );
  vec2 toAtlas = vec2( 1.0 / ${float(GLYPH_COUNT, 1)}, 1.0 );
  vec2 spot = vec2( BADGE[ int( index ) ] + place.x - index, place.y ) * toAtlas;
  float ink = textureGrad( glyphs, spot, dFdx( place ) * toAtlas, dFdy( place ) * toAtlas ).r;
  d.color = mix( d.color, vec3( d.color.g > 0.3 ? 0.02 : 0.85 ), ink );
}

void dressBeacon( inout Dressing d ) {
  float power = vBody.x < 0.0 ? beacon.x : beacon.y;
  d.glow = d.color * power;
  d.color *= 0.35;
  d.coat = 1.0;
}`;

const GLASS = `
float seatAt( vec3 from, vec3 ray, float z, float reach ) {
  float along = ( z - from.z ) / ray.z;
  if ( along < 0.0 || along > reach ) return 0.0;
  vec3 at = from + ray * along;
  vec2 middle = vec2( abs( at.x ) - 0.36, at.y - vCabin.x );
  float rest = inside( 1.0 - length( ( middle - vec2( 0.0, 0.13 ) ) / vec2( 0.13, 0.1 ) ) );
  float back = inside( 1.0 - length( ( middle + vec2( 0.0, 0.2 ) ) / vec2( 0.25, 0.27 ) ) );
  return max( rest, back );
}

void dressGlass( inout Dressing d ) {
  vec3 ray = normalize( vBody - vBodyEye );
  vec3 low = vec3( - 0.68, vCabin.x - 0.5, vCabin.z + 0.25 );
  vec3 high = vec3( 0.68, vCabin.y - 0.04, vCabin.w - 0.1 );
  vec3 toWalls = ( mix( low, high, step( 0.0, ray ) ) - vBody ) / ( ray + sign( ray ) * 1e-4 );
  float reach = max( min( toWalls.x, min( toWalls.y, toWalls.z ) ), 0.0 );
  vec3 leaves = vBody + ray * reach;
  float height = ( leaves.y - vCabin.x ) / ( vCabin.y - vCabin.x );
  float isOpen = inside( height - 0.12 ) * inside( 0.84 - height ) * step( 0.05, reach );
  float length01 = ( leaves.z - vCabin.z ) / ( vCabin.w - vCabin.z );
  isOpen *= mix( 1.0, inside( abs( length01 - 0.52 ) - 0.035 ), step( toWalls.x, toWalls.z ) );
  float seats = max( seatAt( vBody, ray, mix( vCabin.z, vCabin.w, 0.46 ), reach ), seatAt( vBody, ray, mix( vCabin.z, vCabin.w, 0.72 ), reach ) );
  vec3 outward = inverseTransformDirection( normalize( - vViewPosition ), viewMatrix );
  vec3 beyond = surroundingLight( outward, 0.03 );
  vec3 upholstery = vec3( 0.014, 0.014, 0.015 ) * ( 1.0 - 0.5 * seats );
  d.glow = mix( upholstery, beyond * d.color, isOpen * ( 1.0 - seats * 0.94 ) );
  d.color = vec3( 0.004 );
  d.metalness = 0.0;
  d.roughness = 0.04;
  d.coat = 1.0;
}`;

const DRESS = `
Dressing dressSurface( vec3 color ) {
  Dressing d = Dressing( color, vFinish.y, vFinish.z, 0.0, vec3( 0.0 ) );
  dressPaint( d );
  if ( ${isPattern("head")} ) dressHead( d );
  else if ( ${isPattern("tail")} ) dressTail( d );
  else if ( ${isPattern("plate")} ) dressPlate( d );
  else if ( ${isPattern("grille")} ) dressGrille( d );
  else if ( ${isPattern("glass")} ) dressGlass( d );
  else if ( ${isPattern("tyre")} ) dressTyre( d );
  else if ( ${isPattern("glow")} ) d.glow = color * headGlow.x;
  else if ( ${isPattern("badge")} ) dressBadge( d );
  else if ( ${isPattern("beacon")} ) dressBeacon( d );
  return d;
}`;

export const FRAGMENT_INPUTS = [HELPERS, PAINT, LAMPS, FITTINGS, BADGE, GLASS, DRESS, HARM, HURT_DRESSING, "void main() {"].join("\n");

export const FRAGMENT_COLOR = `
#include <color_fragment>
Dressing dressing = hurtSurface( diffuseColor.rgb );
diffuseColor.rgb = dressing.color;`;

export const FRAGMENT_GLOW = `
#include <emissivemap_fragment>
totalEmissiveRadiance += dressing.glow;`;

export const FRAGMENT_COAT = `
#include <lights_physical_fragment>
material.clearcoat *= dressing.coat;`;
