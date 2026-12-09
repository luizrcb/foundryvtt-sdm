/**
 * What the senses show on the canvas (canvas/detectionModes.mjs, canvas/visionModes.mjs):
 *
 *  - Foundry marks a token only when basic sight and light don't reach it (a creature in plain sight is
 *    drawn as it is, with no mark). The senses that have a look of their own — the tremor waves, the sonar
 *    rings, the heat glow — are drawn on every creature they find, in plain sight or not. The senses with
 *    no look of their own (the core's see all, sense all, sense invisibility) keep the core's rule.
 *  - Heat vision shows heat, not light: a body with no temperature (a construct, a golem…) isn't drawn,
 *    though the look would draw it like any other. The one you look through and the ones you control stay.
 */
import { temperatureOf } from './detectionModes.mjs';

const SENSES = ['feelTremor', 'echolocation', 'thermalVision', 'blindsight', 'bloodSense'];

export class SdmCanvasVisibility extends foundry.canvas.groups.CanvasVisibility {
  /** @override */
  testVisibility(points, options = {}) {
    const visible = super.testVisibility(points, options);
    const object = options.object;
    // Not seen at all: the core already marked it with the mode that found it (ours included)
    if (!visible || !(object instanceof foundry.canvas.placeables.Token) || object.detectionFilter) return visible;
    const config = this._createVisibilityTestConfig(points, options);
    const modes = CONFIG.Canvas.detectionModes;
    for (const source of canvas.effects.visionSources) {
      if (!source.active) continue;
      const detection = source.object.document.detectionModes ?? {};
      for (const id of SENSES) {
        const mode = detection[id];
        const dm = modes[id];
        if (!mode?.enabled || !dm) continue;
        if (dm.testVisibility(source, mode, config) !== true) continue;
        object.detectionFilter = dm.constructor.getDetectionFilter();
        return visible;
      }
    }
    return visible;
  }
}

/** Is this client looking through the heat vision mode? */
const heatVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'thermalVision';

/** A body with no heat, in that look: nothing to draw (the token looked through and those controlled stay). */
const noHeatInView = token =>
  heatVision() && !token.controlled && !token.isPreview && !token.vision?.active && temperatureOf(token.actor) === 'neutral';

/** Init: the canvas visibility and the token class (the canvas builds its groups from CONFIG.Canvas). */
export function setupVisibility() {
  const visibility = CONFIG.Canvas?.groups?.visibility;
  if (visibility) visibility.groupClass = SdmCanvasVisibility;
  // The other token classes are under this one: it is registered last (documents/token.mjs, canvas/token-life-bar.mjs)
  const BaseToken = CONFIG.Token.objectClass;
  CONFIG.Token.objectClass = class SdmVisionToken extends BaseToken {
    /** @override */
    get isVisible() {
      return !noHeatInView(this) && super.isVisible;
    }
  };
}
