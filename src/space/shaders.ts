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
// Clouds of a giant planet drift in lanes. Two copies fade into each other so the map never tears.
vec3 drift(vec2 uv){
  float lat = (uv.y - .5) * 3.14159, edge = cos(lat);
  vec2 swirl = vec2(noise(vLocal * 11.) - .5, (noise(vLocal * 13. + 7.) - .5) * .5) * .012;
  vec2 lane = vec2(sin(lat * 23.) * .011 + .004, 0.) + swirl;
  float a = fract(uTime / 90.), b = fract(a + .5);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  if (abs(dx.x) > .5) dx.x = 0.; if (abs(dy.x) > .5) dy.x = 0.;
  vec3 one = textureGrad(uMap, uv + lane * (a - .5) * edge, dx, dy).rgb, two = textureGrad(uMap, uv + lane * (b - .5) * edge, dx, dy).rgb;
  return mix(one, two, abs(a - .5) * 2.);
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
uniform sampler2D uMap; uniform float uAlpha, uPainted, uSeed, uTime; uniform vec3 uTint; varying vec2 vUv;
${NOISE}
void main(){
  vec3 color;
  if (uPainted < .5) color = texture2D(uMap, vUv).rgb;
  else if (uPainted > 2.5) {
    // A flash with a shell racing out of it, again and again.
    vec2 p = (vUv - .5) * 2.; float r = length(p), beat = fract(uTime / 5.), fall = exp(-beat * 4.);
    float rays = pow(abs(cos(atan(p.y, p.x) * 3. + uSeed)), 24.) * exp(-r * 5.);
    float ring = exp(-pow((r - beat * .95) * 16., 2.)) * (1. - beat) * (.6 + .8 * fbm(vec3(p * 3., uSeed)));
    color = (vec3(1., .95, 1.) * exp(-r * r * 90.) + uTint * (exp(-r * 6.) * (.25 + fall) + rays * (.2 + fall) + ring * .7)) * smoothstep(1., .7, r);
  } else {
    vec2 p = (vUv - .5) * 2.; float r = length(p);
    float n = fbm(vec3(p * 2.2, uSeed)), fine = fbm(vec3(p * 6.5 + n * 2., uSeed + 3.));
    float body = uPainted > 1.5 ? smoothstep(.22, .5, r + (n - .5) * .25) * smoothstep(.85, .5, r + (fine - .5) * .3) : smoothstep(1., .1, r + (n - .5) * 1.3);
    color = mix(uTint, vec3(.35, .55, 1.), smoothstep(.35, .75, n)) * body * (.15 + fine * fine * 2.2) * smoothstep(1., .75, r);
  }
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
