/**
 * The electromagnetic look (canvas/visionModes.mjs): the scene read as a technical schematic — the
 * edges of what is in view drawn in green-cyan over black, the scene's grid as thin lines in the same
 * tint, fine scanlines, and a slow band sweeping down the screen that lights the lines it passes. No
 * waves: the echo's rings belong to echolocation.
 *
 * The contour is a four-sample cross on the primary texture (the scene as the eye would have it): a
 * full eight-neighbour Sobel reads a little better and costs twice as much, and the picture is already
 * lines, not detail. The grid is drawn by the shader because the vision background covers the scene
 * and its canvas grid: the mapping from the screen to grid space is kept current by
 * canvas/visionModes.mjs. The world's green is deeper than the marks' mint (canvas/detectionModes):
 * the contours are the scenery, the glow of a machine is the information. The tint is the shader's
 * own, so a token's sight color does not repaint it.
 */
export class EmScanBackgroundVisionShader extends foundry.canvas.rendering.shaders.BackgroundVisionShader {
  /** @override */
  static _createFragmentShader() {
    const grid = CONST.GRID_TYPES;
    return `
    ${this.SHADER_HEADER}
    ${this.PERCEIVED_BRIGHTNESS}

    // The scene's grid, in the look's own tint: on empty ground the schematic still reads its spaces
    const int GRID_SQUARE = ${grid.SQUARE};
    const int GRID_HEXODDR = ${grid.HEXODDR};
    const int GRID_HEXEVENR = ${grid.HEXEVENR};
    const int GRID_HEXODDQ = ${grid.HEXODDQ};
    const int GRID_HEXEVENQ = ${grid.HEXEVENQ};
    uniform lowp int gridType;
    uniform vec2 gridUvScale;
    uniform vec2 gridUvOffset;
    uniform float gridResolution;
    uniform float gridAlpha;

    #define GRID_IS_SQUARE (gridType == GRID_SQUARE)
    #define GRID_IS_HEXAGONAL ((GRID_HEXODDR <= gridType) && (gridType <= GRID_HEXEVENQ))
    #define GRID_IS_HEXAGONAL_COLUMNS ((gridType == GRID_HEXODDQ) || (gridType == GRID_HEXEVENQ))
    #define GRID_IS_HEXAGONAL_EVEN ((gridType == GRID_HEXEVENR) || (gridType == GRID_HEXEVENQ))

    vec2 gridToCube(vec2 p) {
      float x = p.x;
      float y = p.y;
      float q;
      float r;
      float e = GRID_IS_HEXAGONAL_EVEN ? 1.0 : 0.0;
      if ( GRID_IS_HEXAGONAL_COLUMNS ) {
        q = ((2.0 * SQRT1_3) * x) - (2.0 / 3.0);
        r = (-0.5 * (q + e)) + y;
      } else {
        r = ((2.0 * SQRT1_3) * y) - (2.0 / 3.0);
        q = (-0.5 * (r + e)) + x;
      }
      return vec2(q, r);
    }

    vec2 gridCubeRound(vec2 a) {
      float q = a[0];
      float r = a[1];
      float s = -q - r;
      float iq = floor(q + 0.5);
      float ir = floor(r + 0.5);
      float is = floor(s + 0.5);
      float dq = abs(iq - q);
      float dr = abs(ir - r);
      float ds = abs(is - s);
      if ( (dq > dr) && (dq > ds) ) {
        iq = -ir - is;
      } else if ( dr > ds ) {
        ir = -iq - is;
      } else {
        is = -iq - ir;
      }
      return vec2(iq, ir);
    }

    float gridEdgeDistance(vec2 p) {
      if ( GRID_IS_SQUARE ) {
        vec2 d = abs(p - floor(p + 0.5));
        return min(d.x, d.y);
      }
      if ( GRID_IS_HEXAGONAL ) {
        vec2 a = gridToCube(p);
        vec2 b = gridCubeRound(a);
        vec2 c = b - a;
        float q = c[0];
        float r = c[1];
        float s = -q - r;
        return (2.0 - (abs(q - r) + abs(r - s) + abs(s - q))) * 0.25;
      }
      return 1.0;
    }

    float gridStep(float edge, float x) {
      return clamp(((x - edge) * gridResolution) + 0.5, 0.0, 1.0);
    }

    float gridCoverage(float distance, float thickness) {
      return gridStep(-0.5 * thickness, distance) - gridStep(0.5 * thickness, distance);
    }

    void main() {
      ${this.FRAGMENT_BEGIN}
      // Where the picture's brightness changes, there is a contour
      vec2 texel = 1.4 / screenDimensions;
      float left = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs - vec2(texel.x, 0.0)).rgb);
      float right = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs + vec2(texel.x, 0.0)).rgb);
      float up = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs - vec2(0.0, texel.y)).rgb);
      float down = perceivedBrightness(texture2D(primaryTexture, vSamplerUvs + vec2(0.0, texel.y)).rgb);
      float edge = smoothstep(0.06, 0.19, abs(right - left) + abs(down - up));

      // The scene's grid, while it is drawn: thin lines (about 1.5 screen pixels) in the look's tint
      float gridLine = 0.0;
      if ( gridAlpha > 0.0 ) {
        vec2 gridCoord = vSamplerUvs * gridUvScale + gridUvOffset;
        float thickness = 1.5 / max(gridResolution, 0.001);
        gridLine = gridCoverage(gridEdgeDistance(gridCoord), thickness) * gridAlpha;
      }

      // Scanlines, and the band that sweeps down the screen: the lines light up as it passes
      float lines = 0.88 + 0.12 * sin(vUvs.y * screenDimensions.y * 1.5708);
      float band = 1.0 - smoothstep(0.0, 0.07, abs(vUvs.y - fract(time * 0.22)));

      vec3 tint = vec3(0.13, 0.72, 0.57);
      finalColor = tint * (edge * (0.6 + 0.5 * band) + gridLine * (0.24 + 0.16 * band) + 0.012) * lines;
      ${this.FALLOFF}
      // The tint is this shader's own: the ending is the base one, without the sight color's multiply
      gl_FragColor = vec4(finalColor, 1.0) * depth;
    }`;
  }

  /** @inheritdoc */
  static get defaultUniforms() {
    return {
      ...super.defaultUniforms,
      gridType: 0,
      gridUvScale: [1, 1],
      gridUvOffset: [0, 0],
      gridResolution: 1,
      gridAlpha: 0
    };
  }

  /** @inheritdoc */
  get isRequired() {
    return true;
  }
}
