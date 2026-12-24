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
uniform float uDay, uLow, uGain, uCloud;
uniform int uKind; // 0 no air, 1 dusty, 2 thick and orange, 3 blue
vec3 toned(vec3 c) { return 1.0 - exp(-max(c, 0.0) * 1.15); }
/** Dust hangs in the air of Mars: butterscotch by day, and bluish close to a low Sun. */
vec3 cloudOf(float up) { return mix(vec3(0.74, 0.56, 0.32), vec3(1.05, 0.90, 0.62), up) * (0.004 + uDay); }
vec3 skyOf(vec3 v) {
  float up = max(v.y, 0.0), mu = max(dot(v, uSun), 0.0), low = 1.0 - smoothstep(0.02, 0.4, uSun.y);
  if (uKind == 2) {
    // Thick air spreads the light all over the sky, and takes the blue out of it. The Sun is only a brighter side.
    vec3 c = mix(vec3(0.46, 0.235, 0.072), vec3(0.80, 0.47, 0.175), smoothstep(0.0, 0.85, up)) + vec3(0.16, 0.09, 0.03) * mu * mu;
    // At night the hot ground itself glows, too faintly for eyes but not for a camera.
    c = c * (0.004 + uDay) + vec3(0.034, 0.0075, 0.0016) * (1.0 - up * 0.7) * (1.0 - uDay);
    return mix(c, cloudOf(v.y * 0.5 + 0.5), uCloud);
  }
  if (uKind == 3) {
    float side = pow(max(dot(normalize(vec3(v.x, 0.0, v.z) + 1e-4), normalize(vec3(uSun.x, 0.0, uSun.z) + 1e-4)) * 0.5 + 0.5, 0.0), 2.0);
    vec3 c = mix(vec3(0.56, 0.70, 0.88), vec3(0.085, 0.21, 0.54), 1.0 - exp(-up * 3.4));
    float dusk = 1.0 - smoothstep(-0.02, 0.22, uSun.y);
    c = mix(c, mix(vec3(0.42, 0.40, 0.56), vec3(1.05, 0.50, 0.20), side) * exp(-up * 3.0) + vec3(0.05, 0.09, 0.22), dusk * 0.85);
    c += mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.62, 0.32), dusk) * (pow(mu, 12.0) * 0.10 + pow(mu, 120.0) * 0.30 + pow(mu, 2500.0) * 3.0);
    return c * (0.0025 + uDay);
  }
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
  // From high up the clouds of Venus are only below you, and lower down they are all around.
  if (uKind == 2) veil = max(1.0 - exp(-path * uThick * 40.0), uCloud);
  gl_FragColor = vec4(c * veil, veil * mix(uKind == 2 ? 1.0 : 0.62, 1.0, uDay));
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
  if (uKind == 3) {
    light = uLow > 0.5 ? vec3(0.0) : mix(vec3(1.0, 0.60, 0.34), vec3(1.0, 0.95, 0.86), smoothstep(0.0, 0.35, uSun.y)) * toSun * shade * 1.35;
    light += mix(vec3(0.20, 0.27, 0.42), vec3(0.30, 0.25, 0.22), 0.3 - 0.3 * n.y) * relief.a * (0.012 + uDay);
    if (uLow > 0.5) light += vec3(0.020, 0.024, 0.034) * toSun * shade;
  } else if (uKind == 2) {
    light = vec3(1.0, 0.60, 0.27) * relief.a * relief.a * (0.34 + 0.5 * n.y * n.y) * (0.62 + 0.85 * toSun) * uDay + vec3(0.085, 0.015, 0.0028) * (1.0 - uDay) * (1.15 - 0.4 * relief.a);
  } else if (uKind == 1) {
    light = uLow > 0.5 ? vec3(0.0) : vec3(1.0, 0.93, 0.86) * toSun * shade * 1.25;
    light += uAir * relief.a * (0.42 + 0.12 * n.y) * (0.03 + uDay);
  } else {
    // Moon dust throws light back where it came from, so the ground looks flat and is brightest around your own shadow.
    float mu = max(dot(n, -v), 0.05), back = max(dot(-v, uKey), 0.0);
    float dusty = toSun / (toSun + mu) * 1.15 * (0.8 + 0.55 * pow(back, 6.0));
    light = vec3(1.0) * mix(toSun, dusty, 0.6) * shade * (1.0 - uLow) + vec3(0.028, 0.030, 0.034) * relief.a;
    c *= uTint;
  }
  // The maps are stretched to bring out differences in the rock. Eyes would see less colour.
  // Nothing there is green or violet, so where the maps say so it is an edge of the camera's strip.
  if (uKind == 2) c = mix(vec3(0.11), vec3(0.34), c.g) * uTint;
  if (uKind == 3) {
    // The planes flew in the morning. Their blue shadows are lifted a little, or they would lie there all day.
    float deep = 1.0 - smoothstep(0.02, 0.11, dot(c, vec3(0.3, 0.59, 0.11)));
    c = mix(vec3(c.rg, min(c.b, (c.r + c.g) * 0.5)), vec3(0.17, 0.135, 0.105), deep * 0.5);
  }
  if (uKind == 3) c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.45) * uTint * vec3(1.10, 0.98, 0.82);
  if (uKind == 1) { c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.72) * uTint; c.g = clamp(c.g, c.r * 0.5, c.r * 0.88); c.b = clamp(c.b, c.g * 0.45, c.g); }
  c *= light * uGain;
  if (uKind > 0) {
    float clear = uKind == 1 ? 30000.0 : uKind == 2 ? 42000.0 : 95000.0, high = uKind == 1 ? 11000.0 : uKind == 2 ? 16000.0 : 8500.0;
    float haze = 1.0 - exp(-far / clear * exp(-max(uEyeY, 0.0) / high));
    c = mix(c, skyOf(normalize(vec3(v.x, 0.02, v.z))), haze * (uKind == 3 ? 0.8 : 0.92));
    c = mix(c, cloudOf(v.y * 0.5 + 0.5), uCloud);
  }
  float edge = 1.0 - smoothstep(92000.0, 124000.0, length(r - uMiddle));
  gl_FragColor = vec4(toned(c), uShow * mix(1.0, edge, uEdge));
  #include <colorspace_fragment>
}
`

/** Clouds of a planet without ground, followed along each line of sight through three layers of them. */
export const CLOUD_FRAGMENT = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform sampler2D uHistory;
uniform mat4 uUnproject, uBefore;
uniform vec3 uMoved, uSun, uLit[3], uDim[3], uMurk[5];
uniform float uFar, uKeep, uFrame, uSpread, uH, uRound, uDay, uFlash, uTall, uUnder[3], uTop[3], uCover[3], uWide[3], uThick[3], uLevel[5];
uniform vec2 uAt;
varying vec2 vAt;
// Which of the five depths a height lies between.
float depthOf(float y) {
  if (y > uLevel[1]) return clamp((uLevel[0] - y) / (uLevel[0] - uLevel[1]), 0.0, 1.0);
  if (y > uLevel[2]) return 1.0 + (uLevel[1] - y) / (uLevel[1] - uLevel[2]);
  if (y > uLevel[3]) return 2.0 + (uLevel[2] - y) / (uLevel[2] - uLevel[3]);
  return 3.0 + clamp((uLevel[3] - y) / (uLevel[3] - uLevel[4]), 0.0, 1.0);
}
vec3 murk(float d) { return d < 1.0 ? mix(uMurk[0], uMurk[1], d) : d < 2.0 ? mix(uMurk[1], uMurk[2], d - 1.0) : d < 3.0 ? mix(uMurk[2], uMurk[3], d - 2.0) : mix(uMurk[3], uMurk[4], d - 3.0); }
// How far you can see, in metres.
float clear(float d) { return d < 1.0 ? mix(1100000.0, 420000.0, d) : d < 2.0 ? mix(420000.0, 170000.0, d - 1.0) : d < 3.0 ? mix(170000.0, 70000.0, d - 2.0) : mix(70000.0, 14000.0, d - 3.0); }
vec3 air(float y, vec3 v, float mu) {
  float d = depthOf(y + v.y * 9000.0);
  vec3 c = murk(d) * (0.78 + 0.34 * v.y);
  // Around the Sun the air is brighter, less so the deeper you are.
  c += uMurk[1] * (pow(mu, 6.0) * 0.20 + pow(mu, 60.0) * 0.35) * exp(-d * 1.1);
  return c;
}
float shape(int i, vec3 p, float y, float lod, out float high) {
  high = clamp((y - uUnder[i]) / (uTop[i] - uUnder[i]), 0.0, 1.0);
  float w = uWide[i];
  // Long winds pull the cover into bands from east to west.
  float band = textureLod(uNoise, vec3(p.x / (w * 34.0), 0.13 + float(i) * 0.37, p.z / (w * 9.0)), max(0.0, lod - 3.2)).r;
  float body = textureLod(uNoise, vec3(p.x / (w * 5.2), (y - uUnder[i]) / (w * 5.2) + float(i) * 0.29, p.z / (w * 3.7)), lod).r;
  float cover = clamp(uCover[i] + (band - 0.5) * 1.1, 0.03, 0.97);
  // Flat undersides, and tops that reach as high as there is cloud to hold them up.
  return clamp((body - (1.0 - cover) * 0.78 - high * high * 0.42) * 4.5, 0.0, 1.0) * smoothstep(0.0, 0.05, high) * smoothstep(1.0, 0.9, high);
}
void main() {
  vec4 q = uUnproject * vec4(vAt, 0.5, 1.0);
  vec3 v = normalize(q.xyz / q.w);
  float mu = max(dot(v, uSun), 0.0), k = max(1e-12, (1.0 - v.y * v.y) / (2.0 * uRound));
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uFrame * 0.61803399);
  bool down = v.y < 0.0;
  vec3 sum = vec3(0.0);
  float left = 1.0, at = 0.0;
  // Sunlight that gets through at a low angle is weaker and warmer.
  vec3 sunny = mix(vec3(1.0, 0.72, 0.50), vec3(1.0, 0.97, 0.92), smoothstep(0.0, 0.35, uSun.y));
  for (int n = 0; n < 3; n++) {
    int i = down ? n : 2 - n;
    float lo = uUnder[i], hi = uTop[i], enter, leave;
    // Where the line meets the bottom and top of the layer, on a round planet.
    float a = v.y * v.y - 4.0 * k * (uH - hi), b = v.y * v.y - 4.0 * k * (uH - lo);
    if (down) {
      if (uH < lo) continue;
      if (uH > hi && a < 0.0) continue;
      enter = uH > hi ? (-v.y - sqrt(a)) / (2.0 * k) : 0.0;
      leave = b >= 0.0 ? (-v.y - sqrt(b)) / (2.0 * k) : (-v.y + sqrt(max(a, 0.0))) / (2.0 * k);
    } else {
      if (uH > hi) continue;
      enter = uH < lo ? (-v.y + sqrt(max(b, 0.0))) / (2.0 * k) : 0.0;
      leave = (-v.y + sqrt(max(a, 0.0))) / (2.0 * k);
    }
    if (enter > 2.5e6 && uH < 200000.0) continue;
    leave = min(leave, enter + 420000.0);
    // The air on the way there.
    // What you see of it is mostly the near part.
    float go = max(0.0, enter - at), see = clear(depthOf(uH + at * v.y)), ya = uH + (at + min(go * 0.5, see * 0.4)) * v.y, f = 1.0 - exp(-go / see);
    sum += left * f * air(ya, v, mu); left *= 1.0 - f;
    float span = leave - enter, sink = depthOf(lo) * 0.36, light = exp(-sink);
    float t = enter;
    for (int s = 0; s < STEPS; s++) {
      float g = (float(s) + grain) / float(STEPS), far = enter + span * g * g * (1.6 - 0.6 * g), wide = max(1.0, far - t);
      if (left < 0.02) break;
      vec3 p = v * far; p.xz += uAt;
      float y = uH + far * v.y + far * far * k, high, lod = log2(max(1.0, far * uSpread * 64.0 / (uWide[i] * 4.0)));
      float d = shape(i, p, y, lod, high);
      if (d > 0.0) {
        float fine = textureLod(uNoise, vec3(p.x, y * 1.3, p.z) / (uWide[i] * 0.85), lod + 2.4).g * 0.62 + textureLod(uNoise, vec3(p.z, y * 1.2, -p.x) / (uWide[i] * 0.27), lod + 4.0).g * 0.38;
        d = clamp((d - (1.0 - fine) * 0.74) / 0.5, 0.0, 1.0);
      }
      if (d > 0.004) {
        float dense = d * uThick[i] * 1.5e-3, up, tall = hi - lo;
        // How much cloud lies between here and the Sun.
        vec3 toward = uSun; toward.y = max(toward.y, 0.12); toward = normalize(toward);
        float shade = shape(i, p + toward * tall * 0.10, y + toward.y * tall * 0.10, lod + 0.5, up) * 0.5 + shape(i, p + toward * tall * 0.34, y + toward.y * tall * 0.34, lod + 1.0, up);
        float lit = exp(-shade * uThick[i] * 2.7) * (0.35 + 0.65 * high);
        float edge = 0.75 + 1.5 * pow(mu, 9.0) * exp(-d * 5.0);
        vec3 c = mix(uDim[i], uLit[i], clamp(lit * 0.7 + high * 0.35, 0.0, 1.0)) * (0.17 + 0.33 * high) + uLit[i] * sunny * lit * edge * 1.25;
        c *= light;
        c += vec3(0.55, 0.68, 1.0) * uFlash * float(i == 2) * 0.55 * (1.0 - high) * textureLod(uNoise, vec3(p.xz / 700000.0, uFrame * 0.0), 2.0).r;
        float gone = 1.0 - exp(-dense * wide);
        // Haze over the cloud, counted from where the layer began.
        float h = 1.0 - exp(-(far - enter) / clear(depthOf(y)));
        sum += left * gone * mix(c, air(y, v, mu), h);
        left *= 1.0 - gone;
      }
      t = far;
    }
    float into = uH + enter * v.y, see2 = clear(depthOf(into)), f2 = 1.0 - exp(-span / see2);
    sum += left * f2 * air(into + v.y * min(span * 0.5, see2 * 0.4), v, mu); left *= 1.0 - f2;
    at = leave;
  }
  if (depthOf(uH) > 1.2 || down && depthOf(uH) > 0.25 || v.y * v.y - 4.0 * k * (uH - uLevel[4]) > 0.0 && down) {
    // Nothing further on but air: darker below, lighter above, and never quite even.
    float see = clear(depthOf(uH)), steep = smoothstep(0.0, 0.22, abs(v.y)), y = mix(uH, min(uH, uTop[2] + 30000.0), steep) + v.y * min(see * 0.4, 90000.0);
    vec3 c = air(y, v, mu);
    for (int s = 0; s < 4; s++) {
      vec3 p = v * see * (0.03 + 0.09 * float(s * s) + 0.03 * grain); p.xz += uAt; p.y += uH;
      float w = textureLod(uNoise, p / vec3(120000.0, 26000.0, 90000.0), 1.0).r * 0.6 + textureLod(uNoise, p / vec3(30000.0, 9000.0, 24000.0) + 0.4, 1.5).r * 0.4;
      c *= 1.0 + (w - 0.44) * (0.62 - 0.09 * float(s)) * steep;
    }
    sum += left * c; left = 0.0;
  } else {
    float y = uH + at * v.y, path = min(uTall / max(abs(v.y), 0.02), sqrt(2.0 * uRound * uTall) * 0.5), f = 1.0 - exp(-path * 7.0 / clear(depthOf(max(y, uH))) * exp(-max(0.0, uH - uLevel[0]) / uTall));
    vec3 sun = sunny * smoothstep(0.99985, 0.99995, mu) * 6.0 + sunny * pow(mu, 900.0) * 0.8;
    sum += left * (f * air(max(y, uH), v, mu) + sun * exp(-depthOf(uH) * 1.4));
    left *= 1.0 - f;
  }
  vec4 now = vec4(sum * (0.004 + uDay), 1.0 - left * step(0.0, 1.0));
  // The last picture, turned to match this one, evens out the grain.
  vec4 old = uBefore * vec4(v * uFar + uMoved, 1.0);
  vec2 there = old.xy / old.w * 0.5 + 0.5;
  float keep = old.w > 0.0 && all(greaterThan(there, vec2(0.0))) && all(lessThan(there, vec2(1.0))) ? uKeep : 0.0;
  gl_FragColor = mix(now, texture2D(uHistory, there), keep);
}
`
export const CLOUD_SHOW = /* glsl */ `
uniform sampler2D uPicture;
uniform float uShow;
uniform vec2 uTexel;
varying vec2 vAt;
void main() {
  vec2 p = vAt * 0.5 + 0.5, h = uTexel * 0.5;
  vec4 c = (texture2D(uPicture, p + h) + texture2D(uPicture, p - h) + texture2D(uPicture, p + vec2(h.x, -h.y)) + texture2D(uPicture, p + vec2(-h.x, h.y))) * 0.25;
  vec3 x = c.rgb * 1.4;
  x = max(vec3(0.0), mix(vec3(dot(x, vec3(0.3, 0.59, 0.11))), x, 1.18));
  // Bright parts bend over instead of burning out.
  x = mix(x, 1.0 - exp(-(x - 0.6) / 0.4) * 0.4, step(0.6, x));
  gl_FragColor = vec4(x * uShow, clamp(c.a, 0.0, 1.0) * uShow);
  #include <colorspace_fragment>
}
`
