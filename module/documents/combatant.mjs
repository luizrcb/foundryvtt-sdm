import { ActorType } from '../helpers/constants.mjs';
import { groupKeyOfCombatant } from '../helpers/initiativeGroups.mjs';
import { NPC_DEFAULT_INITIATIVE } from '../settings.mjs';

/** Dice So Nice colourset of each initiative group (the system registers sdm-<colour> coloursets). */
const GROUP_DICE_COLORS = {
  players: 'sdm-teal',
  friendly: 'sdm-blue',
  neutral: 'sdm-yellow',
  hostile: 'sdm-red',
  secret: 'sdm-purple'
};

export class SdmCombatant extends Combatant {
  /** A group's initiative dice take its colour: the roll names everyone in the group. */
  getInitiativeRoll(formula) {
    const roll = super.getInitiativeRoll(formula);
    const color = GROUP_DICE_COLORS[groupKeyOfCombatant(this)] ?? null;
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
