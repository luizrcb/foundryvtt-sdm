import { $fmt, $l10n } from './globalUtils.mjs';
import { PLANE_SENSES } from './vision.mjs';
import { announce } from '../integrations/systemHooks.mjs';

/**
 * The Noosphere (H14): a mental plane that lives on the scene as a special Scene Level (its sheet has
 * a Noosphere checkbox), over the same room. Tokens in it see and act on each other, apart from the
 * material world:
 * - Tokens are drawn per plane. A token of the other plane is drawn only when the controlled token's
 *   effects give the matching sense (Vision tab: "Sees the Noosphere" / "Sees the material world"),
 *   anywhere within that sense's range (blank: the whole plane). The Referee sees both planes at
 *   once until a token is selected: then it sees the planes through that token's senses, like a player.
 * - Interaction (targeting, attacks, areas) stays on one plane; the roll dialog uses the mind's rules
 *   while the token is there (mental attacks, Charisma/Aura/Thought), and a Dreamwalker uses the
 *   better of CHA/STR, AUR/END, THO/AGI.
 * - Entering and leaving is a token level change: the Token HUD button, a trigger / Use action, the
 *   API (game.sdm.api.noosphere), or a Change Level region (portals). The actor's flags.sdm.noosphere
 *   marks it for the rules (one plane per creature).
 */

const LEVEL_FLAG = 'noosphere'; // on the Level: the plane
const ACTOR_FLAG = 'noosphere'; // on the actor: it is in the Noosphere (the mind's rules apply)
const ACCESS_FLAG = 'noosphereAccess'; // on an active effect: it opens the way into the plane (traits, gear, powers)
const FROM_FLAG = 'noosphereFrom'; // on the token (left in the material world) and the level (where it was copied from)
const DEFAULT_TINT = '#9f8bff'; // the color filter over the material background, until the Referee picks another
const DREAMWALKER = 'Compendium.sdm.traits.Item.yc8D0CVgW7enfxRX';
const DREAMWALKER_ID = 'yc8D0CVgW7enfxRX';
const PANEL_ICON = 'icons/svg/aura.svg';

/** The abilities of the mind, and each one's body pair (the Dreamwalker's better of the two). */
export const PLANE_ABILITIES = ['cha', 'aur', 'tho'];
const BODY_PAIR = { cha: 'str', aur: 'end', tho: 'agi' };

const isActiveGM = () => game.user.isGM && game.users.activeGM?.isSelf;

/* -------------------------------------------- */
/*  Planes and levels                            */
/* -------------------------------------------- */

/** A Level marked as the Noosphere. */
export function isNoosphereLevel(level) {
  return !!level?.getFlag?.('sdm', LEVEL_FLAG);
}

/** The scene's first Noosphere level, if it has one. */
export function noosphereLevelOf(scene) {
  return scene?.levels?.find(level => isNoosphereLevel(level)) ?? null;
}

/** The echo of a material level, if the scene has one. */
export function noosphereLevelFor(scene, levelId) {
  if (!scene || !levelId) return null;
  return scene.levels?.find(level => isNoosphereLevel(level) && level.getFlag('sdm', FROM_FLAG) === levelId) ?? null;
}

/** A Noosphere level with no mirrored floor: one echo for the whole scene. */
export function sharedNoosphereLevel(scene) {
  return scene?.levels?.find(level => isNoosphereLevel(level) && !level.getFlag('sdm', FROM_FLAG)) ?? null;
}

/** The material level an echo sits over, or null when it serves any floor. */
export function pairedMaterialLevel(level) {
  const scene = level?.parent;
  if (!scene || !isNoosphereLevel(level)) return null;
  const stored = scene.levels?.get(level.getFlag('sdm', FROM_FLAG));
  return stored && !isNoosphereLevel(stored) ? stored : null;
}

/** A token's way back out of a Noosphere level: the floor it echoes, else where it came from. */
export function materialLevelFor(level, token = null) {
  const scene = level?.parent;
  const stored = scene?.levels?.get(token?.getFlag?.('sdm', FROM_FLAG));
  return pairedMaterialLevel(level) ?? (stored && !isNoosphereLevel(stored) ? stored : null) ?? materialLevelOf(scene);
}

/** The scene's own level: the first echo's floor, else the initial/first material level. */
export function materialLevelOf(scene) {
  if (!scene) return null;
  const echo = noosphereLevelOf(scene);
  const paired = echo ? pairedMaterialLevel(echo) : null;
  if (paired) return paired;
  const initial = scene.initialLevel;
  if (initial && !isNoosphereLevel(initial)) return initial;
  return scene.levels?.find(level => !isNoosphereLevel(level)) ?? scene.firstLevel ?? null;
}

/** The token is on a Noosphere level. */
export function isNoosphereToken(token) {
  return isNoosphereLevel(token?.parent?.levels?.get?.(token?.level));
}

/** Two creatures meet only on the same plane: the Noosphere is apart from the material world. */
export function samePlane(actorA, actorB) {
  if (!actorA || !actorB || actorA === actorB) return true;
  const tokenA = tokenForActor(actorA);
  const tokenB = tokenForActor(actorB);
  if (!tokenA || !tokenB || tokenA.parent !== tokenB.parent) return true;
  const planeA = isNoosphereToken(tokenA);
  const planeB = isNoosphereToken(tokenB);
  if (!planeA && !planeB) return true;
  if (planeA !== planeB) return false;
  // Two echoes are two planes: only the same one meets
  return tokenA.level === tokenB.level;
}

/** The actor is in the Noosphere: its flag, or one of its tokens on a Noosphere level. */
export function inNoosphere(actor) {
  if (!actor) return false;
  if (actor.getFlag?.('sdm', ACTOR_FLAG)) return true;
  return tokenDocsOf(actor).some(isNoosphereToken);
}

/** The token documents of an actor (unlinked: its own; linked: on every scene). */
function tokenDocsOf(actor) {
  if (!actor) return [];
  if (actor.isToken) return [actor.token].filter(Boolean);
  return (game.scenes?.contents ?? []).flatMap(scene => scene.tokens.filter(token => token.actorLink && token.actorId === actor.id));
}

/** The token of an actor the rules and the rolls read (the controlled one first). */
export function tokenForActor(actor) {
  if (!actor) return null;
  const controlled = (canvas?.tokens?.controlled ?? []).map(token => token.document).find(token => token.actor === actor || token.actorId === actor.id);
  if (controlled) return controlled;
  if (actor.token) return actor.token;
  const tokens = tokenDocsOf(actor);
  const viewed = tokens.find(token => token.parent === canvas?.scene && token.level === canvas?.level?.id);
  return viewed ?? tokens.find(token => token.parent === canvas?.scene) ?? tokens[0] ?? null;
}

/* -------------------------------------------- */
/*  Cross-plane seeing                           */
/* -------------------------------------------- */

/** The controlled tokens viewing a level (at draw time, before control is set: the same tokens core will control). */
function viewerTokens(level) {
  const scene = level?.parent;
  if (!scene) return [];
  const controlled = (canvas?.tokens?.controlled ?? [])
    .map(token => token.document)
    .filter(token => token.parent === scene && token.level === level.id);
  if (controlled.length) return controlled;
  if (game.user.isGM) return [];
  // A canvas draw runs before the initial control: mirror it (character, then owned tokens, in the viewed level)
  const tokens = [...scene.tokens].filter(token => token.level === level.id);
  const characterId = game.user.character?.id;
  if (characterId) {
    const own = tokens.filter(token => token.actorId === characterId);
    if (own.length) return own;
  }
  return tokens.filter(token => token.actor?.testUserPermission(game.user, 'OWNER'));
}

/** How far a sense reaches, in scene units (null: the whole plane; undefined: the actor doesn't have it). */
function senseRange(actor, sense, scene) {
  let found = false;
  let whole = false;
  let range = 0;
  const perSpace = Number(scene?.grid?.distance) || 1;
  for (const effect of actor?.allApplicableEffects?.() ?? []) {
    if (!effect.active || !effect.system?.vision?.enabled) continue;
    if (!PLANE_SENSES.includes(sense) || !effect.system.vision.senses?.[sense]) continue;
    found = true;
    const spaces = effect.system.vision.range;
    if (spaces === null || spaces === undefined || spaces === '') {
      whole = true;
      continue;
    }
    range = Math.max(range, Number(spaces) * perSpace);
  }
  return found ? (whole ? null : range) : undefined;
}

/** A token's middle, from its document (no placeable needed). */
export function tokenCenter(token) {
  const size = token?.parent?.grid?.size ?? 100;
  return { x: (token?.x ?? 0) + ((token?.width ?? 1) * size) / 2, y: (token?.y ?? 0) + ((token?.height ?? 1) * size) / 2 };
}

function distanceBetween(a, b) {
  const grid = canvas?.grid;
  const from = tokenCenter(a);
  const to = tokenCenter(b);
  if (grid?.measurePath) return grid.measurePath([from, to]).distance;
  const size = grid?.size ?? 100;
  const units = Number(grid?.distance) || 1;
  return Math.hypot(to.x - from.x, to.y - from.y) / size * units;
}

/** The viewers of a level whose sense reaches a token: the mind sees the other plane anywhere in range. */
function senseReaches(level, target, sense) {
  for (const viewer of viewerTokens(level)) {
    const reach = senseRange(viewer.actor, sense, level.parent);
    if (reach === undefined) continue;
    if (reach === null || distanceBetween(viewer, target) <= reach) return true;
  }
  return false;
}

/**
 * Is this token drawn from the viewed level? Native same-level and visibility rules first; then the
 * other plane, for a viewer whose effects give the matching sense (the Referee, with no token
 * selected, sees both planes).
 */
export function crossPlaneVisible(token, level) {
  const scene = token?.parent;
  if (!scene || !level || level.parent !== scene || scene._view !== level.id) return false;
  if (token.level === level.id) return true;
  const tokenLevel = scene.levels.get(token.level);
  if (!tokenLevel) return false;
  const viewedPlane = isNoosphereLevel(level);
  const tokenPlane = isNoosphereLevel(tokenLevel);
  if (viewedPlane === tokenPlane) return false;
  // An echo with a mirrored floor shows only that floor (a shared echo: any)
  const echo = viewedPlane ? level : tokenLevel;
  const mirrored = echo.getFlag('sdm', FROM_FLAG);
  if (mirrored && mirrored !== (viewedPlane ? token.level : level.id)) return false;
  // The Referee sees both planes only with no token selected: with one, the planes are its senses
  if (game.user.isGM && !viewerTokens(level).length) return true;
  // The viewer is in one plane and the token in the other: the matching sense shows it
  return senseReaches(level, token, tokenPlane ? 'seesNoosphere' : 'seesMaterial');
}

/** The token is on the other plane than the one being viewed (material ↔ Noosphere; other floors are not). */
export function isOtherPlane(token) {
  const tokenLevel = token?.parent?.levels?.get?.(token?.level);
  const viewed = canvas?.level;
  if (!tokenLevel || !viewed || tokenLevel.id === viewed.id) return false;
  return isNoosphereLevel(tokenLevel) !== isNoosphereLevel(viewed);
}

/* -------------------------------------------- */
/*  Senses, abilities, the Dreamwalker           */
/* -------------------------------------------- */

/** A mental ability: only CHA/AUR/THO are used in the plane (their body twins stand in for STR/END/AGI). */
export function planeAbilityKey(key) {
  return BODY_PAIR[key] ? key : Object.keys(BODY_PAIR).find(mental => BODY_PAIR[mental] === key) ?? key;
}

/** The actor has the Dreamwalker trait (it brings its body: the better of each pair). */
export function isDreamwalker(actor) {
  if (!actor) return false;
  const source = item =>
    item?.id === DREAMWALKER_ID ||
    item?._stats?.compendiumSource === DREAMWALKER ||
    item?.getFlag?.('sdm', 'fromCompendium') === DREAMWALKER;
  return [...(actor.items ?? [])].some(item => item.type === 'trait' && source(item));
}

/**
 * The way in: an active effect on the actor marked flags.sdm.noosphereAccess (a trait's, a readied
 * item's, a power's or a form's). No sheet field yet: the flag is set in the content (or by a macro).
 */
export function hasNoosphereAccess(actor) {
  for (const effect of actor?.allApplicableEffects?.() ?? []) {
    if (!effect.active) continue;
    if (effect.getFlag?.('sdm', ACCESS_FLAG) || effect.system?.noosphereAccess || effect.system?.form?.noosphere) return true;
  }
  return false;
}

/** The actor an effect reaches (its own, or the bearer of a transferred item effect). */
function effectActor(effect) {
  const parent = effect?.parent;
  if (parent?.documentName === 'Actor') return parent;
  if (parent?.documentName === 'Item' && effect.transfer) return parent.actor ?? null;
  return null;
}

/**
 * The effects marked "only in the Noösphere" follow the plane: on while the actor is in it, off
 * outside (the Referee's game switches them, so everyone sees the same).
 */
export async function syncPlaneEffects(actor) {
  if (!isActiveGM() || !actor) return;
  const inPlane = inNoosphere(actor);
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    if (!effect.system?.noosphereOnly) continue;
    // Gear that is not readied keeps its effects off (readying it switches them on, then this follows)
    const parent = effect.parent;
    if (parent?.documentName === 'Item' && parent.type === 'gear' && !parent.system?.readied) continue;
    const disabled = !inPlane;
    if (!!effect.disabled !== disabled) await effect.update({ disabled });
  }
}

/**
 * The value of an ability for a roll or a defense while in the Noosphere: a Dreamwalker takes the
 * better of CHA/STR, AUR/END, THO/AGI; anyone else keeps the score. Outside the plane (or for NPCs),
 * the plain score.
 */
export function planeAbility(actor, key) {
  const value = Number(actor?.system?.abilities?.[key]?.current) || 0;
  if (!key || !BODY_PAIR[key] || !inNoosphere(actor) || !isDreamwalker(actor)) return value;
  return Math.max(value, Number(actor.system.abilities[BODY_PAIR[key]]?.current) || 0);
}

/* -------------------------------------------- */
/*  Enter and leave                              */
/* -------------------------------------------- */

/** A TokenDocument, a Token placeable or an actor → its token. */
function resolveToken(value) {
  if (!value) return null;
  if (value.documentName === 'Token') return value;
  if (value.document?.documentName === 'Token') return value.document;
  if (value.documentName === 'Actor') return tokenForActor(value);
  return null;
}

/** One token, a selection of tokens, or a set of tokens → their Token documents. */
function resolveTokens(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(resolveToken).filter(Boolean);
  if (value instanceof Set) return [...value].map(resolveToken).filter(Boolean);
  const token = resolveToken(value);
  return token ? [token] : [];
}

/** The token in the same scene was controlled on this client. */
function wasControlled(token) {
  return (canvas?.tokens?.controlled ?? []).some(object => object.document.id === token.id);
}

/** Move the view to a level and keep the tokens that moved on that level controlled. */
async function viewWithTokens(scene, levelId, controlled) {
  if (!controlled.length || canvas?.scene !== scene) return;
  if (scene._view === levelId) return;
  await scene.view({ level: levelId, controlledTokens: controlled });
}

/**
 * Enter the Noosphere: every token of the primary's floor goes to the same echo (the scene's shared
 * echo). A player moves only the tokens whose effect opens the way; the Referee moves anyone.
 */
export async function enterNoosphere(value, { level = null } = {}) {
  const tokens = resolveTokens(value);
  const primary = tokens[0];
  const scene = primary?.parent;
  if (!primary || !scene) return null;
  if (isNoosphereToken(primary)) return scene.levels.get(primary.level);
  const target = level
    ? scene.levels.get(level)
    : noosphereLevelFor(scene, primary.level) ?? sharedNoosphereLevel(scene);
  if (!target || !isNoosphereLevel(target)) {
    ui.notifications.warn($l10n(level ? 'SDM.Noosphere.NoLevel' : 'SDM.Noosphere.NoEcho'));
    return null;
  }
  // One floor's tokens move together, into one echo
  const group = tokens.filter(token => token.parent === scene && token.level === primary.level && !isNoosphereToken(token));
  if (!group.length) return target;
  const allowed = game.user.isGM ? group : group.filter(token => hasNoosphereAccess(token.actor));
  if (!allowed.length) {
    ui.notifications.warn($l10n('SDM.Noosphere.NoAccess'));
    return null;
  }
  if (allowed.length < group.length) ui.notifications.warn($l10n('SDM.Noosphere.NoAccess'));
  const controlled = allowed.filter(wasControlled).map(token => token.id);
  await scene.updateEmbeddedDocuments(
    'Token',
    allowed.map(token => ({ _id: token.id, level: target.id, [`flags.sdm.${FROM_FLAG}`]: token.level })),
    { sdmNoosphereSound: true }
  );
  announce('noosphereEnter', { tokens: allowed, scene, level: target });
  await viewWithTokens(scene, target.id, controlled);
  return target;
}

/** Leave the Noosphere: every token of the echo goes back to its floor (the mirrored one, or its own). */
export async function leaveNoosphere(value) {
  const tokens = resolveTokens(value);
  const primary = tokens[0];
  const scene = primary?.parent;
  if (!primary || !scene || !isNoosphereToken(primary)) return null;
  const group = tokens.filter(token => token.parent === scene && token.level === primary.level && isNoosphereToken(token));
  if (!group.length) return null;
  const targets = new Map();
  const updates = [];
  for (const token of group) {
    const target = materialLevelFor(scene.levels.get(token.level), token);
    if (!target) continue;
    targets.set(token.id, target);
    updates.push({ _id: token.id, level: target.id, [`flags.sdm.${FROM_FLAG}`]: new foundry.data.operators.ForcedDeletion() });
  }
  if (!updates.length) return null;
  const controlled = group.filter(wasControlled).map(token => token.id);
  await scene.updateEmbeddedDocuments('Token', updates, { sdmNoosphereSound: true });
  const primaryTarget = targets.get(primary.id) ?? [...targets.values()][0];
  announce('noosphereLeave', { tokens: group, scene, level: primaryTarget });
  await viewWithTokens(scene, primaryTarget.id, controlled);
  return primaryTarget;
}

/** Enter or leave, by where the first token is now. */
export async function toggleNoosphere(value) {
  const tokens = resolveTokens(value);
  return isNoosphereToken(tokens[0]) ? leaveNoosphere(tokens) : enterNoosphere(tokens);
}

/** The Referee's one-click view switch: this floor's echo, or back to the floor it mirrors. */
export async function switchPlaneView() {
  const scene = canvas?.scene;
  const current = canvas?.level;
  if (!scene || !current) return null;
  const echo = isNoosphereLevel(current)
    ? current
    : noosphereLevelFor(scene, current.id) ?? sharedNoosphereLevel(scene);
  const target = isNoosphereLevel(current) ? materialLevelFor(current) : echo;
  if (!target) {
    ui.notifications.warn($l10n('SDM.Noosphere.NoEcho'));
    return null;
  }
  const controlled = (canvas.tokens?.controlled ?? [])
    .map(token => token.document)
    .filter(token => token.level === target.id)
    .map(token => token.id);
  await scene.view({ level: target.id, controlledTokens: controlled });
  return target;
}

/* -------------------------------------------- */
/*  The actor's plane flag (the rules)           */
/* -------------------------------------------- */

/** The active Referee keeps flags.sdm.noosphere on the actors whose token is (or is not) in the plane. */
async function syncPlaneFlag(token) {
  if (!isActiveGM()) return;
  const actor = token?.actor;
  if (!actor) return;
  const should = tokenDocsOf(actor).some(isNoosphereToken) || (isNoosphereToken(token) && !token.actorLink);
  const has = !!actor.getFlag?.('sdm', ACTOR_FLAG);
  if (should !== has) await actor.update({ [`flags.sdm.${ACTOR_FLAG}`]: should });
  await syncPlaneEffects(actor);
}

/** A linked actor's flag after one of its tokens went (the last one in the plane clears it). */
async function clearPlaneFlag(token) {
  if (!isActiveGM() || !token?.actorLink) return;
  const actor = game.actors.get(token.actorId);
  if (!actor) return;
  const should = tokenDocsOf(actor).some(isNoosphereToken);
  if (!should && actor.getFlag?.('sdm', ACTOR_FLAG)) await actor.update({ [`flags.sdm.${ACTOR_FLAG}`]: false });
  await syncPlaneEffects(actor);
}

async function resyncScene(scene) {
  if (!isActiveGM() || !scene) return;
  for (const token of scene.tokens) await syncPlaneFlag(token);
}

async function resyncAll() {
  if (!isActiveGM()) return;
  for (const scene of game.scenes.contents) await resyncScene(scene);
  // Actors with no token at all: their plane-only effects stay off
  for (const actor of game.actors) await syncPlaneEffects(actor);
}

/* -------------------------------------------- */
/*  View refresh                                 */
/* -------------------------------------------- */

/** Re-evaluate which tokens of the other plane are drawn (a sense or the controlled token changed). */
export function refreshPlaneTokens() {
  const scene = canvas?.scene;
  if (!scene) return;
  const viewed = canvas.level?.id;
  for (const token of scene.tokens) {
    if (token.level === viewed) continue;
    token._refreshViewedState?.()?.catch?.(error => console.error('SDM | Noosphere token refresh', error));
  }
}

const scheduleRefresh = foundry.utils.debounce(refreshPlaneTokens, 50);

/* -------------------------------------------- */
/*  Level sheet: the color filter                */
/* -------------------------------------------- */

/** A new echo pairs with the floor being viewed (the mirror can be changed or left as "any floor"). */
async function pairEcho(level) {
  const scene = level?.parent;
  if (!scene || !isNoosphereLevel(level)) return;
  const stored = foundry.utils.getProperty(level._source, `flags.sdm.${FROM_FLAG}`);
  const viewed = canvas?.scene === scene && canvas.level && !isNoosphereLevel(canvas.level) ? canvas.level : null;
  const update = {};
  // The flag is absent: pair with the viewed floor. '' (any floor) is a choice already made.
  if (stored === undefined && viewed) update[`flags.sdm.${FROM_FLAG}`] = viewed.id;
  const mirror = update[`flags.sdm.${FROM_FLAG}`] ?? stored;
  const material = mirror ? scene.levels.get(mirror) : materialLevelOf(scene);
  // Copy the look when the level has none, or while it still shows one of the scene's own levels
  const src = level.background?.src;
  const stillSceneLook = !src || (material?.background?.src !== src && scene.levels.some(other => other !== level && other.background?.src === src));
  if (material && material.id !== level.id && material.background?.src && stillSceneLook) {
    update['background.src'] = material.background.src;
    if (!src) update['background.tint'] = DEFAULT_TINT;
  }
  if (Object.keys(update).length) await level.update(update);
}

/* -------------------------------------------- */
/*  Interfaces                                   */
/* -------------------------------------------- */

/** The Token HUD: enter or leave the plane. */
function onRenderTokenHUD(hud, html) {
  const token = hud?.document ?? hud?.object?.document;
  const scene = token?.parent;
  if (!token || !scene || !noosphereLevelOf(scene)) return;
  if (!token.actor || (!token.isOwner && !game.user.isGM)) return;
  const inPlane = isNoosphereToken(token);
  // The way in is only offered to a player whose token has it, on a floor with an echo
  if (!inPlane && !game.user.isGM) {
    if (!hasNoosphereAccess(token.actor)) return;
    if (!noosphereLevelFor(scene, token.level) && !sharedNoosphereLevel(scene)) return;
  }
  const root = html?.querySelectorAll ? html : html?.[0];
  if (!root || root.querySelector('.sdm-noosphere-hud')) return;
  const label = $l10n(inPlane ? 'SDM.Noosphere.Leave' : 'SDM.Noosphere.Enter');
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('control-icon', 'sdm-noosphere-hud');
  if (inPlane) button.classList.add('active');
  button.dataset.tooltip = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = '<i class="fa-solid fa-brain" inert></i>';
  button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    hud.close?.();
    // Every selected token of the same level moves together (the one whose HUD this is first)
    const selected = (canvas?.tokens?.controlled ?? []).map(object => object.document);
    const group = [token, ...selected.filter(other => other.id !== token.id)];
    if (inPlane) await leaveNoosphere(group);
    else await enterNoosphere(group);
  });
  (root.querySelector('.col.left') ?? root).append(button);
}

/** A trigger or Use action: enter, leave or toggle the plane. */
export async function noosphereAction(actor, mode) {
  const token = tokenForActor(actor);
  if (!token) {
    ui.notifications.warn($l10n('SDM.Noosphere.NoToken'));
    return null;
  }
  if (mode === 'leave') return leaveNoosphere(token);
  if (mode === 'toggle') return toggleNoosphere(token);
  return enterNoosphere(token);
}

/** What the effects panel shows while the controlled token is in the plane. */
export function noospherePanelEntry() {
  const token = canvas?.tokens?.controlled?.[0]?.document;
  if (!token || !isNoosphereToken(token)) return null;
  const level = token.parent?.levels?.get(token.level);
  return {
    uuid: '',
    name: level?.name ? $fmt('SDM.Noosphere.PanelLevel', { level: level.name }) : $l10n('SDM.Noosphere.Panel'),
    img: PANEL_ICON,
    noosphere: true,
    tooltip: `${$l10n('SDM.Noosphere.PanelHint')}<br>${$l10n('SDM.Noosphere.LeaveHint')}`
  };
}

const logPlaneError = error => console.error('SDM | Noosphere', error);

// Entering/leaving the plane from any route (HUD, API, trigger, a Change Level region): the token's
// level changes. Batch the updates of one move, then announce it once (one sound for a group).
const planeBefore = new Map();
let planeBatch = null;
let planeTimer = null;

function queuePlaneMove(token, direction, level) {
  if (!planeBatch || planeBatch.direction !== direction || planeBatch.scene !== token.parent) {
    flushPlaneMoves();
    planeBatch = { direction, scene: token.parent, level, tokens: [] };
  }
  if (!planeBatch.tokens.includes(token)) planeBatch.tokens.push(token);
  clearTimeout(planeTimer);
  planeTimer = setTimeout(flushPlaneMoves, 120);
}

function flushPlaneMoves() {
  const batch = planeBatch;
  planeBatch = null;
  clearTimeout(planeTimer);
  planeTimer = null;
  if (!batch?.tokens.length) return;
  announce(batch.direction === 'enter' ? 'noosphereEnter' : 'noosphereLeave', {
    tokens: batch.tokens,
    scene: batch.scene,
    level: batch.level
  });
}


/** Hooks, keybinding handlers and the API. */
export function setupNoosphere() {
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
  Hooks.on('createToken', token => {
    syncPlaneFlag(token).catch(logPlaneError);
    scheduleRefresh();
  });
  Hooks.on('preUpdateToken', (token, changes) => {
    if ('level' in changes) planeBefore.set(token.uuid, token.level);
  });
  Hooks.on('updateToken', (token, changes, options, userId) => {
    if (!('level' in changes) && !('hidden' in changes)) return;
    if ('level' in changes) {
      const before = planeBefore.get(token.uuid);
      planeBefore.delete(token.uuid);
      syncPlaneFlag(token).catch(logPlaneError);
      if (
        before !== undefined &&
        before !== token.level &&
        userId === game.user.id &&
        !options?.sdmNoosphereSound
      ) {
        const beforeLevel = token.parent?.levels?.get(before);
        const after = changes.level ?? token.level;
        const afterLevel = token.parent?.levels?.get(after);
        const wasInPlane = isNoosphereLevel(beforeLevel);
        const isInPlane = isNoosphereLevel(afterLevel);
        if (wasInPlane !== isInPlane) queuePlaneMove(token, isInPlane ? 'enter' : 'leave', after);
      }
    }
    scheduleRefresh();
  });
  Hooks.on('deleteToken', token => clearPlaneFlag(token).catch(logPlaneError));
  Hooks.on('controlToken', scheduleRefresh);
  Hooks.on('releaseToken', scheduleRefresh);
  Hooks.on('canvasReady', scheduleRefresh);
  for (const hook of ['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect', 'createItem', 'updateItem', 'deleteItem']) {
    Hooks.on(hook, scheduleRefresh);
  }
  // An effect marked "only in the Noösphere" (or opening it) just changed: follow the plane now
  Hooks.on('createActiveEffect', effect => {
    if (effect.system?.noosphereOnly) {
      const actor = effectActor(effect);
      if (actor) syncPlaneEffects(actor).catch(logPlaneError);
    }
  });
  Hooks.on('updateActiveEffect', (effect, changes) => {
    if (!foundry.utils.hasProperty(changes, 'system.noosphereOnly')) return;
    const actor = effectActor(effect);
    if (actor) syncPlaneEffects(actor).catch(logPlaneError);
  });
  Hooks.on('createItem', item => {
    if (!item.actor || !item.effects?.some?.(effect => effect.system?.noosphereOnly)) return;
    syncPlaneEffects(item.actor).catch(logPlaneError);
  });
  // Readied: its "only in the Noösphere" effects follow the plane (off outside it)
  Hooks.on('updateItem', (item, changes) => {
    if (!foundry.utils.hasProperty(changes, 'system.readied') || !item.actor) return;
    if (!item.effects?.some?.(effect => effect.system?.noosphereOnly)) return;
    syncPlaneEffects(item.actor).catch(logPlaneError);
  });
  Hooks.on('updateActor', (actor, changes) => {
    if (foundry.utils.hasProperty(changes, 'flags.sdm.form')) scheduleRefresh();
  });
  Hooks.on('updateLevel', (level, changes, options, userId) => {
    const pairChanged = foundry.utils.hasProperty(changes, `flags.sdm.${FROM_FLAG}`);
    if (foundry.utils.hasProperty(changes, `flags.sdm.${LEVEL_FLAG}`) || pairChanged) {
      if (userId === game.user.id) pairEcho(level).catch(error => console.error('SDM | Noosphere level look failed', error));
      resyncScene(level.parent).catch(error => console.error('SDM | Noosphere flags failed', error));
      if (level.parent?.isView) scheduleRefresh();
    }
  });
  Hooks.on('deleteLevel', level => resyncScene(level.parent).catch(logPlaneError));
  Hooks.on('ready', () => resyncAll().catch(error => console.error('SDM | Noosphere flags failed', error)));
  game.keybindings.register('sdm', 'switchPlaneView', {
    name: 'SDM.Noosphere.SwitchView',
    hint: 'SDM.Noosphere.SwitchViewHint',
    editable: [],
    onDown: () => {
      if (game.user.isGM) switchPlaneView();
      return true;
    }
  });
}

/** game.sdm.api.noosphere: the planes, their floors, tokens, entry points and the way in. */
export const noosphereApi = {
  level: scene => noosphereLevelOf(scene ?? canvas?.scene ?? null),
  forLevel: (level, scene = canvas?.scene) => noosphereLevelFor(scene, typeof level === 'string' ? level : level?.id),
  shared: scene => sharedNoosphereLevel(scene ?? canvas?.scene ?? null),
  materialOf: echo => pairedMaterialLevel(echo),
  isLevel: isNoosphereLevel,
  isInPlane: inNoosphere,
  token: tokenForActor,
  isTokenInPlane: isNoosphereToken,
  enter: enterNoosphere,
  leave: leaveNoosphere,
  toggle: toggleNoosphere,
  switchView: switchPlaneView,
  // The way in: an effect's flags.sdm.noosphereAccess (content or a macro; no sheet field yet)
  hasAccess: hasNoosphereAccess,
  accessFlag: ACCESS_FLAG,
  grantAccess: effect => effect?.setFlag?.('sdm', ACCESS_FLAG, true),
  revokeAccess: effect => effect?.unsetFlag?.('sdm', ACCESS_FLAG)
};
