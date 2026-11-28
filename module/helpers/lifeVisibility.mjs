/**
 * Life visibility (client setting "Hide unowned actors' life"): the life bar and number of an actor
 * no player owns are hidden from the token, its HUD and the combat tracker — for a screen shared with
 * the table, where the bar would reveal the NPC's life pool. Player-owned actors are left alone.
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

/** Is the "hide unowned life" client setting on? */
export function hidesUnownedLife() {
  try {
    return !!game.settings.get('sdm', 'hideUnownedLife');
  } catch {
    return false;
  }
}

/** Should this actor's life bar and number be hidden? */
export function hidesLife(actor) {
  return hidesUnownedLife() && !!actor && !isPlayerOwned(actor);
}
