/**
 * Life visibility (world setting "Hide unowned actors' life from players"): the life bar and number
 * of an actor no player owns are hidden from players — on the token, its HUD, the combat tracker and
 * the damage/healing cards. The Referee always sees them.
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

/** Should this actor's life bar and number be hidden from the current (player) user? */
export function hidesLife(actor) {
  return !game.user.isGM && hidesUnownedLife() && !!actor && !isPlayerOwned(actor);
}

/** The damage/healing card keeps the amount; players don't get the life bar and totals of unowned actors. */
export function setupLifeHiding() {
  Hooks.on('renderChatMessageHTML', (message, html) => {
    if (game.user.isGM || !hidesUnownedLife()) return;
    const card = html?.querySelector?.('.life-change-card');
    if (!card) return;
    const id = card.querySelector('.life-row')?.dataset.actorId;
    const actor = id ? game.actors.get(id) : null;
    if (hidesLife(actor)) card.classList.add('sdm-life-hidden');
  });
}
