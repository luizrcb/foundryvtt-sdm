import { ActorType } from '../helpers/constants.mjs';
import { NPC_DEFAULT_INITIATIVE } from '../settings.mjs';

/**
 * The Dice So Nice colourset of a side (the system registers sdm-<colour> coloursets). A player's own
 * dice are left alone: only the dice the Referee rolls for a side come out in its colour.
 */
function initiativeDiceColor(token) {
  if (!token || token.hasPlayerOwner) return null;
  switch (token.disposition) {
    case CONST.TOKEN_DISPOSITIONS.FRIENDLY:
      return 'sdm-blue';
    case CONST.TOKEN_DISPOSITIONS.NEUTRAL:
      return 'sdm-gold';
    case CONST.TOKEN_DISPOSITIONS.HOSTILE:
      return 'sdm-red';
    case CONST.TOKEN_DISPOSITIONS.SECRET:
      return 'sdm-purple';
    default:
      return null;
  }
}

export class SdmCombatant extends Combatant {
  /** An NPC's initiative dice take its side's colour: the same roll names the whole group. */
  getInitiativeRoll(formula) {
    const roll = super.getInitiativeRoll(formula);
    const color = initiativeDiceColor(this.token ?? this.actor?.prototypeToken);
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
