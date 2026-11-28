import { $fmt, $l10n } from './globalUtils.mjs';
import { PLANE_SENSES } from './vision.mjs';

/**
 * The Noosphere (H14): a mental plane that lives on the scene as a special Scene Level (its sheet has
 * a Noosphere checkbox), over the same room. Tokens in it see and act on each other, apart from the
 * material world:
 * - Tokens are drawn per plane. A token of the other plane is drawn only when the controlled token's
 *   effects give the matching sense (Vision tab: "Sees the Noosphere" / "Sees the material world"),
 *   anywhere within that sense's range (blank: the whole plane). The Referee sees both planes at once.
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

/** The scene's Noosphere level, if it has one. */
export function noosphereLevelOf(scene) {
  return scene?.levels?.find(level => isNoosphereLevel(level)) ?? null;
}

/** Where a token of the plane goes back to: where the Noosphere level was copied from, else the scene's own level. */
export function materialLevelOf(scene) {
  if (!scene) return null;
  const stored = scene.levels?.get(noosphereLevelOf(scene)?.getFlag('sdm', FROM_FLAG));
  if (stored && !isNoosphereLevel(stored)) return stored;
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
  return planeA === planeB;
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
 * other plane, for a viewer whose effects give the matching sense (the Referee sees both planes).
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
  if (game.user.isGM) return true;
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
    if (effect.getFlag?.('sdm', ACCESS_FLAG)) return true;
  }
  return false;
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

/** Move the view to a level when this client controlled the token (its placeable goes away on the move). */
async function viewWithToken(scene, token, levelId, controlled) {
  if (!controlled || canvas?.scene !== scene) return;
  if (scene._view === levelId) return;
  await scene.view({ level: levelId, controlledTokens: [token.id] });
}

/** The token in the same scene was controlled on this client. */
function wasControlled(token) {
  return (canvas?.tokens?.controlled ?? []).some(object => object.document.id === token.id);
}

/** Enter the Noosphere: the token changes level (its body stays on the scene, in the plane). */
export async function enterNoosphere(value, { level = null } = {}) {
  const token = resolveToken(value);
  const scene = token?.parent;
  if (!token || !scene) return null;
  const target = level ? scene.levels.get(level) : noosphereLevelOf(scene);
  if (!target || !isNoosphereLevel(target)) {
    ui.notifications.warn($l10n('SDM.Noosphere.NoLevel'));
    return null;
  }
  if (isNoosphereToken(token)) return target;
  // The way in: an active effect that opens the plane (the Referee moves anyone)
  if (!game.user.isGM && !hasNoosphereAccess(token.actor)) {
    ui.notifications.warn($l10n('SDM.Noosphere.NoAccess'));
    return null;
  }
  const controlled = wasControlled(token);
  await token.update({ level: target.id, [`flags.sdm.${FROM_FLAG}`]: token.level });
  await viewWithToken(scene, token, target.id, controlled);
  return target;
}

/** Leave the Noosphere: back to the level it came from (no position kept: the planes share the room). */
export async function leaveNoosphere(value) {
  const token = resolveToken(value);
  const scene = token?.parent;
  if (!token || !scene || !isNoosphereToken(token)) return null;
  const stored = token.getFlag('sdm', FROM_FLAG);
  const storedLevel = scene.levels.get(stored);
  const target = storedLevel && !isNoosphereLevel(storedLevel) ? storedLevel : materialLevelOf(scene);
  if (!target) return null;
  const controlled = wasControlled(token);
  await token.update({ level: target.id, [`flags.sdm.-=${FROM_FLAG}`]: null });
  await viewWithToken(scene, token, target.id, controlled);
  return target;
}

/** Enter or leave, by where the token is now. */
export async function toggleNoosphere(value) {
  const token = resolveToken(value);
  return isNoosphereToken(token) ? leaveNoosphere(token) : enterNoosphere(token);
}

/** The Referee's one-click view switch: the Noosphere level, or back to the material one. */
export async function switchPlaneView() {
  const scene = canvas?.scene;
  if (!scene) return null;
  const noosphere = noosphereLevelOf(scene);
  const material = materialLevelOf(scene);
  if (!noosphere || !material) {
    ui.notifications.warn($l10n('SDM.Noosphere.NoLevel'));
    return null;
  }
  const target = scene._view === noosphere.id ? material : noosphere;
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
}

/** A linked actor's flag after one of its tokens went (the last one in the plane clears it). */
async function clearPlaneFlag(token) {
  if (!isActiveGM() || !token?.actorLink) return;
  const actor = game.actors.get(token.actorId);
  if (!actor) return;
  const should = tokenDocsOf(actor).some(isNoosphereToken);
  if (!should && actor.getFlag?.('sdm', ACTOR_FLAG)) await actor.update({ [`flags.sdm.${ACTOR_FLAG}`]: false });
}

async function resyncScene(scene) {
  if (!isActiveGM() || !scene) return;
  for (const token of scene.tokens) await syncPlaneFlag(token);
}

async function resyncAll() {
  if (!isActiveGM()) return;
  for (const scene of game.scenes.contents) await resyncScene(scene);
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

/** A level turned into the Noosphere gets the material background tinted, until the Referee chooses one. */
async function copyMaterialLook(level) {
  const scene = level?.parent;
  if (!scene || !isNoosphereLevel(level)) return;
  const material = materialLevelOf(scene);
  const update = {};
  if (!level.getFlag('sdm', FROM_FLAG) && material && material.id !== level.id) {
    update[`flags.sdm.${FROM_FLAG}`] = material.id;
  }
  if (!level.background?.src && material && material.id !== level.id && material.background?.src) {
    update['background.src'] = material.background.src;
    update['background.tint'] = DEFAULT_TINT;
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
  const root = html?.querySelectorAll ? html : html?.[0];
  if (!root || root.querySelector('.sdm-noosphere-hud')) return;
  const inPlane = isNoosphereToken(token);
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
    if (inPlane) await leaveNoosphere(token);
    else await enterNoosphere(token);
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
    tooltip: $l10n('SDM.Noosphere.PanelHint')
  };
}

const logPlaneError = error => console.error('SDM | Noosphere', error);

/** Hooks, keybinding handlers and the API. */
export function setupNoosphere() {
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
  Hooks.on('createToken', token => {
    syncPlaneFlag(token).catch(logPlaneError);
    scheduleRefresh();
  });
  Hooks.on('updateToken', (token, changes) => {
    if (!('level' in changes) && !('hidden' in changes)) return;
    if ('level' in changes) syncPlaneFlag(token).catch(logPlaneError);
    scheduleRefresh();
  });
  Hooks.on('deleteToken', token => clearPlaneFlag(token).catch(logPlaneError));
  Hooks.on('controlToken', scheduleRefresh);
  Hooks.on('releaseToken', scheduleRefresh);
  Hooks.on('canvasReady', scheduleRefresh);
  for (const hook of ['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect', 'createItem', 'updateItem', 'deleteItem']) {
    Hooks.on(hook, scheduleRefresh);
  }
  Hooks.on('updateActor', (actor, changes) => {
    if (foundry.utils.hasProperty(changes, 'flags.sdm.form')) scheduleRefresh();
  });
  Hooks.on('updateLevel', (level, changes, options, userId) => {
    if (foundry.utils.hasProperty(changes, `flags.sdm.${LEVEL_FLAG}`)) {
      if (userId === game.user.id) copyMaterialLook(level).catch(error => console.error('SDM | Noosphere level look failed', error));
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

/** game.sdm.api.noosphere: the plane's level, tokens, state, entry points and the way in. */
export const noosphereApi = {
  level: scene => noosphereLevelOf(scene ?? canvas?.scene ?? null),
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
