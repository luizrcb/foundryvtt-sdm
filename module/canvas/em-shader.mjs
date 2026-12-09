/**
 * The electromagnetic look (canvas/visionModes.mjs): the scene read as a technical schematic — the
 * edges of what is in view drawn in green-cyan over black, fine scanlines, and a slow band sweeping
 * down the screen that lights the lines it passes. No waves: the echo's rings belong to echolocation.
 *
 * The contour is a four-sample cross on the primary texture (the scene as the eye would have it): a
 * full eight-neighbour Sobel reads a little better and costs twice as much, and the picture is already
 * lines, not detail. The world's green is deeper than the marks' mint (canvas/detectionModes): the
 * contours are the scenery, the glow of a machine is the information. The tint is the shader's own, so
 * a token's sight color does not repaint it.
 */
export class EmScanBackgroundVisionShader extends foundry.canvas.rendering.shaders.BackgroundVisionShader {
  /** @override */
  static _createFragmentShader() {
    return `
    ${this.SHADER_HEADER}
    ${this.PERCEIVED_BRIGHTNESS}

    void main() {
      ${this.FRAGMENT_BEGIN}
      // Where the picture's brightness changes, there is a contour
      vec2 texel = 1.4 / screenDimensions;
      float left = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs - vec2(texel.x, 0.0)).rgb);
      float right = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs + vec2(texel.x, 0.0)).rgb);
      float up = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs - vec2(0.0, texel.y)).rgb);
      float down = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs + vec2(0.0, texel.y)).rgb);
      float edge = smoothstep(0.06, 0.19, abs(right - left) + abs(down - up));

      // Scanlines, and the band that sweeps down the screen: the lines light up as it passes
      float lines = 0.88 + 0.12 * sin(vUvs.y * screenDimensions.y * 1.5708);
      float band = 1.0 - smoothstep(0.0, 0.07, abs(vUvs.y - fract(time * 0.22)));

      vec3 tint = vec3(0.13, 0.72, 0.57);
      finalColor = tint * (edge * (0.6 + 0.5 * band) + 0.012) * lines;
      ${this.FALLOFF}
      // The tint is this shader's own: the ending is the base one, without the sight color's multiply
      gl_FragColor = vec4(finalColor, 1.0) * depth;
    }`;
  }

  /** @inheritdoc */
  get isRequired() {
    return true;
  }
}
