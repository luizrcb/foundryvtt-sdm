/**
 * Attack-card secrecy (world setting "Hide enemy defense on attack cards"): the target's defense and
 * how much the attack hit or missed by are left off the card when the target is not an ally.
 * An ally is a token of the same disposition as the attacker's (or the prototype token's, when the
 * attacker has none on the scene).
 */

import { isTableView } from './lifeVisibility.mjs';

/** The actor's token on the scene (or any active scene), else null. */
export function tokenOf(actor) {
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

/** Does the current viewer hide a foe's defense (players, and the Referee in table view)? */
export function hidesFoeDefenseForViewer(attacker, target) {
  return hidesFoeDefense(attacker, target) && (!game.user.isGM || isTableView());
}

/**
 * On a chat card's first render: a foe strip's defense and margin stay hidden for players (and for
 * the Referee in table view); otherwise the Referee sees them. (The values stay in the message, as
 * with the life cards.)
 */
export function setupDefenseHiding() {
  Hooks.on('renderChatMessageHTML', (message, html) => {
    if (!hidesDefenseOn()) return;
    if (game.user.isGM && !isTableView()) return;
    for (const strip of html?.querySelectorAll?.('.sdm-result-strip[data-foe]') ?? []) {
      strip.classList.add('sdm-foe-hidden');
    }
  });
}
