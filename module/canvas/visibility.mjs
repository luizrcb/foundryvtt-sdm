/**
 * What the senses show on the canvas (canvas/detectionModes.mjs, canvas/visionModes.mjs):
 *
 *  - Foundry marks a token only when basic sight and light don't reach it (a creature in plain sight is
 *    drawn as it is, with no mark). The senses that have a look of their own — the tremor waves, the sonar
 *    rings, the heat glow — are drawn on every creature they find, in plain sight or not. The senses with
 *    no look of their own (the core's see all, sense all, sense invisibility) keep the core's rule.
 *  - A look shows what its sense finds, not what the eyes would: heat vision doesn't draw a body with no
 *    heat (a construct, a golem…), and the tremor look doesn't draw one that feel tremors doesn't find
 *    (flying, hovering). The token you look through and the ones you control stay.
 *  - Tremorsense goes through the ground: while that look is on, the walls don't bound what the token sees.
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

/** Is this client looking through the heat vision mode (canvas/visionModes.mjs) or the core's tremorsense? */
const heatVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'thermalVision';
const tremorVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'tremorsense';

/** A body with no heat, in that look: nothing to draw. */
const noHeatInView = token => heatVision() && temperatureOf(token.actor) === 'neutral';

/**
 * Whether the sense finds this token, the same test the canvas does for its mark: true, false, or null
 * when the look's token has no such sense (nothing to hide by).
 */
function foundBy(token, id) {
  const source = canvas?.visibility?.visionModeData?.source;
  const mode = source?.object?.document?.detectionModes?.[id];
  const detection = CONFIG.Canvas?.detectionModes?.[id];
  if (!source?.active || !mode?.enabled || !detection) return null;
  const config = canvas.visibility._createVisibilityTestConfig(token.document.getVisibilityTestPoints(), { tolerance: 0, object: token });
  return detection.testVisibility(source, mode, config) === true;
}

/** A flying or hovering creature isn't on the ground for the tremor look: nothing to draw. */
const offGroundInTremor = token => tremorVision() && foundBy(token, 'feelTremor') === false;

/** Init: the canvas visibility and the token class (the canvas builds its groups from CONFIG.Canvas). */
export function setupVisibility() {
  const visibility = CONFIG.Canvas?.groups?.visibility;
  if (visibility) visibility.groupClass = SdmCanvasVisibility;
  // The other token classes are under this one: it is registered last (documents/token.mjs, canvas/token-life-bar.mjs)
  const BaseToken = CONFIG.Token.objectClass;
  CONFIG.Token.objectClass = class SdmVisionToken extends BaseToken {
    /** @override */
    get isVisible() {
      if (!super.isVisible) return false;
      if (this.controlled || this.isPreview || this.vision?.active) return true;
      return !noHeatInView(this) && !offGroundInTremor(this);
    }

    /** @override Tremorsense goes through the ground: walls and doors don't bound that look's vision. */
    _getVisionSourceData() {
      const data = super._getVisionSourceData();
      if (data.visionMode === 'tremorsense') data.walls = false;
      return data;
    }
  };
}
