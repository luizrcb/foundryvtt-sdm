/**
 * Vision from effects: an effect's Vision tab (a vision mode, a sight range in spaces, extra senses)
 * changes how its actor's tokens see while it is on — a trait, readied goggles, a power with a
 * duration, a consumable's Use, a form. Foundry's effects can't reach a token, so the Referee's game
 * sets the tokens' sight and detection modes and keeps what they had (flags.sdm.ownVision) to put it
 * back when no effect gives vision any more. Several at once: the longest range wins, its mode with
 * it; the senses add up. The system's own senses have a look of their own (canvas/visionModes): granting
 * one shows it, unless the effect picks a vision mode. A form's body vision (helpers/forms.mjs) is the
 * base: an effect's look is on top of it, and the form's fills in when no effect picks one. Seeing the
 * invisible is one of the senses: the Sees invisible condition (helpers/conditions) gives it, and so
 * does any effect that carries its status — the same place as the other senses.
 *
 * The look and the senses can be chosen by the player (app/vision-menu.mjs, the Token HUD's eye): a
 * look among the ones the effects give, or its basic vision (which drops the looks' own senses), and the
 * senses that have no look of their own on or off (flags.sdm.look / flags.sdm.sensesOff on the token).
 * The range and the rest still come from the effects.
 */

import { smellsBlood } from '../canvas/detectionModes.mjs';

const OWN_FLAG = 'ownVision';
// The look a token shows, chosen in its Token HUD's Vision menu: a vision mode id, or 'own' for its
// basic vision. Absent: whatever the effects ask for (the longest range wins its look).
const LOOK_FLAG = 'look';
const OWN_LOOK = 'own';
// Senses without a look of their own that the player turned off in the Vision menu (a look's own sense
// follows its look instead: basic vision has none of them)
const SENSES_OFF_FLAG = 'sensesOff';
// Extra senses an effect can give (Foundry's detection modes, plus the system's: canvas/detectionModes)
export const VISION_SENSES = ['feelTremor', 'seeInvisibility', 'senseInvisibility', 'seeAll', 'senseAll', 'echolocation', 'thermalVision', 'emVision', 'blindsight', 'bloodSense'];
// The Noosphere's senses (helpers/noosphere.mjs): the other plane's tokens, anywhere in range
export const PLANE_SENSES = ['seesNoosphere', 'seesMaterial'];
// The vision modes offered (blindness is the Blind condition's; the last three are the system's: canvas/visionModes)
export const VISION_MODES = ['basic', 'darkvision', 'monochromatic', 'tremorsense', 'lightAmplification', 'echolocation', 'thermalVision', 'emVision'];
// A sense that has a look of its own (canvas/visionModes): granting it shows the world that way. The
// tremor sense pairs with the core's tremorsense look (the seismic one)
const SENSE_MODES = { echolocation: 'echolocation', thermalVision: 'thermalVision', emVision: 'emVision', feelTremor: 'tremorsense' };
// Senses with no range of their own reach the whole scene
const FAR = 9999;
const SIGHT_KEYS = ['enabled', 'range', 'visionMode', 'color', 'attenuation', 'brightness', 'saturation', 'contrast'];

const isActiveGM = () => game.user.isGM && game.users.activeGM?.isSelf;

/** Vision modes for the effect sheet: { id: label }. */
export function visionModeChoices() {
  return Object.fromEntries(VISION_MODES.filter(id => CONFIG.Canvas.visionModes?.[id]).map(id => [id, CONFIG.Canvas.visionModes[id].label]));
}

/** Senses for the effect sheet: [{ id, label }]. */
export function visionSenseChoices() {
  const foundrySenses = VISION_SENSES.filter(id => CONFIG.Canvas.detectionModes?.[id]).map(id => ({ id, label: CONFIG.Canvas.detectionModes[id].label }));
  const planeSenses = PLANE_SENSES.map(id => ({ id, label: `SDM.Vision.${id}` }));
  return [...foundrySenses, ...planeSenses];
}

// Senses that perceive the invisible and the hidden (feeling tremors doesn't: flying creatures;
// smelling blood only a wounded body)
const PERCEIVES_UNSEEN = ['seeInvisibility', 'senseInvisibility', 'seeAll', 'senseAll', 'echolocation', 'thermalVision', 'emVision', 'blindsight', 'bloodSense'];
// What a sense needs of the other body to reach it: blood sense smells a wound
const senseReaches = (other, id) => id !== 'bloodSense' || smellsBlood(other);
// Echolocation is hearing, and seeing the invisible, heat and EM need looking: a deaf or blind creature
// has them off
const SIGHT_SENSES = ['seeInvisibility', 'thermalVision', 'emVision'];
const senseOff = (actor, id) =>
  (id === 'echolocation' && actor?.statuses?.has?.('deaf')) || (SIGHT_SENSES.includes(id) && actor?.statuses?.has?.('blind'));

/** The actor's token on the scene in view (a linked actor: its first one there), or null. */
function tokenOnCanvas(actor) {
  return actor?.getActiveTokens?.()?.[0] ?? null;
}

/**
 * The viewer perceives the other one though it is invisible or hidden: one of its vision senses
 * (sense invisibility, see all, sense all) reaches it — within the sense's range when both tokens are
 * on the scene in view (blank range, or no tokens: any distance). For the rolls (helpers/conditions).
 */
export function perceivesUnseen(viewer, other) {
  if (!viewer) return false;
  // The senses the viewer's token has on (its Vision menu): a look's own sense follows the chosen
  // look, the rest are on unless the player turned them off. With no token in view, every sense counts
  const token = tokenOnCanvas(viewer);
  const look = token ? lookOfToken(token) : null;
  const off = new Set(token?.getFlag?.('sdm', SENSES_OFF_FLAG) ?? []);
  const on = id => !token || (SENSE_MODES[id] ? look === SENSE_MODES[id] : !off.has(id));
  const reaches = [];
  for (const effect of viewer.allApplicableEffects?.() ?? []) {
    if (!effect.active || !givesVision(effect)) continue;
    const vision = effect.system.vision;
    const senses = effectSenses(effect);
    if (!PERCEIVES_UNSEEN.some(id => senses.includes(id) && on(id) && !senseOff(viewer, id) && senseReaches(other, id))) continue;
    reaches.push({ spaces: vision?.range ?? null });
  }
  const formVision = viewer.flags?.sdm?.form?.numbers?.vision;
  if (formVision?.senses?.some(id => PERCEIVES_UNSEEN.includes(id) && on(id) && !senseOff(viewer, id) && senseReaches(other, id))) {
    reaches.push({ units: Number(formVision.range) || null });
  }
  if (!reaches.length) return false;

  const a = tokenOnCanvas(viewer);
  const b = tokenOnCanvas(other);
  if (!a || !b || !canvas?.grid) return true;
  const distance = canvas.grid.measurePath([a.center, b.center]).distance;
  const perSpace = Number(canvas.scene?.grid?.distance) || 1;
  return reaches.some(({ spaces, units }) => {
    const range = spaces !== null && spaces !== undefined ? Number(spaces) * perSpace : units;
    return !range || distance <= range;
  });
}

/** An effect that carries the Sees invisible status (the condition, or a trait's own effect). */
export const carriesSeeInvisible = effect => !!effect?.statuses?.has?.('seeInvisible');

/** The senses an effect gives: its Vision tab's, plus the one its Sees invisible status carries. */
function effectSenses(effect) {
  const senses = VISION_SENSES.filter(id => effect?.system?.vision?.senses?.[id]);
  if (carriesSeeInvisible(effect) && !senses.includes('seeInvisibility')) senses.push('seeInvisibility');
  return senses;
}

/** An effect that gives vision while it is on. */
export function givesVision(effect) {
  return !!effect?.system?.vision?.enabled || carriesSeeInvisible(effect);
}

/**
 * The look a sense brings by itself, when the effect doesn't pick a vision mode: echolocation's sonar or
 * heat vision's warmth. A deaf creature gets no echo and a blind one doesn't look, and a mode that isn't
 * there (no canvas yet) is no look at all.
 */
function senseMode(actor, senses = []) {
  const sense = Object.keys(SENSE_MODES).find(id => senses.includes(id) && !senseOff(actor, id) && CONFIG.Canvas.visionModes?.[SENSE_MODES[id]]);
  return sense ? SENSE_MODES[sense] : '';
}

/** The look asked for: its vision mode, or its sense's when it has none of its own ('basic' is none). */
const lookOf = (actor, mode, senses) => (mode && mode !== 'basic' ? mode : senseMode(actor, senses));

/**
 * What the actor's vision sources ask for, for a scene: { mode, range (scene units, null: the
 * token's own), senses: Set, looks (the modes a token may choose from) }, or null when nothing gives
 * vision.
 */
function wantedVision(actor, scene) {
  const perSpace = Number(scene?.grid?.distance) || 1;
  const sources = [];
  const looks = new Set();
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    if (!effect.active || !givesVision(effect)) continue;
    const vision = effect.system.vision;
    const spaces = vision?.range;
    const senses = effectSenses(effect);
    const mode = lookOf(actor, vision?.mode, senses);
    if (mode && CONFIG.Canvas.visionModes?.[mode]) looks.add(mode);
    sources.push({
      mode,
      range: spaces === null || spaces === undefined || spaces === '' ? null : Number(spaces) * perSpace,
      senses
    });
  }
  // The form's body (helpers/forms.mjs): the look it gives, already in scene units. It is the base: an
  // effect that picks a vision mode is on top of it (its mode and its range, blank meaning the token's own)
  const formVision = actor.flags?.sdm?.form?.numbers?.vision;
  const formSenses = formVision?.senses ?? [];
  const base = formVision
    ? { mode: lookOf(actor, formVision.mode, formSenses), range: Number.isFinite(formVision.range) ? formVision.range : null, senses: formSenses }
    : null;
  if (base?.mode && CONFIG.Canvas.visionModes?.[base.mode]) looks.add(base.mode);
  if (!sources.length && !base) return null;

  const ranged = sources.filter(s => s.range !== null);
  let range = ranged.length ? Math.max(...ranged.map(s => s.range)) : null;
  let best = sources.filter(s => s.mode).sort((a, b) => (b.range ?? -1) - (a.range ?? -1))[0];
  // No effect picks a look: the form's, with its range (the form's senses always add up)
  if (!best) {
    best = base;
    if (range === null) range = base?.range ?? null;
  }
  const senses = new Set([...sources, ...(base ? [base] : [])].flatMap(s => s.senses));
  return { mode: best?.mode || '', range, senses, looks: [...looks] };
}

/** The looks a token may choose in its Vision menu (app/vision-menu.mjs): [{ mode, label }]. */
export function lookOptions(token) {
  const looks = wantedVision(token?.actor, token?.parent)?.looks ?? [];
  return looks.map(mode => ({ mode, label: CONFIG.Canvas.visionModes?.[mode]?.label ?? mode }));
}

/** The look a token shows now: '' when it is its own, else the granted vision mode. */
export function lookOfToken(token) {
  if (!token) return '';
  const chosen = `${token.getFlag?.('sdm', LOOK_FLAG) ?? ''}`.trim();
  if (chosen === OWN_LOOK) return '';
  const wanted = wantedVision(token.actor, token.parent);
  const looks = wanted?.looks ?? [];
  if (chosen && looks.includes(chosen)) return chosen;
  return wanted?.mode ?? '';
}

/** Choose a token's look ('' for its own): a token flag; the Referee's sync applies it. */
export async function setTokenLook(token, mode) {
  if (!token) return;
  await token.update({ [`flags.sdm.${LOOK_FLAG}`]: mode ? mode : OWN_LOOK });
}

/** The senses without a look of their own a token has, for its Vision menu: [{ id, label, on }]. */
export function senseOptions(token) {
  const wanted = wantedVision(token?.actor, token?.parent);
  if (!wanted) return [];
  const off = new Set(token?.getFlag?.('sdm', SENSES_OFF_FLAG) ?? []);
  return [...wanted.senses]
    .filter(id => !SENSE_MODES[id])
    .map(id => ({ id, label: CONFIG.Canvas.detectionModes?.[id]?.label ?? `SDM.Vision.${id}`, on: !off.has(id) }));
}

/** Turn a sense without a look on or off for a token (its Vision menu): a token flag. */
export async function setSenseOn(token, id, on) {
  if (!token) return;
  const off = new Set(token.getFlag('sdm', SENSES_OFF_FLAG) ?? []);
  if (on) off.delete(id);
  else off.add(id);
  await token.update({ [`flags.sdm.${SENSES_OFF_FLAG}`]: [...off] });
}

/** The update that gives the token this vision (or puts its own back), or null when nothing changes. */
function visionUpdate(token, wanted) {
  const source = token._source;
  const own = token.getFlag('sdm', OWN_FLAG);
  const chosen = `${token.getFlag('sdm', LOOK_FLAG) ?? ''}`.trim();
  const current = source.detectionModes ?? {};
  const update = {};

  if (!wanted) {
    if (!own) return null;
    for (const key of SIGHT_KEYS) if (key in (own.sight ?? {})) update[`sight.${key}`] = own.sight[key];
    for (const [id, original] of Object.entries(own.modes ?? {})) {
      if (original) update[`detectionModes.${id}`] = original;
      else if (id in current) update[`detectionModes.${id}`] = new foundry.data.operators.ForcedDeletion();
    }
    update[`flags.sdm.${OWN_FLAG}`] = new foundry.data.operators.ForcedDeletion();
    if (chosen) update[`flags.sdm.${LOOK_FLAG}`] = new foundry.data.operators.ForcedDeletion();
    if (token.getFlag('sdm', SENSES_OFF_FLAG)?.length) update[`flags.sdm.${SENSES_OFF_FLAG}`] = new foundry.data.operators.ForcedDeletion();
    return update;
  }

  const kept = own ?? { sight: Object.fromEntries(SIGHT_KEYS.map(key => [key, source.sight?.[key] ?? null])), modes: {} };
  const modes = { ...(kept.modes ?? {}) };

  // The look chosen in the Token HUD's Vision menu (a mode the effects give, or its basic vision); a
  // choice whose source is gone is dropped, back to the effects' own look
  const looks = wanted.looks ?? [];
  let mode = wanted.mode;
  if (chosen === OWN_LOOK) mode = '';
  else if (chosen && looks.includes(chosen)) mode = chosen;
  else if (chosen) update[`flags.sdm.${LOOK_FLAG}`] = new foundry.data.operators.ForcedDeletion();

  // The senses: a look's own sense follows its look (its basic vision has none of them); the rest are on
  // unless the player turned them off in the Vision menu. A sense no effect gives any more leaves the list.
  const sensesOff = new Set(token.getFlag('sdm', SENSES_OFF_FLAG) ?? []);
  const allowed = id => (SENSE_MODES[id] ? mode === SENSE_MODES[id] : !sensesOff.has(id));
  const senses = [...wanted.senses].filter(allowed);
  const keptOff = [...sensesOff].filter(id => !SENSE_MODES[id] && wanted.senses.has(id));
  if (keptOff.length !== sensesOff.size) {
    update[`flags.sdm.${SENSES_OFF_FLAG}`] = keptOff.length ? keptOff : new foundry.data.operators.ForcedDeletion();
  }

  // Sight: the mode (with its look) and range asked for, else the token's own
  const sight = { ...kept.sight, enabled: true };
  if (mode) Object.assign(sight, { visionMode: mode, ...(CONFIG.Canvas.visionModes?.[mode]?.vision?.defaults ?? {}) });
  if (wanted.range !== null) sight.range = wanted.range;
  for (const key of SIGHT_KEYS) {
    if (key in sight && sight[key] !== source.sight?.[key]) update[`sight.${key}`] = sight[key];
  }

  // Detection modes: the senses asked for (and basic sight following a new range); those no longer
  // asked for get their own back
  const senseRange = wanted.range > 0 ? wanted.range : FAR;
  const desired = {};
  for (const id of senses) desired[id] = { enabled: true, range: Math.max(Number(current[id]?.range) || 0, senseRange) };
  if (wanted.range !== null && current.basicSight) desired.basicSight = { enabled: true, range: wanted.range };
  for (const [id, entry] of Object.entries(desired)) {
    if (!(id in modes)) modes[id] = current[id] ? { ...current[id] } : null;
    if (current[id]?.enabled !== entry.enabled || current[id]?.range !== entry.range) update[`detectionModes.${id}`] = entry;
  }
  for (const [id, original] of Object.entries(modes)) {
    if (id in desired) continue;
    if (original) update[`detectionModes.${id}`] = original;
    else if (id in current) update[`detectionModes.${id}`] = new foundry.data.operators.ForcedDeletion();
    delete modes[id];
  }

  const flag = { sight: kept.sight, modes };
  if (!own || JSON.stringify(own) !== JSON.stringify(flag) || Object.keys(update).length) update[`flags.sdm.${OWN_FLAG}`] = flag;
  return Object.keys(update).length ? update : null;
}

/** Every token of the actor (linked: all scenes; unlinked: its own). */
function tokensOf(actor) {
  if (actor?.isToken) return [actor.token].filter(Boolean);
  return game.scenes.contents.flatMap(scene => scene.tokens.filter(t => t.actorLink && t.actorId === actor?.id));
}

/** Give the actor's tokens the vision its effects ask for (the Referee's game). */
export async function syncVision(actor) {
  if (!(actor instanceof Actor) || !isActiveGM()) return;
  for (const token of tokensOf(actor)) {
    const update = visionUpdate(token, wantedVision(actor, token.parent));
    if (update) await token.update(update, { sdmVision: true });
  }
}

// One sync per actor for a burst of changes
const pending = new Map();
function schedule(actor) {
  if (!(actor instanceof Actor) || !isActiveGM()) return;
  const key = actor.uuid;
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    syncVision(actor).catch(error => console.error('SDM | Vision sync failed', error));
  }, 50));
}

const ownerOf = doc => (doc?.parent instanceof Actor ? doc.parent : doc?.parent?.parent instanceof Actor ? doc.parent.parent : null);

/* -------------------------------------------- */
/*  The old Sees invisible glue                 */
/* -------------------------------------------- */

// helpers/conditions used to write the token's mode by hand, with a 9999 range and this flag. The sync
// owns the mode now: left as it is, the old range would look like the token's own and come back when
// the sense ends.
const LEGACY_FLAG = 'seeInvisibility';
const LEGACY_RANGE = 9999;

async function dropLegacySeeInvisible() {
  for (const scene of game.scenes) {
    for (const token of scene.tokens) {
      if (token.getFlag?.('sdm', LEGACY_FLAG) === undefined) continue;
      const raw = token._source?.detectionModes;
      const entry = Array.isArray(raw) ? raw.find(m => m.id === 'seeInvisibility') : raw?.seeInvisibility;
      const ours = !!entry?.enabled && Number(entry.range) >= LEGACY_RANGE;
      const update = { [`flags.sdm.${LEGACY_FLAG}`]: new foundry.data.operators.ForcedDeletion() };
      if (ours) {
        if (Array.isArray(raw)) update.detectionModes = raw.filter(m => m.id !== 'seeInvisibility');
        else update['detectionModes.seeInvisibility'] = new foundry.data.operators.ForcedDeletion();
      }
      await token.update(update).catch(error => console.error('SDM | Sees invisible cleanup failed', error));
      // Still on: the sync gives the sense back (whole scene, as the condition always was)
      schedule(token.actor);
    }
  }
}

function onEffectChange(effect, changes) {
  const touched = foundry.utils.hasProperty(changes ?? {}, 'system.vision') || foundry.utils.hasProperty(changes ?? {}, 'statuses');
  if (!givesVision(effect) && !touched) return;
  schedule(ownerOf(effect));
}

function onItemChange(item) {
  if (!item.effects?.some?.(givesVision)) return;
  schedule(item.parent);
}

export function setupVision() {
  Hooks.on('createActiveEffect', effect => onEffectChange(effect));
  Hooks.on('updateActiveEffect', (effect, changes) => onEffectChange(effect, changes));
  Hooks.on('deleteActiveEffect', effect => onEffectChange(effect));
  Hooks.on('createItem', onItemChange);
  Hooks.on('updateItem', onItemChange);
  Hooks.on('deleteItem', onItemChange);
  // The mode the old glue left on the tokens (dropLegacySeeInvisible)
  Hooks.once('ready', () => {
    if (!isActiveGM()) return;
    dropLegacySeeInvisible().catch(error => console.error('SDM | Sees invisible cleanup failed', error));
  });
  // A form taking its NPC's vision (or ending)
  Hooks.on('updateActor', (actor, changes) => {
    if (foundry.utils.hasProperty(changes, 'flags.sdm.form') || foundry.utils.hasProperty(changes, 'flags.sdm.-=form')) schedule(actor);
  });
  // The look and the senses chosen in a token's Vision menu (app/vision-menu.mjs); a sync's own update is ignored
  Hooks.on('updateToken', (token, changes, options) => {
    if (options?.sdmVision) return;
    const touched = [`flags.sdm.${LOOK_FLAG}`, `flags.sdm.-=${LOOK_FLAG}`, `flags.sdm.${SENSES_OFF_FLAG}`, `flags.sdm.-=${SENSES_OFF_FLAG}`].some(
      key => foundry.utils.hasProperty(changes ?? {}, key)
    );
    if (touched) schedule(token.actor);
  });
  Hooks.on('createToken', token => {
    if (token.actor && (token.getFlag('sdm', OWN_FLAG) || [...(token.actor.allApplicableEffects?.() ?? [])].some(givesVision) || token.actor.flags?.sdm?.form?.numbers?.vision)) schedule(token.actor);
  });
}
