export const SOUND_COLOR = `
bool isSound( vec3 color ) {
  float low = min( color.r, min( color.g, color.b ) );
  float high = max( color.r, max( color.g, color.b ) );
  return color.r < 6e4 && color.g < 6e4 && color.b < 6e4 && low > - 6e4 && high < 6e4;
}`;

export const SCREEN_NOISE = `
float screenNoise( vec2 spot ) {
  return fract( 52.9829189 * fract( dot( spot, vec2( 0.06711056, 0.00583715 ) ) ) );
}`;
