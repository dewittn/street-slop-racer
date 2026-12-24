import { isPattern } from "../car-shape/surfaces";

export const DAMAGE_INPUTS = `
attribute vec4 panel;
attribute vec4 dent;
attribute vec4 carState;
uniform vec4 crumpling;

float isPanelGone() { return panel.x > 0.5 ? mod( floor( carState.z / panel.x + 0.001 ), 2.0 ) : 0.0; }
vec2 dentPush() { return vec2( sin( dent.z ), - cos( dent.z ) ); }
float crushAt( vec3 p ) {
  if ( dent.w < 0.001 ) return 0.0;
  vec2 push = dentPush();
  vec2 from = p.xz - dent.xy;
  float deep = 1.0 - smoothstep( 0.0, crumpling.x, dot( from, push ) );
  float aside = abs( from.x * push.y - from.y * push.x );
  return deep * ( 1.0 - 0.7 * smoothstep( crumpling.y * 0.3, crumpling.y, aside ) );
}
vec3 damaged( vec3 p ) {
  float crush = crushAt( p );
  float turn = carState.y * 40.0;
  float fold = 0.6 * sin( dot( p, vec3( 6.1, 4.3, 9.7 ) ) + turn ) + 0.4 * sin( dot( p, vec3( - 12.7, 8.9, 5.3 ) ) - turn * 2.3 );
  vec3 moved = p + panel.yzw * isPanelGone();
  moved.xz += dentPush() * dent.w * crush * ( 1.0 + crumpling.z * fold );
  moved.y += dent.w * crush * crumpling.w * fold;
  return moved;
}`;

export const DAMAGED_POSITION = `
vec3 transformed = damaged( position );`;

export const CRUMPLED_NORMAL = `
#include <normal_fragment_begin>
if ( vHarm.x > 0.02 ) {
  vec3 creased = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
  normal = normalize( mix( normal, creased, smoothstep( 0.02, 0.2, vHarm.x ) ) );
  nonPerturbedNormal = normal;
}`;

export const HARM = `
float shardAt( vec2 p, out float edge ) {
  vec2 home = floor( p );
  float first = 9.0;
  float second = 9.0;
  float owner = 0.0;
  for ( int i = 0; i < 9; i++ ) {
    vec2 spot = home + vec2( float( i % 3 ), float( i / 3 ) ) - 1.0;
    float id = cell( vec3( spot, 3.0 + vState.y * 90.0 ) );
    float gap = length( spot + vec2( id, fract( id * 57.3 ) ) - p );
    if ( gap < first ) { second = first; first = gap; owner = id; } else second = min( second, gap );
  }
  edge = second - first;
  return owner;
}

void shatter( inout Dressing d ) {
  float edge;
  float shard = shardAt( ( abs( vBody.x ) > 0.66 ? vBody.zy : vBody.xy ) * 13.0, edge );
  if ( fract( shard * 7.7 ) < vHarm.z * 0.7 ) {
    d = Dressing( vec3( 0.006 ), 0.9, 0.0, 0.0, vec3( 0.0 ) );
    return;
  }
  float crack = ( 1.0 - smoothstep( 0.03, 0.09, edge ) ) * vHarm.z;
  d.color = mix( d.color, vec3( 0.42, 0.47, 0.48 ), crack * 0.8 + 0.12 * vHarm.z );
  d.roughness = mix( d.roughness, 0.5, crack );
}

void scrape( inout Dressing d ) {
  float crush = smoothstep( 0.08, 0.7, vHarm.x );
  float streaks = patches( vBody * vec3( 7.0, 58.0, 5.0 ) + vState.y * 60.0 );
  float worn = patches( vBody * 3.1 + vState.y * 30.0 );
  float scratched = 0.75 * crush * smoothstep( 0.55, 0.8, streaks * 0.6 + worn * 0.5 );
  d.color = mix( d.color * ( 1.0 - 0.35 * crush ), vec3( 0.2, 0.2, 0.21 ), scratched );
  d.roughness = mix( d.roughness, 0.62, max( scratched, crush * 0.4 ) );
  d.coat *= 1.0 - 0.7 * max( scratched, crush * 0.5 );
}

void hollowOut( inout Dressing d ) {
  float clutter = cell( floor( vBody * vec3( 11.0, 6.0, 9.0 ) ) + 2.0 );
  d = Dressing( vec3( 0.006 + 0.009 * clutter * clutter ), 0.85, 0.0, 0.0, vec3( 0.0 ) );
}`;

export const HURT_DRESSING = `
Dressing hurtSurface( vec3 color ) {
  if ( vHarm.y > 0.5 ) {
    Dressing bare;
    hollowOut( bare );
    return bare;
  }
  Dressing d = dressSurface( color );
  if ( ${isPattern("glass")} && vHarm.z > 0.01 ) shatter( d );
  if ( vHarm.x < 0.02 || ${isPattern("glass")} ) return d;
  scrape( d );
  if ( ${isPattern("head")} || ${isPattern("tail")} ) {
    float broken = smoothstep( 0.25, 0.4, vHarm.x );
    d.glow *= 1.0 - broken;
    d.color = mix( d.color, vec3( 0.03 ), broken * 0.7 );
  }
  return d;
}`;
