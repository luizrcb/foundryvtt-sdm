/**
 * Attack-card secrecy (world setting "Hide enemy defense on attack cards"): the target's defense and
 * how much the attack hit or missed by are left off the card when the target is not an ally.
 * An ally is a token of the same disposition as the attacker's (or the prototype token's, when the
 * attacker has none on the scene). `isFoeTarget` is that test on its own: a foe's resistances stay
 * off the card whatever the setting, since the damage's own line tells them.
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
export function isFoeTarget(attacker, target) {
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

/** Should a foe's defense and its hit or miss margin stay off the card (the setting, and it being a foe)? */
export function hidesFoeDefense(attacker, target) {
  if (!hidesDefenseOn()) return false;
  return isFoeTarget(attacker, target);
}

/**
 * Does the current viewer hide a foe's defense? Players do, except the target's own owner, who sees
 * their defense and by how much; the Referee in table view hides them too.
 */
export function hidesFoeDefenseForViewer(attacker, target) {
  if (!hidesFoeDefense(attacker, target)) return false;
  if (isTableView()) return true;
  if (game.user.isGM) return false;
  return !target?.isOwner;
}

/**
 * On a chat card's first render: a foe strip's defense and margin stay hidden for players (and for
 * the Referee in table view), except for the target's owner; otherwise the Referee sees them. (The
 * values stay in the message, as with the life cards.)
 */
export function setupDefenseHiding() {
  Hooks.on('renderChatMessageHTML', (message, html) => {
    if (!hidesDefenseOn()) return;
    const tableView = isTableView();
    if (game.user.isGM && !tableView) return;
    for (const strip of html?.querySelectorAll?.('.sdm-result-strip[data-foe]') ?? []) {
      // The target's owner sees their own defense and margin (not on the shared table view)
      const actor = !tableView && strip.dataset.actorUuid ? fromUuidSync(strip.dataset.actorUuid) : null;
      if (!game.user.isGM && actor?.isOwner) continue;
      strip.classList.add('sdm-foe-hidden');
    }
  });
}
