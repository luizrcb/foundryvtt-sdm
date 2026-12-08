/**
 * The system's detection modes (Foundry keeps the SOUND type for hearing, with no mode of its own):
 *
 *  - echolocation (after Crucible's): sound, 360°, stopped by walls and total cover, no light needed
 *    and it finds invisible creatures. A deaf creature cannot use it.
 *  - thermal vision (after Crucible's): sight, stopped by walls and limited by the vision angle, it
 *    sees in the dark and only creatures with a temperature — machines and constructs have none — each
 *    tier with a glow of its own (hot orange/red, cold blue/purple).
 *
 * Both are offered in an effect's Vision tab (helpers/vision.mjs) and in the Token config. The range
 * comes from the effect's vision range (spaces). A temperature comes from an active effect ("Thermal: …"
 * in the Extra folder), else the actor's `flags.sdm.temperature` (boiling, warm, cool, gelid, neutral),
 * else its creature tags (the dead run cold, machines have no heat, everything else is warm).
 */
import { tagsOf } from '../helpers/tags.mjs';

const detectionType = () => foundry.canvas.perception.DetectionMode.DETECTION_TYPES;

/* -------------------------------------------- */
/*  Echolocation                                */
/* -------------------------------------------- */

class DetectionModeEcholocation extends foundry.canvas.perception.DetectionMode {
  constructor() {
    super({
      id: 'echolocation',
      label: 'SDM.Vision.echolocation',
      type: detectionType().SOUND,
      walls: true,
      angle: false
    });
  }

  /** The creatures it finds get a wavy outline (cyan, apart from the magenta of trembling). */
  static getDetectionFilter() {
    return (this._detectionFilter ??= foundry.canvas.rendering.filters.OutlineOverlayFilter.create({
      outlineColor: [0.35, 0.85, 1, 1],
      knockout: true,
      wave: true
    }));
  }

  /** Only creatures; a deaf creature cannot echo. Walls and range are the base test. */
  _canDetect(visionSource, target) {
    if (!(target instanceof foundry.canvas.placeables.Token)) return false;
    const source = visionSource.object?.document;
    if (source?.hasStatusEffect?.('deaf')) return false;
    return true;
  }
}

/* -------------------------------------------- */
/*  Thermal vision                              */
/* -------------------------------------------- */

// Hottest to coldest; neutral (no thermal contrast) has no glow: it is not seen at all
const GLOW_COLORS = {
  boiling: [1, 0.1, 0, 1],
  warm: [1, 0.55, 0, 1],
  cool: [0.25, 0.5, 1, 1],
  gelid: [0.6, 0.3, 1, 1]
};
const TEMPERATURES = [...Object.keys(GLOW_COLORS), 'neutral'];

// Tags that say what the body is worth as heat (helpers/tags.mjs): the dead run cold, machines none
const COLD_TAGS = ['undead', 'skeleton', 'zombie', 'vampire', 'ghost', 'spirit', 'wraith', 'revenant', 'ghoul'];
const HEATLESS_TAGS = ['machine', 'construct', 'golem', 'automaton', 'robot', 'android', 'synthetic', 'homunculus', 'servitor', 'crystal'];

/**
 * An actor's temperature tier for thermal vision: an active effect says it (the "Thermal: …" effects
 * dragged from the compendium), else its `flags.sdm.temperature`, else its creature tags (cold for the
 * dead, none for machines, warm for the rest).
 */
export function temperatureOf(actor) {
  if (!actor) return null;
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    const tier = `${effect.getFlag?.('sdm', 'temperature') ?? ''}`.trim();
    if (effect.active && TEMPERATURES.includes(tier)) return tier;
  }
  const flagged = `${actor.getFlag?.('sdm', 'temperature') ?? ''}`.trim();
  if (TEMPERATURES.includes(flagged)) return flagged;
  const tags = tagsOf(actor);
  if (HEATLESS_TAGS.some(tag => tags.has(tag))) return 'neutral';
  if (COLD_TAGS.some(tag => tags.has(tag))) return 'gelid';
  return 'warm';
}

class DetectionModeThermalVision extends foundry.canvas.perception.DetectionMode {
  constructor() {
    super({
      id: 'thermalVision',
      label: 'SDM.Vision.thermalVision',
      type: detectionType().SIGHT
    });
  }

  // One glow filter per tier, made once; the tier of the target being tested, for the filter below
  static #filters = new Map();
  static #pending = null;

  static getDetectionFilter() {
    const tier = this.#pending;
    this.#pending = null;
    if (!tier) return undefined;
    let filter = this.#filters.get(tier);
    if (!filter) {
      filter = foundry.canvas.rendering.filters.GlowOverlayFilter.create({ glowColor: GLOW_COLORS[tier] });
      this.#filters.set(tier, filter);
    }
    return filter;
  }

  /**
   * Only creatures; the blind and the incapacitated cannot look; no light needed (the base darkness
   * test is left out on purpose), walls and the vision angle still count.
   */
  _canDetect(visionSource, target) {
    if (!(target instanceof foundry.canvas.placeables.Token)) return false;
    const source = visionSource.object?.document;
    if (source?.hasStatusEffect?.('blind') || source?.hasStatusEffect?.('incapacitated')) return false;
    const tier = temperatureOf(target.actor);
    if (!tier || tier === 'neutral') return false;
    this.constructor.#pending = tier;
    return true;
  }
}

/** Init: the system's detection modes (the Token config and the effect's Vision tab list them). */
export function setupDetectionModes() {
  if (!CONFIG.Canvas?.detectionModes) return;
  CONFIG.Canvas.detectionModes.echolocation = new DetectionModeEcholocation();
  CONFIG.Canvas.detectionModes.thermalVision = new DetectionModeThermalVision();
}
