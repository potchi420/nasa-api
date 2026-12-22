export const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= .5; } return v; }
`

/** Shared by every ball. The Sun sits at the world's origin, so light direction comes from position alone. */
export const BALL_VERTEX = /* glsl */ `
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld; varying vec2 vUv;
void main(){
  vLocal = normalize(position); vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.); vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`

export const PLANET_FRAGMENT = /* glsl */ `
uniform vec3 uA, uB, uC; uniform float uBands, uSeed;
varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld;
${NOISE}
void main(){
  vec3 p = vLocal; vec3 color;
  if (uBands > 0.) {
    float swirl = fbm(p * vec3(3., 9., 3.) + uSeed);
    float band = sin(p.y * uBands * 3.1416 + swirl * 2.4) * .5 + .5;
    color = mix(mix(uA, uB, smoothstep(0., .6, band)), uC, smoothstep(.55, 1., band) * (.5 + swirl * .5));
  } else {
    float n = fbm(p * 3.4 + uSeed), fine = fbm(p * 13. + uSeed);
    color = mix(mix(uA, uB, smoothstep(.3, .6, n)), uC, smoothstep(.5, .8, fine) * .6);
  }
  float light = max(dot(normalize(vNormalW), normalize(-vWorld)), 0.);
  gl_FragColor = vec4(color * (light * 1.1 + .13), 1.);
  #include <colorspace_fragment>
}`

export const EARTH_FRAGMENT = /* glsl */ `
uniform sampler2D uBase, uDay; uniform float uMix, uAmbient;
varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorld;
float brightness(vec2 uv){ vec3 c = texture2D(uDay, uv).rgb; return max(c.r, max(c.g, c.b)); }
void main(){
  vec3 base = texture2D(uBase, vUv).rgb, day = texture2D(uDay, vUv).rgb;
  // Black pixels are places the satellite never saw; the cloudless map shows through there.
  // Checking the neighbours too trims the dark fringe that JPEG leaves along each gap.
  vec2 px = vec2(.0009, .0018);
  float least = min(brightness(vUv), min(min(brightness(vUv + vec2(px.x, 0.)), brightness(vUv - vec2(px.x, 0.))),
                                         min(brightness(vUv + vec2(0., px.y)), brightness(vUv - vec2(0., px.y)))));
  float seen = smoothstep(.006, .028, least);
  vec3 ground = mix(base * 1.25, day, seen * uMix);
  vec3 n = normalize(vNormalW), toSun = normalize(-vWorld), toEye = normalize(cameraPosition - vWorld);
  float light = smoothstep(-.12, .75, dot(n, toSun));
  float rim = pow(1. - max(dot(n, toEye), 0.), 3.);
  vec3 color = ground * (light * 1.2 + uAmbient) + vec3(.18, .42, .9) * rim * light * .8;
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`

export const AIR_FRAGMENT = /* glsl */ `
varying vec3 vNormalW; varying vec3 vWorld;
void main(){
  vec3 n = normalize(vNormalW), toEye = normalize(cameraPosition - vWorld);
  float edge = pow(clamp(dot(n, -toEye) * 2.6, 0., 1.), 2.2);
  float light = smoothstep(-.25, .6, dot(n, normalize(-vWorld)));
  gl_FragColor = vec4(vec3(.25, .52, 1.) * edge * light, edge * light);
}`

export const SUN_FRAGMENT = /* glsl */ `
uniform float uTime; varying vec3 vLocal; varying vec3 vNormalW; varying vec3 vWorld;
${NOISE}
void main(){
  float n = fbm(vLocal * 5. + vec3(0., uTime * .04, uTime * .03));
  float grain = fbm(vLocal * 19. - uTime * .05);
  float facing = max(dot(normalize(vNormalW), normalize(cameraPosition - vWorld)), 0.);
  vec3 color = mix(vec3(.95, .28, .03), vec3(1., .82, .42), smoothstep(.25, .75, n * .7 + grain * .4));
  gl_FragColor = vec4(color * (.55 + .75 * sqrt(facing)), 1.);
  #include <colorspace_fragment>
}`

export const ORBIT_VERTEX = /* glsl */ `
attribute float aLap; varying float vLap;
void main(){ vLap = aLap; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`

/** A faint orbit with a bright trail behind the planet. The trail grows with the speed of time. */
export const ORBIT_FRAGMENT = /* glsl */ `
uniform float uHead, uTail, uDirection, uFade; uniform vec3 uColor; varying float vLap;
void main(){
  float behind = fract((uHead - vLap) * uDirection);
  float trail = exp(-behind / max(uTail, .0001));
  gl_FragColor = vec4(uColor, (.13 + trail * .8) * uFade);
  #include <colorspace_fragment>
}`

export const RING_FRAGMENT = /* glsl */ `
varying vec3 vPos; varying vec3 vWorld;
${NOISE}
void main(){
  float r = length(vPos.xy);
  float t = (r - 1.25) / 1.05;
  float bands = .45 + .55 * noise(vec3(t * 26., 0., 0.));
  float gap = 1. - smoothstep(.0, .02, .035 - abs(t - .68));
  float alpha = smoothstep(0., .06, t) * smoothstep(1., .92, t) * bands * gap;
  gl_FragColor = vec4(vec3(.72, .6, .42), alpha * .85);
  #include <colorspace_fragment>
}`
