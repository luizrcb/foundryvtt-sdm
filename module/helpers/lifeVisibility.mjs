/**
 * Life visibility (world setting "Hide unowned actors' life from players"): the life bar and number
 * of an actor no player owns are hidden from players — on the token, its HUD, the combat tracker and
 * the damage/healing cards. The Referee sees them, unless the client "table view" is on (for a screen
 * shared with the table), which applies the same hiding to the Referee's screen.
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

/** Should this actor's life bar and number be hidden from the current user? */
export function hidesLife(actor) {
  if (!hidesUnownedLife() || !actor) return false;
  if (game.user.isGM && !isTableView()) return false;
  return !isPlayerOwned(actor);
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
  for (const token of canvas?.tokens?.placeables ?? []) token.renderFlags.set({ refreshBars: true });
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
