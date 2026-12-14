/**
 * Life visibility (world setting "Hide foes' life from players"): the life bar and number of an actor
 * no player owns that isn't on the players' side are hidden — on the token, its HUD, the combat
 * tracker and the damage/healing cards. In their place the viewers get a word (lifeBand), never the
 * number — unless the actor keeps that word hidden too (hidesBandWords). The Referee sees them, unless
 * the client "table view" is on (for a screen shared with the table), which applies the same hiding to
 * the Referee's screen.
 */

/** Does a player own this actor (a user's assigned character, or OWNER permission for a non-GM)? */
export function isPlayerOwned(actor) {
  if (!actor) return true;
  const players = (game.users ?? []).filter(user => !user.isGM);
  if (players.some(user => user.character && user.character.id === actor.id)) return true;
  return players.some(user => {
    try {
      return actor.testUserPermission(user, 'OWNER');
    } catch {
      return false;
    }
  });
}

/** Is the world setting on? */
export function hidesUnownedLife() {
  try {
    return !!game.settings.get('sdm', 'hideUnownedLife');
  } catch {
    return false;
  }
}

/** The Referee's table view (hide player-hidden things on this client too). */
export function isTableView() {
  try {
    return !!game.settings.get('sdm', 'tableView');
  } catch {
    return false;
  }
}

/** The disposition of the viewer's side: their character's token, else the party's (friendly). */
function viewerSide() {
  const character = game.user?.character;
  if (character) {
    const tokens = character.getActiveTokens?.(false, true) ?? [];
    const token = tokens.find(entry => entry.parent === canvas?.scene) ?? tokens[0];
    const disposition = token?.disposition ?? character.prototypeToken?.disposition;
    if (disposition !== undefined) return disposition;
  }
  return CONST.TOKEN_DISPOSITIONS.FRIENDLY;
}

/** An actor's token on the viewed scene, else any active one (what shows its life). */
function tokenOfActor(actor) {
  const tokens = actor?.getActiveTokens?.(false, true) ?? [];
  return tokens.find(entry => entry.parent === canvas?.scene) ?? tokens[0] ?? null;
}

/** Is this actor on the other side of the current viewer (a different token disposition)? */
export function isFoeOfViewer(actor, token = null) {
  if (!actor) return false;
  const other =
    (token?.document ?? token)?.disposition ??
    tokenOfActor(actor)?.disposition ??
    actor.prototypeToken?.disposition;
  return other !== undefined && other !== viewerSide();
}

/**
 * The words a viewer gets instead of a life number: '' while intact (or without a pool), else the
 * band's key. The bands are quarters of the pool — 76 / 51 / 26 — compared in whole numbers, so a
 * boundary never rounds over to the band above it.
 */
export function lifeBandOf(value, max) {
  const top = Number(max) || 0;
  const life = Number(value) || 0;
  if (top <= 0) return '';
  if (life <= 0) return 'down';
  if (life >= top) return '';
  if (life * 100 >= top * 76) return 'scratched';
  if (life * 100 >= top * 51) return 'wounded';
  if (life * 100 >= top * 26) return 'badlyWounded';
  return 'nearDeath';
}

/**
 * The band word for a viewer who doesn't see this actor's number ('' when it is visible or intact, or
 * when even the word stays hidden: hidesBandWords).
 */
export function lifeBand(actor, token = null) {
  if (!hidesLife(actor, token) || hidesBandWords(actor)) return '';
  return lifeBandOf(actor?.system?.life?.value, actor?.system?.life?.max);
}

/**
 * The actor keeps even the words of its wound status from the players: its own setting (the NPC
 * sheet's eye) or an active effect with `hideBand`, on the actor, transferred from an item, or kept on
 * one (as with resistances). The viewers get nothing in the bar's place.
 */
export function hidesBandWords(actor) {
  if (!actor) return false;
  if (actor.system?.life?.hide_band) return true;
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    if (effect.active && effect.system?.hideBand) return true;
  }
  for (const item of actor.items ?? []) {
    for (const effect of item.effects ?? []) {
      if (!effect.transfer && effect.active && effect.system?.hideBand) return true;
    }
  }
  return false;
}

/** Should this actor's life bar and number be hidden from the current user (a foe no player owns)? */
export function hidesLife(actor, token = null) {
  if (!hidesUnownedLife() || !actor) return false;
  if (game.user.isGM && !isTableView()) return false;
  if (isPlayerOwned(actor)) return false;
  return isFoeOfViewer(actor, token);
}

/** The damage/healing card keeps the amount; the life bar and totals of unowned actors are hidden. */
export function syncLifeChatCards() {
  for (const card of document.querySelectorAll('.life-change-card')) {
    const id = card.querySelector('.life-row')?.dataset.actorId;
    const actor = id ? game.actors.get(id) : null;
    card.classList.toggle('sdm-life-hidden', hidesLife(actor));
  }
}

/** Redraw what shows life after the setting (or the table view) changes. */
export function refreshLifeHiding() {
  for (const token of canvas?.tokens?.placeables ?? []) {
    token.renderFlags.set({ refreshBars: true, refreshTooltip: true });
  }
  if (canvas?.tokens?.hud?.object) canvas.tokens.hud.render();
  ui.combat?.render();
  syncLifeChatCards();
}

/** On a chat message's first render, hide the pool from whoever should not see it. */
export function setupLifeHiding() {
  Hooks.on('renderChatMessageHTML', (message, html) => {
    if (!hidesUnownedLife()) return;
    const card = html?.querySelector?.('.life-change-card');
    if (!card) return;
    const id = card.querySelector('.life-row')?.dataset.actorId;
    const actor = id ? game.actors.get(id) : null;
    if (hidesLife(actor)) card.classList.add('sdm-life-hidden');
  });
}
