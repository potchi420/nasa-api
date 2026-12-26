import { MeshLambertMaterial } from 'three'

/** 1 when it is dark, for the lights behind the windows. */
export const DARK = { value: 0 }

/**
 * Walls with rows of windows, since the map knows a building's outline and height but not what it looks like.
 * Many houses are drawn in one go (see crowd.ts), so each corner knows the number of its house.
 */
export class Facade extends MeshLambertMaterial {
  constructor() {
    super({ vertexColors: true })
    this.onBeforeCompile = (shader) => {
      shader.uniforms.uDark = DARK
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
        varying vec3 vWall; varying vec3 vFace; varying float vOwn;`)
        .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>
        attribute float house;
        #define getIndirectIndex(drawn) house`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWall = position; vFace = normal;
        vOwn = fract(sin(house * 12.9898) * 43758.5453);`)
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        uniform float uDark; varying vec3 vWall; varying vec3 vFace; varying float vOwn; float lamp = 0.0;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        if (abs(vFace.z) < 0.5) {
          vec2 along = normalize(vec2(-vFace.y, vFace.x) + 1e-5);
          vec2 at = vec2(dot(vWall.xy, along) / (2.6 + vOwn * 1.4), vWall.z / 3.3), wide = fwidth(at);
          vec2 cell = floor(at), in_ = fract(at);
          vec2 edge = max(wide, 0.02);
          vec2 pane = smoothstep(vec2(0.22, 0.28) - edge, vec2(0.22, 0.28) + edge, in_) * (1.0 - smoothstep(vec2(0.78, 0.80) - edge, vec2(0.78, 0.80) + edge, in_));
          float near = 1.0 - smoothstep(0.25, 0.7, max(wide.x, wide.y));
          float glass = mix(0.26, pane.x * pane.y, near) * step(0.0, vWall.z);
          float luck = fract(sin(dot(cell + vOwn * 91.0, vec2(127.1, 311.7))) * 43758.5453);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.135, 0.17) * (0.8 + luck * 0.6), glass * 0.72);
          lamp = glass * uDark * mix(0.34, step(0.62, luck) * (0.6 + 0.6 * fract(luck * 17.0)), near);
        }`)
        .replace('#include <opaque_fragment>', `outgoingLight += vec3(1.0, 0.72, 0.38) * lamp * 0.85;
        #include <opaque_fragment>`)
    }
  }
}
