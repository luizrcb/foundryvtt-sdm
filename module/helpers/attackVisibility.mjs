/**
 * Attack-card secrecy (world setting "Hide enemy defense on attack cards"): the target's defense and
 * how much the attack hit or missed by are left off the card when the target is not an ally.
 * An ally is a token of the same disposition as the attacker's (or the prototype token's, when the
 * attacker has none on the scene).
 */

/** The actor's token on the scene (or any active scene), else null. */
function tokenOf(actor) {
  return actor?.getActiveTokens?.(false, true)?.[0] ?? null;
}

/** Is the setting on (for cards that have no target to compare)? */
export function hidesDefenseOn() {
  try {
    return !!game.settings.get('sdm', 'hideFoeDefense');
  } catch {
    return false;
  }
}

/** Is this attack against a non-ally (a different disposition)? */
export function hidesFoeDefense(attacker, target) {
  if (!hidesDefenseOn()) return false;
  if (!attacker || !target || attacker === target) return false;
  const targetToken = tokenOf(target);
  const attackerToken = targetToken
    ? attacker.getActiveTokens?.(false, true)?.find(token => token.parent === targetToken.parent) ?? tokenOf(attacker)
    : tokenOf(attacker);
  const a = attackerToken?.disposition ?? attacker.prototypeToken?.disposition;
  const t = targetToken?.disposition ?? target.prototypeToken?.disposition;
  if (a === undefined || t === undefined) return false;
  return a !== t;
}
