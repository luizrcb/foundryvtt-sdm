/**
 * Gear that changes a defense against some attackers: a jade ward's value counts against ghosts and
 * spirits only. The actor's defense is a single number, so the bonus is added where an attack is
 * compared with the target's defense (an attack roll, an area attack), when the attacker has the tag.
 */
import { tagsOf } from './tags.mjs';

const JADE_TAGS = ['ghost', 'spirit'];

/**
 * The target's choice: while a jade item is readied, its `ward.value` adds to the defense against
 * an attacker with the ghost or spirit tag.
 * @param {object} targetActor  The one being attacked
 * @param {object} attackerActor
 * @returns {number}
 */
export function jadeDefenseBonus(targetActor, attackerActor) {
  if (!targetActor || !attackerActor) return 0;
  const tags = tagsOf(attackerActor);
  if (!JADE_TAGS.some(tag => tags.has(tag))) return 0;
  return (targetActor.items ?? []).reduce(
    (sum, item) =>
      item.type !== 'gear' || !item.system?.readied || !item.system?.features?.has?.('jade')
        ? sum
        : sum + (Number(item.system?.ward?.value) || 0),
    0
  );
}
