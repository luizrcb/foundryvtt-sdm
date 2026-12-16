import { ActorType } from '../helpers/constants.mjs';
import { groupKeyOfCombatant } from '../helpers/initiativeGroups.mjs';
import { isGroupInitiativeRoll } from '../macros/gm/groupInitiative.mjs';
import { CHROMATYPE_COLORS, NPC_DEFAULT_INITIATIVE } from '../settings.mjs';

/** Dice So Nice colourset of each initiative group (the system registers sdm-<colour> coloursets). */
const GROUP_DICE_COLORS = {
  players: 'sdm-teal',
  friendly: 'sdm-blue',
  neutral: 'sdm-yellow',
  hostile: 'sdm-red',
  secret: 'sdm-purple'
};

/** This client's 3D dice colour (its Dice So Nice chromatype), as a colourset every client has. */
function clientDiceColorset() {
  const accent = game.settings.get('sdm', 'chromatype');
  const dsn = game.settings.get('sdm', 'diceSoNiceChromatype');
  const color = dsn === 'same' ? accent : dsn;
  return CHROMATYPE_COLORS[color] ? `sdm-${color}` : null;
}

/** Group rolls take the group's colour; individual rolls, the roller's dice or the NPC's side colour. */
function initiativeDiceColorset(combatant) {
  const groupColor = GROUP_DICE_COLORS[groupKeyOfCombatant(combatant)] ?? null;
  if (isGroupInitiativeRoll(combatant)) return groupColor;
  if (combatant.actor?.hasPlayerOwner) return clientDiceColorset();
  return groupColor;
}

export class SdmCombatant extends Combatant {
  /** Initiative dice take the group's colour (group roll) or the roller's / NPC side's colour. */
  getInitiativeRoll(formula) {
    const roll = super.getInitiativeRoll(formula);
    const color = initiativeDiceColorset(this);
    if (color) {
      for (const term of roll.terms) {
        if (term instanceof foundry.dice.terms.DiceTerm) term.options.colorset = color;
      }
    }
    return roll;
  }

  /** @override */
  _getInitiativeFormula() {
    const actor = this.actor;

    // Use specific initiative formula if defined
    if (actor.system.initiative) {
      const formula = actor.system.initiative;
      return formula;
    }

    if (actor.type === ActorType.NPC) {
      const npcFormula = game.settings.get('sdm', 'npcInitiativeFormula') || NPC_DEFAULT_INITIATIVE;
      return npcFormula;
    }

    // Fallback to global config
    return super._getInitiativeFormula();
  }

  _preCreate(data, options, userId) {
    const actor = game.actors.get(data?.actorId);
    if (actor?.type === ActorType.CARAVAN) return false;
  }
}
