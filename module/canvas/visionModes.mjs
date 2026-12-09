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
// Heat vision's warmth, the default: a warm grey, the tone without the shout (a token's sight color tints
// the scene and the seen area both, so a softer one is what keeps the look from turning orange)
const HEAT_COLOR = '#e3c6b3';
// The tones a scene may pick for the heat look, all light and desaturated so the creatures' marks stay
// readable on them (canvas/visibility.mjs applies the scene's pick at render time)
export const THERMAL_COLORS = {
  blue: '#b7c4d6',
  violet: '#c4b7d6',
  grey: '#d9d9d9',
  orange: '#e8c3a3'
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

  // The scene's own tone for the heat look (Scene config, Vision tab)
  Hooks.on('renderSceneConfig', onRenderSceneConfig);
  Hooks.on('updateScene', (scene, changes) => {
    if (!canvas?.ready || scene !== canvas.scene || !foundry.utils.hasProperty(changes, 'flags.sdm.thermal')) return;
    // The tone is read when the vision shapes are built: rebuild them for whoever is looking right now
    canvas.perception.update({ initializeVision: true, initializeVisionModes: true, refreshPrimary: true });
  });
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
