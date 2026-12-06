/**
 * The initiative groups: players (or their disposition, when players join the friendly tokens),
 * friendly, neutral, hostile and secret. The group roll engine and the tracker's order share this,
 * so both always agree on what a group is.
 */

/** The tracker's group order. It also resolves tied initiatives: the party (players, or players
 * with the friendly tokens) always comes first. */
export const GROUP_KEYS = ['players', 'friendly', 'neutral', 'hostile', 'secret'];

/** Players can be a group of their own or join the friendly tokens. */
function playerGroup() {
  return game.settings.get('sdm', 'groupPlayersToFriendlyTokens') ? 'friendly' : 'players';
}

/** Which initiative group a token belongs to ('players' or its disposition). */
export function groupKeyOfToken(token) {
  if (!token) return '';
  if (token.hasPlayerOwner) return playerGroup();
  const { FRIENDLY, NEUTRAL, HOSTILE, SECRET } = CONST.TOKEN_DISPOSITIONS;
  if (token.disposition === FRIENDLY) return 'friendly';
  if (token.disposition === NEUTRAL) return 'neutral';
  if (token.disposition === HOSTILE) return 'hostile';
  if (token.disposition === SECRET) return 'secret';
  return '';
}

/** The grouping for a combatant without a token (actor-only combatants). */
export function groupKeyOfCombatant(combatant) {
  if (combatant?.token) return groupKeyOfToken(combatant.token);
  const actor = combatant?.actor;
  if (!actor) return '';
  if (actor.hasPlayerOwner) return playerGroup();
  return groupKeyOfToken(actor.prototypeToken);
}
