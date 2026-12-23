/** Everything here is in metres from the eye: x east, y up, z south. */
const LAYERS = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uHeights, uMask;
// The eye's place in each size: in its repeating texture (xy) and in its window (zw).
uniform vec4 uGrid[5];
uniform float uInv[5];
float shareOf(int k, vec2 r) { return k == 4 ? 1.0 : textureLod(uMask, vec3(uGrid[k].zw + r * uInv[k], float(k)), 0.0).r; }
float post(int k, vec2 r) {
  vec2 g = (uGrid[k].xy + r * uInv[k]) * 512.0 - 0.5, f = floor(g);
  ivec2 i = ivec2(f), a = i & 511, b = (i + 1) & 511;
  f = g - f;
  return mix(mix(texelFetch(uHeights, ivec3(a, k), 0).r, texelFetch(uHeights, ivec3(b.x, a.y, k), 0).r, f.x),
             mix(texelFetch(uHeights, ivec3(a.x, b.y, k), 0).r, texelFetch(uHeights, ivec3(b, k), 0).r, f.x), f.y);
}
float ground(vec2 r, int start) {
  float left = 1.0, h = 0.0;
  for (int k = start; k < 5; k++) {
    float w = shareOf(k, r);
    if (w > 0.0) { h += left * w * post(k, r); left *= 1.0 - w; }
    if (left < 0.002) break;
  }
  return h;
}
`

/** Slopes, sunshine and open sky for one size, worked out from the heights whenever these or the Sun change. */
export const RELIEF_VERTEX = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`
export const RELIEF_FRAGMENT = /* glsl */ `
${LAYERS}
uniform int uLevel;
uniform vec4 uWindow; // where the window starts, from the eye, and which texel that is
uniform float uSpacing, uRound;
uniform vec3 uSun;

void main() {
  vec2 r = uWindow.xy + (mod(gl_FragCoord.xy - 0.5 - uWindow.zw, 512.0) + 0.5) * uSpacing;
  int k = uLevel;
  float h = ground(r, k), e = uSpacing;
  vec2 slope = vec2(ground(r + vec2(e, 0.0), k) - ground(r - vec2(e, 0.0), k), ground(r + vec2(0.0, e), k) - ground(r - vec2(0.0, e), k)) / (2.0 * e);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float lit = 0.0, flat_ = length(uSun.xz);
  if (uSun.y > -0.06) {
    vec2 way = uSun.xz / max(flat_, 1e-3);
    float rise = uSun.y / max(flat_, 1e-3), least = 1.0, t = e * 1.3;
    for (int i = 0; i < 34; i++) {
      float ray = h + e * 0.04 + t * rise + t * t / (2.0 * uRound);
      int far = clamp(int(log2(t / 40.0) * 0.5), 0, 4);
      least = min(least, (ray - ground(r + way * t, max(k, far))) / t);
      t *= 1.33;
      if (t > 90000.0) break;
    }
    lit = smoothstep(-0.007, 0.012, least);
  }
  float shut = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    vec2 way = vec2(cos(a), sin(a));
    float top = max(0.0, max((ground(r + way * e * 3.0, k) - h) / (e * 3.0), (ground(r + way * e * 9.0, k) - h) / (e * 9.0)));
    shut += top / sqrt(1.0 + top * top);
  }
  gl_FragColor = vec4(n.x * 0.5 + 0.5, n.z * 0.5 + 0.5, lit, 1.0 - shut / 8.0);
}
`

const LIGHT = /* glsl */ `
uniform vec3 uSun, uKey, uAir, uTint;
uniform float uMars, uDay, uLow, uGain;
vec3 toned(vec3 c) { return 1.0 - exp(-max(c, 0.0) * 1.15); }
/** Dust hangs in the air of Mars: butterscotch by day, and bluish close to a low Sun. */
vec3 skyOf(vec3 v) {
  float up = max(v.y, 0.0), mu = max(dot(v, uSun), 0.0), low = 1.0 - smoothstep(0.02, 0.4, uSun.y);
  vec3 c = mix(uAir, uAir * vec3(0.50, 0.46, 0.44), 1.0 - exp(-up * 2.6));
  c = mix(c, c * vec3(0.72, 0.62, 0.60), low * 0.8);
  c += mix(vec3(1.0, 0.90, 0.72), vec3(0.62, 0.80, 1.0), low) * (pow(mu, 9.0) * 0.16 + pow(mu, 90.0) * 0.34 + pow(mu, 900.0) * 0.6);
  return c * (0.004 + uDay);
}
`

export const SKY_FRAGMENT = /* glsl */ `
${LIGHT}
uniform mat4 uUnproject;
uniform float uThick; // how much air is left above
varying vec2 vAt;
void main() {
  vec4 far = uUnproject * vec4(vAt, 0.5, 1.0);
  vec3 v = normalize(far.xyz / far.w);
  // High up only a band along the edge of the planet is left.
  float path = min(1.0 / max(v.y + 0.12, 0.03), 14.0);
  float veil = 1.0 - exp(-path * uThick * 0.9);
  vec3 c = toned(skyOf(v));
  gl_FragColor = vec4(c * veil, veil * mix(0.62, 1.0, uDay));
  #include <colorspace_fragment>
}
`
export const SKY_VERTEX = /* glsl */ `varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`

export const GROUND_VERTEX = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
${LAYERS}
attribute vec3 aPatch;
uniform float uEyeY, uAbove, uRound, logDepthBufFC;
varying vec3 vRel;
varying float vHeight;
int startOf(float gap) { return clamp(int(floor((log2(gap) - 1.0) * 0.5 + 0.01)), 0, 4); }
void main() {
  vec2 g = position.xy, r = aPatch.xy + g * aPatch.z / 16.0;
  float gap = aPatch.z / 16.0;
  // Towards the end of its reach a patch takes on the shape of the coarser one next to it.
  float melt = clamp((length(vec3(r, uAbove)) / (5.0 * aPatch.z) - 0.8) / 0.2, 0.0, 1.0);
  r = aPatch.xy + (g - mod(g, 2.0) * melt) * gap;
  int a = startOf(gap), b = startOf(gap * 2.0);
  float h = ground(r, a);
  if (a != b && melt > 0.0) h = mix(h, ground(r, b), melt);
  vHeight = h;
  vRel = vec3(r.x, h - uEyeY - dot(r, r) / (2.0 * uRound), r.y);
  vec4 worldPosition = vec4(vRel, 1.0);
  vec3 transformedNormal = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0);
  #include <shadowmap_vertex>
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vRel, 1.0);
  gl_Position.z = (log2(max(1e-6, 1.0 + gl_Position.w)) * logDepthBufFC - 1.0) * gl_Position.w;
}
`

export const GROUND_FRAGMENT = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${LAYERS}
${LIGHT}
uniform sampler2DArray uColour, uRelief;
uniform sampler2D uDetail;
uniform vec4 uNear; // the eye's place in the two sizes of the pebble texture
uniform float uShow, uEdge, uGrit, uEyeY;
uniform vec2 uMiddle;
varying vec3 vRel;
varying float vHeight;
void main() {
  vec2 r = vRel.xz, dx = dFdx(r), dy = dFdy(r);
  float far = length(vRel), foot = sqrt(length(dx) * length(dy)) + 1e-5;
  vec3 v = vRel / far;

  vec3 c = vec3(0.0);
  float left = 1.0, res = 0.5;
  for (int k = 0; k < 5; k++) {
    if (k == 4 || foot < res * 5.0) {
      float w = shareOf(k, r) * left;
      if (w > 0.0) { c += w * textureGrad(uColour, vec3(uGrid[k].xy + r * uInv[k], float(k)), dx * uInv[k], dy * uInv[k]).rgb; left -= w; }
      if (left < 0.004) break;
    }
    res *= 4.0;
  }
  vec4 relief = vec4(0.0);
  left = 1.0; res = 2.0;
  for (int k = 0; k < 5; k++) {
    if (k == 4 || foot < res * 1.6) {
      float w = shareOf(k, r) * left;
      if (w > 0.0) { relief += w * textureLod(uRelief, vec3(uGrid[k].xy + r * uInv[k], float(k)), 0.0); left -= w; }
      if (left < 0.004) break;
    }
    res *= 4.0;
  }
  vec3 n = vec3(relief.r * 2.0 - 1.0, 0.0, relief.g * 2.0 - 1.0);
  n.y = sqrt(max(0.05, 1.0 - dot(n.xz, n.xz)));

  // Finer than any map from orbit: made up, and only close to you.
  float near = uGrit * (1.0 - smoothstep(25.0, 130.0, far));
  if (near > 0.0) {
    vec4 a = textureGrad(uDetail, uNear.xy + r / 3.7, dx / 3.7, dy / 3.7), b = textureGrad(uDetail, uNear.zw + r.yx / 17.0, dx.yx / 17.0, dy.yx / 17.0);
    float close = near * (1.0 - smoothstep(6.0, 40.0, far));
    n.xz += ((a.rg - 0.5) * close * 1.5 + (b.gr - 0.5) * near * 1.0);
    c *= 1.0 + ((a.b - 0.5) * close * 0.9 + (b.b - 0.5) * near * 0.7);
  }
  n = normalize(n);

  float shade = min(relief.b, far < 90.0 ? getShadowMask() : 1.0);
  float toSun = max(dot(n, uKey), 0.0);
  vec3 light;
  if (uMars > 0.5) {
    light = uLow > 0.5 ? vec3(0.0) : vec3(1.0, 0.93, 0.86) * toSun * shade * 1.25;
    light += uAir * relief.a * (0.42 + 0.12 * n.y) * (0.03 + uDay);
  } else {
    // Moon dust throws light back where it came from, so the ground looks flat and is brightest around your own shadow.
    float mu = max(dot(n, -v), 0.05), back = max(dot(-v, uKey), 0.0);
    float dusty = toSun / (toSun + mu) * 1.15 * (0.8 + 0.55 * pow(back, 6.0));
    light = vec3(1.0) * mix(toSun, dusty, 0.6) * shade + vec3(0.028, 0.030, 0.034) * relief.a;
  }
  // The maps are stretched to bring out differences in the rock. Eyes would see less colour.
  // Nothing there is green or violet, so where the maps say so it is an edge of the camera's strip.
  if (uMars > 0.5) { c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.72) * uTint; c.g = clamp(c.g, c.r * 0.5, c.r * 0.88); c.b = clamp(c.b, c.g * 0.45, c.g); }
  c *= light * uGain;
  if (uMars > 0.5) {
    float haze = 1.0 - exp(-far / 30000.0 * exp(-max(uEyeY, 0.0) / 11000.0));
    c = mix(c, skyOf(normalize(vec3(v.x, 0.02, v.z))), haze * 0.92);
  }
  float edge = 1.0 - smoothstep(92000.0, 124000.0, length(r - uMiddle));
  gl_FragColor = vec4(toned(c), uShow * mix(1.0, edge, uEdge));
  #include <colorspace_fragment>
}
`
