/**
 * Hands: how many hands the gear an actor has readied takes (a two-handed weapon: 2, a weapon: 1,
 * worn gear: 0) and how many the actor has (`system.hands`, 2 by default: an augment's extra arm, a
 * trait's many hands or a tail, an effect's change). The count is information, not a rule engine:
 * the sheet shows it and turns red when the readied gear asks for more hands than the actor has,
 * and the Referee rules on it. `hands_free` wins over everything; an item can also set its own
 * number (`system.hands`), by hand or through an effect, instead of the one its type gives.
 */
import { GearType, ItemType } from './constants.mjs';
import { isUnarmedDamageItem } from './itemUtils.mjs';

const featureSet = features => (features instanceof Set ? features : new Set(features ?? []));

/**
 * Hands an item takes while readied, from its type and features alone: Unarmed Damage never takes
 * one (current and older copies), a natural weapon (a bite, a claw, a tail) neither, `hands_free`
 * and `implant` 0, `two_handed` 2, a weapon 1, and everything else (armor, wards, gear, traits…)
 * 0. The field itself is not edited on the sheet: features and effects change it.
 * @param {string} docType  The item's document type ('gear', 'trait'…)
 * @param {object} system   Its system data
 * @param {object} [item]   The item itself, to recognize Unarmed Damage
 * @returns {number}
 */
export function defaultHandsFor(docType, system, item = null) {
  if (docType !== ItemType.GEAR) return 0;
  if (isUnarmedDamageItem(item)) return 0;
  const features = featureSet(system?.features);
  if (features.has('natural') || features.has('hands_free') || features.has('implant')) return 0;
  if (features.has('two_handed')) return 2;
  return system?.type === GearType.WEAPON ? 1 : 0;
}

/**
 * Hands an item takes: its own `system.hands` (set by hand or an effect), else the default.
 * @param {object} item  A gear item
 * @returns {number}
 */
export function handsTaken(item) {
  // Unarmed Damage and natural weapons never take a hand, whatever the item says
  if (isUnarmedDamageItem(item) || featureSet(item?.system?.features).has('natural')) return 0;
  const own = item?.system?.hands;
  if (Number.isFinite(own)) return Math.max(0, Math.trunc(own));
  return defaultHandsFor(item?.type, item?.system, item);
}

/**
 * Hands in use: the hands of every readied gear item (worn armor, wards and everything else
 * that takes none count as 0).
 * @param {object} actor
 * @returns {number}
 */
export function handsUsed(actor) {
  return (actor?.items ?? []).reduce(
    (sum, item) => sum + (item?.type === ItemType.GEAR && item.system?.readied ? handsTaken(item) : 0),
    0
  );
}

/** More readied gear than the actor has hands for: the red count, and disadvantage suggested. */
export function handsOver(actor) {
  return handsUsed(actor) > (Number(actor?.system?.hands) || 0);
}
