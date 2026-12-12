/**
 * Roll modifier secrecy (world setting "Hide enemy roll modifiers from players"): attack, ability and
 * save cards of a non-friendly NPC show "1d20 + ??" and dice without numbers to players. The card
 * keeps its total and outcome, and the Referee still sees the modifiers (unless the client "table
 * view" is on, for a screen shared with the table).
 *
 * The 3D dice: Dice So Nice draws ghost dice ("?" faces) for a roll that asks for it, so each client
 * marks its own animation — the Referee keeps the real faces.
 */

import { tokenOf } from './attackVisibility.mjs';
import { isTableView } from './lifeVisibility.mjs';

/** Is the world setting on? */
export function hidesFoeRollModifiers() {
  try {
    return !!game.settings.get('sdm', 'hideFoeRollModifiers');
  } catch {
    return false;
  }
}

/** Does this actor's cards hide their modifiers (an NPC whose disposition is not Friendly)? */
export function hidesActorRollModifiers(actor) {
  if (!hidesFoeRollModifiers() || !actor || actor.type !== 'npc') return false;
  const token = tokenOf(actor);
  const disposition = token?.disposition ?? actor.prototypeToken?.disposition;
  if (disposition === undefined || disposition === null) return false;
  return Number(disposition) !== CONST.TOKEN_DISPOSITIONS.FRIENDLY;
}

/** Should the current viewer not see the modifiers (players, and the Referee in table view)? */
export function hidesRollModifiersForViewer() {
  return !game.user.isGM || isTableView();
}

/** On a chat card's first render, mask the modifiers for whoever should not see them. */
export function setupModifierHiding() {
  Hooks.on('renderChatMessageHTML', (message, html) => {
    if (!message.getFlag('sdm', 'hiddenModifiers')) return;
    if (!hidesRollModifiersForViewer()) return;
    html?.querySelector?.('.sdm-card')?.classList.add('sdm-mods-hidden');
  });
  // The 3D dice of the same card: ghost faces (no numbers) for whoever should not see the result
  Hooks.on('diceSoNiceRollStart', (messageId, context) => {
    if (!messageId || !context?.roll) return;
    if (!game.messages.get(messageId)?.getFlag('sdm', 'hiddenModifiers')) return;
    if (!hidesRollModifiersForViewer()) return;
    context.roll.ghost = true;
  });
}
