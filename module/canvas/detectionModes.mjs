/**
 * The system's detection modes (Foundry keeps the SOUND type for hearing, with no mode of its own):
 *
 *  - echolocation (after Crucible's): sound, 360°, stopped by walls and total cover, no light needed
 *    and it finds invisible creatures. A deaf creature cannot use it.
 *  - thermal vision (after Crucible's): sight, stopped by walls and limited by the vision angle, it
 *    sees in the dark and only creatures with a temperature — machines and constructs have none — each
 *    tier with a glow of its own (hot orange/red, cold blue/purple).
 *  - electromagnetic vision: sight, stopped by walls and limited by the vision angle, it reads two
 *    signatures in the dark. A running current — a machine, a construct, a body tagged electric — glows
 *    bright green-cyan; metal alone (iron, brass, bronze, gold, silver, lead) only returns a weak echo,
 *    a thin contour. Flesh has no signal, a machine that is off has none either ("EM: None"), and an
 *    invisible body still emits. The other half of the thermal's world.
 *  - blindsight: creatures, 360°, stopped by walls, no light needed and no sight: it finds the invisible too.
 *  - see the invisible (the core's): sight, stopped by walls and the vision angle; it finds an invisible
 *    body, and the objects that declare it (a tile, a door, a drawing, an aura's area: invisible ink).
 *  - feel tremors (the core's): the ground's vibration, 360° and around walls, no light needed; a flying,
 *    hovering, paralyzed or petrified body doesn't tremble (canvas/visibility hides it in that look).
 *  - blood sense: the wounded that bleed, 360°, around walls (a smell), no light needed; the bleeding
 *    condition counts even at full life, and a body covered in blood — its own or not — is smelled
 *    whatever it is. A machine, a construct, a skeleton or a ghost has no blood to smell, nor a body
 *    tagged "dried" or with the "Blood: Dried" / "Blood: None" effect, and nobody smells a wound that is
 *    healed. A "Blood: Fresh" effect says a body the tags would refuse does bleed.
 *
 * All are offered in an effect's Vision tab (helpers/vision.mjs) and in the Token config. The range
 * comes from the effect's vision range (spaces).
 *
 * A tile can be found by these senses too: its own Sentidos tab (sheets/tile-config.mjs) says which
 * ones find it, and canvas/visibility hides it from whoever doesn't. A tile isn't a creature: it has no
 * heat to read, no blood to smell and no body to tremble — the tab's tick is the whole answer.
 *
 * A temperature comes from the burning condition — fire is the hottest thing in view, whatever the
 * body — else an active effect ("Thermal: …" in the Extra folder),
 * else the actor's `flags.sdm.temperature` (boiling, warm, cool, gelid, neutral), else its creature tags
 * (the dead run cold, metal and construct bodies have no heat, everything else is warm).
 */
import { tagsOf } from '../helpers/tags.mjs';

const detectionType = () => foundry.canvas.perception.DetectionMode.DETECTION_TYPES;

/**
 * Senses a tile can be found by (its Sentidos tab, sheets/tile-config.mjs): the ones with a look of
 * their own, and the sight that sees the invisible (a tile can be "invisible ink"). The rest (see all,
 * sense all, sense invisibility) stay creature senses. A door shares the list (its own Sentidos,
 * module/sheets/wall-senses.mjs): a normal door that declares them is drawn only for whoever finds it.
 */
export const TILE_SENSES = ['blindsight', 'bloodSense', 'thermalVision', 'emVision', 'echolocation', 'feelTremor', 'seeInvisibility'];

/**
 * An object that declares a sense for itself (flags.sdm.senses, canvas/visibility): a tile, a door (the
 * control's wall), a drawing or a region (an aura's area). A creature is a token: it declares none.
 */
export function sensedObject(target, id) {
  const doc = target?.document ?? target?.wall?.document;
  if (!doc || !['Tile', 'Wall', 'Drawing', 'Region'].includes(doc.documentName)) return false;
  return !!doc.getFlag?.('sdm', `senses.${id}`);
}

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

  /** Only creatures and the tiles that sound finds; a deaf creature cannot echo. Walls and range are
   *  the base test. */
  _canDetect(visionSource, target) {
    if (!(target instanceof foundry.canvas.placeables.Token) && !sensedObject(target, 'echolocation')) return false;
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

  /** The glow of a temperature tier, made once (a tile's mark is the warm one, canvas/visibility). */
  static filterOf(tier = 'warm') {
    let filter = this.#filters.get(tier);
    if (!filter) {
      filter = foundry.canvas.rendering.filters.GlowOverlayFilter.create({ glowColor: GLOW_COLORS[tier] });
      this.#filters.set(tier, filter);
    }
    return filter;
  }

  static getDetectionFilter() {
    const tier = this.#pending;
    this.#pending = null;
    return tier ? this.filterOf(tier) : undefined;
  }

  /**
   * Only creatures with a temperature, and the tiles that heat finds; the blind and the incapacitated
   * cannot look; no light needed (the base darkness test is left out on purpose), walls and the vision
   * angle still count.
   */
  _canDetect(visionSource, target) {
    const token = target instanceof foundry.canvas.placeables.Token;
    if (!token && !sensedObject(target, 'thermalVision')) return false;
    const source = visionSource.object?.document;
    if (source?.hasStatusEffect?.('blind') || source?.hasStatusEffect?.('incapacitated')) return false;
    if (!token) {
      // A tile has no body to read: its heat is the warm glow (canvas/visibility draws it that way)
      this.constructor.#pending = 'warm';
      return true;
    }
    const tier = temperatureOf(target.actor);
    if (!tier || tier === 'neutral') return false;
    this.constructor.#pending = tier;
    return true;
  }
}

/* -------------------------------------------- */
/*  Electromagnetic vision                      */
/* -------------------------------------------- */

// A running current glows in the look's green-cyan; a metal body only returns a weak echo, and that is
// drawn as a thin contour, not a glow — dim and half transparent, so it reads as a hint, not a target
const EM_ACTIVE_GLOW = [0.22, 1, 0.78, 1];
const EM_FAINT_OUTLINE = [0.12, 0.58, 0.44, 0.5];
const EM_TIERS = ['active', 'faint', 'none'];

// Tags that say the body carries a current (helpers/tags.mjs): machines and the constructs that run on
// one, the living synthetics and the biomech bodies, and a body tagged electric. A dead machine is an
// "EM: None" effect, not a tag; a body with an implant is an "EM: Faint" one.
const EM_TAGS = [
  'machine',
  'construct',
  'golem',
  'automaton',
  'robot',
  'android',
  'cyborg',
  'biomech',
  'synthetic',
  'homunculus',
  'servitor',
  'machine-human',
  'electric'
];

// Metal returns the current weakly — it conducts and reflects it, it does not emit it — so it is the
// faint signature: a thin contour, not a glow. Uranium is left out on purpose: that is a radiation
// signature, not an electromagnetic one.
const EM_METAL_TAGS = ['metal', 'iron', 'brass', 'bronze', 'gold', 'silver', 'lead'];

/**
 * An actor's electromagnetic signature for electromagnetic vision: an active effect (the "EM: …"
 * effects dragged from the compendium) says it first, else its `flags.sdm.em`, else its creature tags —
 * a current when it runs (a machine, a body tagged electric), the weak return of metal otherwise, and
 * no signal at all for flesh.
 */
export function emSignatureOf(actor) {
  if (!actor) return 'none';
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    const tier = `${effect.getFlag?.('sdm', 'em') ?? ''}`.trim();
    if (effect.active && EM_TIERS.includes(tier)) return tier;
  }
  const flagged = `${actor.getFlag?.('sdm', 'em') ?? ''}`.trim();
  if (EM_TIERS.includes(flagged)) return flagged;
  const tags = tagsOf(actor);
  if (EM_TAGS.some(tag => tags.has(tag))) return 'active';
  return EM_METAL_TAGS.some(tag => tags.has(tag)) ? 'faint' : 'none';
}

class DetectionModeEmVision extends foundry.canvas.perception.DetectionMode {
  constructor() {
    super({
      id: 'emVision',
      label: 'SDM.Vision.emVision',
      type: detectionType().SIGHT
    });
  }

  // One mark per tier, made once; the tier of the target being tested, for the filter below
  static #filters = new Map();
  static #pending = null;

  /**
   * The mark of a signature tier: a glow while the body runs, a thin contour when it is only metal (a
   * tile's mark is the metal one — an object, not a body, canvas/visibility).
   */
  static filterOf(tier = 'faint') {
    const key = tier === 'active' ? 'active' : 'faint';
    let filter = this.#filters.get(key);
    if (!filter) {
      filter =
        key === 'active'
          ? foundry.canvas.rendering.filters.GlowOverlayFilter.create({ glowColor: EM_ACTIVE_GLOW })
          : foundry.canvas.rendering.filters.OutlineOverlayFilter.create({
              outlineColor: EM_FAINT_OUTLINE,
              thickness: [1, 1],
              knockout: true,
              wave: false
            });
      this.#filters.set(key, filter);
    }
    return filter;
  }

  static getDetectionFilter() {
    const tier = this.#pending;
    this.#pending = null;
    return tier ? this.filterOf(tier) : undefined;
  }

  /**
   * Only creatures with a current, and the tiles that EM finds; the blind and the incapacitated cannot
   * read; no light needed (the base darkness test is left out on purpose), walls and the vision angle
   * still count. A machine that is off has no signal, and an invisible one is still found (the base
   * invisibility test is left out too).
   */
  _canDetect(visionSource, target) {
    const token = target instanceof foundry.canvas.placeables.Token;
    if (!token && !sensedObject(target, 'emVision')) return false;
    const source = visionSource.object?.document;
    if (source?.hasStatusEffect?.('blind') || source?.hasStatusEffect?.('incapacitated')) return false;
    if (!token) {
      // A tile is an object, not a body: its metal returns a weak echo, drawn as the thin contour
      this.constructor.#pending = 'faint';
      return true;
    }
    const tier = emSignatureOf(target.actor);
    if (!tier || tier === 'none') return false;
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

  /** Only creatures and the tiles without sight finds; no sight needed (being blind is no hindrance),
   *  and the invisible are found too. */
  _canDetect(visionSource, target) {
    return target instanceof foundry.canvas.placeables.Token || sensedObject(target, 'blindsight');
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

  /** Only creatures with blood on them to smell — a wound, or blood that isn't theirs (a "Blood:
   *  Covered") — and the tiles that blood finds. */
  _canDetect(visionSource, target) {
    if (target instanceof foundry.canvas.placeables.Token) return smellsBlood(target.actor);
    return sensedObject(target, 'bloodSense');
  }
}

// What an effect or the actor says about its blood ("Blood: …" in the Extra folder): on the body (its own
// or someone else's), fresh and wounded-worthy, dried, or none at all
const BLOOD_TIERS = ['covered', 'fresh', 'dried', 'none'];

/** The tier an effect or the actor gives its blood ('' when only the tags say): helpers/tags.mjs. */
function bloodTierOf(actor) {
  for (const effect of actor?.allApplicableEffects?.() ?? []) {
    const tier = `${effect.getFlag?.('sdm', 'blood') ?? ''}`.trim();
    if (effect.active && BLOOD_TIERS.includes(tier)) return tier;
  }
  const flagged = `${actor?.getFlag?.('sdm', 'blood') ?? ''}`.trim();
  return BLOOD_TIERS.includes(flagged) ? flagged : '';
}

/** A body that bleeds: machines and constructs, the dry dead, stone and plants have no blood. */
function isBlooded(actor) {
  const tags = tagsOf(actor);
  return !BLOODLESS_TAGS.some(tag => tags.has(tag));
}

/** A wound to smell: the bleeding condition, or life below its max (a body with no life has no wound). */
function isWounded(actor) {
  if (actor.statuses?.has?.('bleeding')) return true;
  const life = actor.system?.life;
  return !!life && Number(life.value) < Number(life.max);
}

/**
 * What the blood sense smells, the same test for its mark and for the edge in attacks: a body covered in
 * blood always (a "Blood: Covered", its own or not, machine or not), any other only while wounded, and
 * never one with no blood at all (the tags, "Blood: Dried", "Blood: None").
 */
export function smellsBlood(actor) {
  if (!actor) return false;
  const tier = bloodTierOf(actor);
  if (tier === 'covered') return true;
  if (tier === 'dried' || tier === 'none') return false;
  return isBlooded(actor) && isWounded(actor);
}

/* -------------------------------------------- */
/*  See the invisible (the core's, objects too) */
/* -------------------------------------------- */

/**
 * The core's see-invisibility with objects: a tile, a door, a drawing or an aura's area can declare that
 * only a sight that sees the invisible finds it (the "invisible ink"). Invisible bodies stay the core's.
 */
class DetectionModeSeeInvisibility extends foundry.canvas.perception.DetectionModeInvisibility {
  /** @override */
  _canDetect(visionSource, target) {
    if (super._canDetect(visionSource, target)) return true;
    if (!sensedObject(target, 'seeInvisibility')) return false;
    if (this.walls && visionSource.blinded?.darkness) return false;
    const source = visionSource.object?.document;
    if (source?.hasStatusEffect?.('blind')) return false;
    if (this.walls && source?.hasStatusEffect?.('burrow')) return false;
    return true;
  }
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
    if (!(target instanceof foundry.canvas.placeables.Token)) return sensedObject(target, 'feelTremor');
    return !STILL_STATUSES.some(status => target.document.hasStatusEffect(status));
  }
}

/** Init: the system's detection modes (the Token config and the effect's Vision tab list them). */
export function setupDetectionModes() {
  if (!CONFIG.Canvas?.detectionModes) return;
  CONFIG.Canvas.detectionModes.echolocation = new DetectionModeEcholocation();
  CONFIG.Canvas.detectionModes.thermalVision = new DetectionModeThermalVision();
  CONFIG.Canvas.detectionModes.emVision = new DetectionModeEmVision();
  CONFIG.Canvas.detectionModes.blindsight = new DetectionModeBlindsight();
  CONFIG.Canvas.detectionModes.bloodSense = new DetectionModeBloodSense();
  // The core's darkvision sense under a name of its own: its look (the vision mode) is "Visão no Escuro",
  // and the two lists sit on the same sheet
  if (CONFIG.Canvas.detectionModes.basicSight) {
    CONFIG.Canvas.detectionModes.basicSight.label = 'SDM.Vision.basicSight';
  }
  // The core's see invisibility, which also finds the objects that declare it (their "invisible ink")
  if (CONFIG.Canvas.detectionModes.seeInvisibility) {
    CONFIG.Canvas.detectionModes.seeInvisibility = new DetectionModeSeeInvisibility({
      id: 'seeInvisibility',
      label: 'SDM.Vision.seeInvisibility',
      type: detectionType().SIGHT
    });
  }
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
