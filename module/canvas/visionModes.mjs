/**
 * The system's vision modes (the look of the two senses in canvas/detectionModes.mjs):
 *
 *  - echolocation: the world as sonar, cyan waves, no light needed (echoing, a deaf creature can't).
 *  - heat vision: the world in heat, desaturated and warm, no light needed (the blind can't look).
 *
 * A vision mode only changes how the sight is drawn: the walls, the range and which creatures are found
 * are the detection modes' business. Both are offered in an effect's Vision tab (helpers/vision.mjs) and
 * in the Token config; the range comes from the effect.
 */

// Echolocation's waves; the core's tremorsense has the same shaders in magenta
const ECHO_COLOR = [0.35, 0.85, 1];
// Heat vision's warmth: a warm grey, the tone without the shout (a token's sight color tints the scene and
// the seen area both, so a softer one is what keeps the look from turning orange)
const HEAT_COLOR = '#e3c6b3';

/** Init: the system's vision modes (the Token config and the effect's Vision tab list them). */
export function setupVisionModes() {
  if (!CONFIG.Canvas?.visionModes) return;
  const { VisionMode } = foundry.canvas.perception;
  const shaders = foundry.canvas.rendering.shaders;
  const off = VisionMode.LIGHTING_VISIBILITY.DISABLED;
  // No light at all: these senses don't need it, and lights would wash their look away
  const unlit = () => ({
    background: { visibility: off },
    illumination: { visibility: off },
    coloration: { visibility: off },
    darkness: { visibility: off }
  });

  // Echolocation: the core's tremorsense look, in cyan instead of magenta
  CONFIG.Canvas.visionModes.echolocation = new VisionMode(
    {
      id: 'echolocation',
      label: 'SDM.VisionMode.echolocation',
      canvas: {
        shader: shaders.ColorAdjustmentsSamplerShader,
        uniforms: { contrast: 0, saturation: -0.8, exposure: -0.65 }
      },
      lighting: unlit(),
      vision: {
        darkness: { adaptive: false },
        defaults: { attenuation: 0, contrast: 0.2, saturation: -0.3, brightness: 1 },
        background: { shader: shaders.WaveBackgroundVisionShader, uniforms: { colorTint: ECHO_COLOR } },
        // The rings are the coloration shader's colorEffect (its default is the core's magenta)
        coloration: { shader: shaders.WaveColorationVisionShader, uniforms: { colorEffect: ECHO_COLOR } }
      }
    },
    { animated: true }
  );

  // Heat vision: no light, the scene almost grey and warm (the creatures' glows are the detection mode's)
  CONFIG.Canvas.visionModes.thermalVision = new VisionMode({
    id: 'thermalVision',
    label: 'SDM.VisionMode.thermalVision',
    canvas: {
      shader: shaders.ColorAdjustmentsSamplerShader,
      uniforms: { contrast: 0.15, saturation: -0.8, exposure: 0.25 }
    },
    lighting: unlit(),
    vision: {
      darkness: { adaptive: false },
      defaults: { color: HEAT_COLOR, attenuation: 0, contrast: 0.15, saturation: -0.5, brightness: 1 }
    }
  });
}
