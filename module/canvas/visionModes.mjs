/**
 * The system's vision modes (the look of the senses in canvas/detectionModes.mjs):
 *
 *  - echolocation: the world as sonar, cyan waves, no light needed (echoing, a deaf creature can't).
 *  - heat vision: the world in heat, desaturated and warm, no light needed (the blind can't look).
 *  - electromagnetic vision: the world as a technical schematic, green-cyan contours, the scene's grid
 *    in the same tint, scanlines and a sweeping band, no light needed (the blind can't read it).
 *
 * A vision mode only changes how the sight is drawn: the walls, the range and which creatures are found
 * are the detection modes' business. They are offered in an effect's Vision tab (helpers/vision.mjs) and
 * in the Token config; the range comes from the effect.
 */
import { EmScanBackgroundVisionShader } from './em-shader.mjs';

// Echolocation's waves; the core's tremorsense has the same shaders in magenta
const ECHO_COLOR = [0.35, 0.85, 1];
// Heat vision's warmth, the default: a warm grey, the tone without the shout (a token's sight color tints
// the scene and the seen area both, so a softer one is what keeps the look from turning orange)
const HEAT_COLOR = '#e3c6b3';
// The tones a scene may pick for the heat look, deep enough to read as a thermal camera (the creatures'
// marks, drawn above the vision layers, stay their own colors)
export const THERMAL_COLORS = {
  blue: '#3d639e',
  violet: '#6a4a94',
  grey: '#8c8c8c',
  orange: '#bf7a3f'
};

/**
 * The heat look's tone for a scene: its own pick (Scene config, Vision tab), else nothing — the mode's
 * own warm grey (the two senses' marks never change with it).
 */
export function thermalColorOf(scene) {
  const thermal = scene?.getFlag?.('sdm', 'thermal');
  if (!thermal) return '';
  if (thermal.preset === 'custom') return `${thermal.color ?? ''}`.trim();
  return THERMAL_COLORS[thermal.preset] ?? '';
}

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

  // Electromagnetic vision: the world as a schematic — the edges of what is in view in green-cyan over
  // black, the scene's grid in the same tint, fine scanlines, and a band sweeping down the screen. The
  // tint is the shader's own.
  const emVision = new VisionMode(
    {
      id: 'emVision',
      label: 'SDM.VisionMode.emVision',
      canvas: {
        shader: shaders.ColorAdjustmentsSamplerShader,
        uniforms: { contrast: 0.15, saturation: -1, exposure: -0.35 }
      },
      lighting: unlit(),
      vision: {
        darkness: { adaptive: false },
        defaults: { attenuation: 0, contrast: 0, saturation: 0, brightness: 1 },
        background: { shader: EmScanBackgroundVisionShader }
      }
    },
    { animated: true }
  );
  CONFIG.Canvas.visionModes.emVision = emVision;
  // The grid is mapped from screen to scene: keep its uniforms current as the camera moves
  const animateEm = VisionMode.prototype.animate;
  emVision.animate = function(dt) {
    animateEm.call(this, dt);
    updateEmGridUniforms(this);
  };

  // The core's tremorsense under the system's name for it: the look that pairs with the feel-tremors sense
  if (CONFIG.Canvas.visionModes.tremorsense) CONFIG.Canvas.visionModes.tremorsense.label = 'SDM.VisionMode.tremorsense';

  // The scene's own tone for the heat look (Scene config, Vision tab)
  Hooks.on('renderSceneConfig', onRenderSceneConfig);
  Hooks.on('updateScene', (scene, changes) => {
    if (!canvas?.ready || scene !== canvas.scene || !foundry.utils.hasProperty(changes, 'flags.sdm.thermal')) return;
    // The tone is read when the vision shapes are built: rebuild them for whoever is looking right now
    canvas.perception.update({ initializeVision: true, initializeVisionModes: true, refreshPrimary: true });
  });
}

/**
 * Map the screen to the scene's grid for the electromagnetic look (canvas/em-shader.mjs): the grid
 * lines are drawn in the vision background, so they follow the camera and the scene's grid.
 */
function updateEmGridUniforms(source) {
  const u = source?.layers?.background?.shader?.uniforms;
  if (!u || !u.gridUvScale || !u.gridUvOffset) return;
  const grid = canvas?.grid;
  const transform = canvas?.stage?.worldTransform;
  if (!grid || !transform) return;
  const screen = canvas.screenDimensions;
  const w = screen?.[0] || canvas.app?.renderer?.screen?.width || 0;
  const h = screen?.[1] || canvas.app?.renderer?.screen?.height || 0;
  if (!(w > 0) || !(h > 0)) return;
  const size = grid.size || canvas.dimensions?.size || 1;
  const p = { x: 0, y: 0 };
  transform.applyInverse(p, p);
  const x0 = p.x;
  const y0 = p.y;
  p.x = w;
  p.y = h;
  transform.applyInverse(p, p);
  u.gridUvOffset[0] = x0 / size;
  u.gridUvOffset[1] = y0 / size;
  u.gridUvScale[0] = (p.x - x0) / size;
  u.gridUvScale[1] = (p.y - y0) / size;
  const resolution = canvas.app?.renderer?.resolution || 1;
  u.gridResolution = size * (canvas.stage.scale?.x || 1) * resolution;
  const drawn = grid.type !== CONST.GRID_TYPES.GRIDLESS && grid.thickness > 0 && grid.alpha > 0;
  u.gridType = grid.type;
  u.gridAlpha = drawn ? 1 : 0;
}

/* -------------------------------------------- */
/*  Scene config                                */
/* -------------------------------------------- */

/** "Thermal vision" in the scene's Vision tab: the tone of the heat look on this scene. */
function onRenderSceneConfig(app, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  const scene = app.document;
  if (!root || !scene || root.querySelector('.sdm-scene-thermal')) return;
  const tab = root.querySelector('.tab[data-tab="visibility"]') ?? root.querySelector('form') ?? root;
  const thermal = scene.getFlag('sdm', 'thermal') ?? {};
  const l = key => game.i18n.localize(key);
  const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
  const presets = ['', ...Object.keys(THERMAL_COLORS), 'custom'];
  const options = presets
    .map(key => `<option value="${key}"${(thermal.preset ?? '') === key ? ' selected' : ''}>${esc(l(`SDM.Thermal.Preset.${key || 'default'}`))}</option>`)
    .join('');
  const custom = thermal.preset === 'custom';
  const color = esc(thermal.color || THERMAL_COLORS.blue);
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'sdm-scene-thermal';
  fieldset.innerHTML = `
    <legend>${esc(l('SDM.Thermal.Title'))}</legend>
    <div class="form-group">
      <label>${esc(l('SDM.Thermal.Tone'))}</label>
      <div class="form-fields">
        <select name="flags.sdm.thermal.preset">${options}</select>
        <input type="color" name="flags.sdm.thermal.color" value="${color}"${custom ? '' : ' hidden'}>
      </div>
    </div>
    <p class="hint">${esc(l('SDM.Thermal.Hint'))}</p>`;
  tab.append(fieldset);
  fieldset.querySelector('select').addEventListener('change', event => {
    fieldset.querySelector('input[type="color"]').hidden = event.target.value !== 'custom';
  });
}
