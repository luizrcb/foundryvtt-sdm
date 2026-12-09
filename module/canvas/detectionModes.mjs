/**
 * The system's detection modes (Foundry keeps the SOUND type for hearing, with no mode of its own):
 *
 *  - echolocation (after Crucible's): sound, 360°, stopped by walls and total cover, no light needed
 *    and it finds invisible creatures. A deaf creature cannot use it.
 *  - thermal vision (after Crucible's): sight, stopped by walls and limited by the vision angle, it
 *    sees in the dark and only creatures with a temperature — machines and constructs have none — each
 *    tier with a glow of its own (hot orange/red, cold blue/purple).
 *  - blindsight: creatures, 360°, stopped by walls, no light needed and no sight: it finds the invisible too.
 *  - feel tremors (the core's): the ground's vibration, 360° and around walls, no light needed; a flying,
 *    hovering, paralyzed or petrified body doesn't tremble (canvas/visibility hides it in that look).
 *  - blood sense: the wounded that bleed, 360°, around walls (a smell), no light needed; the bleeding
 *    condition counts even at full life. A machine, a construct, a skeleton or a ghost has no blood to
 *    smell, nor a body tagged "dried" or with the "Blood: Dried" / "Blood: None" effect, and nobody
 *    smells a wound that is healed. A "Blood: Fresh" effect says a body the tags would refuse does bleed.
 *
 * All are offered in an effect's Vision tab (helpers/vision.mjs) and in the Token config. The range
 * comes from the effect's vision range (spaces). A temperature comes from the burning condition — fire is
 * the hottest thing in view, whatever the body — else an active effect ("Thermal: …" in the Extra folder),
 * else the actor's `flags.sdm.temperature` (boiling, warm, cool, gelid, neutral), else its creature tags
 * (the dead run cold, metal and construct bodies have no heat, everything else is warm).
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
 * An actor's temperature tier for thermal vision: the burning condition says it first (fire is the
 * hottest thing in view, whatever the body), else an active effect (the "Thermal: …" effects dragged
 * from the compendium), else its `flags.sdm.temperature`, else its creature tags (cold for the dead,
 * none for metal and construct bodies, warm for the rest).
 */
export function temperatureOf(actor) {
  if (!actor) return null;
  // On fire: the hottest thing in view, whatever it is (even a body that has no heat of its own)
  if (actor.statuses?.has?.('burning')) return 'boiling';
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    const tier = `${effect.getFlag?.('sdm', 'temperature') ?? ''}`.trim();
    if (effect.active && TEMPERATURES.includes(tier)) return tier;
  }
  const flagged = `${actor.getFlag?.('sdm', 'temperature') ?? ''}`.trim();
  if (TEMPERATURES.includes(flagged)) return flagged;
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

/* -------------------------------------------- */
/*  Blindsight                                  */
/* -------------------------------------------- */

class DetectionModeBlindsight extends foundry.canvas.perception.DetectionMode {
  constructor() {
    super({
      id: 'blindsight',
      label: 'SDM.Vision.blindsight',
      type: detectionType().OTHER,
      walls: true,
      angle: false
    });
  }

  /** The creatures it finds get a white outline. */
  static getDetectionFilter() {
    return (this._detectionFilter ??= foundry.canvas.rendering.filters.OutlineOverlayFilter.create({
      outlineColor: [1, 1, 1, 1],
      knockout: true,
      wave: false
    }));
  }

  /** Only creatures; no sight needed (being blind is no hindrance), and the invisible are found too. */
  _canDetect(visionSource, target) {
    return target instanceof foundry.canvas.placeables.Token;
  }
}

/* -------------------------------------------- */
/*  Blood sense                                 */
/* -------------------------------------------- */

// Bodies with no blood to smell: machines and constructs, the dry or the incorporeal dead, stone and
// plants. "dried" (a corpse that ran dry) is the tag the Referee puts on a body by hand.
const BLOODLESS_TAGS = [
  ...HEATLESS_TAGS,
  'machine',
  'synthetic',
  'homunculus',
  'servitor',
  'skeleton',
  'ghost',
  'spirit',
  'wraith',
  'dried',
  'elemental',
  'mineral',
  'plant',
  'fungus'
];

class DetectionModeBloodSense extends foundry.canvas.perception.DetectionMode {
  constructor() {
    super({
      id: 'bloodSense',
      label: 'SDM.Vision.bloodSense',
      type: detectionType().OTHER,
      walls: false,
      angle: false
    });
  }

  /** The wounded it smells get a dark red outline. */
  static getDetectionFilter() {
    return (this._detectionFilter ??= foundry.canvas.rendering.filters.OutlineOverlayFilter.create({
      outlineColor: [0.6, 0, 0, 1],
      knockout: true,
      wave: false
    }));
  }

  /** Only creatures that bleed, and only while they are wounded. */
  _canDetect(visionSource, target) {
    if (!(target instanceof foundry.canvas.placeables.Token)) return false;
    return isBlooded(target.actor) && isWounded(target.actor);
  }
}

// What an effect or the actor says about its blood ("Blood: …" in the Extra folder): fresh bleeds, the
// other two don't
const BLOOD_TIERS = ['fresh', 'dried', 'none'];

/**
 * A body with blood to smell: an effect says it ("Blood: …" dragged from the compendium), else the
 * actor's `flags.sdm.blood`, else its creature tags (machines, constructs, the dry dead, stone and
 * plants have none).
 */
export function isBlooded(actor) {
  if (!actor) return false;
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    const tier = `${effect.getFlag?.('sdm', 'blood') ?? ''}`.trim();
    if (effect.active && BLOOD_TIERS.includes(tier)) return tier === 'fresh';
  }
  const flagged = `${actor.getFlag?.('sdm', 'blood') ?? ''}`.trim();
  if (BLOOD_TIERS.includes(flagged)) return flagged === 'fresh';
  const tags = tagsOf(actor);
  return !BLOODLESS_TAGS.some(tag => tags.has(tag));
}

/** A wound to smell: the bleeding condition, or life below its max (a body with no life has no wound). */
export function isWounded(actor) {
  if (!actor) return false;
  if (actor.statuses?.has?.('bleeding')) return true;
  const life = actor.system?.life;
  return !!life && Number(life.value) < Number(life.max);
}

/* -------------------------------------------- */
/*  Feel tremors (the core's, still bodies out) */
/* -------------------------------------------- */

// Bodies that don't tremble: paralyzed (no movement) and petrified (stone, which is the ground itself)
const STILL_STATUSES = ['paralysis', 'petrified'];

class DetectionModeTremorStill extends foundry.canvas.perception.DetectionModeTremor {
  /** @override */
  _canDetect(visionSource, target) {
    if (!super._canDetect(visionSource, target)) return false;
    return !STILL_STATUSES.some(status => target.document.hasStatusEffect(status));
  }
}

/** Init: the system's detection modes (the Token config and the effect's Vision tab list them). */
export function setupDetectionModes() {
  if (!CONFIG.Canvas?.detectionModes) return;
  CONFIG.Canvas.detectionModes.echolocation = new DetectionModeEcholocation();
  CONFIG.Canvas.detectionModes.thermalVision = new DetectionModeThermalVision();
  CONFIG.Canvas.detectionModes.blindsight = new DetectionModeBlindsight();
  CONFIG.Canvas.detectionModes.bloodSense = new DetectionModeBloodSense();
  // The core's feel tremors with the still bodies out (same id, label and filter)
  if (CONFIG.Canvas.detectionModes.feelTremor) {
    CONFIG.Canvas.detectionModes.feelTremor = new DetectionModeTremorStill({
      id: 'feelTremor',
      label: 'DETECTION.FeelTremor',
      type: detectionType().MOVE,
      walls: false,
      angle: false
    });
  }
}
