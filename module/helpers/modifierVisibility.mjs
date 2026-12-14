/**
 * Roll modifier secrecy (world setting "Hide enemy roll modifiers from players"): attack, ability,
 * save and initiative cards of a non-friendly NPC show "1d20 + ??" and dice without numbers to
 * players. The card keeps its total and outcome, and the Referee still sees the modifiers (unless the
 * client "table view" is on, for a screen shared with the table).
 *
 * The 3D dice: Dice So Nice draws ghost dice ("?" faces) for a roll that asks for it, so each client
 * marks its own animation — the Referee keeps the real faces.
 */

import { tokenOf } from './attackVisibility.mjs';
import { isTableView } from './lifeVisibility.mjs';
import { maskedFormula } from '../rolls/ui/cardParts.mjs';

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
  // An initiative roll is a core roll, not one of the system's cards: it is marked here, and masked on
  // render (the formula says the dice and "??" for the modifiers, and its breakdown stays shut)
  Hooks.on('preCreateChatMessage', message => {
    if (!message.getFlag('core', 'initiativeRoll')) return;
    if (!hidesActorRollModifiers(ChatMessage.getSpeakerActor(message.speaker))) return;
    message.updateSource({ 'flags.sdm.hiddenModifiers': true });
  });
  Hooks.on('renderChatMessageHTML', (message, html) => {
    if (!message.getFlag('sdm', 'hiddenModifiers')) return;
    if (!hidesRollModifiersForViewer()) return;
    const card = html?.querySelector?.('.sdm-card');
    if (card) {
      // A hero dice result keeps the spender's own dice on show; only the changed roll's faces and its
      // breakdown (the tooltip: the dice total, the modifiers) stay shut
      card.classList.add(
        card.classList.contains('sdm-card-hero') ? 'sdm-hero-mods-hidden' : 'sdm-mods-hidden'
      );
      return;
    }
    // A core card (an initiative roll): its formula line keeps the dice, not the modifiers, and the
    // total stays (the tracker shows the initiative to everyone anyway)
    const content = html?.querySelector?.('.message-content');
    const formula = content?.querySelector?.('.dice-formula');
    if (!content || !formula) return;
    content.classList.add('sdm-mods-hidden');
    const masked = maskedFormula(message.rolls?.[0]);
    if (masked) formula.textContent = masked;
  });
  // The 3D dice of the same card: ghost faces (no numbers) for whoever should not see the result
  Hooks.on('diceSoNiceRollStart', (messageId, context) => {
    if (!messageId || !context?.roll) return;
    if (!game.messages.get(messageId)?.getFlag('sdm', 'hiddenModifiers')) return;
    if (!hidesRollModifiersForViewer()) return;
    context.roll.ghost = true;
  });
}
