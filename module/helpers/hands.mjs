/**
 * Hands: how many hands the gear an actor has readied takes (a two-handed weapon: 2, a weapon: 1,
 * worn gear: 0) and how many the actor has (`system.hands`, 2 by default: an augment's extra arm, a
 * trait's many hands or a tail, an effect's change). The count is information, not a rule engine:
 * the sheet shows it and turns red when the readied gear asks for more hands than the actor has,
 * and the Referee rules on it. `hands_free` wins over everything; an item can also set its own
 * number (`system.hands`), by hand or through an effect, instead of the one its type gives.
 * A versatile weapon can be held with both hands (`twoHandedGrip`): it takes two hands and its
 * damage is the versatile one.
 * A trait can give a one-handed grip (`system.one_handed_grip`, `oneHandedGrip`): a close-range
 * two-handed weapon then takes one hand, whatever the item or an effect sets, and a close-range
 * versatile weapon keeps its two-handed mode (its versatile damage) with a single hand.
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
 * A versatile weapon: its damage steps up one die when held with both hands (`twoHandedGrip`). A
 * two-handed weapon has no one-handed use at all, so it is never versatile.
 * @param {object} item  An item
 * @returns {boolean}
 */
export function isVersatileWeapon(item) {
  if (item?.type !== ItemType.GEAR) return false;
  const features = featureSet(item?.system?.features);
  if (features.has('two_handed')) return false;
  return !!item?.system?.weapon?.versatile || features.has('versatile');
}

/**
 * A versatile weapon held with both hands (its row's grip icon, `system.weapon.two_handed`): it tests
 * for a readied weapon the actor can grip with both hands (not a `hands_free`, natural or implant one).
 * @param {object} item  A gear item
 * @returns {boolean}
 */
export function canHoldTwoHanded(item) {
  if (!item?.system?.readied || !isVersatileWeapon(item)) return false;
  const features = featureSet(item?.system?.features);
  return !features.has('hands_free') && !features.has('natural') && !features.has('implant');
}

/**
 * Held with both hands: its damage is the versatile one and it takes both hands.
 * @param {object} item  A gear item
 * @returns {boolean}
 */
export function twoHandedGrip(item) {
  return canHoldTwoHanded(item) && !!item?.system?.weapon?.two_handed;
}

/**
 * A close-range two-handed or versatile weapon in the actor's one-handed grip (`system.one_handed_grip`,
 * a trait's effect): a two-handed weapon takes one hand, and a versatile one keeps its two-handed
 * mode (its versatile damage) with one hand. Ranged weapons (bows, guns, mortars) are not covered;
 * a missing or blank range counts as close (as in the rolls). The trait wins over the weapon's own
 * number and over an effect that changes it.
 * @param {object} item  A gear item
 * @returns {boolean}
 */
export function oneHandedGrip(item) {
  const actor = item?.actor ?? item?.parent;
  if (!actor?.system?.one_handed_grip) return false;
  if (!featureSet(item?.system?.features).has('two_handed') && !isVersatileWeapon(item)) return false;
  const range = item?.system?.weapon?.range;
  return !range || range === 'close';
}

/**
 * Hands an item takes: its own `system.hands` (set by hand or an effect), else the default.
 * @param {object} item  A gear item
 * @param {object} [options]
 * @param {boolean} [options.grip]  Whether a versatile weapon's grip with both hands counts
 * @returns {number}
 */
export function handsTaken(item, { grip = true } = {}) {
  // Unarmed Damage and natural weapons never take a hand, whatever the item says
  if (isUnarmedDamageItem(item) || featureSet(item?.system?.features).has('natural')) return 0;
  // A trait's one-handed grip: a close-range two-handed or versatile weapon takes one hand, whatever it or an effect says
  if (oneHandedGrip(item)) return 1;
  // Held with both hands: two, whatever its one-handed number is
  if (grip && twoHandedGrip(item)) return 2;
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

/**
 * Hands still free: whether one more can be taken (a grip with both hands, another weapon).
 * @param {object} actor
 * @returns {number}
 */
export function handsFree(actor) {
  return Math.max(0, (Number(actor?.system?.hands) || 0) - handsUsed(actor));
}
