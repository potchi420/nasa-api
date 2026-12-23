const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ x += vec3(5., 17., 41.); // The hash treats x, y and z alike, which would mirror the pattern.

  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= .5; } return v; }
`
// The world spans from metres to billions of km, so every shader writes logarithmic depth.
const DEPTH_V = '#include <common>\n#include <logdepthbuf_pars_vertex>\n'
const DEPTH_F = '#include <common>\n#include <logdepthbuf_pars_fragment>\n'

/** The camera always sits at the world's origin, so a point's position is also its direction from the eye. */
export const BALL_VERTEX = /* glsl */ `
${DEPTH_V}
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld; varying vec2 vUv;
#ifdef TERRAIN
uniform sampler2D uHeight; uniform vec3 uLift;
#endif
void main(){
  vLocal = normalize(position); vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec3 at = position;
  #ifdef TERRAIN
  // Real mountains at their real height.
  at *= 1. + (uLift.x + texture2D(uHeight, uv).r * uLift.y) / uLift.z;
  #endif
  vec4 world = modelMatrix * vec4(at, 1.); vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}`

const RING = /* glsl */ `
uniform sampler2D uRings;
// Saturn's rings by distance from its centre in km, from a strip Cassini photographed. Colour, and how much light they stop.
vec4 ring(float r){
  float x = (r - 72200.) / 70800.;
  if (x < .03 || x > .985) return vec4(0.);
  vec3 seen = texture2D(uRings, vec2(x, .5)).rgb;
  float bright = max(seen.r, max(seen.g, seen.b));
  float dense = x < .279 ? bright * .75 : x < .643 ? .84 + bright * .3 : x < .7 ? bright * .5 : x < .912 ? .74 * smoothstep(.02, .22, bright) : bright * .35;
  dense *= smoothstep(.03, .045, x);
  return vec4(pow(seen, vec3(.72)) * 1.05, clamp(dense, 0., .98));
}`

/** The sharp close-up, laid over the whole-planet map. */
const PATCH = /* glsl */ `
uniform sampler2D uPatch; uniform vec4 uPatchBox; uniform float uPatchMix;
vec3 patchAt(vec2 uv, out float share){
  vec2 at = vec2(fract(uv.x - uPatchBox.x), uv.y - uPatchBox.y) / uPatchBox.zw;
  vec2 edge = smoothstep(vec2(0.), vec2(.08), at) * smoothstep(vec2(1.), vec2(.92), at);
  if (uPatchBox.z > .99) edge.x = 1.;
  share = edge.x * edge.y * uPatchMix;
  return at.y < 0. || at.y > 1. || at.x > 1. ? vec3(0.) : textureLod(uPatch, at, max(0., log2(length(fwidth(at * vec2(textureSize(uPatch, 0))))) - .3)).rgb;
}`

export const BODY_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform sampler2D uMap; uniform float uHasMap, uAir, uRing, uRough, uFlow, uTime; uniform vec3 uColor, uSun, uNorth, uCenter;
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld; varying vec2 vUv;
${NOISE}
${RING}
${PATCH}
#ifdef TERRAIN
uniform sampler2D uSlope, uHeight; uniform vec3 uLift, uSunL; uniform float uHasSlope; uniform mat3 uTurn;
float heightAt(vec3 p){
  vec2 uv = vec2(fract(atan(p.z, -p.x) * .15915494), asin(clamp(p.y, -1., 1.)) * .31830989 + .5);
  return uLift.x + textureLod(uHeight, uv, 0.).r * uLift.y;
}
// Walks from the ground towards the Sun and looks for higher ground in the way.
float sunlight(vec3 p, float up){
  if (up > .42 || up < -.12 || uLift.y == 0.) return 1.;
  float here = heightAt(p) + uLift.y * .006, open = 1.;
  for (int i = 1; i <= 16; i++) {
    float d = 3.2 * pow(float(i), 1.5);
    vec3 q = p * (uLift.z + here) + uSunL * d;
    float r = length(q);
    open = min(open, 1. - smoothstep(0., .25 + d * .012, heightAt(q / r) - (r - uLift.z)));
  }
  return open;
}
#endif
// Clouds of a giant planet drift with its winds, and its great storm turns. Two copies fade into each other so the map never tears.
uniform sampler2D uWind; uniform vec4 uStorm;
vec3 cloudsAt(vec2 uv, vec2 lane, float phase, vec2 dx, vec2 dy){
  if (uStorm.z > 0.) {
    vec2 d = uv - uStorm.xy; d.x -= floor(d.x + .5); d /= uStorm.zw;
    float q = dot(d, d);
    if (q < 9.) {
      float still = exp(-q * .7), turn = -phase * 2.4 * exp(-q * .9), c = cos(turn), s = sin(turn);
      lane *= 1. - still;
      uv = uStorm.xy + vec2(c * d.x - s * d.y, s * d.x + c * d.y) * uStorm.zw;
    }
  }
  return textureGrad(uMap, uv - lane * phase, dx, dy).rgb;
}
vec3 drift(vec2 uv){
  vec2 swirl = vec2(noise(vLocal * 11.) - .5, (noise(vLocal * 13. + 7.) - .5) * .4) * .006;
  vec2 lane = vec2(textureLod(uWind, vec2(.5, uv.y), 0.).r, 0.) + swirl;
  float a = fract(uTime / 90.), b = fract(a + .5);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  if (abs(dx.x) > .5) dx.x = 0.; if (abs(dy.x) > .5) dy.x = 0.;
  return mix(cloudsAt(uv, lane, a - .5, dx, dy), cloudsAt(uv, lane, b - .5, dx, dy), abs(a - .5) * 2.);
}
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW), toEye = normalize(-vWorld);
  vec3 ground = uColor;
  if (uHasMap > .5) {
    ground = uFlow > 0. ? drift(vUv) : texture2D(uMap, vUv).rgb;
    if (uFlow > 0.) {
      // The best map is still soft from up close, so fine cloud streaks are added that average out to nothing.
      float fine = noise(vec3(vLocal.y * 95., vLocal.xz * 3.)) + noise(vec3(vLocal.y * 260., vLocal.xz * 9. + uTime * .01)) * .6 - .8;
      ground *= 1. + fine * .1 * uFlow;
    }
    float share; vec3 close = patchAt(vUv, share);
    if (share > .001) {
      // Take the detail from the close-up and the overall colour from the planet's own map.
      float level = 4.;
      float match = level + log2(max(float(textureSize(uPatch, 0).x) / (uPatchBox.z * float(textureSize(uMap, 0).x)), .01));
      vec2 at = vec2(fract(vUv.x - uPatchBox.x), vUv.y - uPatchBox.y) / uPatchBox.zw;
      vec3 wash = textureLod(uMap, vUv, level).rgb / max(textureLod(uPatch, at, match).rgb, .04);
      ground = mix(ground, close * clamp(wash, .4, 2.2), share);
    }
  }
  else if (uRough > 0.) {
    float rock = fbm(vLocal * 6. + 3.), pits = fbm(vLocal * 21.);
    ground = uColor * (.45 + rock * .8) * (.75 + pits * .5);
    // Bend the light with the same noise so plain rocks look rough.
    n = normalize(n + (vec3(noise(vLocal * 9.), noise(vLocal * 9. + 5.), noise(vLocal * 9. + 11.)) - .5) * uRough);
  } else ground = uColor * (.96 + .06 * sin(vLocal.y * 14.));
  float smoothFacing = dot(n, uSun), open = 1.;
  #ifdef TERRAIN
  if (uHasSlope > .5) {
    vec2 s = texture2D(uSlope, vUv).rg * 2. - 1.; s = sign(s) * s * s;
    float ring = max(length(vLocal.xz), .03);
    vec3 east = vec3(vLocal.z, 0., -vLocal.x) / ring, north = vec3(0., 1., 0.) - vLocal * vLocal.y; north /= max(length(north), .03);
    n = normalize(uTurn * (vLocal - east * s.x - north * s.y));
    open = sunlight(vLocal, smoothFacing);
  }
  #endif
  float facing = dot(n, uSun);
  float light = uAir > 0. ? smoothstep(-.08 * uAir, 1., facing) : max(facing, 0.);
  light *= open * smoothstep(-.12, .02, smoothFacing + .1 * step(uRough, 0.));
  if (uRing > .5) {
    vec3 p = vWorld - uCenter;
    float t = -dot(p, uNorth) / dot(uSun, uNorth);
    if (t > 0.) light *= 1. - .92 * ring(length(p + uSun * t)).a;
  }
  float rim = pow(1. - max(dot(normalize(vNormalW), toEye), 0.), 3.);
  vec3 color = ground * (light * 1.25 + .012) + uColor * rim * max(smoothFacing, 0.) * .5 * uAir;
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`

export const RING_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform vec3 uSun, uCenter, uNorth; uniform float uRadius;
varying vec3 vWorld;
${NOISE}
${RING}
void main(){
  #include <logdepthbuf_fragment>
  vec3 p = vWorld - uCenter;
  float r = length(p);
  vec4 seen = ring(r);
  if (seen.a < .004) discard;
  // Grain finer than the photo, faded out before it could shimmer.
  float grain = noise(vec3(r * .021, 3., 0.)) + noise(vec3(r * .09, 9., 0.)) - 1.;
  seen.rgb *= 1. + grain * .22 * smoothstep(60., 6., fwidth(r));
  // In Saturn's shadow?
  float along = dot(p, uSun);
  float off = length(p - uSun * along);
  float shade = along < 0. ? smoothstep(uRadius * .955, uRadius * .985, off) : 1.;
  // Seen from the unlit side, only light that leaks through reaches you, and least of all where the ring is dense.
  float side = sign(dot(uSun, uNorth)) * sign(dot(-vWorld, uNorth));
  float lit = (side > 0. ? 1. : mix(.62, .16, seen.a)) * shade;
  // Ice throws light straight back, so the rings brighten when the Sun is behind you.
  float back = pow(max(dot(normalize(-vWorld), uSun), 0.), 24.);
  gl_FragColor = vec4(seen.rgb * (lit * (1.05 + back * .35) + .012), seen.a);
  #include <colorspace_fragment>
}`

export const EARTH_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform sampler2D uBase, uDay, uNight, uOver, uClouds; uniform float uMix, uOverMix, uTime, uCloudMix; uniform vec3 uSun, uSunL;
varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorld; varying vec3 vLocal;
${PATCH}
float brightness(vec2 uv){ vec3 c = texture2D(uDay, uv).rgb; return max(c.r, max(c.g, c.b)); }
void main(){
  #include <logdepthbuf_fragment>
  vec3 base = texture2D(uBase, vUv).rgb, day = texture2D(uDay, vUv).rgb;
  // Black pixels are places the satellite never saw; the cloudless map shows through there.
  // Checking the neighbours too trims the dark fringe that JPEG leaves along each gap.
  vec2 px = vec2(.0009, .0018);
  float least = min(brightness(vUv), min(min(brightness(vUv + vec2(px.x, 0.)), brightness(vUv - vec2(px.x, 0.))),
                                         min(brightness(vUv + vec2(0., px.y)), brightness(vUv - vec2(0., px.y)))));
  float seen = smoothstep(.006, .028, least) * texture2D(uDay, vUv).a;
  vec3 ground = mix(base * 1.25, day, seen * uMix);
  float share; vec3 close = patchAt(vUv, share);
  if (uMix > .5) { ground = mix(ground, close, share * smoothstep(.02, .06, max(close.r, max(close.g, close.b)))); } else ground = mix(ground, close * 1.25, share);
  // Open sea mirrors the Sun; land and cloud don't.
  float sea = smoothstep(.0, .05, base.b - base.r * 1.35) * (1. - smoothstep(.12, .4, ground.r));
  // Days without a photo borrow the clouds of another day, drifting, with their shadows.
  vec2 blown = vec2(uTime * .00012, 0.);
  float cloud = texture2D(uClouds, vUv + blown).r * uCloudMix;
  float under = texture2D(uClouds, vUv + blown + vec2(dot(uSunL, vec3(vLocal.z, 0., -vLocal.x)), uSunL.y) * .0022).r * uCloudMix;
  ground = mix(ground * (1. - under * .45), vec3(.93), cloud * .92);
  vec4 over = texture2D(uOver, vUv);
  vec3 n = normalize(vNormalW), toEye = normalize(-vWorld);
  float facing = dot(n, uSun);
  float light = smoothstep(-.1, .7, facing);
  float rim = pow(1. - max(dot(n, toEye), 0.), 3.);
  vec3 cities = texture2D(uNight, vUv).rgb; cities = max(cities - .06, 0.) * vec3(1.5, 1.2, .8);
  // Low sunlight comes through more air and turns red.
  vec3 sunset = mix(vec3(1., .52, .3), vec3(1.), smoothstep(-.02, .3, facing));
  float glint = pow(max(dot(reflect(-uSun, n), toEye), 0.), 70.) * .5 + pow(max(dot(reflect(-uSun, n), toEye), 0.), 9.) * .07;
  cities *= 1. - cloud * .8;
  vec3 color = ground * (sunset * light * 1.2 + .012) + vec3(1., .9, .72) * glint * sea * (1. - cloud) * smoothstep(0., .2, facing) + cities * (1. - smoothstep(-.18, .04, facing));
  color = mix(color, over.rgb * (light * .7 + .3), over.a * uOverMix);
  color += vec3(.18, .42, .9) * rim * light * .8;
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`

export const AIR_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform vec3 uSun, uTint, uDusk; varying vec3 vNormalW; varying vec3 vWorld;
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW), toEye = normalize(-vWorld);
  float edge = pow(clamp(dot(n, -toEye) * 3.4, 0., 1.), 2.4);
  float sun = dot(n, uSun), light = smoothstep(-.25, .5, sun);
  // A warm band where day turns to night.
  vec3 tint = mix(uTint, uDusk, smoothstep(.22, -.08, sun) * .75);
  gl_FragColor = vec4(tint * edge * light, edge * light);
}`

/** A photo of the Sun, taken from Earth, laid over the half that faced us that day. */
export const SUN_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uTime, uPhotoMix, uScale; uniform sampler2D uPhoto; uniform vec3 uToEarth, uRight, uUp;
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld;
${NOISE}
void main(){
  #include <logdepthbuf_fragment>
  float n = fbm(vLocal * 5. + vec3(0., uTime * .04, uTime * .03));
  float grain = fbm(vLocal * 19. - uTime * .05);
  vec3 normal = normalize(vNormalW);
  float facing = max(dot(normal, normalize(-vWorld)), 0.);
  vec3 color = mix(vec3(.95, .28, .03), vec3(1., .82, .42), smoothstep(.25, .75, n * .7 + grain * .4)) * (.55 + .75 * sqrt(facing));
  vec2 uv = .5 + vec2(dot(normal, uRight), dot(normal, uUp)) * uScale;
  float front = smoothstep(.02, .3, dot(normal, uToEarth)) * uPhotoMix;
  color = mix(color, texture2D(uPhoto, uv).rgb * 1.5, front);
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`

export const CORONA_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform sampler2D uPhoto; uniform float uAlpha, uScale; varying vec2 vUv;
void main(){
  #include <logdepthbuf_fragment>
  float r = length(vUv - .5) / uScale;
  float a = smoothstep(.97, 1.01, r) * smoothstep(1.38, 1.05, r) * uAlpha;
  gl_FragColor = vec4(texture2D(uPhoto, vUv).rgb * a, a);
  #include <colorspace_fragment>
}`

export const LINE_VERTEX = /* glsl */ `
${DEPTH_V}
attribute float aWhen; varying float vWhen;
void main(){ vWhen = aWhen; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
#include <logdepthbuf_vertex>
}`

/** A closed orbit: faint all the way round with a brighter trail behind the planet. */
export const ORBIT_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uHead, uAlpha; uniform vec3 uColor; varying float vWhen;
void main(){
  #include <logdepthbuf_fragment>
  float behind = fract(uHead - vWhen);
  gl_FragColor = vec4(uColor, (.16 + exp(-behind * 7.) * .62) * uAlpha);
  #include <colorspace_fragment>
}`

/** A one-way path: solid where the craft has been, faint where it will go. */
export const PATH_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uNow, uTail, uAhead, uAlpha; uniform vec3 uColor; varying float vWhen;
void main(){
  #include <logdepthbuf_fragment>
  float age = uNow - vWhen;
  float a = age < 0. ? uAhead : .2 + .7 * exp(-age / uTail);
  if (uAhead < .001 && age > uTail * 3.) discard;
  gl_FragColor = vec4(uColor, a * uAlpha);
  #include <colorspace_fragment>
}`

export const DOT_VERTEX = /* glsl */ `
${DEPTH_V}
attribute vec3 aColor; attribute float aSize; varying vec3 vColor; uniform float uDpr;
void main(){ vColor = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = aSize * uDpr;
#include <logdepthbuf_vertex>
}`
export const DOT_FRAGMENT = /* glsl */ `
${DEPTH_F}
varying vec3 vColor;
void main(){
  #include <logdepthbuf_fragment>
  float a = smoothstep(.5, .3, length(gl_PointCoord - .5)); if (a < .02) discard;
  gl_FragColor = vec4(vColor, a);
  #include <colorspace_fragment>
}`

/** Ten thousand real asteroids, each moved along its own orbit by the graphics card. */
export const BELT_VERTEX = /* glsl */ `
${DEPTH_V}
attribute vec4 aOrbit; attribute vec3 aTurn; varying vec4 vTint; uniform float uDays, uDpr, uAlpha; uniform vec3 uSunAt;
void main(){
  float a = aOrbit.x, e = aOrbit.y, m = aTurn.x + .01720209895 / pow(a, 1.5) * uDays;
  m = mod(m, 6.2831853); float E = m + e * sin(m);
  for (int i = 0; i < 4; i++) E -= (E - e * sin(E) - m) / (1. - e * cos(E));
  float x = a * (cos(E) - e), y = a * sqrt(1. - e * e) * sin(E);
  float cw = cos(aTurn.y), sw = sin(aTurn.y), cn = cos(aOrbit.w), sn = sin(aOrbit.w), ci = cos(aOrbit.z), si = sin(aOrbit.z);
  vec3 p = vec3((cw*cn - sw*sn*ci)*x + (-sw*cn - cw*sn*ci)*y, sw*si*x + cw*si*y, -((cw*sn + sw*cn*ci)*x + (-sw*sn + cw*cn*ci)*y));
  vec3 world = uSunAt + p * 149597870.7;
  float near = smoothstep(2.e7, 1.5e8, length(world));
  vTint = vec4(aTurn.z < .5 ? vec3(.62, .58, .52) : aTurn.z < 1.5 ? vec3(.95, .5, .3) : vec3(.5, .62, .75), near * uAlpha);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.); gl_PointSize = 1.3 * uDpr;
  #include <logdepthbuf_vertex>
}`
export const BELT_FRAGMENT = /* glsl */ `
${DEPTH_F}
varying vec4 vTint;
void main(){
  #include <logdepthbuf_fragment>
  gl_FragColor = vTint;
  #include <colorspace_fragment>
}`

const TO_EQUATOR = /* glsl */ `
vec3 equator(vec3 d){ float y = -d.z, z = d.y; return vec3(d.x, .917482 * y - .397777 * z, .397777 * y + .917482 * z); }`

export const SKY_FRAGMENT = /* glsl */ `
uniform sampler2D uMap; uniform float uFade; varying vec3 vLocal;
${TO_EQUATOR}
void main(){
  vec3 d = equator(normalize(vLocal));
  vec2 uv = vec2(fract(.5 - atan(d.y, d.x) / 6.2831853), .5 + asin(clamp(d.z, -1., 1.)) / 3.14159265);
  gl_FragColor = vec4(texture2D(uMap, uv).rgb * .55 * uFade + vec3(.0021, .0024, .0048), 1.);
  #include <colorspace_fragment>
}`
export const SKY_VERTEX = `varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }`
/** Every star at its real place, so the sky changes as you travel. Positions are in light-years from the Sun. */
export const STAR_VERTEX = /* glsl */ `
attribute vec3 aColor; attribute float aAbs; varying vec3 vColor;
uniform float uDpr, uLift, uFade; uniform vec3 uEye;
void main(){
  vec3 to = position - uEye;
  float far = length(to), home = length(position);
  // How bright it looks from here. Zoomed out, the neighbourhood is lifted so its many dim stars show.
  float mag = aAbs + 5. * log(max(far, 1e-5) / 32.61564) / 2.302585 - uLift * (1. - smoothstep(115., 150., home));
  float bright = clamp(pow(10., -.17 * (mag - 2.2)), 0., 1.5);
  // Right next to one, the real globe takes over.
  bright *= smoothstep(.008, .012, far) * smoothstep(7.6, 6.2, mag);
  bright *= uFade;
  vColor = aColor * bright;
  gl_Position = projectionMatrix * viewMatrix * vec4(normalize(to) * 900., 1.);
  if (bright < .01) gl_Position = vec4(2., 2., 2., 1.);
  gl_PointSize = clamp(5.4 - mag * .55, 2., 9.) * uDpr;
}`
export const STAR_FRAGMENT = `varying vec3 vColor;
void main(){ float a = smoothstep(.5, .08, length(gl_PointCoord - .5)); gl_FragColor = vec4(vColor * a, a);
#include <colorspace_fragment>
}`

/** The same stars drawn out into lines while you race past them. Only the ones that really slide by grow long. */
export const STREAK_VERTEX = /* glsl */ `
attribute vec3 aColor; attribute float aAbs, aEnd; varying vec3 vColor;
uniform float uLift, uFade; uniform vec3 uEye, uTrail;
void main(){
  vec3 now = position - uEye, then = now + uTrail;
  float far = length(now), home = length(position);
  float mag = aAbs + 5. * log(max(far, 1e-5) / 32.61564) / 2.302585 - uLift * (1. - smoothstep(115., 150., home));
  float bright = clamp(pow(10., -.13 * (mag - 3.4)), 0., 1.3) * smoothstep(.02, .06, far) * smoothstep(9., 7., mag) * uFade;
  // How long the line looks, in radians.
  float apart = length(cross(normalize(now), normalize(then)));
  bright *= smoothstep(.004, .02, apart) / (1. + apart * 2.2);
  vColor = aColor * bright * (1. - aEnd);
  gl_Position = projectionMatrix * viewMatrix * vec4(normalize(aEnd > .5 ? then : now) * 900., 1.);
  if (bright < .012) gl_Position = vec4(2., 2., 2., 1.);
}`
export const STREAK_FRAGMENT = `varying vec3 vColor; void main(){ gl_FragColor = vec4(vColor, 1.);
#include <colorspace_fragment>
}`

/** The surface of another star. */
export const FAR_SUN_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uTime, uGrain; uniform vec3 uTint;
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld;
${NOISE}
void main(){
  #include <logdepthbuf_fragment>
  float cells = fbm(vLocal * uGrain + vec3(0., uTime * .03, 0.)), fine = fbm(vLocal * uGrain * 4. - uTime * .04);
  float facing = max(dot(normalize(vNormalW), normalize(-vWorld)), 0.);
  float heat = smoothstep(.2, .8, cells * .65 + fine * .45);
  vec3 color = mix(uTint * uTint * .62, mix(uTint, vec3(1.), .35), heat) * (.42 + .85 * sqrt(facing));
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`

/** A planet nobody has seen: colours and patterns chosen from its size and warmth. */
export const WORLD_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uTime, uLook, uSeed; uniform vec3 uSun, uLow, uHigh, uStar;
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld;
${NOISE}
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW), p = vLocal + uSeed * 40.;
  vec3 color, own = vec3(0.); float gas = 0.;
  if (uLook > 3.5) {
    // Gas: bands that meander, with a few storms.
    gas = 1.;
    float bend = fbm(p * vec3(2.5, 5., 2.5) + uTime * .004) - .5;
    float lat = vLocal.y + bend * (uLook < 4.5 ? .03 : .11);
    float band = fbm(vec3(lat * (uLook < 4.5 ? 4. : 11.) + uSeed * 9., 2., 7.)), fine = noise(vec3(lat * 60., p.xz * 2.5));
    color = mix(uLow, uHigh, smoothstep(.25, .72, band + (fine - .5) * (uLook < 4.5 ? .05 : .22)));
    if (uLook > 5.5) own = uLow * vec3(1.6, .35, .12) * smoothstep(.45, .8, fbm(p * 4.)) * .6;
  } else {
    float land = fbm(p * 2.2), rough = fbm(p * 9.), grit = fbm(p * 27.);
    n = normalize(n + (vec3(noise(p * 14.), noise(p * 14. + 5.), noise(p * 14. + 11.)) - .5) * .35);
    float mask = smoothstep(.44, .56, land * .8 + rough * .2);
    if (uLook < .5) { color = uLow * (.7 + rough); own = uHigh * smoothstep(.055, .0, abs(rough - .5)) * smoothstep(.35, .6, land) * 1.5; }
    else if (uLook < 1.5) color = mix(uLow, uHigh, mask) * (.55 + grit * .9);
    else if (uLook < 2.5) {
      color = mix(uHigh * .55, uLow * (.6 + grit * .9), mask);
      color = mix(color, vec3(.92), smoothstep(.52, .72, fbm(p * vec3(3.2, 5., 3.2) + uTime * .003)) * .8);
      color = mix(color, vec3(.9, .94, .97), smoothstep(.8, .9, abs(vLocal.y) + rough * .12));
    } else color = mix(uHigh, uLow, smoothstep(.06, .0, abs(rough - .5)) * .8) * (.8 + grit * .3);
  }
  float facing = dot(n, uSun), light = gas > .5 || (uLook > 1.5 && uLook < 2.5) ? smoothstep(-.1, 1., facing) : max(facing, 0.);
  float night = 1. - smoothstep(-.1, .3, facing);
  float rim = pow(1. - max(dot(normalize(vNormalW), normalize(-vWorld)), 0.), 3.) * max(facing, 0.) * (gas > .5 || uLook > 1.5 ? .5 : .1);
  gl_FragColor = vec4(color * uStar * (light * 1.25) + color * .014 + uHigh * rim + own * (gas > .5 ? night : .4 + night * .6), 1.);
  #include <colorspace_fragment>
}`

/** The stars of a galaxy or cluster. Negative sizes are in pixels, positive ones are puffs of haze that grow with it. */
export const CLOUD_VERTEX = /* glsl */ `
attribute vec3 aColor; attribute float aSize; uniform float uDpr, uPx, uAlpha; varying vec3 vColor; varying float vPuff;
void main(){
  vPuff = step(0., aSize);
  vec4 at = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * at;
  float near = length(modelViewMatrix[3].xyz) / max(length(at.xyz), 1e-6);
  gl_PointSize = aSize > 0. ? clamp(aSize * uPx * near * 2., 2., 220.) * uDpr : -aSize * uDpr * clamp(near, .8, 1.8);
  vColor = aColor * uAlpha;
}`
export const CLOUD_FRAGMENT = `varying vec3 vColor; varying float vPuff;
void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = vPuff > .5 ? exp(-d * d * 4.) * smoothstep(1., .7, d) : smoothstep(1., .16, d);
gl_FragColor = vec4(vColor * a, 1.);
}`

/** Points lifted out of a picture. Together they keep its brightness, however large or small they are drawn. */
export const VOLUME_VERTEX = /* glsl */ `
attribute vec3 aColor; attribute float aSize; uniform float uDpr, uReach, uAlpha, uGrow, uGlow; varying vec3 vColor; varying float vPuff, vSeed;
void main(){
  vec4 at = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * at;
  float glow = step(5., aSize), scale = uReach / max(length(at.xyz), 1e-6);
  vPuff = step(0., aSize); vSeed = fract(position.x * 913.1 + position.y * 317.7);
  if (vPuff > .5) {
    // Up close the fog below takes over from these, and the detail comes apart into stars.
    float want = (aSize - glow * 10.) * scale * 2. * uGrow, drawn = clamp(want, 1.8, mix(7., 150., glow));
    gl_PointSize = drawn * uDpr;
    vColor = aColor * uAlpha * min(1., want * want / (drawn * drawn)) * mix(.2 + .8 * uGlow, uGlow * (1. - smoothstep(60., 150., want)), glow);
    if (glow > .5 && (want > 150. || uGlow < .01)) gl_Position = vec4(2., 2., 2., 1.);
  } else { gl_PointSize = -aSize * uDpr * clamp(scale / 500., .9, 2.2); vColor = aColor * min(1., uAlpha) * smoothstep(110., 420., scale); }
}`
export const VOLUME_FRAGMENT = /* glsl */ `varying vec3 vColor; varying float vPuff, vSeed;
void main(){
  float d = length(gl_PointCoord - .5) * 2., a = vPuff > .5 ? exp(-d * d * 4.) * smoothstep(1., .7, d) : smoothstep(1., .16, d);
  // Hundreds of faint layers add up here, so round each one up or down at random or they would all vanish.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + vSeed);
  gl_FragColor = vec4(vColor * a + (grain - .5) / 255., 1.);
}`

/** Random clouds in two sizes, 32 and 64 to a unit, from a small texture that repeats. Much quicker than working them out. */
const ROUGH = /* glsl */ `
uniform highp sampler3D uNoise;
vec2 rough(vec3 p){ vec3 x = p * 64. - .5, i = floor(x), f = x - i; return textureLod(uNoise, (i + f * f * (3. - 2. * f) + .5) / 64., 0.).rg; }
float fbm(vec3 p){ return dot(rough(p / 32.), vec2(.5, .25)) + dot(rough(p / 8. + .4), vec2(.125, .0625)); }`
/** Reads a galaxy or nebula at a place inside it: on a disc from straight above, otherwise from its photo. */
const PLACE = /* glsl */ `
uniform sampler2D uMap; uniform mat3 uFrame; uniform vec3 uEye; uniform vec4 uPlace; uniform float uHalf, uMode;
vec2 onPhoto(vec2 at){ vec2 d = at - uPlace.zw; return (uMode < 1.5 ? at : vec2(d.x * uPlace.x + d.y * uPlace.y, d.y * uPlace.x - d.x * uPlace.y)) / uHalf; }
vec3 photo(vec2 at){
  bool disc = uMode < 1.5; vec2 q = onPhoto(at);
  if (max(abs(q.x), abs(q.y)) > .99) return vec3(0.);
  vec3 c = textureLod(uMap, q * .5 + .5, 0.).rgb;
  // Photos end in straight lines and clouds don't.
  return disc ? c : pow(c, vec3(.4545)) * (uMode > 2.5 ? smoothstep(1.1, .76, length(q)) : 1.);
}`
/** The colour of a round galaxy at a distance from its middle. */
const ROUND = 'vec3 ring(float r){ return textureLod(uMap, vec2(min(r / uHalf, .995), .5), 0.).rgb; }'
/** Stars around you inside a galaxy or nebula. The photo is read at the place of each one to see whether it belongs there. */
export const INSIDE_VERTEX = /* glsl */ `
attribute vec3 aLot; attribute float aDepth; uniform vec3 uBoxes, uWeights; uniform vec4 uMiddle; uniform float uDpr, uAlpha;
varying vec3 vColor;
${PLACE}
${ROUND}
const float THICK = .05;
void main(){
  int i = int(aDepth + .5); float box = uBoxes[i];
  vec3 eye = uEye * uFrame, p = (fract(position - eye / box + .5) - .5) * box, at = eye + p;
  // Discs are thin. From above, all the stars go into the disc; well inside it they are all round you.
  bool slab = uMode < 1.5 && box > THICK;
  if (slab) { at.z = (position.z - .5) * THICK * .6; p.z = at.z - eye.z; }
  vec3 local = uFrame * at;
  vec3 c = uMode > 1.5 && uMode < 2.5 ? ring(length(local)) : photo(uMode < 1.5 ? at.xy : local.xy);
  float light = max(c.r, max(c.g, c.b)), far = length(p) / box, keep = light * 1.4;
  if (uMode > 2.5) keep *= .6 * smoothstep(.75, .3, abs(local.z));
  else if (uMode < 1.5 && !slab) keep = keep * exp(-at.z * at.z * 1500.) + .7 * step(.001, uMiddle.w) / pow(1. + dot(at, at) / (uMiddle.w * uMiddle.w + 1e-5), 2.);
  float seen = uAlpha * uWeights[i] * smoothstep(.5, .3, far), big = pow(aLot.x, 9.);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(local, 1.);
  gl_PointSize = (2.2 + 7. * big) * clamp(.2 / max(far, .01), .8, 2.) * uDpr;
  vColor = mix(c / max(light, .01), mix(vec3(1., .8, .6), vec3(.72, .85, 1.), aLot.z), .55) * mix(.35, 1., max(big, aLot.x * aLot.x)) * seen;
  if (aLot.y > keep || seen < .01) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; }
}`
export const INSIDE_FRAGMENT = /* glsl */ `varying vec3 vColor;
void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vColor * (smoothstep(.5, .1, d) + .5 * pow(max(0., 1. - d), 3.)), 1.); }`
/** The glow of a galaxy or nebula from close by or inside, over the whole view. It takes over where puffs would get too big to draw. */
export const FOG_VERTEX = /* glsl */ `
uniform mat3 uFacing; uniform vec4 uLens; varying vec3 vRay;
void main(){ gl_Position = vec4(position.xy, .5, 1.); vRay = uFacing * vec3((position.xy + uLens.zw) / uLens.xy, -1.); }`
/** Puts that picture on the screen. */
export const COVER_VERTEX = `varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, .5, 1.); }`
export const COVER_FRAGMENT = /* glsl */ `uniform sampler2D uMap; uniform float uAlpha; varying vec2 vUv;
void main(){
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb * uAlpha + (grain - .5) / 255., 1.);
}`
export const FOG_FRAGMENT = /* glsl */ `
uniform float uClose, uWind, uHole; uniform vec4 uMiddle, uBand; uniform sampler2D uSheets, uShares; varying vec3 vRay;
${PLACE}
${ROUND}
${ROUGH}
const float FLAT = .016, SLAB = .042, SHEET = .1;
/** How far a place lies in front of each of the three sheets. */
vec3 toSheets(vec3 at){ return at.z + (rough(at * .1 + .2).xyx - .5) * .16 - (textureLod(uSheets, onPhoto(at.xy) * .5 + .5, 0.).rgb); }
vec3 vivid(vec3 c){ return max(vec3(0.), mix(vec3(dot(c, vec3(.3, .5, .2))), c, 1.4)); }
void main(){
  bool disc = uMode < 1.5; vec3 ray = normalize(vRay), eye = disc ? uEye * uFrame : uEye, d = disc ? ray * uFrame : ray, sum = vec3(0.), last = vec3(0.), older = vec3(0.), oldest = vec3(0.);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), through = 1., near = 0., end = 0., ago = 0., then = 0., near_ = smoothstep(.7, .12, uClose);
  float back = -dot(eye, d), off = dot(eye, eye) - back * back;
  if (uMode > 1.5 && uMode < 2.5) {
    // Old stars in a ball. Equal steps in angle round the middle make its light come out even.
    float wide = sqrt(max(off, 4e-4)), from = atan(-back / wide), turn = (atan(1.5 / wide) - from) / 12., cut = 1e9, veil = 1.;
    vec3 lane = vec3(0.);
    if (uBand.w > 0.) {
      // A thin disc of dust, dark against the stars behind it, with young stars along its rim.
      cut = -dot(eye, uBand.xyz) / dot(d, uBand.xyz); vec3 h = eye + d * cut, u = normalize(cross(uBand.xyz, vec3(0., 1., 0.))); float r = length(h) / uBand.w;
      if (cut > 0. && r < 1.) {
        vec2 q = vec2(dot(h, u), dot(h, cross(uBand.xyz, u))); float w = 2.4 * log(r + .08), cw = cos(w), sw = sin(w); q = vec2(q.x * cw + q.y * sw, q.y * cw - q.x * sw);
        vec2 big = rough(vec3(q * .3, .3)), small = rough(vec3(q * 1.5, .7));
        float dust = smoothstep(1., .7, r) * smoothstep(.02, .2, r) * (.3 + .7 * smoothstep(.36, .6, big.x * .4 + big.y * .3 + small.x * .3));
        if (uHole > 0.) {
          // Only the rim is dusty, and the flatter you look at it the more dust is in the way. The old stars inside it lie in a bright disc.
          float slant = max(abs(dot(d, uBand.xyz)), .06), torn = smoothstep(.3, .62, big.x * .35 + big.y * .3 + small.x * .35);
          dust = smoothstep(1., .93, r) * smoothstep(uHole - .05, uHole + .07, r) * (.35 + .85 * torn);
          veil = exp(-dust * .5 / slant);
          lane = (1. - veil) * vec3(.13, .075, .04) * (.5 + small.y) + ring(.12 + r * .35) * smoothstep(uHole + .02, uHole - .4, r) * (.1 + .05 * torn) / max(slant, .22);
        } else {
          veil = 1. - .9 * dust;
          lane = dust * vec3(.2, .1, .05) + vec3(.3, .5, 1.) * pow(small.y, 8.) * smoothstep(.45, .8, r) * smoothstep(1., .85, r) * 1.5;
        }
      } else cut = 1e9;
    }
    if (turn > 0.) for (int i = 0; i < 12; i++) {
      float t = back + wide * tan(from + (float(i) + grain) * turn), r = length(eye + d * t);
      sum += ring(r) * r * smoothstep(1.4, .9, r) * turn / (3.1416 * wide) * (t > cut ? veil : 1.);
    }
    sum += lane;
  } else {
    if (disc) {
      if (abs(d.z) < 1e-4) d.z = 1e-4;
      float a = (-SLAB - eye.z) / d.z, b = (SLAB - eye.z) / d.z, across = dot(d.xy, d.xy) + 1e-6, mid = -dot(eye.xy, d.xy) / across;
      float side = sqrt(max(0., mid * mid - (dot(eye.xy, eye.xy) - uHalf * uHalf) / across));
      near = max(max(0., min(a, b)), mid - side); end = min(max(a, b), mid + side);
    } else {
      vec3 m = eye - vec3(uPlace.zw, 0.); float b = dot(m, d), h = b * b - dot(m, m) + uHalf * uHalf * 1.3;
      if (h > 0.) { near = max(0., -b - sqrt(h)); end = -b + sqrt(h); }
    }
    // From inside, look more closely at what is near.
    float span = end - near, bend = smoothstep(.5, 0., near) * smoothstep(.1, .8, span);
    if (span > 0.) for (int i = 0; i < STEPS; i++) {
      // The sheets of a nebula are found exactly, so only discs need the steps to differ from dot to dot.
      float s = (float(i) + (disc ? grain : .5)) / float(STEPS), t = near + span * mix(s, s * s, bend), dt = span * mix(1., 2. * s, bend) / float(STEPS), thick, dust;
      vec3 at = eye + d * t, c = photo(at.xy); float light = max(c.r, max(c.g, c.b));
      // Detail finer than the steps would only make it grainy.
      float some = smoothstep(.16, .04, dt), most = smoothstep(.05, .012, dt) * near_;
      if (disc) {
        // The clouds are drawn out along the arms, the way the turning of the disc does it.
        float w = uWind * log(length(at.xy) + .04), cw = cos(w), sw = sin(w); vec3 q = vec3(at.x * cw + at.y * sw, at.y * cw - at.x * sw, at.z * 2.);
        vec2 big = rough(q * .17), small = mix(vec2(.5), rough(q * .8 + .3), some), tiny = mix(vec2(.5), rough(q * 4.1 + .7), most);
        float torn = big.x * .26 + big.y * .22 + small.x * .22 + small.y * .15 + tiny.x * .15, sheet = exp(-at.z * at.z / (FLAT * FLAT)) / (FLAT * 1.77);
        thick = mix(1., .06 + 1.9 * smoothstep(.4, .64, torn), .3 + .7 * near_) * sheet;
        dust = pow(1. - abs(small.x * .7 + tiny.x * .3 - .5) * 2., 7.) * smoothstep(.42, .62, big.y) * sheet * mix(2., 5., near_);
        c = mix(c, vivid(c), .6);
      } else {
        // The photo gives the colours and three curved sheets the depth. Random clouds tear them up.
        // Between two steps the way through a sheet's soft glow is close to straight, so it can be added up in one go.
        vec3 gap = toSheets(at), g = clamp(gap / SHEET, -8., 8.), e = tanh(g * 1.2), was = i > 0 ? clamp(last / SHEET, -8., 8.) : g, way = g - was;
        vec3 glow = mix(exp(-g * g), .886 * (e - tanh(was * 1.2)) / (way + step(abs(way), vec3(.05))), step(.05, abs(way)));
        float torn = dot(rough(at * .1 + .2), vec2(.55, .45));
        thick = dot(textureLod(uShares, onPhoto(at.xy) * .5 + .5, 0.).rgb, glow) / (SHEET * 1.77) * (.12 + .6 * smoothstep(.35, .7, torn)); dust = 0.;
        c = vivid(c);
        // Where the line of sight goes through a sheet, look at that very place, so that it stays sharp. This runs one step behind, to see folds coming.
        if (i > 1) for (int k = 0; k < 3; k++) if (older[k] * last[k] < 0.) {
          float u = ago - (ago - then) * last[k] / (last[k] - older[k]), rest = toSheets(eye + d * u)[k];
          // Once more, now from closer by.
          u += rest * last[k] < 0. ? (ago - u) * rest / (rest - last[k]) : (then - u) * rest / (rest - older[k]);
          vec3 hit = eye + d * u; vec2 h = onPhoto(hit.xy) * .5 + .5;
          float part = textureLod(uShares, h, 0.).rgb[k] * smoothstep(0., .05, u);
          // In and out again within a step or so is a fold. Let it come in softly, or its edge would show the steps.
          if (oldest[k] * older[k] < 0.) part *= smoothstep(0., .5, abs(older[k]) / dt);
          if (last[k] * gap[k] < 0.) part *= smoothstep(0., .5, abs(last[k]) / dt);
          if (part < .02) continue;
          vec3 at_ = vec3(hit.xy, float(k) * .37 + hit.z * .3), color = vivid(photo(hit.xy));
          vec2 wide = rough(at_ * .11 + .2), mid = rough((at_ + (wide.xyx - .5) * .7) * .45 + .6), thin = rough(at_ * 2.1 + mid.yxy * .1), dot_ = mix(vec2(.5), rough(at_ * 9. + thin.xyx * .06), near_);
          float torn_ = wide.x * .24 + wide.y * .2 + mid.x * .22 + mid.y * .14 + thin.x * .1 + thin.y * .05 + dot_.x * .05, light_ = max(color.r, max(color.g, color.b));
          // Slanted sheets look thicker, until you only graze them.
          float steep = abs(last[k] - older[k]) / (ago - then), slant = min(2.4, 1. / max(steep, .01)) * smoothstep(.04, .3, steep);
          float gas = part * (.05 + 1.35 * smoothstep(.41, .63, torn_)) * slant, dark = part * smoothstep(.5, .66, mid.x * .45 + thin.x * .3 + wide.y * .25) * slant;
          sum += through * color * gas;
          through *= exp(-(gas * light_ * .8 + dark * .9));
        }
        oldest = i > 0 ? older : gap; older = i > 0 ? last : gap; last = gap; then = ago; ago = t;
      }
      // Gas glows, and hides a little of what is behind it. Dust only hides.
      sum += through * c * thick * dt;
      through *= exp(-(thick * light * .75 + dust * light) * dt);
    }
    if (uMiddle.w > 0.) {
      // The ball of old stars in the middle, added up along the whole line of sight in one go.
      float a = uMiddle.w, b = sqrt(a * a + max(0., off)), k = b * b + back * back;
      sum += uMiddle.rgb * a * a * a * (1.5708 / (b * b * b) + back / (b * b * k) + atan(back / b) / (b * b * b)) / 3.1416 * mix(.45, 1., through) * mix(1., .4, near_);
    }
  }
  // Eyes get used to the light, so let the stars stand out up close.
  gl_FragColor = vec4(sum / (1. + max(sum.r, max(sum.g, sum.b)) * (disc ? .3 : .55)) * mix(1.15, .62, near_), 1.);
}`

/** What you find at a spot, one LOOK for each kind. The picture is drawn on a square that faces you, from -1 to 1. */
export const SPOT_FRAGMENT = /* glsl */ `
uniform float uTime, uAge, uSeed, uAlpha; uniform mat3 uView; varying vec2 vUv;
${ROUGH}
float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dotted(vec2 p, float size){ return exp(-dot(p, p) / (size * size)); }
#if LOOK == 0
// Light rays bend round a black hole, so follow each one through the curved space. Lengths are in radii of the hole.
vec4 hole(vec2 p){
  vec3 x = uView * vec3(p * 10., 16.), v = uView * vec3(0., 0., -1.), turn = cross(x, v), color = vec3(0.);
  float whirl = dot(turn, turn), solid = 0.;
  for (int i = 0; i < 110; i++) {
    float far = length(x);
    if (far < 1.) { solid = 1.; break; }
    if (far > 24. && dot(x, v) > 0.) break;
    float dt = clamp(far * .085, .04, 1.1);
    v -= 1.5 * whirl * x / pow(far, 5.) * dt;
    vec3 next = x + v * dt;
    if (x.y * next.y < 0.) {
      vec3 hit = mix(x, next, x.y / (x.y - next.y)); float r = length(hit.xz);
      if (r > 2.4 && r < 8.5) {
        vec2 c = hit.xz / r; float spin = uTime * .35, a = cos(spin), b = sin(spin);
        vec2 w = vec2(c.x * a + c.y * b, c.y * a - c.x * b);
        float streaks = .45 + 1.1 * fbm(vec3(w * 2.2, r * 1.9)), heat = pow(2.4 / r, 1.1);
        // The side that races towards us is brighter.
        float boost = pow(1. / (1. - .5 / sqrt(r) * dot(vec3(-c.y, 0., c.x), -normalize(v))), 3.);
        float glow = smoothstep(8.5, 4.5, r) * smoothstep(2.4, 2.9, r) * streaks;
        color += (1. - solid) * mix(vec3(1., .34, .07), vec3(1., .93, .8), clamp(heat * boost * .8, 0., 1.)) * glow * heat * boost * 1.5;
        solid += (1. - solid) * clamp(glow * 1.1, 0., .9);
      }
    }
    x = next;
  }
  return vec4(color, solid);
}
#elif LOOK == 1
// A supernova flares up, turns red as it fades over months, and leaves a growing shell of torn gas.
vec3 nova(vec2 p, float r){
  float light = uAge < 0. ? 0. : uAge < 18. ? mix(.6, 1., uAge / 18.) : exp(-(uAge - 18.) / 55.), ghost = smoothstep(120., 900., uAge);
  vec3 tint = mix(vec3(.75, .86, 1.), vec3(1., .5, .24), smoothstep(10., 110., uAge));
  float cross_ = exp(-abs(p.x) * 60.) * exp(-abs(p.y) * 4.) + exp(-abs(p.y) * 60.) * exp(-abs(p.x) * 4.);
  vec3 c = light * (vec3(1.) * dotted(p, .06 + .07 * light) * 1.6 + tint * (exp(-r * 4.5) * .9 + cross_ * .6));
  float torn = fbm(vec3(p * 3.4, uSeed)), fine = fbm(vec3(p * 9. + torn * 3., uSeed + 4.));
  float shell = exp(-pow((r - .56 - (torn - .5) * .34) * 7.5, 2.)), inner = smoothstep(.62, .1, r) * .22;
  c += ghost * (mix(vec3(1., .42, .2), vec3(.25, .75, .85), smoothstep(.4, .62, torn)) * (shell * pow(fine, 2.) * 3.4 + inner * fine) + vec3(.8, .9, 1.) * dotted(p, .02) * .8);
  return c + step(uAge, 0.) * vec3(1., .72, .45) * (dotted(p, .035) + .15 * exp(-r * 14.));
}
#elif LOOK == 2
vec3 cluster(vec2 p, float r){
  float gas = fbm(vec3(p * 2.6, uSeed)), veil = fbm(vec3(p * 6. + gas * 2., uSeed + 2.));
  vec3 c = mix(vec3(1., .3, .42), vec3(.35, .5, 1.), smoothstep(.4, .7, veil)) * smoothstep(.95, .1, r + (gas - .5) * .9) * veil * veil * 1.1;
  for (int i = 0; i < 26; i++) {
    float n = float(i), a = hash(vec3(n, uSeed, 1.)) * 6.283, far = pow(hash(vec3(n, uSeed, 2.)), 1.6) * .72, size = .5 + 1.4 * pow(hash(vec3(n, uSeed, 3.)), 5.);
    vec2 d = p - far * vec2(cos(a), sin(a));
    c += (vec3(1.) * dotted(d, .016 * size) + vec3(.45, .65, 1.) * exp(-length(d) * 24. / size) * .5) * (.55 + .45 * size);
  }
  return c;
}
#elif LOOK == 3
vec3 pulsar(vec2 p, float r){
  // Real ones turn many times a second. This one turns slowly, so that you can watch the beams sweep.
  float a = uTime * 1.3; vec3 beam = normalize(vec3(cos(a) * .85, .62, sin(a) * .85));
  vec3 c = vec3(.75, .88, 1.) * (dotted(p, .045) * 1.6 + exp(-r * 12.) * .5);
  float side = dot(p, normalize(beam.xy)), off = abs(p.x * beam.y - p.y * beam.x) / max(length(beam.xy), .05);
  float width = .018 + abs(side) * .13;
  c += vec3(.35, .62, 1.) * exp(-pow(off / width, 2.)) * exp(-r * 2.4) * (.75 + .5 * beam.z * sign(side));
  return c + vec3(.2, .35, .7) * exp(-pow((r - .5) * 5., 2.)) * fbm(vec3(p * 5., uSeed)) * .25;
}
#endif
void main(){
  vec2 p = vUv * 2. - 1.; float r = length(p); vec4 c = vec4(0.);
  if (r > 1.) discard;
  #if LOOK == 0
  c = hole(p);
  #elif LOOK == 1
  c.rgb = nova(p, r);
  #elif LOOK == 2
  c.rgb = cluster(p, r);
  #elif LOOK == 3
  c.rgb = pulsar(p, r);
  #elif LOOK == 4
  c.rgb = vec3(.8, .9, 1.) * (dotted(p, .05) * 1.6 + exp(-r * 9.) * .55);
  #elif LOOK == 5
  // Something dark crosses a small, fierce light.
  vec2 at = vec2(fract(uTime / 10.) * 1.8 - .9, .02); float cover = smoothstep(.165, .15, length(p - at));
  c.rgb = vec3(.62, .75, 1.) * (smoothstep(.17, .13, r) * 1.5 + exp(-r * 6.) * .8) * (1. - cover) + vec3(.1, .13, .2) * cover;
  c.a = cover;
  #else
  float beat = .62 + .38 * sin(uTime * 1.1);
  c.rgb = vec3(1., .86, .58) * (dotted(p, .05 + .03 * beat) * 1.8 + exp(-r * (11. - beat * 4.)) * .7) * beat;
  #endif
  gl_FragColor = c * smoothstep(1., .72, r) * uAlpha;
}`

/** The galaxy survey, one dot each, in millions of light-years. */
export const GALAXY_VERTEX = /* glsl */ `
attribute float aLight; uniform vec3 uEye; uniform float uDpr, uAlpha, uLift; varying vec3 vColor;
void main(){
  vec3 to = position - uEye; float far = max(length(to), .01);
  float seen = aLight * mix(40. / far, 1., uLift);
  gl_Position = projectionMatrix * viewMatrix * vec4(to / far * 900., 1.);
  gl_PointSize = clamp(1.3 + seen * 1.1, 1.3, 4.) * uDpr;
  vColor = mix(vec3(1., .78, .56), vec3(.62, .74, 1.), fract(aLight * 37.7)) * clamp(.12 + seen * .3, .1, .9) * uAlpha;
}`
export const GALAXY_FRAGMENT = `varying vec3 vColor; void main(){ gl_FragColor = vec4(vColor * smoothstep(1., .1, length(gl_PointCoord - .5) * 2.), 1.);
#include <colorspace_fragment>
}`

/** A flat picture that faces you, or for clouds nobody gave us a picture of, a painted stand-in. */
export const NEBULA_FRAGMENT = /* glsl */ `
uniform sampler2D uMap; uniform float uAlpha, uSeed, uTime; uniform vec3 uTint; varying vec2 vUv;
#if PAINTED > 0
${NOISE}
#endif
void main(){
  vec3 color;
  #if PAINTED == 0
  color = texture2D(uMap, vUv).rgb;
  #elif PAINTED == 3
    // A flash with a shell racing out of it, again and again.
    vec2 p = (vUv - .5) * 2.; float r = length(p), beat = fract(uTime / 5.), fall = exp(-beat * 4.);
    float rays = pow(abs(cos(atan(p.y, p.x) * 3. + uSeed)), 24.) * exp(-r * 5.);
    float ring = exp(-pow((r - beat * .95) * 16., 2.)) * (1. - beat) * (.6 + .8 * fbm(vec3(p * 3., uSeed)));
    color = (vec3(1., .95, 1.) * exp(-r * r * 90.) + uTint * (exp(-r * 6.) * (.25 + fall) + rays * (.2 + fall) + ring * .7)) * smoothstep(1., .7, r);
  #else
    vec2 p = (vUv - .5) * 2.; float r = length(p);
    float n = fbm(vec3(p * 2.2, uSeed)), fine = fbm(vec3(p * 6.5 + n * 2., uSeed + 3.));
    float body = PAINTED == 2 ? smoothstep(.22, .5, r + (n - .5) * .25) * smoothstep(.85, .5, r + (fine - .5) * .3) : smoothstep(1., .1, r + (n - .5) * 1.3);
    color = mix(uTint, vec3(.35, .55, 1.), smoothstep(.35, .75, n)) * body * (.15 + fine * fine * 2.2) * smoothstep(1., .75, r);
  #endif
  gl_FragColor = vec4(color * uAlpha, 1.);
  #include <colorspace_fragment>
}`
export const FLAT_VERTEX = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`

/** The band around a star where water could be liquid. */
export const ZONE_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uAlpha, uInner; varying vec3 vLocal; varying vec2 vUv; varying vec3 vWorld; varying vec3 vNormalW;
void main(){
  #include <logdepthbuf_fragment>
  float r = length(vUv - .5) * 2.;
  float edge = smoothstep(uInner, uInner + .1, r) * smoothstep(1., .86, r);
  gl_FragColor = vec4(vec3(.42, .78, .74), edge * .3 * uAlpha);
  #include <colorspace_fragment>
}`

/** How far light from the chosen day has travelled. */
export const BUBBLE_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uAlpha; varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld;
void main(){
  #include <logdepthbuf_fragment>
  float facing = abs(dot(normalize(vNormalW), normalize(-vWorld)));
  float rim = pow(1. - facing, 4.);
  gl_FragColor = vec4(vec3(1., .72, .32), (rim * .55 + .025) * uAlpha);
  #include <colorspace_fragment>
}`

/** Dust and gas blown straight away from the Sun. */
export const TAIL_VERTEX = /* glsl */ `
${DEPTH_V}
varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
#include <logdepthbuf_vertex>
}`
export const TAIL_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform float uAlpha; varying vec2 vUv;
void main(){
  #include <logdepthbuf_fragment>
  float across = abs(vUv.x - .5) * 2., along = vUv.y;
  float width = .06 + along * .9;
  float a = pow(max(1. - across / width, 0.), 1.6) * pow(1. - along, 1.8) * (.1 / width) * uAlpha * 2.4;
  gl_FragColor = vec4(vec3(.7, .86, 1.), min(a, .9));
  #include <colorspace_fragment>
}`
