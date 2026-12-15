/**
 * The system's hooks: each moment an action resolves is announced once, on the game where it
 * resolved, so macros, world scripts and the visual integrations (Automated Animations, Sequencer)
 * can add to it without touching the system's code.
 *
 * Payloads (augmented, never replaced, from one version to the next):
 * - sdm.attack { actor, token, item, power, targets, hits, natural, critical, fumble, message, region, areaId }
 * - sdm.power { actor, token, item, power, success, overcharged, targets, message, region, areaId }
 * - sdm.use { actor, token, item, targets, message, region, areaId }
 * - sdm.damage { actor, token, item, targets, amount, healing, message, source }
 * - sdm.damageRoll { actor, token, item, targets, amount, message, source, sourceTheme, sourceSound, sourceDamageSound, sourceDamageType, sourceKind, sourceFeatures, area }
 * - sdm.splash { actor, token, item, targets, hits, message }
 * - sdm.areaPlaced / sdm.areaRemoved { region, item, actor, token, shape, inside }
 * - sdm.hazard { behavior, region, token, damage, damageType, condition, saved }
 * - sdm.damageApplied { token, actor, amount, healing, source, sourceTheme, sourceSound, sourceDamageSound, sourceDamageType, sourceKind, sourceFeatures, quiet }
 * - sdm.auraEnter / sdm.auraLeave { token, effect, source }
 * - sdm.deploy / sdm.recall { item, actor, token }
 * - sdm.lightLeft / sdm.lightPickedUp { item, token, light }
 * - sdm.noosphereEnter / sdm.noosphereLeave { tokens, scene, level }
 * - sdm.formTake / sdm.formEnd { tokens, actor, form }
 * - sdm.summon { tokens, actor, item, raised }
 * - sdm.dismiss { tokens, raised }
 * - sdm.itemWear { item, actor, wear }
 * - sdm.equip { item, actor }
 * - sdm.rest { actor }
 * - sdm.levelUp { actor, level }
 * - sdm.upgrade { actor, item, upgrade }
 * - sdm.consumeSupply { actor, summary, item }
 */

/** The actor's token on the viewed scene, or null (a sheet roll with no token). */
export function tokenOf(actor) {
  if (!actor) return null;
  try {
    return (
      actor.getActiveTokens?.(false, true)?.find(token => token.parent === canvas?.scene) ?? null
    );
  } catch {
    return null;
  }
}

/** The canvas token object of an actor (what Sequencer places effects on), or null. */
export function canvasTokenOf(actor) {
  const token = tokenOf(actor);
  return token?.object ?? token ?? null;
}

/** The token of an actor, or the actor's token anywhere (for a hook payload). */
export function tokenDocumentOf(actor) {
  const token = tokenOf(actor);
  if (token) return token;
  try {
    return actor?.getActiveTokens?.(false, true)?.[0] ?? null;
  } catch {
    return null;
  }
}

/** The region placed for an area ({ sceneId, areaId } from helpers/areas.mjs), or null. */
export function regionOf(area) {
  if (!area?.areaId) return null;
  const scene = area.sceneId ? game.scenes.get(area.sceneId) : canvas?.scene;
  return scene?.regions?.find(region => region.getFlag('sdm', 'area')?.id === area.areaId) ?? null;
}

/**
 * Announce a moment. `by` limits it to the game where it resolved (the placer's, the roller's):
 * document hooks such as createRegion fire on every client, and a one-shot effect must not.
 */
export function announce(name, payload = {}, { by = null } = {}) {
  if (by && game.user?.id !== by) return;
  try {
    Hooks.callAll(`sdm.${name}`, payload);
  } catch (error) {
    console.error(`SDM | The hook sdm.${name} failed`, error);
  }
}

// Every way life changes (cards, conditions, power cost, enrichers, turn heal, drains…) ends in an
// actor update; watching it here announces sdm.damageApplied for all of them, without needing
// Sequencer or any visual module.
const lifeBefore = new Map();
const lifeSound = new Map();
const lifeSource = new Map();

/** A life change's source: its name, the item's theme, its own Sounds, and its damage type. */
function lifeSourceOf(source) {
  if (!source) return { name: '', theme: '', sound: '', damageSound: '', damageType: '', kind: '', features: [], quiet: false };
  if (typeof source === 'string') return { name: source.trim(), theme: '', sound: '', damageSound: '', damageType: '', kind: '', features: [], quiet: false };
  return {
    name: `${source.name ?? ''}`.trim(),
    theme: `${source.theme ?? ''}`.trim(),
    sound: `${source.sound ?? ''}`.trim(),
    damageSound: `${source.damageSound ?? ''}`.trim(),
    damageType: `${source.damageType ?? ''}`.trim(),
    kind: `${source.kind ?? ''}`.trim(),
    features: [...(source.features ?? [])].map(String),
    // The action that caused it already played its own cue: no impact sound
    quiet: !!source.quiet
  };
}

/** Remember what caused a life change: a name, or `{ name, theme, sound, damageType, quiet }` (short-lived). */
export function noteLifeSource(actor, source = '') {
  if (!actor?.uuid) return;
  const entry = lifeSourceOf(source);
  if (!entry.name && !entry.theme && !entry.sound && !entry.damageSound && !entry.damageType && !entry.kind && !entry.quiet) return;
  lifeSource.set(actor.uuid, { ...entry, at: Date.now() });
}

function takeLifeSource(actor) {
  const entry = lifeSource.get(actor.uuid);
  lifeSource.delete(actor.uuid);
  if (!entry || Date.now() - entry.at > 5000) return lifeSourceOf('');
  return entry;
}

function onPreUpdateActor(actor, changes) {
  if (!foundry.utils.hasProperty(changes, 'system.life.value')) return;
  lifeBefore.set(actor.uuid, Number(actor.system?.life?.value) || 0);
}

function onUpdateActor(actor, changes, options, userId) {
  const before = lifeBefore.get(actor.uuid);
  if (before === undefined) return;
  lifeBefore.delete(actor.uuid);
  // One game emits: the one whose change landed (the Referee's for a socket-applied change)
  if (userId !== game.user.id) return;
  const after = Number(actor.system?.life?.value) || 0;
  const diff = after - before;
  if (!diff) {
    takeLifeSource(actor);
    return;
  }
  const healing = diff > 0;
  const amount = Math.abs(diff);
  // Some changes update life in two steps (temporary life first): one sound per change
  const last = lifeSound.get(actor.uuid);
  if (last && last.healing === healing && last.amount === amount && Date.now() - last.at < 300) {
    return;
  }
  lifeSound.set(actor.uuid, { at: Date.now(), healing, amount });
  const life = takeLifeSource(actor);
  announce('damageApplied', {
    token: tokenDocumentOf(actor),
    actor,
    amount,
    healing,
    source: life.name,
    sourceTheme: life.theme,
    sourceSound: life.sound,
    sourceDamageSound: life.damageSound,
    sourceDamageType: life.damageType,
    sourceKind: life.kind,
    sourceFeatures: life.features,
    quiet: life.quiet
  });
}

/** Listen for life changes (called once at init). */
export function setupLifeHooks() {
  Hooks.on('preUpdateActor', onPreUpdateActor);
  Hooks.on('updateActor', onUpdateActor);
}

/** The actors among a list of tokens / actors / uuids (hook payloads carry actors). */
export function actorsOf(values = []) {
  const actors = [];
  for (const value of values ?? []) {
    const actor =
      value?.actor ??
      value?.document?.actor ??
      (typeof value === 'string' ? fromUuidSync(value) : null) ??
      value;
    if (actor?.documentName === 'Actor' && !actors.includes(actor)) actors.push(actor);
  }
  return actors;
}
