const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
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
void main(){
  vLocal = normalize(position); vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.); vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}`

const RING = /* glsl */ `
// Saturn's rings by distance from its centre in km: C, B, the Cassini gap, A and the thin Encke gap.
float ring(float r){
  float n = .72 + .28 * noise(vec3(r * .0021, 0., 0.)) - .22 * noise(vec3(r * .011, 7., 0.));
  float c = smoothstep(74500., 76000., r) * (1. - smoothstep(91500., 92200., r)) * .22;
  float b = smoothstep(91500., 93500., r) * (1. - smoothstep(117300., 117700., r)) * .95;
  float d = smoothstep(117300., 117700., r) * (1. - smoothstep(121900., 122300., r)) * .1;
  float a = smoothstep(121900., 122300., r) * (1. - smoothstep(136500., 136900., r)) * .68;
  a *= 1. - .9 * smoothstep(200., 100., abs(r - 133580.));
  return (a + b + c + d) * n;
}`

export const BODY_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform sampler2D uMap; uniform float uHasMap, uAir, uRing, uRough; uniform vec3 uColor, uSun, uNorth, uCenter;
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld; varying vec2 vUv;
${NOISE}
${RING}
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW), toEye = normalize(-vWorld);
  vec3 ground = uColor;
  if (uHasMap > .5) ground = texture2D(uMap, vUv).rgb;
  else if (uRough > 0.) {
    float rock = fbm(vLocal * 6. + 3.), pits = fbm(vLocal * 21.);
    ground = uColor * (.45 + rock * .8) * (.75 + pits * .5);
    // Bend the light with the same noise so plain rocks look rough.
    n = normalize(n + (vec3(noise(vLocal * 9.), noise(vLocal * 9. + 5.), noise(vLocal * 9. + 11.)) - .5) * uRough);
  } else ground = uColor * (.96 + .06 * sin(vLocal.y * 14.));
  float facing = dot(n, uSun);
  float light = uAir > 0. ? smoothstep(-.08 * uAir, 1., facing) : max(facing, 0.);
  if (uRing > .5) {
    vec3 p = vWorld - uCenter;
    float t = -dot(p, uNorth) / dot(uSun, uNorth);
    if (t > 0.) light *= 1. - .8 * ring(length(p + uSun * t));
  }
  float rim = pow(1. - max(dot(n, toEye), 0.), 3.);
  vec3 color = ground * (light * 1.25 + .012) + uColor * rim * light * .5 * uAir;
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
  float alpha = ring(length(p));
  // In Saturn's shadow?
  float along = dot(p, uSun);
  float off = length(p - uSun * along);
  float shade = along < 0. ? smoothstep(uRadius * .96, uRadius * 1.0, off) : 1.;
  // Seen from the unlit side, only light that leaks through reaches you.
  float side = sign(dot(uSun, uNorth)) * sign(dot(-vWorld, uNorth));
  float lit = mix(.28, 1., step(0., side)) * shade;
  gl_FragColor = vec4(vec3(.86, .78, .64) * (lit * 1.1 + .015), alpha);
  #include <colorspace_fragment>
}`

export const EARTH_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform sampler2D uBase, uDay, uNight, uOver; uniform float uMix, uOverMix; uniform vec3 uSun;
varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorld;
float brightness(vec2 uv){ vec3 c = texture2D(uDay, uv).rgb; return max(c.r, max(c.g, c.b)); }
void main(){
  #include <logdepthbuf_fragment>
  vec3 base = texture2D(uBase, vUv).rgb, day = texture2D(uDay, vUv).rgb;
  // Black pixels are places the satellite never saw; the cloudless map shows through there.
  // Checking the neighbours too trims the dark fringe that JPEG leaves along each gap.
  vec2 px = vec2(.0009, .0018);
  float least = min(brightness(vUv), min(min(brightness(vUv + vec2(px.x, 0.)), brightness(vUv - vec2(px.x, 0.))),
                                         min(brightness(vUv + vec2(0., px.y)), brightness(vUv - vec2(0., px.y)))));
  float seen = smoothstep(.006, .028, least);
  vec3 ground = mix(base * 1.25, day, seen * uMix);
  vec4 over = texture2D(uOver, vUv);
  vec3 n = normalize(vNormalW), toEye = normalize(-vWorld);
  float facing = dot(n, uSun);
  float light = smoothstep(-.1, .7, facing);
  float rim = pow(1. - max(dot(n, toEye), 0.), 3.);
  vec3 cities = texture2D(uNight, vUv).rgb; cities = max(cities - .06, 0.) * vec3(1.5, 1.2, .8);
  vec3 color = ground * (light * 1.2 + .012) + cities * (1. - smoothstep(-.18, .04, facing));
  color = mix(color, over.rgb * (light * .7 + .3), over.a * uOverMix);
  color += vec3(.18, .42, .9) * rim * light * .8;
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`

export const AIR_FRAGMENT = /* glsl */ `
${DEPTH_F}
uniform vec3 uSun, uTint; varying vec3 vNormalW; varying vec3 vWorld;
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW), toEye = normalize(-vWorld);
  float edge = pow(clamp(dot(n, -toEye) * 3.4, 0., 1.), 2.4);
  float light = smoothstep(-.25, .6, dot(n, uSun));
  gl_FragColor = vec4(uTint * edge * light, edge * light);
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
uniform sampler2D uMap; varying vec3 vLocal;
${TO_EQUATOR}
void main(){
  vec3 d = equator(normalize(vLocal));
  vec2 uv = vec2(fract(.5 - atan(d.y, d.x) / 6.2831853), .5 + asin(clamp(d.z, -1., 1.)) / 3.14159265);
  gl_FragColor = vec4(texture2D(uMap, uv).rgb * .55 + vec3(.0021, .0024, .0048), 1.);
  #include <colorspace_fragment>
}`
export const SKY_VERTEX = `varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }`
export const STAR_VERTEX = /* glsl */ `
attribute vec3 aColor; attribute float aSize; varying vec3 vColor; uniform float uDpr;
void main(){ vColor = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = aSize * uDpr; }`
export const STAR_FRAGMENT = `varying vec3 vColor;
void main(){ float a = smoothstep(.5, .08, length(gl_PointCoord - .5)); gl_FragColor = vec4(vColor * a, a);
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
