/**
 * Marking what our senses find: Foundry marks a token only when basic sight and light don't reach it (a
 * creature in plain sight is drawn as it is, with no mark). Our senses (canvas/detectionModes.mjs) have
 * marks of their own — the sonar rings, the heat glow — so they are drawn on every creature they find,
 * in plain sight or not. The core's detection modes keep the core's rule.
 */
const SENSES = ['echolocation', 'thermalVision', 'blindsight', 'bloodSense'];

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

/** Init: the visibility that marks what the senses find (the canvas builds its groups from CONFIG.Canvas). */
export function setupVisibility() {
  const visibility = CONFIG.Canvas?.groups?.visibility;
  if (!visibility) return;
  visibility.groupClass = SdmCanvasVisibility;
}
