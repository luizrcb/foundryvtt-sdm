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
 * else the burning condition, else its creature tags (burning things boil, the dead run cold, metal
 * and construct bodies have no heat, everything else is warm).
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

// Tags that say what the body is worth as heat (helpers/tags.mjs): fire first, then the dead cold,
// then the metal and construct bodies with no heat. Synthetic, machine and role tags don't say heat:
// UVG's living synthetics (Purplelander, Falscher) and biomech beings stay warm, and a combustion
// machine (the Dieseler) runs hot — those are per-actor "Thermal: …" effects.
const BOILING_TAGS = ['burning'];
const COLD_TAGS = ['undead', 'skeleton', 'zombie', 'vampire', 'ghost', 'spirit', 'wraith', 'revenant', 'ghoul'];
const HEATLESS_TAGS = ['construct', 'golem', 'automaton', 'robot', 'android', 'crystal'];

/**
 * An actor's temperature tier for thermal vision: an active effect says it (the "Thermal: …" effects
 * dragged from the compendium), else its `flags.sdm.temperature`, else the burning condition, else its
 * creature tags (boiling for the burning, cold for the dead, none for metal and construct bodies, warm
 * for the rest).
 */
export function temperatureOf(actor) {
  if (!actor) return null;
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    const tier = `${effect.getFlag?.('sdm', 'temperature') ?? ''}`.trim();
    if (effect.active && TEMPERATURES.includes(tier)) return tier;
  }
  const flagged = `${actor.getFlag?.('sdm', 'temperature') ?? ''}`.trim();
  if (TEMPERATURES.includes(flagged)) return flagged;
  // On fire: the hottest thing in view, whatever it is
  if (actor.statuses?.has?.('burning')) return 'boiling';
  const tags = tagsOf(actor);
  if (BOILING_TAGS.some(tag => tags.has(tag))) return 'boiling';
  if (COLD_TAGS.some(tag => tags.has(tag))) return 'gelid';
  if (HEATLESS_TAGS.some(tag => tags.has(tag))) return 'neutral';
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
